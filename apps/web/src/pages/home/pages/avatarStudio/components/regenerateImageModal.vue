<template>
  <div
    v-if="regenerateTarget"
    class="modalBackdrop regenImageBackdrop"
    role="dialog"
    aria-modal="true"
    aria-label="修改提示词重新生成图片"
    @click="closeRegenerateImage"
  >
    <form class="modalBox regenImageModal" @click.stop @submit.prevent="handleSubmit">
      <div class="modalHead">
        <div class="regenHeadLeft">
          <icon-wand :size="15" />
          <span>修改提示词重新生成</span>
          <span class="mutedText mono targetLabel">{{ displayPath }}</span>
        </div>
        <button
          type="button"
          class="studioBtn btnSm btnIcon btnGhost"
          aria-label="关闭"
          @click="closeRegenerateImage"
        >
          <icon-x :size="16" />
        </button>
      </div>

      <div class="modalBody regenImageBody">
        <div class="previewRow">
          <img :src="regenerateTarget.url" :alt="displayPath" class="previewThumb" />
          <div class="previewMeta">
            <div class="previewHeadLine">
              <strong class="mono">{{ regenerateTarget.filename }}</strong>
              <span v-if="loadingMeta" class="studioTag info">正在读取原图信息…</span>
              <span v-else-if="meta?.mode" class="studioTag accent">原模式：{{ modeLabel(meta.mode) }}</span>
              <span v-else class="studioTag">原图/无生成记录</span>
            </div>
            <span v-if="meta?.width && meta?.height" class="mutedText mono num">
              原尺寸：{{ meta.width }} × {{ meta.height }}<template v-if="meta.seed !== null"> · 原种子：{{ meta.seed }}</template>
            </span>
            <span v-if="meta?.referenceFile" class="mutedText mono">
              原参考图：{{ meta.referenceFile }}
            </span>
            <span v-if="!loadingMeta && !meta?.prompt" class="mutedText">
              未检测到原图提示词，可直接输入新提示词重新生成。
            </span>
          </div>
        </div>

        <div class="gridTwo modeSizeRow">
          <div class="fieldGroup">
            <span class="fieldLabel">生成模式</span>
            <div class="segmented" role="group" aria-label="生成模式">
              <button
                type="button"
                :class="{ active: mode === 'qwen' }"
                @click="switchMode('qwen')"
              >
                Qwen 图生图
              </button>
              <button
                type="button"
                :class="{ active: mode === 'krea' }"
                @click="switchMode('krea')"
              >
                Krea2 文生图
              </button>
            </div>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>输出尺寸</span>
              <span v-if="sizeAdjustHint" class="mutedText mono">{{ sizeAdjustHint }}</span>
            </div>
            <select v-model="sizeVal" class="studioSelect">
              <optgroup v-for="group in groupedSizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>
        </div>

        <div v-if="mode === 'qwen'" class="fieldGroup">
          <div class="fieldLabel">
            <span>参考图</span>
            <span class="mutedText">可基于原参考图或当前图本身改词重绘</span>
          </div>
          <select v-model="selectedRefKey" class="studioSelect mono">
            <option v-for="opt in referenceOptions" :key="opt.key" :value="opt.key">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>正向提示词</span>
            <span class="mutedText num">{{ prompt.length }} 字</span>
            <promptGenerator v-model="prompt" :mode="mode" />
          </div>
          <textarea
            v-model="prompt"
            class="studioTextarea"
            rows="6"
            placeholder="修改或输入新的正向提示词…"
          />
        </div>

        <div v-if="mode === 'qwen'" class="collapsible">
          <button type="button" class="collapsibleHead" @click="showNeg = !showNeg">
            <span>反向提示词</span>
            <span class="mutedText">{{ negative.trim() ? `${negative.length} 字` : "未填写" }}</span>
          </button>
          <div v-if="showNeg" class="collapsibleBody">
            <textarea
              v-model="negative"
              class="studioTextarea"
              rows="3"
              placeholder="填写需要避免的特征，可留空"
            />
          </div>
        </div>

        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>随机种子（留空随机新种子）</span>
            <div class="seedQuickBtns">
              <button type="button" class="studioBtn btnSm btnGhost" @click="rollSeed">
                <icon-dice :size="12" />
                随机一个
              </button>
              <button
                v-if="meta?.seed !== null && meta?.seed !== undefined"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="seedText = String(meta.seed)"
              >
                沿用原种子
              </button>
              <button type="button" class="studioBtn btnSm btnGhost" @click="seedText = ''">
                留空随机
              </button>
            </div>
          </div>
          <input v-model="seedText" class="studioInput mono" placeholder="留空表示每次随机新种子" />
          <span v-if="!seedCheck.ok" class="errorText">{{ seedCheck.message }}</span>
        </div>

        <paramsForm
          v-if="activeSchema"
          :schema="activeSchema"
          :values="params"
          :defaultOpen="false"
          @change="params = $event"
        />

        <label class="replaceCheckRow">
          <input v-model="replaceOriginal" type="checkbox" class="replaceCheckbox" />
          <span>
            {{ isOriginalPng
              ? "替换原图（生成成功后旧图自动移入回收站；取消勾选则保留旧图并自动编号）"
              : `保存为 ${targetPngFilename} 并将原图 ${regenerateTarget.filename} 移入回收站` }}
          </span>
        </label>
      </div>

      <div class="modalFoot">
        <button type="button" class="studioBtn" :disabled="submitting" @click="closeRegenerateImage">
          取消
        </button>
        <button
          type="submit"
          class="studioBtn btnPrimary"
          :disabled="!canSubmit"
        >
          <icon-sparkles v-if="submitting" :size="14" />
          <icon-rotate v-else :size="14" />
          {{ submitting ? "提交中…" : "重新生成" }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { IconDice, IconRotate, IconSparkles, IconWand, IconX } from "@tabler/icons-vue";
import { studioApi } from "../api";
import type { ImageMetadata, WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";
import paramsForm from "./paramsForm.vue";
import promptGenerator from "./promptGenerator.vue";

interface ReferenceOption {
  key: string;
  folder: string;
  filename: string;
  label: string;
}

const {
  bootstrap,
  scan,
  regenerateTarget,
  closeRegenerateImage,
  lightbox,
  closeLightbox,
  enqueueBatch,
  pushToast,
} = useStudio();

const loadingMeta = ref(false);
const meta = ref<ImageMetadata | null>(null);
const mode = ref<"qwen" | "krea">("qwen");
const prompt = ref("");
const negative = ref("");
const showNeg = ref(false);
const sizeVal = ref("1024x1024");
const seedText = ref("");
const selectedRefKey = ref("");
const params = ref<Record<string, boolean | number>>({});
const replaceOriginal = ref(true);
const submitting = ref(false);

const activeSchema = computed(() => bootstrap.value?.workflows[mode.value]);

function defaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  return out;
}

function pickClosestSize(targetWidth: number | null | undefined, targetHeight: number | null | undefined): string {
  const all = bootstrap.value?.sizes ?? [[1024, 1024]];
  if (!targetWidth || !targetHeight) return "1024x1024";
  const exact = all.find(([w, h]) => w === targetWidth && h === targetHeight);
  if (exact) return `${exact[0]}x${exact[1]}`;
  const targetRatio = targetWidth / targetHeight;
  const targetArea = targetWidth * targetHeight;
  let best = all[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const [w, h] of all) {
    const score = Math.abs(Math.log((w / h) / targetRatio)) * 8 + Math.abs(Math.log((w * h) / targetArea));
    if (score < bestScore) {
      bestScore = score;
      best = [w, h];
    }
  }
  return `${best[0]}x${best[1]}`;
}

function splitRelativeRef(refStr: string, defaultFolder: string): { folder: string; filename: string } {
  const normalized = refStr.replaceAll("\\", "/").replace(/^\/+/, "");
  const slash = normalized.lastIndexOf("/");
  if (slash < 0) return { folder: defaultFolder, filename: normalized };
  return {
    folder: normalized.slice(0, slash) || ".",
    filename: normalized.slice(slash + 1),
  };
}

const displayPath = computed(() => {
  const t = regenerateTarget.value;
  if (!t) return "";
  return t.folder === "." ? t.filename : `${t.folder}/${t.filename}`;
});

const isOriginalPng = computed(() => Boolean(regenerateTarget.value?.filename.toLowerCase().endsWith(".png")));

const targetPngFilename = computed(() => {
  const name = regenerateTarget.value?.filename ?? "output.png";
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.png`;
});

const groupedSizes = computed(() => {
  const all = bootstrap.value?.sizes ?? [[1024, 1024]];
  return [
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖图", items: all.filter(([w, h]) => w < h) },
    { label: "横图", items: all.filter(([w, h]) => w > h) },
  ];
});

const sizeAdjustHint = computed(() => {
  const w = meta.value?.width;
  const h = meta.value?.height;
  if (!w || !h) return "";
  const [nw, nh] = sizeVal.value.split("x").map(Number);
  if (nw === w && nh === h) return "";
  return `原 ${w}×${h} → ${nw}×${nh}`;
});

const referenceOptions = computed<ReferenceOption[]>(() => {
  const target = regenerateTarget.value;
  if (!target) return [];
  const options: ReferenceOption[] = [];
  const seen = new Set<string>();
  const add = (folder: string, filename: string, label: string) => {
    const key = `${folder}::${filename}`;
    if (seen.has(key.toLowerCase())) return;
    seen.add(key.toLowerCase());
    options.push({ key, folder, filename, label });
  };

  if (meta.value?.referenceFile) {
    const parsed = splitRelativeRef(meta.value.referenceFile, target.folder);
    if (parsed.filename) {
      const sameFolder = parsed.folder === target.folder;
      const folderHasFile = sameFolder
        ? (scan.value?.folders.find(f => f.folder === target.folder)?.files ?? [])
            .some(f => f.toLowerCase() === parsed.filename.toLowerCase())
        : true;
      if (folderHasFile) {
        const displayRef = sameFolder ? parsed.filename : `${parsed.folder}/${parsed.filename}`;
        add(parsed.folder, parsed.filename, `原参考图 · ${displayRef}`);
      }
    }
  }

  const folderFiles = scan.value?.folders.find(f => f.folder === target.folder)?.files ?? [];
  for (const name of folderFiles) {
    add(target.folder, name, name === target.filename ? `${name}（当前图）` : name);
  }
  add(target.folder, target.filename, `${target.filename}（当前图）`);
  return options;
});

const selectedRef = computed(() =>
  referenceOptions.value.find(o => o.key === selectedRefKey.value) ?? referenceOptions.value[0] ?? null,
);

const seedCheck = computed(() => {
  if (!seedText.value.trim()) return { ok: true as const, value: null as number | null };
  const n = Number(seedText.value.trim());
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const canSubmit = computed(() =>
  Boolean(regenerateTarget.value)
  && !submitting.value
  && !loadingMeta.value
  && Boolean(prompt.value.trim())
  && seedCheck.value.ok
  && (mode.value === "krea" || Boolean(selectedRef.value)),
);

function modeLabel(m: string): string {
  if (m === "krea") return "Krea2 文生图";
  if (m === "qwen") return "Qwen 图生图";
  if (m === "refine") return "建档精修";
  if (m === "storyboard") return "Qwen 分镜";
  return m;
}

function pickDefaultRefKey(target: { folder: string; filename: string }, imageMeta: ImageMetadata | null): string {
  const opts = referenceOptions.value;
  if (!opts.length) return "";
  if (imageMeta?.referenceFile) {
    const parsed = splitRelativeRef(imageMeta.referenceFile, target.folder);
    const exact = opts.find(
      o => o.folder === parsed.folder && o.filename.toLowerCase() === parsed.filename.toLowerCase(),
    );
    if (exact) return exact.key;
  }
  if (target.filename.toLowerCase() !== "1.png") {
    const one = opts.find(o => o.folder === target.folder && o.filename.toLowerCase() === "1.png");
    if (one) return one.key;
  }
  const self = opts.find(o => o.folder === target.folder && o.filename === target.filename);
  return self?.key ?? opts[0]!.key;
}

function switchMode(next: "qwen" | "krea") {
  if (mode.value === next) return;
  mode.value = next;
  const schema = bootstrap.value?.workflows[next];
  const base = defaultParams(schema);
  const originalWasSame = (next === "krea" && meta.value?.mode === "krea")
    || (next === "qwen" && meta.value?.mode !== "krea" && Boolean(meta.value?.mode));
  params.value = originalWasSame && meta.value?.params ? { ...base, ...meta.value.params } : base;
}

function rollSeed() {
  seedText.value = String(Math.floor(Math.random() * 1_000_000_000_000));
}

let reqToken = 0;
watch(regenerateTarget, async target => {
  if (!target) {
    meta.value = null;
    loadingMeta.value = false;
    return;
  }
  const token = ++reqToken;
  loadingMeta.value = true;
  meta.value = null;
  mode.value = "qwen";
  prompt.value = "";
  negative.value = bootstrap.value?.defaults.negative ?? "";
  showNeg.value = false;
  sizeVal.value = "1024x1024";
  seedText.value = "";
  replaceOriginal.value = true;
  params.value = defaultParams(bootstrap.value?.workflows.qwen);
  selectedRefKey.value = pickDefaultRefKey(target, null);

  try {
    const res = await studioApi.getMeta(target.root, target.folder, target.filename);
    if (token !== reqToken) return;
    meta.value = res;
    const nextMode: "qwen" | "krea" = res.mode === "krea" ? "krea" : "qwen";
    mode.value = nextMode;
    prompt.value = res.prompt ?? "";
    negative.value = res.negative ?? (bootstrap.value?.defaults.negative ?? "");
    sizeVal.value = pickClosestSize(res.width, res.height);
    const schema = bootstrap.value?.workflows[nextMode];
    params.value = res.params ? { ...defaultParams(schema), ...res.params } : defaultParams(schema);
    selectedRefKey.value = pickDefaultRefKey(target, res);
  } catch {
    if (token !== reqToken) return;
    selectedRefKey.value = pickDefaultRefKey(target, null);
  } finally {
    if (token === reqToken) loadingMeta.value = false;
  }
});

async function handleSubmit() {
  const target = regenerateTarget.value;
  if (!target || !canSubmit.value) return;
  const [width, height] = sizeVal.value.split("x").map(Number);
  if (!width || !height) return;

  const replaceSourceFilename = replaceOriginal.value && !isOriginalPng.value ? target.filename : undefined;
  const seed = seedCheck.value.value;
  submitting.value = true;
  try {
    if (mode.value === "krea") {
      const jobEntry: Record<string, unknown> = {
        prompt: prompt.value.trim(),
        filename: targetPngFilename.value,
        width,
        height,
      };
      if (seed !== null) jobEntry.seed = seed;
      await enqueueBatch({
        mode: "krea",
        root: target.root,
        targetFolder: target.folder,
        replaceOriginal: replaceOriginal.value,
        ...(replaceSourceFilename ? { replaceSourceFilename } : {}),
        jobs: [jobEntry],
        width,
        height,
        filename: targetPngFilename.value,
        seed,
        variations: 1,
        approvalPolicy: "none",
        params: params.value,
        title: `改词重绘 · ${displayPath.value}`,
      });
    } else {
      const refOpt = selectedRef.value!;
      await enqueueBatch({
        mode: "qwen",
        root: target.root,
        referenceFolder: refOpt.folder,
        reference: refOpt.filename,
        names: [target.folder],
        replaceOriginal: replaceOriginal.value,
        ...(replaceSourceFilename ? { replaceSourceFilename } : {}),
        prompt: prompt.value.trim(),
        negative: negative.value,
        width,
        height,
        filename: targetPngFilename.value,
        seed,
        variations: 1,
        approvalPolicy: "none",
        params: params.value,
        title: `改词重绘 · ${displayPath.value}`,
      });
    }
    pushToast({ kind: "success", text: `已将「${displayPath.value}」重绘任务加入队列` });
    const viewingSame = lightbox.value?.items[lightbox.value.index];
    if (viewingSame && viewingSame.folder === target.folder && viewingSame.filename === target.filename) {
      closeLightbox();
    }
    closeRegenerateImage();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submitting.value = false;
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape" && regenerateTarget.value && !submitting.value) {
    e.preventDefault();
    closeRegenerateImage();
  }
}

onMounted(() => window.addEventListener("keydown", onKeyDown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));
</script>

<style lang="scss" scoped>
.modalBackdrop.regenImageBackdrop {
  z-index: 2085;
}

.regenImageModal {
  width: min(640px, 95vw);

  .regenHeadLeft {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;

    .targetLabel {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12.5px;
    }
  }

  .regenImageBody {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .previewRow {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 10px;
      border: 1px solid var(--studioBorder);
      border-radius: var(--studioRadius);
      background: var(--studioBgElevated);

      .previewThumb {
        width: 72px;
        height: 72px;
        border-radius: var(--studioRadiusSm);
        object-fit: cover;
        background: var(--studioBgImage);
        flex-shrink: 0;
      }

      .previewMeta {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        font-size: 12px;

        .previewHeadLine {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }
      }
    }

    .modeSizeRow {
      align-items: end;
    }

    .seedQuickBtns {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .replaceCheckRow {
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      font-size: 12.5px;

      .replaceCheckbox {
        width: 15px;
        height: 15px;
        accent-color: var(--studioAccent);
        flex-shrink: 0;
      }
    }
  }
}
</style>
