<template>
  <el-dialog :modelValue="modelValue" title="全局 Model 下载记录搜索" width="880px" @update:modelValue="$emit('update:modelValue', $event)">
    <div class="searchBar">
      <el-input v-model="keyword" clearable placeholder="输入模型名、目录、URL 或工作流名称（支持空格多关键词）" />
      <el-select v-model="workflowFilter" clearable filterable placeholder="按来源工作流筛选" style="width: 240px">
        <el-option v-for="wf in workflowNames" :key="wf" :label="wf" :value="wf" />
      </el-select>
    </div>

    <div v-loading="loading" class="resultList">
      <el-empty v-if="filteredEntries.length === 0" description="未匹配到模型下载记录" :imageSize="60" />
      <div v-for="(entry, idx) in filteredEntries" :key="`${entry.workflowId}-${idx}`" class="modelRow">
        <div class="modelMain">
          <div class="modelTop">
            <span class="modelFile">{{ entry.filename || "未命名模型" }}</span>
            <el-tag size="small" effect="plain">{{ entry.category || "未分组" }}</el-tag>
            <span class="modelWf">{{ entry.workflowName }}</span>
          </div>
          <code class="modelCmd">{{ entry.command }}</code>
        </div>
        <div class="modelActions">
          <el-button size="small" @click="copyCmd(entry.command)">复制命令</el-button>
          <el-button size="small" type="primary" plain @click="jumpToWorkflow(entry.workflowId)">打开依赖</el-button>
        </div>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { workflowApi, type ComfyWorkflowGlobalModelEntry } from "./workflowApi";

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  openWorkflowDeps: [workflowId: string];
}>();

const loading = ref(false);
const entries = ref<ComfyWorkflowGlobalModelEntry[]>([]);
const keyword = ref("");
const workflowFilter = ref("");

watch(() => props.modelValue, visible => {
  if (visible) void loadEntries();
});

async function loadEntries() {
  loading.value = true;
  try {
    const res = await workflowApi.globalModels();
    entries.value = res.items;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载全局模型记录失败");
  } finally {
    loading.value = false;
  }
}

const workflowNames = computed(() =>
  Array.from(new Set(entries.value.map(item => item.workflowName))).sort((a, b) => a.localeCompare(b, "zh-CN")),
);

const filteredEntries = computed(() => {
  const tokens = keyword.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.value.filter(item => {
    if (workflowFilter.value && item.workflowName !== workflowFilter.value) return false;
    if (tokens.length === 0) return true;
    const haystack = `${item.filename} ${item.targetDir} ${item.url} ${item.workflowName} ${item.category} ${item.command}`.toLowerCase();
    return tokens.every(token => haystack.includes(token));
  });
});

async function copyCmd(cmd: string) {
  await navigator.clipboard.writeText(cmd);
  ElMessage.success("已复制下载命令");
}

function jumpToWorkflow(workflowId: string) {
  emit("update:modelValue", false);
  emit("openWorkflowDeps", workflowId);
}
</script>

<style lang="scss" scoped>
.searchBar {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.resultList {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 520px;
  overflow-y: auto;

  .modelRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--ui-radius-small);
    background: var(--el-fill-color-light);

    .modelMain {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      flex: 1;

      .modelTop {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;

        .modelFile {
          font-weight: 600;
          font-size: 13px;
        }

        .modelWf {
          font-size: 12px;
          color: var(--el-text-color-secondary);
        }
      }

      .modelCmd {
        font-size: 11px;
        color: var(--el-text-color-regular);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .modelActions {
      display: flex;
      flex-shrink: 0;
      gap: 6px;
    }
  }
}
</style>
