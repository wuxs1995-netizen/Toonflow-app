<template>
  <div class="shotsStep">
    <section class="cardPanel shotsToolbarCard">
      <div class="toolbarLeft">
        <strong>分镜画面故事板</strong>
        <span class="studioTag accent num">已出图 {{ readyShotCount }} / {{ data.shots.length }}</span>
        <span v-if="blockedShotCount > 0" class="studioTag warn num">
          {{ blockedShotCount }} 镜等待上游定妆/场景
        </span>
        <button
          v-if="reviewBatch"
          type="button"
          class="studioBtn btnSm btnWarn"
          @click="openReview(reviewBatch.id)"
        >
          <icon-eye :size="13" />
          审核待确认分镜
        </button>
      </div>

      <div class="toolbarRight">
        <div class="segmented" role="group" aria-label="故事板布局">
          <button type="button" :class="{ active: layoutMode === 'grid' }" @click="layoutMode = 'grid'">
            故事板网格
          </button>
          <button type="button" :class="{ active: layoutMode === 'list' }" @click="layoutMode = 'list'">
            详编列表
          </button>
        </div>

        <button
          v-if="data.shots.length > 0"
          type="button"
          class="studioBtn btnSm"
          @click="toggleSelectAll"
        >
          <icon-check :size="12" />
          {{ isAllSelected ? `取消全选 (${selectedIds.size})` : `全选 (${selectedIds.size}/${data.shots.length})` }}
        </button>

        <button
          v-if="selectedIds.size > 0"
          type="button"
          class="studioBtn btnSm"
          :disabled="submitting"
          @click="emit('submitSelectedShots', [...selectedIds])"
        >
          <icon-rotate :size="12" />
          重绘已选 ({{ selectedIds.size }})
        </button>

        <button
          type="button"
          class="studioBtn btnSm btnPrimary"
          :disabled="submitting || !pendingShotCount"
          @click="emit('submitPendingShots')"
        >
          <icon-sparkles v-if="submitting" :size="12" />
          <icon-player-play v-else :size="12" />
          {{ pendingShotCount > 0 ? `生成未出分镜 (${pendingShotCount})` : "全部分镜已出图" }}
        </button>

        <button type="button" class="studioBtn btnSm" @click="addShot">
          <icon-plus :size="13" />
          添加分镜
        </button>
      </div>
    </section>

    <div v-if="!data.shots.length" class="cardPanel emptyShots">
      <strong>还没有分镜脚本</strong>
      <span class="mutedText">请回到「① 脚本策划」让 AI 自动拆解分镜与参考图绑定，或点击上方「添加分镜」手动编写。</span>
      <div class="emptyOps">
        <button type="button" class="studioBtn btnPrimary" @click="emit('goPlan')">
          返回 ① 脚本策划
        </button>
        <button type="button" class="studioBtn" @click="addShot">
          <icon-plus :size="13" />
          手动添加第一镜
        </button>
      </div>
    </div>

    <div v-else class="shotCardsContainer" :class="layoutMode">
      <article
        v-for="(shot, idx) in data.shots"
        :key="shot.id"
        class="shotBoardCard"
        :class="{
          selected: selectedIds.has(shot.id),
          ready: isShotEffectiveReady(shot),
          failed: shot.status === 'failed',
          dropActive: dragShotId === shot.id,
        }"
        @dragover="onShotDragOver($event, shot.id)"
        @dragleave="onShotDragLeave($event, shot.id)"
        @drop="onShotDrop($event, shot.id)"
      >
        <div
          class="shotStageWrap"
          :style="layoutMode === 'grid' ? { aspectRatio: stageAspectRatio } : undefined"
          :class="{ clickable: isShotEffectiveReady(shot) }"
          @click="openShotLightbox(idx)"
        >
          <cachedImage
            v-if="shotPreviewUrl(shot)"
            :src="shotPreviewUrl(shot)"
            :cacheKey="`${pipeline.id}:shot:${shot.id}:${shotCacheVersion(shot)}`"
            :alt="shot.name"
          />

          <div v-else class="shotPlaceholder">
            <div v-if="refChipsFor(shot).some(c => c.thumbUrl)" class="placeholderRefStrip">
              <div
                v-for="chip in refChipsFor(shot).filter(c => c.thumbUrl)"
                :key="chip.index"
                class="placeholderRefThumb"
              >
                <img :src="chip.thumbUrl" :alt="chip.label" />
                <span>图{{ chip.index }}</span>
              </div>
            </div>
            <span class="studioTag" :class="shotStatusTagClass(shot)">
              {{ shotStatusText(shot) }}
            </span>
            <span v-if="liveJobFor(shot)?.aiReview && isJobActiveStatus(liveJobFor(shot)?.status)" class="mutedText reviewLiveText">
              {{ aiReviewLiveHint(liveJobFor(shot)!) }}
            </span>
            <span v-if="shotErrorText(shot)" class="errorText shotErrText">
              {{ shotErrorText(shot) }}
            </span>
            <button
              v-if="hasUnreadyUpstream(shot) && !isJobActiveStatus(liveJobFor(shot)?.status)"
              type="button"
              class="studioBtn btnSm btnWarn"
              @click.stop="emit('goAssets')"
            >
              上游定妆/场景未就绪 · 去生成
            </button>
          </div>

          <button
            type="button"
            class="shotSelectCheck"
            :class="{ checked: selectedIds.has(shot.id) }"
            :aria-label="`勾选 ${shot.name}`"
            @click.stop="toggleSelect(shot.id)"
          >
            <icon-check :size="13" />
          </button>

          <span class="shotNumPill num">第 {{ String(idx + 1).padStart(2, "0") }} 镜</span>

          <div class="stageHoverOps" @click.stop>
            <button
              type="button"
              class="stageMiniBtn"
              :disabled="submitting || isJobActiveStatus(liveJobFor(shot)?.status) || hasUnreadyUpstream(shot) || !shot.refs.length"
              title="换新随机种子重绘本镜（旧图移入回收站）"
              @click="emit('rerollShot', shot.id)"
            >
              <icon-dice :size="13" />
            </button>
            <button
              type="button"
              class="stageMiniBtn primary"
              :disabled="submitting || isJobActiveStatus(liveJobFor(shot)?.status) || hasUnreadyUpstream(shot) || !shot.refs.length"
              title="按当前提示词与参考图生成/重绘本镜"
              @click="emit('generateSingleShot', shot.id)"
            >
              <icon-rotate v-if="isShotEffectiveReady(shot)" :size="13" />
              <icon-player-play v-else :size="13" />
              <span>{{ isShotEffectiveReady(shot) ? "重绘" : "生成" }}</span>
            </button>
          </div>
        </div>

        <div class="shotContentPane">
          <div class="shotCardHead">
            <input
              :value="shot.name"
              class="studioInput shotNameInput"
              maxlength="40"
              @input="updateShot(shot.id, { name: ($event.target as HTMLInputElement).value })"
            />
            <span v-if="shotMetaLine(shot)" class="mutedText mono num shotMetaText">
              {{ shotMetaLine(shot) }}
            </span>
            <div class="shotOrderOps">
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                :disabled="idx === 0"
                title="上移分镜"
                @click="moveShot(idx, -1)"
              >
                <icon-arrow-up :size="13" />
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                :disabled="idx === data.shots.length - 1"
                title="下移分镜"
                @click="moveShot(idx, 1)"
              >
                <icon-arrow-down :size="13" />
              </button>
              <button
                type="button"
                class="studioBtn btnSm btnIcon btnGhost"
                title="删除分镜"
                @click="removeShot(shot.id)"
              >
                <icon-trash :size="13" />
              </button>
            </div>
          </div>

          <div class="refBindingBar">
            <div
              v-for="(chip, rIdx) in refChipsFor(shot)"
              :key="`${shot.id}-ref-${rIdx}`"
              class="refChip"
              :class="[chip.kind === 'look' ? 'kindLook' : chip.kind === 'scene' ? 'kindScene' : 'kindImage', { unready: !chip.ready }]"
              :title="chip.missingReason || `${chip.sublabel}：${chip.label}`"
            >
              <img v-if="chip.thumbUrl" :src="chip.thumbUrl" :alt="chip.label" class="chipThumb" />
              <span v-else class="chipDot" />
              <span class="chipIdx mono">图{{ chip.index }}</span>
              <span class="chipText">{{ chip.label }}</span>
              <span v-if="!chip.ready" class="chipWarnTag">未就绪</span>
              <button
                type="button"
                class="chipDelBtn"
                title="解绑此参考图"
                @click="removeShotRef(shot.id, rIdx)"
              >
                <icon-x :size="11" />
              </button>
            </div>

            <div v-if="shot.refs.length < 3" class="addRefControls">
              <select
                class="studioSelect addRefSelect"
                value=""
                @change="onBindAssetSelect(shot.id, $event)"
              >
                <option value="" disabled>+ 绑定定妆 / 场景…</option>
                <optgroup v-if="data.looks.length" label="人物服饰造型（定妆图）">
                  <option v-for="look in data.looks" :key="look.id" :value="`look:${look.id}`">
                    [人物] {{ characterName(look.characterId) }} · {{ look.name }}{{ isLookEffectiveReady(data, look) ? "" : " (待生成)" }}
                  </option>
                </optgroup>
                <optgroup v-if="data.scenes.length" label="固定场景基准图">
                  <option v-for="scene in data.scenes" :key="scene.id" :value="`scene:${scene.id}`">
                    [场景] {{ scene.name }}{{ isSceneEffectiveReady(scene) ? "" : " (待生成)" }}
                  </option>
                </optgroup>
                <optgroup label="临时自定义图片">
                  <option value="action:workspace">从人物库选图…</option>
                  <option value="action:upload">上传本地图片…</option>
                </optgroup>
              </select>
            </div>
          </div>

          <textarea
            :value="shot.prompt"
            class="studioTextarea shotPromptArea"
            rows="3"
            placeholder="输入本镜 Qwen 分镜正向提示词（准确对应上方 图 1 / 图 2 / 图 3 参考位次）…"
            @input="updateShot(shot.id, { prompt: ($event.target as HTMLTextAreaElement).value })"
          />

          <div v-if="shot.prompt.trim()" class="shotRefineRow">
            <button
              v-if="!openRefineIds.has(shot.id)"
              type="button"
              class="studioBtn btnSm btnGhost"
              @click="toggleRefineOpen(shot.id)"
            >
              <icon-sparkles :size="12" />
              AI 微调分镜词
            </button>
            <promptRefineInline
              v-else
              mode="qwen"
              :prompt="shot.prompt"
              :negative="data.negative"
              placeholder="输入调整意见（如：景别改近景、人物微笑看向镜头、光线改冷色调）…"
              @applied="res => updateShot(shot.id, { prompt: res.prompt })"
            />
          </div>

          <div class="motionRow">
            <span class="mutedText motionLabel">视频动态</span>
            <input
              :value="shot.videoMotion"
              class="studioInput motionInput"
              maxlength="400"
              placeholder="供下一步 H3 视频使用的动作、运镜与简短台词规划…"
              @input="updateShot(shot.id, { videoMotion: ($event.target as HTMLInputElement).value })"
            />
            <label class="durField" title="该镜建议视频时长（秒，支持 0.5 秒步进）">
              <input
                :value="shot.durationSec"
                class="studioInput num durInput"
                type="number"
                min="1.5"
                max="10"
                step="0.5"
                @input="onShotDurationInput(shot.id, $event)"
              />
              <span class="mutedText">秒</span>
            </label>
          </div>

          <div v-if="liveJobFor(shot)?.aiReview && !isJobActiveStatus(liveJobFor(shot)?.status)" class="aiReviewSummary">
            <div class="reviewSummaryRow">
              <button
                type="button"
                class="reviewToggleBtn"
                @click="toggleReviewDetail(shot.id)"
              >
                <span class="studioTag" :class="liveJobFor(shot)!.aiReview!.status === 'passed' ? 'accent' : 'warn'">
                  {{ aiReviewBadgeText(liveJobFor(shot)!.aiReview!) }}
                </span>
                <span
                  v-if="liveJobFor(shot)!.aiReview!.manualPicked && getSelectedReviewAttempt(liveJobFor(shot)!.aiReview)"
                  class="studioTag info"
                >
                  已选第 {{ getSelectedReviewAttempt(liveJobFor(shot)!.aiReview) }} 轮
                </span>
                <span class="mutedText reviewReason">
                  {{ liveJobFor(shot)!.aiReview!.error || liveJobFor(shot)!.aiReview!.reason }}
                </span>
              </button>
              <button
                v-if="liveJobFor(shot)?.status === 'saved' && reviewCandidatesFor(shot).length > 1"
                type="button"
                class="studioBtn btnSm reviewPickBtn"
                title="查看并按需自行挑选 AI 质检过程产生的图像（可选）"
                @click="openShotReviewPicker(shot)"
              >
                <icon-photo :size="12" />
                挑选过程图 ({{ reviewCandidatesFor(shot).length }})
              </button>
            </div>
            <div v-if="expandedReviewIds.has(shot.id)" class="reviewHistoryList">
              <div
                v-for="step in liveJobFor(shot)!.aiReview!.history"
                :key="step.attempt"
                class="reviewStepLine"
                :class="{ currentStep: isCurrentReviewAttempt(shot, step.attempt) }"
              >
                <button
                  v-if="step.imageFile"
                  type="button"
                  class="reviewStepThumbBtn"
                  :title="`查看大图并对比第 ${step.attempt} 轮`"
                  @click="openShotReviewPicker(shot, step.attempt)"
                >
                  <img
                    :src="mediaReviewImageUrl(liveJobFor(shot)!.batchId, liveJobFor(shot)!.id, step.attempt)"
                    :alt="`第 ${step.attempt} 轮`"
                  />
                </button>
                <div class="reviewStepBody">
                  <div class="reviewStepHead">
                    <span class="studioTag" :class="step.error ? 'danger' : step.passed ? 'accent' : 'warn'">
                      第{{ step.attempt }}轮 {{ step.error ? "异常" : step.passed ? "通过" : "重绘" }}
                    </span>
                    <span v-if="isCurrentReviewAttempt(shot, step.attempt)" class="studioTag info">当前使用</span>
                    <button
                      v-else-if="step.imageFile && liveJobFor(shot)?.status === 'saved' && reviewCandidatesFor(shot).length > 1"
                      type="button"
                      class="studioBtn btnSm btnGhost stepPickBtn"
                      :disabled="pickingReviewKey === `${liveJobFor(shot)!.id}:${step.attempt}`"
                      @click="quickPickShotAttempt(shot, step.attempt)"
                    >
                      选用此图
                    </button>
                  </div>
                  <span class="reviewStepText">{{ step.error || step.reason }}</span>
                  <span v-if="step.summary" class="mutedText">（{{ step.summary }}）</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconDice,
  IconEye,
  IconPhoto,
  IconPlayerPlay,
  IconPlus,
  IconRotate,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-vue";
