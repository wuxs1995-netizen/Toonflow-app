import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFile, link, mkdtemp, rm, writeFile } from "@toonflow/file";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { prepareWorkspaceFfmpeg } from "@/utils/ffmpeg";
import { videoName } from "./avatarName";
import type { StudioDb } from "./db";
import { resourcePath } from "./resources";

export interface StitchedVideoRecord {
  id: string;
  folder: string;
  filename: string;
  clipCount: number;
  clipFiles: string[];
  width: number;
  height: number;
  durationMs: number;
  createdAt: number;
}

interface ProbeInfo {
  width: number;
  height: number;
  duration: number;
  vcodec: string;
  acodec: string | null;
  hasAudio: boolean;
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
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; duration?: string }[];
    format?: { duration?: string };
  };
  const streams = parsed.streams ?? [];
  const v = streams.find(s => s.codec_type === "video");
  const a = streams.find(s => s.codec_type === "audio");
  const rawDur = Number(parsed.format?.duration ?? v?.duration ?? 0);
  return {
    width: Math.max(2, Math.trunc(Number(v?.width) || 1056)),
    height: Math.max(2, Math.trunc(Number(v?.height) || 608)),
    duration: Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 5,
    vcodec: v?.codec_name || "",
    acodec: a?.codec_name ?? null,
    hasAudio: Boolean(a),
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
  outputTemplate,
  batchId,
  db,
  signal,
  ffmpegPaths,
}: {
  workspaceRoot: string;
  folder: string;
  filenames?: string[];
  clips?: { folder: string; filename: string }[];
  outputTemplate?: string;
  batchId?: string | null;
  db: StudioDb;
  signal?: AbortSignal;
  ffmpegPaths?: { ffmpeg: string; ffprobe: string };
}): Promise<StitchedVideoRecord> {
  const resolvedClips = Array.isArray(clips) && clips.length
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

  try {
    const probes = await Promise.all(inputPaths.map(p => probeVideo(tools.ffprobe, p, tempDir, signal)));
    const targetW = toEven(probes[0]!.width);
    const targetH = toEven(probes[0]!.height);
    const anyAudio = probes.some(p => p.hasAudio);
    const allSameAudio = probes.every(p => p.hasAudio === anyAudio && p.acodec === probes[0]!.acodec);
    const allSameVideo = probes.every(
      p => p.width === probes[0]!.width && p.height === probes[0]!.height && p.vcodec && p.vcodec === probes[0]!.vcodec,
    );

    let stitchedOk = false;
    if (allSameVideo && allSameAudio) {
      const listPath = join(tempDir, "list.ffconcat");
      const lines = ["ffconcat version 1.0", ...inputPaths.map(p => `file '${escapeConcatPath(p)}'`), ""];
      await writeFile(listPath, lines.join("\n"), "utf8");
      try {
        await runBinary(
          tools.ffmpeg,
          [
            "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "concat", "-safe", "0", "-i", listPath,
            "-c", "copy", "-movflags", "+faststart",
            tempOut,
          ],
          tempDir,
          signal,
        );
        stitchedOk = true;
      } catch {
        // 无损流拷贝失败时自动回退到统一重编码拼接
      }
    }

    if (!stitchedOk) {
      const inputArgs: string[] = [];
      const filterParts: string[] = [];
      const concatInputs: string[] = [];

      probes.forEach((info, i) => {
        inputArgs.push("-i", inputPaths[i]!);
        filterParts.push(
          `[${i}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=24,format=yuv420p[v${i}]`,
        );
        if (anyAudio) {
          if (info.hasAudio) {
            filterParts.push(
              `[${i}:a]aresample=async=1:first_pts=0,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`,
            );
          } else {
            filterParts.push(
              `anullsrc=r=44100:cl=stereo,atrim=duration=${info.duration.toFixed(3)}[a${i}]`,
            );
          }
          concatInputs.push(`[v${i}][a${i}]`);
        } else {
          concatInputs.push(`[v${i}]`);
        }
      });

      const concatNode = anyAudio
        ? `${concatInputs.join("")}concat=n=${probes.length}:v=1:a=1[vout][aout]`
        : `${concatInputs.join("")}concat=n=${probes.length}:v=1:a=0[vout]`;
      filterParts.push(concatNode);

      const args = [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
        ...inputArgs,
        "-filter_complex", filterParts.join(";"),
        "-map", "[vout]",
        ...(anyAudio ? ["-map", "[aout]"] : []),
        "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
        ...(anyAudio ? ["-c:a", "aac", "-b:a", "192k"] : []),
        "-movflags", "+faststart",
        tempOut,
      ];
      await runBinary(tools.ffmpeg, args, tempDir, signal);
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
      params: { stitched: true, clipCount: clipLabels.length },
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
