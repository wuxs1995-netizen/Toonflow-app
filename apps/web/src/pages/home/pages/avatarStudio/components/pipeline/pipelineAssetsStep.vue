<template>
  <div class="assetsStep">
    <section class="cardPanel assetsHeaderCard">
      <div class="assetsIntro">
        <div class="introTitleRow">
          <strong>定妆与定景资产台</strong>
          <span class="studioTag accent num">造型就绪 {{ readyLookCount }} / {{ data.looks.length }}</span>
          <span class="studioTag info num">场景就绪 {{ readySceneCount }} / {{ data.scenes.length }}</span>
        </div>
        <span class="mutedText">
          先生成具体穿着的人物定妆图与固定场景空镜图，确认满意后，下方分镜将直接以这些图片作为参考图生成一致画面。
        </span>
      </div>
      <div class="assetsHeaderOps">
        <button
          type="button"
          class="studioBtn btnPrimary"
          :disabled="submitting || pendingAssetTotal === 0"
          @click="emit('submitAllAssets')"
        >
          <icon-sparkles v-if="submitting" :size="14" />
          <icon-player-play v-else :size="14" />
          {{ pendingAssetTotal > 0 ? `一键生成全部待产资产 (${pendingAssetTotal})` : "全部资产已就绪" }}
        </button>
        <button
          type="button"
          class="studioBtn"
          @click="emit('goShots')"
        >
          进入 ③ 分镜画面 →
        </button>
      </div>
    </section>

    <section class="cardPanel assetSection">
      <div class="sectionHead">
        <div class="titleGroup">
          <icon-shirt :size="15" />
          <strong>人物服饰造型（Looks）</strong>
          <span class="mutedText">有换装时先用基础人物图走 Qwen 生成定妆照；无需换装可直接沿用原图</span>
        </div>
        <div class="headActions">
          <button
            v-if="pendingLookCount > 0"
            type="button"
            class="studioBtn btnSm btnPrimary"
            :disabled="submitting"
            @click="emit('submitLooks')"
          >
            <icon-player-play :size="12" />
            生成全部待产定妆 ({{ pendingLookCount }})
          </button>
          <button type="button" class="studioBtn btnSm" @click="addLook">
            <icon-plus :size="13" />
            新增服饰造型
          </button>
        </div>
      </div>

      <div v-if="!data.looks.length" class="emptyBox">
        <span class="mutedText">暂无人物服饰造型。你可以回到 ① 跑 AI 策划，或点击「新增服饰造型」手动创建。</span>
      </div>

      <div v-else class="assetCardGrid">
        <article
          v-for="look in data.looks"
          :key="look.id"
          class="assetCard"
          :class="{ ready: isLookEffectiveReady(data, look), failed: look.status === 'failed' }"
        >
          <div class="lookVisualPair">
            <div class="pairSlot baseSlot">
              <img
                v-if="characterFor(look.characterId)?.baseImage"
                :src="resolveImageSourceUrl(pipeline, characterFor(look.characterId)!.baseImage, String(characterFor(look.characterId)?.imageVersion || ''))"
                :alt="characterFor(look.characterId)?.name || '基础图'"
              />
              <div v-else class="slotEmpty">
                <icon-user :size="18" />
                <span>无基础图</span>
              </div>
              <span class="slotCornerTag">基础原图</span>
            </div>

            <div class="pairArrow">
              <icon-arrow-right :size="14" />
            </div>

            <div
              class="pairSlot resultSlot"
              :class="{ clickable: Boolean(lookPreviewUrl(look)) }"
              @click="openLookLightbox(look)"
            >
              <cachedImage
                v-if="lookPreviewUrl(look)"
                :src="lookPreviewUrl(look)"
                :cacheKey="`${pipeline.id}:look:${look.id}:${lookCacheVersion(look)}`"
                :alt="look.name"
              />
              <div v-else class="slotEmpty">
                <span class="studioTag" :class="lookTagClass(look)">{{ lookStatusLabel(look) }}</span>
                <span
                  v-if="aiReviewLiveHintText(liveJobFor(look.batchId, look.jobId))"
                  class="mutedText slotReviewHint"
                >
                  {{ aiReviewLiveHintText(liveJobFor(look.batchId, look.jobId)) }}
                </span>
                <span v-if="liveJobFor(look.batchId, look.jobId)?.error || look.error" class="errorText slotErr">
                  {{ liveJobFor(look.batchId, look.jobId)?.error || look.error }}
                </span>
              </div>
              <span class="slotCornerTag accentTag">
                {{ look.overrideImage ? "现成替换图" : look.useBaseDirectly ? "直接沿用原图" : "定妆照" }}
              </span>
            </div>
          </div>

          <div class="assetBody">
            <div class="assetHeadRow">
              <select
                :value="look.characterId"
                class="studioSelect charSelect"
                @change="updateLook(look.id, { characterId: ($event.target as HTMLSelectElement).value })"
              >
                <option v-if="!data.characters.length" value="">请先添加基础人物</option>
                <option v-for="c in data.characters" :key="c.id" :value="c.id">
                  {{ c.name || "未命名角色" }}
                </option>
              </select>
              <input
                :value="look.name"
                class="studioInput assetNameInput"
                maxlength="48"
                placeholder="造型名称（如：雨夜风衣）"
                @input="updateLook(look.id, { name: ($event.target as HTMLInputElement).value })"
              />
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                title="删除此造型"
                aria-label="删除此造型"
                @click="removeLook(look.id)"
              >
                <icon-trash :size="13" />
              </button>
            </div>

            <div class="assetMetaRow">
              <div class="segmented" role="group" aria-label="定妆方式">
                <button
                  type="button"
                  :class="{ active: !look.useBaseDirectly }"
                  @click="updateLook(look.id, { useBaseDirectly: false })"
                >
                  生成换装定妆
                </button>
                <button
                  type="button"
                  :class="{ active: look.useBaseDirectly }"
                  @click="updateLook(look.id, { useBaseDirectly: true })"
                >
                  直接沿用原图
                </button>
              </div>
              <span class="studioTag" :class="lookTagClass(look)">{{ lookStatusLabel(look) }}</span>
              <span v-if="look.sharedAssetId" class="studioTag info">全剧共享</span>
              <span v-if="usedShotsForLook(look.id).length" class="mutedText num usedHint">
                用于第 {{ usedShotsForLook(look.id).join("、") }} 镜
              </span>
              <span v-else class="mutedText usedHint">暂未绑定分镜</span>
            </div>

            <template v-if="!look.useBaseDirectly">
              <textarea
                :value="look.prompt"
                class="studioTextarea assetPromptInput"
                rows="3"
                placeholder="输入 Qwen 换装定妆提示词（保持图 1 人物五官与发型，换穿具体服饰、纯色背景全身/七分身定妆照）…"
                @input="updateLook(look.id, { prompt: ($event.target as HTMLTextAreaElement).value })"
              />

              <div class="outfitRefRow">
                <span class="mutedText">服装参考图（可选图2）：</span>
                <div v-if="look.outfitRefImage" class="miniRefPill">
                  <img :src="resolveImageSourceUrl(pipeline, look.outfitRefImage)" alt="服装参考" />
                  <span class="mono">{{ describeImageSource(look.outfitRefImage) }}</span>
                  <button
                    type="button"
                    class="miniRemoveBtn"
                    title="移除服装参考图"
                    @click="updateLook(look.id, { outfitRefImage: null })"
                  >
                    <icon-x :size="11" />
                  </button>
                </div>
                <div v-else class="miniRefOps">
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="uploading"
                    @click="emit('pickLookOutfitRef', look.id)"
                  >
                    <icon-photo :size="12" />
                    库选服装
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="uploading"
                    @click="emit('uploadLookOutfitRef', look.id)"
                  >
                    <icon-upload :size="12" />
                    上传服装图
                  </button>
                </div>
              </div>
            </template>

            <div
              v-if="!look.useBaseDirectly && !look.overrideImage && finishedAiReviewJob(look.batchId, look.jobId)"
              class="assetReviewBar"
            >
              <span
                class="studioTag"
                :class="finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.status === 'passed' ? 'accent' : 'warn'"
              >
                {{ aiReviewBadgeText(finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!) }}
              </span>
              <span
                v-if="finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.manualPicked && getSelectedReviewAttempt(finishedAiReviewJob(look.batchId, look.jobId)!.aiReview)"
                class="studioTag info"
              >
                已选第 {{ getSelectedReviewAttempt(finishedAiReviewJob(look.batchId, look.jobId)!.aiReview) }} 轮
              </span>
              <span
                class="mutedText assetReviewReason"
                :title="finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.error || finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.reason"
              >
                {{ finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.error || finishedAiReviewJob(look.batchId, look.jobId)!.aiReview!.reason }}
              </span>
              <button
                v-if="finishedAiReviewJob(look.batchId, look.jobId)!.status === 'saved' && getReviewCandidates(finishedAiReviewJob(look.batchId, look.jobId)!.aiReview).length > 1"
                type="button"
                class="studioBtn btnSm assetReviewPickBtn"
                title="查看并按需自行挑选 AI 质检过程产生的图像（可选）"
                @click="openAssetReviewPicker(finishedAiReviewJob(look.batchId, look.jobId)!)"
              >
                <icon-photo :size="12" />
                挑选过程图 ({{ getReviewCandidates(finishedAiReviewJob(look.batchId, look.jobId)!.aiReview).length }})
              </button>
            </div>

            <div class="assetFootOps">
              <button
                v-if="!look.useBaseDirectly"
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="submitting || isJobActiveStatus(liveJobFor(look.batchId, look.jobId)?.status)"
                @click="emit('generateSingleLook', look.id)"
              >
                <icon-rotate v-if="look.outputFile" :size="12" />
                <icon-wand v-else :size="12" />
                {{ look.outputFile ? "重新生成定妆" : "生成定妆照" }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                title="直接从人物库选取一张现成图片作为此造型参考"
                @click="emit('pickLookOverride', look.id)"
              >
                <icon-photo :size="12" />
                库选现成图
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                title="直接上传一张本地现成图片作为此造型参考"
                @click="emit('uploadLookOverride', look.id)"
              >
                <icon-upload :size="12" />
                上传现成图
              </button>
              <button
                v-if="look.overrideImage"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="updateLook(look.id, { overrideImage: null })"
              >
                清除替换
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="cardPanel assetSection">
      <div class="sectionHead">
        <div class="titleGroup">
          <icon-building-lighthouse :size="15" />
          <strong>固定场景基准图（Scenes）</strong>
          <span class="mutedText">默认用 Krea2 文生图出无人空镜；也可上传现成场景图，或对底图走 Qwen 微调</span>
        </div>
        <div class="headActions">
          <button
            v-if="pendingSceneCount > 0"
            type="button"
            class="studioBtn btnSm btnPrimary"
            :disabled="submitting"
            @click="emit('submitScenes')"
          >
            <icon-player-play :size="12" />
            生成全部待产场景 ({{ pendingSceneCount }})
          </button>
          <button type="button" class="studioBtn btnSm" @click="addScene">
            <icon-plus :size="13" />
            新增固定场景
          </button>
        </div>
      </div>

      <div v-if="!data.scenes.length" class="emptyBox">
        <span class="mutedText">当前项目暂无固定场景（单镜临时环境可直接写在分镜提示词中，无需建固定场景；若多镜共用同一空间，点击「新增固定场景」即可）。</span>
      </div>

      <div v-else class="assetCardGrid">
        <article
          v-for="scene in data.scenes"
          :key="scene.id"
          class="assetCard sceneCard"
          :class="{ ready: isSceneEffectiveReady(scene), failed: scene.status === 'failed' }"
        >
          <div
            class="sceneThumbBox"
            :style="{ aspectRatio: sceneAspectRatio }"
            :class="{ clickable: Boolean(scenePreviewUrl(scene)) }"
            @click="openSceneLightbox(scene)"
          >
            <cachedImage
              v-if="scenePreviewUrl(scene)"
              :src="scenePreviewUrl(scene)"
              :cacheKey="`${pipeline.id}:scene:${scene.id}:${sceneCacheVersion(scene)}`"
              :alt="scene.name"
            />
            <div v-else class="slotEmpty">
              <span class="studioTag" :class="sceneTagClass(scene)">{{ sceneStatusLabel(scene) }}</span>
              <span
                v-if="aiReviewLiveHintText(liveJobFor(scene.batchId, scene.jobId))"
                class="mutedText slotReviewHint"
              >
                {{ aiReviewLiveHintText(liveJobFor(scene.batchId, scene.jobId)) }}
              </span>
              <span v-if="liveJobFor(scene.batchId, scene.jobId)?.error || scene.error" class="errorText slotErr">
                {{ liveJobFor(scene.batchId, scene.jobId)?.error || scene.error }}
              </span>
            </div>
            <span class="slotCornerTag accentTag">
              {{ scene.overrideImage ? "现成替换图" : sceneModeLabel(scene.mode) }}
            </span>
          </div>

          <div class="assetBody">
            <div class="assetHeadRow">
              <input
                :value="scene.name"
                class="studioInput assetNameInput"
                maxlength="48"
                placeholder="场景名称（如：雨夜街角咖啡馆）"
                @input="updateScene(scene.id, { name: ($event.target as HTMLInputElement).value })"
              />
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                title="删除此场景"
                aria-label="删除此场景"
                @click="removeScene(scene.id)"
              >
                <icon-trash :size="13" />
              </button>
            </div>

            <div class="assetMetaRow">
              <div class="segmented" role="group" aria-label="场景来源模式">
                <button
                  type="button"
                  :class="{ active: scene.mode === 'krea' }"
                  @click="updateScene(scene.id, { mode: 'krea' })"
                >
                  Krea2 空镜
                </button>
                <button
                  type="button"
                  :class="{ active: scene.mode === 'qwen' }"
                  @click="updateScene(scene.id, { mode: 'qwen' })"
                >
                  底图微调
                </button>
                <button
                  type="button"
                  :class="{ active: scene.mode === 'direct' }"
                  @click="updateScene(scene.id, { mode: 'direct' })"
                >
                  现成底图
                </button>
              </div>
              <span class="studioTag" :class="sceneTagClass(scene)">{{ sceneStatusLabel(scene) }}</span>
              <span v-if="scene.sharedAssetId" class="studioTag info">全剧共享</span>
              <span v-if="usedShotsForScene(scene.id).length" class="mutedText num usedHint">
                用于第 {{ usedShotsForScene(scene.id).join("、") }} 镜
              </span>
            </div>

            <div v-if="scene.mode === 'qwen' || scene.mode === 'direct'" class="outfitRefRow">
              <span class="mutedText">{{ scene.mode === "qwen" ? "场景底图（必填）：" : "现成场景图：" }}</span>
              <div v-if="scene.sourceImage" class="miniRefPill">
                <img :src="resolveImageSourceUrl(pipeline, scene.sourceImage)" alt="场景底图" />
                <span class="mono">{{ describeImageSource(scene.sourceImage) }}</span>
                <button
                  type="button"
                  class="miniRemoveBtn"
                  title="移除底图"
                  @click="updateScene(scene.id, { sourceImage: null })"
                >
                  <icon-x :size="11" />
                </button>
              </div>
              <div class="miniRefOps">
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="uploading"
                  @click="emit('pickSceneSource', scene.id)"
                >
                  <icon-photo :size="12" />
                  库选底图
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="uploading"
                  @click="emit('uploadSceneSource', scene.id)"
                >
                  <icon-upload :size="12" />
                  上传底图
                </button>
              </div>
            </div>

            <textarea
              v-if="scene.mode !== 'direct'"
              :value="scene.prompt"
              class="studioTextarea assetPromptInput"
              rows="3"
              :placeholder="scene.mode === 'krea'
                ? '输入 Krea2 无人空镜场景提示词（空间结构、光线氛围、陈设细节，明确写无人物）…'
                : '输入基于底图的 Qwen 场景微调提示词（例如调整为雨夜暖灯氛围、移除多余路人）…'"
              @input="updateScene(scene.id, { prompt: ($event.target as HTMLTextAreaElement).value })"
            />

            <div
              v-if="scene.mode === 'qwen' && !scene.overrideImage && finishedAiReviewJob(scene.batchId, scene.jobId)"
              class="assetReviewBar"
            >
              <span
                class="studioTag"
                :class="finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.status === 'passed' ? 'accent' : 'warn'"
              >
                {{ aiReviewBadgeText(finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!) }}
              </span>
              <span
                v-if="finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.manualPicked && getSelectedReviewAttempt(finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview)"
                class="studioTag info"
              >
                已选第 {{ getSelectedReviewAttempt(finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview) }} 轮
              </span>
              <span
                class="mutedText assetReviewReason"
                :title="finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.error || finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.reason"
              >
                {{ finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.error || finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview!.reason }}
              </span>
              <button
                v-if="finishedAiReviewJob(scene.batchId, scene.jobId)!.status === 'saved' && getReviewCandidates(finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview).length > 1"
                type="button"
                class="studioBtn btnSm assetReviewPickBtn"
                title="查看并按需自行挑选 AI 质检过程产生的图像（可选）"
                @click="openAssetReviewPicker(finishedAiReviewJob(scene.batchId, scene.jobId)!)"
              >
                <icon-photo :size="12" />
                挑选过程图 ({{ getReviewCandidates(finishedAiReviewJob(scene.batchId, scene.jobId)!.aiReview).length }})
              </button>
            </div>

            <div class="assetFootOps">
              <button
                v-if="scene.mode !== 'direct'"
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="submitting || isJobActiveStatus(liveJobFor(scene.batchId, scene.jobId)?.status)"
                @click="emit('generateSingleScene', scene.id)"
              >
                <icon-rotate v-if="scene.outputFile" :size="12" />
                <icon-wand v-else :size="12" />
                {{ scene.outputFile ? "重新生成场景" : (scene.mode === "krea" ? "生成空镜场景" : "微调生成场景") }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                title="直接从人物库选取现成图片替换"
                @click="emit('pickSceneOverride', scene.id)"
              >
                <icon-photo :size="12" />
                库选现成图
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                title="上传本地现成图片替换"
                @click="emit('uploadSceneOverride', scene.id)"
              >
                <icon-upload :size="12" />
                上传现成图
              </button>
              <button
                v-if="scene.overrideImage"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="updateScene(scene.id, { overrideImage: null })"
              >
                清除替换
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import {
  IconArrowRight,
  IconBuildingLighthouse,
  IconPhoto,
  IconPlayerPlay,
  IconPlus,
  IconRotate,
  IconShirt,
  IconSparkles,
  IconTrash,
  IconUpload,
  IconUser,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import type {
  BatchJob,
  BatchRecord,
  LightboxItem,
  PipelineCharacterLook,
  PipelineScene,
  VideoPipelineData,
  VideoPipelineRecord,
} from "../../types";
import { useStudio } from "../../useStudio";
import cachedImage from "../cachedImage.vue";
import {
  aiReviewBadgeText,
  aiReviewLiveHintText,
  describeImageSource,
  findCharacter,
  findLiveJob,
  getReviewCandidates,
  getSelectedReviewAttempt,
  isJobActiveStatus,
  isLookEffectiveReady,
  isSceneEffectiveReady,
  jobPhaseText,
  makePipelineId,
  resolveAssetVersion,
  resolveImageSourceUrl,
  resolveLookPreviewSource,
  resolveScenePreviewSource,
  sizesForAspectRatio,
  usedShotNumbersForLook,
  usedShotNumbersForScene,
} from "./pipelineHelpers";

const props = defineProps<{
  pipeline: VideoPipelineRecord;
  batches: BatchRecord[];
  submitting: boolean;
  uploading: boolean;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoPipelineData) => void];
  submitAllAssets: [];
  submitLooks: [];
  submitScenes: [];
  generateSingleLook: [lookId: string];
  generateSingleScene: [sceneId: string];
  pickLookOutfitRef: [lookId: string];
  uploadLookOutfitRef: [lookId: string];
  pickLookOverride: [lookId: string];
  uploadLookOverride: [lookId: string];
  pickSceneSource: [sceneId: string];
  uploadSceneSource: [sceneId: string];
  pickSceneOverride: [sceneId: string];
  uploadSceneOverride: [sceneId: string];
  goShots: [];
}>();

const { openLightbox, openReviewPicker } = useStudio();
const data = computed(() => props.pipeline.data);
const sceneAspectRatio = computed(() => sizesForAspectRatio(data.value.aspectRatio).cssRatio);

const readyLookCount = computed(() =>
  data.value.looks.filter(l => isLookEffectiveReady(data.value, l)).length,
);

const readySceneCount = computed(() =>
  data.value.scenes.filter(isSceneEffectiveReady).length,
);

const pendingLookCount = computed(() =>
  data.value.looks.filter(l => !l.useBaseDirectly && !isLookEffectiveReady(data.value, l)).length,
);

const pendingSceneCount = computed(() =>
  data.value.scenes.filter(s => s.mode !== "direct" && !isSceneEffectiveReady(s)).length,
);

const pendingAssetTotal = computed(() => pendingLookCount.value + pendingSceneCount.value);

function characterFor(charId: string) {
  return findCharacter(data.value, charId);
}

function liveJobFor(batchId: string | null, jobId: string | null): BatchJob | null {
  return findLiveJob(props.batches, batchId, jobId);
}

function finishedAiReviewJob(batchId: string | null, jobId: string | null): BatchJob | null {
  const job = liveJobFor(batchId, jobId);
  if (!job?.aiReview || isJobActiveStatus(job.status)) return null;
  return job;
}

function openAssetReviewPicker(job: BatchJob) {
  openReviewPicker(job.batchId, job.id);
}

function lookCacheVersion(look: PipelineCharacterLook): string {
  return resolveAssetVersion(look, liveJobFor(look.batchId, look.jobId));
}

function sceneCacheVersion(scene: PipelineScene): string {
  return resolveAssetVersion(scene, liveJobFor(scene.batchId, scene.jobId));
}

function lookPreviewUrl(look: PipelineCharacterLook): string {
  const src = resolveLookPreviewSource(data.value, look);
  return resolveImageSourceUrl(props.pipeline, src, lookCacheVersion(look));
}

function scenePreviewUrl(scene: PipelineScene): string {
  const src = resolveScenePreviewSource(scene);
  return resolveImageSourceUrl(props.pipeline, src, sceneCacheVersion(scene));
}

function lookStatusLabel(look: PipelineCharacterLook): string {
  if (look.overrideImage) return "已替换现成图";
  if (look.useBaseDirectly) return characterFor(look.characterId)?.baseImage ? "沿用原图" : "缺基础图";
  const job = liveJobFor(look.batchId, look.jobId);
  if (job && isJobActiveStatus(job.status)) return jobPhaseText(job.status);
  if (isLookEffectiveReady(data.value, look)) return "定妆已就绪";
  if (look.status === "failed" || job?.status === "failed") return "生成失败";
  return "待生成";
}

function lookTagClass(look: PipelineCharacterLook): string {
  if (isLookEffectiveReady(data.value, look)) return "accent";
  const job = liveJobFor(look.batchId, look.jobId);
  if (job && isJobActiveStatus(job.status)) return "info";
  if (look.status === "failed" || job?.status === "failed") return "danger";
  return "warn";
}

function sceneStatusLabel(scene: PipelineScene): string {
  if (scene.overrideImage) return "已替换现成图";
  if (scene.mode === "direct") return scene.sourceImage ? "现成图就绪" : "待上传底图";
  const job = liveJobFor(scene.batchId, scene.jobId);
  if (job && isJobActiveStatus(job.status)) return jobPhaseText(job.status);
  if (isSceneEffectiveReady(scene)) return "场景已就绪";
  if (scene.status === "failed" || job?.status === "failed") return "生成失败";
  return "待生成";
}

function sceneTagClass(scene: PipelineScene): string {
  if (isSceneEffectiveReady(scene)) return "accent";
  const job = liveJobFor(scene.batchId, scene.jobId);
  if (job && isJobActiveStatus(job.status)) return "info";
  if (scene.status === "failed" || job?.status === "failed") return "danger";
  return "warn";
}

function sceneModeLabel(mode: PipelineScene["mode"]): string {
  if (mode === "direct") return "现成场景图";
  if (mode === "qwen") return "Qwen 微调";
  return "Krea2 空镜";
}

function usedShotsForLook(lookId: string): number[] {
  return usedShotNumbersForLook(data.value.shots, lookId);
}

function usedShotsForScene(sceneId: string): number[] {
  return usedShotNumbersForScene(data.value.shots, sceneId);
}

function updateLook(lookId: string, patch: Partial<PipelineCharacterLook>) {
  emit("mutate", draft => {
    const item = draft.looks.find(l => l.id === lookId);
    if (item) Object.assign(item, patch);
  });
}

function removeLook(lookId: string) {
  emit("mutate", draft => {
    draft.looks = draft.looks.filter(l => l.id !== lookId);
    draft.shots.forEach(s => {
      s.refs = s.refs.filter(r => !(r.kind === "look" && r.lookId === lookId));
    });
  });
}

function addLook() {
  emit("mutate", draft => {
    const firstCharId = draft.characters[0]?.id ?? "";
    const idx = draft.looks.length + 1;
    draft.looks.push({
      id: makePipelineId("look"),
      characterId: firstCharId,
      name: `服饰造型 ${idx}`,
      outfitDescription: "",
      useBaseDirectly: false,
      prompt: "",
      outfitRefImage: null,
      overrideImage: null,
      outputFolder: null,
      outputFile: null,
      batchId: null,
      jobId: null,
      seed: null,
      status: "idle",
      error: null,
    });
  });
}

function updateScene(sceneId: string, patch: Partial<PipelineScene>) {
  emit("mutate", draft => {
    const item = draft.scenes.find(s => s.id === sceneId);
    if (item) Object.assign(item, patch);
  });
}

function removeScene(sceneId: string) {
  emit("mutate", draft => {
    draft.scenes = draft.scenes.filter(s => s.id !== sceneId);
    draft.shots.forEach(s => {
      s.refs = s.refs.filter(r => !(r.kind === "scene" && r.sceneId === sceneId));
    });
  });
}

function addScene() {
  emit("mutate", draft => {
    const idx = draft.scenes.length + 1;
    draft.scenes.push({
      id: makePipelineId("scene"),
      name: `固定场景 ${idx}`,
      description: "",
      mode: "krea",
      prompt: "",
      sourceImage: null,
      overrideImage: null,
      outputFolder: null,
      outputFile: null,
      batchId: null,
      jobId: null,
      seed: null,
      status: "idle",
      error: null,
    });
  });
}

function openLookLightbox(look: PipelineCharacterLook) {
  const url = lookPreviewUrl(look);
  if (!url) return;
  const char = characterFor(look.characterId);
  const compareUrl = char?.baseImage ? resolveImageSourceUrl(props.pipeline, char.baseImage) : undefined;
  const item: LightboxItem = {
    id: look.id,
    root: props.pipeline.workspaceRoot,
    folder: look.outputFolder || ".",
    filename: look.outputFile || `${look.name}.png`,
    url,
    compareUrl: compareUrl !== url ? compareUrl : undefined,
    compareLabel: char ? `基础原图 · ${char.name}` : "基础原图",
    label: `定妆照 · ${char ? `${char.name} - ` : ""}${look.name}`,
  };
  openLightbox([item], 0);
}

function openSceneLightbox(scene: PipelineScene) {
  const url = scenePreviewUrl(scene);
  if (!url) return;
  const compareUrl = scene.sourceImage ? resolveImageSourceUrl(props.pipeline, scene.sourceImage) : undefined;
  const item: LightboxItem = {
    id: scene.id,
    root: props.pipeline.workspaceRoot,
    folder: scene.outputFolder || ".",
    filename: scene.outputFile || `${scene.name}.png`,
    url,
    compareUrl: compareUrl !== url ? compareUrl : undefined,
    compareLabel: "场景原底图",
    label: `固定场景 · ${scene.name}`,
  };
  openLightbox([item], 0);
}
</script>

<style lang="scss" scoped>
.assetsStep {
  display: flex;
  flex-direction: column;
  gap: 14px;

  .assetsHeaderCard {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;

    .assetsIntro {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;

      .introTitleRow {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
    }

    .assetsHeaderOps {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-left: auto;
    }
  }

  .assetSection {
    display: flex;
    flex-direction: column;
    gap: 12px;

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
      }
    }

    .emptyBox {
      padding: 16px;
      border: 1px dashed var(--studioBorderStrong);
      border-radius: var(--studioRadius);
      text-align: center;
    }

    .assetCardGrid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
      gap: 12px;

      .assetCard {
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadiusLg);
        background: var(--studioBgElevated);
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-width: 0;

        &.ready {
          border-color: var(--studioAccentRing);
        }

        &.failed {
          border-color: var(--studioDanger);
        }

        .lookVisualPair {
          display: grid;
          grid-template-columns: 110px 20px minmax(0, 1fr);
          align-items: center;
          gap: 8px;

          .pairArrow {
            display: grid;
            place-items: center;
            color: var(--studioTextMuted);
          }

          .pairSlot {
            position: relative;
            height: 152px;
            border-radius: var(--studioRadius);
            overflow: hidden;
            background: var(--studioBgImage);
            border: 1px solid var(--studioBorder);

            &.clickable {
              cursor: pointer;
            }

            img,
            :deep(img) {
              width: 100%;
              height: 100%;
              object-fit: cover;
              display: block;
            }
          }
        }

        .sceneThumbBox {
          position: relative;
          width: 100%;
          max-height: 210px;
          border-radius: var(--studioRadius);
          overflow: hidden;
          background: var(--studioBgImage);
          border: 1px solid var(--studioBorder);

          &.clickable {
            cursor: pointer;
          }

          :deep(img) {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }
        }

        .slotEmpty {
          width: 100%;
          height: 100%;
          min-height: 110px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 10px;
          text-align: center;
          color: var(--studioTextMuted);
          font-size: 11.5px;

          .slotReviewHint {
            font-size: 11px;
          }

          .slotErr {
            font-size: 11px;
            overflow-wrap: anywhere;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }
        }

        .slotCornerTag {
          position: absolute;
          left: 6px;
          top: 6px;
          padding: 1px 6px;
          border-radius: var(--studioRadiusSm);
          font-size: 10.5px;
          background: rgba(18, 18, 18, 0.7);
          color: #ffffff;
          backdrop-filter: blur(4px);

          &.accentTag {
            background: color-mix(in srgb, var(--studioAccent) 88%, transparent);
          }
        }

        .assetBody {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 0;

          .assetHeadRow {
            display: flex;
            align-items: center;
            gap: 6px;

            .charSelect {
              width: 118px;
              height: 29px;
              flex-shrink: 0;
            }

            .assetNameInput {
              flex: 1;
              height: 29px;
              font-weight: 600;
            }
          }

          .assetMetaRow {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;

            .usedHint {
              font-size: 11.5px;
              margin-left: auto;
            }
          }

          .assetPromptInput {
            font-size: 12.5px;
            line-height: 1.55;
          }

          .outfitRefRow {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            font-size: 12px;

            .miniRefPill {
              display: inline-flex;
              align-items: center;
              gap: 6px;
              padding: 2px 6px 2px 3px;
              border: 1px solid var(--studioBorder);
              border-radius: var(--studioRadiusSm);
              background: var(--studioBgSurface);
              max-width: 240px;

              img {
                width: 22px;
                height: 22px;
                border-radius: max(0px, calc(var(--studioRadiusSm) - 1px));
                object-fit: cover;
              }

              span {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: 11px;
              }

              .miniRemoveBtn {
                border: none;
                background: transparent;
                cursor: pointer;
                padding: 2px;
                color: var(--studioTextMuted);
                display: grid;
                place-items: center;

                &:hover {
                  color: var(--studioDanger);
                }
              }
            }

            .miniRefOps {
              display: flex;
              align-items: center;
              gap: 4px;
            }
          }

          .assetReviewBar {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 4px 7px;
            border: 1px solid var(--studioBorder);
            border-radius: var(--studioRadiusSm);
            background: var(--studioBgSurface);
            min-width: 0;

            .assetReviewReason {
              flex: 1;
              font-size: 11.5px;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }

            .assetReviewPickBtn {
              flex-shrink: 0;
              height: 24px;
              padding: 0 7px;
              font-size: 11.5px;
            }
          }

          .assetFootOps {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            padding-top: 2px;
          }
        }
      }
    }
  }
}
</style>
