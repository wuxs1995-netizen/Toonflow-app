<template>
  <div v-if="lightbox && item" class="lightboxShell" role="dialog" aria-modal="true" aria-label="大图审阅">
    <div class="lightboxTop">
      <div class="topTitleRow">
        <span class="studioTag accent num">{{ index + 1 }} / {{ lightbox.items.length }}</span>
        <strong class="mono itemLabel">{{ item.label }}</strong>
        <span v-if="item.promotedFolder" class="studioTag accent">已建档 #{{ item.promotedFolder }}</span>
      </div>

      <div class="topActionsRow">
        <div v-if="item.canRate" class="stars ratingRow" title="按数字键 1-5 快速标星，0 清除">
          <button
            v-for="n in 5"
            :key="n"
            type="button"
            class="starBtn"
            :class="{ lit: rating >= n }"
            @click="handleRate(rating === n ? 0 : n)"
          >
            <icon-star-filled v-if="rating >= n" :size="15" />
            <icon-star v-else :size="15" />
          </button>
        </div>

        <button
          v-if="hasCompare"
          type="button"
          class="studioBtn btnSm"
          :class="{ btnPrimary: compareMode !== 'off' }"
          title="快捷键 C：在单图 / 拉帘对照 / 并排对照之间切换"
          @click="cycleCompare"
        >
          <icon-adjustments-horizontal v-if="compareMode === 'curtain'" :size="13" />
          <icon-columns-2 v-else :size="13" />
          {{ compareButtonLabel }}
        </button>

        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="savingAsset"
          title="保存到 Toonflow 全局素材库"
          @click="handleSaveToAssets"
        >
          <icon-folder-plus :size="13" />
          {{ savingAsset ? "保存中…" : "存入素材库" }}
        </button>

        <button
          type="button"
          class="studioBtn btnSm"
          :class="{ btnPrimary: showMeta }"
          title="快捷键 I：查看生成参数与溯源信息"
          @click="showMeta = !showMeta"
        >
          <icon-info-circle :size="13" />
          信息 (I)
        </button>

        <button type="button" class="studioBtn btnSm btnIcon" title="关闭 (Esc)" @click="closeLightbox">
          <icon-x :size="15" />
        </button>
      </div>
    </div>

    <div class="lightboxBody">
      <div class="lightboxStage">
        <div v-if="compareMode === 'side' && item.compareUrl" class="sideCompare">
          <div class="sideComparePane">
            <span class="compareTag">{{ item.compareLabel || "参考原图" }}</span>
            <img :src="item.compareUrl" alt="参考图" />
          </div>
          <div class="sideComparePane">
            <span class="compareTag">{{ item.filename }}</span>
            <img :src="item.url" :alt="item.filename" />
          </div>
        </div>

        <div
          v-else-if="compareMode === 'curtain' && item.compareUrl"
          ref="curtainRef"
          class="curtainStage"
          @pointerdown="onCurtainDown"
          @pointermove="onCurtainMove"
          @pointerup="dragging = false"
        >
          <div class="curtainFrame">
            <img class="curtainImg" :src="item.url" :alt="item.filename" />
            <img
              class="curtainImg"
              :src="item.compareUrl"
              alt="参考原图"
              :style="{ clipPath: `inset(0 ${100 - curtainPos}% 0 0)` }"
            />
            <span class="compareTag curtainLeftTag">左：{{ item.compareLabel || "参考图" }}</span>
            <span class="compareTag curtainRightTag">右：{{ item.filename }}</span>
            <div class="curtainDivider" :style="{ left: `${curtainPos}%` }">
              <div class="curtainHandle">⇄</div>
            </div>
          </div>
        </div>

        <img
          v-else
          :src="item.url"
          :alt="item.filename"
          :class="actualZoom ? 'actual' : 'fit'"
          @click="actualZoom = !actualZoom"
        />
      </div>

      <aside v-if="showMeta" class="lightboxMetaSide">
        <div class="metaHeader">
          <strong>资产信息与生成溯源</strong>
          <span v-if="loadingMeta" class="mutedText">读取中…</span>
        </div>
        <template v-if="meta">
          <div class="gridTwo metaGrid">
            <div>
              <div class="mutedText">尺寸</div>
              <div class="mono num">{{ meta.width && meta.height ? `${meta.width} × ${meta.height}` : "未知" }}</div>
            </div>
            <div>
              <div class="mutedText">文件大小</div>
              <div class="mono num">{{ formatBytes(meta.size) }}</div>
            </div>
            <div>
              <div class="mutedText">模式</div>
              <div class="mono">{{ meta.mode || "外部/原图" }}</div>
            </div>
            <div>
              <div class="mutedText">种子 (Seed)</div>
              <div class="mono num">{{ meta.seed !== null ? meta.seed : "未记录" }}</div>
            </div>
          </div>
          <div class="metaField">
            <div class="mutedText">修改时间</div>
            <div class="num">{{ formatTime(meta.mtimeMs) }}</div>
          </div>
          <div v-if="meta.referenceFile" class="metaField">
            <div class="mutedText">参考图</div>
            <div class="mono">{{ meta.referenceFile }}</div>
          </div>
          <div v-if="meta.prompt" class="fieldGroup">
            <span class="fieldLabel">提示词</span>
            <div class="metaPromptBox">{{ meta.prompt }}</div>
          </div>
          <div v-if="meta.negative" class="fieldGroup">
            <span class="fieldLabel">反向提示词</span>
            <div class="metaNegBox">{{ meta.negative }}</div>
          </div>
          <button v-if="meta.prompt" type="button" class="studioBtn btnPrimary" @click="reuseParams">
            <icon-rotate :size="14" />
            复现此参数到工作台
          </button>
        </template>
        <span v-else class="mutedText">暂无可读取的生成元数据。</span>
      </aside>
    </div>

    <div class="lightboxBottom">
      <button type="button" class="studioBtn btnSm" :disabled="lightbox.items.length < 2" @click="step(-1)">
        <icon-arrow-left :size="14" />
        上一张
      </button>

      <button
        v-if="item.selectable && lightbox.onToggleSelect"
        type="button"
        class="studioBtn btnSm selectToggleBtn"
        :class="{ btnPrimary: isSelected }"
        @click="lightbox.onToggleSelect(item)"
      >
        <icon-check :size="14" />
        {{ isSelected ? "已选中 (空格)" : "选中 (空格)" }}
      </button>

      <button type="button" class="studioBtn btnSm" :disabled="lightbox.items.length < 2" @click="step(1)">
        下一张
        <icon-arrow-right :size="14" />
      </button>

      <button type="button" class="studioBtn btnSm" @click="toggleZoom">
        <icon-zoom-out v-if="actualZoom" :size="14" />
        <icon-zoom-in v-else :size="14" />
        {{ actualZoom ? "适应窗口 (Z)" : "1:1 原始尺寸 (Z)" }}
      </button>

      <button v-if="item.canRegenerate" type="button" class="studioBtn btnSm btnPrimary" @click="openRegen">
        <icon-wand :size="13" />
        改词重绘
      </button>

      <button v-if="item.canPromoteVariant" type="button" class="studioBtn btnSm" @click="handlePromoteVariant">
        <icon-arrows-exchange :size="13" />
        设为正式图
      </button>

      <button v-if="item.canDelete" type="button" class="studioBtn btnSm btnDanger" @click="handleTrash">
        <icon-trash :size="13" />
        移入回收站 (Del)
      </button>

      <a class="studioBtn btnSm btnGhost" :href="item.url" target="_blank" rel="noopener noreferrer">
        <icon-external-link :size="13" />
        新标签看原图
      </a>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsExchange,
  IconCheck,
  IconColumns2,
  IconExternalLink,
  IconFolderPlus,
  IconInfoCircle,
  IconRotate,
  IconStar,
  IconStarFilled,
  IconTrash,
  IconWand,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-vue";
