<template>
  <div class="refineInline">
    <div class="refineRow">
      <input
        v-model="feedback"
        class="studioInput refineInput"
        maxlength="600"
        :disabled="running || !prompt.trim()"
        :placeholder="placeholder"
        @keydown.enter.prevent="handleRefine"
      />
      <button
        v-if="running"
        type="button"
        class="studioBtn btnSm btnDanger"
        @click="handleStop"
      >
        <icon-player-stop :size="12" />
        停止
      </button>
      <button
        v-else
        type="button"
        class="studioBtn btnSm"
        :disabled="!feedback.trim() || !prompt.trim()"
        title="由 AI 根据修改意见在原提示词基础上做精准增量微调"
        @click="handleRefine"
      >
        <icon-sparkles :size="12" />
        AI 微调
      </button>
      <button
        v-if="undoPrompt !== null && !running"
        type="button"
        class="studioBtn btnSm btnGhost"
        title="撤销上一次 AI 微调"
        @click="handleUndo"
      >
        <icon-arrow-back-up :size="12" />
        撤销
      </button>
    </div>
    <span v-if="errorText" class="errorText refineMeta">{{ errorText }}</span>
    <span v-else-if="summaryText" class="mutedText refineMeta">{{ summaryText }}</span>
  </div>
</template>

<script setup lang="ts">
import { inject, onBeforeUnmount, ref, shallowRef } from "vue";
import { IconArrowBackUp, IconPlayerStop, IconSparkles } from "@tabler/icons-vue";
import { studioApi } from "../../api";
import type { StudioAiBinding } from "../../types";

const props = withDefaults(defineProps<{
  mode: "qwen" | "krea" | "h3";
  prompt: string;
  negative?: string;
  placeholder?: string;
}>(), {
  negative: "",
  placeholder: "输入修改意见（如：台词改短、改成缓推近景、人物微笑更自然），回车由 AI 精准微调…",
});

const emit = defineEmits<{
  applied: [payload: { prompt: string; negative: string; summary: string }];
}>();

const getActivePipelineScope = inject<(() => {
  pipelineId?: string;
  storyId?: string;
  episodeId?: string;
  aiBinding?: StudioAiBinding | null;
}) | null>("avatarStudioPipelineScope", null);

const feedback = ref("");
const running = ref(false);
const summaryText = ref("");
const errorText = ref("");
const undoPrompt = ref<string | null>(null);
const undoNegative = ref<string>("");
const controller = shallowRef<AbortController>();

async function handleRefine() {
  const fb = feedback.value.trim();
  const basePrompt = props.prompt.trim();
  if (!fb || !basePrompt || running.value) return;

  const abort = new AbortController();
  controller.value = abort;
  running.value = true;
  errorText.value = "";
  summaryText.value = "";
  const prevPrompt = props.prompt;
  const prevNegative = props.negative;

  try {
    const scope = getActivePipelineScope?.();
    const res = await studioApi.refinePrompt(
      {
        mode: props.mode,
        prompt: prevPrompt,
        negative: prevNegative,
        feedback: fb,
        ...(scope?.pipelineId ? { pipelineId: scope.pipelineId } : {}),
        ...(scope?.storyId ? { storyId: scope.storyId } : {}),
        ...(scope?.episodeId ? { episodeId: scope.episodeId } : {}),
        ...(scope && "aiBinding" in scope ? { aiBinding: scope.aiBinding } : {}),
      },
      abort.signal,
    );
    if (abort.signal.aborted) return;
    undoPrompt.value = prevPrompt;
    undoNegative.value = prevNegative;
    summaryText.value = res.summary ? `已微调：${res.summary}` : "已按意见微调提示词";
    feedback.value = "";
    emit("applied", res);
  } catch (error) {
    if (!abort.signal.aborted) {
      errorText.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (controller.value === abort) controller.value = undefined;
    running.value = false;
  }
}

function handleStop() {
  controller.value?.abort();
}

function handleUndo() {
  if (undoPrompt.value === null) return;
  const restored = undoPrompt.value;
  const restoredNeg = undoNegative.value;
  undoPrompt.value = null;
  summaryText.value = "已撤销上一次微调";
  emit("applied", { prompt: restored, negative: restoredNeg, summary: "" });
}

onBeforeUnmount(() => {
  controller.value?.abort();
});
</script>

<style lang="scss" scoped>
.refineInline {
  display: flex;
  flex-direction: column;
  gap: 4px;

  .refineRow {
    display: flex;
    align-items: center;
    gap: 6px;

    .refineInput {
      flex: 1;
      min-width: 160px;
      height: 29px;
      font-size: 12px;
    }
  }

  .refineMeta {
    font-size: 11.5px;
    line-height: 1.4;
  }
}
</style>
