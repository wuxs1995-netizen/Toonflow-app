<template>
  <div class="collapsible">
    <button type="button" class="collapsibleHead" @click="open = !open">
      <span class="headTitle">
        <icon-chevron-down v-if="open" :size="14" />
        <icon-chevron-right v-else :size="14" />
        高级工作流参数
        <span v-if="modifiedCount > 0" class="studioTag accent">已调整 {{ modifiedCount }} 项</span>
      </span>
      <span
        v-if="modifiedCount > 0 && open"
        class="mutedText resetAction"
        @click.stop="resetDefaults"
      >
        <icon-rotate :size="11" />
        重置
      </span>
    </button>

    <div v-if="open" class="collapsibleBody">
      <template v-for="field in visibleFields" :key="field.key">
        <label v-if="field.type === 'boolean'" class="paramRowInline clickable">
          <span>{{ field.label }}</span>
          <input
            type="checkbox"
            :checked="Boolean(values[field.key] ?? field.default)"
            class="paramCheckbox"
            @change="setField(field.key, ($event.target as HTMLInputElement).checked)"
          />
        </label>

        <div v-else-if="field.type === 'select' && field.options" class="paramRow">
          <div class="fieldLabel">
            <span>{{ field.label }}</span>
          </div>
          <select
            class="studioSelect"
            :value="String(values[field.key] ?? field.default)"
            @change="setField(field.key, Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="opt in field.options" :key="opt" :value="opt">
              {{ opt }} px
            </option>
          </select>
        </div>

        <div v-else class="paramRow">
          <div class="fieldLabel">
            <span>{{ field.label }}</span>
            <span class="mono num accentValue">
              {{ String(values[field.key] ?? field.default) }}
            </span>
          </div>
          <div class="rangeRow">
            <input
              type="range"
              :min="field.min"
              :max="field.max"
              :step="field.step"
              :value="Number(values[field.key] ?? field.default)"
              @input="setField(field.key, Number(($event.target as HTMLInputElement).value))"
            />
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconChevronDown, IconChevronRight, IconRotate } from "@tabler/icons-vue";
import type { WorkflowSchema } from "../types";

const props = withDefaults(defineProps<{
  schema: WorkflowSchema;
  values: Record<string, boolean | number>;
  defaultOpen?: boolean;
}>(), {
  defaultOpen: false,
});

const emit = defineEmits<{ change: [next: Record<string, boolean | number>] }>();

const open = ref(props.defaultOpen);

const modifiedCount = computed(() =>
  props.schema.params.filter(p => props.values[p.key] !== undefined && props.values[p.key] !== p.default).length,
);

const visibleFields = computed(() =>
  props.schema.params.filter(field => !field.dependsOn || Boolean(props.values[field.dependsOn])),
);

function setField(key: string, val: boolean | number) {
  emit("change", { ...props.values, [key]: val });
}

function resetDefaults() {
  const out: Record<string, boolean | number> = {};
  for (const field of props.schema.params) out[field.key] = field.default;
  emit("change", out);
}
</script>

<style lang="scss" scoped>
.headTitle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.resetAction {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
}

.clickable {
  cursor: pointer;
}

.paramCheckbox {
  width: 16px;
  height: 16px;
  accent-color: var(--studioAccent);
}

.accentValue {
  color: var(--studioAccent);
}
</style>
