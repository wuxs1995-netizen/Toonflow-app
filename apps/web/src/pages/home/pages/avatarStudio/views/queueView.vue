<template>
  <div class="pageScroll">
    <div
      v-if="video"
      class="modalBackdrop"
      role="dialog"
      aria-modal="true"
      aria-label="视频预览"
      @click="video = null"
    >
      <div class="modalBox modalXl" @click.stop>
        <div class="modalHead">
          <span class="mono videoModalTitle">{{ video.job.folder }}/{{ video.job.outputFile }}</span>
          <div class="videoModalActions">
            <videoResult variant="download" :root="video.root" :job="video.job" />
            <button
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="关闭视频预览"
              aria-label="关闭视频预览"
              @click="video = null"
            >
              <icon-x :size="16" />
            </button>
          </div>
        </div>
        <div class="modalBody videoModalBody">
          <videoResult :root="video.root" :job="video.job" :autoPlay="true" />
        </div>
      </div>
    </div>

    <div class="pageHeader">
      <div>
        <h2 class="pageTitle">持久化任务队列与运行历史</h2>
        <span class="mutedText">
          支持多批次连续排队、服务重启自动恢复暂停、单项/批量失败重试与真实 ComfyUI GPU 中断。
        </span>
      </div>
      <button type="button" class="studioBtn btnSm" @click="refreshBatches">刷新列表</button>
    </div>

    <div v-if="!batches.length" class="emptyState">
      <strong>队列空闲，暂无任务记录</strong>
      <span class="mutedText">在「人物库」「文生图工坊」或「候选收件箱」提交任务后，将在此实时显示执行队列。</span>
    </div>

    <template v-else>
      <div v-if="activeBatches.length > 0" class="batchSection">
        <strong class="sectionTitle">进行中与排队中 ({{ activeBatches.length }})</strong>
        <div
          v-for="batch in activeBatches"
          :key="batch.id"
          class="batchCard"
          :class="batchCardClass(batch)"
        >
          <div class="batchHead">
            <div class="batchHeadInfo" @click="toggleExpand(batch.id)">
              <icon-chevron-down v-if="expanded.has(batch.id)" :size="16" />
              <icon-chevron-right v-else :size="16" />
              <span class="studioTag" :class="batchStateMeta(batch).cls">{{ batchStatusLabel(batch) }}</span>
              <strong class="batchTitleText">{{ batch.title }}</strong>
              <span class="mutedText num">
                {{ countSaved(batch) }}/{{ batch.items.length }} 保存{{ countFailed(batch) > 0 ? ` · ${countFailed(batch)} 失败` : "" }}
              </span>
              <span class="mutedText mono wsTag" :title="batch.workspaceRoot">
                {{ batch.workspaceRoot.split(/[\\/]/).at(-1) }}
              </span>
              <span class="mutedText num timeTag">{{ formatTime(batch.createdAt) }}</span>
            </div>

            <div class="batchHeadActions">
              <template v-if="batch.state === 'queued'">
                <button
                  type="button"
                  class="studioBtn btnSm btnIcon"
                  :disabled="queuedIndex(batch.id) <= 0"
                  title="上移队列顺序"
                  @click="moveQueued(batch.id, -1)"
                >
                  <icon-arrow-up :size="13" />
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnIcon"
                  :disabled="queuedIndex(batch.id) >= queuedIds.length - 1"
                  title="下移队列顺序"
                  @click="moveQueued(batch.id, 1)"
                >
                  <icon-arrow-down :size="13" />
                </button>
              </template>

              <button
                v-if="isReviewBatch(batch)"
                type="button"
                class="studioBtn btnSm btnWarn"
                @click="openReview(batch.id)"
              >
                <icon-eye :size="13" />
                {{ batch.mode === "h3" ? "审核视频" : "打开首图审核台" }}
              </button>

              <button v-if="batch.state === 'running'" type="button" class="studioBtn btnSm" @click="act(batch.id, 'pause')">
                <icon-player-pause :size="13" />
                暂停
              </button>

              <button
                v-if="batch.state === 'paused'"
                type="button"
                class="studioBtn btnSm btnPrimary"
                @click="act(batch.id, 'resume')"
              >
                <icon-player-play :size="13" />
                恢复执行
              </button>

              <button
                v-if="countFailed(batch) > 0 && !isActiveBatch(batch)"
                type="button"
                class="studioBtn btnSm btnWarn"
                @click="act(batch.id, 'retry-failed')"
              >
                <icon-rotate :size="13" />
                重试全部失败 ({{ countFailed(batch) }})
              </button>

              <button
                type="button"
                class="studioBtn btnSm btnDanger"
                @click="act(batch.id, 'cancel', undefined, '确定中断并取消此批次？已提交任务也会尝试在 ComfyUI 中停止。')"
              >
                <icon-player-stop :size="12" />
                中断取消
              </button>
            </div>
          </div>

          <div class="progressWrap">
            <div class="progressTrack">
              <div class="progressFill" :class="{ warn: isReviewBatch(batch) }" :style="{ width: `${batchPercent(batch)}%` }" />
            </div>
          </div>

          <div v-if="expanded.has(batch.id)" class="tableWrap">
            <div v-if="batch.config.extraReferences?.length" class="mutedText sharedRefLine">
              图 1：{{ batch.items[0]?.referenceFile || "1.png" }}
              <template v-for="(name, i) in batch.config.extraReferences" :key="i"> · 图 {{ i + 2 }}（共用）：{{ name }}</template>
            </div>
            <table class="jobTable">
              <thead>
                <tr>
                  <th class="colSeq">#</th>
                  <th>输出路径</th>
                  <th>{{ batch.mode === "h3" ? "尺寸 / 时长 / 种子" : "尺寸 / 种子" }}</th>
                  <th>状态</th>
                  <th>耗时</th>
                  <th>说明 / 错误</th>
                  <th class="colOps">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(job, idx) in batch.items" :key="job.id">
                  <td class="num mutedText">{{ idx + 1 }}</td>
                  <td>
                    <div class="jobPathCell">
                      <button
                        v-if="canPreviewJob(job) && batch.mode === 'h3'"
                        type="button"
                        class="studioBtn btnSm btnIcon"
                        title="播放视频"
                        :aria-label="`播放 ${jobRelPath(job)}`"
                        @click="video = { root: batch.workspaceRoot, job }"
                      >
                        <icon-player-play :size="13" />
                      </button>
                      <button
                        v-if="canPreviewJob(job) && batch.mode !== 'h3'"
                        type="button"
                        class="studioBtn btnSm btnGhost previewBtn"
                        @click="openJobLightbox(batch, job)"
                      >
                        <icon-eye :size="13" />
                      </button>
                      <span class="mono">{{ jobRelPath(job) }}</span>
                    </div>
                  </td>
                  <td class="num mono mutedText">
                    {{ job.width }}×{{ job.height }}{{ batch.mode === "h3" && typeof job.params.seconds === "number" ? ` · ${job.params.seconds} 秒` : "" }}{{ job.seed !== null ? ` · seed ${job.seed}` : "" }}
                  </td>
                  <td>
                    <span class="studioTag" :class="jobStatusMeta(job.status).cls">{{ jobStatusMeta(job.status).label }}</span>
                  </td>
                  <td class="num mutedText">{{ formatDuration(job.durationMs) }}</td>
                  <td class="promptCol">
                    <span v-if="job.error" class="errorText">{{ job.error }}</span>
                    <template v-else>
                      <span v-if="job.aiReview" class="aiReviewNote" :title="job.aiReview.error || job.aiReview.reason">
                        {{ aiReviewQueueNote(job) }}
                      </span>
                      <span class="mutedText jobPromptText" :title="job.prompt">{{ job.prompt }}</span>
                    </template>
                  </td>
                  <td>
                    <div class="jobOps">
                      <videoResult v-if="canPreviewJob(job) && batch.mode === 'h3'" variant="download" :root="batch.workspaceRoot" :job="job" />
                      <button
                        v-if="job.status === 'saved' && getReviewCandidates(job.aiReview).length > 1"
                        type="button"
                        class="studioBtn btnSm"
                        title="查看并按需挑选 AI 质检过程产生的图像（可选）"
                        @click="openReviewPicker(batch.id, job.id)"
                      >
                        <icon-photo :size="12" />
                        挑选 ({{ getReviewCandidates(job.aiReview).length }})
                      </button>
                      <button
                        v-if="job.status === 'pending'"
                        type="button"
                        class="studioBtn btnSm btnGhost"
                        @click="act(batch.id, 'remove-job', { jobId: job.id })"
                      >
                        移除
                      </button>
                      <button
                        v-if="job.status === 'failed' || job.status === 'cancelled'"
                        type="button"
                        class="studioBtn btnSm"
                        @click="act(batch.id, 'retry-job', { jobId: job.id })"
                      >
                        <icon-rotate :size="12" />
                        重试
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div v-if="historyBatches.length > 0" class="batchSection">
        <strong class="sectionTitle">历史记录 ({{ historyBatches.length }})</strong>
        <div v-for="batch in historyBatches" :key="batch.id" class="batchCard">
          <div class="batchHead">
            <div class="batchHeadInfo" @click="toggleExpand(batch.id)">
              <icon-chevron-down v-if="expanded.has(batch.id)" :size="16" />
              <icon-chevron-right v-else :size="16" />
              <span class="studioTag" :class="batchStateMeta(batch).cls">{{ batchStatusLabel(batch) }}</span>
              <strong class="batchTitleText">{{ batch.title }}</strong>
              <span class="mutedText num">
                {{ countSaved(batch) }}/{{ batch.items.length }} 保存{{ countFailed(batch) > 0 ? ` · ${countFailed(batch)} 失败` : "" }}
              </span>
              <span class="mutedText mono wsTag" :title="batch.workspaceRoot">
                {{ batch.workspaceRoot.split(/[\\/]/).at(-1) }}
              </span>
              <span class="mutedText num timeTag">{{ formatTime(batch.createdAt) }}</span>
            </div>

            <div class="batchHeadActions">
              <button
                v-if="countFailed(batch) > 0"
                type="button"
                class="studioBtn btnSm btnWarn"
                @click="act(batch.id, 'retry-failed')"
              >
                <icon-rotate :size="13" />
                重试全部失败 ({{ countFailed(batch) }})
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                title="复制该批次配置并重新加入队列"
                @click="act(batch.id, 'clone')"
              >
                <icon-copy :size="13" />
                克隆重跑
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                title="删除记录"
                @click="act(batch.id, 'delete', undefined, batch.config.extraReferences?.length ? '删除该批次记录及其共用参考图副本？原文件和生成结果不受影响。' : '删除该历史批次记录？（磁盘文件不受影响）')"
              >
                <icon-trash :size="13" />
              </button>
            </div>
          </div>

          <div class="progressWrap">
            <div class="progressTrack">
              <div class="progressFill" :style="{ width: `${batchPercent(batch)}%` }" />
            </div>
          </div>

          <div v-if="expanded.has(batch.id)" class="tableWrap">
            <div v-if="batch.config.extraReferences?.length" class="mutedText sharedRefLine">
              图 1：{{ batch.items[0]?.referenceFile || "1.png" }}
              <template v-for="(name, i) in batch.config.extraReferences" :key="i"> · 图 {{ i + 2 }}（共用）：{{ name }}</template>
            </div>
            <table class="jobTable">
              <thead>
                <tr>
                  <th class="colSeq">#</th>
                  <th>输出路径</th>
                  <th>{{ batch.mode === "h3" ? "尺寸 / 时长 / 种子" : "尺寸 / 种子" }}</th>
                  <th>状态</th>
                  <th>耗时</th>
                  <th>说明 / 错误</th>
                  <th class="colOps">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(job, idx) in batch.items" :key="job.id">
                  <td class="num mutedText">{{ idx + 1 }}</td>
                  <td>
                    <div class="jobPathCell">
                      <button
                        v-if="canPreviewJob(job) && batch.mode === 'h3'"
                        type="button"
                        class="studioBtn btnSm btnIcon"
                        title="播放视频"
                        :aria-label="`播放 ${jobRelPath(job)}`"
                        @click="video = { root: batch.workspaceRoot, job }"
                      >
                        <icon-player-play :size="13" />
                      </button>
                      <button
                        v-if="canPreviewJob(job) && batch.mode !== 'h3'"
                        type="button"
                        class="studioBtn btnSm btnGhost previewBtn"
                        @click="openJobLightbox(batch, job)"
                      >
                        <icon-eye :size="13" />
                      </button>
                      <span class="mono">{{ jobRelPath(job) }}</span>
                    </div>
                  </td>
                  <td class="num mono mutedText">
                    {{ job.width }}×{{ job.height }}{{ batch.mode === "h3" && typeof job.params.seconds === "number" ? ` · ${job.params.seconds} 秒` : "" }}{{ job.seed !== null ? ` · seed ${job.seed}` : "" }}
                  </td>
                  <td>
                    <span class="studioTag" :class="jobStatusMeta(job.status).cls">{{ jobStatusMeta(job.status).label }}</span>
                  </td>
                  <td class="num mutedText">{{ formatDuration(job.durationMs) }}</td>
                  <td class="promptCol">
                    <span v-if="job.error" class="errorText">{{ job.error }}</span>
                    <template v-else>
                      <span v-if="job.aiReview" class="aiReviewNote" :title="job.aiReview.error || job.aiReview.reason">
                        {{ aiReviewQueueNote(job) }}
                      </span>
                      <span class="mutedText jobPromptText" :title="job.prompt">{{ job.prompt }}</span>
                    </template>
                  </td>
                  <td>
                    <div class="jobOps">
                      <videoResult v-if="canPreviewJob(job) && batch.mode === 'h3'" variant="download" :root="batch.workspaceRoot" :job="job" />
                      <button
                        v-if="job.status === 'saved' && getReviewCandidates(job.aiReview).length > 1"
                        type="button"
                        class="studioBtn btnSm"
                        title="查看并按需挑选 AI 质检过程产生的图像（可选）"
                        @click="openReviewPicker(batch.id, job.id)"
                      >
                        <icon-photo :size="12" />
                        挑选 ({{ getReviewCandidates(job.aiReview).length }})
                      </button>
                      <button
                        v-if="job.status === 'failed' || job.status === 'cancelled'"
                        type="button"
                        class="studioBtn btnSm"
                        @click="act(batch.id, 'retry-job', { jobId: job.id })"
                      >
                        <icon-rotate :size="12" />
                        重试
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconEye,
  IconPhoto,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconRotate,
  IconTrash,
  IconX,
} from "@tabler/icons-vue";
import { mediaBatchAssetUrl, mediaFileUrl, studioApi } from "../api";
import { getReviewCandidates, getSelectedReviewAttempt } from "../components/pipeline/pipelineHelpers";
import videoResult from "../components/videoResult.vue";
import { formatDuration, formatTime } from "../naming";
import type { BatchJob, BatchRecord } from "../types";
import { useStudio } from "../useStudio";

