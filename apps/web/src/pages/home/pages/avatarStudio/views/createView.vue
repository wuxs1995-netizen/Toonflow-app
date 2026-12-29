<template>
  <div class="createLayout">
    <div class="createMain">
      <div class="toolbar">
        <div class="segmented">
          <button type="button" :class="{ active: subTab === 'single' }" @click="subTab = 'single'">
            单张创作
          </button>
          <button type="button" :class="{ active: subTab === 'batch' }" @click="subTab = 'batch'">
            批量提示词
            <span v-if="parsedJobs.items.length > 0 && subTab !== 'single'" class="studioTag accent num">
              {{ parsedJobs.items.length }}
            </span>
          </button>
          <button type="button" :class="{ active: subTab === 'draft' }" @click="subTab = 'draft'">
            <icon-wand :size="13" />
            AI 批量起草
          </button>
        </div>

        <div v-if="subTab === 'batch'" class="batchToolbarRight">
          <div class="segmented">
            <button type="button" :class="{ active: batchEditorMode === 'table' }" @click="switchBatchEditor('table')">
              <icon-list :size="13" />
              结构化列表
            </button>
            <button type="button" :class="{ active: batchEditorMode === 'raw' }" @click="switchBatchEditor('raw')">
              <icon-file-code :size="13" />
              文本 / JSON
            </button>
          </div>
          <button type="button" class="studioBtn btnSm" @click="fillExample">JSON 示例</button>
          <button type="button" class="studioBtn btnSm" @click="fileInputRef?.click()">
            <icon-file-upload :size="13" />
            导入 TXT/JSON
          </button>
          <input
            ref="fileInputRef"
            type="file"
            accept=".txt,.json,text/plain,application/json"
            hidden
            @change="handleImportFile"
          />
        </div>
      </div>

      <div class="createScroll">
        <template v-if="subTab === 'single'">
          <div class="recipePickRow">
            <select
              class="studioSelect recipeSelect"
              :value="selectedRecipeId"
              @change="applyKreaRecipe(($event.target as HTMLSelectElement).value)"
            >
              <option value="">选择 Krea2 配方（可选）</option>
              <option v-for="r in kreaRecipes" :key="r.id" :value="r.id">{{ r.name }}</option>
            </select>
            <button
              type="button"
              class="studioBtn btnSm"
              :disabled="!singlePrompt.trim()"
              @click="handleSaveKreaRecipe"
            >
              <icon-device-floppy :size="13" />
              保存为配方
            </button>
          </div>

          <div class="fieldGroup" :class="{ promptFill: !singleResultBatch }">
            <div class="fieldLabel">
              <span>画面描述</span>
              <span class="mutedText num">{{ singlePrompt.length }} 字</span>
              <promptGenerator v-model="singlePrompt" mode="krea" />
            </div>
            <textarea
              v-model="singlePrompt"
              class="studioTextarea singleTextarea"
              :class="{ compact: Boolean(singleResultBatch) }"
              placeholder="详细描述人物五官比例、发型、神态、姿势、服装、光线与构图…"
            />
          </div>

          <section v-if="singleResultBatch" ref="singleResultRef" class="cardPanel singleResultCard">
            <div class="singleResultHead">
              <div class="singleResultMeta">
                <strong>生成结果</strong>
                <span class="studioTag" :class="singleBatchStateMeta.cls">{{ singleBatchStateMeta.label }}</span>
                <span class="mutedText num">
                  {{ singleSavedCount }}/{{ singleResultBatch.items.length }} 已保存{{ singleFailedCount > 0 ? ` · ${singleFailedCount} 失败` : "" }}
                </span>
              </div>
              <div class="singleResultActions">
                <button
                  v-if="isSingleReviewBatch"
                  type="button"
                  class="studioBtn btnSm btnWarn"
                  @click="openReview(singleResultBatch.id)"
                >
                  <icon-eye :size="13" />
                  打开首图审核台
                </button>
                <button
                  v-if="singleSavedCount > 0"
                  type="button"
                  class="studioBtn btnSm"
                  @click="setTab('inbox')"
                >
                  <icon-inbox :size="13" />
                  前往收件箱
                </button>
              </div>
            </div>

            <div v-if="isSingleBatchActive" class="singleProgressBox">
              <div class="progressTrack">
                <div
                  class="progressFill"
                  :class="{ warn: isSingleReviewBatch, danger: singleResultBatch.state === 'first_failed' }"
                  :style="{ width: `${singleBatchPercent}%` }"
                />
              </div>
              <span class="mutedText num singleProgressText">{{ singleProgressHint }}</span>
            </div>

            <div v-if="singleResultBatch.items.length === 1" class="singleResultSolo">
              <template v-for="job in singleResultBatch.items" :key="job.id">
                <div class="soloPreviewStage">
                  <template v-if="job.status === 'saved' && job.folder">
                    <img
                      v-if="!brokenJobKeys.has(jobVersionKey(job))"
                      :src="jobImageUrl(singleResultBatch, job)"
                      :alt="job.outputFile"
                      class="soloPreviewImg"
                      @click="openSingleResultLightbox(job.id)"
                      @error="markJobBroken(job)"
                    />
                    <div v-else class="singleStatusPlaceholder">
                      <strong>图片文件已移动或删除</strong>
                      <span class="mutedText mono">{{ job.folder }}/{{ job.outputFile }}</span>
                    </div>
                  </template>

                  <template v-else-if="job.status === 'failed' || job.status === 'cancelled'">
                    <div class="singleStatusPlaceholder">
                      <strong class="errorText">{{ job.status === "failed" ? "生成失败" : "任务已取消" }}</strong>
                      <span v-if="job.error" class="errorText mono singleErrorMsg">{{ job.error }}</span>
                      <button
                        type="button"
                        class="studioBtn btnSm btnPrimary"
                        :disabled="retryingJobId === job.id"
                        @click="retrySingleJob(singleResultBatch.id, job.id)"
                      >
                        <icon-rotate :size="13" />
                        {{ retryingJobId === job.id ? "正在重试…" : "重新生成" }}
                      </button>
                    </div>
                  </template>

                  <template v-else-if="isJobLivePreview(job)">
                    <img
                      :src="liveProgress.previewDataUrl!"
                      alt="采样实时预览"
                      class="soloPreviewImg liveSamplingImg"
                    />
                    <span class="compareTag livePreviewBadge num">
                      {{ liveProgress.maxSteps > 0 ? `采样预览 · ${liveProgress.step}/${liveProgress.maxSteps}` : "采样预览" }}
                    </span>
                  </template>

                  <div v-else class="singleStatusPlaceholder">
                    <span class="studioTag" :class="jobStatusMeta(job.status).cls">{{ jobStatusMeta(job.status).label }}</span>
                    <span class="mutedText num">{{ singleJobStepText(job) }}</span>
                  </div>
                </div>

                <div class="soloFootBar">
                  <div class="soloFootInfo">
                    <span class="mono soloFileName" :title="`${job.folder || textFolder}/${job.outputFile}`">
                      {{ job.outputFile }}
                    </span>
                    <span class="mutedText mono num">
                      {{ job.width }}×{{ job.height }}{{ job.seed !== null ? ` · seed ${job.seed}` : "" }}{{ job.durationMs ? ` · ${formatDuration(job.durationMs)}` : "" }}
                    </span>
                  </div>
                  <button
                    v-if="job.status === 'saved' && job.folder && !brokenJobKeys.has(jobVersionKey(job))"
                    type="button"
                    class="studioBtn btnSm"
                    @click="openSingleResultLightbox(job.id)"
                  >
                    <icon-eye :size="13" />
                    查看大图
                  </button>
                </div>
              </template>
            </div>

            <div v-else class="singleResultGrid">
              <article v-for="(job, idx) in singleResultBatch.items" :key="job.id" class="singleResultTile">
                <div
                  class="tileThumbWrap"
                  :class="{ clickable: job.status === 'saved' && Boolean(job.folder) && !brokenJobKeys.has(jobVersionKey(job)) }"
                  @click="job.status === 'saved' && job.folder && !brokenJobKeys.has(jobVersionKey(job)) && openSingleResultLightbox(job.id)"
                >
                  <template v-if="job.status === 'saved' && job.folder">
                    <img
                      v-if="!brokenJobKeys.has(jobVersionKey(job))"
                      :src="jobImageUrl(singleResultBatch, job)"
                      :alt="job.outputFile"
                      class="tileImg"
                      loading="lazy"
                      decoding="async"
                      @error="markJobBroken(job)"
                    />
                    <div v-else class="tilePlaceholder">
                      <span class="mutedText">文件已移动或删除</span>
                    </div>
                  </template>

                  <template v-else-if="job.status === 'failed' || job.status === 'cancelled'">
                    <div class="tilePlaceholder">
                      <span class="studioTag danger">{{ job.status === "failed" ? "失败" : "已取消" }}</span>
                      <span v-if="job.error" class="errorText tileErrorMsg" :title="job.error">{{ job.error }}</span>
                      <button
                        type="button"
                        class="studioBtn btnSm"
                        :disabled="retryingJobId === job.id"
                        @click.stop="retrySingleJob(singleResultBatch.id, job.id)"
                      >
                        <icon-rotate :size="12" />
                        重试
                      </button>
                    </div>
                  </template>

                  <template v-else-if="isJobLivePreview(job)">
                    <img
                      :src="liveProgress.previewDataUrl!"
                      alt="采样实时预览"
                      class="tileImg liveSamplingImg"
                    />
                    <span v-if="liveProgress.maxSteps > 0" class="compareTag livePreviewBadge num">
                      {{ liveProgress.step }}/{{ liveProgress.maxSteps }}
                    </span>
                  </template>

                  <div v-else class="tilePlaceholder">
                    <span class="studioTag" :class="jobStatusMeta(job.status).cls">{{ jobStatusMeta(job.status).label }}</span>
                    <span v-if="singleJobStepText(job)" class="mutedText num">{{ singleJobStepText(job) }}</span>
                  </div>

                  <span class="compareTag tileSeqBadge num">#{{ idx + 1 }}</span>
                </div>

                <div class="tileFoot">
                  <span class="mono tileFilename" :title="job.outputFile">{{ job.outputFile }}</span>
                  <span class="mutedText mono num">
                    {{ job.seed !== null ? `seed ${job.seed}` : `${job.width}×${job.height}` }}{{ job.durationMs ? ` · ${formatDuration(job.durationMs)}` : "" }}
                  </span>
                </div>
              </article>
            </div>
          </section>
        </template>

        <template v-if="subTab === 'batch'">
          <div v-if="batchEditorMode === 'raw'" class="fieldGroup promptFill">
            <div class="fieldLabel">
              <span>批量提示词（每行一条，或粘贴 JSON 数组）</span>
              <span v-if="parsedJobs.ok" class="studioTag accent num">已解析 {{ parsedJobs.items.length }} 条</span>
              <span v-else class="errorText">{{ parsedJobs.error }}</span>
            </div>
            <textarea
              v-model="rawBatch"
              class="studioTextarea mono rawTextarea"
              :placeholder="rawPlaceholder"
            />
          </div>

          <div v-else class="tableRowsWrap">
            <div class="tableRowsHead">
              <span class="mutedText">共 {{ batchRows.length }} 条 · 可为每条单独覆写尺寸、种子或文件名</span>
              <button type="button" class="studioBtn btnSm btnPrimary" @click="addRow">
                <icon-plus :size="13" />
                添加一条
              </button>
            </div>
            <div v-for="(row, idx) in batchRows" :key="row.id" class="batchRowCard">
              <div class="batchRowTop">
                <span class="studioTag num">#{{ String(idx + 1).padStart(3, "0") }}</span>
                <div class="batchRowMeta">
                  <select
                    class="studioSelect rowSizeSelect"
                    :value="row.width && row.height ? `${row.width}x${row.height}` : ''"
                    @change="onRowSizeChange(idx, ($event.target as HTMLSelectElement).value)"
                  >
                    <option value="">跟随默认尺寸</option>
                    <option v-for="[w, h] in bootstrap?.sizes || []" :key="`${w}x${h}`" :value="`${w}x${h}`">
                      {{ w }}×{{ h }}
                    </option>
                  </select>
                  <input
                    class="studioInput mono rowSeedInput"
                    placeholder="随机种子"
                    :value="row.seed ?? ''"
                    @input="onRowSeedInput(idx, ($event.target as HTMLInputElement).value)"
                  />
                  <input
                    class="studioInput mono rowFilenameInput"
                    placeholder="自定义文件名"
                    :value="row.filename ?? ''"
                    @input="updateRow(idx, { filename: ($event.target as HTMLInputElement).value || undefined })"
                  />
                  <button type="button" class="studioBtn btnSm btnGhost" @click="removeRow(idx)">
                    <icon-trash :size="13" />
                  </button>
                </div>
              </div>
              <textarea
                class="studioTextarea"
                rows="3"
                :value="row.prompt"
                placeholder="输入此张提示词…"
                @input="updateRow(idx, { prompt: ($event.target as HTMLTextAreaElement).value })"
              />
            </div>
          </div>
        </template>

        <div v-if="subTab === 'draft'" class="draftStage">
          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>生图要求（输入“20位…”等会自动提取数量）</span>
              <span class="mutedText num">{{ requirement.length }} / 8000</span>
            </div>
            <textarea
              :value="requirement"
              class="studioTextarea"
              rows="5"
              placeholder="描述你想要的人物群体、年龄、风格、光影、构图与差异要求…"
              @input="onRequirementInput(($event.target as HTMLTextAreaElement).value)"
            />
          </div>

          <div class="cardPanel sysPromptCard">
            <div class="sysPromptHead">
              <div class="sysSelectGroup">
                <span class="sysTitle">AI 系统提示词</span>
                <select
                  class="studioSelect sysSelect"
                  :value="selectedSysId"
                  @change="onSelectSysRecipe(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="r in sysRecipes" :key="r.id" :value="r.id">
                    {{ r.name }} {{ r.isDefault ? "(默认)" : "" }}
                  </option>
                </select>
              </div>
              <div class="sysActionGroup">
                <button type="button" class="studioBtn btnSm" @click="showSysEditor = !showSysEditor">
                  {{ showSysEditor ? "收起内容" : "编辑系统词" }}
                </button>
                <button type="button" class="studioBtn btnSm" @click="handleSaveSystemPrompt">
                  <icon-device-floppy :size="12" />
                  保存为配方
                </button>
              </div>
            </div>
            <textarea
              v-if="showSysEditor"
              v-model="systemPrompt"
              class="studioTextarea"
              rows="10"
            />
          </div>

          <div v-if="draftStream.running || draftStream.prompts.length > 0 || draftStream.error" class="cardPanel draftStatusCard">
            <div class="draftStatusHead">
              <strong class="num">
                {{ draftStream.running
                  ? `正在流式起草：已完成 ${draftStream.completed} / ${draftStream.total} 条…`
                  : `已获取 ${draftStream.prompts.length} 条提示词` }}
              </strong>
              <div class="draftStatusActions">
                <button v-if="draftStream.running" type="button" class="studioBtn btnSm btnDanger" @click="cancelAiDraft">
                  <icon-player-stop :size="12" />
                  停止并保留已有
                </button>
                <button v-if="draftStream.prompts.length > 0" type="button" class="studioBtn btnSm btnPrimary" @click="subTab = 'batch'">
                  前往批量页查看/生成 →
                </button>
              </div>
            </div>
            <div v-if="draftStream.total > 0" class="progressTrack">
              <div
                class="progressFill"
                :style="{ width: `${Math.min(100, Math.round((draftStream.completed / draftStream.total) * 100))}%` }"
              />
            </div>
            <span v-if="draftStream.error" class="errorText">{{ draftStream.error }}</span>
            <div v-if="draftStream.prompts.length > 0" class="draftPreviewList">
              <div v-for="(p, idx) in draftStream.prompts" :key="idx" class="draftPreviewItem">
                <span class="studioTag num draftIdxTag">#{{ idx + 1 }}</span>
                {{ p }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <aside class="rightDrawer">
      <template v-if="subTab === 'draft'">
        <div class="drawerHeader">
          <span>AI 起草控制</span>
          <span class="studioTag info">{{ bootstrap?.aiConfig.model }}</span>
        </div>
        <div class="drawerScroll">
          <div class="fieldGroup">
            <span class="fieldLabel">起草条数 (1–100)</span>
            <input
              v-model.number="draftCount"
              class="studioInput num"
              type="number"
              min="1"
              max="100"
              @change="draftCount = Math.min(100, Math.max(1, draftCount || 1))"
            />
          </div>
          <p class="mutedText hintParagraph">
            每批生成 {{ bootstrap?.aiConfig.batchSize || 10 }} 条并实时写入批量页，自动去重且保留首条特征用于核对。可随时中止并保留已生成结果。
          </p>
          <p class="mutedText hintParagraph">
            密钥状态：{{ bootstrap?.aiKeyConfigured ? "已检测到可用密钥" : "未检测到密钥（可在「工作台设置」配置）" }}
          </p>
        </div>
        <div class="drawerFooter">
          <button
            type="button"
            class="studioBtn btnPrimary btnLg"
            :disabled="draftStream.running || !requirement.trim()"
            @click="handleStartDraft"
          >
            <icon-sparkles :size="15" />
            {{ draftStream.running ? "正在起草…" : `开始起草 ${draftCount} 条提示词` }}
          </button>
        </div>
      </template>

      <template v-else>
        <div class="drawerHeader">
          <span>Krea2 文生图参数</span>
          <span class="studioTag accent">{{ textFolder }}</span>
        </div>
        <div class="drawerScroll">
          <div class="gridTwo">
            <div class="fieldGroup">
              <span class="fieldLabel">默认尺寸</span>
              <select v-model="sizeVal" class="studioSelect">
                <optgroup v-for="group in groupedSizes" :key="group.label" :label="group.label">
                  <option v-for="[w, h] in group.items" :key="`${w}x${h}`" :value="`${w}x${h}`">
                    {{ w }} × {{ h }}
                  </option>
                </optgroup>
              </select>
            </div>

            <div class="fieldGroup">
              <span class="fieldLabel">审核策略</span>
              <select v-model="approvalPolicy" class="studioSelect">
                <option value="first">首张审核后继续</option>
                <option value="none">全自动连续执行</option>
                <option value="every">逐张审核确认</option>
              </select>
            </div>
          </div>

          <div class="gridTwo">
            <div class="fieldGroup">
              <span class="fieldLabel">起始种子（留空随机）</span>
              <input v-model="seedText" class="studioInput mono" placeholder="随机" />
              <span v-if="!seedCheck.ok" class="errorText">{{ seedCheck.message }}</span>
            </div>

            <div class="fieldGroup">
              <span class="fieldLabel">每条抽卡张数</span>
              <select v-model.number="variations" class="studioSelect">
                <option v-for="n in [1, 2, 3, 4, 6, 8]" :key="n" :value="n">{{ n }} 张</option>
              </select>
            </div>
          </div>

          <paramsForm v-if="schema" :schema="schema" :values="params" @change="params = $event" />

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>保存文件名</span>
              <button type="button" class="studioBtn btnSm btnGhost" @click="filename = defaultKreaName">
                默认
              </button>
            </div>
            <input v-model="filename" class="studioInput mono" />
            <div class="tokenRow">
              <button type="button" class="studioChip" @click="filename += '{序号}'">+ 序号</button>
              <button type="button" class="studioChip" @click="filename += '{时间}'">+ 时间</button>
            </div>
            <span v-if="filenameCheck.ok" class="mutedText mono">保存至：{{ currentRoot }}\{{ filenameCheck.preview }}</span>
            <span v-else class="errorText">{{ filenameCheck.message }}</span>
          </div>
        </div>

        <div class="drawerFooter">
          <div class="kreaFooterSummary">
            <strong class="num">共 {{ totalTasks }} 张 · {{ width }}×{{ height }} PNG</strong>
            <span class="mutedText">完成后自动入收件箱</span>
          </div>
          <button
            type="button"
            class="studioBtn btnPrimary btnLg"
            :disabled="!canGenerate"
            @click="handleSubmitKrea"
          >
            <icon-player-play :size="15" />
            {{ submitText }}
          </button>
        </div>
      </template>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconDeviceFloppy,
  IconEye,
  IconFileCode,
  IconFileUpload,
  IconInbox,
  IconList,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRotate,
  IconSparkles,
  IconTrash,
  IconWand,
} from "@tabler/icons-vue";
import { mediaFileUrl, studioApi } from "../api";
import paramsForm from "../components/paramsForm.vue";
import promptGenerator from "../components/promptGenerator.vue";
import {
  defaultKreaName,
  formatDuration,
  parseRawBatchInput,
  previewOutputName,
  serializeBatchRows,
  textFolder,
  type KreaEntryRow,
} from "../naming";
import type { ApprovalPolicy, BatchJob, BatchRecord, LightboxItem, WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";

type CreateSubTab = "single" | "batch" | "draft";

const lastSingleBatchStorageKey = "avatarStudio.krea.lastSingleBatch";

const singleBatchStateMap: Record<string, { label: string; cls: string }> = {
  queued: { label: "排队中", cls: "info" },
  running: { label: "生成中", cls: "accent" },
  pausing: { label: "等待暂停", cls: "warn" },
  paused: { label: "已暂停", cls: "warn" },
  awaiting_review: { label: "待审核首图", cls: "warn" },
  first_failed: { label: "首张失败", cls: "danger" },
  completed: { label: "已完成", cls: "accent" },
  completed_with_errors: { label: "完成(含失败)", cls: "warn" },
  cancelled: { label: "已取消", cls: "" },
};

const singleJobStatusMap: Record<string, { label: string; cls: string }> = {
  pending: { label: "等待中", cls: "" },
  running: { label: "准备中", cls: "info" },
  uploading: { label: "上传参考图", cls: "info" },
  queued_comfy: { label: "ComfyUI 生成中", cls: "info" },
  downloading: { label: "下载保存中", cls: "info" },
  reviewing: { label: "AI 质检中", cls: "info" },
  saved: { label: "已保存", cls: "accent" },
  failed: { label: "失败", cls: "danger" },
  skipped: { label: "已跳过", cls: "" },
  cancelled: { label: "已取消", cls: "" },
};

const {
  bootstrap,
  scan,
  currentRoot,
  inbox,
  batches,
  liveProgress,
  recipes,
  setRecipes,
  enqueueBatch,
  controlBatch,
  openLightbox,
  openReview,
  setTab,
  draftStream,
  startAiDraft,
  cancelAiDraft,
  reuseDraft,
  consumeReuseDraft,
  pushToast,
} = useStudio();

function defaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  return out;
}

