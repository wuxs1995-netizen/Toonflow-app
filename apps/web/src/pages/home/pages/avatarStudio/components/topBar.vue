<template>
  <header class="studioTopbar">
    <h2 class="studioTitle">制片工坊</h2>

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
      <el-dropdown
        v-if="workspaces.length > 0"
        trigger="click"
        placement="bottom-start"
        :showArrow="false"
        @command="handleSelectRecent"
      >
        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="scanning"
          title="切换最近打开的工作区"
        >
          <icon-history :size="14" />
          最近
        </button>
        <template #dropdown>
          <el-dropdown-menu class="recentWorkspaceMenu">
            <el-dropdown-item
              v-for="ws in workspaces.slice(0, 8)"
              :key="ws.rootPath"
              :command="ws.rootPath"
              :class="{ currentWorkspace: ws.rootPath === currentRoot }"
            >
              <span class="recentWorkspaceRow" :title="ws.rootPath">
                <icon-folder :size="14" aria-hidden="true" />
                <span class="recentWorkspaceName">{{ ws.name }}</span>
                <icon-check v-if="ws.rootPath === currentRoot" class="currentMark" :size="14" aria-hidden="true" />
              </span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <button
        type="button"
        class="studioBtn btnSm"
        :disabled="scanning || !!directoryPicker?.selecting"
        title="选择工作目录"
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
        @click="loadWorkspace(bootstrap.dataDir)"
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
    <workspacePicker ref="directoryPicker" hideTrigger />
  </header>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconCheck, IconEye, IconFolder, IconFolderOpen, IconHistory, IconHome, IconRefresh } from "@tabler/icons-vue";
import workspacePicker from "@/pages/home/workspacePicker.vue";
import { useStudio } from "../useStudio";

const {
  bootstrap,
  currentRoot,
  workspaces,
  scanning,
  loadWorkspace,
  refreshWorkspace,
  comfyStatus,
  liveProgress,
  batches,
  openReview,
  setTab,
} = useStudio();

const directoryPicker = ref<InstanceType<typeof workspacePicker>>();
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
  void loadWorkspace(pathInput.value);
}

function handleLoadOrRefresh() {
  if (isDirtyPath.value) void loadWorkspace(pathInput.value);
  else void refreshWorkspace();
}

function handleSelectRecent(rootPath: string) {
  if (!rootPath || scanning.value) return;
  void loadWorkspace(rootPath);
}

async function handleBrowse() {
  const picked = await directoryPicker.value?.chooseDirectory();
  if (picked) await loadWorkspace(picked);
}
</script>

<style lang="scss">
.recentWorkspaceMenu {
  max-width: 320px;

  .el-dropdown-menu__item.currentWorkspace {
    color: var(--el-color-primary);
    font-weight: 500;
  }

  .recentWorkspaceRow {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 160px;

    > svg {
      flex-shrink: 0;
    }

    .recentWorkspaceName {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .currentMark {
      margin-inline-start: auto;
      color: var(--el-color-primary);
    }
  }
}
</style>
