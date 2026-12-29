import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFile, link, mkdtemp, readFile, rm, writeFile } from "@toonflow/file";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { prepareWorkspaceFfmpeg } from "@/utils/ffmpeg";
import { getStatus as getLocalModelsStatus } from "@/utils/localModel";
import { transcribeSpeech } from "@/utils/localModel/audio/whisper";
import { runLocalVideoProcessFile } from "@/utils/localModel/video/processing";
import { requireDirectModelAccess } from "@/utils/multiTenant/gateway";
import { videoName } from "./avatarName";
import type { StudioDb } from "./db";
import { resourcePath } from "./resources";
import type { StitchedVideoRecord, VideoPipelineRecord } from "./types";
import { resolveH3AlignedTiming } from "./workflows";

export type StudioVideoPostOperation =
  | { operation: "interpolate"; factor: 2 | 4 }
  | { operation: "upscale"; scale: 2 | 4 }
  | {
      operation: "burnSubtitles";
      srtContent: string;
      fontSize?: number;
      marginV?: number;
      position?: "bottom" | "top";
    };

export interface StudioLocalModelCapability {
  id: "rife" | "realEsrgan" | "whisper";
  name: string;
  installed: boolean;
  canRun: boolean;
  installing: boolean;
}

export async function getStudioLocalModelCapabilities(): Promise<{ models: StudioLocalModelCapability[] }> {
  const status = await getLocalModelsStatus();
  const targets = ["rife", "realEsrgan", "whisper"] as const;
  const models: StudioLocalModelCapability[] = targets.map(id => {
    const found = status.items.find(item => item.id === id);
    return {
      id,
      name: found?.name ?? id,
      installed: Boolean(found?.installed),
      canRun: Boolean(found?.canRun),
      installing: Boolean(found?.installing),
    };
  });
  return { models };
}

function runFfmpeg(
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
      if (signal?.aborted) reject(signal.reason ?? new DOMException("已取消视频后处理", "AbortError"));
      else if (failure || code !== 0) reject(failure ?? new Error(stderr.trim() || `FFmpeg 退出码 ${code}`));
      else resolve({ stdout, stderr });
    });
  });
}

async function probeDimensions(ffprobe: string, filePath: string, cwd: string, signal?: AbortSignal): Promise<{ width: number; height: number }> {
  const { stdout } = await runFfmpeg(
    ffprobe,
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", filePath],
    cwd,
    signal,
  );
  const parsed = JSON.parse(stdout) as { streams?: { width?: number; height?: number }[] };
  const s = parsed.streams?.[0];
  return {
    width: Math.max(2, Math.trunc(Number(s?.width) || 1056)),
    height: Math.max(2, Math.trunc(Number(s?.height) || 608)),
  };
}

function escapeSubtitlesFilterPath(filePath: string): string {
  return filePath
    .replaceAll("\\", "/")
    .replaceAll(":", "\\:")
    .replaceAll("'", "\\'")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]");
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
  throw Object.assign(new Error("目标目录同名视频过多，请先清理或改名"), { status: 409 });
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const hh = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
  const mm = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
  const ss = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
  const mmm = String(ms % 1000).padStart(3, "0");
  return `${hh}:${mm}:${ss},${mmm}`;
}

