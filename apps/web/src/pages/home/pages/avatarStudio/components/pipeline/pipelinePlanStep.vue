<template>
  <div class="planStep">
    <section class="cardPanel planCard">
      <div class="sectionHead">
        <div class="titleGroup">
          <strong>画面规格与拆镜设置</strong>
          <span class="mutedText">画幅切换后将自动对齐分镜图、固定场景与 H3 视频分辨率</span>
        </div>
        <div class="headActions">
          <div class="segmented" role="group" aria-label="分镜数量方式">
            <button type="button" :class="{ active: data.countMode === 'auto' }" @click="setCountMode('auto')">
              自动拆镜
            </button>
            <button type="button" :class="{ active: data.countMode === 'fixed' }" @click="setCountMode('fixed')">
              指定镜数
            </button>
          </div>
          <input
            v-if="data.countMode === 'fixed'"
            :value="data.shotCount"
            class="studioInput num countInput"
            type="number"
            min="1"
            max="30"
            @input="onShotCountInput"
          />
        </div>
      </div>

      <div class="ratioRow" role="group" aria-label="目标画幅比例">
        <button
          v-for="opt in ratioOptions"
          :key="opt.id"
          type="button"
          class="ratioCard"
          :class="{ active: data.aspectRatio === opt.id }"
          @click="selectAspectRatio(opt.id)"
        >
          <span class="ratioPreview" :class="opt.boxClass" />
          <div class="ratioMeta">
            <strong>{{ opt.label }}</strong>
            <span class="mutedText num">{{ opt.desc }}</span>
          </div>
        </button>
      </div>
    </section>

    <section
      class="cardPanel planCard characterDropZone"
      :class="{ dropActive: charDragOver }"
      @dragover="onCharDragOver"
      @dragleave="onCharDragLeave"
      @drop="onCharDrop"
    >
      <div class="sectionHead">
        <div class="titleGroup">
          <strong>基础人物设定（支持多角色）</strong>
          <span class="studioTag info num">{{ data.characters.length }} 人</span>
          <span class="mutedText">添加原始人物图；AI 识别到换装时，将在下一步先生成对应穿着的定妆照</span>
        </div>
        <div class="headActions">
          <button
            type="button"
            class="studioBtn btnSm"
            :disabled="uploading"
            @click="emit('pickCharacterImage', null)"
          >
            <icon-photo-plus :size="13" />
            从人物库添加角色
          </button>
          <button
            type="button"
            class="studioBtn btnSm"
            :disabled="uploading"
            @click="emit('uploadCharacterImage', null)"
          >
            <icon-upload :size="13" />
            本地上传添加
          </button>
        </div>
      </div>

      <div v-if="!data.characters.length" class="emptyBox">
        <strong>{{ charDragOver ? "松开鼠标即可添加为新基础人物" : "尚未添加基础人物" }}</strong>
        <span class="mutedText">
          支持拖拽 1 张或多张人物照片到这里，或点击右上角从人物库选取。单人剧情只需 1 位主角，双人/多人剧情可添加多位角色。
        </span>
      </div>

      <div v-else class="characterGrid">
        <article
          v-for="(char, idx) in data.characters"
          :key="char.id"
          class="characterCard"
          :class="{ placeholder: !char.baseImage }"
        >
          <div class="charThumbWrap">
            <img
              v-if="char.baseImage"
              :src="resolveImageSourceUrl(pipeline, char.baseImage, String(char.imageVersion || ''))"
              :alt="char.name"
              class="charThumb"
            />
            <div v-else class="charThumbEmpty">
              <icon-user :size="22" />
              <span class="mutedText">{{ characterStatusText(char) }}</span>
            </div>
            <span class="studioTag accent num charBadge">人物 {{ idx + 1 }}</span>
          </div>

          <div class="charInfo">
            <div class="charNameRow">
              <input
                :value="char.name"
                class="studioInput charNameInput"
                maxlength="40"
                placeholder="角色名称（如：林夏）"
                @input="updateCharacterField(char.id, 'name', ($event.target as HTMLInputElement).value)"
              />
              <span v-if="!char.baseImage" class="studioTag warn">占位</span>
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                title="移除此角色"
                aria-label="移除此角色"
                @click="removeCharacter(char.id)"
              >
                <icon-trash :size="13" />
              </button>
            </div>
            <input
              :value="char.description"
              class="studioInput charDescInput"
              maxlength="200"
              placeholder="可选：角色身份或特征提示（例如：22岁短发少女，原图穿白衬衫）"
              @input="updateCharacterField(char.id, 'description', ($event.target as HTMLInputElement).value)"
            />
            <div class="charOps">
              <span class="mutedText mono charFileName" :title="describeImageSource(char.baseImage)">
                {{ describeImageSource(char.baseImage) }}
              </span>
              <button
                v-if="data.storyId && char.portraitPrompt?.trim()"
                type="button"
                class="studioBtn btnSm"
                :class="{ btnPrimary: !char.baseImage }"
                :disabled="generatingCharacters || isCharacterRunning(char)"
                @click="emit('generateCharacterImage', char.id)"
              >
                <icon-wand :size="12" />
                {{ isCharacterRunning(char) ? "生成中" : char.baseImage ? "重生成" : "生成人物" }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="uploading"
                @click="emit('pickCharacterImage', char.id)"
              >
                <icon-photo :size="12" />
                {{ char.baseImage ? "换库图" : "选库图" }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="uploading"
                @click="emit('uploadCharacterImage', char.id)"
              >
                <icon-replace :size="12" />
                {{ char.baseImage ? "换本地" : "传本地" }}
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="cardPanel planCard">
      <div class="sectionHead">
        <div class="titleGroup">
          <strong>剧情脚本与风格设定</strong>
          <span class="mutedText num">{{ data.script.length }} / 8000</span>
        </div>
        <button
          type="button"
          class="studioBtn btnSm btnGhost"
          @click="showPlanSystemPrompt = !showPlanSystemPrompt"
        >
          <icon-adjustments :size="13" />
          {{ showPlanSystemPrompt ? "收起策划规则" : "自定义策划规则" }}
        </button>
      </div>

      <textarea
        :value="data.script"
        class="studioTextarea scriptTextarea"
        maxlength="8000"
        :readonly="planning"
        placeholder="输入故事、剧情段落、换装情节、场景转换或台词想法。例如：林夏先穿着居家米白毛衣在温馨卧室里看雨发呆；随后换上卡其长风衣，撑透明雨伞走进雨夜街角咖啡馆靠窗坐下，端起热拿铁望着窗外车流，收到一条手机消息露出微笑，轻声说「终于等到了」…"
        @input="updateData({ script: ($event.target as HTMLTextAreaElement).value })"
      />

      <div class="stylePresetBox">
        <div class="stylePresetHead">
          <span class="fieldLabelText">全局画面风格预设</span>
          <span class="mutedText">{{ currentStyleDesc }}</span>
        </div>
        <div class="stylePresetChips" role="group" aria-label="画面风格预设">
          <button
            v-for="preset in storyboardStylePresets"
            :key="preset.id"
            type="button"
            class="studioChip"
            :class="{ active: data.stylePresetId === preset.id }"
            :title="preset.shortDesc"
            @click="selectStylePreset(preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>
        <input
          v-if="data.stylePresetId === 'custom'"
          :value="data.customStyleText"
          class="studioInput customStyleInput"
          maxlength="400"
          placeholder="输入自定义画面与拍摄风格，例如：第一人称手机手持跟拍、夜店霓虹光斑、王家卫抽帧复古质感…"
          @input="updateCustomStyle(($event.target as HTMLInputElement).value)"
        />
      </div>

      <div v-if="showPlanSystemPrompt" class="planRuleBox">
        <div class="planRuleHead">
          <span class="fieldLabelText">AI 策划系统指令（一次性拆解定妆、固定场景与分镜参考绑定）</span>
          <button
            v-if="planSystemPrompt !== defaultPlanPrompt"
            type="button"
            class="studioBtn btnSm btnGhost"
            @click="emit('update:planSystemPrompt', defaultPlanPrompt)"
          >
            <icon-rotate :size="12" />
            恢复内置规则
          </button>
        </div>
        <textarea
          :value="planSystemPrompt"
          class="studioTextarea mono planRuleTextarea"
          rows="7"
          maxlength="16000"
          :readonly="planning"
          @input="emit('update:planSystemPrompt', ($event.target as HTMLTextAreaElement).value)"
        />
      </div>

      <div class="planActionRow">
        <div class="planStatusText">
          <span v-if="planning" class="num">
            AI 正在分析脚本，自动拆解人物换装定妆、固定场景与分镜绑定… 已耗时 {{ formatDuration(planElapsedMs) }}
          </span>
          <span v-else-if="planError" class="errorText">
            {{ planError }}
          </span>
          <span v-else-if="lastPlanDurationMs !== null" class="mutedText num">
            上次 AI 策划耗时 {{ formatDuration(lastPlanDurationMs) }} · 已规划 {{ data.looks.length }} 个角色造型、{{ data.scenes.length }} 处固定场景、{{ data.shots.length }} 个分镜
          </span>
          <span v-else class="mutedText">
            点击右侧按钮，AI 将自动判断哪些镜头需要换装定妆或固定场景，并写好各阶段提示词与图1/图2参考绑定。
          </span>
        </div>
        <div class="planBtns">
          <button v-if="planning" type="button" class="studioBtn btnDanger" @click="emit('stopPlan')">
            <icon-player-stop :size="13" />
            停止策划
          </button>
          <button
            v-else
            type="button"
            class="studioBtn btnPrimary btnLg"
            :disabled="!data.script.trim() || data.script.length > 8000"
            @click="emit('runPlan')"
          >
            <icon-wand :size="15" />
            {{ data.shots.length ? "重新 AI 拆解策划" : "AI 拆解策划方案" }}
          </button>
        </div>
      </div>
    </section>

    <section v-if="data.shots.length > 0" class="cardPanel planSummaryCard">
      <div class="summaryStats">
        <div class="statItem">
          <span class="mutedText">人物造型</span>
          <strong class="num">{{ data.looks.length }} 套</strong>
          <span class="mutedText">其中 {{ needGenLookCount }} 套需先生成定妆照</span>
        </div>
        <div class="statItem">
          <span class="mutedText">固定场景</span>
          <strong class="num">{{ data.scenes.length }} 处</strong>
          <span class="mutedText">{{ data.scenes.length ? "先出空镜供多镜复用" : "无固定复用场景" }}</span>
        </div>
        <div class="statItem">
          <span class="mutedText">分镜脚本</span>
          <strong class="num">{{ data.shots.length }} 镜</strong>
          <span class="mutedText">已自动绑定各镜参考图槽位</span>
        </div>
      </div>

      <div class="summaryActions">
        <button
          type="button"
          class="studioBtn btnPrimary"
          @click="emit('goStep', needAssetsStep ? 'assets' : 'shots')"
        >
          {{ needAssetsStep ? "前往 ② 定妆与定景 →" : "前往 ③ 分镜画面 →" }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  IconAdjustments,
  IconPhoto,
  IconPhotoPlus,
  IconPlayerStop,
  IconReplace,
  IconRotate,
  IconTrash,
  IconUpload,
  IconUser,
  IconWand,
} from "@tabler/icons-vue";
import { formatDuration } from "../../naming";
import { storyboardStylePresets } from "../../stylePresets";
import type {
  BatchRecord,
  PipelineAspectRatio,
  PipelineCharacter,
  PipelineStep,
  VideoPipelineData,
  VideoPipelineRecord,
} from "../../types";
import {
  describeImageSource,
  findLiveJob,
  isJobActiveStatus,
  jobPhaseText,
  resolveImageSourceUrl,
  sizesForAspectRatio,
} from "./pipelineHelpers";

const props = defineProps<{
  pipeline: VideoPipelineRecord;
  batches: BatchRecord[];
  planning: boolean;
  planElapsedMs: number;
  lastPlanDurationMs: number | null;
  planError: string;
  uploading: boolean;
  generatingCharacters: boolean;
  planSystemPrompt: string;
  defaultPlanPrompt: string;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoPipelineData) => void];
  pickCharacterImage: [characterId: string | null];
  uploadCharacterImage: [characterId: string | null];
  generateCharacterImage: [characterId: string];
  dropCharacterFiles: [files: File[]];
  runPlan: [];
  stopPlan: [];
  goStep: [step: PipelineStep];
  "update:planSystemPrompt": [val: string];
}>();

