<template>
  <section v-if="storyboardBatches.length > 0" class="cardPanel resultsSection">
    <div class="sectionHead">
      <div class="sectionTitleGroup">
        <strong>4. 分镜渲染结果 & H3 图生视频</strong>
        <select
          class="studioSelect batchPickerSelect"
          :value="activeBatchId"
          @change="emit('update:activeBatchId', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="b in storyboardBatches" :key="b.id" :value="b.id">
            {{ b.title }} · {{ batchStatusLabel(b.state) }} ({{ formatTime(b.createdAt) }})
          </option>
        </select>
      </div>
      <div v-if="selectedBatch" class="sectionActions">
        <button
          v-if="selectedBatch.state === 'awaiting_review' || selectedBatch.state === 'first_failed'"
          type="button"
          class="studioBtn btnSm btnWarn"
          @click="openReview(selectedBatch.id)"
        >
          <icon-eye :size="13" />
          审核分镜首图
        </button>
        <button
          v-if="reviewH3Batch"
          type="button"
          class="studioBtn btnSm btnWarn"
          @click="openReview(reviewH3Batch.id)"
        >
          <icon-video :size="13" />
          审核 H3 视频
        </button>
        <button
          v-if="failedJobCount(selectedBatch) > 0 && !['running', 'pausing'].includes(selectedBatch.state)"
          type="button"
          class="studioBtn btnSm btnWarn"
          @click="retryFailedBatch(selectedBatch.id)"
        >
          <icon-rotate :size="13" />
          重试失败 ({{ failedJobCount(selectedBatch) }})
        </button>
        <button type="button" class="studioBtn btnSm" @click="setTab('queue')">
          前往队列
        </button>
      </div>
    </div>

    <template v-if="selectedBatch">
      <div class="batchResultMeta">
        <span class="studioTag" :class="batchStateTagClass(selectedBatch.state)">
          {{ batchStatusLabel(selectedBatch.state) }}
        </span>
        <span class="mutedText num">
          分镜图 {{ savedJobs.length }} / {{ selectedBatch.items.length }}<template v-if="storyboardTotalDurationMs > 0"> · 总耗时 {{ formatDuration(storyboardTotalDurationMs) }}</template>
        </span>
        <span v-if="selectedBatch.config.stylePreset?.label" class="studioTag info">
          风格：{{ selectedBatch.config.stylePreset.label }}
        </span>
        <span v-if="selectedBatch.config.aiReview?.enabled" class="studioTag info">
          AI 自动质检（最多重绘 {{ selectedBatch.config.aiReview.maxRetries }} 次）
        </span>
        <span v-if="savedVideoCount > 0" class="studioTag accent num">
          H3 视频 {{ savedVideoCount }} 条
        </span>
        <span v-if="batchOutputFolder(selectedBatch)" class="mutedText mono">
          保存目录：{{ batchOutputFolder(selectedBatch) }}
        </span>

        <div v-if="selectableJobs.length > 0" class="gallerySelectBar">
          <button
            type="button"
            class="studioBtn btnSm"
            :class="{ btnPrimary: isAllSelectableSelected }"
            @click="toggleSelectAllJobs"
          >
            <icon-check :size="12" />
            {{ isAllSelectableSelected ? `已全选 (${selectableJobs.length})` : `全选 (${selectedSelectableJobs.length}/${selectableJobs.length})` }}
          </button>
          <button type="button" class="studioBtn btnSm" @click="invertJobSelection">
            反选
          </button>
          <button type="button" class="studioBtn btnSm btnGhost" :disabled="!selectedSelectableJobs.length" @click="clearSavedSelection">
            清空
          </button>
          <button
            type="button"
            class="studioBtn btnSm"
            :disabled="!selectedSelectableJobs.length || Boolean(regeneratingJobId)"
            title="对已勾选的分镜批量修改输出尺寸、种子或反向提示词并重新生成"
            @click="openBatchRegenModal(selectedBatch)"
          >
            <icon-edit :size="12" />
            修改重绘 ({{ selectedSelectableJobs.length }})
          </button>
        </div>
      </div>

      <div class="progressTrack">
        <div
          class="progressFill"
          :class="{ warn: selectedBatch.state === 'awaiting_review' || selectedBatch.state === 'first_failed' }"
          :style="{ width: `${batchProgressPercent(selectedBatch)}%` }"
        />
      </div>

      <div class="resultGrid">
        <article
          v-for="(job, idx) in selectedBatch.items"
          :key="job.id"
          class="resultCard"
          :class="{ selectedForVideo: selectedJobIds.has(job.id) }"
        >
          <div
            class="resultThumb"
            :class="{ clickable: job.status === 'saved' && Boolean(job.folder) }"
            @click="openResultLightbox(selectedBatch, idx)"
          >
            <cachedImage
              v-if="job.status === 'saved' && job.folder"
              :src="mediaFileUrl(selectedBatch.workspaceRoot, job.folder, job.outputFile, String(job.finishedAt || ''))"
              :cacheKey="`${selectedBatch.workspaceRoot}:${job.folder}:${job.outputFile}:${job.finishedAt || ''}`"
              :alt="`${job.name} ${job.outputFile}`"
            />
            <div v-else class="resultPlaceholder">
              <span class="studioTag" :class="jobStatusTagClass(job.status)">{{ jobStatusLabel(job.status) }}</span>
              <span v-if="jobDurationText(job)" class="mutedText mono num">{{ jobDurationText(job) }}</span>
              <span v-if="job.aiReview && isJobRunning(job)" class="mutedText aiReviewLiveHint">
                {{ aiReviewLiveText(job) }}
              </span>
              <span v-if="job.error" class="errorText resultErr">{{ job.error }}</span>
            </div>

            <button
              v-if="canRegenerateJob(job)"
              type="button"
              class="cardSelectBox"
              :class="{ checked: selectedJobIds.has(job.id) }"
              :aria-label="`勾选 ${job.name}`"
              :aria-pressed="selectedJobIds.has(job.id)"
              @click.stop="toggleJobSelected(job.id)"
            >
              <icon-check :size="13" />
            </button>

            <span
              v-if="videoGenMode === 'merged' && pictureIndexForJob(job.id) > 0"
              class="pictureIndexBadge studioTag accent mono"
            >
              &lt;Picture {{ pictureIndexForJob(job.id) }}&gt;
            </span>

            <span
              v-else-if="latestVideoForJob(job)"
              class="videoStatusBadge studioTag"
              :class="jobStatusTagClass(latestVideoForJob(job)!.job.status)"
            >
              <icon-video :size="11" />
              {{ videoBadgeText(latestVideoForJob(job)!.job.status) }}
              <template v-if="jobDurationText(latestVideoForJob(job)!.job)">
                · {{ jobDurationText(latestVideoForJob(job)!.job) }}
              </template>
            </span>
          </div>

          <div class="resultFoot">
            <div class="resultFootHead">
              <strong class="num">{{ job.name }}</strong>
              <span class="mutedText mono">{{ job.outputFile }}</span>
              <div class="headRightBtns">
                <template v-if="canRegenerateJob(job)">
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="regeneratingJobId === job.id"
                    title="换随机种子直接重新生成此分镜（旧图移入回收站）"
                    :aria-label="`换随机种子重生成 ${job.name}`"
                    @click="quickRerollShot(selectedBatch, job)"
                  >
                    <icon-dice :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="regeneratingJobId === job.id"
                    title="修改提示词或种子后重新生成此分镜"
                    @click="openRegenModal(selectedBatch, job)"
                  >
                    <icon-edit :size="12" />
                    修改重绘
                  </button>
                </template>
                <template v-if="latestVideoForJob(job)">
                  <button
                    v-if="latestVideoForJob(job)!.job.status === 'saved' && latestVideoForJob(job)!.job.folder"
                    type="button"
                    class="studioBtn btnSm btnPrimary"
                    title="播放已生成的 H3 视频"
                    @click="playingVideo = { root: latestVideoForJob(job)!.batch.workspaceRoot, job: latestVideoForJob(job)!.job }"
                  >
                    <icon-player-play :size="12" />
                    播放
                  </button>
                  <videoResult
                    v-if="latestVideoForJob(job)!.job.status === 'saved' && latestVideoForJob(job)!.job.folder"
                    variant="download"
                    :root="latestVideoForJob(job)!.batch.workspaceRoot"
                    :job="latestVideoForJob(job)!.job"
                  />
                  <button
                    v-if="['failed', 'cancelled'].includes(latestVideoForJob(job)!.job.status)"
                    type="button"
                    class="studioBtn btnSm btnWarn"
                    @click="retrySingleJob(latestVideoForJob(job)!.batch.id, latestVideoForJob(job)!.job.id)"
                  >
                    <icon-rotate :size="12" />
                    重试视频
                  </button>
                </template>
              </div>
            </div>

            <span class="mutedText resultPrompt" :title="job.prompt">{{ job.prompt }}</span>
            <span class="mutedText mono shotSeedLine">
              {{ job.width }}×{{ job.height }}<template v-if="jobDurationText(job)"> · 耗时 {{ jobDurationText(job) }}</template><template v-if="job.seed !== null"> · seed {{ job.seed }}</template>
            </span>
            <div v-if="job.aiReview && !isJobRunning(job)" class="aiReviewBox">
              <button
                type="button"
                class="aiReviewSummaryBtn"
                :title="job.aiReview.error || job.aiReview.reason || '查看 AI 质检明细'"
                @click="toggleReviewExpanded(job.id)"
              >
                <span class="studioTag" :class="aiReviewTagClass(job.aiReview)">
                  {{ aiReviewBadgeText(job.aiReview) }}
                </span>
                <span class="mutedText aiReviewReasonText">
                  {{ job.aiReview.error || job.aiReview.reason || "点击查看详情" }}
                </span>
              </button>
              <div v-if="expandedReviewIds.has(job.id)" class="aiReviewDetail">
                <div v-if="job.aiReview.error" class="errorText aiReviewDetailErr">
                  质检异常：{{ job.aiReview.error }}
                </div>
                <div v-for="step in job.aiReview.history" :key="step.attempt" class="aiReviewStep">
                  <div class="aiReviewStepHead">
                    <span class="studioTag" :class="step.passed ? 'accent' : 'warn'">
                      第 {{ step.attempt }} 轮 · {{ step.passed ? "通过" : "未通过" }}
                    </span>
                    <span v-if="step.seed !== null && step.seed !== undefined" class="mutedText mono">
                      seed {{ step.seed }}
                    </span>
                  </div>
                  <div class="aiReviewStepText">{{ step.reason }}</div>
                  <div v-if="step.summary" class="mutedText aiReviewStepSummary">调词：{{ step.summary }}</div>
                </div>
                <div
                  v-if="job.aiReview.originalPrompt && job.aiReview.originalPrompt !== job.prompt"
                  class="aiReviewOriginPrompt"
                >
                  <span class="mutedText">原始提示词：</span>
                  <span>{{ job.aiReview.originalPrompt }}</span>
                </div>
              </div>
            </div>
            <span
              v-if="latestVideoForJob(job) && jobDurationText(latestVideoForJob(job)!.job)"
              class="mutedText mono shotSeedLine"
            >
              视频：{{ videoBadgeText(latestVideoForJob(job)!.job.status) }} · 耗时 {{ jobDurationText(latestVideoForJob(job)!.job) }}
            </span>

            <span v-if="latestVideoForJob(job)?.job.error" class="errorText videoErrLine">
              视频失败：{{ latestVideoForJob(job)!.job.error }}
            </span>

            <div v-if="videoGenMode === 'perShot' && job.status === 'saved' && job.folder" class="h3ShotPromptBox">
              <div class="h3ShotPromptHead">
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost togglePromptBtn"
                  @click="toggleShotPromptExpanded(job.id)"
                >
                  <span>H3 视频提示词</span>
                  <span class="studioTag" :class="h3Prompts[job.id]?.trim() ? 'accent' : ''">
                    {{ h3Prompts[job.id]?.trim() ? `${h3Prompts[job.id]!.length} 字` : "未生成" }}
                  </span>
                  <span v-if="h3PromptDurations[job.id] !== undefined" class="mutedText num shotPromptDur">
                    耗时 {{ formatDuration(h3PromptDurations[job.id]) }}
                  </span>
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="generatingH3Prompts"
                  title="调用提示词生成器 API 按 H3 工作流规则生成本镜视频提示词"
                  @click="generateH3PromptForJobs([job], true)"
                >
                  <icon-wand :size="12" />
                  {{ h3Prompts[job.id]?.trim() ? "重生成" : "AI 生成" }}
                </button>
              </div>
              <textarea
                v-if="expandedPromptIds.has(job.id)"
                :value="h3Prompts[job.id] ?? ''"
                class="studioTextarea mono h3ShotTextarea"
                rows="8"
                placeholder="支持完整 H3 6 段格式（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）或直接写单镜头动作描述…"
                @input="setH3Prompt(job.id, ($event.target as HTMLTextAreaElement).value)"
              />
            </div>
          </div>
        </article>
      </div>

      <div v-if="savedJobs.length > 0" class="h3Workbench">
        <div class="h3WorkbenchHead">
          <div class="h3TitleGroup">
            <icon-video :size="15" />
            <strong>使用 H3 工作流生成分镜视频</strong>
            <div class="segmented" role="group" aria-label="H3 视频生成模式">
              <button type="button" :class="{ active: videoGenMode === 'merged' }" @click="videoGenMode = 'merged'">
                合并多镜为 1 条视频（推荐）
              </button>
              <button type="button" :class="{ active: videoGenMode === 'perShot' }" @click="videoGenMode = 'perShot'">
                逐镜分别生成
              </button>
            </div>
            <span class="studioTag info num">已选 {{ selectedSavedJobs.length }} / {{ savedJobs.length }} 镜</span>
          </div>
          <div class="h3HeadActions">
            <button type="button" class="studioBtn btnSm" @click="selectAllSaved">
              全选已出分镜
            </button>
            <button
              v-if="videoGenMode === 'merged' && selectedSavedJobs.length > 9"
              type="button"
              class="studioBtn btnSm btnWarn"
              @click="selectFirstNineSaved"
            >
              仅选前 9 镜
            </button>
            <button type="button" class="studioBtn btnSm" :disabled="!selectedJobIds.size" @click="clearSavedSelection">
              清空
            </button>
          </div>
        </div>

        <div class="videoStyleRow">
          <div class="videoStyleHead">
            <span class="styleTitle">视频风格预设（默认沿用分镜风格）</span>
            <span class="mutedText">{{ currentVideoStyleDesc }}</span>
          </div>
          <div class="videoStyleChips" role="group" aria-label="视频风格预设">
            <button
              v-for="preset in storyboardStylePresets"
              :key="preset.id"
              type="button"
              class="studioChip"
              :class="{ active: videoStyleId === preset.id }"
              :title="preset.shortDesc"
              @click="onSelectVideoStyle(preset.id)"
            >
              {{ preset.label }}
            </button>
          </div>
          <input
            v-if="videoStyleId === 'custom'"
            v-model="videoCustomStyle"
            class="studioInput"
            maxlength="400"
            placeholder="输入自定义视频拍摄与运镜风格…"
            @input="videoStyleLocked = true"
          />
        </div>

        <promptInstructionBar
          v-show="videoGenMode === 'merged'"
          v-model="h3MultiSysPrompt"
          scope="h3_multi_system"
          title="H3 多镜视频规则"
          subtitle="上传选中的分镜图（<Picture 1>…<Picture N>），以 6 段结构串联多镜头时间轴"
          :defaultPrompt="bootstrap?.defaultH3MultiShotSystemPrompt || ''"
          defaultBaseName="H3 多镜规则"
          :disabled="generatingH3Prompts"
        />
        <promptInstructionBar
          v-show="videoGenMode === 'perShot'"
          v-model="h3SingleSysPrompt"
          scope="h3_single_system"
          title="H3 单镜视频规则"
          subtitle="单镜 6 段结构（主体、摘要、保持、细节、环境音、配乐）"
          :defaultPrompt="bootstrap?.defaultH3SystemPrompt || ''"
          defaultBaseName="H3 单镜规则"
          :disabled="generatingH3Prompts"
        />

        <template v-if="videoGenMode === 'merged'">
          <div v-if="selectedSavedJobs.length > 0" class="mergedRefMap">
            <span class="mutedText">将依次上传为 H3 参考图（最多 9 张）：</span>
            <span
              v-for="(job, i) in selectedSavedJobs.slice(0, 9)"
              :key="job.id"
              class="studioTag mono"
            >
              &lt;Picture {{ i + 1 }}&gt; = {{ job.outputFile }}
            </span>
            <span v-if="selectedSavedJobs.length > 9" class="errorText">
              超出 9 张上限（多出 {{ selectedSavedJobs.length - 9 }} 张）
            </span>
          </div>

          <div class="h3PromptGenBar">
            <div class="h3PromptGenInfo">
              <span v-if="generatingH3Prompts" class="num">
                正在将 {{ selectedSavedJobs.length }} 个分镜编排为一条 {{ h3Params.seconds }} 秒的多镜头 H3 提示词… 已耗时 {{ formatDuration(h3PromptLiveMs) }}
              </span>
              <span v-else-if="h3PromptError" class="errorText">
                {{ h3PromptError }}<template v-if="mergedH3PromptDuration !== null">（耗时 {{ formatDuration(mergedH3PromptDuration) }}）</template>
              </span>
              <span v-else class="mutedText">
                把所有选中的分镜图一次性上传至 H3（&lt;Picture 1&gt;–&lt;Picture {{ Math.min(9, selectedSavedJobs.length) }}&gt;），用单条含 [Shot 1] 时间范围的多镜头提示词直接生成完整视频。
              </span>
            </div>
            <div class="h3PromptGenBtns">
              <button
                v-if="generatingH3Prompts"
                type="button"
                class="studioBtn btnSm btnDanger"
                @click="stopGenerateH3Prompts"
              >
                <icon-player-stop :size="12" />
                停止生成
              </button>
              <button
                v-else
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="!selectedSavedJobs.length || selectedSavedJobs.length > 9"
                @click="handleGenerateMergedH3Prompt"
              >
                <icon-wand :size="13" />
                {{ mergedH3Prompt.trim() ? "重新生成多镜 H3 提示词" : `AI 生成多镜 H3 提示词 (${selectedSavedJobs.length} 镜)` }}
              </button>
            </div>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>合并多镜 H3 视频提示词（支持直接微调每镜起止时间与动作）</span>
              <span class="mutedText num">
                {{ mergedH3Prompt.length }} 字<template v-if="mergedH3PromptDuration !== null"> · 生成耗时 {{ formatDuration(mergedH3PromptDuration) }}</template>
              </span>
            </div>
            <textarea
              v-model="mergedH3Prompt"
              class="studioTextarea mono mergedPromptInput"
              rows="11"
              placeholder="点击上方「AI 生成多镜 H3 提示词」，自动按 [Shot 1] (00:00.000 - 00:03.000) ... At 00:03.000, hard cut to [Shot 2] ... 编排全部选中分镜，也可在此手动编辑。"
            />
          </div>

          <div v-if="mergedH3Videos.length > 0" class="mergedVideoList">
            <div class="mergedVideoListHead">
              <strong>已生成的合并分镜视频 ({{ mergedH3Videos.length }})</strong>
            </div>
            <div v-for="entry in mergedH3Videos" :key="entry.job.id" class="mergedVideoRow">
              <div class="mergedVideoInfo">
                <span class="studioTag" :class="jobStatusTagClass(entry.job.status)">
                  {{ videoBadgeText(entry.job.status) }}
                </span>
                <strong class="mono">{{ entry.job.outputFile }}</strong>
                <span class="mutedText num">
                  {{ entry.job.references?.length || 1 }} 镜 · {{ entry.job.width }}×{{ entry.job.height }} · {{ entry.job.params.seconds ?? "-" }} 秒<template v-if="jobDurationText(entry.job)"> · 耗时 {{ jobDurationText(entry.job) }}</template>
                </span>
                <span class="mutedText num">{{ formatTime(entry.job.createdAt) }}</span>
                <span v-if="entry.job.error" class="errorText">{{ entry.job.error }}</span>
              </div>
              <div class="mergedVideoOps">
                <button
                  v-if="entry.job.status === 'saved' && entry.job.folder"
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  @click="playingVideo = { root: entry.batch.workspaceRoot, job: entry.job }"
                >
                  <icon-player-play :size="12" />
                  播放视频
                </button>
                <videoResult
                  v-if="entry.job.status === 'saved' && entry.job.folder"
                  variant="download"
                  :root="entry.batch.workspaceRoot"
                  :job="entry.job"
                />
                <button
                  v-if="canRegenerateJob(entry.job)"
                  type="button"
                  class="studioBtn btnSm"
                  @click="openRegenModal(entry.batch, entry.job)"
                >
                  <icon-edit :size="12" />
                  改词/换种子重跑
                </button>
                <button
                  v-if="['failed', 'cancelled'].includes(entry.job.status)"
                  type="button"
                  class="studioBtn btnSm btnWarn"
                  @click="retrySingleJob(entry.batch.id, entry.job.id)"
                >
                  <icon-rotate :size="12" />
                  重试
                </button>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="h3PromptGenBar">
            <div class="h3PromptGenInfo">
              <span v-if="generatingH3Prompts" class="num">
                正在逐镜生成 H3 视频提示词：{{ h3PromptProgress.done }} / {{ h3PromptProgress.total }} 镜 · 已耗时 {{ formatDuration(h3PromptLiveMs) }}
              </span>
              <span v-else-if="h3PromptError" class="errorText">
                {{ h3PromptError }}<template v-if="lastPerShotH3PromptDurationMs !== null">（耗时 {{ formatDuration(lastPerShotH3PromptDurationMs) }}）</template>
              </span>
              <span v-else-if="lastPerShotH3PromptDurationMs !== null" class="mutedText num">
                上次逐镜生成 H3 提示词总耗时 {{ formatDuration(lastPerShotH3PromptDurationMs) }}。
              </span>
              <span v-else class="mutedText">
                为选中的每个分镜分别生成一条 {{ h3Params.seconds }} 秒的独立 H3 提示词并分别出片。
              </span>
            </div>
            <div class="h3PromptGenBtns">
              <button
                v-if="generatingH3Prompts"
                type="button"
                class="studioBtn btnSm btnDanger"
                @click="stopGenerateH3Prompts"
              >
                <icon-player-stop :size="12" />
                停止并保留已生成
              </button>
              <template v-else>
                <button
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  :disabled="!selectedSavedJobs.length"
                  @click="handleBatchGenerateH3Prompts(false)"
                >
                  <icon-wand :size="13" />
                  {{ missingH3PromptJobs.length > 0 && missingH3PromptJobs.length < selectedSavedJobs.length
                    ? `补全未生成提示词 (${missingH3PromptJobs.length} 镜)`
                    : `AI 逐镜生成 H3 提示词 (${selectedSavedJobs.length} 镜)` }}
                </button>
                <button
                  v-if="missingH3PromptJobs.length < selectedSavedJobs.length && selectedSavedJobs.length > 0"
                  type="button"
                  class="studioBtn btnSm"
                  @click="handleBatchGenerateH3Prompts(true)"
                >
                  全部重新生成
                </button>
              </template>
            </div>
          </div>

          <div v-if="generatingH3Prompts && h3PromptProgress.total > 0" class="progressTrack">
            <div
              class="progressFill"
              :style="{ width: `${Math.round((h3PromptProgress.done / h3PromptProgress.total) * 100)}%` }"
            />
          </div>

          <div v-if="allPerShotSavedVideos.length > 0 || stitchedVideos.length > 0 || autoStitchingBatch || latestStitchError" class="mergedVideoList">
            <div class="mergedVideoListHead stitchHeadRow">
              <div class="stitchHeadLeft">
                <strong>逐镜拼接成片 ({{ stitchedVideos.length }})</strong>
                <span class="mutedText num">
                  已出单镜视频 {{ allPerShotSavedVideos.length }} 条 · 当前勾选 {{ selectedPerShotSavedVideos.length }} 条
                </span>
                <span v-if="autoStitchingBatch" class="studioTag info">正在自动拼接中…</span>
              </div>
              <div class="stitchHeadOps">
                <button
                  v-if="concatting"
                  type="button"
                  class="studioBtn btnSm btnDanger"
                  @click="stopConcatVideos"
                >
                  <icon-player-stop :size="12" />
                  停止拼接 ({{ formatDuration(concatLiveMs) }})
                </button>
                <button
                  v-else
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  :disabled="concatTargets.length < 2 || Boolean(autoStitchingBatch)"
                  title="将已生成的逐镜视频按分镜顺序拼接为 1 条完整 MP4"
                  @click="handleManualConcat"
                >
                  <icon-movie :size="13" />
                  {{ selectedPerShotSavedVideos.length >= 2
                    ? `拼接已选镜头视频 (${selectedPerShotSavedVideos.length} 条)`
                    : `拼接全部已出视频 (${allPerShotSavedVideos.length} 条)` }}
                </button>
              </div>
            </div>

            <span v-if="concatError || latestStitchError" class="errorText stitchErrText">
              拼接失败：{{ concatError || latestStitchError }}
            </span>

            <div v-for="item in stitchedVideos" :key="item.id" class="mergedVideoRow">
              <div class="mergedVideoInfo">
                <span class="studioTag accent">拼接成片</span>
                <strong class="mono">{{ item.filename }}</strong>
                <span class="mutedText num">
                  {{ item.clipCount }} 镜拼接 · {{ item.width }}×{{ item.height }} · 拼接耗时 {{ formatDuration(item.durationMs) }}
                </span>
                <span class="mutedText num">{{ formatTime(item.createdAt) }}</span>
              </div>
              <div class="mergedVideoOps">
                <button
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  @click="playingVideo = { root: selectedBatch.workspaceRoot, job: toPlayableStitched(item) }"
                >
                  <icon-player-play :size="12" />
                  播放成片
                </button>
                <videoResult
                  variant="download"
                  :root="selectedBatch.workspaceRoot"
                  :job="toPlayableStitched(item)"
                />
              </div>
            </div>
          </div>
        </template>

        <div class="h3ConfigGrid">
          <div class="h3ConfigCol">
            <h3ModelStatus :key="bootstrap?.server" @ready="h3ModelsReady = $event" />

            <div class="gridTwo">
              <div class="fieldGroup">
                <span class="fieldLabel">视频尺寸（32px 对齐）</span>
                <select v-model="h3SizeVal" class="studioSelect" @change="h3SizeLocked = true">
                  <optgroup v-for="group in groupedH3Sizes" :key="group.label" :label="group.label">
                    <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                      {{ w }} × {{ h }}
                    </option>
                  </optgroup>
                </select>
              </div>

              <div v-if="videoGenMode === 'perShot'" class="fieldGroup">
                <span class="fieldLabel">审核策略</span>
                <select v-model="h3ApprovalPolicy" class="studioSelect">
                  <option value="first">首条审核后继续</option>
                  <option value="none">全自动连续执行</option>
                  <option value="every">逐条审核确认</option>
                </select>
              </div>
              <div v-else class="fieldGroup">
                <span class="fieldLabel">起始种子（留空随机）</span>
                <input v-model="h3SeedText" class="studioInput mono" placeholder="随机" />
                <span v-if="!h3SeedCheck.ok" class="errorText">{{ h3SeedCheck.message }}</span>
              </div>
            </div>

            <div v-if="videoGenMode === 'perShot'" class="fieldGroup">
              <span class="fieldLabel">起始种子（留空随机）</span>
              <input v-model="h3SeedText" class="studioInput mono" placeholder="随机" />
              <span v-if="!h3SeedCheck.ok" class="errorText">{{ h3SeedCheck.message }}</span>
            </div>

            <label v-if="videoGenMode === 'perShot'" class="autoConcatRow">
              <input v-model="autoConcatPerShot" type="checkbox" class="autoConcatCheckbox" />
              <span>全部镜头生成完成后自动按顺序拼接为 1 条完整视频</span>
            </label>

            <span class="mutedText mono saveHint">
              {{ videoGenMode === "merged"
                ? `合并视频将保存至：${batchOutputFolder(selectedBatch)}/分镜合集_{时间}.mp4`
                : autoConcatPerShot && selectedSavedJobs.length >= 2
                  ? `单镜保存至 ${batchOutputFolder(selectedBatch)}/01.mp4…，全部完成后自动拼接为 分镜拼接_{时间}.mp4`
                  : `视频将与分镜图保存在同一目录：${batchOutputFolder(selectedBatch)}/01.mp4…（重名自动编号）` }}
            </span>
          </div>

          <div class="h3ConfigCol">
            <paramsForm
              v-if="h3Schema"
              :schema="h3Schema"
              :values="h3Params"
              :defaultOpen="true"
              @change="onH3ParamsChange"
            />
          </div>
        </div>

        <div class="h3SubmitBar">
          <div class="h3SubmitSummary">
            <strong class="num">
              {{ videoGenMode === "merged"
                ? `1 条多镜头视频（上传 ${selectedSavedJobs.length} 张分镜图）· ${h3Width}×${h3Height} · ${h3Params.seconds} 秒 MP4`
                : `共 ${selectedSavedJobs.length} 条视频 · ${h3Width}×${h3Height} · ${h3Params.seconds} 秒 MP4` }}
            </strong>
            <span v-if="h3SubmitBlockReason" class="errorText">{{ h3SubmitBlockReason }}</span>
            <span v-else class="mutedText">Seed Hunter v3.6 · 24 fps</span>
          </div>
          <button
            type="button"
            class="studioBtn btnPrimary btnLg"
            :disabled="!canSubmitH3"
            @click="handleSubmitH3Videos"
          >
            <icon-sparkles v-if="submittingH3" :size="15" />
            <icon-video v-else :size="15" />
            {{ h3SubmitButtonText }}
          </button>
        </div>
      </div>
    </template>

    <div
      v-if="regenModal"
      class="modalBackdrop"
      role="dialog"
      aria-modal="true"
      aria-label="修改参数并重新生成"
      @click="regenModal = null"
    >
      <form class="modalBox regenModal" @click.stop @submit.prevent="submitRegenModal">
        <div class="modalHead">
          <div class="regenHeadTitle">
            <icon-edit :size="15" />
            <span v-if="regenModalSelectedJobs.length === 1">
              重新生成 · {{ regenModalSelectedJobs[0]!.name }}
            </span>
            <span v-else>
              批量修改重绘 · 已选 {{ regenModalSelectedJobs.length }} / {{ regenModalAvailableJobs.length }} 镜
            </span>
            <span v-if="regenModalSelectedJobs.length === 1" class="mutedText mono">
              {{ regenModalSelectedJobs[0]!.outputFile }}
            </span>
          </div>
          <button type="button" class="studioBtn btnSm btnIcon btnGhost" aria-label="关闭" @click="regenModal = null">
            <icon-x :size="16" />
          </button>
        </div>

        <div class="modalBody regenBody">
          <div v-if="regenModal.batch.mode === 'storyboard' && regenModalAvailableJobs.length > 1" class="regenScopeBox">
            <div class="regenScopeHead">
              <span class="scopeLabel">重绘分镜范围（已选 {{ regenModalSelectedJobs.length }} / {{ regenModalAvailableJobs.length }} 镜）</span>
              <div class="regenScopeOps">
                <button
                  type="button"
                  class="studioBtn btnSm"
                  :class="{ btnPrimary: isRegenModalAllSelected }"
                  @click="selectAllInRegenModal"
                >
                  <icon-check :size="12" />
                  全选
                </button>
                <button type="button" class="studioBtn btnSm btnGhost" @click="invertInRegenModal">
                  反选
                </button>
                <button
                  v-if="regenModal.originJobId && (regenModal.jobIds.length !== 1 || regenModal.jobIds[0] !== regenModal.originJobId)"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  @click="selectOnlyOriginInRegenModal"
                >
                  仅当前镜
                </button>
              </div>
            </div>
            <div class="regenShotChips">
              <button
                v-for="item in regenModalAvailableJobs"
                :key="item.id"
                type="button"
                class="studioChip"
                :class="{ active: regenModal.jobIds.includes(item.id) }"
                :title="`${item.outputFile} · ${item.width}×${item.height}`"
                @click="toggleJobInRegenModal(item.id)"
              >
                {{ item.name }}
                <span class="chipSize mono">{{ item.width }}×{{ item.height }}</span>
              </button>
            </div>
          </div>

          <div
            v-if="regenModalSelectedJobs.length === 1 && regenModal.batch.mode !== 'h3' && regenModalSelectedJobs[0]!.status === 'saved' && regenModalSelectedJobs[0]!.folder"
            class="regenCurrentRow"
          >
            <img
              :src="mediaFileUrl(regenModal.batch.workspaceRoot, regenModalSelectedJobs[0]!.folder, regenModalSelectedJobs[0]!.outputFile, String(regenModalSelectedJobs[0]!.finishedAt || ''))"
              :alt="regenModalSelectedJobs[0]!.outputFile"
              class="regenPreviewImg"
            />
            <div class="regenCurrentMeta">
              <strong class="mono">{{ regenModalSelectedJobs[0]!.folder }}/{{ regenModalSelectedJobs[0]!.outputFile }}</strong>
              <span class="mutedText num">{{ regenModalSelectedJobs[0]!.width }} × {{ regenModalSelectedJobs[0]!.height }}</span>
              <span v-if="regenModalSelectedJobs[0]!.seed !== null" class="mutedText mono">
                上次种子：{{ regenModalSelectedJobs[0]!.seed }}
              </span>
            </div>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>{{ regenModal.batch.mode === "h3" ? "输出视频尺寸（32px 对齐）" : "输出尺寸" }}</span>
              <span v-if="regenSizeDiffHint" class="studioTag info mono">{{ regenSizeDiffHint }}</span>
            </div>
            <select v-model="regenModal.sizeVal" class="studioSelect">
              <option v-if="regenExtraCurrentSizeOption" :value="regenExtraCurrentSizeOption">
                {{ regenExtraCurrentSizeOption.replace("x", " × ") }}（当前）
              </option>
              <optgroup v-for="group in regenGroupedSizes" :key="group.label" :label="group.label">
                <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                  {{ w }} × {{ h }}
                </option>
              </optgroup>
            </select>
          </div>

          <div v-if="regenModalSelectedJobs.length === 1" class="fieldGroup">
            <div class="fieldLabel">
              <span>{{ regenModal.batch.mode === "h3" ? "H3 视频提示词" : "分镜正向提示词" }}</span>
              <span class="mutedText num">{{ regenModal.prompt.length }} 字</span>
            </div>
            <textarea
              v-model="regenModal.prompt"
              class="studioTextarea"
              :class="{ mono: regenModal.batch.mode === 'h3' }"
              :rows="regenModal.batch.mode === 'h3' ? 9 : 5"
              placeholder="修改提示词内容…"
            />
          </div>
          <div v-else-if="regenModalSelectedJobs.length > 1" class="batchRegenHint">
            批量重绘将保留各分镜原有的正向提示词，统一应用上方输出尺寸与下方重绘参数。
          </div>

          <div v-if="regenModal.batch.mode !== 'h3'" class="collapsible">
            <button type="button" class="collapsibleHead" @click="regenModal.showNeg = !regenModal.showNeg">
              <span>{{ regenModalSelectedJobs.length > 1 ? "统一修改反向提示词（可选）" : "反向提示词" }}</span>
              <span class="mutedText">
                {{ regenModalSelectedJobs.length > 1 && !regenModal.applyNegative
                  ? "保持各镜原值"
                  : regenModal.negative.trim() ? `${regenModal.negative.length} 字` : "未填写" }}
              </span>
            </button>
            <div v-if="regenModal.showNeg" class="collapsibleBody">
              <label v-if="regenModalSelectedJobs.length > 1" class="regenCheckRow">
                <input v-model="regenModal.applyNegative" type="checkbox" class="regenCheckbox" />
                <span>使用下方反向提示词覆盖所选分镜</span>
              </label>
              <textarea
                v-model="regenModal.negative"
                class="studioTextarea"
                rows="3"
                :disabled="regenModalSelectedJobs.length > 1 && !regenModal.applyNegative"
                placeholder="填写需要避免的特征，可留空"
              />
            </div>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>{{ regenModalSelectedJobs.length > 1 ? "种子策略" : "随机种子（留空自动随机）" }}</span>
              <div v-if="regenModalSelectedJobs.length === 1" class="seedQuickBtns">
                <button type="button" class="studioBtn btnSm btnGhost" @click="rollModalSeed">
                  <icon-dice :size="12" />
                  随机一个种子
                </button>
                <button
                  v-if="regenModalSelectedJobs[0]!.seed !== null"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  @click="setSingleModalSeed(String(regenModalSelectedJobs[0]!.seed))"
                >
                  沿用上次
                </button>
                <button type="button" class="studioBtn btnSm btnGhost" @click="setSingleModalSeed('')">
                  留空随机
                </button>
              </div>
              <div v-else class="segmented" role="group" aria-label="批量重绘种子策略">
                <button
                  type="button"
                  :class="{ active: regenModal.seedMode === 'random' }"
                  @click="regenModal.seedMode = 'random'"
                >
                  全部随机
                </button>
                <button
                  type="button"
                  :class="{ active: regenModal.seedMode === 'keep' }"
                  @click="regenModal.seedMode = 'keep'"
                >
                  沿用各自原种子
                </button>
                <button
                  type="button"
                  :class="{ active: regenModal.seedMode === 'fixed' }"
                  @click="regenModal.seedMode = 'fixed'"
                >
                  起始种子顺延
                </button>
              </div>
            </div>
            <div v-if="regenModalSelectedJobs.length === 1 || regenModal.seedMode === 'fixed'" class="seedInputRow">
              <input
                v-model="regenModal.seedText"
                class="studioInput mono"
                :placeholder="regenModalSelectedJobs.length > 1 ? '输入起始种子，所选分镜顺延 +1' : '留空表示每次随机新种子'"
                @input="regenModal.seedMode = regenModal.seedText.trim() ? 'fixed' : 'random'"
              />
              <button
                v-if="regenModalSelectedJobs.length > 1"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="rollModalSeed"
              >
                <icon-dice :size="12" />
                随机
              </button>
            </div>
            <span v-if="!regenSeedCheck.ok" class="errorText">{{ regenSeedCheck.message }}</span>
          </div>

          <label v-if="regenModalHasSavedJob" class="regenCheckRow">
            <input v-model="regenModal.discardPrevious" type="checkbox" class="regenCheckbox" />
            <span>替换原文件（旧文件自动移入回收站；取消勾选则保留旧文件并自动编号）</span>
          </label>
        </div>

        <div class="modalFoot">
          <button type="button" class="studioBtn" :disabled="Boolean(regeneratingJobId)" @click="regenModal = null">
            取消
          </button>
          <button
            type="submit"
            class="studioBtn btnPrimary"
            :disabled="!canSubmitRegenModal"
          >
            <icon-rotate :size="14" />
            {{ regeneratingJobId
              ? "提交中…"
              : regenModalSelectedJobs.length > 1
                ? `批量重新生成 (${regenModalSelectedJobs.length} 镜)`
                : "重新生成" }}
          </button>
        </div>
      </form>
    </div>

    <div
      v-if="playingVideo"
      class="modalBackdrop"
      role="dialog"
      aria-modal="true"
      aria-label="H3 分镜视频预览"
      @click="playingVideo = null"
    >
      <div class="modalBox modalXl" @click.stop>
        <div class="modalHead">
          <div class="videoModalHeadLeft">
            <span class="mono videoModalTitle">{{ playingVideo.job.folder }}/{{ playingVideo.job.outputFile }}</span>
            <span v-if="playingVideo.job.durationMs !== null && playingVideo.job.durationMs !== undefined" class="studioTag num">
              耗时 {{ formatDuration(playingVideo.job.durationMs) }}
            </span>
          </div>
          <div class="videoModalActions">
            <videoResult variant="download" :root="playingVideo.root" :job="playingVideo.job" />
            <button
              type="button"
              class="studioBtn btnSm btnIcon btnGhost"
              title="关闭视频预览"
              aria-label="关闭视频预览"
              @click="playingVideo = null"
            >
              <icon-x :size="16" />
            </button>
          </div>
        </div>
        <div class="modalBody videoModalBody">
          <videoResult :root="playingVideo.root" :job="playingVideo.job" :autoPlay="true" />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconCheck,
  IconDice,
  IconEdit,
  IconEye,
  IconMovie,
  IconPlayerPlay,
  IconPlayerStop,
  IconRotate,
  IconSparkles,
  IconVideo,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { mediaBatchAssetUrl, mediaFileUrl, studioApi } from "../api";
