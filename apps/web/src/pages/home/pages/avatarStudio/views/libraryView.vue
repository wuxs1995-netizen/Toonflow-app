<template>
  <div class="splitView" :class="{ drawerClosed: !drawerOpen }">
    <div class="canvasPane">
      <div class="toolbar">
        <div class="segmented" role="group" aria-label="视图模式">
          <button type="button" :class="{ active: viewMode === 'grid' }" @click="viewMode = 'grid'">
            <icon-layout-grid :size="13" />
            同名矩阵
          </button>
          <button type="button" :class="{ active: viewMode === 'compare' }" @click="viewMode = 'compare'">
            <icon-columns-2 :size="13" />
            双图对照
          </button>
          <button type="button" :class="{ active: viewMode === 'matrix' }" @click="viewMode = 'matrix'">
            <icon-table :size="13" />
            覆盖矩阵
          </button>
        </div>

        <div v-if="viewMode !== 'matrix' && !missingMode" class="previewNameGroup">
          <input
            v-model="previewName"
            class="studioInput previewNameInput"
            list="avatarStudioPreviewNames"
            placeholder="同名预览文件名"
          />
          <datalist id="avatarStudioPreviewNames">
            <option
              v-for="k in sortedNames"
              :key="k"
              :value="groups.get(k)![0]!.filename"
              :label="`${groups.get(k)!.length} 张`"
            />
          </datalist>

          <button
            v-for="k in quickNames"
            :key="k"
            type="button"
            class="studioChip"
            :class="{ active: previewKey === k }"
            @click="previewName = groups.get(k)![0]!.filename"
          >
            {{ groups.get(k)![0]!.filename }} · {{ groups.get(k)!.length }}
          </button>
        </div>

        <div class="toolbarRightGroup">
          <button
            type="button"
            class="studioBtn btnSm"
            :class="{ btnWarn: missingMode }"
            title="找出已有参考图、但尚未生成指定目标文件的目录"
            @click="missingMode = !missingMode"
          >
            <icon-filter :size="13" />
            缺图补齐筛选
          </button>

          <button
            type="button"
            class="studioBtn btnSm"
            :title="drawerOpen ? '折叠右侧生成面板' : '展开右侧生成面板'"
            @click="drawerOpen = !drawerOpen"
          >
            <icon-layout-sidebar-right-collapse v-if="drawerOpen" :size="14" />
            <icon-layout-sidebar-right-expand v-else :size="14" />
            {{ drawerOpen ? "" : "生成面板" }}
          </button>
        </div>
      </div>

      <div class="toolbarSub">
        <div class="searchBox">
          <icon-search :size="13" class="searchIcon" />
          <input
            v-model="search"
            class="studioInput searchInput"
            placeholder="筛选文件夹路径…"
          />
        </div>

        <div v-if="missingMode" class="missingFilterRow">
          <span class="studioTag warn">缺图模式</span>
          <span>有</span>
          <strong class="mono">{{ effectiveRefName }}</strong>
          <span>但缺少</span>
          <input
            v-model="missingTarget"
            class="studioInput mono missingTargetInput"
            list="avatarStudioPreviewNames"
            placeholder="目标文件名"
          />
        </div>

        <div class="selectionActions">
          <button type="button" class="studioBtn btnSm" :disabled="!visibleRows.length || deleting" @click="selectAllVisible">
            全选当前
          </button>
          <button type="button" class="studioBtn btnSm" :disabled="!visibleRows.length || deleting" @click="invertVisible">
            反选
          </button>
          <button type="button" class="studioBtn btnSm" :disabled="!selected.size || deleting" @click="selected = new Set()">
            清空
          </button>
          <button
            v-if="viewMode !== 'matrix'"
            type="button"
            class="studioBtn btnSm btnDanger"
            :disabled="!previewFiles.length || scanning || deleting || submitting"
            :title="`仅移入回收站：当前筛选中已勾选的 ${missingMode ? effectiveRefName : previewName}`"
            @click="trashFiles(previewFiles)"
          >
            <icon-trash :size="13" />
            {{ deleting ? "删除中…" : `删除${missingMode ? "参考图" : "所选"} (${previewFiles.length})` }}
          </button>
          <label class="onlySelectedLabel">
            <input v-model="onlySelected" type="checkbox" class="studioCheckbox" />
            只看已选
          </label>
        </div>

        <div class="subRightMeta">
          <span class="mutedText num">
            显示 {{ viewMode === "matrix" ? matrixFolders.length : cards.length }} 项 · 已选
            <strong class="accentCount">{{ selected.size }}</strong>
            <template v-if="viewMode === 'grid' && !missingMode && refChoice && refChoice.toLowerCase() !== previewKey">
              · 按住 Alt 透视参考图
            </template>
          </span>
          <select v-if="viewMode !== 'matrix'" v-model="density" class="studioSelect densitySelect">
            <option value="small">小图</option>
            <option value="medium">中图</option>
            <option value="large">大图</option>
          </select>
        </div>
      </div>

      <div v-if="!scan || scanning" class="emptyState">
        <span>{{ scanning ? "正在扫描资源目录…" : "请选择或加载一个资源文件夹" }}</span>
      </div>

      <div v-else-if="!scan.folders.length" class="emptyState">
        <strong>当前目录没有支持的图片文件</strong>
        <span class="mutedText">你可以点击顶部「浏览」切换目录，或先去文生图工坊生成一批候选人物。</span>
        <button type="button" class="studioBtn btnPrimary" @click="setTab('create')">
          前往 Krea2 文生图工坊
        </button>
      </div>

      <div v-else-if="viewMode === 'matrix'" class="matrixTableWrap">
        <table class="matrixTable">
          <thead>
            <tr>
              <th class="colCheck">选</th>
              <th>人物目录</th>
              <th v-for="col in matrixColumns" :key="col.key">
                <div class="matrixColHeader">
                  <span class="mono">{{ col.label }}</span>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost selectMissingBtn"
                    :title="`一键选中所有有 ${effectiveRefName} 但缺少 ${col.label} 的目录`"
                    @click="selectMissingForColumn(col.key)"
                  >
                    选缺项 ({{ scan.folders.length - col.count }})
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnDanger"
                    :disabled="!matrixColumnSelectedFiles(col.key).length || deleting || submitting"
                    :title="`删除所选行的 ${col.label} (${matrixColumnSelectedFiles(col.key).length})`"
                    :aria-label="`删除所选行的 ${col.label} (${matrixColumnSelectedFiles(col.key).length})`"
                    @click="trashFiles(matrixColumnSelectedFiles(col.key))"
                  >
                    <icon-trash :size="13" />
                  </button>
                </div>
              </th>
              <th class="colTotal">全部文件</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in matrixFolders"
              :key="entry.folder"
              :class="{ selectedMatrixRow: selected.has(entry.folder) }"
            >
              <td>
                <input
                  type="checkbox"
                  class="studioCheckbox rowCheckbox"
                  :checked="selected.has(entry.folder)"
                  :disabled="deleting"
                  @change="toggleFolder(entry.folder)"
                />
              </td>
              <td>
                <button type="button" class="cardFolderBtn" @click="openCharacter(entry.folder)">
                  <icon-folder-open :size="13" />
                  {{ entry.folder === "." ? "根目录" : entry.folder }}
                </button>
              </td>
              <td v-for="col in matrixColumns" :key="col.key">
                <span
                  v-if="folderFileMap.get(entry.folder)?.get(col.key)"
                  class="matrixCellOk"
                  @click="openSingleMatrixLightbox(entry.folder, folderFileMap.get(entry.folder)!.get(col.key)!)"
                >
                  <icon-check :size="14" />
                </span>
                <span v-else class="matrixCellMiss">—</span>
              </td>
              <td class="num mutedText">{{ entry.files.length }} 张</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else-if="!cards.length" class="emptyState">
        <strong>{{ missingMode ? "恭喜！所有目录均已齐备目标文件" : "当前筛选下没有匹配的图片" }}</strong>
        <span class="mutedText">
          {{ missingMode ? `所有包含 ${effectiveRefName} 的目录都已经有 ${missingTarget}。` : "可以切换上方的同名预览文件，或清空文件夹筛选条件。" }}
        </span>
      </div>

      <div v-else class="gridScroll">
        <div
          class="assetGrid"
          :class="[
            density === 'small' ? 'sizeSmall' : density === 'large' ? 'sizeLarge' : '',
            viewMode === 'compare' ? 'compareGrid' : '',
          ]"
        >
          <article
            v-for="(card, idx) in cards"
            :key="card.folder"
            class="assetCard"
            :class="{ selected: selected.has(card.folder) }"
          >
            <div v-if="viewMode === 'compare'" class="compareThumbs" @click="openCardLightbox(idx)">
              <div class="compareHalf">
                <span class="compareTag">{{ effectiveRefName }}</span>
                <cachedImage
                  v-if="card.reference"
                  :src="card.reference.url"
                  :cacheKey="`${currentRoot}:${card.folder}:${card.reference.filename}:${card.reference.version}`"
                  :alt="`${displayLabel(card.folder)}/${card.reference.filename}`"
                />
                <div v-else class="missingPlaceholder">缺少参考图</div>
              </div>
              <div class="compareHalf">
                <span class="compareTag">{{ card.primary?.filename ?? previewName }}</span>
                <cachedImage
                  v-if="card.primary"
                  :src="card.primary.url"
                  :cacheKey="`${currentRoot}:${card.folder}:${card.primary.filename}:${card.primary.version}`"
                  :alt="`${displayLabel(card.folder)}/${card.primary.filename}`"
                />
                <div v-else class="missingPlaceholder">未生成</div>
              </div>
            </div>

            <div v-else class="thumbWrap" @click="openCardLightbox(idx)">
              <cachedImage
                v-if="shownCardImage(card)"
                :src="shownCardImage(card)!.url"
                :cacheKey="`${currentRoot}:${card.folder}:${shownCardImage(card)!.filename}:${shownCardImage(card)!.version}`"
                :alt="`${displayLabel(card.folder)}/${shownCardImage(card)!.filename}`"
              />
              <div class="thumbOverlayTl">
                <button
                  type="button"
                  class="selectBox"
                  :aria-label="`选择 ${displayLabel(card.folder)}`"
                  :aria-pressed="selected.has(card.folder)"
                  :disabled="deleting"
                  @click.stop="toggleFolder(card.folder)"
                >
                  <icon-check :size="14" />
                </button>
              </div>

              <div v-if="canPeekCard(card)" class="thumbOverlayTr">
                <button
                  type="button"
                  class="peekPill"
                  :class="{ active: isPeekingCard(card) }"
                  :title="`按住查看参考图 ${card.reference?.filename}`"
                  @mousedown.stop="peekingFolder = card.folder"
                  @mouseup.stop="peekingFolder = null"
                  @mouseleave="peekingFolder = null"
                  @click.stop
                >
                  <icon-eye :size="11" />
                  {{ isPeekingCard(card) ? card.reference?.filename : "原图" }}
                </button>
              </div>

              <div v-if="card.isMissingTarget" class="thumbOverlayBl">
                <span class="studioTag warn">缺 {{ missingTarget }}</span>
              </div>
            </div>

            <div class="cardFoot">
              <input
                v-if="viewMode === 'compare'"
                type="checkbox"
                class="studioCheckbox rowCheckbox"
                :checked="selected.has(card.folder)"
                :disabled="deleting"
                @change="toggleFolder(card.folder)"
              />
              <button
                type="button"
                class="cardFolderBtn"
                :title="`打开「${displayLabel(card.folder)}」人物档案（共 ${folderFileMap.get(card.folder)?.size ?? 0} 张图）`"
                @click="openCharacter(card.folder)"
              >
                <icon-folder-open :size="13" class="shrinkIcon" />
                <span>{{ displayLabel(card.folder) }}</span>
              </button>
              <button
                v-if="card.primary || card.reference"
                type="button"
                class="studioBtn btnSm btnIcon btnGhost cardRegenBtn"
                :disabled="deleting"
                :title="`修改提示词重新生成 ${(card.primary || card.reference)!.filename}`"
                :aria-label="`修改提示词重新生成 ${displayLabel(card.folder)}/${(card.primary || card.reference)!.filename}`"
                @click.stop="openCardRegenerate(card)"
              >
                <icon-wand :size="13" />
              </button>
              <span class="mutedText num fileCountTag">{{ folderFileMap.get(card.folder)?.size ?? 0 }}图</span>
            </div>
          </article>
        </div>
      </div>
    </div>

    <aside v-if="drawerOpen" class="rightDrawer">
      <div class="drawerHeader">
        <div class="segmented workflowSwitch" role="group" aria-label="生成模式">
          <button type="button" :aria-pressed="!isVideo" :class="{ active: !isVideo }" @click="workflow = 'qwen'">
            <icon-photo :size="14" />
            Qwen 图生图
          </button>
          <button type="button" :aria-pressed="isVideo" :class="{ active: isVideo }" @click="workflow = 'h3'">
            <icon-video :size="14" />
            H3 图生视频
          </button>
        </div>
        <span class="studioTag accent num selectedBadge">已选 {{ selected.size }}</span>
        <button
          type="button"
          class="studioBtn btnSm btnIcon btnGhost qwenDrawerClose"
          title="收起面板，选择人物"
          aria-label="收起面板，选择人物"
          @click="drawerOpen = false"
        >
          <icon-layout-sidebar-right-collapse :size="15" />
        </button>
      </div>

      <referencePanel
        :key="workflow"
        :mode="workflow"
        :selectedCount="deleting ? 0 : selected.size"
        :sampleFolder="sampleSelectedFolder"
        :referenceLabel="!isVideo && extraReferences.length ? `每项 ${1 + extraReferences.length} 张图` : effectiveRefName"
        :checkingReferences="!isVideo && checkingReferences"
        :missingWarning="missingWarning"
        :hasRemoveMissing="true"
        :submitting="submitting"
        @removeMissing="removeMissingFolders"
        @submit="handleSubmit"
      >
        <template #extraHeader>
          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>{{ isVideo ? "视频参考图" : "图 1 · 人物参考图" }}</span>
              <span class="mutedText">按勾选目录分别读取</span>
            </div>
            <select v-model="refChoice" class="studioSelect">
              <option value="">跟随当前预览（{{ previewName || "未选" }}）</option>
              <option v-for="k in sortedNames" :key="k" :value="groups.get(k)![0]!.filename">
                固定读取 {{ groups.get(k)![0]!.filename }} · {{ groups.get(k)!.length }} 张
              </option>
            </select>
          </div>
          <sharedReferences
            v-if="!isVideo"
            :key="currentRoot"
            :files="extraReferences"
            :disabled="submitting"
            :checking="checkingReferences"
            @change="extraReferences = $event"
            @checking="checkingReferences = $event"
          />
        </template>
      </referencePanel>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  IconCheck,
  IconColumns2,
  IconEye,
  IconFilter,
  IconFolderOpen,
  IconLayoutGrid,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconPhoto,
  IconSearch,
  IconTable,
  IconTrash,
  IconVideo,
  IconWand,
} from "@tabler/icons-vue";
import { mediaResourceUrl } from "../api";
import cachedImage from "../components/cachedImage.vue";
import referencePanel, { type ReferenceSubmitPayload } from "../components/referencePanel.vue";
import sharedReferences from "../components/sharedReferences.vue";
import type { LightboxItem } from "../types";
import { useStudio } from "../useStudio";
import { useTrashFiles } from "../useTrashFiles";

