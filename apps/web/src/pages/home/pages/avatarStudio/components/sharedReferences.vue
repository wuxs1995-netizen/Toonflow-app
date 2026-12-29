<template>
  <div
    class="fieldGroup sharedRefDropZone"
    :class="{ draggingOver: draggingZone && !disabled && !checking }"
    :aria-busy="checking"
    @dragover="onZoneDragOver"
    @dragleave="onZoneDragLeave"
    @drop="onZoneDrop"
  >
    <div class="fieldLabel">
      <span>整批共用参考图（可选）</span>
      <span class="mutedText num">{{ checking ? "正在检查…" : `${files.length} / 2` }}</span>
    </div>
    <input
      ref="inputRef"
      type="file"
      hidden
      :multiple="files.length === 0"
      accept="image/png,image/jpeg,image/webp"
      :disabled="disabled || checking"
      @change="handleSelect"
    />
    <div
      v-for="(item, index) in previews"
      :key="item.key"
      class="sharedReference"
      :class="{ slotDragOver: draggingSlot === index }"
      @dragover.stop="onSlotDragOver($event, index)"
      @dragleave="onSlotDragLeave($event, index)"
      @drop.stop="onSlotDrop($event, index)"
    >
      <img :src="item.url" alt="" width="44" height="44" />
      <strong>图 {{ index + 2 }}</strong>
      <span class="sharedReferenceName" :title="item.file.name">{{ item.file.name }}</span>
      <button
        type="button"
        class="studioBtn btnSm btnIcon btnGhost"
        :title="`替换图 ${index + 2}`"
        :aria-label="`替换图 ${index + 2}`"
        :disabled="disabled || checking"
        @click="pick(index)"
      >
        <icon-replace :size="14" />
      </button>
      <button
        type="button"
        class="studioBtn btnSm btnIcon btnGhost"
        :title="`移除图 ${index + 2}`"
        :aria-label="`移除图 ${index + 2}`"
        :disabled="disabled || checking"
        @click="removeFile(index)"
      >
        <icon-x :size="15" />
      </button>
    </div>
    <button
      v-if="files.length < 2"
      type="button"
      class="studioBtn sharedReferenceAdd"
      :disabled="disabled || checking"
      title="点击选择或直接拖拽 PNG、JPEG、WebP 图片至此（每张不超过 16 MB）"
      @click="pick(files.length)"
    >
      <icon-photo-plus :size="15" />
      {{ draggingZone ? "松开鼠标上传参考图" : files.length ? "上传或拖拽图 3" : "上传或拖拽参考图（图 2、图 3）" }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { IconPhotoPlus, IconReplace, IconX } from "@tabler/icons-vue";
import { useStudio } from "../useStudio";

const props = defineProps<{
  files: File[];
  disabled: boolean;
  checking: boolean;
}>();

const emit = defineEmits<{
  change: [files: File[]];
  checking: [value: boolean];
}>();

const { pushToast } = useStudio();
const inputRef = ref<HTMLInputElement | null>(null);
const previews = ref<{ key: string; file: File; url: string }[]>([]);
const draggingZone = ref(false);
const draggingSlot = ref<number | null>(null);
let targetIndex = 0;
let alive = true;

function revokeAll() {
  for (const item of previews.value) URL.revokeObjectURL(item.url);
}

watch(
  () => props.files,
  next => {
    revokeAll();
    previews.value = next.map((file, idx) => ({
      key: `${idx}-${file.name}-${file.size}-${file.lastModified}`,
      file,
      url: URL.createObjectURL(file),
    }));
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  alive = false;
  revokeAll();
  emit("checking", false);
});

async function validateReference(file: File) {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) || (file.type && !/^image\/(png|jpeg|webp)$/.test(file.type))) {
    throw new Error("共用参考图仅支持 PNG、JPEG 和 WebP");
  }
  if (file.size > 16 * 1024 * 1024) throw new Error("每张共用参考图不能超过 16 MB");
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error(`无法读取参考图「${file.name}」，请重新选择`);
  }
}

function pick(index: number) {
  if (!inputRef.value) return;
  targetIndex = index;
  inputRef.value.click();
}

function removeFile(index: number) {
  emit("change", props.files.filter((_, i) => i !== index));
}

async function applyFiles(picked: File[], index: number) {
  if (!picked.length || props.disabled || props.checking) return;
  const maxAdd = index < props.files.length ? 1 : 2 - props.files.length;
  if (maxAdd <= 0 || picked.length > maxAdd) {
    pushToast({ kind: "error", text: "每批最多使用 2 张共用参考图" });
    return;
  }
  emit("checking", true);
  try {
    await Promise.all(picked.map(validateReference));
    const next = [...props.files];
    next.splice(index, index < props.files.length ? 1 : 0, ...picked);
    if (alive) emit("change", next);
  } catch (error) {
    if (alive) pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    if (alive) emit("checking", false);
  }
}

async function handleSelect(event: Event) {
  const el = event.currentTarget as HTMLInputElement;
  const picked = Array.from(el.files ?? []);
  el.value = "";
  await applyFiles(picked, targetIndex);
}

function hasFileTransfer(event: DragEvent): boolean {
  return Boolean(event.dataTransfer?.types.includes("Files"));
}

function onZoneDragOver(event: DragEvent) {
  if (props.disabled || props.checking || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  draggingZone.value = true;
}

function onZoneDragLeave(event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null;
  if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
  draggingZone.value = false;
  draggingSlot.value = null;
}

async function onZoneDrop(event: DragEvent) {
  draggingZone.value = false;
  draggingSlot.value = null;
  if (props.disabled || props.checking || !hasFileTransfer(event)) return;
  event.preventDefault();
  const picked = Array.from(event.dataTransfer?.files ?? []);
  await applyFiles(picked, props.files.length);
}

function onSlotDragOver(event: DragEvent, index: number) {
  if (props.disabled || props.checking || !hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  draggingZone.value = false;
  draggingSlot.value = index;
}

function onSlotDragLeave(event: DragEvent, index: number) {
  const current = event.currentTarget as HTMLElement | null;
  if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
  if (draggingSlot.value === index) draggingSlot.value = null;
}

async function onSlotDrop(event: DragEvent, index: number) {
  draggingZone.value = false;
  draggingSlot.value = null;
  if (props.disabled || props.checking || !hasFileTransfer(event)) return;
  event.preventDefault();
  const picked = Array.from(event.dataTransfer?.files ?? []);
  await applyFiles(picked.slice(0, 1), index);
}
</script>

<style lang="scss" scoped>
.sharedRefDropZone {
  padding: 6px;
  margin: -6px;
  border-radius: var(--studioRadius);
  border: 1.5px dashed transparent;
  transition: border-color 0.15s ease, background-color 0.15s ease;

  &.draggingOver {
    border-color: var(--studioAccent);
    background: var(--studioAccentSoft);
  }

  .slotDragOver {
    border-color: var(--studioAccent);
    background: var(--studioAccentSoft);
  }
}
</style>
