<template>
  <div v-if="open" class="modalBackdrop" role="dialog" aria-modal="true" aria-label="从人物库选择参考图" @click="emit('close')">
    <div class="modalBox pickerModal" @click.stop>
      <div class="modalHead">
        <div class="pickerTitleWrap">
          <icon-photo :size="16" />
          <span>从人物库选择参考图</span>
          <span class="mutedText num">{{ filteredItems.length }} 张可选</span>
        </div>
        <button type="button" class="studioBtn btnSm btnIcon btnGhost" aria-label="关闭" @click="emit('close')">
          <icon-x :size="16" />
        </button>
      </div>

      <div class="pickerFilterBar">
        <div class="pickerSearch">
          <icon-search :size="13" class="searchIcon" />
          <input v-model="keyword" class="studioInput searchInput" placeholder="搜索目录名或文件名…" />
        </div>
        <select v-model="folderFilter" class="studioSelect folderSelect">
          <option value="">全部目录 ({{ folders.length }})</option>
          <option v-for="entry in folders" :key="entry.folder" :value="entry.folder">
            {{ entry.folder === "." ? "工作区根目录" : entry.folder }} ({{ entry.files.length }})
          </option>
        </select>
        <button
          type="button"
          class="studioBtn btnSm"
          :class="{ btnPrimary: primaryOnly }"
          title="每个目录只展示首张代表图（优先 1.png / 头像.png）"
          @click="primaryOnly = !primaryOnly"
        >
          仅看每目录首图
        </button>
      </div>

      <div class="modalBody pickerBody">
        <div v-if="!scan || !scan.folders.length" class="emptyState">
          <strong>当前工作区暂无可选图片</strong>
          <span class="mutedText">请先在顶部加载人物资源目录，或直接使用「本地上传」添加参考图。</span>
        </div>

        <div v-else-if="!filteredItems.length" class="emptyState">
          <strong>没有匹配的图片</strong>
          <span class="mutedText">请更换关键词或切换目录筛选。</span>
        </div>

        <div v-else class="pickerGrid">
          <button
            v-for="item in filteredItems"
            :key="`${item.folder}/${item.filename}`"
            type="button"
            class="pickerCard"
            @click="selectItem(item)"
          >
            <div class="pickerThumb">
              <cachedImage
                :src="item.url"
                :cacheKey="`${currentRoot}:${item.folder}:${item.filename}:${item.version}`"
                :alt="`${item.folder}/${item.filename}`"
              />
            </div>
            <div class="pickerMeta">
              <strong class="pickerFolder" :title="item.folder">
                {{ item.folder === "." ? "根目录" : item.folder }}
              </strong>
              <span class="mutedText mono pickerFile" :title="item.filename">{{ item.filename }}</span>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconPhoto, IconSearch, IconX } from "@tabler/icons-vue";
import { mediaFileUrl, mediaResourceUrl } from "../api";
import { useStudio } from "../useStudio";
import cachedImage from "./cachedImage.vue";

export interface PickedWorkspaceImage {
  folder: string;
  filename: string;
  url: string;
}

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  close: [];
  select: [image: PickedWorkspaceImage];
}>();

const { scan, currentRoot } = useStudio();
const keyword = ref("");
const folderFilter = ref("");
const primaryOnly = ref(true);

watch(() => props.open, isOpen => {
  if (isOpen) {
    keyword.value = "";
    if (folderFilter.value && !scan.value?.folders.some(f => f.folder === folderFilter.value)) {
      folderFilter.value = "";
    }
  }
});

const folders = computed(() => scan.value?.folders ?? []);

const allItems = computed(() => {
  if (!scan.value) return [];
  const out: { folder: string; filename: string; url: string; version: string; isPrimary: boolean }[] = [];
  scan.value.folders.forEach((entry, folderIdx) => {
    const preferredIdx = entry.files.findIndex(name => name.toLowerCase() === "1.png");
    const avatarIdx = preferredIdx >= 0 ? preferredIdx : entry.files.findIndex(name => name.toLowerCase() === "头像.png");
    const primaryIdx = avatarIdx >= 0 ? avatarIdx : 0;
    entry.files.forEach((filename, fileIdx) => {
      const st = entry.meta?.[filename];
      const version = st ? `${st.mtimeMs}-${st.size}` : "";
      out.push({
        folder: entry.folder,
        filename,
        url: mediaResourceUrl(scan.value!.id, folderIdx, fileIdx, version),
        version,
        isPrimary: fileIdx === primaryIdx,
      });
    });
  });
  return out;
});

const filteredItems = computed(() => {
  const q = keyword.value.trim().replaceAll("\\", "/").toLowerCase();
  const folder = folderFilter.value;
  return allItems.value.filter(item => {
    if (folder && item.folder !== folder) return false;
    if (primaryOnly.value && !folder && !q && !item.isPrimary) return false;
    if (q) {
      const full = `${item.folder}/${item.filename}`.toLowerCase();
      if (!full.includes(q)) return false;
    }
    return true;
  });
});

function selectItem(item: { folder: string; filename: string; url: string; version: string }) {
  emit("select", {
    folder: item.folder,
    filename: item.filename,
    url: currentRoot.value
      ? mediaFileUrl(currentRoot.value, item.folder, item.filename, item.version)
      : item.url,
  });
  emit("close");
}
</script>

<style lang="scss" scoped>
.pickerModal {
  width: min(880px, 94vw);
  max-height: 84vh;

  .pickerTitleWrap {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .pickerFilterBar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--studioBorder);
    background: var(--studioBgElevated);

    .pickerSearch {
      position: relative;
      flex: 1;
      min-width: 180px;

      .searchIcon {
        position: absolute;
        left: 9px;
        top: 8px;
        color: var(--studioTextMuted);
      }

      .searchInput {
        padding-left: 28px;
        height: 30px;
      }
    }

    .folderSelect {
      width: 220px;
      height: 30px;
    }
  }

  .pickerBody {
    overflow-y: auto;
    min-height: 260px;

    .pickerGrid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
      gap: 10px;

      .pickerCard {
        display: flex;
        flex-direction: column;
        padding: 0;
        border: 1px solid var(--studioBorder);
        border-radius: 9px;
        background: var(--studioBgSurface);
        overflow: hidden;
        cursor: pointer;
        text-align: left;
        transition: border-color 0.15s ease, transform 0.15s ease;

        &:hover {
          border-color: var(--studioAccent);
          transform: translateY(-1px);
        }

        .pickerThumb {
          aspect-ratio: 1;
          width: 100%;
          background: var(--studioBgImage);
          overflow: hidden;

          :deep(img) {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }
        }

        .pickerMeta {
          padding: 6px 8px;
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;

          .pickerFolder,
          .pickerFile {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 12px;
          }

          .pickerFile {
            font-size: 11px;
          }
        }
      }
    }
  }
}
</style>