type ViewMode = "grid" | "compare" | "matrix";
type Density = "small" | "medium" | "large";

interface IndexedFile {
  folder: string;
  folderIdx: number;
  filename: string;
  fileIdx: number;
  url: string;
  version: string;
}

interface CardItem {
  folder: string;
  primary: IndexedFile | null;
  reference: IndexedFile | null;
  isMissingTarget: boolean;
}

const {
  scan,
  scanning,
  currentRoot,
  enqueueBatch,
  openLightbox,
  openCharacter,
  openRegenerateImage,
  pendingSelectFolder,
  reuseDraft,
  consumePendingSelectFolder,
  pushToast,
  setTab,
} = useStudio();

const viewMode = ref<ViewMode>("grid");
const density = ref<Density>((localStorage.getItem("avatarStudio.density") as Density) || "medium");
const drawerOpen = ref(true);
const workflow = ref<"qwen" | "h3">(localStorage.getItem("avatarStudio.library.workflow") === "h3" ? "h3" : "qwen");
const isVideo = computed(() => workflow.value === "h3");
const previewName = ref(localStorage.getItem("avatarStudio.preview") || "1.png");
const refChoice = ref(localStorage.getItem("avatarStudio.ref") || "");
const search = ref("");
const onlySelected = ref(false);
const missingMode = ref(false);
const missingTarget = ref("头像.png");

