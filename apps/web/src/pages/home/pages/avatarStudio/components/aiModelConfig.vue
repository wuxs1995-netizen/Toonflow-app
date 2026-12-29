<template>
  <div
    v-if="!modal || open"
    :class="modal ? 'aiModalBackdrop' : 'aiInlineRoot'"
    :role="modal ? 'dialog' : undefined"
    :aria-modal="modal ? 'true' : undefined"
    :aria-label="modal ? title : undefined"
    @click="modal && closeModal()"
  >
    <component :is="modal ? 'form' : 'div'" :class="modal ? 'aiModalBox' : 'aiInlineInner'" @click.stop @submit.prevent="handleSave">
      <div v-if="modal" class="aiModalHead">
        <div class="headTitleWrap">
          <strong>{{ title }}</strong>
          <span class="statusTag" :class="effectiveReady ? 'ready' : 'missing'">
            {{ effectiveReady ? "已就绪" : "待配置" }}
          </span>
        </div>
        <button type="button" class="iconCloseBtn" aria-label="关闭" @click="closeModal">
          <icon-x :size="16" />
        </button>
      </div>

      <div v-else-if="showHeader" class="inlineHeader">
        <div class="headTitleWrap">
          <strong>{{ title }}</strong>
          <span v-if="hint" class="configHint">{{ hint }}</span>
        </div>
        <span class="statusTag" :class="effectiveReady ? 'ready' : 'missing'">
          {{ effectiveReady ? "已就绪" : "待配置" }}
        </span>
      </div>

      <div :class="modal ? 'aiModalBody' : 'aiInlineBody'">
        <p v-if="modal && hint" class="configHint">{{ hint }}</p>

        <div class="sourceSwitch" role="group" aria-label="AI 模型来源">
          <button
            type="button"
            class="sourceBtn"
            :class="{ active: form.source === 'host' }"
            :disabled="saving"
            @click="switchSource('host')"
          >
            Toonflow 文本模型（推荐）
          </button>
          <button
            type="button"
            class="sourceBtn"
            :class="{ active: form.source === 'custom' }"
            :disabled="saving"
            @click="switchSource('custom')"
          >
            自定义兼容接口
          </button>
        </div>

        <template v-if="form.source === 'host'">
          <div class="fieldGroup">
            <div class="fieldTop">
              <span class="fieldLabel">选择已配置的文本 / 视觉模型</span>
              <div class="fieldTools">
                <el-button
                  text
                  size="small"
                  :icon="IconRefresh"
                  :loading="refreshingHost"
                  :disabled="saving"
                  @click="handleRefreshHostModels"
                >
                  刷新
                </el-button>
                <el-button
                  v-if="openSettingsPanel"
                  text
                  size="small"
                  :icon="IconSettings"
                  :disabled="saving"
                  @click="openHostModelSettings"
                >
                  管理文本模型
                </el-button>
              </div>
            </div>

            <el-select
              v-model="selectedHostKey"
              class="hostModelSelect"
              filterable
              :disabled="saving"
              placeholder="选择 Toonflow 中已配置的语言模型"
              noDataText="尚未配置文本模型，请点击右上角「管理文本模型」添加"
              @change="handleHostModelChange"
            >
              <template #prefix>
                <modelIcon v-if="selectedHostChoice" :model="selectedHostChoice.modelId" :size="16" />
              </template>
              <template #label="{ label }">
                <modelLabel :label="label" :providerId="selectedHostChoice?.providerId" />
              </template>
              <el-option-group v-for="group in modelGroups" :key="group.id" :label="group.label">
                <el-option v-for="item in group.models" :key="item.value" :label="item.label" :value="item.value">
                  <div class="modelOptionRow">
                    <modelIcon :model="item.modelId" :size="15" />
                    <modelLabel class="modelOptionLabel" :label="item.label" :providerId="group.id" />
                  </div>
                </el-option>
              </el-option-group>
            </el-select>

            <div v-if="modelChoices.length === 0" class="emptyHostBox">
              <span>当前未检测到 Toonflow 文本模型，可前往设置添加供应商，或切换至「自定义兼容接口」。</span>
              <el-button v-if="openSettingsPanel" size="small" type="primary" plain @click="openHostModelSettings">
                打开文本模型设置
              </el-button>
            </div>
          </div>

          <div v-if="showBatchSize" class="fieldGroup narrowField">
            <span class="fieldLabel">每轮起草条数 (1–25)</span>
            <input v-model.number="form.batchSize" class="configInput num" type="number" min="1" max="25" :disabled="saving" />
          </div>
        </template>

        <template v-else>
          <div class="configGrid">
            <div class="fieldGroup">
              <span class="fieldLabel">Chat Completions 接口地址</span>
              <input
                v-model="form.endpoint"
                class="configInput mono"
                placeholder="https://api.openai.com/v1"
                :disabled="saving"
              />
            </div>

            <div class="fieldGroup">
              <div class="fieldTop">
                <span class="fieldLabel">模型名称</span>
                <el-button
                  text
                  size="small"
                  :icon="IconRefresh"
                  :loading="loadingRemote"
                  :disabled="saving || !form.endpoint.trim()"
                  @click="handleFetchRemoteModels"
                >
                  获取模型
                </el-button>
              </div>
              <input
                v-model="form.model"
                class="configInput mono"
                :list="datalistId"
                placeholder="输入或选择模型 ID"
                :disabled="saving"
              />
              <datalist :id="datalistId">
                <option v-for="m in remoteModels" :key="m" :value="m" />
              </datalist>
            </div>

            <div class="fieldGroup">
              <div class="fieldTop">
                <span class="fieldLabel">API Key（留空保留已保存密钥）</span>
                <el-button text size="small" :disabled="saving" @click="handleClearKey">
                  清除自定义 Key
                </el-button>
              </div>
              <input
                v-model="form.apiKey"
                class="configInput mono"
                type="password"
                autocomplete="off"
                placeholder="输入新密钥以覆盖保存"
                :disabled="saving"
              />
            </div>

            <div class="fieldGroup">
              <div class="fieldTop">
                <span class="fieldLabel">Temperature</span>
                <span class="tempValue">{{ form.temperature.toFixed(2) }}</span>
              </div>
              <input
                v-model.number="form.temperature"
                class="tempSlider"
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                :disabled="saving"
              />
            </div>
          </div>

          <div v-if="showBatchSize" class="fieldGroup narrowField">
            <span class="fieldLabel">每轮起草条数 (1–25)</span>
            <input v-model.number="form.batchSize" class="configInput num" type="number" min="1" max="25" :disabled="saving" />
          </div>
        </template>

        <span v-if="modal && errorMessage" class="errorText" role="alert">{{ errorMessage }}</span>
      </div>

      <div v-if="modal" class="aiModalFoot">
        <el-button v-if="showReset && defaultAiConfig && form.source === 'custom'" :disabled="saving" @click="resetCustomDefault">
          恢复默认
        </el-button>
        <el-button :disabled="saving" @click="closeModal">取消</el-button>
        <el-button type="primary" nativeType="submit" :icon="IconDeviceFloppy" :loading="saving">
          {{ saveButtonText }}
        </el-button>
      </div>

      <div v-else-if="showActions || errorMessage" class="inlineActions">
        <span v-if="errorMessage" class="errorText" role="alert">{{ errorMessage }}</span>
        <div v-if="showActions" class="actionBtns">
          <el-button v-if="showReset && defaultAiConfig && form.source === 'custom'" :disabled="saving" @click="resetCustomDefault">
            恢复默认
          </el-button>
          <el-button v-if="showClose" :disabled="saving" @click="emit('close')">收起</el-button>
          <el-button type="primary" :icon="IconDeviceFloppy" :loading="saving" @click="handleSave">
            {{ saveButtonText }}
          </el-button>
        </div>
      </div>
    </component>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, reactive, ref, useId, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconDeviceFloppy, IconRefresh, IconSettings, IconX } from "@tabler/icons-vue";
