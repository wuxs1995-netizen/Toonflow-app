import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile } from "@toonflow/file";
import { join } from "node:path";
import { videoName } from "./avatarName";
import type { ComfyClient } from "./comfy";
import { sizes } from "./config";
import type { StudioDb } from "./db";
import type { EventHub } from "./events";
import { ConflictError } from "./jobs";
import {
  defaultH3MultiShotSystemPrompt,
  defaultH3SystemPrompt,
  draftPrompts,
  normalizeAiBinding,
  planVideoDirecting,
  sameAiBinding,
  sanitizeShotPromptForH3,
} from "./promptAi";
import type { QueueEngine } from "./queue";
import { imageMime, isInternalDir, resolveFolderDir, resourcePath, validName } from "./resources";
import type {
  AiConfig,
  AiRuntimeScope,
  ApprovalPolicy,
  BatchAsset,
  BatchJobInput,
  BatchRecord,
  JobReferenceSpec,
  PipelineAspectRatio,
  PipelineCharacterLook,
  PipelineImageSource,
  PipelineScene,
  PipelineShot,
  PipelineVideoDirecting,
  PipelineVideoGroup,
  PipelineVideoMode,
  PipelineVideoTake,
  ShotFirstFrameMode,
  ShotTransitionType,
  StitchedVideoRecord,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryRecord,
  WorkflowParams,
} from "./types";
import { defaults, normalizeParams, resolveH3AlignedTiming, workflowSchemas } from "./workflows";
import { ensureDirectory } from "./workspace";

interface PipelineJobLink {
  jobId: string;
  kind: "look" | "scene" | "shot" | "video" | "videoGroup";
  itemId: string;
}

interface StoryCharacterJobLink {
  jobId: string;
  characterId: string;
}

interface StylePromptMap {
  imagePrompt: string;
  videoPrompt: string;
  label: string;
}

const builtinStylePrompts: Record<string, StylePromptMap> = {
  none: { label: "不限定风格", imagePrompt: "", videoPrompt: "" },
  phoneSnapshot: {
    label: "手机实拍",
    imagePrompt: "手机实拍生活随拍风格，真实自然环境光，广角/标准手机镜头透视，生活化自然构图与抓拍感，保留真实皮肤纹理、发丝细节与日常场景杂物，避免影楼棚拍布光、过度磨皮和CG塑料感。",
    videoPrompt: "手机手持实拍Vlog质感，轻微自然的呼吸感手持微晃，真实日常环境光线与手机直出色彩，动作松弛生活化不摆拍；环境音保持真实手机现场收音感，non_diegetic_music 使用 N/A。",
  },
  cinematicRealism: {
    label: "电影写实",
    imagePrompt: "电影写实实拍风格，35mm 电影镜头质感，自然浅景深与层次分明的电影级布光，柔和胶片动态范围与克制高级调色，讲究前景层次与电影叙事构图。",
    videoPrompt: "电影级写实实拍风格，平稳流畅的电影摄影机运镜（缓推、跟拍、微摇），自然景深与电影质感布光，精准剪辑节奏与细腻环境声场。",
  },
  japaneseFilm: {
    label: "日系胶片",
    imagePrompt: "日系胶片摄影风格，柔和通透的自然窗光或漫射天光，清淡低饱和胶片色彩、轻微细腻颗粒与高光柔润空气感，构图留白克制安静。",
    videoPrompt: "日系胶片电影质感，镜头运动舒缓克制，柔和自然光影与细腻空气感，人物微表情和动作轻柔自然，声场安静清透。",
  },
  hkRetro: {
    label: "港风复古",
    imagePrompt: "90年代港风胶片电影风格，霓虹暖橙与青绿色光影对比，浓郁胶片色彩、轻微暗角与胶片颗粒感，充满复古都市夜色情绪与故事张力。",
    videoPrompt: "90年代港风胶片质感，迷离霓虹光影与温暖复古色调，带情绪感的手持或缓慢推拉运镜，充满氛围感与都市环境声。",
  },
  kdramaClean: {
    label: "韩剧清透",
    imagePrompt: "韩剧精品实拍风格，干净柔和的漫射主光与通透轮廓光，细腻自然的肤色与浅景深虚化，构图清新现代、突出人物细腻情绪。",
    videoPrompt: "韩剧实拍镜头质感，柔和稳定运镜与细腻焦段切换，强调眼神交流与微表情情绪流露，干净柔美的环境氛围。",
  },
  documentary: {
    label: "纪实抓拍",
    imagePrompt: "纪实摄影抓拍风格，完全依赖现场真实环境光，平实克制的色彩与真实细节，不刻意摆拍的生动姿态，呈现强临场感。",
    videoPrompt: "纪录片手持跟拍质感，镜头以观察者视角自然跟随主体，克制真实的现场光线与原生环境音效，non_diegetic_music 使用 N/A。",
  },
  anime2d: {
    label: "二次元动画",
    imagePrompt: "高品质日系剧场版 2D 动画风格，干净流畅的线条、通透光影层次与细腻赛璐璐上色，严格保持参考图角色的二次元画风与五官比例。",
    videoPrompt: "高品质日系剧场版 2D 动画风格，流畅动画帧感与富有表现力的镜头调度，光影流动通透，严格保持二次元角色画风一致。",
  },
  guofeng: {
    label: "唯美国风",
    imagePrompt: "唯美国风电影美学，典雅东方构图与意境光线（薄雾、烛火、天光），精致传统服饰织物质感与克制雅致色调。",
    videoPrompt: "唯美国风电影质感，飘逸克制的运镜与衣袂发丝自然微动，东方光影意境与细腻环境声（风声、铃声、衣料摩挲）。",
  },
};

function resolvePipelineStyle(presetId: string, customText: string): StylePromptMap {
  if (presetId === "custom") {
    const trimmed = customText.trim();
    return {
      label: trimmed ? `自定义：${trimmed.slice(0, 14)}` : "自定义风格",
      imagePrompt: trimmed,
      videoPrompt: trimmed,
    };
  }
  return builtinStylePrompts[presetId] ?? builtinStylePrompts.none!;
}

function defaultSizesForRatio(ratio: PipelineAspectRatio): { imageSize: string; lookSize: string; sceneSize: string; h3Size: string } {
  if (ratio === "9:16") {
    return { imageSize: "720x1280", lookSize: "896x1152", sceneSize: "720x1280", h3Size: "608x1056" };
  }
  if (ratio === "1:1") {
    return { imageSize: "1024x1024", lookSize: "896x1152", sceneSize: "1024x1024", h3Size: "800x800" };
  }
  return { imageSize: "1280x720", lookSize: "896x1152", sceneSize: "1280x720", h3Size: "1056x608" };
}

function defaultWorkflowParams(mode: "qwen" | "krea" | "h3"): WorkflowParams {
  const base = normalizeParams(mode, {});
  if (mode === "h3") {
    base.firstFrame = true;
    base.seconds = 5;
  }
  return base;
}

export function createDefaultPipelineData(options: {
  parentFolder?: string;
  aspectRatio?: PipelineAspectRatio;
  approvalPolicy?: ApprovalPolicy;
} = {}): VideoPipelineData {
  const ratio = options.aspectRatio ?? "16:9";
  const matchedSizes = defaultSizesForRatio(ratio);
  return {
    aiBinding: null,
    activeStep: "plan",
    script: "",
    countMode: "auto",
    shotCount: 6,
    aspectRatio: ratio,
    stylePresetId: "none",
    customStyleText: "",
    videoStylePresetId: "none",
    videoCustomStyleText: "",
    parentFolder: options.parentFolder ?? ".",
    subfolderName: "视频流水线_{时间}",
    outputFolder: null,
    assetsFolder: null,
    negative: defaults.negative,
    imageSize: matchedSizes.imageSize,
    lookSize: matchedSizes.lookSize,
    sceneSize: matchedSizes.sceneSize,
    seedText: "",
    approvalPolicy: options.approvalPolicy ?? "first",
    aiReviewEnabled: false,
    aiReviewMaxRetries: 2,
    qwenParams: defaultWorkflowParams("qwen"),
    kreaParams: defaultWorkflowParams("krea"),
    videoMode: "perShot",
    h3Size: matchedSizes.h3Size,
    h3SeedText: "",
    h3ApprovalPolicy: options.approvalPolicy ?? "none",
    h3Params: defaultWorkflowParams("h3"),
    autoConcat: true,
    loudnormEnabled: true,
    bgm: null,
    visualDirectingEnabled: true,
    videoAiReviewEnabled: false,
    videoAiReviewMaxRetries: 1,
    mergedH3Prompt: "",
    mergedH3PromptDurationMs: null,
    videoDirecting: null,
    videoGroups: [],
    characters: [],
    looks: [],
    scenes: [],
    shots: [],
    assetBatchIds: [],
    storyboardBatchIds: [],
    videoBatchIds: [],
    stitchedVideos: [],
    autoRun: {
      active: false,
      stage: "idle",
      message: null,
      error: null,
      updatedAt: Date.now(),
    },
  };
}

function parseSizePair(sizeStr: string, allowed: [number, number][], fallback: [number, number]): [number, number] {
  const [w, h] = sizeStr.split("x").map(Number);
  if (w && h && allowed.some(([aw, ah]) => aw === w && ah === h)) return [w, h];
  return fallback;
}

function parseOptionalSeed(seedText: string | number | null | undefined): number | null {
  if (seedText === undefined || seedText === null) return null;
  const trimmed = String(seedText).trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw Object.assign(new Error("随机种子需为非负整数"), { status: 400 });
  }
  return n;
}

function formatTimestamp(date: Date): string {
  return date.toLocaleString("sv-SE", { hour12: false }).replaceAll(":", "-");
}

function renderSubfolderName(template: string, date: Date): string {
  const raw = template.trim() || "视频流水线_{时间}";
  const rendered = raw.replaceAll("{时间}", formatTimestamp(date)).trim();
  if (!validName(rendered) || isInternalDir(rendered) || rendered.length > 100) {
    throw Object.assign(new Error("项目文件夹名不能包含路径或特殊符号"), { status: 400 });
  }
  return rendered;
}

function sanitizeStoryFolderName(value: string, fallback: string): string {
  const cleaned = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 48);
  if (!cleaned || !validName(cleaned) || isInternalDir(cleaned)) return fallback;
  return cleaned;
}

