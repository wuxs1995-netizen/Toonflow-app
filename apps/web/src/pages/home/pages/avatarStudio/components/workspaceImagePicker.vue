<template>
  <div v-if="open" class="modalBackdrop" role="dialog" aria-modal="true" aria-label="选择参考图片" @click="emit('close')">
    <div class="modalBox pickerModal" @click.stop>
      <div class="modalHead">
        <div class="pickerTitleWrap">
          <icon-photo :size="16" />
          <div class="segmented sourceTabs" role="tablist" aria-label="图片来源">
            <button
              type="button"
              role="tab"
              :aria-selected="sourceMode === 'workspace'"
              :class="{ active: sourceMode === 'workspace' }"
              @click="sourceMode = 'workspace'"
            >
              工坊人物库 ({{ allItems.length }})
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="sourceMode === 'assets'"
              :class="{ active: sourceMode === 'assets' }"
              @click="switchToGlobalAssets"
            >
              Toonflow 素材库 ({{ globalAssets.length }})
            </button>
          </div>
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
        <template v-if="sourceMode === 'workspace'">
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
        </template>
        <template v-else>
          <select v-model="assetFolderFilter" class="studioSelect folderSelect">
            <option value="">全部素材目录 ({{ globalAssetFolders.length }})</option>
            <option v-for="dir in globalAssetFolders" :key="dir" :value="dir">
              {{ dir === "." ? "素材库根目录" : dir }}
            </option>
          </select>
          <button
            type="button"
            class="studioBtn btnSm"
            :disabled="loadingAssets"
            @click="loadGlobalAssets"
          >
            <icon-refresh :size="13" :class="{ spin: loadingAssets }" />
            刷新
          </button>
        </template>
      </div>

      <div class="modalBody pickerBody">
        <template v-if="sourceMode === 'workspace'">
          <div v-if="!scan || !scan.folders.length" class="emptyState">
            <strong>当前工作区暂无可选图片</strong>
            <span class="mutedText">请先在顶部加载人物资源目录，或切换至「Toonflow 素材库」/「本地上传」添加参考图。</span>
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
        </template>

        <template v-else>
          <div v-if="loadingAssets && !globalAssets.length" class="emptyState">
            <strong>正在加载 Toonflow 素材库…</strong>
          </div>

          <div v-else-if="assetError" class="emptyState">
            <strong>加载素材库失败</strong>
            <span class="mutedText">{{ assetError }}</span>
            <button type="button" class="studioBtn btnSm" @click="loadGlobalAssets">重试</button>
          </div>

          <div v-else-if="!globalAssets.length" class="emptyState">
            <strong>Toonflow 全局素材库暂无可选图片</strong>
            <span class="mutedText">可在左侧「素材库」上传图片，或将工坊出图一键存入素材库后在此复用。</span>
          </div>

          <div v-else-if="!filteredGlobalAssets.length" class="emptyState">
            <strong>没有匹配的素材图片</strong>
            <span class="mutedText">请更换关键词或切换目录筛选。</span>
          </div>

          <div v-else class="pickerGrid">
            <button
              v-for="asset in filteredGlobalAssets"
              :key="asset.path"
              type="button"
              class="pickerCard"
              :disabled="pickingAssetPath !== null"
              @click="selectGlobalAsset(asset)"
            >
              <div class="pickerThumb">
                <cachedImage
                  :src="asset.url"
                  :cacheKey="`globalAsset:${asset.path}`"
                  :alt="asset.path"
                />
              </div>
              <div class="pickerMeta">
                <strong class="pickerFolder" :title="asset.folder">
                  {{ asset.folder === "." ? "素材库根目录" : asset.folder }}
                </strong>
                <span class="mutedText mono pickerFile" :title="asset.name">
                  {{ pickingAssetPath === asset.path ? "载入中…" : asset.name }}
                </span>
              </div>
            </button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconPhoto, IconRefresh, IconSearch, IconX } from "@tabler/icons-vue";
import http from "@/lib/http";
import { mediaFileUrl, mediaResourceUrl } from "../api";
import { useStudio } from "../useStudio";
import cachedImage from "./cachedImage.vue";

export interface PickedWorkspaceImage {
  folder: string;
  filename: string;
  url: string;
}

interface AssetTreeEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: AssetTreeEntry[];
}

interface GlobalAssetImage {
  path: string;
  folder: string;
  name: string;
  url: string;
}

