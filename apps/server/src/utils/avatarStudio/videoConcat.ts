import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFile, link, mkdtemp, rm, writeFile } from "@toonflow/file";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { prepareWorkspaceFfmpeg } from "@/utils/ffmpeg";
import { videoName } from "./avatarName";
import type { StudioDb } from "./db";
import { resourcePath } from "./resources";
import type { ShotTransitionType, StitchedVideoRecord } from "./types";

export type { StitchedVideoRecord };

export interface ConcatClipSpec {
  folder: string;
  filename: string;
  trimStartSec?: number;
  trimEndSec?: number;
  speed?: number;
  muteAudio?: boolean;
}

export interface ConcatBgmSpec {
  bytes: Uint8Array;
  filename: string;
  volume?: number;
  ducking?: boolean;
  fadeOutSec?: number;
}

interface ProbeInfo {
  width: number;
  height: number;
  duration: number;
  vcodec: string;
  acodec: string | null;
  hasAudio: boolean;
  fpsKey: string;
}

interface ResolvedClipTiming {
  trimStart: number;
  endSec: number;
  hasTrim: boolean;
  speed: number;
  hasSpeed: boolean;
  muteAudio: boolean;
  effectiveDur: number;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function runBinary(
  binary: string,
  args: string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  signal?.throwIfAborted();
  const child = spawn(binary, args, {
    cwd,
    signal,
    killSignal: "SIGKILL",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let failure: Error | undefined;
    child.stdout.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-2048); });
    child.once("error", error => { failure = error; });
    child.once("close", code => {
      if (signal?.aborted) reject(signal.reason ?? new DOMException("已取消视频拼接", "AbortError"));
      else if (failure || code !== 0) reject(failure ?? new Error(stderr.trim() || `FFmpeg 退出码 ${code}`));
      else resolve({ stdout, stderr });
    });
  });
}

async function probeVideo(ffprobe: string, filePath: string, cwd: string, signal?: AbortSignal): Promise<ProbeInfo> {
  const { stdout } = await runBinary(
    ffprobe,
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", filePath],
    cwd,
    signal,
  );
  const parsed = JSON.parse(stdout) as {
    streams?: {
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      duration?: string;
      avg_frame_rate?: string;
      r_frame_rate?: string;
    }[];
    format?: { duration?: string };
  };
  const streams = parsed.streams ?? [];
  const v = streams.find(s => s.codec_type === "video");
  const a = streams.find(s => s.codec_type === "audio");
  const rawDur = Number(v?.duration ?? parsed.format?.duration ?? 0);
  return {
    width: Math.max(2, Math.trunc(Number(v?.width) || 1056)),
    height: Math.max(2, Math.trunc(Number(v?.height) || 608)),
    duration: Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 5,
    vcodec: v?.codec_name || "",
    acodec: a?.codec_name ?? null,
    hasAudio: Boolean(a),
    fpsKey: v?.avg_frame_rate || v?.r_frame_rate || "",
  };
}

function resolveClipTiming(info: ProbeInfo, clip: ConcatClipSpec): ResolvedClipTiming {
  const rawDur = Math.max(0.25, info.duration);
  const reqStart = Number(clip.trimStartSec) || 0;
  const reqEnd = Number(clip.trimEndSec) || 0;
  const trimStart = clamp(reqStart, 0, Math.max(0, rawDur - 0.25));
  const trimEnd = clamp(reqEnd, 0, Math.max(0, rawDur - trimStart - 0.25));
  const endSec = Math.max(trimStart + 0.25, rawDur - trimEnd);
  const hasTrim = trimStart > 0.02 || trimEnd > 0.02;
  const speed = Number(clamp(Number(clip.speed) || 1, 0.5, 2).toFixed(3));
  const hasSpeed = Math.abs(speed - 1) > 0.01;
  const effectiveDur = Math.max(0.2, (endSec - trimStart) / speed);
  return {
    trimStart,
    endSec,
    hasTrim,
    speed,
    hasSpeed,
    muteAudio: Boolean(clip.muteAudio),
    effectiveDur,
  };
}

function xfadeNameForTransition(type: ShotTransitionType): string | null {
  if (type === "flashWhite") return "fadewhite";
  if (type === "fadeBlack") return "fadeblack";
  if (type === "dissolve") return "fade";
  return null;
}

