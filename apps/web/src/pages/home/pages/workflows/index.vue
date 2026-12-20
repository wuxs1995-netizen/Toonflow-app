<template>
  <section
    class="workflowsPanel"
    aria-label="ComfyUI 工作流管理"
    @dragover.prevent="draggingFile = true"
    @dragleave.self="draggingFile = false"
    @drop.prevent="handleDropFile"
  >
    <header class="workflowsHeader">
      <div class="headerLeft">
        <div class="titleRow">
          <h2>ComfyUI 工作流管理</h2>
          <div class="statChips">
            <span class="statChip">全部 {{ stats.total }}</span>
            <span class="statChip ready">可运行 {{ stats.ready + stats.warning }}</span>
            <span v-if="stats.error > 0" class="statChip error">需修复 {{ stats.error }}</span>
            <span class="statChip bound">已绑定 {{ stats.bound }}</span>
          </div>
        </div>
        <p class="headerSub">集中管理 ComfyUI Workflow、API Prompt、模型下载依赖、关联文件、不可变版本历史与独立测试运行。</p>
      </div>
      <div class="headerActions">
        <el-button size="small" @click="globalModelsVisible = true">全局 Model 记录</el-button>
        <el-button size="small" :loading="exporting" @click="handleExportJson">导出备份</el-button>
        <el-button size="small" @click="importInputRef?.click()">导入备份</el-button>
        <input ref="importInputRef" type="file" accept=".json,application/json" style="display: none" @change="handleImportJson" />
        <el-button size="small" type="primary" @click="startCreate">＋ 新建工作流</el-button>
      </div>
    </header>

    <div class="workflowsBody">
      <aside class="workflowSidebar">
        <div class="sidebarControls">
          <el-input v-model="searchText" clearable size="small" placeholder="搜索名称、分组、用途..." />
          <div class="filterRow">
            <el-select v-model="statusFilter" size="small" style="flex: 1">
              <el-option label="全部状态" value="all" />
              <el-option label="可运行" value="ready" />
              <el-option label="需修复" value="error" />
              <el-option label="已绑定" value="bound" />
              <el-option label="默认" value="default" />
            </el-select>
            <el-select v-model="sortBy" size="small" style="width: 108px">
              <el-option label="最近更新" value="updatedAt" />
              <el-option label="名称排序" value="name" />
              <el-option label="分组排序" value="category" />
            </el-select>
          </div>
        </div>

        <el-scrollbar class="workflowListScroll">
          <div v-loading="loadingList" class="groupedList">
            <el-empty v-if="!loadingList && groupedWorkflows.length === 0" description="没有匹配的工作流" :imageSize="56" />
            <div v-for="group in groupedWorkflows" :key="group.category" class="categoryGroup">
              <button class="groupHeader" type="button" @click="toggleGroup(group.category)">
                <span class="groupChevron">{{ isGroupOpen(group.category) ? "▾" : "▸" }}</span>
                <span class="groupTitle">{{ group.category }}</span>
                <span class="groupCount">{{ group.items.length }}</span>
              </button>
              <div v-if="isGroupOpen(group.category)" class="groupItems">
                <button
                  v-for="item in group.items"
                  :key="item.id"
                  class="workflowItem"
                  :class="{ active: !creatingNew && selectedId === item.id }"
                  type="button"
                  @click="selectWorkflow(item.id)"
                >
                  <div class="itemTop">
                    <span class="healthDot" :class="item.validation.status" />
                    <span class="itemName">{{ item.name }}</span>
                    <el-tag v-if="item.isDefault" size="small" type="primary" effect="plain">默认</el-tag>
                  </div>
                  <div class="itemMeta">
                    <span>{{ item.validation.nodeCount }} 节点</span>
                    <span>v{{ item.currentVersion }}</span>
                    <span v-if="item.modelLinkCount > 0">{{ item.modelLinkCount }} 模型</span>
                    <span v-if="item.fileCount > 0">{{ item.fileCount }} 附件</span>
                  </div>
                  <div v-if="item.bindings.length" class="itemBindings">
                    <el-tag v-for="b in item.bindings" :key="b" size="small" type="success" effect="plain">
                      {{ bindingLabels[b] }}
                    </el-tag>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </el-scrollbar>
      </aside>

      <main v-loading="loadingDetail" class="workflowEditor">
        <div v-if="!creatingNew && !activeDetail" class="emptyEditor">
          <el-empty description="从左侧选择一个工作流，或点击右上角新建 / 拖入 JSON 文件" />
        </div>

        <template v-else>
          <div class="editorHeader">
            <div class="editorTitleWrap">
              <h3>{{ creatingNew ? "新建工作流" : draft.name || "未命名工作流" }}</h3>
              <div v-if="!creatingNew && activeDetail" class="editorBadges">
                <el-tag size="small" effect="plain">v{{ activeDetail.currentVersion }}</el-tag>
                <el-tag size="small" type="info" effect="plain">{{ activeDetail.category || "未分组" }}</el-tag>
                <span class="hashLabel">#{{ activeDetail.contentHash.slice(0, 8) }}</span>
              </div>
            </div>
            <div v-if="!creatingNew && activeDetail" class="editorQuickActions">
              <el-button size="small" @click="handleDuplicate">复制</el-button>
              <el-button size="small" type="danger" plain @click="handleRemove">删除</el-button>
            </div>
          </div>

          <el-tabs v-model="activeTab" class="editorTabs">
            <el-tab-pane label="概览" name="overview" />
            <el-tab-pane label="JSON" name="json" />
            <el-tab-pane :label="`依赖 (${draftModelCount})`" name="deps" />
            <el-tab-pane v-if="!creatingNew" label="远端部署 (Agent引导)" name="deploy" />
            <el-tab-pane v-if="!creatingNew" :label="`文件 (${activeDetail?.files.length ?? 0})`" name="files" />
            <el-tab-pane v-if="!creatingNew" :label="`版本 (${revisions.length})`" name="versions" />
          </el-tabs>

          <el-scrollbar class="tabScroll">
            <div class="tabContent">
              <overviewTab
                v-if="activeTab === 'overview'"
                :draft="draft"
                :categories="stats.categories"
                :diagnosing="diagnosing"
                @updateDraft="patchDraft"
                @diagnose="handleDiagnose"
              />
              <jsonTab
                v-else-if="activeTab === 'json'"
                :workflowJson="draft.workflowJson"
                :apiPromptJson="draft.apiPromptJson"
                :baseUrl="draft.baseUrl"
                :highlightNodeId="highlightNodeId"
                @updateWorkflowJson="patchDraft({ workflowJson: $event })"
                @updateApiPromptJson="patchDraft({ apiPromptJson: $event })"
                @clearHighlight="highlightNodeId = ''"
              />
              <depsTab
                v-else-if="activeTab === 'deps'"
                :modelLinks="draft.modelLinks"
                :modelNotes="draft.modelNotes"
                :modelNodes="activeValidation.modelNodes"
                @updateModelLinks="patchDraft({ modelLinks: $event })"
                @updateModelNotes="patchDraft({ modelNotes: $event })"
              />
              <deployTab
                v-else-if="activeTab === 'deploy' && activeDetail"
                :workflowId="activeDetail.id"
                :draft="draft"
              />
              <filesTab
                v-else-if="activeTab === 'files' && activeDetail"
                :workflowId="activeDetail.id"
                :files="activeDetail.files"
                :commonFiles="commonFiles"
                @refreshWorkflow="reloadCurrentDetail"
                @refreshCommonFiles="loadCommonFiles"
              />
              <versionsTab
                v-else-if="activeTab === 'versions' && activeDetail"
                :workflowId="activeDetail.id"
                :currentVersion="activeDetail.currentVersion"
                :revisions="revisions"
                @restored="handleRevisionRestored"
              />
            </div>
          </el-scrollbar>

          <footer class="editorFooter">
            <el-input v-model="changeNote" size="small" placeholder="可选：填写本次保存的变更说明" style="max-width: 340px" />
            <div class="footerButtons">
              <el-button size="small" :disabled="!isDirty && !creatingNew" @click="resetDraft">重置</el-button>
              <el-button size="small" type="primary" :loading="saving" @click="handleSave">
                {{ creatingNew ? "创建工作流" : "保存更改" }}
              </el-button>
            </div>
          </footer>
        </template>
      </main>
    </div>

    <div v-if="draggingFile" class="dropOverlay">
      松开鼠标导入 ComfyUI Workflow JSON 文件
    </div>

    <globalModelsDialog v-model="globalModelsVisible" @openWorkflowDeps="openWorkflowDeps" />

    <el-dialog v-model="diagnoseDialogVisible" title="ComfyUI 实例健康诊断" width="540px">
      <div v-if="diagnoseResult" class="diagnoseBox">
        <div class="diagStatus">
          <el-tag :type="diagnoseResult.online ? 'success' : 'danger'" effect="dark">
            {{ diagnoseResult.online ? "在线" : "离线 / 不可达" }}
          </el-tag>
          <span>{{ diagnoseResult.baseUrl }}</span>
          <span class="latency">{{ diagnoseResult.latencyMs }} ms</span>
        </div>
        <div v-if="diagnoseResult.error" class="diagError">{{ diagnoseResult.error }}</div>
        <template v-else>
          <div class="diagMetrics">
            <div>运行中队列：<strong>{{ diagnoseResult.queueRunning }}</strong></div>
            <div>等待中队列：<strong>{{ diagnoseResult.queuePending }}</strong></div>
            <div>已注册节点类型：<strong>{{ diagnoseResult.nodeTypeCount }}</strong></div>
            <div v-if="diagnoseResult.system?.comfyuiVersion">ComfyUI 版本：<strong>{{ diagnoseResult.system.comfyuiVersion }}</strong></div>
          </div>
          <div v-if="diagnoseResult.system?.devices.length" class="diagDevices">
            <div v-for="(dev, idx) in diagnoseResult.system.devices" :key="idx" class="deviceRow">
              <span>{{ dev.name }}</span>
              <span>显存可用 {{ dev.vramFreeMb }} / {{ dev.vramTotalMb }} MB</span>
            </div>
          </div>
        </template>
      </div>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  bindingLabels,
  workflowApi,
  type ComfyWorkflowDetail,
  type ComfyWorkflowDiagnoseResult,
  type ComfyWorkflowFileItem,
  type ComfyWorkflowRevision,
  type ComfyWorkflowSummary,
  type ComfyWorkflowValidation,
} from "./workflowApi";
import overviewTab, { type WorkflowDraft } from "./overviewTab.vue";
import jsonTab from "./jsonTab.vue";
import depsTab from "./depsTab.vue";
import deployTab from "./deployTab.vue";
import filesTab from "./filesTab.vue";
import versionsTab from "./versionsTab.vue";
import globalModelsDialog from "./globalModelsDialog.vue";

