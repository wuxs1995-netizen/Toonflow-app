<template>
  <div class="runsTab">
    <div class="testRunCard">
      <div class="cardHeader">
        <h4>独立测试运行（不污染业务项目）</h4>
        <el-button type="primary" size="small" :loading="submitting" :disabled="!workflowId" @click="submitTestRun">
          启动测试运行
        </el-button>
      </div>

      <div class="testFormGrid">
        <el-input v-model="testPrompt" type="textarea" :rows="3" placeholder="正向提示词（将自动替换 {{prompt}} 或注入首个正向 CLIPTextEncode）" />
        <el-input v-model="testNegativePrompt" type="textarea" :rows="3" placeholder="负向提示词（可选）" />
      </div>

      <div class="testOptionsRow">
        <el-input v-model="overrideBaseUrl" placeholder="留空默认使用工作流配置的 ComfyUI 地址" style="max-width: 320px" />
        <div
          class="refImageControl"
          :class="{ dropActive: refDragOver }"
          @dragover="onRefDragOver"
          @dragleave="onRefDragLeave"
          @drop="onRefDrop"
        >
          <el-button size="small" @click="refInputRef?.click()">
            {{ refDragOver ? "松开上传参考图" : refImageName ? `已选参考图：${refImageName}` : "上传或拖拽参考图（可选）" }}
          </el-button>
          <el-button v-if="refImageName" size="small" text @click="clearRefImage">清除</el-button>
          <input ref="refInputRef" type="file" accept="image/*" style="display: none" @change="handleRefImageSelect" />
        </div>
      </div>
    </div>

    <div class="historyHeader">
      <div class="historyLeft">
        <h4>运行历史（{{ filteredRuns.length }}）</h4>
        <el-segmented v-model="runTypeFilter" :options="runTypeOptions" size="small" />
      </div>
      <div class="historyRight">
        <el-button size="small" :disabled="selectedRunIds.length === 0" @click="openRetryDialog(selectedRunIds)">
          批量重试计划（{{ selectedRunIds.length }}）
        </el-button>
        <el-button size="small" @click="$emit('refreshRuns')">刷新</el-button>
      </div>
    </div>

    <el-empty v-if="filteredRuns.length === 0" description="暂无运行记录" :imageSize="60" />
    <div v-else class="runList">
      <div v-for="run in filteredRuns" :key="run.id" class="runCard">
        <div class="runTop">
          <div class="runTitleRow">
            <el-checkbox
              v-if="isTerminal(run.status)"
              :modelValue="selectedRunIds.includes(run.id)"
              @update:modelValue="toggleSelectRun(run.id, Boolean($event))"
            />
            <el-tag :type="statusTagType(run.status)" size="small" effect="dark">{{ statusLabel(run.status) }}</el-tag>
            <span class="runSource">{{ run.sourceLabel || run.runType }}</span>
            <span class="runMeta">v{{ run.revisionVersion }} · {{ formatDuration(run.durationMs) }} · {{ formatTime(run.createdAt) }}</span>
          </div>
          <div class="runActions">
            <el-button
              v-if="run.status === 'queued' || run.status === 'running'"
              size="small"
              type="danger"
              plain
              @click="cancelRun(run.id)"
            >
              取消运行
            </el-button>
            <el-button size="small" text @click="reuseParams(run)">复用参数</el-button>
            <el-button v-if="isTerminal(run.status)" size="small" type="primary" plain @click="openRetryDialog([run.id])">
              重试运行
            </el-button>
          </div>
        </div>

        <div v-if="run.prompt" class="runPrompt">提示词：{{ run.prompt }}</div>
        <div v-if="run.error" class="runError">{{ run.error }}</div>

        <div v-if="run.diagnostics && (run.diagnostics.failedNodes.length || run.diagnostics.suggestions.length)" class="diagBox">
          <div v-if="run.diagnostics.failedNodes.length" class="failedNodes">
            <div v-for="(node, idx) in run.diagnostics.failedNodes" :key="idx" class="failedNodeCard">
              <span><strong>#{{ node.nodeId || "?" }} {{ node.nodeType }}</strong>：{{ node.message }}</span>
              <el-button v-if="node.nodeId" size="small" link type="primary" @click="$emit('inspectErrorNode', node.nodeId)">
                查看 API JSON
              </el-button>
            </div>
          </div>
          <ul v-if="run.diagnostics.suggestions.length" class="suggestionList">
            <li v-for="(tip, idx) in run.diagnostics.suggestions" :key="idx">{{ tip }}</li>
          </ul>
        </div>

        <div v-if="run.outputFiles.length" class="outputGrid">
          <a
            v-for="file in run.outputFiles"
            :key="file"
            class="outputThumb"
            :href="workflowApi.outputImageUrl(run.id, file)"
            target="_blank"
            rel="noopener"
          >
            <img :src="workflowApi.outputImageUrl(run.id, file)" :alt="file" />
          </a>
        </div>
      </div>
    </div>

    <el-dialog v-model="retryDialogVisible" title="重试计划确认" width="640px">
      <div class="retryControls">
        <span>执行版本：</span>
        <el-segmented v-model="retryVersionMode" :options="versionModeOptions" size="small" @change="reloadRetryPlan" />
      </div>
      <div v-loading="loadingPlan" class="planList">
        <div v-for="item in retryPlans" :key="item.runId" class="planItem">
          <div class="planHead">
            <el-tag :type="item.canRetry ? 'success' : 'danger'" size="small">{{ item.canRetry ? "可执行" : "不可重试" }}</el-tag>
            <span>{{ item.workflowName }}</span>
            <span class="planVer">v{{ item.originalVersion }} → v{{ item.targetVersion }}</span>
          </div>
          <div v-if="item.reason" class="planWarn">{{ item.reason }}</div>
          <div v-for="(warn, idx) in item.warnings" :key="idx" class="planWarn">{{ warn }}</div>
        </div>
      </div>
      <template #footer>
        <el-button @click="retryDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="executingRetry" :disabled="!retryPlans.some(p => p.canRetry)" @click="confirmRetry">
          确认执行重试
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import { workflowApi, type ComfyWorkflowRetryPlanItem, type ComfyWorkflowRun, type ComfyWorkflowRunStatus } from "./workflowApi";
import { formatTime, readFileAsBase64 } from "./modelLinksHelper";

