<template>
  <div class="instructionBar">
    <div class="instructionBarHead">
      <div class="instructionTitleGroup">
        <span class="fieldLabelText">{{ title }}</span>
        <span
          class="studioTag"
          :class="isTemporaryOverride ? 'warn' : isActiveDefault ? 'accent' : ''"
        >
          <icon-star-filled v-if="!isTemporaryOverride && isActiveDefault" :size="11" />
          {{ activeStatusLabel }}
        </span>
        <span v-if="subtitle" class="mutedText instructionSubtitle">{{ subtitle }}</span>
      </div>

      <div class="instructionBarActions">
        <button
          v-if="isTemporaryOverride"
          type="button"
          class="studioBtn btnSm btnGhost"
          :disabled="disabled"
          title="放弃临时修改，恢复为当前选中指令的已保存内容"
          @click="restoreActiveSaved"
        >
          <icon-arrow-back-up :size="12" />
          还原
        </button>
        <button
          type="button"
          class="studioBtn btnSm"
          :disabled="disabled"
          @click="openModal(activeId)"
        >
          <icon-edit :size="12" />
          编辑 / 管理
        </button>
      </div>
    </div>

    <div class="instructionChips" role="group" :aria-label="title">
      <button
        type="button"
        class="studioChip"
        :class="{ active: activeId === builtinInstructionId && !isTemporaryOverride }"
        :disabled="disabled"
        title="切换到系统内置默认指令"
        @click="selectQuickInstruction(builtinInstructionId)"
      >
        <icon-star-filled v-if="defaultInstructionId === builtinInstructionId" :size="11" class="chipStar" />
        <span>内置默认</span>
      </button>

      <button
        v-for="item in scopedRecipes"
        :key="item.id"
        type="button"
        class="studioChip"
        :class="{ active: activeId === item.id && !isTemporaryOverride }"
        :disabled="disabled"
        :title="item.name"
        @click="selectQuickInstruction(item.id)"
      >
        <icon-star-filled v-if="item.isDefault" :size="11" class="chipStar" />
        <span class="chipLabel">{{ item.name }}</span>
      </button>

      <button
        type="button"
        class="studioChip addInstructionChip"
        :disabled="disabled"
        title="新建一条自定义指令"
        @click="openModalForNew"
      >
        <icon-plus :size="12" />
        <span>新建</span>
      </button>
    </div>

    <button
      type="button"
      class="instructionPreview"
      :disabled="disabled"
      :title="activePromptText"
      @click="openModal(activeId)"
    >
      <span class="previewText">{{ previewSingleLine }}</span>
      <span class="mutedText num previewCount">{{ activePromptText.length }} 字</span>
    </button>

    <div
      v-if="modalOpen"
      class="modalBackdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="`${title}管理`"
      @click="requestCloseModal"
    >
      <div class="modalBox instructionModal" @click.stop>
        <div class="modalHead">
          <div class="modalHeadTitle">
            <strong>{{ title }}管理</strong>
            <span v-if="subtitle" class="mutedText">{{ subtitle }}</span>
          </div>
          <button
            type="button"
            class="studioBtn btnSm btnIcon btnGhost"
            aria-label="关闭"
            @click="requestCloseModal"
          >
            <icon-x :size="16" />
          </button>
        </div>

        <div class="modalBody instructionModalBody">
          <aside class="instructionSidebar">
            <button
              type="button"
              class="studioBtn btnPrimary newInstructionBtn"
              :disabled="saving"
              @click="startNewDraft"
            >
              <icon-plus :size="14" />
              新建指令
            </button>

            <div class="instructionList">
              <div
                class="instructionListItem"
                :class="{ selected: editingId === builtinInstructionId }"
                role="button"
                tabindex="0"
                @click="selectSidebarItem(builtinInstructionId)"
                @keydown.enter.prevent="selectSidebarItem(builtinInstructionId)"
              >
                <div class="itemMain">
                  <div class="itemTitleRow">
                    <span v-if="activeId === builtinInstructionId" class="activeDot" title="当前页面使用中" />
                    <span class="itemName">内置默认</span>
                    <span class="studioTag">内置</span>
                    <span v-if="defaultInstructionId === builtinInstructionId" class="studioTag accent">
                      <icon-star-filled :size="10" />
                      默认
                    </span>
                  </div>
                  <span class="mutedText num itemMeta">{{ defaultPrompt.length }} 字</span>
                </div>
                <div class="itemOps" @click.stop>
                  <button
                    v-if="defaultInstructionId !== builtinInstructionId"
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="saving"
                    title="将内置默认设为默认指令"
                    aria-label="将内置默认设为默认指令"
                    @click="setBuiltinAsDefault"
                  >
                    <icon-star :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="saving"
                    title="复制一份为自定义指令"
                    aria-label="复制内置默认为自定义指令"
                    @click="duplicateInstruction(defaultBaseName, defaultPrompt)"
                  >
                    <icon-copy :size="13" />
                  </button>
                </div>
              </div>

              <div
                v-if="editingId === newDraftInstructionId"
                class="instructionListItem selected"
                role="button"
                tabindex="0"
              >
                <div class="itemMain">
                  <div class="itemTitleRow">
                    <span class="itemName">{{ draftName.trim() || "未命名新指令" }}</span>
                    <span class="studioTag warn">未保存</span>
                  </div>
                  <span class="mutedText num itemMeta">{{ draftContent.length }} 字</span>
                </div>
              </div>

              <div
                v-for="item in scopedRecipes"
                :key="item.id"
                class="instructionListItem"
                :class="{ selected: editingId === item.id }"
                role="button"
                tabindex="0"
                @click="selectSidebarItem(item.id)"
                @keydown.enter.prevent="selectSidebarItem(item.id)"
              >
                <div class="itemMain">
                  <div class="itemTitleRow">
                    <span v-if="activeId === item.id" class="activeDot" title="当前页面使用中" />
                    <span class="itemName" :title="item.name">{{ item.name }}</span>
                    <span v-if="item.isDefault" class="studioTag accent">
                      <icon-star-filled :size="10" />
                      默认
                    </span>
                    <span v-if="editingId === item.id && isDirty" class="studioTag warn">未保存</span>
                  </div>
                  <span class="mutedText num itemMeta">{{ item.prompt.length }} 字 · {{ formatTime(item.updatedAt) }}</span>
                </div>

                <div class="itemOps" @click.stop>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :class="{ starActive: item.isDefault }"
                    :disabled="saving"
                    :title="item.isDefault ? '已是默认指令' : '设为默认指令'"
                    :aria-label="item.isDefault ? '已是默认指令' : `将 ${item.name} 设为默认指令`"
                    @click="setRecipeAsDefault(item)"
                  >
                    <icon-star-filled v-if="item.isDefault" :size="13" />
                    <icon-star v-else :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="saving"
                    title="创建副本"
                    :aria-label="`复制 ${item.name}`"
                    @click="duplicateInstruction(item.name, item.prompt)"
                  >
                    <icon-copy :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="saving"
                    title="删除指令"
                    :aria-label="`删除 ${item.name}`"
                    @click="deleteInstruction(item)"
                  >
                    <icon-trash :size="13" />
                  </button>
                </div>
              </div>
            </div>
          </aside>

          <div class="instructionEditorPane">
            <div class="editorHeader">
              <template v-if="editingId === builtinInstructionId && !isDirty">
                <div class="builtinHeadInfo">
                  <div class="builtinTitleRow">
                    <strong>内置默认指令</strong>
                    <span v-if="defaultInstructionId === builtinInstructionId" class="studioTag accent">
                      <icon-star-filled :size="11" />
                      当前默认
                    </span>
                  </div>
                  <span class="mutedText">可直接修改下方正文，保存时自动存为新自定义指令，不会修改内置原文</span>
                </div>
                <div class="editorHeadOps">
                  <button
                    v-if="defaultInstructionId !== builtinInstructionId"
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="saving"
                    @click="setBuiltinAsDefault"
                  >
                    <icon-star :size="13" />
                    设为默认
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="saving"
                    @click="duplicateInstruction(defaultBaseName, defaultPrompt)"
                  >
                    <icon-copy :size="13" />
                    复制为自定义
                  </button>
                </div>
              </template>

              <template v-else>
                <div class="nameFieldWrap">
                  <input
                    ref="nameInputRef"
                    v-model="draftName"
                    class="studioInput nameInput"
                    maxlength="64"
                    :placeholder="`输入指令名称（留空自动命名为「${autoFallbackName}」）`"
                  />
                  <span v-if="nameConflictError" class="errorText">{{ nameConflictError }}</span>
                  <span v-else-if="editingId === builtinInstructionId" class="mutedText">
                    基于内置默认修改，保存后将创建为新的自定义指令
                  </span>
                </div>

                <div class="editorHeadOps">
                  <button
                    v-if="editingRecipe"
                    type="button"
                    class="studioBtn btnSm"
                    :class="{ btnPrimary: editingRecipe.isDefault }"
                    :disabled="saving || editingRecipe.isDefault"
                    @click="setRecipeAsDefault(editingRecipe)"
                  >
                    <icon-star-filled v-if="editingRecipe.isDefault" :size="12" />
                    <icon-star v-else :size="12" />
                    {{ editingRecipe.isDefault ? "已是默认" : "设为默认" }}
                  </button>
                  <label v-else class="defaultToggleChip">
                    <input v-model="draftSetDefault" type="checkbox" class="defaultCheck" />
                    <span>保存后设为默认</span>
                  </label>
                </div>
              </template>
            </div>

            <div class="editorToolbar">
              <div class="editorMetaLeft">
                <span class="mutedText num" :class="{ errorText: draftContent.length > 16000 }">
                  {{ draftContent.length }} / 16000 字
                </span>
                <span v-if="isDirty" class="studioTag warn">有未保存修改</span>
                <span v-else-if="editingId === builtinInstructionId" class="studioTag">系统内置原文</span>
                <span v-else class="studioTag accent">已保存</span>
              </div>

              <div class="editorMetaRight">
                <button
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="!draftContent.trim()"
                  @click="copyDraftContent"
                >
                  <icon-copy :size="12" />
                  复制
                </button>
                <button
                  v-if="draftContent !== defaultPrompt"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="saving"
                  title="将系统内置默认指令填入编辑区"
                  @click="fillBuiltinContent"
                >
                  <icon-rotate :size="12" />
                  {{ editingId === builtinInstructionId ? "还原内置原文" : "填入内置默认" }}
                </button>
                <button
                  v-if="isDirty && editingId !== newDraftInstructionId"
                  type="button"
                  class="studioBtn btnSm btnGhost"
                  :disabled="saving"
                  @click="discardEditorChanges"
                >
                  <icon-arrow-back-up :size="12" />
                  放弃修改
                </button>
              </div>
            </div>

            <textarea
              ref="contentInputRef"
              v-model="draftContent"
              class="studioTextarea editorTextarea"
              maxlength="16000"
              placeholder="输入系统提示词指令内容…"
            />
          </div>
        </div>

        <div class="modalFoot instructionModalFoot">
          <span class="mutedText shortcutHint">提示：修改名称或内容后直接保存即可，支持 Ctrl+S 快速保存</span>
          <div class="footButtons">
            <template v-if="isDirty || editingId === newDraftInstructionId">
              <button
                type="button"
                class="studioBtn"
                :disabled="saving || !draftContent.trim()"
                title="不保存到指令列表，仅临时应用到当前页面"
                @click="applyDraftOnlyThisTime"
              >
                仅本次使用
              </button>
              <button
                type="button"
                class="studioBtn"
                :disabled="!canSaveCurrent"
                @click="saveCurrent({ applyAndClose: false })"
              >
                <icon-device-floppy :size="13" />
                {{ saving ? "保存中…" : "保存" }}
              </button>
              <button
                type="button"
                class="studioBtn btnPrimary"
                :disabled="!canSaveCurrent"
                @click="saveCurrent({ applyAndClose: true })"
              >
                <icon-check :size="14" />
                {{ saving ? "保存中…" : "保存并使用" }}
              </button>
            </template>

            <template v-else>
              <button
                v-if="editingRecipe"
                type="button"
                class="studioBtn"
                :disabled="saving"
                @click="duplicateInstruction(editingRecipe.name, editingRecipe.prompt)"
              >
                <icon-copy :size="13" />
                另存副本
              </button>
              <button type="button" class="studioBtn" @click="modalOpen = false">
                关闭
              </button>
              <button
                type="button"
                class="studioBtn btnPrimary"
                @click="useCurrentCleanInstruction"
              >
                <icon-check :size="14" />
                {{ activeId === editingId && !isTemporaryOverride ? "完成" : "使用此指令" }}
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  IconArrowBackUp,
  IconCheck,
  IconCopy,
  IconDeviceFloppy,
  IconEdit,
  IconPlus,
  IconRotate,
  IconStar,
  IconStarFilled,
  IconTrash,
  IconX,
} from "@tabler/icons-vue";
import { writeClipboardText } from "@/lib/clipboard";
import { studioApi } from "../api";
import { formatTime } from "../naming";
import type { Recipe } from "../types";
import { useStudio } from "../useStudio";

