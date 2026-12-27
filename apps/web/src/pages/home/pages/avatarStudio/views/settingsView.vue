<template>
  <div class="pageScroll settingsContainer">
    <div class="pageHeader">
      <div>
        <h2 class="pageTitle">工作台设置</h2>
        <span class="mutedText">配置 ComfyUI 连接、AI 起草接口、默认审批策略与本地缓存。</span>
      </div>
    </div>

    <form class="settingsForm" @submit.prevent="handleSaveSettings">
      <section class="cardPanel settingsCard">
        <div class="sectionHead">
          <strong class="sectionHeading">ComfyUI 渲染引擎</strong>
          <span class="studioTag" :class="comfyStatus?.connected ? 'accent' : 'danger'">
            {{ comfyStatus?.connected ? "WebSocket 已连接" : "未连接" }}
          </span>
        </div>

        <div class="fieldGroup">
          <span class="fieldLabel">ComfyUI 服务地址</span>
          <div class="serverInputRow">
            <input v-model="server" class="studioInput mono" placeholder="http://127.0.0.1:18190" />
            <button type="button" class="studioBtn" :disabled="testing" @click="handleTestComfy">
              <icon-refresh :size="14" :class="{ spin: testing }" />
              {{ testing ? "探测中…" : "测试连接" }}
            </button>
          </div>
        </div>

        <div v-if="testResult" class="testResultBox" :class="testResult.ok ? 'ok' : 'fail'">
          <div class="testResultHead">
            <icon-circle-check v-if="testResult.ok" :size="15" class="okIcon" />
            <icon-circle-x v-else :size="15" class="failIcon" />
            <span>{{ testResult.message }}</span>
          </div>
          <div v-for="(d, i) in testResult.devices || []" :key="i" class="mutedText mono deviceRow">
            <icon-cpu :size="13" />
            <span>{{ d.name }}</span>
            <span v-if="d.vramTotal">· 显存剩余 {{ formatBytes(d.vramFree) }} / {{ formatBytes(d.vramTotal) }}</span>
          </div>
        </div>

        <div class="fieldGroup policyField">
          <span class="fieldLabel">新建批次默认审核策略</span>
          <select v-model="approvalPolicy" class="studioSelect">
            <option value="first">首张审核后继续（推荐）</option>
            <option value="none">全自动连续执行</option>
            <option value="every">逐张审核确认</option>
          </select>
        </div>
      </section>

      <section class="cardPanel settingsCard">
        <div class="sectionHead">
          <strong class="sectionHeading">AI 提示词起草服务（OpenAI 兼容接口）</strong>
          <span class="studioTag" :class="bootstrap?.aiKeyConfigured ? 'accent' : 'warn'">
            {{ bootstrap?.aiKeyConfigured ? "密钥就绪" : "未检测到密钥" }}
          </span>
        </div>

        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">Chat Completions 接口地址</span>
            <input v-model="endpoint" class="studioInput mono" placeholder="https://api.openai.com/v1" />
          </div>
          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>模型名称</span>
              <button
                type="button"
                class="studioBtn btnSm btnGhost"
                :disabled="loadingModels || !endpoint.trim()"
                @click="handleFetchModels"
              >
                <icon-refresh :size="12" :class="{ spin: loadingModels }" />
                {{ loadingModels ? "获取中…" : "获取模型" }}
              </button>
            </div>
            <input
              v-model="model"
              class="studioInput mono"
              list="studioSettingsModelOptions"
              placeholder="输入或选择模型 ID"
            />
            <datalist id="studioSettingsModelOptions">
              <option v-for="item in remoteModels" :key="item" :value="item" />
            </datalist>
          </div>
        </div>

        <div class="gridTwo">
          <div class="fieldGroup">
            <span class="fieldLabel">Temperature ({{ temperature }})</span>
            <input v-model.number="temperature" type="range" min="0" max="1.5" step="0.05" class="tempRange" />
          </div>
          <div class="fieldGroup">
            <span class="fieldLabel">每轮起草条数 (1–25)</span>
            <input v-model.number="batchSize" class="studioInput num" type="number" min="1" max="25" />
          </div>
        </div>

        <div class="fieldGroup">
          <div class="fieldLabel">
            <span>自定义 API Key（留空则沿用环境变量 UNLID_API_KEY 或本机 DPAPI）</span>
            <button type="button" class="studioBtn btnSm btnGhost" @click="handleClearApiKey">清除自定义 Key</button>
          </div>
          <input
            v-model="apiKeyInput"
            class="studioInput mono"
            type="password"
            placeholder="输入新密钥以覆盖保存（不会回显已保存的密钥）"
            autocomplete="off"
          />
        </div>
      </section>

      <div class="saveRow">
        <button type="submit" class="studioBtn btnPrimary btnLg" :disabled="saving">
          <icon-device-floppy :size="15" />
          {{ saving ? "保存中…" : "保存全部设置" }}
        </button>
      </div>
    </form>

    <section class="cardPanel cacheCard">
      <div>
        <strong>本地缩略图缓存（IndexedDB WebP）</strong>
        <div class="mutedText">自动将高分辨率 PNG 缩放缓存为轻量 WebP 缩略图，大幅降低大图库内存占用。</div>
      </div>
      <button type="button" class="studioBtn" @click="handleClearThumbCache">
        <icon-trash :size="14" />
        清空缩略图缓存
      </button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { IconCircleCheck, IconCircleX, IconCpu, IconDeviceFloppy, IconRefresh, IconTrash } from "@tabler/icons-vue";
