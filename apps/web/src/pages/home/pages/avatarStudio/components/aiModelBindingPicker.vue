<template>
  <el-popover
    v-model:visible="popoverOpen"
    trigger="click"
    :width="380"
    :placement="placement"
    :teleported="true"
    popperClass="studioAiBindingPopper"
    @show="handlePopoverShow"
  >
    <template #reference>
      <button
        type="button"
        class="aiBindingTrigger"
        :class="[variant, { overridden: hasOverride, missing: effectiveMissing }]"
        :title="triggerTooltip"
      >
        <span class="triggerMain">
          <modelIcon v-if="effectiveTextModelId" :model="effectiveTextModelId" :size="14" />
          <span v-else class="statusDot" :class="globalReady ? 'ready' : 'missing'" />
          <span v-if="scopeTag" class="scopeBadge" :class="{ custom: hasOverride }">{{ scopeTag }}</span>
          <span class="triggerLabel mono">{{ effectiveTextDisplay }}</span>
        </span>
        <span v-if="hasDistinctVision" class="visionChip" :title="`视觉/质检：${effectiveVisionDisplay}`">
          <icon-eye :size="11" />
          <span>{{ effectiveVisionShort }}</span>
        </span>
        <icon-chevron-down :size="12" class="caretIcon" />
      </button>
    </template>

    <div class="bindingPanel" @click.stop>
      <div class="panelHead">
        <div class="headTitle">
          <strong>{{ title }}</strong>
          <span v-if="subtitle" class="headSub">{{ subtitle }}</span>
        </div>
        <div class="headTools">
          <el-button
            text
            size="small"
            :icon="IconRefresh"
            :loading="refreshing"
            @click="handleRefreshModels"
          >
            刷新
          </el-button>
          <el-button
            v-if="openSettingsPanel"
            text
            size="small"
            :icon="IconSettings"
            @click="handleOpenHostSettings"
          >
            供应商
          </el-button>
        </div>
      </div>

      <div class="slotBlock">
        <div class="slotHead">
          <span class="slotLabel">主模型（编剧 / 分镜 / 提示词）</span>
          <span v-if="normalizedBinding?.text" class="slotState custom">已覆盖</span>
          <span v-else class="slotState">继承</span>
        </div>
        <el-select
          :modelValue="selectedTextKey"
          class="slotSelect"
          size="small"
          filterable
          :teleported="false"
          noDataText="尚未在 Toonflow 设置中配置文本供应商"
          @update:modelValue="handleSelectText"
        >
          <template #prefix>
            <modelIcon v-if="selectedTextModelId" :model="selectedTextModelId" :size="14" />
          </template>
          <el-option :label="textInheritOptionLabel" value="" />
          <el-option
            v-if="missingTextOption"
            :label="`${missingTextOption.label}（供应商中未找到）`"
            :value="missingTextOption.value"
          />
          <el-option-group v-for="group in modelGroups" :key="group.id" :label="group.label">
            <el-option v-for="item in group.models" :key="item.value" :label="item.label" :value="item.value">
              <div class="optionRow">
                <modelIcon :model="item.modelId" :size="14" />
                <modelLabel class="optionLabel" :label="item.label" :providerId="group.id" />
              </div>
            </el-option>
          </el-option-group>
        </el-select>
      </div>

      <div class="slotBlock">
        <div class="slotHead">
          <span class="slotLabel">视觉 / 质检专用模型（可选）</span>
          <span v-if="normalizedBinding?.vision" class="slotState custom">已覆盖</span>
          <span v-else class="slotState">跟随</span>
        </div>
        <el-select
          :modelValue="selectedVisionKey"
          class="slotSelect"
          size="small"
          filterable
          :teleported="false"
          noDataText="尚未在 Toonflow 设置中配置文本供应商"
          @update:modelValue="handleSelectVision"
        >
          <template #prefix>
            <modelIcon v-if="selectedVisionModelId" :model="selectedVisionModelId" :size="14" />
          </template>
          <el-option :label="visionInheritOptionLabel" value="" />
          <el-option
            v-if="missingVisionOption"
            :label="`${missingVisionOption.label}（供应商中未找到）`"
            :value="missingVisionOption.value"
          />
          <el-option-group v-for="group in modelGroups" :key="group.id" :label="group.label">
            <el-option v-for="item in group.models" :key="item.value" :label="item.label" :value="item.value">
              <div class="optionRow">
                <modelIcon :model="item.modelId" :size="14" />
                <modelLabel class="optionLabel" :label="item.label" :providerId="group.id" />
              </div>
            </el-option>
          </el-option-group>
        </el-select>
        <p class="slotHint">留空时自动跟随上级视觉模型或主模型；当主模型为纯文本/高价模型时，可单独指定便宜快速的识图模型。</p>
      </div>

      <div v-if="modelChoices.length === 0" class="emptyProviderTip">
        <span>未检测到 Toonflow 文本模型，请先前往「供应商」添加任意兼容接口。</span>
      </div>

      <div class="panelFoot">
        <el-button
          v-if="hasOverride"
          text
          size="small"
          :icon="IconRotate"
          @click="handleResetAll"
        >
          恢复继承
        </el-button>
        <span v-else class="footSummary">当前完全沿用{{ inheritSourceName }}配置</span>

        <el-button
          v-if="showGlobalConfigAction"
          size="small"
          :icon="IconSettings"
          @click="handleOpenGlobalConfig"
        >
          全局默认 API…
        </el-button>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { ElMessage } from "element-plus";