type InstructionScope = "storyboard_system" | "h3_single_system" | "h3_multi_system";

const builtinInstructionId = "__builtin__";
const newDraftInstructionId = "__new__";

const props = withDefaults(defineProps<{
  scope: InstructionScope;
  title: string;
  subtitle?: string;
  defaultPrompt: string;
  defaultBaseName: string;
  disabled?: boolean;
}>(), {
  subtitle: "",
  disabled: false,
});

const modelValue = defineModel<string>({ required: true });

const { recipes, setRecipes, pushToast } = useStudio();

const activeId = ref<string>(builtinInstructionId);
const modalOpen = ref(false);
const editingId = ref<string>(builtinInstructionId);
const draftName = ref("");
const draftContent = ref("");
const draftSetDefault = ref(false);
const saving = ref(false);
const confirmingDialog = ref(false);
const nameInputRef = ref<HTMLInputElement | null>(null);
const contentInputRef = ref<HTMLTextAreaElement | null>(null);

let initialized = false;
let lastKnownSavedPrompt = "";

const scopedRecipes = computed(() =>
  recipes.value.filter(r => r.scope === props.scope),
);

const defaultRecipe = computed(() =>
  scopedRecipes.value.find(r => r.isDefault) ?? null,
);

const defaultInstructionId = computed(() =>
  defaultRecipe.value?.id ?? builtinInstructionId,
);

