<template>
  <div class="splitView" :class="{ drawerClosed: !drawerOpen }">
    <div class="canvasPane">
      <div class="toolbar">
        <div class="segmented">
          <button type="button" :class="{ active: filter === 'all' }" @click="filter = 'all'">
            全部 ({{ inbox?.items.length ?? 0 }})
          </button>
          <button type="button" :class="{ active: filter === 'unpromoted' }" @click="filter = 'unpromoted'">
            未建档 ({{ unpromotedCount }})
          </button>
          <button type="button" :class="{ active: filter === 'promoted' }" @click="filter = 'promoted'">
            已建档 ({{ promotedCount }})
          </button>
          <button type="button" :class="{ active: filter === 'starred' }" @click="filter = 'starred'">
            ★ 3星以上 ({{ starredCount }})
          </button>
        </div>

        <div class="toolbarRight">
          <button type="button" class="studioBtn btnSm" :disabled="loadingInbox" @click="refreshInbox">
            <icon-refresh :size="13" :class="{ spin: loadingInbox }" />
            刷新收件箱
          </button>
          <button
            type="button"
            class="studioBtn btnSm"
            :title="drawerOpen ? '折叠精修面板' : '展开建档与精修面板'"
            @click="drawerOpen = !drawerOpen"
          >
            <icon-layout-sidebar-right-collapse v-if="drawerOpen" :size="14" />
            <icon-layout-sidebar-right-expand v-else :size="14" />
            {{ drawerOpen ? "" : "建档与精修" }}
          </button>
        </div>
      </div>

      <div class="toolbarSub">
        <div class="inboxSearchBox">
          <icon-search :size="13" class="searchIcon" />
          <input v-model="search" class="studioInput searchInput" placeholder="搜索文件名或提示词内容…" />
        </div>

        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="!items.length || deleting"
          @click="selected = new Set(items.map(i => i.filename))"
        >
          全选当前
        </button>
        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="!selected.size || deleting"
          @click="selected = new Set()"
        >
          清空
        </button>
        <button
          type="button"
          class="studioBtn btnSm btnPrimary"
          :disabled="!validSelectedCount || promoting || deleting"
          title="直接复制选中候选图到新编号目录的 1.png，不执行 Qwen"
          @click="handlePromoteOnly"
        >
          <icon-folder-plus :size="13" />
          {{ promoting ? "建档中…" : `仅建档入库 (${validSelectedCount})` }}
        </button>
        <button
          type="button"
          class="studioBtn btnSm btnDanger"
          :disabled="!validSelectedCount || promoting || submittingRefine || deleting"
          @click="trashSelected"
        >
          <icon-trash :size="13" />
          {{ deleting ? "删除中…" : `移入回收站 (${validSelectedCount})` }}
        </button>

        <div class="subRight">
          <span class="mutedText num">
            下个编号目录：<strong class="mono">{{ inbox?.next || "1" }}</strong>
          </span>
          <select v-model="density" class="studioSelect densitySelect">
            <option value="small">小图</option>
            <option value="medium">中图</option>
            <option value="large">大图</option>
          </select>
        </div>
      </div>

      <div v-if="!items.length" class="emptyState">
        <strong>{{ inbox?.items.length ? "当前筛选条件下没有候选图" : "收件箱为空" }}</strong>
        <span class="mutedText">
          当前工作区的 <code class="mono">{{ textFolder }}</code> 文件夹下的全部 Krea2 历史出图都会永久保留在此处供挑选与建档。
        </span>
        <button v-if="!inbox?.items.length" type="button" class="studioBtn btnPrimary" @click="setTab('create')">
          前往 Krea2 文生图工坊
        </button>
      </div>

      <div v-else class="gridScroll">
        <div class="assetGrid" :class="density === 'small' ? 'sizeSmall' : density === 'large' ? 'sizeLarge' : ''">
          <article
            v-for="(item, idx) in items"
            :key="item.filename"
            class="assetCard"
            :class="{ selected: selected.has(item.filename) }"
          >
            <div class="thumbWrap" @click="openInboxLightbox(idx)">
              <cachedImage
                :src="itemUrl(item)"
                :cacheKey="`${currentRoot}:${textFolder}:${item.filename}:${itemVersion(item)}`"
                :alt="item.filename"
              />
              <div class="thumbOverlayTl">
                <button
                  type="button"
                  class="selectBox"
                  :aria-label="`选择 ${item.filename}`"
                  :aria-pressed="selected.has(item.filename)"
                  :disabled="deleting"
                  @click.stop="toggleItem(item.filename)"
                >
                  <icon-check :size="14" />
                </button>
              </div>
              <div v-if="item.promotedFolder" class="thumbOverlayTr">
                <span class="studioTag accent">已建档 #{{ item.promotedFolder }}</span>
              </div>
              <div v-if="item.width && item.height" class="thumbOverlayBl">
                <span class="compareTag sizeBadge">{{ item.width }}×{{ item.height }}</span>
              </div>
            </div>

            <div class="cardFoot inboxFoot">
              <div class="inboxFootTop">
                <span class="mono inboxFilename" :title="item.filename">{{ item.filename }}</span>
                <div class="stars" @click.stop>
                  <button
                    v-for="n in 5"
                    :key="n"
                    type="button"
                    class="starBtn"
                    :class="{ lit: item.rating >= n }"
                    :title="`标星 ${n}`"
                    @click="handleRate(item.filename, item.rating === n ? 0 : n)"
                  >
                    <icon-star-filled v-if="item.rating >= n" :size="12" />
                    <icon-star v-else :size="12" />
                  </button>
                </div>
              </div>
              <div v-if="item.prompt" class="mutedText inboxPrompt" :title="item.prompt">
                {{ item.prompt }}
              </div>
              <div v-else class="mutedText num inboxTime">
                {{ formatTime(item.createdAt) }}
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>

    <aside v-if="drawerOpen" class="rightDrawer">
      <div class="drawerHeader">
        <span>建档并 Qwen 精修</span>
        <span class="studioTag accent num">已选 {{ validSelectedCount }}</span>
      </div>
      <referencePanel
        mode="refine"
        :selectedCount="deleting ? 0 : validSelectedCount"
        :sampleFolder="inbox?.next || '1'"
        referenceLabel="新建编号目录/1.png"
        :submitting="submittingRefine"
        @submit="handleRefineSubmit"
      >
        <template #extraHeader>
          <p class="mutedText refineHint">
            每张选中候选图将从 <strong class="mono">{{ inbox?.next || "1" }}</strong> 号起按顺序新建目录，原图保存为
            <code class="mono">1.png</code>，随后执行 Qwen 精修。如果只需建档暂不精修，可点左侧「仅建档入库」。
          </p>
        </template>
      </referencePanel>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  IconCheck,
  IconFolderPlus,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconRefresh,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconTrash,
} from "@tabler/icons-vue";
import { mediaFileUrl, studioApi } from "../api";
import cachedImage from "../components/cachedImage.vue";
import referencePanel, { type ReferenceSubmitPayload } from "../components/referencePanel.vue";
import { formatTime, textFolder } from "../naming";
import type { InboxItem, LightboxItem } from "../types";
import { useStudio } from "../useStudio";
import { useTrashFiles } from "../useTrashFiles";