const altHeld = ref(false);
const peekingFolder = ref<string | null>(null);
const selected = ref<Set<string>>(new Set());
const { deleting, trashFiles } = useTrashFiles(selected, "folder");
const submitting = ref(false);
const extraReferences = ref<File[]>([]);
const checkingReferences = ref(false);

const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Alt") altHeld.value = true; };
const onKeyUp = (e: KeyboardEvent) => { if (e.key === "Alt") altHeld.value = false; };
const onBlur = () => { altHeld.value = false; };

onMounted(() => {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keyup", onKeyUp);
  window.removeEventListener("blur", onBlur);
});

watch(density, val => localStorage.setItem("avatarStudio.density", val));
watch(workflow, val => localStorage.setItem("avatarStudio.library.workflow", val));
watch(previewName, val => localStorage.setItem("avatarStudio.preview", val));
watch(refChoice, val => localStorage.setItem("avatarStudio.ref", val));

watch([pendingSelectFolder, reuseDraft], () => {
  if (pendingSelectFolder.value || reuseDraft.value?.targetTab === "library") {
    workflow.value = "qwen";
    drawerOpen.value = true;
  }
}, { immediate: true });

const indexed = computed(() => {
  const g = new Map<string, IndexedFile[]>();
  const fMap = new Map<string, Map<string, IndexedFile>>();
  if (scan.value) {
    scan.value.folders.forEach((entry, folderIdx) => {
      const inner = new Map<string, IndexedFile>();
      entry.files.forEach((filename, fileIdx) => {
        const st = entry.meta?.[filename];
        const version = st ? `${st.mtimeMs}-${st.size}` : "";
        const item: IndexedFile = {
          folder: entry.folder,
          folderIdx,
          filename,
          fileIdx,
          url: mediaResourceUrl(scan.value!.id, folderIdx, fileIdx, version),
          version,
        };
        const key = filename.toLowerCase();
        if (!g.has(key)) g.set(key, []);
        g.get(key)!.push(item);
        inner.set(key, item);
      });
      fMap.set(entry.folder, inner);
    });
  }
  const names = [...g.keys()].sort((a, b) => (g.get(b)?.length ?? 0) - (g.get(a)?.length ?? 0));
  const quick = [...new Set(["1.png", "头像.png", "2.png", ...names])].filter(k => g.has(k)).slice(0, 6);
  return { groups: g, sortedNames: names, quickNames: quick, folderFileMap: fMap };
});

