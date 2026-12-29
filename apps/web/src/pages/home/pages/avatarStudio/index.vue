<template>
  <section class="avatarStudioRoot" aria-label="制片工坊">
    <div v-if="studio.loading.value" class="emptyState fullHeightState">
      <strong>正在加载制片工坊…</strong>
    </div>

    <div v-else-if="studio.bootError.value" class="emptyState fullHeightState">
      <strong class="bootErrorTitle">无法连接到制片工坊服务</strong>
      <span class="mutedText">{{ studio.bootError.value }}</span>
      <button type="button" class="studioBtn btnPrimary" @click="studio.init()">
        重新加载
      </button>
    </div>

    <template v-else>
      <topBar />
      <main class="mainStage">
        <libraryView v-show="studio.tab.value === 'library'" />
        <createView v-show="studio.tab.value === 'create'" />
        <storyboardView v-show="studio.tab.value === 'storyboard'" />
        <imagePromptView v-show="studio.tab.value === 'imagePrompt'" />
        <inboxView v-if="studio.tab.value === 'inbox'" :key="studio.currentRoot.value" />
        <recipesView v-if="studio.tab.value === 'recipes'" />
        <queueView v-if="studio.tab.value === 'queue'" />
        <settingsView v-if="studio.tab.value === 'settings'" />
      </main>
      <statusFooter />

      <characterDrawer v-if="studio.characterFolder.value" :key="`${studio.currentRoot.value}:${studio.characterFolder.value}`" />
      <reviewModal />
      <aiReviewPickerModal />
      <lightbox />
      <regenerateImageModal />

      <div v-if="studio.toasts.value.length > 0" class="toastStack" role="status" aria-live="polite">
        <div v-for="toast in studio.toasts.value" :key="toast.id" class="toastItem" :class="toast.kind">
          <span class="toastText">{{ toast.text }}</span>
          <button
            v-if="toast.undo"
            type="button"
            class="studioBtn btnSm btnPrimary"
            :disabled="undoBusyId === toast.id"
            @click="runUndo(toast)"
          >
            <icon-arrow-back-up :size="12" />
            {{ toast.undo.label }}
          </button>
          <button
            type="button"
            class="studioBtn btnSm btnIcon btnGhost"
            @click="studio.dismissToast(toast.id)"
          >
            <icon-x :size="13" />
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch, watchEffect } from "vue";
import { IconArrowBackUp, IconX } from "@tabler/icons-vue";
import aiReviewPickerModal from "./components/aiReviewPickerModal.vue";
import characterDrawer from "./components/characterDrawer.vue";
import lightbox from "./components/lightbox.vue";
import regenerateImageModal from "./components/regenerateImageModal.vue";
import reviewModal from "./components/reviewModal.vue";
import statusFooter from "./components/statusFooter.vue";
import topBar from "./components/topBar.vue";
import type { AvatarStudioNavBadge } from "./navItems";
import type { NavTab, ToastMessage } from "./types";
import { createStudioContext, provideStudioContext } from "./useStudio";
import createView from "./views/createView.vue";
import imagePromptView from "./views/imagePromptView.vue";
import inboxView from "./views/inboxView.vue";
import libraryView from "./views/libraryView.vue";
import queueView from "./views/queueView.vue";
import recipesView from "./views/recipesView.vue";
import settingsView from "./views/settingsView.vue";
import storyboardView from "./views/storyboardView.vue";

const props = defineProps<{ active?: boolean }>();
const emit = defineEmits<{ updateBadges: [badges: Partial<Record<NavTab, AvatarStudioNavBadge>>] }>();
const tabModel = defineModel<NavTab>("tab", { default: "library" });

const studio = createStudioContext(tabModel);
provideStudioContext(studio);

const undoBusyId = ref<string | null>(null);

watchEffect(() => {
  const activeQueueCount = studio.batches.value.filter(b =>
    ["running", "pausing", "paused", "queued", "awaiting_review", "first_failed"].includes(b.state),
  ).length;
  const hasReview = studio.batches.value.some(b => b.state === "awaiting_review" || b.state === "first_failed");
  const unpromotedInbox = studio.inbox.value?.items.filter(i => !i.promotedFolder).length ?? 0;

  emit("updateBadges", {
    library: studio.scan.value?.folders.length ? { count: studio.scan.value.folders.length } : undefined,
    inbox: unpromotedInbox ? { count: unpromotedInbox } : undefined,
    recipes: studio.recipes.value.length ? { count: studio.recipes.value.length } : undefined,
    queue: activeQueueCount || hasReview ? { count: activeQueueCount || undefined, warn: hasReview } : undefined,
  });
});

watch(
  () => props.active,
  isActive => {
    if (isActive) {
      if (!studio.bootstrap.value) void studio.init();
      else studio.connectEvents();
    } else if (studio.bootstrap.value) {
      studio.disconnectEvents();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  studio.dispose();
});

async function runUndo(toast: ToastMessage) {
  if (!toast.undo) return;
  undoBusyId.value = toast.id;
  try {
    await toast.undo.action();
    studio.dismissToast(toast.id);
    studio.pushToast({ kind: "success", text: "已撤回操作" });
  } catch (error) {
    studio.pushToast({ kind: "error", text: error instanceof Error ? error.message : "撤回失败" });
  } finally {
    undoBusyId.value = null;
  }
}
</script>

<style lang="scss">
@use "./studioStyles.scss";
</style>

<style lang="scss" scoped>
.fullHeightState {
  flex: 1;
  height: 100%;

  .bootErrorTitle {
    color: var(--studioDanger);
  }
}

.toastText {
  flex: 1;
}
</style>
