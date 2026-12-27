<template>
  <section class="generatorPage" aria-labelledby="generatorTitle">
    <header class="generatorHeader">
      <el-button v-if="target" text :icon="IconArrowLeft" aria-label="返回" title="返回" @click="emit('back')" />
      <h2 id="generatorTitle">提示词生成器</h2>
      <span v-if="target" class="workflowName">{{ workflowNames[target.mode] }}</span>

      <div class="headerRight">
        <span v-if="savedModel" class="modelBadge" :title="savedEndpoint">
          <span class="statusDot" :class="keyConfigured ? 'ready' : 'missing'" />
          <span class="modelText">{{ savedModel }}</span>
        </span>
        <el-button :type="configOpen ? 'primary' : 'default'" plain :icon="IconSettings" @click="configOpen = !configOpen">
          API 与模型配置
        </el-button>
      </div>
    </header>

    <form v-if="configOpen" class="configPanel" @submit.prevent="saveConfig">
      <div class="configHead">
        <div class="configTitleWrap">
          <strong>OpenAI 兼容接口配置</strong>
          <span class="configHint">与人物工作台共享并持久化，修改后两处立即生效</span>
        </div>
        <span class="keyTag" :class="keyConfigured ? 'ready' : 'missing'">
          {{ keyConfigured ? "密钥就绪" : "未配置密钥" }}
        </span>
      </div>

      <div class="configGrid">
        <div class="configField">
          <label for="aiEndpointInput">API 接口地址</label>
          <input
            id="aiEndpointInput"
            v-model="form.endpoint"
            class="configInput mono"
            placeholder="例如：https://api.openai.com/v1 或完整 /chat/completions 地址"
            :disabled="savingConfig"
          />
        </div>

        <div class="configField">
          <div class="fieldTop">
            <label for="aiModelInput">模型名称</label>
            <el-button
              text
              size="small"
              :icon="IconRefresh"
              :loading="loadingModels"
              :disabled="!form.endpoint.trim() || savingConfig"
              @click="fetchModels"
            >
              获取模型
            </el-button>
          </div>
          <input
            id="aiModelInput"
            v-model="form.model"
            class="configInput mono"
            list="promptGeneratorModelList"
            placeholder="输入模型 ID，或点击上方获取模型"
            :disabled="savingConfig"
          />
          <datalist id="promptGeneratorModelList">
            <option v-for="item in remoteModels" :key="item" :value="item" />
          </datalist>
        </div>

        <div class="configField">
          <div class="fieldTop">
            <label for="aiApiKeyInput">API Key</label>
            <el-button text size="small" :disabled="savingConfig" @click="clearApiKey">
              清除自定义 Key
            </el-button>
          </div>
          <input
            id="aiApiKeyInput"
            v-model="form.apiKey"
            class="configInput mono"
            type="password"
            autocomplete="off"
            placeholder="留空则沿用已保存密钥或环境变量"
            :disabled="savingConfig"
          />
        </div>

        <div class="configField">
          <div class="fieldTop">
            <label for="aiTempInput">Temperature</label>
            <span class="tempValue">{{ form.temperature.toFixed(2) }}</span>
          </div>
          <input
            id="aiTempInput"
            v-model.number="form.temperature"
            class="tempSlider"
            type="range"
            min="0"
            max="1.5"
            step="0.05"
            :disabled="savingConfig"
          />
        </div>
      </div>

      <div class="configActions">
        <span v-if="configError" class="configError" role="alert">{{ configError }}</span>
        <div class="configBtns">
          <el-button v-if="defaultConfig" :disabled="savingConfig" @click="resetDefaultConfig">恢复默认</el-button>
          <el-button :disabled="savingConfig" @click="configOpen = false">收起</el-button>
          <el-button type="primary" nativeType="submit" :icon="IconDeviceFloppy" :loading="savingConfig">
            保存配置
          </el-button>
        </div>
      </div>
    </form>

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
import { onBeforeUnmount, reactive, ref, shallowRef, watch } from "vue";
import { ElMessage } from "element-plus";
import {
  IconArrowLeft,
  IconCheck,
  IconCopy,
  IconDeviceFloppy,
  IconLoader2,
  IconPencil,
  IconPlayerStop,
  IconRefresh,
  IconSettings,
  IconSparkles,
  IconWand,
} from "@tabler/icons-vue";
import { t } from "@toonflow/i18n/vue";
import { writeClipboardText } from "@/lib/clipboard";
import { studioApi } from "../avatarStudio/api";
import { formatDuration } from "../avatarStudio/naming";
import type { AiConfig } from "../avatarStudio/types";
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
const savingConfig = ref(false);
const loadingModels = ref(false);
const configError = ref("");
const keyConfigured = ref(false);
const savedModel = ref("");
const savedEndpoint = ref("");
const defaultConfig = ref<AiConfig | null>(null);
const remoteModels = ref<string[]>([]);
const form = reactive({
  endpoint: "",
  model: "",
  temperature: 0.85,
  apiKey: "",
});
let modelController: AbortController | undefined;

function applyProfile(profile: { aiConfig: AiConfig; aiKeyConfigured: boolean; defaultAiConfig: AiConfig }) {
  savedModel.value = profile.aiConfig.model;
  savedEndpoint.value = profile.aiConfig.endpoint;
  keyConfigured.value = profile.aiKeyConfigured;
  defaultConfig.value = profile.defaultAiConfig;
  form.endpoint = profile.aiConfig.endpoint;
  form.model = profile.aiConfig.model;
  form.temperature = profile.aiConfig.temperature;
}

