<template>
  <div class="splitView pipelineRoot" :class="{ drawerClosed: !drawerOpen || !showPipelineStage }">
    <div class="canvasPane pipelineMainPane">
      <div class="toolbar pipelineTopbar">
        <div class="projectBar">
          <div class="segmented modeSwitch" role="group" aria-label="制作模式">
            <button
              type="button"
              :class="{ active: workMode === 'story' }"
              @click="switchWorkMode('story')"
            >
              系列故事
            </button>
            <button
              type="button"
              :class="{ active: workMode === 'standalone' }"
              @click="switchWorkMode('standalone')"
            >
              独立短片
            </button>
          </div>

          <template v-if="workMode === 'story' && !inEpisodePipeline">
            <select
              v-if="workspaceStories.length > 0"
              class="studioSelect projectSelect"
              :value="activeStoryId"
              aria-label="选择系列故事"
              @change="selectStory(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="item in workspaceStories" :key="item.id" :value="item.id">
                {{ item.title }} ({{ item.data.episodes.length }} 集)
              </option>
            </select>
            <strong v-else>系列故事总览</strong>

            <button
              type="button"
              class="studioBtn btnSm btnPrimary"
              :disabled="!currentRoot || creatingStory"
              @click="handleCreateStory"
            >
              <icon-plus :size="13" />
              新建故事
            </button>

            <button
              v-if="activeStory"
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="重命名当前故事"
              aria-label="重命名当前故事"
              @click="handleRenameStory"
            >
              <icon-edit :size="13" />
            </button>

            <button
              v-if="activeStory"
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="删除故事记录（不删除已生成文件）"
              aria-label="删除故事记录"
              @click="handleDeleteStory"
            >
              <icon-trash :size="13" />
            </button>

            <span v-if="storySavingState === 'saving'" class="mutedText saveBadge">保存中…</span>
            <span v-else-if="storySavingState === 'saved' && activeStory" class="mutedText saveBadge">已自动保存</span>
          </template>

          <template v-else-if="workMode === 'story' && inEpisodePipeline && activeStory">
            <button
              type="button"
              class="studioBtn btnSm"
              @click="returnToStoryHub"
            >
              <icon-arrow-left :size="13" />
              返回故事总览
            </button>

            <span class="studioTag info storyCrumb" :title="activeStory.title">{{ activeStory.title }}</span>

            <select
              class="studioSelect projectSelect"
              :value="activeEpisodeId"
              aria-label="切换本故事剧集"
              @change="handleOpenStoryEpisode(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="(ep, idx) in activeStory.data.episodes" :key="ep.id" :value="ep.id">
                第 {{ String(idx + 1).padStart(2, "0") }} 集 · {{ ep.title }}
              </option>
            </select>

            <span v-if="savingState === 'saving'" class="mutedText saveBadge">保存中…</span>
            <span v-else-if="savingState === 'saved' && activePipeline" class="mutedText saveBadge">已自动保存</span>
          </template>

          <template v-else>
            <select
              v-if="standalonePipelines.length > 0"
              class="studioSelect projectSelect"
              :value="activePipelineId"
              aria-label="选择独立短片项目"
              @change="selectPipeline(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="item in standalonePipelines" :key="item.id" :value="item.id">
                {{ item.title }} ({{ item.data.shots.length }} 镜)
              </option>
            </select>
            <strong v-else>独立短片流水线</strong>

            <button
              type="button"
              class="studioBtn btnSm btnPrimary"
              :disabled="!currentRoot || creatingProject"
              @click="handleCreateProject"
            >
              <icon-plus :size="13" />
              新建短片
            </button>

            <button
              v-if="activePipeline"
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="重命名当前短片"
              aria-label="重命名当前短片"
              @click="handleRenameProject"
            >
              <icon-edit :size="13" />
            </button>

            <button
              v-if="activePipeline"
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="删除当前短片记录（不会删除已生成文件）"
              aria-label="删除当前短片记录"
              @click="handleDeleteProject"
            >
              <icon-trash :size="13" />
            </button>

            <span v-if="savingState === 'saving'" class="mutedText saveBadge">保存中…</span>
            <span v-else-if="savingState === 'saved' && activePipeline" class="mutedText saveBadge">已自动保存</span>
          </template>
        </div>

        <div class="topbarRight">
          <aiModelBindingPicker
            v-if="showPipelineStage && activePipeline"
            variant="badge"
            :modelValue="activePipeline.data.aiBinding"
            :parentBinding="currentPipelineStory?.data.aiBinding ?? null"
            :globalConfig="bootstrap?.aiConfig"
            :globalReady="bootstrap?.aiKeyConfigured"
            :title="currentPipelineStory ? '当前剧集 AI 模型' : '当前短片 AI 模型'"
            :subtitle="currentPipelineStory
              ? '仅覆盖本集的拆镜策划、提示词微调、视频统筹与 AI 质检'
              : '仅覆盖本短片的拆镜策划、提示词微调、视频统筹与 AI 质检'"
            :inheritSourceName="currentPipelineStory ? '本故事' : '工坊全局'"
            :inheritTag="currentPipelineStory ? '跟随本剧' : '跟随全局'"
            :overrideTag="currentPipelineStory ? '本集指定' : '本片指定'"
            :showGlobalConfigAction="true"
            @update:modelValue="handleUpdatePipelineAiBinding"
            @openGlobalConfig="openAiConfigModal"
          />

          <aiModelBindingPicker
            v-else-if="workMode === 'story' && activeStory"
            variant="badge"
            :modelValue="activeStory.data.aiBinding"
            :globalConfig="bootstrap?.aiConfig"
            :globalReady="bootstrap?.aiKeyConfigured"
            title="全剧默认 AI 模型"
            subtitle="用于故事拓展，并作为未单独覆盖剧集的默认模型"
            inheritSourceName="工坊全局"
            inheritTag="跟随全局"
            overrideTag="全剧指定"
            :showGlobalConfigAction="true"
            @update:modelValue="handleUpdateStoryAiBinding"
            @openGlobalConfig="openAiConfigModal"
          />

          <button
            v-else
            type="button"
            class="studioBtn btnSm"
            :title="bootstrap?.aiConfig.endpoint || '配置 AI 模型 API'"
            @click="openAiConfigModal"
          >
            <span class="aiDot" :class="bootstrap?.aiKeyConfigured ? 'ready' : 'missing'" />
            <span class="mono aiModelLabel">{{ bootstrap?.aiConfig.model || "未配置模型" }}</span>
            <icon-settings :size="13" />
            API 配置
          </button>

          <button
            v-if="showPipelineStage"
            type="button"
            class="studioBtn btnSm"
            :title="drawerOpen ? '折叠参数面板' : '展开参数面板'"
            @click="drawerOpen = !drawerOpen"
          >
            <icon-layout-sidebar-right-collapse v-if="drawerOpen" :size="14" />
            <icon-layout-sidebar-right-expand v-else :size="14" />
            {{ drawerOpen ? "" : "参数配置" }}
          </button>
        </div>
      </div>

      <storyHubView
        v-if="workMode === 'story' && !inEpisodePipeline && activeStory"
        :story="activeStory"
        :pipelines="workspacePipelines"
        :batches="batches"
        :expanding="expandingStory"
        :expandElapsedMs="expandElapsedMs"
        :expandError="expandError"
        :rewritingEpisodeId="rewritingEpisodeId"
        :openingEpisodeId="openingEpisodeId"
        :uploading="uploadingAsset"
        :generatingCharacters="submittingStoryCharacters"
        :concatting="storyConcatting"
        :concatElapsedMs="storyConcatElapsedMs"
        :expandSystemPrompt="storyExpandSystemPrompt"
        :defaultExpandPrompt="bootstrap?.defaultStoryExpandSystemPrompt || ''"
        @mutate="mutateStory"
        @pickStoryCharacter="id => openPicker({ kind: 'storyCharacter', characterId: id })"
        @uploadStoryCharacter="id => triggerUpload({ kind: 'storyCharacter', characterId: id })"
        @dropStoryCharacterFiles="handleDropStoryCharacterFiles"
        @generateStoryCharacter="id => handleSubmitStoryCharacters([id], true)"
        @generateAllStoryCharacters="handleSubmitStoryCharacters()"
        @runExpand="handleExpandStory"
        @stopExpand="stopExpandStory"
        @rewriteEpisode="handleRewriteStoryEpisode"
        @openEpisode="handleOpenStoryEpisode"
        @concatEpisodes="handleConcatStoryEpisodes"
        @stopConcatEpisodes="stopConcatStoryEpisodes"
        @update:expandSystemPrompt="storyExpandSystemPrompt = $event"
      />

      <template v-else-if="showPipelineStage && activePipeline">
        <nav class="stepperBar" aria-label="视频流水线阶段导航">
          <button
            v-for="step in stepItems"
            :key="step.id"
            type="button"
            class="stepPill"
            :class="{ active: activeStep === step.id, done: step.done, running: step.running }"
            @click="goToStep(step.id)"
          >
            <span class="stepNum num">{{ step.num }}</span>
            <div class="stepText">
              <strong>{{ step.label }}</strong>
              <span class="stepSub num">{{ step.sub }}</span>
            </div>
            <span v-if="step.running" class="stepPulseDot" />
            <icon-check v-else-if="step.done" :size="14" class="stepDoneIcon" />
          </button>
        </nav>

        <div
          v-if="autoRunBannerVisible"
          class="autoRunBanner"
          :class="autoRunBannerClass"
        >
          <div class="bannerLeft">
            <span v-if="activePipeline.data.autoRun.active" class="bannerDot" />
            <strong>{{ autoRunTitle }}</strong>
            <span class="bannerMsg">
              {{ activePipeline.data.autoRun.error || activePipeline.data.autoRun.message }}
            </span>
          </div>
          <div class="bannerRight">
            <button
              v-if="activePipeline.data.autoRun.active"
              type="button"
              class="studioBtn btnSm btnDanger"
              @click="handleStopAutoRun"
            >
              <icon-player-stop :size="12" />
              停止自动续跑
            </button>
            <button
              v-else-if="activePipeline.data.autoRun.stage === 'failed'"
              type="button"
              class="studioBtn btnSm btnPrimary"
              @click="handleStartAutoRun"
            >
              <icon-rotate :size="12" />
              继续自动续跑
            </button>
            <button
              v-else-if="activePipeline.data.autoRun.stage === 'done'"
              type="button"
              class="studioBtn btnSm btnPrimary"
              @click="goToStep('video')"
            >
              <icon-video :size="12" />
              查看成片
            </button>
            <button
              v-if="!activePipeline.data.autoRun.active"
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              aria-label="关闭提示"
              @click="dismissAutoRunBanner"
            >
              <icon-x :size="13" />
            </button>
          </div>
        </div>

        <div class="pipelineScroll">
          <pipelinePlanStep
            v-if="activeStep === 'plan'"
            :pipeline="activePipeline"
            :batches="batches"
            :planning="planning"
            :planElapsedMs="planElapsedMs"
            :lastPlanDurationMs="lastPlanDurationMs"
            :planError="planError"
            :uploading="uploadingAsset"
            :generatingCharacters="submittingStoryCharacters"
            :planSystemPrompt="planSystemPrompt"
            :defaultPlanPrompt="bootstrap?.defaultPipelinePlanSystemPrompt || ''"
            @mutate="mutatePipeline"
            @pickCharacterImage="openPickerForCharacter"
            @uploadCharacterImage="triggerUploadForCharacter"
            @generateCharacterImage="handleGeneratePipelineCharacter"
            @dropCharacterFiles="handleDropCharacterFiles"
            @runPlan="handleRunPlan"
            @stopPlan="stopPlan"
            @goStep="goToStep"
            @update:planSystemPrompt="planSystemPrompt = $event"
          />

          <pipelineAssetsStep
            v-else-if="activeStep === 'assets'"
            :pipeline="activePipeline"
            :batches="batches"
            :submitting="submittingAssets"
            :uploading="uploadingAsset"
            @mutate="mutatePipeline"
            @submitAllAssets="handleSubmitAssets()"
            @submitLooks="handleSubmitAssets({ onlyLooks: true })"
            @submitScenes="handleSubmitAssets({ onlyScenes: true })"
            @generateSingleLook="handleGenerateSingleLook"
            @generateSingleScene="handleGenerateSingleScene"
            @pickLookOutfitRef="id => openPicker({ kind: 'lookOutfitRef', lookId: id })"
            @uploadLookOutfitRef="id => triggerUpload({ kind: 'lookOutfitRef', lookId: id })"
            @pickLookOverride="id => openPicker({ kind: 'lookOverride', lookId: id })"
            @uploadLookOverride="id => triggerUpload({ kind: 'lookOverride', lookId: id })"
            @pickSceneSource="id => openPicker({ kind: 'sceneSource', sceneId: id })"
            @uploadSceneSource="id => triggerUpload({ kind: 'sceneSource', sceneId: id })"
            @pickSceneOverride="id => openPicker({ kind: 'sceneOverride', sceneId: id })"
            @uploadSceneOverride="id => triggerUpload({ kind: 'sceneOverride', sceneId: id })"
            @goShots="goToStep('shots')"
          />

          <pipelineShotsStep
            v-else-if="activeStep === 'shots'"
            :pipeline="activePipeline"
            :batches="batches"
            :submitting="submittingShots"
            :uploading="uploadingAsset"
            @mutate="mutatePipeline"
            @submitPendingShots="handleSubmitShots()"
            @submitSelectedShots="ids => handleSubmitShots({ shotIds: ids, force: true })"
            @generateSingleShot="id => handleSubmitShots({ shotIds: [id], force: true })"
            @rerollShot="id => handleSubmitShots({ shotIds: [id], force: true, rerollSeed: true })"
            @pickShotCustomRef="id => openPicker({ kind: 'shotCustomRef', shotId: id })"
            @uploadShotCustomRef="id => triggerUpload({ kind: 'shotCustomRef', shotId: id })"
            @dropShotFiles="handleDropShotFiles"
            @goPlan="goToStep('plan')"
            @goAssets="goToStep('assets')"
          />

          <pipelineVideoStep
            v-else
            :pipeline="activePipeline"
            :batches="batches"
            :h3ModelsReady="h3ModelsReady"
            :generatingPrompts="generatingVideoPrompts"
            :promptElapsedMs="videoPromptElapsedMs"
            :promptError="videoPromptError"
            :submittingVideo="submittingVideo"
            :concatting="concatting"
            :concatElapsedMs="concatElapsedMs"
            :h3SingleSysPrompt="h3SingleSysPrompt"
            :h3MultiSysPrompt="h3MultiSysPrompt"
            @mutate="mutatePipeline"
            @generateVideoPrompts="handleGenerateVideoPrompts"
            @generateSingleShotPrompt="handleGenerateSingleShotVideoPrompt"
            @generateSingleGroupPrompt="handleGenerateSingleGroupVideoPrompt"
            @stopGeneratePrompts="stopGenerateVideoPrompts"
            @submitSingleShotVideo="handleSubmitSingleShotVideo"
            @submitSingleGroupVideo="handleSubmitSingleGroupVideo"
            @manualConcat="handleManualConcat"
            @stopConcat="stopConcat"
            @goShots="goToStep('shots')"
            @update:h3SingleSysPrompt="h3SingleSysPrompt = $event"
            @update:h3MultiSysPrompt="h3MultiSysPrompt = $event"
          />
        </div>

        <footer class="pipelineFooterBar">
          <div class="footerLeft">
            <span v-if="liveProgress.maxSteps > 0" class="studioTag info num">
              ComfyUI 采样 {{ liveProgress.step }} / {{ liveProgress.maxSteps }}
            </span>
            <span class="footerSummaryText num">{{ footerSummary }}</span>
          </div>

          <div class="footerRight">
            <button
              v-if="activePipeline.data.shots.length > 0 && !activePipeline.data.autoRun.active"
              type="button"
              class="studioBtn"
              :disabled="startingAutoRun || planning"
              title="自动串联执行所有未完成阶段：定妆与场景 ➔ 分镜画面 ➔ AI 写视频词 ➔ H3 视频与自动拼接"
              @click="handleStartAutoRun"
            >
              <icon-bolt :size="14" />
              {{ startingAutoRun ? "启动中…" : "一键全自动跑完" }}
            </button>

            <button
              v-if="prevStep"
              type="button"
              class="studioBtn"
              @click="goToStep(prevStep)"
            >
              ← 上一步
            </button>

            <button
              v-if="activeStep === 'assets' && pendingAssetCount > 0"
              type="button"
              class="studioBtn btnPrimary"
              :disabled="submittingAssets"
              @click="handleSubmitAssets()"
            >
              <icon-player-play :size="14" />
              生成待产资产 ({{ pendingAssetCount }})
            </button>

            <button
              v-else-if="activeStep === 'shots' && pendingShotCount > 0"
              type="button"
              class="studioBtn btnPrimary"
              :disabled="submittingShots"
              @click="handleSubmitShots()"
            >
              <icon-player-play :size="14" />
              生成未出分镜 ({{ pendingShotCount }})
            </button>

            <button
              v-else-if="activeStep === 'video'"
              type="button"
              class="studioBtn btnPrimary"
              :disabled="!canSubmitVideoAction"
              @click="handleSubmitVideo()"
            >
              <icon-sparkles v-if="submittingVideo" :size="14" />
              <icon-video v-else :size="14" />
              {{ videoFooterBtnText }}
            </button>

            <button
              v-if="nextStep"
              type="button"
              class="studioBtn"
              :class="{ btnPrimary: activeStep === 'plan' || (activeStep === 'assets' && pendingAssetCount === 0) || (activeStep === 'shots' && pendingShotCount === 0) }"
              @click="goToStep(nextStep)"
            >
              下一步 →
            </button>
          </div>
        </footer>
      </template>

      <div v-else class="emptyPipelineStage">
        <div class="emptyHero">
          <div class="heroIcon">
            <icon-movie :size="28" />
          </div>
          <h2>{{ workMode === "story" ? "从一句话到多集系列故事的视频流水线" : "从脚本到成片的独立短片流水线" }}</h2>
          <p class="mutedText">
            {{ workMode === "story"
              ? "先设定世界观背景与全局画风，由 AI 将简单想法拓展为完整故事并拆分为多集剧集；全剧自动共享人物定妆照与固定场景，每集独立生成分镜与视频，最后还能一键串联为完整长视频。"
              : "先通过 AI 拆解人物换装定妆照与固定场景空镜，再让下方分镜直接引用对应定妆/场景图保持高度一致，最后逐镜或合集生成 H3 视频并自动拼接成片。" }}
          </p>
          <div class="heroActions">
            <button
              v-if="workMode === 'story'"
              type="button"
              class="studioBtn btnPrimary btnLg"
              :disabled="!currentRoot || creatingStory"
              @click="handleCreateStory"
            >
              <icon-plus :size="15" />
              {{ creatingStory ? "创建中…" : "新建系列故事（多集）" }}
            </button>
            <button
              type="button"
              class="studioBtn btnLg"
              :class="{ btnPrimary: workMode === 'standalone' }"
              :disabled="!currentRoot || creatingProject"
              @click="workMode === 'story' ? switchWorkMode('standalone') : handleCreateProject()"
            >
              <icon-plus v-if="workMode === 'standalone'" :size="15" />
              {{ workMode === "story"
                ? (standalonePipelines.length ? `切换到独立短片 (${standalonePipelines.length})` : "或新建单集独立短片")
                : (creatingProject ? "创建中…" : "新建独立短片项目") }}
            </button>
            <button
              v-if="legacyStoryboardBatches.length > 0"
              type="button"
              class="studioBtn btnLg"
              @click="setTab('queue')"
            >
              查看旧版分镜队列 ({{ legacyStoryboardBatches.length }})
            </button>
          </div>
        </div>
      </div>
    </div>

    <pipelineInspector
      v-if="drawerOpen && showPipelineStage && activePipeline"
      :pipeline="activePipeline"
      :activeStep="activeStep"
      @mutate="mutatePipeline"
      @h3ModelsReady="h3ModelsReady = $event"
    />

    <input
      ref="uploadInputRef"
      type="file"
      hidden
      multiple
      accept="image/png,image/jpeg,image/webp"
      @change="handleUploadInputChange"
    />

    <workspaceImagePicker
      :open="pickerOpen"
      @close="pickerOpen = false"
      @select="handleWorkspacePicked"
      @selectFile="handleAssetFilePicked"
    />

    <aiModelConfig
      v-model:open="aiModalOpen"
      modal
      title="AI 提示词与策划模型配置"
      hint="与「提示词生成器」「工作台设置」共享；支持直接复用 Toonflow 文本模型或自定义兼容接口。"
      :aiConfig="bootstrap?.aiConfig"
      :aiKeyConfigured="bootstrap?.aiKeyConfigured"
      @saved="handleAiConfigSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { refreshModelChoices } from "@/stores/settings";
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconEdit,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconMovie,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRotate,
  IconSettings,
  IconSparkles,
  IconTrash,
  IconVideo,
  IconX,
} from "@tabler/icons-vue";
import { studioApi } from "../api";
import aiModelBindingPicker from "../components/aiModelBindingPicker.vue";
import aiModelConfig from "../components/aiModelConfig.vue";
import pipelineAssetsStep from "../components/pipeline/pipelineAssetsStep.vue";
import {
  clonePlain,
  findLiveJob,
  isJobActiveStatus,
  isLookEffectiveReady,
  isSceneEffectiveReady,
  isShotEffectiveReady,
  makePipelineId,
  resolveShotVideo,
  validatePipelineImageFile,
} from "../components/pipeline/pipelineHelpers";
import pipelineInspector from "../components/pipeline/pipelineInspector.vue";
import pipelinePlanStep from "../components/pipeline/pipelinePlanStep.vue";
import pipelineShotsStep from "../components/pipeline/pipelineShotsStep.vue";
import pipelineVideoStep from "../components/pipeline/pipelineVideoStep.vue";
import storyHubView from "../components/pipeline/storyHubView.vue";
import workspaceImagePicker, { type PickedWorkspaceImage } from "../components/workspaceImagePicker.vue";
import { formatDuration } from "../naming";
import { resolveStylePreset } from "../stylePresets";
import type {
  AiProfile,
  PipelineCharacter,
  PipelineCharacterLook,
  PipelineImageSource,
  PipelineScene,
  PipelineShot,
  PipelineStep,
  PipelineVideoMode,
  ShotTransitionType,
  StudioAiBinding,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryData,
  VideoStoryRecord,
} from "../types";
import { useStudio } from "../useStudio";

