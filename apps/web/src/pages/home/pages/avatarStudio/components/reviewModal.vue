<template>
  <div v-if="reviewBatchId && batch && reviewJob" class="modalBackdrop" @click="closeReview">
    <div class="modalBox modalXl" @click.stop>
      <div class="modalHead reviewHead">
        <div class="headTitleWrap">
          <span class="studioTag noWrap" :class="isFailed ? 'danger' : 'warn'">
            {{ isFailed ? `首${unit}生成失败` : isVideo ? `视频审核 · 第 ${reviewJob.seq + 1} 条` : "首图对照审核台" }}
          </span>
          <span class="ellipsis" :title="batch.title">{{ batch.title }}</span>
          <span class="mutedText mono ellipsis" :title="reviewJob.outputFile">
            {{ reviewJob.folder }}/{{ reviewJob.outputFile }}{{ reviewJob.seed !== null ? ` · seed ${reviewJob.seed}` : "" }}
          </span>
        </div>

        <div class="headControls">
          <videoResult
            v-if="isVideo && !isFailed && reviewJob.folder"
            variant="download"
            :root="batch.workspaceRoot"
            :job="reviewJob"
          />
          <div v-if="refUrl && !isFailed && !isVideo" class="segmented">
            <button type="button" :class="{ active: compareMode === 'side' }" @click="compareMode = 'side'">
              <icon-columns-2 :size="13" />
              并排对照
            </button>
            <button type="button" :class="{ active: compareMode === 'curtain' }" @click="compareMode = 'curtain'">
              <icon-adjustments-horizontal :size="13" />
              拉帘对照
            </button>
          </div>
          <button
            v-if="!isFailed && !isVideo && reviewCandidates.length > 1"
            type="button"
            class="studioBtn btnSm"
            title="查看并按需挑选 AI 质检过程产生的图像（可选）"
            @click="openReviewPicker(batch.id, reviewJob.id)"
          >
            <icon-photo :size="13" />
            质检过程图 ({{ reviewCandidates.length }})
          </button>
          <button
            type="button"
            class="studioBtn btnSm"
            :class="{ btnPrimary: showTweak }"
            @click="showTweak = !showTweak"
          >
            <icon-tool :size="13" />
            微调参数重跑
          </button>
          <button type="button" class="studioBtn btnSm btnIcon btnGhost" title="关闭审核" aria-label="关闭审核" @click="closeReview">
            <icon-x :size="16" />
          </button>
        </div>
      </div>

      <div class="modalBody reviewContent" :class="{ withTweaks: showTweak }">
        <div class="previewStage">
          <div v-if="isFailed" class="emptyState failedBox">
            <strong class="failedTitle">首{{ unit }}任务执行失败</strong>
            <p class="errorText mono failedMsg">{{ reviewJob.error || "未知错误" }}</p>
          </div>

          <div v-else-if="refUrl && (isVideo || compareMode === 'side')" class="sideCompare" :class="{ videoCompare: isVideo }">
            <div class="sideComparePane">
              <span class="compareTag">参考图：{{ reviewJob.referenceFile }}</span>
              <img :src="refUrl" alt="参考图" />
            </div>
            <div class="sideComparePane">
              <videoResult v-if="isVideo" :root="batch.workspaceRoot" :job="reviewJob" />
              <template v-else>
                <span class="compareTag">首张生成结果：{{ reviewJob.outputFile }}</span>
                <img :src="previewUrl" alt="首张生成结果" />
              </template>
            </div>
          </div>

          <videoResult v-else-if="isVideo" :root="batch.workspaceRoot" :job="reviewJob" />

          <div
            v-else-if="refUrl && compareMode === 'curtain'"
            ref="curtainRef"
            class="curtainStage"
            @pointerdown="onCurtainDown"
            @pointermove="onCurtainMove"
            @pointerup="dragging = false"
          >
            <div class="curtainFrame">
              <img class="curtainImg" :src="previewUrl" alt="首张生成结果" />
              <img
                class="curtainImg"
                :src="refUrl"
                alt="参考图"
                :style="{ clipPath: `inset(0 ${100 - curtainPos}% 0 0)` }"
              />
              <span class="compareTag curtainTagLeft">左：参考图</span>
              <span class="compareTag curtainTagRight">右：首张结果</span>
              <div class="curtainDivider" :style="{ left: `${curtainPos}%` }">
                <div class="curtainHandle">⇄</div>
              </div>
            </div>
          </div>

          <img v-else :src="previewUrl" alt="首张生成结果" class="singlePreviewImg" />
        </div>

        <div v-if="showTweak" class="tweakPanel">
          <strong>微调{{ currentLabel }}参数后重跑</strong>

          <div class="aiRefineBox">
            <div class="aiRefineHead">
              <span class="aiRefineTitle">
                <icon-wand :size="13" />
                AI 反馈优化{{ supportsNegative ? "正负面提示词" : "提示词" }}
              </span>
              <span v-if="bootstrap?.aiConfig.model" class="mutedText mono aiRefineModel" :title="bootstrap.aiConfig.model">
                {{ bootstrap.aiConfig.model }}
              </span>
            </div>
            <textarea
              v-model="feedbackText"
              class="studioTextarea aiFeedbackInput"
              rows="3"
              maxlength="4000"
              :readonly="refining"
              placeholder="输入对当前首张效果的反馈，例如：磨皮太重肤质不自然、眼神有点僵、背景杂乱、想增加柔和暖色侧光…（Ctrl+Enter 优化）"
              @keydown.ctrl.enter.prevent="handleAiRefine"
              @keydown.meta.enter.prevent="handleAiRefine"
            />
            <div class="aiRefineActions">
              <button
                v-if="refining"
                type="button"
                class="studioBtn btnSm btnDanger"
                @click="stopAiRefine"
              >
                <icon-player-stop :size="12" />
                停止 ({{ formatDuration(refineElapsedMs) }})
              </button>
              <button
                v-else
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="busy || !feedbackText.trim() || !tweakPrompt.trim()"
                @click="handleAiRefine"
              >
                <icon-sparkles :size="13" />
                AI 优化提示词
              </button>
              <button
                v-if="lastRefineUndo && !refining"
                type="button"
                class="studioBtn btnSm btnGhost"
                title="还原为 AI 优化前的正负面提示词"
                @click="undoAiRefine"
              >
                <icon-arrow-back-up :size="12" />
                撤回优化
              </button>
            </div>
            <span v-if="refineError" class="errorText aiRefineStatus">
              {{ refineError }}<template v-if="lastRefineDurationMs !== null">（耗时 {{ formatDuration(lastRefineDurationMs) }}）</template>
            </span>
            <span v-else-if="refineSummary || lastRefineDurationMs !== null" class="mutedText aiRefineStatus num">
              已优化<template v-if="lastRefineDurationMs !== null">（耗时 {{ formatDuration(lastRefineDurationMs) }}）</template>{{ refineSummary ? `：${refineSummary}` : "" }}
            </span>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>正向提示词</span>
              <span class="mutedText num">{{ tweakPrompt.length }} 字</span>
            </div>
            <textarea v-model="tweakPrompt" class="studioTextarea" rows="5" />
          </div>
          <div v-if="supportsNegative" class="fieldGroup">
            <div class="fieldLabel">
              <span>反向提示词</span>
              <span class="mutedText num">{{ tweakNegative.length }} 字</span>
            </div>
            <textarea v-model="tweakNegative" class="studioTextarea" rows="3" />
          </div>
          <paramsForm
            v-if="schema"
            :schema="schema"
            :values="tweakParams"
            :defaultOpen="true"
            @change="tweakParams = $event"
          />

          <label class="paramRowInline clickable">
            <span>同步应用新参数到剩余 {{ remaining }} {{ unit }}</span>
            <input v-model="applyToBatch" type="checkbox" class="tweakCheckbox" />
          </label>

          <label v-if="!isFailed" class="paramRowInline clickable">
            <span>重跑时将{{ isVideo ? "旧视频" : "旧首图" }}移入回收站</span>
            <input
              type="checkbox"
              class="tweakCheckbox"
              :checked="discardPrevious[mediaKind]"
              @change="discardPrevious[mediaKind] = ($event.target as HTMLInputElement).checked"
            />
          </label>

          <button
            type="button"
            class="studioBtn btnPrimary"
            :disabled="busy || refining || !tweakPrompt.trim()"
            @click="handleReroll(true)"
          >
            <icon-tool :size="14" />
            应用微调并重跑{{ currentLabel }}
          </button>
        </div>
      </div>

      <div class="modalFoot reviewFoot">
        <button type="button" class="studioBtn btnDanger" :disabled="busy" @click="handleCancel">
          <icon-player-stop :size="13" />
          中断并取消整批
        </button>

        <div class="footRightActions">
          <button type="button" class="studioBtn" :disabled="busy" @click="handleReroll(false)">
            <icon-dice :size="15" />
            {{ isFailed ? `重试首${unit}` : `换种子重跑${currentLabel}` }}
          </button>
          <button
            v-if="!isFailed"
            type="button"
            class="studioBtn btnPrimary btnLg"
            :disabled="busy"
            @click="handleApprove"
          >
            <icon-check :size="16" />
            满意，继续生成剩余 {{ remaining }} {{ unit }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconAdjustmentsHorizontal,
  IconArrowBackUp,
  IconCheck,
  IconColumns2,
  IconDice,
  IconPhoto,
  IconPlayerStop,
  IconSparkles,
  IconTool,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { mediaBatchAssetUrl, mediaFileUrl, mediaPreviewUrl, studioApi } from "../api";
import { formatDuration } from "../naming";
import type { WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";
import paramsForm from "./paramsForm.vue";
import { getReviewCandidates } from "./pipeline/pipelineHelpers";
import videoResult from "./videoResult.vue";

const { bootstrap, batches, reviewBatchId, closeReview, openReviewPicker, controlBatch, pushToast } = useStudio();

function defaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const f of s.params) out[f.key] = f.default;
  return out;
}