type InboxFilter = "all" | "unpromoted" | "promoted" | "starred";

const {
  currentRoot,
  inbox,
  loadingInbox,
  refreshInbox,
  refreshWorkspace,
  enqueueBatch,
  openLightbox,
  pushToast,
  setTab,
} = useStudio();

const filter = ref<InboxFilter>("all");
const search = ref("");
const density = ref<"small" | "medium" | "large">("medium");
const selected = ref<Set<string>>(new Set());
const { deleting, trashFiles } = useTrashFiles(selected, "filename");
const drawerOpen = ref(true);
const promoting = ref(false);
const submittingRefine = ref(false);

const unpromotedCount = computed(() => inbox.value?.items.filter(i => !i.promotedFolder).length ?? 0);
const promotedCount = computed(() => inbox.value?.items.filter(i => Boolean(i.promotedFolder)).length ?? 0);
const starredCount = computed(() => inbox.value?.items.filter(i => i.rating >= 3).length ?? 0);

const items = computed(() => {
  const raw = inbox.value?.root === currentRoot.value ? inbox.value.items : [];
  const q = search.value.trim().toLowerCase();
  return raw.filter(item => {
    if (filter.value === "unpromoted" && item.promotedFolder) return false;
    if (filter.value === "promoted" && !item.promotedFolder) return false;
    if (filter.value === "starred" && item.rating < 3) return false;
    if (q) {
      const hitName = item.filename.toLowerCase().includes(q);
      const hitPrompt = (item.prompt || "").toLowerCase().includes(q);
      if (!hitName && !hitPrompt) return false;
    }
    return true;
  });
});

