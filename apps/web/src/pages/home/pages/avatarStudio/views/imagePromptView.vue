<template>
  <div class="imagePromptPage">
    <div class="toolbar imagePromptTopbar">
      <div class="topbarTitle">
        <icon-photo-search :size="15" />
        <strong>根据图片解析提示词</strong>
        <span class="mutedText">默认生成以「图片1」为人物、放入图片场景的提示词，支持拖拽/粘贴/人物库选图</span>
      </div>

      <div class="topbarRight">
        <button
          type="button"
          class="studioBtn btnSm"
          :title="bootstrap?.aiConfig.endpoint || '配置视觉解析 AI 接口与模型'"
          @click="openAiConfigModal"
        >
          <span class="aiDot" :class="bootstrap?.aiKeyConfigured ? 'ready' : 'missing'" />
          <span class="mono aiModelLabel">{{ bootstrap?.aiConfig.model || "未配置模型" }}</span>
          <icon-settings :size="13" />
          API 配置
        </button>
      </div>
    </div>

    <div class="imagePromptBody">
      <section
        class="cardPanel sourcePanel"
        :class="{ dropActive: dragOver }"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div class="panelHead">
          <div class="panelTitleGroup">
            <strong>1. 选择或拖入参考图片</strong>
            <span v-if="sourceImage" class="studioTag">
              {{ sourceImage.kind === "workspace" ? "人物库" : "本地上传" }}
            </span>
          </div>
          <div class="panelActions">
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="analyzing || checkingUpload"
              @click="pickerOpen = true"
            >
              <icon-photo-plus :size="13" />
              从人物库选图
            </button>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="analyzing || checkingUpload"
              @click="uploadInputRef?.click()"
            >
              <icon-upload :size="13" />
              本地上传
            </button>
            <button
              v-if="sourceImage"
              type="button"
              class="studioBtn btnSm btnGhost"
              :disabled="analyzing"
              @click="clearSourceImage"
            >
              <icon-x :size="13" />
              清空
            </button>
          </div>
        </div>

        <div
          v-if="!sourceImage"
          class="uploadDropZone"
          role="button"
          tabindex="0"
          @click="uploadInputRef?.click()"
          @keydown.enter.prevent="uploadInputRef?.click()"
          @keydown.space.prevent="uploadInputRef?.click()"
        >
          <icon-photo-scan :size="36" class="dropIcon" />
          <strong>{{ dragOver ? "松开鼠标加载图片" : "点击上传、拖拽图片到此，或按 Ctrl+V 粘贴图片" }}</strong>
          <span class="mutedText">支持 PNG、JPEG、WebP（最大 16 MB），也可点击右上角从人物库选择</span>
        </div>

        <div v-else class="previewStage">
          <img :src="sourceImageUrl" :alt="sourceImageLabel" class="previewImg" />
          <div class="previewCaption">
            <span class="mono previewName" :title="sourceImageLabel">{{ sourceImageLabel }}</span>
            <span class="mutedText">拖入新图片可直接替换</span>
          </div>
        </div>

        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>补充要求（可选）</span>
            <span class="mutedText num">{{ requirement.length }} / 4000</span>
          </div>
          <textarea
            v-model="requirement"
            class="studioTextarea"
            rows="3"
            maxlength="4000"
            :readonly="analyzing"
            placeholder="可选填写额外调整，例如：保留图片1原来的衣服只迁移场景和动作、改成柔和暖色夜景、或输出英文提示词…（Ctrl+Enter 开始解析）"
            @keydown.ctrl.enter.prevent="handleAnalyze"
            @keydown.meta.enter.prevent="handleAnalyze"
          />
        </div>

        <div class="analyzeFoot">
          <span v-if="analyzing" class="mutedText num">
            正在调用视觉模型解析图片… 已耗时 {{ formatDuration(analyzeElapsedMs) }}
          </span>
          <span v-else-if="analyzeError" class="errorText">
            {{ analyzeError }}<template v-if="lastAnalyzeDurationMs !== null">（耗时 {{ formatDuration(lastAnalyzeDurationMs) }}）</template>
          </span>
          <span v-else class="mutedText">
            提示：请确保当前配置的模型支持图片输入（如 GPT-4o / Gemini / Qwen-VL / Claude 等）。
          </span>

          <div class="analyzeBtns">
            <button v-if="analyzing" type="button" class="studioBtn btnDanger" @click="stopAnalyze">
              <icon-player-stop :size="14" />
              停止解析
            </button>
            <button
              v-else
              type="button"
              class="studioBtn btnPrimary btnLg"
              :disabled="!sourceImage || checkingUpload"
              @click="handleAnalyze"
            >
              <icon-wand :size="15" />
              {{ resultPrompt.trim() ? "重新解析提示词" : "解析提示词" }}
            </button>
          </div>
        </div>
      </section>

      <section class="rightColumn">
        <div class="cardPanel sysPromptCard">
          <div class="panelHead">
            <div class="panelTitleGroup">
              <strong>系统提示词</strong>
              <span v-if="isUsingCustomDefaultSys" class="studioTag accent">已设自定义默认</span>
              <span v-else class="studioTag">内置默认（图1人物 + 图场景）</span>
            </div>
            <div class="panelActions">
              <button type="button" class="studioBtn btnSm" @click="showSysPrompt = !showSysPrompt">
                {{ showSysPrompt ? "收起系统词" : "自定义系统词" }}
              </button>
            </div>
          </div>

          <div v-if="showSysPrompt" class="sysPromptBody">
            <div class="sysPromptToolbar">
              <select
                class="studioSelect sysRecipeSelect"
                :value="selectedSysRecipeId"
                @change="applySysRecipe(($event.target as HTMLSelectElement).value)"
              >
                <option value="">
                  {{ isUsingCustomDefaultSys ? "默认识图系统词（自定义）" : "默认识图系统词（内置）" }}
                </option>
                <option v-for="r in sysRecipes" :key="r.id" :value="r.id">{{ r.name }}</option>
              </select>
              <button
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="savingDefaultSys || !systemPrompt.trim() || (isUsingCustomDefaultSys && isCurrentSysDefault)"
                title="将当前系统提示词保存为默认识图系统词"
                @click="saveDefaultSysPrompt"
              >
                <icon-star-filled v-if="isUsingCustomDefaultSys && isCurrentSysDefault" :size="12" />
                <icon-device-floppy v-else :size="12" />
                {{ savingDefaultSys ? "保存中…" : (isUsingCustomDefaultSys && isCurrentSysDefault ? "已是默认" : "设为默认") }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="savingDefaultSys"
                @click="resetSysPrompt"
              >
                {{ isUsingCustomDefaultSys ? "恢复内置默认" : "恢复默认" }}
              </button>
              <button type="button" class="studioBtn btnSm" @click="saveSysPromptRecipe">
                <icon-device-floppy :size="12" />
                存为配方
              </button>
            </div>
            <textarea
              v-model="systemPrompt"
              class="studioTextarea sysTextarea"
              rows="7"
              placeholder="自定义图片解析系统提示词…"
            />
          </div>
          <span v-else class="mutedText sysPreviewLine" :title="systemPrompt">
            {{ systemPrompt }}
          </span>
        </div>

        <div class="cardPanel resultCard">
          <div class="panelHead">
            <div class="panelTitleGroup">
              <strong>2. 解析结果提示词</strong>
              <span class="mutedText num">{{ resultPrompt.length }} 字</span>
              <span v-if="analyzing" class="studioTag info num">
                已耗时 {{ formatDuration(analyzeElapsedMs) }}
              </span>
              <span v-else-if="lastAnalyzeDurationMs !== null" class="studioTag accent num">
                耗时 {{ formatDuration(lastAnalyzeDurationMs) }}
              </span>
            </div>
            <div class="panelActions">
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="!resultPrompt.trim()"
                @click="copyResult"
              >
                <icon-copy :size="13" />
                复制
              </button>
            </div>
          </div>

          <textarea
            v-model="resultPrompt"
            class="studioTextarea resultTextarea"
            :readonly="analyzing"
            placeholder="左侧上传或选择图片后点击「解析提示词」，解析结果将显示在此处，可直接编辑或一键发送到人物库 Qwen 图生图。"
          />

          <div class="resultFooter">
            <button
              type="button"
              class="studioBtn btnPrimary"
              :disabled="!resultPrompt.trim() || analyzing"
              @click="applyToLibrary"
            >
              <icon-send :size="13" />
              应用到人物库 (Qwen 图生图)
            </button>
            <button
              type="button"
              class="studioBtn"
              :disabled="!resultPrompt.trim() || analyzing"
              @click="applyToCreate"
            >
              <icon-sparkles :size="13" />
              应用到文生图 (Krea2)
            </button>
          </div>
        </div>
      </section>
    </div>

    <input
      ref="uploadInputRef"
      type="file"
      hidden
      accept="image/png,image/jpeg,image/webp"
      @change="handleUploadChange"
    />

    <workspaceImagePicker
      :open="pickerOpen"
      @close="pickerOpen = false"
      @select="handleWorkspacePicked"
    />

    <div
      v-if="aiModalOpen"
      class="modalBackdrop"
      role="dialog"
      aria-modal="true"
      aria-label="配置提示词生成器 API 与模型"
      @click="aiModalOpen = false"
    >
      <form class="modalBox aiConfigModal" @click.stop @submit.prevent="handleSaveAiConfig">
        <div class="modalHead">
          <span>AI 接口与视觉模型配置</span>
          <button type="button" class="studioBtn btnSm btnIcon btnGhost" aria-label="关闭" @click="aiModalOpen = false">
            <icon-x :size="16" />
          </button>
        </div>
        <div class="modalBody aiConfigBody">
          <span class="mutedText">与「分镜创作」「提示词生成器」共享同一套 OpenAI 兼容配置，识图需选择支持图片输入的模型。</span>

          <div class="fieldGroup">
            <span class="fieldLabel">Chat Completions 接口地址</span>
            <input v-model="aiForm.endpoint" class="studioInput mono" placeholder="https://api.openai.com/v1" />
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>模型名称</span>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="loadingModels || !aiForm.endpoint.trim()"
                @click="handleFetchModels"
              >
                <icon-refresh :size="12" :class="{ spin: loadingModels }" />
                {{ loadingModels ? "获取中…" : "获取模型" }}
              </button>
            </div>
            <input
              v-model="aiForm.model"
              class="studioInput mono"
              list="imagePromptAiModels"
              placeholder="输入或选择支持视觉的模型 ID"
            />
            <datalist id="imagePromptAiModels">
              <option v-for="m in remoteModels" :key="m" :value="m" />
            </datalist>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>API Key（留空保留已保存密钥）</span>
              <button type="button" class="studioBtn btnSm btnGhost" @click="handleClearAiKey">清除自定义 Key</button>
            </div>
            <input
              v-model="aiForm.apiKey"
              class="studioInput mono"
              type="password"
              autocomplete="off"
              placeholder="输入新密钥以覆盖保存"
            />
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">Temperature ({{ aiForm.temperature.toFixed(2) }})</span>
            <input v-model.number="aiForm.temperature" type="range" min="0" max="1.5" step="0.05" class="tempRange" />
          </div>
        </div>
        <div class="modalFoot">
          <button type="button" class="studioBtn" @click="aiModalOpen = false">取消</button>
          <button type="submit" class="studioBtn btnPrimary" :disabled="savingAi">
            <icon-device-floppy :size="14" />
            {{ savingAi ? "保存中…" : "保存配置" }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconCopy,
  IconDeviceFloppy,
  IconPhotoPlus,
  IconPhotoScan,
  IconPhotoSearch,
  IconPlayerStop,
  IconRefresh,
  IconSend,
  IconSettings,
  IconSparkles,
  IconStarFilled,
  IconUpload,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { writeClipboardText } from "@/lib/clipboard";
import { fileToBase64, studioApi } from "../api";
import workspaceImagePicker, { type PickedWorkspaceImage } from "../components/workspaceImagePicker.vue";
import { formatDuration } from "../naming";
import { useStudio } from "../useStudio";

type SourceImage =
  | { kind: "upload"; file: File; previewUrl: string; filename: string }
  | { kind: "workspace"; root: string; folder: string; filename: string; url: string };

const {
  bootstrap,
  tab,
  currentRoot,
  recipes,
  setRecipes,
  applyBootstrap,
  applyAiProfile,
  triggerReuseDraft,
  pushToast,
} = useStudio();

const sourceImage = ref<SourceImage | null>(null);
const dragOver = ref(false);
const checkingUpload = ref(false);
const uploadInputRef = ref<HTMLInputElement | null>(null);
const pickerOpen = ref(false);

const requirement = ref("");
const resultPrompt = ref("");
const showSysPrompt = ref(false);
const selectedSysRecipeId = ref("");
const systemPrompt = ref("");
const savingDefaultSys = ref(false);

const analyzing = ref(false);
const analyzeElapsedMs = ref(0);
const lastAnalyzeDurationMs = ref<number | null>(null);
const analyzeError = ref("");
const analyzeAbort = shallowRef<AbortController>();
let analyzeTimer: number | null = null;

const aiModalOpen = ref(false);
const savingAi = ref(false);
const loadingModels = ref(false);
const remoteModels = ref<string[]>([]);
const aiForm = reactive({
  endpoint: "",
  model: "",
  temperature: 0.85,
  apiKey: "",
});

const sysRecipes = computed(() => recipes.value.filter(r => r.scope === "ai_system"));
const savedDefaultSys = computed(() => bootstrap.value?.imageAnalyzeSystemPrompt ?? null);
const effectiveDefaultSys = computed(
  () => savedDefaultSys.value || bootstrap.value?.defaultImageAnalyzeSystemPrompt || "",
);
const isUsingCustomDefaultSys = computed(() => Boolean(savedDefaultSys.value));
const isCurrentSysDefault = computed(
  () => Boolean(systemPrompt.value.trim()) && systemPrompt.value === effectiveDefaultSys.value,
);

const sourceImageUrl = computed(() => {
  const img = sourceImage.value;
  if (!img) return "";
  return img.kind === "upload" ? img.previewUrl : img.url;
});

const sourceImageLabel = computed(() => {
  const img = sourceImage.value;
  if (!img) return "";
  if (img.kind === "upload") return img.filename;
  return img.folder === "." ? img.filename : `${img.folder}/${img.filename}`;
});

watch(
  bootstrap,
  data => {
    if (!data) return;
    if (!systemPrompt.value) {
      systemPrompt.value = data.imageAnalyzeSystemPrompt || data.defaultImageAnalyzeSystemPrompt || "";
    }
  },
  { immediate: true },
);

function revokeCurrentUpload() {
  if (sourceImage.value?.kind === "upload") {
    URL.revokeObjectURL(sourceImage.value.previewUrl);
  }
}

function clearSourceImage() {
  revokeCurrentUpload();
  sourceImage.value = null;
}

async function setUploadedFile(file: File) {
  if (analyzing.value || checkingUpload.value) return;
  const okExt = /\.(png|jpe?g|webp)$/i.test(file.name);
  const okMime = !file.type || /^image\/(png|jpeg|webp)$/.test(file.type);
  if ((!okExt && !file.type) || !okMime || (file.type && !/^image\/(png|jpeg|webp)$/.test(file.type))) {
    pushToast({ kind: "error", text: "图片仅支持 PNG、JPEG 和 WebP 格式" });
    return;
  }
  if (file.size > 16 * 1024 * 1024) {
    pushToast({ kind: "error", text: "单张图片不能超过 16 MB" });
    return;
  }
  checkingUpload.value = true;
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    const ext = file.type === "image/jpeg" ? ".jpg" : file.type === "image/webp" ? ".webp" : ".png";
    const safeName = file.name && /\.(png|jpe?g|webp)$/i.test(file.name) ? file.name : `paste_${Date.now()}${ext}`;
    revokeCurrentUpload();
    sourceImage.value = {
      kind: "upload",
      file,
      filename: safeName,
      previewUrl: URL.createObjectURL(file),
    };
  } catch {
    pushToast({ kind: "error", text: `无法读取图片「${file.name || "剪贴板图片"}」，请重新选择` });
  } finally {
    checkingUpload.value = false;
  }
}

async function handleUploadChange(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) await setUploadedFile(file);
}

