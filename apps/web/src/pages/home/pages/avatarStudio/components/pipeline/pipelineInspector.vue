<template>
  <aside class="rightDrawer pipelineInspector">
    <div class="drawerHeader">
      <span>{{ stepTitle }}</span>
      <span class="studioTag accent">{{ stepTag }}</span>
    </div>

    <div class="drawerScroll">
      <template v-if="activeStep === 'plan'">
        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>保存到人物目录</span>
            <span class="mutedText">在其下建项目目录</span>
          </div>
          <select
            :value="data.parentFolder"
            class="studioSelect"
            :disabled="Boolean(data.outputFolder)"
            @change="emit('mutate', d => { d.parentFolder = ($event.target as HTMLSelectElement).value; })"
          >
            <option v-for="opt in characterFolderOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
          <span v-if="data.outputFolder" class="mutedText mono pathNote">
            已创建目录：{{ data.outputFolder }}
          </span>
        </div>

        <div v-if="!data.outputFolder" class="fieldGroup">
          <div class="fieldLabel">
            <span>新建项目文件夹名</span>
            <button
              type="button"
              class="studioBtn btnSm btnGhost"
              @click="emit('mutate', d => { d.subfolderName = '视频流水线_{时间}'; })"
            >
              默认
            </button>
          </div>
          <input
            :value="data.subfolderName"
            class="studioInput mono"
            placeholder="例如：雨夜咖啡馆_{时间}"
            @input="emit('mutate', d => { d.subfolderName = ($event.target as HTMLInputElement).value; })"
          />
          <div class="tokenRow">
            <button
              type="button"
              class="studioChip"
              @click="emit('mutate', d => { d.subfolderName += '{时间}'; })"
            >
              + 时间
            </button>
          </div>
          <span class="mutedText mono pathNote">
            定妆/场景图将存于项目子目录 assets/，分镜与视频存于项目根目录。
          </span>
        </div>

        <div class="infoCard">
          <strong>当前画幅联动参数</strong>
          <div class="kvLine">
            <span class="mutedText">分镜图尺寸</span>
            <span class="mono">{{ data.imageSize }}</span>
          </div>
          <div class="kvLine">
            <span class="mutedText">定妆照尺寸</span>
            <span class="mono">{{ data.lookSize }}</span>
          </div>
          <div class="kvLine">
            <span class="mutedText">场景空镜尺寸</span>
            <span class="mono">{{ data.sceneSize }}</span>
          </div>
          <div class="kvLine">
            <span class="mutedText">H3 视频尺寸</span>
            <span class="mono">{{ data.h3Size }}</span>
          </div>
        </div>
      </template>

      <template v-else-if="activeStep === 'assets'">
        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">定妆照尺寸</span>
            <select
              :value="data.lookSize"
              class="studioSelect"
              @change="emit('mutate', d => { d.lookSize = ($event.target as HTMLSelectElement).value; })"
            >
              <optgroup v-for="group in groupedImageSizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">场景图尺寸</span>
            <select
              :value="data.sceneSize"
              class="studioSelect"
              @change="emit('mutate', d => { d.sceneSize = ($event.target as HTMLSelectElement).value; })"
            >
              <optgroup v-for="group in groupedImageSizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>
        </div>

        <div class="collapsible">
          <button type="button" class="collapsibleHead" @click="showNeg = !showNeg">
            <span>Qwen 反向提示词</span>
            <span class="mutedText">{{ data.negative.trim() ? `${data.negative.length} 字` : "未填写" }}</span>
          </button>
          <div v-if="showNeg" class="collapsibleBody">
            <textarea
              :value="data.negative"
              class="studioTextarea"
              rows="4"
              placeholder="填写需要避免的画面瑕疵，可留空"
              @input="emit('mutate', d => { d.negative = ($event.target as HTMLTextAreaElement).value; })"
            />
          </div>
        </div>

        <div class="aiReviewCard" :class="{ active: data.aiReviewEnabled }">
          <label class="reviewToggleRow">
            <input
              :checked="data.aiReviewEnabled"
              type="checkbox"
              class="reviewCheck"
              @change="emit('mutate', d => { d.aiReviewEnabled = ($event.target as HTMLInputElement).checked; })"
            />
            <strong>AI 自动质检与重绘</strong>
            <span class="studioTag" :class="data.aiReviewEnabled ? 'accent' : ''">
              {{ data.aiReviewEnabled ? "已开启" : "关闭" }}
            </span>
          </label>
          <span class="mutedText reviewDesc">对 Qwen 定妆照和分镜图均生效，不符预期自动调词重绘；过程图会保留，完成后可按需自行挑选。</span>
          <div v-if="data.aiReviewEnabled" class="retryRow">
            <span class="mutedText">最多重绘</span>
            <div class="segmented">
              <button
                v-for="n in [1, 2, 3]"
                :key="n"
                type="button"
                :class="{ active: data.aiReviewMaxRetries === n }"
                @click="emit('mutate', d => { d.aiReviewMaxRetries = n; })"
              >
                {{ n }} 次
              </button>
            </div>
          </div>
        </div>

        <paramsForm
          v-if="qwenSchema"
          :schema="qwenSchema"
          :values="data.qwenParams"
          :defaultOpen="false"
          @change="emit('mutate', d => { d.qwenParams = $event; })"
        />

        <paramsForm
          v-if="kreaSchema"
          :schema="kreaSchema"
          :values="data.kreaParams"
          :defaultOpen="false"
          @change="emit('mutate', d => { d.kreaParams = $event; })"
        />
      </template>

      <template v-else-if="activeStep === 'shots'">
        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">分镜输出尺寸</span>
            <select
              :value="data.imageSize"
              class="studioSelect"
              @change="emit('mutate', d => { d.imageSize = ($event.target as HTMLSelectElement).value; })"
            >
              <optgroup v-for="group in groupedImageSizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">审核策略</span>
            <select
              :value="data.approvalPolicy"
              class="studioSelect"
              @change="emit('mutate', d => { d.approvalPolicy = ($event.target as HTMLSelectElement).value as ApprovalPolicy; })"
            >
              <option value="first">首张审核后继续</option>
              <option value="none">全自动连续执行</option>
              <option value="every">逐张审核确认</option>
            </select>
          </div>
        </div>

        <div class="fieldGroup">
          <span class="fieldLabel">起始种子（留空随机，顺延分配）</span>
          <input
            :value="data.seedText"
            class="studioInput mono"
            placeholder="随机"
            @input="emit('mutate', d => { d.seedText = ($event.target as HTMLInputElement).value; })"
          />
        </div>

        <div class="collapsible">
          <button type="button" class="collapsibleHead" @click="showNeg = !showNeg">
            <span>反向提示词</span>
            <span class="mutedText">{{ data.negative.trim() ? `${data.negative.length} 字` : "未填写" }}</span>
          </button>
          <div v-if="showNeg" class="collapsibleBody">
            <textarea
              :value="data.negative"
              class="studioTextarea"
              rows="4"
              placeholder="填写需要避免的特征，可留空"
              @input="emit('mutate', d => { d.negative = ($event.target as HTMLTextAreaElement).value; })"
            />
          </div>
        </div>

        <div class="aiReviewCard" :class="{ active: data.aiReviewEnabled }">
          <label class="reviewToggleRow">
            <input
              :checked="data.aiReviewEnabled"
              type="checkbox"
              class="reviewCheck"
              @change="emit('mutate', d => { d.aiReviewEnabled = ($event.target as HTMLInputElement).checked; })"
            />
            <strong>AI 自动质检与重绘</strong>
            <span class="studioTag" :class="data.aiReviewEnabled ? 'accent' : ''">
              {{ data.aiReviewEnabled ? "已开启" : "关闭" }}
            </span>
          </label>
          <span class="mutedText reviewDesc">出图后对照定妆/场景参考图自动检查并重绘；过程图会保留，完成后可按需自行挑选。</span>
          <div v-if="data.aiReviewEnabled" class="retryRow">
            <span class="mutedText">最多重绘</span>
            <div class="segmented">
              <button
                v-for="n in [1, 2, 3]"
                :key="n"
                type="button"
                :class="{ active: data.aiReviewMaxRetries === n }"
                @click="emit('mutate', d => { d.aiReviewMaxRetries = n; })"
              >
                {{ n }} 次
              </button>
            </div>
          </div>
        </div>

        <paramsForm
          v-if="qwenSchema"
          :schema="qwenSchema"
          :values="data.qwenParams"
          @change="emit('mutate', d => { d.qwenParams = $event; })"
        />
      </template>

      <template v-else>
        <h3ModelStatus :key="bootstrap?.server" @ready="emit('h3ModelsReady', $event)" />

        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">视频尺寸（32px 对齐）</span>
            <select
              :value="data.h3Size"
              class="studioSelect"
              @change="emit('mutate', d => { d.h3Size = ($event.target as HTMLSelectElement).value; })"
            >
              <optgroup v-for="group in groupedH3Sizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>

          <div v-if="data.videoMode !== 'merged'" class="fieldGroup">
            <span class="fieldLabel">审核策略</span>
            <select
              :value="data.h3ApprovalPolicy"
              class="studioSelect"
              @change="emit('mutate', d => { d.h3ApprovalPolicy = ($event.target as HTMLSelectElement).value as ApprovalPolicy; })"
            >
              <option value="none">全自动连续执行</option>
              <option value="first">首条审核后继续</option>
              <option value="every">逐条审核确认</option>
            </select>
          </div>
          <div v-else class="fieldGroup">
            <span class="fieldLabel">视频起始种子</span>
            <input
              :value="data.h3SeedText"
              class="studioInput mono"
              placeholder="随机"
              @input="emit('mutate', d => { d.h3SeedText = ($event.target as HTMLInputElement).value; })"
            />
          </div>
        </div>

        <div v-if="data.videoMode !== 'merged'" class="fieldGroup">
          <span class="fieldLabel">起始种子（留空随机）</span>
          <input
            :value="data.h3SeedText"
            class="studioInput mono"
            placeholder="随机"
            @input="emit('mutate', d => { d.h3SeedText = ($event.target as HTMLInputElement).value; })"
          />
        </div>

        <label v-if="data.videoMode !== 'merged'" class="autoConcatToggle">
          <input
            :checked="data.autoConcat"
            type="checkbox"
            class="reviewCheck"
            @change="emit('mutate', d => { d.autoConcat = ($event.target as HTMLInputElement).checked; })"
          />
          <span>{{ data.videoMode === "grouped" ? "全部场次视频完成后自动按序带转场拼接成片" : "全部单镜视频完成后自动按序带转场拼接成片" }}</span>
        </label>

        <div class="aiReviewCard" :class="{ active: data.visualDirectingEnabled !== false }">
          <label class="reviewToggleRow">
            <input
              :checked="data.visualDirectingEnabled !== false"
              type="checkbox"
              class="reviewCheck"
              @change="emit('mutate', d => { d.visualDirectingEnabled = ($event.target as HTMLInputElement).checked; })"
            />
            <strong>视觉感知统筹与写词</strong>
            <span class="studioTag" :class="data.visualDirectingEnabled !== false ? 'accent' : ''">
              {{ data.visualDirectingEnabled !== false ? "看图" : "纯文本" }}
            </span>
          </label>
          <span class="mutedText reviewDesc">
            统筹与编写 H3 视频词时同步附带实际生成的分镜画面，确保动作朝向、景别与镜间衔接更精准（纯文本模型会自动降级）。
          </span>
        </div>

        <div class="aiReviewCard" :class="{ active: Boolean(data.videoAiReviewEnabled) }">
          <label class="reviewToggleRow">
            <input
              :checked="Boolean(data.videoAiReviewEnabled)"
              type="checkbox"
              class="reviewCheck"
              @change="emit('mutate', d => { d.videoAiReviewEnabled = ($event.target as HTMLInputElement).checked; })"
            />
            <strong>视频抽帧 AI 自动质检</strong>
            <span class="studioTag" :class="data.videoAiReviewEnabled ? 'accent' : ''">
              {{ data.videoAiReviewEnabled ? "已开启" : "关闭" }}
            </span>
          </label>
          <span class="mutedText reviewDesc">
            出片后自动均匀抽 6 帧检查是否静止卡死、崩脸或严重偏题，不达标时自动调词重拍并保留全部拍次可供回选。
          </span>
          <div v-if="data.videoAiReviewEnabled" class="retryRow">
            <span class="mutedText">最多重拍</span>
            <div class="segmented">
              <button
                v-for="n in [1, 2]"
                :key="n"
                type="button"
                :class="{ active: (data.videoAiReviewMaxRetries ?? 1) === n }"
                @click="emit('mutate', d => { d.videoAiReviewMaxRetries = n; })"
              >
                {{ n }} 次
              </button>
            </div>
          </div>
        </div>

        <div v-if="data.videoMode !== 'merged'" class="bgmCard">
          <div class="bgmHead">
            <strong>拼接音频与全局 BGM</strong>
            <span v-if="data.bgm" class="studioTag accent">已配乐</span>
          </div>

          <label class="reviewToggleRow">
            <input
              :checked="data.loudnormEnabled !== false"
              type="checkbox"
              class="reviewCheck"
              @change="emit('mutate', d => { d.loudnormEnabled = ($event.target as HTMLInputElement).checked; })"
            />
            <span>拼接时自动统一各镜响度（-16 LUFS）</span>
          </label>

          <div v-if="data.bgm" class="bgmActiveBox">
            <div class="bgmFileRow">
              <icon-music :size="14" />
              <span class="mono bgmFileName" :title="data.bgm.filename">{{ data.bgm.filename }}</span>
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                title="移除全局 BGM"
                @click="emit('mutate', d => { d.bgm = null; })"
              >
                <icon-x :size="13" />
              </button>
            </div>
            <audio
              :key="data.bgm.assetId"
              class="bgmAudioPlayer"
              controls
              preload="metadata"
              :src="mediaPipelineAssetUrl(pipeline.id, data.bgm.assetId)"
            />
            <div class="bgmControlRow">
              <span class="mutedText">配乐音量 {{ Math.round((data.bgm.volume ?? 0.25) * 100) }}%</span>
              <input
                type="range"
                min="0.05"
                max="0.8"
                step="0.05"
                :value="data.bgm.volume ?? 0.25"
                class="bgmRange"
                @input="updateBgm({ volume: Number(($event.target as HTMLInputElement).value) })"
              />
            </div>
            <div class="bgmControlRow">
              <label class="reviewToggleRow">
                <input
                  :checked="data.bgm.ducking !== false"
                  type="checkbox"
                  class="reviewCheck"
                  @change="updateBgm({ ducking: ($event.target as HTMLInputElement).checked })"
                />
                <span>对白自动闪避压低配乐</span>
              </label>
              <label class="fadeOutField" title="成片结尾配乐淡出时长（秒）">
                <span class="mutedText">淡出</span>
                <input
                  type="number"
                  min="0"
                  max="8"
                  step="0.5"
                  :value="data.bgm.fadeOutSec ?? 1.5"
                  class="studioInput num fadeOutInput"
                  @input="updateBgm({ fadeOutSec: Math.min(8, Math.max(0, Number(($event.target as HTMLInputElement).value) || 0)) })"
                />
                <span class="mutedText">s</span>
              </label>
            </div>
          </div>

          <div v-else class="bgmEmptyRow">
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="uploadingBgm"
              @click="bgmInputRef?.click()"
            >
              <icon-upload :size="12" />
              {{ uploadingBgm ? "上传音频中…" : "上传全局 BGM 音频" }}
            </button>
            <span class="mutedText bgmHint">MP3/WAV/M4A，拼接时自动循环与闪避</span>
          </div>

          <input
            ref="bgmInputRef"
            type="file"
            hidden
            accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac,audio/aac,.mp3,.wav,.m4a,.ogg,.flac,.aac"
            @change="handleBgmFileChange"
          />
        </div>

        <paramsForm
          v-if="h3Schema"
          :schema="h3Schema"
          :values="data.h3Params"
          :defaultOpen="true"
          @change="emit('mutate', d => { d.h3Params = $event; })"
        />
      </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconMusic, IconUpload, IconX } from "@tabler/icons-vue";
