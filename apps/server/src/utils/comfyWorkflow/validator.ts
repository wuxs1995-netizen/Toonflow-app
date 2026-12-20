import { createHash } from "node:crypto";
import type {
  ComfyWorkflowDiagnostics,
  ComfyWorkflowErrorNode,
  ComfyWorkflowFormat,
  ComfyWorkflowModelNode,
  ComfyWorkflowNodeCandidate,
  ComfyWorkflowRevision,
  ComfyWorkflowRevisionCompareResult,
  ComfyWorkflowRevisionDiffNode,
  ComfyWorkflowValidation,
} from "./types";

export const commonWorkflowFileId = "__common__";

const uiOnlyNodeTypes = new Set([
  "Note",
  "MarkdownNote",
  "Reroute",
  "PrimitiveNode",
  "GetNode",
  "SetNode",
  "Label (rgthree)",
  "Fast Groups Bypasser (rgthree)",
  "Fast Groups Muter (rgthree)",
  "Bookmark (rgthree)",
]);

const promptNodeHints = ["cliptextencode", "textencode", "prompt", "string", "text", "wildcards"];
const imageNodeHints = ["loadimage", "loadimageoutput", "loadimagemask", "imageloader"];
const outputNodeHints = ["saveimage", "previewimage", "vhs_videocombine", "saveanimatedwebp", "saveanimatedpng", "savevideo", "savewebm"];
const modelNodeHints = [
  "checkpointloader",
  "unetloader",
  "loraloader",
  "vaeloader",
  "cliploader",
  "dualcliploader",
  "controlnetloader",
  "upscalemodelloader",
  "diffusersloader",
  "ultralyticsdetectorprovider",
  "samloader",
  "ipadapter",
  "ggufloader",
  "diffusionmodelloader",
];
const modelFileExtensions = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx|sft|yaml)$/i;

type JsonObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function redactSensitiveText(text: string): string {
  if (!text) return "";
  return text
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, "[REDACTED_GITHUB_TOKEN]")
    .replace(/\bhf_[A-Za-z0-9]{20,}\b/g, "[REDACTED_HF_TOKEN]")
    .replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_API_KEY]")
    .replace(/([?&](?:token|api_key|apikey)=)[^&\s"'`]+/gi, "$1[REDACTED]");
}

export function normalizeModelLinks(raw: string): string {
  if (!raw.trim()) return "";
  const seen = new Set<string>();
  const output: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    line = line.replace(/(https?:\/\/huggingface\.co\/[^\s"'`]+)\/blob\//gi, "$1/resolve/");
    if (/^wget\s+/i.test(line) && !/\s-c(?:\s|$)/.test(line)) {
      line = line.replace(/^wget\s+/i, "wget -c ");
    }
    const key = line.replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(line);
  }
  return output.join("\n");
}

export function countModelLinkLines(raw: string): number {
  if (!raw.trim()) return 0;
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => Boolean(line) && !line.startsWith("#"))
    .length;
}

export function parseModelLinkEntry(line: string): { filename: string; targetDir: string; url: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  const urlMatch = trimmed.match(/https?:\/\/[^\s"'`]+/i);
  if (!urlMatch) return null;
  const url = urlMatch[0];
  let targetDir = "";
  let filename = "";

  const oMatch = trimmed.match(/(?:-O|--output-document|--output|-o)\s+["']?([^"'\s]+)["']?/);
  if (oMatch) {
    const fullTarget = oMatch[1];
    const lastSlash = fullTarget.lastIndexOf("/");
    if (lastSlash >= 0) {
      targetDir = fullTarget.slice(0, lastSlash);
      filename = fullTarget.slice(lastSlash + 1);
    } else {
      filename = fullTarget;
    }
  } else {
    const pMatch = trimmed.match(/(?:-P|--directory-prefix)\s+["']?([^"'\s]+)["']?/);
    if (pMatch) targetDir = pMatch[1];
  }

  if (!filename) {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split("/").filter(Boolean);
      filename = decodeURIComponent(segments[segments.length - 1] || "");
    } catch {
      filename = "";
    }
  }

  return { filename, targetDir, url };
}

export function inferWorkflowCategory(name: string, workflowJson: string, existingCategory: string): string {
  const current = existingCategory.trim();
  if (current) return current;
  const text = `${name}\n${workflowJson.slice(0, 6000)}`.toLowerCase();

  if (/(换脸|faceswap|face_swap|reactor|instantid|pulid|换装|wardrobe|tryon|try-on|outfit|cloth)/.test(text)) {
    return "换脸/换装";
  }
  if (/(i2v|img2vid|image2video|图生视频|ltx|wan2|wan_2|wan-2|hunyuanvideo|kling|cogvideo|animatediff|vhs_videocombine)/.test(text)) {
    return "图生视频";
  }
  if (/(t2v|txt2vid|文生视频)/.test(text)) {
    return "文生视频";
  }
  if (/(multi.?angle|多角度|camera.?angle|turnaround|三视图|character.?sheet)/.test(text)) {
    return "多角度生图";
  }
  if (/(storyboard|分镜|comic|漫剧)/.test(text)) {
    return "分镜";
  }
  if (/(upscale|放大|magnification|seedvr2|supir|4xnomos|realesrgan|超分|detailer)/.test(text) && !/(t2i|txt2img)/.test(text)) {
    return "高清放大";
  }
  if (/(edit|inpaint|outpaint|kontext|qwen.?edit|flux.?fill|局部重绘|修图|图像编辑|i2i|img2img|图生图|controlnet|pose|depth|canny)/.test(text)) {
    return "图像编辑";
  }
  if (/(qwenvl|caption|prompt|llm|提示词|反推|joycaption|florence)/.test(text) && !/(ksampler|sampler)/.test(text)) {
    return "提示词增强";
  }
  if (/(t2i|txt2img|文生图|z.?image|zit|flux|sdxl|illustrious|pony|chroma|qwen.?image|ksampler|checkpointloader|unetloader)/.test(text)) {
    return "文生图";
  }
  return "通用工作流";
}

export function detectWorkflowFormat(parsed: unknown): ComfyWorkflowFormat {
  if (!isPlainObject(parsed)) return "invalid";
  if (Array.isArray(parsed.nodes)) return "ui";
  const entries = Object.entries(parsed);
  if (entries.length === 0) return "empty";
  const hasApiNode = entries.some(([, value]) => isPlainObject(value) && typeof value.class_type === "string");
  return hasApiNode ? "api" : "invalid";
}

function resolveNodeClassType(node: JsonObject): string {
  const properties = isPlainObject(node.properties) ? node.properties : null;
  const snrName = properties && typeof properties["Node name for S&R"] === "string" ? properties["Node name for S&R"].trim() : "";
  const rawType = typeof node.type === "string" ? node.type.trim() : "";
  if (rawType && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawType)) {
    return rawType;
  }
  return snrName || rawType;
}

export function cleanApiPromptGraph(rawGraph: JsonObject): Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> {
  const result: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> = {};
  for (const [nodeId, rawNode] of Object.entries(rawGraph)) {
    if (!isPlainObject(rawNode) || typeof rawNode.class_type !== "string") continue;
    const classType = rawNode.class_type.trim();
    if (!classType || uiOnlyNodeTypes.has(classType)) continue;
    const inputs = isPlainObject(rawNode.inputs) ? { ...rawNode.inputs } : {};
    const entry: { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> } = {
      class_type: classType,
      inputs,
    };
    if (isPlainObject(rawNode._meta)) entry._meta = { ...rawNode._meta };
    result[String(nodeId)] = entry;
  }
  return result;
}

export function convertUiWorkflowToApi(uiWorkflow: JsonObject): {
  apiPrompt: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }>;
  warnings: string[];
} {
  const warnings: string[] = [];
  const rawNodes = Array.isArray(uiWorkflow.nodes) ? (uiWorkflow.nodes.filter(isPlainObject) as JsonObject[]) : [];
  const rawLinks = Array.isArray(uiWorkflow.links) ? uiWorkflow.links : [];

  const definitions = isPlainObject(uiWorkflow.definitions) ? uiWorkflow.definitions : null;
  const subgraphs = definitions && Array.isArray(definitions.subgraphs) ? (definitions.subgraphs.filter(isPlainObject) as JsonObject[]) : [];
  const subgraphMap = new Map<string, JsonObject>();
  for (const sg of subgraphs) {
    if (typeof sg.id === "string" && sg.id) subgraphMap.set(sg.id, sg);
  }

  // linkId -> [originNodeId, originSlot]
  const linkOrigin = new Map<number, [string, number]>();
  for (const link of rawLinks) {
    if (!Array.isArray(link) || link.length < 3) continue;
    const linkId = Number(link[0]);
    const originId = String(link[1]);
    const originSlot = Number(link[2]);
    if (Number.isFinite(linkId)) linkOrigin.set(linkId, [originId, originSlot]);
  }

  const nodeById = new Map<string, JsonObject>();
  for (const node of rawNodes) {
    if (node.id != null) nodeById.set(String(node.id), node);
  }

  // 解析 SetNode / GetNode 变量映射与 Reroute 透传
  const setNodeSources = new Map<string, [string, number]>();
  for (const node of rawNodes) {
    const classType = resolveNodeClassType(node);
    if (classType === "SetNode") {
      const widgets = Array.isArray(node.widgets_values) ? node.widgets_values : [];
      const varName = typeof widgets[0] === "string" ? widgets[0] : "";
      const inputs = Array.isArray(node.inputs) ? node.inputs.filter(isPlainObject) : [];
      const firstLinked = inputs.find(item => typeof item.link === "number");
      if (varName && firstLinked && typeof firstLinked.link === "number") {
        const origin = linkOrigin.get(firstLinked.link);
        if (origin) setNodeSources.set(varName, origin);
      }
    }
  }

  function traceOrigin(originId: string, originSlot: number, depth = 0): [string, number] | null {
    if (depth > 20) return null;
    const node = nodeById.get(originId);
    if (!node) return [originId, originSlot];
    const mode = Number(node.mode ?? 0);
    if (mode === 2) return null;
    const classType = resolveNodeClassType(node);
    if (classType === "Reroute" || classType === "Relay") {
      const inputs = Array.isArray(node.inputs) ? node.inputs.filter(isPlainObject) : [];
      const linked = inputs.find(item => typeof item.link === "number");
      if (linked && typeof linked.link === "number") {
        const prev = linkOrigin.get(linked.link);
        if (prev) return traceOrigin(prev[0], prev[1], depth + 1);
      }
      return null;
    }
    if (classType === "GetNode") {
      const widgets = Array.isArray(node.widgets_values) ? node.widgets_values : [];
      const varName = typeof widgets[0] === "string" ? widgets[0] : "";
      const source = setNodeSources.get(varName);
      if (source) return traceOrigin(source[0], source[1], depth + 1);
      return null;
    }
    return [originId, originSlot];
  }

  const apiPrompt: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> = {};

  for (const node of rawNodes) {
    if (node.id == null) continue;
    const nodeId = String(node.id);
    const mode = Number(node.mode ?? 0);
    if (mode === 2) continue;

    const rawType = typeof node.type === "string" ? node.type : "";
    if (subgraphMap.has(rawType)) {
      warnings.push(`节点 #${nodeId} 使用了子图（${rawType}），建议在 ComfyUI 中运行一次后通过「捕获最近一次运行」获取完整展开的 API Prompt。`);
      continue;
    }

    const classType = resolveNodeClassType(node);
    if (!classType || uiOnlyNodeTypes.has(classType)) continue;

    const inputs: Record<string, unknown> = {};
    const nodeInputs = Array.isArray(node.inputs) ? node.inputs.filter(isPlainObject) : [];
    const linkedInputNames = new Set<string>();

    for (const inputDef of nodeInputs) {
      const name = typeof inputDef.name === "string" ? inputDef.name : "";
      if (!name) continue;
      if (typeof inputDef.link === "number") {
        const origin = linkOrigin.get(inputDef.link);
        if (origin) {
          const resolved = traceOrigin(origin[0], origin[1]);
          if (resolved) {
            inputs[name] = [resolved[0], resolved[1]];
            linkedInputNames.add(name);
          }
        }
      }
    }

    // 尝试将 widgets_values 映射到带 widget 属性的输入槽位
    const widgetValues = Array.isArray(node.widgets_values) ? node.widgets_values : [];
    const widgetInputDefs = nodeInputs.filter(item => Boolean(item.widget));
    let widgetCursor = 0;
    for (const def of widgetInputDefs) {
      const name = typeof def.name === "string" ? def.name : "";
      if (!name) continue;
      if (widgetCursor < widgetValues.length) {
        if (!linkedInputNames.has(name)) {
          inputs[name] = widgetValues[widgetCursor];
        }
        widgetCursor += 1;
        // 兼容 ComfyUI seed 节点紧随其后的 control_after_generate
        if ((name === "seed" || name === "noise_seed") && typeof widgetValues[widgetCursor] === "string" && ["fixed", "increment", "decrement", "randomize"].includes(String(widgetValues[widgetCursor]))) {
          widgetCursor += 1;
        }
      }
    }

    // 若节点无显式 widget input 定义但有 widgets_values，常见节点保底映射
    if (widgetInputDefs.length === 0 && widgetValues.length > 0) {
      const lower = classType.toLowerCase();
      if (lower.includes("cliptextencode") && typeof widgetValues[0] === "string" && !linkedInputNames.has("text")) {
        inputs.text = widgetValues[0];
      } else if (lower.includes("loadimage") && typeof widgetValues[0] === "string" && !linkedInputNames.has("image")) {
        inputs.image = widgetValues[0];
      } else if (lower.includes("checkpointloader") && typeof widgetValues[0] === "string" && !linkedInputNames.has("ckpt_name")) {
        inputs.ckpt_name = widgetValues[0];
      } else if (lower.includes("vaeloader") && typeof widgetValues[0] === "string" && !linkedInputNames.has("vae_name")) {
        inputs.vae_name = widgetValues[0];
      } else if (lower.includes("unetloader") && typeof widgetValues[0] === "string" && !linkedInputNames.has("unet_name")) {
        inputs.unet_name = widgetValues[0];
      }
    }

    const title = typeof node.title === "string" && node.title.trim() ? node.title.trim() : classType;
    apiPrompt[nodeId] = {
      class_type: classType,
      inputs,
      _meta: { title },
    };
  }

  return { apiPrompt, warnings };
}

function extractModelsFromValues(values: unknown[]): string[] {
  const models: string[] = [];
  for (const val of values) {
    if (typeof val === "string" && modelFileExtensions.test(val.trim())) {
      models.push(val.trim());
    }
  }
  return Array.from(new Set(models));
}

export function validateComfyWorkflow(params: {
  workflowJson?: string;
  apiPromptJson?: string;
  modelLinks?: string;
}): ComfyWorkflowValidation {
  const rawWorkflow = (params.workflowJson ?? "").trim();
  const rawApi = (params.apiPromptJson ?? "").trim();
  const errors: string[] = [];
  const warnings: string[] = [];

  let parsedWorkflow: unknown = null;
  let parsedApi: unknown = null;
  let rawFormat: ComfyWorkflowFormat = "empty";
  let nodeCount = 0;
  let linkCount = 0;

  if (rawWorkflow) {
    try {
      parsedWorkflow = JSON.parse(rawWorkflow);
      rawFormat = detectWorkflowFormat(parsedWorkflow);
      if (rawFormat === "invalid") {
        errors.push("原始 Workflow JSON 既不是 ComfyUI UI 格式（含 nodes），也不是 API Prompt 格式（含 class_type）。");
      } else if (rawFormat === "ui" && isPlainObject(parsedWorkflow)) {
        nodeCount = Array.isArray(parsedWorkflow.nodes) ? parsedWorkflow.nodes.length : 0;
        linkCount = Array.isArray(parsedWorkflow.links) ? parsedWorkflow.links.length : 0;
      } else if (rawFormat === "api" && isPlainObject(parsedWorkflow)) {
        nodeCount = Object.keys(parsedWorkflow).length;
      }
    } catch (error) {
      rawFormat = "invalid";
      errors.push(`原始 Workflow JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  let usesExplicitApiPrompt = false;
  if (rawApi) {
    try {
      parsedApi = JSON.parse(rawApi);
      const apiFormat = detectWorkflowFormat(parsedApi);
      if (apiFormat !== "api") {
        errors.push("API Prompt JSON 必须是标准 ComfyUI API 格式（节点对象包含 class_type 与 inputs）。");
      } else {
        usesExplicitApiPrompt = true;
      }
    } catch (error) {
      errors.push(`API Prompt JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (!rawWorkflow && !rawApi) {
    errors.push("尚未提供原始 Workflow JSON 或 API Prompt JSON。");
  }

  let effectiveApi: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> = {};
  let conversionRequired = false;
  let conversionOk = true;

  if (usesExplicitApiPrompt && isPlainObject(parsedApi)) {
    effectiveApi = cleanApiPromptGraph(parsedApi);
  } else if (rawFormat === "api" && isPlainObject(parsedWorkflow)) {
    effectiveApi = cleanApiPromptGraph(parsedWorkflow);
  } else if (rawFormat === "ui" && isPlainObject(parsedWorkflow)) {
    conversionRequired = true;
    const converted = convertUiWorkflowToApi(parsedWorkflow);
    effectiveApi = converted.apiPrompt;
    warnings.push(...converted.warnings);
    if (Object.keys(effectiveApi).length === 0) {
      conversionOk = false;
      errors.push("UI Workflow 转换为 API Prompt 后未得到可执行节点。");
    }
  }

  const promptCandidates: ComfyWorkflowNodeCandidate[] = [];
  const imageCandidates: ComfyWorkflowNodeCandidate[] = [];
  const outputCandidates: ComfyWorkflowNodeCandidate[] = [];
  const modelNodes: ComfyWorkflowModelNode[] = [];

  for (const [nodeId, node] of Object.entries(effectiveApi)) {
    const classType = node.class_type;
    const lower = classType.toLowerCase();
    const title = typeof node._meta?.title === "string" && node._meta.title.trim() ? node._meta.title.trim() : classType;

    if (promptNodeHints.some(hint => lower.includes(hint))) {
      const textField = "text" in node.inputs ? "text" : "prompt" in node.inputs ? "prompt" : "string" in node.inputs ? "string" : undefined;
      if (textField || lower.includes("cliptextencode")) {
        promptCandidates.push({ nodeId, classType, title, field: textField ?? "text" });
      }
    }
    if (imageNodeHints.some(hint => lower.includes(hint))) {
      imageCandidates.push({ nodeId, classType, title, field: "image" });
    }
    if (outputNodeHints.some(hint => lower.includes(hint))) {
      outputCandidates.push({ nodeId, classType, title });
    }

    const models = extractModelsFromValues(Object.values(node.inputs));
    if (models.length > 0 || modelNodeHints.some(hint => lower.includes(hint))) {
      modelNodes.push({ nodeId, classType, title, models });
    }
  }

  // 若是 UI 格式，再从 widgets_values 补充扫描一次模型文件名，防止未完整映射到 inputs 的模型遗漏
  if (rawFormat === "ui" && isPlainObject(parsedWorkflow) && Array.isArray(parsedWorkflow.nodes)) {
    const existingIds = new Set(modelNodes.map(item => item.nodeId));
    for (const rawNode of parsedWorkflow.nodes) {
      if (!isPlainObject(rawNode) || rawNode.id == null) continue;
      if (Number(rawNode.mode ?? 0) === 2) continue;
      const nodeId = String(rawNode.id);
      const classType = resolveNodeClassType(rawNode);
      const title = typeof rawNode.title === "string" && rawNode.title.trim() ? rawNode.title.trim() : classType;
      const widgets = Array.isArray(rawNode.widgets_values) ? rawNode.widgets_values : [];
      const models = extractModelsFromValues(widgets);
      if (models.length === 0) continue;
      const existing = modelNodes.find(item => item.nodeId === nodeId);
      if (existing) {
        existing.models = Array.from(new Set([...existing.models, ...models]));
      } else if (!existingIds.has(nodeId)) {
        modelNodes.push({ nodeId, classType, title, models });
        existingIds.add(nodeId);
      }
    }
  }

  const apiNodeCount = Object.keys(effectiveApi).length;
  if (apiNodeCount > 0 && outputCandidates.length === 0) {
    warnings.push("未识别到常见输出节点（如 SaveImage / PreviewImage / VHS_VideoCombine），测试运行可能无法自动回收输出文件。");
  }
  if (modelNodes.length > 0 && !params.modelLinks?.trim()) {
    warnings.push(`检测到 ${modelNodes.length} 个模型加载节点，但尚未维护模型下载记录（modelLinks）。`);
  }

  const workflowHash = rawWorkflow ? sha256Text(rawWorkflow) : "";
  const apiHash = Object.keys(effectiveApi).length > 0 ? sha256Text(JSON.stringify(effectiveApi)) : "";
  const contentHash = sha256Text(`${workflowHash}|${apiHash}|${normalizeModelLinks(params.modelLinks ?? "")}`);

  const ready = errors.length === 0 && apiNodeCount > 0;
  const status = !ready ? "error" : warnings.length > 0 ? "warning" : "ready";

  return {
    ready,
    status,
    rawFormat,
    usesExplicitApiPrompt,
    conversionRequired,
    conversionOk,
    nodeCount: nodeCount || apiNodeCount,
    linkCount,
    apiNodeCount,
    errors,
    warnings,
    promptCandidates: promptCandidates.slice(0, 30),
    imageCandidates: imageCandidates.slice(0, 20),
    outputCandidates: outputCandidates.slice(0, 20),
    modelNodes: modelNodes.slice(0, 40),
    workflowHash,
    apiHash,
    contentHash,
  };
}

export function resolveExecutableApiPrompt(workflowJson: string, apiPromptJson: string): Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> {
  const rawApi = apiPromptJson.trim();
  if (rawApi) {
    const parsed = JSON.parse(rawApi);
    if (detectWorkflowFormat(parsed) === "api" && isPlainObject(parsed)) {
      return cleanApiPromptGraph(parsed);
    }
  }
  const rawWorkflow = workflowJson.trim();
  if (!rawWorkflow) throw new Error("工作流内容为空，无法生成可执行 API Prompt");
  const parsed = JSON.parse(rawWorkflow);
  const format = detectWorkflowFormat(parsed);
  if (format === "api" && isPlainObject(parsed)) return cleanApiPromptGraph(parsed);
  if (format === "ui" && isPlainObject(parsed)) {
    const { apiPrompt } = convertUiWorkflowToApi(parsed);
    if (Object.keys(apiPrompt).length === 0) throw new Error("UI Workflow 转换失败，请补充显式 API Prompt");
    return apiPrompt;
  }
  throw new Error("工作流 JSON 格式无效");
}

export function compareWorkflowRevisions(
  workflowId: string,
  fromRev: ComfyWorkflowRevision,
  toRev: ComfyWorkflowRevision,
): ComfyWorkflowRevisionCompareResult {
  const metadataFields: Array<{ key: keyof ComfyWorkflowRevision; label: string }> = [
    { key: "name", label: "名称" },
    { key: "category", label: "分组" },
    { key: "baseUrl", label: "ComfyUI 地址" },
    { key: "description", label: "描述" },
    { key: "purpose", label: "用途/安装说明" },
  ];

  const metadataChanges = metadataFields
    .map(item => ({
      field: String(item.key),
      label: item.label,
      before: String(fromRev[item.key] ?? ""),
      after: String(toRev[item.key] ?? ""),
    }))
    .filter(item => item.before !== item.after);

  let fromApi: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> = {};
  let toApi: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> = {};
  try { fromApi = resolveExecutableApiPrompt(fromRev.workflowJson, fromRev.apiPromptJson); } catch { fromApi = {}; }
  try { toApi = resolveExecutableApiPrompt(toRev.workflowJson, toRev.apiPromptJson); } catch { toApi = {}; }

  const addedNodes: ComfyWorkflowRevisionDiffNode[] = [];
  const removedNodes: ComfyWorkflowRevisionDiffNode[] = [];
  const modifiedNodes: ComfyWorkflowRevisionDiffNode[] = [];

  for (const [nodeId, node] of Object.entries(toApi)) {
    const title = typeof node._meta?.title === "string" ? node._meta.title : node.class_type;
    if (!(nodeId in fromApi)) {
      addedNodes.push({ nodeId, classType: node.class_type, title });
      continue;
    }
    const prev = fromApi[nodeId];
    const changedInputs: string[] = [];
    const allKeys = new Set([...Object.keys(prev.inputs), ...Object.keys(node.inputs)]);
    for (const key of allKeys) {
      if (JSON.stringify(prev.inputs[key]) !== JSON.stringify(node.inputs[key])) {
        changedInputs.push(key);
      }
    }
    if (prev.class_type !== node.class_type || changedInputs.length > 0) {
      modifiedNodes.push({ nodeId, classType: node.class_type, title, changedInputs });
    }
  }

  for (const [nodeId, prev] of Object.entries(fromApi)) {
    if (!(nodeId in toApi)) {
      const title = typeof prev._meta?.title === "string" ? prev._meta.title : prev.class_type;
      removedNodes.push({ nodeId, classType: prev.class_type, title });
    }
  }

  const fromLinks = new Set(normalizeModelLinks(fromRev.modelLinks).split("\n").filter(Boolean));
  const toLinks = new Set(normalizeModelLinks(toRev.modelLinks).split("\n").filter(Boolean));
  const addedModelLinks = Array.from(toLinks).filter(line => !fromLinks.has(line));
  const removedModelLinks = Array.from(fromLinks).filter(line => !toLinks.has(line));

  const fromTextLines = JSON.stringify(fromApi, null, 2).split("\n");
  const toTextLines = JSON.stringify(toApi, null, 2).split("\n");
  const diffLines: string[] = [];
  const maxLen = Math.max(fromTextLines.length, toTextLines.length);
  for (let index = 0; index < maxLen; index += 1) {
    const left = fromTextLines[index];
    const right = toTextLines[index];
    if (left === right) continue;
    if (left !== undefined) diffLines.push(`- ${left}`);
    if (right !== undefined) diffLines.push(`+ ${right}`);
    if (diffLines.length >= 400) break;
  }

  return {
    workflowId,
    fromVersion: fromRev.versionNumber,
    toVersion: toRev.versionNumber,
    metadataChanges,
    addedNodes,
    removedNodes,
    modifiedNodes,
    addedModelLinks,
    removedModelLinks,
    apiDiffLines: diffLines.slice(0, 400),
    apiDiffTruncated: diffLines.length >= 400,
  };
}

export function buildComfyErrorDiagnostics(
  errorText: string,
  nodeErrors?: Record<string, unknown>,
  historyStatusMessages?: unknown[],
): ComfyWorkflowDiagnostics {
  const failedNodes: ComfyWorkflowErrorNode[] = [];
  const suggestions = new Set<string>();

  if (nodeErrors && isPlainObject(nodeErrors)) {
    for (const [nodeId, payload] of Object.entries(nodeErrors)) {
      if (!isPlainObject(payload)) continue;
      const nodeType = typeof payload.class_type === "string" ? payload.class_type : "UnknownNode";
      const errorsList = Array.isArray(payload.errors) ? payload.errors : [];
      const message = errorsList
        .map(item => (isPlainObject(item) ? [item.message, item.details].filter(Boolean).join(": ") : String(item)))
        .filter(Boolean)
        .join("; ") || "节点参数校验失败";
      failedNodes.push({ nodeId, nodeType, title: nodeType, message });
    }
  }

  if (Array.isArray(historyStatusMessages)) {
    for (const msg of historyStatusMessages) {
      if (!Array.isArray(msg) || msg.length < 2) continue;
      const kind = String(msg[0]);
      const data = isPlainObject(msg[1]) ? msg[1] : null;
      if ((kind === "execution_error" || kind === "execution_interrupted") && data) {
        failedNodes.push({
          nodeId: String(data.node_id ?? ""),
          nodeType: String(data.node_type ?? "UnknownNode"),
          title: String(data.node_type ?? "UnknownNode"),
          message: String(data.exception_message ?? errorText),
          exceptionType: typeof data.exception_type === "string" ? data.exception_type : undefined,
        });
      }
    }
  }

  const combined = `${errorText}\n${failedNodes.map(item => `${item.nodeType} ${item.message} ${item.exceptionType ?? ""}`).join("\n")}`.toLowerCase();
  if (/value_not_in_list|not found|no such file|checkpoint|safetensors|lora|vae/.test(combined)) {
    suggestions.add("1. 检查 ComfyUI 实例是否已下载对应模型文件，并在「依赖」Tab 核对模型目录与文件名。");
  }
  if (/cannot execute because a node is missing|class_type|missing node|unknown node/.test(combined)) {
    suggestions.add("2. 目标 ComfyUI 缺少自定义节点，请参考「概览」中的用途/节点安装说明安装并重启 ComfyUI。");
  }
  if (/out of memory|cuda error|oom|alloc/.test(combined)) {
    suggestions.add("3. 显存不足（CUDA OOM）：尝试降低分辨率、步数或关闭高显存放大/采样节点后重试。");
  }
  if (/required input|invalid|type mismatch|validation/.test(combined)) {
    suggestions.add("4. 节点必填输入缺失或类型不匹配：建议在 ComfyUI 中运行一次后通过「捕获最近一次运行」更新 API Prompt。");
  }
  if (/econnrefused|fetch failed|timeout|network|enotfound/.test(combined)) {
    suggestions.add("5. 无法连接到 ComfyUI 服务：请检查 ComfyUI 地址是否正确以及服务是否正在运行。");
  }
  if (suggestions.size === 0) {
    suggestions.add("请点击异常节点的「查看 API JSON」核对节点参数，或先执行「ComfyUI 健康诊断」确认服务状态。");
  }

  return {
    failedNodes,
    suggestions: Array.from(suggestions),
  };
}