const stateMap: Record<string, { label: string; cls: string }> = {
  running: { label: "运行中", cls: "accent" },
  pausing: { label: "等待暂停", cls: "warn" },
  paused: { label: "已暂停", cls: "warn" },
  queued: { label: "排队中", cls: "info" },
  awaiting_review: { label: "待审核首图", cls: "warn" },
  first_failed: { label: "首张失败", cls: "danger" },
  completed: { label: "已完成", cls: "accent" },
  completed_with_errors: { label: "完成(含失败)", cls: "warn" },
  cancelled: { label: "已取消", cls: "" },
};

const jobStatusMap: Record<string, { label: string; cls: string }> = {
  pending: { label: "等待中", cls: "" },
  running: { label: "准备中", cls: "info" },
  uploading: { label: "上传参考图", cls: "info" },
  queued_comfy: { label: "ComfyUI 计算中", cls: "info" },
  downloading: { label: "下载校验", cls: "info" },
  reviewing: { label: "AI 质检中", cls: "info" },
  saved: { label: "已保存", cls: "accent" },
  failed: { label: "失败", cls: "danger" },
  skipped: { label: "已跳过", cls: "" },
  cancelled: { label: "已取消", cls: "" },
};

const { batches, controlBatch, refreshBatches, openReview, openReviewPicker, reviewBatchId, openLightbox, pushToast } = useStudio();
const expanded = ref<Set<string>>(new Set(batches.value.slice(0, 2).map(b => b.id)));
const video = ref<{ root: string; job: BatchJob } | null>(null);