const selectedItems = computed(() => items.value.filter(i => selected.value.has(i.filename)));
const validSelectedCount = computed(() => selectedItems.value.length);

function itemVersion(item: InboxItem): string {
  return `${item.mtimeMs}-${item.size}`;
}

function itemUrl(item: InboxItem): string {
  return mediaFileUrl(currentRoot.value, textFolder, item.filename, itemVersion(item));
}

function toggleItem(filename: string) {
  const next = new Set(selected.value);
  if (next.has(filename)) next.delete(filename);
  else next.add(filename);
  selected.value = next;
}

function trashSelected() {
  void trashFiles(selectedItems.value.map(({ filename }) => ({ folder: textFolder, filename })));
}

async function handleRate(filename: string, rating: number) {
  try {
    await studioApi.rateImage(currentRoot.value, textFolder, filename, rating);
    await refreshInbox();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handlePromoteOnly() {
  const list = selectedItems.value.map(i => i.filename);
  if (!list.length) return;
  promoting.value = true;
  try {
    const res = await studioApi.promoteInbox(currentRoot.value, list);
    selected.value = new Set();
    await Promise.all([refreshInbox(), refreshWorkspace()]);
    const folders = res.promoted.map(p => p.folder).join("、");
    pushToast({
      kind: "success",
      text: `已建档 ${res.promoted.length} 张至编号目录：${folders}（原图已保存为 1.png）`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    promoting.value = false;
  }
}

async function handleRefineSubmit(payload: ReferenceSubmitPayload) {
  const filenames = selectedItems.value.map(i => i.filename);
  if (!filenames.length) return;
  submittingRefine.value = true;
  try {
    await enqueueBatch({
      mode: "refine",
      root: currentRoot.value,
      filenames,
      ...payload,
    });
    selected.value = new Set();
    pushToast({ kind: "success", text: `已将 ${filenames.length} 张候选图建档精修任务加入队列` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingRefine.value = false;
  }
}

function openInboxLightbox(index: number) {
  const lbItems: LightboxItem[] = items.value.map(item => ({
    id: item.filename,
    root: currentRoot.value,
    folder: textFolder,
    filename: item.filename,
    url: itemUrl(item),
    label: `${textFolder} / ${item.filename}`,
    rating: item.rating,
    promotedFolder: item.promotedFolder,
    selectable: true,
    canRate: true,
    canDelete: true,
  }));
  openLightbox(lbItems, index, {
    isSelected: item => selected.value.has(item.filename),
    onToggleSelect: item => toggleItem(item.filename),
  });
}
</script>

<style lang="scss" scoped>
.toolbarRight {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.inboxSearchBox {
  position: relative;
  width: 230px;

  .searchIcon {
    position: absolute;
    left: 9px;
    top: 8px;
    color: var(--studioTextMuted);
  }

  .searchInput {
    padding-left: 28px;
    height: 28px;
  }
}

.subRight {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;

  .densitySelect {
    width: 78px;
    height: 28px;
  }
}

.sizeBadge {
  position: static;
}

.inboxFoot {
  flex-direction: column;
  align-items: stretch;
  gap: 5px;

  .inboxFootTop {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;

    .inboxFilename {
      font-size: 11.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .inboxPrompt {
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .inboxTime {
    font-size: 11px;
  }
}

.refineHint {
  margin: 0;
}
</style>