const showPlanSystemPrompt = ref(false);
const charDragOver = ref(false);

const data = computed(() => props.pipeline.data);

const ratioOptions: { id: PipelineAspectRatio; label: string; desc: string; boxClass: string }[] = [
  { id: "16:9", label: "横屏 16:9", desc: "1280×720 图 · 1056×608 视频", boxClass: "boxWide" },
  { id: "9:16", label: "竖屏 9:16", desc: "720×1280 图 · 608×1056 视频", boxClass: "boxTall" },
  { id: "1:1", label: "方形 1:1", desc: "1024×1024 图 · 800×800 视频", boxClass: "boxSquare" },
];

const currentStyleDesc = computed(() =>
  storyboardStylePresets.find(p => p.id === data.value.stylePresetId)?.shortDesc ?? "",
);

const needGenLookCount = computed(() =>
  data.value.looks.filter(l => !l.useBaseDirectly).length,
);

const needAssetsStep = computed(() =>
  needGenLookCount.value > 0 || data.value.scenes.length > 0,
);

function updateData(patch: Partial<VideoPipelineData>) {
  emit("mutate", draft => {
    Object.assign(draft, patch);
  });
}

function setCountMode(mode: "auto" | "fixed") {
  updateData({ countMode: mode });
}

function onShotCountInput(e: Event) {
  const n = Math.min(30, Math.max(1, Math.round(Number((e.target as HTMLInputElement).value) || 4)));
  updateData({ shotCount: n });
}

