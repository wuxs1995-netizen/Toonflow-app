<template>
  <div class="splitView" :class="{ drawerClosed: !drawerOpen }">
    <div class="canvasPane">
      <div class="toolbar storyboardTopbar">
        <div class="topbarTitle">
          <icon-movie :size="15" />
          <strong>分镜创作</strong>
          <span class="studioTag info num">{{ shots.length }} 镜</span>
        </div>

        <div class="topbarRight">
          <button
            type="button"
            class="studioBtn btnSm"
            :title="bootstrap?.aiConfig.endpoint || '配置提示词生成器 API 与模型'"
            @click="openAiConfigModal"
          >
            <span class="aiDot" :class="bootstrap?.aiKeyConfigured ? 'ready' : 'missing'" />
            <span class="mono aiModelLabel">{{ bootstrap?.aiConfig.model || "未配置模型" }}</span>
            <icon-settings :size="13" />
            API 配置
          </button>

          <button
            type="button"
            class="studioBtn btnSm"
            :title="drawerOpen ? '折叠右侧参数面板' : '展开右侧参数面板'"
            @click="drawerOpen = !drawerOpen"
          >
            <icon-layout-sidebar-right-collapse v-if="drawerOpen" :size="14" />
            <icon-layout-sidebar-right-expand v-else :size="14" />
            {{ drawerOpen ? "" : "生成参数" }}
          </button>
        </div>
      </div>

      <div class="storyboardScroll">
        <section class="cardPanel storySection">
          <div class="sectionHead">
            <div class="sectionTitleGroup">
              <strong>1. 输入脚本文本，生成分镜提示词</strong>
              <span class="mutedText num">{{ scriptText.length }} / 8000</span>
            </div>
            <div class="sectionActions">
              <div class="segmented" role="group" aria-label="分镜数量方式">
                <button type="button" :class="{ active: countMode === 'auto' }" @click="countMode = 'auto'">
                  自动拆镜
                </button>
                <button type="button" :class="{ active: countMode === 'fixed' }" @click="countMode = 'fixed'">
                  指定镜数
                </button>
              </div>
              <input
                v-if="countMode === 'fixed'"
                v-model.number="shotCount"
                class="studioInput num countInput"
                type="number"
                min="1"
                max="30"
                @change="shotCount = Math.min(30, Math.max(1, Math.round(shotCount || 4)))"
              />
              <button type="button" class="studioBtn btnSm" @click="showSysPrompt = !showSysPrompt">
                {{ showSysPrompt ? "收起系统词" : "分镜系统词" }}
              </button>
            </div>
          </div>

          <textarea
            v-model="scriptText"
            class="studioTextarea scriptTextarea"
            maxlength="8000"
            :readonly="generatingPrompts"
            placeholder="输入故事、剧情段落或镜头设想。例如：雨夜街角咖啡馆，少女推门而入，收起透明雨伞坐到窗边，端起热拿铁望着窗外车流若有所思，随后收到一条手机消息露出微笑…"
          />

          <div class="stylePresetRow">
            <div class="stylePresetHead">
              <span class="fieldLabelText">画面风格预设</span>
              <span class="mutedText">{{ currentStylePresetDesc }}</span>
            </div>
            <div class="stylePresetChips" role="group" aria-label="画面风格预设">
              <button
                v-for="preset in storyboardStylePresets"
                :key="preset.id"
                type="button"
                class="studioChip"
                :class="{ active: stylePresetId === preset.id }"
                :title="preset.shortDesc"
                @click="stylePresetId = preset.id"
              >
                {{ preset.label }}
              </button>
            </div>
            <input
              v-if="stylePresetId === 'custom'"
              v-model="customStyleText"
              class="studioInput customStyleInput"
              maxlength="400"
              placeholder="输入自定义画面与拍摄风格，例如：第一人称手机手持跟拍、夜店霓虹光斑、王家卫抽帧复古质感…"
            />
          </div>

          <div v-if="showSysPrompt" class="sysPromptBox">
            <div class="sysPromptHeader">
              <div class="sysPromptTitle">
                <span class="mutedText">分镜提示词系统指令（针对 Qwen 参考图分镜优化）</span>
                <span v-if="isUsingCustomDefaultSys" class="studioTag accent">已设自定义默认</span>
              </div>
              <div class="sysPromptBtns">
                <select
                  class="studioSelect sysRecipeSelect"
                  :value="selectedSysRecipeId"
                  @change="applySysRecipe(($event.target as HTMLSelectElement).value)"
                >
                  <option value="">
                    {{ isUsingCustomDefaultSys ? "默认分镜系统词（自定义）" : "默认分镜系统词（内置）" }}
                  </option>
                  <option v-for="r in sysRecipes" :key="r.id" :value="r.id">{{ r.name }}</option>
                </select>
                <button
                  type="button"
                  class="studioBtn btnSm btnPrimary"
                  :disabled="savingDefaultSysPrompt || !systemPrompt.trim() || (isUsingCustomDefaultSys && isCurrentSysDefault)"
                  title="将当前分镜系统提示词保存为默认提示词"
                  @click="saveDefaultSysPrompt"
                >
                  <icon-star-filled v-if="isUsingCustomDefaultSys && isCurrentSysDefault" :size="12" />
                  <icon-device-floppy v-else :size="12" />
                  {{ savingDefaultSysPrompt ? "保存中…" : (isUsingCustomDefaultSys && isCurrentSysDefault ? "已是默认" : "设为默认") }}
                </button>
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="savingDefaultSysPrompt"
                  @click="resetSysPrompt"
                >
                  {{ isUsingCustomDefaultSys ? "恢复内置默认" : "恢复默认" }}
                </button>
                <button type="button" class="studioBtn btnSm" @click="saveSysPromptRecipe">
                  <icon-device-floppy :size="12" />
                  存为配方
                </button>
              </div>
            </div>
            <textarea v-model="systemPrompt" class="studioTextarea" rows="6" />
          </div>

          <div class="scriptFooter">
            <span v-if="generatingPrompts" class="mutedText num">
              正在生成分镜提示词… 已耗时 {{ formatDuration(promptGenElapsedMs) }}
            </span>
            <span v-else-if="promptError" class="errorText">
              {{ promptError }}<template v-if="lastPromptDurationMs !== null">（耗时 {{ formatDuration(lastPromptDurationMs) }}）</template>
            </span>
            <span v-else-if="lastPromptDurationMs !== null" class="mutedText num">
              上次生成分镜提示词耗时 {{ formatDuration(lastPromptDurationMs) }}，生成后可逐镜微调。
            </span>
            <span v-else class="mutedText">
              调用提示词生成器 API 生成 Qwen 分镜正向提示词，生成后可逐镜微调。
            </span>
            <div class="scriptBtns">
              <button v-if="generatingPrompts" type="button" class="studioBtn btnDanger" @click="stopGeneratePrompts">
                <icon-player-stop :size="13" />
                停止生成
              </button>
              <button
                v-else
                type="button"
                class="studioBtn btnPrimary"
                :disabled="!scriptText.trim() || scriptText.length > 8000"
                @click="handleGeneratePrompts"
              >
                <icon-wand :size="14" />
                {{ shots.length ? "重新生成分镜提示词" : "生成分镜提示词" }}
              </button>
            </div>
          </div>
        </section>

        <section
          class="cardPanel storySection sharedDropSection"
          :class="{ dropActive: sharedDragOver }"
          @dragover="onSharedDragOver"
          @dragleave="onSharedDragLeave"
          @drop="onSharedDrop"
        >
          <div class="sectionHead">
            <div class="sectionTitleGroup">
              <strong>2. 整组共用参考图（1–3 张）</strong>
              <span class="mutedText num">{{ sharedRefs.length }} / 3 · 支持人物库选图、点击或拖拽本地图片上传</span>
            </div>
            <div class="sectionActions">
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="sharedRefs.length >= 3 || submitting || checkingUpload"
                @click="openPickerForShared(sharedRefs.length)"
              >
                <icon-photo-plus :size="13" />
                从人物库选图
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="sharedRefs.length >= 3 || submitting || checkingUpload"
                @click="triggerUploadForShared(sharedRefs.length)"
              >
                <icon-upload :size="13" />
                本地上传
              </button>
            </div>
          </div>

          <div v-if="!sharedRefs.length" class="emptyRefHint">
            <span class="mutedText">
              {{ sharedDragOver
                ? "松开鼠标上传参考图（最多 3 张）"
                : "请添加或直接拖拽 1 至 3 张参考图至此（例如图 1 为主角人物图，图 2、图 3 可选场景或服装参考）。单个分镜可在下方按需替换。" }}
            </span>
          </div>

          <div v-else class="refSlotRow">
            <div
              v-for="(item, idx) in sharedRefs"
              :key="item.id"
              class="refSlotCard"
              :class="{ slotDropActive: sharedDragSlot === idx }"
              @dragover.stop="onSharedSlotDragOver($event, idx)"
              @dragleave="onSharedSlotDragLeave($event, idx)"
              @drop.stop="onSharedSlotDrop($event, idx)"
            >
              <img :src="refThumbUrl(item)" :alt="refDisplayName(item)" class="refThumb" />
              <div class="refSlotInfo">
                <div class="refSlotHead">
                  <strong>图 {{ idx + 1 }}</strong>
                  <span class="studioTag">{{ item.kind === "workspace" ? "人物库" : "本地上传" }}</span>
                </div>
                <span class="mutedText mono refName" :title="refDisplayName(item)">{{ refDisplayName(item) }}</span>
                <div class="refSlotOps">
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="submitting || checkingUpload"
                    title="从人物库替换"
                    @click="openPickerForShared(idx)"
                  >
                    <icon-photo :size="12" />
                    换库图
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="submitting || checkingUpload"
                    title="上传本地图替换"
                    @click="triggerUploadForShared(idx)"
                  >
                    <icon-replace :size="12" />
                    换本地
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="submitting"
                    title="移除参考图"
                    aria-label="移除参考图"
                    @click="removeSharedRef(idx)"
                  >
                    <icon-x :size="13" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="cardPanel storySection">
          <div class="sectionHead">
            <div class="sectionTitleGroup">
              <strong>3. 分镜提示词列表</strong>
              <span class="mutedText">每镜独立走 QwenEdit 工作流渲染，可逐镜修改提示词或替换参考图</span>
            </div>
            <div class="sectionActions">
              <button type="button" class="studioBtn btnSm btnPrimary" @click="addShot()">
                <icon-plus :size="13" />
                添加分镜
              </button>
              <button
                v-if="shots.length > 0"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="clearShots"
              >
                清空列表
              </button>
            </div>
          </div>

          <div v-if="!shots.length" class="emptyShotHint">
            <span class="mutedText">
              上方输入脚本文本并点击「生成分镜提示词」，或点击「添加分镜」手动编写分镜。
            </span>
          </div>

          <div v-else class="shotList">
            <article
              v-for="(shot, idx) in shots"
              :key="shot.id"
              class="shotCard"
              :class="{ shotDropActive: shotDragId === shot.id }"
              @dragover="onShotDragOver($event, shot.id)"
              @dragleave="onShotDragLeave($event, shot.id)"
              @drop="onShotDrop($event, shot.id)"
            >
              <div class="shotHead">
                <div class="shotHeadLeft">
                  <span class="studioTag accent num">第 {{ String(idx + 1).padStart(2, "0") }} 镜</span>
                  <span class="mutedText num">{{ shot.prompt.length }} 字</span>
                  <span v-if="shot.customRefs !== null" class="studioTag warn">
                    自定义参考图 ({{ shot.customRefs.length }}/3)
                  </span>
                  <span v-else class="mutedText">
                    沿用整组参考图 ({{ sharedRefs.length }} 张)
                  </span>
                </div>

                <div class="shotHeadOps">
                  <button
                    v-if="shot.customRefs === null"
                    type="button"
                    class="studioBtn btnSm"
                    @click="enableCustomRefs(shot.id)"
                  >
                    <icon-replace :size="12" />
                    替换本镜参考图
                  </button>
                  <button
                    v-else
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    @click="resetShotRefs(shot.id)"
                  >
                    <icon-arrow-back-up :size="12" />
                    恢复沿用整组
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="idx === 0"
                    title="上移分镜"
                    aria-label="上移分镜"
                    @click="moveShot(idx, -1)"
                  >
                    <icon-arrow-up :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="idx === shots.length - 1"
                    title="下移分镜"
                    aria-label="下移分镜"
                    @click="moveShot(idx, 1)"
                  >
                    <icon-arrow-down :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    title="删除分镜"
                    aria-label="删除分镜"
                    @click="removeShot(shot.id)"
                  >
                    <icon-trash :size="13" />
                  </button>
                </div>
              </div>

              <textarea
                v-model="shot.prompt"
                class="studioTextarea shotPromptInput"
                rows="3"
                placeholder="输入该分镜的 QwenEdit 正向画面提示词（景别、机位、动作神态、服装场景、光线等）…"
              />

              <div v-if="shot.customRefs !== null" class="shotCustomRefBar">
                <div class="shotRefChips">
                  <div v-for="(item, rIdx) in shot.customRefs" :key="item.id" class="miniRefChip">
                    <img :src="refThumbUrl(item)" :alt="refDisplayName(item)" />
                    <span class="mono miniRefName" :title="refDisplayName(item)">图{{ rIdx + 1 }} · {{ refDisplayName(item) }}</span>
                    <button
                      type="button"
                      class="miniRefRemove"
                      title="移除此参考图"
                      aria-label="移除此参考图"
                      @click="removeShotRef(shot.id, rIdx)"
                    >
                      <icon-x :size="12" />
                    </button>
                  </div>
                </div>
                <div class="shotRefBtns">
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="shot.customRefs.length >= 3 || submitting || checkingUpload"
                    @click="openPickerForShot(shot.id, shot.customRefs.length)"
                  >
                    <icon-photo-plus :size="12" />
                    人物库
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="shot.customRefs.length >= 3 || submitting || checkingUpload"
                    @click="triggerUploadForShot(shot.id, shot.customRefs.length)"
                  >
                    <icon-upload :size="12" />
                    上传
                  </button>
                </div>
              </div>
              <span v-if="shot.customRefs !== null && !shot.customRefs.length" class="errorText">
                该镜已开启自定义参考图，请至少添加 1 张参考图或点击「恢复沿用整组」
              </span>
            </article>
          </div>
        </section>

        <storyboardResults
          :activeBatchId="activeBatchId"
          :scriptText="scriptText"
          :defaultStylePresetId="stylePresetId"
          :defaultCustomStyle="customStyleText"
          @update:activeBatchId="activeBatchId = $event"
        />
      </div>
    </div>

    <aside v-if="drawerOpen" class="rightDrawer">
      <div class="drawerHeader">
        <span>QwenEdit 分镜渲染</span>
        <span class="studioTag accent num">{{ shots.length }} 镜</span>
      </div>

      <div class="drawerScroll">
        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>保存到人物目录</span>
            <span class="mutedText">在其下新建文件夹</span>
          </div>
          <select v-model="parentFolder" class="studioSelect" @change="parentFolderLocked = true">
            <option v-for="opt in characterFolderOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>新建分镜文件夹名</span>
            <button type="button" class="studioBtn btnSm btnGhost" @click="subfolderName = '分镜_{时间}'">
              默认
            </button>
          </div>
          <input v-model="subfolderName" class="studioInput mono" placeholder="例如：分镜_{时间} 或 第一幕" />
          <div class="tokenRow">
            <button type="button" class="studioChip" @click="subfolderName += '{时间}'">+ 时间</button>
          </div>
          <span v-if="folderCheck.ok" class="mutedText mono pathPreview">
            保存至：{{ folderCheck.preview }}
          </span>
          <span v-else class="errorText">{{ folderCheck.message }}</span>
        </div>

        <div class="collapsible">
          <button type="button" class="collapsibleHead" @click="showNeg = !showNeg">
            <span>反向提示词</span>
            <span class="mutedText">{{ negative.trim() ? `${negative.length} 字` : "未填写" }}</span>
          </button>
          <div v-if="showNeg" class="collapsibleBody">
            <textarea v-model="negative" class="studioTextarea" rows="4" placeholder="填写需要避免的特征，可留空" />
          </div>
        </div>

        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">输出尺寸</span>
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

        <div class="fieldGroup">
          <span class="fieldLabel">起始种子（留空随机，顺延分配）</span>
          <input v-model="seedText" class="studioInput mono" placeholder="随机" />
          <span v-if="!seedCheck.ok" class="errorText">{{ seedCheck.message }}</span>
        </div>

        <paramsForm v-if="qwenSchema" :schema="qwenSchema" :values="params" @change="params = $event" />
      </div>

      <div class="drawerFooter">
        <div class="footerSummary">
          <strong class="num">共 {{ validShotCount }} 镜 · {{ width }}×{{ height }} PNG</strong>
          <span class="mutedText">Qwen 2.1 Edit</span>
        </div>
        <span v-if="submitBlockReason" class="errorText">{{ submitBlockReason }}</span>
        <button
          type="button"
          class="studioBtn btnPrimary btnLg submitBtn"
          :disabled="!canSubmit"
          @click="handleSubmitStoryboard"
        >
          <icon-sparkles v-if="submitting" :size="15" />
          <icon-player-play v-else :size="15" />
          {{ submitButtonText }}
        </button>
      </div>
    </aside>

    <input
      ref="uploadInputRef"
      type="file"
      hidden
      accept="image/png,image/jpeg,image/webp"
      @change="handleUploadChange"
    />

    <workspaceImagePicker
      :open="pickerOpen"
      @close="pickerOpen = false"
      @select="handleWorkspacePicked"
    />

    <div v-if="aiModalOpen" class="modalBackdrop" role="dialog" aria-modal="true" aria-label="配置提示词生成器 API 与模型" @click="aiModalOpen = false">
      <form class="modalBox aiConfigModal" @click.stop @submit.prevent="handleSaveAiConfig">
        <div class="modalHead">
          <span>提示词生成器 API 与模型配置</span>
          <button type="button" class="studioBtn btnSm btnIcon btnGhost" aria-label="关闭" @click="aiModalOpen = false">
            <icon-x :size="16" />
          </button>
        </div>
        <div class="modalBody aiConfigBody">
          <span class="mutedText">与首页「提示词生成器」及「工作台设置」共享同一套 OpenAI 兼容配置。</span>

          <div class="fieldGroup">
            <span class="fieldLabel">Chat Completions 接口地址</span>
            <input v-model="aiForm.endpoint" class="studioInput mono" placeholder="https://api.openai.com/v1" />
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>模型名称</span>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="loadingModels || !aiForm.endpoint.trim()"
                @click="handleFetchModels"
              >
                <icon-refresh :size="12" :class="{ spin: loadingModels }" />
                {{ loadingModels ? "获取中…" : "获取模型" }}
              </button>
            </div>
            <input
              v-model="aiForm.model"
              class="studioInput mono"
              list="storyboardAiModels"
              placeholder="输入或选择模型 ID"
            />
            <datalist id="storyboardAiModels">
              <option v-for="m in remoteModels" :key="m" :value="m" />
            </datalist>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>API Key（留空保留已保存密钥）</span>
              <button type="button" class="studioBtn btnSm btnGhost" @click="handleClearAiKey">清除自定义 Key</button>
            </div>
            <input
              v-model="aiForm.apiKey"
              class="studioInput mono"
              type="password"
              autocomplete="off"
              placeholder="输入新密钥以覆盖保存"
            />
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">Temperature ({{ aiForm.temperature.toFixed(2) }})</span>
            <input v-model.number="aiForm.temperature" type="range" min="0" max="1.5" step="0.05" class="tempRange" />
          </div>
        </div>
        <div class="modalFoot">
          <button type="button" class="studioBtn" @click="aiModalOpen = false">取消</button>
          <button type="submit" class="studioBtn btnPrimary" :disabled="savingAi">
            <icon-device-floppy :size="14" />
            {{ savingAi ? "保存中…" : "保存配置" }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconArrowBackUp,
  IconArrowDown,
  IconArrowUp,
  IconDeviceFloppy,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconMovie,
  IconPhoto,
  IconPhotoPlus,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconReplace,
  IconSettings,
  IconSparkles,
  IconStarFilled,
  IconTrash,
  IconUpload,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { fileToBase64, studioApi } from "../api";
import paramsForm from "../components/paramsForm.vue";
import storyboardResults from "../components/storyboardResults.vue";
import workspaceImagePicker, { type PickedWorkspaceImage } from "../components/workspaceImagePicker.vue";
import { formatDuration } from "../naming";
import { resolveStylePreset, storyboardStylePresets } from "../stylePresets";
import type { ApprovalPolicy, WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";

type StoryboardRefItem =
  | { id: string; kind: "workspace"; folder: string; filename: string; url: string }
  | { id: string; kind: "upload"; file: File; previewUrl: string; filename: string };

interface StoryboardShotDraft {
  id: string;
  prompt: string;
  customRefs: StoryboardRefItem[] | null;
}

type RefSlotTarget =
  | { scope: "shared"; slotIdx: number }
  | { scope: "shot"; shotId: string; slotIdx: number };

const {
  bootstrap,
  scan,
  currentRoot,
  recipes,
  setRecipes,
  batches,
  enqueueBatch,
  applyBootstrap,
  applyAiProfile,
  pushToast,
} = useStudio();

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function defaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  return out;
}

function revokeRefItem(item: StoryboardRefItem) {
  if (item.kind === "upload") URL.revokeObjectURL(item.previewUrl);
}

function revokeRefList(list: StoryboardRefItem[] | null) {
  if (!list) return;
  for (const item of list) revokeRefItem(item);
}

function cloneRefList(list: StoryboardRefItem[]): StoryboardRefItem[] {
  return list.map(item =>
    item.kind === "upload"
      ? { id: makeId("ref"), kind: "upload", file: item.file, filename: item.filename, previewUrl: URL.createObjectURL(item.file) }
      : { ...item, id: makeId("ref") },
  );
}

const drawerOpen = ref(true);
const scriptText = ref(localStorage.getItem("avatarStudio.storyboard.script") || "");
const stylePresetId = ref(localStorage.getItem("avatarStudio.storyboard.stylePreset") || "none");
const customStyleText = ref(localStorage.getItem("avatarStudio.storyboard.customStyle") || "");
const countMode = ref<"auto" | "fixed">(localStorage.getItem("avatarStudio.storyboard.countMode") === "fixed" ? "fixed" : "auto");
const shotCount = ref(Number(localStorage.getItem("avatarStudio.storyboard.shotCount")) || 6);
const showSysPrompt = ref(false);
const selectedSysRecipeId = ref("");
const systemPrompt = ref("");
const savingDefaultSysPrompt = ref(false);
const generatingPrompts = ref(false);
const promptGenElapsedMs = ref(0);
const lastPromptDurationMs = ref<number | null>(null);
const promptError = ref("");
const promptAbort = shallowRef<AbortController>();
let promptTimer: number | null = null;

const sharedRefs = ref<StoryboardRefItem[]>([]);
const shots = ref<StoryboardShotDraft[]>([]);
const checkingUpload = ref(false);
const uploadInputRef = ref<HTMLInputElement | null>(null);
const pickerOpen = ref(false);
const sharedDragOver = ref(false);
const sharedDragSlot = ref<number | null>(null);
const shotDragId = ref<string | null>(null);
let activeRefTarget: RefSlotTarget | null = null;

const parentFolder = ref(".");
const parentFolderLocked = ref(false);
const subfolderName = ref(localStorage.getItem("avatarStudio.storyboard.subfolder") || "分镜_{时间}");
const negative = ref(localStorage.getItem("avatarStudio.storyboard.negative") ?? bootstrap.value?.defaults.negative ?? "");
const showNeg = ref(false);
const sizeVal = ref(localStorage.getItem("avatarStudio.storyboard.size") || "1280x720");
const seedText = ref("");
const approvalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const qwenSchema = computed(() => bootstrap.value?.workflows.qwen);
const params = ref<Record<string, boolean | number>>(defaultParams(qwenSchema.value));
const submitting = ref(false);

const aiModalOpen = ref(false);
const savingAi = ref(false);
const loadingModels = ref(false);
const remoteModels = ref<string[]>([]);
const aiForm = reactive({
  endpoint: "",
  model: "",
  temperature: 0.85,
  apiKey: "",
});

const activeBatchId = ref("");
const sysRecipes = computed(() => recipes.value.filter(r => r.scope === "ai_system"));
const savedDefaultSysPrompt = computed(() => bootstrap.value?.storyboardSystemPrompt ?? null);
const effectiveDefaultSysPrompt = computed(
  () => savedDefaultSysPrompt.value || bootstrap.value?.defaultStoryboardSystemPrompt || "",
);
const isUsingCustomDefaultSys = computed(() => Boolean(savedDefaultSysPrompt.value));
const isCurrentSysDefault = computed(
  () => Boolean(systemPrompt.value.trim()) && systemPrompt.value === effectiveDefaultSysPrompt.value,
);
const resolvedStyle = computed(() => resolveStylePreset(stylePresetId.value, customStyleText.value));
const currentStylePresetDesc = computed(() => {
  const found = storyboardStylePresets.find(p => p.id === stylePresetId.value);
  return found?.shortDesc ?? "";
});

watch(qwenSchema, s => {
  if (s && !Object.keys(params.value).length) params.value = defaultParams(s);
}, { immediate: true });

watch(bootstrap, data => {
  if (!data) return;
  if (!systemPrompt.value) {
    systemPrompt.value = data.storyboardSystemPrompt || data.defaultStoryboardSystemPrompt || "";
  }
  if (!negative.value && data.defaults.negative && localStorage.getItem("avatarStudio.storyboard.negative") === null) {
    negative.value = data.defaults.negative;
  }
}, { immediate: true });

watch(scriptText, val => localStorage.setItem("avatarStudio.storyboard.script", val));
watch(stylePresetId, val => localStorage.setItem("avatarStudio.storyboard.stylePreset", val));
watch(customStyleText, val => localStorage.setItem("avatarStudio.storyboard.customStyle", val));
watch(countMode, val => localStorage.setItem("avatarStudio.storyboard.countMode", val));
watch(shotCount, val => localStorage.setItem("avatarStudio.storyboard.shotCount", String(val)));
watch(subfolderName, val => localStorage.setItem("avatarStudio.storyboard.subfolder", val));
watch(negative, val => localStorage.setItem("avatarStudio.storyboard.negative", val));
watch(sizeVal, val => localStorage.setItem("avatarStudio.storyboard.size", val));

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

let lastWorkspaceRoot = "";
watch(scan, nextScan => {
  if (!nextScan) return;
  if (nextScan.root !== lastWorkspaceRoot) {
    lastWorkspaceRoot = nextScan.root;
    sharedRefs.value = sharedRefs.value.filter(item => item.kind !== "workspace");
    shots.value = shots.value.map(shot => (
      shot.customRefs ? { ...shot, customRefs: shot.customRefs.filter(item => item.kind !== "workspace") } : shot
    ));
    parentFolderLocked.value = false;
  }
  const available = new Set(characterFolderOptions.value.map(o => o.value));
  if (!available.has(parentFolder.value)) {
    parentFolder.value = characterFolderOptions.value[0]?.value ?? ".";
  }
}, { immediate: true });

const storyboardBatches = computed(() =>
  batches.value.filter(b => b.mode === "storyboard" && (!currentRoot.value || b.workspaceRoot === currentRoot.value)),
);

watch(storyboardBatches, list => {
  if (!list.length) {
    activeBatchId.value = "";
    return;
  }
  if (!activeBatchId.value || !list.some(b => b.id === activeBatchId.value)) {
    activeBatchId.value = list[0]!.id;
  }
}, { immediate: true });

const width = computed(() => Number(sizeVal.value.split("x")[0]) || 1280);
const height = computed(() => Number(sizeVal.value.split("x")[1]) || 720);

const groupedSizes = computed(() => {
  const all = bootstrap.value?.sizes || [[1280, 720], [1024, 1024]];
  return [
    { label: "横图（推荐分镜）", items: all.filter(([w, h]) => w > h) },
    { label: "正方形", items: all.filter(([w, h]) => w === h) },
    { label: "竖图", items: all.filter(([w, h]) => w < h) },
  ];
});

const seedCheck = computed(() => {
  if (!seedText.value.trim()) return { ok: true as const, value: null as number | null };
  const n = Number(seedText.value.trim());
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false as const, message: "种子需为非负整数", value: null };
  return { ok: true as const, value: n };
});