const groups = computed(() => indexed.value.groups);
const sortedNames = computed(() => indexed.value.sortedNames);
const quickNames = computed(() => indexed.value.quickNames);
const folderFileMap = computed(() => indexed.value.folderFileMap);

let lastRoot = "";
watch(scan, nextScan => {
  if (!nextScan) return;
  if (nextScan.root !== lastRoot) {
    lastRoot = nextScan.root;
    selected.value = new Set();
    extraReferences.value = [];
    search.value = "";
    onlySelected.value = false;
    missingMode.value = false;
    const savedKey = previewName.value.trim().toLowerCase();
    if (!groups.value.has(savedKey) && quickNames.value.length) {
      previewName.value = groups.value.get(quickNames.value[0]!)![0]!.filename;
    }
    if (refChoice.value && !groups.value.has(refChoice.value.toLowerCase())) {
      refChoice.value = "";
    }
  } else {
    const valid = new Set(nextScan.folders.map(f => f.folder));
    const next = new Set<string>();
    let changed = false;
    for (const f of selected.value) {
      if (valid.has(f)) next.add(f);
      else changed = true;
    }
    if (changed) selected.value = next;
  }
}, { immediate: true });

watch([pendingSelectFolder, scan], () => {
  if (pendingSelectFolder.value && scan.value) {
    const folder = pendingSelectFolder.value;
    selected.value = new Set([folder]);
    drawerOpen.value = true;
    missingMode.value = false;
    consumePendingSelectFolder();
    pushToast({ kind: "info", text: `已选中人物目录「${folder === "." ? "根目录" : folder}」` });
  }
}, { immediate: true });

