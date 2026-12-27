<template>
  <div v-if="failed" class="missingPlaceholder">
    <span>无法读取图片</span>
  </div>
  <div v-else ref="hostRef" class="cachedImageHost">
    <img
      v-if="resolved"
      :src="resolved"
      :alt="alt"
      :class="imageClass"
      loading="lazy"
      decoding="async"
      @error="handleError"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { getThumbnailUrl } from "../thumbCache";

const props = withDefaults(defineProps<{
  src: string;
  cacheKey?: string;
  alt: string;
  imageClass?: string;
  fullRes?: boolean;
}>(), {
  fullRes: false,
});

const emit = defineEmits<{ error: [] }>();

const hostRef = ref<HTMLDivElement | null>(null);
const resolved = ref(props.fullRes ? props.src : "");
const failed = ref(false);
const visible = ref(props.fullRes);
let observer: IntersectionObserver | null = null;
let requestToken = 0;

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
}

function observeVisibility() {
  stopObserver();
  failed.value = false;
  if (props.fullRes) {
    resolved.value = props.src;
    visible.value = true;
    return;
  }
  const el = hostRef.value;
  if (!el || typeof IntersectionObserver === "undefined") {
    visible.value = true;
    return;
  }
  observer = new IntersectionObserver(
    entries => {
      if (entries.some(e => e.isIntersecting)) {
        visible.value = true;
        stopObserver();
      }
    },
    { rootMargin: "240px" },
  );
  observer.observe(el);
}

async function loadImage() {
  if (!visible.value || props.fullRes) return;
  const token = ++requestToken;
  const key = props.cacheKey || props.src;
  try {
    const url = await getThumbnailUrl(key, props.src);
    if (token === requestToken) resolved.value = url;
  } catch {
    if (token === requestToken) resolved.value = props.src;
  }
}

function handleError() {
  failed.value = true;
  emit("error");
}

onMounted(() => {
  observeVisibility();
  void loadImage();
});

watch(() => [props.src, props.fullRes], () => {
  observeVisibility();
  void loadImage();
});

watch(() => [visible.value, props.cacheKey, props.src], () => {
  void loadImage();
});

onBeforeUnmount(() => {
  requestToken++;
  stopObserver();
});
</script>

<style lang="scss" scoped>
.cachedImageHost {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}
</style>