function appendBgmMix({
  filterParts,
  mainAudioLabel,
  hasRealAudio,
  bgmInputIdx,
  totalDur,
  bgm,
}: {
  filterParts: string[];
  mainAudioLabel: string | null;
  hasRealAudio: boolean;
  bgmInputIdx: number;
  totalDur: number;
  bgm: ConcatBgmSpec;
}): string {
  const safeDur = Math.max(0.3, totalDur);
  const vol = clamp(bgm.volume ?? 0.25, 0.02, 1);
  const fadeOut = Math.min(clamp(bgm.fadeOutSec ?? 1.5, 0, 10), safeDur * 0.45);
  const bgmChain = [
    `[${bgmInputIdx}:a]aresample=44100`,
    "aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo",
    `atrim=0:${safeDur.toFixed(3)}`,
    "asetpts=PTS-STARTPTS",
    `volume=${vol.toFixed(3)}`,
  ];
  if (fadeOut >= 0.05) {
    bgmChain.push(`afade=t=out:st=${Math.max(0, safeDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`);
  }
  filterParts.push(`${bgmChain.join(",")}[bgmBase]`);

  if (!mainAudioLabel || !hasRealAudio) {
    return "[bgmBase]";
  }
  if (bgm.ducking !== false) {
    filterParts.push(`${mainAudioLabel}asplit=2[aDry][aSc]`);
    filterParts.push("[bgmBase][aSc]sidechaincompress=threshold=0.03:ratio=5:attack=40:release=350:makeup=1[bgmDuck]");
    filterParts.push("[aDry][bgmDuck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aFinal]");
    return "[aFinal]";
  }
  filterParts.push(`${mainAudioLabel}[bgmBase]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aFinal]`);
  return "[aFinal]";
}