type ImageTarget =
  | { kind: "storyCharacter"; characterId: string | null }
  | { kind: "character"; characterId: string | null }
  | { kind: "lookOutfitRef"; lookId: string }
  | { kind: "lookOverride"; lookId: string }
  | { kind: "sceneSource"; sceneId: string }
  | { kind: "sceneOverride"; sceneId: string }
  | { kind: "shotCustomRef"; shotId: string };

const {
  bootstrap,
  scan,
  currentRoot,
  batches,
  pipelines,
  stories,
  liveProgress,
  refreshBatches,
  refreshPipelines,
  upsertPipeline,
  removePipelineLocal,
  upsertStory,
  removeStoryLocal,
  applyAiProfile,
  pushToast,
  setTab,
} = useStudio();

const workMode = ref<"story" | "standalone">(
  localStorage.getItem("avatarStudio.workMode") === "standalone" ? "standalone" : "story",
);
const activeStoryId = ref(localStorage.getItem("avatarStudio.activeStoryId") || "");
const localStory = ref<VideoStoryRecord | null>(null);
const storySavingState = ref<"idle" | "saving" | "saved">("idle");
const creatingStory = ref(false);
const activeEpisodeId = ref("");
const inEpisodePipeline = ref(false);
const storyExpandSystemPrompt = ref("");
const expandingStory = ref(false);
const expandElapsedMs = ref(0);
const expandError = ref("");
const expandAbort = shallowRef<AbortController>();
let expandTimer: number | null = null;
const rewritingEpisodeId = ref<string | null>(null);
const openingEpisodeId = ref<string | null>(null);
const storyConcatting = ref(false);
const storyConcatElapsedMs = ref(0);
const storyConcatAbort = shallowRef<AbortController>();
let storyConcatTimer: number | null = null;
let storyDirty = false;
let storySaveDebounceTimer: number | null = null;
let storyInFlightSave: Promise<void> | null = null;

