<template>
  <div class="depsTab">
    <div class="generatorCard">
      <div class="cardHeader">
        <h4>Model / LoRA 下载命令生成器</h4>
        <el-segmented v-model="mode" :options="modeOptions" size="small" />
      </div>

      <div v-if="mode === 'model'" class="modelForm">
        <div class="formGrid">
          <el-input v-model="modelUrl" placeholder="粘贴模型直链（HuggingFace / Civitai / GitHub 等）" @blur="handleUrlBlur" />
          <el-input v-model="modelFilename" placeholder="保存文件名（留空自动从 URL 提取）" />
          <div class="dirRow">
            <el-select v-model="modelDir" filterable allowCreate style="flex: 1">
              <el-option v-for="dir in comfyModelDirectories" :key="dir.value" :label="dir.label" :value="dir.value" />
            </el-select>
            <el-button @click="autoInferDir">推断目录</el-button>
          </div>
        </div>
        <div v-if="previewCommand" class="previewRow">
          <code>{{ previewCommand }}</code>
          <div class="previewActions">
            <el-button size="small" type="primary" @click="appendModelCommand(false)">追加到正式下载</el-button>
            <el-button size="small" @click="appendModelCommand(true)">仅记入备选记录</el-button>
          </div>
        </div>
      </div>

      <div v-else class="loraForm">
        <el-input
          v-model="loraUrls"
          type="textarea"
          :rows="3"
          placeholder="每行粘贴一个 LoRA 下载链接，将批量生成写入 /workspace/ComfyUI/models/loras 的 wget -c 命令"
        />
        <div class="loraActions">
          <el-button size="small" :disabled="!loraUrls.trim()" @click="appendLoraCommands(true)">仅记入备选记录</el-button>
          <el-button size="small" type="primary" :disabled="!loraUrls.trim()" @click="appendLoraCommands(false)">批量追加到正式下载</el-button>
        </div>
      </div>
    </div>

    <div class="editorSection">
      <div class="editorToolbar">
        <span class="toolbarTitle">正式模型下载记录（参与一键下载 / 远端部署）</span>
        <div class="toolbarButtons">
          <el-button size="small" @click="normalizeCurrent">格式化去重</el-button>
          <el-button size="small" @click="copyScript('commands')">只复制下载命令</el-button>
          <el-button size="small" @click="copyScript('runpod')">复制 RunPod 脚本</el-button>
          <el-button size="small" @click="copyScript('aria2')">复制 aria2 脚本</el-button>
        </div>
      </div>
      <el-input
        :modelValue="modelLinks"
        class="shellEditor"
        type="textarea"
        :rows="12"
        placeholder="在此维护每次需要下载的模型命令，每行一条 wget / curl / hf download 命令"
        @update:modelValue="$emit('updateModelLinks', $event)"
      />
    </div>

    <div class="editorSection notesSection">
      <div class="editorToolbar">
        <span class="toolbarTitle">备选模型 / 多版本记录（仅作备忘，默认不参与自动下载）</span>
        <div class="toolbarButtons">
          <el-button size="small" @click="copyModelNotes">复制备选记录</el-button>
        </div>
      </div>
      <el-input
        :modelValue="modelNotes"
        class="shellEditor"
        type="textarea"
        :rows="7"
        placeholder="用于记录多个版本的 .safetensors（如 fp8 / bf16 / gguf 备选版本、备用镜像链接、可选 LoRA 等），保存后会随版本历史持久化，但不会混入一键下载与默认远端部署脚本。"
        @update:modelValue="$emit('updateModelNotes', $event)"
      />
    </div>

    <div v-if="modelNodes.length" class="detectedCard">
      <div class="cardHeader">
        <h4>工作流中识别到的模型加载节点（{{ modelNodes.length }}）</h4>
      </div>
      <div class="nodeTags">
        <div v-for="node in modelNodes" :key="node.nodeId" class="modelNodeItem">
          <span class="nodeTitle">#{{ node.nodeId }} {{ node.title }}</span>
          <span class="nodeType">{{ node.classType }}</span>
          <div v-if="node.models.length" class="modelFiles">
            <el-tag v-for="file in node.models" :key="file" size="small" effect="plain">{{ file }}</el-tag>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import type { ComfyWorkflowModelNode } from "./workflowApi";
import {
  buildAria2Script,
  buildRunpodScript,
  buildWgetCommand,
  comfyModelDirectories,
  extractDownloadCommandsOnly,
  extractFilenameFromUrl,
  inferModelDirectory,
  normalizeModelLinksText,
} from "./modelLinksHelper";

const props = defineProps<{
  modelLinks: string;
  modelNotes: string;
  modelNodes: ComfyWorkflowModelNode[];
}>();

const emit = defineEmits<{
  updateModelLinks: [value: string];
  updateModelNotes: [value: string];
}>();

