<template>
  <div class="filesTab">
    <div class="fileSection">
      <div class="sectionHeader">
        <div>
          <h4>当前工作流关联文件（{{ files.length }}）</h4>
          <p class="sectionSub">存放此工作流专属的修复脚本（.sh）、LUT（.cube）、参考图或补充 JSON。</p>
        </div>
        <el-button size="small" type="primary" :loading="uploadingWorkflow" :disabled="!workflowId" @click="triggerUpload(false)">
          上传关联文件
        </el-button>
        <input ref="workflowInputRef" type="file" multiple style="display: none" @change="handleUpload($event, false)" />
      </div>

      <el-empty v-if="files.length === 0" description="暂无关联文件" :imageSize="60" />
      <div v-else class="fileList">
        <div v-for="file in files" :key="file.id" class="fileRow">
          <div class="fileInfo">
            <span class="fileName">{{ file.filename }}</span>
            <span class="fileMeta">{{ formatBytes(file.sizeBytes) }} · {{ formatTime(file.createdAt) }}</span>
          </div>
          <div class="fileActions">
            <el-button size="small" link type="primary" @click="downloadFile(workflowId, file.id)">下载</el-button>
            <el-button size="small" link type="danger" @click="deleteFile(workflowId, file.id)">删除</el-button>
          </div>
        </div>
      </div>
    </div>

    <div class="fileSection">
      <div class="sectionHeader">
        <div>
          <h4>全局公共文件（{{ commonFiles.length }}）</h4>
          <p class="sectionSub">所有工作流共享的通用脚本、配置或参考资源。</p>
        </div>
        <el-button size="small" :loading="uploadingCommon" @click="triggerUpload(true)">
          上传公共文件
        </el-button>
        <input ref="commonInputRef" type="file" multiple style="display: none" @change="handleUpload($event, true)" />
      </div>

      <el-empty v-if="commonFiles.length === 0" description="暂无公共文件" :imageSize="60" />
      <div v-else class="fileList">
        <div v-for="file in commonFiles" :key="file.id" class="fileRow">
          <div class="fileInfo">
            <span class="fileName">{{ file.filename }}</span>
            <span class="fileMeta">{{ formatBytes(file.sizeBytes) }} · {{ formatTime(file.createdAt) }}</span>
          </div>
          <div class="fileActions">
            <el-button size="small" link type="primary" @click="downloadFile(commonWorkflowFileId, file.id)">下载</el-button>
            <el-button size="small" link type="danger" @click="deleteFile(commonWorkflowFileId, file.id)">删除</el-button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { commonWorkflowFileId, workflowApi, type ComfyWorkflowFileItem } from "./workflowApi";
import { formatBytes, formatTime, readFileAsBase64 } from "./modelLinksHelper";

const props = defineProps<{
  workflowId: string;
  files: ComfyWorkflowFileItem[];
  commonFiles: ComfyWorkflowFileItem[];
}>();

const emit = defineEmits<{
  refreshWorkflow: [];
  refreshCommonFiles: [];
}>();

const workflowInputRef = ref<HTMLInputElement>();
const commonInputRef = ref<HTMLInputElement>();
const uploadingWorkflow = ref(false);
const uploadingCommon = ref(false);

function triggerUpload(isCommon: boolean) {
  if (isCommon) commonInputRef.value?.click();
  else workflowInputRef.value?.click();
}

async function handleUpload(event: Event, isCommon: boolean) {
  const input = event.target as HTMLInputElement;
  const selected = Array.from(input.files ?? []);
  if (selected.length === 0) return;

  const targetId = isCommon ? commonWorkflowFileId : props.workflowId;
  if (!targetId) return;

  if (isCommon) uploadingCommon.value = true;
  else uploadingWorkflow.value = true;

  try {
    for (const file of selected) {
      const contentBase64 = await readFileAsBase64(file);
      await workflowApi.uploadFile({
        workflowId: targetId,
        filename: file.name,
        contentBase64,
        mimeType: file.type || undefined,
      });
    }
    ElMessage.success(`已上传 ${selected.length} 个文件`);
    if (isCommon) emit("refreshCommonFiles");
    else emit("refreshWorkflow");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "上传失败");
  } finally {
    input.value = "";
    uploadingCommon.value = false;
    uploadingWorkflow.value = false;
  }
}

function downloadFile(workflowId: string, fileId: string) {
  window.open(workflowApi.fileDownloadUrl(workflowId, fileId), "_blank", "noopener");
}

async function deleteFile(workflowId: string, fileId: string) {
  const ok = await ElMessageBox.confirm("确定要删除这个文件吗？", "删除文件", {
    confirmButtonText: "删除",
    cancelButtonText: "取消",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;

  try {
    await workflowApi.removeFile(workflowId, fileId);
    ElMessage.success("已删除文件");
    if (workflowId === commonWorkflowFileId) emit("refreshCommonFiles");
    else emit("refreshWorkflow");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除失败");
  }
}
</script>

<style lang="scss" scoped>
.filesTab {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;

  @media (max-width: 1000px) {
    grid-template-columns: minmax(0, 1fr);
  }

  .fileSection {
    padding: 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color-overlay);

    .sectionHeader {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;

      h4 {
        margin: 0 0 4px;
        font-size: 14px;
        font-weight: 600;
      }

      .sectionSub {
        margin: 0;
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }

    .fileList {
      display: flex;
      flex-direction: column;
      gap: 8px;

      .fileRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: var(--ui-radius-small);
        background: var(--el-fill-color-light);

        .fileInfo {
          display: flex;
          flex-direction: column;
          min-width: 0;

          .fileName {
            font-size: 13px;
            font-weight: 500;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .fileMeta {
            font-size: 11px;
            color: var(--el-text-color-secondary);
          }
        }

        .fileActions {
          display: flex;
          flex-shrink: 0;
          gap: 8px;
        }
      }
    }
  }
}
</style>