const batch = computed(() =>
  batches.value.find(b => b.id === reviewBatchId.value && ["awaiting_review", "first_failed"].includes(b.state)) ?? null,
);

const compareMode = ref<"side" | "curtain">("side");
const curtainPos = ref(50);
const showTweak = ref(false);
const tweakPrompt = ref("");
const tweakNegative = ref("");
const tweakParams = ref<Record<string, boolean | number>>({});
const applyToBatch = ref(true);
const discardPrevious = reactive({ image: true, video: false });
const busy = ref(false);
const feedbackText = ref("");
const refining = ref(false);
const refineElapsedMs = ref(0);
const lastRefineDurationMs = ref<number | null>(null);
const refineSummary = ref("");
const refineError = ref("");
const lastRefineUndo = ref<{ prompt: string; negative: string } | null>(null);
const refineAbort = shallowRef<AbortController>();
let refineTimer: number | null = null;
const cacheBust = ref(Date.now());
const curtainRef = ref<HTMLDivElement | null>(null);
const dragging = ref(false);

const isVideo = computed(() => batch.value?.mode === "h3");
const supportsNegative = computed(() => Boolean(batch.value && batch.value.mode !== "krea" && !isVideo.value));
const mediaKind = computed(() => (isVideo.value ? "video" : "image") as "video" | "image");
const reviewJob = computed(() =>
  batch.value ? (batch.value.items.find(job => job.id === batch.value!.reviewJobId) ?? batch.value.items[0] ?? null) : null,
);
const reviewCandidates = computed(() => getReviewCandidates(reviewJob.value?.aiReview));
const schema = computed(() =>
  batch.value
    ? bootstrap.value?.workflows[batch.value.mode === "refine" || batch.value.mode === "storyboard" ? "qwen" : batch.value.mode]
    : undefined,
);