watch(reviewBatchId, id => {
  if (id) video.value = null;
});

function onKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape" && video.value) video.value = null;
}

onMounted(() => window.addEventListener("keydown", onKeyDown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));

const activeBatches = computed(() =>
  batches.value.filter(b =>
    ["running", "pausing", "awaiting_review", "first_failed", "paused", "queued"].includes(b.state),
  ),
);
const historyBatches = computed(() => batches.value.filter(b => !activeBatches.value.includes(b)));
const queuedIds = computed(() => batches.value.filter(b => b.state === "queued").map(b => b.id));

function queuedIndex(id: string): number {
  return queuedIds.value.indexOf(id);
}

function isActiveBatch(batch: BatchRecord): boolean {
  return ["running", "pausing"].includes(batch.state);
}

function isReviewBatch(batch: BatchRecord): boolean {
  return ["awaiting_review", "first_failed"].includes(batch.state);
}

function batchCardClass(batch: BatchRecord) {
  return {
    activeBatch: isActiveBatch(batch),
    reviewBatch: isReviewBatch(batch),
  };
}

function batchStateMeta(batch: BatchRecord) {
  return stateMap[batch.state] || { label: batch.state, cls: "" };
}

function batchStatusLabel(batch: BatchRecord): string {
  if (batch.mode === "h3" && isReviewBatch(batch)) {
    return batch.state === "first_failed" ? "首条失败" : "视频待审核";
  }
  return batchStateMeta(batch).label;
}