import { modelIcon } from "@toonflow/model-icons";
import { getNodeModelKey } from "@toonflow/nodes-scaffold/nodeAi";
import modelLabel from "@toonflow/node-shared/modelLabel";
import { modelChoices, refreshModelChoices } from "@/stores/settings";
import { studioApi } from "../api";
import type { AiConfig, AiConfigSource, AiProfile } from "../types";

const open = defineModel<boolean>("open", { default: false });

const props = withDefaults(defineProps<{
  modal?: boolean;
  title?: string;
  hint?: string;
  aiConfig?: AiConfig | null;
  aiKeyConfigured?: boolean;
  defaultAiConfig?: AiConfig | null;
  showHeader?: boolean;
  showActions?: boolean;
  showBatchSize?: boolean;
  showReset?: boolean;
  showClose?: boolean;
  saveButtonText?: string;
}>(), {
  modal: false,
  title: "AI 文本与视觉模型配置",
  hint: "",
  aiConfig: null,
  aiKeyConfigured: false,
  defaultAiConfig: null,
  showHeader: true,
  showActions: true,
  showBatchSize: false,
  showReset: false,
  showClose: false,
  saveButtonText: "保存配置",
});

const emit = defineEmits<{
  saved: [profile: AiProfile];
  close: [];
}>();

const openSettingsPanel = inject<(id: string) => void>("openSettingsPanel");
const datalistId = `studioAiModels-${useId()}`;

const saving = ref(false);
const loadingRemote = ref(false);
const refreshingHost = ref(false);
const errorMessage = ref("");
const remoteModels = ref<string[]>([]);
const selectedHostKey = ref("");
let fetchAbort: AbortController | undefined;