import { formatDuration, formatTime } from "../naming";
import { resolveStylePreset, storyboardStylePresets } from "../stylePresets";
import type {
  ApprovalPolicy,
  BatchJob,
  BatchRecord,
  JobAiReviewResult,
  LightboxItem,
  StitchedVideoRecord,
  WorkflowSchema,
} from "../types";
import { useStudio } from "../useStudio";
import cachedImage from "./cachedImage.vue";
import h3ModelStatus from "./h3ModelStatus.vue";
import paramsForm from "./paramsForm.vue";
import promptInstructionBar from "./promptInstructionBar.vue";
import videoResult, { type VideoPlayable } from "./videoResult.vue";

const props = withDefaults(defineProps<{
  activeBatchId: string;
  scriptText: string;
  defaultStylePresetId?: string;
  defaultCustomStyle?: string;
}>(), {
  defaultStylePresetId: "none",
  defaultCustomStyle: "",
});

const emit = defineEmits<{
  "update:activeBatchId": [id: string];
}>();

const {
  bootstrap,
  currentRoot,
  batches,
  refreshBatches,
  enqueueBatch,
  controlBatch,
  openReview,
  reviewBatchId,
  openLightbox,
  pushToast,
  setTab,
} = useStudio();

function defaultH3Params(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return { seconds: 10, firstFrame: true, audio: true, steps: 6, fullReference: true, sparseAttention: true };
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  out.firstFrame = true;
  out.seconds = 10;
  return out;
}