const props = defineProps<{
  workflowId: string;
  defaultBaseUrl: string;
  runs: ComfyWorkflowRun[];
}>();

const emit = defineEmits<{
  refreshRuns: [];
  inspectErrorNode: [nodeId: string];
}>();

const testPrompt = ref("masterpiece, best quality, cinematic lighting, 9:16 vertical shot");
const testNegativePrompt = ref("");
const overrideBaseUrl = ref("");
const refInputRef = ref<HTMLInputElement>();
const refImageName = ref("");
const refImageBase64 = ref("");
const refDragOver = ref(false);
const submitting = ref(false);

const runTypeFilter = ref<"all" | "test" | "campaign" | "tool">("all");
const runTypeOptions = [
  { label: "全部", value: "all" },
  { label: "测试", value: "test" },
  { label: "Campaign", value: "campaign" },
  { label: "图片工具", value: "tool" },
];
const selectedRunIds = ref<string[]>([]);

const retryDialogVisible = ref(false);
const retryTargetIds = ref<string[]>([]);
const retryVersionMode = ref<"original" | "current">("current");
const versionModeOptions = [
  { label: "使用当前版本", value: "current" },
  { label: "使用原运行版本", value: "original" },
];
const retryPlans = ref<ComfyWorkflowRetryPlanItem[]>([]);
const loadingPlan = ref(false);
const executingRetry = ref(false);

const filteredRuns = computed(() =>
  runTypeFilter.value === "all" ? props.runs : props.runs.filter(item => item.runType === runTypeFilter.value),
);

function isTerminal(status: ComfyWorkflowRunStatus): boolean {
  return status === "completed" || status === "failed" || status === "cancelled";
}

function statusTagType(status: ComfyWorkflowRunStatus): "info" | "warning" | "success" | "danger" {
  const map: Record<ComfyWorkflowRunStatus, "info" | "warning" | "success" | "danger"> = {
    queued: "info",
    running: "warning",
    completed: "success",
    failed: "danger",
    cancelled: "info",
  };
  return map[status];
}

function statusLabel(status: ComfyWorkflowRunStatus): string {
  const map: Record<ComfyWorkflowRunStatus, string> = {
    queued: "排队中",
    running: "运行中",
    completed: "已完成",
    failed: "失败",
    cancelled: "已取消",
  };
  return map[status];
}

function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return "-";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

async function loadRefImageFile(file: File) {
  if (file.type && !file.type.startsWith("image/") && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
    ElMessage.warning("请拖入图片文件作为参考图");
    return;
  }
  try {
    refImageBase64.value = await readFileAsBase64(file);
    refImageName.value = file.name;
  } catch {
    ElMessage.error("读取参考图失败");
  }
}

async function handleRefImageSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) await loadRefImageFile(file);
}

function onRefDragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  refDragOver.value = true;
}

function onRefDragLeave(event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null;
  if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
  refDragOver.value = false;
}

async function onRefDrop(event: DragEvent) {
  refDragOver.value = false;
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  const file = event.dataTransfer.files[0];
  if (file) await loadRefImageFile(file);
}

function clearRefImage() {
  refImageName.value = "";
  refImageBase64.value = "";
}