import { IconChevronDown, IconEye, IconRefresh, IconRotate, IconSettings } from "@tabler/icons-vue";
import { modelIcon } from "@toonflow/model-icons";
import { getNodeModelKey } from "@toonflow/nodes-scaffold/nodeAi";
import modelLabel from "@toonflow/node-shared/modelLabel";
import { modelChoices, refreshModelChoices } from "@/stores/settings";
import type { AiConfig, StudioAiBinding, StudioAiModelRef } from "../types";

const props = withDefaults(defineProps<{
  modelValue?: StudioAiBinding | null;
  parentBinding?: StudioAiBinding | null;
  globalConfig?: AiConfig | null;
  globalReady?: boolean;
  title?: string;
  subtitle?: string;
  inheritSourceName?: string;
  overrideTag?: string;
  inheritTag?: string;
  variant?: "badge" | "field";
  placement?: "bottom" | "bottom-start" | "bottom-end" | "top" | "top-start" | "top-end";
  showGlobalConfigAction?: boolean;
}>(), {
  modelValue: null,
  parentBinding: null,
  globalConfig: null,
  globalReady: false,
  title: "AI 模型配置",
  subtitle: "",
  inheritSourceName: "工坊全局",
  overrideTag: "已指定",
  inheritTag: "跟随默认",
  variant: "badge",
  placement: "bottom-end",
  showGlobalConfigAction: false,
});

const emit = defineEmits<{
  "update:modelValue": [value: StudioAiBinding | null];
  openGlobalConfig: [];
}>();

const openSettingsPanel = inject<(id: string) => void>("openSettingsPanel");
const popoverOpen = ref(false);
const refreshing = ref(false);

const modelGroups = computed(() => {
  const groups = new Map<string, { id: string; label: string; models: (typeof modelChoices.value)[number][] }>();
  for (const item of modelChoices.value) {
    const existing = groups.get(item.providerId);
    if (existing) existing.models.push(item);
    else groups.set(item.providerId, { id: item.providerId, label: item.providerLabel, models: [item] });
  }
  return [...groups.values()];
});

const choiceByKey = computed(() => {
  const map = new Map<string, (typeof modelChoices.value)[number]>();
  for (const item of modelChoices.value) {
    map.set(item.value, item);
  }
  return map;
});

function refKey(ref?: StudioAiModelRef | null): string {
  if (!ref?.providerId || !ref?.modelId) return "";
  return getNodeModelKey({ providerId: ref.providerId, modelId: ref.modelId });
}

function normalizeBinding(raw?: StudioAiBinding | null): StudioAiBinding | null {
  if (!raw) return null;
  const text = raw.text?.providerId && raw.text?.modelId ? raw.text : null;
  const vision = raw.vision?.providerId && raw.vision?.modelId ? raw.vision : null;
  if (!text && !vision) return null;
  return {
    ...(text ? { text } : {}),
    ...(vision ? { vision } : {}),
  };
}

function describeRef(ref?: StudioAiModelRef | null): string {
  if (!ref) return "";
  const matched = choiceByKey.value.get(refKey(ref));
  if (matched) return `${matched.providerLabel} / ${matched.label}`;
  return ref.label || ref.modelId;
}

function shortRefName(ref?: StudioAiModelRef | null): string {
  if (!ref) return "";
  const matched = choiceByKey.value.get(refKey(ref));
  return matched?.label || ref.label || ref.modelId;
}

const normalizedBinding = computed(() => normalizeBinding(props.modelValue));
const normalizedParent = computed(() => normalizeBinding(props.parentBinding));