function buildAudioChain({
  inputIndex,
  info,
  timing,
  index,
  totalCount,
  seamTransitions,
  smoothCutAudio,
  loudnorm,
}: {
  inputIndex: number;
  info: ProbeInfo;
  timing: ResolvedClipTiming;
  index: number;
  totalCount: number;
  seamTransitions: ShotTransitionType[];
  smoothCutAudio: boolean;
  loudnorm: boolean;
}): string {
  const cutFadeSec = 0.035;
  const dur = timing.effectiveDur;
  const useSourceAudio = info.hasAudio && !timing.muteAudio;
  const chain: string[] = [];

  if (useSourceAudio) {
    chain.push(`[${inputIndex}:a]aresample=async=1:first_pts=0`);
    if (timing.hasTrim) {
      chain.push(`atrim=start=${timing.trimStart.toFixed(3)}:end=${timing.endSec.toFixed(3)}`, "asetpts=PTS-STARTPTS");
    }
    if (timing.hasSpeed) {
      chain.push(`atempo=${timing.speed.toFixed(4)}`);
    }
    chain.push("aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo");
    if (loudnorm && dur >= 0.8) {
      chain.push("loudnorm=I=-16:TP=-1.5:LRA=11");
    }
    if (smoothCutAudio) {
      const fadeInCut = index > 0 && seamTransitions[index - 1] === "cut" && dur > cutFadeSec * 4;
      const fadeOutCut = index < totalCount - 1 && seamTransitions[index] === "cut" && dur > cutFadeSec * 4;
      if (fadeInCut) chain.push(`afade=t=in:st=0:d=${cutFadeSec.toFixed(3)}`);
      if (fadeOutCut) chain.push(`afade=t=out:st=${(dur - cutFadeSec).toFixed(3)}:d=${cutFadeSec.toFixed(3)}`);
    }
  } else {
    chain.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS`);
  }
  return chain.join(",");
}

function buildAudioOnlyFilterGraph({
  probes,
  timings,
  seamTransitions,
  smoothCutAudio,
  loudnorm,
  bgm,
  bgmInputIdx,
}: {
  probes: ProbeInfo[];
  timings: ResolvedClipTiming[];
  seamTransitions: ShotTransitionType[];
  smoothCutAudio: boolean;
  loudnorm: boolean;
  bgm?: ConcatBgmSpec;
  bgmInputIdx?: number;
}): { filterComplex: string; audioOut: string } {
  const filterParts: string[] = [];
  const hasRealAudio = probes.some((info, idx) => info.hasAudio && !timings[idx]!.muteAudio);
  const totalDur = timings.reduce((acc, item) => acc + item.effectiveDur, 0);

  if (hasRealAudio) {
    probes.forEach((info, i) => {
      const chain = buildAudioChain({
        inputIndex: i + 1,
        info,
        timing: timings[i]!,
        index: i,
        totalCount: probes.length,
        seamTransitions,
        smoothCutAudio,
        loudnorm,
      });
      filterParts.push(`${chain}[a${i}]`);
    });
    const inputs = probes.map((_, i) => `[a${i}]`).join("");
    filterParts.push(`${inputs}concat=n=${probes.length}:v=0:a=1[aMain]`);
  }

  let audioOut = "[aMain]";
  if (bgm && bgmInputIdx !== undefined) {
    audioOut = appendBgmMix({
      filterParts,
      mainAudioLabel: hasRealAudio ? "[aMain]" : null,
      hasRealAudio,
      bgmInputIdx,
      totalDur,
      bgm,
    });
  }
  return {
    filterComplex: filterParts.join(";"),
    audioOut,
  };
}

function buildFilterGraph({
  probes,
  timings,
  targetW,
  targetH,
  anyAudio,
  seamTransitions,
  seamDurations,
  smoothCutAudio,
  loudnorm,
  bgm,
  bgmInputIdx,
}: {
  probes: ProbeInfo[];
  timings: ResolvedClipTiming[];
  targetW: number;
  targetH: number;
  anyAudio: boolean;
  seamTransitions: ShotTransitionType[];
  seamDurations: number[];
  smoothCutAudio: boolean;
  loudnorm: boolean;
  bgm?: ConcatBgmSpec;
  bgmInputIdx?: number;
}): { filterComplex: string; videoOut: string; audioOut: string | null } {
  const filterParts: string[] = [];
  const hasXfade = seamTransitions.some(t => xfadeNameForTransition(t) !== null);
  const hasRealAudio = probes.some((info, idx) => info.hasAudio && !timings[idx]!.muteAudio);

  probes.forEach((info, i) => {
    const timing = timings[i]!;
    const vChain: string[] = [`[${i}:v]`];
    const vFilters: string[] = [];
    if (timing.hasTrim) {
      vFilters.push(`trim=start=${timing.trimStart.toFixed(3)}:end=${timing.endSec.toFixed(3)}`, "setpts=PTS-STARTPTS");
    }
    if (timing.hasSpeed) {
      vFilters.push(`setpts=(PTS-STARTPTS)/${timing.speed.toFixed(4)}`);
    }
    vFilters.push(
      `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`,
      `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black`,
      "setsar=1",
      "fps=24",
      "settb=AVTB",
      "format=yuv420p",
    );
    filterParts.push(`${vChain[0]}${vFilters.join(",")}[v${i}]`);

    if (anyAudio) {
      const aChain = buildAudioChain({
        inputIndex: i,
        info,
        timing,
        index: i,
        totalCount: probes.length,
        seamTransitions,
        smoothCutAudio,
        loudnorm,
      });
      filterParts.push(`${aChain}[a${i}]`);
    }
  });

  let totalDur = timings.reduce((acc, item) => acc + item.effectiveDur, 0);
  let mainAudioOut: string | null = anyAudio ? "[aMain]" : null;

  if (!hasXfade) {
    const concatInputs: string[] = [];
    for (let i = 0; i < probes.length; i++) {
      concatInputs.push(anyAudio ? `[v${i}][a${i}]` : `[v${i}]`);
    }
    const concatNode = anyAudio
      ? `${concatInputs.join("")}concat=n=${probes.length}:v=1:a=1[vout][aMain]`
      : `${concatInputs.join("")}concat=n=${probes.length}:v=1:a=0[vout]`;
    filterParts.push(concatNode);
  } else {
    let curV = "[v0]";
    let curA = anyAudio ? "[a0]" : null;
    let curDur = timings[0]!.effectiveDur;

    for (let i = 1; i < probes.length; i++) {
      const durI = timings[i]!.effectiveDur;
      const tr = seamTransitions[i - 1] ?? "cut";
      const xfadeName = xfadeNameForTransition(tr);
      const outV = i === probes.length - 1 ? "[vout]" : `[vc${i}]`;
      const outA = anyAudio ? (i === probes.length - 1 ? "[aMain]" : `[ac${i}]`) : null;
      const defaultOverlap = tr === "flashWhite" ? 0.35 : 0.4;
      const rawOverlap = clamp(seamDurations[i - 1] ?? defaultOverlap, 0.1, 1.5);
      const overlap = xfadeName ? Math.min(rawOverlap, curDur * 0.25, durI * 0.25) : 0;

      if (xfadeName && overlap >= 0.08) {
        const offset = Math.max(0, curDur - overlap);
        filterParts.push(
          `${curV}[v${i}]xfade=transition=${xfadeName}:duration=${overlap.toFixed(3)}:offset=${offset.toFixed(3)},fps=24,settb=AVTB${outV}`,
        );
        if (anyAudio && curA && outA) {
          filterParts.push(`${curA}[a${i}]acrossfade=d=${overlap.toFixed(3)}:c1=tri:c2=tri${outA}`);
        }
        curDur = curDur + durI - overlap;
      } else {
        filterParts.push(`${curV}[v${i}]concat=n=2:v=1:a=0,fps=24,settb=AVTB${outV}`);
        if (anyAudio && curA && outA) {
          filterParts.push(`${curA}[a${i}]concat=n=2:v=0:a=1${outA}`);
        }
        curDur += durI;
      }
      curV = outV;
      curA = outA;
    }
    totalDur = curDur;
  }

  let finalAudioOut = mainAudioOut;
  if (bgm && bgmInputIdx !== undefined) {
    finalAudioOut = appendBgmMix({
      filterParts,
      mainAudioLabel: mainAudioOut,
      hasRealAudio,
      bgmInputIdx,
      totalDur,
      bgm,
    });
  }

  return {
    filterComplex: filterParts.join(";"),
    videoOut: "[vout]",
    audioOut: finalAudioOut,
  };
}

function escapeConcatPath(filePath: string): string {
  return filePath.replaceAll("\\", "/").replaceAll("'", "'\\''");
}

function toEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

async function publishUniqueMp4(tempFile: string, targetDir: string, desiredName: string): Promise<string> {
  const ext = extname(desiredName) || ".mp4";
  const stem = desiredName.slice(0, -ext.length);
  for (let index = 1; index < 1000; index++) {
    const candidate = index === 1 ? `${stem}${ext}` : `${stem}_${index}${ext}`;
    const dest = join(targetDir, candidate);
    try {
      try {
        await link(tempFile, dest);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? "";
        if (!["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM", "EXDEV", "EISDIR"].includes(code)) throw error;
        await copyFile(tempFile, dest, constants.COPYFILE_EXCL);
      }
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Object.assign(new Error("目标目录中同名拼接视频过多，请更换文件名"), { status: 409 });
}

export async function concatH3Videos({
  workspaceRoot,
  folder,
  filenames,
  clips,
  transitions,
  transitionDurations,
  loudnorm = true,
  bgm,
  outputTemplate,
  batchId,
  db,
  signal,
  ffmpegPaths,
}: {
  workspaceRoot: string;
  folder: string;
  filenames?: string[];
  clips?: ConcatClipSpec[];
  transitions?: ShotTransitionType[];
  transitionDurations?: number[];
  loudnorm?: boolean;
  bgm?: ConcatBgmSpec | null;
  outputTemplate?: string;
  batchId?: string | null;
  db: StudioDb;
  signal?: AbortSignal;
  ffmpegPaths?: { ffmpeg: string; ffprobe: string };
}): Promise<StitchedVideoRecord> {
  const resolvedClips: ConcatClipSpec[] = Array.isArray(clips) && clips.length
    ? clips
    : Array.isArray(filenames)
      ? filenames.map(filename => ({ folder, filename }))
      : [];
  if (resolvedClips.length < 2) {
    throw Object.assign(new Error("至少需要 2 条已生成的视频才能进行拼接"), { status: 400 });
  }
  if (resolvedClips.length > 100) {
    throw Object.assign(new Error("单次最多支持拼接 100 条视频"), { status: 400 });
  }

  const startedAt = Date.now();
  const inputPaths: string[] = [];
  const clipLabels: string[] = [];
  for (const clip of resolvedClips) {
    const record = db.getGeneration(workspaceRoot, clip.folder, clip.filename);
    if (record?.mode !== "h3") {
      throw Object.assign(new Error(`视频「${clip.folder}/${clip.filename}」不是已登记的 H3 视频`), { status: 404 });
    }
    inputPaths.push(await resourcePath(workspaceRoot, clip.folder, clip.filename, { video: true }));
    clipLabels.push(clip.folder === folder ? clip.filename : `${clip.folder}/${clip.filename}`);
  }

  const tools = ffmpegPaths ?? await prepareWorkspaceFfmpeg(signal);
  const tempDir = await mkdtemp(join(tmpdir(), "toonflowConcat-"));
  const tempOut = join(tempDir, "stitched.mp4");
  let bgmPath: string | null = null;

  try {
    if (bgm?.bytes?.byteLength) {
      const bgmExt = extname(bgm.filename) || ".mp3";
      bgmPath = join(tempDir, `bgm${bgmExt}`);
      await writeFile(bgmPath, bgm.bytes);
    }

    const probes = await Promise.all(inputPaths.map(p => probeVideo(tools.ffprobe, p, tempDir, signal)));
    const timings = probes.map((info, idx) => resolveClipTiming(info, resolvedClips[idx]!));
    const targetW = toEven(probes[0]!.width);
    const targetH = toEven(probes[0]!.height);
    const anyRealAudio = probes.some((info, idx) => info.hasAudio && !timings[idx]!.muteAudio);
    const hasVideoEdits = timings.some(t => t.hasTrim || t.hasSpeed);
    const allSameVideo = probes.every(
      p => p.width === probes[0]!.width
        && p.height === probes[0]!.height
        && p.vcodec
        && p.vcodec === probes[0]!.vcodec
        && (!probes[0]!.fpsKey || p.fpsKey === probes[0]!.fpsKey),
    );
    const seamTransitions: ShotTransitionType[] = Array.from({ length: Math.max(0, probes.length - 1) }, (_, idx) => {
      const val = transitions?.[idx];
      return val === "flashWhite" || val === "fadeBlack" || val === "dissolve" ? val : "cut";
    });
    const seamDurations: number[] = Array.from({ length: Math.max(0, probes.length - 1) }, (_, idx) => {
      const raw = Number(transitionDurations?.[idx]);
      if (Number.isFinite(raw) && raw > 0) return clamp(raw, 0.1, 1.5);
      return seamTransitions[idx] === "flashWhite" ? 0.35 : 0.4;
    });
    const hasCustomTransitions = seamTransitions.some(t => t !== "cut");
    const hasBgm = Boolean(bgm && bgmPath);

    let stitchedOk = false;

    // 纯硬切且无视频裁剪/变速、编码分辨率一致时，视频轨走无损流拷贝，避免整片 CPU 重编码。
    if (allSameVideo && !hasCustomTransitions && !hasVideoEdits) {
      const listPath = join(tempDir, "list.ffconcat");
      const lines = ["ffconcat version 1.0", ...inputPaths.map(p => `file '${escapeConcatPath(p)}'`), ""];
      await writeFile(listPath, lines.join("\n"), "utf8");

      if (!anyRealAudio && !hasBgm) {
        try {
          await runBinary(
            tools.ffmpeg,
            [
              "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
              "-f", "concat", "-safe", "0", "-i", listPath,
              "-map", "0:v:0", "-c:v", "copy", "-an",
              "-movflags", "+faststart",
              tempOut,
            ],
            tempDir,
            signal,
          );
          stitchedOk = true;
        } catch {
          // 流拷贝失败时回退到统一重编码
        }
      } else {
        const tryFastVideoCopy = async (useLoudnorm: boolean) => {
          const inputArgs: string[] = ["-f", "concat", "-safe", "0", "-i", listPath];
          for (const inputPath of inputPaths) inputArgs.push("-i", inputPath);
          const bgmInputIdx = hasBgm ? inputPaths.length + 1 : undefined;
          if (hasBgm && bgmPath) {
            inputArgs.push("-stream_loop", "-1", "-i", bgmPath);
          }
          const { filterComplex, audioOut } = buildAudioOnlyFilterGraph({
            probes,
            timings,
            seamTransitions,
            smoothCutAudio: true,
            loudnorm: useLoudnorm,
            bgm: hasBgm ? bgm! : undefined,
            bgmInputIdx,
          });
          await runBinary(
            tools.ffmpeg,
            [
              "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
              ...inputArgs,
              "-filter_complex", filterComplex,
              "-map", "0:v:0",
              "-map", audioOut,
              "-c:v", "copy",
              "-c:a", "aac", "-b:a", "192k",
              "-shortest",
              "-movflags", "+faststart",
              tempOut,
            ],
            tempDir,
            signal,
          );
        };
        try {
          await tryFastVideoCopy(loudnorm);
          stitchedOk = true;
        } catch (error) {
          if (signal?.aborted) throw error;
          if (loudnorm) {
            try {
              await tryFastVideoCopy(false);
              stitchedOk = true;
            } catch {
              // 降级到完整重编码
            }
          }
        }
      }
    }

    const runEncodedConcat = async (useTransitions: boolean, useLoudnorm: boolean, includeBgm: boolean) => {
      const inputArgs: string[] = [];
      for (const inputPath of inputPaths) inputArgs.push("-i", inputPath);
      const bgmInputIdx = includeBgm && bgmPath ? inputPaths.length : undefined;
      if (includeBgm && bgmPath) {
        inputArgs.push("-stream_loop", "-1", "-i", bgmPath);
      }
      const { filterComplex, videoOut, audioOut } = buildFilterGraph({
        probes,
        timings,
        targetW,
        targetH,
        anyAudio: anyRealAudio,
        seamTransitions: useTransitions ? seamTransitions : seamTransitions.map(() => "cut"),
        seamDurations,
        smoothCutAudio: true,
        loudnorm: useLoudnorm,
        bgm: includeBgm && bgm ? bgm : undefined,
        bgmInputIdx,
      });
      const args = [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        ...inputArgs,
        "-filter_complex", filterComplex,
        "-map", videoOut,
        ...(audioOut ? ["-map", audioOut] : []),
        "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
        ...(audioOut ? ["-c:a", "aac", "-b:a", "192k"] : []),
        "-movflags", "+faststart",
        tempOut,
      ];
      await runBinary(tools.ffmpeg, args, tempDir, signal);
    };

    if (!stitchedOk) {
      try {
        await runEncodedConcat(hasCustomTransitions, loudnorm, hasBgm);
      } catch (error) {
        if (signal?.aborted) throw error;
        // 复杂转场或 loudnorm 在极端素材上失败时，先降级去 loudnorm，再降级去转场，尽量保留剪辑与 BGM。
        if (loudnorm) {
          try {
            await runEncodedConcat(hasCustomTransitions, false, hasBgm);
            stitchedOk = true;
          } catch (err2) {
            if (signal?.aborted || !hasCustomTransitions) throw err2;
            await runEncodedConcat(false, false, hasBgm);
          }
        } else if (hasCustomTransitions) {
          await runEncodedConcat(false, false, hasBgm);
        } else {
          throw error;
        }
      }
    }

    const desiredName = videoName(outputTemplate?.trim() || "分镜拼接_{时间}", folder, new Date());
    const targetDir = folder === "." ? workspaceRoot : join(workspaceRoot, folder);
    const savedFilename = await publishUniqueMp4(tempOut, targetDir, desiredName);
    const durationMs = Math.max(0, Date.now() - startedAt);
    const createdAt = Date.now();

    db.recordGeneration({
      workspaceRoot,
      folder,
      filename: savedFilename,
      mode: "h3",
      prompt: `由 ${clipLabels.length} 条视频按顺序拼接：${clipLabels.join(" + ")}`,
      negative: "",
      width: targetW,
      height: targetH,
      seed: null,
      referenceFile: clipLabels[0] ?? null,
      params: {
        stitched: true,
        clipCount: clipLabels.length,
        ...(hasBgm ? { hasBgm: true } : {}),
      },
      batchId: batchId ?? null,
      batchJobId: null,
      createdAt,
    });

    return {
      id: randomUUID(),
      folder,
      filename: savedFilename,
      clipCount: clipLabels.length,
      clipFiles: clipLabels,
      width: targetW,
      height: targetH,
      durationMs,
      createdAt,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