const storyboardBatches = computed(() =>
  batches.value.filter(b => b.mode === "storyboard" && (!currentRoot.value || b.workspaceRoot === currentRoot.value)),
);

const selectedBatch = computed(() =>
  storyboardBatches.value.find(b => b.id === props.activeBatchId) ?? storyboardBatches.value[0] ?? null,
);

const savedJobs = computed(() =>
  (selectedBatch.value?.items ?? []).filter(j => j.status === "saved" && Boolean(j.folder)),
);

const selectableJobs = computed(() =>
  (selectedBatch.value?.items ?? []).filter(j => canRegenerateJob(j)),
);

const videoGenMode = ref<"merged" | "perShot">("merged");
const h3Schema = computed(() => bootstrap.value?.workflows.h3);
const h3ModelsReady = ref(false);
const h3Params = ref<Record<string, boolean | number>>(defaultH3Params(h3Schema.value));
const h3SecondsLocked = ref(false);
const h3SizeVal = ref("1056x608");
const h3SizeLocked = ref(false);
const h3SeedText = ref("");
const h3ApprovalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const autoConcatPerShot = ref(true);
const submittingH3 = ref(false);
const concatting = ref(false);
const concatStartedAt = ref<number | null>(null);
const concatError = ref("");
const concatAbort = shallowRef<AbortController>();

