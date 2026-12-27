<template>
  <div class="modelCheck">
    <div class="fieldLabel">
      <span>Seed Hunter v3.6</span>
      <button
        type="button"
        class="studioBtn btnSm btnGhost"
        :disabled="checking"
        title="重新检查 ComfyUI 模型"
        @click="revision++"
      >
        <icon-refresh :size="12" :class="{ spin: checking }" />
        {{ checking ? "检查模型中" : missing?.length === 0 ? "模型已就绪" : "重新检查" }}
      </button>
    </div>
    <span v-if="error" class="errorText" role="alert">模型检查失败：{{ error }}</span>
    <details v-if="missing && missing.length > 0">
      <summary>ComfyUI 缺少 {{ missing.length }} 个 H3 模型</summary>
      <ul class="mutedText mono">
        <li v-for="name in missing" :key="name">{{ name }}</li>
      </ul>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { IconRefresh } from "@tabler/icons-vue";
import { studioApi } from "../api";

const emit = defineEmits<{ ready: [isReady: boolean] }>();

const revision = ref(0);
const missing = ref<string[] | null>(null);
const error = ref("");
const checking = computed(() => !missing.value && !error.value);

let activeToken = 0;

watch(
  revision,
  () => {
    const token = ++activeToken;
    emit("ready", false);
    missing.value = null;
    error.value = "";
    studioApi.checkH3Models().then(result => {
      if (token !== activeToken) return;
      missing.value = result.missing;
      emit("ready", result.missing.length === 0);
    }).catch(err => {
      if (token === activeToken) {
        error.value = err instanceof Error ? err.message : String(err);
      }
    });
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  activeToken++;
});
</script>
