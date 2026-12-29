import { computed, inject, provide, ref, shallowRef, type InjectionKey, type Ref } from "vue";
import { studioApi } from "./api";
import type {
  AiProfile,
  BatchRecord,
  BootstrapData,
  ComfyStatus,
  DraftStreamState,
  InboxData,
  LightboxItem,
  LiveProgress,
  NavTab,
  Recipe,
  RegenerateImageTarget,
  ResourceScan,
  ReuseDraftPayload,
  ToastMessage,
  VideoPipelineRecord,
  VideoStoryRecord,
  WorkspaceEntry,
} from "./types";

export interface LightboxState {
  items: LightboxItem[];
  index: number;
  onToggleSelect?: (item: LightboxItem) => void;
  isSelected?: (item: LightboxItem) => boolean;
}

export function createStudioContext(externalTab?: Ref<NavTab>) {
  const loading = ref(true);
  const bootError = ref<string | null>(null);
  const initialized = ref(false);
  const bootstrap = shallowRef<BootstrapData | null>(null);
  const tab = externalTab ?? ref<NavTab>("library");

  const scan = shallowRef<ResourceScan | null>(null);
  const scanning = ref(false);
  const scanError = ref<string | null>(null);
  const workspaces = ref<WorkspaceEntry[]>([]);

  const inbox = shallowRef<InboxData | null>(null);
  const loadingInbox = ref(false);

  const recipes = ref<Recipe[]>([]);
  const batches = ref<BatchRecord[]>([]);
  const pipelines = ref<VideoPipelineRecord[]>([]);
  const stories = ref<VideoStoryRecord[]>([]);
  const comfyStatus = ref<ComfyStatus | null>(null);
  const liveProgress = ref<LiveProgress>({
    promptId: null,
    node: null,
    step: 0,
    maxSteps: 0,
    previewDataUrl: null,
  });

  const videoPostProgress = ref<{
    pipelineId: string | null;
    storyId: string | null;
    operation: string;
    completed: number;
    total: number;
  } | null>(null);

  const draftStream = ref<DraftStreamState>({
    draftId: null,
    running: false,
    completed: 0,
    total: 0,
    prompts: [],
    error: null,
  });

  const lightbox = shallowRef<LightboxState | null>(null);
  const reviewBatchId = ref<string | null>(null);
  const reviewPickerTarget = shallowRef<{ batchId: string; jobId: string; initialAttempt?: number } | null>(null);
  const characterFolder = ref<string | null>(null);
  const regenerateTarget = shallowRef<RegenerateImageTarget | null>(null);
  const reuseDraft = shallowRef<ReuseDraftPayload | null>(null);
  const pendingSelectFolder = ref<string | null>(null);
  const toasts = ref<ToastMessage[]>([]);

  const currentRoot = computed(() => scan.value?.root || bootstrap.value?.dataDir || "");

  let refreshTimer: number | null = null;
  let queueEventVersion = 0;
  let eventSource: EventSource | null = null;
  let disposed = false;

  function dismissToast(id: string) {
    toasts.value = toasts.value.filter(t => t.id !== id);
  }

  function pushToast(toast: Omit<ToastMessage, "id">) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    toasts.value = [...toasts.value.slice(-4), { ...toast, id }];
    const ttl = toast.undo ? 8000 : 4000;
    window.setTimeout(() => {
      dismissToast(id);
    }, ttl);
  }

  function applyBootstrap(data: BootstrapData) {
    bootstrap.value = data;
    workspaces.value = data.workspaces;
    recipes.value = data.recipes;
    batches.value = data.batches;
    comfyStatus.value = data.comfyStatus;
  }

  function applyAiProfile(profile: AiProfile) {
    if (!bootstrap.value) return;
    bootstrap.value = {
      ...bootstrap.value,
      aiConfig: profile.aiConfig,
      aiKeyConfigured: profile.aiKeyConfigured,
    };
  }

  async function loadWorkspace(directory?: string) {
    scanning.value = true;
    scanError.value = null;
    try {
      const result = await studioApi.scanResources(directory);
      if (result) {
        scan.value = result;
        if (result.workspaces) workspaces.value = result.workspaces;
        localStorage.setItem("avatarStudio.lastRoot", result.root);
        studioApi.getInbox(result.root).then(d => { inbox.value = d; }).catch(() => {});
        studioApi.listPipelines(result.root).then(list => { pipelines.value = list; }).catch(() => {});
        studioApi.listStories(result.root).then(list => { stories.value = list; }).catch(() => {});
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      scanError.value = msg;
      pushToast({ kind: "error", text: msg });
    } finally {
      scanning.value = false;
    }
  }

  async function refreshWorkspace() {
    if (!currentRoot.value) return;
    await loadWorkspace(currentRoot.value);
  }

  async function refreshInbox() {
    const root = currentRoot.value;
    if (!root) return;
    loadingInbox.value = true;
    try {
      inbox.value = await studioApi.getInbox(root);
    } catch {
      // 忽略静默刷新失败
    } finally {
      loadingInbox.value = false;
    }
  }

  async function refreshRecipes() {
    recipes.value = await studioApi.listRecipes();
  }

  function setRecipes(list: Recipe[]) {
    recipes.value = list;
  }

  async function refreshBatches() {
    const version = queueEventVersion;
    const list = await studioApi.listBatches();
    if (version === queueEventVersion) batches.value = list;
  }

  async function refreshPipelines(root?: string) {
    const targetRoot = root ?? currentRoot.value;
    if (!targetRoot) return;
    pipelines.value = await studioApi.listPipelines(targetRoot);
  }

  function upsertPipeline(record: VideoPipelineRecord) {
    if (currentRoot.value && record.workspaceRoot !== currentRoot.value) return;
    const idx = pipelines.value.findIndex(p => p.id === record.id);
    if (idx >= 0) {
      const next = [...pipelines.value];
      next[idx] = record;
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      pipelines.value = next;
    } else {
      pipelines.value = [record, ...pipelines.value];
    }
  }

  function removePipelineLocal(id: string) {
    pipelines.value = pipelines.value.filter(p => p.id !== id);
  }

  async function refreshStories(root?: string) {
    const targetRoot = root ?? currentRoot.value;
    if (!targetRoot) return;
    stories.value = await studioApi.listStories(targetRoot);
  }

  function upsertStory(record: VideoStoryRecord) {
    if (currentRoot.value && record.workspaceRoot !== currentRoot.value) return;
    const idx = stories.value.findIndex(s => s.id === record.id);
    if (idx >= 0) {
      const next = [...stories.value];
      next[idx] = record;
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      stories.value = next;
    } else {
      stories.value = [record, ...stories.value];
    }
  }

  function removeStoryLocal(id: string) {
    stories.value = stories.value.filter(s => s.id !== id);
  }

  async function controlBatch(batchId: string, action: string, extra?: Record<string, unknown>) {
    const version = queueEventVersion;
    const res = await studioApi.controlBatch(batchId, action, extra);
    if (version === queueEventVersion) batches.value = res.batches;
    return res.batch;
  }

  async function enqueueBatch(payload: Record<string, unknown>, extraReferences?: File[]) {
    const batch = await studioApi.enqueueBatch(payload, extraReferences);
    await refreshBatches();
    return batch;
  }

  async function startAiDraft(requirement: string, count: number, systemPrompt?: string) {
    draftStream.value = { draftId: null, running: true, completed: 0, total: count, prompts: [], error: null };
    try {
      const { draftId } = await studioApi.startDraftStream(requirement, count, systemPrompt);
      draftStream.value = { ...draftStream.value, draftId };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      draftStream.value = { ...draftStream.value, running: false, error: msg };
      throw error;
    }
  }

  async function cancelAiDraft() {
    const id = draftStream.value.draftId;
    if (id) {
      await studioApi.cancelDraft(id).catch(() => {});
    }
  }

  function clearDraftStream() {
    draftStream.value = { draftId: null, running: false, completed: 0, total: 0, prompts: [], error: null };
  }

  function connectEvents() {
    if (eventSource || disposed) return;
    const es = new EventSource("/api/avatarStudio/events");
    eventSource = es;

    es.addEventListener("comfy:status", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as ComfyStatus;
        comfyStatus.value = data;
        if (!data.currentPromptId) {
          liveProgress.value = { promptId: null, node: null, step: 0, maxSteps: 0, previewDataUrl: null };
        }
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("comfy:progress", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        liveProgress.value = {
          ...liveProgress.value,
          promptId: data.promptId,
          node: data.node,
          step: data.step,
          maxSteps: data.maxSteps,
        };
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("comfy:preview", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        liveProgress.value = { ...liveProgress.value, previewDataUrl: data.dataUrl };
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("queue:updated", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(data.batches)) {
          queueEventVersion++;
          batches.value = data.batches;
        }
        if (data.reviewBatchId) {
          reviewBatchId.value = data.reviewBatchId;
          pushToast({ kind: "warn", text: "结果已生成，请审核确认后继续剩余任务" });
        }
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("resources:changed", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        if (data.root && data.root === currentRoot.value) {
          if (refreshTimer !== null) window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => {
            const root = currentRoot.value;
            if (!root) return;
            studioApi.scanResources(root).then(res => {
              if (res) scan.value = res;
            }).catch(() => {});
            studioApi.getInbox(root).then(d => { inbox.value = d; }).catch(() => {});
          }, 350);
        }
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("ai:configChanged", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as AiProfile;
        if (data?.aiConfig) applyAiProfile(data);
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("pipeline:updated", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { pipeline?: VideoPipelineRecord };
        if (data?.pipeline) upsertPipeline(data.pipeline);
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("pipeline:deleted", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { id?: string };
        if (data?.id) removePipelineLocal(data.id);
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("story:updated", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { story?: VideoStoryRecord };
        if (data?.story) upsertStory(data.story);
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("story:deleted", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { id?: string };
        if (data?.id) removeStoryLocal(data.id);
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("video:postProgress", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          pipelineId?: string | null;
          storyId?: string | null;
          operation?: string;
          completed?: number;
          total?: number;
        };
        if (data?.operation) {
          videoPostProgress.value = {
            pipelineId: data.pipelineId ?? null,
            storyId: data.storyId ?? null,
            operation: data.operation,
            completed: Number(data.completed) || 0,
            total: Number(data.total) || 0,
          };
        }
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("draft:progress", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        draftStream.value = {
          draftId: data.draftId,
          running: true,
          completed: data.completed,
          total: data.total,
          prompts: data.prompts,
          error: null,
        };
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("draft:done", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        draftStream.value = {
          ...draftStream.value,
          running: false,
          completed: data.prompts.length,
          prompts: data.prompts,
          error: null,
        };
        pushToast({ kind: "success", text: `AI 起草完成，共 ${data.prompts.length} 条提示词` });
      } catch {
        // 忽略非法事件
      }
    });

    es.addEventListener("draft:error", ev => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        const partial = Array.isArray(data.partialPrompts) && data.partialPrompts.length
          ? data.partialPrompts
          : draftStream.value.prompts;
        draftStream.value = {
          ...draftStream.value,
          running: false,
          prompts: partial,
          completed: partial.length,
          error: data.cancelled ? "已取消起草（已保留先前完成的提示词）" : data.error,
        };
        pushToast({
          kind: data.cancelled ? "info" : "error",
          text: data.cancelled ? "已取消 AI 起草" : `AI 起草失败：${data.error}`,
        });
      } catch {
        // 忽略非法事件
      }
    });
  }

  function disconnectEvents() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (refreshTimer !== null) {
      window.clearTimeout(refreshTimer);
      refreshTimer = null;
    }
  }

  async function init() {
    if (initialized.value) return;
    initialized.value = true;
    loading.value = true;
    bootError.value = null;
    try {
      const data = await studioApi.bootstrap();
      if (disposed) return;
      applyBootstrap(data);
      connectEvents();
      const preferred = localStorage.getItem("avatarStudio.lastRoot") || data.workspaces[0]?.rootPath || data.dataDir;
      try {
        const initialScan = await studioApi.scanResources(preferred);
        if (!disposed && initialScan) {
          scan.value = initialScan;
          if (initialScan.workspaces) workspaces.value = initialScan.workspaces;
          studioApi.getInbox(initialScan.root).then(d => { if (!disposed) inbox.value = d; }).catch(() => {});
          studioApi.listPipelines(initialScan.root).then(list => { if (!disposed) pipelines.value = list; }).catch(() => {});
          studioApi.listStories(initialScan.root).then(list => { if (!disposed) stories.value = list; }).catch(() => {});
        }
      } catch {
        if (!disposed) {
          const fallbackScan = await studioApi.scanResources(data.dataDir);
          if (!disposed && fallbackScan) {
            scan.value = fallbackScan;
            if (fallbackScan.workspaces) workspaces.value = fallbackScan.workspaces;
            studioApi.getInbox(fallbackScan.root).then(d => { if (!disposed) inbox.value = d; }).catch(() => {});
            studioApi.listPipelines(fallbackScan.root).then(list => { if (!disposed) pipelines.value = list; }).catch(() => {});
            studioApi.listStories(fallbackScan.root).then(list => { if (!disposed) stories.value = list; }).catch(() => {});
          }
        }
      }
    } catch (error) {
      if (!disposed) {
        initialized.value = false;
        bootError.value = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (!disposed) loading.value = false;
    }
  }

  function dispose() {
    disposed = true;
    disconnectEvents();
  }

  return {
    loading,
    bootError,
    bootstrap,
    tab,
    setTab: (next: NavTab) => { tab.value = next; },

    scan,
    scanning,
    scanError,
    currentRoot,
    workspaces,
    loadWorkspace,
    refreshWorkspace,

    inbox,
    loadingInbox,
    refreshInbox,

    recipes,
    refreshRecipes,
    setRecipes,

    batches,
    pipelines,
    stories,
    comfyStatus,
    liveProgress,
    videoPostProgress,
    clearVideoPostProgress: () => { videoPostProgress.value = null; },
    refreshBatches,
    refreshPipelines,
    upsertPipeline,
    removePipelineLocal,
    refreshStories,
    upsertStory,
    removeStoryLocal,
    controlBatch,
    enqueueBatch,

    draftStream,
    startAiDraft,
    cancelAiDraft,
    clearDraftStream,

    lightbox,
    openLightbox: (
      items: LightboxItem[],
      index: number,
      opts?: { onToggleSelect?: (item: LightboxItem) => void; isSelected?: (item: LightboxItem) => boolean },
    ) => { lightbox.value = { items, index, ...opts }; },
    closeLightbox: () => { lightbox.value = null; },

    reviewBatchId,
    openReview: (id: string) => { reviewBatchId.value = id; },
    closeReview: () => { reviewBatchId.value = null; },

    reviewPickerTarget,
    openReviewPicker: (batchId: string, jobId: string, initialAttempt?: number) => {
      reviewPickerTarget.value = { batchId, jobId, initialAttempt };
    },
    closeReviewPicker: () => { reviewPickerTarget.value = null; },

    characterFolder,
    openCharacter: (folder: string) => { characterFolder.value = folder; },
    closeCharacter: () => { characterFolder.value = null; },

    regenerateTarget,
    openRegenerateImage: (target: RegenerateImageTarget) => { regenerateTarget.value = target; },
    closeRegenerateImage: () => { regenerateTarget.value = null; },

    reuseDraft,
    triggerReuseDraft: (payload: ReuseDraftPayload) => {
      reuseDraft.value = payload;
      tab.value = payload.targetTab;
    },
    consumeReuseDraft: () => { reuseDraft.value = null; },

    pendingSelectFolder,
    selectFolderForQwen: (folder: string) => {
      pendingSelectFolder.value = folder;
      tab.value = "library";
    },
    consumePendingSelectFolder: () => { pendingSelectFolder.value = null; },

    applyBootstrap,
    applyAiProfile,
    toasts,
    pushToast,
    dismissToast,

    init,
    connectEvents,
    disconnectEvents,
    dispose,
  };
}

export type StudioContext = ReturnType<typeof createStudioContext>;

const studioContextKey: InjectionKey<StudioContext> = Symbol("avatarStudioContext");

export function provideStudioContext(ctx: StudioContext) {
  provide(studioContextKey, ctx);
}

export function useStudio(): StudioContext {
  const ctx = inject(studioContextKey);
  if (!ctx) throw new Error("useStudio 必须在 avatarStudio 容器内使用");
  return ctx;
}
