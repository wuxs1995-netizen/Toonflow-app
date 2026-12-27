<template>
  <a
    v-if="variant === 'download'"
    class="studioBtn btnSm btnIcon"
    :href="url"
    :download="job.outputFile"
    title="下载 MP4"
    :aria-label="`下载 ${job.outputFile}`"
  >
    <icon-download :size="14" />
  </a>
  <div v-else-if="failedUrl === url" class="emptyState" role="alert">
    <span>视频无法播放，请检查文件是否存在或浏览器是否支持该编码。</span>
    <button type="button" class="studioBtn btnSm" @click="failedUrl = ''">重试播放</button>
  </div>
  <video
    v-else
    :key="url"
    :src="url"
    :aria-label="job.outputFile"
    controls
    playsinline
    :autoplay="autoPlay"
    preload="metadata"
    class="videoPlayerElement"
    @error="failedUrl = url"
  />
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconDownload } from "@tabler/icons-vue";
import { mediaFileUrl } from "../api";
import type { BatchJob } from "../types";

export type VideoPlayable = Pick<BatchJob, "folder" | "outputFile" | "createdAt"> & {
  finishedAt?: number | null;
  durationMs?: number | null;
};

const props = withDefaults(defineProps<{
  root: string;
  job: VideoPlayable;
  variant?: "player" | "download";
  autoPlay?: boolean;
}>(), {
  variant: "player",
  autoPlay: false,
});

const failedUrl = ref("");
const url = computed(() =>
  mediaFileUrl(props.root, props.job.folder!, props.job.outputFile, String(props.job.finishedAt ?? props.job.createdAt)),
);
</script>

<style lang="scss" scoped>
.videoPlayerElement {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
}
</style>