const form = reactive<{
  source: AiConfigSource;
  providerId: string;
  modelId: string;
  endpoint: string;
  model: string;
  temperature: number;
  batchSize: number;
  apiKey: string;
}>({
  source: "host",
  providerId: "",
  modelId: "",
  endpoint: "",
  model: "",
  temperature: 0.85,
  batchSize: 10,
  apiKey: "",
});

const modelGroups = computed(() => {
  const groups = new Map<string, { id: string; label: string; models: (typeof modelChoices.value)[number][] }>();
  for (const item of modelChoices.value) {
    const existing = groups.get(item.providerId);
    if (existing) existing.models.push(item);
    else groups.set(item.providerId, { id: item.providerId, label: item.providerLabel, models: [item] });
  }
  return [...groups.values()];
});

const selectedHostChoice = computed(() =>
  modelChoices.value.find(item => item.value === selectedHostKey.value) ?? null,
);

const effectiveReady = computed(() => {
  if (form.source === "host") return Boolean(selectedHostChoice.value);
  return Boolean(props.aiKeyConfigured);
});

function syncFromConfig(cfg?: AiConfig | null) {
  errorMessage.value = "";
  const source: AiConfigSource = cfg?.source === "host"
    ? "host"
    : cfg?.source === "custom"
      ? "custom"
      : (cfg?.providerId && cfg?.modelId ? "host" : (modelChoices.value.length > 0 && !cfg ? "host" : "custom"));
  form.source = source;
  form.providerId = cfg?.providerId || "";
  form.modelId = cfg?.modelId || "";
  form.endpoint = cfg?.endpoint || props.defaultAiConfig?.endpoint || "";
  form.model = cfg?.model || props.defaultAiConfig?.model || "";
  form.temperature = cfg?.temperature ?? props.defaultAiConfig?.temperature ?? 0.85;
  form.batchSize = cfg?.batchSize ?? props.defaultAiConfig?.batchSize ?? 10;
  form.apiKey = "";
  if (form.providerId && form.modelId) {
    selectedHostKey.value = getNodeModelKey({ providerId: form.providerId, modelId: form.modelId });
  } else if (source === "host" && modelChoices.value.length > 0) {
    applyHostChoice(modelChoices.value[0]!);
  } else {
    selectedHostKey.value = "";
  }
}

function applyHostChoice(choice: (typeof modelChoices.value)[number]) {
  selectedHostKey.value = choice.value;
  form.providerId = choice.providerId;
  form.modelId = choice.modelId;
}

watch(() => props.aiConfig, cfg => {
  syncFromConfig(cfg);
}, { immediate: true, deep: true });

watch(open, isOpen => {
  if (isOpen) {
    syncFromConfig(props.aiConfig);
    void refreshModelChoices().catch(() => {});
  } else {
    fetchAbort?.abort();
  }
});

watch(modelChoices, list => {
  if (form.source === "host" && !selectedHostChoice.value && list.length > 0) {
    const matched = form.providerId && form.modelId
      ? list.find(item => item.providerId === form.providerId && item.modelId === form.modelId)
      : undefined;
    applyHostChoice(matched ?? list[0]!);
  }
});

function switchSource(next: AiConfigSource) {
  form.source = next;
  errorMessage.value = "";
  if (next === "host") {
    void refreshModelChoices().catch(() => {});
    if (!selectedHostChoice.value && modelChoices.value.length > 0) {
      applyHostChoice(modelChoices.value[0]!);
    }
  }
}

function handleHostModelChange(value: string) {
  const found = modelChoices.value.find(item => item.value === value);
  if (found) applyHostChoice(found);
}

async function handleRefreshHostModels() {
  refreshingHost.value = true;
  errorMessage.value = "";
  try {
    await refreshModelChoices(true);
    ElMessage.success(`已刷新，共 ${modelChoices.value.length} 个可用模型`);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    refreshingHost.value = false;
  }
}

function openHostModelSettings() {
  openSettingsPanel?.("languageModel");
}

function resetCustomDefault() {
  if (!props.defaultAiConfig) return;
  form.endpoint = props.defaultAiConfig.endpoint;
  form.model = props.defaultAiConfig.model;
  form.temperature = props.defaultAiConfig.temperature;
}