const folderCheck = computed(() => {
  const raw = subfolderName.value.trim();
  if (!raw) return { ok: false as const, message: "请输入新建分镜文件夹名" };
  const stamp = new Date().toLocaleString("sv-SE", { hour12: false }).replaceAll(":", "-");
  const rendered = raw.replaceAll("{时间}", stamp).trim();
  if (!rendered || rendered === ".studio-trash" || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(rendered)) {
    return { ok: false as const, message: "文件夹名不能包含路径或特殊符号" };
  }
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(rendered)) {
    return { ok: false as const, message: "该名称为系统保留名称，请更换" };
  }
  if (rendered.length > 100) return { ok: false as const, message: "文件夹名过长" };
  const rel = parentFolder.value === "." ? rendered : `${parentFolder.value}/${rendered}`;
  return { ok: true as const, preview: `${rel}/01.png` };
});

const validShotCount = computed(() => shots.value.filter(s => s.prompt.trim()).length);

const submitBlockReason = computed(() => {
  if (!currentRoot.value) return "请先加载一个工作区目录";
  if (!shots.value.length) return "";
  if (shots.value.some(s => !s.prompt.trim())) return "存在空的分镜提示词，请填写完整或删除该镜";
  for (let i = 0; i < shots.value.length; i++) {
    const s = shots.value[i]!;
    const refs = s.customRefs !== null ? s.customRefs : sharedRefs.value;
    if (!refs.length) return `第 ${String(i + 1).padStart(2, "0")} 镜缺少参考图，请先添加整组共用或本镜参考图`;
  }
  return "";
});

