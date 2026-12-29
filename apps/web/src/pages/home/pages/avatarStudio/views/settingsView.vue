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
            <input
              v-model="server"
              class="studioInput mono"
              list="studioComfyServerPresets"
              placeholder="http://127.0.0.1:18190"
            />
            <datalist id="studioComfyServerPresets">
              <option v-for="url in comfyServerPresets" :key="url" :value="url" />
            </datalist>
            <button type="button" class="studioBtn" :disabled="testing" @click="handleTestComfy">
              <icon-refresh :size="14" :class="{ spin: testing }" />
              {{ testing ? "探测中…" : "测试连接" }}
            </button>
          </div>
        </div>

        <div class="workflowBindingsBox">
          <div class="bindingsHead">
            <div class="bindingsTitle">
              <strong>工作流管理联动</strong>
              <span class="mutedText">同步后可在「工作流管理」中查看依赖、版本历史与远端部署，绑定修改后工坊自动生效。</span>
            </div>
            <div class="bindingsActions">
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="syncingWorkflows"
                @click="handleSyncWorkflows"
              >
                <icon-refresh :size="13" :class="{ spin: syncingWorkflows }" />
                {{ syncingWorkflows ? "同步中…" : "同步内置工作流" }}
              </button>
              <button
                v-if="openHomeSection"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="openHomeSection('workflows')"
              >
                <icon-git-branch :size="13" />
                打开工作流管理
              </button>
            </div>
          </div>

          <div class="bindingsGrid">
            <div v-for="item in workflowBindingRows" :key="item.kind" class="bindingItem">
              <span class="bindingKind">{{ item.label }}</span>
              <template v-if="item.binding">
                <span class="bindingName" :title="item.binding.name">
                  {{ item.binding.name }} · v{{ item.binding.currentVersion }}
                </span>
                <span class="studioTag" :class="item.binding.compatible ? 'accent' : 'warn'">
                  {{ item.binding.compatible ? "已绑定生效" : "结构不兼容 · 回退内置" }}
                </span>
              </template>
              <template v-else>
                <span class="mutedText">使用内置模板</span>
                <span class="studioTag">默认</span>
              </template>
            </div>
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
        <aiModelConfig
          ref="aiConfigRef"
          title="AI 文本与视觉模型服务"
          hint="默认直接复用 Toonflow 已配置的文本模型，也可切换为自定义 OpenAI 兼容接口；与提示词生成器、图析与视频流水线共享。"
          :aiConfig="bootstrap?.aiConfig"
          :aiKeyConfigured="bootstrap?.aiKeyConfigured"
          showBatchSize
          :showActions="false"
          @saved="handleAiProfileSaved"
        />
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
import { computed, inject, ref, watch } from "vue";
import { IconCircleCheck, IconCircleX, IconCpu, IconDeviceFloppy, IconGitBranch, IconRefresh, IconTrash } from "@tabler/icons-vue";
import { studioApi } from "../api";
import aiModelConfig from "../components/aiModelConfig.vue";
import { formatBytes } from "../naming";
import { clearThumbnailCache } from "../thumbCache";
import type { AiProfile, ApprovalPolicy, WorkflowKind } from "../types";
import { useStudio } from "../useStudio";

const { bootstrap, comfyStatus, applyBootstrap, applyAiProfile, pushToast } = useStudio();
const openHomeSection = inject<(section: string) => void>("openHomeSection");

const aiConfigRef = ref<InstanceType<typeof aiModelConfig>>();
const server = ref(bootstrap.value?.server || "http://127.0.0.1:18190");
const approvalPolicy = ref<ApprovalPolicy>(bootstrap.value?.defaultApprovalPolicy || "first");
const saving = ref(false);
const testing = ref(false);
const syncingWorkflows = ref(false);
const testResult = ref<{
  ok: boolean;
  message: string;
  devices?: { name: string; vramTotal?: number; vramFree?: number }[];
} | null>(null);

const comfyServerPresets = computed(() => {
  const list = new Set<string>(bootstrap.value?.comfyServerPresets ?? []);
  if (bootstrap.value?.server) list.add(bootstrap.value.server);
  return [...list];
});

const workflowBindingRows = computed(() => {
  const bindings = bootstrap.value?.workflowBindings;
  const rows: { kind: WorkflowKind; label: string }[] = [
    { kind: "qwen", label: "Qwen 2.1 图生图" },
    { kind: "krea", label: "Krea2 文生图" },
    { kind: "h3", label: "MiniMax H3 视频" },
  ];
  return rows.map(row => ({
    ...row,
    binding: bindings?.[row.kind] ?? null,
  }));
});

watch(bootstrap, data => {
  if (!data) return;
  server.value = data.server;
  approvalPolicy.value = data.defaultApprovalPolicy;
});

function handleAiProfileSaved(profile: AiProfile) {
  applyAiProfile(profile);
}

async function handleSaveSettings() {
  saving.value = true;
  try {
    const aiPayload = aiConfigRef.value?.getPayload();
    const payload: Parameters<typeof studioApi.updateSettings>[0] = {
      server: server.value,
      ...(aiPayload ?? {}),
      defaultApprovalPolicy: approvalPolicy.value,
    };
    const updated = await studioApi.updateSettings(payload);
    applyBootstrap(updated);
    aiConfigRef.value?.clearPendingKey();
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

async function handleSyncWorkflows() {
  syncingWorkflows.value = true;
  try {
    const res = await studioApi.syncComfyWorkflows();
    if (bootstrap.value) {
      applyBootstrap({
        ...bootstrap.value,
        workflowBindings: res.workflowBindings,
        comfyServerPresets: res.comfyServerPresets,
      });
    }
    if (res.created.length > 0) {
      pushToast({ kind: "success", text: `已同步 ${res.created.length} 个工作流至「工作流管理」` });
    } else {
      pushToast({ kind: "info", text: "全部内置工作流均已在「工作流管理」中完成绑定" });
    }
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    syncingWorkflows.value = false;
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

  .workflowBindingsBox {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--studioBorder);
    border-radius: var(--studioRadius);
    background: var(--studioBgElevated);

    .bindingsHead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;

      .bindingsTitle {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 13px;
      }

      .bindingsActions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
    }

    .bindingsGrid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 8px;

      .bindingItem {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
        padding: 8px 10px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadiusSm);
        background: var(--studioBgSurface);

        .bindingKind {
          font-size: 12px;
          color: var(--studioTextMuted);
        }

        .bindingName {
          max-width: 100%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 12.5px;
          font-weight: 500;
        }
      }
    }
  }

  .testResultBox {
    padding: 10px 12px;
    border-radius: var(--studioRadius);
    display: flex;
    flex-direction: column;
    gap: 6px;

    &.ok {
      background: var(--studioSuccessSoft);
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
        color: var(--studioSuccess);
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