function jobStatusMeta(status: string) {
  return jobStatusMap[status] || { label: status, cls: "" };
}

function aiReviewQueueNote(job: BatchJob): string {
  const r = job.aiReview;
  if (!r) return "";
  if (r.status === "reviewing") return `AI 质检第 ${r.attempts} 轮中…`;
  if (r.status === "retrying") return `AI 调词重绘中 (${r.retries}/${r.maxRetries})：${r.summary || r.reason}`;
  const pickedPrefix = r.manualPicked && getSelectedReviewAttempt(r)
    ? `已手动选用第 ${getSelectedReviewAttempt(r)} 轮 · `
    : "";
  if (r.status === "passed") return `${pickedPrefix}${r.retries > 0 ? `AI 重绘 ${r.retries} 次通过：${r.reason}` : `AI 质检通过：${r.reason}`}`;
  if (r.status === "exhausted") return `${pickedPrefix}AI 重绘 ${r.retries} 次未达标：${r.reason}`;
  return `${pickedPrefix}AI 质检异常：${r.error || "已保留原图"}`;
}

function countSaved(batch: BatchRecord): number {
  return batch.items.filter(i => i.status === "saved").length;
}

function countFailed(batch: BatchRecord): number {
  return batch.items.filter(i => i.status === "failed").length;
}

