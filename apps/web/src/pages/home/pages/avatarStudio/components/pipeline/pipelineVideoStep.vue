<template>
  <div class="videoStep">
    <section v-if="allPlayableVideos.length > 0" class="cardPanel theaterCard">
      <div class="theaterHeader">
        <div class="theaterTitle">
          <icon-movie :size="15" />
          <strong>成片影院预览</strong>
          <span v-if="activePlayable" class="studioTag accent">{{ activePlayable.badge }}</span>
          <span v-if="activePlayable" class="mutedText mono">{{ activePlayable.filename }}</span>
        </div>
        <div class="theaterActions">
          <videoResult
            v-if="activePlayable"
            variant="download"
            :root="pipeline.workspaceRoot"
            :job="activePlayable.playable"
          />
        </div>
      </div>

      <div class="theaterBody">
        <div class="theaterPlayer">
          <videoResult
            v-if="activePlayable"
            :key="`${activePlayable.folder}/${activePlayable.filename}:${activePlayable.version}`"
            :root="pipeline.workspaceRoot"
            :job="activePlayable.playable"
          />
        </div>

        <div class="theaterPlaylist">
          <div class="playlistHead">
            <span>全部已生成视频 ({{ allPlayableVideos.length }})</span>
          </div>
          <div class="playlistItems">
            <button
              v-for="item in allPlayableVideos"
              :key="item.key"
              type="button"
              class="playlistBtn"
              :class="{ active: activePlayable?.key === item.key }"
              @click="selectedPlayableKey = item.key"
            >
              <div class="playlistRowTop">
                <span class="studioTag" :class="item.kind === 'stitched' || item.kind === 'merged' ? 'accent' : ''">
                  {{ item.badge }}
                </span>
                <strong class="mono playlistName">{{ item.filename }}</strong>
              </div>
              <span class="mutedText num playlistSub">{{ item.meta }}</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="cardPanel videoControlCard">
      <div class="controlHead">
        <div class="controlLeft">
          <icon-video :size="15" />
          <strong>H3 分镜动态化与成片</strong>
          <div class="segmented" role="group" aria-label="H3 视频生成模式">
            <button
              type="button"
              :class="{ active: data.videoMode === 'perShot' }"
              @click="setVideoMode('perShot')"
            >
              逐镜生成 + 拼接成片（推荐）
            </button>
            <button
              type="button"
              :class="{ active: data.videoMode === 'merged' }"
              @click="setVideoMode('merged')"
            >
              多镜直出 1 条合集（≤9 镜）
            </button>
          </div>
          <span class="studioTag info num">已选 {{ selectedReadyShots.length }} / {{ readyShots.length }} 镜</span>
        </div>

        <div class="controlRight">
          <button
            v-if="reviewVideoBatch"
            type="button"
            class="studioBtn btnSm btnWarn"
            @click="openReview(reviewVideoBatch.id)"
          >
            <icon-eye :size="13" />
            审核 H3 视频
          </button>
          <button type="button" class="studioBtn btnSm" @click="selectAllReady">
            全选已出分镜
          </button>
          <button
            v-if="data.videoMode === 'merged' && selectedReadyShots.length > 9"
            type="button"
            class="studioBtn btnSm btnWarn"
            @click="selectFirstNine"
          >
            仅选前 9 镜
          </button>
        </div>
      </div>

      <div class="videoStyleBar">
        <div class="styleHead">
          <span class="fieldLabelText">视频拍摄与运镜风格（默认继承分镜风格）</span>
          <span class="mutedText">{{ currentVideoStyleDesc }}</span>
        </div>
        <div class="styleChips">
          <button
            v-for="preset in storyboardStylePresets"
            :key="preset.id"
            type="button"
            class="studioChip"
            :class="{ active: effectiveVideoStyleId === preset.id }"
            @click="setVideoStyle(preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>
        <input
          v-if="effectiveVideoStyleId === 'custom'"
          :value="data.videoCustomStyleText"
          class="studioInput"
          maxlength="400"
          placeholder="输入自定义视频拍摄与运镜风格…"
          @input="emit('mutate', d => { d.videoCustomStyleText = ($event.target as HTMLInputElement).value; })"
        />
      </div>

      <promptInstructionBar
        v-show="data.videoMode === 'perShot'"
        :modelValue="h3SingleSysPrompt"
        scope="h3_single_system"
        title="H3 单镜视频规则"
        subtitle="单镜 6 段结构（主体、摘要、保持、细节、环境音、配乐）"
        :defaultPrompt="bootstrap?.defaultH3SystemPrompt || ''"
        defaultBaseName="H3 单镜规则"
        :disabled="generatingPrompts"
        @update:modelValue="emit('update:h3SingleSysPrompt', $event)"
      />
      <promptInstructionBar
        v-show="data.videoMode === 'merged'"
        :modelValue="h3MultiSysPrompt"
        scope="h3_multi_system"
        title="H3 多镜视频规则"
        subtitle="上传选中分镜（<Picture 1>…<Picture N>），以 6 段结构串联多镜头时间轴"
        :defaultPrompt="bootstrap?.defaultH3MultiShotSystemPrompt || ''"
        defaultBaseName="H3 多镜规则"
        :disabled="generatingPrompts"
        @update:modelValue="emit('update:h3MultiSysPrompt', $event)"
      />

      <div v-if="!readyShots.length" class="emptyReadyBox">
        <strong>还没有已生成的分镜图</strong>
        <span class="mutedText">请先在「③ 分镜画面」生成分镜图，或直接点击底部「一键全自动跑完」。</span>
        <button type="button" class="studioBtn btnPrimary" @click="emit('goShots')">
          返回 ③ 分镜画面
        </button>
      </div>

      <template v-else-if="data.videoMode === 'perShot'">
        <div class="promptGenStrip">
          <div class="genStripInfo">
            <span v-if="generatingPrompts" class="num">
              AI 正在逐镜生成 H3 视频提示词… 已耗时 {{ formatDuration(promptElapsedMs) }}
            </span>
            <span v-else-if="promptError" class="errorText">{{ promptError }}</span>
            <span v-else class="mutedText">
              系统会自动结合每镜分镜画面、导演「视频动态与台词规划」和前后镜上下文生成 6 段 H3 提示词。
            </span>
          </div>
          <div class="genStripBtns">
            <button
              v-if="generatingPrompts"
              type="button"
              class="studioBtn btnSm btnDanger"
              @click="emit('stopGeneratePrompts')"
            >
              <icon-player-stop :size="12" />
              停止生成
            </button>
            <template v-else>
              <button
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="!selectedReadyShots.length"
                @click="emit('generateVideoPrompts', { mode: 'perShot', overwrite: false })"
              >
                <icon-wand :size="13" />
                {{ missingPromptCount > 0 && missingPromptCount < selectedReadyShots.length
                  ? `补全未生成视频词 (${missingPromptCount} 镜)`
                  : `AI 批量生成视频提示词 (${selectedReadyShots.length} 镜)` }}
              </button>
              <button
                v-if="missingPromptCount < selectedReadyShots.length && selectedReadyShots.length > 0"
                type="button"
                class="studioBtn btnSm"
                @click="emit('generateVideoPrompts', { mode: 'perShot', overwrite: true })"
              >
                全部重生成
              </button>
            </template>

            <button
              v-if="concatting"
              type="button"
              class="studioBtn btnSm btnDanger"
              @click="emit('stopConcat')"
            >
              <icon-player-stop :size="12" />
              停止拼接 ({{ formatDuration(concatElapsedMs) }})
            </button>
            <button
              v-else-if="savedPerShotVideos.length >= 2"
              type="button"
              class="studioBtn btnSm"
              :disabled="Boolean(autoStitchingBatch)"
              @click="emit('manualConcat', concatShotFiles)"
            >
              <icon-movie :size="13" />
              {{ selectedSavedPerShotVideos.length >= 2
                ? `拼接已选镜头 (${selectedSavedPerShotVideos.length} 条)`
                : `拼接全部已出镜头 (${savedPerShotVideos.length} 条)` }}
            </button>
          </div>
        </div>

        <div class="timelineList">
          <article
            v-for="(shot, idx) in readyShots"
            :key="shot.id"
            class="timelineRow"
            :class="{ selected: shot.selectedForVideo !== false }"
          >
            <div class="timelineLeft">
              <button
                type="button"
                class="trackCheck"
                :class="{ checked: shot.selectedForVideo !== false }"
                :aria-label="`参与视频：${shot.name}`"
                @click="toggleShotForVideo(shot.id)"
              >
                <icon-check :size="12" />
              </button>

              <div class="trackThumb">
                <cachedImage
                  :src="shotImageUrl(shot)"
                  :cacheKey="`${pipeline.id}:vthumb:${shot.id}:${shotThumbVersion(shot)}`"
                  :alt="shot.name"
                />
                <span class="trackIndex num">{{ String(idx + 1).padStart(2, "0") }}</span>
              </div>
            </div>

            <div class="timelineMain">
              <div class="trackHead">
                <strong>{{ shot.name }}</strong>
                <span class="mutedText mono">{{ shot.outputFile }}</span>
                <label class="trackDur">
                  <input
                    :value="shot.durationSec"
                    class="studioInput num trackDurInput"
                    type="number"
                    min="2"
                    max="10"
                    step="1"
                    @input="onShotDurChange(shot.id, $event)"
                  />
                  <span class="mutedText">秒</span>
                </label>

                <span
                  v-if="videoJobFor(shot)"
                  class="studioTag"
                  :class="videoJobTagClass(videoJobFor(shot)!.status)"
                >
                  {{ videoJobLabel(videoJobFor(shot)!.status) }}
                  <template v-if="videoJobFor(shot)!.durationMs">
                    · {{ formatDuration(videoJobFor(shot)!.durationMs) }}
                  </template>
                </span>

                <div class="trackOps">
                  <button
                    v-if="videoJobFor(shot)?.status === 'saved' && videoJobFor(shot)?.folder"
                    type="button"
                    class="studioBtn btnSm btnPrimary"
                    @click="playSingleShotVideo(shot)"
                  >
                    <icon-player-play :size="12" />
                    播放
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="generatingPrompts"
                    @click="emit('generateSingleShotPrompt', shot.id)"
                  >
                    <icon-wand :size="12" />
                    {{ shot.h3Prompt.trim() ? "重生成词" : "AI 写词" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="submittingVideo || !shot.h3Prompt.trim() || !h3ModelsReady || isJobActiveStatus(videoJobFor(shot)?.status)"
                    @click="emit('submitSingleShotVideo', shot.id)"
                  >
                    <icon-video :size="12" />
                    {{ videoJobFor(shot)?.status === "saved" ? "重拍本镜" : "生成本镜" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    @click="togglePromptOpen(shot.id)"
                  >
                    {{ expandedPromptIds.has(shot.id) ? "收起 H3 提示词" : `H3 提示词 (${shot.h3Prompt.length}字)` }}
                  </button>
                </div>
              </div>

              <div class="trackMotionLine">
                <span class="mutedText">动态与台词：</span>
                <input
                  :value="shot.videoMotion"
                  class="studioInput trackMotionInput"
                  maxlength="400"
                  placeholder="补充镜头运动、动作与台词（重新 AI 写词时将融入）…"
                  @input="updateShot(shot.id, { videoMotion: ($event.target as HTMLInputElement).value })"
                />
              </div>

              <span v-if="videoJobFor(shot)?.error" class="errorText trackErr">
                视频失败：{{ videoJobFor(shot)!.error }}
              </span>

              <textarea
                v-if="expandedPromptIds.has(shot.id)"
                :value="shot.h3Prompt"
                class="studioTextarea mono trackH3Textarea"
                rows="8"
                placeholder="6 段 H3 单镜结构化提示词（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）…"
                @input="updateShot(shot.id, { h3Prompt: ($event.target as HTMLTextAreaElement).value })"
              />
            </div>
          </article>
        </div>
      </template>

      <template v-else>
        <div class="mergedRefStrip">
          <div
            v-for="(shot, idx) in readyShots"
            :key="shot.id"
            class="mergedThumbCard"
            :class="{ selected: shot.selectedForVideo !== false }"
            @click="toggleShotForVideo(shot.id)"
          >
            <cachedImage
              :src="shotImageUrl(shot)"
              :cacheKey="`${pipeline.id}:mthumb:${shot.id}:${shotThumbVersion(shot)}`"
              :alt="shot.name"
            />
            <span class="mergedBadge mono">
              {{ mergedPicIndex(shot.id) > 0 ? `<Picture ${mergedPicIndex(shot.id)}>` : `未选 · #${idx + 1}` }}
            </span>
          </div>
        </div>

        <div class="promptGenStrip">
          <div class="genStripInfo">
            <span v-if="generatingPrompts" class="num">
              正在编排 {{ selectedReadyShots.length }} 镜合集时间轴 H3 提示词… 已耗时 {{ formatDuration(promptElapsedMs) }}
            </span>
            <span v-else-if="promptError" class="errorText">{{ promptError }}</span>
            <span v-else-if="selectedReadyShots.length > 9" class="errorText">
              已选 {{ selectedReadyShots.length }} 镜，超出 H3 单条合集 9 镜上限，请减少勾选或改用「逐镜生成 + 拼接成片」。
            </span>
            <span v-else class="mutedText">
              将选中的 {{ selectedReadyShots.length }} 张分镜图作为 &lt;Picture 1&gt;–&lt;Picture {{ selectedReadyShots.length }}&gt; 一次性生成连续多镜头完整视频。
            </span>
          </div>
          <div class="genStripBtns">
            <button
              v-if="generatingPrompts"
              type="button"
              class="studioBtn btnSm btnDanger"
              @click="emit('stopGeneratePrompts')"
            >
              <icon-player-stop :size="12" />
              停止生成
            </button>
            <button
              v-else
              type="button"
              class="studioBtn btnSm btnPrimary"
              :disabled="!selectedReadyShots.length || selectedReadyShots.length > 9"
              @click="emit('generateVideoPrompts', { mode: 'merged', overwrite: true })"
            >
              <icon-wand :size="13" />
              {{ data.mergedH3Prompt.trim() ? "重新生成多镜 H3 提示词" : `AI 生成多镜 H3 提示词 (${selectedReadyShots.length} 镜)` }}
            </button>
          </div>
        </div>

        <textarea
          :value="data.mergedH3Prompt"
          class="studioTextarea mono mergedPromptArea"
          rows="11"
          placeholder="点击上方「AI 生成多镜 H3 提示词」，或手动编辑多镜头时间轴 H3 提示词…"
          @input="emit('mutate', d => { d.mergedH3Prompt = ($event.target as HTMLTextAreaElement).value; })"
        />
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  IconCheck,
  IconEye,
  IconMovie,
  IconPlayerPlay,
  IconPlayerStop,
  IconVideo,
  IconWand,
} from "@tabler/icons-vue";
import { formatDuration, formatTime } from "../../naming";
import { storyboardStylePresets } from "../../stylePresets";
import type {
  BatchJob,
  BatchRecord,
  PipelineShot,
  VideoPipelineData,
  VideoPipelineRecord,
} from "../../types";
import { useStudio } from "../../useStudio";
import cachedImage from "../cachedImage.vue";
import promptInstructionBar from "../promptInstructionBar.vue";
import videoResult, { type VideoPlayable } from "../videoResult.vue";
import { findLiveJob, isJobActiveStatus, isShotEffectiveReady, resolveAssetVersion, resolveImageSourceUrl } from "./pipelineHelpers";

interface PlayableEntry {
  key: string;
  kind: "stitched" | "merged" | "single";
  badge: string;
  folder: string;
  filename: string;
  meta: string;
  version: number;
  createdAt: number;
  playable: VideoPlayable;
}

const props = defineProps<{
  pipeline: VideoPipelineRecord;
  batches: BatchRecord[];
  h3ModelsReady: boolean;
  generatingPrompts: boolean;
  promptElapsedMs: number;
  promptError: string;
  submittingVideo: boolean;
  concatting: boolean;
  concatElapsedMs: number;
  h3SingleSysPrompt: string;
  h3MultiSysPrompt: string;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoPipelineData) => void];
  generateVideoPrompts: [opts: { mode: "perShot" | "merged"; overwrite: boolean }];
  generateSingleShotPrompt: [shotId: string];
  stopGeneratePrompts: [];
  submitSingleShotVideo: [shotId: string];
  manualConcat: [payload: { folder: string; filenames: string[] }];
  stopConcat: [];
  goShots: [];
  "update:h3SingleSysPrompt": [val: string];
  "update:h3MultiSysPrompt": [val: string];
}>();

const { bootstrap, openReview } = useStudio();
const expandedPromptIds = ref<Set<string>>(new Set());
const selectedPlayableKey = ref("");

const data = computed(() => props.pipeline.data);
const readyShots = computed(() => data.value.shots.filter(isShotEffectiveReady));
const selectedReadyShots = computed(() => readyShots.value.filter(s => s.selectedForVideo !== false));

const missingPromptCount = computed(() =>
  selectedReadyShots.value.filter(s => !s.h3Prompt.trim()).length,
);

const effectiveVideoStyleId = computed(() =>
  data.value.videoStylePresetId || data.value.stylePresetId || "none",
);

const currentVideoStyleDesc = computed(() =>
  storyboardStylePresets.find(p => p.id === effectiveVideoStyleId.value)?.shortDesc ?? "",
);

const pipelineVideoBatches = computed(() =>
  props.batches.filter(b => b.mode === "h3" && b.config.pipelineId === props.pipeline.id),
);

const reviewVideoBatch = computed(() =>
  pipelineVideoBatches.value.find(b => b.state === "awaiting_review" || b.state === "first_failed") ?? null,
);

const autoStitchingBatch = computed(() =>
  pipelineVideoBatches.value.find(b => b.config.stitchStatus === "running") ?? null,
);

function videoJobFor(shot: PipelineShot): BatchJob | null {
  return findLiveJob(props.batches, shot.videoBatchId, shot.videoJobId);
}

const savedPerShotVideos = computed(() => {
  const out: { shot: PipelineShot; job: BatchJob }[] = [];
  for (const shot of readyShots.value) {
    const job = videoJobFor(shot);
    if (job && job.status === "saved" && job.folder) out.push({ shot, job });
  }
  return out;
});

const selectedSavedPerShotVideos = computed(() =>
  savedPerShotVideos.value.filter(e => e.shot.selectedForVideo !== false),
);

const concatShotFiles = computed(() => {
  const list = selectedSavedPerShotVideos.value.length >= 2
    ? selectedSavedPerShotVideos.value
    : savedPerShotVideos.value;
  return {
    folder: list[0]?.job.folder ?? "",
    filenames: list.map(e => e.job.outputFile),
  };
});

const allPlayableVideos = computed<PlayableEntry[]>(() => {
  const entries: PlayableEntry[] = [];
  for (const st of data.value.stitchedVideos) {
    entries.push({
      key: `stitched:${st.id}`,
      kind: "stitched",
      badge: `拼接成片 · ${st.clipCount} 镜`,
      folder: st.folder,
      filename: st.filename,
      meta: `${st.width}×${st.height} · ${formatTime(st.createdAt)}`,
      version: st.createdAt,
      createdAt: st.createdAt,
      playable: {
        folder: st.folder,
        outputFile: st.filename,
        createdAt: st.createdAt,
        finishedAt: st.createdAt,
        durationMs: st.durationMs,
      },
    });
  }
  for (const b of pipelineVideoBatches.value) {
    if (!b.config.mergedStoryboardVideo) continue;
    for (const j of b.items) {
      if (j.status !== "saved" || !j.folder) continue;
      entries.push({
        key: `merged:${j.id}`,
        kind: "merged",
        badge: `多镜直出 · ${j.references?.length || 1} 镜`,
        folder: j.folder,
        filename: j.outputFile,
        meta: `${j.width}×${j.height} · ${j.params.seconds ?? "-"}秒 · ${formatTime(j.createdAt)}`,
        version: j.finishedAt || j.createdAt,
        createdAt: j.finishedAt || j.createdAt,
        playable: j,
      });
    }
  }
  for (const { shot, job } of savedPerShotVideos.value) {
    entries.push({
      key: `single:${job.id}`,
      kind: "single",
      badge: shot.name,
      folder: job.folder!,
      filename: job.outputFile,
      meta: `${job.width}×${job.height} · ${job.params.seconds ?? shot.durationSec}秒 · ${formatTime(job.createdAt)}`,
      version: job.finishedAt || job.createdAt,
      createdAt: job.finishedAt || job.createdAt,
      playable: job,
    });
  }
  return entries.sort((a, b) => {
    const rank = (k: PlayableEntry["kind"]) => (k === "stitched" ? 0 : k === "merged" ? 1 : 2);
    return rank(a.kind) - rank(b.kind) || b.createdAt - a.createdAt;
  });
});

watch(allPlayableVideos, list => {
  if (!list.length) {
    selectedPlayableKey.value = "";
    return;
  }
  if (!selectedPlayableKey.value || !list.some(item => item.key === selectedPlayableKey.value)) {
    selectedPlayableKey.value = list[0]!.key;
  }
}, { immediate: true });

const activePlayable = computed(() =>
  allPlayableVideos.value.find(item => item.key === selectedPlayableKey.value) ?? allPlayableVideos.value[0] ?? null,
);

function shotThumbVersion(shot: PipelineShot): string {
  const job = findLiveJob(props.batches, shot.batchId, shot.jobId);
  return resolveAssetVersion(shot, job);
}

function shotImageUrl(shot: PipelineShot): string {
  if (!shot.outputFolder || !shot.outputFile) return "";
  return resolveImageSourceUrl(
    props.pipeline,
    { kind: "workspace", folder: shot.outputFolder, filename: shot.outputFile },
    shotThumbVersion(shot) || undefined,
  );
}

function mergedPicIndex(shotId: string): number {
  const idx = selectedReadyShots.value.findIndex(s => s.id === shotId);
  return idx >= 0 && idx < 9 ? idx + 1 : 0;
}

function videoJobLabel(status: string): string {
  if (status === "saved") return "视频已出";
  if (status === "failed") return "视频失败";
  if (status === "cancelled") return "已取消";
  if (status === "pending") return "排队中";
  return "H3 生成中";
}

function videoJobTagClass(status: string): string {
  if (status === "saved") return "accent";
  if (status === "failed") return "danger";
  if (isJobActiveStatus(status)) return "info";
  return "";
}

function setVideoMode(mode: "perShot" | "merged") {
  emit("mutate", draft => {
    draft.videoMode = mode;
    if (mode === "merged") {
      const count = Math.min(9, Math.max(1, selectedReadyShots.value.length));
      draft.h3Params = { ...draft.h3Params, seconds: count === 1 ? 5 : Math.min(20, count * 3) };
    }
  });
}

function setVideoStyle(presetId: string) {
  emit("mutate", draft => {
    draft.videoStylePresetId = presetId;
  });
}

function selectAllReady() {
  emit("mutate", draft => {
    draft.shots.forEach(s => {
      if (isShotEffectiveReady(s)) s.selectedForVideo = true;
    });
  });
}

function selectFirstNine() {
  emit("mutate", draft => {
    let picked = 0;
    draft.shots.forEach(s => {
      if (isShotEffectiveReady(s)) {
        s.selectedForVideo = picked < 9;
        picked++;
      }
    });
  });
}

function toggleShotForVideo(shotId: string) {
  emit("mutate", draft => {
    const target = draft.shots.find(s => s.id === shotId);
    if (target) target.selectedForVideo = target.selectedForVideo === false;
  });
}

function updateShot(shotId: string, patch: Partial<PipelineShot>) {
  emit("mutate", draft => {
    const target = draft.shots.find(s => s.id === shotId);
    if (target) Object.assign(target, patch);
  });
}

function onShotDurChange(shotId: string, e: Event) {
  const n = Math.min(10, Math.max(2, Math.round(Number((e.target as HTMLInputElement).value) || 5)));
  updateShot(shotId, { durationSec: n });
}

function togglePromptOpen(shotId: string) {
  const next = new Set(expandedPromptIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  expandedPromptIds.value = next;
}

function playSingleShotVideo(shot: PipelineShot) {
  const job = videoJobFor(shot);
  if (job) selectedPlayableKey.value = `single:${job.id}`;
}
</script>

<style lang="scss" scoped>
.videoStep {
  display: flex;
  flex-direction: column;
  gap: 14px;

  .theaterCard {
    display: flex;
    flex-direction: column;
    gap: 10px;
    border-color: var(--studioAccentRing);

    .theaterHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .theaterTitle {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
    }

    .theaterBody {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 270px;
      gap: 12px;
      align-items: stretch;

      @media (max-width: 1120px) {
        grid-template-columns: 1fr;
      }

      .theaterPlayer {
        border-radius: var(--studioRadius);
        overflow: hidden;
        background: #0f0f10;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 260px;

        :deep(video) {
          max-height: 380px;
          width: 100%;
          object-fit: contain;
        }
      }

      .theaterPlaylist {
        display: flex;
        flex-direction: column;
        gap: 8px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);
        padding: 10px;
        max-height: 380px;

        .playlistHead {
          font-size: 12px;
          font-weight: 600;
          color: var(--studioTextSecondary);
        }

        .playlistItems {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .playlistBtn {
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding: 7px 8px;
            border-radius: var(--studioRadius);
            border: 1px solid var(--studioBorder);
            background: var(--studioBgSurface);
            text-align: left;
            cursor: pointer;

            &:hover {
              border-color: var(--studioBorderStrong);
            }

            &.active {
              border-color: var(--studioAccent);
              background: var(--studioAccentSoft);
            }

            .playlistRowTop {
              display: flex;
              align-items: center;
              gap: 6px;
              min-width: 0;

              .playlistName {
                font-size: 11.5px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }
            }

            .playlistSub {
              font-size: 11px;
            }
          }
        }
      }
    }
  }

  .videoControlCard {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .controlHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .controlLeft,
      .controlRight {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
    }

    .videoStyleBar {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 9px 11px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .styleHead {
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

      .styleChips {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .emptyReadyBox {
      padding: 28px 16px;
      border: 1px dashed var(--studioBorderStrong);
      border-radius: var(--studioRadius);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      text-align: center;
    }

    .promptGenStrip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .genStripInfo {
        flex: 1;
        min-width: 220px;
        font-size: 12.5px;
      }

      .genStripBtns {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .timelineList {
      display: flex;
      flex-direction: column;
      gap: 10px;

      .timelineRow {
        display: flex;
        gap: 12px;
        padding: 10px 12px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);

        &.selected {
          border-color: var(--studioAccentRing);
        }

        .timelineLeft {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          flex-shrink: 0;

          .trackCheck {
            margin-top: 2px;
            width: 22px;
            height: 22px;
            border-radius: var(--studioRadiusSm);
            border: 1.5px solid var(--studioBorderStrong);
            background: var(--studioBgSurface);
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

          .trackThumb {
            position: relative;
            width: 108px;
            height: 68px;
            border-radius: var(--studioRadiusSm);
            overflow: hidden;
            background: var(--studioBgImage);
            border: 1px solid var(--studioBorder);

            :deep(img) {
              width: 100%;
              height: 100%;
              object-fit: cover;
              display: block;
            }

            .trackIndex {
              position: absolute;
              left: 4px;
              top: 4px;
              padding: 1px 5px;
              border-radius: var(--studioRadiusSm);
              font-size: 10.5px;
              font-weight: 700;
              background: rgba(18, 18, 18, 0.72);
              color: #ffffff;
            }
          }
        }

        .timelineMain {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 7px;

          .trackHead {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 7px;

            .trackDur {
              display: inline-flex;
              align-items: center;
              gap: 4px;
              font-size: 12px;

              .trackDurInput {
                width: 48px;
                height: 26px;
                text-align: center;
                padding: 0 4px;
              }
            }

            .trackOps {
              margin-left: auto;
              display: flex;
              align-items: center;
              flex-wrap: wrap;
              gap: 5px;
            }
          }

          .trackMotionLine {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;

            .trackMotionInput {
              flex: 1;
              height: 28px;
              font-size: 12px;
            }
          }

          .trackErr {
            font-size: 12px;
          }

          .trackH3Textarea {
            font-size: 12px;
            line-height: 1.5;
          }
        }
      }
    }

    .mergedRefStrip {
      display: flex;
      align-items: center;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 4px;

      .mergedThumbCard {
        position: relative;
        width: 124px;
        height: 76px;
        border-radius: var(--studioRadius);
        overflow: hidden;
        border: 2px solid var(--studioBorder);
        flex-shrink: 0;
        cursor: pointer;
        opacity: 0.52;
        transition: opacity 0.15s ease, border-color 0.15s ease;

        &.selected {
          opacity: 1;
          border-color: var(--studioAccent);
        }

        :deep(img) {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .mergedBadge {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          padding: 2px 6px;
          font-size: 10.5px;
          text-align: center;
          background: rgba(18, 18, 18, 0.74);
          color: #ffffff;
        }
      }
    }

    .mergedPromptArea {
      font-size: 12px;
      line-height: 1.55;
    }
  }
}
</style>