import { mediaReviewImageUrl } from "../../api";
import { formatDuration } from "../../naming";
import type {
  BatchJob,
  BatchRecord,
  LightboxItem,
  PipelineShot,
  VideoPipelineData,
  VideoPipelineRecord,
} from "../../types";
import { useStudio } from "../../useStudio";
import cachedImage from "../cachedImage.vue";
import promptRefineInline from "./promptRefineInline.vue";
import {
  aiReviewBadgeText,
  aiReviewLiveHintText,
  findCharacter,
  findLiveJob,
  getReviewCandidates,
  getSelectedReviewAttempt,
  isJobActiveStatus,
  isLookEffectiveReady,
  isSceneEffectiveReady,
  isShotEffectiveReady,
  jobPhaseText,
  makePipelineId,
  resolveAssetVersion,
  resolveImageSourceUrl,
  resolveShotRefChips,
  sizesForAspectRatio,
} from "./pipelineHelpers";

const props = defineProps<{
  pipeline: VideoPipelineRecord;
  batches: BatchRecord[];
  submitting: boolean;
  uploading: boolean;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoPipelineData) => void];
  submitPendingShots: [];
  submitSelectedShots: [shotIds: string[]];
  generateSingleShot: [shotId: string];
  rerollShot: [shotId: string];
  pickShotCustomRef: [shotId: string];
  uploadShotCustomRef: [shotId: string];
  dropShotFiles: [shotId: string, files: File[]];
  goPlan: [];
  goAssets: [];
}>();

