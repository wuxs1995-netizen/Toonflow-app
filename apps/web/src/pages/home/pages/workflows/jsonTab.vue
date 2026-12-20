<template>
  <div class="jsonTab">
    <div class="jsonToolbar">
      <el-segmented v-model="subTab" :options="subTabOptions" />
      <div class="toolbarActions">
        <el-button size="small" @click="triggerFileImport">导入 JSON 文件</el-button>
        <el-button size="small" @click="formatCurrentJson">格式化 JSON</el-button>
        <el-button size="small" @click="copyCurrentJson">复制内容</el-button>
        <el-button v-if="subTab === 'api'" size="small" type="primary" plain :loading="capturing" @click="captureFromComfy">
          从 ComfyUI 捕获最近运行
        </el-button>
      </div>
      <input ref="fileInputRef" type="file" accept=".json,application/json" style="display: none" @change="handleFileSelect" />
    </div>

    <div v-if="highlightNodeId" class="errorNodeBanner">
      <span>当前定位异常节点：<strong>#{{ highlightNodeId }}</strong></span>
      <el-button size="small" text @click="$emit('clearHighlight')">清除定位</el-button>
    </div>

    <div v-if="captureInfo && subTab === 'api'" class="captureBanner">
      <span>已从 ComfyUI {{ captureInfo.source === 'queue' ? '队列' : '历史' }} 捕获 {{ captureInfo.nodeCount }} 个节点（Prompt ID: {{ captureInfo.promptId.slice(0, 12) }}）</span>
      <span v-if="captureInfo.missingNodeTypes.length" class="missingWarn">
        缺失节点类型：{{ captureInfo.missingNodeTypes.join(", ") }}
      </span>
    </div>

    <el-input
      :modelValue="currentValue"
      class="jsonEditor"
      type="textarea"
      :rows="22"
      :placeholder="subTab === 'raw' ? '粘贴或拖入 ComfyUI 原始 Workflow JSON（用于存档、结构分析与自动转换）' : '粘贴或捕获 ComfyUI API Prompt JSON（运行时优先使用）'"
      @update:modelValue="updateCurrentValue"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { workflowApi, type ComfyWorkflowCaptureResult } from "./workflowApi";

const props = defineProps<{
  workflowJson: string;
  apiPromptJson: string;
  baseUrl: string;
  highlightNodeId: string;
}>();

const emit = defineEmits<{
  updateWorkflowJson: [value: string];
  updateApiPromptJson: [value: string];
  clearHighlight: [];
}>();

const subTab = ref<"raw" | "api">("raw");
const subTabOptions = [
  { label: "原始 Workflow（存档/分析）", value: "raw" },
  { label: "API Prompt（运行优先）", value: "api" },
];
const fileInputRef = ref<HTMLInputElement>();
const capturing = ref(false);
const captureInfo = ref<ComfyWorkflowCaptureResult | null>(null);

watch(() => props.highlightNodeId, nodeId => {
  if (nodeId && props.apiPromptJson.trim()) subTab.value = "api";
});

const currentValue = computed(() => (subTab.value === "raw" ? props.workflowJson : props.apiPromptJson));

function updateCurrentValue(value: string) {
  if (subTab.value === "raw") emit("updateWorkflowJson", value);
  else emit("updateApiPromptJson", value);
}

function triggerFileImport() {
  fileInputRef.value?.click();
}

async function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    JSON.parse(text);
    updateCurrentValue(text);
    ElMessage.success(`已导入 ${file.name}`);
  } catch {
    ElMessage.error("导入失败：文件内容不是有效的 JSON");
  } finally {
    input.value = "";
  }
}

function formatCurrentJson() {
  if (!currentValue.value.trim()) return;
  try {
    const parsed = JSON.parse(currentValue.value);
    updateCurrentValue(JSON.stringify(parsed, null, 2));
    ElMessage.success("JSON 已格式化");
  } catch (error) {
    ElMessage.error(`JSON 语法错误：${error instanceof Error ? error.message : String(error)}`);
  }
}

async function copyCurrentJson() {
  if (!currentValue.value.trim()) return ElMessage.warning("当前内容为空");
  await navigator.clipboard.writeText(currentValue.value);
  ElMessage.success("已复制到剪贴板");
}

async function captureFromComfy() {
  capturing.value = true;
  try {
    const result = await workflowApi.captureApiPrompt(props.baseUrl);
    captureInfo.value = result;
    emit("updateApiPromptJson", result.apiPromptJson);
    ElMessage.success(`已捕获 ${result.nodeCount} 个节点的 API Prompt，记得点击底部保存`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "捕获失败");
  } finally {
    capturing.value = false;
  }
}
</script>

<style lang="scss" scoped>
.jsonTab {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .jsonToolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;

    .toolbarActions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  }

  .errorNodeBanner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    border-radius: var(--ui-radius-small);
    background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
    color: var(--el-color-danger);
    font-size: 13px;
  }

  .captureBanner {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding: 8px 12px;
    border-radius: var(--ui-radius-small);
    background: color-mix(in srgb, var(--el-color-success) 12%, transparent);
    color: var(--el-color-success);
    font-size: 12px;

    .missingWarn {
      color: var(--el-color-warning);
      font-weight: 500;
    }
  }

  .jsonEditor {
    :deep(textarea) {
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 12px;
      line-height: 1.5;
    }
  }
}
</style>