const activeRecipe = computed(() =>
  activeId.value === builtinInstructionId
    ? null
    : (scopedRecipes.value.find(r => r.id === activeId.value) ?? null),
);

const activeSavedPrompt = computed(() =>
  activeRecipe.value?.prompt ?? props.defaultPrompt,
);

const activePromptText = computed(() =>
  modelValue.value || activeSavedPrompt.value || props.defaultPrompt,
);

const isTemporaryOverride = computed(() =>
  Boolean(modelValue.value.trim()) && modelValue.value !== activeSavedPrompt.value,
);

const isActiveDefault = computed(() =>
  activeId.value === defaultInstructionId.value,
);

const activeStatusLabel = computed(() => {
  if (isTemporaryOverride.value) return "临时修改";
  if (activeRecipe.value) return activeRecipe.value.isDefault ? `${activeRecipe.value.name} · 默认` : activeRecipe.value.name;
  return defaultInstructionId.value === builtinInstructionId ? "内置默认" : "内置默认（临时）";
});

const previewSingleLine = computed(() => {
  const flat = activePromptText.value.replace(/\s+/g, " ").trim();
  return flat || "点击编辑提示词指令…";
});

const editingRecipe = computed(() =>
  editingId.value === builtinInstructionId || editingId.value === newDraftInstructionId
    ? null
    : (scopedRecipes.value.find(r => r.id === editingId.value) ?? null),
);