const drawerOpen = ref(true);
const activePipelineId = ref(localStorage.getItem("avatarStudio.activePipelineId") || "");
const localPipeline = ref<VideoPipelineRecord | null>(null);
const savingState = ref<"idle" | "saving" | "saved">("idle");
const creatingProject = ref(false);
const uploadingAsset = ref(false);
const h3ModelsReady = ref(false);

const planSystemPrompt = ref("");
const h3SingleSysPrompt = ref("");
const h3MultiSysPrompt = ref("");

const planning = ref(false);
const planElapsedMs = ref(0);
const lastPlanDurationMs = ref<number | null>(null);
const planError = ref("");
const planAbort = shallowRef<AbortController>();
let planTimer: number | null = null;

const submittingStoryCharacters = ref(false);
const submittingAssets = ref(false);
const submittingShots = ref(false);
const submittingVideo = ref(false);
const startingAutoRun = ref(false);

const generatingVideoPrompts = ref(false);
const videoPromptElapsedMs = ref(0);
const videoPromptError = ref("");
const videoPromptAbort = shallowRef<AbortController>();
let videoPromptTimer: number | null = null;

const concatting = ref(false);
const concatElapsedMs = ref(0);
const concatAbort = shallowRef<AbortController>();
let concatTimer: number | null = null;

const uploadInputRef = ref<HTMLInputElement | null>(null);
const pickerOpen = ref(false);
let pendingImageTarget: ImageTarget | null = null;

const aiModalOpen = ref(false);

const dismissedAutoRunAt = ref(0);
let dirty = false;
let saveDebounceTimer: number | null = null;
let inFlightSave: Promise<void> | null = null;

watch(
  () => bootstrap.value?.defaultPipelinePlanSystemPrompt,
  val => {
    if (val && !planSystemPrompt.value) planSystemPrompt.value = val;
  },
  { immediate: true },
);

watch(
  () => bootstrap.value?.defaultStoryExpandSystemPrompt,
  val => {
    if (val && !storyExpandSystemPrompt.value) storyExpandSystemPrompt.value = val;
  },
  { immediate: true },
);

const workspacePipelines = computed(() =>
  pipelines.value.filter(p => !currentRoot.value || p.workspaceRoot === currentRoot.value),
);

const standalonePipelines = computed(() =>
  workspacePipelines.value.filter(p => !p.data.storyId),
);

const workspaceStories = computed(() =>
  stories.value.filter(s => !currentRoot.value || s.workspaceRoot === currentRoot.value),
);

const activeStory = computed(() => localStory.value);
const showPipelineStage = computed(() =>
  workMode.value === "standalone" ? Boolean(activePipeline.value) : (inEpisodePipeline.value && Boolean(activePipeline.value)),
);

const legacyStoryboardBatches = computed(() =>
  batches.value.filter(b => b.mode === "storyboard" && !b.config.pipelineId && (!currentRoot.value || b.workspaceRoot === currentRoot.value)),
);

watch(
  workspaceStories,
  list => {
    if (!list.length) {
      activeStoryId.value = "";
      localStory.value = null;
      if (workMode.value === "story") {
        inEpisodePipeline.value = false;
        activeEpisodeId.value = "";
      }
      return;
    }
    const found = list.find(s => s.id === activeStoryId.value);
    if (!found) {
      activeStoryId.value = list[0]!.id;
      localStorage.setItem("avatarStudio.activeStoryId", activeStoryId.value);
      localStory.value = clonePlain(list[0]!);
      storyDirty = false;
      return;
    }
    if (!localStory.value || localStory.value.id !== found.id) {
      localStory.value = clonePlain(found);
      storyDirty = false;
      return;
    }
    if (!storyDirty) {
      localStory.value = clonePlain(found);
    } else {
      localStory.value.data.storyFolder = found.data.storyFolder;
      localStory.value.data.sharedLooks = clonePlain(found.data.sharedLooks);
      localStory.value.data.sharedScenes = clonePlain(found.data.sharedScenes);
      localStory.value.data.compiledVideos = clonePlain(found.data.compiledVideos);
      for (const sEp of found.data.episodes) {
        const tEp = localStory.value.data.episodes.find(e => e.id === sEp.id);
        if (tEp && sEp.pipelineId && !tEp.pipelineId) tEp.pipelineId = sEp.pipelineId;
      }
      for (const sChar of found.data.characters) {
        const tChar = localStory.value.data.characters.find(c => c.id === sChar.id);
        if (!tChar) continue;
        const sameJob = Boolean(tChar.jobId && tChar.jobId === sChar.jobId);
        if (sameJob || (!tChar.baseImage && sChar.baseImage)) {
          tChar.batchId = sChar.batchId ?? null;
          tChar.jobId = sChar.jobId ?? null;
          tChar.seed = sChar.seed ?? null;
          tChar.status = sChar.status ?? tChar.status;
          tChar.error = sChar.error ?? null;
          if (sChar.baseImage) {
            tChar.baseImage = clonePlain(sChar.baseImage);
            tChar.imageVersion = sChar.imageVersion ?? tChar.imageVersion ?? null;
          }
        }
      }
    }
  },
  { immediate: true, deep: true },
);

watch(
  [workspacePipelines, workMode, inEpisodePipeline],
  ([list, mode, inEp]) => {
    const pool = mode === "standalone" ? list.filter(p => !p.data.storyId) : list;
    if (mode === "story" && !inEp) return;
    if (!pool.length) {
      activePipelineId.value = "";
      localPipeline.value = null;
      return;
    }
    const found = pool.find(p => p.id === activePipelineId.value);
    if (!found) {
      activePipelineId.value = pool[0]!.id;
      if (mode === "standalone") localStorage.setItem("avatarStudio.activePipelineId", activePipelineId.value);
      localPipeline.value = clonePlain(pool[0]!);
      dirty = false;
      return;
    }
    if (!localPipeline.value || localPipeline.value.id !== found.id) {
      localPipeline.value = clonePlain(found);
      dirty = false;
      return;
    }
    if (!dirty) {
      localPipeline.value = clonePlain(found);
    } else {
      // 仅合并后端实时状态字段，避免覆盖用户正在输入的文本。
      mergeServerRuntimeFields(localPipeline.value, found);
    }
  },
  { immediate: true, deep: true },
);

function mergeServerRuntimeFields(target: VideoPipelineRecord, server: VideoPipelineRecord) {
  target.data.autoRun = clonePlain(server.data.autoRun);
  target.data.outputFolder = server.data.outputFolder;
  target.data.assetsFolder = server.data.assetsFolder;
  target.data.assetBatchIds = [...server.data.assetBatchIds];
  target.data.storyboardBatchIds = [...server.data.storyboardBatchIds];
  target.data.videoBatchIds = [...server.data.videoBatchIds];
  target.data.stitchedVideos = clonePlain(server.data.stitchedVideos);
  if (server.data.mergedH3Prompt && !target.data.mergedH3Prompt) {
    target.data.mergedH3Prompt = server.data.mergedH3Prompt;
    target.data.mergedH3PromptDurationMs = server.data.mergedH3PromptDurationMs;
  }
  for (const sChar of server.data.characters) {
    const tChar = target.data.characters.find(c => c.id === sChar.id);
    if (!tChar) continue;
    const sameJob = Boolean(tChar.jobId && tChar.jobId === sChar.jobId);
    if (sameJob || (!tChar.baseImage && sChar.baseImage)) {
      tChar.batchId = sChar.batchId ?? null;
      tChar.jobId = sChar.jobId ?? null;
      tChar.seed = sChar.seed ?? null;
      tChar.status = sChar.status ?? tChar.status;
      tChar.error = sChar.error ?? null;
      if (sChar.baseImage) {
        tChar.baseImage = clonePlain(sChar.baseImage);
        tChar.imageVersion = sChar.imageVersion ?? tChar.imageVersion ?? null;
      }
    }
  }
  for (const sLook of server.data.looks) {
    const tLook = target.data.looks.find(l => l.id === sLook.id);
    if (tLook) {
      tLook.outputFolder = sLook.outputFolder;
      tLook.outputFile = sLook.outputFile;
      tLook.batchId = sLook.batchId;
      tLook.jobId = sLook.jobId;
      tLook.seed = sLook.seed;
      tLook.imageVersion = sLook.imageVersion ?? tLook.imageVersion ?? null;
      tLook.status = sLook.status;
      tLook.error = sLook.error;
    }
  }
  for (const sScene of server.data.scenes) {
    const tScene = target.data.scenes.find(s => s.id === sScene.id);
    if (tScene) {
      tScene.outputFolder = sScene.outputFolder;
      tScene.outputFile = sScene.outputFile;
      tScene.batchId = sScene.batchId;
      tScene.jobId = sScene.jobId;
      tScene.seed = sScene.seed;
      tScene.imageVersion = sScene.imageVersion ?? tScene.imageVersion ?? null;
      tScene.status = sScene.status;
      tScene.error = sScene.error;
    }
  }
  for (const sShot of server.data.shots) {
    const tShot = target.data.shots.find(s => s.id === sShot.id);
    if (tShot) {
      tShot.outputFolder = sShot.outputFolder;
      tShot.outputFile = sShot.outputFile;
      tShot.batchId = sShot.batchId;
      tShot.jobId = sShot.jobId;
      tShot.seed = sShot.seed;
      tShot.imageVersion = sShot.imageVersion ?? tShot.imageVersion ?? null;
      tShot.status = sShot.status;
      tShot.error = sShot.error;
      tShot.videoBatchId = sShot.videoBatchId;
      tShot.videoJobId = sShot.videoJobId;
      tShot.videoOutputFolder = sShot.videoOutputFolder ?? tShot.videoOutputFolder ?? null;
      tShot.videoOutputFile = sShot.videoOutputFile;
      tShot.videoUpdatedAt = sShot.videoUpdatedAt ?? tShot.videoUpdatedAt ?? null;
      if (sShot.videoTakes?.length) {
        tShot.videoTakes = clonePlain(sShot.videoTakes);
      }
      if (sShot.h3Prompt && !tShot.h3Prompt) {
        tShot.h3Prompt = sShot.h3Prompt;
        tShot.h3PromptDurationMs = sShot.h3PromptDurationMs;
      }
    }
  }
  if (server.data.videoGroups?.length && target.data.videoGroups?.length) {
    for (const sGroup of server.data.videoGroups) {
      const tGroup = target.data.videoGroups.find(g => g.id === sGroup.id);
      if (!tGroup) continue;
      tGroup.videoBatchId = sGroup.videoBatchId ?? null;
      tGroup.videoJobId = sGroup.videoJobId ?? null;
      tGroup.videoOutputFolder = sGroup.videoOutputFolder ?? tGroup.videoOutputFolder ?? null;
      tGroup.videoOutputFile = sGroup.videoOutputFile ?? null;
      tGroup.videoUpdatedAt = sGroup.videoUpdatedAt ?? tGroup.videoUpdatedAt ?? null;
      if (sGroup.videoTakes?.length) {
        tGroup.videoTakes = clonePlain(sGroup.videoTakes);
      }
      if (sGroup.h3Prompt && !tGroup.h3Prompt) {
        tGroup.h3Prompt = sGroup.h3Prompt;
        tGroup.h3PromptDurationMs = sGroup.h3PromptDurationMs;
      }
    }
  }
}

const activePipeline = computed(() => localPipeline.value);
const activeStep = computed<PipelineStep>(() => activePipeline.value?.data.activeStep ?? "plan");
const currentPipelineStory = computed<VideoStoryRecord | null>(() => {
  const sid = activePipeline.value?.data.storyId;
  if (!sid) return null;
  if (localStory.value?.id === sid) return localStory.value;
  return workspaceStories.value.find(s => s.id === sid) ?? null;
});