const { openLightbox, openReview, openReviewPicker, controlBatch, pushToast } = useStudio();
const layoutMode = ref<"grid" | "list">("grid");
const selectedIds = ref<Set<string>>(new Set());
const expandedReviewIds = ref<Set<string>>(new Set());
const openRefineIds = ref<Set<string>>(new Set());
const dragShotId = ref<string | null>(null);
const pickingReviewKey = ref<string | null>(null);

const data = computed(() => props.pipeline.data);
const stageAspectRatio = computed(() => sizesForAspectRatio(data.value.aspectRatio).cssRatio);

const readyShotCount = computed(() => data.value.shots.filter(isShotEffectiveReady).length);
const pendingShotCount = computed(() => data.value.shots.filter(s => !isShotEffectiveReady(s)).length);
const isAllSelected = computed(() => data.value.shots.length > 0 && selectedIds.value.size === data.value.shots.length);

const reviewBatch = computed(() =>
  props.batches.find(b =>
    b.config.pipelineId === props.pipeline.id
    && b.config.pipelineStage === "shots"
    && (b.state === "awaiting_review" || b.state === "first_failed"),
  ) ?? null,
);

const blockedShotCount = computed(() =>
  data.value.shots.filter(s => hasUnreadyUpstream(s)).length,
);