const videoStyleId = ref(props.defaultStylePresetId || "none");
const videoCustomStyle = ref(props.defaultCustomStyle || "");
const videoStyleLocked = ref(false);

const selectedJobIds = ref<Set<string>>(new Set());
const followAllSaved = ref(true);
const expandedPromptIds = ref<Set<string>>(new Set());
const expandedReviewIds = ref<Set<string>>(new Set());
const h3Prompts = reactive<Record<string, string>>({});
const h3PromptDurations = reactive<Record<string, number>>({});
const mergedH3PromptsByBatch = reactive<Record<string, string>>({});
const mergedH3PromptDurationsByBatch = reactive<Record<string, number>>({});
const h3SingleSysPrompt = ref("");
const h3MultiSysPrompt = ref("");
const generatingH3Prompts = ref(false);
const h3PromptStartedAt = ref<number | null>(null);
const lastPerShotH3PromptDurationMs = ref<number | null>(null);
const h3PromptError = ref("");
const h3PromptProgress = reactive({ done: 0, total: 0 });
const h3PromptAbort = shallowRef<AbortController>();
const nowTick = ref(Date.now());
const runningJobStarts = new Map<string, number>();
let liveTickTimer: number | null = null;
const playingVideo = ref<{ root: string; job: VideoPlayable } | null>(null);
const regeneratingJobId = ref<string | null>(null);
const regenModal = ref<{
  batch: BatchRecord;
  originJobId: string | null;
  jobIds: string[];
  promptJobId: string | null;
  prompt: string;
  negative: string;
  applyNegative: boolean;
  sizeVal: string;
  seedMode: "random" | "keep" | "fixed";
  seedText: string;
  discardPrevious: boolean;
  showNeg: boolean;
} | null>(null);

const mergedH3Prompt = computed({
  get: () => (selectedBatch.value ? (mergedH3PromptsByBatch[selectedBatch.value.id] ?? "") : ""),
  set: (val: string) => {
    if (selectedBatch.value) mergedH3PromptsByBatch[selectedBatch.value.id] = val;
  },
});

const mergedH3PromptDuration = computed(() =>
  selectedBatch.value ? (mergedH3PromptDurationsByBatch[selectedBatch.value.id] ?? null) : null,
);

const h3PromptLiveMs = computed(() =>
  h3PromptStartedAt.value !== null ? Math.max(0, nowTick.value - h3PromptStartedAt.value) : 0,
);

const concatLiveMs = computed(() =>
  concatStartedAt.value !== null ? Math.max(0, nowTick.value - concatStartedAt.value) : 0,
);

const storyboardTotalDurationMs = computed(() =>
  (selectedBatch.value?.items ?? []).reduce((sum, job) => sum + (job.durationMs ?? 0), 0),
);

function isJobRunning(job: BatchJob): boolean {
  return ["running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(job.status);
}

function jobDurationText(job: BatchJob): string {
  if (job.durationMs !== null) return formatDuration(job.durationMs);
  if (isJobRunning(job)) {
    const started = runningJobStarts.get(job.id);
    return formatDuration(started !== undefined ? Math.max(0, nowTick.value - started) : 0);
  }
  return "";
}

function syncLiveTimer() {
  const active = runningJobStarts.size > 0 || generatingH3Prompts.value || concatting.value;
  if (active && liveTickTimer === null) {
    nowTick.value = Date.now();
    liveTickTimer = window.setInterval(() => {
      nowTick.value = Date.now();
    }, 200);
  } else if (!active && liveTickTimer !== null) {
    window.clearInterval(liveTickTimer);
    liveTickTimer = null;
  }
}

const resolvedVideoStyle = computed(() => resolveStylePreset(videoStyleId.value, videoCustomStyle.value));
const currentVideoStyleDesc = computed(() => {
  const found = storyboardStylePresets.find(p => p.id === videoStyleId.value);
  return found?.shortDesc ?? "";
});

watch(reviewBatchId, id => {
  if (id) playingVideo.value = null;
});

function onKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (regenModal.value) regenModal.value = null;
    else if (playingVideo.value) playingVideo.value = null;
  }
}

onMounted(() => window.addEventListener("keydown", onKeyDown));
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeyDown);
  h3PromptAbort.value?.abort();
  concatAbort.value?.abort();
  if (liveTickTimer !== null) {
    window.clearInterval(liveTickTimer);
    liveTickTimer = null;
  }
});

watch(h3Schema, s => {
  if (s && !Object.keys(h3Params.value).length) h3Params.value = defaultH3Params(s);
}, { immediate: true });

