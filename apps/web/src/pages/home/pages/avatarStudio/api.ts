import http from "@/lib/http";
import type {
  AiConfig,
  AiProfile,
  ApprovalPolicy,
  BatchRecord,
  BootstrapData,
  ImageMetadata,
  InboxData,
  Recipe,
  ResourceScan,
  StitchedVideoRecord,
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

export const studioApi = {
  bootstrap: () => http<BootstrapData>({ method: "GET", url: "/api/avatarStudio/bootstrap" }),

  scanResources: (directory?: string, browse = false) =>
    http<ResourceScan | null>({
      method: "POST",
      url: "/api/avatarStudio/resources/scan",
      data: { directory, browse },
      timeout: browse ? 300_000 : 60_000,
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
      filenames: string[];
      sourceStoryboardBatchId?: string;
      outputTemplate?: string;
    },
    signal?: AbortSignal,
  ) =>
    http<{ stitched: StitchedVideoRecord; batches: BatchRecord[] }>({
      method: "POST",
      url: "/api/avatarStudio/batches/concatVideos",
      data: payload,
      timeout: 300_000,
      signal,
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
    payload: { mode: string; prompt: string; negative?: string; feedback: string },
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
