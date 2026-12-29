import { randomInt } from "node:crypto";
import type { ComfyWorkflowBindingPurpose } from "@/utils/comfyWorkflow";
import qwenRaw from "./workflows/avatarWorkflow.json";
import kreaRaw from "./workflows/kreaWorkflow.json";
import h3Raw from "./workflows/h3Workflow.json";
import type { WorkflowKind, WorkflowParams, WorkflowSchema } from "./types";

export type WorkflowGraph = Record<string, { class_type: string; inputs: Record<string, any> }>;

const qwen = qwenRaw as WorkflowGraph;
const krea = kreaRaw as WorkflowGraph;
const h3 = h3Raw as WorkflowGraph;

export const studioWorkflowBindingMap: Record<WorkflowKind, ComfyWorkflowBindingPurpose> = {
  qwen: "studioQwen",
  krea: "studioKrea",
  h3: "studioH3",
};

const requiredNodeIds: Record<WorkflowKind, string[]> = {
  qwen: ["64", "74", "95", "96", "56", "62"],
  krea: ["127:115", "127:116", "109:100", "4", "21", "11", "56"],
  h3: ["416", "5", "33", "125:17", "22:7", "125:14", "171:4", "171:2"],
};

let boundWorkflowOverrides: Partial<Record<WorkflowKind, WorkflowGraph>> = {};

export function isCompatibleStudioGraph(mode: WorkflowKind, graph: unknown): graph is WorkflowGraph {
  if (!graph || typeof graph !== "object" || Array.isArray(graph)) return false;
  const record = graph as Record<string, { inputs?: unknown }>;
  return requiredNodeIds[mode].every(id => {
    const node = record[id];
    return Boolean(node && typeof node === "object" && node.inputs && typeof node.inputs === "object");
  });
}

export function setBoundWorkflowOverrides(next: Partial<Record<WorkflowKind, WorkflowGraph>>) {
  boundWorkflowOverrides = { ...next };
}

export function getBuiltinWorkflowDefs(): {
  kind: WorkflowKind;
  binding: ComfyWorkflowBindingPurpose;
  name: string;
  category: string;
  description: string;
  apiPromptJson: string;
}[] {
  return [
    {
      kind: "qwen",
      binding: "studioQwen",
      name: "制片工坊 · Qwen 2.1 图生图精修",
      category: "图像编辑",
      description: "制片工坊内置 Qwen 2.1 多参考图编辑与人物精修工作流，支持 1~3 张参考图与 FaceDetailer。",
      apiPromptJson: JSON.stringify(qwen, null, 2),
    },
    {
      kind: "krea",
      binding: "studioKrea",
      name: "制片工坊 · Krea2 Turbo 文生图",
      category: "文生图",
      description: "制片工坊内置 Krea2 Turbo 批量文生图工作流，支持 LoRA 与胶片颗粒调节。",
      apiPromptJson: JSON.stringify(krea, null, 2),
    },
    {
      kind: "h3",
      binding: "studioH3",
      name: "制片工坊 · MiniMax H3 图生视频",
      category: "图生视频",
      description: "制片工坊内置 MiniMax H3 (Seed Hunter v3.6) 多参考图生视频工作流，支持音画同生与首帧引导。",
      apiPromptJson: JSON.stringify(h3, null, 2),
    },
  ];
}

export const saveNode = "56";
const qwenImageNodes = ["74", "75", "65"];

// Seed Hunter v3.6: ResolutionSelector rounds each axis to a 32-pixel grid.
const h3Sizes: [number, number][] = [0.4, 0.3, 0.6, 1, 1.5, 2].flatMap(mp =>
  [2 / 3, 3 / 2, 3 / 4, 4 / 3, 9 / 16, 16 / 9, 1, 21 / 9].map((ratio): [number, number] => [
    32 * Math.round(32 * Math.sqrt(mp * ratio)),
    32 * Math.round(32 * Math.sqrt(mp / ratio)),
  ]),
);

export const h3Models = (
  [["171:4", "unet_name"], ["171:3", "clip_name"], ["171:2", "vae_name"], ["171:1", "vae_name"]] as const
).map(([id, field]) => ({
  id,
  field,
  loader: h3[id]!.class_type,
  filename: String(h3[id]!.inputs[field]),
}));

export const defaults = {
  prompt: String(qwen["64"]!.inputs.prompt).replace("正方形社交头像", "社交头像"),
  negative: String(qwen["64"]!.inputs.negative_prompt),
};

