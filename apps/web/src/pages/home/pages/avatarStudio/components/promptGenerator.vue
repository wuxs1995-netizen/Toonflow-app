<template>
  <button type="button" class="studioBtn btnSm btnGhost" @click="open">
    <icon-wand :size="14" aria-hidden="true" />
    生成提示词
  </button>
</template>

<script setup lang="ts">
import { inject } from "vue";
import { IconWand } from "@tabler/icons-vue";
import { openPromptGeneratorKey } from "../../promptGenerator/context";
import type { WorkflowKind } from "../types";

const props = defineProps<{ mode: WorkflowKind; seconds?: number }>();
const prompt = defineModel<string>({ required: true });
const openPromptGenerator = inject(openPromptGeneratorKey);

function open() {
  openPromptGenerator?.({ mode: props.mode, seconds: props.seconds, prompt });
}
</script>