function handleWorkspacePicked(picked: PickedWorkspaceImage) {
  revokeCurrentUpload();
  sourceImage.value = {
    kind: "workspace",
    root: currentRoot.value,
    folder: picked.folder,
    filename: picked.filename,
    url: picked.url,
  };
}

function hasFileTransfer(event: DragEvent): boolean {
  return Boolean(event.dataTransfer?.types.includes("Files"));
}

function onDragOver(event: DragEvent) {
  if (analyzing.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  dragOver.value = true;
}

function onDragLeave(event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null;
  if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
  dragOver.value = false;
}

async function onDrop(event: DragEvent) {
  dragOver.value = false;
  if (analyzing.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (file) await setUploadedFile(file);
}

function onPaste(event: ClipboardEvent) {
  if (tab.value !== "imagePrompt" || analyzing.value || checkingUpload.value || aiModalOpen.value) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        void setUploadedFile(file);
      }
      return;
    }
  }
}

function applySysRecipe(id: string) {
  selectedSysRecipeId.value = id;
  if (!id) {
    systemPrompt.value = effectiveDefaultSys.value;
    return;
  }
  const found = sysRecipes.value.find(r => r.id === id);
  if (found) systemPrompt.value = found.prompt;
}

async function saveDefaultSysPrompt() {
  const content = systemPrompt.value;
  if (!content.trim() || savingDefaultSys.value) return;
  if (content.length > 16000) {
    pushToast({ kind: "error", text: "系统提示词不能超过 16000 个字符" });
    return;
  }
  savingDefaultSys.value = true;
  try {
    const updated = await studioApi.updateSettings({ imageAnalyzeSystemPrompt: content });
    applyBootstrap(updated);
    selectedSysRecipeId.value = "";
    pushToast({ kind: "success", text: "已设为默认图析系统提示词" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingDefaultSys.value = false;
  }
}

async function resetSysPrompt() {
  if (isUsingCustomDefaultSys.value) {
    const ok = await ElMessageBox.confirm(
      "将清除自定义的默认识图系统提示词，并恢复为系统内置默认提示词，确定继续？",
      "恢复内置默认",
      {
        confirmButtonText: "恢复内置默认",
        cancelButtonText: "取消",
        type: "warning",
      },
    ).then(() => true, () => false);
    if (!ok) return;
    savingDefaultSys.value = true;
    try {
      const updated = await studioApi.updateSettings({ imageAnalyzeSystemPrompt: null });
      applyBootstrap(updated);
      selectedSysRecipeId.value = "";
      systemPrompt.value = updated.defaultImageAnalyzeSystemPrompt || "";
      pushToast({ kind: "info", text: "已恢复为内置默认图析系统提示词" });
    } catch (error) {
      pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      savingDefaultSys.value = false;
    }
    return;
  }
  selectedSysRecipeId.value = "";
  systemPrompt.value = bootstrap.value?.defaultImageAnalyzeSystemPrompt || "";
}

async function saveSysPromptRecipe() {
  if (!systemPrompt.value.trim()) return;
  const res = await ElMessageBox.prompt("输入图析系统提示词配方名称：", "保存系统词配方", {
    inputValue: "图析提示词系统指令",
    confirmButtonText: "保存",
    cancelButtonText: "取消",
  }).catch(() => null);
  const name = res?.value?.trim();
  if (!name) return;
  try {
    const saved = await studioApi.saveRecipe({
      name,
      scope: "ai_system",
      prompt: systemPrompt.value,
      isDefault: false,
    });
    setRecipes(saved.recipes);
    selectedSysRecipeId.value = saved.saved.id;
    pushToast({ kind: "success", text: `已保存配方「${name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function stopAnalyzeTimer() {
  if (analyzeTimer !== null) {
    window.clearInterval(analyzeTimer);
    analyzeTimer = null;
  }
}

function stopAnalyze() {
  analyzeAbort.value?.abort();
}

async function handleAnalyze() {
  const img = sourceImage.value;
  if (!img || analyzing.value || checkingUpload.value) return;

  const controller = new AbortController();
  analyzeAbort.value = controller;
  analyzing.value = true;
  analyzeError.value = "";
  const startedAt = performance.now();
  analyzeElapsedMs.value = 0;
  stopAnalyzeTimer();
  analyzeTimer = window.setInterval(() => {
    analyzeElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);

  try {
    const payload = img.kind === "upload"
      ? {
          uploadedImage: {
            filename: img.filename,
            contentBase64: await fileToBase64(img.file),
          },
          requirement: requirement.value.trim(),
          systemPrompt: systemPrompt.value.trim() || effectiveDefaultSys.value,
        }
      : {
          workspaceImage: {
            root: img.root || currentRoot.value || undefined,
            folder: img.folder,
            filename: img.filename,
          },
          requirement: requirement.value.trim(),
          systemPrompt: systemPrompt.value.trim() || effectiveDefaultSys.value,
        };
    if (controller.signal.aborted) return;
    const { prompt } = await studioApi.analyzeImagePrompt(payload, controller.signal);
    if (controller.signal.aborted) return;
    const elapsed = Math.round(performance.now() - startedAt);
    lastAnalyzeDurationMs.value = elapsed;
    resultPrompt.value = prompt;
    pushToast({ kind: "success", text: `图片提示词解析完成（耗时 ${formatDuration(elapsed)}）` });
  } catch (error) {
    lastAnalyzeDurationMs.value = Math.round(performance.now() - startedAt);
    if (!controller.signal.aborted) {
      analyzeError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopAnalyzeTimer();
    if (analyzeAbort.value === controller) analyzeAbort.value = undefined;
    analyzing.value = false;
  }
}

async function copyResult() {
  const text = resultPrompt.value.trim();
  if (!text) return;
  try {
    await writeClipboardText(text);
    pushToast({ kind: "success", text: "已复制提示词" });
  } catch {
    pushToast({ kind: "error", text: "复制失败" });
  }
}

function applyToLibrary() {
  const text = resultPrompt.value.trim();
  if (!text) return;
  triggerReuseDraft({ targetTab: "library", prompt: text });
}

function applyToCreate() {
  const text = resultPrompt.value.trim();
  if (!text) return;
  triggerReuseDraft({ targetTab: "create", prompt: text });
}

function openAiConfigModal() {
  aiForm.endpoint = bootstrap.value?.aiConfig.endpoint || "";
  aiForm.model = bootstrap.value?.aiConfig.model || "";
  aiForm.temperature = bootstrap.value?.aiConfig.temperature ?? 0.85;
  aiForm.apiKey = "";
  aiModalOpen.value = true;
}

async function handleSaveAiConfig() {
  savingAi.value = true;
  try {
    const payload: Parameters<typeof studioApi.saveAiConfig>[0] = {
      aiConfig: {
        endpoint: aiForm.endpoint.trim(),
        model: aiForm.model.trim(),
        temperature: aiForm.temperature,
      },
    };
    if (aiForm.apiKey.trim()) payload.aiApiKey = aiForm.apiKey.trim();
    const profile = await studioApi.saveAiConfig(payload);
    applyAiProfile(profile);
    aiForm.apiKey = "";
    aiModalOpen.value = false;
    pushToast({ kind: "success", text: "AI 接口与模型配置已保存" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAi.value = false;
  }
}

async function handleClearAiKey() {
  savingAi.value = true;
  try {
    const profile = await studioApi.saveAiConfig({ aiApiKey: "" });
    applyAiProfile(profile);
    aiForm.apiKey = "";
    pushToast({ kind: "info", text: "已清除自定义 API Key" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAi.value = false;
  }
}

async function handleFetchModels() {
  if (!aiForm.endpoint.trim()) return;
  loadingModels.value = true;
  try {
    const { models } = await studioApi.fetchAiModels({
      endpoint: aiForm.endpoint.trim(),
      aiApiKey: aiForm.apiKey.trim() || undefined,
    });
    remoteModels.value = models;
    if (models.length) {
      if (!aiForm.model.trim()) aiForm.model = models[0]!;
      pushToast({ kind: "success", text: `已获取 ${models.length} 个可用模型` });
    } else {
      pushToast({ kind: "info", text: "接口未返回模型列表，可手动输入模型名称" });
    }
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    loadingModels.value = false;
  }
}

onMounted(() => window.addEventListener("paste", onPaste));
onBeforeUnmount(() => {
  window.removeEventListener("paste", onPaste);
  stopAnalyzeTimer();
  analyzeAbort.value?.abort();
  revokeCurrentUpload();
});
</script>

<style lang="scss" scoped>
.imagePromptPage {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;

  .imagePromptTopbar {
    justify-content: space-between;

    .topbarTitle {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }

    .topbarRight {
      display: flex;
      align-items: center;
      gap: 8px;

      .aiDot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;

        &.ready { background: var(--studioAccent); }
        &.missing { background: var(--studioWarn); }
      }

      .aiModelLabel {
        max-width: 190px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
      }
    }
  }

  .imagePromptBody {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: grid;
    grid-template-columns: minmax(320px, 1fr) minmax(360px, 1.15fr);
    gap: 14px;
    align-items: start;

    @media (max-width: 960px) {
      grid-template-columns: minmax(0, 1fr);
    }

    .panelHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .panelTitleGroup,
      .panelActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .sourcePanel {
      display: flex;
      flex-direction: column;
      gap: 12px;
      transition: border-color 0.15s ease, background-color 0.15s ease;

      &.dropActive {
        border-color: var(--studioAccent);
        background: var(--studioAccentSoft);
      }

      .uploadDropZone {
        min-height: 280px;
        border: 1.5px dashed var(--studioBorderStrong);
        border-radius: 10px;
        background: var(--studioBgElevated);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 24px;
        text-align: center;
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &:hover {
          border-color: var(--studioAccent);
        }

        .dropIcon {
          color: var(--studioAccent);
        }
      }

      .previewStage {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px;
        border: 1px solid var(--studioBorder);
        border-radius: 10px;
        background: var(--studioBgImage);

        .previewImg {
          width: 100%;
          max-height: 380px;
          object-fit: contain;
          border-radius: 6px;
          display: block;
        }

        .previewCaption {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 12px;

          .previewName {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
        }
      }

      .analyzeFoot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;

        .analyzeBtns {
          margin-left: auto;
        }
      }
    }

    .rightColumn {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;

      .sysPromptCard {
        display: flex;
        flex-direction: column;
        gap: 10px;

        .sysPromptBody {
          display: flex;
          flex-direction: column;
          gap: 8px;

          .sysPromptToolbar {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;

            .sysRecipeSelect {
              width: 200px;
              height: 28px;
            }
          }

          .sysTextarea {
            line-height: 1.6;
          }
        }

        .sysPreviewLine {
          font-size: 12px;
          line-height: 1.55;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
      }

      .resultCard {
        display: flex;
        flex-direction: column;
        gap: 10px;

        .resultTextarea {
          min-height: 280px;
          line-height: 1.75;
          font-size: 13.5px;
        }

        .resultFooter {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }
      }
    }
  }
}

.aiConfigModal {
  width: min(560px, 94vw);

  .aiConfigBody {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .tempRange {
      accent-color: var(--studioAccent);
    }
  }
}
</style>