function extractDialogueLinesFromH3(h3Prompt: string): string[] {
  const lines: string[] = [];
  const regex = /<d\b[^>]*>([\s\S]*?)<\/d\s*>/gi;
  for (const match of h3Prompt.matchAll(regex)) {
    const cleaned = (match[1] ?? "")
      .replace(/^\s*\[[^\]]+\]\s*/, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines;
}

export function buildDraftSrtFromPipeline(pipeline: VideoPipelineRecord): { srt: string; cueCount: number } {
  const cues: string[] = [];
  let cursor = 0;

  if (pipeline.data.videoMode === "grouped" && pipeline.data.videoGroups?.length) {
    for (const group of pipeline.data.videoGroups) {
      const aligned = resolveH3AlignedTiming(group.durationSec || 8).actualSeconds;
      const trimStart = Math.max(0, Number(group.trimStartSec) || 0);
      const trimEnd = Math.max(0, Number(group.trimEndSec) || 0);
      const speed = Math.min(2, Math.max(0.5, Number(group.speed) || 1));
      const effectiveDur = Math.max(0.4, (Math.max(0.4, aligned - trimStart - trimEnd)) / speed);
      const dialogues = extractDialogueLinesFromH3(group.h3Prompt || "");
      if (dialogues.length) {
        const slice = effectiveDur / dialogues.length;
        dialogues.forEach((line, idx) => {
          const start = cursor + idx * slice + 0.15;
          const end = Math.max(start + 0.4, cursor + (idx + 1) * slice - 0.12);
          cues.push(`${cues.length + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${line}\n`);
        });
      }
      cursor += effectiveDur;
    }
  } else if (pipeline.data.videoMode === "merged" && pipeline.data.mergedH3Prompt.trim()) {
    const aligned = resolveH3AlignedTiming(Number(pipeline.data.h3Params.seconds) || 10).actualSeconds;
    const dialogues = extractDialogueLinesFromH3(pipeline.data.mergedH3Prompt);
    if (dialogues.length) {
      const slice = aligned / dialogues.length;
      dialogues.forEach((line, idx) => {
        const start = idx * slice + 0.15;
        const end = Math.max(start + 0.4, (idx + 1) * slice - 0.12);
        cues.push(`${cues.length + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${line}\n`);
      });
    }
  } else {
    const readyShots = pipeline.data.shots.filter(s => s.selectedForVideo !== false && (s.videoOutputFile || s.h3Prompt.trim()));
    for (const shot of readyShots) {
      const aligned = resolveH3AlignedTiming(shot.durationSec || 5).actualSeconds;
      const trimStart = Math.max(0, Number(shot.trimStartSec) || 0);
      const trimEnd = Math.max(0, Number(shot.trimEndSec) || 0);
      const speed = Math.min(2, Math.max(0.5, Number(shot.speed) || 1));
      const effectiveDur = Math.max(0.4, (Math.max(0.4, aligned - trimStart - trimEnd)) / speed);
      const dialogues = extractDialogueLinesFromH3(shot.h3Prompt || "");
      if (dialogues.length) {
        const slice = effectiveDur / dialogues.length;
        dialogues.forEach((line, idx) => {
          const start = cursor + idx * slice + 0.15;
          const end = Math.max(start + 0.4, cursor + (idx + 1) * slice - 0.12);
          cues.push(`${cues.length + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${line}\n`);
        });
      }
      cursor += effectiveDur;
    }
  }

  return { srt: cues.join("\n"), cueCount: cues.length };
}

export async function extractStudioVideoSubtitles({
  workspaceRoot,
  folder,
  filename,
  language = "zh",
  signal,
}: {
  workspaceRoot: string;
  folder: string;
  filename: string;
  language?: "auto" | "zh" | "en" | "ja" | "ko";
  signal?: AbortSignal;
}): Promise<{ srt: string; cueCount: number }> {
  requireDirectModelAccess();
  const sourcePath = await resourcePath(workspaceRoot, folder, filename, { video: true });
  const tools = await prepareWorkspaceFfmpeg(signal);
  const tempDir = await mkdtemp(join(tmpdir(), "toonflowStudioSub-"));
  const controller = new AbortController();
  const effectiveSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try {
    const [srtPath] = await transcribeSpeech(
      tools.ffmpeg,
      sourcePath,
      tempDir,
      { language },
      () => {},
      effectiveSignal,
    );
    const srt = (await readFile(srtPath!, "utf8")).trim();
    const cueCount = srt ? srt.split(/\r?\n\s*\r?\n/).filter(Boolean).length : 0;
    return { srt, cueCount };
  } finally {
    controller.abort();
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function postProcessStudioVideo({
  workspaceRoot,
  folder,
  filename,
  options,
  db,
  onProgress,
  signal,
}: {
  workspaceRoot: string;
  folder: string;
  filename: string;
  options: StudioVideoPostOperation;
  db: StudioDb;
  onProgress?: (completed: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<StitchedVideoRecord> {
  const record = db.getGeneration(workspaceRoot, folder, filename);
  if (record?.mode !== "h3") {
    throw Object.assign(new Error(`视频「${folder}/${filename}」不是已登记的 H3 成片`), { status: 404 });
  }
  const sourcePath = await resourcePath(workspaceRoot, folder, filename, { video: true });
  const startedAt = Date.now();
  const tempDir = await mkdtemp(join(tmpdir(), "toonflowStudioPost-"));
  const tempOut = join(tempDir, "processed.mp4");
  const controller = new AbortController();
  const effectiveSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

  let outWidth = record.width ?? 1056;
  let outHeight = record.height ?? 608;
  let tag = "";
  let suffix = "";

  try {
    if (options.operation === "interpolate") {
      tag = `RIFE ${options.factor}× 补帧`;
      suffix = `补帧${options.factor}x`;
      const dims = await runLocalVideoProcessFile(
        sourcePath,
        tempOut,
        { operation: "interpolate", factor: options.factor },
        (completed, total) => onProgress?.(completed, total),
        effectiveSignal,
      );
      outWidth = dims.width;
      outHeight = dims.height;
    } else if (options.operation === "upscale") {
      tag = `Real-ESRGAN ${options.scale}× 超分`;
      suffix = `超分${options.scale}x`;
      const dims = await runLocalVideoProcessFile(
        sourcePath,
        tempOut,
        { operation: "upscale", scale: options.scale },
        (completed, total) => onProgress?.(completed, total),
        effectiveSignal,
      );
      outWidth = dims.width;
      outHeight = dims.height;
    } else {
      const srtText = options.srtContent.trim();
      if (!srtText) throw Object.assign(new Error("字幕内容不能为空"), { status: 400 });
      tag = "硬烧录字幕";
      suffix = "带字幕";
      const tools = await prepareWorkspaceFfmpeg(effectiveSignal);
      const dims = await probeDimensions(tools.ffprobe, sourcePath, tempDir, effectiveSignal);
      outWidth = dims.width;
      outHeight = dims.height;
      const srtPath = join(tempDir, "subtitles.srt");
      await writeFile(srtPath, `${srtText}\n`, "utf8");
      const fontSize = Math.min(48, Math.max(12, Math.round(options.fontSize ?? 22)));
      const marginV = Math.min(180, Math.max(8, Math.round(options.marginV ?? 26)));
      const alignment = options.position === "top" ? 6 : 2;
      const forceStyle = `FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H64000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=${alignment},MarginV=${marginV}`;
      const filter = `subtitles='${escapeSubtitlesFilterPath(srtPath)}':charenc=UTF-8:force_style='${forceStyle}'`;
      await runFfmpeg(
        tools.ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-i", sourcePath,
          "-vf", filter,
          "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
          "-c:a", "copy",
          "-movflags", "+faststart",
          tempOut,
        ],
        tempDir,
        effectiveSignal,
      );
    }

    const baseStem = filename.replace(/\.mp4$/i, "").slice(0, 120);
    const desiredName = videoName(`${baseStem}_${suffix}`, folder, new Date());
    const targetDir = folder === "." ? workspaceRoot : join(workspaceRoot, folder);
    const savedFilename = await publishUniqueMp4(tempOut, targetDir, desiredName);
    const durationMs = Math.max(0, Date.now() - startedAt);
    const createdAt = Date.now();

    db.recordGeneration({
      workspaceRoot,
      folder,
      filename: savedFilename,
      mode: "h3",
      prompt: `由「${filename}」经过「${tag}」后期处理生成`,
      negative: "",
      width: outWidth,
      height: outHeight,
      seed: null,
      referenceFile: filename,
      params: {
        postProcessed: true,
        ...(options.operation === "interpolate" ? { interpolateFactor: options.factor } : {}),
        ...(options.operation === "upscale" ? { upscaleScale: options.scale } : {}),
        ...(options.operation === "burnSubtitles" ? { burnedSubtitles: true } : {}),
      },
      batchId: record.batchId,
      batchJobId: null,
      createdAt,
    });

    return {
      id: randomUUID(),
      folder,
      filename: savedFilename,
      clipCount: 1,
      clipFiles: [filename],
      width: outWidth,
      height: outHeight,
      durationMs,
      createdAt,
      postProcessTag: tag,
      sourceFilename: filename,
    };
  } finally {
    controller.abort();
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