export const workflowSchemas: Record<WorkflowKind, WorkflowSchema> = {
  h3: {
    id: "h3",
    name: "H3 Seed Hunter v3.6 图生视频",
    kind: "img2video",
    sizes: h3Sizes,
    params: [
      { key: "seconds", label: "目标时长（秒）", type: "number", min: 1, max: 20, step: 0.5, default: 7 },
      { key: "firstFrame", label: "固定参考图为首帧", type: "boolean", default: false },
      { key: "audio", label: "保留生成音轨", type: "boolean", default: true },
      { key: "steps", label: "采样步数", type: "integer", min: 4, max: 20, step: 1, default: 6 },
      { key: "fullReference", label: "高精度参考图（max）", type: "boolean", default: true },
      { key: "sparseAttention", label: "稀疏注意力加速（SLA）", type: "boolean", default: true },
    ],
  },
  qwen: {
    id: "qwen",
    name: "Qwen 2.1 图生图精修",
    kind: "img2img",
    params: [
      { key: "faceDetailer", label: "启用面部精修 (FaceDetailer)", type: "boolean", default: true },
      { key: "faceDenoise", label: "面部重绘幅度", type: "number", min: 0.1, max: 0.8, step: 0.05, default: 0.45, dependsOn: "faceDetailer" },
      { key: "faceSteps", label: "面部精修步数", type: "integer", min: 5, max: 30, step: 1, default: 15, dependsOn: "faceDetailer" },
      { key: "steps", label: "总采样步数", type: "integer", min: 16, max: 60, step: 1, default: 40 },
      { key: "cfg", label: "二阶段 CFG", type: "number", min: 1, max: 8, step: 0.5, default: 3 },
      { key: "encodeResolution", label: "参考图编码分辨率", type: "select", options: [512, 768, 1024, 1280, 1536], default: 1024 },
    ],
  },
  krea: {
    id: "krea",
    name: "Krea2 Turbo 文生图",
    kind: "txt2img",
    params: [
      { key: "enhancerEnabled", label: "启用 Krea2T 增强器", type: "boolean", default: true },
      { key: "enhancerStrength", label: "增强器强度", type: "number", min: 0, max: 3, step: 0.1, default: 1.5, dependsOn: "enhancerEnabled" },
      { key: "lora1On", label: "LoRA: lenovo_krea2", type: "boolean", default: true },
      { key: "lora1Strength", label: "lenovo_krea2 权重", type: "number", min: 0, max: 1.5, step: 0.05, default: 0.5, dependsOn: "lora1On" },
      { key: "lora2On", label: "LoRA: mobile-snapshot-v2", type: "boolean", default: true },
      { key: "lora2Strength", label: "mobile-snapshot 权重", type: "number", min: 0, max: 1.5, step: 0.05, default: 0.7, dependsOn: "lora2On" },
      { key: "steps", label: "主采样步数", type: "integer", min: 4, max: 24, step: 1, default: 12 },
      { key: "refineDenoise", label: "二阶段精修重绘", type: "number", min: 0, max: 0.6, step: 0.05, default: 0.2 },
      { key: "grainPower", label: "胶片颗粒强度 (0 为关闭)", type: "number", min: 0, max: 0.3, step: 0.01, default: 0.09 },
    ],
  },
};

export function normalizeParams(mode: string, raw: unknown = {}): WorkflowParams {
  const schema = workflowSchemas[mode === "krea" || mode === "h3" ? mode : "qwen"];
  const out: WorkflowParams = {};
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const field of schema.params) {
    const val = input[field.key];
    if (val === undefined || val === null) {
      out[field.key] = field.default;
      continue;
    }
    if (field.type === "boolean") {
      out[field.key] = Boolean(val);
    } else if (field.type === "select") {
      out[field.key] = field.options?.includes(Number(val)) ? Number(val) : field.default;
    } else if (field.type === "integer") {
      const n = Math.round(Number(val));
      out[field.key] = Number.isFinite(n) ? Math.min(field.max!, Math.max(field.min!, n)) : field.default;
    } else {
      const n = Number(val);
      out[field.key] = Number.isFinite(n)
        ? Number(Math.min(field.max!, Math.max(field.min!, n)).toFixed(4))
        : field.default;
    }
  }
  if (mode === "h3") out.seconds = Math.round(Number(out.seconds) * 2) / 2;
  return out;
}