const isDirty = computed(() => {
  if (editingId.value === newDraftInstructionId) return true;
  if (editingId.value === builtinInstructionId) return draftContent.value !== props.defaultPrompt;
  const rec = editingRecipe.value;
  if (!rec) return false;
  return draftName.value.trim() !== rec.name || draftContent.value !== rec.prompt;
});

function generateUniqueName(base: string): string {
  const existing = new Set(scopedRecipes.value.map(r => r.name));
  const cleanBase = base.trim() || props.defaultBaseName;
  if (!existing.has(cleanBase)) return cleanBase;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${cleanBase} ${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${cleanBase} ${Date.now()}`;
}

function generateCopyName(sourceName: string): string {
  const existing = new Set(scopedRecipes.value.map(r => r.name));
  const clean = sourceName.trim() || props.defaultBaseName;
  const first = `${clean} (副本)`;
  if (!existing.has(first)) return first;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${clean} (副本 ${i})`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${clean} (${Date.now()})`;
}

const autoFallbackName = computed(() => {
  if (editingRecipe.value) return editingRecipe.value.name;
  if (editingId.value === builtinInstructionId) return generateUniqueName(`自定义${props.defaultBaseName}`);
  return generateUniqueName(props.defaultBaseName);
});

const resolvedSaveName = computed(() =>
  draftName.value.trim() || autoFallbackName.value,
);

const nameConflictError = computed(() => {
  if (editingId.value === builtinInstructionId && !isDirty.value) return "";
  const candidate = resolvedSaveName.value;
  const conflict = scopedRecipes.value.find(r => r.name === candidate && r.id !== editingId.value);
  return conflict ? `已存在同名指令「${candidate}」，请修改名称` : "";
});

const canSaveCurrent = computed(() =>
  !saving.value
  && Boolean(draftContent.value.trim())
  && draftContent.value.length <= 16000
  && !nameConflictError.value,
);

watch(
  [() => props.defaultPrompt, scopedRecipes],
  () => {
    if (!initialized) {
      if (!props.defaultPrompt && !scopedRecipes.value.length) return;
      const def = defaultRecipe.value;
      if (modelValue.value.trim()) {
        const matched = scopedRecipes.value.find(r => r.prompt === modelValue.value);
        activeId.value = matched ? matched.id : (modelValue.value === props.defaultPrompt ? builtinInstructionId : (def?.id ?? builtinInstructionId));
        lastKnownSavedPrompt = activeSavedPrompt.value;
      } else if (def) {
        activeId.value = def.id;
        modelValue.value = def.prompt;
        lastKnownSavedPrompt = def.prompt;
      } else {
        activeId.value = builtinInstructionId;
        modelValue.value = props.defaultPrompt;
        lastKnownSavedPrompt = props.defaultPrompt;
      }
      initialized = true;
      return;
    }

    if (activeId.value !== builtinInstructionId && !activeRecipe.value) {
      const def = defaultRecipe.value;
      activeId.value = def?.id ?? builtinInstructionId;
      modelValue.value = def?.prompt ?? props.defaultPrompt;
      lastKnownSavedPrompt = modelValue.value;
      return;
    }

    // 外部（如配方库）修改了当前使用中的配方时，若本地没有临时修改则同步最新内容
    if (activeRecipe.value && modelValue.value === lastKnownSavedPrompt && activeRecipe.value.prompt !== lastKnownSavedPrompt) {
      modelValue.value = activeRecipe.value.prompt;
      lastKnownSavedPrompt = activeRecipe.value.prompt;
    }
  },
  { immediate: true },
);

watch(
  () => [editingId.value, draftContent.value] as const,
  ([id, content]) => {
    if (id === builtinInstructionId && content !== props.defaultPrompt && !draftName.value.trim()) {
      draftName.value = generateUniqueName(`自定义${props.defaultBaseName}`);
    }
  },
);

function restoreActiveSaved() {
  modelValue.value = activeSavedPrompt.value;
  lastKnownSavedPrompt = activeSavedPrompt.value;
}

async function selectQuickInstruction(targetId: string) {
  if (props.disabled) return;
  if (targetId === activeId.value && !isTemporaryOverride.value) return;
  if (isTemporaryOverride.value) {
    const ok = await ElMessageBox.confirm(
      "当前有未保存的临时指令修改，切换将放弃该临时修改，确定继续？",
      "切换指令",
      { confirmButtonText: "确认切换", cancelButtonText: "取消", type: "warning" },
    ).then(() => true, () => false);
    if (!ok) return;
  }
  activeId.value = targetId;
  const nextPrompt = targetId === builtinInstructionId
    ? props.defaultPrompt
    : (scopedRecipes.value.find(r => r.id === targetId)?.prompt ?? props.defaultPrompt);
  modelValue.value = nextPrompt;
  lastKnownSavedPrompt = nextPrompt;
}

function loadEditorFor(targetId: string, overrideContent?: string) {
  editingId.value = targetId;
  draftSetDefault.value = false;
  if (targetId === builtinInstructionId) {
    draftContent.value = overrideContent ?? props.defaultPrompt;
    draftName.value = draftContent.value !== props.defaultPrompt
      ? generateUniqueName(`自定义${props.defaultBaseName}`)
      : "";
    return;
  }
  const rec = scopedRecipes.value.find(r => r.id === targetId);
  if (rec) {
    draftName.value = rec.name;
    draftContent.value = overrideContent ?? rec.prompt;
    return;
  }
  editingId.value = builtinInstructionId;
  draftName.value = "";
  draftContent.value = overrideContent ?? props.defaultPrompt;
}

function openModal(targetId: string) {
  if (props.disabled) return;
  const carryOverride = targetId === activeId.value && isTemporaryOverride.value ? modelValue.value : undefined;
  loadEditorFor(targetId, carryOverride);
  modalOpen.value = true;
}

function openModalForNew() {
  if (props.disabled) return;
  modalOpen.value = true;
  enterNewDraftState();
}

function enterNewDraftState() {
  editingId.value = newDraftInstructionId;
  draftName.value = generateUniqueName(props.defaultBaseName);
  draftContent.value = props.defaultPrompt;
  draftSetDefault.value = false;
  void nextTick(() => {
    nameInputRef.value?.focus();
    nameInputRef.value?.select();
  });
}

async function confirmDiscardIfDirty(): Promise<boolean> {
  if (!isDirty.value) return true;
  confirmingDialog.value = true;
  try {
    return await ElMessageBox.confirm(
      "当前编辑的指令尚未保存，继续将放弃未保存的改动，确定吗？",
      "放弃未保存修改",
      { confirmButtonText: "放弃修改", cancelButtonText: "继续编辑", type: "warning" },
    ).then(() => true, () => false);
  } finally {
    confirmingDialog.value = false;
  }
}

async function startNewDraft() {
  if (saving.value) return;
  if (editingId.value === newDraftInstructionId) {
    nameInputRef.value?.focus();
    return;
  }
  if (!(await confirmDiscardIfDirty())) return;
  enterNewDraftState();
}

async function selectSidebarItem(targetId: string) {
  if (saving.value || targetId === editingId.value) return;
  if (!(await confirmDiscardIfDirty())) return;
  loadEditorFor(targetId);
}

async function requestCloseModal() {
  if (saving.value) return;
  if (!(await confirmDiscardIfDirty())) return;
  modalOpen.value = false;
}

function discardEditorChanges() {
  loadEditorFor(editingId.value);
}

function fillBuiltinContent() {
  draftContent.value = props.defaultPrompt;
  if (editingId.value === builtinInstructionId) {
    draftName.value = "";
  }
}

async function copyDraftContent() {
  const text = draftContent.value.trim();
  if (!text) return;
  try {
    await writeClipboardText(text);
    pushToast({ kind: "success", text: "已复制指令内容" });
  } catch {
    pushToast({ kind: "error", text: "复制失败" });
  }
}

async function saveCurrent(options: { applyAndClose: boolean }) {
  if (!canSaveCurrent.value) return;
  const content = draftContent.value;
  const isCreate = editingId.value === newDraftInstructionId || editingId.value === builtinInstructionId;
  const currentRec = editingRecipe.value;
  const name = resolvedSaveName.value;
  const isDefault = isCreate ? draftSetDefault.value : Boolean(currentRec?.isDefault);

  saving.value = true;
  try {
    const res = await studioApi.saveRecipe({
      ...(currentRec ? { id: currentRec.id } : {}),
      name,
      scope: props.scope,
      prompt: content,
      isDefault,
    });
    setRecipes(res.recipes);
    editingId.value = res.saved.id;
    draftName.value = res.saved.name;
    draftContent.value = res.saved.prompt;
    draftSetDefault.value = false;

    if (options.applyAndClose || activeId.value === res.saved.id) {
      activeId.value = res.saved.id;
      modelValue.value = res.saved.prompt;
      lastKnownSavedPrompt = res.saved.prompt;
    }
    if (options.applyAndClose) modalOpen.value = false;
    pushToast({ kind: "success", text: `已保存指令「${res.saved.name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

function applyDraftOnlyThisTime() {
  if (!draftContent.value.trim()) return;
  if (editingId.value !== newDraftInstructionId) {
    activeId.value = editingId.value;
    lastKnownSavedPrompt = editingId.value === builtinInstructionId
      ? props.defaultPrompt
      : (editingRecipe.value?.prompt ?? props.defaultPrompt);
  }
  modelValue.value = draftContent.value;
  modalOpen.value = false;
  pushToast({ kind: "info", text: "已临时应用本次修改（未保存到指令列表）" });
}

function useCurrentCleanInstruction() {
  if (editingId.value === newDraftInstructionId) return;
  activeId.value = editingId.value;
  const nextPrompt = editingId.value === builtinInstructionId
    ? props.defaultPrompt
    : (editingRecipe.value?.prompt ?? props.defaultPrompt);
  modelValue.value = nextPrompt;
  lastKnownSavedPrompt = nextPrompt;
  modalOpen.value = false;
}

async function setRecipeAsDefault(item: Recipe) {
  if (saving.value || item.isDefault) return;
  saving.value = true;
  try {
    const res = await studioApi.saveRecipe({
      id: item.id,
      name: item.name,
      scope: item.scope,
      prompt: item.prompt,
      negative: item.negative,
      defaultFilename: item.defaultFilename,
      defaultWidth: item.defaultWidth,
      defaultHeight: item.defaultHeight,
      params: item.params,
      isDefault: true,
    });
    setRecipes(res.recipes);
    pushToast({ kind: "success", text: `已将「${item.name}」设为默认` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

async function setBuiltinAsDefault() {
  if (saving.value) return;
  const currentDefaults = scopedRecipes.value.filter(r => r.isDefault);
  if (!currentDefaults.length) return;
  saving.value = true;
  try {
    let latestRecipes = recipes.value;
    for (const item of currentDefaults) {
      const res = await studioApi.saveRecipe({
        id: item.id,
        name: item.name,
        scope: item.scope,
        prompt: item.prompt,
        negative: item.negative,
        defaultFilename: item.defaultFilename,
        defaultWidth: item.defaultWidth,
        defaultHeight: item.defaultHeight,
        params: item.params,
        isDefault: false,
      });
      latestRecipes = res.recipes;
    }
    setRecipes(latestRecipes);
    pushToast({ kind: "info", text: "已将系统内置指令设为默认" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

async function duplicateInstruction(sourceName: string, sourcePrompt: string) {
  if (saving.value || !sourcePrompt.trim()) return;
  if (!(await confirmDiscardIfDirty())) return;
  const copyName = generateCopyName(sourceName);
  saving.value = true;
  try {
    const res = await studioApi.saveRecipe({
      name: copyName,
      scope: props.scope,
      prompt: sourcePrompt,
      isDefault: false,
    });
    setRecipes(res.recipes);
    loadEditorFor(res.saved.id);
    pushToast({ kind: "success", text: `已创建副本「${res.saved.name}」` });
    void nextTick(() => {
      nameInputRef.value?.focus();
      nameInputRef.value?.select();
    });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

async function deleteInstruction(item: Recipe) {
  if (saving.value) return;
  confirmingDialog.value = true;
  let ok = false;
  try {
    ok = await ElMessageBox.confirm(`确定删除指令「${item.name}」？`, "删除指令", {
      confirmButtonText: "删除",
      cancelButtonText: "取消",
      type: "warning",
    }).then(() => true, () => false);
  } finally {
    confirmingDialog.value = false;
  }
  if (!ok) return;
  saving.value = true;
  try {
    const res = await studioApi.deleteRecipe(item.id);
    setRecipes(res.recipes);
    const nextFallbackId = res.recipes.find(r => r.scope === props.scope && r.isDefault)?.id ?? builtinInstructionId;
    if (activeId.value === item.id) {
      activeId.value = nextFallbackId;
      const nextPrompt = nextFallbackId === builtinInstructionId
        ? props.defaultPrompt
        : (res.recipes.find(r => r.id === nextFallbackId)?.prompt ?? props.defaultPrompt);
      modelValue.value = nextPrompt;
      lastKnownSavedPrompt = nextPrompt;
    }
    if (editingId.value === item.id) {
      loadEditorFor(nextFallbackId);
    }
    pushToast({ kind: "info", text: `已删除指令「${item.name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

function onWindowKeyDown(event: KeyboardEvent) {
  if (!modalOpen.value || confirmingDialog.value) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    event.stopPropagation();
    if ((isDirty.value || editingId.value === newDraftInstructionId) && canSaveCurrent.value) {
      void saveCurrent({ applyAndClose: false });
    }
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    void requestCloseModal();
  }
}

onMounted(() => window.addEventListener("keydown", onWindowKeyDown, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onWindowKeyDown, true));
</script>

<style lang="scss" scoped>
.instructionBar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 11px;
  border-radius: var(--studioRadius);
  border: 1px solid var(--studioBorder);
  background: var(--studioBgElevated);

  .instructionBarHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .instructionTitleGroup {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      min-width: 0;

      .fieldLabelText {
        font-size: 12.5px;
        font-weight: 600;
      }

      .instructionSubtitle {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .instructionBarActions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
  }

  .instructionChips {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;

    .chipStar {
      color: var(--studioWarn);
      flex-shrink: 0;
    }

    .chipLabel {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .addInstructionChip {
      border-style: dashed;
      background: transparent;
      color: var(--studioTextMuted);

      &:hover:not(:disabled) {
        color: var(--studioAccent);
        border-color: var(--studioAccent);
      }
    }
  }

  .instructionPreview {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 5px 8px;
    border-radius: var(--studioRadiusSm);
    border: 1px solid transparent;
    background: var(--studioBgSurface);
    text-align: left;
    cursor: pointer;
    transition: border-color 0.14s, background-color 0.14s;

    &:hover:not(:disabled) {
      border-color: var(--studioBorderStrong);
      background: var(--studioBgHover);
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .previewText {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      color: var(--studioTextSecondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .previewCount {
      flex-shrink: 0;
      font-size: 11px;
    }
  }

  .instructionModal {
    width: min(980px, 95vw);
    height: min(700px, 88vh);

    .modalHeadTitle {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      min-width: 0;
    }

    .instructionModalBody {
      padding: 0;
      display: grid;
      grid-template-columns: 268px minmax(0, 1fr);
      overflow: hidden;

      .instructionSidebar {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-right: 1px solid var(--studioBorder);
        background: var(--studioBgElevated);
        min-height: 0;

        .newInstructionBtn {
          width: 100%;
          flex-shrink: 0;
        }

        .instructionList {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .instructionListItem {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            padding: 8px 9px;
            border-radius: var(--studioRadius);
            border: 1px solid transparent;
            background: var(--studioBgSurface);
            cursor: pointer;
            transition: border-color 0.14s, background-color 0.14s;

            &:hover {
              border-color: var(--studioBorderStrong);

              .itemOps {
                opacity: 1;
              }
            }

            &.selected {
              border-color: var(--studioAccent);
              background: var(--studioAccentSoft);

              .itemOps {
                opacity: 1;
              }
            }

            .itemMain {
              flex: 1;
              min-width: 0;
              display: flex;
              flex-direction: column;
              gap: 3px;

              .itemTitleRow {
                display: flex;
                align-items: center;
                gap: 5px;
                min-width: 0;

                .activeDot {
                  width: 7px;
                  height: 7px;
                  border-radius: 50%;
                  background: var(--studioAccent);
                  flex-shrink: 0;
                }

                .itemName {
                  font-size: 13px;
                  font-weight: 600;
                  overflow: hidden;
                  text-overflow: ellipsis;
                  white-space: nowrap;
                }
              }

              .itemMeta {
                font-size: 11px;
              }
            }

            .itemOps {
              display: flex;
              align-items: center;
              gap: 2px;
              flex-shrink: 0;
              opacity: 0.45;
              transition: opacity 0.14s;

              .starActive {
                color: var(--studioWarn);
              }
            }
          }
        }
      }

      .instructionEditorPane {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px 16px;
        min-width: 0;
        min-height: 0;

        .editorHeader {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;

          .builtinHeadInfo {
            display: flex;
            flex-direction: column;
            gap: 3px;
            min-width: 0;

            .builtinTitleRow {
              display: flex;
              align-items: center;
              gap: 6px;
            }
          }

          .nameFieldWrap {
            flex: 1;
            min-width: 220px;
            display: flex;
            flex-direction: column;
            gap: 4px;

            .nameInput {
              font-weight: 600;
            }
          }

          .editorHeadOps {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;

            .defaultToggleChip {
              display: inline-flex;
              align-items: center;
              gap: 6px;
              height: 32px;
              padding: 0 10px;
              border-radius: var(--studioRadius);
              border: 1px solid var(--studioBorder);
              background: var(--studioBgElevated);
              font-size: 12px;
              cursor: pointer;
              user-select: none;

              .defaultCheck {
                width: 14px;
                height: 14px;
                accent-color: var(--studioAccent);
              }
            }
          }
        }

        .editorToolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;

          .editorMetaLeft,
          .editorMetaRight {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
          }
        }

        .editorTextarea {
          flex: 1;
          min-height: 280px;
          resize: none;
          font-size: 13.5px;
          line-height: 1.75;
          padding: 10px 12px;
        }
      }
    }

    .instructionModalFoot {
      justify-content: space-between;
      flex-wrap: wrap;

      .shortcutHint {
        font-size: 12px;
      }

      .footButtons {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        margin-left: auto;
      }
    }
  }
}

@media (max-width: 760px) {
  .instructionBar {
    .instructionModal {
      .instructionModalBody {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: 200px minmax(0, 1fr);

        .instructionSidebar {
          border-right: none;
          border-bottom: 1px solid var(--studioBorder);
        }
      }
    }
  }
}
</style>