const canSubmit = computed(() =>
  !submitting.value
  && !checkingUpload.value
  && Boolean(currentRoot.value)
  && shots.value.length > 0
  && !submitBlockReason.value
  && folderCheck.value.ok
  && seedCheck.value.ok,
);

const submitButtonText = computed(() => {
  if (submitting.value) return "正在加入队列…";
  if (shots.value.length > 1 && approvalPolicy.value === "first") {
    return `生成分镜（首张审核 · 共 ${shots.value.length} 镜）`;
  }
  return `开始生成分镜（共 ${shots.value.length} 镜）`;
});

function refThumbUrl(item: StoryboardRefItem): string {
  return item.kind === "workspace" ? item.url : item.previewUrl;
}

function refDisplayName(item: StoryboardRefItem): string {
  if (item.kind === "upload") return item.filename;
  return item.folder === "." ? item.filename : `${item.folder}/${item.filename}`;
}

function applySysRecipe(id: string) {
  selectedSysRecipeId.value = id;
  if (!id) {
    systemPrompt.value = effectiveDefaultSysPrompt.value;
    return;
  }
  const found = sysRecipes.value.find(r => r.id === id);
  if (found) systemPrompt.value = found.prompt;
}

async function saveDefaultSysPrompt() {
  const content = systemPrompt.value;
  if (!content.trim() || savingDefaultSysPrompt.value) return;
  if (content.length > 16000) {
    pushToast({ kind: "error", text: "系统提示词不能超过 16000 个字符" });
    return;
  }
  savingDefaultSysPrompt.value = true;
  try {
    const updated = await studioApi.updateSettings({ storyboardSystemPrompt: content });
    applyBootstrap(updated);
    selectedSysRecipeId.value = "";
    pushToast({ kind: "success", text: "已设为默认分镜系统提示词" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingDefaultSysPrompt.value = false;
  }
}

async function resetSysPrompt() {
  if (isUsingCustomDefaultSys.value) {
    const ok = await ElMessageBox.confirm(
      "将清除自定义的默认分镜系统提示词，并恢复为系统内置默认提示词，确定继续？",
      "恢复内置默认",
      {
        confirmButtonText: "恢复内置默认",
        cancelButtonText: "取消",
        type: "warning",
      },
    ).then(() => true, () => false);
    if (!ok) return;
    savingDefaultSysPrompt.value = true;
    try {
      const updated = await studioApi.updateSettings({ storyboardSystemPrompt: null });
      applyBootstrap(updated);
      selectedSysRecipeId.value = "";
      systemPrompt.value = updated.defaultStoryboardSystemPrompt || "";
      pushToast({ kind: "info", text: "已恢复为系统内置默认分镜提示词" });
    } catch (error) {
      pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      savingDefaultSysPrompt.value = false;
    }
    return;
  }
  selectedSysRecipeId.value = "";
  systemPrompt.value = bootstrap.value?.defaultStoryboardSystemPrompt || "";
}

async function saveSysPromptRecipe() {
  if (!systemPrompt.value.trim()) return;
  const res = await ElMessageBox.prompt("输入分镜系统提示词配方名称：", "保存系统词配方", {
    inputValue: "分镜提示词系统指令",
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
      isDefault: false,
    });
    setRecipes(saved.recipes);
    selectedSysRecipeId.value = saved.saved.id;
    pushToast({ kind: "success", text: `已保存配方「${name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

function stopPromptTimer() {
  if (promptTimer !== null) {
    window.clearInterval(promptTimer);
    promptTimer = null;
  }
}

async function handleGeneratePrompts() {
  const requirement = scriptText.value.trim();
  if (generatingPrompts.value || !requirement) return;
  if (shots.value.length > 0) {
    const ok = await ElMessageBox.confirm("重新生成分镜提示词会替换当前分镜列表，确定继续？", "确认替换", {
      confirmButtonText: "继续生成",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
    if (!ok) return;
  }
  const controller = new AbortController();
  promptAbort.value = controller;
  generatingPrompts.value = true;
  promptError.value = "";
  const startedAt = performance.now();
  promptGenElapsedMs.value = 0;
  stopPromptTimer();
  promptTimer = window.setInterval(() => {
    promptGenElapsedMs.value = Math.round(performance.now() - startedAt);
  }, 100);
  try {
    const targetCount = countMode.value === "auto" ? 0 : Math.min(30, Math.max(1, Math.round(shotCount.value || 4)));
    const style = resolvedStyle.value;
    const styledRequirement = style.imagePrompt
      ? `【画面风格预设：${style.label}】\n每一条分镜提示词都必须贯彻以下视觉与拍摄风格：${style.imagePrompt}\n\n【剧情与分镜内容】\n${requirement}`
      : requirement;
    const { prompts } = await studioApi.generatePrompts(
      styledRequirement,
      targetCount,
      systemPrompt.value.trim() || effectiveDefaultSysPrompt.value,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    if (!prompts.length) throw new Error("未生成有效的分镜提示词，请重试");
    const elapsed = Math.round(performance.now() - startedAt);
    lastPromptDurationMs.value = elapsed;
    for (const shot of shots.value) revokeRefList(shot.customRefs);
    shots.value = prompts.map(p => ({
      id: makeId("shot"),
      prompt: p,
      customRefs: null,
    }));
    pushToast({ kind: "success", text: `已生成 ${prompts.length} 条分镜提示词（耗时 ${formatDuration(elapsed)}）` });
  } catch (error) {
    lastPromptDurationMs.value = Math.round(performance.now() - startedAt);
    if (!controller.signal.aborted) {
      promptError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    stopPromptTimer();
    if (promptAbort.value === controller) promptAbort.value = undefined;
    generatingPrompts.value = false;
  }
}

function stopGeneratePrompts() {
  promptAbort.value?.abort();
}

function openPickerForShared(slotIdx: number) {
  activeRefTarget = { scope: "shared", slotIdx };
  pickerOpen.value = true;
}

function openPickerForShot(shotId: string, slotIdx: number) {
  activeRefTarget = { scope: "shot", shotId, slotIdx };
  pickerOpen.value = true;
}

function triggerUploadForShared(slotIdx: number) {
  activeRefTarget = { scope: "shared", slotIdx };
  uploadInputRef.value?.click();
}

function triggerUploadForShot(shotId: string, slotIdx: number) {
  activeRefTarget = { scope: "shot", shotId, slotIdx };
  uploadInputRef.value?.click();
}

function putRefIntoTarget(target: RefSlotTarget, item: StoryboardRefItem) {
  if (target.scope === "shared") {
    const next = [...sharedRefs.value];
    const old = next[target.slotIdx];
    if (old) revokeRefItem(old);
    if (target.slotIdx < next.length) next[target.slotIdx] = item;
    else if (next.length < 3) next.push(item);
    sharedRefs.value = next;
    if (target.slotIdx === 0 && item.kind === "workspace" && !parentFolderLocked.value) {
      const top = item.folder === "." ? "." : item.folder.split("/")[0]!;
      if (characterFolderOptions.value.some(o => o.value === top)) {
        parentFolder.value = top;
      }
    }
    return;
  }
  const shot = shots.value.find(s => s.id === target.shotId);
  if (!shot) {
    revokeRefItem(item);
    return;
  }
  const current = shot.customRefs ?? [];
  const next = [...current];
  const old = next[target.slotIdx];
  if (old) revokeRefItem(old);
  if (target.slotIdx < next.length) next[target.slotIdx] = item;
  else if (next.length < 3) next.push(item);
  shot.customRefs = next;
}

function handleWorkspacePicked(picked: PickedWorkspaceImage) {
  if (!activeRefTarget) return;
  const target = activeRefTarget;
  activeRefTarget = null;
  putRefIntoTarget(target, {
    id: makeId("ref"),
    kind: "workspace",
    folder: picked.folder,
    filename: picked.filename,
    url: picked.url,
  });
}

async function validateUploadFile(file: File) {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) || (file.type && !/^image\/(png|jpeg|webp)$/.test(file.type))) {
    throw new Error("参考图仅支持 PNG、JPEG 和 WebP 格式");
  }
  if (file.size > 16 * 1024 * 1024) throw new Error("单张参考图不能超过 16 MB");
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error(`无法读取图片「${file.name}」，请重新选择`);
  }
}

async function addUploadedFiles(files: File[], target: RefSlotTarget) {
  if (!files.length || submitting.value || checkingUpload.value) return;
  const isReplace = target.scope === "shared"
    ? target.slotIdx < sharedRefs.value.length
    : (() => {
        const s = shots.value.find(item => item.id === target.shotId);
        return Boolean(s?.customRefs && target.slotIdx < s.customRefs.length);
      })();
  const currentCount = target.scope === "shared"
    ? sharedRefs.value.length
    : (shots.value.find(item => item.id === target.shotId)?.customRefs?.length ?? 0);
  const maxAccept = isReplace ? 1 : 3 - currentCount;
  if (maxAccept <= 0) {
    pushToast({ kind: "error", text: "最多只能添加 3 张参考图，可拖到已有参考图上进行替换" });
    return;
  }
  const batch = files.slice(0, maxAccept);
  if (files.length > maxAccept) {
    pushToast({ kind: "warn", text: `最多支持 3 张参考图，已自动选取前 ${maxAccept} 张` });
  }
  checkingUpload.value = true;
  try {
    await Promise.all(batch.map(validateUploadFile));
    batch.forEach((file, offset) => {
      const slotIdx = isReplace ? target.slotIdx : currentCount + offset;
      const nextTarget: RefSlotTarget = target.scope === "shared"
        ? { scope: "shared", slotIdx }
        : { scope: "shot", shotId: target.shotId, slotIdx };
      putRefIntoTarget(nextTarget, {
        id: makeId("ref"),
        kind: "upload",
        file,
        filename: file.name,
        previewUrl: URL.createObjectURL(file),
      });
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    checkingUpload.value = false;
  }
}

async function handleUploadChange(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  const target = activeRefTarget;
  activeRefTarget = null;
  if (!files.length || !target) return;
  await addUploadedFiles(files, target);
}

function hasFileTransfer(event: DragEvent): boolean {
  return Boolean(event.dataTransfer?.types.includes("Files"));
}

function isLeavingCurrentTarget(event: DragEvent): boolean {
  const current = event.currentTarget as HTMLElement | null;
  return !(current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget));
}

function onSharedDragOver(event: DragEvent) {
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  sharedDragOver.value = true;
}

function onSharedDragLeave(event: DragEvent) {
  if (!isLeavingCurrentTarget(event)) return;
  sharedDragOver.value = false;
  sharedDragSlot.value = null;
}

async function onSharedDrop(event: DragEvent) {
  sharedDragOver.value = false;
  sharedDragSlot.value = null;
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  const files = Array.from(event.dataTransfer?.files ?? []);
  await addUploadedFiles(files, { scope: "shared", slotIdx: sharedRefs.value.length });
}

function onSharedSlotDragOver(event: DragEvent, idx: number) {
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  sharedDragOver.value = false;
  sharedDragSlot.value = idx;
}

function onSharedSlotDragLeave(event: DragEvent, idx: number) {
  if (!isLeavingCurrentTarget(event)) return;
  if (sharedDragSlot.value === idx) sharedDragSlot.value = null;
}

async function onSharedSlotDrop(event: DragEvent, idx: number) {
  sharedDragOver.value = false;
  sharedDragSlot.value = null;
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  const files = Array.from(event.dataTransfer?.files ?? []);
  await addUploadedFiles(files.slice(0, 1), { scope: "shared", slotIdx: idx });
}

function onShotDragOver(event: DragEvent, shotId: string) {
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  shotDragId.value = shotId;
}

function onShotDragLeave(event: DragEvent, shotId: string) {
  if (!isLeavingCurrentTarget(event)) return;
  if (shotDragId.value === shotId) shotDragId.value = null;
}

async function onShotDrop(event: DragEvent, shotId: string) {
  if (shotDragId.value === shotId) shotDragId.value = null;
  if (submitting.value || checkingUpload.value || !hasFileTransfer(event)) return;
  event.preventDefault();
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!files.length) return;
  const shot = shots.value.find(s => s.id === shotId);
  if (!shot) return;
  const wasInherited = shot.customRefs === null;
  if (wasInherited) shot.customRefs = [];
  await addUploadedFiles(files, { scope: "shot", shotId, slotIdx: shot.customRefs!.length });
  if (wasInherited && !shot.customRefs?.length) shot.customRefs = null;
}

function removeSharedRef(idx: number) {
  const removed = sharedRefs.value[idx];
  if (removed) revokeRefItem(removed);
  sharedRefs.value = sharedRefs.value.filter((_, i) => i !== idx);
}

function addShot(initialPrompt = "") {
  shots.value = [...shots.value, { id: makeId("shot"), prompt: initialPrompt, customRefs: null }];
}

function removeShot(shotId: string) {
  const found = shots.value.find(s => s.id === shotId);
  if (found) revokeRefList(found.customRefs);
  shots.value = shots.value.filter(s => s.id !== shotId);
}

function moveShot(idx: number, delta: -1 | 1) {
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= shots.value.length) return;
  const list = [...shots.value];
  [list[idx], list[nextIdx]] = [list[nextIdx]!, list[idx]!];
  shots.value = list;
}

function clearShots() {
  for (const shot of shots.value) revokeRefList(shot.customRefs);
  shots.value = [];
}

function enableCustomRefs(shotId: string) {
  const shot = shots.value.find(s => s.id === shotId);
  if (!shot || shot.customRefs !== null) return;
  shot.customRefs = cloneRefList(sharedRefs.value);
}

function resetShotRefs(shotId: string) {
  const shot = shots.value.find(s => s.id === shotId);
  if (!shot || shot.customRefs === null) return;
  revokeRefList(shot.customRefs);
  shot.customRefs = null;
}

function removeShotRef(shotId: string, refIdx: number) {
  const shot = shots.value.find(s => s.id === shotId);
  if (!shot || !shot.customRefs) return;
  const removed = shot.customRefs[refIdx];
  if (removed) revokeRefItem(removed);
  shot.customRefs = shot.customRefs.filter((_, i) => i !== refIdx);
}

async function handleSubmitStoryboard() {
  if (!canSubmit.value || !currentRoot.value) return;
  submitting.value = true;
  try {
    const fileToKey = new Map<File, string>();
    const uploadedEntries: { key: string; file: File }[] = [];

    const mapRef = (item: StoryboardRefItem) => {
      if (item.kind === "workspace") {
        return { kind: "workspace" as const, folder: item.folder, filename: item.filename };
      }
      let key = fileToKey.get(item.file);
      if (!key) {
        key = `u${uploadedEntries.length + 1}`;
        fileToKey.set(item.file, key);
        uploadedEntries.push({ key, file: item.file });
      }
      return { kind: "upload" as const, uploadKey: key };
    };

    const sharedPayload = sharedRefs.value.map(mapRef);
    const shotsPayload = shots.value.map(shot => ({
      prompt: shot.prompt.trim(),
      ...(shot.customRefs !== null ? { references: shot.customRefs.map(mapRef) } : {}),
    }));

    const uploadedReferences = await Promise.all(
      uploadedEntries.map(async entry => ({
        key: entry.key,
        filename: entry.file.name,
        contentBase64: await fileToBase64(entry.file),
      })),
    );

    const style = resolvedStyle.value;
    const created = await enqueueBatch({
      mode: "storyboard",
      resourceId: scan.value?.id,
      root: currentRoot.value,
      parentFolder: parentFolder.value,
      subfolderName: subfolderName.value.trim(),
      sharedReferences: sharedPayload,
      shots: shotsPayload,
      uploadedReferences,
      ...(style.imagePrompt ? { stylePreset: { id: style.id, label: style.label, prompt: style.imagePrompt } } : {}),
      negative: negative.value,
      width: width.value,
      height: height.value,
      seed: seedCheck.value.value,
      approvalPolicy: approvalPolicy.value,
      params: params.value,
    });
    activeBatchId.value = created.id;
    pushToast({
      kind: "success",
      text: `已将 ${shotsPayload.length} 个分镜加入执行队列`,
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    submitting.value = false;
  }
}

function openAiConfigModal() {
  aiForm.endpoint = bootstrap.value?.aiConfig.endpoint || "";
  aiForm.model = bootstrap.value?.aiConfig.model || "";
  aiForm.temperature = bootstrap.value?.aiConfig.temperature ?? 0.85;
  aiForm.apiKey = "";
  aiModalOpen.value = true;
}

async function handleSaveAiConfig() {
  savingAi.value = true;
  try {
    const payload: Parameters<typeof studioApi.saveAiConfig>[0] = {
      aiConfig: {
        endpoint: aiForm.endpoint.trim(),
        model: aiForm.model.trim(),
        temperature: aiForm.temperature,
      },
    };
    if (aiForm.apiKey.trim()) payload.aiApiKey = aiForm.apiKey.trim();
    const profile = await studioApi.saveAiConfig(payload);
    applyAiProfile(profile);
    aiForm.apiKey = "";
    aiModalOpen.value = false;
    pushToast({ kind: "success", text: "提示词生成器 API 与模型配置已保存" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAi.value = false;
  }
}

async function handleClearAiKey() {
  savingAi.value = true;
  try {
    const profile = await studioApi.saveAiConfig({ aiApiKey: "" });
    applyAiProfile(profile);
    aiForm.apiKey = "";
    pushToast({ kind: "info", text: "已清除自定义 API Key" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    savingAi.value = false;
  }
}

async function handleFetchModels() {
  if (!aiForm.endpoint.trim()) return;
  loadingModels.value = true;
  try {
    const { models } = await studioApi.fetchAiModels({
      endpoint: aiForm.endpoint.trim(),
      aiApiKey: aiForm.apiKey.trim() || undefined,
    });
    remoteModels.value = models;
    if (models.length) {
      if (!aiForm.model.trim()) aiForm.model = models[0]!;
      pushToast({ kind: "success", text: `已获取 ${models.length} 个可用模型` });
    } else {
      pushToast({ kind: "info", text: "接口未返回模型列表，可手动输入模型名称" });
    }
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    loadingModels.value = false;
  }
}

onBeforeUnmount(() => {
  stopPromptTimer();
  promptAbort.value?.abort();
  revokeRefList(sharedRefs.value);
  for (const shot of shots.value) revokeRefList(shot.customRefs);
});
</script>

<style lang="scss" scoped>
.storyboardTopbar {
  justify-content: space-between;

  .topbarTitle {
    display: flex;
    align-items: center;
    gap: 8px;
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

      &.ready { background: var(--studioAccent); }
      &.missing { background: var(--studioWarn); }
    }

    .aiModelLabel {
      max-width: 190px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
    }
  }
}

.storyboardScroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;

  .storySection {
    display: flex;
    flex-direction: column;
    gap: 10px;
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

      .sectionTitleGroup {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .sectionActions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;

        .countInput {
          width: 68px;
          height: 28px;
        }
      }
    }

    .scriptTextarea {
      min-height: 112px;
      line-height: 1.7;
    }

    .stylePresetRow {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 11px;
      border-radius: 8px;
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

    .sysPromptBox {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .sysPromptHeader {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;

        .sysPromptTitle {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }

        .sysPromptBtns {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;

          .sysRecipeSelect {
            width: 190px;
            height: 28px;
          }
        }
      }
    }

    .scriptFooter {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;

      .scriptBtns {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
    }

    .emptyRefHint,
    .emptyShotHint {
      padding: 14px;
      border: 1px dashed var(--studioBorderStrong);
      border-radius: 8px;
      text-align: center;
    }

    .refSlotRow {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 10px;

      .refSlotCard {
        display: flex;
        gap: 10px;
        padding: 8px;
        border: 1px solid var(--studioBorder);
        border-radius: 9px;
        background: var(--studioBgElevated);
        min-width: 0;
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &.slotDropActive {
          border-color: var(--studioAccent);
          background: var(--studioAccentSoft);
        }

        .refThumb {
          width: 64px;
          height: 64px;
          border-radius: 7px;
          object-fit: cover;
          background: var(--studioBgImage);
          flex-shrink: 0;
        }

        .refSlotInfo {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 4px;

          .refSlotHead {
            display: flex;
            align-items: center;
            gap: 6px;
          }

          .refName {
            font-size: 11.5px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .refSlotOps {
            display: flex;
            align-items: center;
            gap: 4px;
            margin-top: auto;
          }
        }
      }
    }

    .shotList {
      display: flex;
      flex-direction: column;
      gap: 10px;

      .shotCard {
        padding: 12px;
        border: 1px solid var(--studioBorder);
        border-radius: 10px;
        background: var(--studioBgElevated);
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &.shotDropActive {
          border-color: var(--studioAccent);
          background: var(--studioAccentSoft);
        }

        .shotHead {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;

          .shotHeadLeft,
          .shotHeadOps {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
          }
        }

        .shotPromptInput {
          line-height: 1.65;
        }

        .shotCustomRefBar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          padding-top: 4px;

          .shotRefChips {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;

            .miniRefChip {
              display: inline-flex;
              align-items: center;
              gap: 6px;
              padding: 3px 6px 3px 3px;
              border: 1px solid var(--studioBorder);
              border-radius: 7px;
              background: var(--studioBgSurface);
              max-width: 240px;

              img {
                width: 26px;
                height: 26px;
                border-radius: 4px;
                object-fit: cover;
                flex-shrink: 0;
              }

              .miniRefName {
                font-size: 11.5px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }

              .miniRefRemove {
                border: 0;
                background: transparent;
                padding: 2px;
                display: grid;
                place-items: center;
                cursor: pointer;
                color: var(--studioTextMuted);

                &:hover { color: var(--studioDanger); }
              }
            }
          }

          .shotRefBtns {
            display: flex;
            align-items: center;
            gap: 6px;
          }
        }
      }
    }
  }
}

.pathPreview {
  overflow-wrap: anywhere;
  font-size: 12px;
}

.footerSummary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12.5px;
}

.submitBtn {
  width: 100%;
}

.aiConfigModal {
  width: min(560px, 94vw);

  .aiConfigBody {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .tempRange {
      accent-color: var(--studioAccent);
    }
  }
}
</style>