import { mediaPipelineAssetUrl, studioApi } from "../../api";
import type { ApprovalPolicy, PipelineBgmConfig, PipelineStep, VideoPipelineData, VideoPipelineRecord } from "../../types";
import { useStudio } from "../../useStudio";
import h3ModelStatus from "../h3ModelStatus.vue";
import paramsForm from "../paramsForm.vue";

const props = defineProps<{
  pipeline: VideoPipelineRecord;
  activeStep: PipelineStep;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoPipelineData) => void];
  h3ModelsReady: [ready: boolean];
}>();

const { bootstrap, scan, pushToast } = useStudio();
const showNeg = ref(false);
const bgmInputRef = ref<HTMLInputElement | null>(null);
const uploadingBgm = ref(false);

function updateBgm(patch: Partial<PipelineBgmConfig>) {
  emit("mutate", draft => {
    if (!draft.bgm) return;
    draft.bgm = { ...draft.bgm, ...patch };
  });
}

async function handleBgmFileChange(e: Event) {
  const input = e.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || uploadingBgm.value) return;
  if (file.size > 32 * 1024 * 1024) {
    pushToast({ kind: "error", text: "单个音频文件不能超过 32 MB" });
    return;
  }
  uploadingBgm.value = true;
  try {
    const uploaded = await studioApi.uploadPipelineAsset(props.pipeline.id, file);
    emit("mutate", draft => {
      draft.bgm = {
        assetId: uploaded.assetId,
        filename: uploaded.filename,
        volume: draft.bgm?.volume ?? 0.25,
        ducking: draft.bgm?.ducking ?? true,
        fadeOutSec: draft.bgm?.fadeOutSec ?? 1.5,
      };
    });
    pushToast({ kind: "success", text: `已绑定全局 BGM：${uploaded.filename}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    uploadingBgm.value = false;
  }
}

const data = computed(() => props.pipeline.data);
const qwenSchema = computed(() => bootstrap.value?.workflows.qwen);
const kreaSchema = computed(() => bootstrap.value?.workflows.krea);
const h3Schema = computed(() => bootstrap.value?.workflows.h3);

const stepTitle = computed(() => {
  if (props.activeStep === "plan") return "项目与目录配置";
  if (props.activeStep === "assets") return "定妆 / 场景生成参数";
  if (props.activeStep === "shots") return "Qwen 分镜渲染参数";
  return "H3 视频渲染参数";
});

const stepTag = computed(() => {
  if (props.activeStep === "plan") return "步骤 ①";
  if (props.activeStep === "assets") return "步骤 ②";
  if (props.activeStep === "shots") return "步骤 ③";
  return "步骤 ④";
});

const characterFolderOptions = computed(() => {
  const topFolders = new Map<string, number>();
  for (const entry of scan.value?.folders ?? []) {
    if (entry.folder === ".") continue;
    const top = entry.folder.split("/")[0]!;
    topFolders.set(top, (topFolders.get(top) ?? 0) + entry.files.length);
  }
  const options: { value: string; label: string }[] = [...topFolders.entries()].map(([name, count]) => ({
    value: name,
    label: `${name} (${count} 张图)`,
  }));
  options.push({ value: ".", label: "工作区根目录" });
  return options;
});

const groupedImageSizes = computed(() => {
  const all = bootstrap.value?.sizes ?? [[1280, 720], [1024, 1024], [720, 1280]];
  return [
    { label: "横图", items: all.filter(([w, h]) => w > h) },
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖图", items: all.filter(([w, h]) => w < h) },
  ];
});

const groupedH3Sizes = computed(() => {
  const all = h3Schema.value?.sizes ?? [[1056, 608]];
  return [
    { label: "横屏视频", items: all.filter(([w, h]) => w > h) },
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖屏视频", items: all.filter(([w, h]) => w < h) },
  ];
});
</script>

<style lang="scss" scoped>
.pipelineInspector {
  .pathNote {
    font-size: 11.5px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .infoCard {
    padding: 10px 12px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12.5px;

    .kvLine {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
    }
  }

  .aiReviewCard {
    padding: 10px 11px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);
    display: flex;
    flex-direction: column;
    gap: 6px;

    &.active {
      border-color: var(--studioAccentRing);
      background: var(--studioAccentSoft);
    }

    .reviewToggleRow {
      display: flex;
      align-items: center;
      gap: 7px;
      cursor: pointer;
      font-size: 12.5px;
    }

    .reviewDesc {
      font-size: 11.5px;
      line-height: 1.45;
    }

    .retryRow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }
  }

  .autoConcatToggle {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);
    cursor: pointer;
    font-size: 12px;
  }

  .bgmCard {
    padding: 10px 11px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12px;

    .bgmHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12.5px;
    }

    .reviewToggleRow {
      display: flex;
      align-items: center;
      gap: 7px;
      cursor: pointer;
    }

    .bgmActiveBox {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding-top: 4px;
      border-top: 1px solid var(--studioBorder);

      .bgmFileRow {
        display: flex;
        align-items: center;
        gap: 6px;

        .bgmFileName {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 11.5px;
        }
      }

      .bgmAudioPlayer {
        width: 100%;
        height: 30px;
      }

      .bgmControlRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        .bgmRange {
          width: 110px;
          accent-color: var(--studioAccent);
        }

        .fadeOutField {
          display: flex;
          align-items: center;
          gap: 4px;

          .fadeOutInput {
            width: 52px;
            height: 25px;
            padding: 0 5px;
            font-size: 11.5px;
          }
        }
      }
    }

    .bgmEmptyRow {
      display: flex;
      flex-direction: column;
      gap: 5px;
      align-items: flex-start;

      .bgmHint {
        font-size: 11px;
      }
    }
  }

  .reviewCheck {
    width: 15px;
    height: 15px;
    accent-color: var(--studioAccent);
    flex-shrink: 0;
  }
}
</style>