import { studioApi } from "../api";
import { formatBytes, formatTime } from "../naming";
import type { ImageMetadata } from "../types";
import { useStudio } from "../useStudio";

type CompareMode = "off" | "side" | "curtain";

const {
  lightbox,
  closeLightbox,
  regenerateTarget,
  openRegenerateImage,
  refreshWorkspace,
  refreshInbox,
  triggerReuseDraft,
  pushToast,
} = useStudio();

const index = ref(0);
const actualZoom = ref(false);
const compareMode = ref<CompareMode>("off");
const curtainPos = ref(50);
const showMeta = ref(false);
const meta = ref<ImageMetadata | null>(null);
const loadingMeta = ref(false);
const localRatings = ref<Record<string, number>>({});
const curtainRef = ref<HTMLDivElement | null>(null);
const dragging = ref(false);
const savingAsset = ref(false);

watch(lightbox, lb => {
  if (lb) {
    index.value = lb.index;
    actualZoom.value = false;
    compareMode.value = "off";
    curtainPos.value = 50;
    localRatings.value = {};
  }
});

const item = computed(() => lightbox.value?.items[index.value] ?? null);
const isSelected = computed(() => (item.value && lightbox.value?.isSelected ? lightbox.value.isSelected(item.value) : false));
const rating = computed(() => (item.value ? (localRatings.value[item.value.id] ?? item.value.rating ?? 0) : 0));
const hasCompare = computed(() => Boolean(item.value?.compareUrl));