const mode = ref<"model" | "lora">("model");
const modeOptions = [
  { label: "单个 Model", value: "model" },
  { label: "批量 LoRA", value: "lora" },
];
const modelUrl = ref("");
const modelFilename = ref("");
const modelDir = ref("/workspace/ComfyUI/models/checkpoints");
const loraUrls = ref("");

const previewCommand = computed(() => buildWgetCommand(modelDir.value, modelFilename.value, modelUrl.value));

function handleUrlBlur() {
  if (!modelUrl.value.trim()) return;
  if (!modelFilename.value.trim()) {
    modelFilename.value = extractFilenameFromUrl(modelUrl.value);
  }
  modelDir.value = inferModelDirectory(modelFilename.value, modelUrl.value);
}

function autoInferDir() {
  modelDir.value = inferModelDirectory(modelFilename.value || extractFilenameFromUrl(modelUrl.value), modelUrl.value);
  ElMessage.success("已自动推断目标目录");
}

function appendLines(lines: string[], toNotes = false) {
  if (toNotes) {
    const merged = [props.modelNotes.trim(), ...lines].filter(Boolean).join("\n");
    emit("updateModelNotes", merged);
    return;
  }
  const merged = normalizeModelLinksText([props.modelLinks, ...lines].filter(Boolean).join("\n"));
  emit("updateModelLinks", merged);
}

function appendModelCommand(toNotes = false) {
  if (!previewCommand.value) return;
  appendLines([previewCommand.value], toNotes);
  modelUrl.value = "";
  modelFilename.value = "";
  ElMessage.success(toNotes ? "已记入备选模型记录" : "已追加到正式下载记录");
}

function appendLoraCommands(toNotes = false) {
  const cmds = loraUrls.value
    .split(/\r?\n/)
    .map(url => url.trim())
    .filter(Boolean)
    .map(url => buildWgetCommand("/workspace/ComfyUI/models/loras", "", url))
    .filter(Boolean);
  if (cmds.length === 0) return;
  appendLines(cmds, toNotes);
  loraUrls.value = "";
  ElMessage.success(`已追加 ${cmds.length} 条 LoRA 命令到${toNotes ? "备选记录" : "正式下载"}`);
}

async function copyModelNotes() {
  if (!props.modelNotes.trim()) return ElMessage.warning("当前备选记录为空");
  await navigator.clipboard.writeText(props.modelNotes);
  ElMessage.success("已复制备选模型记录");
}

function normalizeCurrent() {
  const normalized = normalizeModelLinksText(props.modelLinks);
  emit("updateModelLinks", normalized);
  ElMessage.success("已规范化链接并去重");
}

async function copyScript(kind: "commands" | "runpod" | "aria2") {
  const text = kind === "commands"
    ? extractDownloadCommandsOnly(props.modelLinks)
    : kind === "runpod"
      ? buildRunpodScript(props.modelLinks)
      : buildAria2Script(props.modelLinks);
  if (!text.trim()) return ElMessage.warning("当前没有可复制的下载命令");
  await navigator.clipboard.writeText(text);
  const label = kind === "commands" ? "下载命令" : kind === "runpod" ? "RunPod 脚本" : "aria2 脚本";
  ElMessage.success(`已复制 ${label}`);
}
</script>

<style lang="scss" scoped>
.depsTab {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .generatorCard,
  .detectedCard {
    padding: 14px 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color-overlay);

    .cardHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;

      h4 {
        margin: 0;
        font-size: 14px;
        font-weight: 600;
      }
    }
  }

  .modelForm {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .formGrid {
      display: grid;
      grid-template-columns: 1.4fr 1fr 1.2fr;
      gap: 8px;

      @media (max-width: 1100px) {
        grid-template-columns: minmax(0, 1fr);
      }

      .dirRow {
        display: flex;
        gap: 6px;
      }
    }

    .previewRow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      border-radius: var(--ui-radius-small);
      background: var(--el-fill-color-light);

      code {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
      }

      .previewActions {
        display: flex;
        flex-shrink: 0;
        gap: 6px;
      }
    }
  }

  .loraForm {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .loraActions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  }

  .editorSection {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .editorToolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;

      .toolbarTitle {
        font-size: 13px;
        font-weight: 600;
      }

      .toolbarButtons {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .shellEditor {
      :deep(textarea) {
        font-family: "Cascadia Code", "Consolas", monospace;
        font-size: 12px;
        line-height: 1.55;
      }
    }
  }

  .nodeTags {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 10px;

    .modelNodeItem {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 10px;
      border-radius: var(--ui-radius-small);
      background: var(--el-fill-color-light);

      .nodeTitle {
        font-size: 13px;
        font-weight: 600;
      }

      .nodeType {
        font-size: 11px;
        color: var(--el-text-color-secondary);
      }

      .modelFiles {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
      }
    }
  }
}
</style>
