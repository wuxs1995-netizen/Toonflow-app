<template>
  <div class="deployTab">
    <div class="deployCard">
      <div class="cardHeader">
        <div>
          <h4>1. Vast.ai 连接信息（vast-connect-info.sh）</h4>
          <p class="cardSub">先复制脚本到 Vast.ai 实例执行，再把输出的 CODEX_VAST_CONNECT_BEGIN ... END 块粘贴到下方（自动本地记忆）。</p>
        </div>
        <div class="headerButtons">
          <el-button size="small" type="primary" :loading="loadingScript" @click="copyConnectScript">复制 vast-connect-info.sh</el-button>
          <el-button size="small" @click="downloadConnectScript">下载 .sh</el-button>
          <el-button size="small" text @click="showScriptPreview = !showScriptPreview">
            {{ showScriptPreview ? "收起脚本" : "查看脚本" }}
          </el-button>
        </div>
      </div>

      <pre v-if="showScriptPreview && connectScript" class="scriptPreview">{{ connectScript }}</pre>

      <div class="connectGrid">
        <el-input
          v-model="connectInfo"
          class="monoInput"
          type="textarea"
          :rows="6"
          placeholder="粘贴 Vast.ai 实例输出的 CODEX_VAST_CONNECT_BEGIN ... CODEX_VAST_CONNECT_END 连接块"
          @input="persistConnectInfo"
        />
        <div class="connectSide">
          <el-input v-model="comfyRoot" size="small" placeholder="ComfyUI 根目录，默认 /workspace/ComfyUI" @input="persistComfyRoot" />
          <div class="quickStatus">
            <el-tag :type="hasConnectBlock ? 'success' : 'info'" size="small">
              {{ hasConnectBlock ? "已填写连接信息" : "未填写连接信息" }}
            </el-tag>
            <el-button v-if="connectInfo.trim()" size="small" text @click="clearConnectInfo">清空</el-button>
          </div>
          <div v-if="parsedPreview" class="parsedBox">
            <div v-if="parsedPreview.instanceId">实例：<strong>{{ parsedPreview.instanceId }}</strong></div>
            <div v-if="parsedPreview.gpu">GPU：<strong>{{ parsedPreview.gpu }}</strong></div>
            <div v-if="parsedPreview.ssh">SSH：<strong>{{ parsedPreview.ssh }}</strong></div>
            <div v-if="parsedPreview.jupyter">Jupyter：<strong>已检测到</strong></div>
          </div>
        </div>
      </div>
    </div>

    <div class="deployCard">
      <div class="cardHeader">
        <div>
          <h4>2. 生成并复制 Agent 引导信息</h4>
          <p class="cardSub">自动汇总 Vast 连接信息、正式模型依赖（默认指引 aria2c 下载）、自定义节点说明与工作流 JSON，一键复制发给 Agent 即可直接执行部署与排错。</p>
        </div>
        <div class="headerButtons">
          <span class="charCount">{{ agentPrompt.length.toLocaleString() }} 字符</span>
          <el-button type="primary" @click="copyAgentPrompt">一键复制给 Agent</el-button>
        </div>
      </div>

      <div class="optionsRow">
        <el-checkbox v-model="includeConnect">包含 Vast 连接信息</el-checkbox>
        <el-checkbox v-model="includeModelLinks">包含正式模型依赖（{{ modelLinkCount }} 行）</el-checkbox>
        <el-checkbox v-model="includePurpose">包含用途/自定义节点说明</el-checkbox>
        <el-checkbox v-model="includeModelNotes">附带备选模型记录（仅参考）</el-checkbox>
        <el-checkbox v-model="includeWorkflowJson">包含完整工作流 JSON</el-checkbox>
        <el-checkbox v-model="preferAria2">指定优先使用 aria2c 16线程下载</el-checkbox>
      </div>

      <el-input
        v-model="extraNote"
        size="small"
        placeholder="可选：补充给 Agent 的额外要求（例如：部署后重启 ComfyUI 并验证节点是否全部加载成功）"
      />

      <el-input
        :modelValue="agentPrompt"
        class="monoInput promptPreview"
        type="textarea"
        :rows="18"
        readonly
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { workflowApi } from "./workflowApi";
import type { WorkflowDraft } from "./overviewTab.vue";