import { studioApi } from "../api";
import { formatBytes } from "../naming";
import { clearThumbnailCache } from "../thumbCache";
import type { ApprovalPolicy } from "../types";
import { useStudio } from "../useStudio";

const { bootstrap, comfyStatus, applyBootstrap, pushToast } = useStudio();

const server = ref(bootstrap.value?.server || "http://127.0.0.1:18190");
const endpoint = ref(bootstrap.value?.aiConfig.endpoint || "");
const model = ref(bootstrap.value?.aiConfig.model || "");
const temperature = ref(bootstrap.value?.aiConfig.temperature ?? 0.85);
const batchSize = ref(bootstrap.value?.aiConfig.batchSize ?? 10);
const apiKeyInput = ref("");
const approvalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const saving = ref(false);
const testing = ref(false);
const loadingModels = ref(false);
const remoteModels = ref<string[]>([]);
const testResult = ref<{
  ok: boolean;
  message: string;
  devices?: { name: string; vramTotal?: number; vramFree?: number }[];
} | null>(null);

watch(bootstrap, data => {
  if (!data) return;
  server.value = data.server;
  endpoint.value = data.aiConfig.endpoint;
  model.value = data.aiConfig.model;
  temperature.value = data.aiConfig.temperature;
  batchSize.value = data.aiConfig.batchSize;
  approvalPolicy.value = data.defaultApprovalPolicy;
});

async function handleSaveSettings() {
  saving.value = true;
  try {
    const payload: Parameters<typeof studioApi.updateSettings>[0] = {
      server: server.value,
      aiConfig: {
        endpoint: endpoint.value,
        model: model.value,
        temperature: temperature.value,
        batchSize: batchSize.value || 10,
      },
      defaultApprovalPolicy: approvalPolicy.value,
    };
    if (apiKeyInput.value.trim()) payload.aiApiKey = apiKeyInput.value.trim();
    const updated = await studioApi.updateSettings(payload);
    applyBootstrap(updated);
    apiKeyInput.value = "";
    pushToast({ kind: "success", text: "设置已保存并实时生效" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

async function handleTestComfy() {
  testing.value = true;
  try {
    const res = await studioApi.testComfy();
    if (res.ok) {
      testResult.value = {
        ok: true,
        message: `连接成功 · 运行中 ${res.queueRunning ?? 0} / 排队 ${res.queuePending ?? 0}`,
        devices: res.devices,
      };
    } else {
      testResult.value = { ok: false, message: res.error || "无法连接 ComfyUI" };
    }
  } catch (error) {
    testResult.value = { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    testing.value = false;
  }
}

async function handleFetchModels() {
  if (!endpoint.value.trim()) return;
  loadingModels.value = true;
  try {
    const { models } = await studioApi.fetchAiModels({
      endpoint: endpoint.value.trim(),
      aiApiKey: apiKeyInput.value.trim() || undefined,
    });
    remoteModels.value = models;
    if (models.length) {
      if (!model.value.trim()) model.value = models[0]!;
      pushToast({ kind: "success", text: `已获取 ${models.length} 个可用模型` });
    } else {
      pushToast({ kind: "info", text: "接口未返回模型列表，可继续手动输入模型名" });
    }
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    loadingModels.value = false;
  }
}

async function handleClearApiKey() {
  try {
    const updated = await studioApi.updateSettings({ aiApiKey: "" });
    applyBootstrap(updated);
    pushToast({ kind: "info", text: "已清除自定义 AI 密钥（将回退使用环境变量或 Windows DPAPI）" });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handleClearThumbCache() {
  await clearThumbnailCache();
  pushToast({ kind: "success", text: "已清空浏览器本地缩略图缓存" });
}
</script>

<style lang="scss" scoped>
.settingsContainer {
  max-width: 860px;
}

.settingsForm {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.settingsCard {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .sectionHead {
    display: flex;
    align-items: center;
    justify-content: space-between;

    .sectionHeading {
      font-size: 15px;
    }
  }

  .serverInputRow {
    display: flex;
    gap: 8px;
  }

  .testResultBox {
    padding: 10px 12px;
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;

    &.ok {
      background: var(--studioAccentSoft);
    }

    &.fail {
      background: var(--studioDangerSoft);
    }

    .testResultHead {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;

      .okIcon {
        color: var(--studioAccent);
      }

      .failIcon {
        color: var(--studioDanger);
      }
    }

    .deviceRow {
      display: flex;
      align-items: center;
      gap: 6px;
    }
  }

  .policyField {
    max-width: 280px;
  }

  .tempRange {
    accent-color: var(--studioAccent);
  }
}

.saveRow {
  display: flex;
  justify-content: flex-end;
}

.cacheCard {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
</style>