const previewKey = computed(() => previewName.value.trim().toLowerCase());
const effectiveRefName = computed(() =>
  refChoice.value || groups.value.get(previewKey.value)?.[0]?.filename || previewName.value.trim() || "1.png",
);
const effectiveRefKey = computed(() => effectiveRefName.value.toLowerCase());
const missingTargetKey = computed(() => missingTarget.value.trim().toLowerCase());
const sampleSelectedFolder = computed(() => [...selected.value][0] || "1");

const cards = computed<CardItem[]>(() => {
  if (!scan.value) return [];
  const q = search.value.trim().replaceAll("\\", "/").toLowerCase();

  if (missingMode.value) {
    const refMatches = groups.value.get(effectiveRefKey.value) ?? [];
    return refMatches
      .filter(item => {
        const files = folderFileMap.value.get(item.folder);
        const lacksTarget = !missingTargetKey.value || !files?.has(missingTargetKey.value);
        const matchSearch = !q || item.folder.toLowerCase().includes(q);
        const matchSel = !onlySelected.value || selected.value.has(item.folder);
        return lacksTarget && matchSearch && matchSel;
      })
      .map(refItem => ({
        folder: refItem.folder,
        primary: refItem,
        reference: refItem,
        isMissingTarget: true,
      }));
  }

  if (viewMode.value === "compare") {
    const foldersSet = new Set<string>();
    for (const item of groups.value.get(previewKey.value) ?? []) foldersSet.add(item.folder);
    for (const item of groups.value.get(effectiveRefKey.value) ?? []) foldersSet.add(item.folder);
    return scan.value.folders
      .map(f => f.folder)
      .filter(folder => {
        if (!foldersSet.has(folder)) return false;
        if (q && !folder.toLowerCase().includes(q)) return false;
        if (onlySelected.value && !selected.value.has(folder)) return false;
        return true;
      })
      .map(folder => {
        const files = folderFileMap.value.get(folder);
        return {
          folder,
          primary: files?.get(previewKey.value) ?? null,
          reference: files?.get(effectiveRefKey.value) ?? null,
          isMissingTarget: false,
        };
      });
  }

  const list = groups.value.get(previewKey.value) ?? [];
  return list
    .filter(item => {
      if (q && !item.folder.toLowerCase().includes(q)) return false;
      if (onlySelected.value && !selected.value.has(item.folder)) return false;
      return true;
    })
    .map(item => ({
      folder: item.folder,
      primary: item,
      reference: folderFileMap.value.get(item.folder)?.get(effectiveRefKey.value) ?? null,
      isMissingTarget: false,
    }));
});