const props = defineProps<{ active: boolean }>();

const emptyValidation: ComfyWorkflowValidation = {
  ready: false,
  status: "error",
  rawFormat: "empty",
  usesExplicitApiPrompt: false,
  conversionRequired: false,
  conversionOk: false,
  nodeCount: 0,
  linkCount: 0,
  apiNodeCount: 0,
  errors: [],
  warnings: [],
  promptCandidates: [],
  imageCandidates: [],
  outputCandidates: [],
  modelNodes: [],
  workflowHash: "",
  apiHash: "",
  contentHash: "",
};

const loadingList = ref(false);
const loadingDetail = ref(false);
const saving = ref(false);
const diagnosing = ref(false);
const exporting = ref(false);
const initialized = ref(false);

const summaries = ref<ComfyWorkflowSummary[]>([]);
const stats = ref({ total: 0, ready: 0, warning: 0, error: 0, bound: 0, categories: [] as string[] });
const selectedId = ref("");
const creatingNew = ref(false);
const activeDetail = ref<ComfyWorkflowDetail | null>(null);
const revisions = ref<ComfyWorkflowRevision[]>([]);
const commonFiles = ref<ComfyWorkflowFileItem[]>([]);

const searchText = ref("");
const statusFilter = ref<"all" | "ready" | "error" | "bound" | "default">("all");
const sortBy = ref<"updatedAt" | "name" | "category">("updatedAt");
const collapsedGroups = ref<Record<string, boolean>>({});
const activeTab = ref("overview");
const changeNote = ref("");
const highlightNodeId = ref("");
const draggingFile = ref(false);

