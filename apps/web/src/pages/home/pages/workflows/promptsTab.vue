<template>
  <div class="promptsTab">
    <div class="bindingEditorCard">
      <div class="cardHeader">
        <h4>{{ editingId ? "编辑节点提示词绑定" : "新增节点提示词绑定" }}</h4>
        <el-button v-if="editingId" size="small" text @click="resetForm">取消编辑</el-button>
      </div>

      <div class="editorGrid">
        <el-select v-model="nodeId" filterable allowCreate placeholder="选择或输入节点 ID" @change="handleNodePick">
          <el-option
            v-for="cand in promptCandidates"
            :key="cand.nodeId"
            :label="`#${cand.nodeId} ${cand.title} (${cand.classType})`"
            :value="cand.nodeId"
          />
        </el-select>
        <el-input v-model="inputKey" placeholder="输入字段名（默认 text）" />
        <el-input v-model="templateName" placeholder="绑定名称/标签（可选）" />
      </div>

      <el-input
        v-model="content"
        type="textarea"
        :rows="4"
        placeholder="输入绑定提示词内容，支持 {{变量名}} 模板变量（运行时将优先注入目标节点）"
      />

      <div class="editorFooter">
        <el-switch v-model="enabled" activeText="启用" inactiveText="停用" />
        <el-button type="primary" size="small" :loading="saving" :disabled="!workflowId || !nodeId.trim()" @click="saveBinding">
          {{ editingId ? "更新绑定" : "添加绑定" }}
        </el-button>
      </div>
    </div>

    <el-empty v-if="bindings.length === 0" description="尚未配置节点级提示词绑定（默认按 CLIPTextEncode 自动注入）" :imageSize="60" />
    <div v-else class="bindingList">
      <div v-for="item in bindings" :key="item.id" class="bindingRow">
        <div class="bindingMain">
          <div class="bindingHead">
            <el-tag size="small" :type="item.enabled ? 'success' : 'info'">{{ item.enabled ? "已启用" : "已停用" }}</el-tag>
            <span class="bindingTarget">节点 #{{ item.nodeId }}.{{ item.inputKey }}</span>
            <span v-if="item.templateName" class="bindingName">{{ item.templateName }}</span>
          </div>
          <div class="bindingContent">{{ item.content }}</div>
        </div>
        <div class="bindingActions">
          <el-button size="small" link type="primary" @click="startEdit(item)">编辑</el-button>
          <el-button size="small" link type="danger" @click="removeBinding(item.id)">解除</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { ElMessage } from "element-plus";
import { workflowApi, type ComfyWorkflowNodeCandidate, type ComfyWorkflowPromptBinding } from "./workflowApi";

const props = defineProps<{
  workflowId: string;
  bindings: ComfyWorkflowPromptBinding[];
  promptCandidates: ComfyWorkflowNodeCandidate[];
}>();

const emit = defineEmits<{
  refreshWorkflow: [];
}>();

const editingId = ref<string | undefined>(undefined);
const nodeId = ref("");
const inputKey = ref("text");
const templateName = ref("");
const content = ref("");
const enabled = ref(true);
const saving = ref(false);

function handleNodePick(selectedId: string) {
  const matched = props.promptCandidates.find(item => item.nodeId === selectedId);
  if (matched?.field) inputKey.value = matched.field;
}

function resetForm() {
  editingId.value = undefined;
  nodeId.value = "";
  inputKey.value = "text";
  templateName.value = "";
  content.value = "";
  enabled.value = true;
}

function startEdit(item: ComfyWorkflowPromptBinding) {
  editingId.value = item.id;
  nodeId.value = item.nodeId;
  inputKey.value = item.inputKey;
  templateName.value = item.templateName;
  content.value = item.content;
  enabled.value = item.enabled;
}

async function saveBinding() {
  if (!props.workflowId || !nodeId.value.trim()) return;
  saving.value = true;
  try {
    await workflowApi.saveBinding({
      workflowId: props.workflowId,
      id: editingId.value,
      nodeId: nodeId.value.trim(),
      inputKey: inputKey.value.trim() || "text",
      templateName: templateName.value.trim(),
      content: content.value,
      enabled: enabled.value,
    });
    ElMessage.success(editingId.value ? "已更新节点绑定" : "已添加节点绑定");
    resetForm();
    emit("refreshWorkflow");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存绑定失败");
  } finally {
    saving.value = false;
  }
}

async function removeBinding(bindingId: string) {
  try {
    await workflowApi.removeBinding(props.workflowId, bindingId);
    ElMessage.success("已解除绑定");
    emit("refreshWorkflow");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "解除绑定失败");
  }
}
</script>

<style lang="scss" scoped>
.promptsTab {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .bindingEditorCard {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color-overlay);

    .cardHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;

      h4 {
        margin: 0;
        font-size: 14px;
      }
    }

    .editorGrid {
      display: grid;
      grid-template-columns: 1.3fr 0.8fr 1fr;
      gap: 8px;
    }

    .editorFooter {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
  }

  .bindingList {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .bindingRow {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--ui-radius);
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-bg-color-overlay);

      .bindingMain {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;

        .bindingHead {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;

          .bindingTarget {
            font-weight: 600;
            font-size: 13px;
          }

          .bindingName {
            font-size: 12px;
            color: var(--el-text-color-secondary);
          }
        }

        .bindingContent {
          font-size: 12px;
          color: var(--el-text-color-regular);
          white-space: pre-wrap;
        }
      }

      .bindingActions {
        display: flex;
        flex-shrink: 0;
        gap: 8px;
      }
    }
  }
}
</style>
