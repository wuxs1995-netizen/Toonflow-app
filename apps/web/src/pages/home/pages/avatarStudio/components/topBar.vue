<template>
  <header class="studioTopbar">
    <div class="studioBrand">
      <div class="brandMark">
        <icon-stack-2 :size="15" />
      </div>
      <span>人物工作台</span>
    </div>

    <div class="workspaceBar">
      <div class="workspaceSelectWrap">
        <input
          v-model="pathInput"
          class="workspaceInput mono"
          placeholder="粘贴资源文件夹绝对路径，按回车加载"
          :title="currentRoot"
          spellcheck="false"
          @keydown.enter.prevent="handleEnter"
        />
      </div>
      <button
        type="button"
        class="studioBtn btnSm"
        :disabled="scanning"
        title="通过系统窗口选择文件夹"
        @click="handleBrowse"
      >
        <icon-folder-open :size="14" />
        浏览
      </button>
      <button
        type="button"
        class="studioBtn btnSm"
        :disabled="scanning"
        :title="isDirtyPath ? '加载输入的目录' : '重新扫描当前目录'"
        @click="handleLoadOrRefresh"
      >
        <icon-refresh :size="14" :class="{ spin: scanning }" />
        {{ isDirtyPath ? "加载" : "刷新" }}
      </button>
      <button
        v-if="bootstrap && currentRoot !== bootstrap.dataDir"
        type="button"
        class="studioBtn btnSm btnGhost"
        :disabled="scanning"
        title="返回默认数据目录"
        @click="loadWorkspace(bootstrap.dataDir, false)"
      >
        <icon-home :size="14" />
      </button>
    </div>

    <div class="topbarRight">
      <button
        v-if="awaitingBatch"
        type="button"
        class="reviewAlertBtn"
        @click="openReview(awaitingBatch.id)"
      >
        <icon-eye :size="14" />
        {{ awaitingLabel }}
      </button>

      <button
        type="button"
        class="statusPill"
        :title="`ComfyUI: ${comfyStatus?.server || bootstrap?.server || ''}`"
        @click="setTab('settings')"
      >
        <span class="statusDot" :class="comfyDotClass" />
        <span class="num">{{ comfyLabel }}</span>
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import axios from "axios";
import { computed, ref, watch } from "vue";
import { IconEye, IconFolderOpen, IconHome, IconRefresh, IconStack2 } from "@tabler/icons-vue";
import { actualPlatform } from "@/lib/platform";
import { useStudio } from "../useStudio";

const {
  bootstrap,
  currentRoot,
  scanning,
  loadWorkspace,
  refreshWorkspace,
  comfyStatus,
  liveProgress,
  batches,
  openReview,
  setTab,
} = useStudio();

const pathInput = ref(currentRoot.value);

watch(currentRoot, value => {
  pathInput.value = value;
});

const awaitingBatch = computed(() =>
  batches.value.find(b => b.state === "awaiting_review" || b.state === "first_failed"),
);
const activeBatch = computed(() =>
  batches.value.find(b => b.state === "running" || b.state === "pausing"),
);
const isDirtyPath = computed(() => pathInput.value.trim() !== currentRoot.value);

const awaitingLabel = computed(() => {
  const b = awaitingBatch.value;
  if (!b) return "";
  if (b.mode === "h3") return b.state === "first_failed" ? "首条失败 · 处理" : "视频待审核";
  return b.state === "first_failed" ? "首张失败 · 处理" : "待审核首图";
});

const comfyDotClass = computed(() => {
  if (!comfyStatus.value?.connected) return "offline";
  return activeBatch.value || comfyStatus.value.currentPromptId ? "busy" : "online";
});

const comfyLabel = computed(() => {
  if (!comfyStatus.value?.connected) return "ComfyUI 离线";
  if (liveProgress.value.maxSteps > 0) return `执行中 ${liveProgress.value.step}/${liveProgress.value.maxSteps}`;
  if (comfyStatus.value.queueRemaining > 0) return `ComfyUI 队列 ${comfyStatus.value.queueRemaining}`;
  return "ComfyUI 在线";
});

function handleEnter(event: KeyboardEvent) {
  if (event.isComposing) return;
  void loadWorkspace(pathInput.value, false);
}

function handleLoadOrRefresh() {
  if (isDirtyPath.value) void loadWorkspace(pathInput.value, false);
  else void refreshWorkspace();
}

async function handleBrowse() {
  if (actualPlatform.isLocalDesktop) {
    try {
      const { data } = await axios.post<{ data: { directory: string | null } }>(
        "/api/desktop/selectDirectory",
        null,
        { headers: { "x-toonflow-desktop": "1" } },
      );
      if (data.data.directory) await loadWorkspace(data.data.directory, false);
      return;
    } catch {
      // 桌面弹窗不可用时回退到后端文件夹选择器
    }
  }
  await loadWorkspace(pathInput.value, true);
}
</script>
