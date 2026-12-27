<template>
  <div v-if="folderEntry && scan" class="slideoverBackdrop" @click="closeCharacter">
    <div class="slideoverPanel" @click.stop>
      <div class="modalHead">
        <div class="drawerTitleRow">
          <icon-folder-open :size="17" class="accentIcon" />
          <span>人物档案 · {{ displayFolder }}</span>
          <span class="studioTag num">{{ folderEntry.entry.files.length }} 张资产</span>
        </div>
        <div class="drawerActionRow">
          <button
            type="button"
            class="studioBtn btnSm btnPrimary"
            @click="sendToQwen"
          >
            <icon-player-play :size="12" />
            仅对此人物发起 Qwen
          </button>
          <button type="button" class="studioBtn btnSm btnIcon btnGhost" @click="closeCharacter">
            <icon-x :size="16" />
          </button>
        </div>
      </div>

      <div class="toolbarSub">
        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="isBusy || selectedFiles.length === folderEntry.entry.files.length"
          @click="selected = new Set(folderEntry.entry.files)"
        >
          全选当前
        </button>
        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="isBusy || !selectedFiles.length"
          @click="selected = new Set()"
        >
          清空
        </button>
        <button
          type="button"
          class="studioBtn btnSm btnDanger"
          :disabled="isBusy || !selectedFiles.length"
          @click="handleTrash(selectedFiles)"
        >
          <icon-trash :size="13" />
          {{ deleting ? "删除中…" : `删除所选 (${selectedFiles.length})` }}
        </button>
      </div>

      <div class="gridScroll">
        <div class="assetGrid">
          <article
            v-for="(filename, idx) in folderEntry.entry.files"
            :key="filename"
            class="assetCard"
            :class="{ selected: selected.has(filename) }"
          >
            <div class="thumbWrap" @click="openSheetLightbox(idx)">
              <cachedImage
                :src="fileUrl(filename, idx)"
                :cacheKey="`${currentRoot}:${folderEntry.entry.folder}:${filename}:${fileVersion(filename)}`"
                :alt="`${displayFolder}/${filename}`"
              />
              <div class="thumbOverlayTl">
                <button
                  type="button"
                  class="selectBox"
                  :aria-label="`选择 ${filename}`"
                  :aria-pressed="selected.has(filename)"
                  :disabled="isBusy"
                  @click.stop="toggleFile(filename)"
                >
                  <icon-check :size="14" />
                </button>
              </div>
            </div>
            <div class="cardFoot fileCardFoot">
              <div class="fileHeadRow">
                <strong class="mono fileTitle" :title="filename">{{ filename }}</strong>
                <span v-if="folderEntry.entry.meta?.[filename]" class="mutedText num fileMeta">
                  {{ formatBytes(folderEntry.entry.meta[filename].size) }}
                </span>
              </div>
              <span v-if="folderEntry.entry.meta?.[filename]" class="mutedText num fileTime">
                {{ formatTime(folderEntry.entry.meta[filename].mtimeMs) }}
              </span>
              <div class="fileActionsRow">
                <button
                  type="button"
                  class="studioBtn btnSm promoteBtn"
                  :disabled="isBusy"
                  title="修改提示词重新生成此图片"
                  @click="handleRegenerate(filename, idx)"
                >
                  <icon-wand :size="11" />
                  改词重绘
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnIcon"
                  :disabled="isBusy"
                  title="设为正式图（如设为 头像.png，旧图自动进回收站）"
                  aria-label="设为正式图"
                  @click="handlePromoteVariant(filename)"
                >
                  <icon-arrows-exchange :size="12" />
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnIcon"
                  :disabled="isBusy"
                  title="重命名"
                  @click="handleRename(filename)"
                >
                  <icon-edit :size="12" />
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnIcon btnDanger"
                  :disabled="isBusy"
                  title="移入回收站"
                  @click="handleTrash([filename])"
                >
                  <icon-trash :size="12" />
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconArrowsExchange,
  IconCheck,
  IconEdit,
  IconFolderOpen,
  IconPlayerPlay,
  IconTrash,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { mediaResourceUrl, studioApi } from "../api";
import { formatBytes, formatTime } from "../naming";
import type { LightboxItem } from "../types";
import { useStudio } from "../useStudio";
import { useTrashFiles } from "../useTrashFiles";
import cachedImage from "./cachedImage.vue";

const {
  scan,
  currentRoot,
  characterFolder,
  closeCharacter,
  openLightbox,
  openRegenerateImage,
  refreshWorkspace,
  selectFolderForQwen,
  pushToast,
} = useStudio();

const busyFile = ref<string | null>(null);
const selected = ref<Set<string>>(new Set());
const { deleting, trashFiles } = useTrashFiles(selected, "filename");
const isBusy = computed(() => deleting.value || busyFile.value !== null);

const folderEntry = computed(() => {
  if (!scan.value || !characterFolder.value) return null;
  const idx = scan.value.folders.findIndex(f => f.folder === characterFolder.value);
  if (idx < 0) return null;
  return { entry: scan.value.folders[idx]!, folderIdx: idx };
});