const schema = computed(() => bootstrap.value?.workflows.krea);
const kreaRecipes = computed(() => recipes.value.filter(r => r.scope === "krea"));
const sysRecipes = computed(() => recipes.value.filter(r => r.scope === "ai_system"));

const subTab = ref<CreateSubTab>("single");
const singlePrompt = ref(localStorage.getItem("avatarStudio.krea.single") || "");
const selectedRecipeId = ref("");

const batchEditorMode = ref<"table" | "raw">("raw");
const rawBatch = ref(localStorage.getItem("avatarStudio.krea.batch") || "");
const batchRows = ref<KreaEntryRow[]>([]);
const fileInputRef = ref<HTMLInputElement | null>(null);

const requirement = ref(localStorage.getItem("avatarStudio.ai.req") || "");
const draftCount = ref(10);
const selectedSysId = ref("");
const systemPrompt = ref("");
const showSysEditor = ref(false);

const sizeVal = ref(localStorage.getItem("avatarStudio.krea.size") || "1024x1024");
const filename = ref(localStorage.getItem("avatarStudio.krea.filename") || defaultKreaName);
const seedText = ref("");
const variations = ref(1);
const approvalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const params = ref<Record<string, boolean | number>>(defaultParams(schema.value));
const submitting = ref(false);
const trackedSingleBatchId = ref<string | null>(null);
const lastSubmittedSingleBatch = ref<BatchRecord | null>(null);
const brokenJobKeys = ref<Set<string>>(new Set());
const retryingJobId = ref<string | null>(null);
const singleResultRef = ref<HTMLElement | null>(null);