const missingRefFolders = computed(() => {
  const out: string[] = [];
  for (const folder of selected.value) {
    if (!folderFileMap.value.get(folder)?.has(effectiveRefKey.value)) out.push(folder);
  }
  return out;
});

const missingWarning = computed(() =>
  missingRefFolders.value.length
    ? `已选目录中有 ${missingRefFolders.value.length} 个缺少参考图 ${effectiveRefName.value}（${missingRefFolders.value
        .slice(0, 3)
        .map(f => (f === "." ? "根目录" : f))
        .join("、")}${missingRefFolders.value.length > 3 ? " 等" : ""}）`
    : null,
);

const matrixColumns = computed(() => {
  const preferred = ["1.png", "2.png", "头像.png"];
  const merged = [...new Set([...preferred, ...sortedNames.value])].filter(k => groups.value.has(k)).slice(0, 8);
  return merged.map(k => ({ key: k, label: groups.value.get(k)![0]!.filename, count: groups.value.get(k)!.length }));
});

const matrixFolders = computed(() => {
  if (!scan.value) return [];
  const q = search.value.trim().replaceAll("\\", "/").toLowerCase();
  return scan.value.folders.filter(f => (!q || f.folder.toLowerCase().includes(q)) && (!onlySelected.value || selected.value.has(f.folder)));
});