provide("avatarStudioPipelineScope", () => {
  const current = activePipeline.value;
  if (!current) return {};
  return {
    pipelineId: current.id,
    storyId: current.data.storyId || undefined,
    episodeId: current.data.episodeId || undefined,
    aiBinding: current.data.aiBinding ?? null,
  };
});

function handleUpdateStoryAiBinding(binding: StudioAiBinding | null) {
  mutateStory(draft => {
    draft.aiBinding = binding;
  });
}

function handleUpdatePipelineAiBinding(binding: StudioAiBinding | null) {
  const current = activePipeline.value;
  if (!current) return;
  mutatePipeline(draft => {
    draft.aiBinding = binding;
  });
  if (current.data.storyId && current.data.episodeId && localStory.value?.id === current.data.storyId) {
    const matchedEp = localStory.value.data.episodes.find(e => e.id === current.data.episodeId);
    if (matchedEp) matchedEp.aiBinding = binding;
  }
}

onMounted(() => {
  void refreshModelChoices().catch(() => {});
});

async function switchWorkMode(next: "story" | "standalone") {
  if (workMode.value === next) return;
  await flushSave();
  await flushStorySave();
  workMode.value = next;
  localStorage.setItem("avatarStudio.workMode", next);
  if (next === "story") {
    inEpisodePipeline.value = false;
    activeEpisodeId.value = "";
  } else {
    inEpisodePipeline.value = false;
    const savedId = localStorage.getItem("avatarStudio.activePipelineId") || "";
    const target = standalonePipelines.value.find(p => p.id === savedId) ?? standalonePipelines.value[0] ?? null;
    activePipelineId.value = target?.id ?? "";
    localPipeline.value = target ? clonePlain(target) : null;
    dirty = false;
  }
}

async function selectStory(id: string) {
  if (id === activeStoryId.value) return;
  await flushStorySave();
  activeStoryId.value = id;
  localStorage.setItem("avatarStudio.activeStoryId", id);
  const target = workspaceStories.value.find(s => s.id === id) ?? null;
  localStory.value = target ? clonePlain(target) : null;
  storyDirty = false;
}

function scheduleStorySave() {
  storyDirty = true;
  if (storySaveDebounceTimer !== null) window.clearTimeout(storySaveDebounceTimer);
  storySaveDebounceTimer = window.setTimeout(() => {
    storySaveDebounceTimer = null;
    void flushStorySave();
  }, 550);
}

async function flushStorySave(): Promise<void> {
  if (storySaveDebounceTimer !== null) {
    window.clearTimeout(storySaveDebounceTimer);
    storySaveDebounceTimer = null;
  }
  if (!storyDirty || !localStory.value) {
    if (storyInFlightSave) await storyInFlightSave;
    return;
  }
  const snapshot = clonePlain(localStory.value);
  storyDirty = false;
  storySavingState.value = "saving";
  const run = studioApi.saveStory({
    id: snapshot.id,
    title: snapshot.title,
    data: snapshot.data,
  }).then(saved => {
    upsertStory(saved);
    storySavingState.value = "saved";
  }).catch(error => {
    storyDirty = true;
    storySavingState.value = "idle";
    pushToast({ kind: "error", text: `保存故事失败：${error instanceof Error ? error.message : String(error)}` });
  }).finally(() => {
    if (storyInFlightSave === run) storyInFlightSave = null;
  });
  storyInFlightSave = run;
  await run;
}

function mutateStory(updater: (draft: VideoStoryData) => void) {
  if (!localStory.value) return;
  updater(localStory.value.data);
  scheduleStorySave();
}

