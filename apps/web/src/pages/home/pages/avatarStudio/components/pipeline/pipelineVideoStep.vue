<template>
  <div class="videoStep">
    <section v-if="allPlayableVideos.length > 0" ref="theaterCardRef" class="cardPanel theaterCard">
      <div class="theaterHeader">
        <div class="theaterTitle">
          <icon-movie :size="15" />
          <strong>成片影院预览</strong>
          <span v-if="activePlayable" class="studioTag accent">{{ activePlayable.badge }}</span>
          <span v-if="activePlayable" class="mutedText mono">{{ activePlayable.filename }}</span>
        </div>
        <div class="theaterActions">
          <span v-if="stitchedOutdated && !concatting" class="studioTag warn">
            镜头已更新
          </span>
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
            v-else-if="theaterConcatCount >= 2"
            type="button"
            class="studioBtn btnSm"
            :class="{ btnPrimary: stitchedOutdated || !latestStitched }"
            :disabled="Boolean(autoStitchingBatch)"
            @click="emit('manualConcat', theaterConcatPayload)"
          >
            <icon-movie :size="13" />
            {{ theaterConcatLabel }}
          </button>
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
            :key="`${activePlayable.key}:${activePlayable.version}:${playNonce}`"
            :root="pipeline.workspaceRoot"
            :job="activePlayable.playable"
            :autoPlay="autoPlayRequested"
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
              @click="selectAndPlay(item.key)"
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

      <videoPostProcessBar
        v-if="activePlayable"
        :root="pipeline.workspaceRoot"
        :folder="activePlayable.folder"
        :filename="activePlayable.filename"
        :pipelineId="pipeline.id"
        @processed="handlePostProcessed"
      />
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
              逐镜生成 + 拼接（推荐）
            </button>
            <button
              type="button"
              :class="{ active: data.videoMode === 'grouped' }"
              @click="setVideoMode('grouped')"
            >
              场次分组直出（2–4镜/组）
            </button>
            <button
              type="button"
              :class="{ active: data.videoMode === 'merged' }"
              @click="setVideoMode('merged')"
            >
              全集单条直出（≤9 镜）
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
        subtitle="单镜 6 段结构（仅引用 <Picture 1>，遵循全集音色/声场与动作中切出衔接）"
        :defaultPrompt="bootstrap?.defaultH3SystemPrompt || ''"
        defaultBaseName="H3 单镜规则"
        :disabled="generatingPrompts"
        @update:modelValue="emit('update:h3SingleSysPrompt', $event)"
      />
      <promptInstructionBar
        v-show="data.videoMode !== 'perShot'"
        :modelValue="h3MultiSysPrompt"
        scope="h3_multi_system"
        title="H3 多镜视频规则"
        subtitle="上传多张分镜（<Picture 1>…<Picture N>），以 6 段结构串联连续时间轴与场次衔接"
        :defaultPrompt="bootstrap?.defaultH3MultiShotSystemPrompt || ''"
        defaultBaseName="H3 多镜规则"
        :disabled="generatingPrompts"
        @update:modelValue="emit('update:h3MultiSysPrompt', $event)"
      />

      <div v-if="data.videoDirecting && readyShots.length > 0" class="directingCard">
        <div class="directingHead">
          <div class="directingTitle">
            <span class="studioTag accent">导演剪辑统筹</span>
            <span class="directingSummary">{{ data.videoDirecting.pacingSummary || "已按全集叙事节奏完成时长、声场与镜间衔接统筹" }}</span>
            <span class="studioTag info num">预估总长 ≈ {{ estimatedTotalAlignedSec }} 秒</span>
          </div>
          <div class="directingOps">
            <button
              type="button"
              class="studioBtn btnSm btnGhost"
              @click="directingExpanded = !directingExpanded"
            >
              {{ directingExpanded ? "收起统筹详情" : "音色与声场锚点" }}
            </button>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="generatingPrompts"
              @click="emit('generateVideoPrompts', { mode: data.videoMode, overwrite: true, replanDirecting: true })"
            >
              <icon-wand :size="12" />
              重新统筹并重写词
            </button>
          </div>
        </div>
        <div v-if="directingExpanded" class="directingDetail">
          <div class="directingRow">
            <span class="mutedText directingLabel">配乐策略：</span>
            <span>{{ data.videoDirecting.musicPolicy || "N/A" }}</span>
          </div>
          <div v-if="data.videoDirecting.voiceAnchors.length" class="directingRow">
            <span class="mutedText directingLabel">角色音色：</span>
            <div class="directingChips">
              <span
                v-for="anchor in data.videoDirecting.voiceAnchors"
                :key="`${anchor.speakerId}-${anchor.character}`"
                class="studioTag"
                :title="anchor.voiceStyle"
              >
                {{ anchor.speakerId }} · {{ anchor.character }}{{ anchor.voiceStyle ? `（${anchor.voiceStyle}）` : "" }}
              </span>
            </div>
          </div>
          <div v-if="data.videoDirecting.sceneSoundscapes.length" class="directingRow">
            <span class="mutedText directingLabel">分场底噪：</span>
            <div class="directingChips">
              <span
                v-for="item in data.videoDirecting.sceneSoundscapes"
                :key="item.scene"
                class="studioTag"
                :title="item.soundscape"
              >
                {{ item.scene }}：{{ item.soundscape }}
              </span>
            </div>
          </div>
        </div>
      </div>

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
              AI 正在进行全集导演统筹并逐镜编写 H3 视频提示词… 已耗时 {{ formatDuration(promptElapsedMs) }}
            </span>
            <span v-else-if="promptError" class="errorText">{{ promptError }}</span>
            <span v-else class="mutedText">
              批量生成时先执行「全集导演统筹」：按叙事节奏重算时长、锁定全集角色音色与分场声场，并编排每镜入画承接与动作中切出。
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
              :class="{ btnPrimary: !hasPartialSelection && (stitchedOutdated || !latestStitched) }"
              :disabled="Boolean(autoStitchingBatch)"
              @click="emit('manualConcat', activeConcatPayload)"
            >
              <icon-movie :size="13" />
              {{ stripConcatLabel }}
            </button>
          </div>
        </div>

        <div class="timelineList">
          <article
            v-for="(shot, idx) in readyShots"
            :key="shot.id"
            class="timelineRow"
            :class="{ selected: shot.selectedForVideo !== false, playing: isShotPlaying(shot) }"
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

              <button
                v-if="shotVideoFor(shot)"
                type="button"
                class="trackThumb trackThumbPlayable"
                :class="{ playing: isShotPlaying(shot) }"
                :title="`点击播放 ${shot.name}（${shotVideoFor(shot)!.filename}）`"
                :aria-label="`播放 ${shot.name}`"
                @click="playSingleShotVideo(shot)"
              >
                <cachedImage
                  :src="shotImageUrl(shot)"
                  :cacheKey="`${pipeline.id}:vthumb:${shot.id}:${shotThumbVersion(shot)}`"
                  :alt="shot.name"
                />
                <span class="trackIndex num">{{ String(idx + 1).padStart(2, "0") }}</span>
                <span class="thumbPlayMask">
                  <span class="thumbPlayCircle">
                    <icon-player-play :size="14" />
                  </span>
                </span>
              </button>
              <div v-else class="trackThumb">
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
                <span class="mutedText mono">{{ shotVideoFor(shot)?.filename || shot.outputFile }}</span>
                <label class="trackDur" :title="`H3 按 17k+5 帧对齐后实际约 ${resolveH3AlignedSeconds(shot.durationSec)} 秒`">
                  <input
                    :value="shot.durationSec"
                    class="studioInput num trackDurInput"
                    type="number"
                    min="1.5"
                    max="10"
                    step="0.5"
                    @input="onShotDurChange(shot.id, $event)"
                  />
                  <span class="mutedText num">秒 (≈{{ resolveH3AlignedSeconds(shot.durationSec) }}s)</span>
                </label>

                <select
                  :value="shot.firstFrameMode || 'inherit'"
                  class="studioSelect trackMiniSelect"
                  title="单镜首帧引导策略"
                  @change="updateShot(shot.id, { firstFrameMode: ($event.target as HTMLSelectElement).value as ShotFirstFrameMode })"
                >
                  <option value="inherit">首帧：跟随全局</option>
                  <option value="lock">锁首帧</option>
                  <option value="free">自由起势</option>
                </select>

                <select
                  v-if="idx < readyShots.length - 1"
                  :value="shot.transitionOut || 'cut'"
                  class="studioSelect trackMiniSelect"
                  title="本镜切往下一镜的转场方式"
                  @change="updateShot(shot.id, { transitionOut: ($event.target as HTMLSelectElement).value as ShotTransitionType })"
                >
                  <option value="cut">接下镜：硬切</option>
                  <option value="flashWhite">接下镜：闪白</option>
                  <option value="fadeBlack">接下镜：黑场</option>
                  <option value="dissolve">接下镜：叠化</option>
                </select>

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
                <span v-else-if="shotVideoFor(shot)" class="studioTag accent">
                  视频已出
                </span>

                <select
                  v-if="shotTakesFor(shot).length > 1"
                  :value="shotVideoFor(shot)?.filename || ''"
                  class="studioSelect trackMiniSelect takeSelect"
                  title="切换该镜的历史拍次（Takes）"
                  @change="selectShotTake(shot, ($event.target as HTMLSelectElement).value)"
                >
                  <option
                    v-for="(take, tIdx) in shotTakesFor(shot)"
                    :key="`${take.folder}/${take.filename}`"
                    :value="take.filename"
                  >
                    第 {{ shotTakesFor(shot).length - tIdx }} 拍 · {{ take.filename }}
                  </option>
                </select>

                <span v-if="isShotUpdatedAfterStitch(shot)" class="studioTag warn">
                  待重新拼接
                </span>

                <div class="trackOps">
                  <button
                    v-if="shotVideoFor(shot)"
                    type="button"
                    class="studioBtn btnSm btnPrimary"
                    @click="playSingleShotVideo(shot)"
                  >
                    <icon-player-play :size="12" />
                    {{ isShotPlaying(shot) ? "正在播放" : "播放" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :class="{ btnPrimary: expandedTrimIds.has(shot.id) || hasClipEdit(shot) }"
                    title="裁剪头尾、调速、单镜静音或调整转场时长"
                    @click="toggleTrimOpen(shot.id)"
                  >
                    <icon-scissors :size="12" />
                    {{ clipEditSummary(shot) || "剪辑" }}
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
                    {{ shotVideoFor(shot) ? "重拍本镜" : "生成本镜" }}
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

              <div v-if="expandedTrimIds.has(shot.id)" class="clipEditBar">
                <label class="clipEditField" title="裁剪掉本镜开头的秒数（去除起势定格）">
                  <span class="mutedText">去片头</span>
                  <input
                    :value="shot.trimStartSec ?? 0"
                    type="number"
                    min="0"
                    max="15"
                    step="0.1"
                    class="studioInput num clipNumInput"
                    @input="updateShot(shot.id, { trimStartSec: clampHalfDec(($event.target as HTMLInputElement).value, 0, 15) })"
                  />
                  <span class="mutedText">s</span>
                </label>
                <label class="clipEditField" title="裁剪掉本镜结尾的秒数（去除尾帧崩坏或多余口型）">
                  <span class="mutedText">去片尾</span>
                  <input
                    :value="shot.trimEndSec ?? 0"
                    type="number"
                    min="0"
                    max="15"
                    step="0.1"
                    class="studioInput num clipNumInput"
                    @input="updateShot(shot.id, { trimEndSec: clampHalfDec(($event.target as HTMLInputElement).value, 0, 15) })"
                  />
                  <span class="mutedText">s</span>
                </label>
                <label class="clipEditField" title="拼接时的播放速度倍率（0.5× ~ 2.0×）">
                  <span class="mutedText">倍速</span>
                  <input
                    :value="shot.speed ?? 1"
                    type="number"
                    min="0.5"
                    max="2"
                    step="0.05"
                    class="studioInput num clipNumInput"
                    @input="updateShot(shot.id, { speed: clampSpeed(($event.target as HTMLInputElement).value) })"
                  />
                  <span class="mutedText">×</span>
                </label>
                <label v-if="idx < readyShots.length - 1 && (shot.transitionOut || 'cut') !== 'cut'" class="clipEditField" title="与下一镜之间的转场时长（秒）">
                  <span class="mutedText">转场</span>
                  <input
                    :value="shot.transitionDurationSec ?? (shot.transitionOut === 'flashWhite' ? 0.35 : 0.4)"
                    type="number"
                    min="0.1"
                    max="1.5"
                    step="0.05"
                    class="studioInput num clipNumInput"
                    @input="updateShot(shot.id, { transitionDurationSec: clampTransitionDur(($event.target as HTMLInputElement).value) })"
                  />
                  <span class="mutedText">s</span>
                </label>
                <label class="clipMuteCheck">
                  <input
                    :checked="Boolean(shot.muteAudio)"
                    type="checkbox"
                    @change="updateShot(shot.id, { muteAudio: ($event.target as HTMLInputElement).checked })"
                  />
                  <icon-volume-off v-if="shot.muteAudio" :size="13" />
                  <icon-volume v-else :size="13" />
                  <span>静音本镜</span>
                </label>
                <button
                  v-if="hasClipEdit(shot)"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  @click="updateShot(shot.id, { trimStartSec: 0, trimEndSec: 0, speed: 1, muteAudio: false, transitionDurationSec: undefined })"
                >
                  重置
                </button>
              </div>

              <div v-if="videoJobFor(shot)?.aiReview" class="videoReviewBar">
                <span
                  class="studioTag"
                  :class="videoJobFor(shot)!.aiReview!.status === 'passed' ? 'accent' : isJobActiveStatus(videoJobFor(shot)?.status) ? 'info' : 'warn'"
                >
                  {{ isJobActiveStatus(videoJobFor(shot)?.status) ? aiReviewLiveHintText(videoJobFor(shot)) : aiReviewBadgeText(videoJobFor(shot)!.aiReview!) }}
                </span>
                <span class="mutedText videoReviewReason">
                  {{ videoJobFor(shot)!.aiReview!.error || videoJobFor(shot)!.aiReview!.reason }}
                </span>
                <div v-if="videoJobFor(shot)!.aiReview!.history.some(h => h.imageFile)" class="reviewSheetThumbs">
                  <button
                    v-for="step in videoJobFor(shot)!.aiReview!.history.filter(h => h.imageFile)"
                    :key="step.attempt"
                    type="button"
                    class="sheetThumbBtn"
                    :title="`查看第 ${step.attempt} 轮 6 帧采样图：${step.reason || step.error || ''}`"
                    @click="openVideoReviewSheet(videoJobFor(shot)!, step.attempt, shot.name)"
                  >
                    <img
                      :src="mediaReviewImageUrl(videoJobFor(shot)!.batchId, videoJobFor(shot)!.id, step.attempt)"
                      :alt="`第${step.attempt}轮采样`"
                    />
                    <span>第{{ step.attempt }}轮</span>
                  </button>
                </div>
              </div>

              <div class="trackMotionLine">
                <span class="mutedText trackLineLabel">动态与台词：</span>
                <input
                  :value="shot.videoMotion"
                  class="studioInput trackMotionInput"
                  maxlength="400"
                  placeholder="补充镜头运动、动作与台词（重新 AI 写词时将融入）…"
                  @input="updateShot(shot.id, { videoMotion: ($event.target as HTMLInputElement).value })"
                />
              </div>

              <div class="trackCueGrid">
                <div class="trackCueField">
                  <span class="mutedText trackLineLabel">入画承接：</span>
                  <input
                    :value="shot.entryCue || ''"
                    class="studioInput trackCueInput"
                    maxlength="200"
                    placeholder="如何承接上一镜的动作、视线、光效或声音…"
                    @input="updateShot(shot.id, { entryCue: ($event.target as HTMLInputElement).value })"
                  />
                </div>
                <div class="trackCueField">
                  <span class="mutedText trackLineLabel">{{ idx < readyShots.length - 1 ? "出画递出：" : "全集收束：" }}</span>
                  <input
                    :value="shot.exitCue || ''"
                    class="studioInput trackCueInput"
                    maxlength="200"
                    :placeholder="idx < readyShots.length - 1 ? '最后 0.6~1 秒递给下一镜的动作/视线/光效（禁停稳定格）…' : '全集结尾收束余韵…'"
                    @input="updateShot(shot.id, { exitCue: ($event.target as HTMLInputElement).value })"
                  />
                </div>
              </div>

              <span v-if="videoJobFor(shot)?.error" class="errorText trackErr">
                视频失败：{{ videoJobFor(shot)!.error }}
              </span>

              <template v-if="expandedPromptIds.has(shot.id)">
                <promptRefineInline
                  v-if="shot.h3Prompt.trim()"
                  mode="h3"
                  :prompt="shot.h3Prompt"
                  placeholder="输入微调意见（如：台词改短为「走吧」、运镜改为缓推近景、取消结尾回头）…"
                  @applied="res => updateShot(shot.id, { h3Prompt: res.prompt })"
                />
                <textarea
                  :value="shot.h3Prompt"
                  class="studioTextarea mono trackH3Textarea"
                  rows="8"
                  placeholder="6 段 H3 单镜结构化提示词（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）…"
                  @input="updateShot(shot.id, { h3Prompt: ($event.target as HTMLTextAreaElement).value })"
                />
              </template>
            </div>
          </article>
        </div>
      </template>

      <template v-else-if="data.videoMode === 'grouped'">
        <div class="promptGenStrip">
          <div class="genStripInfo">
            <span v-if="generatingPrompts" class="num">
              AI 正在划分连续场次分组并生成各场多镜 H3 提示词… 已耗时 {{ formatDuration(promptElapsedMs) }}
            </span>
            <span v-else-if="promptError" class="errorText">{{ promptError }}</span>
            <span v-else class="mutedText">
              同一场次的 2–4 个连续分镜由 H3 一次性直出保证动作、声音与声场高度连贯，场次之间再按转场拼接成全集。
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
                @click="emit('generateVideoPrompts', { mode: 'grouped', overwrite: false })"
              >
                <icon-wand :size="13" />
                {{ !validGroups.length
                  ? `AI 划分场次并生成视频词 (${selectedReadyShots.length} 镜)`
                  : missingGroupPromptCount > 0
                    ? `补全未生成场次词 (${missingGroupPromptCount} 场)`
                    : `AI 补全场次视频词 (${validGroups.length} 场)` }}
              </button>
              <button
                v-if="validGroups.length > 0"
                type="button"
                class="studioBtn btnSm"
                @click="emit('generateVideoPrompts', { mode: 'grouped', overwrite: true, replanDirecting: true })"
              >
                重新分组并重写词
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
              v-else-if="savedGroupVideos.length >= 2"
              type="button"
              class="studioBtn btnSm"
              :class="{ btnPrimary: stitchedOutdated || !latestStitched }"
              :disabled="Boolean(autoStitchingBatch)"
              @click="emit('manualConcat', groupConcatPayload)"
            >
              <icon-movie :size="13" />
              拼接全部已出场次 ({{ savedGroupVideos.length }} 场)
            </button>
          </div>
        </div>

        <div v-if="!validGroups.length" class="emptyReadyBox">
          <strong>尚未划分场次分组</strong>
          <span class="mutedText">点击上方「AI 划分场次并生成视频词」，系统将按场景和连续动作把已选 {{ selectedReadyShots.length }} 镜拆为 2–4 镜一组，并自动写好每组 H3 提示词。</span>
        </div>

        <div v-else class="groupList">
          <article
            v-for="(group, gIdx) in validGroups"
            :key="group.id"
            class="groupCard"
            :class="{ playing: isGroupPlaying(group) }"
          >
            <div class="groupHead">
              <span class="studioTag accent num">第 {{ gIdx + 1 }} 场</span>
              <input
                :value="group.name"
                class="studioInput groupNameInput"
                maxlength="48"
                @input="updateGroup(group.id, { name: ($event.target as HTMLInputElement).value })"
              />
              <span class="mutedText num">{{ group.shotIds.length }} 镜</span>

              <label class="trackDur" :title="`H3 按 17k+5 帧对齐后实际约 ${resolveH3AlignedSeconds(group.durationSec)} 秒（单场上限 20 秒）`">
                <input
                  :value="group.durationSec"
                  class="studioInput num trackDurInput"
                  type="number"
                  min="2"
                  max="20"
                  step="0.5"
                  @input="onGroupDurChange(group.id, $event)"
                />
                <span class="mutedText num">秒 (≈{{ resolveH3AlignedSeconds(group.durationSec) }}s)</span>
              </label>

              <select
                :value="group.firstFrameMode || 'inherit'"
                class="studioSelect trackMiniSelect"
                title="本场第 1 镜首帧策略"
                @change="updateGroup(group.id, { firstFrameMode: ($event.target as HTMLSelectElement).value as ShotFirstFrameMode })"
              >
                <option value="inherit">首帧：跟随全局</option>
                <option value="lock">锁首帧</option>
                <option value="free">自由起势</option>
              </select>

              <select
                v-if="gIdx < validGroups.length - 1"
                :value="group.transitionOut || 'cut'"
                class="studioSelect trackMiniSelect"
                title="本场切往下一场的转场方式"
                @change="updateGroup(group.id, { transitionOut: ($event.target as HTMLSelectElement).value as ShotTransitionType })"
              >
                <option value="cut">接下场：硬切</option>
                <option value="flashWhite">接下场：闪白</option>
                <option value="fadeBlack">接下场：黑场</option>
                <option value="dissolve">接下场：叠化</option>
              </select>

              <span
                v-if="groupVideoJobFor(group)"
                class="studioTag"
                :class="videoJobTagClass(groupVideoJobFor(group)!.status)"
              >
                {{ videoJobLabel(groupVideoJobFor(group)!.status) }}
                <template v-if="groupVideoJobFor(group)!.durationMs">
                  · {{ formatDuration(groupVideoJobFor(group)!.durationMs) }}
                </template>
              </span>
              <span v-else-if="groupVideoFor(group)" class="studioTag accent">
                场次已出
              </span>

              <select
                v-if="groupTakesFor(group).length > 1"
                :value="groupVideoFor(group)?.filename || ''"
                class="studioSelect trackMiniSelect takeSelect"
                title="切换本场次的历史拍次（Takes）"
                @change="selectGroupTake(group, ($event.target as HTMLSelectElement).value)"
              >
                <option
                  v-for="(take, tIdx) in groupTakesFor(group)"
                  :key="`${take.folder}/${take.filename}`"
                  :value="take.filename"
                >
                  第 {{ groupTakesFor(group).length - tIdx }} 拍 · {{ take.filename }}
                </option>
              </select>

              <div class="groupOps">
                <button
                  v-if="groupVideoFor(group)"
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  @click="playGroupVideo(group)"
                >
                  <icon-player-play :size="12" />
                  {{ isGroupPlaying(group) ? "正在播放" : "播放" }}
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm"
                  :class="{ btnPrimary: expandedGroupTrimIds.has(group.id) || hasClipEdit(group) }"
                  title="裁剪本场头尾、调速、静音或调整转场时长"
                  @click="toggleGroupTrimOpen(group.id)"
                >
                  <icon-scissors :size="12" />
                  {{ clipEditSummary(group) || "剪辑" }}
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm"
                  :disabled="generatingPrompts"
                  @click="emit('generateSingleGroupPrompt', group.id)"
                >
                  <icon-wand :size="12" />
                  {{ group.h3Prompt.trim() ? "重写本场词" : "AI 写词" }}
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm"
                  :disabled="submittingVideo || !group.h3Prompt.trim() || !h3ModelsReady || isJobActiveStatus(groupVideoJobFor(group)?.status)"
                  @click="emit('submitSingleGroupVideo', group.id)"
                >
                  <icon-video :size="12" />
                  {{ groupVideoFor(group) ? "重拍本场" : "生成本场" }}
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  @click="toggleGroupPromptOpen(group.id)"
                >
                  {{ expandedGroupPromptIds.has(group.id) ? "收起 H3 词" : `H3 提示词 (${group.h3Prompt.length}字)` }}
                </button>
              </div>
            </div>

            <div v-if="expandedGroupTrimIds.has(group.id)" class="clipEditBar">
              <label class="clipEditField">
                <span class="mutedText">去片头</span>
                <input
                  :value="group.trimStartSec ?? 0"
                  type="number"
                  min="0"
                  max="15"
                  step="0.1"
                  class="studioInput num clipNumInput"
                  @input="updateGroup(group.id, { trimStartSec: clampHalfDec(($event.target as HTMLInputElement).value, 0, 15) })"
                />
                <span class="mutedText">s</span>
              </label>
              <label class="clipEditField">
                <span class="mutedText">去片尾</span>
                <input
                  :value="group.trimEndSec ?? 0"
                  type="number"
                  min="0"
                  max="15"
                  step="0.1"
                  class="studioInput num clipNumInput"
                  @input="updateGroup(group.id, { trimEndSec: clampHalfDec(($event.target as HTMLInputElement).value, 0, 15) })"
                />
                <span class="mutedText">s</span>
              </label>
              <label class="clipEditField">
                <span class="mutedText">倍速</span>
                <input
                  :value="group.speed ?? 1"
                  type="number"
                  min="0.5"
                  max="2"
                  step="0.05"
                  class="studioInput num clipNumInput"
                  @input="updateGroup(group.id, { speed: clampSpeed(($event.target as HTMLInputElement).value) })"
                />
                <span class="mutedText">×</span>
              </label>
              <label v-if="gIdx < validGroups.length - 1 && (group.transitionOut || 'cut') !== 'cut'" class="clipEditField">
                <span class="mutedText">转场</span>
                <input
                  :value="group.transitionDurationSec ?? (group.transitionOut === 'flashWhite' ? 0.35 : 0.4)"
                  type="number"
                  min="0.1"
                  max="1.5"
                  step="0.05"
                  class="studioInput num clipNumInput"
                  @input="updateGroup(group.id, { transitionDurationSec: clampTransitionDur(($event.target as HTMLInputElement).value) })"
                />
                <span class="mutedText">s</span>
              </label>
              <label class="clipMuteCheck">
                <input
                  :checked="Boolean(group.muteAudio)"
                  type="checkbox"
                  @change="updateGroup(group.id, { muteAudio: ($event.target as HTMLInputElement).checked })"
                />
                <icon-volume-off v-if="group.muteAudio" :size="13" />
                <icon-volume v-else :size="13" />
                <span>静音本场</span>
              </label>
              <button
                v-if="hasClipEdit(group)"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="updateGroup(group.id, { trimStartSec: 0, trimEndSec: 0, speed: 1, muteAudio: false, transitionDurationSec: undefined })"
              >
                重置
              </button>
            </div>

            <div v-if="groupVideoJobFor(group)?.aiReview" class="videoReviewBar">
              <span
                class="studioTag"
                :class="groupVideoJobFor(group)!.aiReview!.status === 'passed' ? 'accent' : isJobActiveStatus(groupVideoJobFor(group)?.status) ? 'info' : 'warn'"
              >
                {{ isJobActiveStatus(groupVideoJobFor(group)?.status) ? aiReviewLiveHintText(groupVideoJobFor(group)) : aiReviewBadgeText(groupVideoJobFor(group)!.aiReview!) }}
              </span>
              <span class="mutedText videoReviewReason">
                {{ groupVideoJobFor(group)!.aiReview!.error || groupVideoJobFor(group)!.aiReview!.reason }}
              </span>
              <div v-if="groupVideoJobFor(group)!.aiReview!.history.some(h => h.imageFile)" class="reviewSheetThumbs">
                <button
                  v-for="step in groupVideoJobFor(group)!.aiReview!.history.filter(h => h.imageFile)"
                  :key="step.attempt"
                  type="button"
                  class="sheetThumbBtn"
                  :title="`查看第 ${step.attempt} 轮 6 帧采样图：${step.reason || step.error || ''}`"
                  @click="openVideoReviewSheet(groupVideoJobFor(group)!, step.attempt, group.name)"
                >
                  <img
                    :src="mediaReviewImageUrl(groupVideoJobFor(group)!.batchId, groupVideoJobFor(group)!.id, step.attempt)"
                    :alt="`第${step.attempt}轮采样`"
                  />
                  <span>第{{ step.attempt }}轮</span>
                </button>
              </div>
            </div>

            <div class="groupShotsBar">
              <div class="groupThumbStrip">
                <div
                  v-for="(shot, sIdx) in shotsForGroup(group)"
                  :key="shot.id"
                  class="groupShotThumb"
                  :title="`${shot.name} · ${shot.videoMotion || shot.prompt}`"
                >
                  <cachedImage
                    :src="shotImageUrl(shot)"
                    :cacheKey="`${pipeline.id}:gthumb:${shot.id}:${shotThumbVersion(shot)}`"
                    :alt="shot.name"
                  />
                  <span class="groupShotBadge mono">&lt;P{{ sIdx + 1 }}&gt; {{ shot.name }}</span>
                </div>
              </div>
              <div v-if="validGroups.length > 1" class="groupShiftOps">
                <button
                  v-if="gIdx < validGroups.length - 1 && group.shotIds.length > 1"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  title="把本场最后 1 镜移入下一场"
                  @click="shiftGroupBoundary(gIdx, 'pushNext')"
                >
                  末镜移入下场 →
                </button>
                <button
                  v-if="gIdx < validGroups.length - 1 && validGroups[gIdx + 1]!.shotIds.length > 1 && group.shotIds.length < 9"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  title="把下一场第 1 镜并入本场"
                  @click="shiftGroupBoundary(gIdx, 'pullNext')"
                >
                  ← 并入下场首镜
                </button>
              </div>
            </div>

            <span v-if="groupVideoJobFor(group)?.error" class="errorText trackErr">
              视频失败：{{ groupVideoJobFor(group)!.error }}
            </span>

            <template v-if="expandedGroupPromptIds.has(group.id)">
              <promptRefineInline
                v-if="group.h3Prompt.trim()"
                mode="h3"
                :prompt="group.h3Prompt"
                placeholder="输入微调意见（如：加快第2镜节奏、修改某句台词、减弱镜头晃动）…"
                @applied="res => updateGroup(group.id, { h3Prompt: res.prompt })"
              />
              <textarea
                :value="group.h3Prompt"
                class="studioTextarea mono trackH3Textarea"
                rows="9"
                placeholder="本场次 6 段多镜头 H3 结构化提示词…"
                @input="updateGroup(group.id, { h3Prompt: ($event.target as HTMLTextAreaElement).value })"
              />
            </template>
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
            <button
              v-if="shotVideoFor(shot)"
              type="button"
              class="mergedPlayBtn"
              :title="`播放 ${shot.name}（${shotVideoFor(shot)!.filename}）`"
              :aria-label="`播放 ${shot.name}`"
              @click.stop="playSingleShotVideo(shot)"
            >
              <icon-player-play :size="12" />
            </button>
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

        <promptRefineInline
          v-if="data.mergedH3Prompt.trim()"
          mode="h3"
          :prompt="data.mergedH3Prompt"
          placeholder="输入对整条多镜 H3 提示词的修改意见（如：缩短第2镜时间、把第4镜台词改自然）…"
          @applied="res => emit('mutate', d => { d.mergedH3Prompt = res.prompt; })"
        />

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
import { computed, nextTick, ref, watch } from "vue";
import {
  IconCheck,
  IconEye,
  IconMovie,
  IconPlayerPlay,
  IconPlayerStop,
  IconScissors,
  IconVideo,
  IconVolume,
  IconVolumeOff,
  IconWand,
} from "@tabler/icons-vue";
import { mediaReviewImageUrl } from "../../api";
import { formatDuration, formatTime } from "../../naming";
import { storyboardStylePresets } from "../../stylePresets";
import type {
  BatchJob,
  BatchRecord,
  LightboxItem,
  PipelineShot,
  PipelineVideoGroup,
  PipelineVideoMode,
  PipelineVideoTake,
  ShotFirstFrameMode,
  ShotTransitionType,
  StitchedVideoRecord,
  VideoPipelineData,
  VideoPipelineRecord,
} from "../../types";
import { useStudio } from "../../useStudio";
import cachedImage from "../cachedImage.vue";
import promptInstructionBar from "../promptInstructionBar.vue";
import videoResult, { type VideoPlayable } from "../videoResult.vue";
import {
  aiReviewBadgeText,
  aiReviewLiveHintText,
  findLiveJob,
  isJobActiveStatus,
  isShotEffectiveReady,
  resolveAssetVersion,
  resolveGroupVideo,
  resolveH3AlignedSeconds,
  resolveImageSourceUrl,
  resolveShotVideo,
  type ResolvedShotVideo,
} from "./pipelineHelpers";
import promptRefineInline from "./promptRefineInline.vue";
import videoPostProcessBar from "./videoPostProcessBar.vue";

interface PlayableEntry {
  key: string;
  kind: "stitched" | "merged" | "group" | "single";
  badge: string;
  folder: string;
  filename: string;
  meta: string;
  version: number;
  createdAt: number;
  shotOrder: number;
  playable: VideoPlayable;
}

interface ConcatPayload {
  folder: string;
  filenames: string[];
  clips: {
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
  generateVideoPrompts: [opts: { mode: PipelineVideoMode; overwrite: boolean; replanDirecting?: boolean }];
  generateSingleShotPrompt: [shotId: string];
  generateSingleGroupPrompt: [groupId: string];
  stopGeneratePrompts: [];
  submitSingleShotVideo: [shotId: string];
  submitSingleGroupVideo: [groupId: string];
  manualConcat: [payload: ConcatPayload];
  stopConcat: [];
  goShots: [];
  "update:h3SingleSysPrompt": [val: string];
  "update:h3MultiSysPrompt": [val: string];
}>();

const { bootstrap, openReview, openLightbox } = useStudio();
const theaterCardRef = ref<HTMLElement | null>(null);
const expandedPromptIds = ref<Set<string>>(new Set());
const expandedGroupPromptIds = ref<Set<string>>(new Set());
const expandedTrimIds = ref<Set<string>>(new Set());
const expandedGroupTrimIds = ref<Set<string>>(new Set());
const directingExpanded = ref(false);
const selectedPlayableKey = ref("");
const autoPlayRequested = ref(false);
const playNonce = ref(0);

const data = computed(() => props.pipeline.data);
const readyShots = computed(() => data.value.shots.filter(isShotEffectiveReady));
const selectedReadyShots = computed(() => readyShots.value.filter(s => s.selectedForVideo !== false));

const readyShotById = computed(() => new Map(readyShots.value.map(s => [s.id, s])));

const validGroups = computed<PipelineVideoGroup[]>(() => {
  const map = readyShotById.value;
  return (data.value.videoGroups ?? [])
    .map(g => ({ ...g, shotIds: g.shotIds.filter(id => map.has(id)) }))
    .filter(g => g.shotIds.length > 0 && g.shotIds.length <= 9);
});

const missingPromptCount = computed(() =>
  selectedReadyShots.value.filter(s => !s.h3Prompt.trim()).length,
);

const missingGroupPromptCount = computed(() =>
  validGroups.value.filter(g => !g.h3Prompt.trim()).length,
);

const estimatedTotalAlignedSec = computed(() => {
  if (data.value.videoMode === "grouped" && validGroups.value.length > 0) {
    const sum = validGroups.value.reduce((acc, g) => acc + resolveH3AlignedSeconds(g.durationSec), 0);
    return sum.toFixed(1);
  }
  if (data.value.videoMode === "merged") {
    return resolveH3AlignedSeconds(Number(data.value.h3Params.seconds) || 10).toFixed(1);
  }
  const pool = selectedReadyShots.value.length ? selectedReadyShots.value : readyShots.value;
  const sum = pool.reduce((acc, s) => acc + resolveH3AlignedSeconds(s.durationSec), 0);
  return sum.toFixed(1);
});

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
  pipelineVideoBatches.value.find(b => b.state === "running" && b.config.stitchStatus === "running") ?? null,
);

function videoJobFor(shot: PipelineShot): BatchJob | null {
  return findLiveJob(props.batches, shot.videoBatchId, shot.videoJobId);
}

const shotVideoMap = computed(() => {
  const map = new Map<string, ResolvedShotVideo | null>();
  for (const shot of readyShots.value) {
    map.set(shot.id, resolveShotVideo(props.pipeline, shot, props.batches));
  }
  return map;
});

function shotVideoFor(shot: PipelineShot): ResolvedShotVideo | null {
  return shotVideoMap.value.get(shot.id) ?? null;
}

function groupVideoJobFor(group: PipelineVideoGroup): BatchJob | null {
  return findLiveJob(props.batches, group.videoBatchId, group.videoJobId);
}

const groupVideoMap = computed(() => {
  const map = new Map<string, ResolvedShotVideo | null>();
  for (const group of validGroups.value) {
    map.set(group.id, resolveGroupVideo(props.pipeline, group, props.batches));
  }
  return map;
});

function groupVideoFor(group: PipelineVideoGroup): ResolvedShotVideo | null {
  return groupVideoMap.value.get(group.id) ?? null;
}

const savedGroupVideos = computed(() => {
  const out: { group: PipelineVideoGroup; idx: number; video: ResolvedShotVideo }[] = [];
  validGroups.value.forEach((group, idx) => {
    const video = groupVideoFor(group);
    if (video) out.push({ group, idx, video });
  });
  return out;
});

const savedPerShotVideos = computed(() => {
  const out: { shot: PipelineShot; idx: number; video: ResolvedShotVideo }[] = [];
  readyShots.value.forEach((shot, idx) => {
    const video = shotVideoFor(shot);
    if (video) out.push({ shot, idx, video });
  });
  return out;
});

const selectedSavedPerShotVideos = computed(() =>
  savedPerShotVideos.value.filter(e => e.shot.selectedForVideo !== false),
);

const hasPartialSelection = computed(() =>
  selectedSavedPerShotVideos.value.length >= 2
  && selectedSavedPerShotVideos.value.length < savedPerShotVideos.value.length,
);

function buildConcatPayload(list: { shot: PipelineShot; video: ResolvedShotVideo }[]): ConcatPayload {
  const folder = data.value.outputFolder || list[0]?.video.folder || "";
  return {
    folder,
    filenames: list.map(e => e.video.filename),
    clips: list.map(e => ({
      folder: e.video.folder,
      filename: e.video.filename,
      ...(e.shot.trimStartSec ? { trimStartSec: e.shot.trimStartSec } : {}),
      ...(e.shot.trimEndSec ? { trimEndSec: e.shot.trimEndSec } : {}),
      ...(e.shot.speed && Math.abs(e.shot.speed - 1) > 0.01 ? { speed: e.shot.speed } : {}),
      ...(e.shot.muteAudio ? { muteAudio: true } : {}),
    })),
    transitions: list.slice(0, -1).map(e => e.shot.transitionOut || "cut"),
    transitionDurations: list.slice(0, -1).map(e => e.shot.transitionDurationSec || 0),
    loudnorm: data.value.loudnormEnabled !== false,
  };
}

const groupConcatPayload = computed<ConcatPayload>(() => {
  const list = savedGroupVideos.value;
  const folder = data.value.outputFolder || list[0]?.video.folder || "";
  return {
    folder,
    filenames: list.map(e => e.video.filename),
    clips: list.map(e => ({
      folder: e.video.folder,
      filename: e.video.filename,
      ...(e.group.trimStartSec ? { trimStartSec: e.group.trimStartSec } : {}),
      ...(e.group.trimEndSec ? { trimEndSec: e.group.trimEndSec } : {}),
      ...(e.group.speed && Math.abs(e.group.speed - 1) > 0.01 ? { speed: e.group.speed } : {}),
      ...(e.group.muteAudio ? { muteAudio: true } : {}),
    })),
    transitions: list.slice(0, -1).map(e => e.group.transitionOut || "cut"),
    transitionDurations: list.slice(0, -1).map(e => e.group.transitionDurationSec || 0),
    loudnorm: data.value.loudnormEnabled !== false,
  };
});

const allConcatPayload = computed(() => buildConcatPayload(savedPerShotVideos.value));

const activeConcatPayload = computed(() => {
  const list = selectedSavedPerShotVideos.value.length >= 2
    ? selectedSavedPerShotVideos.value
    : savedPerShotVideos.value;
  return buildConcatPayload(list);
});

const theaterConcatPayload = computed(() =>
  data.value.videoMode === "grouped" && savedGroupVideos.value.length >= 2
    ? groupConcatPayload.value
    : allConcatPayload.value,
);

const theaterConcatCount = computed(() =>
  data.value.videoMode === "grouped" && savedGroupVideos.value.length >= 2
    ? savedGroupVideos.value.length
    : savedPerShotVideos.value.length,
);

const latestStitched = computed(() => data.value.stitchedVideos[0] ?? null);

function clipLabelForFolder(folder: string, clip: { folder: string; filename: string }): string {
  return clip.folder === folder ? clip.filename : `${clip.folder}/${clip.filename}`;
}

const stitchedOutdated = computed(() => {
  const latest = latestStitched.value;
  const list = data.value.videoMode === "grouped" && savedGroupVideos.value.length >= 2
    ? savedGroupVideos.value.map(e => e.video)
    : savedPerShotVideos.value.map(e => e.video);
  if (!latest || list.length < 2) return false;
  const expected = list.map(video => clipLabelForFolder(latest.folder, video));
  if (latest.clipFiles.length !== expected.length) return true;
  if (latest.clipFiles.some((file, i) => file !== expected[i])) return true;
  return list.some(video => video.version > 0 && video.version > latest.createdAt);
});

function isShotUpdatedAfterStitch(shot: PipelineShot): boolean {
  const latest = latestStitched.value;
  const video = shotVideoFor(shot);
  if (!latest || !video) return false;
  const label = clipLabelForFolder(latest.folder, video);
  return !latest.clipFiles.includes(label) || (video.version > 0 && video.version > latest.createdAt);
}

const theaterConcatLabel = computed(() => {
  const count = theaterConcatCount.value;
  const unit = data.value.videoMode === "grouped" && savedGroupVideos.value.length >= 2 ? "场" : "条";
  if (stitchedOutdated.value) return `重新拼接成片 (${count} ${unit})`;
  if (latestStitched.value) return `再次拼接成片 (${count} ${unit})`;
  return `拼接成片 (${count} ${unit})`;
});

const stripConcatLabel = computed(() => {
  if (hasPartialSelection.value) return `拼接已选镜头 (${selectedSavedPerShotVideos.value.length} 条)`;
  const count = savedPerShotVideos.value.length;
  if (stitchedOutdated.value) return `重新拼接成片 (${count} 条)`;
  if (latestStitched.value) return `再次拼接成片 (${count} 条)`;
  return `拼接全部已出镜头 (${count} 条)`;
});

const allPlayableVideos = computed<PlayableEntry[]>(() => {
  const entries: PlayableEntry[] = [];
  for (const st of data.value.stitchedVideos) {
    entries.push({
      key: `stitched:${st.id}`,
      kind: "stitched",
      badge: st.postProcessTag ? `${st.postProcessTag}` : `拼接成片 · ${st.clipCount} 镜`,
      folder: st.folder,
      filename: st.filename,
      meta: `${st.width}×${st.height} · ${formatTime(st.createdAt)}`,
      version: st.createdAt,
      createdAt: st.createdAt,
      shotOrder: -1,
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
        shotOrder: -1,
        playable: j,
      });
    }
  }
  for (const { group, idx, video } of savedGroupVideos.value) {
    const metaParts: string[] = [];
    if (video.width && video.height) metaParts.push(`${video.width}×${video.height}`);
    metaParts.push(`${video.seconds ?? group.durationSec}秒`);
    if (video.createdAt > 0) metaParts.push(formatTime(video.createdAt));
    entries.push({
      key: `group:${group.id}`,
      kind: "group",
      badge: `${group.name} · ${group.shotIds.length}镜`,
      folder: video.folder,
      filename: video.filename,
      meta: metaParts.join(" · "),
      version: video.version,
      createdAt: video.createdAt,
      shotOrder: idx,
      playable: {
        folder: video.folder,
        outputFile: video.filename,
        createdAt: video.createdAt,
        finishedAt: video.version,
        durationMs: video.durationMs,
      },
    });
  }
  for (const { shot, idx, video } of savedPerShotVideos.value) {
    const metaParts: string[] = [];
    if (video.width && video.height) metaParts.push(`${video.width}×${video.height}`);
    metaParts.push(`${video.seconds ?? shot.durationSec}秒`);
    if (video.createdAt > 0) metaParts.push(formatTime(video.createdAt));
    entries.push({
      key: `single:${shot.id}`,
      kind: "single",
      badge: shot.name,
      folder: video.folder,
      filename: video.filename,
      meta: metaParts.join(" · "),
      version: video.version,
      createdAt: video.createdAt,
      shotOrder: idx,
      playable: {
        folder: video.folder,
        outputFile: video.filename,
        createdAt: video.createdAt,
        finishedAt: video.version,
        durationMs: video.durationMs,
      },
    });
  }
  return entries.sort((a, b) => {
    const rank = (k: PlayableEntry["kind"]) => (k === "stitched" ? 0 : k === "merged" ? 1 : k === "group" ? 2 : 3);
    const rankDiff = rank(a.kind) - rank(b.kind);
    if (rankDiff !== 0) return rankDiff;
    if ((a.kind === "single" && b.kind === "single") || (a.kind === "group" && b.kind === "group")) {
      return a.shotOrder - b.shotOrder;
    }
    return b.createdAt - a.createdAt;
  });
});

watch(
  () => [props.pipeline.id, data.value.stitchedVideos[0]?.id ?? ""] as const,
  ([nextPipeId, nextStitchedId], prev) => {
    const [prevPipeId, prevStitchedId] = prev ?? ["", ""];
    if (nextPipeId !== prevPipeId) {
      autoPlayRequested.value = false;
      selectedPlayableKey.value = allPlayableVideos.value[0]?.key ?? "";
      return;
    }
    if (nextStitchedId && nextStitchedId !== prevStitchedId) {
      selectedPlayableKey.value = `stitched:${nextStitchedId}`;
    }
  },
);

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

function isShotPlaying(shot: PipelineShot): boolean {
  return activePlayable.value?.key === `single:${shot.id}`;
}

function isGroupPlaying(group: PipelineVideoGroup): boolean {
  return activePlayable.value?.key === `group:${group.id}`;
}

function selectAndPlay(key: string) {
  selectedPlayableKey.value = key;
  autoPlayRequested.value = true;
  playNonce.value++;
}

function playSingleShotVideo(shot: PipelineShot) {
  if (!shotVideoFor(shot)) return;
  selectAndPlay(`single:${shot.id}`);
  void nextTick(() => {
    theaterCardRef.value?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}

function playGroupVideo(group: PipelineVideoGroup) {
  if (!groupVideoFor(group)) return;
  selectAndPlay(`group:${group.id}`);
  void nextTick(() => {
    theaterCardRef.value?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}

function shotsForGroup(group: PipelineVideoGroup): PipelineShot[] {
  const map = readyShotById.value;
  return group.shotIds.map(id => map.get(id)).filter((s): s is PipelineShot => Boolean(s));
}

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

function setVideoMode(mode: PipelineVideoMode) {
  emit("mutate", draft => {
    draft.videoMode = mode;
    if (mode === "merged") {
      const pool = selectedReadyShots.value.slice(0, 9);
      const sum = pool.reduce((acc, s) => acc + (s.durationSec || 4), 0);
      const clamped = Math.min(20, Math.max(3, Math.round(sum * 2) / 2));
      draft.h3Params = { ...draft.h3Params, seconds: pool.length === 1 ? (pool[0]!.durationSec || 5) : clamped };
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
  const raw = Number((e.target as HTMLInputElement).value);
  const n = Number.isFinite(raw) ? Math.min(10, Math.max(1.5, Math.round(raw * 2) / 2)) : 5;
  updateShot(shotId, { durationSec: n });
}

function updateGroup(groupId: string, patch: Partial<PipelineVideoGroup>) {
  emit("mutate", draft => {
    const target = draft.videoGroups?.find(g => g.id === groupId);
    if (target) Object.assign(target, patch);
  });
}

function onGroupDurChange(groupId: string, e: Event) {
  const raw = Number((e.target as HTMLInputElement).value);
  const n = Number.isFinite(raw) ? Math.min(20, Math.max(2, Math.round(raw * 2) / 2)) : 8;
  updateGroup(groupId, { durationSec: n });
}

function shiftGroupBoundary(gIdx: number, direction: "pushNext" | "pullNext") {
  emit("mutate", draft => {
    const groups = draft.videoGroups;
    if (!groups || gIdx < 0 || gIdx >= groups.length - 1) return;
    const cur = groups[gIdx]!;
    const next = groups[gIdx + 1]!;
    if (direction === "pushNext") {
      if (cur.shotIds.length <= 1 || next.shotIds.length >= 9) return;
      const moved = cur.shotIds.pop();
      if (moved) next.shotIds.unshift(moved);
    } else {
      if (next.shotIds.length <= 1 || cur.shotIds.length >= 9) return;
      const moved = next.shotIds.shift();
      if (moved) cur.shotIds.push(moved);
    }
    const shotMap = new Map(draft.shots.map(s => [s.id, s]));
    for (const grp of [cur, next]) {
      const sum = grp.shotIds.reduce((acc, id) => acc + (shotMap.get(id)?.durationSec || 4), 0);
      grp.durationSec = Math.min(20, Math.max(2, Math.round(sum * 2) / 2));
      grp.h3Prompt = "";
    }
  });
}

function togglePromptOpen(shotId: string) {
  const next = new Set(expandedPromptIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  expandedPromptIds.value = next;
}

function toggleGroupPromptOpen(groupId: string) {
  const next = new Set(expandedGroupPromptIds.value);
  if (next.has(groupId)) next.delete(groupId);
  else next.add(groupId);
  expandedGroupPromptIds.value = next;
}

function toggleTrimOpen(shotId: string) {
  const next = new Set(expandedTrimIds.value);
  if (next.has(shotId)) next.delete(shotId);
  else next.add(shotId);
  expandedTrimIds.value = next;
}

function toggleGroupTrimOpen(groupId: string) {
  const next = new Set(expandedGroupTrimIds.value);
  if (next.has(groupId)) next.delete(groupId);
  else next.add(groupId);
  expandedGroupTrimIds.value = next;
}

function clampHalfDec(raw: string, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return min;
  return Number(Math.min(max, Math.max(min, Math.round(n * 10) / 10)).toFixed(1));
}

function clampSpeed(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Number(Math.min(2, Math.max(0.5, Math.round(n * 20) / 20)).toFixed(2));
}

function clampTransitionDur(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0.4;
  return Number(Math.min(1.5, Math.max(0.1, Math.round(n * 20) / 20)).toFixed(2));
}

function hasClipEdit(item: { trimStartSec?: number; trimEndSec?: number; speed?: number; muteAudio?: boolean }): boolean {
  return Boolean(
    (item.trimStartSec && item.trimStartSec > 0.01)
    || (item.trimEndSec && item.trimEndSec > 0.01)
    || (item.speed && Math.abs(item.speed - 1) > 0.01)
    || item.muteAudio,
  );
}

function clipEditSummary(item: { trimStartSec?: number; trimEndSec?: number; speed?: number; muteAudio?: boolean }): string {
  const parts: string[] = [];
  if (item.trimStartSec && item.trimStartSec > 0.01) parts.push(`头-${item.trimStartSec}s`);
  if (item.trimEndSec && item.trimEndSec > 0.01) parts.push(`尾-${item.trimEndSec}s`);
  if (item.speed && Math.abs(item.speed - 1) > 0.01) parts.push(`${item.speed}×`);
  if (item.muteAudio) parts.push("静音");
  return parts.join("·");
}

function shotTakesFor(shot: PipelineShot): PipelineVideoTake[] {
  const map = new Map<string, PipelineVideoTake>();
  for (const take of shot.videoTakes ?? []) {
    map.set(`${take.folder}/${take.filename}`, take);
  }
  const current = shotVideoFor(shot);
  if (current) {
    const key = `${current.folder}/${current.filename}`;
    if (!map.has(key)) {
      map.set(key, {
        folder: current.folder,
        filename: current.filename,
        batchId: shot.videoBatchId,
        jobId: shot.videoJobId,
        createdAt: current.createdAt || Date.now(),
        durationMs: current.durationMs,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function selectShotTake(shot: PipelineShot, filename: string) {
  const picked = shotTakesFor(shot).find(t => t.filename === filename);
  if (!picked) return;
  updateShot(shot.id, {
    videoOutputFolder: picked.folder,
    videoOutputFile: picked.filename,
    videoBatchId: picked.batchId ?? shot.videoBatchId,
    videoJobId: picked.jobId ?? shot.videoJobId,
    videoUpdatedAt: Date.now(),
  });
  selectAndPlay(`single:${shot.id}`);
}

function groupTakesFor(group: PipelineVideoGroup): PipelineVideoTake[] {
  const map = new Map<string, PipelineVideoTake>();
  for (const take of group.videoTakes ?? []) {
    map.set(`${take.folder}/${take.filename}`, take);
  }
  const current = groupVideoFor(group);
  if (current) {
    const key = `${current.folder}/${current.filename}`;
    if (!map.has(key)) {
      map.set(key, {
        folder: current.folder,
        filename: current.filename,
        batchId: group.videoBatchId ?? null,
        jobId: group.videoJobId ?? null,
        createdAt: current.createdAt || Date.now(),
        durationMs: current.durationMs,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function selectGroupTake(group: PipelineVideoGroup, filename: string) {
  const picked = groupTakesFor(group).find(t => t.filename === filename);
  if (!picked) return;
  updateGroup(group.id, {
    videoOutputFolder: picked.folder,
    videoOutputFile: picked.filename,
    videoBatchId: picked.batchId ?? group.videoBatchId,
    videoJobId: picked.jobId ?? group.videoJobId,
    videoUpdatedAt: Date.now(),
  });
  selectAndPlay(`group:${group.id}`);
}

function openVideoReviewSheet(job: BatchJob, attempt: number, title: string) {
  const history = (job.aiReview?.history ?? []).filter(h => Boolean(h.imageFile));
  const items: LightboxItem[] = history.map(step => ({
    id: `${job.id}-sheet-${step.attempt}`,
    root: props.pipeline.workspaceRoot,
    folder: job.folder || ".",
    filename: step.imageFile!,
    url: mediaReviewImageUrl(job.batchId, job.id, step.attempt),
    label: `${title} · 第 ${step.attempt} 轮 6 帧质检采样（${step.passed ? "通过" : "不通过"}：${step.reason || step.error || ""}）`,
  }));
  const startIdx = Math.max(0, history.findIndex(h => h.attempt === attempt));
  if (items.length) openLightbox(items, startIdx);
}

function handlePostProcessed(payload: { processed: StitchedVideoRecord }) {
  selectAndPlay(`stitched:${payload.processed.id}`);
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

      .theaterActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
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
        max-height: 380px;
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

        &.playing {
          border-color: var(--studioAccent);
          box-shadow: 0 0 0 1px var(--studioAccentRing);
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
            padding: 0;
            border-radius: var(--studioRadiusSm);
            overflow: hidden;
            background: var(--studioBgImage);
            border: 1px solid var(--studioBorder);
            display: block;

            &.trackThumbPlayable {
              cursor: pointer;
              transition: border-color 0.15s ease, transform 0.15s ease;

              &:hover {
                border-color: var(--studioAccent);

                .thumbPlayMask {
                  background: rgba(18, 18, 18, 0.42);

                  .thumbPlayCircle {
                    transform: scale(1.08);
                    background: var(--studioAccent);
                    color: var(--studioAccentInk);
                  }
                }
              }

              &.playing {
                border-color: var(--studioAccent);

                .thumbPlayMask .thumbPlayCircle {
                  background: var(--studioAccent);
                  color: var(--studioAccentInk);
                }
              }
            }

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
              z-index: 2;
              padding: 1px 5px;
              border-radius: var(--studioRadiusSm);
              font-size: 10.5px;
              font-weight: 700;
              background: rgba(18, 18, 18, 0.72);
              color: #ffffff;
            }

            .thumbPlayMask {
              position: absolute;
              inset: 0;
              z-index: 1;
              display: grid;
              place-items: center;
              background: rgba(18, 18, 18, 0.24);
              transition: background-color 0.15s ease;

              .thumbPlayCircle {
                width: 28px;
                height: 28px;
                border-radius: 999px;
                display: grid;
                place-items: center;
                background: rgba(18, 18, 18, 0.72);
                color: #ffffff;
                transition: transform 0.15s ease, background-color 0.15s ease;
              }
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
                width: 54px;
                height: 26px;
                text-align: center;
                padding: 0 4px;
              }
            }

            .trackMiniSelect {
              height: 26px;
              padding: 0 6px;
              font-size: 11.5px;
              width: auto;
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

            .trackLineLabel {
              flex-shrink: 0;
              white-space: nowrap;
            }

            .trackMotionInput {
              flex: 1;
              height: 28px;
              font-size: 12px;
            }
          }

          .trackCueGrid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;

            @media (max-width: 960px) {
              grid-template-columns: 1fr;
            }

            .trackCueField {
              display: flex;
              align-items: center;
              gap: 6px;
              font-size: 11.5px;
              min-width: 0;

              .trackLineLabel {
                flex-shrink: 0;
                white-space: nowrap;
              }

              .trackCueInput {
                flex: 1;
                min-width: 0;
                height: 26px;
                font-size: 11.5px;
              }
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

    .directingCard {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioAccentRing);
      background: var(--studioAccentSoft);

      .directingHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;

        .directingTitle {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
          min-width: 0;
          flex: 1;

          .directingSummary {
            font-size: 12.5px;
            color: var(--studioTextPrimary);
          }
        }

        .directingOps {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }
      }

      .directingDetail {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-top: 6px;
        border-top: 1px solid var(--studioBorder);
        font-size: 12px;

        .directingRow {
          display: flex;
          align-items: flex-start;
          gap: 6px;

          .directingLabel {
            flex-shrink: 0;
            white-space: nowrap;
            line-height: 22px;
          }

          .directingChips {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
          }
        }
      }
    }

    .groupList {
      display: flex;
      flex-direction: column;
      gap: 10px;

      .groupCard {
        display: flex;
        flex-direction: column;
        gap: 9px;
        padding: 10px 12px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);

        &.playing {
          border-color: var(--studioAccent);
          box-shadow: 0 0 0 1px var(--studioAccentRing);
        }

        .groupHead {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 7px;

          .groupNameInput {
            width: 170px;
            height: 26px;
            font-size: 12.5px;
            font-weight: 600;
          }

          .trackDur {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 12px;

            .trackDurInput {
              width: 54px;
              height: 26px;
              text-align: center;
              padding: 0 4px;
            }
          }

          .trackMiniSelect {
            height: 26px;
            padding: 0 6px;
            font-size: 11.5px;
            width: auto;
          }

          .groupOps {
            margin-left: auto;
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 5px;
          }
        }

        .groupShotsBar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;

          .groupThumbStrip {
            display: flex;
            align-items: center;
            gap: 6px;
            overflow-x: auto;
            padding-bottom: 2px;
            flex: 1;
            min-width: 0;

            .groupShotThumb {
              position: relative;
              width: 112px;
              height: 66px;
              border-radius: var(--studioRadiusSm);
              overflow: hidden;
              border: 1px solid var(--studioBorder);
              background: var(--studioBgImage);
              flex-shrink: 0;

              :deep(img) {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
              }

              .groupShotBadge {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 0;
                padding: 1px 4px;
                font-size: 10px;
                background: rgba(18, 18, 18, 0.76);
                color: #ffffff;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }
            }
          }

          .groupShiftOps {
            display: flex;
            flex-direction: column;
            gap: 4px;
            flex-shrink: 0;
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

        .mergedPlayBtn {
          position: absolute;
          top: 4px;
          right: 4px;
          width: 24px;
          height: 24px;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: rgba(18, 18, 18, 0.76);
          color: #ffffff;
          display: grid;
          place-items: center;
          cursor: pointer;
          transition: background-color 0.15s ease, transform 0.15s ease;

          &:hover {
            background: var(--studioAccent);
            color: var(--studioAccentInk);
            transform: scale(1.06);
          }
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

    .takeSelect {
      max-width: 190px;
    }

    .clipEditBar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      padding: 7px 10px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgSurface);
      font-size: 12px;

      .clipEditField {
        display: inline-flex;
        align-items: center;
        gap: 4px;

        .clipNumInput {
          width: 56px;
          height: 25px;
          padding: 0 5px;
          font-size: 11.5px;
          text-align: center;
        }
      }

      .clipMuteCheck {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;

        input {
          accent-color: var(--studioAccent);
        }
      }
    }

    .videoReviewBar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 6px 9px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgSurface);
      font-size: 12px;

      .videoReviewReason {
        flex: 1;
        min-width: 180px;
        line-height: 1.4;
      }

      .reviewSheetThumbs {
        display: flex;
        align-items: center;
        gap: 6px;

        .sheetThumbBtn {
          position: relative;
          width: 68px;
          height: 44px;
          padding: 0;
          border: 1px solid var(--studioBorder);
          border-radius: var(--studioRadiusSm);
          overflow: hidden;
          background: #101012;
          cursor: pointer;

          &:hover {
            border-color: var(--studioAccent);
          }

          img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }

          span {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            padding: 1px 3px;
            font-size: 9.5px;
            background: rgba(0, 0, 0, 0.72);
            color: #ffffff;
          }
        }
      }
    }
  }
}
</style>