const globalDisplayName = computed(() => {
  const cfg = props.globalConfig;
  if (!cfg) return "未配置";
  if (cfg.source === "host" && cfg.providerId && cfg.modelId) {
    const key = getNodeModelKey({ providerId: cfg.providerId, modelId: cfg.modelId });
    const matched = choiceByKey.value.get(key);
    if (matched) return matched.label;
  }
  return cfg.model || cfg.modelId || "未配置";
});

const globalModelId = computed(() => {
  const cfg = props.globalConfig;
  if (!cfg || cfg.source !== "host") return "";
  return cfg.modelId || "";
});

const inheritedTextRef = computed(() => normalizedParent.value?.text ?? null);
const effectiveTextRef = computed(() => normalizedBinding.value?.text ?? inheritedTextRef.value ?? null);
const effectiveVisionRef = computed(
  () => normalizedBinding.value?.vision ?? normalizedParent.value?.vision ?? effectiveTextRef.value ?? null,
);

const hasOverride = computed(() => Boolean(normalizedBinding.value?.text || normalizedBinding.value?.vision));

const selectedTextKey = computed(() => refKey(normalizedBinding.value?.text));
const selectedVisionKey = computed(() => refKey(normalizedBinding.value?.vision));

const selectedTextModelId = computed(() => normalizedBinding.value?.text?.modelId || effectiveTextModelId.value);
const selectedVisionModelId = computed(() => normalizedBinding.value?.vision?.modelId || effectiveVisionModelId.value);

const missingTextOption = computed(() => {
  const ref = normalizedBinding.value?.text;
  const key = refKey(ref);
  if (!ref || !key || choiceByKey.value.has(key)) return null;
  return { value: key, label: ref.label || ref.modelId };
});

const missingVisionOption = computed(() => {
  const ref = normalizedBinding.value?.vision;
  const key = refKey(ref);
  if (!ref || !key || choiceByKey.value.has(key)) return null;
  return { value: key, label: ref.label || ref.modelId };
});

const effectiveTextModelId = computed(() => effectiveTextRef.value?.modelId || globalModelId.value);
const effectiveVisionModelId = computed(() => effectiveVisionRef.value?.modelId || globalModelId.value);

const effectiveTextDisplay = computed(() =>
  effectiveTextRef.value ? shortRefName(effectiveTextRef.value) : globalDisplayName.value,
);

const effectiveVisionDisplay = computed(() =>
  effectiveVisionRef.value ? describeRef(effectiveVisionRef.value) : globalDisplayName.value,
);

const effectiveVisionShort = computed(() =>
  effectiveVisionRef.value ? shortRefName(effectiveVisionRef.value) : globalDisplayName.value,
);

const hasDistinctVision = computed(() => {
  const visionRef = effectiveVisionRef.value;
  if (!visionRef) return false;
  return refKey(visionRef) !== refKey(effectiveTextRef.value);
});

const effectiveMissing = computed(() => {
  if (effectiveTextRef.value) {
    return modelChoices.value.length > 0 && !choiceByKey.value.has(refKey(effectiveTextRef.value));
  }
  return !props.globalReady;
});

const scopeTag = computed(() => (hasOverride.value ? props.overrideTag : props.inheritTag));

const textInheritOptionLabel = computed(() => {
  const fallback = inheritedTextRef.value
    ? describeRef(inheritedTextRef.value)
    : globalDisplayName.value;
  return `跟随${props.inheritSourceName}（${fallback}）`;
});

const visionInheritOptionLabel = computed(() => {
  if (normalizedParent.value?.vision) {
    return `跟随${props.inheritSourceName}视觉模型（${describeRef(normalizedParent.value.vision)}）`;
  }
  const textFallback = effectiveTextRef.value
    ? describeRef(effectiveTextRef.value)
    : globalDisplayName.value;
  return `跟随主模型（${textFallback}）`;
});

const triggerTooltip = computed(() => {
  const textPart = effectiveTextRef.value
    ? `主模型：${describeRef(effectiveTextRef.value)}${normalizedBinding.value?.text ? "（当前覆盖）" : `（继承自${props.inheritSourceName}）`}`
    : `主模型：${globalDisplayName.value}（继承自工坊全局）`;
  const visionPart = hasDistinctVision.value
    ? `\n视觉/质检：${effectiveVisionDisplay.value}${normalizedBinding.value?.vision ? "（当前覆盖）" : `（继承自${props.inheritSourceName}）`}`
    : "\n视觉/质检：跟随主模型";
  return `${props.title}\n${textPart}${visionPart}`;
});

function buildRefFromKey(key: string): StudioAiModelRef | null {
  if (!key) return null;
  const matched = choiceByKey.value.get(key);
  if (!matched) return null;
  return {
    source: "host",
    providerId: matched.providerId,
    modelId: matched.modelId,
    label: matched.label,
  };
}

