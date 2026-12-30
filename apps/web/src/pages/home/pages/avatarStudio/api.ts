import http from "@/lib/http";
import type {
  AiConfig,
  AiProfile,
  ApprovalPolicy,
  BatchRecord,
  BootstrapData,
  ExpandedStoryEpisodeDraft,
  ExpandedStoryPlanResult,
  ImageMetadata,
  InboxData,
  PipelineAspectRatio,
  PipelinePlanResult,
  PipelineVideoMode,
  Recipe,
  ResourceScan,
  ShotTransitionType,
  StitchedVideoRecord,
  StudioAiBinding,
  StudioWorkflowBindingInfo,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryData,
  VideoStoryRecord,
  WorkflowKind,
  WorkspaceEntry,
} from "./types";

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function mediaResourceUrl(scanId: string, folderIndex: number, fileIndex: number, version?: string): string {
  const params = new URLSearchParams({
    scanId,
    folderIndex: String(folderIndex),
    fileIndex: String(fileIndex),
  });
  if (version) params.set("v", version);
  return `/api/avatarStudio/media/resource?${params.toString()}`;
}

export function mediaFileUrl(root: string, folder: string, name: string, version?: string): string {
  const params = new URLSearchParams({ root, folder, name });
  if (version) params.set("v", version);
  return `/api/avatarStudio/media/file?${params.toString()}`;
}

export function mediaPreviewUrl(batchId: string, cacheBust?: number): string {
  const params = new URLSearchParams({ batchId });
  if (cacheBust) params.set("t", String(cacheBust));
  return `/api/avatarStudio/media/preview?${params.toString()}`;
}

export function mediaBatchAssetUrl(batchId: string, assetId: string): string {
  const params = new URLSearchParams({ batchId, assetId });
  return `/api/avatarStudio/media/asset?${params.toString()}`;
}

export function mediaReviewImageUrl(batchId: string, jobId: string, attempt: number): string {
  const params = new URLSearchParams({
    batchId,
    jobId,
    attempt: String(attempt),
  });
  return `/api/avatarStudio/media/reviewImage?${params.toString()}`;
}

export function mediaPipelineAssetUrl(pipelineId: string, assetId: string): string {
  const params = new URLSearchParams({ pipelineId, assetId });
  return `/api/avatarStudio/media/pipelineAsset?${params.toString()}`;
}

export function mediaStoryAssetUrl(storyId: string, assetId: string): string {
  const params = new URLSearchParams({ storyId, assetId });
  return `/api/avatarStudio/media/storyAsset?${params.toString()}`;
}

