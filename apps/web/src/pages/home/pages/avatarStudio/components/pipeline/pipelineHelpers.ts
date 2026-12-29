import { mediaFileUrl, mediaPipelineAssetUrl, mediaStoryAssetUrl } from "../../api";
import type {
  BatchJob,
  BatchRecord,
  JobAiReviewAttempt,
  JobAiReviewResult,
  PipelineAspectRatio,
  PipelineCharacter,
  PipelineCharacterLook,
  PipelineImageSource,
  PipelineScene,
  PipelineShot,
  PipelineVideoGroup,
  ShotRefBinding,
  ShotTransitionType,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryRecord,
} from "../../types";

export function resolveH3AlignedSeconds(seconds: number): number {
  const clamped = Math.min(20, Math.max(1, Number(seconds) || 5));
  const rawFrames = Math.round(clamped * 24);
  const frames = Math.max(22, Math.ceil((rawFrames - 5) / 17) * 17 + 5);
  return Number((frames / 24).toFixed(2));
}

export function transitionLabel(type?: ShotTransitionType): string {
  if (type === "flashWhite") return "闪白转场";
  if (type === "fadeBlack") return "黑场过渡";
  if (type === "dissolve") return "短叠化";
  return "硬切";
}

export function makePipelineId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function sizesForAspectRatio(ratio: PipelineAspectRatio): {
  imageSize: string;
  lookSize: string;
  sceneSize: string;
  h3Size: string;
  cssRatio: string;
  label: string;
} {
  if (ratio === "9:16") {
    return {
      imageSize: "720x1280",
      lookSize: "896x1152",
      sceneSize: "720x1280",
      h3Size: "608x1056",
      cssRatio: "9 / 16",
      label: "竖屏 9:16",
    };
  }
  if (ratio === "1:1") {
    return {
      imageSize: "1024x1024",
      lookSize: "896x1152",
      sceneSize: "1024x1024",
      h3Size: "800x800",
      cssRatio: "1 / 1",
      label: "方形 1:1",
    };
  }
  return {
    imageSize: "1280x720",
    lookSize: "896x1152",
    sceneSize: "1280x720",
    h3Size: "1056x608",
    cssRatio: "16 / 9",
    label: "横屏 16:9",
  };
}

export function resolveImageSourceUrl(
  owner: Pick<VideoPipelineRecord, "id" | "workspaceRoot"> | Pick<VideoStoryRecord, "id" | "workspaceRoot">,
  source: PipelineImageSource | null | undefined,
  version?: string,
): string {
  if (!source) return "";
  if (source.kind === "workspace") {
    return mediaFileUrl(owner.workspaceRoot, source.folder, source.filename, version);
  }
  if (source.kind === "storyAsset") {
    return mediaStoryAssetUrl(source.storyId, source.assetId);
  }
  return mediaPipelineAssetUrl(owner.id, source.assetId);
}

export function describeImageSource(source: PipelineImageSource | null | undefined): string {
  if (!source) return "未选图";
  if (source.kind === "pipelineAsset" || source.kind === "storyAsset") return source.filename;
  return source.folder === "." ? source.filename : `${source.folder}/${source.filename}`;
}

export interface EpisodeBestVideo {
  folder: string;
  filename: string;
  label: string;
  createdAt: number;
  durationMs: number | null;
}

export interface ResolvedShotVideo {
  folder: string;
  filename: string;
  version: number;
  createdAt: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  seconds: number | null;
  job: BatchJob | null;
}

function shotVideoFromJob(shot: PipelineShot, job: BatchJob): ResolvedShotVideo {
  const stamp = job.finishedAt || job.createdAt;
  const seconds = typeof job.params.seconds === "number" ? job.params.seconds : shot.durationSec;
  return {
    folder: job.folder!,
    filename: job.outputFile,
    version: stamp,
    createdAt: stamp,
    durationMs: job.durationMs,
    width: job.width || null,
    height: job.height || null,
    seconds,
    job,
  };
}

