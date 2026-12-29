<template>
  <div class="drawerScroll">
    <h3ModelStatus v-if="video" :key="bootstrap?.server" @ready="modelsReady = $event" />
    <slot name="extraHeader" />

    <div v-if="missingWarning" class="missingWarningBox">
      <span class="errorText">{{ missingWarning }}</span>
      <button
        v-if="hasRemoveMissing"
        type="button"
        class="studioBtn btnSm btnDanger"
        @click="emit('removeMissing')"
      >
        移除缺图项
      </button>
    </div>

    <div class="fieldGroup">
      <div class="fieldLabel">
        <span>提示词配方</span>
        <div class="recipeActionRow">
          <button
            type="button"
            class="studioBtn btnSm btnGhost"
            :disabled="!prompt.trim()"
            @click="openSaveModal"
          >
            <icon-device-floppy :size="12" />
            存配方
          </button>
          <button
            v-if="selectedRecipeId"
            type="button"
            class="studioBtn btnSm btnGhost"
            @click="handleDeleteRecipe"
          >
            <icon-trash :size="12" />
          </button>
        </div>
      </div>
      <select class="studioSelect" :value="selectedRecipeId" @change="applyRecipe(($event.target as HTMLSelectElement).value)">
        <option value="">{{ video ? "自定义视频提示词" : "默认头像提示词" }}</option>
        <option v-for="r in availableRecipes" :key="r.id" :value="r.id">
          {{ r.name }}{{ r.defaultFilename ? ` (${r.defaultFilename})` : "" }}
        </option>
      </select>
    </div>

    <div class="fieldGroup">
      <div class="fieldLabel">
        <span>{{ video ? "动作与镜头 · H3 提示词" : "正向提示词" }}</span>
        <span class="mutedText num">{{ prompt.length }} 字</span>
        <promptGenerator v-model="prompt" :mode="scope" :seconds="Number(params.seconds)" />
      </div>
      <textarea
        v-model="prompt"
        class="studioTextarea"
        rows="6"
        :placeholder="video ? '例如：人物缓缓转向镜头，微笑，镜头平稳推近。' : '描述希望对参考人物进行的表情、姿势、服装或风格调整'"
      />
    </div>

    <div v-if="!video" class="collapsible">
      <button type="button" class="collapsibleHead" @click="showNeg = !showNeg">
        <span>反向提示词</span>
        <span class="mutedText">{{ negative.trim() ? `${negative.length} 字` : "未填写" }}</span>
      </button>
      <div v-if="showNeg" class="collapsibleBody">
        <textarea
          v-model="negative"
          class="studioTextarea"
          rows="4"
          placeholder="填写需要避免的特征，可留空"
        />
      </div>
    </div>

    <div class="gridTwo">
      <div class="fieldGroup">
        <span class="fieldLabel">输出尺寸</span>
        <select v-model="sizeVal" class="studioSelect">
          <optgroup v-for="group in groupedSizes" :key="group.label" :label="group.label">
            <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
              {{ w }} × {{ h }}
            </option>
          </optgroup>
        </select>
      </div>

      <div class="fieldGroup">
        <span class="fieldLabel">审核策略</span>
        <select v-model="approvalPolicy" class="studioSelect">
          <option value="first">首{{ unit }}审核后继续</option>
          <option value="none">全自动连续执行</option>
          <option value="every">逐{{ unit }}审核确认</option>
        </select>
      </div>
    </div>

    <div class="gridTwo">
      <div class="fieldGroup">
        <span class="fieldLabel">固定种子（留空随机）</span>
        <input v-model="seedText" class="studioInput mono" placeholder="随机" />
        <span v-if="!seedCheck.ok" class="errorText">{{ seedCheck.message }}</span>
      </div>

      <div v-if="mode !== 'refine'" class="fieldGroup">
        <span class="fieldLabel">{{ video ? "每人物视频数" : "每人物抽卡张数" }}</span>
        <select v-model.number="variations" class="studioSelect">
          <option v-for="n in [1, 2, 3, 4, 6, 8]" :key="n" :value="n">
            {{ n }} {{ unit }} {{ n > 1 ? "(不同种子)" : "" }}
          </option>
        </select>
      </div>
    </div>

    <paramsForm
      v-if="schema"
      :schema="schema"
      :values="params"
      :defaultOpen="video"
      @change="params = $event"
    />

    <div class="fieldGroup">
      <div class="fieldLabel">
        <span>保存文件名</span>
        <button type="button" class="studioBtn btnSm btnGhost" @click="filename = defaultFilename">
          默认
        </button>
      </div>
      <input
        ref="filenameRef"
        v-model="filename"
        class="studioInput mono"
        :placeholder="`例如：${defaultFilename}`"
      />
      <div class="tokenRow">
        <button v-if="mode !== 'refine'" type="button" class="studioChip" @click="insertToken('{文件夹}')">
          + 文件夹
        </button>
        <button type="button" class="studioChip" @click="insertToken('{时间}')">
          + 时间
        </button>
      </div>
      <span v-if="filenameCheck.ok" class="mutedText mono">示例：{{ filenameCheck.preview }}（重名自动编号）</span>
      <span v-else class="errorText">{{ filenameCheck.message }}</span>
    </div>
  </div>

  <div class="drawerFooter">
    <div class="footerSummary">
      <strong class="num">
        {{ totalTasks }} {{ unit }} · {{ width }}×{{ height }}{{ video ? ` · ${params.seconds} 秒` : "" }}
      </strong>
      <span v-if="video" class="mutedText">MP4 · 24 fps</span>
      <span v-else-if="referenceLabel" class="mutedText">参考：{{ referenceLabel }}</span>
    </div>
    <button
      type="button"
      class="studioBtn btnPrimary btnLg submitButton"
      :disabled="!canSubmit"
      @click="handleSubmit"
    >
      <icon-sparkles v-if="submitting" :size="16" />
      <icon-player-play v-else :size="15" />
      {{ submitButtonText }}
    </button>
  </div>

  <div v-if="saveModalOpen" class="modalBackdrop" @click="saveModalOpen = false">
    <form class="modalBox" @click.stop @submit.prevent="handleSaveRecipe">
      <div class="modalHead">保存为 {{ video ? "H3 图生视频" : "Qwen 图生图" }}配方</div>
      <div class="modalBody saveModalBody">
        <p class="mutedText modalHint">
          会同时保存提示词、默认文件名（<span class="mono">{{ filename }}</span>）、输出尺寸（{{ width }}×{{ height }}）和当前高级工作流参数。
        </p>
        <div class="fieldGroup">
          <span class="fieldLabel">配方名称</span>
          <input
            v-model="recipeName"
            class="studioInput"
            maxlength="64"
            :placeholder="video ? '例如：转身回望' : '例如：惊讶、坐姿、证件照'"
            autofocus
          />
        </div>
      </div>
      <div class="modalFoot">
        <button type="button" class="studioBtn" @click="saveModalOpen = false">取消</button>
        <button type="submit" class="studioBtn btnPrimary" :disabled="savingRecipe || !recipeName.trim()">
          {{ savingRecipe ? "保存中…" : "保存配方" }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { IconDeviceFloppy, IconPlayerPlay, IconSparkles, IconTrash } from "@tabler/icons-vue";
import { studioApi } from "../api";
import { defaultQwenName, previewOutputName, videoName } from "../naming";
import type { ApprovalPolicy, Recipe, WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";
import h3ModelStatus from "./h3ModelStatus.vue";
import paramsForm from "./paramsForm.vue";
import promptGenerator from "./promptGenerator.vue";

export interface ReferenceSubmitPayload {
  prompt: string;
  negative: string;
  width: number;
  height: number;
  filename: string;
  seed: number | null;
  variations: number;
  approvalPolicy: ApprovalPolicy;
  params: Record<string, boolean | number>;
  title?: string;
}

const props = withDefaults(defineProps<{
  mode: "qwen" | "refine" | "h3";
  selectedCount: number;
  sampleFolder: string;
  referenceLabel?: string;
  checkingReferences?: boolean;
  missingWarning?: string | null;
  hasRemoveMissing?: boolean;
  submitting: boolean;
}>(), {
  checkingReferences: false,
  missingWarning: null,
  hasRemoveMissing: false,
});

const emit = defineEmits<{
  submit: [payload: ReferenceSubmitPayload];
  removeMissing: [];
}>();

const { bootstrap, recipes, setRecipes, reuseDraft, consumeReuseDraft, pushToast } = useStudio();

function buildDefaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  return out;
}

const video = computed(() => props.mode === "h3");
const unit = computed(() => (video.value ? "条" : "张"));
const scope = computed(() => (video.value ? "h3" : "qwen") as "h3" | "qwen");
const availableRecipes = computed(() => recipes.value.filter(r => r.scope === scope.value));
const schema = computed(() => bootstrap.value?.workflows[scope.value]);
const defaultSize = computed(() => schema.value?.sizes?.[0]?.join("x") ?? "1024x1024");
const defaultFilename = computed(() => (video.value ? "视频_{时间}" : props.mode === "refine" ? "2" : defaultQwenName));
const storagePrefix = computed(() => `avatarStudio.${props.mode}.`);

const modelsReady = ref(!video.value);
const selectedRecipeId = ref("");
const prompt = ref(localStorage.getItem(`${storagePrefix.value}prompt`) || (video.value ? "" : bootstrap.value?.defaults.prompt || ""));
const negative = ref(video.value ? "" : (localStorage.getItem(`${storagePrefix.value}negative`) ?? bootstrap.value?.defaults.negative ?? ""));
const sizeVal = ref(localStorage.getItem(`${storagePrefix.value}size`) || defaultSize.value);
const filename = ref(localStorage.getItem(`${storagePrefix.value}filename`) || defaultFilename.value);
const seedText = ref("");
const variations = ref(1);
const approvalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const params = ref<Record<string, boolean | number>>(buildDefaultParams(schema.value));
const showNeg = ref(false);
const saveModalOpen = ref(false);
const recipeName = ref("");
const savingRecipe = ref(false);
const filenameRef = ref<HTMLInputElement | null>(null);

watch(
  [bootstrap, schema],
  () => {
    if (!video.value && bootstrap.value && !prompt.value) {
      prompt.value = bootstrap.value.defaults.prompt;
      negative.value = bootstrap.value.defaults.negative;
    }
    if (schema.value && !Object.keys(params.value).length) {
      params.value = buildDefaultParams(schema.value);
    }
  },
  { immediate: true },
);

watch(
  reuseDraft,
  draft => {
    if (props.mode === "qwen" && draft && draft.targetTab === "library") {
      prompt.value = draft.prompt;
      if (draft.negative !== undefined) negative.value = draft.negative;
      if (draft.width && draft.height) sizeVal.value = `${draft.width}x${draft.height}`;
      if (draft.seed !== undefined && draft.seed !== null) seedText.value = String(draft.seed);
      if (draft.params && schema.value) params.value = { ...buildDefaultParams(schema.value), ...draft.params };
      consumeReuseDraft();
      pushToast({ kind: "info", text: "已载入该图片的提示词与生成参数" });
    }
  },
  { immediate: true },
);

watch(prompt, val => localStorage.setItem(`${storagePrefix.value}prompt`, val));
watch(negative, val => { if (!video.value) localStorage.setItem(`${storagePrefix.value}negative`, val); });
watch(sizeVal, val => localStorage.setItem(`${storagePrefix.value}size`, val));
watch(filename, val => localStorage.setItem(`${storagePrefix.value}filename`, val));

function applyRecipe(id: string) {
  selectedRecipeId.value = id;
  if (!id) {
    if (video.value) {
      prompt.value = "";
    } else if (bootstrap.value) {
      prompt.value = bootstrap.value.defaults.prompt;
      negative.value = bootstrap.value.defaults.negative;
    }
    if (schema.value) params.value = buildDefaultParams(schema.value);
    return;
  }
  const found = availableRecipes.value.find(r => r.id === id);
  if (!found) return;
  prompt.value = found.prompt;
  if (!video.value) negative.value = found.negative;
  if (found.defaultFilename && props.mode !== "refine") filename.value = found.defaultFilename;
  if (found.defaultWidth && found.defaultHeight) sizeVal.value = `${found.defaultWidth}x${found.defaultHeight}`;
  if (found.params && schema.value) params.value = { ...buildDefaultParams(schema.value), ...found.params };
}

const currentRecipeName = computed(() => availableRecipes.value.find(r => r.id === selectedRecipeId.value)?.name);

function openSaveModal() {
  recipeName.value = currentRecipeName.value || "";
  saveModalOpen.value = true;
}

async function handleSaveRecipe() {
  const name = recipeName.value.trim();
  if (!name) return;
  savingRecipe.value = true;
  try {
    const res = await studioApi.saveRecipe({
      name,
      scope: scope.value,
      prompt: prompt.value,
      negative: negative.value,
      defaultFilename: filename.value.trim(),
      defaultWidth: width.value,
      defaultHeight: height.value,
      params: params.value,
    });
    setRecipes(res.recipes);
    selectedRecipeId.value = res.saved.id;
    saveModalOpen.value = false;
    pushToast({ kind: "success", text: `已保存配方「${name}」（含文件名与参数）` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingRecipe.value = false;
  }
}

async function handleDeleteRecipe() {
  const found: Recipe | undefined = availableRecipes.value.find(r => r.id === selectedRecipeId.value);
  if (!found) return;
  const ok = await ElMessageBox.confirm(`确定删除配方「${found.name}」？`, "删除配方", {
    confirmButtonText: "删除",
    cancelButtonText: "取消",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;
  try {
    const res = await studioApi.deleteRecipe(found.id);
    setRecipes(res.recipes);
    selectedRecipeId.value = "";
    pushToast({ kind: "info", text: `已删除配方「${found.name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function insertToken(token: string) {
  const input = filenameRef.value;
  if (!input) {
    filename.value += token;
    return;
  }
  const start = input.selectionStart ?? filename.value.length;
  const end = input.selectionEnd ?? filename.value.length;
  filename.value = filename.value.slice(0, start) + token + filename.value.slice(end);
  void nextTick(() => {
    input.focus();
    input.setSelectionRange(start + token.length, start + token.length);
  });
}

const width = computed(() => Number(sizeVal.value.split("x")[0]) || 1024);
const height = computed(() => Number(sizeVal.value.split("x")[1]) || 1024);

const filenameCheck = computed(() => {
  try {
    const out = (video.value ? videoName : previewOutputName)(filename.value, props.sampleFolder || "1");
    if (props.mode === "refine" && out.toLowerCase() === "1.png") {
      return { ok: false as const, message: "1.png 用于保存原图，请使用其他文件名" };
    }
    return { ok: true as const, preview: `${props.sampleFolder || "1"}/${out}` };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "文件名无效" };
  }
});

const seedCheck = computed(() => {
  if (!seedText.value.trim()) return { ok: true as const, value: null as number | null };
  const n = Number(seedText.value.trim());
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const totalTasks = computed(() => props.selectedCount * (props.mode === "refine" ? 1 : variations.value));

const canSubmit = computed(() =>
  !props.submitting
  && modelsReady.value
  && !props.checkingReferences
  && props.selectedCount > 0
  && !props.missingWarning
  && Boolean(prompt.value.trim())
  && filenameCheck.value.ok
  && seedCheck.value.ok,
);

const groupedSizes = computed(() => {
  const all = schema.value?.sizes ?? bootstrap.value?.sizes ?? [[1024, 1024]];
  return [
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖图", items: all.filter(([w, h]) => w < h) },
    { label: "横图", items: all.filter(([w, h]) => w > h) },
  ];
});

const submitButtonText = computed(() => {
  if (props.submitting) return "正在加入队列…";
  if (totalTasks.value > 1 && approvalPolicy.value === "first") {
    return `加入队列（首${unit.value}审核 · 共 ${totalTasks.value} ${unit.value}）`;
  }
  return `加入执行队列（${totalTasks.value} ${unit.value}）`;
});

function handleSubmit() {
  emit("submit", {
    prompt: prompt.value,
    negative: negative.value,
    width: width.value,
    height: height.value,
    filename: filename.value,
    seed: seedCheck.value.value,
    variations: props.mode === "refine" ? 1 : variations.value,
    approvalPolicy: approvalPolicy.value,
    params: params.value,
    title: currentRecipeName.value
      ? `${video.value ? "H3 图生视频" : props.mode === "refine" ? "建档精修" : "Qwen"} · ${currentRecipeName.value} (${totalTasks.value} ${unit.value})`
      : undefined,
  });
}
</script>

<style lang="scss" scoped>
.missingWarningBox {
  padding: 9px 11px;
  border-radius: var(--studioRadius);
  background: var(--studioDangerSoft);
  border: 1px solid var(--el-color-danger-light-5);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.recipeActionRow {
  display: flex;
  gap: 4px;
}

.footerSummary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12.5px;
}

.submitButton {
  width: 100%;
}

.saveModalBody {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .modalHint {
    margin: 0;
  }
}
</style>
