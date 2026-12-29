import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "@toonflow/file";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareWorkspaceFfmpeg } from "@/utils/ffmpeg";

interface ResizedImage {
  bytes: Uint8Array;
  mimeType: string;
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
      if (signal?.aborted) reject(signal.reason ?? new DOMException("已取消图像处理", "AbortError"));
      else if (failure || code !== 0) reject(failure ?? new Error(stderr.trim() || `FFmpeg 退出码 ${code}`));
      else resolve({ stdout, stderr });
    });
  });
}

/**
 * 将发给多模态模型的参考图或待检图等比压缩至指定长边以内（JPEG 82），显著降低带宽、耗时与视觉 token 消耗。
 * 转换失败时安全回退为原图字节。
 */
export async function shrinkImageForVision(
  bytes: Uint8Array,
  mimeType: string,
  maxEdge = 896,
): Promise<ResizedImage> {
  if (!bytes.byteLength) return { bytes, mimeType };
  // 已经是小于 90KB 的 JPEG 时无需重复编解码
  if (mimeType === "image/jpeg" && bytes.byteLength <= 90 * 1024) {
    return { bytes, mimeType };
  }
  try {
    const photon = await import("@silvia-odwyer/photon-node");
    const src = photon.PhotonImage.new_from_byteslice(bytes);
    let resized: ReturnType<typeof photon.resize> | null = null;
    try {
      const w = src.get_width();
      const h = src.get_height();
      const maxDim = Math.max(w, h);
      let target = src;
      if (maxDim > maxEdge && w > 0 && h > 0) {
        const scale = maxEdge / maxDim;
        const nextW = Math.max(16, Math.round(w * scale));
        const nextH = Math.max(16, Math.round(h * scale));
        resized = photon.resize(src, nextW, nextH, photon.SamplingFilter.Triangle);
        target = resized;
      }
      const jpeg = target.get_bytes_jpeg(82);
      if (jpeg && jpeg.byteLength > 0 && jpeg.byteLength < bytes.byteLength * 1.15) {
        return { bytes: jpeg, mimeType: "image/jpeg" };
      }
    } finally {
      resized?.free();
      src.free();
    }
  } catch {
    // 某些特殊格式（如部分 WebP）解码失败时安全回退原图
  }
  return { bytes, mimeType };
}

/**
 * 使用 FFmpeg 从视频等间隔抽取 6 帧拼成 3×2 接触表（JPEG），供多模态模型快速评估动态质量与人物一致性。
 */
export async function extractVideoContactSheet(
  videoPath: string,
  signal?: AbortSignal,
): Promise<ResizedImage> {
  const tools = await prepareWorkspaceFfmpeg(signal);
  const tempDir = await mkdtemp(join(tmpdir(), "toonflowSheet-"));
  const outPath = join(tempDir, "sheet.jpg");
  try {
    let duration = 5;
    try {
      const { stdout } = await runBinary(
        tools.ffprobe,
        ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoPath],
        tempDir,
        signal,
      );
      const parsed = Number(stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0.2) duration = parsed;
    } catch {
      // 探测失败时回退默认 5 秒
    }

    // 在 [5%, 95%] 区间均匀采样 6 帧并拼成 3x2 网格图
    const span = Math.max(0.2, duration * 0.9);
    const fpsExpr = (6 / span).toFixed(4);
    const startOffset = Math.min(0.25, duration * 0.05).toFixed(3);
    const filter = `fps=${fpsExpr},scale=448:-2:flags=lanczos,tile=3x2:padding=4:margin=4:color=black`;

    try {
      await runBinary(
        tools.ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-ss", startOffset,
          "-i", videoPath,
          "-vf", filter,
          "-frames:v", "1",
          "-q:v", "4",
          outPath,
        ],
        tempDir,
        signal,
      );
    } catch {
      // 极端短片帧数不足时回退抽取首尾关键帧
      await runBinary(
        tools.ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-i", videoPath,
          "-vf", "scale=640:-2:flags=lanczos",
          "-frames:v", "1",
          "-q:v", "4",
          outPath,
        ],
        tempDir,
        signal,
      );
    }

    const bytes = await readFile(outPath, { signal });
    if (!bytes.byteLength) throw new Error("未能生成视频采样预览图");
    return { bytes, mimeType: "image/jpeg" };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