export function resolveShotVideo(
  pipeline: VideoPipelineRecord,
  shot: PipelineShot,
  batches: BatchRecord[],
): ResolvedShotVideo | null {
  const liveJob = findLiveJob(batches, shot.videoBatchId, shot.videoJobId);
  if (liveJob && liveJob.status === "saved" && liveJob.folder && liveJob.outputFile) {
    return shotVideoFromJob(shot, liveJob);
  }

  const h3Batches = batches.filter(b => b.mode === "h3" && b.config.pipelineId === pipeline.id);
  const persistedFile = shot.videoOutputFile?.trim();
  const persistedFolder = shot.videoOutputFolder || shot.outputFolder || pipeline.data.outputFolder;

  if (persistedFile && persistedFolder) {
    for (const batch of h3Batches) {
      const matched = batch.items.find(
        item => item.status === "saved" && item.folder === persistedFolder && item.outputFile === persistedFile,
      );
      if (matched) return shotVideoFromJob(shot, matched);
    }
    const stamp = shot.videoUpdatedAt ?? 0;
    return {
      folder: persistedFolder,
      filename: persistedFile,
      version: stamp,
      createdAt: stamp,
      durationMs: null,
      width: null,
      height: null,
      seconds: shot.durationSec || null,
      job: null,
    };
  }

  let fallbackJob: BatchJob | null = null;
  for (const batch of h3Batches) {
    const items = Array.isArray(batch.config.pipelineItems)
      ? (batch.config.pipelineItems as { jobId?: string; kind?: string; itemId?: string }[])
      : [];
    const linkedJobIds = new Set(
      items.filter(item => item.kind === "video" && item.itemId === shot.id && item.jobId).map(item => item.jobId!),
    );
    if (!linkedJobIds.size) continue;
    for (const job of batch.items) {
      if (!linkedJobIds.has(job.id) || job.status !== "saved" || !job.folder || !job.outputFile) continue;
      const curStamp = job.finishedAt || job.createdAt;
      const bestStamp = fallbackJob ? (fallbackJob.finishedAt || fallbackJob.createdAt) : -1;
      if (curStamp > bestStamp) fallbackJob = job;
    }
  }
  return fallbackJob ? shotVideoFromJob(shot, fallbackJob) : null;
}

export function resolveGroupVideo(
  pipeline: VideoPipelineRecord,
  group: PipelineVideoGroup,
  batches: BatchRecord[],
): ResolvedShotVideo | null {
  const liveJob = findLiveJob(batches, group.videoBatchId, group.videoJobId);
  if (liveJob && liveJob.status === "saved" && liveJob.folder && liveJob.outputFile) {
    const stamp = liveJob.finishedAt || liveJob.createdAt;
    const seconds = typeof liveJob.params.seconds === "number" ? liveJob.params.seconds : group.durationSec;
    return {
      folder: liveJob.folder,
      filename: liveJob.outputFile,
      version: stamp,
      createdAt: stamp,
      durationMs: liveJob.durationMs,
      width: liveJob.width || null,
      height: liveJob.height || null,
      seconds,
      job: liveJob,
    };
  }

  const h3Batches = batches.filter(b => b.mode === "h3" && b.config.pipelineId === pipeline.id);
  const persistedFile = group.videoOutputFile?.trim();
  const persistedFolder = group.videoOutputFolder || pipeline.data.outputFolder;

  if (persistedFile && persistedFolder) {
    for (const batch of h3Batches) {
      const matched = batch.items.find(
        item => item.status === "saved" && item.folder === persistedFolder && item.outputFile === persistedFile,
      );
      if (matched) {
        const stamp = matched.finishedAt || matched.createdAt;
        const seconds = typeof matched.params.seconds === "number" ? matched.params.seconds : group.durationSec;
        return {
          folder: matched.folder!,
          filename: matched.outputFile,
          version: stamp,
          createdAt: stamp,
          durationMs: matched.durationMs,
          width: matched.width || null,
          height: matched.height || null,
          seconds,
          job: matched,
        };
      }
    }
    const stamp = group.videoUpdatedAt ?? 0;
    return {
      folder: persistedFolder,
      filename: persistedFile,
      version: stamp,
      createdAt: stamp,
      durationMs: null,
      width: null,
      height: null,
      seconds: group.durationSec || null,
      job: null,
    };
  }

  let fallbackJob: BatchJob | null = null;
  for (const batch of h3Batches) {
    const items = Array.isArray(batch.config.pipelineItems)
      ? (batch.config.pipelineItems as { jobId?: string; kind?: string; itemId?: string }[])
      : [];
    const linkedJobIds = new Set(
      items.filter(item => item.kind === "videoGroup" && item.itemId === group.id && item.jobId).map(item => item.jobId!),
    );
    if (!linkedJobIds.size) continue;
    for (const job of batch.items) {
      if (!linkedJobIds.has(job.id) || job.status !== "saved" || !job.folder || !job.outputFile) continue;
      const curStamp = job.finishedAt || job.createdAt;
      const bestStamp = fallbackJob ? (fallbackJob.finishedAt || fallbackJob.createdAt) : -1;
      if (curStamp > bestStamp) fallbackJob = job;
    }
  }
  if (!fallbackJob) return null;
  const stamp = fallbackJob.finishedAt || fallbackJob.createdAt;
  const seconds = typeof fallbackJob.params.seconds === "number" ? fallbackJob.params.seconds : group.durationSec;
  return {
    folder: fallbackJob.folder!,
    filename: fallbackJob.outputFile,
    version: stamp,
    createdAt: stamp,
    durationMs: fallbackJob.durationMs,
    width: fallbackJob.width || null,
    height: fallbackJob.height || null,
    seconds,
    job: fallbackJob,
  };
}

