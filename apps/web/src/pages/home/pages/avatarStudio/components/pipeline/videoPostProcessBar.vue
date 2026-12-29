<template>
  <div class="postProcessWrap">
    <div class="postToolbar">
      <button
        type="button"
        class="studioBtn btnSm"
        :class="{ btnPrimary: panelOpen }"
        @click="togglePanel"
      >
        <icon-sparkles :size="13" />
        成片后期精修（补帧 / 超分 / 字幕）
      </button>

      <span v-if="busyOp" class="studioTag info num">
        {{ busyStatusText }}
      </span>
      <button
        v-if="busyOp"
        type="button"
        class="studioBtn btnSm btnDanger"
        @click="stopCurrent"
      >
        <icon-player-stop :size="12" />
        停止
      </button>
    </div>

    <div v-if="panelOpen" class="postPanel">
      <div class="postTargetLine">
        <span class="mutedText">当前处理对象：</span>
        <strong class="mono">{{ filename }}</strong>
        <span class="mutedText">（处理结果将保存为新成片，不覆盖原视频）</span>
      </div>

      <div class="postGrid">
        <div class="postBlock">
          <div class="blockHead">
            <strong>RIFE 视频补帧</strong>
            <span class="studioTag" :class="cap('rife')?.canRun ? 'accent' : 'warn'">
              {{ cap("rife")?.canRun ? "模型就绪" : "未安装" }}
            </span>
          </div>
          <span class="mutedText blockDesc">将 24fps 视频平滑插帧至 48fps / 96fps，缓解快运镜顿挫感。</span>
          <div class="blockActions">
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp) || !cap('rife')?.canRun"
              @click="runPost({ operation: 'interpolate', factor: 2 })"
            >
              2× 补帧 (48fps)
            </button>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp) || !cap('rife')?.canRun"
              @click="runPost({ operation: 'interpolate', factor: 4 })"
            >
              4× 补帧 (96fps)
            </button>
          </div>
          <span v-if="capsLoaded && !cap('rife')?.canRun" class="mutedText installHint">
            请先在主系统「设置 → 插件市场 → 本地模型」安装 RIFE 与 ONNX Runtime。
          </span>
        </div>

        <div class="postBlock">
          <div class="blockHead">
            <strong>Real-ESRGAN 高清超分</strong>
            <span class="studioTag" :class="cap('realEsrgan')?.canRun ? 'accent' : 'warn'">
              {{ cap("realEsrgan")?.canRun ? "模型就绪" : "未安装" }}
            </span>
          </div>
          <span class="mutedText blockDesc">逐帧高清放大 H3 原生成片，显著提升细节锐度与观感。</span>
          <div class="blockActions">
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp) || !cap('realEsrgan')?.canRun"
              @click="runPost({ operation: 'upscale', scale: 2 })"
            >
              2× 高清放大
            </button>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp) || !cap('realEsrgan')?.canRun"
              @click="runPost({ operation: 'upscale', scale: 4 })"
            >
              4× 超清放大
            </button>
          </div>
          <span v-if="capsLoaded && !cap('realEsrgan')?.canRun" class="mutedText installHint">
            请先在主系统「设置 → 插件市场 → 本地模型」安装 Real-ESRGAN 与 ONNX Runtime。
          </span>
        </div>
      </div>

      <div class="subtitleBlock">
        <div class="blockHead">
          <div class="subHeadLeft">
            <icon-subtitles :size="14" />
            <strong>自动字幕生成与硬烧录</strong>
            <span class="studioTag" :class="cap('whisper')?.canRun ? 'accent' : ''">
              {{ cap("whisper")?.canRun ? "Whisper 就绪" : "Whisper 未安装（可用台词草稿）" }}
            </span>
          </div>
          <div class="subHeadOps">
            <select v-model="subtitleLang" class="studioSelect subMiniSelect" :disabled="Boolean(busyOp)">
              <option value="zh">中文</option>
              <option value="auto">自动检测</option>
              <option value="en">英文</option>
              <option value="ja">日文</option>
              <option value="ko">韩文</option>
            </select>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp) || !cap('whisper')?.canRun"
              @click="extractSubtitles('whisper')"
            >
              Whisper 语音识别
            </button>
            <button
              v-if="pipelineId"
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(busyOp)"
              title="直接从本集分镜 H3 提示词中的对白标签生成可校对 SRT 草稿（无需本地模型）"
              @click="extractSubtitles('script')"
            >
              按分镜台词生成草稿
            </button>
          </div>
        </div>

        <textarea
          v-model="srtText"
          class="studioTextarea mono srtArea"
          rows="5"
          :readonly="Boolean(busyOp)"
          placeholder="点击上方「Whisper 语音识别」或「按分镜台词生成草稿」，也可直接粘贴/编辑 SRT 字幕内容…"
        />

        <div class="subFooter">
          <div class="subStyleOps">
            <label class="subParamField">
              <span class="mutedText">字号</span>
              <input
                v-model.number="fontSize"
                type="number"
                min="12"
                max="48"
                class="studioInput num subNumInput"
              />
            </label>
            <label class="subParamField">
              <span class="mutedText">边距</span>
              <input
                v-model.number="marginV"
                type="number"
                min="8"
                max="160"
                class="studioInput num subNumInput"
              />
            </label>
            <select v-model="position" class="studioSelect subMiniSelect">
              <option value="bottom">底部居中</option>
              <option value="top">顶部居中</option>
            </select>
          </div>

          <div class="subActionOps">
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="!srtText.trim()"
              @click="downloadSrt"
            >
              <icon-download :size="12" />
              下载 .srt
            </button>
            <button
              type="button"
              class="studioBtn btnSm btnPrimary"
              :disabled="Boolean(busyOp) || !srtText.trim()"
              @click="runPost({ operation: 'burnSubtitles', srtContent: srtText, fontSize, marginV, position })"
            >
              <icon-subtitles :size="12" />
              硬烧录字幕生成新成片
            </button>
          </div>
        </div>
      </div>

      <span v-if="errorMsg" class="errorText postErr">{{ errorMsg }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from "vue";
import { IconDownload, IconPlayerStop, IconSparkles, IconSubtitles } from "@tabler/icons-vue";
import { studioApi } from "../../api";
import { formatDuration } from "../../naming";
import type { StitchedVideoRecord, VideoPipelineRecord, VideoStoryRecord } from "../../types";
import { useStudio } from "../../useStudio";

interface LocalCap {
  id: "rife" | "realEsrgan" | "whisper";
  name: string;
  installed: boolean;
  canRun: boolean;
  installing: boolean;
}

const props = defineProps<{
  root: string;
  folder: string;
  filename: string;
  pipelineId?: string;
  storyId?: string;
}>();

const emit = defineEmits<{
  processed: [payload: { processed: StitchedVideoRecord; pipeline?: VideoPipelineRecord; story?: VideoStoryRecord }];
}>();

const { videoPostProgress, clearVideoPostProgress, upsertPipeline, upsertStory, pushToast } = useStudio();

const panelOpen = ref(false);
const capsLoaded = ref(false);
const caps = ref<LocalCap[]>([]);
const busyOp = ref<string | null>(null);
const elapsedMs = ref(0);
const errorMsg = ref("");
const srtText = ref("");
const subtitleLang = ref<"auto" | "zh" | "en" | "ja" | "ko">("zh");
const fontSize = ref(22);
const marginV = ref(28);
const position = ref<"bottom" | "top">("bottom");

const abortCtrl = shallowRef<AbortController>();
let timer: number | null = null;

function cap(id: LocalCap["id"]): LocalCap | undefined {
  return caps.value.find(c => c.id === id);
}

async function loadCapabilities() {
  try {
    const res = await studioApi.getLocalVideoCapabilities();
    caps.value = res.models;
    capsLoaded.value = true;
  } catch {
    capsLoaded.value = true;
  }
}

function togglePanel() {
  panelOpen.value = !panelOpen.value;
  if (panelOpen.value && !capsLoaded.value) {
    void loadCapabilities();
  }
}

const busyStatusText = computed(() => {
  if (!busyOp.value) return "";
  const labelMap: Record<string, string> = {
    interpolate: "RIFE 补帧中",
    upscale: "Real-ESRGAN 超分中",
    burnSubtitles: "烧录字幕中",
    whisper: "Whisper 识别字幕中",
    script: "提取台词草稿中",
  };
  const label = labelMap[busyOp.value] ?? "处理中";
  const prog = videoPostProgress.value;
  if (prog && prog.operation === busyOp.value && prog.total > 0) {
    const pct = Math.min(100, Math.round((prog.completed / prog.total) * 100));
    return `${label} ${pct}% (${Math.floor(prog.completed)}/${prog.total} 帧) · ${formatDuration(elapsedMs.value)}`;
  }
  return `${label} · ${formatDuration(elapsedMs.value)}`;
});

function startTimer() {
  const start = performance.now();
  elapsedMs.value = 0;
  stopTimer();
  timer = window.setInterval(() => {
    elapsedMs.value = Math.round(performance.now() - start);
  }, 200);
}

function stopTimer() {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

function stopCurrent() {
  abortCtrl.value?.abort();
}

async function extractSubtitles(source: "whisper" | "script") {
  if (busyOp.value) return;
  const controller = new AbortController();
  abortCtrl.value = controller;
  busyOp.value = source;
  errorMsg.value = "";
  startTimer();
  try {
    const res = await studioApi.extractVideoSubtitles(
      {
        root: props.root,
        folder: props.folder,
        filename: props.filename,
        pipelineId: props.pipelineId,
        source,
        language: subtitleLang.value,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    srtText.value = res.srt;
    if (res.cueCount > 0) {
      pushToast({ kind: "success", text: `已提取 ${res.cueCount} 条字幕，可直接编辑校对后烧录` });
    } else {
      pushToast({ kind: "warn", text: "未提取到有效台词字幕，可手动输入或改用 Whisper 识别" });
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      errorMsg.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopTimer();
    if (abortCtrl.value === controller) abortCtrl.value = undefined;
    busyOp.value = null;
  }
}

async function runPost(payload: {
  operation: "interpolate" | "upscale" | "burnSubtitles";
  factor?: 2 | 4;
  scale?: 2 | 4;
  srtContent?: string;
  fontSize?: number;
  marginV?: number;
  position?: "bottom" | "top";
}) {
  if (busyOp.value) return;
  const controller = new AbortController();
  abortCtrl.value = controller;
  busyOp.value = payload.operation;
  errorMsg.value = "";
  clearVideoPostProgress();
  startTimer();

  try {
    const res = await studioApi.postProcessVideo(
      {
        root: props.root,
        folder: props.folder,
        filename: props.filename,
        pipelineId: props.pipelineId,
        storyId: props.storyId,
        ...payload,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    if (res.pipeline) upsertPipeline(res.pipeline);
    if (res.story) upsertStory(res.story);
    emit("processed", res);
    pushToast({
      kind: "success",
      text: `${res.processed.postProcessTag || "后期处理"}完成：${res.processed.filename}（耗时 ${formatDuration(res.processed.durationMs)}）`,
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      errorMsg.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopTimer();
    clearVideoPostProgress();
    if (abortCtrl.value === controller) abortCtrl.value = undefined;
    busyOp.value = null;
  }
}

function downloadSrt() {
  if (!srtText.value.trim()) return;
  const blob = new Blob([srtText.value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${props.filename.replace(/\.mp4$/i, "")}.srt`;
  a.click();
  URL.revokeObjectURL(url);
}

onBeforeUnmount(() => {
  stopTimer();
  abortCtrl.value?.abort();
});
</script>

<style lang="scss" scoped>
.postProcessWrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid var(--studioBorder);

  .postToolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .postPanel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);

    .postTargetLine {
      font-size: 12px;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
    }

    .postGrid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;

      .postBlock {
        padding: 9px 10px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgSurface);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;

        .blockHead {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }

        .blockDesc {
          font-size: 11.5px;
          line-height: 1.45;
        }

        .blockActions {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }

        .installHint {
          font-size: 11px;
        }
      }
    }

    .subtitleBlock {
      padding: 9px 10px;
      border: 1px solid var(--studioBorder);
      border-radius: var(--studioRadius);
      background: var(--studioBgSurface);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;

      .blockHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;

        .subHeadLeft,
        .subHeadOps {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }
      }

      .subMiniSelect {
        height: 27px;
        padding: 0 7px;
        font-size: 11.5px;
      }

      .srtArea {
        font-size: 11.5px;
        line-height: 1.5;
      }

      .subFooter {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;

        .subStyleOps,
        .subActionOps {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .subParamField {
          display: inline-flex;
          align-items: center;
          gap: 4px;

          .subNumInput {
            width: 56px;
            height: 27px;
            padding: 0 6px;
            font-size: 11.5px;
          }
        }
      }
    }

    .postErr {
      font-size: 12px;
    }
  }
}
</style>
