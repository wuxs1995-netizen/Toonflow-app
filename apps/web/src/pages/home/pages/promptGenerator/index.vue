<template>
  <section class="generatorPage" aria-labelledby="generatorTitle">
    <header class="generatorHeader">
      <el-button v-if="target" text :icon="IconArrowLeft" aria-label="返回" title="返回" @click="emit('back')" />
      <h2 id="generatorTitle">提示词生成器</h2>
      <span v-if="target" class="workflowName">{{ workflowNames[target.mode] }}</span>

      <div class="headerRight">
        <span v-if="savedModel" class="modelBadge" :title="savedHint">
          <span class="statusDot" :class="keyConfigured ? 'ready' : 'missing'" />
          <span class="modelText">{{ savedModel }}</span>
        </span>
        <el-button :type="configOpen ? 'primary' : 'default'" plain :icon="IconSettings" @click="configOpen = !configOpen">
          模型配置
        </el-button>
      </div>
    </header>

    <div v-if="configOpen" class="configPanel">
      <aiModelConfig
        title="AI 模型配置"
        hint="默认直接复用 Toonflow 已配置的文本模型，也支持切换自定义兼容接口；与制片工坊实时共享。"
        :aiConfig="savedProfile?.aiConfig"
        :aiKeyConfigured="keyConfigured"
        :defaultAiConfig="savedProfile?.defaultAiConfig"
        showReset
        showClose
        @saved="handleProfileSaved"
        @close="configOpen = false"
      />
    </div>

    <div class="editors" :aria-busy="!!request">
      <div class="editor">
        <label for="promptRequirement"><icon-pencil :size="18" aria-hidden="true" />创作描述</label>
        <textarea id="promptRequirement" v-model="draft.requirement" maxlength="8000" :readonly="!!request" />
        <div class="actions">
          <span class="counter" :class="{ overLimit: draft.requirement.length > 8000 }">{{ draft.requirement.length }} / 8000</span>
          <el-button v-if="request" :icon="IconPlayerStop" @click="stop">停止</el-button>
          <el-button v-else type="primary" :icon="IconWand" :disabled="!draft.requirement.trim() || draft.requirement.length > 8000" @click="generate">
            {{ draft.result ? "重新生成" : "生成提示词" }}
          </el-button>
        </div>
        <span v-if="errorMessage" class="generatorError" role="alert">{{ errorMessage }}</span>
      </div>
      <div class="editor">
        <label for="promptResult">
          <icon-loader-2 v-if="request" class="loadingIcon" :size="18" aria-hidden="true" />
          <icon-sparkles v-else :size="18" aria-hidden="true" />
          <span>提示词</span>
          <span v-if="request" class="durationHint">已耗时 {{ formatDuration(genElapsedMs) }}</span>
          <span v-else-if="lastGenDurationMs !== null" class="durationHint">耗时 {{ formatDuration(lastGenDurationMs) }}</span>
        </label>
        <textarea id="promptResult" v-model="draft.result" :readonly="!!request" />
        <div class="actions">
          <el-button :icon="IconCopy" :disabled="!draft.result.trim() || !!request" @click="copyResult">复制</el-button>
          <el-button v-if="target" type="primary" :icon="IconCheck" :disabled="!draft.result.trim() || !!request" @click="applyResult">应用提示词</el-button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from "vue";
import { ElMessage } from "element-plus";
import {
  IconArrowLeft,
  IconCheck,
  IconCopy,
  IconLoader2,
  IconPencil,
  IconPlayerStop,
  IconSettings,
  IconSparkles,
  IconWand,
} from "@tabler/icons-vue";
import { t } from "@toonflow/i18n/vue";
import { writeClipboardText } from "@/lib/clipboard";
import { studioApi } from "../avatarStudio/api";
import aiModelConfig from "../avatarStudio/components/aiModelConfig.vue";
import { formatDuration } from "../avatarStudio/naming";
import type { AiProfile } from "../avatarStudio/types";
import type { PromptTarget } from "./context";

const props = defineProps<{ active: boolean; target?: PromptTarget }>();
const emit = defineEmits<{ back: [] }>();
const workflowNames = { krea: "Krea2", qwen: "Qwen", h3: "H3" };
const standaloneDraft = reactive({ requirement: "", result: "" });
const draft = ref(standaloneDraft);
const errorMessage = ref("");
const request = shallowRef<AbortController>();
const genElapsedMs = ref(0);
const lastGenDurationMs = ref<number | null>(null);
let genTimer: number | null = null;