watch(
  [scan, folderEntry],
  () => {
    if (scan.value && !folderEntry.value) {
      closeCharacter();
      return;
    }
    if (folderEntry.value) {
      selected.value = new Set(folderEntry.value.entry.files.filter(name => selected.value.has(name)));
    }
  },
);

const selectedFiles = computed(() =>
  folderEntry.value ? folderEntry.value.entry.files.filter(name => selected.value.has(name)) : [],
);

const displayFolder = computed(() =>
  folderEntry.value?.entry.folder === "." ? "根目录" : (folderEntry.value?.entry.folder ?? ""),
);

function fileVersion(filename: string): string {
  const st = folderEntry.value?.entry.meta?.[filename];
  return st ? `${st.mtimeMs}-${st.size}` : "";
}

function fileUrl(filename: string, idx: number): string {
  if (!scan.value || !folderEntry.value) return "";
  return mediaResourceUrl(scan.value.id, folderEntry.value.folderIdx, idx, fileVersion(filename));
}

function sendToQwen() {
  if (!folderEntry.value) return;
  selectFolderForQwen(folderEntry.value.entry.folder);
  closeCharacter();
}

function handleRegenerate(filename: string, idx: number) {
  if (!scan.value || !folderEntry.value) return;
  openRegenerateImage({
    root: scan.value.root,
    folder: folderEntry.value.entry.folder,
    filename,
    url: fileUrl(filename, idx),
  });
}

function openSheetLightbox(fileIdx: number) {
  if (!scan.value || !folderEntry.value) return;
  const { entry, folderIdx } = folderEntry.value;
  const refFileIdx = entry.files.findIndex(f => f.toLowerCase() === "1.png");
  const refUrl = refFileIdx >= 0 ? fileUrl(entry.files[refFileIdx]!, refFileIdx) : undefined;
  const items: LightboxItem[] = entry.files.map((filename, idx) => ({
    id: `${entry.folder}/${filename}`,
    root: scan.value!.root,
    folder: entry.folder,
    filename,
    url: mediaResourceUrl(scan.value!.id, folderIdx, idx, fileVersion(filename)),
    compareUrl: refUrl && filename.toLowerCase() !== "1.png" ? refUrl : undefined,
    compareLabel: refFileIdx >= 0 ? entry.files[refFileIdx] : undefined,
    label: `${displayFolder.value} / ${filename}`,
    canDelete: true,
    canPromoteVariant: true,
    canRegenerate: true,
  }));
  openLightbox(items, fileIdx);
}

function toggleFile(filename: string) {
  const next = new Set(selected.value);
  if (next.has(filename)) next.delete(filename);
  else next.add(filename);
  selected.value = next;
}

function handleTrash(filenames: string[]) {
  if (!folderEntry.value) return;
  const folder = folderEntry.value.entry.folder;
  void trashFiles(filenames.map(filename => ({ folder, filename })));
}

async function handleRename(filename: string) {
  if (!folderEntry.value) return;
  const res = await ElMessageBox.prompt("输入新文件名：", "重命名文件", {
    inputValue: filename,
    confirmButtonText: "确定",
    cancelButtonText: "取消",
  }).catch(() => null);
  const next = res?.value?.trim();
  if (!next || next === filename) return;
  busyFile.value = filename;
  try {
    await studioApi.fileOp({
      root: currentRoot.value,
      op: "rename",
      folder: folderEntry.value.entry.folder,
      filename,
      newName: next,
    });
    await refreshWorkspace();
    pushToast({ kind: "success", text: `已重命名为 ${next}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    busyFile.value = null;
  }
}

async function handlePromoteVariant(filename: string) {
  if (!folderEntry.value) return;
  const suggested = filename.replace(/_\d+(?=\.[a-z]+$)/i, "");
  const res = await ElMessageBox.prompt(
    `将「${filename}」设为正式文件名（若目标已存在，旧文件会自动移入回收站）：`,
    "设为正式图",
    {
      inputValue: suggested !== filename ? suggested : "头像.png",
      confirmButtonText: "确定",
      cancelButtonText: "取消",
    },
  ).catch(() => null);
  const target = res?.value?.trim();
  if (!target) return;
  busyFile.value = filename;
  try {
    await studioApi.fileOp({
      root: currentRoot.value,
      op: "promote-variant",
      folder: folderEntry.value.entry.folder,
      filename,
      targetFilename: target,
    });
    await refreshWorkspace();
    pushToast({ kind: "success", text: `已将 ${filename} 设为 ${target}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    busyFile.value = null;
  }
}
</script>

<style lang="scss" scoped>
.drawerTitleRow {
  display: flex;
  align-items: center;
  gap: 10px;

  .accentIcon {
    color: var(--studioAccent);
  }
}

.drawerActionRow {
  display: flex;
  align-items: center;
  gap: 8px;
}

.fileCardFoot {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;

  .fileHeadRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;

    .fileTitle {
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fileMeta {
      font-size: 11px;
    }
  }

  .fileTime {
    font-size: 10.5px;
  }

  .fileActionsRow {
    display: flex;
    gap: 4px;

    .promoteBtn {
      flex: 1;
      font-size: 11.5px;
    }
  }
}
</style>
