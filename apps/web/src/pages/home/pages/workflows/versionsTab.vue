<template>
  <div class="versionsTab">
    <div v-if="compareResult" class="comparePanel">
      <div class="compareHeader">
        <h4>版本对比：v{{ compareResult.fromVersion }} → v{{ compareResult.toVersion }}</h4>
        <el-button size="small" text @click="compareResult = null">关闭对比</el-button>
      </div>

      <div v-if="compareResult.metadataChanges.length" class="diffBlock">
        <div class="blockTitle">元数据变更</div>
        <div v-for="item in compareResult.metadataChanges" :key="item.field" class="metaDiffRow">
          <span class="metaLabel">{{ item.label }}：</span>
          <span class="diffDel">{{ item.before || "（空）" }}</span>
          <span>→</span>
          <span class="diffAdd">{{ item.after || "（空）" }}</span>
        </div>
      </div>

      <div class="nodeDiffSummary">
        <el-tag type="success" size="small">新增节点 {{ compareResult.addedNodes.length }}</el-tag>
        <el-tag type="danger" size="small">删除节点 {{ compareResult.removedNodes.length }}</el-tag>
        <el-tag type="warning" size="small">修改节点 {{ compareResult.modifiedNodes.length }}</el-tag>
        <el-tag type="info" size="small">模型变更 +{{ compareResult.addedModelLinks.length }} / -{{ compareResult.removedModelLinks.length }}</el-tag>
      </div>

      <div v-if="compareResult.modifiedNodes.length" class="diffBlock">
        <div class="blockTitle">修改的节点</div>
        <div v-for="node in compareResult.modifiedNodes" :key="node.nodeId" class="nodeDiffItem">
          #{{ node.nodeId }} {{ node.title }}（{{ node.classType }}）
          <span v-if="node.changedInputs?.length" class="changedKeys">变更参数：{{ node.changedInputs.join(", ") }}</span>
        </div>
      </div>

      <el-collapse v-if="compareResult.apiDiffLines.length">
        <el-collapse-item :title="`查看 API Prompt 文本差异（${compareResult.apiDiffLines.length} 行${compareResult.apiDiffTruncated ? '，已截断' : ''}）`" name="diff">
          <pre class="diffPre">{{ compareResult.apiDiffLines.join("\n") }}</pre>
        </el-collapse-item>
      </el-collapse>
    </div>

    <el-empty v-if="revisions.length === 0" description="暂无版本历史" :imageSize="60" />
    <div v-else class="revisionList">
      <div v-for="rev in revisions" :key="rev.id" class="revisionRow">
        <div class="revMain">
          <div class="revTop">
            <span class="revVersion">v{{ rev.versionNumber }}</span>
            <el-tag v-if="rev.versionNumber === currentVersion" size="small" type="success">当前版本</el-tag>
            <span class="revTime">{{ formatTime(rev.createdAt) }}</span>
            <span class="revHash">{{ (rev.contentHash || rev.apiHash || "").slice(0, 10) }}</span>
          </div>
          <div class="revNote">{{ rev.changeNote || "版本快照" }}</div>
        </div>
        <div class="revActions">
          <el-button
            v-if="rev.versionNumber !== currentVersion"
            size="small"
            :loading="comparingVersion === rev.versionNumber"
            @click="compareWithCurrent(rev.versionNumber)"
          >
            与当前比较
          </el-button>
          <el-button
            v-if="rev.versionNumber !== currentVersion"
            size="small"
            type="warning"
            plain
            :loading="restoringId === rev.id"
            @click="restoreVersion(rev)"
          >
            恢复此版本
          </el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { workflowApi, type ComfyWorkflowRevision, type ComfyWorkflowRevisionCompareResult } from "./workflowApi";
import { formatTime } from "./modelLinksHelper";

const props = defineProps<{
  workflowId: string;
  currentVersion: number;
  revisions: ComfyWorkflowRevision[];
}>();

const emit = defineEmits<{
  restored: [];
}>();

const compareResult = ref<ComfyWorkflowRevisionCompareResult | null>(null);
const comparingVersion = ref<number | null>(null);
const restoringId = ref<string | null>(null);

async function compareWithCurrent(fromVersion: number) {
  comparingVersion.value = fromVersion;
  try {
    compareResult.value = await workflowApi.compareRevisions(props.workflowId, fromVersion, props.currentVersion);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "版本对比失败");
  } finally {
    comparingVersion.value = null;
  }
}

async function restoreVersion(rev: ComfyWorkflowRevision) {
  const ok = await ElMessageBox.confirm(
    `确定要恢复到 v${rev.versionNumber} 吗？系统会保留全部历史并生成一个新的恢复版本（v${props.currentVersion + 1}）。`,
    "恢复历史版本",
    { confirmButtonText: "确认恢复", cancelButtonText: "取消", type: "warning" },
  ).then(() => true, () => false);
  if (!ok) return;

  restoringId.value = rev.id;
  try {
    await workflowApi.restoreRevision(props.workflowId, rev.id);
    compareResult.value = null;
    ElMessage.success(`已恢复自 v${rev.versionNumber}`);
    emit("restored");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "恢复版本失败");
  } finally {
    restoringId.value = null;
  }
}
</script>

<style lang="scss" scoped>
.versionsTab {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .comparePanel {
    padding: 14px 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-color-primary-light-5);
    background: var(--el-bg-color-overlay);

    .compareHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;

      h4 {
        margin: 0;
        font-size: 14px;
      }
    }

    .nodeDiffSummary {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }

    .diffBlock {
      margin-bottom: 10px;
      font-size: 12px;

      .blockTitle {
        font-weight: 600;
        margin-bottom: 6px;
      }

      .metaDiffRow,
      .nodeDiffItem {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 4px;
      }

      .diffDel {
        color: var(--el-color-danger);
        text-decoration: line-through;
      }

      .diffAdd {
        color: var(--el-color-success);
      }

      .changedKeys {
        color: var(--el-text-color-secondary);
      }
    }

    .diffPre {
      max-height: 280px;
      overflow: auto;
      margin: 0;
      padding: 10px;
      border-radius: var(--ui-radius-small);
      background: var(--el-fill-color-darker);
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 11px;
      line-height: 1.45;
    }
  }

  .revisionList {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .revisionRow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--ui-radius);
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-bg-color-overlay);

      .revMain {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;

        .revTop {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;

          .revVersion {
            font-weight: 600;
            font-size: 14px;
          }

          .revTime,
          .revHash {
            font-size: 12px;
            color: var(--el-text-color-secondary);
          }

          .revHash {
            font-family: "Cascadia Code", "Consolas", monospace;
          }
        }

        .revNote {
          font-size: 12px;
          color: var(--el-text-color-regular);
        }
      }

      .revActions {
        display: flex;
        flex-shrink: 0;
        gap: 8px;
      }
    }
  }
}
</style>