function batchPercent(batch: BatchRecord): number {
  const total = batch.items.length;
  return total ? Math.round(((countSaved(batch) + countFailed(batch)) / total) * 100) : 0;
}

function canPreviewJob(job: BatchJob): boolean {
  return job.status === "saved" && Boolean(job.folder);
}

function jobRelPath(job: BatchJob): string {
  return job.folder ? `${job.folder}/${job.outputFile}` : `待分配/${job.outputFile}`;
}

function toggleExpand(id: string) {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
}

async function act(batchId: string, action: string, extra?: Record<string, unknown>, confirmMsg?: string) {
  if (confirmMsg) {
    const ok = await ElMessageBox.confirm(confirmMsg, "操作确认", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
    if (!ok) return;
  }
  try {
    await controlBatch(batchId, action, extra);
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function moveQueued(batchId: string, dir: -1 | 1) {
  const idx = queuedIds.value.indexOf(batchId);
  const target = idx + dir;
  if (idx < 0 || target < 0 || target >= queuedIds.value.length) return;
  const next = [...queuedIds.value];
  [next[idx], next[target]] = [next[target]!, next[idx]!];
  try {
    await studioApi.reorderBatches(next);
    await refreshBatches();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function openJobLightbox(batch: BatchRecord, job: BatchJob) {
  if (!job.folder) return;
  const firstRef = job.references?.[0];
  const compareUrl = firstRef
    ? (firstRef.kind === "workspace"
      ? mediaFileUrl(batch.workspaceRoot, firstRef.folder, firstRef.filename)
      : mediaBatchAssetUrl(batch.id, firstRef.assetId))
    : (job.referenceFile ? mediaFileUrl(batch.workspaceRoot, job.folder, job.referenceFile) : undefined);
  const compareLabel = firstRef
    ? (firstRef.kind === "workspace"
      ? (firstRef.folder === "." ? firstRef.filename : `${firstRef.folder}/${firstRef.filename}`)
      : firstRef.filename)
    : (job.referenceFile || undefined);
  openLightbox(
    [{
      id: job.id,
      root: batch.workspaceRoot,
      folder: job.folder,
      filename: job.outputFile,
      url: mediaFileUrl(batch.workspaceRoot, job.folder, job.outputFile, job.finishedAt ? String(job.finishedAt) : undefined),
      compareUrl,
      compareLabel,
      label: jobRelPath(job),
      canDelete: true,
    }],
    0,
  );
}
</script>

<style lang="scss" scoped>
.videoModalTitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.videoModalActions {
  display: flex;
  gap: 6px;
}

.videoModalBody {
  padding: 0;
  background: #0f0f10;
  display: flex;
}

.batchSection {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .sectionTitle {
    font-size: 13px;
    color: var(--studioTextSecondary);
  }
}

.batchHeadInfo {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  min-width: 0;
  flex: 1;

  .batchTitleText {
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .wsTag, .timeTag {
    font-size: 11.5px;
  }
}

.batchHeadActions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.progressWrap {
  padding: 0 16px 10px;
}

.tableWrap {
  overflow-x: auto;

  .sharedRefLine {
    padding: 0 16px 10px;
    overflow-wrap: anywhere;
  }

  .colSeq {
    width: 46px;
  }

  .colOps {
    width: 140px;
  }

  .jobPathCell {
    display: flex;
    align-items: center;
    gap: 8px;

    .previewBtn {
      padding: 0 6px;
      height: 24px;
    }
  }

  .promptCol {
    max-width: 320px;

    .aiReviewNote {
      display: block;
      font-size: 11.5px;
      color: var(--studioTextSecondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .jobPromptText {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .jobOps {
    display: flex;
    gap: 4px;
  }
}
</style>