function stopRefineTimer() {
  if (refineTimer !== null) {
    window.clearInterval(refineTimer);
    refineTimer = null;
  }
}

function resetRefineState() {
  refineAbort.value?.abort();
  refineAbort.value = undefined;
  stopRefineTimer();
  refining.value = false;
  feedbackText.value = "";
  refineElapsedMs.value = 0;
  lastRefineDurationMs.value = null;
  refineSummary.value = "";
  refineError.value = "";
  lastRefineUndo.value = null;
}

watch(
  () => [batch.value?.id, batch.value?.state, reviewJob.value?.id, isVideo.value, schema.value] as const,
  () => {
    resetRefineState();
    if (batch.value && reviewJob.value) {
      tweakPrompt.value = reviewJob.value.prompt;
      tweakNegative.value = reviewJob.value.negative || "";
      tweakParams.value = { ...defaultParams(schema.value), ...(reviewJob.value.params || {}) };
      cacheBust.value = Date.now();
      if (isVideo.value) discardPrevious.video = false;
      showTweak.value = batch.value.state === "first_failed";
    }
  },
  { immediate: true },
);

watch(
  () => [reviewJob.value?.aiReview?.selectedAttempt, reviewJob.value?.finishedAt] as const,
  () => {
    if (!reviewJob.value) return;
    cacheBust.value = Date.now();
    if (!refining.value) {
      tweakPrompt.value = reviewJob.value.prompt;
      tweakNegative.value = reviewJob.value.negative || "";
    }
  },
);