function syncDefaultVideoStyle(batch: BatchRecord | null) {
  const batchStyle = batch?.config.stylePreset;
  if (batchStyle?.id) {
    videoStyleId.value = storyboardStylePresets.some(p => p.id === batchStyle.id) ? batchStyle.id : "custom";
    videoCustomStyle.value = videoStyleId.value === "custom" ? (batchStyle.prompt || "") : "";
  } else {
    videoStyleId.value = props.defaultStylePresetId || "none";
    videoCustomStyle.value = props.defaultCustomStyle || "";
  }
}

watch(
  [() => props.defaultStylePresetId, () => props.defaultCustomStyle],
  () => {
    if (!videoStyleLocked.value && !selectedBatch.value?.config.stylePreset) {
      videoStyleId.value = props.defaultStylePresetId || "none";
      videoCustomStyle.value = props.defaultCustomStyle || "";
    }
  },
);

function pickMatchingH3Size(targetWidth: number, targetHeight: number): string {
  const sizes = h3Schema.value?.sizes ?? [[1056, 608]];
  const targetRatio = targetWidth / Math.max(1, targetHeight);
  const preferredPixels = 640_000;
  let best = sizes[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const [w, h] of sizes) {
    const ratioDiff = Math.abs(Math.log((w / h) / targetRatio));
    const pixelDiff = Math.abs(Math.log((w * h) / preferredPixels));
    const score = ratioDiff * 10 + pixelDiff;
    if (score < bestScore) {
      bestScore = score;
      best = [w, h];
    }
  }
  return `${best[0]}x${best[1]}`;
}

function suggestDuration(mode: "merged" | "perShot", shotCount: number): number {
  if (mode === "perShot") return 5;
  const clamped = Math.min(9, Math.max(1, shotCount));
  if (clamped === 1) return 5;
  if (clamped === 2) return 7;
  return Math.min(20, clamped * 3);
}

let lastSelectedBatchId = "";
watch(
  [selectedBatch, selectableJobs],
  ([batch, selectable]) => {
    if (!batch) {
      selectedJobIds.value = new Set();
      lastSelectedBatchId = "";
      return;
    }
    const validIds = new Set(selectable.map(j => j.id));
    if (batch.id !== lastSelectedBatchId) {
      lastSelectedBatchId = batch.id;
      followAllSaved.value = true;
      selectedJobIds.value = new Set(selectable.map(j => j.id));
      h3SizeLocked.value = false;
      h3SecondsLocked.value = false;
      videoStyleLocked.value = false;
      syncDefaultVideoStyle(batch);
      const sample = batch.items[0];
      if (sample) h3SizeVal.value = pickMatchingH3Size(sample.width, sample.height);
      if (savedJobs.value.length) {
        h3Params.value = { ...h3Params.value, seconds: suggestDuration(videoGenMode.value, savedJobs.value.length) };
      }
      return;
    }
    if (followAllSaved.value) {
      selectedJobIds.value = new Set(selectable.map(j => j.id));
    } else {
      const next = new Set<string>();
      for (const id of selectedJobIds.value) {
        if (validIds.has(id)) next.add(id);
      }
      selectedJobIds.value = next;
    }
    if (!h3SizeLocked.value && batch.items[0]) {
      h3SizeVal.value = pickMatchingH3Size(batch.items[0].width, batch.items[0].height);
    }
  },
  { immediate: true },
);

watch(
  () => [selectedBatch.value?.items[0]?.width, selectedBatch.value?.items[0]?.height] as const,
  ([w, h]) => {
    if (!h3SizeLocked.value && w && h) {
      h3SizeVal.value = pickMatchingH3Size(w, h);
    }
  },
);

const selectedSavedJobs = computed(() => savedJobs.value.filter(j => selectedJobIds.value.has(j.id)));
const selectedSelectableJobs = computed(() => selectableJobs.value.filter(j => selectedJobIds.value.has(j.id)));
const isAllSelectableSelected = computed(
  () => selectableJobs.value.length > 0 && selectedSelectableJobs.value.length === selectableJobs.value.length,
);

watch([videoGenMode, () => selectedSavedJobs.value.length], ([mode, count]) => {
  if (!h3SecondsLocked.value && count > 0) {
    h3Params.value = { ...h3Params.value, seconds: suggestDuration(mode, count) };
  }
});

const h3BatchesForCurrent = computed(() => {
  const batch = selectedBatch.value;
  if (!batch) return [];
  const folder = batchOutputFolder(batch);
  return batches.value.filter(b =>
    b.mode === "h3"
    && b.workspaceRoot === batch.workspaceRoot
    && (b.config.sourceStoryboardBatchId === batch.id
      || (folder && b.items.some(j => j.folder === folder))),
  );
});

watch(
  [selectedBatch, h3BatchesForCurrent, generatingH3Prompts],
  ([batch, h3List]) => {
    const activeIds = new Set<string>();
    const allJobs = [
      ...(batch?.items ?? []),
      ...h3List.flatMap(b => b.items),
    ];
    const now = Date.now();
    for (const job of allJobs) {
      if (isJobRunning(job)) {
        activeIds.add(job.id);
        if (!runningJobStarts.has(job.id)) runningJobStarts.set(job.id, now);
      }
    }
    for (const id of [...runningJobStarts.keys()]) {
      if (!activeIds.has(id)) runningJobStarts.delete(id);
    }
    syncLiveTimer();
  },
  { immediate: true, deep: true },
);

const mergedH3Videos = computed(() => {
  const out: { batch: BatchRecord; job: BatchJob }[] = [];
  for (const h3Batch of h3BatchesForCurrent.value) {
    for (const job of h3Batch.items) {
      if (h3Batch.config.mergedStoryboardVideo || (job.references && job.references.length > 1)) {
        out.push({ batch: h3Batch, job });
      }
    }
  }
  return out.sort((a, b) => b.job.createdAt - a.job.createdAt);
});

const reviewH3Batch = computed(() =>
  h3BatchesForCurrent.value.find(b => b.state === "awaiting_review" || b.state === "first_failed") ?? null,
);

const videoLookup = computed(() => {
  const map = new Map<string, { batch: BatchRecord; job: BatchJob }>();
  const ordered = [...h3BatchesForCurrent.value].sort((a, b) => a.createdAt - b.createdAt);
  for (const h3Batch of ordered) {
    if (h3Batch.config.mergedStoryboardVideo) continue;
    for (const job of h3Batch.items) {
      if (!job.folder || !job.referenceFile || (job.references && job.references.length > 1)) continue;
      const key = `${job.folder}/${job.referenceFile}`.toLowerCase();
      map.set(key, { batch: h3Batch, job });
    }
  }
  return map;
});

function latestVideoForJob(shotJob: BatchJob): { batch: BatchRecord; job: BatchJob } | null {
  if (!shotJob.folder) return null;
  return videoLookup.value.get(`${shotJob.folder}/${shotJob.outputFile}`.toLowerCase()) ?? null;
}

function pictureIndexForJob(jobId: string): number {
  const idx = selectedSavedJobs.value.findIndex(j => j.id === jobId);
  return idx >= 0 && idx < 9 ? idx + 1 : 0;
}

const savedVideoCount = computed(() => {
  const singleSaved = (selectedBatch.value?.items ?? []).filter(j => latestVideoForJob(j)?.job.status === "saved").length;
  const mergedSaved = mergedH3Videos.value.filter(entry => entry.job.status === "saved").length;
  return singleSaved + mergedSaved;
});

const allPerShotSavedVideos = computed(() => {
  const out: { shotJob: BatchJob; videoJob: BatchJob }[] = [];
  for (const job of selectedBatch.value?.items ?? []) {
    const v = latestVideoForJob(job)?.job;
    if (v && v.status === "saved" && v.folder) out.push({ shotJob: job, videoJob: v });
  }
  return out;
});

const selectedPerShotSavedVideos = computed(() =>
  allPerShotSavedVideos.value.filter(entry => selectedJobIds.value.has(entry.shotJob.id)),
);

const concatTargets = computed(() =>
  selectedPerShotSavedVideos.value.length >= 2 ? selectedPerShotSavedVideos.value : allPerShotSavedVideos.value,
);

const stitchedVideos = computed<StitchedVideoRecord[]>(() => {
  const map = new Map<string, StitchedVideoRecord>();
  const collect = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (raw && typeof raw === "object" && typeof (raw as StitchedVideoRecord).id === "string") {
        const rec = raw as StitchedVideoRecord;
        map.set(rec.id, rec);
      }
    }
  };
  collect(selectedBatch.value?.config.stitchedVideos);
  for (const h3Batch of h3BatchesForCurrent.value) {
    collect(h3Batch.config.stitchedVideos);
  }
  return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
});

const autoStitchingBatch = computed(() =>
  h3BatchesForCurrent.value.find(b => b.config.stitchStatus === "running") ?? null,
);

const latestStitchError = computed(() => {
  const ordered = [...h3BatchesForCurrent.value].sort((a, b) => b.createdAt - a.createdAt);
  const failed = ordered.find(b => b.config.stitchStatus === "failed" && b.config.stitchError);
  return failed?.config.stitchError ?? "";
});

function toPlayableStitched(item: StitchedVideoRecord): VideoPlayable {
  return {
    folder: item.folder,
    outputFile: item.filename,
    createdAt: item.createdAt,
    finishedAt: item.createdAt,
    durationMs: item.durationMs,
  };
}

const missingH3PromptJobs = computed(() => selectedSavedJobs.value.filter(j => !h3Prompts[j.id]?.trim()));