function videoPrompt(text: string): string {
  if (typeof text !== "string" || !text.trim()) throw Object.assign(new Error("请输入视频提示词"), { status: 400 });
  if (/^\s*subject_definitions\s*:/im.test(text)) return text;
  return `subject_definitions:
<Subject 1> is the person in <Picture 1>.

summary:
[reference generation] A continuous shot of <Subject 1> in the style of <Picture 1>.

retention_analysis:
<Picture 1>: retain the person's identity, appearance and clothing.

detailed_description:
[Shot 1]: ${text.trim()}

overall_soundscape:
Natural ambient sound and synchronized action sounds.

non_diegetic_music:
N/A`;
}

export interface BuildWorkflowSettings {
  mode?: string;
  prompt: string;
  negative?: string;
  width?: number;
  height?: number;
  seed?: number;
  params?: WorkflowParams;
}

export const h3Fps = 24;

export function resolveH3AlignedTiming(seconds: number, fps = h3Fps): { frames: number; actualSeconds: number } {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : h3Fps;
  const clamped = Math.min(20, Math.max(1, Number(seconds) || 5));
  const rawFrames = Math.round(clamped * safeFps);
  const frames = Math.max(22, Math.ceil((rawFrames - 5) / 17) * 17 + 5);
  return {
    frames,
    actualSeconds: Number((frames / safeFps).toFixed(2)),
  };
}

const maxH3References = 9;

function videoWorkflow(settings: BuildWorkflowSettings, seed: number, reference: string | string[] | undefined, params: WorkflowParams) {
  const refs = Array.isArray(reference) ? reference : reference ? [reference] : [];
  if (!refs.length || refs.length > maxH3References || refs.some(name => typeof name !== "string" || !name.trim())) {
    throw Object.assign(new Error(`H3 图生视频需要 1 至 ${maxH3References} 张参考图`), { status: 400 });
  }
  const width = settings.width ?? h3Sizes[0]![0];
  const height = settings.height ?? h3Sizes[0]![1];
  if (!h3Sizes.some(([w, h]) => width === w && height === h)) {
    throw Object.assign(new Error("请选择有效的视频尺寸"), { status: 400 });
  }

  const prompt = structuredClone(boundWorkflowOverrides.h3 ?? h3);
  prompt["416"]!.inputs.image = refs[0];
  for (let i = 1; i < refs.length; i++) {
    const nodeId = `h3_ref_${i}`;
    prompt[nodeId] = { class_type: "LoadImage", inputs: { image: refs[i] } };
    prompt["5"]!.inputs[`ref_images.ref_image_${i}`] = [nodeId, 0];
  }
  // 子图 22:24 将时长向上对齐为 17k + 5 帧，不能直接传秒数或秒数乘 24。
  const { frames } = resolveH3AlignedTiming(Number(params.seconds), Number(prompt["33"]!.inputs.fps) || h3Fps);
  Object.assign(prompt["5"]!.inputs, {
    width,
    height,
    length: frames,
    ref_image_size: params.fullReference ? "max" : "match",
    prompt: videoPrompt(settings.prompt),
  });
  prompt["125:17"]!.inputs.noise_seed = seed;
  prompt["22:7"]!.inputs.steps = params.steps;
  if (params.firstFrame) {
    prompt["274"] = {
      class_type: "ImageScale",
      inputs: { image: ["416", 0], width, height, upscale_method: "lanczos", crop: "center" },
    };
    prompt["272"] = {
      class_type: "MiniMaxH3AddGuide",
      inputs: { positive: ["5", 0], latent: ["5", 1], vae: ["171:2", 0], image: ["274", 0], frame_idx: 0 },
    };
    prompt["125:14"]!.inputs.conditioning = ["272", 0];
  }
  if (!params.audio) {
    delete prompt["33"]!.inputs.audio;
    delete prompt["177"];
  }
  if (!params.sparseAttention) {
    prompt["22:7"]!.inputs.model = ["171:4", 0];
    prompt["125:14"]!.inputs.model = ["171:4", 0];
    delete prompt["196"];
    delete prompt["402"];
  }
  return { prompt, width, height, seed, params, saveNode: "34" };
}

