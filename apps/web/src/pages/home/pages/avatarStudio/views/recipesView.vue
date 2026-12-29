<template>
  <div class="pageScroll">
    <div class="pageHeader">
      <h2 class="pageTitle">配方库</h2>
      <div class="headerControls">
        <div class="segmented scopeGroup" role="group" aria-label="配方类型">
          <button
            v-for="[key, label] in recipeGroups"
            :key="key"
            type="button"
            :class="{ active: scope === key }"
            :aria-pressed="scope === key"
            @click="scope = key"
          >
            {{ label }} ({{ countByScope(key) }})
          </button>
        </div>
        <button type="button" class="studioBtn btnPrimary" @click="openNew">
          <icon-plus :size="15" />
          新建配方
        </button>
      </div>
    </div>

    <div v-if="!list.length" class="emptyState">
      <strong>暂无此类配方</strong>
      <span class="mutedText">点击右上角「新建配方」创建一个常用配置，或在生成面板中直接一键保存。</span>
    </div>

    <div v-else class="recipeGrid">
      <div v-for="r in list" :key="r.id" class="cardPanel recipeCard">
        <div class="recipeHead">
          <div class="recipeTitleWrap">
            <strong class="recipeTitle">{{ r.name }}</strong>
            <span v-if="r.isDefault" class="studioTag accent">
              <icon-star-filled :size="11" />
              默认
            </span>
          </div>
          <div class="recipeBtns">
            <button type="button" class="studioBtn btnSm btnGhost" title="编辑" @click="openEdit(r)">
              <icon-edit :size="13" />
            </button>
            <button type="button" class="studioBtn btnSm btnGhost" title="复制" @click="handleDuplicate(r)">
              <icon-copy :size="13" />
            </button>
            <button type="button" class="studioBtn btnSm btnGhost" title="删除" @click="handleDelete(r)">
              <icon-trash :size="13" />
            </button>
          </div>
        </div>

        <div class="recipePromptPreview">{{ r.prompt }}</div>

        <div class="recipeMetaRow">
          <span v-if="r.defaultFilename" class="studioTag mono filenameTag">文件名: {{ r.defaultFilename }}</span>
          <span v-if="r.defaultWidth && r.defaultHeight" class="studioTag num">
            {{ r.defaultWidth }}×{{ r.defaultHeight }}
          </span>
          <span v-if="r.scope === 'h3' && typeof r.params?.seconds === 'number'" class="studioTag info">
            {{ r.params.seconds }} 秒 · {{ r.params.firstFrame ? "固定首帧" : "参考图" }}
          </span>
          <span v-else-if="r.params && Object.keys(r.params).length > 0" class="studioTag info">含自定义参数</span>
          <span class="mutedText num timeLabel">{{ formatTime(r.updatedAt) }}</span>
        </div>
      </div>
    </div>

    <div v-if="editing" class="modalBackdrop" @click="editing = null">
      <form class="modalBox recipeModal" @click.stop @submit.prevent="handleSave">
        <div class="modalHead">
          <span>{{ editing.id ? "编辑配方" : "新建配方" }}</span>
          <span v-if="isVideo" class="studioTag accent">H3 图生视频</span>
        </div>
        <div class="modalBody editBody">
          <div class="gridTwo editMetaGrid">
            <div class="fieldGroup">
              <span class="fieldLabel">配方名称</span>
              <input
                v-model="editing.name"
                class="studioInput"
                maxlength="64"
                :placeholder="isVideo ? '例如：转身回眸、缓慢推镜' : '例如：惊讶表情、写实人像'"
                autofocus
              />
            </div>

            <div v-if="!isSystemScope(activeScope)" class="fieldGroup">
              <span class="fieldLabel">绑定默认文件名（可选）</span>
              <input
                v-model="editing.defaultFilename"
                class="studioInput mono"
                :placeholder="isVideo ? '例如：回眸_{时间}.mp4' : '例如：惊讶 或 头像_{时间}'"
              />
            </div>

            <label v-else class="paramRowInline defaultToggle">
              <span>设为该类默认指令</span>
              <input v-model="editing.isDefault" type="checkbox" class="defaultCheckbox" />
            </label>
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">
              {{ isSystemScope(activeScope) ? "系统提示词内容" : isVideo ? "视频提示词" : "正向提示词" }}
            </span>
            <textarea
              v-model="editing.prompt"
              class="studioTextarea"
              :rows="isSystemScope(activeScope) ? 12 : 6"
              :placeholder="isVideo ? '例如：镜头缓慢拉近，人物自然眨眼，转头看向镜头。' : undefined"
            />
          </div>

          <div v-if="editing.scope === 'qwen'" class="fieldGroup">
            <span class="fieldLabel">反向提示词</span>
            <textarea v-model="editing.negative" class="studioTextarea" rows="3" />
          </div>

          <div v-if="!isSystemScope(activeScope)" class="fieldGroup">
            <span class="fieldLabel">默认尺寸（可选）</span>
            <select
              class="studioSelect"
              :value="editing.defaultWidth && editing.defaultHeight ? `${editing.defaultWidth}x${editing.defaultHeight}` : ''"
              @change="onEditSizeChange(($event.target as HTMLSelectElement).value)"
            >
              <option value="">不限定（沿用页面选择）</option>
              <option v-for="[w, h] in schema?.sizes ?? bootstrap?.sizes ?? []" :key="`${w}x${h}`" :value="`${w}x${h}`">
                {{ w }} × {{ h }}
              </option>
            </select>
          </div>

          <paramsForm
            v-if="schema"
            :schema="schema"
            :defaultOpen="isVideo"
            :values="editing.params || defaultParams(schema)"
            @change="editing.params = $event"
          />
        </div>
        <div class="modalFoot">
          <button type="button" class="studioBtn" @click="editing = null">取消</button>
          <button
            type="submit"
            class="studioBtn btnPrimary"
            :disabled="saving || !editing.name?.trim() || !editing.prompt?.trim()"
          >
            {{ saving ? "保存中…" : "保存配方" }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { IconCopy, IconEdit, IconPlus, IconStarFilled, IconTrash } from "@tabler/icons-vue";
import { studioApi } from "../api";
import paramsForm from "../components/paramsForm.vue";
import { formatTime } from "../naming";
import type { Recipe, RecipeScope, SystemRecipeScope, WorkflowSchema } from "../types";
import { useStudio } from "../useStudio";

const recipeGroups: [RecipeScope, string][] = [
  ["qwen", "Qwen 图生图"],
  ["krea", "Krea2 文生图"],
  ["h3", "H3 图生视频"],
  ["storyboard_system", "分镜提示词指令"],
  ["h3_multi_system", "H3 多镜规则"],
  ["h3_single_system", "H3 单镜规则"],
  ["ai_system", "AI 系统提示词"],
];

function isSystemScope(s: RecipeScope): s is SystemRecipeScope {
  return s === "ai_system" || s === "storyboard_system" || s === "h3_single_system" || s === "h3_multi_system";
}

function defaultPromptForScope(s: RecipeScope): string {
  if (s === "qwen") return bootstrap.value?.defaults.prompt || "";
  if (s === "storyboard_system") return bootstrap.value?.defaultStoryboardSystemPrompt || "";
  if (s === "h3_multi_system") return bootstrap.value?.defaultH3MultiShotSystemPrompt || "";
  if (s === "h3_single_system") return bootstrap.value?.defaultH3SystemPrompt || "";
  return "";
}

const { bootstrap, recipes, setRecipes, pushToast } = useStudio();
const scope = ref<RecipeScope>("qwen");
const editing = ref<Partial<Recipe> | null>(null);
const saving = ref(false);

function defaultParams(s?: WorkflowSchema): Record<string, boolean | number> {
  if (!s) return {};
  const out: Record<string, boolean | number> = {};
  for (const field of s.params) out[field.key] = field.default;
  return out;
}

const list = computed(() => recipes.value.filter(r => r.scope === scope.value));
const activeScope = computed(() => editing.value?.scope ?? scope.value);
const schema = computed(() => (isSystemScope(activeScope.value) ? undefined : bootstrap.value?.workflows[activeScope.value]));
const isVideo = computed(() => activeScope.value === "h3");

function countByScope(key: RecipeScope): number {
  return recipes.value.filter(r => r.scope === key).length;
}

function openNew() {
  const s = isSystemScope(scope.value) ? undefined : bootstrap.value?.workflows[scope.value];
  const [defaultWidth, defaultHeight] = s?.sizes?.[0] ?? [1024, 1024];
  editing.value = {
    scope: scope.value,
    name: "",
    prompt: defaultPromptForScope(scope.value),
    negative: scope.value === "qwen" ? bootstrap.value?.defaults.negative || "" : "",
    defaultFilename: "",
    defaultWidth: isSystemScope(scope.value) ? null : defaultWidth,
    defaultHeight: isSystemScope(scope.value) ? null : defaultHeight,
    params: s ? defaultParams(s) : null,
    isDefault: false,
  };
}

function openEdit(r: Recipe) {
  const s = isSystemScope(r.scope) ? undefined : bootstrap.value?.workflows[r.scope];
  editing.value = {
    ...r,
    params: s ? { ...defaultParams(s), ...(r.params || {}) } : null,
  };
}

function onEditSizeChange(val: string) {
  if (!editing.value) return;
  if (!val) {
    editing.value.defaultWidth = null;
    editing.value.defaultHeight = null;
  } else {
    const [w, h] = val.split("x").map(Number);
    editing.value.defaultWidth = w;
    editing.value.defaultHeight = h;
  }
}

async function handleSave() {
  const current = editing.value;
  if (!current || !current.name?.trim() || !current.prompt?.trim()) return;
  saving.value = true;
  try {
    const res = await studioApi.saveRecipe({
      id: current.id,
      name: current.name.trim(),
      scope: activeScope.value,
      prompt: current.prompt,
      negative: isVideo.value ? "" : (current.negative || ""),
      defaultFilename: current.defaultFilename || "",
      defaultWidth: current.defaultWidth ?? null,
      defaultHeight: current.defaultHeight ?? null,
      params: current.params ?? null,
      isDefault: Boolean(current.isDefault),
    });
    setRecipes(res.recipes);
    editing.value = null;
    pushToast({ kind: "success", text: `配方「${res.saved.name}」已保存` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    saving.value = false;
  }
}

async function handleDelete(r: Recipe) {
  const ok = await ElMessageBox.confirm(`确定删除配方「${r.name}」？`, "删除配方", {
    confirmButtonText: "删除",
    cancelButtonText: "取消",
    type: "warning",
  }).then(() => true, () => false);
  if (!ok) return;
  try {
    const res = await studioApi.deleteRecipe(r.id);
    setRecipes(res.recipes);
    pushToast({ kind: "info", text: `已删除配方「${r.name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

async function handleDuplicate(r: Recipe) {
  try {
    const res = await studioApi.saveRecipe({
      name: `${r.name} (副本)`,
      scope: r.scope,
      prompt: r.prompt,
      negative: r.scope === "h3" ? "" : r.negative,
      defaultFilename: r.defaultFilename,
      defaultWidth: r.defaultWidth,
      defaultHeight: r.defaultHeight,
      params: r.params,
      isDefault: false,
    });
    setRecipes(res.recipes);
    pushToast({ kind: "success", text: `已复制配方「${res.saved.name}」` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  }
}
</script>

<style lang="scss" scoped>
.headerControls {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  max-width: 100%;

  .scopeGroup {
    flex-wrap: wrap;

    button {
      white-space: nowrap;
    }
  }
}

.recipeCard {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .recipeHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;

    .recipeTitleWrap {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;

      .recipeTitle {
        font-size: 14.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .recipeBtns {
      display: flex;
      gap: 4px;
    }
  }

  .recipePromptPreview {
    font-size: 12.5px;
    color: var(--studioTextSecondary);
    line-height: 1.6;
    overflow-wrap: anywhere;
    max-height: 84px;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
  }

  .recipeMetaRow {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: auto;
    padding-top: 6px;
    border-top: 1px solid var(--studioBorder);

    .filenameTag {
      overflow-wrap: anywhere;
    }

    .timeLabel {
      margin-left: auto;
      font-size: 11px;
    }
  }
}

.recipeModal {
  width: min(680px, 95vw);

  .editBody {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .editMetaGrid {
      grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
    }

    .defaultToggle {
      align-self: end;
      padding-bottom: 6px;
      cursor: pointer;

      .defaultCheckbox {
        width: 16px;
        height: 16px;
        accent-color: var(--studioAccent);
      }
    }
  }
}
</style>