function readStoredSingleBatch(root: string): string | null {
  if (!root) return null;
  try {
    const raw = localStorage.getItem(lastSingleBatchStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { root?: string; batchId?: string };
    return parsed.root === root && typeof parsed.batchId === "string" ? parsed.batchId : null;
  } catch {
    return null;
  }
}

function writeStoredSingleBatch(root: string, batchId: string) {
  if (!root || !batchId) return;
  try {
    localStorage.setItem(lastSingleBatchStorageKey, JSON.stringify({ root, batchId }));
  } catch {
    // 忽略本地存储写入异常
  }
}

function isSingleKreaBatch(batch: BatchRecord, root: string): boolean {
  if (batch.mode !== "krea" || batch.workspaceRoot !== root || batch.config.replaceOriginal) return false;
  if (!batch.items.length || !batch.items.every(j => j.folder === textFolder)) return false;
  return new Set(batch.items.map(j => j.prompt)).size === 1;
}

watch(currentRoot, root => {
  trackedSingleBatchId.value = readStoredSingleBatch(root);
  if (lastSubmittedSingleBatch.value?.workspaceRoot !== root) {
    lastSubmittedSingleBatch.value = null;
  }
  brokenJobKeys.value = new Set();
}, { immediate: true });

watch(batches, list => {
  if (lastSubmittedSingleBatch.value && list.some(b => b.id === lastSubmittedSingleBatch.value!.id)) {
    lastSubmittedSingleBatch.value = null;
  }
});

watch(inbox, () => {
  if (brokenJobKeys.value.size) brokenJobKeys.value = new Set();
});

const singleResultBatch = computed<BatchRecord | null>(() => {
  const root = currentRoot.value;
  if (!root) return null;
  const trackedId = trackedSingleBatchId.value;
  if (trackedId) {
    const tracked = batches.value.find(b => b.id === trackedId && b.workspaceRoot === root);
    if (tracked) return tracked;
    if (lastSubmittedSingleBatch.value?.id === trackedId && lastSubmittedSingleBatch.value.workspaceRoot === root) {
      return lastSubmittedSingleBatch.value;
    }
  }
  let latest: BatchRecord | null = null;
  for (const batch of batches.value) {
    if (!isSingleKreaBatch(batch, root)) continue;
    if (!latest || batch.createdAt > latest.createdAt) latest = batch;
  }
  return latest;
});

const singleSavedJobs = computed(() =>
  singleResultBatch.value?.items.filter(j => j.status === "saved" && Boolean(j.folder)) ?? [],
);
const singleSavedCount = computed(() => singleSavedJobs.value.length);
const singleFailedCount = computed(() =>
  singleResultBatch.value?.items.filter(j => j.status === "failed").length ?? 0,
);
const isSingleReviewBatch = computed(() =>
  Boolean(singleResultBatch.value && ["awaiting_review", "first_failed"].includes(singleResultBatch.value.state)),
);
const isSingleBatchActive = computed(() =>
  Boolean(singleResultBatch.value && ["queued", "running", "pausing", "paused", "awaiting_review", "first_failed"].includes(singleResultBatch.value.state)),
);
const singleBatchStateMeta = computed(() => {
  const state = singleResultBatch.value?.state ?? "";
  return singleBatchStateMap[state] || { label: state, cls: "" };
});
const singleBatchPercent = computed(() => {
  const batch = singleResultBatch.value;
  if (!batch?.items.length) return 0;
  let completed = singleSavedCount.value + singleFailedCount.value;
  const activeJob = batch.items.find(j => j.comfyPromptId && j.comfyPromptId === liveProgress.value.promptId);
  if (activeJob && liveProgress.value.maxSteps > 0) {
    completed += Math.min(1, liveProgress.value.step / liveProgress.value.maxSteps);
  }
  return Math.min(100, Math.round((completed / batch.items.length) * 100));
});
const singleProgressHint = computed(() => {
  const batch = singleResultBatch.value;
  if (!batch) return "";
  if (batch.state === "queued") return "已加入队列，等待开始生成…";
  if (batch.state === "paused") return "批次已暂停，可在底部状态栏或队列页恢复";
  if (batch.state === "awaiting_review") return "首图已生成，请审核确认后继续剩余张数";
  if (batch.state === "first_failed") return "首张生成失败，可点击重试或打开审核台调整参数";
  const activeJob = batch.items.find(j => ["running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(j.status));
  if (activeJob && activeJob.comfyPromptId && liveProgress.value.promptId === activeJob.comfyPromptId && liveProgress.value.maxSteps > 0) {
    return `节点 #${liveProgress.value.node || "-"} · 步数 ${liveProgress.value.step}/${liveProgress.value.maxSteps}`;
  }
  return activeJob ? jobStatusMeta(activeJob.status).label : "正在执行…";
});

function jobStatusMeta(status: string) {
  return singleJobStatusMap[status] || { label: status, cls: "" };
}

function jobVersionKey(job: BatchJob): string {
  return `${job.id}:${job.finishedAt ?? 0}:${job.outputFile}`;
}

function jobImageUrl(batch: BatchRecord, job: BatchJob): string {
  return mediaFileUrl(
    batch.workspaceRoot,
    job.folder || textFolder,
    job.outputFile,
    job.finishedAt ? String(job.finishedAt) : undefined,
  );
}

function markJobBroken(job: BatchJob) {
  const key = jobVersionKey(job);
  if (brokenJobKeys.value.has(key)) return;
  const next = new Set(brokenJobKeys.value);
  next.add(key);
  brokenJobKeys.value = next;
}

function isJobLivePreview(job: BatchJob): boolean {
  return Boolean(
    job.comfyPromptId
    && liveProgress.value.promptId === job.comfyPromptId
    && liveProgress.value.previewDataUrl,
  );
}

function singleJobStepText(job: BatchJob): string {
  if (job.comfyPromptId && liveProgress.value.promptId === job.comfyPromptId && liveProgress.value.maxSteps > 0) {
    return `节点 #${liveProgress.value.node || "-"} · 步数 ${liveProgress.value.step}/${liveProgress.value.maxSteps}`;
  }
  return job.status === "pending" ? "排队等待 ComfyUI 执行…" : "正在生成图片，完成后将直接显示在此处…";
}

function openSingleResultLightbox(jobId: string) {
  const batch = singleResultBatch.value;
  if (!batch) return;
  const inboxMap = new Map(
    (inbox.value?.root === batch.workspaceRoot ? inbox.value.items : []).map(item => [item.filename.toLowerCase(), item]),
  );
  const validJobs = singleSavedJobs.value.filter(job => !brokenJobKeys.value.has(jobVersionKey(job)));
  const index = validJobs.findIndex(job => job.id === jobId);
  if (index < 0) return;
  const lbItems: LightboxItem[] = validJobs.map(job => {
    const folder = job.folder || textFolder;
    const inboxItem = folder === textFolder ? inboxMap.get(job.outputFile.toLowerCase()) : undefined;
    return {
      id: job.id,
      root: batch.workspaceRoot,
      folder,
      filename: job.outputFile,
      url: jobImageUrl(batch, job),
      label: `${folder} / ${job.outputFile}`,
      rating: inboxItem?.rating,
      promotedFolder: inboxItem?.promotedFolder,
      canRate: true,
      canDelete: true,
    };
  });
  openLightbox(lbItems, index);
}

async function retrySingleJob(batchId: string, jobId: string) {
  retryingJobId.value = jobId;
  try {
    await controlBatch(batchId, "retry-job", { jobId });
    pushToast({ kind: "info", text: "已重新加入执行队列" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    retryingJobId.value = null;
  }
}

const rawPlaceholder = `每行输入一条提示词，或粘贴 JSON 数组：\n\n["提示词1", {"prompt": "提示词2", "width": 1024, "height": 1536, "seed": 42}]`;

watch(schema, s => {
  if (s && !Object.keys(params.value).length) params.value = defaultParams(s);
}, { immediate: true });

watch([sysRecipes, bootstrap], () => {
  if (!systemPrompt.value && sysRecipes.value.length) {
    const def = sysRecipes.value.find(r => r.isDefault) || sysRecipes.value[0]!;
    selectedSysId.value = def.id;
    systemPrompt.value = def.prompt;
  } else if (!systemPrompt.value && bootstrap.value?.defaultSystemPrompt) {
    systemPrompt.value = bootstrap.value.defaultSystemPrompt;
  }
}, { immediate: true });

watch(reuseDraft, draft => {
  if (draft && draft.targetTab === "create") {
    subTab.value = "single";
    singlePrompt.value = draft.prompt;
    if (draft.width && draft.height) sizeVal.value = `${draft.width}x${draft.height}`;
    if (draft.seed !== undefined && draft.seed !== null) seedText.value = String(draft.seed);
    if (draft.params && schema.value) params.value = { ...defaultParams(schema.value), ...draft.params };
    consumeReuseDraft();
    pushToast({ kind: "info", text: "已载入该图片的 Krea2 提示词与参数" });
  }
}, { immediate: true });

watch(singlePrompt, val => localStorage.setItem("avatarStudio.krea.single", val));
watch(rawBatch, val => localStorage.setItem("avatarStudio.krea.batch", val));
watch(requirement, val => localStorage.setItem("avatarStudio.ai.req", val));
watch(sizeVal, val => localStorage.setItem("avatarStudio.krea.size", val));
watch(filename, val => localStorage.setItem("avatarStudio.krea.filename", val));

let lastDraftLen = 0;
watch(() => draftStream.value.prompts, prompts => {
  if (prompts.length && prompts.length !== lastDraftLen) {
    lastDraftLen = prompts.length;
    const rows: KreaEntryRow[] = prompts.map((p, i) => ({ id: `ai-${i}`, prompt: p }));
    batchRows.value = rows;
    rawBatch.value = serializeBatchRows(rows);
  }
  if (!prompts.length) lastDraftLen = 0;
});

function switchBatchEditor(mode: "table" | "raw") {
  if (mode === batchEditorMode.value) return;
  if (mode === "table") {
    try {
      const parsed = parseRawBatchInput(rawBatch.value);
      batchRows.value = parsed.length ? parsed : [{ id: "row-0", prompt: "" }];
      batchEditorMode.value = "table";
    } catch (error) {
      pushToast({ kind: "error", text: `JSON 解析失败，请先修正格式：${error instanceof Error ? error.message : ""}` });
    }
  } else {
    rawBatch.value = serializeBatchRows(batchRows.value);
    batchEditorMode.value = "raw";
  }
}

function updateRow(index: number, patch: Partial<KreaEntryRow>) {
  const next = batchRows.value.map((r, i) => (i === index ? { ...r, ...patch } : r));
  batchRows.value = next;
  rawBatch.value = serializeBatchRows(next);
}

function onRowSizeChange(index: number, val: string) {
  if (!val) updateRow(index, { width: undefined, height: undefined });
  else {
    const [w, h] = val.split("x").map(Number);
    updateRow(index, { width: w, height: h });
  }
}

function onRowSeedInput(index: number, val: string) {
  const v = val.trim();
  updateRow(index, { seed: v ? Number(v) : undefined });
}

function removeRow(index: number) {
  const next = batchRows.value.filter((_, i) => i !== index);
  batchRows.value = next;
  rawBatch.value = serializeBatchRows(next);
}

function addRow() {
  batchRows.value = [...batchRows.value, { id: `row-${Date.now()}`, prompt: "" }];
}

function fillExample() {
  const example = JSON.stringify(
    [
      "晨雾中的松林，柔和侧逆光，电影级自然光影",
      { prompt: "日落时分的山间湖泊，远景雪山倒影", filename: "湖泊_{序号}", width: 1280, height: 720, seed: 42 },
    ],
    null,
    2,
  );
  rawBatch.value = example;
  batchRows.value = parseRawBatchInput(example);
}

function applyKreaRecipe(id: string) {
  selectedRecipeId.value = id;
  const rec = kreaRecipes.value.find(r => r.id === id);
  if (!rec) return;
  singlePrompt.value = rec.prompt;
  if (rec.defaultFilename) filename.value = rec.defaultFilename;
  if (rec.defaultWidth && rec.defaultHeight) sizeVal.value = `${rec.defaultWidth}x${rec.defaultHeight}`;
  if (rec.params && schema.value) params.value = { ...defaultParams(schema.value), ...rec.params };
}

function onRequirementInput(val: string) {
  requirement.value = val;
  const m = val.match(/(\d+)\s*(?:个|位|张|条|种|幅)/);
  if (m) draftCount.value = Math.min(100, Math.max(1, Number(m[1])));
}

function onSelectSysRecipe(id: string) {
  selectedSysId.value = id;
  const r = sysRecipes.value.find(item => item.id === id);
  if (r) systemPrompt.value = r.prompt;
}

const parsedJobs = computed(() => {
  if (subTab.value === "single") {
    const p = singlePrompt.value.trim();
    return { ok: true, items: p ? [p] : [], error: null as string | null };
  }
  try {
    const rows = batchEditorMode.value === "table" ? batchRows.value.filter(r => r.prompt.trim()) : parseRawBatchInput(rawBatch.value);
    const items = rows.map(r => {
      const hasExtra = r.filename || r.width || r.height || r.seed !== undefined;
      if (!hasExtra) return r.prompt;
      return {
        prompt: r.prompt,
        ...(r.filename ? { filename: r.filename } : {}),
        ...(r.width && r.height ? { width: r.width, height: r.height } : {}),
        ...(r.seed !== undefined ? { seed: r.seed } : {}),
      };
    });
    return { ok: true, items, error: null as string | null };
  } catch (error) {
    return { ok: false, items: [], error: error instanceof Error ? error.message : "批量格式错误" };
  }
});

const width = computed(() => Number(sizeVal.value.split("x")[0]) || 1024);
const height = computed(() => Number(sizeVal.value.split("x")[1]) || 1024);

const filenameCheck = computed(() => {
  try {
    const out = previewOutputName(filename.value.replaceAll("{序号}", "001"), textFolder);
    return { ok: true as const, preview: `${textFolder}/${out}` };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "文件名无效" };
  }
});

const seedCheck = computed(() => {
  if (!seedText.value.trim()) return { ok: true as const, value: null as number | null };
  const n = Number(seedText.value.trim());
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const groupedSizes = computed(() => {
  const all = bootstrap.value?.sizes || [[1024, 1024]];
  return [
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖图", items: all.filter(([w, h]) => w < h) },
    { label: "横图", items: all.filter(([w, h]) => w > h) },
  ];
});

const totalTasks = computed(() => parsedJobs.value.items.length * variations.value);
const canGenerate = computed(() =>
  !submitting.value
  && subTab.value !== "draft"
  && Boolean(currentRoot.value)
  && parsedJobs.value.ok
  && parsedJobs.value.items.length > 0
  && filenameCheck.value.ok
  && seedCheck.value.ok,
);

const submitText = computed(() => {
  if (submitting.value) return "正在加入队列…";
  if (totalTasks.value > 1 && approvalPolicy.value === "first") return `加入队列（首张审核 · ${totalTasks.value} 张）`;
  return `加入执行队列（${totalTasks.value} 张）`;
});

async function handleSaveKreaRecipe() {
  if (!singlePrompt.value.trim()) return;
  const current = kreaRecipes.value.find(r => r.id === selectedRecipeId.value);
  const res = await ElMessageBox.prompt("输入 Krea2 提示词配方名称：", "保存配方", {
    inputValue: current?.name || "",
    confirmButtonText: "保存",
    cancelButtonText: "取消",
  }).catch(() => null);
  const name = res?.value?.trim();
  if (!name) return;
  try {
    const saved = await studioApi.saveRecipe({
      name,
      scope: "krea",
      prompt: singlePrompt.value,
      negative: "",
      defaultFilename: filename.value,
      defaultWidth: width.value,
      defaultHeight: height.value,
      params: params.value,
    });
    setRecipes(saved.recipes);
    selectedRecipeId.value = saved.saved.id;
    pushToast({ kind: "success", text: `已保存 Krea2 配方「${name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handleSaveSystemPrompt() {
  const current = sysRecipes.value.find(r => r.id === selectedSysId.value);
  const res = await ElMessageBox.prompt("输入系统提示词名称：", "保存系统提示词", {
    inputValue: current?.name || "自定义系统提示词",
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
      isDefault: true,
    });
    setRecipes(saved.recipes);
    selectedSysId.value = saved.saved.id;
    pushToast({ kind: "success", text: `已保存并设为默认系统提示词「${name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handleImportFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const raw = (await file.text()).trim();
    if (!raw) throw new Error("文件为空");
    const parsed = parseRawBatchInput(raw);
    rawBatch.value = raw;
    batchRows.value = parsed;
    pushToast({ kind: "success", text: `已导入 ${parsed.length} 条提示词` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : "导入失败" });
  }
}

async function handleStartDraft() {
  if (!requirement.value.trim()) {
    pushToast({ kind: "error", text: "请先填写生图要求" });
    return;
  }
  if (rawBatch.value.trim()) {
    const ok = await ElMessageBox.confirm("开始新的 AI 起草会替换当前批量区内容，继续吗？", "确认替换", {
      confirmButtonText: "继续",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
    if (!ok) return;
  }
  try {
    await startAiDraft(requirement.value.trim(), draftCount.value, systemPrompt.value);
  } catch {
    // 错误已在 context 中展示
  }
}

async function handleSubmitKrea() {
  if (!parsedJobs.value.ok || !parsedJobs.value.items.length) return;
  const isSingleMode = subTab.value === "single";
  submitting.value = true;
  try {
    const batch = await enqueueBatch({
      mode: "krea",
      resourceId: scan.value?.id,
      root: currentRoot.value,
      jobs: parsedJobs.value.items,
      width: width.value,
      height: height.value,
      filename: filename.value,
      seed: seedCheck.value.value,
      variations: variations.value,
      approvalPolicy: approvalPolicy.value,
      params: params.value,
    });
    if (isSingleMode) {
      trackedSingleBatchId.value = batch.id;
      lastSubmittedSingleBatch.value = batches.value.some(b => b.id === batch.id) ? null : batch;
      writeStoredSingleBatch(batch.workspaceRoot, batch.id);
      void nextTick(() => {
        singleResultRef.value?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
    pushToast({ kind: "success", text: `已将 ${parsedJobs.value.items.length * variations.value} 张 Krea2 任务加入队列` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submitting.value = false;
  }
}
</script>

<style lang="scss" scoped>
.batchToolbarRight {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.recipePickRow {
  display: flex;
  gap: 8px;
  align-items: center;

  .recipeSelect {
    max-width: 320px;
  }
}

.promptFill {
  flex: 1;
}

.singleTextarea {
  min-height: 340px;
  font-size: 14px;
  line-height: 1.8;

  &.compact {
    min-height: 148px;
  }
}

.singleResultCard {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .singleResultHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;

    .singleResultMeta,
    .singleResultActions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
  }

  .singleProgressBox {
    display: flex;
    flex-direction: column;
    gap: 6px;

    .singleProgressText {
      font-size: 12px;
    }
  }

  .singleResultSolo {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .soloPreviewStage {
      position: relative;
      min-height: 240px;
      max-height: 480px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgImage);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;

      .soloPreviewImg {
        max-width: 100%;
        max-height: 460px;
        object-fit: contain;
        display: block;
        cursor: zoom-in;

        &.liveSamplingImg {
          cursor: default;
        }
      }

      .livePreviewBadge {
        left: 10px;
        top: 10px;
      }

      .singleStatusPlaceholder {
        padding: 32px 20px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        text-align: center;

        .singleErrorMsg {
          max-width: 560px;
          font-size: 12px;
          overflow-wrap: anywhere;
        }
      }
    }

    .soloFootBar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;

      .soloFootInfo {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        flex-wrap: wrap;
        font-size: 12px;

        .soloFileName {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }
    }
  }

  .singleResultGrid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 12px;

    .singleResultTile {
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);
      overflow: hidden;
      display: flex;
      flex-direction: column;

      .tileThumbWrap {
        position: relative;
        aspect-ratio: 1 / 1;
        background: var(--studioBgImage);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;

        &.clickable {
          cursor: zoom-in;
        }

        .tileImg {
          width: 100%;
          height: 100%;
          object-fit: contain;
          display: block;
        }

        .tileSeqBadge {
          left: 8px;
          top: 8px;
        }

        .livePreviewBadge {
          left: auto;
          right: 8px;
          top: 8px;
        }

        .tilePlaceholder {
          padding: 14px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-align: center;
          font-size: 12px;

          .tileErrorMsg {
            font-size: 11.5px;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
            overflow-wrap: anywhere;
          }
        }
      }

      .tileFoot {
        padding: 8px 10px;
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11.5px;

        .tileFilename {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }
    }
  }
}

.rawTextarea {
  min-height: 420px;
  font-size: 13px;
  line-height: 1.75;
}

.tableRowsWrap {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .tableRowsHead {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .rowSizeSelect {
    width: 122px;
    height: 26px;
    font-size: 12px;
  }

  .rowSeedInput {
    width: 110px;
    height: 26px;
    font-size: 12px;
  }

  .rowFilenameInput {
    width: 130px;
    height: 26px;
    font-size: 12px;
  }
}

.draftStage {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 900px;

  .sysPromptCard {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .sysPromptHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;

      .sysSelectGroup {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 1;

        .sysTitle {
          font-weight: 600;
          font-size: 12.5px;
          white-space: nowrap;
        }

        .sysSelect {
          max-width: 280px;
        }
      }

      .sysActionGroup {
        display: flex;
        gap: 6px;
      }
    }
  }

  .draftStatusCard {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .draftStatusHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;

      .draftStatusActions {
        display: flex;
        gap: 6px;
      }
    }

    .draftPreviewList {
      max-height: 240px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;

      .draftPreviewItem {
        padding: 6px 9px;
        border-radius: var(--studioRadiusSm);
        background: var(--studioBgElevated);
        font-size: 12px;
        line-height: 1.5;

        .draftIdxTag {
          margin-right: 6px;
        }
      }
    }
  }
}

.hintParagraph {
  margin: 0;
}

.kreaFooterSummary {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
}
</style>