async function submitTestRun() {
  if (!props.workflowId) return;
  submitting.value = true;
  try {
    await workflowApi.testRun({
      workflowId: props.workflowId,
      prompt: testPrompt.value,
      negativePrompt: testNegativePrompt.value,
      baseUrl: overrideBaseUrl.value.trim() || props.defaultBaseUrl,
      ...(refImageBase64.value ? { referenceImageName: refImageName.value, referenceImageBase64: refImageBase64.value } : {}),
    });
    ElMessage.success("已提交 ComfyUI 独立测试运行");
    emit("refreshRuns");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "提交测试运行失败");
  } finally {
    submitting.value = false;
  }
}

async function cancelRun(runId: string) {
  try {
    await workflowApi.cancelRun(runId);
    ElMessage.success("已发送取消请求");
    emit("refreshRuns");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "取消失败");
  }
}

function reuseParams(run: ComfyWorkflowRun) {
  testPrompt.value = run.prompt;
  testNegativePrompt.value = run.negativePrompt;
  overrideBaseUrl.value = run.baseUrl;
  ElMessage.success("已复用该运行的参数");
}

function toggleSelectRun(runId: string, checked: boolean) {
  if (checked) {
    if (!selectedRunIds.value.includes(runId)) selectedRunIds.value = [...selectedRunIds.value, runId];
  } else {
    selectedRunIds.value = selectedRunIds.value.filter(id => id !== runId);
  }
}

async function openRetryDialog(ids: string[]) {
  retryTargetIds.value = ids;
  retryDialogVisible.value = true;
  await reloadRetryPlan();
}

async function reloadRetryPlan() {
  if (retryTargetIds.value.length === 0) return;
  loadingPlan.value = true;
  try {
    const res = await workflowApi.retryPlan(retryTargetIds.value, retryVersionMode.value);
    retryPlans.value = res.items;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "生成重试计划失败");
  } finally {
    loadingPlan.value = false;
  }
}

async function confirmRetry() {
  executingRetry.value = true;
  try {
    const res = await workflowApi.retryRun(retryTargetIds.value, retryVersionMode.value);
    retryDialogVisible.value = false;
    selectedRunIds.value = [];
    ElMessage.success(`已发起 ${res.runs.length} 条重试任务`);
    emit("refreshRuns");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "执行重试失败");
  } finally {
    executingRetry.value = false;
  }
}
</script>

<style lang="scss" scoped>
.runsTab {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .testRunCard {
    padding: 14px 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color-overlay);

    .cardHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;

      h4 {
        margin: 0;
        font-size: 14px;
      }
    }

    .testFormGrid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 10px;
    }

    .testOptionsRow {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;

      .refImageControl {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 3px 6px;
        border: 1.5px dashed transparent;
        border-radius: var(--ui-radius);
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &.dropActive {
          border-color: var(--el-color-primary);
          background: var(--el-color-primary-light-9);
        }
      }
    }
  }

  .historyHeader {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;

    .historyLeft,
    .historyRight {
      display: flex;
      align-items: center;
      gap: 10px;

      h4 {
        margin: 0;
        font-size: 14px;
      }
    }
  }

  .runList {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .runCard {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px 14px;
      border-radius: var(--ui-radius);
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-bg-color-overlay);

      .runTop {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        .runTitleRow {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;

          .runSource {
            font-weight: 600;
            font-size: 13px;
          }

          .runMeta {
            font-size: 12px;
            color: var(--el-text-color-secondary);
          }
        }

        .runActions {
          display: flex;
          gap: 6px;
        }
      }

      .runPrompt {
        font-size: 12px;
        color: var(--el-text-color-regular);
      }

      .runError {
        padding: 8px 10px;
        border-radius: var(--ui-radius-small);
        background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
        color: var(--el-color-danger);
        font-size: 12px;
        word-break: break-all;
      }

      .diagBox {
        padding: 10px;
        border-radius: var(--ui-radius-small);
        background: var(--el-fill-color-light);
        font-size: 12px;

        .failedNodes {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 6px;

          .failedNodeCard {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }
        }

        .suggestionList {
          margin: 0;
          padding-inline-start: 18px;
          color: var(--el-text-color-secondary);
        }
      }

      .outputGrid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;

        .outputThumb {
          width: 96px;
          height: 128px;
          border-radius: var(--ui-radius-small);
          overflow: hidden;
          border: 1px solid var(--el-border-color);

          img {
            width: 100%;
            height: 100%;
            object-fit: cover;
          }
        }
      }
    }
  }

  .retryControls {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
    font-size: 13px;
  }

  .planList {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .planItem {
      padding: 10px;
      border-radius: var(--ui-radius-small);
      background: var(--el-fill-color-light);
      font-size: 12px;

      .planHead {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 600;
        margin-bottom: 4px;

        .planVer {
          margin-inline-start: auto;
          color: var(--el-text-color-secondary);
        }
      }

      .planWarn {
        color: var(--el-color-warning);
        margin-top: 2px;
      }
    }
  }
}
</style>
