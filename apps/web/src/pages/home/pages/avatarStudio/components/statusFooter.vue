<template>
  <footer v-if="active" class="statusFooter">
    <img
      v-if="liveProgress.previewDataUrl && active.state === 'running'"
      class="footerThumb"
      :src="liveProgress.previewDataUrl"
      alt="采样实时预览"
    />

    <div class="footerProgressWrap" @click="setTab('queue')">
      <div class="footerProgressTop">
        <div class="footerTitleGroup">
          <span
            class="studioTag"
            :class="active.state === 'awaiting_review' ? 'warn' : active.state === 'first_failed' ? 'danger' : 'accent'"
          >
            {{ stateLabel }}
          </span>
          <strong class="batchTitle">{{ active.title }}</strong>
          <span v-if="queuedCount > 0" class="mutedText">· 另有 {{ queuedCount }} 批排队</span>
        </div>
        <div class="mutedText num progressMeta">
          <template v-if="active.state === 'running' && liveProgress.maxSteps > 0">
            节点 #{{ liveProgress.node || "-" }} · 步数 {{ liveProgress.step }}/{{ liveProgress.maxSteps }} ·
          </template>
          {{ saved }}/{{ total }} 已保存{{ failed > 0 ? ` · ${failed} 失败` : "" }}
        </div>
      </div>
      <div class="progressTrack">
        <div
          class="progressFill"
          :class="{ warn: active.state === 'awaiting_review', danger: active.state === 'first_failed' }"
          :style="{ width: `${pct}%` }"
        />
      </div>
    </div>

    <div class="footerActions">
      <button
        v-if="active.state === 'awaiting_review' || active.state === 'first_failed'"
        type="button"
        class="studioBtn btnSm btnWarn"
        @click="openReview(active.id)"
      >
        <icon-eye :size="13" />
        {{ active.mode === "h3" ? "审核视频" : "审核首图" }}
      </button>
      <button
        v-if="active.state === 'running'"
        type="button"
        class="studioBtn btnSm"
        @click="handleAction('pause')"
      >
        <icon-player-pause :size="13" />
        暂停
      </button>
      <button
        v-if="active.state === 'paused'"
        type="button"
        class="studioBtn btnSm btnPrimary"
        @click="handleAction('resume')"
      >
        <icon-player-play :size="13" />
        继续
      </button>
      <button
        type="button"
        class="studioBtn btnSm btnDanger"
        @click="handleAction('cancel')"
      >
        <icon-player-stop :size="12" />
        中断取消
      </button>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ElMessageBox } from "element-plus";
import { IconEye, IconPlayerPause, IconPlayerPlay, IconPlayerStop } from "@tabler/icons-vue";
import { useStudio } from "../useStudio";

const { batches, liveProgress, controlBatch, openReview, setTab, pushToast } = useStudio();

const active = computed(() =>
  batches.value.find(b =>
    ["running", "pausing", "awaiting_review", "first_failed", "paused", "queued"].includes(b.state),
  ),
);

const queuedCount = computed(() => batches.value.filter(b => b.state === "queued").length);
const total = computed(() => active.value?.items.length ?? 0);
const saved = computed(() => active.value?.items.filter(i => i.status === "saved").length ?? 0);
const failed = computed(() => active.value?.items.filter(i => i.status === "failed").length ?? 0);
const pct = computed(() => (total.value ? Math.round(((saved.value + failed.value) / total.value) * 100) : 0));

const stateLabel = computed(() => {
  const b = active.value;
  if (!b) return "";
  const map: Record<string, string> = {
    running: "生成中",
    pausing: "当前完成后暂停",
    paused: "已暂停",
    queued: "排队中",
    awaiting_review: b.mode === "h3" ? "视频待审核" : "待审核首图",
    first_failed: b.mode === "h3" ? "首条失败" : "首张失败",
  };
  return map[b.state] || b.state;
});

async function handleAction(action: string) {
  const current = active.value;
  if (!current) return;
  if (action === "cancel") {
    const ok = await ElMessageBox.confirm(
      "确定中断并取消当前批次？已提交至 ComfyUI 的任务也将尝试中断。",
      "中断确认",
      { confirmButtonText: "中断取消", cancelButtonText: "返回", type: "warning" },
    ).then(() => true, () => false);
    if (!ok) return;
  }
  try {
    await controlBatch(current.id, action);
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}
</script>

<style lang="scss" scoped>
.footerTitleGroup {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;

  .batchTitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.progressMeta {
  white-space: nowrap;
}

.footerActions {
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