const imageExtRe = /\.(png|jpe?g|webp)$/i;

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  close: [];
  select: [image: PickedWorkspaceImage];
  selectFile: [file: File];
}>();

const { scan, currentRoot, pushToast } = useStudio();
const sourceMode = ref<"workspace" | "assets">("workspace");
const keyword = ref("");
const folderFilter = ref("");
const assetFolderFilter = ref("");
const primaryOnly = ref(true);

const globalAssets = ref<GlobalAssetImage[]>([]);
const loadingAssets = ref(false);
const assetError = ref("");
const pickingAssetPath = ref<string | null>(null);

function flattenImageAssets(entries: AssetTreeEntry[], out: GlobalAssetImage[] = []): GlobalAssetImage[] {
  for (const entry of entries) {
    if (entry.type === "directory" && entry.children) {
      flattenImageAssets(entry.children, out);
    } else if (entry.type === "file" && imageExtRe.test(entry.name)) {
      const slash = entry.path.lastIndexOf("/");
      const folder = slash >= 0 ? entry.path.slice(0, slash) : ".";
      out.push({
        path: entry.path,
        folder,
        name: entry.name,
        url: `/api/assets/read?path=${encodeURIComponent(entry.path)}`,
      });
    }
  }
  return out;
}

async function loadGlobalAssets() {
  loadingAssets.value = true;
  assetError.value = "";
  try {
    const data = await http<{ entries: AssetTreeEntry[] }>({ method: "GET", url: "/api/assets/list" });
    globalAssets.value = flattenImageAssets(data.entries ?? []);
  } catch (error) {
    assetError.value = error instanceof Error ? error.message : String(error);
  } finally {
    loadingAssets.value = false;
  }
}

function switchToGlobalAssets() {
  sourceMode.value = "assets";
  if (!globalAssets.value.length && !loadingAssets.value) {
    void loadGlobalAssets();
  }
}

watch(() => props.open, isOpen => {
  if (isOpen) {
    keyword.value = "";
    if (folderFilter.value && !scan.value?.folders.some(f => f.folder === folderFilter.value)) {
      folderFilter.value = "";
    }
    if (sourceMode.value === "assets") {
      void loadGlobalAssets();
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

const globalAssetFolders = computed(() => {
  const set = new Set<string>();
  for (const item of globalAssets.value) set.add(item.folder);
  return [...set].sort((a, b) => a.localeCompare(b, "zh", { numeric: true }));
});

const filteredGlobalAssets = computed(() => {
  const q = keyword.value.trim().replaceAll("\\", "/").toLowerCase();
  const folder = assetFolderFilter.value;
  return globalAssets.value.filter(item => {
    if (folder && item.folder !== folder) return false;
    if (q && !item.path.toLowerCase().includes(q)) return false;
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

function guessImageMime(filename: string, headerType: string | null): string {
  if (headerType && /^image\/(png|jpeg|webp)$/i.test(headerType)) return headerType;
  if (/\.png$/i.test(filename)) return "image/png";
  if (/\.webp$/i.test(filename)) return "image/webp";
  return "image/jpeg";
}

async function selectGlobalAsset(asset: GlobalAssetImage) {
  if (pickingAssetPath.value) return;
  pickingAssetPath.value = asset.path;
  try {
    const response = await fetch(asset.url);
    if (!response.ok) throw new Error(`读取素材失败（HTTP ${response.status}）`);
    const blob = await response.blob();
    const mime = guessImageMime(asset.name, response.headers.get("content-type"));
    const file = new File([blob], asset.name, { type: mime });
    emit("selectFile", file);
    emit("close");
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    pickingAssetPath.value = null;
  }
}
</script>

<style lang="scss" scoped>
.pickerModal {
  width: min(880px, 94vw);
  max-height: 84vh;

  .pickerTitleWrap {
    display: flex;
    align-items: center;
    gap: 10px;

    .sourceTabs {
      margin: 0;
    }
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
        border-radius: var(--studioRadius);
        background: var(--studioBgSurface);
        overflow: hidden;
        cursor: pointer;
        text-align: left;
        transition: border-color 0.15s ease, transform 0.15s ease;

        &:hover:not(:disabled) {
          border-color: var(--studioAccent);
          transform: translateY(-1px);
        }

        &:disabled {
          opacity: 0.6;
          cursor: wait;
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