function emitUpdated(patch: Partial<StudioAiBinding>) {
  const next = normalizeBinding({
    ...(normalizedBinding.value ?? {}),
    ...patch,
  });
  emit("update:modelValue", next);
}

function handleSelectText(value: string) {
  emitUpdated({ text: buildRefFromKey(value) });
}

function handleSelectVision(value: string) {
  emitUpdated({ vision: buildRefFromKey(value) });
}

function handleResetAll() {
  emit("update:modelValue", null);
}

function handlePopoverShow() {
  if (modelChoices.value.length === 0) {
    void refreshModelChoices().catch(() => {});
  }
}

async function handleRefreshModels() {
  refreshing.value = true;
  try {
    await refreshModelChoices(true);
    ElMessage.success(`已刷新，共 ${modelChoices.value.length} 个可用模型`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error));
  } finally {
    refreshing.value = false;
  }
}

function handleOpenHostSettings() {
  popoverOpen.value = false;
  openSettingsPanel?.("languageModel");
}

function handleOpenGlobalConfig() {
  popoverOpen.value = false;
  emit("openGlobalConfig");
}
</script>

<style lang="scss" scoped>
.aiBindingTrigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--studioBorderStrong, var(--el-border-color));
  border-radius: var(--studioRadiusSm, 6px);
  background: var(--studioBgElevated, var(--el-fill-color-light));
  color: var(--studioText, var(--el-text-color-primary));
  font-size: 12px;
  line-height: 1.3;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;

  &:hover {
    border-color: var(--studioAccent, var(--el-color-primary));
    background: var(--studioBgHover, var(--el-fill-color));
  }

  &.field {
    width: 100%;
    justify-content: space-between;
    padding: 6px 10px;
    background: var(--studioBgInput, var(--el-fill-color-blank));
  }

  &.overridden {
    border-color: var(--studioAccentRing, var(--el-color-primary-light-5));
    background: var(--studioAccentSoft, var(--el-color-primary-light-9));
  }

  &.missing {
    border-color: var(--studioWarn, var(--el-color-warning));
  }

  .triggerMain {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 1 1 auto;
  }

  .statusDot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;

    &.ready {
      background: var(--studioSuccess, var(--el-color-success));
    }

    &.missing {
      background: var(--studioWarn, var(--el-color-warning));
    }
  }

  .scopeBadge {
    flex-shrink: 0;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--el-fill-color);
    color: var(--studioTextMuted, var(--el-text-color-secondary));
    font-size: 11px;

    &.custom {
      background: var(--studioAccent, var(--el-color-primary));
      color: var(--studioAccentInk, #ffffff);
    }
  }

  .triggerLabel {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 165px;
  }

  &.field .triggerLabel {
    max-width: none;
  }

  .visionChip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    max-width: 108px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--studioInfoSoft, rgba(2, 132, 199, 0.1));
    color: var(--studioInfo, #0284c7);
    font-size: 11px;

    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .caretIcon {
    flex-shrink: 0;
    color: var(--studioTextMuted, var(--el-text-color-secondary));
  }
}

.bindingPanel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--el-text-color-primary);

  .panelHead {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;

    .headTitle {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;

      strong {
        font-size: 13px;
        line-height: 1.3;
      }

      .headSub {
        font-size: 11px;
        color: var(--el-text-color-secondary);
      }
    }

    .headTools {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;

      .el-button {
        margin: 0;
        padding: 2px 6px;
      }
    }
  }

  .slotBlock {
    display: flex;
    flex-direction: column;
    gap: 5px;

    .slotHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;

      .slotLabel {
        font-size: 12px;
        font-weight: 500;
        color: var(--el-text-color-regular);
      }

      .slotState {
        font-size: 11px;
        padding: 0 5px;
        border-radius: 4px;
        background: var(--el-fill-color);
        color: var(--el-text-color-secondary);

        &.custom {
          background: var(--el-color-primary-light-9);
          color: var(--el-color-primary);
        }
      }
    }

    .slotSelect {
      width: 100%;
    }

    .slotHint {
      margin: 0;
      font-size: 11px;
      line-height: 1.45;
      color: var(--el-text-color-secondary);
    }
  }

  .emptyProviderTip {
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning-dark-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .panelFoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--el-border-color-lighter);

    .footSummary {
      font-size: 11px;
      color: var(--el-text-color-secondary);
    }

    .el-button {
      margin: 0;
    }
  }
}

.optionRow {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;

  .optionLabel {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