export function findEpisodeBestVideo(
  pipeline: VideoPipelineRecord | null | undefined,
  batches: BatchRecord[],
): EpisodeBestVideo | null {
  if (!pipeline) return null;
  if (pipeline.data.stitchedVideos.length > 0) {
    const latest = pipeline.data.stitchedVideos[0]!;
    return {
      folder: latest.folder,
      filename: latest.filename,
      label: `拼接成片 (${latest.clipCount} 镜)`,
      createdAt: latest.createdAt,
      durationMs: latest.durationMs,
    };
  }
  const h3Batches = batches.filter(b => b.mode === "h3" && b.config.pipelineId === pipeline.id);
  const mergedJobs = h3Batches
    .filter(b => b.config.mergedStoryboardVideo)
    .flatMap(b => b.items)
    .filter(j => j.status === "saved" && Boolean(j.folder))
    .sort((a, b) => (b.finishedAt || b.createdAt) - (a.finishedAt || a.createdAt));
  if (mergedJobs.length > 0) {
    const top = mergedJobs[0]!;
    return {
      folder: top.folder!,
      filename: top.outputFile,
      label: `多镜合集 (${top.references?.length || 1} 镜)`,
      createdAt: top.finishedAt || top.createdAt,
      durationMs: top.durationMs,
    };
  }
  const singleVideos = pipeline.data.shots
    .map(s => resolveShotVideo(pipeline, s, batches))
    .filter((v): v is ResolvedShotVideo => Boolean(v));
  if (singleVideos.length === 1) {
    const only = singleVideos[0]!;
    return {
      folder: only.folder,
      filename: only.filename,
      label: "单镜成片",
      createdAt: only.createdAt,
      durationMs: only.durationMs,
    };
  }
  return null;
}

export function findCharacter(data: VideoPipelineData, characterId: string): PipelineCharacter | undefined {
  return data.characters.find(c => c.id === characterId);
}

export function isLookEffectiveReady(data: VideoPipelineData, look: PipelineCharacterLook): boolean {
  if (look.overrideImage) return true;
  if (look.useBaseDirectly) return Boolean(findCharacter(data, look.characterId)?.baseImage);
  return Boolean(look.outputFolder && look.outputFile && look.status === "ready");
}

