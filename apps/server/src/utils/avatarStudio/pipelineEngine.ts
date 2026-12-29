import { randomUUID } from "node:crypto";
import { mkdir } from "@toonflow/file";
import { join } from "node:path";
import { videoName } from "./avatarName";
import type { ComfyClient } from "./comfy";
import { sizes } from "./config";
import type { StudioDb } from "./db";
import type { EventHub } from "./events";
import { ConflictError } from "./jobs";
import { defaultH3MultiShotSystemPrompt, defaultH3SystemPrompt, draftPrompts } from "./promptAi";
import type { QueueEngine } from "./queue";
import { resolveFolderDir, resourcePath, trashDirName, validName } from "./resources";
import type {
  AiConfig,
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
  StitchedVideoRecord,
  VideoPipelineData,
  VideoPipelineRecord,
  WorkflowParams,
} from "./types";
import { defaults, normalizeParams, workflowSchemas } from "./workflows";
import { ensureDirectory } from "./workspace";

interface PipelineJobLink {
  jobId: string;
  kind: "look" | "scene" | "shot" | "video";
  itemId: string;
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
    mergedH3Prompt: "",
    mergedH3PromptDurationMs: null,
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
  if (!validName(rendered) || rendered === trashDirName || rendered.length > 100) {
    throw Object.assign(new Error("项目文件夹名不能包含路径或特殊符号"), { status: 400 });
  }
  return rendered;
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
  getAiRuntime: () => { config: AiConfig; apiKey: string | null };
}) {
  const advancing = new Set<string>();
  const autoRunPromptControllers = new Map<string, AbortController>();
  const autoRunPromptOptions = new Map<string, { h3SingleSystemPrompt?: string; h3MultiSystemPrompt?: string }>();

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

  function syncPipelineAssetsToStory(pipeline: VideoPipelineRecord): boolean {
    const storyId = pipeline.data.storyId;
    if (!storyId) return false;
    const story = db.getStory(storyId);
    if (!story) return false;
    let storyDirty = false;
    let pipelineDirty = false;
    const now = Date.now();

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
        if (imgChanged || shared.prompt !== look.prompt || shared.outfitDescription !== look.outfitDescription) {
          shared.image = effectiveImg;
          if (look.prompt.trim()) shared.prompt = look.prompt;
          if (look.outfitDescription.trim()) shared.outfitDescription = look.outfitDescription;
          shared.updatedAt = now;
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
        if (imgChanged || shared.prompt !== scene.prompt || shared.description !== scene.description) {
          shared.image = effectiveImg;
          if (scene.prompt.trim()) shared.prompt = scene.prompt;
          if (scene.description.trim()) shared.description = scene.description;
          shared.updatedAt = now;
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
    const jobs: BatchJobInput[] = [];
    const links: PipelineJobLink[] = [];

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
      const lookIndex = pipeline.data.looks.findIndex(item => item.id === look.id) + 1;
      const outFile = `look_${String(lookIndex).padStart(2, "0")}.png`;
      const jobId = randomUUID();
      const primaryRef = refs[0]!;
      const refDisplay = primaryRef.kind === "workspace"
        ? (primaryRef.folder === "." ? primaryRef.filename : `${primaryRef.folder}/${primaryRef.filename}`)
        : primaryRef.filename;
      jobs.push({
        id: jobId,
        name: `定妆 · ${char.name} · ${look.name}`,
        folder: assetsFolder,
        referenceFile: refDisplay,
        references: refs,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: look.prompt.trim(),
        negative: pipeline.data.negative || "",
        seed: options.force ? null : (look.seed ?? (baseSeed !== null ? baseSeed + i : null)),
        params: qwenParams,
      });
      links.push({ jobId, kind: "look", itemId: look.id });
    }

    const batch = getQueue().enqueueBatch({
      workspaceRoot: pipeline.workspaceRoot,
      mode: "storyboard",
      title: `定妆照 · ${pipeline.title} (${jobs.length} 套)`,
      approvalPolicy: options.approvalPolicy ?? "none",
      assets: batchAssets,
      config: {
        outputFolder: assetsFolder,
        replaceOriginal: true,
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

    if (kreaTargets.length) {
      const kreaParams = normalizeParams("krea", pipeline.data.kreaParams);
      const jobs: BatchJobInput[] = [];
      const links: PipelineJobLink[] = [];
      for (let i = 0; i < kreaTargets.length; i++) {
        const scene = kreaTargets[i]!;
        if (!scene.prompt.trim()) {
          throw Object.assign(new Error(`固定场景「${scene.name}」的空镜提示词为空，请补充后再生成`), { status: 400 });
        }
        const sceneIdx = pipeline.data.scenes.findIndex(item => item.id === scene.id) + 1;
        const outFile = `scene_${String(sceneIdx).padStart(2, "0")}.png`;
        const jobId = randomUUID();
        jobs.push({
          id: jobId,
          name: `场景 · ${scene.name}`,
          folder: assetsFolder,
          referenceFile: null,
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: scene.prompt.trim(),
          negative: "",
          seed: options.force ? null : (scene.seed ?? (baseSeed !== null ? baseSeed + i : null)),
          params: kreaParams,
        });
        links.push({ jobId, kind: "scene", itemId: scene.id });
      }
      const batch = getQueue().enqueueBatch({
        workspaceRoot: pipeline.workspaceRoot,
        mode: "krea",
        title: `固定场景空镜 · ${pipeline.title} (${jobs.length} 处)`,
        approvalPolicy: options.approvalPolicy ?? "none",
        config: {
          outputFolder: assetsFolder,
          replaceOriginal: true,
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

    if (qwenTargets.length) {
      const qwenParams = normalizeParams("qwen", pipeline.data.qwenParams);
      const batchAssets: BatchAsset[] = [];
      const assetIdMap = new Map<string, string>();
      const jobs: BatchJobInput[] = [];
      const links: PipelineJobLink[] = [];

      for (let i = 0; i < qwenTargets.length; i++) {
        const scene = qwenTargets[i]!;
        if (!scene.sourceImage) {
          throw Object.assign(new Error(`场景「${scene.name}」设为 Qwen 底图微调模式，请先上传或选择底图`), { status: 400 });
        }
        if (!scene.prompt.trim()) {
          throw Object.assign(new Error(`场景「${scene.name}」的微调提示词为空，请补充后再生成`), { status: 400 });
        }
        const ref = await resolveImageSource(pipeline, scene.sourceImage, batchAssets, assetIdMap, `场景「${scene.name}」底图`);
        const sceneIdx = pipeline.data.scenes.findIndex(item => item.id === scene.id) + 1;
        const outFile = `scene_${String(sceneIdx).padStart(2, "0")}.png`;
        const jobId = randomUUID();
        const refDisplay = ref.kind === "workspace"
          ? (ref.folder === "." ? ref.filename : `${ref.folder}/${ref.filename}`)
          : ref.filename;
        jobs.push({
          id: jobId,
          name: `场景微调 · ${scene.name}`,
          folder: assetsFolder,
          referenceFile: refDisplay,
          references: [ref],
          sourceFile: null,
          outputFile: outFile,
          width,
          height,
          prompt: scene.prompt.trim(),
          negative: pipeline.data.negative || "",
          seed: options.force ? null : (scene.seed ?? (baseSeed !== null ? baseSeed + i : null)),
          params: qwenParams,
        });
        links.push({ jobId, kind: "scene", itemId: scene.id });
      }

      const batch = getQueue().enqueueBatch({
        workspaceRoot: pipeline.workspaceRoot,
        mode: "storyboard",
        title: `固定场景微调 · ${pipeline.title} (${jobs.length} 处)`,
        approvalPolicy: options.approvalPolicy ?? "none",
        assets: batchAssets,
        config: {
          outputFolder: assetsFolder,
          replaceOriginal: true,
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
    const jobs: BatchJobInput[] = [];
    const links: PipelineJobLink[] = [];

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
      const jobId = randomUUID();
      const outFile = `${seqLabel}.png`;
      jobs.push({
        id: jobId,
        name: shot.name || `第 ${seqLabel} 镜`,
        folder: outputFolder,
        referenceFile: refDisplay,
        references: resolvedRefs,
        sourceFile: null,
        outputFile: outFile,
        width,
        height,
        prompt: shot.prompt.trim(),
        negative: pipeline.data.negative || "",
        seed: (options.rerollSeed || options.force) ? null : (shot.seed ?? (baseSeed !== null ? baseSeed + shotOrder - 1 : null)),
        params: qwenParams,
      });
      links.push({ jobId, kind: "shot", itemId: shot.id });
    }

    const policy = options.approvalPolicy ?? (jobs.length === 1 ? "none" : pipeline.data.approvalPolicy);
    const batch = getQueue().enqueueBatch({
      workspaceRoot: pipeline.workspaceRoot,
      mode: "storyboard",
      title: `分镜画面 · ${pipeline.title} (${jobs.length} 镜)`,
      approvalPolicy: policy,
      assets: batchAssets,
      config: {
        outputFolder,
        replaceOriginal: true,
        pipelineId: pipeline.id,
        pipelineStage: "shots",
        pipelineItems: links,
        ...(style.imagePrompt ? { stylePreset: { id: pipeline.data.stylePresetId, label: style.label, prompt: style.imagePrompt } } : {}),
        ...(pipeline.data.aiReviewEnabled
          ? { aiReview: { enabled: true, maxRetries: pipeline.data.aiReviewMaxRetries } }
          : {}),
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

  function buildSingleH3Request(pipeline: VideoPipelineRecord, shot: PipelineShot, idx: number): string {
    const prev = idx > 0 ? pipeline.data.shots[idx - 1] : null;
    const next = idx < pipeline.data.shots.length - 1 ? pipeline.data.shots[idx + 1] : null;
    const seconds = shot.durationSec || Number(pipeline.data.h3Params.seconds) || 5;
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const firstFrame = Boolean(pipeline.data.h3Params.firstFrame);
    const audio = pipeline.data.h3Params.audio !== false;

    const lines: string[] = [
      `目标视频时长：${seconds} 秒（24 fps）。`,
      `参考图模式：${firstFrame ? "固定分镜图为首帧（第 0 帧即当前分镜构图与姿态，动作和运镜需从定格画面自然启动延伸，勿开场硬切）" : "分镜图作为 <Picture 1> 人物与风格参考，可自由设计连贯运镜"}。`,
      `音轨设置：${audio
        ? "开启音轨，请给出贴合画面的环境音效与动作音效；支持按剧情与人物情绪加入简短自然对白，统一用 (S1)：<d>[Chinese] 台词内容</d>（语气、音色、收尾动作写在标签外，本镜最多一句、不超过约 5 字/秒并嘴唇闭合；无对白则注明“无台词，嘴唇全程闭合”）"
        : "静音模式，不要添加 <d></d> 对白（须写“无台词，嘴唇全程闭合”），overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
    ];
    if (videoStyle.videoPrompt) {
      lines.push(`【视频拍摄与画面风格预设：${videoStyle.label}】\n请严格贯彻以下风格与声场基调：${videoStyle.videoPrompt}`);
    }
    if (pipeline.data.script.trim()) {
      lines.push(`整体剧情脚本参考：\n${pipeline.data.script.trim().slice(0, 1800)}`);
    }
    lines.push(`当前镜头（第 ${idx + 1} / ${pipeline.data.shots.length} 镜 · ${shot.name}）分镜静态画面描述：\n${shot.prompt}`);
    if (shot.videoMotion.trim()) {
      lines.push(`导演动态与台词规划（重点落实进镜头运动、动作与对白）：\n${shot.videoMotion.trim()}`);
    }
    if (prev) lines.push(`上一镜摘要（仅供情绪与动作衔接）：${prev.prompt.slice(0, 160)}`);
    if (next) lines.push(`下一镜摘要（仅供镜头收尾自然过渡）：${next.prompt.slice(0, 160)}`);
    lines.push("请为当前镜头生成 1 条完整符合 H3 6 段规范的视频提示词。");
    return lines.join("\n\n");
  }

  function buildMergedH3Request(pipeline: VideoPipelineRecord, targets: PipelineShot[]): string {
    const totalSeconds = Number(pipeline.data.h3Params.seconds) || Math.min(20, Math.max(5, targets.length * 3));
    const videoStyle = resolvePipelineStyle(
      pipeline.data.videoStylePresetId || pipeline.data.stylePresetId,
      pipeline.data.videoCustomStyleText || pipeline.data.customStyleText,
    );
    const firstFrame = Boolean(pipeline.data.h3Params.firstFrame);
    const audio = pipeline.data.h3Params.audio !== false;
    const totalWeight = targets.reduce((sum, s) => sum + (s.durationSec || 5), 0) || targets.length;
    let cursor = 0;

    const lines: string[] = [
      `目标视频总时长：${totalSeconds} 秒（24 fps），共 ${targets.length} 个连续分镜。`,
      `参考图与镜头一一对应：将依次上传 ${targets.length} 张分镜图作为 <Picture 1> 至 <Picture ${targets.length}>。`,
      `首帧设置：${firstFrame ? "固定 <Picture 1> 为第 0 帧首帧，[Shot 1] 必须从 <Picture 1> 的定格画面自然启动延伸，勿开场硬切" : "全部参考图作为角色、构图与场景参考"}。`,
      `音轨设置：${audio
        ? "开启音轨，请编写随镜头切换自然过渡的环境音效与动作音效；支持按剧情和人物情绪加入简短自然对白，统一用 (S1)：<d>[Chinese] 台词内容</d>（语气、音色、收尾动作写在标签外，每镜最多一句、不超过约 5 字/秒并嘴唇闭合；无对白镜头注明“无台词，嘴唇全程闭合”）"
        : "静音模式，不要添加 <d></d> 对白（各镜须写“无台词，嘴唇全程闭合”），overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
    ];
    if (videoStyle.videoPrompt) {
      lines.push(`【视频拍摄与画面风格预设：${videoStyle.label}】\n请严格贯彻以下风格与声场基调：${videoStyle.videoPrompt}`);
    }
    if (pipeline.data.script.trim()) {
      lines.push(`整体剧情脚本文本：\n${pipeline.data.script.trim().slice(0, 2200)}`);
    }

    const shotBlocks = targets.map((shot, i) => {
      const span = ((shot.durationSec || 5) / totalWeight) * totalSeconds;
      const start = formatSecTimestamp(cursor);
      cursor = i === targets.length - 1 ? totalSeconds : cursor + span;
      const end = formatSecTimestamp(cursor);
      const motionLine = shot.videoMotion.trim() ? `\n动作与台词规划：${shot.videoMotion.trim()}` : "";
      return `[Shot ${i + 1}]（建议时间范围 ${start} - ${end}，对应参考图 <Picture ${i + 1}>，文件 ${shot.outputFile}）：\n画面：${shot.prompt}${motionLine}`;
    });
    lines.push(`分镜列表（请按顺序全部编排进 detailed_description 的时间轴中）：\n\n${shotBlocks.join("\n\n")}`);
    lines.push(`请输出 1 条完整的多镜头 H3 结构化提示词，总时长严格覆盖 00:00.000 至 ${formatSecTimestamp(totalSeconds)}。`);
    return lines.join("\n\n");
  }

  async function generateVideoPrompts(
    pipelineId: string,
    options: {
      mode?: "perShot" | "merged";
      shotIds?: string[];
      overwrite?: boolean;
      h3SingleSystemPrompt?: string;
      h3MultiSystemPrompt?: string;
    } = {},
    signal?: AbortSignal,
  ): Promise<VideoPipelineRecord> {
    let pipeline = db.getPipeline(pipelineId);
    if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
    const mode = options.mode ?? pipeline.data.videoMode;
    const aiRuntime = getAiRuntime();
    const singleSys = options.h3SingleSystemPrompt?.trim()
      || db.listRecipes("h3_single_system").find(r => r.isDefault)?.prompt
      || defaultH3SystemPrompt;
    const multiSys = options.h3MultiSystemPrompt?.trim()
      || db.listRecipes("h3_multi_system").find(r => r.isDefault)?.prompt
      || defaultH3MultiShotSystemPrompt;

    const readyShots = pipeline.data.shots.filter(isShotReady);
    const selectedReady = readyShots.filter(s => s.selectedForVideo !== false);
    const baseTargets = selectedReady.length ? selectedReady : readyShots;

    if (mode === "merged") {
      if (!baseTargets.length) {
        throw Object.assign(new Error("请先在「③ 分镜画面」生成至少 1 张分镜图"), { status: 400 });
      }
      if (baseTargets.length > 9) {
        throw Object.assign(new Error(`H3 多镜直出最多支持 9 张分镜图（当前勾选 ${baseTargets.length} 镜），请减少勾选或改用逐镜拼接模式`), { status: 400 });
      }
      if (!options.overwrite && pipeline.data.mergedH3Prompt.trim()) {
        return pipeline;
      }
      const started = Date.now();
      const reqText = buildMergedH3Request(pipeline, baseTargets);
      const prompts = await draftPrompts(reqText, 1, {
        systemPrompt: multiSys,
        config: aiRuntime.config,
        apiKey: aiRuntime.apiKey,
        signal,
      });
      const text = prompts[0]?.trim();
      if (!text) throw Object.assign(new Error("生成的 H3 多镜提示词为空，请重试"), { status: 502 });
      pipeline = db.getPipeline(pipelineId) ?? pipeline;
      pipeline.data.mergedH3Prompt = text;
      pipeline.data.mergedH3PromptDurationMs = Math.max(0, Date.now() - started);
      return updateAndEmit(pipeline);
    }

    const reqSet = options.shotIds?.length ? new Set(options.shotIds) : null;
    const targets = (reqSet ? readyShots.filter(s => reqSet.has(s.id)) : baseTargets)
      .filter(s => options.overwrite || !s.h3Prompt.trim());

    for (const target of targets) {
      signal?.throwIfAborted();
      pipeline = db.getPipeline(pipelineId) ?? pipeline;
      const idx = pipeline.data.shots.findIndex(s => s.id === target.id);
      if (idx < 0) continue;
      const freshShot = pipeline.data.shots[idx]!;
      const started = Date.now();
      const reqText = buildSingleH3Request(pipeline, freshShot, idx);
      const prompts = await draftPrompts(reqText, 1, {
        systemPrompt: singleSys,
        config: aiRuntime.config,
        apiKey: aiRuntime.apiKey,
        signal,
      });
      const text = prompts[0]?.trim();
      if (!text) throw Object.assign(new Error(`${freshShot.name} 生成的 H3 视频提示词为空`), { status: 502 });
      pipeline = db.getPipeline(pipelineId) ?? pipeline;
      const shotToUpdate = pipeline.data.shots.find(s => s.id === target.id);
      if (shotToUpdate) {
        shotToUpdate.h3Prompt = text;
        shotToUpdate.h3PromptDurationMs = Math.max(0, Date.now() - started);
        pipeline = updateAndEmit(pipeline);
      }
    }
    return db.getPipeline(pipelineId) ?? pipeline;
  }

  async function submitVideo(
    pipelineId: string,
    options: { mode?: "perShot" | "merged"; shotIds?: string[]; approvalPolicy?: ApprovalPolicy } = {},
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
      const shotParams = normalizeParams("h3", { ...h3BaseParams, seconds: shot.durationSec || h3BaseParams.seconds });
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
        pipelineId: pipeline.id,
        pipelineStage: "video",
        pipelineItems: links,
        ...(stylePayload ? { stylePreset: stylePayload } : {}),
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
      const needMergedPrompt = pipeline.data.videoMode === "merged" && !pipeline.data.mergedH3Prompt.trim();
      const needPerShotPrompts = pipeline.data.videoMode === "perShot" && targets.some(s => !s.h3Prompt.trim());

      if (needMergedPrompt || needPerShotPrompts) {
        pipeline.data.autoRun = {
          active: true,
          stage: "videoPrompts",
          message: "分镜图全部就绪，正在由 AI 自动生成 H3 视频提示词…",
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

      fresh.data.autoRun = {
        active: true,
        stage: "video",
        message: fresh.data.videoMode === "merged"
          ? "正在提交 H3 多镜合集视频渲染…"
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
      } else if (link.kind === "video") {
        const shot = pipeline.data.shots.find(s => s.id === link.itemId);
        if (shot && (!shot.videoJobId || shot.videoJobId === job.id || shot.videoBatchId === batch.id)) {
          if (job.status === "saved" && job.outputFile) {
            shot.videoOutputFile = job.outputFile;
          }
          dirty = true;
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