const props = defineProps<{
  workflowId: string;
  draft: WorkflowDraft;
}>();

const connectStorageKey = "toonflow-vast-connect-info";
const comfyRootStorageKey = "toonflow-vast-comfy-root";

const connectScript = ref("");
const loadingScript = ref(false);
const showScriptPreview = ref(false);
const connectInfo = ref(localStorage.getItem(connectStorageKey) ?? "");
const comfyRoot = ref(localStorage.getItem(comfyRootStorageKey) ?? "/workspace/ComfyUI");

const includeConnect = ref(true);
const includeModelLinks = ref(true);
const includePurpose = ref(true);
const includeModelNotes = ref(false);
const includeWorkflowJson = ref(true);
const preferAria2 = ref(true);
const extraNote = ref("");

const hasConnectBlock = computed(() => Boolean(connectInfo.value.trim()));

const modelLinkCount = computed(() =>
  props.draft.modelLinks.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#")).length,
);

const parsedPreview = computed(() => {
  const raw = connectInfo.value.trim();
  if (!raw) return null;
  const pick = (key: string) => {
    const match = raw.match(new RegExp(`^${key}=(.+)$`, "m"));
    const val = match?.[1]?.trim() ?? "";
    return val && !val.startsWith("UNAVAILABLE") ? val : "";
  };
  const instanceId = pick("INSTANCE_ID");
  const gpu = pick("GPU");
  const ssh = pick("SSH_DIRECT");
  const jupyter = pick("JUPYTER_API");
  if (!instanceId && !gpu && !ssh && !jupyter) return null;
  return { instanceId, gpu, ssh, jupyter };
});

const safeWorkflowFilename = computed(() => {
  const clean = (props.draft.name || "workflow").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim();
  return `${clean || "workflow"}.json`;
});

const agentPrompt = computed(() => {
  const root = comfyRoot.value.trim().replace(/\/+$/, "") || "/workspace/ComfyUI";
  const sections: string[] = [
    `请帮我将以下 ComfyUI 工作流部署到我的 Vast.ai 实例，并完成所需模型下载、节点检查与问题修复。`,
    "",
    "## 基本信息",
    `- 工作流名称：${props.draft.name || "未命名工作流"}`,
    `- 分类分组：${props.draft.category || "未分组"}`,
    `- 目标 ComfyUI 根目录：\`${root}\``,
    `- 工作流保存路径：\`${root}/user/default/workflows/${safeWorkflowFilename.value}\``,
  ];

  if (props.draft.description.trim()) {
    sections.push(`- 工作流说明：${props.draft.description.trim()}`);
  }

  sections.push(
    "",
    "## 执行要求",
    `1. 通过下方连接信息连接到 Vast.ai 实例。`,
    preferAria2.value
      ? `2. 优先使用 \`aria2c -c -x 16 -s 16 --auto-file-renaming=false\` 断点续传下载下方【需要下载的模型】（如未安装 aria2 请先 \`apt-get update && apt-get install -y aria2\`，不可用时回退 \`wget -c\`）；已存在且完整的同名文件直接跳过。`
      : `2. 下载下方【需要下载的模型】，已存在且完整的同名文件直接跳过。`,
    `3. 将下方工作流 JSON 写入 \`${root}/user/default/workflows/${safeWorkflowFilename.value}\`。`,
    `4. 检查自定义节点是否缺失或导入报错，如有问题请直接安装修复并重启 ComfyUI 验证可用。`,
  );

  if (extraNote.value.trim()) {
    sections.push(`5. 额外要求：${extraNote.value.trim()}`);
  }

  if (includeConnect.value) {
    sections.push(
      "",
      "## Vast.ai 连接信息",
      "```text",
      connectInfo.value.trim() || "（请先粘贴 CODEX_VAST_CONNECT_BEGIN ... CODEX_VAST_CONNECT_END）",
      "```",
    );
  }

  if (includeModelLinks.value) {
    sections.push(
      "",
      "## 需要下载的模型（正式依赖）",
      "```bash",
      props.draft.modelLinks.trim() || "# 当前工作流未填写正式模型下载记录",
      "```",
    );
  }

  if (includePurpose.value && props.draft.purpose.trim()) {
    sections.push(
      "",
      "## 自定义节点 / 用途说明",
      "```bash",
      props.draft.purpose.trim(),
      "```",
    );
  }

  if (includeModelNotes.value && props.draft.modelNotes.trim()) {
    sections.push(
      "",
      "## 备选模型 / 多版本记录（仅供参考，除非明确指定否则不要下载）",
      "```text",
      props.draft.modelNotes.trim(),
      "```",
    );
  }

  if (includeWorkflowJson.value) {
    const jsonText = props.draft.workflowJson.trim() || props.draft.apiPromptJson.trim();
    sections.push(
      "",
      `## 工作流 JSON（保存为 ${safeWorkflowFilename.value}）`,
      "```json",
      jsonText || "{}",
      "```",
    );
  }

  return sections.join("\n");
});