const visibleRows = computed(() => (viewMode.value === "matrix" ? matrixFolders.value : cards.value));
const selectedRows = computed(() => (viewMode.value === "matrix" ? matrixFolders.value.filter(row => selected.value.has(row.folder)) : []));
const previewFiles = computed(() =>
  viewMode.value === "matrix"
    ? []
    : cards.value.flatMap(card => (selected.value.has(card.folder) && card.primary ? [card.primary] : [])),
);

function displayLabel(folder: string): string {
  return folder === "." ? "根目录" : folder;
}

function canPeekCard(card: CardItem): boolean {
  return viewMode.value === "grid"
    && !missingMode.value
    && Boolean(card.reference && card.primary && card.reference.filename.toLowerCase() !== card.primary.filename.toLowerCase());
}

function isPeekingCard(card: CardItem): boolean {
  return canPeekCard(card) && (altHeld.value || peekingFolder.value === card.folder);
}

function shownCardImage(card: CardItem): IndexedFile | null {
  return isPeekingCard(card) ? card.reference : card.primary;
}

function toggleFolder(folder: string) {
  const next = new Set(selected.value);
  if (next.has(folder)) next.delete(folder);
  else next.add(folder);
  selected.value = next;
}

function selectAllVisible() {
  const next = new Set(selected.value);
  for (const c of visibleRows.value) next.add(c.folder);
  selected.value = next;
}

function invertVisible() {
  const next = new Set(selected.value);
  for (const c of visibleRows.value) {
    if (next.has(c.folder)) next.delete(c.folder);
    else next.add(c.folder);
  }
  selected.value = next;
}

function removeMissingFolders() {
  const next = new Set(selected.value);
  for (const f of missingRefFolders.value) next.delete(f);
  selected.value = next;
}

function matrixColumnSelectedFiles(colKey: string) {
  return selectedRows.value.flatMap(row => {
    const hit = folderFileMap.value.get(row.folder)?.get(colKey);
    return hit ? [hit] : [];
  });
}

function selectMissingForColumn(colKey: string) {
  if (!scan.value) return;
  const picked = new Set<string>();
  for (const f of scan.value.folders) {
    const files = folderFileMap.value.get(f.folder);
    if (files?.has(effectiveRefKey.value) && !files.has(colKey)) {
      picked.add(f.folder);
    }
  }
  selected.value = picked;
  pushToast({ kind: "info", text: `已选中 ${picked.size} 个有 ${effectiveRefName.value} 但缺少该文件的目录` });
}