const groupedImageSizes = computed(() => {
  const all = bootstrap.value?.sizes ?? [[1280, 720], [1024, 1024]];
  return [
    { label: "横图（推荐分镜）", items: all.filter(([w, h]) => w > h) },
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

const regenModalAvailableJobs = computed(() => {
  const modal = regenModal.value;
  if (!modal) return [];
  const latestBatch = batches.value.find(b => b.id === modal.batch.id) ?? modal.batch;
  return latestBatch.items.filter(j => canRegenerateJob(j));
});

const regenModalSelectedJobs = computed(() => {
  const modal = regenModal.value;
  if (!modal) return [];
  const idSet = new Set(modal.jobIds);
  return regenModalAvailableJobs.value.filter(j => idSet.has(j.id));
});

const isRegenModalAllSelected = computed(
  () => regenModalAvailableJobs.value.length > 0
    && regenModalSelectedJobs.value.length === regenModalAvailableJobs.value.length,
);

const regenModalHasSavedJob = computed(() => regenModalSelectedJobs.value.some(j => j.status === "saved"));

const regenGroupedSizes = computed(() =>
  regenModal.value?.batch.mode === "h3" ? groupedH3Sizes.value : groupedImageSizes.value,
);

const regenExtraCurrentSizeOption = computed(() => {
  const val = regenModal.value?.sizeVal;
  if (!val) return "";
  const exists = regenGroupedSizes.value.some(g => g.items.some(([w, h]) => `${w}x${h}` === val));
  return exists ? "" : val;
});

const regenSizeDiffHint = computed(() => {
  const modal = regenModal.value;
  const targets = regenModalSelectedJobs.value;
  if (!modal || !targets.length) return "";
  const [nw, nh] = modal.sizeVal.split("x").map(Number);
  if (!nw || !nh) return "";
  const changed = targets.filter(j => j.width !== nw || j.height !== nh);
  if (!changed.length) return "";
  if (targets.length === 1) return `原 ${targets[0]!.width}×${targets[0]!.height} → ${nw}×${nh}`;
  return `将调整 ${changed.length} 镜尺寸为 ${nw}×${nh}`;
});

const regenSeedCheck = computed(() => {
  const modal = regenModal.value;
  if (!modal) return { ok: true as const, value: null as number | null };
  const isMulti = regenModalSelectedJobs.value.length > 1;
  if (isMulti && modal.seedMode !== "fixed") return { ok: true as const, value: null as number | null };
  const text = modal.seedText.trim();
  if (!text) {
    if (isMulti && modal.seedMode === "fixed") return { ok: false as const, message: "请输入起始种子，或切换为全部随机", value: null };
    return { ok: true as const, value: null as number | null };
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const canSubmitRegenModal = computed(() => {
  const modal = regenModal.value;
  if (!modal || Boolean(regeneratingJobId.value) || !regenSeedCheck.value.ok) return false;
  const targets = regenModalSelectedJobs.value;
  if (!targets.length) return false;
  const [w, h] = modal.sizeVal.split("x").map(Number);
  if (!w || !h) return false;
  if (targets.length === 1 && !modal.prompt.trim()) return false;
  return true;
});

const h3Width = computed(() => Number(h3SizeVal.value.split("x")[0]) || 1056);
const h3Height = computed(() => Number(h3SizeVal.value.split("x")[1]) || 608);

const h3SeedCheck = computed(() => {
  if (!h3SeedText.value.trim()) return { ok: true as const, value: null as number | null };
  const n = Number(h3SeedText.value.trim());
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const h3SubmitBlockReason = computed(() => {
  if (!selectedSavedJobs.value.length) return "请先在上方勾选至少 1 张已生成的分镜图";
  if (!h3ModelsReady.value) return "ComfyUI 尚未就绪或缺少 H3 模型";
  if (videoGenMode.value === "merged") {
    if (selectedSavedJobs.value.length > 9) {
      return `H3 单条视频最多支持 9 张参考分镜图（当前已选 ${selectedSavedJobs.value.length} 张），请减少勾选或改用逐镜生成`;
    }
    if (!mergedH3Prompt.value.trim()) {
      return "请先点击「AI 生成多镜 H3 提示词」或在上方输入合并多镜提示词";
    }
    return "";
  }
  if (missingH3PromptJobs.value.length > 0) {
    return `还有 ${missingH3PromptJobs.value.length} 镜未填写 H3 视频提示词，请先点击「AI 逐镜生成 H3 提示词」`;
  }
  return "";
});

const canSubmitH3 = computed(() =>
  !submittingH3.value
  && !generatingH3Prompts.value
  && h3ModelsReady.value
  && selectedSavedJobs.value.length > 0
  && !h3SubmitBlockReason.value
  && h3SeedCheck.value.ok,
);

const h3SubmitButtonText = computed(() => {
  if (submittingH3.value) return "正在加入队列…";
  const count = selectedSavedJobs.value.length;
  if (videoGenMode.value === "merged") {
    return `上传 ${count} 张分镜图并用 H3 生成合并视频`;
  }
  const suffix = autoConcatPerShot.value && count >= 2 ? "并拼接" : "";
  if (count > 1 && h3ApprovalPolicy.value === "first") return `逐镜生成${suffix}（首条审核 · 共 ${count} 条）`;
  return `使用 H3 逐镜生成${suffix}（${count} 条）`;
});

function onSelectVideoStyle(id: string) {
  videoStyleId.value = id;
  videoStyleLocked.value = true;
}

function onH3ParamsChange(next: Record<string, boolean | number>) {
  if (next.seconds !== h3Params.value.seconds) h3SecondsLocked.value = true;
  h3Params.value = next;
}

function toggleJobSelected(jobId: string) {
  const next = new Set(selectedJobIds.value);
  if (next.has(jobId)) next.delete(jobId);
  else next.add(jobId);
  selectedJobIds.value = next;
  followAllSaved.value = selectableJobs.value.length > 0 && next.size === selectableJobs.value.length;
}

function selectAllSaved() {
  followAllSaved.value = savedJobs.value.length === selectableJobs.value.length;
  selectedJobIds.value = new Set(savedJobs.value.map(j => j.id));
}

function selectAllSelectable() {
  followAllSaved.value = true;
  selectedJobIds.value = new Set(selectableJobs.value.map(j => j.id));
}

function selectFirstNineSaved() {
  followAllSaved.value = false;
  selectedJobIds.value = new Set(savedJobs.value.slice(0, 9).map(j => j.id));
}

function clearSavedSelection() {
  followAllSaved.value = false;
  selectedJobIds.value = new Set();
}

function toggleSelectAllJobs() {
  if (isAllSelectableSelected.value) clearSavedSelection();
  else selectAllSelectable();
}

function invertJobSelection() {
  const next = new Set<string>();
  for (const job of selectableJobs.value) {
    if (!selectedJobIds.value.has(job.id)) next.add(job.id);
  }
  selectedJobIds.value = next;
  followAllSaved.value = selectableJobs.value.length > 0 && next.size === selectableJobs.value.length;
}

function canRegenerateJob(job: BatchJob): boolean {
  return ["saved", "failed", "cancelled"].includes(job.status);
}

function syncRegenSinglePrompt() {
  const modal = regenModal.value;
  if (!modal || modal.jobIds.length !== 1) return;
  const onlyId = modal.jobIds[0]!;
  if (modal.promptJobId === onlyId) return;
  const found = regenModalAvailableJobs.value.find(j => j.id === onlyId);
  if (found) {
    modal.prompt = found.prompt;
    modal.negative = found.negative || "";
    modal.promptJobId = found.id;
  }
}

function openRegenModal(batch: BatchRecord, job: BatchJob) {
  regenModal.value = {
    batch,
    originJobId: job.id,
    jobIds: [job.id],
    promptJobId: job.id,
    prompt: job.prompt,
    negative: job.negative || "",
    applyNegative: true,
    sizeVal: `${job.width}x${job.height}`,
    seedMode: "random",
    seedText: "",
    discardPrevious: batch.mode !== "h3",
    showNeg: false,
  };
}

function openBatchRegenModal(batch: BatchRecord) {
  const targets = selectedSelectableJobs.value;
  if (!targets.length) return;
  if (targets.length === 1) {
    openRegenModal(batch, targets[0]!);
    return;
  }
  const first = targets[0]!;
  regenModal.value = {
    batch,
    originJobId: null,
    jobIds: targets.map(j => j.id),
    promptJobId: null,
    prompt: first.prompt,
    negative: first.negative || "",
    applyNegative: false,
    sizeVal: `${first.width}x${first.height}`,
    seedMode: "random",
    seedText: "",
    discardPrevious: batch.mode !== "h3",
    showNeg: false,
  };
}

function toggleJobInRegenModal(jobId: string) {
  const modal = regenModal.value;
  if (!modal) return;
  if (modal.jobIds.includes(jobId)) {
    modal.jobIds = modal.jobIds.filter(id => id !== jobId);
  } else {
    modal.jobIds = [...modal.jobIds, jobId];
  }
  syncRegenSinglePrompt();
}

function selectAllInRegenModal() {
  const modal = regenModal.value;
  if (!modal) return;
  modal.jobIds = regenModalAvailableJobs.value.map(j => j.id);
  syncRegenSinglePrompt();
}

function invertInRegenModal() {
  const modal = regenModal.value;
  if (!modal) return;
  const current = new Set(modal.jobIds);
  modal.jobIds = regenModalAvailableJobs.value.filter(j => !current.has(j.id)).map(j => j.id);
  syncRegenSinglePrompt();
}

function selectOnlyOriginInRegenModal() {
  const modal = regenModal.value;
  if (!modal?.originJobId) return;
  modal.jobIds = [modal.originJobId];
  syncRegenSinglePrompt();
}

function setSingleModalSeed(val: string) {
  if (!regenModal.value) return;
  regenModal.value.seedText = val;
  regenModal.value.seedMode = val.trim() ? "fixed" : "random";
}

function rollModalSeed() {
  if (!regenModal.value) return;
  const randomSeed = Math.floor(Math.random() * 1_000_000_000_000);
  regenModal.value.seedText = String(randomSeed);
  regenModal.value.seedMode = "fixed";
}

async function quickRerollShot(batch: BatchRecord, job: BatchJob) {
  regeneratingJobId.value = job.id;
  try {
    await controlBatch(batch.id, "regenerate-job", {
      jobId: job.id,
      discardPrevious: job.status === "saved",
      patch: { prompt: job.prompt, negative: job.negative, seed: null },
    });
    pushToast({ kind: "info", text: `已换随机种子重新生成 ${job.name}` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    regeneratingJobId.value = null;
  }
}

async function submitRegenModal() {
  const modal = regenModal.value;
  const targets = regenModalSelectedJobs.value;
  if (!modal || !targets.length || !canSubmitRegenModal.value) return;
  const [nextWidth, nextHeight] = modal.sizeVal.split("x").map(Number);
  const isSingle = targets.length === 1;
  const keepSeeds = !isSingle && modal.seedMode === "keep";

  const patch: Record<string, unknown> = {
    width: nextWidth,
    height: nextHeight,
  };
  if (isSingle) {
    patch.prompt = modal.prompt.trim();
    if (modal.batch.mode !== "h3") patch.negative = modal.negative;
    patch.seed = regenSeedCheck.value.value;
  } else {
    if (modal.batch.mode !== "h3" && modal.applyNegative) patch.negative = modal.negative;
    if (!keepSeeds) patch.seed = modal.seedMode === "fixed" ? regenSeedCheck.value.value : null;
  }

  regeneratingJobId.value = targets[0]!.id;
  try {
    await controlBatch(modal.batch.id, "regenerate-job", {
      ...(isSingle ? { jobId: targets[0]!.id } : { jobIds: targets.map(j => j.id) }),
      discardPrevious: modal.discardPrevious,
      keepSeeds,
      patch,
    });
    regenModal.value = null;
    pushToast({
      kind: "success",
      text: isSingle
        ? `已重新提交 ${targets[0]!.name}（${nextWidth}×${nextHeight}）到执行队列`
        : `已批量重新提交 ${targets.length} 个分镜（${nextWidth}×${nextHeight}）到执行队列`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    regeneratingJobId.value = null;
  }
}

function toggleShotPromptExpanded(jobId: string) {
  const next = new Set(expandedPromptIds.value);
  if (next.has(jobId)) next.delete(jobId);
  else next.add(jobId);
  expandedPromptIds.value = next;
}

function toggleReviewExpanded(jobId: string) {
  const next = new Set(expandedReviewIds.value);
  if (next.has(jobId)) next.delete(jobId);
  else next.add(jobId);
  expandedReviewIds.value = next;
}

function aiReviewLiveText(job: BatchJob): string {
  const review = job.aiReview;
  if (!review) return "";
  if (job.status === "reviewing") {
    return `AI 正在检查第 ${review.attempts} 轮出图是否符合预期…`;
  }
  if (review.status === "retrying") {
    const detail = review.summary || review.reason;
    return `第 ${review.retries}/${review.maxRetries} 次调词重绘${detail ? `：${detail}` : ""}`;
  }
  return "";
}

function aiReviewBadgeText(review: JobAiReviewResult): string {
  if (review.status === "passed") {
    return review.retries > 0 ? `AI 重绘 ${review.retries} 次通过` : "AI 质检通过";
  }
  if (review.status === "exhausted") {
    return `AI 重绘 ${review.retries} 次未达标`;
  }
  if (review.status === "error") {
    return "AI 质检异常";
  }
  if (review.status === "retrying") {
    return `AI 重绘中断 (${review.retries}/${review.maxRetries})`;
  }
  return "AI 质检中";
}

function aiReviewTagClass(review: JobAiReviewResult): string {
  if (review.status === "passed") return "accent";
  if (review.status === "reviewing") return "info";
  return "warn";
}

function setH3Prompt(jobId: string, val: string) {
  h3Prompts[jobId] = val;
}

function formatSecTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function buildMergedH3PromptRequest(targets: BatchJob[]): string {
  const totalSeconds = Number(h3Params.value.seconds) || 10;
  const style = resolvedVideoStyle.value;
  const slice = totalSeconds / targets.length;
  const lines: string[] = [
    `目标视频总时长：${totalSeconds} 秒（24 fps），共 ${targets.length} 个连续分镜。`,
    `参考图与镜头一一对应：将依次上传 ${targets.length} 张分镜图作为 <Picture 1> 至 <Picture ${targets.length}>。`,
    `首帧设置：${h3Params.value.firstFrame ? "固定 <Picture 1> 为第 0 帧首帧，[Shot 1] 必须从 <Picture 1> 的定格画面自然启动延伸，勿开场硬切" : "全部参考图作为角色、构图与场景参考"}。`,
    `音轨设置：${h3Params.value.audio
      ? "开启音轨，请编写随镜头切换自然过渡的环境音效与动作音效；支持按剧情和人物情绪加入简短自然对白，统一用 (S1)：<d>[Chinese] 台词内容</d>（语气、音色、收尾动作写在标签外，每镜最多一句、不超过约 5 字/秒并嘴唇闭合；无对白镜头注明“无台词，嘴唇全程闭合”）"
      : "静音模式，不要添加 <d></d> 对白（各镜须写“无台词，嘴唇全程闭合”），overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
  ];
  if (style.videoPrompt) {
    lines.push(`【视频拍摄与画面风格预设：${style.label}】\n请严格贯彻以下风格与声场基调：${style.videoPrompt}`);
  }
  if (props.scriptText.trim()) {
    lines.push(`整体剧情脚本文本：\n${props.scriptText.trim().slice(0, 2200)}`);
  }
  const shotDescriptions = targets.map((job, idx) => {
    const start = formatSecTimestamp(idx * slice);
    const end = formatSecTimestamp(idx === targets.length - 1 ? totalSeconds : (idx + 1) * slice);
    return `[Shot ${idx + 1}]（建议时间范围 ${start} - ${end}，对应参考图 <Picture ${idx + 1}>，文件名 ${job.outputFile}）：\n${job.prompt}`;
  });
  lines.push(`分镜列表（请按顺序全部编排进 detailed_description 的时间轴中）：\n\n${shotDescriptions.join("\n\n")}`);
  lines.push(`请输出 1 条完整的多镜头 H3 结构化提示词，总时长严格覆盖 00:00.000 至 ${formatSecTimestamp(totalSeconds)}。`);
  return lines.join("\n\n");
}

function buildSingleH3PromptRequest(batch: BatchRecord, job: BatchJob): string {
  const idx = batch.items.findIndex(item => item.id === job.id);
  const prev = idx > 0 ? batch.items[idx - 1] : null;
  const next = idx >= 0 && idx < batch.items.length - 1 ? batch.items[idx + 1] : null;
  const seconds = Number(h3Params.value.seconds) || 5;
  const style = resolvedVideoStyle.value;
  const lines: string[] = [
    `目标视频时长：${seconds} 秒（24 fps）。`,
    `参考图模式：${h3Params.value.firstFrame ? "固定分镜图为首帧（第 0 帧即当前分镜构图与姿态，动作和运镜需从定格画面自然启动延伸，勿开场硬切）" : "分镜图作为 <Picture 1> 人物与风格参考，可自由设计连贯运镜"}。`,
    `音轨设置：${h3Params.value.audio
      ? "开启音轨，请给出贴合画面的环境音效与动作音效；支持按剧情与人物情绪加入简短自然对白，统一用 (S1)：<d>[Chinese] 台词内容</d>（语气、音色、收尾动作写在标签外，本镜最多一句、不超过约 5 字/秒并嘴唇闭合；无对白则注明“无台词，嘴唇全程闭合”）"
      : "静音模式，不要添加 <d></d> 对白（须写“无台词，嘴唇全程闭合”），overall_soundscape 和 non_diegetic_music 写 N/A"}。`,
  ];
  if (style.videoPrompt) {
    lines.push(`【视频拍摄与画面风格预设：${style.label}】\n请严格贯彻以下风格与声场基调：${style.videoPrompt}`);
  }
  if (props.scriptText.trim()) {
    lines.push(`整体剧情脚本参考：\n${props.scriptText.trim().slice(0, 1800)}`);
  }
  lines.push(`当前镜头（第 ${idx + 1} / ${batch.items.length} 镜 · ${job.name}）分镜画面描述：\n${job.prompt}`);
  if (prev) lines.push(`上一镜摘要（仅供情绪与动作衔接，不要在本镜重拍上一镜）：${prev.prompt.slice(0, 180)}`);
  if (next) lines.push(`下一镜摘要（仅供镜头收尾自然过渡）：${next.prompt.slice(0, 180)}`);
  lines.push("请为当前镜头生成 1 条完整符合 H3 6 段规范的视频提示词。");
  return lines.join("\n\n");
}

async function handleGenerateMergedH3Prompt() {
  const batch = selectedBatch.value;
  const targets = selectedSavedJobs.value;
  if (!batch || !targets.length || targets.length > 9 || generatingH3Prompts.value) return;
  if (mergedH3Prompt.value.trim()) {
    const ok = await ElMessageBox.confirm("重新生成会覆盖当前的合并多镜 H3 视频提示词，确定继续？", "确认覆盖", {
      confirmButtonText: "继续生成",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
    if (!ok) return;
  }
  const controller = new AbortController();
  h3PromptAbort.value = controller;
  generatingH3Prompts.value = true;
  h3PromptError.value = "";
  const startedAt = Date.now();
  h3PromptStartedAt.value = startedAt;
  syncLiveTimer();
  try {
    const reqText = buildMergedH3PromptRequest(targets);
    const { prompts } = await studioApi.generatePrompts(
      reqText,
      1,
      h3MultiSysPrompt.value.trim() || bootstrap.value?.defaultH3MultiShotSystemPrompt,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    const text = prompts[0]?.trim();
    if (!text) throw new Error("生成的 H3 多镜提示词为空，请重试");
    const elapsed = Math.max(0, Date.now() - startedAt);
    mergedH3Prompt.value = text;
    mergedH3PromptDurationsByBatch[batch.id] = elapsed;
    pushToast({ kind: "success", text: `已生成 ${targets.length} 镜合集 H3 视频提示词（耗时 ${formatDuration(elapsed)}）` });
  } catch (error) {
    mergedH3PromptDurationsByBatch[batch.id] = Math.max(0, Date.now() - startedAt);
    if (!controller.signal.aborted) {
      h3PromptError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (h3PromptAbort.value === controller) h3PromptAbort.value = undefined;
    generatingH3Prompts.value = false;
    h3PromptStartedAt.value = null;
    syncLiveTimer();
  }
}

async function generateH3PromptForJobs(targets: BatchJob[], overwrite: boolean) {
  const batch = selectedBatch.value;
  if (!batch || generatingH3Prompts.value) return;
  const queue = overwrite ? targets : targets.filter(j => !h3Prompts[j.id]?.trim());
  if (!queue.length) return;

  const controller = new AbortController();
  h3PromptAbort.value = controller;
  generatingH3Prompts.value = true;
  h3PromptError.value = "";
  h3PromptProgress.done = 0;
  h3PromptProgress.total = queue.length;
  const batchStartedAt = Date.now();
  h3PromptStartedAt.value = batchStartedAt;
  syncLiveTimer();

  let succeeded = 0;
  try {
    for (const job of queue) {
      if (controller.signal.aborted) break;
      const shotStartedAt = Date.now();
      const reqText = buildSingleH3PromptRequest(batch, job);
      const { prompts } = await studioApi.generatePrompts(
        reqText,
        1,
        h3SingleSysPrompt.value.trim() || bootstrap.value?.defaultH3SystemPrompt,
        controller.signal,
      );
      if (controller.signal.aborted) break;
      const text = prompts[0]?.trim();
      if (!text) throw new Error(`${job.name} 生成的 H3 视频提示词为空`);
      h3Prompts[job.id] = text;
      h3PromptDurations[job.id] = Math.max(0, Date.now() - shotStartedAt);
      expandedPromptIds.value = new Set([...expandedPromptIds.value, job.id]);
      succeeded++;
      h3PromptProgress.done = succeeded;
    }
    const totalElapsed = Math.max(0, Date.now() - batchStartedAt);
    lastPerShotH3PromptDurationMs.value = totalElapsed;
    if (!controller.signal.aborted && succeeded > 0) {
      pushToast({ kind: "success", text: `已生成 ${succeeded} 条 H3 视频提示词（耗时 ${formatDuration(totalElapsed)}）` });
    }
  } catch (error) {
    lastPerShotH3PromptDurationMs.value = Math.max(0, Date.now() - batchStartedAt);
    if (!controller.signal.aborted) {
      h3PromptError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (h3PromptAbort.value === controller) h3PromptAbort.value = undefined;
    generatingH3Prompts.value = false;
    h3PromptStartedAt.value = null;
    syncLiveTimer();
  }
}

async function handleBatchGenerateH3Prompts(overwrite: boolean) {
  const targets = selectedSavedJobs.value;
  if (!targets.length) return;
  if (overwrite && targets.some(j => h3Prompts[j.id]?.trim())) {
    const ok = await ElMessageBox.confirm("重新生成会覆盖已选分镜现有的 H3 视频提示词，确定继续？", "确认覆盖", {
      confirmButtonText: "继续生成",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
    if (!ok) return;
  }
  await generateH3PromptForJobs(targets, overwrite);
}

function stopGenerateH3Prompts() {
  h3PromptAbort.value?.abort();
}

function stopConcatVideos() {
  concatAbort.value?.abort();
}

async function handleManualConcat() {
  const batch = selectedBatch.value;
  const targets = concatTargets.value;
  if (!batch || targets.length < 2 || concatting.value) return;
  const folder = targets[0]!.videoJob.folder!;
  if (!targets.every(t => t.videoJob.folder === folder)) {
    pushToast({ kind: "error", text: "所选镜头视频不在同一目录中，无法直接拼接" });
    return;
  }
  const controller = new AbortController();
  concatAbort.value = controller;
  concatting.value = true;
  concatError.value = "";
  concatStartedAt.value = Date.now();
  syncLiveTimer();
  try {
    const res = await studioApi.concatVideos(
      {
        root: batch.workspaceRoot,
        folder,
        filenames: targets.map(t => t.videoJob.outputFile),
        sourceStoryboardBatchId: batch.id,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    await refreshBatches();
    pushToast({
      kind: "success",
      text: `已将 ${res.stitched.clipCount} 条视频拼接为 ${res.stitched.filename}（耗时 ${formatDuration(res.stitched.durationMs)}）`,
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      const msg = error instanceof Error ? error.message : String(error);
      concatError.value = msg;
      pushToast({ kind: "error", text: msg });
    }
  } finally {
    if (concatAbort.value === controller) concatAbort.value = undefined;
    concatting.value = false;
    concatStartedAt.value = null;
    syncLiveTimer();
  }
}

async function handleSubmitH3Videos() {
  const batch = selectedBatch.value;
  if (!batch || !canSubmitH3.value) return;
  submittingH3.value = true;
  try {
    const style = resolvedVideoStyle.value;
    const stylePayload = style.videoPrompt
      ? { id: style.id, label: style.label, prompt: style.videoPrompt }
      : undefined;

    if (videoGenMode.value === "merged") {
      const targets = selectedSavedJobs.value;
      const folder = targets[0]!.folder!;
      const referenceFiles = targets.map(job => job.outputFile);
      const folderTag = batchOutputFolder(batch).split("/").at(-1) || batch.title;
      await enqueueBatch({
        mode: "h3",
        root: batch.workspaceRoot,
        sourceBatchId: batch.id,
        mergedStoryboardVideo: true,
        ...(stylePayload ? { stylePreset: stylePayload } : {}),
        title: `H3 多镜合集 · ${folderTag} (${targets.length} 镜)`,
        width: h3Width.value,
        height: h3Height.value,
        seed: h3SeedCheck.value.value,
        approvalPolicy: "none",
        params: h3Params.value,
        shots: [{
          name: `多镜合集 (${targets.length} 镜)`,
          folder,
          referenceFiles,
          prompt: mergedH3Prompt.value.trim(),
        }],
      });
      pushToast({ kind: "success", text: `已提交 H3 多镜合集视频（共上传 ${targets.length} 张分镜参考图）` });
      return;
    }

    const shots = selectedSavedJobs.value.map(job => ({
      name: job.name,
      folder: job.folder!,
      referenceFile: job.outputFile,
      prompt: h3Prompts[job.id]!.trim(),
    }));
    const willAutoConcat = autoConcatPerShot.value && shots.length >= 2;
    await enqueueBatch({
      mode: "h3",
      root: batch.workspaceRoot,
      sourceBatchId: batch.id,
      autoConcat: willAutoConcat,
      ...(stylePayload ? { stylePreset: stylePayload } : {}),
      title: `H3 分镜视频 · ${batchOutputFolder(batch).split("/").at(-1) || batch.title} (${shots.length} 条${willAutoConcat ? " · 自动拼接" : ""})`,
      width: h3Width.value,
      height: h3Height.value,
      seed: h3SeedCheck.value.value,
      approvalPolicy: h3ApprovalPolicy.value,
      params: h3Params.value,
      shots,
    });
    pushToast({
      kind: "success",
      text: willAutoConcat
        ? `已将 ${shots.length} 条 H3 分镜视频加入队列，全部完成后将自动拼接为完整视频`
        : `已将 ${shots.length} 条 H3 分镜视频任务加入执行队列`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submittingH3.value = false;
  }
}

const stateLabels: Record<string, string> = {
  running: "运行中",
  pausing: "等待暂停",
  paused: "已暂停",
  queued: "排队中",
  awaiting_review: "待审核首图",
  first_failed: "首张失败",
  completed: "已完成",
  completed_with_errors: "完成(含失败)",
  cancelled: "已取消",
};

const jobLabels: Record<string, string> = {
  pending: "等待中",
  running: "准备中",
  uploading: "上传参考图",
  queued_comfy: "QwenEdit 计算中",
  downloading: "下载校验",
  reviewing: "AI 质检中",
  saved: "已保存",
  failed: "失败",
  skipped: "已跳过",
  cancelled: "已取消",
};

function batchStatusLabel(state: string): string {
  return stateLabels[state] || state;
}

function batchStateTagClass(state: string): string {
  if (state === "running" || state === "completed") return "accent";
  if (state === "first_failed") return "danger";
  if (state === "queued") return "info";
  if (["awaiting_review", "paused", "pausing", "completed_with_errors"].includes(state)) return "warn";
  return "";
}

function jobStatusLabel(status: string): string {
  return jobLabels[status] || status;
}

function videoBadgeText(status: string): string {
  if (status === "saved") return "视频已生成";
  if (status === "failed") return "视频失败";
  if (status === "cancelled") return "视频取消";
  if (status === "pending") return "视频排队中";
  return "H3 生成中";
}

function jobStatusTagClass(status: string): string {
  if (status === "saved") return "accent";
  if (status === "failed") return "danger";
  if (["running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(status)) return "info";
  return "";
}

function failedJobCount(batch: BatchRecord): number {
  return batch.items.filter(j => j.status === "failed").length;
}

function batchProgressPercent(batch: BatchRecord): number {
  if (!batch.items.length) return 0;
  const finished = batch.items.filter(j => j.status === "saved" || j.status === "failed").length;
  return Math.round((finished / batch.items.length) * 100);
}

function batchOutputFolder(batch: BatchRecord): string {
  const folder = batch.config.outputFolder;
  if (typeof folder === "string" && folder) return folder;
  return batch.items[0]?.folder || "";
}

function primaryRefCompare(batch: BatchRecord, job: BatchJob): { url?: string; label?: string } {
  const firstRef = job.references?.[0];
  if (firstRef) {
    if (firstRef.kind === "workspace") {
      return {
        url: mediaFileUrl(batch.workspaceRoot, firstRef.folder, firstRef.filename),
        label: firstRef.folder === "." ? firstRef.filename : `${firstRef.folder}/${firstRef.filename}`,
      };
    }
    return {
      url: mediaBatchAssetUrl(batch.id, firstRef.assetId),
      label: firstRef.filename,
    };
  }
  return {};
}

function openResultLightbox(batch: BatchRecord, clickedIdx: number) {
  const items: LightboxItem[] = [];
  let startIndex = 0;
  batch.items.forEach((job, idx) => {
    if (job.status !== "saved" || !job.folder) return;
    if (idx === clickedIdx) startIndex = items.length;
    const compare = primaryRefCompare(batch, job);
    items.push({
      id: job.id,
      root: batch.workspaceRoot,
      folder: job.folder,
      filename: job.outputFile,
      url: mediaFileUrl(batch.workspaceRoot, job.folder, job.outputFile, String(job.finishedAt || "")),
      compareUrl: compare.url,
      compareLabel: compare.label,
      label: `${job.name} · ${job.folder}/${job.outputFile}`,
      canDelete: true,
    });
  });
  if (items.length) openLightbox(items, startIndex);
}

async function retrySingleJob(batchId: string, jobId: string) {
  try {
    await controlBatch(batchId, "retry-job", { jobId });
    pushToast({ kind: "info", text: "已重新加入执行队列" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function retryFailedBatch(batchId: string) {
  try {
    await controlBatch(batchId, "retry-failed");
    pushToast({ kind: "info", text: "已重试全部失败任务" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}
</script>

<style lang="scss" scoped>
.resultsSection {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .sectionHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .sectionTitleGroup {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;

      .batchPickerSelect {
        max-width: 360px;
        height: 28px;
      }
    }

    .sectionActions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
  }

  .batchResultMeta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;

    .gallerySelectBar {
      margin-left: auto;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
  }

  .resultGrid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 12px;

    .resultCard {
      border: 1px solid var(--studioBorder);
      border-radius: 10px;
      background: var(--studioBgElevated);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: border-color 0.15s ease;

      &.selectedForVideo {
        border-color: var(--studioAccent);
      }

      .resultThumb {
        position: relative;
        aspect-ratio: 16 / 10;
        background: var(--studioBgImage);
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;

        &.clickable { cursor: pointer; }

        :deep(img) {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .resultPlaceholder {
          padding: 12px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          text-align: center;

          .resultErr {
            font-size: 11.5px;
            overflow-wrap: anywhere;
          }

          .aiReviewLiveHint {
            font-size: 11.5px;
            line-height: 1.45;
            max-width: 220px;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }
        }

        .cardSelectBox {
          position: absolute;
          top: 8px;
          left: 8px;
          width: 24px;
          height: 24px;
          border-radius: 6px;
          border: 1.5px solid rgba(255, 255, 255, 0.8);
          background: rgba(10, 14, 18, 0.55);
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

        .pictureIndexBadge,
        .videoStatusBadge {
          position: absolute;
          top: 8px;
          right: 8px;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          backdrop-filter: blur(6px);
        }
      }

      .resultFoot {
        padding: 9px 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;

        .resultFootHead {
          display: flex;
          align-items: center;
          gap: 6px;

          .headRightBtns {
            margin-left: auto;
            display: flex;
            align-items: center;
            gap: 4px;
          }
        }

        .resultPrompt {
          font-size: 12px;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }

        .shotSeedLine {
          font-size: 11px;
        }

        .aiReviewBox {
          display: flex;
          flex-direction: column;
          gap: 6px;

          .aiReviewSummaryBtn {
            display: flex;
            align-items: center;
            gap: 6px;
            width: 100%;
            padding: 4px 6px;
            border: 1px solid var(--studioBorder);
            border-radius: 6px;
            background: var(--studioBgSurface);
            cursor: pointer;
            text-align: left;
            min-width: 0;

            &:hover {
              border-color: var(--studioBorderStrong);
            }

            .aiReviewReasonText {
              flex: 1;
              min-width: 0;
              font-size: 11.5px;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }
          }

          .aiReviewDetail {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 7px 8px;
            border-radius: 6px;
            border: 1px solid var(--studioBorder);
            background: var(--studioBgSurface);
            font-size: 11.5px;
            line-height: 1.5;

            .aiReviewDetailErr {
              overflow-wrap: anywhere;
            }

            .aiReviewStep {
              display: flex;
              flex-direction: column;
              gap: 2px;

              .aiReviewStepHead {
                display: flex;
                align-items: center;
                gap: 6px;
              }

              .aiReviewStepText,
              .aiReviewStepSummary {
                overflow-wrap: anywhere;
              }
            }

            .aiReviewOriginPrompt {
              padding-top: 5px;
              border-top: 1px dashed var(--studioBorder);
              overflow-wrap: anywhere;
            }
          }
        }

        .videoErrLine {
          font-size: 11.5px;
          overflow-wrap: anywhere;
        }

        .h3ShotPromptBox {
          border-top: 1px solid var(--studioBorder);
          padding-top: 6px;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .h3ShotPromptHead {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;

            .togglePromptBtn {
              padding: 0 4px;
              display: inline-flex;
              align-items: center;
              flex-wrap: wrap;
              gap: 6px;

              .shotPromptDur {
                font-size: 11px;
              }
            }
          }

          .h3ShotTextarea {
            font-size: 11.5px;
            line-height: 1.55;
          }
        }
      }
    }
  }

  .h3Workbench {
    border-top: 1px solid var(--studioBorder);
    padding-top: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;

    .h3WorkbenchHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .h3TitleGroup,
      .h3HeadActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .videoStyleRow {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .videoStyleHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;

        .styleTitle {
          font-size: 12.5px;
          font-weight: 600;
        }
      }

      .videoStyleChips {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .mergedRefMap {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;
    }

    .h3PromptGenBar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .h3PromptGenInfo {
        flex: 1;
        min-width: 220px;
      }

      .h3PromptGenBtns {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .mergedPromptInput {
      font-size: 12.5px;
      line-height: 1.65;
    }

    .mergedVideoList {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .mergedVideoListHead {
        font-size: 13px;

        &.stitchHeadRow {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;

          .stitchHeadLeft,
          .stitchHeadOps {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
          }
        }
      }

      .stitchErrText {
        font-size: 12px;
        overflow-wrap: anywhere;
      }

      .mergedVideoRow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--studioBorder);
        background: var(--studioBgSurface);

        .mergedVideoInfo,
        .mergedVideoOps {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }
      }
    }

    .h3ConfigGrid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 14px;
      align-items: start;

      .h3ConfigCol {
        display: flex;
        flex-direction: column;
        gap: 10px;

        .saveHint {
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .autoConcatRow {
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
          font-size: 12.5px;

          .autoConcatCheckbox {
            width: 15px;
            height: 15px;
            accent-color: var(--studioAccent);
            flex-shrink: 0;
          }
        }
      }
    }

    .h3SubmitBar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding-top: 8px;
      border-top: 1px solid var(--studioBorder);

      .h3SubmitSummary {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
    }
  }

  .regenModal {
    width: min(640px, 94vw);

    .regenHeadTitle {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .regenBody {
      display: flex;
      flex-direction: column;
      gap: 12px;

      .regenScopeBox {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 9px 10px;
        border: 1px solid var(--studioBorder);
        border-radius: 8px;
        background: var(--studioBgElevated);

        .regenScopeHead {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 6px;

          .scopeLabel {
            font-size: 12.5px;
            font-weight: 600;
          }

          .regenScopeOps {
            display: flex;
            align-items: center;
            gap: 4px;
          }
        }

        .regenShotChips {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
          max-height: 112px;
          overflow-y: auto;

          .chipSize {
            margin-left: 4px;
            font-size: 11px;
            opacity: 0.78;
          }
        }
      }

      .batchRegenHint {
        padding: 8px 10px;
        border-radius: 7px;
        border: 1px solid var(--studioBorder);
        background: var(--studioBgElevated);
        font-size: 12px;
        color: var(--studioTextMuted);
      }

      .regenCurrentRow {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px;
        border: 1px solid var(--studioBorder);
        border-radius: 8px;
        background: var(--studioBgElevated);

        .regenPreviewImg {
          width: 96px;
          height: 60px;
          border-radius: 6px;
          object-fit: cover;
          background: var(--studioBgImage);
          flex-shrink: 0;
        }

        .regenCurrentMeta {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
          font-size: 12px;
        }
      }

      .seedQuickBtns {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .seedInputRow {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .regenCheckRow {
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        font-size: 12.5px;

        .regenCheckbox {
          width: 15px;
          height: 15px;
          accent-color: var(--studioAccent);
          flex-shrink: 0;
        }
      }
    }
  }

  .videoModalHeadLeft {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .videoModalTitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .videoModalActions {
    display: flex;
    gap: 6px;
  }

  .videoModalBody {
    padding: 0;
    background: #07090d;
    display: flex;
  }
}
</style>