const configOpen = ref(false);
const savedProfile = ref<AiProfile | null>(null);
const keyConfigured = computed(() => Boolean(savedProfile.value?.aiKeyConfigured));
const savedModel = computed(() => savedProfile.value?.aiConfig.model || "");
const savedHint = computed(() => {
  const cfg = savedProfile.value?.aiConfig;
  if (!cfg) return "";
  return cfg.source === "host" ? `Toonflow 文本模型 · ${cfg.providerId || ""}` : cfg.endpoint;
});

function handleProfileSaved(profile: AiProfile) {
  savedProfile.value = profile;
  ElMessage.success("AI 模型配置已保存");
}

async function loadAiConfig() {
  try {
    savedProfile.value = await studioApi.getAiConfig();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  }
}

watch(() => props.target, target => {
  draft.value = target ? { requirement: target.prompt.value, result: "" } : standaloneDraft;
  lastGenDurationMs.value = null;
}, { immediate: true });

watch(() => props.active, active => {
  if (active) {
    void loadAiConfig();
  } else {
    stop();
    errorMessage.value = "";
  }
}, { immediate: true });

function systemPrompt() {
  const target = props.target;
  if (target?.mode === "krea") return undefined;
  const format = "遵循用户指定的语言和约束，默认中文。只输出包含一条完整提示词的 JSON 字符串数组，不加解释或代码块。";
  if (target?.mode === "qwen") {
    return `为 Qwen 图像编辑编写正向提示词。明确参考图中需要改变的内容和必须保留的特征，未要求改变的人物身份和画面细节保持不变。不要臆测参考图内容。${format}`;
  }
  if (target?.mode === "h3") {
    const seconds = target.seconds ?? 7;
    return [
      `为 MiniMax H3（Seed Hunter v3.6）图生视频编写 ${seconds} 秒的单镜头结构化提示词。`,
      "直接输出完整 H3 提示词正文，以 subject_definitions: 开头，不加 JSON 外壳、解释或 Markdown 代码块。",
      "严格按 6 个英文段落键名顺序组织，且除 <d>[Chinese] 台词内容</d> 标签内的中文台词外，6 段正文必须全部使用自然英文书写（严禁在 <d> 前面、</d> 后面或标签外任何位置出现中文字符或中文全角标点，防止视频模型把标签外中文误识别为对白）：subject_definitions（定义 <Subject 1> 为 <Picture 1> 中的人物并简述可见特征）、summary（以 [reference generation] 开头）、retention_analysis（<Picture 1>: fully_preserved 保持外貌服装与画风）、detailed_description（以 [Shot 1]: 开头，描写起始景别、连贯动作、运镜、用 At 00:xx.xxx 标记节点且不超过总时长；非静音场景可结合剧情用 (S1): <d>[Chinese] 台词内容</d> 或 (S1): <d>[English] dialogue</d> 加入简短对白，每镜最多一句且不超过约 5 字/秒，<d> 前后的音色语气与收尾闭唇全部用英文，如 speaks softly in a warm female voice (S1): <d>[Chinese] 台词内容</d> After speaking, <Subject 1> lowers her gaze and closes her lips tightly, with no further speech.；无对白写 No dialogue, lips remain closed throughout.）、overall_soundscape（用英文写环境与动作音效）、non_diegetic_music（无则 N/A，有则用英文描述）。",
    ].join("");
  }
  return `把用户的创作描述改写成一条可直接交给 AI 执行的提示词，不执行任务本身。根据任务补充必要的细节、限制和输出要求。图像或视频描述应具体呈现主体、环境、构图、光线和风格。${format}`;
}

function stopGenTimer() {
  if (genTimer !== null) {
    window.clearInterval(genTimer);
    genTimer = null;
  }
}