async function loadAiConfig() {
  configError.value = "";
  try {
    const profile = await studioApi.getAiConfig();
    applyProfile(profile);
  } catch (error) {
    configError.value = error instanceof Error ? error.message : String(error);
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
    modelController?.abort();
    errorMessage.value = "";
  }
}, { immediate: true });

async function saveConfig() {
  savingConfig.value = true;
  configError.value = "";
  try {
    const payload: { aiConfig: Partial<AiConfig>; aiApiKey?: string } = {
      aiConfig: {
        endpoint: form.endpoint.trim(),
        model: form.model.trim(),
        temperature: form.temperature,
      },
    };
    if (form.apiKey.trim()) payload.aiApiKey = form.apiKey.trim();
    const profile = await studioApi.saveAiConfig(payload);
    applyProfile(profile);
    form.apiKey = "";
    ElMessage.success("API 与模型配置已保存");
  } catch (error) {
    configError.value = error instanceof Error ? error.message : String(error);
  } finally {
    savingConfig.value = false;
  }
}

async function clearApiKey() {
  savingConfig.value = true;
  configError.value = "";
  try {
    const profile = await studioApi.saveAiConfig({ aiApiKey: "" });
    applyProfile(profile);
    form.apiKey = "";
    ElMessage.info("已清除自定义 API Key");
  } catch (error) {
    configError.value = error instanceof Error ? error.message : String(error);
  } finally {
    savingConfig.value = false;
  }
}

function resetDefaultConfig() {
  if (!defaultConfig.value) return;
  form.endpoint = defaultConfig.value.endpoint;
  form.model = defaultConfig.value.model;
  form.temperature = defaultConfig.value.temperature;
}

async function fetchModels() {
  if (!form.endpoint.trim()) return;
  modelController?.abort();
  const controller = new AbortController();
  modelController = controller;
  loadingModels.value = true;
  configError.value = "";
  try {
    const { models } = await studioApi.fetchAiModels(
      {
        endpoint: form.endpoint.trim(),
        aiApiKey: form.apiKey.trim() || undefined,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    remoteModels.value = models;
    if (models.length) {
      if (!form.model.trim()) form.model = models[0]!;
      ElMessage.success(`已获取 ${models.length} 个可用模型`);
    } else {
      ElMessage.info("接口未返回模型列表，可手动输入模型名称");
    }
  } catch (error) {
    if (!controller.signal.aborted) configError.value = error instanceof Error ? error.message : String(error);
  } finally {
    if (modelController === controller) modelController = undefined;
    loadingModels.value = false;
  }
}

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
      "严格按 6 个英文段落键名顺序组织：subject_definitions（定义 <Subject 1> 为 <Picture 1> 中的人物并简述可见特征）、summary（以 [reference generation] 开头）、retention_analysis（<Picture 1>: fully_preserved 保持外貌服装与画风）、detailed_description（以 [Shot 1]: 开头，描写起始景别、连贯动作、运镜、用 At 00:xx.xxx 标记节点且不超过总时长；非静音场景可结合剧情用 (S1)：<d>[Chinese] 台词内容</d> 或 (S1)：<d>[English] dialogue</d> 加入简短对白，语气音色写在 <d></d> 外，每镜最多一句且不超过约 5 字/秒，说完接收尾动作并写嘴唇闭合；无对白写“无台词，嘴唇全程闭合”）、overall_soundscape（环境与动作音效）、non_diegetic_music（无则 N/A）。",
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
  modelController?.abort();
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
    display: flex;
    flex-direction: column;
    gap: 14px;

    .configHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .configTitleWrap {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 8px;

        strong { font-size: 14.5px; }
        .configHint { font-size: 12.5px; color: var(--el-text-color-secondary); }
      }

      .keyTag {
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 500;

        &.ready {
          color: var(--el-color-success);
          background: var(--el-color-success-light-9);
        }

        &.missing {
          color: var(--el-color-warning);
          background: var(--el-color-warning-light-9);
        }
      }
    }

    .configGrid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 18px;

      .configField {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;

        .fieldTop {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          min-height: 24px;
        }

        label {
          font-size: 13px;
          color: var(--el-text-color-regular);
          font-weight: 500;
        }

        .tempValue {
          font-size: 12.5px;
          color: var(--el-text-color-secondary);
          font-variant-numeric: tabular-nums;
        }

        .configInput {
          height: 34px;
          padding: 0 11px;
          border: 1px solid var(--el-border-color);
          border-radius: var(--ui-radius);
          background: var(--el-bg-color-page);
          color: var(--el-text-color-primary);
          font-size: 13px;

          &.mono { font-family: "JetBrains Mono", Consolas, monospace; }
          &:hover { border-color: var(--el-border-color-hover); }
          &:focus { outline: 2px solid var(--el-color-primary); outline-offset: -1px; }
        }

        .tempSlider {
          margin-top: 6px;
          accent-color: var(--el-color-primary);
        }
      }

      @container (max-width: 660px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .configActions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;

      .configError {
        color: var(--el-color-danger);
        font-size: 13px;
        overflow-wrap: anywhere;
      }

      .configBtns {
        margin-inline-start: auto;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;

        .el-button { margin: 0; }
      }
    }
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
