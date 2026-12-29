<template>
  <aside class="studioSidenav" aria-label="人物工作台主导航">
    <button
      v-for="item in navItems"
      :key="item.id"
      type="button"
      class="navItem"
      :class="{ active: tab === item.id }"
      :title="item.label"
      @click="setTab(item.id)"
    >
      <component :is="item.icon" :size="16" />
      <span>{{ item.label }}</span>
      <span
        v-if="item.badge !== undefined"
        class="navBadge num"
        :class="{ warn: item.warn }"
      >
        {{ item.badge }}
      </span>
    </button>

    <div v-if="workspaces.length > 0" class="recentWsList">
      <div class="navSectionLabel">最近工作区</div>
      <button
        v-for="ws in workspaces.slice(0, 6)"
        :key="ws.rootPath"
        type="button"
        class="recentWsBtn"
        :class="{ current: ws.rootPath === currentRoot }"
        :title="ws.rootPath"
        @click="loadWorkspace(ws.rootPath, false)"
      >
        <icon-folder :size="13" class="folderIcon" />
        <span>{{ ws.name }}</span>
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, type Component } from "vue";
import {
  IconBookmark,
  IconFolder,
  IconInbox,
  IconListCheck,
  IconMovie,
  IconPhoto,
  IconPhotoSearch,
  IconSettings,
  IconSparkles,
} from "@tabler/icons-vue";
import type { NavTab } from "../types";
import { useStudio } from "../useStudio";

const { tab, setTab, scan, inbox, recipes, batches, workspaces, currentRoot, loadWorkspace } = useStudio();

const activeQueueCount = computed(() =>
  batches.value.filter(b =>
    ["running", "pausing", "paused", "queued", "awaiting_review", "first_failed"].includes(b.state),
  ).length,
);

const hasReview = computed(() =>
  batches.value.some(b => b.state === "awaiting_review" || b.state === "first_failed"),
);

const unpromotedInbox = computed(() =>
  inbox.value?.items.filter(i => !i.promotedFolder).length ?? 0,
);

const navItems = computed<{ id: NavTab; label: string; icon: Component; badge?: number; warn?: boolean }[]>(() => [
  { id: "library", label: "人物库", icon: IconPhoto, badge: scan.value?.folders.length || undefined },
  { id: "create", label: "文生图工坊", icon: IconSparkles },
  { id: "storyboard", label: "视频流水线", icon: IconMovie },
  { id: "imagePrompt", label: "图析提示词", icon: IconPhotoSearch },
  { id: "inbox", label: "候选收件箱", icon: IconInbox, badge: unpromotedInbox.value || undefined },
  { id: "recipes", label: "配方库", icon: IconBookmark, badge: recipes.value.length || undefined },
  { id: "queue", label: "队列与历史", icon: IconListCheck, badge: activeQueueCount.value || undefined, warn: hasReview.value },
  { id: "settings", label: "工作台设置", icon: IconSettings },
]);
</script>

<style lang="scss" scoped>
.folderIcon {
  flex-shrink: 0;
}
</style>