function openSingleMatrixLightbox(folder: string, hit: IndexedFile) {
  if (!scan.value) return;
  openLightbox(
    [{
      id: `${folder}/${hit.filename}`,
      root: scan.value.root,
      folder,
      filename: hit.filename,
      url: hit.url,
      label: `${folder}/${hit.filename}`,
      canDelete: true,
      canRegenerate: true,
    }],
    0,
  );
}

function openCardRegenerate(card: CardItem) {
  if (!scan.value) return;
  const img = card.primary || card.reference;
  if (!img) return;
  openRegenerateImage({
    root: scan.value.root,
    folder: card.folder,
    filename: img.filename,
    url: img.url,
  });
}

function openCardLightbox(startIndex: number) {
  if (!scan.value) return;
  const lbItems: LightboxItem[] = [];
  let mappedStart = 0;
  cards.value.forEach((c, idx) => {
    const img = c.primary || c.reference;
    if (!img) return;
    if (idx === startIndex) mappedStart = lbItems.length;
    const refImg = c.reference && c.reference.filename.toLowerCase() !== img.filename.toLowerCase() ? c.reference : null;
    lbItems.push({
      id: c.folder,
      root: scan.value!.root,
      folder: c.folder,
      filename: img.filename,
      url: img.url,
      compareUrl: refImg?.url,
      compareLabel: refImg?.filename,
      label: `${displayLabel(c.folder)} / ${img.filename}`,
      selectable: true,
      canDelete: true,
      canPromoteVariant: true,
      canRegenerate: true,
      defaultTargetFilename: effectiveRefName.value !== img.filename ? img.filename.replace(/_\d+(?=\.png$)/i, "") : "头像.png",
    });
  });
  if (!lbItems.length) return;
  openLightbox(lbItems, mappedStart, {
    isSelected: item => selected.value.has(item.folder),
    onToggleSelect: item => toggleFolder(item.folder),
  });
}

async function handleSubmit(payload: ReferenceSubmitPayload) {
  if (!scan.value) return;
  submitting.value = true;
  try {
    await enqueueBatch(
      {
        mode: workflow.value,
        resourceId: scan.value.id,
        reference: effectiveRefName.value,
        names: [...selected.value],
        ...payload,
      },
      isVideo.value ? undefined : extraReferences.value,
    );
    pushToast({
      kind: "success",
      text: `已将 ${selected.value.size * payload.variations} ${isVideo.value ? "条视频" : "张图片"}加入执行队列`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submitting.value = false;
  }
}
</script>

<style lang="scss" scoped>
.previewNameGroup {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;

  .previewNameInput {
    width: 145px;
  }
}

.toolbarRightGroup {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.searchBox {
  position: relative;
  width: 195px;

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

.missingFilterRow {
  display: flex;
  align-items: center;
  gap: 6px;

  .missingTargetInput {
    width: 135px;
    height: 28px;
  }
}

.selectionActions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;

  .onlySelectedLabel {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
  }
}

.studioCheckbox {
  accent-color: var(--studioAccent);

  &.rowCheckbox {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
  }
}

.subRightMeta {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;

  .accentCount {
    color: var(--studioAccent);
  }

  .densitySelect {
    width: 78px;
    height: 28px;
  }
}

.colCheck {
  width: 42px;
}

.colTotal {
  width: 84px;
}

.matrixColHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;

  .selectMissingBtn {
    height: 22px;
    padding: 0 6px;
    font-size: 11px;
  }
}

.selectedMatrixRow {
  background: var(--studioAccentSoft);
}

.shrinkIcon {
  flex-shrink: 0;
}

.fileCountTag {
  font-size: 11px;
}

.selectedBadge {
  margin-left: auto;
}
</style>