export const studioApi = {
  bootstrap: () => http<BootstrapData>({ method: "GET", url: "/api/avatarStudio/bootstrap" }),

  scanResources: (directory?: string) =>
    http<ResourceScan | null>({
      method: "POST",
      url: "/api/avatarStudio/resources/scan",
      data: { directory },
      timeout: 60_000,
    }),

  fileOp: (payload: {
    root: string;
    op: "delete" | "restore" | "promote-variant" | "rename";
    folder: string;
    filename: string;
    newName?: string;
    targetFilename?: string;
    trashName?: string;
  }) => http<Record<string, string | null>>({ method: "POST", url: "/api/avatarStudio/resources/fileOp", data: payload }),

  getMeta: (root: string, folder: string, name: string) =>
    http<ImageMetadata>({ method: "GET", url: "/api/avatarStudio/resources/meta", params: { root, folder, name } }),

  saveToAssets: (payload: { root?: string; folder: string; filename: string; targetFolder?: string }) =>
    http<{ assetPath: string }>({ method: "POST", url: "/api/avatarStudio/resources/saveToAssets", data: payload }),

  getInbox: (root: string) =>
    http<InboxData>({ method: "GET", url: "/api/avatarStudio/inbox/list", params: { root } }),

  promoteInbox: (root: string, filenames: string[]) =>
    http<{ promoted: { filename: string; folder: string }[]; next: string }>({
      method: "POST",
      url: "/api/avatarStudio/inbox/promote",
      data: { root, filenames },
    }),

  rateImage: (root: string, folder: string, filename: string, rating: number) =>
    http({ method: "POST", url: "/api/avatarStudio/inbox/rate", data: { root, folder, filename, rating } }),

  saveWorkspacePrefs: (root: string, lastPreview?: string | null, lastReference?: string | null) =>
    http<WorkspaceEntry[]>({
      method: "POST",
      url: "/api/avatarStudio/workspaces/prefs",
      data: { root, lastPreview, lastReference },
    }),

  removeWorkspace: (root: string) =>
    http<WorkspaceEntry[]>({ method: "POST", url: "/api/avatarStudio/workspaces/remove", data: { root } }),

  listRecipes: () => http<Recipe[]>({ method: "GET", url: "/api/avatarStudio/recipes/list" }),

  saveRecipe: (recipe: Partial<Recipe> & { name: string; scope: Recipe["scope"]; prompt: string }) =>
    http<{ saved: Recipe; recipes: Recipe[] }>({ method: "POST", url: "/api/avatarStudio/recipes/save", data: recipe }),

  deleteRecipe: (id: string) =>
    http<{ recipes: Recipe[] }>({ method: "POST", url: "/api/avatarStudio/recipes/remove", data: { id } }),

  listBatches: () => http<BatchRecord[]>({ method: "GET", url: "/api/avatarStudio/batches/list" }),

  enqueueBatch: async (payload: Record<string, unknown>, extraReferences?: File[]) => {
    const data: Record<string, unknown> = { ...payload };
    if (extraReferences?.length) {
      data.extraReferences = await Promise.all(
        extraReferences.map(async file => ({
          filename: file.name,
          contentBase64: await fileToBase64(file),
        })),
      );
    }
    return http<BatchRecord>({
      method: "POST",
      url: "/api/avatarStudio/batches/create",
      data,
      timeout: 120_000,
    });
  },

  controlBatch: (batchId: string, action: string, extra?: Record<string, unknown>) =>
    http<{ batch: BatchRecord | null; batches: BatchRecord[] }>({
      method: "POST",
      url: "/api/avatarStudio/batches/control",
      data: { batchId, action, ...(extra ?? {}) },
    }),

  reorderBatches: (batchIds: string[]) =>
    http<BatchRecord[]>({ method: "POST", url: "/api/avatarStudio/batches/reorder", data: { batchIds } }),

  concatVideos: (
    payload: {
      root?: string;
      folder: string;
      filenames?: string[];
      clips?: {
        folder: string;
        filename: string;
        trimStartSec?: number;
        trimEndSec?: number;
        speed?: number;
        muteAudio?: boolean;
      }[];
      transitions?: ShotTransitionType[];
      transitionDurations?: number[];
      loudnorm?: boolean;
      sourceStoryboardBatchId?: string;
      pipelineId?: string;
      outputTemplate?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<{ stitched: StitchedVideoRecord; batches: BatchRecord[]; pipeline?: VideoPipelineRecord }>({
      method: "POST",
      url: "/api/avatarStudio/batches/concatVideos",
      data: payload,
      timeout: 300_000,
      signal,
    }),

  getLocalVideoCapabilities: () =>
    http<{
      models: {
        id: "rife" | "realEsrgan" | "whisper";
        name: string;
        installed: boolean;
        canRun: boolean;
        installing: boolean;
      }[];
    }>({
      method: "GET",
      url: "/api/avatarStudio/video/localCapabilities",
    }),

  extractVideoSubtitles: (
    payload: {
      root?: string;
      folder?: string;
      filename?: string;
      pipelineId?: string;
      source?: "whisper" | "script";
      language?: "auto" | "zh" | "en" | "ja" | "ko";
    },
    signal?: AbortSignal,
  ) =>
    http<{ srt: string; cueCount: number }>({
      method: "POST",
      url: "/api/avatarStudio/video/extractSubtitles",
      data: payload,
      timeout: 600_000,
      signal,
    }),

  postProcessVideo: (
    payload: {
      root?: string;
      folder: string;
      filename: string;
      pipelineId?: string;
      storyId?: string;
      operation: "interpolate" | "upscale" | "burnSubtitles";
      factor?: 2 | 4;
      scale?: 2 | 4;
      srtContent?: string;
      fontSize?: number;
      marginV?: number;
      position?: "bottom" | "top";
    },
    signal?: AbortSignal,
  ) =>
    http<{
      processed: StitchedVideoRecord;
      pipeline?: VideoPipelineRecord;
      story?: VideoStoryRecord;
    }>({
      method: "POST",
      url: "/api/avatarStudio/video/postProcess",
      data: payload,
      timeout: 1_800_000,
      signal,
    }),

  listPipelines: (root?: string) =>
    http<VideoPipelineRecord[]>({
      method: "GET",
      url: "/api/avatarStudio/pipelines/list",
      params: root ? { root } : undefined,
    }),

  createPipeline: (payload: {
    root?: string;
    title?: string;
    parentFolder?: string;
    aspectRatio?: PipelineAspectRatio;
  }) =>
    http<VideoPipelineRecord>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/create",
      data: payload,
    }),

  savePipeline: (payload: { id: string; title?: string; data: VideoPipelineData }) =>
    http<VideoPipelineRecord>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/save",
      data: payload,
    }),

  deletePipeline: (id: string) =>
    http<{ deleted: boolean }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/remove",
      data: { id },
    }),

  uploadPipelineAsset: async (pipelineId: string, file: File) =>
    http<{ assetId: string; filename: string; kind?: "image" | "audio" }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/uploadAsset",
      data: {
        pipelineId,
        filename: file.name,
        contentBase64: await fileToBase64(file),
      },
      timeout: 90_000,
    }),

  planPipeline: (
    payload: {
      pipelineId?: string;
      storyId?: string;
      episodeId?: string;
      aiBinding?: StudioAiBinding | null;
      script: string;
      count?: number;
      aspectRatio?: PipelineAspectRatio;
      styleLabel?: string;
      stylePrompt?: string;
      characters?: { name: string; description?: string }[];
      existingLooks?: { id: string; characterIndex: number; name: string; outfitDescription?: string; ready: boolean }[];
      existingScenes?: { id: string; name: string; description?: string; ready: boolean }[];
      storyContext?: string;
      systemPrompt?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<PipelinePlanResult>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/plan",
      data: payload,
      timeout: 180_000,
      signal,
    }),

  listStories: (root?: string) =>
    http<VideoStoryRecord[]>({
      method: "GET",
      url: "/api/avatarStudio/stories/list",
      params: root ? { root } : undefined,
    }),

  createStory: (payload: {
    root?: string;
    title?: string;
    parentFolder?: string;
    aspectRatio?: PipelineAspectRatio;
  }) =>
    http<VideoStoryRecord>({
      method: "POST",
      url: "/api/avatarStudio/stories/create",
      data: payload,
    }),

  saveStory: (payload: { id: string; title?: string; data: VideoStoryData }) =>
    http<VideoStoryRecord>({
      method: "POST",
      url: "/api/avatarStudio/stories/save",
      data: payload,
    }),

  deleteStory: (id: string) =>
    http<{ deleted: boolean }>({
      method: "POST",
      url: "/api/avatarStudio/stories/remove",
      data: { id },
    }),

  uploadStoryAsset: async (storyId: string, file: File) =>
    http<{ assetId: string; filename: string }>({
      method: "POST",
      url: "/api/avatarStudio/stories/uploadAsset",
      data: {
        storyId,
        filename: file.name,
        contentBase64: await fileToBase64(file),
      },
      timeout: 60_000,
    }),

  expandStory: (
    payload: {
      storyId?: string;
      aiBinding?: StudioAiBinding | null;
      background?: string;
      premise: string;
      episodeCount?: number;
      aspectRatio?: PipelineAspectRatio;
      styleLabel?: string;
      stylePrompt?: string;
      characters?: { name: string; description?: string; hasImage?: boolean }[];
      systemPrompt?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<ExpandedStoryPlanResult>({
      method: "POST",
      url: "/api/avatarStudio/stories/expand",
      data: payload,
      timeout: 180_000,
      signal,
    }),

  submitStoryCharacters: (payload: {
    storyId: string;
    characterIds?: string[];
    force?: boolean;
    size?: string;
  }) =>
    http<{ batch: BatchRecord | null; story: VideoStoryRecord }>({
      method: "POST",
      url: "/api/avatarStudio/stories/submitCharacters",
      data: payload,
      timeout: 60_000,
    }),

  rewriteStoryEpisode: (
    payload: {
      storyId?: string;
      episodeId?: string;
      aiBinding?: StudioAiBinding | null;
      storyTitle?: string;
      background?: string;
      outline?: string;
      episodeNumber: number;
      currentTitle?: string;
      currentSynopsis?: string;
      prevSummary?: string;
      nextSummary?: string;
      feedback?: string;
      characters?: { name: string; description?: string }[];
      styleLabel?: string;
      stylePrompt?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<ExpandedStoryEpisodeDraft>({
      method: "POST",
      url: "/api/avatarStudio/stories/rewriteEpisode",
      data: payload,
      timeout: 160_000,
      signal,
    }),

  openStoryEpisode: (payload: { storyId: string; episodeId: string }) =>
    http<{ story: VideoStoryRecord; pipeline: VideoPipelineRecord }>({
      method: "POST",
      url: "/api/avatarStudio/stories/openEpisode",
      data: payload,
      timeout: 60_000,
    }),

  concatStoryEpisodes: (
    payload: {
      storyId: string;
      clips: { folder: string; filename: string }[];
      outputTemplate?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<{ stitched: StitchedVideoRecord; story: VideoStoryRecord }>({
      method: "POST",
      url: "/api/avatarStudio/stories/concatEpisodes",
      data: payload,
      timeout: 300_000,
      signal,
    }),

  submitPipelineAssets: (payload: {
    pipelineId: string;
    lookIds?: string[];
    sceneIds?: string[];
    force?: boolean;
  }) =>
    http<{ batches: BatchRecord[]; pipeline: VideoPipelineRecord | null }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/submitAssets",
      data: payload,
      timeout: 60_000,
    }),

  submitPipelineShots: (payload: {
    pipelineId: string;
    shotIds?: string[];
    force?: boolean;
    rerollSeed?: boolean;
    approvalPolicy?: ApprovalPolicy;
  }) =>
    http<{ batch: BatchRecord | null; pipeline: VideoPipelineRecord | null }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/submitShots",
      data: payload,
      timeout: 60_000,
    }),

  generatePipelineVideoPrompts: (
    payload: {
      pipelineId: string;
      mode?: PipelineVideoMode;
      shotIds?: string[];
      groupIds?: string[];
      overwrite?: boolean;
      replanDirecting?: boolean;
      h3SingleSystemPrompt?: string;
      h3MultiSystemPrompt?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<{ pipeline: VideoPipelineRecord }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/generateVideoPrompts",
      data: payload,
      timeout: 300_000,
      signal,
    }),

  submitPipelineVideo: (payload: {
    pipelineId: string;
    mode?: PipelineVideoMode;
    shotIds?: string[];
    groupIds?: string[];
    approvalPolicy?: ApprovalPolicy;
  }) =>
    http<{ batch: BatchRecord; pipeline: VideoPipelineRecord | null }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/submitVideo",
      data: payload,
      timeout: 60_000,
    }),

  controlPipelineAutoRun: (payload: {
    pipelineId: string;
    action: "start" | "stop";
    h3SingleSystemPrompt?: string;
    h3MultiSystemPrompt?: string;
  }) =>
    http<{ pipeline: VideoPipelineRecord }>({
      method: "POST",
      url: "/api/avatarStudio/pipelines/autoRun",
      data: payload,
      timeout: 60_000,
    }),

  getAiConfig: () => http<AiProfile>({ method: "GET", url: "/api/avatarStudio/ai/config" }),

  saveAiConfig: (payload: { aiConfig?: Partial<AiConfig>; aiApiKey?: string }) =>
    http<AiProfile>({ method: "POST", url: "/api/avatarStudio/ai/saveConfig", data: payload }),

  fetchAiModels: (payload?: { endpoint?: string; aiApiKey?: string }, signal?: AbortSignal) =>
    http<{ models: string[] }>({
      method: "POST",
      url: "/api/avatarStudio/ai/models",
      data: payload ?? {},
      timeout: 20_000,
      signal,
    }),

  generatePrompts: (requirement: string, count: number, systemPrompt: string | undefined, signal?: AbortSignal) =>
    http<{ draftId: string; prompts: string[] }>({
      method: "POST",
      url: "/api/avatarStudio/ai/draft",
      data: { requirement, count, systemPrompt, stream: false },
      timeout: 140_000,
      signal,
    }),

  generatePrompt: (requirement: string, systemPrompt: string | undefined, signal: AbortSignal) =>
    http<{ prompts: string[] }>({
      method: "POST",
      url: "/api/avatarStudio/ai/draft",
      data: { requirement, count: 1, systemPrompt, stream: false },
      timeout: 140_000,
      signal,
    }),

  startDraftStream: (requirement: string, count: number, systemPrompt?: string) =>
    http<{ draftId: string }>({
      method: "POST",
      url: "/api/avatarStudio/ai/draft",
      data: { requirement, count, systemPrompt, stream: true },
    }),

  cancelDraft: (draftId: string) =>
    http<{ cancelled: boolean }>({ method: "POST", url: "/api/avatarStudio/ai/cancelDraft", data: { draftId } }),

  refinePrompt: (
    payload: {
      mode: string;
      prompt: string;
      negative?: string;
      feedback: string;
      pipelineId?: string;
      storyId?: string;
      episodeId?: string;
      aiBinding?: StudioAiBinding | null;
    },
    signal?: AbortSignal,
  ) =>
    http<{ prompt: string; negative: string; summary: string }>({
      method: "POST",
      url: "/api/avatarStudio/ai/refine",
      data: payload,
      timeout: 140_000,
      signal,
    }),

  analyzeImagePrompt: (
    payload: {
      uploadedImage?: { filename: string; contentBase64: string };
      workspaceImage?: { root?: string; folder: string; filename: string };
      requirement?: string;
      systemPrompt?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<{ prompt: string }>({
      method: "POST",
      url: "/api/avatarStudio/ai/analyzeImage",
      data: payload,
      timeout: 140_000,
      signal,
    }),

  checkH3Models: () => http<{ missing: string[] }>({ method: "GET", url: "/api/avatarStudio/comfy/h3Models" }),

  syncComfyWorkflows: () =>
    http<{
      created: string[];
      existing: string[];
      workflowBindings: Record<WorkflowKind, StudioWorkflowBindingInfo | null>;
      comfyServerPresets: string[];
    }>({ method: "POST", url: "/api/avatarStudio/comfy/syncWorkflows" }),

  testComfy: () =>
    http<{
      ok: boolean;
      server: string;
      queueRunning?: number;
      queuePending?: number;
      devices?: { name: string; type: string; vramTotal?: number; vramFree?: number }[];
      error?: string;
    }>({ method: "GET", url: "/api/avatarStudio/comfy/test" }),

  updateSettings: (payload: {
    server?: string;
    aiConfig?: Partial<AiConfig>;
    aiApiKey?: string;
    defaultApprovalPolicy?: ApprovalPolicy;
    storyboardSystemPrompt?: string | null;
    imageAnalyzeSystemPrompt?: string | null;
  }) => http<BootstrapData>({ method: "POST", url: "/api/avatarStudio/settings/save", data: payload }),
};