onMounted(() => {
  void loadConnectScript();
});

async function loadConnectScript() {
  loadingScript.value = true;
  try {
    const res = await workflowApi.vastConnectScript();
    connectScript.value = res.script;
  } catch {
    // 忽略初始化失败
  } finally {
    loadingScript.value = false;
  }
}

async function copyConnectScript() {
  if (!connectScript.value) await loadConnectScript();
  if (!connectScript.value) return ElMessage.error("未能获取连接脚本");
  await navigator.clipboard.writeText(connectScript.value);
  ElMessage.success("已复制 vast-connect-info.sh");
}

function downloadConnectScript() {
  if (!connectScript.value) return ElMessage.warning("连接脚本尚未加载");
  const blob = new Blob([connectScript.value], { type: "text/x-sh" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "vast-connect-info.sh";
  link.click();
  URL.revokeObjectURL(url);
}

function persistConnectInfo() {
  if (connectInfo.value.trim()) localStorage.setItem(connectStorageKey, connectInfo.value);
  else localStorage.removeItem(connectStorageKey);
}

function persistComfyRoot() {
  localStorage.setItem(comfyRootStorageKey, comfyRoot.value.trim() || "/workspace/ComfyUI");
}

function clearConnectInfo() {
  connectInfo.value = "";
  localStorage.removeItem(connectStorageKey);
}

async function copyAgentPrompt() {
  await navigator.clipboard.writeText(agentPrompt.value);
  ElMessage.success("已复制 Agent 引导内容，可直接粘贴发送给 Agent");
}
</script>

<style lang="scss" scoped>
.deployTab {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .deployCard {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: var(--ui-radius);
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color-overlay);

    .cardHeader {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;

      h4 {
        margin: 0 0 4px;
        font-size: 14px;
        font-weight: 600;
      }

      .cardSub {
        margin: 0;
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }

      .headerButtons {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;

        .charCount {
          font-size: 12px;
          color: var(--el-text-color-secondary);
        }
      }
    }

    .scriptPreview {
      max-height: 220px;
      overflow: auto;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--ui-radius-small);
      background: var(--el-fill-color-darker);
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 11px;
      line-height: 1.45;
    }

    .connectGrid {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(240px, 0.8fr);
      gap: 12px;

      @media (max-width: 1000px) {
        grid-template-columns: minmax(0, 1fr);
      }

      .connectSide {
        display: flex;
        flex-direction: column;
        gap: 8px;

        .quickStatus {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .parsedBox {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px;
          border-radius: var(--ui-radius-small);
          background: var(--el-fill-color-light);
          font-size: 12px;
          word-break: break-all;
        }
      }
    }

    .optionsRow {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 14px;
    }

    .monoInput {
      :deep(textarea) {
        font-family: "Cascadia Code", "Consolas", monospace;
        font-size: 12px;
        line-height: 1.5;
      }
    }
  }
}
</style>