function selectAspectRatio(ratio: PipelineAspectRatio) {
  const matched = sizesForAspectRatio(ratio);
  emit("mutate", draft => {
    draft.aspectRatio = ratio;
    draft.imageSize = matched.imageSize;
    draft.sceneSize = matched.sceneSize;
    draft.h3Size = matched.h3Size;
  });
}

function selectStylePreset(presetId: string) {
  emit("mutate", draft => {
    const syncVideo = draft.videoStylePresetId === draft.stylePresetId;
    draft.stylePresetId = presetId;
    if (syncVideo) draft.videoStylePresetId = presetId;
  });
}

function updateCustomStyle(val: string) {
  emit("mutate", draft => {
    const syncVideo = draft.videoStylePresetId === "custom" && draft.videoCustomStyleText === draft.customStyleText;
    draft.customStyleText = val;
    if (syncVideo) draft.videoCustomStyleText = val;
  });
}

function isCharacterRunning(char: PipelineCharacter): boolean {
  const job = findLiveJob(props.batches, char.batchId, char.jobId);
  return isJobActiveStatus(job?.status) || char.status === "queued" || char.status === "running";
}

function characterStatusText(char: PipelineCharacter): string {
  const job = findLiveJob(props.batches, char.batchId, char.jobId);
  if (job && isJobActiveStatus(job.status)) return jobPhaseText(job.status);
  if (char.status === "queued") return "排队中";
  if (char.status === "running") return "生成中";
  if (char.status === "failed") return "生成失败";
  return "待配图";
}