async function generate() {
  const requirement = draft.value.requirement.trim();
  if (request.value || !requirement || requirement.length > 8000) return;
  const controller = new AbortController();
  request.value = controller;
  errorMessage.value = "";
  const startedAt = performance.now();
  genElapsedMs.value = 0;
  stopGenTimer();
  genTimer = window.setInterval(() => {
    genElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);
  try {
    const { prompts } = await studioApi.generatePrompt(requirement, systemPrompt(), controller.signal);
    if (controller.signal.aborted) return;
    if (!prompts[0]?.trim()) throw new Error(t`生成结果为空`);
    draft.value.result = prompts[0].trim();
    lastGenDurationMs.value = Math.round(performance.now() - startedAt);
  } catch (error) {
    lastGenDurationMs.value = Math.round(performance.now() - startedAt);
    if (!controller.signal.aborted) errorMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    stopGenTimer();
    request.value = undefined;
  }
}

function stop() {
  stopGenTimer();
  request.value?.abort();
}

async function copyResult() {
  const result = draft.value.result.trim();
  if (!result) return;
  try {
    await writeClipboardText(result);
    ElMessage.success(t`已复制`);
  } catch {
    ElMessage.error(t`复制失败`);
  }
}

function applyResult() {
  const result = draft.value.result.trim();
  if (!props.target || !result) return;
  props.target.prompt.value = result;
  emit("back");
}

onBeforeUnmount(() => {
  stop();
});
</script>

<style lang="scss" scoped>
.generatorPage {
  position: relative;
  grid-column: 2;
  grid-row: 2;
  min-width: 0;
  overflow: auto;
  padding: 24px clamp(20px, 4vw, 56px);
  container-type: inline-size;

  .generatorHeader {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    max-width: 1280px;
    margin: 0 auto 20px;

    h2 {
      margin: 0;
      font-size: 22px;
      font-weight: 600;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .workflowName {
      flex-shrink: 0;
      padding-inline-start: 12px;
      border-inline-start: 1px solid var(--el-border-color);
      color: var(--el-text-color-secondary);
      font-size: 14px;
    }

    .headerRight {
      margin-inline-start: auto;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;

      .modelBadge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        max-width: 280px;
        padding: 4px 10px;
        border: 1px solid var(--el-border-color);
        border-radius: 999px;
        background: var(--el-bg-color);
        color: var(--el-text-color-secondary);
        font-size: 12.5px;

        .statusDot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex-shrink: 0;

          &.ready { background: var(--el-color-success); }
          &.missing { background: var(--el-color-warning); }
        }

        .modelText {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-family: "JetBrains Mono", Consolas, monospace;
        }
      }
    }

    @container (max-width: 280px) {
      gap: 6px;
      .el-button { width: 32px; padding: 0; }
      h2 { font-size: 18px; }
      .workflowName { padding-inline-start: 8px; }
    }
  }

  .configPanel {
    max-width: 1280px;
    margin: 0 auto 24px;
    padding: 16px 20px;
    border: 1px solid var(--el-border-color);
    border-radius: var(--ui-radius);
    background: var(--el-bg-color);
  }

  .editors {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 24px;
    max-width: 1280px;
    margin: auto;

    .editor {
      display: grid;
      min-width: 0;
      gap: 12px;

      label {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 15px;
        font-weight: 500;

        .durationHint {
          margin-inline-start: auto;
          font-size: 12.5px;
          font-weight: 400;
          color: var(--el-text-color-secondary);
          font-variant-numeric: tabular-nums;
        }

        @media (prefers-reduced-motion: no-preference) {
          .loadingIcon { animation: generatorSpin 1s linear infinite; }
        }
      }

      textarea {
        width: 100%;
        height: clamp(240px, 64dvh, 640px);
        padding: 16px;
        resize: none;
        border: 1px solid var(--el-border-color);
        border-radius: var(--ui-radius);
        background: var(--el-bg-color);
        color: var(--el-text-color-primary);
        font: inherit;
        font-size: 15px;
        line-height: 1.8;

        &:hover { border-color: var(--el-border-color-hover); }
        &:focus { outline: 2px solid var(--el-color-primary); outline-offset: -1px; }
      }

      .actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 8px;

        .counter {
          margin-inline-end: auto;
          color: var(--el-text-color-secondary);
          font-size: 13px;
          font-variant-numeric: tabular-nums;

          &.overLimit { color: var(--el-color-danger); }
        }

        .el-button {
          margin: 0;
          max-width: 100%;
          height: auto;
          min-height: 36px;
          white-space: normal;
        }
      }

      .generatorError {
        color: var(--el-color-danger);
        overflow-wrap: anywhere;
      }
    }

    @container (max-width: 660px) {
      grid-template-columns: minmax(0, 1fr);
      .editor textarea { height: max(144px, calc(50dvh - 158px)); }
    }
  }

  @media (max-width: 560px) { padding: 20px 16px; }
}

@keyframes generatorSpin {
  to { transform: rotate(360deg); }
}
</style>