async function createUniqueSubfolder(parentDir: string, baseName: string): Promise<string> {
  for (let index = 1; index < 1000; index++) {
    const candidate = index === 1 ? baseName : `${baseName}_${index}`;
    try {
      await mkdir(join(parentDir, candidate));
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Object.assign(new Error("无法创建项目目录，请更换文件夹名称"), { status: 409 });
}

function formatSecTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function isLookReady(look: PipelineCharacterLook): boolean {
  if (look.overrideImage) return true;
  if (look.useBaseDirectly) return true;
  return Boolean(look.outputFolder && look.outputFile && look.status === "ready");
}

function isSceneReady(scene: PipelineScene): boolean {
  if (scene.overrideImage) return true;
  if (scene.mode === "direct") return Boolean(scene.sourceImage);
  return Boolean(scene.outputFolder && scene.outputFile && scene.status === "ready");
}

function isShotReady(shot: PipelineShot): boolean {
  return Boolean(shot.outputFolder && shot.outputFile && shot.status === "ready");
}

function mapJobStatusToItemStatus(status: string): "idle" | "queued" | "running" | "ready" | "failed" {
  if (status === "saved") return "ready";
  if (status === "failed" || status === "cancelled") return "failed";
  if (status === "pending") return "queued";
  return "running";
}

const blockingJobOwnerStatuses = new Set([
  "pending",
  "running",
  "uploading",
  "queued_comfy",
  "downloading",
  "reviewing",
  "failed",
]);

async function listDirEntriesLower(dir: string): Promise<Set<string>> {
  try {
    const names = await readdir(dir);
    return new Set(names.map(name => name.toLowerCase()));
  } catch {
    return new Set();
  }
}

function extractJobOwnerId(jobId: string, config: Record<string, unknown>): string | null {
  if (Array.isArray(config.storyCharacterItems)) {
    const match = (config.storyCharacterItems as StoryCharacterJobLink[]).find(item => item?.jobId === jobId);
    if (match?.characterId) return match.characterId;
  }
  if (Array.isArray(config.pipelineItems)) {
    const match = (config.pipelineItems as PipelineJobLink[]).find(item => item?.jobId === jobId);
    if (match?.itemId) return match.itemId;
  }
  return null;
}

export type PipelineEngine = ReturnType<typeof createPipelineEngine>;

export function createPipelineEngine({
  db,
  events,
  getQueue,
  getComfyClient,
  getAiRuntime,
}: {
  db: StudioDb;
  events: EventHub;
  getQueue: () => QueueEngine;
  getComfyClient: () => ComfyClient;
  getAiRuntime: (scope?: AiRuntimeScope) => { config: AiConfig; apiKey: string | null };
}) {
  const advancing = new Set<string>();
  const autoRunPromptControllers = new Map<string, AbortController>();
  const autoRunPromptOptions = new Map<string, { h3SingleSystemPrompt?: string; h3MultiSystemPrompt?: string }>();

  // 同步汇总目录磁盘文件、当前绑定归属与队列任务占用，确保并发提交或增删重排后不同条目绝不分配到同一目标文件名。
  function createOutputFileAllocator({
    workspaceRoot,
    folder,
    diskFiles,
    ownerEntries,
  }: {
    workspaceRoot: string;
    folder: string;
    diskFiles: Set<string>;
    ownerEntries: { itemId: string; filename: string | null | undefined }[];
  }) {
    const usedFiles = new Set<string>(diskFiles);
    const fileOwners = new Map<string, Set<string>>();

    function addOwner(filename: string, ownerKey: string) {
      const lower = filename.toLowerCase();
      usedFiles.add(lower);
      let owners = fileOwners.get(lower);
      if (!owners) {
        owners = new Set();
        fileOwners.set(lower, owners);
      }
      owners.add(ownerKey);
    }

    for (const entry of ownerEntries) {
      if (entry.filename) addOwner(entry.filename, entry.itemId);
    }

    for (const job of db.listFolderJobOutputs(workspaceRoot, folder)) {
      if (!job.outputFile) continue;
      if (job.status !== "cancelled" && job.status !== "skipped") {
        usedFiles.add(job.outputFile.toLowerCase());
      }
      if (blockingJobOwnerStatuses.has(job.status)) {
        const ownerId = extractJobOwnerId(job.id, job.config) ?? `job:${job.id}`;
        addOwner(job.outputFile, ownerId);
      }
    }

    return function allocate(
      itemId: string,
      ownFile: string | null | undefined,
      makeName: (index: number) => string,
      preferredIndex?: number,
    ): { filename: string; reused: boolean } {
      if (ownFile) {
        const owners = fileOwners.get(ownFile.toLowerCase());
        if (!owners || (owners.size === 1 && owners.has(itemId))) {
          addOwner(ownFile, itemId);
          return { filename: ownFile, reused: true };
        }
      }
      if (preferredIndex && preferredIndex >= 1) {
        const preferred = makeName(preferredIndex);
        if (!usedFiles.has(preferred.toLowerCase())) {
          addOwner(preferred, itemId);
          return { filename: preferred, reused: false };
        }
      }
      let index = 1;
      let candidate = makeName(index);
      while (usedFiles.has(candidate.toLowerCase())) {
        index++;
        candidate = makeName(index);
      }
      addOwner(candidate, itemId);
      return { filename: candidate, reused: false };
    };
  }

  function emitPipeline(pipeline: VideoPipelineRecord) {
    events.emit("pipeline:updated", { pipeline });
  }

  function updateAndEmit(pipeline: VideoPipelineRecord): VideoPipelineRecord {
    const saved = db.savePipeline({
      id: pipeline.id,
      workspaceRoot: pipeline.workspaceRoot,
      title: pipeline.title,
      data: pipeline.data,
    });
    emitPipeline(saved);
    return saved;
  }

  async function ensurePipelineFolders(pipeline: VideoPipelineRecord): Promise<{
    pipeline: VideoPipelineRecord;
    outputFolder: string;
    assetsFolder: string;
  }> {
    const root = pipeline.workspaceRoot;
    if (pipeline.data.outputFolder) {
      const existingOutput = pipeline.data.outputFolder;
      try {
        await resolveFolderDir(root, existingOutput);
        const assetsFolder = pipeline.data.assetsFolder || `${existingOutput}/assets`;
        await ensureDirectory(join(root, assetsFolder));
        if (pipeline.data.assetsFolder !== assetsFolder) {
          pipeline.data.assetsFolder = assetsFolder;
          pipeline = updateAndEmit(pipeline);
        }
        return { pipeline, outputFolder: existingOutput, assetsFolder };
      } catch {
        // 原目录已被外部删除时，重新创建
      }
    }

    let parentFolder = pipeline.data.parentFolder?.trim() || ".";
    let parentDir: string;
    try {
      parentDir = await resolveFolderDir(root, parentFolder);
    } catch {
      parentFolder = ".";
      parentDir = await resolveFolderDir(root, ".");
    }
    const baseSubfolder = renderSubfolderName(pipeline.data.subfolderName || pipeline.title || "视频流水线_{时间}", new Date());
    const actualSubfolder = await createUniqueSubfolder(parentDir, baseSubfolder);
    const outputFolder = parentFolder === "." ? actualSubfolder : `${parentFolder}/${actualSubfolder}`;
    const assetsFolder = `${outputFolder}/assets`;
    await ensureDirectory(join(root, assetsFolder));
    pipeline.data.parentFolder = parentFolder;
    pipeline.data.outputFolder = outputFolder;
    pipeline.data.assetsFolder = assetsFolder;
    pipeline = updateAndEmit(pipeline);
    events.emit("resources:changed", { root, folder: outputFolder });
    return { pipeline, outputFolder, assetsFolder };
  }

  async function resolveImageSource(
    pipeline: VideoPipelineRecord,
    source: PipelineImageSource,
    batchAssets: BatchAsset[],
    assetIdMap: Map<string, string>,
    label: string,
  ): Promise<JobReferenceSpec> {
    if (source.kind === "workspace") {
      await resourcePath(pipeline.workspaceRoot, source.folder, source.filename);
      return { kind: "workspace", folder: source.folder, filename: source.filename };
    }
    const cacheKey = source.kind === "storyAsset" ? `story:${source.storyId}:${source.assetId}` : `pipe:${source.assetId}`;
    const existingBatchAssetId = assetIdMap.get(cacheKey);
    if (existingBatchAssetId) {
      return { kind: "upload", assetId: existingBatchAssetId, filename: source.filename };
    }
    const asset = source.kind === "storyAsset"
      ? db.getStoryAsset(source.storyId, source.assetId)
      : db.getPipelineAsset(pipeline.id, source.assetId);
    if (!asset) {
      throw Object.assign(new Error(`${label}：本地上传参考图「${source.filename}」已丢失，请重新上传`), { status: 400 });
    }
    const batchAssetId = randomUUID();
    batchAssets.push({ id: batchAssetId, filename: asset.filename, bytes: asset.bytes });
    assetIdMap.set(cacheKey, batchAssetId);
    return { kind: "upload", assetId: batchAssetId, filename: asset.filename };
  }

  function syncStoryCharactersToPipelines(story: VideoStoryRecord) {
    const visited = new Set<string>();
    for (const ep of story.data.episodes) {
      if (!ep.pipelineId || visited.has(ep.pipelineId)) continue;
      visited.add(ep.pipelineId);
      const pipeline = db.getPipeline(ep.pipelineId);
      if (!pipeline) continue;
      let dirty = false;
      const nextBinding = normalizeAiBinding(ep.aiBinding);
      if (!sameAiBinding(pipeline.data.aiBinding, nextBinding)) {
        pipeline.data.aiBinding = nextBinding;
        dirty = true;
      }
      for (const sChar of story.data.characters) {
        const existing = pipeline.data.characters.find(c => c.id === sChar.id);
        if (!existing) {
          pipeline.data.characters.push({ ...sChar });
          dirty = true;
          continue;
        }
        if (
          existing.name !== sChar.name
          || existing.description !== sChar.description
          || (existing.portraitPrompt ?? "") !== (sChar.portraitPrompt ?? "")
          || (existing.batchId ?? null) !== (sChar.batchId ?? null)
          || (existing.jobId ?? null) !== (sChar.jobId ?? null)
          || (existing.seed ?? null) !== (sChar.seed ?? null)
          || (existing.status ?? "idle") !== (sChar.status ?? "idle")
          || (existing.error ?? null) !== (sChar.error ?? null)
          || (existing.imageVersion ?? null) !== (sChar.imageVersion ?? null)
          || JSON.stringify(existing.baseImage) !== JSON.stringify(sChar.baseImage)
        ) {
          existing.name = sChar.name;
          existing.description = sChar.description;
          existing.portraitPrompt = sChar.portraitPrompt;
          existing.baseImage = sChar.baseImage ? { ...sChar.baseImage } : null;
          existing.batchId = sChar.batchId ?? null;
          existing.jobId = sChar.jobId ?? null;
          existing.seed = sChar.seed ?? null;
          existing.status = sChar.status ?? (sChar.baseImage ? "ready" : "idle");
          existing.error = sChar.error ?? null;
          existing.imageVersion = sChar.imageVersion ?? null;
          dirty = true;
        }
        if (sChar.baseImage) {
          for (const look of pipeline.data.looks) {
            if (look.characterId === sChar.id && look.useBaseDirectly && look.status !== "ready") {
              look.status = "ready";
              dirty = true;
            }
          }
        }
      }
      if (dirty) {
        updateAndEmit(pipeline);
      }
    }
  }

  async function ensureStoryCharacterFolder(story: VideoStoryRecord): Promise<{
    story: VideoStoryRecord;
    storyFolder: string;
    charactersFolder: string;
  }> {
    const root = story.workspaceRoot;
    if (story.data.storyFolder) {
      const existingFolder = story.data.storyFolder;
      try {
        await resolveFolderDir(root, existingFolder);
        const charactersFolder = `${existingFolder}/characters`;
        await ensureDirectory(join(root, charactersFolder));
        return { story, storyFolder: existingFolder, charactersFolder };
      } catch {
        // 原目录已被外部删除时，重新创建
      }
    }

    let parentFolder = story.data.parentFolder?.trim() || ".";
    let parentDir: string;
    try {
      parentDir = await resolveFolderDir(root, parentFolder);
    } catch {
      parentFolder = ".";
      parentDir = await resolveFolderDir(root, ".");
    }
    const baseName = sanitizeStoryFolderName(story.title, `系列故事_${formatTimestamp(new Date())}`);
    const actualSubfolder = await createUniqueSubfolder(parentDir, baseName);
    const storyFolder = parentFolder === "." ? actualSubfolder : `${parentFolder}/${actualSubfolder}`;
    const charactersFolder = `${storyFolder}/characters`;
    await ensureDirectory(join(root, charactersFolder));
    story.data.parentFolder = parentFolder;
    story.data.storyFolder = storyFolder;
    const savedStory = db.saveStory({
      id: story.id,
      workspaceRoot: story.workspaceRoot,
      title: story.title,
      data: story.data,
    });
    events.emit("story:updated", { story: savedStory });
    events.emit("resources:changed", { root, folder: storyFolder });
    return { story: savedStory, storyFolder, charactersFolder };
  }

  async function submitStoryCharacters(
    storyId: string,
    options: { characterIds?: string[]; force?: boolean; size?: string } = {},
  ): Promise<{ batch: BatchRecord | null; story: VideoStoryRecord }> {
    let story = db.getStory(storyId);
    if (!story) throw new ConflictError("未找到对应的故事项目");

    const requestedSet = options.characterIds?.length ? new Set(options.characterIds) : null;
    const targets = story.data.characters.filter(char => {
      if (requestedSet) return requestedSet.has(char.id);
      if (options.force) return true;
      return !char.baseImage;
    });
    if (!targets.length) return { batch: null, story };

    const ensured = await ensureStoryCharacterFolder(story);
    const { charactersFolder } = ensured;
    const diskFiles = await listDirEntriesLower(join(ensured.story.workspaceRoot, charactersFolder));

    story = db.getStory(storyId) ?? ensured.story;
    const freshTargets = story.data.characters.filter(char => {
      if (requestedSet) return requestedSet.has(char.id);
      if (options.force) return true;
      return !char.baseImage;
    });
    if (!freshTargets.length) return { batch: null, story };

    const [width, height] = parseSizePair(options.size || "832x1216", sizes, [832, 1216]);
    const kreaParams = normalizeParams("krea", {});
    const style = resolvePipelineStyle(story.data.stylePresetId, story.data.customStyleText);
    const allocate = createOutputFileAllocator({
      workspaceRoot: story.workspaceRoot,
      folder: charactersFolder,
      diskFiles,
      ownerEntries: story.data.characters.map(c => ({
        itemId: c.id,
        filename: c.baseImage?.kind === "workspace" && c.baseImage.folder === charactersFolder
          ? c.baseImage.filename
          : null,
      })),
    });

    const jobs: BatchJobInput[] = [];
    const links: StoryCharacterJobLink[] = [];
    const replaceJobIds: string[] = [];
    for (const char of freshTargets) {
      const promptText = char.portraitPrompt?.trim() || "";
      if (!promptText) {
        throw Object.assign(
          new Error(`基础人物「${char.name || "未命名角色"}」的肖像生成提示词为空，请补充后再生成`),
          { status: 400 },
        );
      }
      const ownFile = char.baseImage?.kind === "workspace" && char.baseImage.folder === charactersFolder
        ? char.baseImage.filename
        : null;
      const charIndex = story.data.characters.findIndex(c => c.id === char.id) + 1;
      const { filename: outFile, reused } = allocate(
        char.id,
        ownFile,
        index => `char_${String(index).padStart(2, "0")}.png`,
        charIndex,
      );
      const jobId = randomUUID();
      if (reused) replaceJobIds.push(jobId);
      jobs.push({
        id: jobId,
        name: `基础人物 · ${char.name || "未命名角色"}`,
        folder: charactersFolder,
        referenceFile: null,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: promptText,
        negative: "",
        seed: options.force ? null : (char.seed ?? null),
        params: kreaParams,
      });
      links.push({ jobId, characterId: char.id });
    }

    const batch = getQueue().enqueueBatch({
      workspaceRoot: story.workspaceRoot,
      mode: "krea",
      title: `故事基础人物 · ${story.title} (${jobs.length} 人)`,
      approvalPolicy: "none",
      config: {
        outputFolder: charactersFolder,
        ...(replaceJobIds.length ? { replaceOriginal: true, replaceJobIds } : {}),
        storyId: story.id,
        storyStage: "characters",
        storyCharacterItems: links,
        ...(style.imagePrompt ? { stylePreset: { id: story.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
      },
      jobs,
    });

    for (const link of links) {
      const char = story.data.characters.find(c => c.id === link.characterId);
      if (char) {
        char.batchId = batch.id;
        char.jobId = link.jobId;
        char.status = "queued";
        char.error = null;
      }
    }
    const savedStory = db.saveStory({
      id: story.id,
      workspaceRoot: story.workspaceRoot,
      title: story.title,
      data: story.data,
    });
    events.emit("story:updated", { story: savedStory });
    syncStoryCharactersToPipelines(savedStory);
    return { batch, story: savedStory };
  }

  function syncBatchToStory(batch: BatchRecord) {
    const storyId = typeof batch.config.storyId === "string" ? batch.config.storyId : "";
    const stage = typeof batch.config.storyStage === "string" ? batch.config.storyStage : "";
    if (!storyId || stage !== "characters") return;
    const story = db.getStory(storyId);
    if (!story) return;

    const links = Array.isArray(batch.config.storyCharacterItems)
      ? (batch.config.storyCharacterItems as StoryCharacterJobLink[])
      : [];
    const linkByJobId = new Map(links.map(item => [item.jobId, item]));
    let dirty = false;

    for (const job of batch.items) {
      const link = linkByJobId.get(job.id);
      if (!link) continue;
      const char = story.data.characters.find(c => c.id === link.characterId);
      if (!char || char.jobId !== job.id) continue;
      char.status = mapJobStatusToItemStatus(job.status);
      char.error = job.error;
      if (job.seed !== null) char.seed = job.seed;
      if (job.status === "saved" && job.folder && job.outputFile) {
        char.baseImage = { kind: "workspace", folder: job.folder, filename: job.outputFile };
        char.imageVersion = job.finishedAt || Date.now();
      }
      dirty = true;
    }

    if (dirty) {
      const savedStory = db.saveStory({
        id: story.id,
        workspaceRoot: story.workspaceRoot,
        title: story.title,
        data: story.data,
      });
      events.emit("story:updated", { story: savedStory });
      syncStoryCharactersToPipelines(savedStory);
    }
  }

  function syncPipelineAssetsToStory(pipeline: VideoPipelineRecord): boolean {
    const storyId = pipeline.data.storyId;
    if (!storyId) return false;
    const story = db.getStory(storyId);
    if (!story) return false;
    let storyDirty = false;
    let storyCharactersDirty = false;
    let pipelineDirty = false;
    const now = Date.now();

    for (const pChar of pipeline.data.characters) {
      if (!pChar.baseImage || pChar.baseImage.kind === "pipelineAsset") continue;
      const sChar = story.data.characters.find(c => c.id === pChar.id);
      if (sChar && !sChar.baseImage) {
        sChar.baseImage = { ...pChar.baseImage };
        sChar.status = "ready";
        sChar.error = null;
        sChar.batchId = null;
        sChar.jobId = null;
        sChar.imageVersion = pChar.imageVersion ?? now;
        storyDirty = true;
        storyCharactersDirty = true;
      }
    }

    for (const look of pipeline.data.looks) {
      if (look.useBaseDirectly) continue;
      const effectiveImg: PipelineImageSource | null = look.overrideImage
        ?? (look.outputFolder && look.outputFile && look.status === "ready"
          ? { kind: "workspace", folder: look.outputFolder, filename: look.outputFile }
          : null);
      if (!effectiveImg) continue;
      let shared = look.sharedAssetId
        ? story.data.sharedLooks.find(item => item.id === look.sharedAssetId)
        : story.data.sharedLooks.find(item => item.characterId === look.characterId && item.name.trim() === look.name.trim());
      if (shared) {
        const imgChanged = JSON.stringify(shared.image) !== JSON.stringify(effectiveImg);
        const versionNewer = Boolean(look.imageVersion && look.imageVersion > shared.updatedAt);
        if (imgChanged || versionNewer || shared.prompt !== look.prompt || shared.outfitDescription !== look.outfitDescription) {
          shared.image = effectiveImg;
          if (look.prompt.trim()) shared.prompt = look.prompt;
          if (look.outfitDescription.trim()) shared.outfitDescription = look.outfitDescription;
          shared.updatedAt = Math.max(now, look.imageVersion ?? 0);
          storyDirty = true;
        }
        if (look.sharedAssetId !== shared.id) {
          look.sharedAssetId = shared.id;
          pipelineDirty = true;
        }
      } else {
        const newSharedId = randomUUID();
        story.data.sharedLooks.push({
          id: newSharedId,
          characterId: look.characterId,
          name: look.name,
          outfitDescription: look.outfitDescription,
          useBaseDirectly: false,
          prompt: look.prompt,
          image: effectiveImg,
          updatedAt: now,
        });
        look.sharedAssetId = newSharedId;
        storyDirty = true;
        pipelineDirty = true;
      }
    }

    for (const scene of pipeline.data.scenes) {
      const effectiveImg: PipelineImageSource | null = scene.overrideImage
        ?? (scene.mode === "direct"
          ? scene.sourceImage
          : (scene.outputFolder && scene.outputFile && scene.status === "ready"
            ? { kind: "workspace", folder: scene.outputFolder, filename: scene.outputFile }
            : null));
      if (!effectiveImg) continue;
      let shared = scene.sharedAssetId
        ? story.data.sharedScenes.find(item => item.id === scene.sharedAssetId)
        : story.data.sharedScenes.find(item => item.name.trim() === scene.name.trim());
      if (shared) {
        const imgChanged = JSON.stringify(shared.image) !== JSON.stringify(effectiveImg);
        const versionNewer = Boolean(scene.imageVersion && scene.imageVersion > shared.updatedAt);
        if (imgChanged || versionNewer || shared.prompt !== scene.prompt || shared.description !== scene.description) {
          shared.image = effectiveImg;
          if (scene.prompt.trim()) shared.prompt = scene.prompt;
          if (scene.description.trim()) shared.description = scene.description;
          shared.updatedAt = Math.max(now, scene.imageVersion ?? 0);
          storyDirty = true;
        }
        if (scene.sharedAssetId !== shared.id) {
          scene.sharedAssetId = shared.id;
          pipelineDirty = true;
        }
      } else {
        const newSharedId = randomUUID();
        story.data.sharedScenes.push({
          id: newSharedId,
          name: scene.name,
          description: scene.description,
          mode: scene.mode,
          prompt: scene.prompt,
          image: effectiveImg,
          updatedAt: now,
        });
        scene.sharedAssetId = newSharedId;
        storyDirty = true;
        pipelineDirty = true;
      }
    }

    if (storyDirty) {
      const savedStory = db.saveStory({
        id: story.id,
        workspaceRoot: story.workspaceRoot,
        title: story.title,
        data: story.data,
      });
      events.emit("story:updated", { story: savedStory });
      if (storyCharactersDirty) syncStoryCharactersToPipelines(savedStory);
    }
    return pipelineDirty;
  }

  function resolveEffectiveLookSource(pipeline: VideoPipelineRecord, look: PipelineCharacterLook): PipelineImageSource | null {
    if (look.overrideImage) return look.overrideImage;
    if (look.useBaseDirectly) {
      const char = pipeline.data.characters.find(c => c.id === look.characterId);
      return char?.baseImage ?? null;
    }
    if (look.outputFolder && look.outputFile && look.status === "ready") {
      return { kind: "workspace", folder: look.outputFolder, filename: look.outputFile };
    }
    return null;
  }

  function resolveEffectiveSceneSource(scene: PipelineScene): PipelineImageSource | null {
    if (scene.overrideImage) return scene.overrideImage;
    if (scene.mode === "direct") return scene.sourceImage ?? null;
    if (scene.outputFolder && scene.outputFile && scene.status === "ready") {
      return { kind: "workspace", folder: scene.outputFolder, filename: scene.outputFile };
    }
    return null;
  }

  async function submitLooks(
    pipelineId: string,
    options: { lookIds?: string[]; force?: boolean; approvalPolicy?: ApprovalPolicy } = {},
  ): Promise<BatchRecord | null> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");

    const requestedSet = options.lookIds?.length ? new Set(options.lookIds) : null;
    const targets = pipeline.data.looks.filter(look => {
      if (requestedSet) return requestedSet.has(look.id) && !look.useBaseDirectly;
      if (look.useBaseDirectly || look.overrideImage) return false;
      if (options.force) return true;
      return !isLookReady(look);
    });
    if (!targets.length) return null;

    const ensured = await ensurePipelineFolders(pipeline);
    pipeline = ensured.pipeline;
    const { assetsFolder } = ensured;

    const [width, height] = parseSizePair(pipeline.data.lookSize, sizes, [896, 1152]);
    const baseSeed = parseOptionalSeed(pipeline.data.seedText);
    const qwenParams = normalizeParams("qwen", pipeline.data.qwenParams);
    const style = resolvePipelineStyle(pipeline.data.stylePresetId, pipeline.data.customStyleText);
    const batchAssets: BatchAsset[] = [];
    const assetIdMap = new Map<string, string>();
    const prepared: {
      lookId: string;
      name: string;
      refDisplay: string;
      refs: JobReferenceSpec[];
      prompt: string;
      seed: number | null;
    }[] = [];

    for (let i = 0; i < targets.length; i++) {
      const look = targets[i]!;
      const char = pipeline.data.characters.find(c => c.id === look.characterId);
      if (!char?.baseImage) {
        throw Object.assign(
          new Error(`人物造型「${look.name}」所属的基础人物尚未设置参考图，请先在步骤 ① 上传或选择人物图`),
          { status: 400 },
        );
      }
      if (!look.prompt.trim()) {
        throw Object.assign(new Error(`人物造型「${look.name}」的定妆提示词为空，请补充后再生成`), { status: 400 });
      }
      const refs: JobReferenceSpec[] = [
        await resolveImageSource(pipeline, char.baseImage, batchAssets, assetIdMap, `造型「${look.name}」`),
      ];
      if (look.outfitRefImage) {
        refs.push(
          await resolveImageSource(pipeline, look.outfitRefImage, batchAssets, assetIdMap, `造型「${look.name}」服装参考`),
        );
      }
      const primaryRef = refs[0]!;
      const refDisplay = primaryRef.kind === "workspace"
        ? (primaryRef.folder === "." ? primaryRef.filename : `${primaryRef.folder}/${primaryRef.filename}`)
        : primaryRef.filename;
      prepared.push({
        lookId: look.id,
        name: `定妆 · ${char.name} · ${look.name}`,
        refDisplay,
        refs,
        prompt: look.prompt.trim(),
        seed: options.force ? null : (look.seed ?? (baseSeed !== null ? baseSeed + i : null)),
      });
    }

    const diskFiles = await listDirEntriesLower(join(pipeline.workspaceRoot, assetsFolder));
    pipeline = db.getPipeline(pipelineId) ?? pipeline;
    const allocate = createOutputFileAllocator({
      workspaceRoot: pipeline.workspaceRoot,
      folder: assetsFolder,
      diskFiles,
      ownerEntries: [
        ...pipeline.data.looks.map(l => ({
          itemId: l.id,
          filename: l.outputFolder === assetsFolder ? l.outputFile : null,
        })),
        ...pipeline.data.scenes.map(s => ({
          itemId: s.id,
          filename: s.outputFolder === assetsFolder ? s.outputFile : null,
        })),
      ],
    });

    const jobs: BatchJobInput[] = [];
    const links: PipelineJobLink[] = [];
    const replaceJobIds: string[] = [];
    for (const item of prepared) {
      const lookIndex = pipeline.data.looks.findIndex(l => l.id === item.lookId) + 1;
      const freshLook = lookIndex > 0 ? pipeline.data.looks[lookIndex - 1]! : null;
      if (!freshLook) continue;
      const ownFile = freshLook.outputFolder === assetsFolder ? freshLook.outputFile : null;
      const { filename: outFile, reused } = allocate(
        freshLook.id,
        ownFile,
        index => `look_${String(index).padStart(2, "0")}.png`,
        lookIndex,
      );
      const jobId = randomUUID();
      if (reused) replaceJobIds.push(jobId);
      jobs.push({
        id: jobId,
        name: item.name,
        folder: assetsFolder,
        referenceFile: item.refDisplay,
        references: item.refs,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: item.prompt,
        negative: pipeline.data.negative || "",
        seed: item.seed,
        params: qwenParams,
      });
      links.push({ jobId, kind: "look", itemId: freshLook.id });
    }
    if (!jobs.length) return null;

    const batch = getQueue().enqueueBatch({
      workspaceRoot: pipeline.workspaceRoot,
      mode: "storyboard",
      title: `定妆照 · ${pipeline.title} (${jobs.length} 套)`,
      approvalPolicy: options.approvalPolicy ?? "none",
      assets: batchAssets,
      config: {
        outputFolder: assetsFolder,
        ...(replaceJobIds.length ? { replaceOriginal: true, replaceJobIds } : {}),
        pipelineId: pipeline.id,
        pipelineStage: "looks",
        pipelineItems: links,
        ...(style.imagePrompt ? { stylePreset: { id: pipeline.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
        ...(pipeline.data.aiReviewEnabled
          ? { aiReview: { enabled: true, maxRetries: pipeline.data.aiReviewMaxRetries } }
          : {}),
      },
      jobs,
    });

    for (const link of links) {
      const look = pipeline.data.looks.find(l => l.id === link.itemId);
      if (look) {
        look.batchId = batch.id;
        look.jobId = link.jobId;
        look.status = "queued";
        look.error = null;
        look.overrideImage = null;
      }
    }
    if (!pipeline.data.assetBatchIds.includes(batch.id)) {
      pipeline.data.assetBatchIds = [batch.id, ...pipeline.data.assetBatchIds].slice(0, 40);
    }
    updateAndEmit(pipeline);
    return batch;
  }

  async function submitScenes(
    pipelineId: string,
    options: { sceneIds?: string[]; force?: boolean; approvalPolicy?: ApprovalPolicy } = {},
  ): Promise<BatchRecord[]> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");

    const requestedSet = options.sceneIds?.length ? new Set(options.sceneIds) : null;
    const targets = pipeline.data.scenes.filter(scene => {
      if (scene.mode === "direct") return false;
      if (requestedSet) return requestedSet.has(scene.id);
      if (scene.overrideImage) return false;
      if (options.force) return true;
      return !isSceneReady(scene);
    });
    if (!targets.length) return [];

    const ensured = await ensurePipelineFolders(pipeline);
    pipeline = ensured.pipeline;
    const { assetsFolder } = ensured;

    const [width, height] = parseSizePair(pipeline.data.sceneSize || pipeline.data.imageSize, sizes, [1280, 720]);
    const baseSeed = parseOptionalSeed(pipeline.data.seedText);
    const style = resolvePipelineStyle(pipeline.data.stylePresetId, pipeline.data.customStyleText);
    const created: BatchRecord[] = [];

    const kreaTargets = targets.filter(s => s.mode === "krea");
    const qwenTargets = targets.filter(s => s.mode === "qwen");

    for (const scene of kreaTargets) {
      if (!scene.prompt.trim()) {
        throw Object.assign(new Error(`固定场景「${scene.name}」的空镜提示词为空，请补充后再生成`), { status: 400 });
      }
    }

    const qwenBatchAssets: BatchAsset[] = [];
    const qwenAssetIdMap = new Map<string, string>();
    const preparedQwen: {
      sceneId: string;
      name: string;
      refDisplay: string;
      ref: JobReferenceSpec;
      prompt: string;
      seed: number | null;
    }[] = [];

    for (let i = 0; i < qwenTargets.length; i++) {
      const scene = qwenTargets[i]!;
      if (!scene.sourceImage) {
        throw Object.assign(new Error(`场景「${scene.name}」设为 Qwen 底图微调模式，请先上传或选择底图`), { status: 400 });
      }
      if (!scene.prompt.trim()) {
        throw Object.assign(new Error(`场景「${scene.name}」的微调提示词为空，请补充后再生成`), { status: 400 });
      }
      const ref = await resolveImageSource(pipeline, scene.sourceImage, qwenBatchAssets, qwenAssetIdMap, `场景「${scene.name}」底图`);
      const refDisplay = ref.kind === "workspace"
        ? (ref.folder === "." ? ref.filename : `${ref.folder}/${ref.filename}`)
        : ref.filename;
      preparedQwen.push({
        sceneId: scene.id,
        name: `场景微调 · ${scene.name}`,
        refDisplay,
        ref,
        prompt: scene.prompt.trim(),
        seed: options.force ? null : (scene.seed ?? (baseSeed !== null ? baseSeed + i : null)),
      });
    }

    const diskFiles = await listDirEntriesLower(join(pipeline.workspaceRoot, assetsFolder));
    pipeline = db.getPipeline(pipelineId) ?? pipeline;
    const allocate = createOutputFileAllocator({
      workspaceRoot: pipeline.workspaceRoot,
      folder: assetsFolder,
      diskFiles,
      ownerEntries: [
        ...pipeline.data.looks.map(l => ({
          itemId: l.id,
          filename: l.outputFolder === assetsFolder ? l.outputFile : null,
        })),
        ...pipeline.data.scenes.map(s => ({
          itemId: s.id,
          filename: s.outputFolder === assetsFolder ? s.outputFile : null,
        })),
      ],
    });

    if (kreaTargets.length) {
      const kreaParams = normalizeParams("krea", pipeline.data.kreaParams);
      const jobs: BatchJobInput[] = [];
      const links: PipelineJobLink[] = [];
      const replaceJobIds: string[] = [];
      for (let i = 0; i < kreaTargets.length; i++) {
        const scene = kreaTargets[i]!;
        const sceneIdx = pipeline.data.scenes.findIndex(item => item.id === scene.id) + 1;
        const freshScene = sceneIdx > 0 ? pipeline.data.scenes[sceneIdx - 1]! : null;
        if (!freshScene) continue;
        const ownFile = freshScene.outputFolder === assetsFolder ? freshScene.outputFile : null;
        const { filename: outFile, reused } = allocate(
          freshScene.id,
          ownFile,
          index => `scene_${String(index).padStart(2, "0")}.png`,
          sceneIdx,
        );
        const jobId = randomUUID();
        if (reused) replaceJobIds.push(jobId);
        jobs.push({
          id: jobId,
          name: `场景 · ${freshScene.name}`,
          folder: assetsFolder,
          referenceFile: null,
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: freshScene.prompt.trim(),
          negative: "",
          seed: options.force ? null : (freshScene.seed ?? (baseSeed !== null ? baseSeed + i : null)),
          params: kreaParams,
        });
        links.push({ jobId, kind: "scene", itemId: freshScene.id });
      }
      if (jobs.length) {
        const batch = getQueue().enqueueBatch({
          workspaceRoot: pipeline.workspaceRoot,
          mode: "krea",
          title: `固定场景空镜 · ${pipeline.title} (${jobs.length} 处)`,
          approvalPolicy: options.approvalPolicy ?? "none",
          config: {
            outputFolder: assetsFolder,
            ...(replaceJobIds.length ? { replaceOriginal: true, replaceJobIds } : {}),
            pipelineId: pipeline.id,
            pipelineStage: "scenes",
            pipelineItems: links,
            ...(style.imagePrompt ? { stylePreset: { id: pipeline.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
          },
          jobs,
        });
        for (const link of links) {
          const scene = pipeline.data.scenes.find(s => s.id === link.itemId);
          if (scene) {
            scene.batchId = batch.id;
            scene.jobId = link.jobId;
            scene.status = "queued";
            scene.error = null;
            scene.overrideImage = null;
          }
        }
        if (!pipeline.data.assetBatchIds.includes(batch.id)) {
          pipeline.data.assetBatchIds = [batch.id, ...pipeline.data.assetBatchIds].slice(0, 40);
        }
        created.push(batch);
      }
    }

    if (preparedQwen.length) {
      const qwenParams = normalizeParams("qwen", pipeline.data.qwenParams);
      const jobs: BatchJobInput[] = [];
      const links: PipelineJobLink[] = [];
      const replaceJobIds: string[] = [];

      for (const item of preparedQwen) {
        const sceneIdx = pipeline.data.scenes.findIndex(s => s.id === item.sceneId) + 1;
        const freshScene = sceneIdx > 0 ? pipeline.data.scenes[sceneIdx - 1]! : null;
        if (!freshScene) continue;
        const ownFile = freshScene.outputFolder === assetsFolder ? freshScene.outputFile : null;
        const { filename: outFile, reused } = allocate(
          freshScene.id,
          ownFile,
          index => `scene_${String(index).padStart(2, "0")}.png`,
          sceneIdx,
        );
        const jobId = randomUUID();
        if (reused) replaceJobIds.push(jobId);
        jobs.push({
          id: jobId,
          name: item.name,
          folder: assetsFolder,
          referenceFile: item.refDisplay,
          references: [item.ref],
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: item.prompt,
          negative: pipeline.data.negative || "",
          seed: item.seed,
          params: qwenParams,
        });
        links.push({ jobId, kind: "scene", itemId: freshScene.id });
      }

      if (jobs.length) {
        const batch = getQueue().enqueueBatch({
          workspaceRoot: pipeline.workspaceRoot,
          mode: "storyboard",
          title: `固定场景微调 · ${pipeline.title} (${jobs.length} 处)`,
          approvalPolicy: options.approvalPolicy ?? "none",
          assets: qwenBatchAssets,
          config: {
            outputFolder: assetsFolder,
            ...(replaceJobIds.length ? { replaceOriginal: true, replaceJobIds } : {}),
            pipelineId: pipeline.id,
            pipelineStage: "scenes",
            pipelineItems: links,
            ...(style.imagePrompt ? { stylePreset: { id: pipeline.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
            ...(pipeline.data.aiReviewEnabled
              ? { aiReview: { enabled: true, maxRetries: pipeline.data.aiReviewMaxRetries } }
              : {}),
          },
          jobs,
        });
        for (const link of links) {
          const scene = pipeline.data.scenes.find(s => s.id === link.itemId);
          if (scene) {
            scene.batchId = batch.id;
            scene.jobId = link.jobId;
            scene.status = "queued";
            scene.error = null;
            scene.overrideImage = null;
          }
        }
        if (!pipeline.data.assetBatchIds.includes(batch.id)) {
          pipeline.data.assetBatchIds = [batch.id, ...pipeline.data.assetBatchIds].slice(0, 40);
        }
        created.push(batch);
      }
    }

    if (created.length) updateAndEmit(pipeline);
    return created;
  }

  async function submitAssets(
    pipelineId: string,
    options: { lookIds?: string[]; sceneIds?: string[]; force?: boolean } = {},
  ): Promise<BatchRecord[]> {
    const batches: BatchRecord[] = [];
    const onlyScenes = Boolean(options.sceneIds?.length && !options.lookIds?.length);
    const onlyLooks = Boolean(options.lookIds?.length && !options.sceneIds?.length);
    if (!onlyScenes) {
      const lookBatch = await submitLooks(pipelineId, { lookIds: options.lookIds, force: options.force });
      if (lookBatch) batches.push(lookBatch);
    }
    if (!onlyLooks) {
      const sceneBatches = await submitScenes(pipelineId, { sceneIds: options.sceneIds, force: options.force });
      batches.push(...sceneBatches);
    }
    return batches;
  }

  async function submitShots(
    pipelineId: string,
    options: { shotIds?: string[]; force?: boolean; approvalPolicy?: ApprovalPolicy; rerollSeed?: boolean } = {},
  ): Promise<BatchRecord | null> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    if (!pipeline.data.shots.length) {
      throw Object.assign(new Error("分镜列表为空，请先完成脚本策划或手动添加分镜"), { status: 400 });
    }

    const requestedSet = options.shotIds?.length ? new Set(options.shotIds) : null;
    const targets = pipeline.data.shots.filter(shot => {
      if (requestedSet) return requestedSet.has(shot.id);
      if (options.force) return true;
      return !isShotReady(shot);
    });
    if (!targets.length) return null;

    const ensured = await ensurePipelineFolders(pipeline);
    pipeline = ensured.pipeline;
    const { outputFolder } = ensured;

    const [width, height] = parseSizePair(pipeline.data.imageSize, sizes, [1280, 720]);
    const baseSeed = parseOptionalSeed(pipeline.data.seedText);
    const qwenParams = normalizeParams("qwen", pipeline.data.qwenParams);
    const style = resolvePipelineStyle(pipeline.data.stylePresetId, pipeline.data.customStyleText);
    const pad = pipeline.data.shots.length >= 100 ? 3 : 2;
    const batchAssets: BatchAsset[] = [];
    const assetIdMap = new Map<string, string>();
    const prepared: {
      shotId: string;
      name: string;
      refDisplay: string;
      resolvedRefs: JobReferenceSpec[];
      prompt: string;
      seed: number | null;
    }[] = [];

    for (let i = 0; i < targets.length; i++) {
      const shot = targets[i]!;
      const shotOrder = pipeline.data.shots.findIndex(item => item.id === shot.id) + 1;
      const seqLabel = String(shotOrder).padStart(pad, "0");
      if (!shot.prompt.trim()) {
        throw Object.assign(new Error(`${shot.name || `第 ${seqLabel} 镜`}：分镜提示词为空`), { status: 400 });
      }
      if (!shot.refs.length || shot.refs.length > 3) {
        throw Object.assign(new Error(`${shot.name || `第 ${seqLabel} 镜`}：需要绑定 1 至 3 张参考图（定妆/场景/图片）`), { status: 400 });
      }

      const resolvedRefs: JobReferenceSpec[] = [];
      for (const binding of shot.refs) {
        if (binding.kind === "look") {
          const look = pipeline.data.looks.find(l => l.id === binding.lookId);
          if (!look) {
            throw Object.assign(new Error(`${shot.name}：引用的角色造型不存在，请重新选择`), { status: 400 });
          }
          const src = resolveEffectiveLookSource(pipeline, look);
          if (!src) {
            throw Object.assign(
              new Error(`${shot.name}：引用的定妆照「${look.name}」尚未就绪，请先在「② 定妆与定景」生成或上传`),
              { status: 400 },
            );
          }
          resolvedRefs.push(await resolveImageSource(pipeline, src, batchAssets, assetIdMap, `${shot.name} · ${look.name}`));
        } else if (binding.kind === "scene") {
          const scene = pipeline.data.scenes.find(s => s.id === binding.sceneId);
          if (!scene) {
            throw Object.assign(new Error(`${shot.name}：引用的固定场景不存在，请重新选择`), { status: 400 });
          }
          const src = resolveEffectiveSceneSource(scene);
          if (!src) {
            throw Object.assign(
              new Error(`${shot.name}：引用的固定场景「${scene.name}」尚未就绪，请先在「② 定妆与定景」生成或上传`),
              { status: 400 },
            );
          }
          resolvedRefs.push(await resolveImageSource(pipeline, src, batchAssets, assetIdMap, `${shot.name} · ${scene.name}`));
        } else {
          resolvedRefs.push(await resolveImageSource(pipeline, binding.source, batchAssets, assetIdMap, `${shot.name} · 自定义图`));
        }
      }

      const primaryRef = resolvedRefs[0]!;
      const refDisplay = primaryRef.kind === "workspace"
        ? (primaryRef.folder === "." ? primaryRef.filename : `${primaryRef.folder}/${primaryRef.filename}`)
        : primaryRef.filename;
      prepared.push({
        shotId: shot.id,
        name: shot.name || `第 ${seqLabel} 镜`,
        refDisplay,
        resolvedRefs,
        prompt: shot.prompt.trim(),
        seed: (options.rerollSeed || options.force) ? null : (shot.seed ?? (baseSeed !== null ? baseSeed + shotOrder - 1 : null)),
      });
    }

    const diskFiles = await listDirEntriesLower(join(pipeline.workspaceRoot, outputFolder));
    pipeline = db.getPipeline(pipelineId) ?? pipeline;
    const allocate = createOutputFileAllocator({
      workspaceRoot: pipeline.workspaceRoot,
      folder: outputFolder,
      diskFiles,
      ownerEntries: pipeline.data.shots.map(s => ({
        itemId: s.id,
        filename: s.outputFolder === outputFolder ? s.outputFile : null,
      })),
    });

    const jobs: BatchJobInput[] = [];
    const links: PipelineJobLink[] = [];
    const replaceJobIds: string[] = [];
    for (const item of prepared) {
      const shotOrder = pipeline.data.shots.findIndex(s => s.id === item.shotId) + 1;
      const freshShot = shotOrder > 0 ? pipeline.data.shots[shotOrder - 1]! : null;
      if (!freshShot) continue;
      const ownFile = freshShot.outputFolder === outputFolder ? freshShot.outputFile : null;
      const { filename: outFile, reused } = allocate(
        freshShot.id,
        ownFile,
        index => `${String(index).padStart(pad, "0")}.png`,
        shotOrder,
      );
      const jobId = randomUUID();
      if (reused) replaceJobIds.push(jobId);
      jobs.push({
        id: jobId,
        name: item.name,
        folder: outputFolder,
        referenceFile: item.refDisplay,
        references: item.resolvedRefs,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: item.prompt,
        negative: pipeline.data.negative || "",
        seed: item.seed,
        params: qwenParams,
      });
      links.push({ jobId, kind: "shot", itemId: freshShot.id });
    }
    if (!jobs.length) return null;

    const policy = options.approvalPolicy ?? (jobs.length === 1 ? "none" : pipeline.data.approvalPolicy);
    const reviewAiConfig = pipeline.data.aiReviewEnabled
      ? getAiRuntime({ pipelineId: pipeline.id, purpose: "vision" }).config
      : undefined;
    const batch = getQueue().enqueueBatch({
      workspaceRoot: pipeline.workspaceRoot,
      mode: "storyboard",
      title: `分镜画面 · ${pipeline.title} (${jobs.length} 镜)`,
      approvalPolicy: policy,
      assets: batchAssets,
      config: {
        outputFolder,
        ...(replaceJobIds.length ? { replaceOriginal: true, replaceJobIds } : {}),
        pipelineId: pipeline.id,
        pipelineStage: "shots",
        pipelineItems: links,
        ...(style.imagePrompt ? { stylePreset: { id: pipeline.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
        ...(pipeline.data.aiReviewEnabled
          ? { aiReview: { enabled: true, maxRetries: pipeline.data.aiReviewMaxRetries } }
          : {}),
        ...(reviewAiConfig ? { aiConfig: reviewAiConfig } : {}),
      },
      jobs,
    });

    for (const link of links) {
      const shot = pipeline.data.shots.find(s => s.id === link.itemId);
      if (shot) {
        shot.batchId = batch.id;
        shot.jobId = link.jobId;
        shot.status = "queued";
        shot.error = null;
      }
    }
    if (!pipeline.data.storyboardBatchIds.includes(batch.id)) {
      pipeline.data.storyboardBatchIds = [batch.id, ...pipeline.data.storyboardBatchIds].slice(0, 40);
    }
    updateAndEmit(pipeline);
    return batch;
  }

  function resolveEffectiveFirstFrame(globalFirstFrame: boolean, mode?: ShotFirstFrameMode): boolean {
    if (mode === "lock") return true;
    if (mode === "free") return false;
    return globalFirstFrame;
  }

  function transitionDirective(type?: ShotTransitionType): string {
    if (type === "flashWhite") return "闪白转场（本镜最后 0.5~0.8 秒画面需向刺眼白光/过曝推满，自然衔接下一镜闪白切入）";
    if (type === "fadeBlack") return "短黑场过渡（本镜结尾情绪或光线自然沉暗收束，衔接下一镜）";
    if (type === "dissolve") return "短叠化过渡（本镜结尾动作与运镜柔和延展，便于叠化切入下一镜）";
    return "常规动作硬切（Cut on Action，本镜最后 0.6~1.0 秒须在动作、转身、视线或光效推进的动势中直接切出，严禁静止停稳发呆）";
  }

  function extractH3EndingSnippet(h3Prompt: string): string {
    const trimmed = h3Prompt.trim();
    if (!trimmed) return "";
    const detailMatch = trimmed.match(/detailed_description\s*:([\s\S]*?)(?:\n\s*overall_soundscape\s*:|$)/i);
    const body = (detailMatch?.[1] ?? trimmed).replace(/\s+/g, " ").trim();
    if (body.length <= 260) return body;
    return `…${body.slice(-260)}`;
  }

  function formatDirectingBlock(
    directing: PipelineVideoDirecting | null | undefined,
    audio: boolean,
    multiClipConcat: boolean,
  ): string {
    const lines: string[] = [];
    if (directing?.pacingSummary) {
      lines.push(`- 整体节奏与剪辑思路：${directing.pacingSummary}`);
    }
    if (audio && directing?.voiceAnchors?.length) {
      lines.push(
        `- 全集角色说话人编号与固定音色表（跨镜必须严格沿用，不得更改编号或音色）：\n${directing.voiceAnchors.map(v => `  * (${v.speakerId}) ${v.character}：${v.voiceStyle || "保持一致音色"}`).join("\n")}`,
      );
    }
    if (audio && directing?.sceneSoundscapes?.length) {
      lines.push(
        `- 全集分场环境底噪表（同一场景相邻镜头必须沿用一致底噪，避免拼接听感断层）：\n${directing.sceneSoundscapes.map(s => `  * ${s.scene}：${s.soundscape}`).join("\n")}`,
      );
    }
    if (!audio) {
      lines.push("- 配乐与音轨策略：静音模式，overall_soundscape 与 non_diegetic_music 均填 N/A。");
    } else if (multiClipConcat) {
      lines.push(`- 全集配乐策略：${directing?.musicPolicy || "N/A（多段拼接模式严禁各段自造随机 BGM，non_diegetic_music 必须严格填 N/A）"}`);
    } else if (directing?.musicPolicy) {
      lines.push(`- 全集配乐策略：${directing.musicPolicy}`);
    }
    return lines.length ? `【全集视频导演统筹规范（必须严格执行）】\n${lines.join("\n")}` : "";
  }

  function resolveShotSceneName(pipeline: VideoPipelineRecord, shot: PipelineShot): string {
    const sceneRef = shot.refs.find(r => r.kind === "scene");
    if (!sceneRef || sceneRef.kind !== "scene") return "";
    return pipeline.data.scenes.find(s => s.id === sceneRef.sceneId)?.name || "";
  }

  async function loadShotVisionImages(
    pipeline: VideoPipelineRecord,
    shots: PipelineShot[],
    signal?: AbortSignal,
    maxCount = 12,
  ): Promise<{ shotIndex: number; label: string; mimeType: string; bytes: Uint8Array }[]> {
    if (pipeline.data.visualDirectingEnabled === false) return [];
    const results: { shotIndex: number; label: string; mimeType: string; bytes: Uint8Array }[] = [];
    for (let i = 0; i < Math.min(shots.length, maxCount); i++) {
      const shot = shots[i]!;
      if (!shot.outputFolder || !shot.outputFile) continue;
      try {
        const filePath = await resourcePath(pipeline.workspaceRoot, shot.outputFolder, shot.outputFile);
        const bytes = await readFile(filePath, { signal });
        if (!bytes.byteLength) continue;
        results.push({
          shotIndex: i + 1,
          label: `<Picture ${i + 1}> · ${shot.name}`,
          mimeType: imageMime(shot.outputFile) || "image/png",
          bytes,
        });
      } catch {
        // 个别文件缺失时忽略，继续用文字描述
      }
    }
    return results;
  }

  async function runVideoDirecting(
    pipelineId: string,
    targets: PipelineShot[],
    options: { multiClipConcat: boolean; rebuildGroups: boolean },
    signal?: AbortSignal,
  ): Promise<VideoPipelineRecord> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const audio = pipeline.data.h3Params.audio !== false;
    const shotImages = await loadShotVisionImages(pipeline, targets, signal, 12);
    const aiRuntime = getAiRuntime({
      pipelineId: pipeline.id,
      purpose: shotImages.length > 0 ? "vision" : "text",
    });

    const directed = await planVideoDirecting(
      {
        title: pipeline.title,
        script: pipeline.data.script,
        styleLabel: videoStyle.label,
        stylePrompt: videoStyle.videoPrompt,
        audio,
        multiClipConcat: options.multiClipConcat,
        characters: pipeline.data.characters.map(c => ({ name: c.name, description: c.description })),
        shots: targets.map(shot => ({
          name: shot.name,
          prompt: shot.prompt,
          videoMotion: shot.videoMotion,
          durationSec: shot.durationSec,
          sceneName: resolveShotSceneName(pipeline!, shot),
        })),
        shotImages: shotImages.map(item => ({
          shotIndex: item.shotIndex,
          mimeType: item.mimeType,
          bytes: item.bytes,
        })),
      },
      {
        config: aiRuntime.config,
        apiKey: aiRuntime.apiKey,
        signal,
      },
    );

    pipeline = db.getPipeline(pipelineId) ?? pipeline;
    pipeline.data.videoDirecting = {
      pacingSummary: directed.pacingSummary,
      musicPolicy: directed.musicPolicy,
      voiceAnchors: directed.voiceAnchors,
      sceneSoundscapes: directed.sceneSoundscapes,
      updatedAt: Date.now(),
    };

    targets.forEach((target, idx) => {
      const planShot = directed.shots[idx];
      const liveShot = pipeline!.data.shots.find(s => s.id === target.id);
      if (!planShot || !liveShot) return;
      liveShot.durationSec = planShot.durationSec;
      liveShot.entryCue = planShot.entryCue;
      liveShot.exitCue = planShot.exitCue;
      liveShot.transitionOut = planShot.transitionOut;
      liveShot.firstFrameMode = planShot.firstFrameMode;
    });

    if (options.rebuildGroups || !pipeline.data.videoGroups?.length) {
      const prevGroups = pipeline.data.videoGroups ?? [];
      const nextGroups: PipelineVideoGroup[] = directed.groups.map(g => {
        const shotIds = g.shotIndices
          .map(index => targets[index - 1]?.id)
          .filter((id): id is string => Boolean(id));
        const signature = shotIds.join(",");
        const existing = prevGroups.find(item => item.shotIds.join(",") === signature);
        return {
          id: existing?.id || randomUUID(),
          name: g.name,
          shotIds,
          durationSec: g.durationSec,
          transitionOut: g.transitionOut,
          firstFrameMode: g.firstFrameMode,
          h3Prompt: existing?.h3Prompt || "",
          h3PromptDurationMs: existing?.h3PromptDurationMs ?? null,
          videoBatchId: existing?.videoBatchId ?? null,
          videoJobId: existing?.videoJobId ?? null,
          videoOutputFolder: existing?.videoOutputFolder ?? null,
          videoOutputFile: existing?.videoOutputFile ?? null,
          videoUpdatedAt: existing?.videoUpdatedAt ?? null,
        };
      }).filter(g => g.shotIds.length > 0);
      pipeline.data.videoGroups = nextGroups;
    }

    return updateAndEmit(pipeline);
  }

  function buildSingleH3Request(
    pipeline: VideoPipelineRecord,
    shot: PipelineShot,
    idx: number,
    orderedShots: PipelineShot[],
  ): string {
    const prev = idx > 0 ? orderedShots[idx - 1] ?? null : null;
    const next = idx < orderedShots.length - 1 ? orderedShots[idx + 1] ?? null : null;
    const isLast = !next;
    const requestedSeconds = shot.durationSec || Number(pipeline.data.h3Params.seconds) || 5;
    const aligned = resolveH3AlignedTiming(requestedSeconds);
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const firstFrame = resolveEffectiveFirstFrame(Boolean(pipeline.data.h3Params.firstFrame), shot.firstFrameMode);
    const audio = pipeline.data.h3Params.audio !== false;
    const cleanVisual = sanitizeShotPromptForH3(shot.prompt);
    const sceneName = resolveShotSceneName(pipeline, shot);

    const lines: string[] = [
      `目标视频时长：设定 ${requestedSeconds} 秒 → H3 实际渲染 ${aligned.frames} 帧（精确时长 **${aligned.actualSeconds.toFixed(2)} 秒**，24 fps）。时间轴节点请精准覆盖 00:00.000 至 ${formatSecTimestamp(aligned.actualSeconds)}，末段动作写满到最后 0.2 秒，避免尾帧空转定格。`,
      `参考图硬约束：本次单镜头仅上传 **1 张**已合成好的完整分镜图，即 <Picture 1>（文件 ${shot.outputFile}）。画面中的全部人物与环境都位于 <Picture 1> 中，严禁在任何段落中编写 <Picture 2> 或 <Picture 3>！`,
      `参考图模式：${firstFrame ? "固定分镜图为首帧（第 0 帧即当前分镜构图与姿态，动作和运镜需从定格画面自然启动延伸，勿开场硬切）" : "自由起势参考模式（分镜图作为 <Picture 1> 人物、服装与构图参考，前 0.5 秒可自然演出承接上一镜的起势动作再切入主姿态）"}。`,
      "语言硬约束：整条 H3 视频提示词（6 个段落）一律使用自然英文书写，中文仅允许出现在 <d>[Chinese] 台词内容</d> 标签内部！严禁在 <d> 前面、</d> 后面或标签外任何位置出现中文字符或中文全角标点（防止视频模型将标签外中文误识别为对白输出）。",
      `音轨设置：${audio
        ? "开启音轨，请用英文写出贴合画面的环境音效与动作音效；支持按剧情与人物情绪加入简短自然对白，统一用 (S1): <d>[Chinese] 台词内容</d>（说话人编号严格服从全集音色锚点表；本镜最多一句、不超过约 5 字/秒；<d> 前面的音色语气起势与 </d> 后面的收尾动作、闭唇状态及后续描写全部使用英文，如 speaks softly in a warm young female voice (S1): <d>[Chinese] 台词内容</d> After speaking, <Subject 1> lowers her gaze and closes her lips tightly, with no further speech.；无对白则用英文写 No dialogue, lips remain closed throughout.）"
        : "静音模式，不要添加 <d></d> 对白，正文全部用英文并明确写 No dialogue, lips remain closed throughout.，overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
    ];
    if (videoStyle.videoPrompt) {
      lines.push(`【视频拍摄与画面风格预设：${videoStyle.label}】\n请严格贯彻以下风格与声场基调：${videoStyle.videoPrompt}`);
    }
    const directingBlock = formatDirectingBlock(pipeline.data.videoDirecting, audio, true);
    if (directingBlock) lines.push(directingBlock);
    if (pipeline.data.script.trim()) {
      lines.push(`整体剧情脚本参考：\n${pipeline.data.script.trim().slice(0, 1800)}`);
    }

    lines.push(
      `【当前镜头（第 ${idx + 1} / ${orderedShots.length} 镜 · ${shot.name}${sceneName ? ` · 场景：${sceneName}` : ""}${isLast ? " · 全集最后一镜" : ""}）】\n分镜静态画面描述（已整合为单张 <Picture 1>）：\n${cleanVisual}`,
    );
    if (shot.videoMotion.trim()) {
      lines.push(`导演动态与台词规划（保留原有台词并落实进运镜与动作）：\n${shot.videoMotion.trim()}`);
    }

    const continuityLines: string[] = [];
    if (shot.entryCue?.trim()) continuityLines.push(`- 本镜入画承接：${shot.entryCue.trim()}`);
    if (shot.exitCue?.trim()) {
      continuityLines.push(`- 本镜结尾递出（最后 0.6~1.2 秒必须演出）：${shot.exitCue.trim()}`);
    }
    if (!isLast) {
      continuityLines.push(`- 切往下一镜方式：${transitionDirective(shot.transitionOut)}`);
    } else {
      continuityLines.push("- 全集收尾：本镜为最后一镜，可平稳收束情绪并留出结尾余韵。");
    }
    lines.push(`【本镜剪辑衔接指令（重中之重）】\n${continuityLines.join("\n")}`);

    if (prev) {
      const prevEnding = extractH3EndingSnippet(prev.h3Prompt);
      const prevLines = [
        `上一镜（${prev.name}）动态规划：${prev.videoMotion.trim() || sanitizeShotPromptForH3(prev.prompt).slice(0, 140)}`,
      ];
      if (prev.exitCue?.trim()) prevLines.push(`上一镜出画递出：${prev.exitCue.trim()}`);
      if (prevEnding) prevLines.push(`上一镜实际已写结尾动作（本镜开头务必顺畅承接）：${prevEnding}`);
      lines.push(`【上一镜衔接参考】\n${prevLines.join("\n")}`);
    }
    if (next) {
      const nextLines = [
        `下一镜（${next.name}）核心静态画面：${sanitizeShotPromptForH3(next.prompt).slice(0, 220)}`,
      ];
      if (next.videoMotion.trim()) nextLines.push(`下一镜动态与台词：${next.videoMotion.trim()}`);
      if (next.entryCue?.trim()) nextLines.push(`下一镜入画要求：${next.entryCue.trim()}`);
      lines.push(`【下一镜衔接目标（本镜结尾动作绝不能与下一镜开头矛盾）】\n${nextLines.join("\n")}`);
    }

    lines.push(`请为当前镜头生成 1 条严格符合 H3 6 段规范、仅引用 <Picture 1>、总时长精确覆盖至 ${formatSecTimestamp(aligned.actualSeconds)} 的视频提示词。`);
    return lines.join("\n\n");
  }

  function buildMergedH3Request(
    pipeline: VideoPipelineRecord,
    targets: PipelineShot[],
    options: {
      totalSeconds?: number;
      firstFrameMode?: ShotFirstFrameMode;
      multiClipConcat?: boolean;
      groupLabel?: string;
      groupIndex?: number;
      totalGroups?: number;
      transitionOut?: ShotTransitionType;
      prevContext?: string;
      nextContext?: string;
    } = {},
  ): string {
    const sumShotSec = targets.reduce((sum, s) => sum + (s.durationSec || 4), 0);
    const requestedTotal = options.totalSeconds
      ?? (Number(pipeline.data.h3Params.seconds) || Math.min(20, Math.max(5, sumShotSec)));
    const aligned = resolveH3AlignedTiming(Math.min(20, Math.max(2, requestedTotal)));
    const totalSeconds = aligned.actualSeconds;
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const firstFrame = resolveEffectiveFirstFrame(Boolean(pipeline.data.h3Params.firstFrame), options.firstFrameMode);
    const audio = pipeline.data.h3Params.audio !== false;
    const multiClipConcat = Boolean(options.multiClipConcat);
    const isLastSegment = options.groupIndex === undefined || options.totalGroups === undefined || options.groupIndex >= options.totalGroups - 1;
    const totalWeight = targets.reduce((sum, s) => sum + (s.durationSec || 4), 0) || targets.length;
    let cursor = 0;

    const lines: string[] = [
      `${options.groupLabel ? `【当前场次分组：${options.groupLabel}（第 ${(options.groupIndex ?? 0) + 1} / ${options.totalGroups ?? 1} 场）】\n` : ""}目标视频总时长：设定 ${requestedTotal} 秒 → H3 实际渲染 ${aligned.frames} 帧（精确时长 **${totalSeconds.toFixed(2)} 秒**，24 fps），共 ${targets.length} 个连续分镜。`,
      `参考图与镜头一一对应：将依次上传 ${targets.length} 张完整分镜图作为 <Picture 1> 至 <Picture ${targets.length}>（每张图已包含该镜人物与场景，严禁引用大于 ${targets.length} 的图片编号）。`,
      `首帧设置：${firstFrame ? "固定 <Picture 1> 为第 0 帧首帧，[Shot 1] 必须从 <Picture 1> 的定格画面自然启动延伸，勿开场硬切" : "全部参考图作为角色、构图与场景参考，[Shot 1] 可自然起势进入主构图"}。`,
      "语言硬约束：整条多镜头 H3 视频提示词（6 个段落）一律使用自然英文书写，中文仅允许出现在 <d>[Chinese] 台词内容</d> 标签内部！严禁在 <d> 前面、</d> 后面或标签外任何位置出现中文字符或中文全角标点（防止视频模型将标签外中文误识别为对白输出）。",
      `音轨设置：${audio
        ? "开启音轨，请用英文编写随镜头切换自然过渡的环境音效与动作音效；支持按剧情和人物情绪加入简短自然对白，统一用 (S1): <d>[Chinese] 台词内容</d>（说话人编号严格服从全集音色锚点表；每镜最多一句、不超过约 5 字/秒；<d> 前面的音色语气起势与 </d> 后面的收尾动作、闭唇状态及后续描写全部使用英文，如 speaks softly in a warm young female voice (S1): <d>[Chinese] 台词内容</d> After speaking, <Subject 1> lowers her gaze and closes her lips tightly, with no further speech.；无对白镜头用英文写 No dialogue, lips remain closed throughout.）"
        : "静音模式，不要添加 <d></d> 对白，各镜全部用英文并明确写 No dialogue, lips remain closed throughout.，overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
    ];
    if (videoStyle.videoPrompt) {
      lines.push(`【视频拍摄与画面风格预设：${videoStyle.label}】\n请严格贯彻以下风格与声场基调：${videoStyle.videoPrompt}`);
    }
    const directingBlock = formatDirectingBlock(pipeline.data.videoDirecting, audio, multiClipConcat);
    if (directingBlock) lines.push(directingBlock);
    if (pipeline.data.script.trim()) {
      lines.push(`整体剧情脚本文本：\n${pipeline.data.script.trim().slice(0, 2200)}`);
    }
    if (options.prevContext) {
      lines.push(`【上一场次结尾承接】\n${options.prevContext}`);
    }

    const shotBlocks = targets.map((shot, i) => {
      const span = ((shot.durationSec || 4) / totalWeight) * totalSeconds;
      const start = formatSecTimestamp(cursor);
      cursor = i === targets.length - 1 ? totalSeconds : cursor + span;
      const end = formatSecTimestamp(cursor);
      const cleanVisual = sanitizeShotPromptForH3(shot.prompt);
      const parts = [
        `[Shot ${i + 1}]（时间范围 ${start} - ${end}，对应参考图 <Picture ${i + 1}>，文件 ${shot.outputFile}）：`,
        `画面：${cleanVisual}`,
      ];
      if (shot.videoMotion.trim()) parts.push(`动作与台词规划：${shot.videoMotion.trim()}`);
      if (shot.entryCue?.trim()) parts.push(`入画承接：${shot.entryCue.trim()}`);
      if (shot.exitCue?.trim()) parts.push(`出画递出：${shot.exitCue.trim()}`);
      if (i < targets.length - 1 && shot.transitionOut && shot.transitionOut !== "cut") {
        parts.push(`切往下一镜：${transitionDirective(shot.transitionOut)}`);
      }
      return parts.join("\n");
    });
    lines.push(`分镜列表（请按顺序全部编排进 detailed_description 的连续时间轴中，采用动作中剪辑，杜绝镜尾停顿发呆）：\n\n${shotBlocks.join("\n\n")}`);

    if (!isLastSegment) {
      const tailNotes = [
        `本场次结束后将切往下一场次：${transitionDirective(options.transitionOut)}`,
      ];
      if (options.nextContext) tailNotes.push(`下一场次开场预告：${options.nextContext}`);
      lines.push(`【本场次结尾衔接要求】\n${tailNotes.join("\n")}`);
    }

    lines.push(`请输出 1 条完整的多镜头 H3 结构化提示词，总时长严格覆盖 00:00.000 至 ${formatSecTimestamp(totalSeconds)}。`);
    return lines.join("\n\n");
  }

  function resolveValidGroups(pipeline: VideoPipelineRecord, readyShots: PipelineShot[]): PipelineVideoGroup[] {
    const readyMap = new Map(readyShots.map(s => [s.id, s]));
    return (pipeline.data.videoGroups ?? [])
      .map(g => ({ ...g, shotIds: g.shotIds.filter(id => readyMap.has(id)) }))
      .filter(g => g.shotIds.length > 0 && g.shotIds.length <= 9);
  }

  async function generateVideoPrompts(
    pipelineId: string,
    options: {
      mode?: PipelineVideoMode;
      shotIds?: string[];
      groupIds?: string[];
      overwrite?: boolean;
      replanDirecting?: boolean;
      h3SingleSystemPrompt?: string;
      h3MultiSystemPrompt?: string;
    } = {},
    signal?: AbortSignal,
  ): Promise<VideoPipelineRecord> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    const mode = options.mode ?? pipeline.data.videoMode;
    const textAiRuntime = getAiRuntime({ pipelineId: pipeline.id, purpose: "text" });
    const visionAiRuntime = getAiRuntime({ pipelineId: pipeline.id, purpose: "vision" });
    const singleSys = options.h3SingleSystemPrompt?.trim()
      || db.listRecipes("h3_single_system").find(r => r.isDefault)?.prompt
      || defaultH3SystemPrompt;
    const multiSys = options.h3MultiSystemPrompt?.trim()
      || db.listRecipes("h3_multi_system").find(r => r.isDefault)?.prompt
      || defaultH3MultiShotSystemPrompt;

    const readyShots = pipeline.data.shots.filter(isShotReady);
    const selectedReady = readyShots.filter(s => s.selectedForVideo !== false);
    const baseTargets = selectedReady.length ? selectedReady : readyShots;

    if (!baseTargets.length) {
      throw Object.assign(new Error("请先在「③ 分镜画面」生成至少 1 张分镜图"), { status: 400 });
    }

    if (mode === "merged") {
      if (baseTargets.length > 9) {
        throw Object.assign(new Error(`H3 多镜直出最多支持 9 张分镜图（当前勾选 ${baseTargets.length} 镜），请减少勾选或改用逐镜/场次分组模式`), { status: 400 });
      }
      if (!options.overwrite && !options.replanDirecting && pipeline.data.mergedH3Prompt.trim()) {
        return pipeline;
      }
      if (baseTargets.length >= 2 && (options.replanDirecting || !pipeline.data.videoDirecting)) {
        pipeline = await runVideoDirecting(
          pipelineId,
          baseTargets,
          { multiClipConcat: false, rebuildGroups: !pipeline.data.videoGroups?.length },
          signal,
        );
      }
      const freshReady = pipeline.data.shots.filter(isShotReady);
      const freshSelected = freshReady.filter(s => s.selectedForVideo !== false);
      const mergedTargets = freshSelected.length ? freshSelected : freshReady;
      const started = Date.now();
      const reqText = buildMergedH3Request(pipeline, mergedTargets, { multiClipConcat: false });
      const mergedImages = await loadShotVisionImages(pipeline, mergedTargets, signal, 9);
      const activeAi = mergedImages.length ? visionAiRuntime : textAiRuntime;
      const prompts = await draftPrompts(reqText, 1, {
        systemPrompt: multiSys,
        config: activeAi.config,
        apiKey: activeAi.apiKey,
        signal,
        ...(mergedImages.length ? { images: mergedImages } : {}),
      });
      const text = prompts[0]?.trim();
      if (!text) throw Object.assign(new Error("生成的 H3 多镜提示词为空，请重试"), { status: 502 });
      pipeline = db.getPipeline(pipelineId) ?? pipeline;
      pipeline.data.mergedH3Prompt = text;
      pipeline.data.mergedH3PromptDurationMs = Math.max(0, Date.now() - started);
      return updateAndEmit(pipeline);
    }

    if (mode === "grouped") {
      const groupReqSet = options.groupIds?.length ? new Set(options.groupIds) : null;
      const existingGroups = resolveValidGroups(pipeline, baseTargets);
      const coversAllSelected = existingGroups.length > 0
        && existingGroups.reduce((acc, g) => acc + g.shotIds.length, 0) === baseTargets.length;
      const shouldDirect = !groupReqSet
        && (options.replanDirecting || !coversAllSelected || !pipeline.data.videoDirecting || Boolean(options.overwrite));

      if (shouldDirect) {
        pipeline = await runVideoDirecting(
          pipelineId,
          baseTargets,
          { multiClipConcat: true, rebuildGroups: options.replanDirecting || !coversAllSelected || Boolean(options.overwrite) },
          signal,
        );
      }

      const freshReady = pipeline.data.shots.filter(isShotReady);
      const shotById = new Map(freshReady.map(s => [s.id, s]));
      const allGroups = resolveValidGroups(pipeline, freshReady);
      if (!allGroups.length) {
        throw Object.assign(new Error("未能生成有效的场次分组，请重试"), { status: 400 });
      }
      const targetGroups = (groupReqSet ? allGroups.filter(g => groupReqSet.has(g.id)) : allGroups)
        .filter(g => options.overwrite || options.replanDirecting || !g.h3Prompt.trim());

      for (const group of targetGroups) {
        signal?.throwIfAborted();
        pipeline = db.getPipeline(pipelineId) ?? pipeline;
        const freshGroups = resolveValidGroups(pipeline, pipeline.data.shots.filter(isShotReady));
        const gIdx = freshGroups.findIndex(g => g.id === group.id);
        if (gIdx < 0) continue;
        const curGroup = freshGroups[gIdx]!;
        const groupShots = curGroup.shotIds.map(id => shotById.get(id)).filter((s): s is PipelineShot => Boolean(s));
        if (!groupShots.length) continue;

        const prevGroup = gIdx > 0 ? freshGroups[gIdx - 1] : null;
        const nextGroup = gIdx < freshGroups.length - 1 ? freshGroups[gIdx + 1] : null;
        const prevEnding = prevGroup ? extractH3EndingSnippet(prevGroup.h3Prompt) : "";
        const prevLastShot = prevGroup?.shotIds.at(-1) ? shotById.get(prevGroup.shotIds.at(-1)!) : null;
        const prevContext = prevGroup
          ? [
              `上一场（${prevGroup.name}）结尾递出：${prevLastShot?.exitCue || prevLastShot?.videoMotion || "自然衔接"}`,
              ...(prevEnding ? [`上一场实际结尾动作：${prevEnding}`] : []),
            ].join("\n")
          : undefined;
        const nextFirstShot = nextGroup?.shotIds[0] ? shotById.get(nextGroup.shotIds[0]!) : null;
        const nextContext = nextGroup && nextFirstShot
          ? `${nextGroup.name} 开场画面：${sanitizeShotPromptForH3(nextFirstShot.prompt).slice(0, 180)}${nextFirstShot.entryCue ? `；入画要求：${nextFirstShot.entryCue}` : ""}`
          : undefined;

        const started = Date.now();
        const reqText = buildMergedH3Request(pipeline, groupShots, {
          totalSeconds: curGroup.durationSec,
          firstFrameMode: curGroup.firstFrameMode,
          multiClipConcat: freshGroups.length > 1,
          groupLabel: curGroup.name,
          groupIndex: gIdx,
          totalGroups: freshGroups.length,
          transitionOut: curGroup.transitionOut,
          prevContext,
          nextContext,
        });
        const groupImages = await loadShotVisionImages(pipeline, groupShots, signal, 9);
        const activeAi = groupImages.length ? visionAiRuntime : textAiRuntime;
        const prompts = await draftPrompts(reqText, 1, {
          systemPrompt: multiSys,
          config: activeAi.config,
          apiKey: activeAi.apiKey,
          signal,
          ...(groupImages.length ? { images: groupImages } : {}),
        });
        const text = prompts[0]?.trim();
        if (!text) throw Object.assign(new Error(`${curGroup.name} 生成的 H3 分组提示词为空`), { status: 502 });
        pipeline = db.getPipeline(pipelineId) ?? pipeline;
        const groupToUpdate = pipeline.data.videoGroups?.find(g => g.id === group.id);
        if (groupToUpdate) {
          groupToUpdate.h3Prompt = text;
          groupToUpdate.h3PromptDurationMs = Math.max(0, Date.now() - started);
          pipeline = updateAndEmit(pipeline);
        }
      }
      return db.getPipeline(pipelineId) ?? pipeline;
    }

    const reqSet = options.shotIds?.length ? new Set(options.shotIds) : null;
    const shouldDirect = !reqSet
      && baseTargets.length >= 2
      && (options.replanDirecting || options.overwrite || !pipeline.data.videoDirecting);
    if (shouldDirect) {
      pipeline = await runVideoDirecting(
        pipelineId,
        baseTargets,
        { multiClipConcat: true, rebuildGroups: options.replanDirecting || !pipeline.data.videoGroups?.length },
        signal,
      );
    }

    const refreshedReady = pipeline.data.shots.filter(isShotReady);
    const refreshedSelected = refreshedReady.filter(s => s.selectedForVideo !== false);
    const orderedScope = refreshedSelected.length ? refreshedSelected : refreshedReady;
    const targets = (reqSet ? refreshedReady.filter(s => reqSet.has(s.id)) : orderedScope)
      .filter(s => options.overwrite || options.replanDirecting || !s.h3Prompt.trim());

    // 已有全集导演统筹（含每镜 entryCue/exitCue）且多镜批量写词时，开启有限并发（3 路）大幅压低等待时间。
    const basePipeline = pipeline;
    const canParallelize = targets.length >= 2 && Boolean(basePipeline.data.videoDirecting);
    const concurrency = canParallelize ? 3 : 1;
    let cursor = 0;

    const worker = async () => {
      while (true) {
        const currentIdx = cursor++;
        if (currentIdx >= targets.length) return;
        const target = targets[currentIdx]!;
        signal?.throwIfAborted();
        const snap = db.getPipeline(pipelineId) ?? basePipeline;
        const scopeShots = reqSet
          ? snap.data.shots.filter(isShotReady)
          : (snap.data.shots.filter(s => isShotReady(s) && s.selectedForVideo !== false).length
              ? snap.data.shots.filter(s => isShotReady(s) && s.selectedForVideo !== false)
              : snap.data.shots.filter(isShotReady));
        const idx = scopeShots.findIndex(s => s.id === target.id);
        if (idx < 0) continue;
        const freshShot = scopeShots[idx]!;
        const started = Date.now();
        const reqText = buildSingleH3Request(snap, freshShot, idx, scopeShots);
        const shotImages = await loadShotVisionImages(snap, [freshShot], signal, 1);
        const activeAi = shotImages.length ? visionAiRuntime : textAiRuntime;
        const prompts = await draftPrompts(reqText, 1, {
          systemPrompt: singleSys,
          config: activeAi.config,
          apiKey: activeAi.apiKey,
          signal,
          ...(shotImages.length ? { images: shotImages } : {}),
        });
        const text = prompts[0]?.trim();
        if (!text) throw Object.assign(new Error(`${freshShot.name} 生成的 H3 视频提示词为空`), { status: 502 });
        const latest = db.getPipeline(pipelineId) ?? snap;
        const shotToUpdate = latest.data.shots.find(s => s.id === target.id);
        if (shotToUpdate) {
          shotToUpdate.h3Prompt = text;
          shotToUpdate.h3PromptDurationMs = Math.max(0, Date.now() - started);
          pipeline = updateAndEmit(latest);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
    return db.getPipeline(pipelineId) ?? pipeline;
  }

  async function submitVideo(
    pipelineId: string,
    options: { mode?: PipelineVideoMode; shotIds?: string[]; groupIds?: string[]; approvalPolicy?: ApprovalPolicy } = {},
  ): Promise<BatchRecord> {
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    const mode = options.mode ?? pipeline.data.videoMode;
    const allowedH3Sizes = workflowSchemas.h3.sizes!;
    const [width, height] = parseSizePair(pipeline.data.h3Size, allowedH3Sizes, [1056, 608]);
    const baseSeed = parseOptionalSeed(pipeline.data.h3SeedText);
    const h3BaseParams = normalizeParams("h3", pipeline.data.h3Params);
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const stylePayload = videoStyle.videoPrompt
      ? { id: pipeline.data.videoStylePresetId || pipeline.data.stylePresetId, label: videoStyle.label, prompt: videoStyle.videoPrompt }
      : undefined;
    const videoAiReviewPayload = pipeline.data.videoAiReviewEnabled
      ? { enabled: true, maxRetries: Math.min(2, Math.max(1, Math.round(pipeline.data.videoAiReviewMaxRetries ?? 1))) }
      : undefined;
    const videoReviewAiConfig = videoAiReviewPayload
      ? getAiRuntime({ pipelineId: pipeline.id, purpose: "vision" }).config
      : undefined;

    const readyShots = pipeline.data.shots.filter(isShotReady);
    const selectedReady = readyShots.filter(s => s.selectedForVideo !== false);

    if (mode === "merged") {
      const targets = selectedReady.length ? selectedReady : readyShots;
      if (!targets.length) {
        throw Object.assign(new Error("请先生成至少 1 张分镜图后再生成视频"), { status: 400 });
      }
      if (targets.length > 9) {
        throw Object.assign(new Error(`H3 多镜直出最多支持 9 张分镜图（当前 ${targets.length} 张）`), { status: 400 });
      }
      if (!pipeline.data.mergedH3Prompt.trim()) {
        throw Object.assign(new Error("请先生成或填写合并多镜 H3 视频提示词"), { status: 400 });
      }
      const folder = targets[0]!.outputFolder!;
      for (const shot of targets) {
        await resourcePath(pipeline.workspaceRoot, shot.outputFolder!, shot.outputFile!);
      }
      const references: JobReferenceSpec[] = targets.map(s => ({
        kind: "workspace",
        folder: s.outputFolder!,
        filename: s.outputFile!,
      }));
      const date = new Date();
      const outFile = videoName(`合集成片_${formatTimestamp(date)}`, folder, date);
      const jobId = randomUUID();
      const batch = getQueue().enqueueBatch({
        workspaceRoot: pipeline.workspaceRoot,
        mode: "h3",
        title: `H3 多镜成片 · ${pipeline.title} (${targets.length} 镜)`,
        approvalPolicy: "none",
        config: {
          outputFolder: folder,
          mergedStoryboardVideo: true,
          perJobPrompts: true,
          pipelineId: pipeline.id,
          pipelineStage: "video",
          ...(stylePayload ? { stylePreset: stylePayload } : {}),
          ...(videoAiReviewPayload ? { aiReview: videoAiReviewPayload } : {}),
          ...(videoReviewAiConfig ? { aiConfig: videoReviewAiConfig } : {}),
        },
        jobs: [{
          id: jobId,
          name: `多镜合集 (${targets.length} 镜)`,
          folder,
          referenceFile: targets[0]!.outputFile!,
          references: references.length > 1 ? references : undefined,
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: pipeline.data.mergedH3Prompt.trim(),
          negative: "",
          seed: baseSeed,
          params: h3BaseParams,
        }],
      });
      if (!pipeline.data.videoBatchIds.includes(batch.id)) {
        pipeline.data.videoBatchIds = [batch.id, ...pipeline.data.videoBatchIds].slice(0, 40);
      }
      updateAndEmit(pipeline);
      return batch;
    }

    if (mode === "grouped") {
      const shotById = new Map(readyShots.map(s => [s.id, s]));
      const allGroups = resolveValidGroups(pipeline, readyShots);
      const reqGroupSet = options.groupIds?.length ? new Set(options.groupIds) : null;
      const targetGroups = reqGroupSet ? allGroups.filter(g => reqGroupSet.has(g.id)) : allGroups;
      if (!targetGroups.length) {
        throw Object.assign(new Error("尚无可用的场次分组，请先点击「AI 统筹并生成分组视频词」"), { status: 400 });
      }
      const missingPrompt = targetGroups.find(g => !g.h3Prompt.trim());
      if (missingPrompt) {
        throw Object.assign(new Error(`${missingPrompt.name} 尚未生成 H3 提示词，请先点击 AI 生成`), { status: 400 });
      }

      const date = new Date();
      const jobs: BatchJobInput[] = [];
      const links: PipelineJobLink[] = [];
      let defaultFolder = pipeline.data.outputFolder || ".";

      for (let i = 0; i < targetGroups.length; i++) {
        const group = targetGroups[i]!;
        const groupShots = group.shotIds.map(id => shotById.get(id)).filter((s): s is PipelineShot => Boolean(s));
        if (!groupShots.length) continue;
        for (const s of groupShots) {
          await resourcePath(pipeline.workspaceRoot, s.outputFolder!, s.outputFile!);
        }
        const folder = groupShots[0]!.outputFolder!;
        if (i === 0) defaultFolder = folder;
        const references: JobReferenceSpec[] = groupShots.map(s => ({
          kind: "workspace",
          folder: s.outputFolder!,
          filename: s.outputFile!,
        }));
        const groupParams = normalizeParams("h3", {
          ...h3BaseParams,
          seconds: group.durationSec || h3BaseParams.seconds,
          firstFrame: resolveEffectiveFirstFrame(Boolean(h3BaseParams.firstFrame), group.firstFrameMode),
        });
        const outFile = videoName(`场次${String(i + 1).padStart(2, "0")}_${formatTimestamp(date)}`, folder, date);
        const jobId = randomUUID();
        jobs.push({
          id: jobId,
          name: `${group.name} (${groupShots.length} 镜)`,
          folder,
          referenceFile: groupShots[0]!.outputFile!,
          references: references.length > 1 ? references : undefined,
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: group.h3Prompt.trim(),
          negative: "",
          seed: baseSeed !== null ? baseSeed + i : null,
          params: groupParams,
        });
        links.push({ jobId, kind: "videoGroup", itemId: group.id });
      }

      const willAutoConcat = pipeline.data.autoConcat && jobs.length >= 2 && !reqGroupSet;
      const transitions = targetGroups.slice(0, -1).map(g => g.transitionOut || "cut");
      const transitionDurations = targetGroups.slice(0, -1).map(g => g.transitionDurationSec || 0);
      const policy = options.approvalPolicy ?? (jobs.length === 1 ? "none" : pipeline.data.h3ApprovalPolicy);
      const batch = getQueue().enqueueBatch({
        workspaceRoot: pipeline.workspaceRoot,
        mode: "h3",
        title: `H3 场次分组视频 · ${pipeline.title} (${jobs.length} 场${willAutoConcat ? " · 自动拼接" : ""})`,
        approvalPolicy: policy,
        config: {
          outputFolder: defaultFolder,
          perJobPrompts: true,
          autoConcat: willAutoConcat,
          transitions,
          transitionDurations,
          pipelineId: pipeline.id,
          pipelineStage: "video",
          pipelineItems: links,
          ...(stylePayload ? { stylePreset: stylePayload } : {}),
          ...(videoAiReviewPayload ? { aiReview: videoAiReviewPayload } : {}),
          ...(videoReviewAiConfig ? { aiConfig: videoReviewAiConfig } : {}),
        },
        jobs,
      });

      for (const link of links) {
        const grp = pipeline.data.videoGroups?.find(g => g.id === link.itemId);
        if (grp) {
          grp.videoBatchId = batch.id;
          grp.videoJobId = link.jobId;
        }
      }
      if (!pipeline.data.videoBatchIds.includes(batch.id)) {
        pipeline.data.videoBatchIds = [batch.id, ...pipeline.data.videoBatchIds].slice(0, 40);
      }
      updateAndEmit(pipeline);
      return batch;
    }

    const reqSet = options.shotIds?.length ? new Set(options.shotIds) : null;
    const targets = reqSet ? readyShots.filter(s => reqSet.has(s.id)) : (selectedReady.length ? selectedReady : readyShots);
    if (!targets.length) {
      throw Object.assign(new Error("请先勾选并生成至少 1 张分镜图"), { status: 400 });
    }
    const missingPrompt = targets.find(s => !s.h3Prompt.trim());
    if (missingPrompt) {
      throw Object.assign(new Error(`${missingPrompt.name} 尚未生成 H3 视频提示词，请先点击「AI 生成视频提示词」`), { status: 400 });
    }

    const date = new Date();
    const jobs: BatchJobInput[] = [];
    const links: PipelineJobLink[] = [];
    for (let i = 0; i < targets.length; i++) {
      const shot = targets[i]!;
      await resourcePath(pipeline.workspaceRoot, shot.outputFolder!, shot.outputFile!);
      const shotParams = normalizeParams("h3", {
        ...h3BaseParams,
        seconds: shot.durationSec || h3BaseParams.seconds,
        firstFrame: resolveEffectiveFirstFrame(Boolean(h3BaseParams.firstFrame), shot.firstFrameMode),
      });
      const stem = shot.outputFile!.replace(/\.[^.]+$/, "");
      const outFile = videoName(stem, shot.outputFolder!, date);
      const jobId = randomUUID();
      jobs.push({
        id: jobId,
        name: shot.name,
        folder: shot.outputFolder!,
        referenceFile: shot.outputFile!,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: shot.h3Prompt.trim(),
        negative: "",
        seed: baseSeed !== null ? baseSeed + i : null,
        params: shotParams,
      });
      links.push({ jobId, kind: "video", itemId: shot.id });
    }

    const willAutoConcat = pipeline.data.autoConcat && jobs.length >= 2 && !reqSet;
    const transitions = targets.slice(0, -1).map(s => s.transitionOut || "cut");
    const transitionDurations = targets.slice(0, -1).map(s => s.transitionDurationSec || 0);
    const policy = options.approvalPolicy ?? (jobs.length === 1 ? "none" : pipeline.data.h3ApprovalPolicy);
    const batch = getQueue().enqueueBatch({
      workspaceRoot: pipeline.workspaceRoot,
      mode: "h3",
      title: `H3 分镜视频 · ${pipeline.title} (${jobs.length} 条${willAutoConcat ? " · 自动拼接" : ""})`,
      approvalPolicy: policy,
      config: {
        outputFolder: targets[0]!.outputFolder!,
        perJobPrompts: true,
        autoConcat: willAutoConcat,
        transitions,
        transitionDurations,
        pipelineId: pipeline.id,
        pipelineStage: "video",
        pipelineItems: links,
        ...(stylePayload ? { stylePreset: stylePayload } : {}),
        ...(videoAiReviewPayload ? { aiReview: videoAiReviewPayload } : {}),
        ...(videoReviewAiConfig ? { aiConfig: videoReviewAiConfig } : {}),
      },
      jobs,
    });

    for (const link of links) {
      const shot = pipeline.data.shots.find(s => s.id === link.itemId);
      if (shot) {
        shot.videoBatchId = batch.id;
        shot.videoJobId = link.jobId;
      }
    }
    if (!pipeline.data.videoBatchIds.includes(batch.id)) {
      pipeline.data.videoBatchIds = [batch.id, ...pipeline.data.videoBatchIds].slice(0, 40);
    }
    updateAndEmit(pipeline);
    return batch;
  }

  async function advanceAutoRun(pipelineId: string) {
    if (advancing.has(pipelineId)) return;
    advancing.add(pipelineId);
    try {
      const pipeline = db.getPipeline(pipelineId);
      if (!pipeline || !pipeline.data.autoRun.active) return;

      const activeAssetBatches = pipeline.data.assetBatchIds
        .map(id => db.getBatch(id))
        .filter((b): b is BatchRecord => Boolean(b && ["queued", "running", "pausing", "awaiting_review"].includes(b.state)));
      if (activeAssetBatches.length > 0) return;

      const pendingLooks = pipeline.data.looks.filter(l => !isLookReady(l));
      const pendingScenes = pipeline.data.scenes.filter(s => s.mode !== "direct" && !isSceneReady(s));
      if (pendingLooks.length > 0 || pendingScenes.length > 0) {
        pipeline.data.autoRun = {
          active: true,
          stage: "assets",
          message: `正在生成 ${pendingLooks.length} 套定妆照与 ${pendingScenes.length} 处固定场景图…`,
          error: null,
          updatedAt: Date.now(),
        };
        updateAndEmit(pipeline);
        await submitAssets(pipelineId);
        return;
      }

      const activeShotBatches = pipeline.data.storyboardBatchIds
        .map(id => db.getBatch(id))
        .filter((b): b is BatchRecord => Boolean(b && ["queued", "running", "pausing", "awaiting_review"].includes(b.state)));
      if (activeShotBatches.length > 0) return;

      const pendingShots = pipeline.data.shots.filter(s => !isShotReady(s));
      if (pendingShots.length > 0) {
        pipeline.data.autoRun = {
          active: true,
          stage: "shots",
          message: `定妆与场景已就绪，正在自动生成 ${pendingShots.length} 张分镜画面…`,
          error: null,
          updatedAt: Date.now(),
        };
        updateAndEmit(pipeline);
        await submitShots(pipelineId);
        return;
      }

      const activeVideoBatches = pipeline.data.videoBatchIds
        .map(id => db.getBatch(id))
        .filter((b): b is BatchRecord => Boolean(b && ["queued", "running", "pausing", "awaiting_review"].includes(b.state)));
      if (activeVideoBatches.length > 0) return;

      const readyShots = pipeline.data.shots.filter(isShotReady);
      const selectedReady = readyShots.filter(s => s.selectedForVideo !== false);
      const targets = selectedReady.length ? selectedReady : readyShots;
      const validGroups = resolveValidGroups(pipeline, targets);
      const needMergedPrompt = pipeline.data.videoMode === "merged" && !pipeline.data.mergedH3Prompt.trim();
      const needGroupedPrompts = pipeline.data.videoMode === "grouped"
        && (!validGroups.length || validGroups.some(g => !g.h3Prompt.trim()));
      const needPerShotPrompts = pipeline.data.videoMode === "perShot" && targets.some(s => !s.h3Prompt.trim());

      if (needMergedPrompt || needGroupedPrompts || needPerShotPrompts) {
        pipeline.data.autoRun = {
          active: true,
          stage: "videoPrompts",
          message: "分镜图全部就绪，正在进行全集导演统筹并生成 H3 视频提示词…",
          error: null,
          updatedAt: Date.now(),
        };
        updateAndEmit(pipeline);

        const controller = new AbortController();
        autoRunPromptControllers.set(pipelineId, controller);
        const promptOpts = autoRunPromptOptions.get(pipelineId);
        try {
          await generateVideoPrompts(
            pipelineId,
            {
              mode: pipeline.data.videoMode,
              overwrite: false,
              h3SingleSystemPrompt: promptOpts?.h3SingleSystemPrompt,
              h3MultiSystemPrompt: promptOpts?.h3MultiSystemPrompt,
            },
            controller.signal,
          );
        } finally {
          if (autoRunPromptControllers.get(pipelineId) === controller) {
            autoRunPromptControllers.delete(pipelineId);
          }
        }
      }

      const fresh = db.getPipeline(pipelineId);
      if (!fresh || !fresh.data.autoRun.active) return;

      const freshGroups = resolveValidGroups(fresh, fresh.data.shots.filter(isShotReady));
      fresh.data.autoRun = {
        active: true,
        stage: "video",
        message: fresh.data.videoMode === "merged"
          ? "正在提交 H3 多镜合集视频渲染…"
          : fresh.data.videoMode === "grouped"
            ? `正在提交 ${freshGroups.length} 场分组视频${fresh.data.autoConcat && freshGroups.length >= 2 ? "并自动拼接成片" : ""}…`
            : `正在提交 ${targets.length} 条 H3 分镜视频${fresh.data.autoConcat && targets.length >= 2 ? "并自动拼接成片" : ""}…`,
        error: null,
        updatedAt: Date.now(),
      };
      updateAndEmit(fresh);
      await submitVideo(pipelineId, { mode: fresh.data.videoMode });
    } catch (error) {
      const fresh = db.getPipeline(pipelineId);
      if (!fresh) return;
      if ((error as Error)?.name === "AbortError") {
        fresh.data.autoRun = {
          active: false,
          stage: "paused",
          message: "已手动停止自动续跑",
          error: null,
          updatedAt: Date.now(),
        };
      } else {
        const msg = error instanceof Error ? error.message : String(error);
        fresh.data.autoRun = {
          active: false,
          stage: "failed",
          message: "自动续跑已暂停，请处理后重试",
          error: msg,
          updatedAt: Date.now(),
        };
      }
      updateAndEmit(fresh);
    } finally {
      advancing.delete(pipelineId);
    }
  }

  async function startAutoRun(
    pipelineId: string,
    options: { h3SingleSystemPrompt?: string; h3MultiSystemPrompt?: string } = {},
  ): Promise<VideoPipelineRecord> {
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    if (!pipeline.data.shots.length) {
      throw Object.assign(new Error("请先完成脚本策划并生成分镜列表后再开启一键全自动"), { status: 400 });
    }
    const { missing } = await getComfyClient().checkH3Models();
    if (missing.length) {
      throw Object.assign(new Error(`ComfyUI 缺少 H3 视频模型：${missing.join("、")}`), { status: 400 });
    }
    if (pipeline.data.videoMode === "merged") {
      const selectedCount = pipeline.data.shots.filter(s => s.selectedForVideo !== false).length || pipeline.data.shots.length;
      if (selectedCount > 9) {
        throw Object.assign(
          new Error(`当前为「H3 多镜直出」模式（最多 9 镜），而项目有 ${selectedCount} 镜；请切换到「逐镜生成 + 自动拼接」模式后再启动全自动`),
          { status: 400 },
        );
      }
    }

    autoRunPromptOptions.set(pipelineId, options);
    pipeline.data.autoRun = {
      active: true,
      stage: "assets",
      message: "正在检查各阶段依赖并启动全自动流水线…",
      error: null,
      updatedAt: Date.now(),
    };
    const saved = updateAndEmit(pipeline);
    void advanceAutoRun(pipelineId);
    return saved;
  }

  function stopAutoRun(pipelineId: string): VideoPipelineRecord {
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    autoRunPromptControllers.get(pipelineId)?.abort();
    autoRunPromptControllers.delete(pipelineId);
    pipeline.data.autoRun = {
      active: false,
      stage: "paused",
      message: "已停止自动续跑（队列中已提交的当前任务将继续或可手动取消）",
      error: null,
      updatedAt: Date.now(),
    };
    return updateAndEmit(pipeline);
  }

  function syncBatchToPipeline(batch: BatchRecord) {
    const pipelineId = typeof batch.config.pipelineId === "string" ? batch.config.pipelineId : "";
    if (!pipelineId) return;
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) return;

    const links = Array.isArray(batch.config.pipelineItems) ? (batch.config.pipelineItems as PipelineJobLink[]) : [];
    const linkByJobId = new Map(links.map(item => [item.jobId, item]));
    let dirty = false;

    for (const job of batch.items) {
      const link = linkByJobId.get(job.id);
      if (!link) continue;
      const mappedStatus = mapJobStatusToItemStatus(job.status);

      if (link.kind === "look") {
        const look = pipeline.data.looks.find(l => l.id === link.itemId);
        if (look && (!look.jobId || look.jobId === job.id || look.batchId === batch.id)) {
          look.status = mappedStatus;
          look.error = job.error;
          if (job.seed !== null) look.seed = job.seed;
          if (job.status === "saved" && job.folder && job.outputFile) {
            look.outputFolder = job.folder;
            look.outputFile = job.outputFile;
            look.imageVersion = job.finishedAt || Date.now();
          }
          dirty = true;
        }
      } else if (link.kind === "scene") {
        const scene = pipeline.data.scenes.find(s => s.id === link.itemId);
        if (scene && (!scene.jobId || scene.jobId === job.id || scene.batchId === batch.id)) {
          scene.status = mappedStatus;
          scene.error = job.error;
          if (job.seed !== null) scene.seed = job.seed;
          if (job.status === "saved" && job.folder && job.outputFile) {
            scene.outputFolder = job.folder;
            scene.outputFile = job.outputFile;
            scene.imageVersion = job.finishedAt || Date.now();
          }
          dirty = true;
        }
      } else if (link.kind === "shot") {
        const shot = pipeline.data.shots.find(s => s.id === link.itemId);
        if (shot && (!shot.jobId || shot.jobId === job.id || shot.batchId === batch.id)) {
          shot.status = mappedStatus;
          shot.error = job.error;
          if (job.seed !== null) shot.seed = job.seed;
          if (job.prompt && job.prompt !== shot.prompt) shot.prompt = job.prompt;
          if (job.status === "saved" && job.folder && job.outputFile) {
            shot.outputFolder = job.folder;
            shot.outputFile = job.outputFile;
            shot.imageVersion = job.finishedAt || Date.now();
          }
          dirty = true;
        }
      } else if (link.kind === "videoGroup") {
        const group = pipeline.data.videoGroups?.find(g => g.id === link.itemId);
        if (group && (!group.videoJobId || group.videoJobId === job.id || group.videoBatchId === batch.id)) {
          if (job.status === "saved" && job.outputFile) {
            const folder = job.folder || group.videoOutputFolder || pipeline.data.outputFolder || ".";
            const stamp = job.finishedAt || Date.now();
            const takeMap = new Map<string, PipelineVideoTake>(
              (group.videoTakes ?? []).map(t => [`${t.folder}/${t.filename}`, t]),
            );
            if (group.videoOutputFile) {
              const prevFolder = group.videoOutputFolder || pipeline.data.outputFolder || folder;
              const prevKey = `${prevFolder}/${group.videoOutputFile}`;
              if (!takeMap.has(prevKey)) {
                takeMap.set(prevKey, {
                  folder: prevFolder,
                  filename: group.videoOutputFile,
                  batchId: group.videoBatchId ?? null,
                  jobId: group.videoJobId ?? null,
                  createdAt: group.videoUpdatedAt || Math.max(0, stamp - 1),
                });
              }
            }
            for (const step of job.aiReview?.history ?? []) {
              if (step.videoFile) {
                const sf = step.videoFolder || folder;
                takeMap.set(`${sf}/${step.videoFile}`, {
                  folder: sf,
                  filename: step.videoFile,
                  batchId: batch.id,
                  jobId: job.id,
                  createdAt: step.createdAt || stamp,
                  seed: step.seed ?? null,
                });
              }
            }
            takeMap.set(`${folder}/${job.outputFile}`, {
              folder,
              filename: job.outputFile,
              batchId: batch.id,
              jobId: job.id,
              createdAt: stamp,
              durationMs: job.durationMs,
              seed: job.seed,
            });
            group.videoTakes = [...takeMap.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 12);
            group.videoOutputFile = job.outputFile;
            if (job.folder) group.videoOutputFolder = job.folder;
            group.videoUpdatedAt = stamp;
            if (job.prompt && job.prompt !== group.h3Prompt) group.h3Prompt = job.prompt;
            dirty = true;
          } else if (job.status === "pending" && group.videoOutputFile) {
            const folder = group.videoOutputFolder || pipeline.data.outputFolder || ".";
            if (!db.getGeneration(pipeline.workspaceRoot, folder, group.videoOutputFile)) {
              group.videoOutputFile = null;
              group.videoOutputFolder = null;
              group.videoUpdatedAt = null;
              dirty = true;
            }
          }
        }
      } else if (link.kind === "video") {
        const shot = pipeline.data.shots.find(s => s.id === link.itemId);
        if (shot && (!shot.videoJobId || shot.videoJobId === job.id || shot.videoBatchId === batch.id)) {
          if (job.status === "saved" && job.outputFile) {
            const folder = job.folder || shot.videoOutputFolder || shot.outputFolder || pipeline.data.outputFolder || ".";
            const stamp = job.finishedAt || Date.now();
            const takeMap = new Map<string, PipelineVideoTake>(
              (shot.videoTakes ?? []).map(t => [`${t.folder}/${t.filename}`, t]),
            );
            if (shot.videoOutputFile) {
              const prevFolder = shot.videoOutputFolder || shot.outputFolder || pipeline.data.outputFolder || folder;
              const prevKey = `${prevFolder}/${shot.videoOutputFile}`;
              if (!takeMap.has(prevKey)) {
                takeMap.set(prevKey, {
                  folder: prevFolder,
                  filename: shot.videoOutputFile,
                  batchId: shot.videoBatchId ?? null,
                  jobId: shot.videoJobId ?? null,
                  createdAt: shot.videoUpdatedAt || Math.max(0, stamp - 1),
                });
              }
            }
            for (const step of job.aiReview?.history ?? []) {
              if (step.videoFile) {
                const sf = step.videoFolder || folder;
                takeMap.set(`${sf}/${step.videoFile}`, {
                  folder: sf,
                  filename: step.videoFile,
                  batchId: batch.id,
                  jobId: job.id,
                  createdAt: step.createdAt || stamp,
                  seed: step.seed ?? null,
                });
              }
            }
            takeMap.set(`${folder}/${job.outputFile}`, {
              folder,
              filename: job.outputFile,
              batchId: batch.id,
              jobId: job.id,
              createdAt: stamp,
              durationMs: job.durationMs,
              seed: job.seed,
            });
            shot.videoTakes = [...takeMap.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 12);
            shot.videoOutputFile = job.outputFile;
            if (job.folder) shot.videoOutputFolder = job.folder;
            shot.videoUpdatedAt = stamp;
            if (job.prompt && job.prompt !== shot.h3Prompt) shot.h3Prompt = job.prompt;
            dirty = true;
          } else if (job.status === "pending" && shot.videoOutputFile) {
            const folder = shot.videoOutputFolder || shot.outputFolder || pipeline.data.outputFolder || ".";
            if (!db.getGeneration(pipeline.workspaceRoot, folder, shot.videoOutputFile)) {
              shot.videoOutputFile = null;
              shot.videoOutputFolder = null;
              shot.videoUpdatedAt = null;
              dirty = true;
            }
          }
        }
      }
    }

    if (Array.isArray(batch.config.stitchedVideos) && batch.config.stitchedVideos.length) {
      const existingIds = new Set(pipeline.data.stitchedVideos.map(v => v.id));
      const added = (batch.config.stitchedVideos as StitchedVideoRecord[]).filter(v => v && !existingIds.has(v.id));
      if (added.length) {
        pipeline.data.stitchedVideos = [...added, ...pipeline.data.stitchedVideos].slice(0, 30);
        dirty = true;
      }
    }

    const stage = typeof batch.config.pipelineStage === "string" ? batch.config.pipelineStage : "";
    let shouldAdvance = false;

    if (pipeline.data.autoRun.active) {
      if (batch.state === "awaiting_review") {
        pipeline.data.autoRun = {
          active: true,
          stage: "paused",
          message: "等待首张审核确认，通过后流水线将自动继续",
          error: null,
          updatedAt: Date.now(),
        };
        dirty = true;
      } else if (batch.state === "first_failed" || batch.state === "completed_with_errors" || batch.state === "cancelled") {
        const reason = batch.state === "cancelled"
          ? "任务已取消，自动续跑已停止"
          : `阶段「${stage}」存在失败任务，已暂停自动续跑`;
        pipeline.data.autoRun = {
          active: false,
          stage: "failed",
          message: reason,
          error: batch.items.find(j => j.error)?.error ?? reason,
          updatedAt: Date.now(),
        };
        dirty = true;
      } else if (batch.state === "completed") {
        if (stage === "video") {
          pipeline.data.autoRun = {
            active: false,
            stage: "done",
            message: "视频流水线已全部完成！",
            error: null,
            updatedAt: Date.now(),
          };
          dirty = true;
        } else if (stage === "looks" || stage === "scenes" || stage === "shots") {
          shouldAdvance = true;
        }
      }
    }

    if (dirty) {
      syncPipelineAssetsToStory(pipeline);
      updateAndEmit(pipeline);
    }
    if (shouldAdvance) void advanceAutoRun(pipelineId);
  }

  function recordStitchedVideo(pipelineId: string, stitched: StitchedVideoRecord) {
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) return;
    if (!pipeline.data.stitchedVideos.some(v => v.id === stitched.id)) {
      pipeline.data.stitchedVideos = [stitched, ...pipeline.data.stitchedVideos].slice(0, 30);
      updateAndEmit(pipeline);
    }
  }

  function shutdown() {
    for (const controller of autoRunPromptControllers.values()) controller.abort();
    autoRunPromptControllers.clear();
  }

  return {
    ensurePipelineFolders,
    submitStoryCharacters,
    syncStoryCharactersToPipelines,
    syncBatchToStory,
    submitLooks,
    submitScenes,
    submitAssets,
    submitShots,
    generateVideoPrompts,
    submitVideo,
    startAutoRun,
    stopAutoRun,
    syncBatchToPipeline,
    syncPipelineAssetsToStory,
    recordStitchedVideo,
    shutdown,
  };
}