const globalModelsVisible = ref(false);
const diagnoseDialogVisible = ref(false);
const diagnoseResult = ref<ComfyWorkflowDiagnoseResult | null>(null);
const importInputRef = ref<HTMLInputElement>();

const draft = ref<WorkflowDraft>(createEmptyDraft());

function createEmptyDraft(): WorkflowDraft {
  return {
    name: "",
    category: "文生图",
    baseUrl: "http://127.0.0.1:8188",
    description: "",
    purpose: "",
    workflowJson: "",
    apiPromptJson: "",
    modelLinks: "",
    modelNotes: "",
    isDefault: false,
    bindings: [],
  };
}

function detailToDraft(detail: ComfyWorkflowDetail): WorkflowDraft {
  return {
    name: detail.name,
    category: detail.category,
    baseUrl: detail.baseUrl,
    description: detail.description,
    purpose: detail.purpose,
    workflowJson: detail.workflowJson,
    apiPromptJson: detail.apiPromptJson,
    modelLinks: detail.modelLinks,
    modelNotes: detail.modelNotes ?? "",
    isDefault: detail.isDefault,
    bindings: [...detail.bindings],
  };
}

const activeValidation = computed(() => activeDetail.value?.validation ?? emptyValidation);

const draftModelCount = computed(() =>
  draft.value.modelLinks.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#")).length,
);