function liveJobFor(shot: PipelineShot): BatchJob | null {
  return findLiveJob(props.batches, shot.batchId, shot.jobId);
}

function refChipsFor(shot: PipelineShot) {
  return resolveShotRefChips(props.pipeline, shot, props.batches);
}

function hasUnreadyUpstream(shot: PipelineShot): boolean {
  return refChipsFor(shot).some(c => !c.ready);
}

function shotCacheVersion(shot: PipelineShot): string {
  return resolveAssetVersion(shot, liveJobFor(shot));
}

function shotPreviewUrl(shot: PipelineShot): string {
  if (!isShotEffectiveReady(shot) || !shot.outputFolder || !shot.outputFile) return "";
  return resolveImageSourceUrl(
    props.pipeline,
    { kind: "workspace", folder: shot.outputFolder, filename: shot.outputFile },
    shotCacheVersion(shot),
  );
}

function shotStatusText(shot: PipelineShot): string {
  const job = liveJobFor(shot);
  if (job && isJobActiveStatus(job.status)) return jobPhaseText(job.status);
  if (shot.status === "failed" || job?.status === "failed") return "生成失败";
  if (hasUnreadyUpstream(shot)) return "等待上游资产";
  if (!shot.refs.length) return "未绑定参考图";
  return "待生成分镜";
}

