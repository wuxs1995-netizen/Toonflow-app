<template>
  <span v-if="variant === 'download'" class="videoDownloadActions">
    <button
      v-if="job.folder"
      type="button"
      class="studioBtn btnSm btnIcon"
      :disabled="savingAsset"
      title="保存到 Toonflow 全局素材库"
      :aria-label="`保存 ${job.outputFile} 到素材库`"
      @click="handleSaveToAssets"
    >
      <icon-folder-plus :size="14" />
    </button>
    <a
      class="studioBtn btnSm btnIcon"
      :href="url"
      :download="job.outputFile"
      title="下载 MP4"
      :aria-label="`下载 ${job.outputFile}`"
    >
      <icon-download :size="14" />
    </a>
  </span>
  <div v-else class="videoPlayerWrap">
    <videoPlayer
      :key="url"
      class="studioVideoPlayer"
      :src="url"
      :label="job.outputFile"
      :autoplay="autoPlay"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconDownload, IconFolderPlus } from "@tabler/icons-vue";
import videoPlayer from "@/components/videoPlayer.vue";
import { mediaFileUrl, studioApi } from "../api";
import type { BatchJob } from "../types";
import { useStudio } from "../useStudio";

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

const { pushToast } = useStudio();
const savingAsset = ref(false);
const url = computed(() => {
  const version = props.job.finishedAt || props.job.createdAt;
  return mediaFileUrl(props.root, props.job.folder!, props.job.outputFile, version ? String(version) : undefined);
});

async function handleSaveToAssets() {
  if (!props.job.folder || savingAsset.value) return;
  savingAsset.value = true;
  try {
    const { assetPath } = await studioApi.saveToAssets({
      root: props.root,
      folder: props.job.folder,
      filename: props.job.outputFile,
    });
    pushToast({ kind: "success", text: `已保存到素材库：${assetPath}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAsset.value = false;
  }
}
</script>

<style lang="scss" scoped>
.videoDownloadActions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.videoPlayerWrap {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 220px;

  .studioVideoPlayer {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
  }
}
</style>