const compareButtonLabel = computed(() => {
  if (compareMode.value === "off") return `对照 ${item.value?.compareLabel || "原图"} (C)`;
  return compareMode.value === "curtain" ? "拉帘对照" : "并排对照";
});

let metaReqToken = 0;
watch([item, showMeta], () => {
  if (!item.value || !showMeta.value) return;
  const token = ++metaReqToken;
  loadingMeta.value = true;
  studioApi
    .getMeta(item.value.root, item.value.folder, item.value.filename)
    .then(res => { if (token === metaReqToken) meta.value = res; })
    .catch(() => { if (token === metaReqToken) meta.value = null; })
    .finally(() => { if (token === metaReqToken) loadingMeta.value = false; });
});

async function handleSaveToAssets() {
  if (!item.value || savingAsset.value) return;
  savingAsset.value = true;
  try {
    const { assetPath } = await studioApi.saveToAssets({
      root: item.value.root,
      folder: item.value.folder,
      filename: item.value.filename,
    });
    pushToast({ kind: "success", text: `已保存到素材库：${assetPath}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAsset.value = false;
  }
}

function step(dir: -1 | 1) {
  if (!lightbox.value || lightbox.value.items.length < 2) return;
  actualZoom.value = false;
  index.value = (index.value + dir + lightbox.value.items.length) % lightbox.value.items.length;
}

function cycleCompare() {
  if (!item.value?.compareUrl) return;
  actualZoom.value = false;
  compareMode.value = compareMode.value === "off" ? "curtain" : compareMode.value === "curtain" ? "side" : "off";
}

function toggleZoom() {
  compareMode.value = "off";
  actualZoom.value = !actualZoom.value;
}

function updateCurtainFromClientX(clientX: number) {
  const rect = curtainRef.value?.getBoundingClientRect();
  if (!rect || !rect.width) return;
  curtainPos.value = Math.min(98, Math.max(2, ((clientX - rect.left) / rect.width) * 100));
}

function onCurtainDown(e: PointerEvent) {
  dragging.value = true;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  updateCurtainFromClientX(e.clientX);
}

function onCurtainMove(e: PointerEvent) {
  if (dragging.value) updateCurtainFromClientX(e.clientX);
}

async function handleRate(nextRating: number) {
  if (!item.value || !item.value.canRate) return;
  localRatings.value = { ...localRatings.value, [item.value.id]: nextRating };
  try {
    await studioApi.rateImage(item.value.root, item.value.folder, item.value.filename, nextRating);
    await refreshInbox();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handleTrash() {
  const current = item.value;
  if (!current || !current.canDelete) return;
  const ok = await ElMessageBox.confirm(`确定将 ${current.label} 移入工作区回收站？`, "移入回收站", {
    confirmButtonText: "移入回收站",
    cancelButtonText: "取消",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;
  try {
    const res = await studioApi.fileOp({
      root: current.root,
      op: "delete",
      folder: current.folder,
      filename: current.filename,
    });
    await Promise.all([refreshWorkspace(), refreshInbox()]);
    pushToast({
      kind: "info",
      text: `已将 ${current.filename} 移入回收站`,
      undo: res.trashName
        ? {
            label: "撤回",
            action: async () => {
              await studioApi.fileOp({
                root: current.root,
                op: "restore",
                folder: current.folder,
                filename: current.filename,
                trashName: res.trashName!,
              });
              await Promise.all([refreshWorkspace(), refreshInbox()]);
            },
          }
        : undefined,
    });
    closeLightbox();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handlePromoteVariant() {
  const current = item.value;
  if (!current || !current.canPromoteVariant) return;
  const suggested = current.defaultTargetFilename || current.filename.replace(/_\d+(?=\.[a-z]+$)/i, "");
  const res = await ElMessageBox.prompt(
    `将「${current.filename}」设为正式文件名（旧同名文件会自动移入回收站）：`,
    "设为正式图",
    {
      inputValue: suggested !== current.filename ? suggested : "头像.png",
      confirmButtonText: "确定",
      cancelButtonText: "取消",
    },
  ).catch(() => null);
  const target = res?.value?.trim();
  if (!target) return;
  try {
    await studioApi.fileOp({
      root: current.root,
      op: "promote-variant",
      folder: current.folder,
      filename: current.filename,
      targetFilename: target,
    });
    await refreshWorkspace();
    pushToast({ kind: "success", text: `已替换为 ${target}` });
    closeLightbox();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function openRegen() {
  const current = item.value;
  if (!current || !current.canRegenerate) return;
  openRegenerateImage({
    root: current.root,
    folder: current.folder,
    filename: current.filename,
    url: current.url,
  });
}

function reuseParams() {
  if (!meta.value?.prompt) return;
  triggerReuseDraft({
    targetTab: meta.value.mode === "krea" ? "create" : "library",
    prompt: meta.value.prompt,
    negative: meta.value.negative || undefined,
    width: meta.value.width,
    height: meta.value.height,
    seed: meta.value.seed,
    params: meta.value.params,
  });
  closeLightbox();
}

function onKeyDown(e: KeyboardEvent) {
  if (!lightbox.value || !item.value || regenerateTarget.value) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeLightbox();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    step(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    step(1);
  } else if (e.key === " " && item.value.selectable && lightbox.value.onToggleSelect) {
    e.preventDefault();
    if (!e.repeat) lightbox.value.onToggleSelect(item.value);
  } else if (e.key.toLowerCase() === "c") {
    e.preventDefault();
    cycleCompare();
  } else if (e.key.toLowerCase() === "z") {
    e.preventDefault();
    toggleZoom();
  } else if (e.key.toLowerCase() === "i") {
    e.preventDefault();
    showMeta.value = !showMeta.value;
  } else if (item.value.canRate && /^[0-5]$/.test(e.key)) {
    e.preventDefault();
    void handleRate(Number(e.key));
  } else if (e.key === "Delete" && item.value.canDelete) {
    e.preventDefault();
    void handleTrash();
  }
}

onMounted(() => window.addEventListener("keydown", onKeyDown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));
</script>

<style lang="scss" scoped>
.topTitleRow {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;

  .itemLabel {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.topActionsRow {
  display: flex;
  align-items: center;
  gap: 6px;

  .ratingRow {
    margin-right: 6px;
  }
}

.curtainLeftTag {
  left: 14px;
  top: 14px;
}

.curtainRightTag {
  left: auto;
  right: 14px;
  top: 14px;
}

.metaHeader {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.metaGrid, .metaField {
  font-size: 12px;
}

.metaPromptBox {
  padding: 8px 10px;
  border-radius: var(--studioRadius);
  background: var(--studioBgInput);
  border: 1px solid var(--studioBorder);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  max-height: 200px;
  overflow-y: auto;
}

.metaNegBox {
  padding: 8px 10px;
  border-radius: var(--studioRadius);
  background: var(--studioBgInput);
  border: 1px solid var(--studioBorder);
  font-size: 11.5px;
  color: var(--studioTextMuted);
  max-height: 110px;
  overflow-y: auto;
}

.selectToggleBtn {
  min-width: 130px;
}
</style>
