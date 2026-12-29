import { mediaFileUrl, mediaPipelineAssetUrl, mediaStoryAssetUrl } from "../../api";
import type {
  BatchJob,
  BatchRecord,
  PipelineAspectRatio,
  PipelineCharacter,
  PipelineCharacterLook,
  PipelineImageSource,
  PipelineScene,
  PipelineShot,
  ShotRefBinding,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryRecord,
} from "../../types";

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
  const singleJobs = pipeline.data.shots
    .map(s => findLiveJob(batches, s.videoBatchId, s.videoJobId))
    .filter((j): j is BatchJob => Boolean(j && j.status === "saved" && j.folder));
  if (singleJobs.length === 1) {
    const only = singleJobs[0]!;
    return {
      folder: only.folder!,
      filename: only.outputFile,
      label: "单镜成片",
      createdAt: only.finishedAt || only.createdAt,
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