function shotStatusTagClass(shot: PipelineShot): string {
  const job = liveJobFor(shot);
  if (job && isJobActiveStatus(job.status)) return "info";
  if (shot.status === "failed" || job?.status === "failed") return "danger";
  if (hasUnreadyUpstream(shot) || !shot.refs.length) return "warn";
  return "";
}

function shotErrorText(shot: PipelineShot): string {
  return liveJobFor(shot)?.error || shot.error || "";
}

function shotMetaLine(shot: PipelineShot): string {
  const parts: string[] = [];
  if (shot.outputFile) parts.push(shot.outputFile);
  const job = liveJobFor(shot);
  if (job?.durationMs) parts.push(formatDuration(job.durationMs));
  if (shot.seed !== null) parts.push(`seed ${shot.seed}`);
  return parts.join(" · ");
}

function aiReviewLiveHint(job: BatchJob): string {
  return aiReviewLiveHintText(job);
}

function reviewCandidatesFor(shot: PipelineShot) {
  return getReviewCandidates(liveJobFor(shot)?.aiReview);
}

function isCurrentReviewAttempt(shot: PipelineShot, attempt: number): boolean {
  return getSelectedReviewAttempt(liveJobFor(shot)?.aiReview) === attempt;
}

function openShotReviewPicker(shot: PipelineShot, initialAttempt?: number) {
  const job = liveJobFor(shot);
  if (!job) return;
  openReviewPicker(job.batchId, job.id, initialAttempt);
}