export function resolveLookPreviewSource(
  data: VideoPipelineData,
  look: PipelineCharacterLook,
): PipelineImageSource | null {
  if (look.overrideImage) return look.overrideImage;
  if (look.useBaseDirectly) return findCharacter(data, look.characterId)?.baseImage ?? null;
  if (look.outputFolder && look.outputFile && look.status === "ready") {
    return { kind: "workspace", folder: look.outputFolder, filename: look.outputFile };
  }
  return null;
}

export function isSceneEffectiveReady(scene: PipelineScene): boolean {
  if (scene.overrideImage) return true;
  if (scene.mode === "direct") return Boolean(scene.sourceImage);
  return Boolean(scene.outputFolder && scene.outputFile && scene.status === "ready");
}

export function resolveScenePreviewSource(scene: PipelineScene): PipelineImageSource | null {
  if (scene.overrideImage) return scene.overrideImage;
  if (scene.mode === "direct") return scene.sourceImage ?? null;
  if (scene.outputFolder && scene.outputFile && scene.status === "ready") {
    return { kind: "workspace", folder: scene.outputFolder, filename: scene.outputFile };
  }
  return null;
}

export function isShotEffectiveReady(shot: PipelineShot): boolean {
  return Boolean(shot.outputFolder && shot.outputFile && shot.status === "ready");
}

export interface ResolvedRefChip {
  index: number;
  kind: "look" | "scene" | "image";
  label: string;
  sublabel: string;
  ready: boolean;
  thumbUrl: string;
  missingReason?: string;
}

export function resolveAssetVersion(
  item: { imageVersion?: number | null; jobId?: string | null; outputFile?: string | null; overrideImage?: PipelineImageSource | null },
  liveJob?: BatchJob | null,
): string {
  const parts: string[] = [];
  if (item.imageVersion) parts.push(String(item.imageVersion));
  if (liveJob?.finishedAt) parts.push(String(liveJob.finishedAt));
  if (item.jobId) parts.push(item.jobId);
  if (item.overrideImage) {
    parts.push(
      item.overrideImage.kind === "workspace"
        ? `${item.overrideImage.folder}/${item.overrideImage.filename}`
        : item.overrideImage.assetId,
    );
  }
  if (!parts.length && item.outputFile) parts.push(item.outputFile);
  return parts.join(":");
}

export function resolveShotRefChips(
  pipeline: VideoPipelineRecord,
  shot: PipelineShot,
  batches: BatchRecord[],
): ResolvedRefChip[] {
  const { data } = pipeline;
  return shot.refs.map((ref: ShotRefBinding, idx: number) => {
    if (ref.kind === "look") {
      const look = data.looks.find(l => l.id === ref.lookId);
      if (!look) {
        return {
          index: idx + 1,
          kind: "look",
          label: "缺失造型",
          sublabel: "已被删除",
          ready: false,
          thumbUrl: "",
          missingReason: "该角色造型已删除，请重新绑定",
        };
      }
      const char = findCharacter(data, look.characterId);
      const src = resolveLookPreviewSource(data, look);
      const liveJob = findLiveJob(batches, look.batchId, look.jobId);
      const version = resolveAssetVersion(look, liveJob) || undefined;
      return {
        index: idx + 1,
        kind: "look",
        label: char ? `${char.name}·${look.name}` : look.name,
        sublabel: look.overrideImage ? "现成替换图" : look.useBaseDirectly ? "基础原图" : "定妆照",
        ready: Boolean(src),
        thumbUrl: resolveImageSourceUrl(pipeline, src, version),
        missingReason: src ? undefined : (look.useBaseDirectly ? "基础人物尚未上传原图" : "定妆照尚未生成"),
      };
    }
    if (ref.kind === "scene") {
      const scene = data.scenes.find(s => s.id === ref.sceneId);
      if (!scene) {
        return {
          index: idx + 1,
          kind: "scene",
          label: "缺失场景",
          sublabel: "已被删除",
          ready: false,
          thumbUrl: "",
          missingReason: "该固定场景已删除，请重新绑定",
        };
      }
      const src = resolveScenePreviewSource(scene);
      const liveJob = findLiveJob(batches, scene.batchId, scene.jobId);
      const version = resolveAssetVersion(scene, liveJob) || undefined;
      return {
        index: idx + 1,
        kind: "scene",
        label: scene.name,
        sublabel: scene.overrideImage ? "现成替换图" : scene.mode === "direct" ? "现成场景图" : "场景基准图",
        ready: Boolean(src),
        thumbUrl: resolveImageSourceUrl(pipeline, src, version),
        missingReason: src ? undefined : (scene.mode === "direct" ? "请上传场景底图" : "场景图尚未生成"),
      };
    }
    return {
      index: idx + 1,
      kind: "image",
      label: ref.label || describeImageSource(ref.source),
      sublabel: ref.source.kind === "workspace" ? "人物库" : "本地上传",
      ready: true,
      thumbUrl: resolveImageSourceUrl(pipeline, ref.source),
    };
  });
}

