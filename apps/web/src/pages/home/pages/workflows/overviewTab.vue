<template>
  <div class="overviewTab">
    <div class="overviewForm">
      <el-form labelPosition="top">
        <div class="formRow">
          <el-form-item label="工作流名称">
            <el-input :modelValue="draft.name" placeholder="例如：Flux2 Klein 9B 文生图" @update:modelValue="updateField('name', $event)" />
          </el-form-item>
          <el-form-item label="类型分组">
            <el-select
              :modelValue="draft.category"
              filterable
              allowCreate
              defaultFirstOption
              placeholder="选择或输入新分组"
              style="width: 100%"
              @update:modelValue="updateField('category', $event)"
            >
              <el-option v-for="cat in categoryOptions" :key="cat" :label="cat" :value="cat" />
            </el-select>
          </el-form-item>
        </div>

        <el-form-item label="ComfyUI 服务地址">
          <div class="urlInputRow">
            <el-input :modelValue="draft.baseUrl" placeholder="http://127.0.0.1:8188" @update:modelValue="updateField('baseUrl', $event)" />
            <el-button :loading="diagnosing" @click="$emit('diagnose')">健康诊断</el-button>
          </div>
        </el-form-item>

        <el-form-item label="业务绑定用途（绑定到「制片工坊」后将自动覆盖对应内置模板）">
          <el-select
            :modelValue="draft.bindings"
            multiple
            clearable
            placeholder="可选：绑定至具体业务环节"
            style="width: 100%"
            @update:modelValue="updateField('bindings', $event)"
          >
            <el-option
              v-for="(label, key) in bindingLabels"
              :key="key"
              :label="label"
              :value="key"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="描述说明">
          <el-input :modelValue="draft.description" type="textarea" :rows="3" placeholder="记录适用模型、分辨率建议、推荐采样步数等" @update:modelValue="updateField('description', $event)" />
        </el-form-item>

        <el-form-item label="用途备注 / 自定义节点安装说明">
          <el-input :modelValue="draft.purpose" type="textarea" :rows="6" placeholder="例如自定义节点 git clone 与 pip install 命令（敏感 Token 会自动脱敏）" @update:modelValue="updateField('purpose', $event)" />
        </el-form-item>
      </el-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { bindingLabels, type ComfyWorkflowBindingPurpose } from "./workflowApi";

export interface WorkflowDraft {
  name: string;
  category: string;
  baseUrl: string;
  description: string;
  purpose: string;
  workflowJson: string;
  apiPromptJson: string;
  modelLinks: string;
  modelNotes: string;
  isDefault: boolean;
  bindings: ComfyWorkflowBindingPurpose[];
}

const props = defineProps<{
  draft: WorkflowDraft;
  categories: string[];
  diagnosing: boolean;
}>();

const emit = defineEmits<{
  updateDraft: [patch: Partial<WorkflowDraft>];
  diagnose: [];
}>();

const defaultCategories = ["文生图", "图像编辑", "图生视频", "文生视频", "换脸/换装", "高清放大", "多角度生图", "分镜", "提示词增强", "通用工作流"];

const categoryOptions = computed(() => Array.from(new Set([...props.categories, ...defaultCategories])));

function updateField<K extends keyof WorkflowDraft>(key: K, value: WorkflowDraft[K]) {
  emit("updateDraft", { [key]: value });
}
</script>

<style lang="scss" scoped>
.overviewTab {
  max-width: 880px;

  .overviewForm {
    .formRow {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .urlInputRow {
      display: flex;
      gap: 8px;
      width: 100%;
    }
  }
}
</style>