function updateCharacterField(charId: string, field: "name" | "description", value: string) {
  emit("mutate", draft => {
    const char = draft.characters.find(c => c.id === charId);
    if (char) char[field] = value;
  });
}

function removeCharacter(charId: string) {
  emit("mutate", draft => {
    draft.characters = draft.characters.filter(c => c.id !== charId);
    const removedLookIds = new Set(draft.looks.filter(l => l.characterId === charId).map(l => l.id));
    draft.looks = draft.looks.filter(l => l.characterId !== charId);
    if (removedLookIds.size) {
      draft.shots.forEach(s => {
        s.refs = s.refs.filter(r => !(r.kind === "look" && removedLookIds.has(r.lookId)));
      });
    }
  });
}

function hasFiles(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types.includes("Files"));
}

function onCharDragOver(e: DragEvent) {
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  charDragOver.value = true;
}

function onCharDragLeave(e: DragEvent) {
  const el = e.currentTarget as HTMLElement | null;
  if (el && e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
  charDragOver.value = false;
}

function onCharDrop(e: DragEvent) {
  charDragOver.value = false;
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) emit("dropCharacterFiles", files);
}
</script>

<style lang="scss" scoped>
.planStep {
  display: flex;
  flex-direction: column;
  gap: 14px;

  .planCard {
    display: flex;
    flex-direction: column;
    gap: 12px;
    transition: border-color 0.15s ease, background-color 0.15s ease;

    &.dropActive {
      border-color: var(--studioAccent);
      background: var(--studioAccentSoft);
    }

    .sectionHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .titleGroup {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .headActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;

        .countInput {
          width: 66px;
          height: 28px;
        }
      }
    }

    .ratioRow {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;

      .ratioCard {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 12px;
        border-radius: var(--studioRadius);
        border: 1px solid var(--studioBorder);
        background: var(--studioBgElevated);
        text-align: left;
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &:hover {
          border-color: var(--studioBorderStrong);
        }

        &.active {
          border-color: var(--studioAccent);
          background: var(--studioAccentSoft);
        }

        .ratioPreview {
          border: 2px solid currentColor;
          border-radius: var(--studioRadiusSm);
          flex-shrink: 0;
          color: var(--studioTextSecondary);

          &.boxWide {
            width: 34px;
            height: 20px;
          }

          &.boxTall {
            width: 20px;
            height: 32px;
          }

          &.boxSquare {
            width: 26px;
            height: 26px;
          }
        }

        &.active .ratioPreview {
          color: var(--studioAccent);
        }

        .ratioMeta {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
          font-size: 12.5px;
        }
      }
    }

    .emptyBox {
      padding: 20px 16px;
      border: 1px dashed var(--studioBorderStrong);
      border-radius: var(--studioRadius);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
      text-align: center;
    }

    .characterGrid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
      gap: 10px;

      .characterCard {
        display: flex;
        gap: 10px;
        padding: 10px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);
        min-width: 0;

        &.placeholder {
          border-style: dashed;
          border-color: var(--studioBorderStrong);
        }

        .charThumbWrap {
          position: relative;
          width: 78px;
          height: 94px;
          border-radius: var(--studioRadiusSm);
          overflow: hidden;
          background: var(--studioBgImage);
          flex-shrink: 0;

          .charThumb {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }

          .charThumbEmpty {
            width: 100%;
            height: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 4px;
            color: var(--studioTextMuted);
            font-size: 11px;
          }

          .charBadge {
            position: absolute;
            left: 4px;
            top: 4px;
            font-size: 10.5px;
            padding: 1px 5px;
          }
        }

        .charInfo {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .charNameRow {
            display: flex;
            align-items: center;
            gap: 6px;

            .charNameInput {
              flex: 1;
              height: 29px;
              font-weight: 600;
            }
          }

          .charDescInput {
            height: 28px;
            font-size: 12px;
          }

          .charOps {
            display: flex;
            align-items: center;
            gap: 4px;
            margin-top: auto;

            .charFileName {
              flex: 1;
              min-width: 0;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
              font-size: 11px;
            }
          }
        }
      }
    }

    .scriptTextarea {
      min-height: 136px;
      line-height: 1.72;
    }

    .stylePresetBox {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 10px 12px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .stylePresetHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;

        .fieldLabelText {
          font-size: 12.5px;
          font-weight: 600;
        }
      }

      .stylePresetChips {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }

      .customStyleInput {
        margin-top: 2px;
      }
    }

    .planRuleBox {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .planRuleHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        .fieldLabelText {
          font-size: 12.5px;
          font-weight: 600;
        }
      }

      .planRuleTextarea {
        font-size: 12px;
        line-height: 1.55;
      }
    }

    .planActionRow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;

      .planStatusText {
        flex: 1;
        min-width: 220px;
        font-size: 12.5px;
      }

      .planBtns {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
    }
  }

  .planSummaryCard {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 14px;
    border-color: var(--studioAccentRing);
    background: var(--studioAccentSoft);

    .summaryStats {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 24px;

      .statItem {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;

        strong {
          font-size: 16px;
          color: var(--studioText);
        }
      }
    }

    .summaryActions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
    }
  }
}
</style>