export function findLiveJob(
  batches: BatchRecord[],
  batchId: string | null | undefined,
  jobId: string | null | undefined,
): BatchJob | null {
  if (!batchId || !jobId) return null;
  const batch = batches.find(b => b.id === batchId);
  if (!batch) return null;
  return batch.items.find(j => j.id === jobId) ?? null;
}

export function isJobActiveStatus(status: string | undefined): boolean {
  return Boolean(status && ["pending", "running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(status));
}

export function jobPhaseText(status: string | undefined): string {
  const map: Record<string, string> = {
    pending: "排队中",
    running: "准备中",
    uploading: "上传参考图",
    queued_comfy: "ComfyUI 渲染中",
    downloading: "下载校验",
    reviewing: "AI 质检中",
    saved: "已完成",
    failed: "失败",
    skipped: "已跳过",
    cancelled: "已取消",
  };
  return (status && map[status]) || "等待中";
}

export function getReviewCandidates(review: JobAiReviewResult | null | undefined): JobAiReviewAttempt[] {
  if (!review?.history?.length) return [];
  return review.history.filter(item => Boolean(item.imageFile));
}

export function getSelectedReviewAttempt(review: JobAiReviewResult | null | undefined): number | null {
  if (!review) return null;
  if (typeof review.selectedAttempt === "number") return review.selectedAttempt;
  return review.history.at(-1)?.attempt ?? null;
}

export function aiReviewLiveHintText(job: BatchJob | null | undefined): string {
  const r = job?.aiReview;
  if (!r) return "";
  if (job?.status === "reviewing") return `AI 质检第 ${r.attempts} 轮中…`;
  if (r.status === "retrying") return `AI 第 ${r.retries}/${r.maxRetries} 次调词重绘`;
  return "";
}

export function aiReviewBadgeText(review: JobAiReviewResult): string {
  if (review.status === "passed") return review.retries > 0 ? `AI 重绘 ${review.retries} 次通过` : "AI 质检通过";
  if (review.status === "exhausted") return `重绘 ${review.retries} 次未达标`;
  if (review.status === "error") return "AI 质检异常";
  return "AI 质检中";
}

export function usedShotNumbersForLook(shots: PipelineShot[], lookId: string): number[] {
  const list: number[] = [];
  shots.forEach((s, idx) => {
    if (s.refs.some(r => r.kind === "look" && r.lookId === lookId)) list.push(idx + 1);
  });
  return list;
}

export function usedShotNumbersForScene(shots: PipelineShot[], sceneId: string): number[] {
  const list: number[] = [];
  shots.forEach((s, idx) => {
    if (s.refs.some(r => r.kind === "scene" && r.sceneId === sceneId)) list.push(idx + 1);
  });
  return list;
}

export async function validatePipelineImageFile(file: File): Promise<void> {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) || (file.type && !/^image\/(png|jpeg|webp)$/.test(file.type))) {
    throw new Error("仅支持 PNG、JPEG 和 WebP 格式图片");
  }
  if (file.size > 16 * 1024 * 1024) {
    throw new Error("单张图片不能超过 16 MB");
  }
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error(`无法读取图片「${file.name}」，请重新选择`);
  }
}