async function handleCreateStory() {
  if (!currentRoot.value || creatingStory.value) return;
  await flushStorySave();
  creatingStory.value = true;
  try {
    const firstTopFolder = scan.value?.folders.find(f => f.folder !== ".")?.folder.split("/")[0] || ".";
    const created = await studioApi.createStory({
      root: currentRoot.value,
      parentFolder: firstTopFolder,
      aspectRatio: "16:9",
    });
    upsertStory(created);
    activeStoryId.value = created.id;
    localStorage.setItem("avatarStudio.activeStoryId", created.id);
    localStory.value = clonePlain(created);
    storyDirty = false;
    inEpisodePipeline.value = false;
    activeEpisodeId.value = "";
    pushToast({ kind: "success", text: `已新建系列故事「${created.title}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    creatingStory.value = false;
  }
}

async function handleRenameStory() {
  const current = activeStory.value;
  if (!current) return;
  try {
    const { value } = await ElMessageBox.prompt("请输入新的系列故事名称", "重命名故事", {
      inputValue: current.title,
      confirmButtonText: "保存",
      cancelButtonText: "取消",
      inputValidator: val => (val && val.trim().length <= 120 ? true : "请输入 1 至 120 个字符的名称"),
    });
    const nextTitle = value.trim();
    if (!nextTitle || nextTitle === current.title) return;
    current.title = nextTitle;
    storyDirty = true;
    await flushStorySave();
    pushToast({ kind: "success", text: `故事已重命名为「${nextTitle}」` });
  } catch {
    // 用户取消
  }
}

async function handleDeleteStory() {
  const current = activeStory.value;
  if (!current) return;
  const ok = await ElMessageBox.confirm(
    `确定删除系列故事「${current.title}」的配置记录吗？已保存在工作区磁盘中的所有剧集图片和视频文件不会被删除。`,
    "删除故事记录",
    { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" },
  ).then(() => true, () => false);
  if (!ok) return;
  try {
    await studioApi.deleteStory(current.id);
    removeStoryLocal(current.id);
    inEpisodePipeline.value = false;
    activeEpisodeId.value = "";
    pushToast({ kind: "info", text: `已删除故事记录「${current.title}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function stopExpandTimer() {
  if (expandTimer !== null) {
    window.clearInterval(expandTimer);
    expandTimer = null;
  }
}

async function handleExpandStory() {
  const current = activeStory.value;
  if (!current || expandingStory.value || !current.data.premise.trim()) return;
  if (current.data.episodes.length > 0) {
    const ok = await ElMessageBox.confirm(
      "重新拓展故事会替换当前的大纲与剧集规划列表（已生成的历史文件不会被删除），确定继续？",
      "确认重新拓展",
      { confirmButtonText: "继续拓展", cancelButtonText: "取消", type: "warning" },
    ).then(() => true, () => false);
    if (!ok) return;
  }

  const controller = new AbortController();
  expandAbort.value = controller;
  expandingStory.value = true;
  expandError.value = "";
  const startedAt = performance.now();
  expandElapsedMs.value = 0;
  stopExpandTimer();
  expandTimer = window.setInterval(() => {
    expandElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);

  try {
    await flushStorySave();
    const d = current.data;
    const style = resolveStylePreset(d.stylePresetId, d.customStyleText);
    const episodeCount = d.episodeCountMode === "auto" ? 0 : Math.min(20, Math.max(2, Math.round(d.targetEpisodeCount || 4)));
    const expanded = await studioApi.expandStory(
      {
        storyId: current.id,
        aiBinding: d.aiBinding ?? null,
        background: d.background.trim(),
        premise: d.premise.trim(),
        episodeCount,
        aspectRatio: d.aspectRatio,
        styleLabel: style.label,
        stylePrompt: style.imagePrompt,
        characters: d.characters.map(c => ({
          name: c.name,
          description: c.description,
          hasImage: Boolean(c.baseImage),
        })),
        systemPrompt: storyExpandSystemPrompt.value.trim() || bootstrap.value?.defaultStoryExpandSystemPrompt || undefined,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;

    let finalCharCount = current.data.characters.length;
    let pendingPlaceholderCount = 0;

    mutateStory(draft => {
      draft.outline = expanded.outline;
      if (expanded.characters.length > 0) {
        const previous = draft.characters;
        const claimed = new Set<string>();
        const merged: PipelineCharacter[] = [];

        for (const item of expanded.characters) {
          let matched: PipelineCharacter | undefined;
          if (item.existingIndex && item.existingIndex >= 1 && item.existingIndex <= previous.length) {
            const candidate = previous[item.existingIndex - 1];
            if (candidate && !claimed.has(candidate.id)) matched = candidate;
          }
          if (!matched && item.name.trim()) {
            const normalizedName = item.name.trim();
            matched = previous.find(c => !claimed.has(c.id) && c.name.trim() === normalizedName);
          }

          if (matched) {
            claimed.add(matched.id);
            const hasDefaultName = !matched.name.trim() || /^角色\s*\d+$/.test(matched.name.trim());
            merged.push({
              ...matched,
              name: matched.baseImage && !hasDefaultName ? matched.name : (item.name || matched.name),
              description: matched.description.trim() ? matched.description : item.description,
              portraitPrompt: matched.portraitPrompt?.trim() ? matched.portraitPrompt : item.portraitPrompt,
            });
          } else {
            merged.push({
              id: makePipelineId("char"),
              name: item.name,
              description: item.description,
              baseImage: null,
              portraitPrompt: item.portraitPrompt,
              batchId: null,
              jobId: null,
              seed: null,
              imageVersion: null,
              status: "idle",
              error: null,
            });
          }
        }

        // 保留用户已绑图但未被 AI 显式引用的旧角色，避免静默丢图。
        for (const oldChar of previous) {
          if (!claimed.has(oldChar.id) && oldChar.baseImage) {
            merged.push(oldChar);
          }
        }
        draft.characters = merged;
      }
      finalCharCount = draft.characters.length;
      pendingPlaceholderCount = draft.characters.filter(c => !c.baseImage).length;

      draft.episodes = expanded.episodes.map((ep, idx) => ({
        id: makePipelineId("ep"),
        episodeNumber: idx + 1,
        title: ep.title,
        synopsis: ep.synopsis,
        continuityNote: ep.continuityNote,
        suggestedShots: ep.suggestedShots,
        pipelineId: null,
      }));
      if (
        expanded.title
        && (!current.title.trim() || current.title.startsWith("未命名") || current.title.startsWith("新系列故事"))
      ) {
        current.title = expanded.title;
      }
    });
    await flushStorySave();
    const charSummary = finalCharCount > 0
      ? `确定 ${finalCharCount} 位全局基础人物${pendingPlaceholderCount > 0 ? `（${pendingPlaceholderCount} 位已占位，可生成或从人物库选用）` : ""}，`
      : "";
    pushToast({
      kind: "success",
      text: `故事拓展完成：${charSummary}规划 ${expanded.episodes.length} 集剧集（耗时 ${formatDuration(Math.round(performance.now() - startedAt))}）`,
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      expandError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopExpandTimer();
    if (expandAbort.value === controller) expandAbort.value = undefined;
    expandingStory.value = false;
  }
}

function stopExpandStory() {
  expandAbort.value?.abort();
}

async function handleRewriteStoryEpisode(episodeId: string) {
  const current = activeStory.value;
  if (!current || rewritingEpisodeId.value) return;
  const epIdx = current.data.episodes.findIndex(e => e.id === episodeId);
  if (epIdx < 0) return;
  const ep = current.data.episodes[epIdx]!;
  let feedback = "";
  try {
    const res = await ElMessageBox.prompt(
      "可选填写修改方向（留空则直接让 AI 结合全剧大纲与上下集扩写润色本集）",
      `AI 重写第 ${String(epIdx + 1).padStart(2, "0")} 集 · ${ep.title}`,
      {
        inputPlaceholder: "例如：增加一个雨夜换装转场、加重情感冲突、结尾留悬念…",
        confirmButtonText: "开始重写",
        cancelButtonText: "取消",
      },
    );
    feedback = (res.value || "").trim();
  } catch {
    return;
  }

  rewritingEpisodeId.value = episodeId;
  try {
    await flushStorySave();
    const d = current.data;
    const style = resolveStylePreset(d.stylePresetId, d.customStyleText);
    const prev = epIdx > 0 ? d.episodes[epIdx - 1] : null;
    const next = epIdx < d.episodes.length - 1 ? d.episodes[epIdx + 1] : null;
    const rewritten = await studioApi.rewriteStoryEpisode({
      storyId: current.id,
      episodeId: ep.id,
      aiBinding: ep.aiBinding ?? null,
      storyTitle: current.title,
      background: d.background,
      outline: d.outline,
      episodeNumber: epIdx + 1,
      currentTitle: ep.title,
      currentSynopsis: ep.synopsis,
      prevSummary: prev ? `第${epIdx}集《${prev.title}》：${prev.synopsis}` : "",
      nextSummary: next ? `第${epIdx + 2}集《${next.title}》：${next.synopsis}` : "",
      feedback,
      characters: d.characters.map(c => ({ name: c.name, description: c.description })),
      styleLabel: style.label,
      stylePrompt: style.imagePrompt,
    });
    mutateStory(draft => {
      const target = draft.episodes.find(item => item.id === episodeId);
      if (target) {
        target.title = rewritten.title;
        target.synopsis = rewritten.synopsis;
        target.continuityNote = rewritten.continuityNote;
        target.suggestedShots = rewritten.suggestedShots;
      }
    });
    await flushStorySave();
    pushToast({ kind: "success", text: `第 ${String(epIdx + 1).padStart(2, "0")} 集剧情已重写更新` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    rewritingEpisodeId.value = null;
  }
}

async function handleOpenStoryEpisode(episodeId: string) {
  const current = activeStory.value;
  if (!current || openingEpisodeId.value) return;
  await flushSave();
  await flushStorySave();
  openingEpisodeId.value = episodeId;
  try {
    const res = await studioApi.openStoryEpisode({
      storyId: current.id,
      episodeId,
    });
    upsertStory(res.story);
    localStory.value = clonePlain(res.story);
    storyDirty = false;
    upsertPipeline(res.pipeline);
    activeEpisodeId.value = episodeId;
    activePipelineId.value = res.pipeline.id;
    localPipeline.value = clonePlain(res.pipeline);
    dirty = false;
    inEpisodePipeline.value = true;
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    openingEpisodeId.value = null;
  }
}

async function handleSubmitStoryCharacters(characterIds?: string[], force = false) {
  const current = activeStory.value;
  if (!current || submittingStoryCharacters.value) return;
  submittingStoryCharacters.value = true;
  try {
    await flushStorySave();
    const res = await studioApi.submitStoryCharacters({
      storyId: current.id,
      ...(characterIds?.length ? { characterIds } : {}),
      force,
    });
    upsertStory(res.story);
    if (localStory.value?.id === res.story.id) {
      localStory.value = clonePlain(res.story);
      storyDirty = false;
    }
    await refreshBatches();
    pushToast({
      kind: res.batch ? "success" : "info",
      text: res.batch
        ? `已提交 ${res.batch.items.length} 位基础人物的生成任务到队列`
        : "所有基础人物均已配图",
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingStoryCharacters.value = false;
  }
}

async function handleGeneratePipelineCharacter(characterId: string) {
  const current = activePipeline.value;
  if (!current?.data.storyId || submittingStoryCharacters.value) return;
  submittingStoryCharacters.value = true;
  try {
    await flushSave();
    const res = await studioApi.submitStoryCharacters({
      storyId: current.data.storyId,
      characterIds: [characterId],
      force: true,
    });
    upsertStory(res.story);
    await Promise.all([refreshBatches(), refreshPipelines(current.workspaceRoot)]);
    pushToast({ kind: "success", text: "已提交该基础人物的生成任务到队列" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingStoryCharacters.value = false;
  }
}

async function returnToStoryHub() {
  await flushSave();
  inEpisodePipeline.value = false;
  activeEpisodeId.value = "";
}

function stopStoryConcatTimer() {
  if (storyConcatTimer !== null) {
    window.clearInterval(storyConcatTimer);
    storyConcatTimer = null;
  }
}

async function handleConcatStoryEpisodes(clips: { folder: string; filename: string }[]) {
  const current = activeStory.value;
  if (!current || storyConcatting.value || clips.length < 2) return;
  await flushStorySave();
  const controller = new AbortController();
  storyConcatAbort.value = controller;
  storyConcatting.value = true;
  const startedAt = performance.now();
  storyConcatElapsedMs.value = 0;
  stopStoryConcatTimer();
  storyConcatTimer = window.setInterval(() => {
    storyConcatElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 150);

  try {
    const res = await studioApi.concatStoryEpisodes(
      { storyId: current.id, clips },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    upsertStory(res.story);
    localStory.value = clonePlain(res.story);
    storyDirty = false;
    pushToast({
      kind: "success",
      text: `已将 ${res.stitched.clipCount} 集成片串联为 ${res.stitched.filename}（耗时 ${formatDuration(res.stitched.durationMs)}）`,
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    }
  } finally {
    stopStoryConcatTimer();
    if (storyConcatAbort.value === controller) storyConcatAbort.value = undefined;
    storyConcatting.value = false;
  }
}

function stopConcatStoryEpisodes() {
  storyConcatAbort.value?.abort();
}

async function selectPipeline(id: string) {
  if (id === activePipelineId.value) return;
  await flushSave();
  activePipelineId.value = id;
  localStorage.setItem("avatarStudio.activePipelineId", id);
  const target = workspacePipelines.value.find(p => p.id === id) ?? null;
  localPipeline.value = target ? clonePlain(target) : null;
  dirty = false;
}

function scheduleSave() {
  dirty = true;
  if (saveDebounceTimer !== null) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(() => {
    saveDebounceTimer = null;
    void flushSave();
  }, 550);
}

async function flushSave(): Promise<void> {
  if (saveDebounceTimer !== null) {
    window.clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  if (!dirty || !localPipeline.value) {
    if (inFlightSave) await inFlightSave;
    return;
  }
  const snapshot = clonePlain(localPipeline.value);
  dirty = false;
  savingState.value = "saving";
  const run = studioApi.savePipeline({
    id: snapshot.id,
    title: snapshot.title,
    data: snapshot.data,
  }).then(saved => {
    upsertPipeline(saved);
    savingState.value = "saved";
  }).catch(error => {
    dirty = true;
    savingState.value = "idle";
    pushToast({ kind: "error", text: `保存项目失败：${error instanceof Error ? error.message : String(error)}` });
  }).finally(() => {
    if (inFlightSave === run) inFlightSave = null;
  });
  inFlightSave = run;
  await run;
}

function mutatePipeline(updater: (draft: VideoPipelineData) => void) {
  if (!localPipeline.value) return;
  updater(localPipeline.value.data);
  scheduleSave();
}

function goToStep(step: PipelineStep) {
  mutatePipeline(draft => {
    draft.activeStep = step;
  });
}

const stepOrder: PipelineStep[] = ["plan", "assets", "shots", "video"];
const prevStep = computed<PipelineStep | null>(() => {
  const idx = stepOrder.indexOf(activeStep.value);
  return idx > 0 ? stepOrder[idx - 1]! : null;
});
const nextStep = computed<PipelineStep | null>(() => {
  const idx = stepOrder.indexOf(activeStep.value);
  return idx >= 0 && idx < stepOrder.length - 1 ? stepOrder[idx + 1]! : null;
});

const pendingLookCount = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return 0;
  return d.looks.filter(l => !l.useBaseDirectly && !isLookEffectiveReady(d, l)).length;
});
const pendingSceneCount = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return 0;
  return d.scenes.filter(s => s.mode !== "direct" && !isSceneEffectiveReady(s)).length;
});
const pendingAssetCount = computed(() => pendingLookCount.value + pendingSceneCount.value);

const readyShotCount = computed(() =>
  (activePipeline.value?.data.shots ?? []).filter(isShotEffectiveReady).length,
);
const pendingShotCount = computed(() =>
  (activePipeline.value?.data.shots ?? []).filter(s => !isShotEffectiveReady(s)).length,
);

const isAssetsRunning = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return false;
  return d.looks.some(l => isJobActiveStatus(findLiveJob(batches.value, l.batchId, l.jobId)?.status))
    || d.scenes.some(s => isJobActiveStatus(findLiveJob(batches.value, s.batchId, s.jobId)?.status));
});

const isShotsRunning = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return false;
  return d.shots.some(s => isJobActiveStatus(findLiveJob(batches.value, s.batchId, s.jobId)?.status));
});

const pipelineVideoBatches = computed(() =>
  activePipeline.value
    ? batches.value.filter(b => b.mode === "h3" && b.config.pipelineId === activePipeline.value!.id)
    : [],
);

const isVideoRunning = computed(() =>
  pipelineVideoBatches.value.some(b => ["running", "queued", "pausing"].includes(b.state))
  || generatingVideoPrompts.value
  || concatting.value,
);

const finalVideoCount = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return 0;
  const mergedSaved = pipelineVideoBatches.value
    .filter(b => b.config.mergedStoryboardVideo)
    .flatMap(b => b.items)
    .filter(j => j.status === "saved").length;
  return d.stitchedVideos.length + mergedSaved;
});

const singleVideoSavedCount = computed(() => {
  const current = activePipeline.value;
  if (!current) return 0;
  return current.data.shots.filter(s => Boolean(resolveShotVideo(current, s, batches.value))).length;
});

const stepItems = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return [];
  const totalAssets = d.looks.length + d.scenes.length;
  const readyAssets = d.looks.filter(l => isLookEffectiveReady(d, l)).length
    + d.scenes.filter(isSceneEffectiveReady).length;
  return [
    {
      id: "plan" as PipelineStep,
      num: "01",
      label: "脚本策划",
      sub: d.shots.length ? `${d.shots.length} 镜 · ${d.characters.length} 人` : "输入剧情与角色",
      done: d.shots.length > 0,
      running: planning.value,
    },
    {
      id: "assets" as PipelineStep,
      num: "02",
      label: "定妆定景",
      sub: totalAssets ? `就绪 ${readyAssets}/${totalAssets}` : "无需前置资产",
      done: totalAssets > 0 && pendingAssetCount.value === 0,
      running: isAssetsRunning.value,
    },
    {
      id: "shots" as PipelineStep,
      num: "03",
      label: "分镜画面",
      sub: d.shots.length ? `出图 ${readyShotCount.value}/${d.shots.length}` : "待策划",
      done: d.shots.length > 0 && readyShotCount.value === d.shots.length,
      running: isShotsRunning.value,
    },
    {
      id: "video" as PipelineStep,
      num: "04",
      label: "视频成片",
      sub: finalVideoCount.value > 0
        ? `成片 ${finalVideoCount.value} 条`
        : singleVideoSavedCount.value > 0
          ? `单镜 ${singleVideoSavedCount.value} 条`
          : "待生成视频",
      done: finalVideoCount.value > 0 || (d.shots.length > 0 && singleVideoSavedCount.value === d.shots.length),
      running: isVideoRunning.value,
    },
  ];
});

const autoRunBannerVisible = computed(() => {
  const ar = activePipeline.value?.data.autoRun;
  if (!ar) return false;
  if (ar.active) return true;
  if (ar.stage === "idle") return false;
  return ar.updatedAt > dismissedAutoRunAt.value;
});

const autoRunBannerClass = computed(() => {
  const ar = activePipeline.value?.data.autoRun;
  if (!ar) return "";
  if (ar.stage === "failed") return "danger";
  if (ar.stage === "done") return "success";
  if (ar.stage === "paused") return "warn";
  return "info";
});

const autoRunTitle = computed(() => {
  const ar = activePipeline.value?.data.autoRun;
  if (!ar) return "";
  const map: Record<string, string> = {
    assets: "全自动流水线 · 正在生成定妆照与固定场景",
    shots: "全自动流水线 · 正在批量渲染分镜图",
    videoPrompts: "全自动流水线 · AI 正在编写 H3 视频提示词",
    video: "全自动流水线 · 正在渲染 H3 视频与成片",
    paused: "全自动流水线 · 已暂停",
    failed: "全自动流水线 · 执行受阻",
    done: "全自动流水线 · 全部完成",
  };
  return map[ar.stage] || "全自动流水线";
});

function dismissAutoRunBanner() {
  if (activePipeline.value) {
    dismissedAutoRunAt.value = activePipeline.value.data.autoRun.updatedAt;
  }
}

const selectedReadyShotsForVideo = computed(() => {
  const ready = (activePipeline.value?.data.shots ?? []).filter(isShotEffectiveReady);
  const picked = ready.filter(s => s.selectedForVideo !== false);
  return picked.length ? picked : ready;
});

const validVideoGroups = computed(() => {
  const d = activePipeline.value?.data;
  if (!d?.videoGroups?.length) return [];
  const readyIds = new Set(d.shots.filter(isShotEffectiveReady).map(s => s.id));
  return d.videoGroups
    .map(g => ({ ...g, shotIds: g.shotIds.filter(id => readyIds.has(id)) }))
    .filter(g => g.shotIds.length > 0 && g.shotIds.length <= 9);
});

const canSubmitVideoAction = computed(() => {
  const d = activePipeline.value?.data;
  if (!d || submittingVideo.value || generatingVideoPrompts.value || !h3ModelsReady.value) return false;
  if (!selectedReadyShotsForVideo.value.length) return false;
  if (d.videoMode === "merged") {
    return selectedReadyShotsForVideo.value.length <= 9 && Boolean(d.mergedH3Prompt.trim());
  }
  if (d.videoMode === "grouped") {
    return validVideoGroups.value.length > 0 && validVideoGroups.value.every(g => Boolean(g.h3Prompt.trim()));
  }
  return selectedReadyShotsForVideo.value.every(s => Boolean(s.h3Prompt.trim()));
});

const videoFooterBtnText = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return "生成视频";
  if (submittingVideo.value) return "提交中…";
  if (d.videoMode === "merged") return `生成多镜合集视频 (${selectedReadyShotsForVideo.value.length} 镜)`;
  if (d.videoMode === "grouped") {
    return `生成 ${validVideoGroups.value.length} 场分组视频${d.autoConcat && validVideoGroups.value.length >= 2 ? "并拼接" : ""}`;
  }
  return `生成 ${selectedReadyShotsForVideo.value.length} 条分镜视频${d.autoConcat && selectedReadyShotsForVideo.value.length >= 2 ? "并拼接" : ""}`;
});

const footerSummary = computed(() => {
  const d = activePipeline.value?.data;
  if (!d) return "";
  if (activeStep.value === "plan") {
    return `${d.aspectRatio} · ${d.characters.length} 位基础人物 · ${d.shots.length} 镜`;
  }
  if (activeStep.value === "assets") {
    return pendingAssetCount.value > 0
      ? `还有 ${pendingAssetCount.value} 项定妆/场景待生成`
      : "全部定妆与固定场景已就绪，可进入分镜出图";
  }
  if (activeStep.value === "shots") {
    return `分镜图已出 ${readyShotCount.value} / ${d.shots.length} · 尺寸 ${d.imageSize}`;
  }
  if (d.videoMode === "merged") {
    return `全集直出模式 · ${selectedReadyShotsForVideo.value.length} 镜 · ${d.h3Size}`;
  }
  if (d.videoMode === "grouped") {
    return `场次分组模式 · ${validVideoGroups.value.length} 场 (${selectedReadyShotsForVideo.value.length} 镜) · ${d.h3Size}${d.autoConcat ? " · 自动拼接" : ""}`;
  }
  return `逐镜模式 · 已选 ${selectedReadyShotsForVideo.value.length} 镜 · ${d.h3Size}${d.autoConcat ? " · 自动拼接" : ""}`;
});

async function handleCreateProject() {
  if (!currentRoot.value || creatingProject.value) return;
  await flushSave();
  creatingProject.value = true;
  try {
    const firstTopFolder = scan.value?.folders.find(f => f.folder !== ".")?.folder.split("/")[0] || ".";
    const created = await studioApi.createPipeline({
      root: currentRoot.value,
      parentFolder: firstTopFolder,
      aspectRatio: "16:9",
    });
    upsertPipeline(created);
    activePipelineId.value = created.id;
    localStorage.setItem("avatarStudio.activePipelineId", created.id);
    localPipeline.value = clonePlain(created);
    dirty = false;
    pushToast({ kind: "success", text: `已新建视频项目「${created.title}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    creatingProject.value = false;
  }
}

async function handleRenameProject() {
  const current = activePipeline.value;
  if (!current) return;
  try {
    const { value } = await ElMessageBox.prompt("请输入新的视频项目名称", "重命名项目", {
      inputValue: current.title,
      confirmButtonText: "保存",
      cancelButtonText: "取消",
      inputValidator: val => (val && val.trim().length <= 120 ? true : "请输入 1 至 120 个字符的项目名称"),
    });
    const nextTitle = value.trim();
    if (!nextTitle || nextTitle === current.title) return;
    current.title = nextTitle;
    dirty = true;
    await flushSave();
    pushToast({ kind: "success", text: `已重命名为「${nextTitle}」` });
  } catch {
    // 用户取消
  }
}

async function handleDeleteProject() {
  const current = activePipeline.value;
  if (!current) return;
  const ok = await ElMessageBox.confirm(
    `确定删除视频项目「${current.title}」的配置记录吗？已保存在工作区磁盘中的图片与视频文件不会被删除。`,
    "删除项目记录",
    { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" },
  ).then(() => true, () => false);
  if (!ok) return;
  try {
    await studioApi.deletePipeline(current.id);
    removePipelineLocal(current.id);
    pushToast({ kind: "info", text: `已删除项目记录「${current.title}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function openPicker(target: ImageTarget) {
  pendingImageTarget = target;
  pickerOpen.value = true;
}

function triggerUpload(target: ImageTarget) {
  pendingImageTarget = target;
  uploadInputRef.value?.click();
}

function openPickerForCharacter(characterId: string | null) {
  openPicker({ kind: "character", characterId });
}

function triggerUploadForCharacter(characterId: string | null) {
  triggerUpload({ kind: "character", characterId });
}

function applyImageSourceToTarget(target: ImageTarget, source: PipelineImageSource, defaultLabel?: string) {
  if (target.kind === "storyCharacter") {
    mutateStory(draft => {
      if (target.characterId) {
        const char = draft.characters.find(c => c.id === target.characterId);
        if (char) {
          char.baseImage = source;
          char.batchId = null;
          char.jobId = null;
          char.status = "ready";
          char.error = null;
          char.imageVersion = Date.now();
        }
      } else {
        const nextIdx = draft.characters.length + 1;
        const guessedName = defaultLabel?.replace(/\.[^.]+$/, "").slice(0, 20) || `角色 ${nextIdx}`;
        draft.characters.push({
          id: makePipelineId("char"),
          name: guessedName,
          description: "",
          baseImage: source,
          portraitPrompt: "",
          batchId: null,
          jobId: null,
          seed: null,
          imageVersion: Date.now(),
          status: "ready",
          error: null,
        });
        if (draft.characters.length === 1 && source.kind === "workspace" && !draft.storyFolder) {
          draft.parentFolder = source.folder === "." ? "." : source.folder.split("/")[0]!;
        }
      }
    });
    return;
  }
  mutatePipeline(draft => {
    if (target.kind === "character") {
      if (target.characterId) {
        const char = draft.characters.find(c => c.id === target.characterId);
        if (char) {
          char.baseImage = source;
          char.batchId = null;
          char.jobId = null;
          char.status = "ready";
          char.error = null;
          char.imageVersion = Date.now();
        }
      } else {
        const nextIdx = draft.characters.length + 1;
        const guessedName = defaultLabel?.replace(/\.[^.]+$/, "").slice(0, 20) || `角色 ${nextIdx}`;
        const char: PipelineCharacter = {
          id: makePipelineId("char"),
          name: guessedName,
          description: "",
          baseImage: source,
          portraitPrompt: "",
          batchId: null,
          jobId: null,
          seed: null,
          imageVersion: Date.now(),
          status: "ready",
          error: null,
        };
        draft.characters.push(char);
        if (draft.characters.length === 1 && source.kind === "workspace" && !draft.outputFolder) {
          const top = source.folder === "." ? "." : source.folder.split("/")[0]!;
          draft.parentFolder = top;
        }
      }
      return;
    }
    if (target.kind === "lookOutfitRef") {
      const look = draft.looks.find(l => l.id === target.lookId);
      if (look) look.outfitRefImage = source;
      return;
    }
    if (target.kind === "lookOverride") {
      const look = draft.looks.find(l => l.id === target.lookId);
      if (look) {
        look.overrideImage = source;
        look.imageVersion = Date.now();
        look.status = "ready";
        look.error = null;
      }
      return;
    }
    if (target.kind === "sceneSource") {
      const scene = draft.scenes.find(s => s.id === target.sceneId);
      if (scene) {
        scene.sourceImage = source;
        scene.imageVersion = Date.now();
        if (scene.mode === "direct") scene.status = "ready";
      }
      return;
    }
    if (target.kind === "sceneOverride") {
      const scene = draft.scenes.find(s => s.id === target.sceneId);
      if (scene) {
        scene.overrideImage = source;
        scene.imageVersion = Date.now();
        scene.status = "ready";
        scene.error = null;
      }
      return;
    }
    if (target.kind === "shotCustomRef") {
      const shot = draft.shots.find(s => s.id === target.shotId);
      if (shot && shot.refs.length < 3) {
        shot.refs.push({ kind: "image", source, label: defaultLabel });
      }
    }
  });
}

function handleWorkspacePicked(picked: PickedWorkspaceImage) {
  const target = pendingImageTarget;
  pendingImageTarget = null;
  if (!target) return;
  const folderLabel = picked.folder === "." ? picked.filename : picked.folder.split("/")[0];
  applyImageSourceToTarget(
    target,
    { kind: "workspace", folder: picked.folder, filename: picked.filename },
    folderLabel,
  );
}

async function handleAssetFilePicked(file: File) {
  const target = pendingImageTarget;
  pendingImageTarget = null;
  if (!target) return;
  await uploadFilesForTarget([file], target);
}

async function uploadFilesForTarget(files: File[], target: ImageTarget) {
  if (!files.length || uploadingAsset.value) return;
  if (target.kind === "storyCharacter") {
    const story = activeStory.value;
    if (!story) return;
    uploadingAsset.value = true;
    try {
      const batch = target.characterId === null ? files.slice(0, 6) : files.slice(0, 1);
      await Promise.all(batch.map(validatePipelineImageFile));
      for (const file of batch) {
        const uploaded = await studioApi.uploadStoryAsset(story.id, file);
        applyImageSourceToTarget(
          target,
          { kind: "storyAsset", storyId: story.id, assetId: uploaded.assetId, filename: uploaded.filename },
          file.name,
        );
      }
      await flushStorySave();
    } catch (error) {
      pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      uploadingAsset.value = false;
    }
    return;
  }
  const current = activePipeline.value;
  if (!current) return;
  uploadingAsset.value = true;
  try {
    const batch = target.kind === "character" && target.characterId === null ? files.slice(0, 6) : files.slice(0, 1);
    await Promise.all(batch.map(validatePipelineImageFile));
    const parentStoryId = target.kind === "character" ? current.data.storyId : null;
    for (const file of batch) {
      if (parentStoryId) {
        const uploaded = await studioApi.uploadStoryAsset(parentStoryId, file);
        applyImageSourceToTarget(
          target,
          { kind: "storyAsset", storyId: parentStoryId, assetId: uploaded.assetId, filename: uploaded.filename },
          file.name,
        );
      } else {
        const uploaded = await studioApi.uploadPipelineAsset(current.id, file);
        applyImageSourceToTarget(
          target,
          { kind: "pipelineAsset", assetId: uploaded.assetId, filename: uploaded.filename },
          file.name,
        );
      }
    }
    await flushSave();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    uploadingAsset.value = false;
  }
}

async function handleDropStoryCharacterFiles(files: File[], characterId: string | null = null) {
  await uploadFilesForTarget(files, { kind: "storyCharacter", characterId });
}

async function handleUploadInputChange(e: Event) {
  const input = e.currentTarget as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  const target = pendingImageTarget;
  pendingImageTarget = null;
  if (!files.length || !target) return;
  await uploadFilesForTarget(files, target);
}

async function handleDropCharacterFiles(files: File[]) {
  await uploadFilesForTarget(files, { kind: "character", characterId: null });
}

async function handleDropShotFiles(shotId: string, files: File[]) {
  const current = activePipeline.value;
  if (!current || !files.length || uploadingAsset.value) return;
  const shot = current.data.shots.find(s => s.id === shotId);
  if (!shot) return;
  const remain = 3 - shot.refs.length;
  if (remain <= 0) {
    pushToast({ kind: "warn", text: "每镜最多只能绑定 3 张参考图" });
    return;
  }
  uploadingAsset.value = true;
  try {
    const batch = files.slice(0, remain);
    await Promise.all(batch.map(validatePipelineImageFile));
    for (const file of batch) {
      const uploaded = await studioApi.uploadPipelineAsset(current.id, file);
      applyImageSourceToTarget(
        { kind: "shotCustomRef", shotId },
        { kind: "pipelineAsset", assetId: uploaded.assetId, filename: uploaded.filename },
        file.name,
      );
    }
    await flushSave();
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    uploadingAsset.value = false;
  }
}

function stopPlanTimer() {
  if (planTimer !== null) {
    window.clearInterval(planTimer);
    planTimer = null;
  }
}

async function handleRunPlan() {
  const current = activePipeline.value;
  if (!current || planning.value || !current.data.script.trim()) return;
  if (current.data.shots.length > 0) {
    const ok = await ElMessageBox.confirm(
      "重新 AI 拆解策划将替换当前的造型清单、固定场景清单与分镜列表，确定继续？",
      "确认重新策划",
      { confirmButtonText: "继续拆解", cancelButtonText: "取消", type: "warning" },
    ).then(() => true, () => false);
    if (!ok) return;
  }

  const controller = new AbortController();
  planAbort.value = controller;
  planning.value = true;
  planError.value = "";
  const startedAt = performance.now();
  planElapsedMs.value = 0;
  stopPlanTimer();
  planTimer = window.setInterval(() => {
    planElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);

  try {
    const d = current.data;
    const style = resolveStylePreset(d.stylePresetId, d.customStyleText);
    const targetCount = d.countMode === "auto" ? 0 : Math.min(30, Math.max(1, Math.round(d.shotCount || 6)));
    const parentStory = d.storyId ? workspaceStories.value.find(s => s.id === d.storyId) ?? null : null;
    const existingLooksPayload = parentStory
      ? parentStory.data.sharedLooks.map(l => ({
          id: l.id,
          characterIndex: Math.max(1, d.characters.findIndex(c => c.id === l.characterId) + 1),
          name: l.name,
          outfitDescription: l.outfitDescription,
          ready: Boolean(l.image),
        }))
      : [];
    const existingScenesPayload = parentStory
      ? parentStory.data.sharedScenes.map(s => ({
          id: s.id,
          name: s.name,
          description: s.description,
          ready: Boolean(s.image),
        }))
      : [];
    const storyContext = parentStory
      ? [
          parentStory.data.background.trim() ? `世界观：${parentStory.data.background.trim()}` : "",
          parentStory.data.outline.trim() ? `全剧大纲：${parentStory.data.outline.trim()}` : "",
        ].filter(Boolean).join("\n")
      : "";

    await flushSave();
    const plan = await studioApi.planPipeline(
      {
        pipelineId: current.id,
        storyId: d.storyId || undefined,
        episodeId: d.episodeId || undefined,
        aiBinding: d.aiBinding ?? null,
        script: d.script.trim(),
        count: targetCount,
        aspectRatio: d.aspectRatio,
        styleLabel: style.label,
        stylePrompt: style.imagePrompt,
        characters: d.characters.map(c => ({ name: c.name, description: c.description })),
        ...(existingLooksPayload.length ? { existingLooks: existingLooksPayload } : {}),
        ...(existingScenesPayload.length ? { existingScenes: existingScenesPayload } : {}),
        ...(storyContext ? { storyContext } : {}),
        systemPrompt: planSystemPrompt.value.trim() || bootstrap.value?.defaultPipelinePlanSystemPrompt || undefined,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;

    const elapsed = Math.round(performance.now() - startedAt);
    lastPlanDurationMs.value = elapsed;
    let reusedCount = 0;

    mutatePipeline(draft => {
      if (!draft.characters.length) {
        draft.characters.push({
          id: makePipelineId("char"),
          name: "主角",
          description: "",
          baseImage: null,
        });
      }
      const lookIdByKey = new Map<string, string>();
      const newLooks: PipelineCharacterLook[] = plan.looks.map(item => {
        const id = makePipelineId("look");
        lookIdByKey.set(item.key, id);
        const reused = item.reuseExistingId
          ? parentStory?.data.sharedLooks.find(s => s.id === item.reuseExistingId) ?? null
          : null;
        const char = reused
          ? (draft.characters.find(c => c.id === reused.characterId) ?? draft.characters[item.characterIndex - 1] ?? draft.characters[0]!)
          : (draft.characters[item.characterIndex - 1] ?? draft.characters[0]!);
        const reusedImg = reused?.image ?? null;
        if (reused && reusedImg) reusedCount++;
        return {
          id,
          characterId: char.id,
          sharedAssetId: reused?.id ?? null,
          name: reused?.name || item.name,
          outfitDescription: reused?.outfitDescription || item.outfitDescription,
          useBaseDirectly: reused ? false : item.useBaseDirectly,
          prompt: reused?.prompt || item.prompt,
          outfitRefImage: null,
          overrideImage: reusedImg && reusedImg.kind !== "workspace" ? clonePlain(reusedImg) : null,
          outputFolder: reusedImg?.kind === "workspace" ? reusedImg.folder : null,
          outputFile: reusedImg?.kind === "workspace" ? reusedImg.filename : null,
          batchId: null,
          jobId: null,
          seed: null,
          imageVersion: reused?.updatedAt ?? null,
          status: reusedImg ? "ready" : (item.useBaseDirectly && char.baseImage ? "ready" : "idle"),
          error: null,
        };
      });

      const sceneIdByKey = new Map<string, string>();
      const newScenes: PipelineScene[] = plan.scenes.map(item => {
        const id = makePipelineId("scene");
        sceneIdByKey.set(item.key, id);
        const reused = item.reuseExistingId
          ? parentStory?.data.sharedScenes.find(s => s.id === item.reuseExistingId) ?? null
          : null;
        const reusedImg = reused?.image ?? null;
        if (reused && reusedImg) reusedCount++;
        return {
          id,
          sharedAssetId: reused?.id ?? null,
          name: reused?.name || item.name,
          description: reused?.description || item.description,
          mode: reused?.mode || "krea",
          prompt: reused?.prompt || item.prompt,
          sourceImage: null,
          overrideImage: reusedImg && reusedImg.kind !== "workspace" ? clonePlain(reusedImg) : null,
          outputFolder: reusedImg?.kind === "workspace" ? reusedImg.folder : null,
          outputFile: reusedImg?.kind === "workspace" ? reusedImg.filename : null,
          batchId: null,
          jobId: null,
          seed: null,
          imageVersion: reused?.updatedAt ?? null,
          status: reusedImg ? "ready" : "idle",
          error: null,
        };
      });

      const newShots: PipelineShot[] = plan.shots.map(item => {
        const refs: PipelineShot["refs"] = [];
        for (const k of item.lookKeys) {
          const lookId = lookIdByKey.get(k);
          if (lookId && refs.length < 3) refs.push({ kind: "look", lookId });
        }
        if (item.sceneKey) {
          const sceneId = sceneIdByKey.get(item.sceneKey);
          if (sceneId && refs.length < 3) refs.push({ kind: "scene", sceneId });
        }
        return {
          id: makePipelineId("shot"),
          name: item.name,
          prompt: item.prompt,
          videoMotion: item.videoMotion,
          durationSec: item.durationSec,
          ...(item.entryCue ? { entryCue: item.entryCue } : {}),
          ...(item.exitCue ? { exitCue: item.exitCue } : {}),
          ...(item.transitionOut ? { transitionOut: item.transitionOut } : {}),
          refs,
          outputFolder: null,
          outputFile: null,
          batchId: null,
          jobId: null,
          seed: null,
          status: "idle",
          error: null,
          h3Prompt: "",
          h3PromptDurationMs: null,
          videoBatchId: null,
          videoJobId: null,
          videoOutputFile: null,
          selectedForVideo: true,
        };
      });

      draft.looks = newLooks;
      draft.scenes = newScenes;
      draft.shots = newShots;
      draft.mergedH3Prompt = "";
      draft.videoDirecting = null;
      draft.videoGroups = [];
      if (plan.title && current.title.startsWith("新视频项目")) {
        current.title = plan.title;
      }
      if (!draft.outputFolder && plan.title && draft.subfolderName === "视频流水线_{时间}") {
        const safeTitle = plan.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim();
        if (safeTitle) draft.subfolderName = `${safeTitle}_{时间}`;
      }
    });

    await flushSave();
    const genLookCount = plan.looks.filter(l => !l.useBaseDirectly && !l.reuseExistingId).length;
    const newSceneCount = plan.scenes.filter(s => !s.reuseExistingId).length;
    pushToast({
      kind: "success",
      text: reusedCount > 0
        ? `AI 策划完成：自动复用故事资产 ${reusedCount} 项，新规划 ${genLookCount} 套定妆、${newSceneCount} 处场景、${plan.shots.length} 镜分镜（耗时 ${formatDuration(elapsed)}）`
        : `AI 策划完成：${genLookCount} 套定妆照、${plan.scenes.length} 处固定场景、${plan.shots.length} 镜分镜（耗时 ${formatDuration(elapsed)}）`,
    });
  } catch (error) {
    lastPlanDurationMs.value = Math.round(performance.now() - startedAt);
    if (!controller.signal.aborted) {
      planError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopPlanTimer();
    if (planAbort.value === controller) planAbort.value = undefined;
    planning.value = false;
  }
}

function stopPlan() {
  planAbort.value?.abort();
}

async function handleSubmitAssets(opts: { onlyLooks?: boolean; onlyScenes?: boolean } = {}) {
  const current = activePipeline.value;
  if (!current || submittingAssets.value) return;
  submittingAssets.value = true;
  try {
    await flushSave();
    const lookIds = opts.onlyLooks ? current.data.looks.filter(l => !l.useBaseDirectly && !isLookEffectiveReady(current.data, l)).map(l => l.id) : undefined;
    const sceneIds = opts.onlyScenes ? current.data.scenes.filter(s => s.mode !== "direct" && !isSceneEffectiveReady(s)).map(s => s.id) : undefined;
    const res = await studioApi.submitPipelineAssets({
      pipelineId: current.id,
      ...(lookIds?.length ? { lookIds } : {}),
      ...(sceneIds?.length ? { sceneIds } : {}),
    });
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    pushToast({
      kind: res.batches.length ? "success" : "info",
      text: res.batches.length ? `已提交 ${res.batches.length} 个资产生成批次到队列` : "所有定妆与场景均已就绪",
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingAssets.value = false;
  }
}

async function handleGenerateSingleLook(lookId: string) {
  const current = activePipeline.value;
  if (!current || submittingAssets.value) return;
  submittingAssets.value = true;
  try {
    await flushSave();
    const res = await studioApi.submitPipelineAssets({ pipelineId: current.id, lookIds: [lookId], force: true });
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    pushToast({ kind: "success", text: "已提交该人物定妆照生成任务" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingAssets.value = false;
  }
}

async function handleGenerateSingleScene(sceneId: string) {
  const current = activePipeline.value;
  if (!current || submittingAssets.value) return;
  submittingAssets.value = true;
  try {
    await flushSave();
    const res = await studioApi.submitPipelineAssets({ pipelineId: current.id, sceneIds: [sceneId], force: true });
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    pushToast({ kind: "success", text: "已提交该固定场景生成任务" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingAssets.value = false;
  }
}

async function handleSubmitShots(opts: { shotIds?: string[]; force?: boolean; rerollSeed?: boolean } = {}) {
  const current = activePipeline.value;
  if (!current || submittingShots.value) return;
  submittingShots.value = true;
  try {
    await flushSave();
    const res = await studioApi.submitPipelineShots({
      pipelineId: current.id,
      shotIds: opts.shotIds,
      force: opts.force,
      rerollSeed: opts.rerollSeed,
    });
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    pushToast({
      kind: res.batch ? "success" : "info",
      text: res.batch ? `已提交 ${res.batch.items.length} 个分镜到渲染队列` : "全部分镜已生成完成",
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingShots.value = false;
  }
}

function stopVideoPromptTimer() {
  if (videoPromptTimer !== null) {
    window.clearInterval(videoPromptTimer);
    videoPromptTimer = null;
  }
}

async function runGenerateVideoPrompts(payload: {
  mode: PipelineVideoMode;
  shotIds?: string[];
  groupIds?: string[];
  overwrite: boolean;
  replanDirecting?: boolean;
}) {
  const current = activePipeline.value;
  if (!current || generatingVideoPrompts.value) return;
  await flushSave();
  const controller = new AbortController();
  videoPromptAbort.value = controller;
  generatingVideoPrompts.value = true;
  videoPromptError.value = "";
  const startedAt = performance.now();
  videoPromptElapsedMs.value = 0;
  stopVideoPromptTimer();
  videoPromptTimer = window.setInterval(() => {
    videoPromptElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 150);

  try {
    const res = await studioApi.generatePipelineVideoPrompts(
      {
        pipelineId: current.id,
        mode: payload.mode,
        shotIds: payload.shotIds,
        groupIds: payload.groupIds,
        overwrite: payload.overwrite,
        replanDirecting: payload.replanDirecting,
        h3SingleSystemPrompt: h3SingleSysPrompt.value.trim() || undefined,
        h3MultiSystemPrompt: h3MultiSysPrompt.value.trim() || undefined,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    upsertPipeline(res.pipeline);
    localPipeline.value = clonePlain(res.pipeline);
    dirty = false;
    pushToast({ kind: "success", text: `全集统筹与 H3 视频提示词生成完成（耗时 ${formatDuration(Math.round(performance.now() - startedAt))}）` });
  } catch (error) {
    if (!controller.signal.aborted) {
      videoPromptError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopVideoPromptTimer();
    if (videoPromptAbort.value === controller) videoPromptAbort.value = undefined;
    generatingVideoPrompts.value = false;
  }
}

async function handleGenerateVideoPrompts(opts: { mode: PipelineVideoMode; overwrite: boolean; replanDirecting?: boolean }) {
  await runGenerateVideoPrompts(opts);
}

async function handleGenerateSingleShotVideoPrompt(shotId: string) {
  await runGenerateVideoPrompts({ mode: "perShot", shotIds: [shotId], overwrite: true });
}

async function handleGenerateSingleGroupVideoPrompt(groupId: string) {
  await runGenerateVideoPrompts({ mode: "grouped", groupIds: [groupId], overwrite: true });
}

function stopGenerateVideoPrompts() {
  videoPromptAbort.value?.abort();
}

async function handleSubmitVideo(opts: { shotIds?: string[]; groupIds?: string[]; mode?: PipelineVideoMode } = {}) {
  const current = activePipeline.value;
  if (!current || submittingVideo.value) return;
  submittingVideo.value = true;
  try {
    await flushSave();
    const res = await studioApi.submitPipelineVideo({
      pipelineId: current.id,
      mode: opts.mode ?? current.data.videoMode,
      shotIds: opts.shotIds,
      groupIds: opts.groupIds,
    });
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    pushToast({ kind: "success", text: `已将 ${res.batch.items.length} 条 H3 视频任务加入队列` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingVideo.value = false;
  }
}

async function handleSubmitSingleShotVideo(shotId: string) {
  await handleSubmitVideo({ shotIds: [shotId], mode: "perShot" });
}

async function handleSubmitSingleGroupVideo(groupId: string) {
  await handleSubmitVideo({ groupIds: [groupId], mode: "grouped" });
}

function stopConcatTimer() {
  if (concatTimer !== null) {
    window.clearInterval(concatTimer);
    concatTimer = null;
  }
}

async function handleManualConcat(payload: {
  folder: string;
  filenames: string[];
  clips?: {
    folder: string;
    filename: string;
    trimStartSec?: number;
    trimEndSec?: number;
    speed?: number;
    muteAudio?: boolean;
  }[];
  transitions?: ShotTransitionType[];
  transitionDurations?: number[];
  loudnorm?: boolean;
}) {
  const current = activePipeline.value;
  const clipCount = payload.clips?.length ?? payload.filenames.length;
  if (!current || concatting.value || clipCount < 2) return;
  await flushSave();
  const controller = new AbortController();
  concatAbort.value = controller;
  concatting.value = true;
  const startedAt = performance.now();
  concatElapsedMs.value = 0;
  stopConcatTimer();
  concatTimer = window.setInterval(() => {
    concatElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 150);

  try {
    const res = await studioApi.concatVideos(
      {
        root: current.workspaceRoot,
        folder: payload.folder,
        filenames: payload.filenames,
        ...(payload.clips?.length ? { clips: payload.clips } : {}),
        ...(payload.transitions?.length ? { transitions: payload.transitions } : {}),
        ...(payload.transitionDurations?.length ? { transitionDurations: payload.transitionDurations } : {}),
        ...(payload.loudnorm !== undefined ? { loudnorm: payload.loudnorm } : {}),
        pipelineId: current.id,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    if (res.pipeline) upsertPipeline(res.pipeline);
    await refreshBatches();
    if (!res.pipeline) await refreshPipelines(current.workspaceRoot);
    pushToast({
      kind: "success",
      text: `已拼接 ${res.stitched.clipCount} 条视频为 ${res.stitched.filename}（耗时 ${formatDuration(res.stitched.durationMs)}）`,
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    }
  } finally {
    stopConcatTimer();
    if (concatAbort.value === controller) concatAbort.value = undefined;
    concatting.value = false;
  }
}

function stopConcat() {
  concatAbort.value?.abort();
}

async function handleStartAutoRun() {
  const current = activePipeline.value;
  if (!current || startingAutoRun.value) return;
  startingAutoRun.value = true;
  try {
    await flushSave();
    const res = await studioApi.controlPipelineAutoRun({
      pipelineId: current.id,
      action: "start",
      h3SingleSystemPrompt: h3SingleSysPrompt.value.trim() || undefined,
      h3MultiSystemPrompt: h3MultiSysPrompt.value.trim() || undefined,
    });
    upsertPipeline(res.pipeline);
    pushToast({ kind: "success", text: "已开启全自动视频流水线，将依次跑完未完成阶段" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    startingAutoRun.value = false;
  }
}

async function handleStopAutoRun() {
  const current = activePipeline.value;
  if (!current) return;
  try {
    const res = await studioApi.controlPipelineAutoRun({
      pipelineId: current.id,
      action: "stop",
    });
    upsertPipeline(res.pipeline);
    pushToast({ kind: "info", text: "已停止后续阶段自动续跑" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function openAiConfigModal() {
  aiModalOpen.value = true;
}

function handleAiConfigSaved(profile: AiProfile) {
  applyAiProfile(profile);
  pushToast({ kind: "success", text: "AI 模型配置已保存" });
}

onBeforeUnmount(() => {
  stopPlanTimer();
  stopExpandTimer();
  stopVideoPromptTimer();
  stopConcatTimer();
  stopStoryConcatTimer();
  planAbort.value?.abort();
  expandAbort.value?.abort();
  videoPromptAbort.value?.abort();
  concatAbort.value?.abort();
  storyConcatAbort.value?.abort();
  if (saveDebounceTimer !== null) window.clearTimeout(saveDebounceTimer);
  if (storySaveDebounceTimer !== null) window.clearTimeout(storySaveDebounceTimer);
});
</script>

<style lang="scss" scoped>
.pipelineRoot {
  .pipelineMainPane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .pipelineTopbar {
    justify-content: space-between;
    gap: 10px;

    .projectBar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      min-width: 0;

      .modeSwitch {
        flex-shrink: 0;
      }

      .storyCrumb {
        max-width: 150px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .projectSelect {
        height: 29px;
        max-width: 260px;
        min-width: 150px;
        font-weight: 600;
      }

      .saveBadge {
        font-size: 11.5px;
        margin-left: 4px;
      }
    }

    .topbarRight {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;

      .aiDot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;

        &.ready { background: var(--studioSuccess); }
        &.missing { background: var(--studioWarn); }
      }

      .aiModelLabel {
        max-width: 170px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
      }
    }
  }

  .stepperBar {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    padding: 10px 14px;
    background: var(--studioBgSurface);
    border-bottom: 1px solid var(--studioBorder);
    flex-shrink: 0;

    .stepPill {
      position: relative;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 11px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);
      cursor: pointer;
      text-align: left;
      transition: border-color 0.15s ease, background-color 0.15s ease;

      &:hover {
        border-color: var(--studioBorderStrong);
      }

      &.active {
        border-color: var(--studioAccent);
        background: var(--studioAccentSoft);

        .stepNum {
          background: var(--studioAccent);
          color: var(--studioAccentInk);
        }
      }

      &.done:not(.active) .stepNum {
        background: var(--studioAccentSoft);
        color: var(--studioAccent);
      }

      .stepNum {
        width: 26px;
        height: 26px;
        border-radius: var(--studioRadiusSm);
        background: var(--studioBgHover);
        color: var(--studioTextSecondary);
        display: grid;
        place-items: center;
        font-size: 11.5px;
        font-weight: 700;
        flex-shrink: 0;
      }

      .stepText {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;

        strong {
          font-size: 13px;
          line-height: 1.25;
        }

        .stepSub {
          font-size: 11px;
          color: var(--studioTextMuted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }

      .stepDoneIcon {
        color: var(--studioAccent);
        flex-shrink: 0;
      }

      .stepPulseDot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--studioInfo);
        box-shadow: 0 0 8px var(--studioInfo);
        flex-shrink: 0;
      }
    }
  }

  .autoRunBanner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 8px 14px;
    border-bottom: 1px solid var(--studioBorder);
    font-size: 12.5px;
    flex-shrink: 0;

    &.info {
      background: var(--studioInfoSoft);
      border-bottom-color: color-mix(in srgb, var(--studioInfo) 28%, transparent);
    }

    &.success {
      background: var(--studioAccentSoft);
      border-bottom-color: var(--studioAccentRing);
    }

    &.warn {
      background: var(--studioWarnSoft);
      border-bottom-color: var(--el-color-warning-light-5);
    }

    &.danger {
      background: var(--studioDangerSoft);
      border-bottom-color: var(--el-color-danger-light-5);
    }

    .bannerLeft {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;

      .bannerDot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--studioInfo);
        box-shadow: 0 0 8px var(--studioInfo);
      }

      .bannerMsg {
        color: var(--studioTextSecondary);
      }
    }

    .bannerRight {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
  }

  .pipelineScroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px;
  }

  .pipelineFooterBar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 16px;
    background: var(--studioBgSurface);
    border-top: 1px solid var(--studioBorder);
    flex-shrink: 0;

    .footerLeft {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;

      .footerSummaryText {
        font-size: 12.5px;
        color: var(--studioTextSecondary);
      }
    }

    .footerRight {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-left: auto;
    }
  }

  .emptyPipelineStage {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 28px;

    .emptyHero {
      max-width: 560px;
      padding: 32px 28px;
      border-radius: var(--studioRadiusLg);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgSurface);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      text-align: center;
      box-shadow: var(--studioShadowSm);

      .heroIcon {
        width: 54px;
        height: 54px;
        border-radius: var(--studioRadiusLg);
        background: var(--studioAccentSoft);
        color: var(--studioAccent);
        display: grid;
        place-items: center;
      }

      h2 {
        margin: 0;
        font-size: 18px;
      }

      p {
        margin: 0;
        line-height: 1.65;
      }

      .heroActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: center;
        gap: 10px;
        margin-top: 6px;
      }
    }
  }

  .aiConfigModal {
    width: min(520px, 94vw);

    .aiConfigBody {
      display: flex;
      flex-direction: column;
      gap: 12px;

      .tempRange {
        width: 100%;
        accent-color: var(--studioAccent);
      }
    }
  }

  .spin {
    animation: pipelineSpin 1s linear infinite;
  }
}

@keyframes pipelineSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>