onBeforeUnmount(() => {
  refineAbort.value?.abort();
  stopRefineTimer();
});

const remaining = computed(() => batch.value?.items.filter(j => j.status === "pending").length ?? 0);
const isFailed = computed(() => batch.value?.state === "first_failed");
const unit = computed(() => (isVideo.value ? "条" : "张"));
const currentLabel = computed(() => (isVideo.value ? "当前视频" : "首张"));
const refUrl = computed(() => {
  if (!batch.value || !reviewJob.value || batch.value.mode === "krea") return null;
  const firstRef = reviewJob.value.references?.[0];
  if (firstRef) {
    return firstRef.kind === "workspace"
      ? mediaFileUrl(batch.value.workspaceRoot, firstRef.folder, firstRef.filename)
      : mediaBatchAssetUrl(batch.value.id, firstRef.assetId);
  }
  return reviewJob.value.folder && reviewJob.value.referenceFile
    ? mediaFileUrl(batch.value.workspaceRoot, reviewJob.value.folder, reviewJob.value.referenceFile)
    : null;
});
const previewUrl = computed(() => (batch.value ? mediaPreviewUrl(batch.value.id, cacheBust.value) : ""));

function updateCurtain(clientX: number) {
  const rect = curtainRef.value?.getBoundingClientRect();
  if (!rect || !rect.width) return;
  curtainPos.value = Math.min(98, Math.max(2, ((clientX - rect.left) / rect.width) * 100));
}

function onCurtainDown(e: PointerEvent) {
  dragging.value = true;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  updateCurtain(e.clientX);
}

function onCurtainMove(e: PointerEvent) {
  if (dragging.value) updateCurtain(e.clientX);
}

function stopAiRefine() {
  refineAbort.value?.abort();
}

function undoAiRefine() {
  if (!lastRefineUndo.value) return;
  tweakPrompt.value = lastRefineUndo.value.prompt;
  tweakNegative.value = lastRefineUndo.value.negative;
  lastRefineUndo.value = null;
  refineSummary.value = "";
  pushToast({ kind: "info", text: "已撤回上次 AI 提示词优化" });
}