function editWorkflow(settings: BuildWorkflowSettings, seed: number, reference: string | string[] | undefined, params: WorkflowParams) {
  const references = Array.isArray(reference) ? reference : reference ? [reference] : [];
  if (!references.length || references.length > qwenImageNodes.length
    || references.some(name => typeof name !== "string" || !name)) {
    throw Object.assign(new Error("Qwen 需要 1 至 3 张参考图"), { status: 400 });
  }
  const prompt = structuredClone(boundWorkflowOverrides.qwen ?? qwen);
  prompt["64"]!.inputs.prompt = settings.prompt;
  prompt["64"]!.inputs.negative_prompt = settings.negative ?? "";
  prompt["64"]!.inputs.resolution = params.encodeResolution;
  prompt[qwenImageNodes[0]!]!.inputs.image = references[0];
  for (let i = 1; i < references.length; i++) {
    const id = qwenImageNodes[i]!;
    prompt[id] = { class_type: "LoadImage", inputs: { image: references[i] } };
    prompt["64"]!.inputs[`images.image_${i + 1}`] = [id, 0];
  }

  const steps = Number(params.steps);
  const split = steps === 40 ? 23 : Math.min(steps - 1, Math.max(1, Math.round((steps * 23) / 40)));
  prompt["96"]!.inputs.steps = steps;
  prompt["96"]!.inputs.end_at_step = split;
  prompt["96"]!.inputs.noise_seed = seed;

  prompt["95"]!.inputs.steps = steps;
  prompt["95"]!.inputs.start_at_step = split;
  prompt["95"]!.inputs.cfg = params.cfg;
  prompt["95"]!.inputs.noise_seed = seed;

  if (params.faceDetailer) {
    prompt["83"]!.inputs.seed = seed;
    prompt["83"]!.inputs.denoise = params.faceDenoise;
    prompt["83"]!.inputs.steps = params.faceSteps;
  } else {
    prompt["56"]!.inputs.images = ["89", 0];
    delete prompt["83"];
    delete prompt["80"];
    delete prompt["81"];
  }
  return prompt;
}

function textWorkflow(settings: BuildWorkflowSettings, seed: number, params: WorkflowParams) {
  const prompt = structuredClone(boundWorkflowOverrides.krea ?? krea);
  prompt["127:115"]!.inputs.text = settings.prompt;
  prompt["127:116"]!.inputs.seed = seed;
  prompt["127:116"]!.inputs.steps = params.steps;

  prompt["109:100"]!.inputs.seed = seed;
  prompt["109:100"]!.inputs.denoise = params.refineDenoise;

  prompt["4"]!.inputs.enabled = params.enhancerEnabled;
  prompt["4"]!.inputs.strength = params.enhancerStrength;

  prompt["21"]!.inputs.lora_1.on = params.lora1On;
  prompt["21"]!.inputs.lora_1.strength = params.lora1Strength;
  prompt["21"]!.inputs.lora_8.on = params.lora2On;
  prompt["21"]!.inputs.lora_8.strength = params.lora2Strength;

  if (Number(params.grainPower) > 0) {
    prompt["82"]!.inputs.grain_power = params.grainPower;
  } else {
    prompt["56"]!.inputs.images = ["109:99", 0];
    delete prompt["82"];
  }
  return prompt;
}

function freeNodeId(prompt: WorkflowGraph): string {
  if (!Object.hasOwn(prompt, "102")) return "102";
  for (let i = 1000; ; i++) {
    const id = `studio_crop_${i}`;
    if (!Object.hasOwn(prompt, id)) return id;
  }
}

export function buildWorkflow(settings: BuildWorkflowSettings, reference?: string | string[]) {
  const width = settings.width ?? 1024;
  const height = settings.height ?? 1024;
  const seed = settings.seed ?? randomInt(2 ** 47);
  const mode = settings.mode ?? "qwen";
  const textOnly = mode === "krea";
  const params = normalizeParams(mode, settings.params);
  if (mode === "h3") return videoWorkflow(settings, seed, reference, params);
  const prompt = textOnly
    ? textWorkflow(settings, seed, params)
    : editWorkflow(settings, seed, reference, params);

  // 先生成 16 的整数倍尺寸，再在保存前居中裁切到指定尺寸。
  const latent = prompt[textOnly ? "11" : "62"]!.inputs;
  latent.width = Math.ceil(width / 16) * 16;
  latent.height = Math.ceil(height / 16) * 16;
  if (latent.width !== width || latent.height !== height) {
    const cropId = freeNodeId(prompt);
    const save = prompt[saveNode]!.inputs;
    prompt[cropId] = {
      class_type: "ImageCrop",
      inputs: {
        image: save.images,
        width,
        height,
        x: Math.floor((latent.width - width) / 2),
        y: Math.floor((latent.height - height) / 2),
      },
    };
    save.images = [cropId, 0];
  }
  return { prompt, width, height, seed, params, saveNode };
}