async function quickPickShotAttempt(shot: PipelineShot, attempt: number) {
  const job = liveJobFor(shot);
  if (!job || pickingReviewKey.value) return;
  const key = `${job.id}:${attempt}`;
  pickingReviewKey.value = key;
  try {
    await controlBatch(job.batchId, "select-review-attempt", { jobId: job.id, attempt });
    pushToast({ kind: "success", text: `已将「${shot.name}」切换为第 ${attempt} 轮生成图` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    pickingReviewKey.value = null;
  }
}

function characterName(charId: string): string {
  return findCharacter(data.value, charId)?.name || "角色";
}

function toggleSelect(shotId: string) {
  const next = new Set(selectedIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  selectedIds.value = next;
}

function toggleSelectAll() {
  if (isAllSelected.value) {
    selectedIds.value = new Set();
  } else {
    selectedIds.value = new Set(data.value.shots.map(s => s.id));
  }
}

function toggleReviewDetail(shotId: string) {
  const next = new Set(expandedReviewIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  expandedReviewIds.value = next;
}

function toggleRefineOpen(shotId: string) {
  const next = new Set(openRefineIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  openRefineIds.value = next;
}

function updateShot(shotId: string, patch: Partial<PipelineShot>) {
  emit("mutate", draft => {
    const target = draft.shots.find(s => s.id === shotId);
    if (target) Object.assign(target, patch);
  });
}

function onShotDurationInput(shotId: string, e: Event) {
  const raw = Number((e.target as HTMLInputElement).value);
  const n = Number.isFinite(raw) ? Math.min(10, Math.max(1.5, Math.round(raw * 2) / 2)) : 5;
  updateShot(shotId, { durationSec: n });
}

function addShot() {
  emit("mutate", draft => {
    const idx = draft.shots.length + 1;
    const defaultRefs = [];
    if (draft.looks[0]) defaultRefs.push({ kind: "look" as const, lookId: draft.looks[0].id });
    if (draft.scenes[0]) defaultRefs.push({ kind: "scene" as const, sceneId: draft.scenes[0].id });
    draft.shots.push({
      id: makePipelineId("shot"),
      name: `第 ${String(idx).padStart(2, "0")} 镜`,
      prompt: "",
      videoMotion: "",
      durationSec: 5,
      refs: defaultRefs,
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
    });
  });
}

function removeShot(shotId: string) {
  selectedIds.value.delete(shotId);
  emit("mutate", draft => {
    draft.shots = draft.shots.filter(s => s.id !== shotId);
  });
}

function moveShot(idx: number, delta: -1 | 1) {
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= data.value.shots.length) return;
  emit("mutate", draft => {
    const list = [...draft.shots];
    [list[idx], list[nextIdx]] = [list[nextIdx]!, list[idx]!];
    draft.shots = list;
  });
}

function removeShotRef(shotId: string, refIdx: number) {
  emit("mutate", draft => {
    const target = draft.shots.find(s => s.id === shotId);
    if (target) target.refs = target.refs.filter((_, i) => i !== refIdx);
  });
}

function onBindAssetSelect(shotId: string, e: Event) {
  const select = e.target as HTMLSelectElement;
  const val = select.value;
  select.value = "";
  if (!val) return;
  if (val === "action:workspace") {
    emit("pickShotCustomRef", shotId);
    return;
  }
  if (val === "action:upload") {
    emit("uploadShotCustomRef", shotId);
    return;
  }
  const [kind, id] = val.split(":");
  if (!id) return;
  emit("mutate", draft => {
    const shot = draft.shots.find(s => s.id === shotId);
    if (!shot || shot.refs.length >= 3) return;
    if (kind === "look") {
      if (shot.refs.some(r => r.kind === "look" && r.lookId === id)) return;
      shot.refs.push({ kind: "look", lookId: id });
    } else if (kind === "scene") {
      if (shot.refs.some(r => r.kind === "scene" && r.sceneId === id)) return;
      shot.refs.push({ kind: "scene", sceneId: id });
    }
  });
}

function hasFiles(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types.includes("Files"));
}

function onShotDragOver(e: DragEvent, shotId: string) {
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  dragShotId.value = shotId;
}

function onShotDragLeave(e: DragEvent, shotId: string) {
  const el = e.currentTarget as HTMLElement | null;
  if (el && e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
  if (dragShotId.value === shotId) dragShotId.value = null;
}

function onShotDrop(e: DragEvent, shotId: string) {
  if (dragShotId.value === shotId) dragShotId.value = null;
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) emit("dropShotFiles", shotId, files);
}

function openShotLightbox(clickedIdx: number) {
  const items: LightboxItem[] = [];
  let startIndex = 0;
  data.value.shots.forEach((shot, idx) => {
    const url = shotPreviewUrl(shot);
    if (!url || !shot.outputFolder || !shot.outputFile) return;
    if (idx === clickedIdx) startIndex = items.length;
    const firstChip = refChipsFor(shot)[0];
    items.push({
      id: shot.id,
      root: props.pipeline.workspaceRoot,
      folder: shot.outputFolder,
      filename: shot.outputFile,
      url,
      compareUrl: firstChip?.thumbUrl || undefined,
      compareLabel: firstChip ? `图1 · ${firstChip.label}` : undefined,
      label: `${shot.name} · ${shot.outputFolder}/${shot.outputFile}`,
    });
  });
  if (items.length) openLightbox(items, startIndex);
}
</script>

<style lang="scss" scoped>
.shotsStep {
  display: flex;
  flex-direction: column;
  gap: 14px;

  .shotsToolbarCard {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;

    .toolbarLeft,
    .toolbarRight {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
  }

  .emptyShots {
    padding: 36px 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;

    .emptyOps {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
    }
  }

  .shotCardsContainer {
    &.grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 14px;
    }

    &.list {
      display: flex;
      flex-direction: column;
      gap: 12px;

      .shotBoardCard {
        flex-direction: row;
        align-items: stretch;

        .shotStageWrap {
          width: 300px;
          min-height: 190px;
          flex-shrink: 0;
          border-right: 1px solid var(--studioBorder);
          border-bottom: none;
        }
      }
    }

    .shotBoardCard {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--studioBorder);
      border-radius: var(--studioRadiusLg);
      background: var(--studioBgSurface);
      overflow: hidden;
      min-width: 0;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;

      &.selected {
        border-color: var(--studioAccent);
        box-shadow: 0 0 0 2px var(--studioAccentSoft);
      }

      &.failed {
        border-color: var(--studioDanger);
      }

      &.dropActive {
        border-color: var(--studioAccent);
        background: var(--studioAccentSoft);
      }

      .shotStageWrap {
        position: relative;
        width: 100%;
        min-height: 170px;
        max-height: 320px;
        background: var(--studioBgImage);
        border-bottom: 1px solid var(--studioBorder);
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;

        &.clickable {
          cursor: pointer;
        }

        :deep(img) {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .shotPlaceholder {
          padding: 14px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-align: center;
          width: 100%;

          .placeholderRefStrip {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;

            .placeholderRefThumb {
              position: relative;
              width: 52px;
              height: 52px;
              border-radius: var(--studioRadiusSm);
              overflow: hidden;
              border: 1px solid var(--studioBorderStrong);

              img {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
              }

              span {
                position: absolute;
                bottom: 0;
                left: 0;
                right: 0;
                font-size: 10px;
                background: rgba(18, 18, 18, 0.72);
                color: #ffffff;
                text-align: center;
              }
            }
          }

          .reviewLiveText {
            font-size: 11.5px;
          }

          .shotErrText {
            font-size: 11.5px;
            max-width: 280px;
            overflow-wrap: anywhere;
          }
        }

        .shotSelectCheck {
          position: absolute;
          left: 8px;
          top: 8px;
          width: 24px;
          height: 24px;
          border-radius: var(--studioRadiusSm);
          border: 1.5px solid rgba(255, 255, 255, 0.85);
          background: rgba(18, 18, 18, 0.55);
          color: transparent;
          display: grid;
          place-items: center;
          cursor: pointer;

          &.checked {
            background: var(--studioAccent);
            border-color: var(--studioAccent);
            color: var(--studioAccentInk);
          }
        }

        .shotNumPill {
          position: absolute;
          left: 38px;
          top: 8px;
          padding: 2px 8px;
          border-radius: var(--studioRadiusSm);
          font-size: 11.5px;
          font-weight: 600;
          background: rgba(18, 18, 18, 0.7);
          color: #ffffff;
          backdrop-filter: blur(4px);
        }

        .stageHoverOps {
          position: absolute;
          right: 8px;
          top: 8px;
          display: flex;
          align-items: center;
          gap: 5px;

          .stageMiniBtn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            height: 26px;
            padding: 0 8px;
            border-radius: var(--studioRadiusSm);
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(18, 18, 18, 0.74);
            color: #ffffff;
            font-size: 11.5px;
            cursor: pointer;
            backdrop-filter: blur(4px);

            &:hover:not(:disabled) {
              background: rgba(18, 18, 18, 0.9);
            }

            &.primary {
              background: var(--studioAccent);
              border-color: var(--studioAccent);
              color: var(--studioAccentInk);
            }

            &:disabled {
              opacity: 0.45;
              cursor: not-allowed;
            }
          }
        }
      }

      .shotContentPane {
        flex: 1;
        min-width: 0;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;

        .shotCardHead {
          display: flex;
          align-items: center;
          gap: 6px;

          .shotNameInput {
            width: 110px;
            height: 27px;
            font-weight: 600;
            font-size: 12.5px;
          }

          .shotMetaText {
            font-size: 11px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .shotOrderOps {
            margin-left: auto;
            display: flex;
            align-items: center;
            gap: 2px;
          }
        }

        .refBindingBar {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;

          .refChip {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 2px 6px 2px 3px;
            border-radius: var(--studioRadiusSm);
            border: 1px solid var(--studioBorder);
            background: var(--studioBgElevated);
            font-size: 11.5px;
            max-width: 100%;

            &.kindLook {
              border-color: var(--studioAccentRing);
              background: var(--studioAccentSoft);
            }

            &.kindScene {
              border-color: color-mix(in srgb, var(--studioInfo) 38%, transparent);
              background: var(--studioInfoSoft);
            }

            &.unready {
              border-color: var(--studioWarn);
              background: var(--studioWarnSoft);
            }

            .chipThumb {
              width: 20px;
              height: 20px;
              border-radius: max(0px, calc(var(--studioRadiusSm) - 1px));
              object-fit: cover;
              flex-shrink: 0;
            }

            .chipDot {
              width: 8px;
              height: 8px;
              border-radius: 50%;
              background: var(--studioWarn);
              margin-left: 3px;
              flex-shrink: 0;
            }

            .chipIdx {
              font-size: 10.5px;
              font-weight: 700;
              opacity: 0.85;
            }

            .chipText {
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
              max-width: 120px;
            }

            .chipWarnTag {
              font-size: 10px;
              color: var(--studioWarn);
              font-weight: 600;
            }

            .chipDelBtn {
              border: none;
              background: transparent;
              color: var(--studioTextMuted);
              cursor: pointer;
              padding: 1px;
              display: grid;
              place-items: center;

              &:hover {
                color: var(--studioDanger);
              }
            }
          }

          .addRefControls {
            .addRefSelect {
              height: 26px;
              font-size: 11.5px;
              padding: 0 6px;
              max-width: 168px;
            }
          }
        }

        .shotPromptArea {
          font-size: 12.5px;
          line-height: 1.55;
        }

        .motionRow {
          display: flex;
          align-items: center;
          gap: 6px;

          .motionLabel {
            font-size: 11.5px;
            white-space: nowrap;
          }

          .motionInput {
            flex: 1;
            height: 27px;
            font-size: 12px;
          }

          .durField {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 11.5px;

            .durInput {
              width: 48px;
              height: 27px;
              text-align: center;
              padding: 0 4px;
            }
          }
        }

        .aiReviewSummary {
          display: flex;
          flex-direction: column;
          gap: 5px;

          .reviewSummaryRow {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;

            .reviewToggleBtn {
              flex: 1;
              display: flex;
              align-items: center;
              gap: 6px;
              padding: 4px 6px;
              border: 1px solid var(--studioBorder);
              border-radius: var(--studioRadiusSm);
              background: var(--studioBgElevated);
              cursor: pointer;
              text-align: left;
              min-width: 0;

              .reviewReason {
                font-size: 11.5px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }
            }

            .reviewPickBtn {
              flex-shrink: 0;
              height: 27px;
              padding: 0 8px;
              font-size: 11.5px;
            }
          }

          .reviewHistoryList {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 6px 8px;
            border-radius: var(--studioRadiusSm);
            background: var(--studioBgElevated);
            font-size: 11.5px;

            .reviewStepLine {
              display: flex;
              align-items: flex-start;
              gap: 8px;
              padding: 4px;
              border-radius: var(--studioRadiusSm);

              &.currentStep {
                background: var(--studioAccentSoft);
              }

              .reviewStepThumbBtn {
                width: 48px;
                height: 36px;
                padding: 0;
                border-radius: var(--studioRadiusSm);
                border: 1px solid var(--studioBorderStrong);
                overflow: hidden;
                background: var(--studioBgImage);
                cursor: pointer;
                flex-shrink: 0;

                img {
                  width: 100%;
                  height: 100%;
                  object-fit: cover;
                  display: block;
                }
              }

              .reviewStepBody {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 3px;

                .reviewStepHead {
                  display: flex;
                  align-items: center;
                  flex-wrap: wrap;
                  gap: 5px;

                  .stepPickBtn {
                    height: 22px;
                    padding: 0 6px;
                    font-size: 11px;
                    margin-left: auto;
                  }
                }

                .reviewStepText {
                  line-height: 1.45;
                  overflow-wrap: anywhere;
                }
              }
            }
          }
        }
      }
    }
  }
}
</style>