async function handleAiRefine() {
  if (!batch.value || refining.value || busy.value) return;
  const feedback = feedbackText.value.trim();
  const currentPrompt = tweakPrompt.value.trim();
  if (!feedback || !currentPrompt) return;

  const controller = new AbortController();
  refineAbort.value = controller;
  refining.value = true;
  refineError.value = "";
  refineSummary.value = "";
  const startedAt = performance.now();
  refineElapsedMs.value = 0;
  stopRefineTimer();
  refineTimer = window.setInterval(() => {
    refineElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);

  const beforePrompt = tweakPrompt.value;
  const beforeNegative = tweakNegative.value;
  try {
    const pipelineId = typeof batch.value.config.pipelineId === "string" ? batch.value.config.pipelineId : undefined;
    const res = await studioApi.refinePrompt(
      {
        mode: batch.value.mode,
        prompt: currentPrompt,
        negative: supportsNegative.value ? tweakNegative.value : "",
        feedback,
        ...(pipelineId ? { pipelineId } : {}),
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    const elapsed = Math.round(performance.now() - startedAt);
    lastRefineDurationMs.value = elapsed;
    lastRefineUndo.value = { prompt: beforePrompt, negative: beforeNegative };
    tweakPrompt.value = res.prompt;
    if (supportsNegative.value) tweakNegative.value = res.negative;
    refineSummary.value = res.summary || "";
    pushToast({ kind: "success", text: `AI 已优化${supportsNegative.value ? "正负面" : ""}提示词（耗时 ${formatDuration(elapsed)}）` });
  } catch (error) {
    lastRefineDurationMs.value = Math.round(performance.now() - startedAt);
    if (!controller.signal.aborted) {
      refineError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopRefineTimer();
    if (refineAbort.value === controller) refineAbort.value = undefined;
    refining.value = false;
  }
}

async function handleApprove() {
  if (!batch.value) return;
  busy.value = true;
  try {
    await controlBatch(batch.value.id, "approve");
    closeReview();
    pushToast({ kind: "success", text: `已通过审核，继续生成剩余 ${remaining.value} ${unit.value}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    busy.value = false;
  }
}

async function handleReroll(withTweaks: boolean) {
  if (!batch.value) return;
  busy.value = true;
  try {
    await controlBatch(batch.value.id, "reroll-first", {
      discardPrevious: discardPrevious[mediaKind.value],
      applyToBatch: withTweaks ? applyToBatch.value : false,
      patch: withTweaks
        ? { prompt: tweakPrompt.value, negative: tweakNegative.value, params: tweakParams.value, seed: null }
        : { seed: null },
    });
    closeReview();
    pushToast({
      kind: "info",
      text: withTweaks ? `已应用修改并重新生成${currentLabel.value}…` : `已换随机种子重跑${currentLabel.value}…`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    busy.value = false;
  }
}

async function handleCancel() {
  if (!batch.value) return;
  const ok = await ElMessageBox.confirm("确定取消整批任务？已保存的文件会保留。", "取消批次", {
    confirmButtonText: "取消批次",
    cancelButtonText: "返回",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;
  busy.value = true;
  try {
    await controlBatch(batch.value.id, "cancel");
    closeReview();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    busy.value = false;
  }
}
</script>

<style lang="scss" scoped>
.reviewHead {
  flex-wrap: wrap;

  .headTitleWrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1 1 360px;

    .noWrap {
      white-space: nowrap;
    }

    .ellipsis {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .headControls {
    display: flex;
    align-items: center;
    gap: 6px;
  }
}

.previewStage {
  position: relative;
  background: #0f0f10;
  min-height: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;

  .failedBox {
    max-height: 100%;
    overflow-y: auto;
    min-width: 0;

    .failedTitle {
      color: var(--studioDanger);
      font-size: 16px;
    }

    .failedMsg {
      max-width: 520px;
      overflow-wrap: anywhere;
    }
  }

  .curtainTagLeft {
    left: 14px;
    top: 14px;
  }

  .curtainTagRight {
    left: auto;
    right: 14px;
    top: 14px;
  }

  .singlePreviewImg {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
}

.tweakPanel {
  border-left: 1px solid var(--studioBorder);
  background: var(--studioBgSurface);
  padding: 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;

  .aiRefineBox {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: var(--studioRadius);
    border: 1px solid var(--studioBorder);
    background: var(--studioBgElevated);

    .aiRefineHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      min-width: 0;

      .aiRefineTitle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12.5px;
        font-weight: 600;
        white-space: nowrap;
      }

      .aiRefineModel {
        font-size: 11px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .aiFeedbackInput {
      line-height: 1.55;
      font-size: 12.5px;
    }

    .aiRefineActions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }

    .aiRefineStatus {
      font-size: 11.5px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
  }

  .clickable {
    cursor: pointer;
  }

  .tweakCheckbox {
    accent-color: var(--studioAccent);
    width: 15px;
    height: 15px;
  }
}

.reviewFoot {
  justify-content: space-between;
  flex-wrap: wrap;

  .footRightActions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
}
</style>