const isDirty = computed(() => {
  if (creatingNew.value) return Boolean(draft.value.name.trim() || draft.value.workflowJson.trim());
  if (!activeDetail.value) return false;
  return JSON.stringify(draft.value) !== JSON.stringify(detailToDraft(activeDetail.value));
});

const groupedWorkflows = computed(() => {
  const kw = searchText.value.trim().toLowerCase();
  const filtered = summaries.value.filter(item => {
    if (statusFilter.value === "ready" && !item.validation.ready) return false;
    if (statusFilter.value === "error" && item.validation.ready) return false;
    if (statusFilter.value === "bound" && item.bindings.length === 0 && !item.isDefault) return false;
    if (statusFilter.value === "default" && !item.isDefault) return false;
    if (!kw) return true;
    const text = `${item.name} ${item.category} ${item.description} ${item.purpose} ${item.bindings.map(b => bindingLabels[b]).join(" ")}`.toLowerCase();
    return text.includes(kw);
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy.value === "name") return a.name.localeCompare(b.name, "zh-CN");
    if (sortBy.value === "category") return (a.category || "未分组").localeCompare(b.category || "未分组", "zh-CN") || a.name.localeCompare(b.name, "zh-CN");
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  const map = new Map<string, ComfyWorkflowSummary[]>();
  for (const item of sorted) {
    const key = item.category || "未分组";
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
});

watch(() => props.active, isActive => {
  if (isActive && !initialized.value) {
    initialized.value = true;
    void loadAll();
  }
}, { immediate: true });

function isGroupOpen(category: string): boolean {
  if (searchText.value.trim()) return true;
  return !collapsedGroups.value[category];
}

function toggleGroup(category: string) {
  collapsedGroups.value[category] = !collapsedGroups.value[category];
}

async function loadAll() {
  await Promise.all([loadList(), loadCommonFiles()]);
  if (!selectedId.value && summaries.value.length > 0) {
    await selectWorkflow(summaries.value[0].id);
  }
}

async function loadList() {
  loadingList.value = true;
  try {
    const res = await workflowApi.list();
    summaries.value = res.items;
    stats.value = res.stats;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载工作流列表失败");
  } finally {
    loadingList.value = false;
  }
}

async function loadCommonFiles() {
  try {
    const res = await workflowApi.commonFiles();
    commonFiles.value = res.items;
  } catch {
    // 忽略公共文件加载失败
  }
}

async function selectWorkflow(id: string) {
  creatingNew.value = false;
  selectedId.value = id;
  highlightNodeId.value = "";
  changeNote.value = "";
  loadingDetail.value = true;
  try {
    const [detail, revRes] = await Promise.all([
      workflowApi.detail(id),
      workflowApi.revisions(id),
    ]);
    activeDetail.value = detail;
    draft.value = detailToDraft(detail);
    revisions.value = revRes.items;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载工作流详情失败");
  } finally {
    loadingDetail.value = false;
  }
}

async function reloadCurrentDetail() {
  if (!selectedId.value) return;
  await Promise.all([selectWorkflow(selectedId.value), loadList()]);
}

function startCreate() {
  creatingNew.value = true;
  activeDetail.value = null;
  revisions.value = [];
  draft.value = createEmptyDraft();
  activeTab.value = "overview";
  changeNote.value = "";
}

function patchDraft(patch: Partial<WorkflowDraft>) {
  draft.value = { ...draft.value, ...patch };
}

function resetDraft() {
  if (creatingNew.value) {
    draft.value = createEmptyDraft();
  } else if (activeDetail.value) {
    draft.value = detailToDraft(activeDetail.value);
    changeNote.value = "";
  }
}

async function handleSave() {
  if (!draft.value.name.trim()) return ElMessage.warning("请先填写工作流名称");
  saving.value = true;
  try {
    if (creatingNew.value) {
      const created = await workflowApi.create({ ...draft.value, changeNote: changeNote.value || "初始版本" });
      ElMessage.success("工作流已创建");
      await loadList();
      await selectWorkflow(created.id);
    } else if (activeDetail.value) {
      const updated = await workflowApi.update({ id: activeDetail.value.id, ...draft.value, changeNote: changeNote.value });
      activeDetail.value = updated;
      draft.value = detailToDraft(updated);
      changeNote.value = "";
      ElMessage.success(`已保存（当前版本 v${updated.currentVersion}）`);
      await Promise.all([loadList(), workflowApi.revisions(updated.id).then(r => { revisions.value = r.items; })]);
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存失败");
  } finally {
    saving.value = false;
  }
}

async function handleDuplicate() {
  if (!activeDetail.value) return;
  try {
    const copy = await workflowApi.duplicate(activeDetail.value.id);
    ElMessage.success(`已复制为「${copy.name}」`);
    await loadList();
    await selectWorkflow(copy.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "复制失败");
  }
}

async function handleRemove() {
  if (!activeDetail.value) return;
  const ok = await ElMessageBox.confirm(`确定要删除工作流「${activeDetail.value.name}」及其所有历史版本与关联文件吗？`, "删除工作流", {
    confirmButtonText: "确认删除",
    cancelButtonText: "取消",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;

  try {
    await workflowApi.remove(activeDetail.value.id);
    ElMessage.success("工作流已删除");
    selectedId.value = "";
    activeDetail.value = null;
    await loadList();
    if (summaries.value.length > 0) await selectWorkflow(summaries.value[0].id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除失败");
  }
}

async function handleRevisionRestored() {
  await reloadCurrentDetail();
}

function jumpToErrorNode(nodeId: string) {
  highlightNodeId.value = nodeId;
  activeTab.value = "json";
}

async function openWorkflowDeps(workflowId: string) {
  await selectWorkflow(workflowId);
  activeTab.value = "deps";
}

async function handleDiagnose() {
  diagnosing.value = true;
  try {
    diagnoseResult.value = await workflowApi.diagnose(draft.value.baseUrl);
    diagnoseDialogVisible.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "健康诊断失败");
  } finally {
    diagnosing.value = false;
  }
}

async function handleExportJson() {
  exporting.value = true;
  try {
    const bundle = await workflowApi.exportJson();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `toonflow-comfy-workflows-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    ElMessage.success(`已导出 ${bundle.workflows.length} 条工作流`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}

async function handleImportJson(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.workflows) ? parsed.workflows : null;
    if (!list) throw new Error("备份 JSON 缺少 workflows 数组");
    const res = await workflowApi.importJson(list);
    ElMessage.success(`导入完成：新增 ${res.imported} 条，更新 ${res.updated} 条`);
    await loadAll();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导入备份失败");
  } finally {
    input.value = "";
  }
}

async function handleDropFile(event: DragEvent) {
  draggingFile.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (!file || !file.name.toLowerCase().endsWith(".json")) return;
  try {
    const text = await file.text();
    JSON.parse(text);
    if (!creatingNew.value && !activeDetail.value) startCreate();
    patchDraft({
      workflowJson: text,
      ...(creatingNew.value && !draft.value.name ? { name: file.name.replace(/\.json$/i, "") } : {}),
    });
    activeTab.value = "json";
    ElMessage.success(`已载入 ${file.name}`);
  } catch {
    ElMessage.error("拖入的文件不是有效的 JSON");
  }
}
</script>

<style lang="scss" scoped>
.workflowsPanel {
  position: relative;
  grid-column: 2;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  padding: 20px 24px 16px;
  gap: 14px;

  .workflowsHeader {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;

    .headerLeft {
      display: flex;
      flex-direction: column;
      gap: 4px;

      .titleRow {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;

        h2 {
          margin: 0;
          font-size: 20px;
          font-weight: 600;
        }

        .statChips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;

          .statChip {
            padding: 2px 8px;
            border-radius: 999px;
            background: var(--el-fill-color);
            font-size: 12px;
            color: var(--el-text-color-secondary);

            &.ready {
              color: var(--el-color-success);
              background: color-mix(in srgb, var(--el-color-success) 14%, transparent);
            }

            &.error {
              color: var(--el-color-danger);
              background: color-mix(in srgb, var(--el-color-danger) 14%, transparent);
            }

            &.bound {
              color: var(--el-color-primary);
              background: color-mix(in srgb, var(--el-color-primary) 14%, transparent);
            }
          }
        }
      }

      .headerSub {
        margin: 0;
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }

    .headerActions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
  }

  .workflowsBody {
    display: grid;
    grid-template-columns: 300px minmax(0, 1fr);
    gap: 16px;
    flex: 1;
    min-height: 0;

    @media (max-width: 960px) {
      grid-template-columns: 240px minmax(0, 1fr);
    }

    .workflowSidebar {
      display: flex;
      flex-direction: column;
      min-height: 0;
      border-radius: var(--ui-radius);
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-bg-color-overlay);
      overflow: hidden;

      .sidebarControls {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-bottom: 1px solid var(--el-border-color-lighter);

        .filterRow {
          display: flex;
          gap: 6px;
        }
      }

      .workflowListScroll {
        flex: 1;
        min-height: 0;

        .groupedList {
          padding: 8px;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .categoryGroup {
            display: flex;
            flex-direction: column;
            gap: 4px;

            .groupHeader {
              display: flex;
              align-items: center;
              gap: 6px;
              width: 100%;
              padding: 6px 8px;
              border: 0;
              border-radius: var(--ui-radius-small);
              background: transparent;
              color: var(--el-text-color-secondary);
              font-size: 12px;
              font-weight: 600;
              cursor: pointer;
              text-align: start;

              &:hover {
                background: var(--el-fill-color-light);
              }

              .groupCount {
                margin-inline-start: auto;
                font-weight: 400;
              }
            }

            .groupItems {
              display: flex;
              flex-direction: column;
              gap: 4px;

              .workflowItem {
                display: flex;
                flex-direction: column;
                gap: 4px;
                width: 100%;
                padding: 8px 10px;
                border: 1px solid transparent;
                border-radius: var(--ui-radius-small);
                background: transparent;
                color: var(--el-text-color-primary);
                text-align: start;
                cursor: pointer;

                &:hover {
                  background: var(--el-fill-color-light);
                }

                &.active {
                  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
                  border-color: var(--el-color-primary-light-5);
                }

                .itemTop {
                  display: flex;
                  align-items: center;
                  gap: 6px;
                  min-width: 0;

                  .healthDot {
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    flex-shrink: 0;

                    &.ready { background: var(--el-color-success); }
                    &.warning { background: var(--el-color-warning); }
                    &.error { background: var(--el-color-danger); }
                  }

                  .itemName {
                    flex: 1;
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    font-size: 13px;
                    font-weight: 500;
                  }
                }

                .itemMeta {
                  display: flex;
                  flex-wrap: wrap;
                  gap: 8px;
                  padding-inline-start: 13px;
                  font-size: 11px;
                  color: var(--el-text-color-secondary);
                }

                .itemBindings {
                  display: flex;
                  flex-wrap: wrap;
                  gap: 4px;
                  padding-inline-start: 13px;
                }
              }
            }
          }
        }
      }
    }

    .workflowEditor {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-radius: var(--ui-radius);
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-bg-color);
      overflow: hidden;

      .emptyEditor {
        display: grid;
        place-items: center;
        flex: 1;
      }

      .editorHeader {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 16px 6px;

        .editorTitleWrap {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          min-width: 0;

          h3 {
            margin: 0;
            font-size: 16px;
            font-weight: 600;
          }

          .editorBadges {
            display: flex;
            align-items: center;
            gap: 6px;

            .hashLabel {
              font-family: "Cascadia Code", "Consolas", monospace;
              font-size: 11px;
              color: var(--el-text-color-secondary);
            }
          }
        }

        .editorQuickActions {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
      }

      .editorTabs {
        padding-inline: 16px;

        :deep(.el-tabs__header) {
          margin: 0;
        }
      }

      .tabScroll {
        flex: 1;
        min-height: 0;

        .tabContent {
          padding: 16px;
        }
      }

      .editorFooter {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 16px;
        border-top: 1px solid var(--el-border-color-lighter);
        background: var(--el-bg-color-overlay);

        .footerButtons {
          display: flex;
          gap: 8px;
        }
      }
    }
  }

  .dropOverlay {
    position: absolute;
    inset: 12px;
    z-index: 20;
    display: grid;
    place-items: center;
    border: 2px dashed var(--el-color-primary);
    border-radius: var(--ui-radius-large);
    background: color-mix(in srgb, var(--el-bg-color) 85%, transparent);
    font-size: 16px;
    font-weight: 600;
    color: var(--el-color-primary);
    pointer-events: none;
  }

  .diagnoseBox {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .diagStatus {
      display: flex;
      align-items: center;
      gap: 10px;

      .latency {
        margin-inline-start: auto;
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }

    .diagError {
      padding: 10px;
      border-radius: var(--ui-radius-small);
      background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
      color: var(--el-color-danger);
      font-size: 12px;
    }

    .diagMetrics {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      font-size: 13px;
    }

    .diagDevices {
      display: flex;
      flex-direction: column;
      gap: 6px;

      .deviceRow {
        display: flex;
        justify-content: space-between;
        padding: 8px 10px;
        border-radius: var(--ui-radius-small);
        background: var(--el-fill-color-light);
        font-size: 12px;
      }
    }
  }
}
</style>