function getPayload(): { aiConfig: Partial<AiConfig>; aiApiKey?: string } {
  if (form.source === "host") {
    const choice = selectedHostChoice.value;
    if (!choice) {
      throw new Error("请先选择一个 Toonflow 文本模型，或切换为「自定义兼容接口」");
    }
    return {
      aiConfig: {
        source: "host",
        providerId: choice.providerId,
        modelId: choice.modelId,
        model: choice.label || choice.modelId,
        temperature: form.temperature,
        ...(props.showBatchSize ? { batchSize: form.batchSize || 10 } : {}),
      },
    };
  }
  const payload: { aiConfig: Partial<AiConfig>; aiApiKey?: string } = {
    aiConfig: {
      source: "custom",
      providerId: "",
      modelId: "",
      endpoint: form.endpoint.trim(),
      model: form.model.trim(),
      temperature: form.temperature,
      ...(props.showBatchSize ? { batchSize: form.batchSize || 10 } : {}),
    },
  };
  if (form.apiKey.trim()) payload.aiApiKey = form.apiKey.trim();
  return payload;
}

async function handleSave() {
  saving.value = true;
  errorMessage.value = "";
  try {
    const payload = getPayload();
    const profile = await studioApi.saveAiConfig(payload);
    form.apiKey = "";
    emit("saved", profile);
    if (props.modal) open.value = false;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    saving.value = false;
  }
}

async function handleClearKey() {
  saving.value = true;
  errorMessage.value = "";
  try {
    const profile = await studioApi.saveAiConfig({ aiApiKey: "" });
    form.apiKey = "";
    emit("saved", profile);
    ElMessage.info("已清除自定义 API Key");
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    saving.value = false;
  }
}

async function handleFetchRemoteModels() {
  if (!form.endpoint.trim()) return;
  fetchAbort?.abort();
  const controller = new AbortController();
  fetchAbort = controller;
  loadingRemote.value = true;
  errorMessage.value = "";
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
    if (!controller.signal.aborted) {
      errorMessage.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (fetchAbort === controller) fetchAbort = undefined;
    loadingRemote.value = false;
  }
}

function closeModal() {
  open.value = false;
  emit("close");
}

function clearPendingKey() {
  form.apiKey = "";
}

onBeforeUnmount(() => {
  fetchAbort?.abort();
});

defineExpose({
  getPayload,
  clearPendingKey,
  syncFromConfig,
});
</script>

<style lang="scss" scoped>
.aiModalBackdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(2px);
}

.aiModalBox {
  width: min(600px, 94vw);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color);
  border-radius: var(--ui-radius-large, 12px);
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-primary);
  box-shadow: var(--el-box-shadow);
  overflow: hidden;
}

.aiModalHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.aiModalBody {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 18px;
  overflow-y: auto;
}

.aiModalFoot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);

  .el-button {
    margin: 0;
  }
}

.iconCloseBtn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--ui-radius);
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color);
    color: var(--el-text-color-primary);
  }
}

.aiInlineRoot,
.aiInlineInner,
.aiInlineBody {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.inlineHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.headTitleWrap {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;

  strong {
    font-size: 14.5px;
  }
}

.configHint {
  margin: 0;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}

.statusTag {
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

.sourceSwitch {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--ui-radius);
  background: var(--el-fill-color-light);
  gap: 2px;

  .sourceBtn {
    padding: 5px 12px;
    border: 0;
    border-radius: calc(var(--ui-radius) - 2px);
    background: transparent;
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.15s ease, color 0.15s ease;

    &:hover:not(:disabled) {
      color: var(--el-text-color-primary);
    }

    &.active {
      background: var(--el-bg-color-overlay);
      color: var(--el-color-primary);
      box-shadow: var(--el-box-shadow-lighter);
    }
  }
}

.configGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;

  @media (max-width: 660px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.fieldGroup {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;

  &.narrowField {
    max-width: 240px;
  }
}

.fieldTop {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
}

.fieldTools {
  display: inline-flex;
  align-items: center;
  gap: 4px;

  .el-button {
    margin: 0;
  }
}

.fieldLabel {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--el-text-color-regular);
}

.hostModelSelect {
  width: 100%;
}

.modelOptionRow {
  display: flex;
  align-items: center;
  gap: 8px;

  .modelOptionLabel {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.emptyHostBox {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px;
  border: 1px dashed var(--el-border-color);
  border-radius: var(--ui-radius);
  background: var(--el-fill-color-lighter);
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}

.configInput {
  width: 100%;
  height: 34px;
  padding: 0 11px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--ui-radius);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font: inherit;
  font-size: 13px;

  &.mono {
    font-family: "JetBrains Mono", Consolas, monospace;
  }

  &.num {
    font-variant-numeric: tabular-nums;
  }

  &:hover {
    border-color: var(--el-border-color-hover);
  }

  &:focus {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -1px;
  }
}

.tempValue {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}

.tempSlider {
  margin-top: 6px;
  accent-color: var(--el-color-primary);
}

.inlineActions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.actionBtns {
  margin-inline-start: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;

  .el-button {
    margin: 0;
  }
}

.errorText {
  font-size: 12.5px;
  color: var(--el-color-danger);
  overflow-wrap: anywhere;
}
</style>
