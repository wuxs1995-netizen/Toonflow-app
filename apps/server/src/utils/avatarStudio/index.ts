import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { createReadStream, lstat, readFile } from "@toonflow/file";
import { extname, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createAssetDirectory, writeAssetFile } from "@/utils/assets";
import {
  createWorkflow,
  getWorkflowDetail,
  listWorkflows,
  resolveExecutableApiPrompt,
} from "@/utils/comfyWorkflow";
import { createComfyClient, defaults, readPngMetadata, validPng, type ComfyClient } from "./comfy";
import { comfyAddress, defaultAiConfig, getStudioDataDir, sizes } from "./config";
import { openStudioDb, type StudioDb } from "./db";
import { createEventHub, type EventHub } from "./events";
import { ConflictError, buildBatchJobs } from "./jobs";
import { concatH3Videos, type StitchedVideoRecord } from "./videoConcat";
import { createDefaultPipelineData, createPipelineEngine, type PipelineEngine } from "./pipelineEngine";
import {
  analyzeImagePrompt,
  defaultH3MultiShotSystemPrompt,
  defaultH3SystemPrompt,
  defaultImageAnalyzeSystemPrompt,
  defaultPipelinePlanSystemPrompt,
  defaultStoryboardSystemPrompt,
  defaultStoryExpandSystemPrompt,
  defaultSystemPrompt,
  draftPrompts,
  expandStoryPlan,
  getDefaultHostAiModel,
  isAiConfigReady,
  listRemoteModels,
  normalizeAiConfig,
  planVideoPipeline,
  refinePrompts,
  rewriteStoryEpisode,
  validateSystemPrompt,
} from "./promptAi";
import { createQueueEngine, type QueueEngine } from "./queue";
import {
  checkedRoot,
  imageMime,
  promoteInboxFiles,
  promoteVariant,
  renameResourceFile,
  resourcePath,
  restoreTrashFile,
  scanInbox,
  scanResources,
  softDeleteFile,
} from "./resources";
import type {
  AiConfig,
  AiProfile,
  ApprovalPolicy,
  BatchAsset,
  BatchReference,
  PipelineAspectRatio,
  PipelineCharacterLook,
  PipelineScene,
  Recipe,
  ScannedFolder,
  StudioWorkflowBindingInfo,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryData,
  VideoStoryRecord,
  WorkflowKind,
} from "./types";
import {
  getBuiltinWorkflowDefs,
  isCompatibleStudioGraph,
  setBoundWorkflowOverrides,
  studioWorkflowBindingMap,
  workflowSchemas,
  type WorkflowGraph,
} from "./workflows";
import { ensureDirectory } from "./workspace";

const maxReferenceBytes = 16 * 1024 * 1024;

interface ScanEntry {
  root: string;
  folders: ScannedFolder[];
  skipped: number;
}

interface StudioRuntime {
  canonicalDataRoot: string;
  db: StudioDb;
  events: EventHub;
  comfy: ComfyClient;
  queue: QueueEngine;
  pipelineEngine: PipelineEngine;
  queueStarted: boolean;
  scans: Map<string, ScanEntry>;
  activeDrafts: Map<string, { controller: AbortController }>;
}

let runtimePromise: Promise<StudioRuntime> | null = null;
let activeRuntime: StudioRuntime | null = null;

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || !size) return null;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

function matchesImageFormat(bytes: Buffer, type: string | undefined): boolean {
  if (type === "image/png") return validPng(bytes);
  if (type === "image/jpeg") {
    return bytes.length > 10
      && bytes.toString("hex", 0, 3) === "ffd8ff"
      && bytes.includes(Buffer.from([0xff, 0xd9]), 3);
  }
  return type === "image/webp"
    && bytes.length >= 20
    && bytes.toString("latin1", 0, 4) === "RIFF"
    && bytes.readUInt32LE(4) + 8 === bytes.length
    && bytes.toString("latin1", 8, 12) === "WEBP"
    && ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("latin1", 12, 16));
}

function parseImagePayload(filename: unknown, contentBase64: unknown): { filename: string; bytes: Buffer } {
  if (typeof filename !== "string" || !filename || filename.length > 255 || typeof contentBase64 !== "string" || !contentBase64) {
    throw Object.assign(new Error("参考图文件无效"), { status: 400 });
  }
  const cleanBase64 = contentBase64.replace(/^data:[^;]+;base64,/i, "");
  const bytes = Buffer.from(cleanBase64, "base64");
  if (!bytes.length) throw Object.assign(new Error("参考图文件为空"), { status: 400 });
  if (bytes.length > maxReferenceBytes) {
    throw Object.assign(new Error("单张参考图不能超过 16 MB"), { status: 413 });
  }
  if (!matchesImageFormat(bytes, imageMime(filename))) {
    throw Object.assign(new Error("参考图格式无效，请上传 PNG、JPEG 或 WebP 图片"), { status: 400 });
  }
  return { filename, bytes };
}

function parseExtraReferences(raw: unknown): BatchReference[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 2) {
    throw Object.assign(new Error("最多可上传 2 张共用参考图"), { status: 400 });
  }
  const extraReferences: BatchReference[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw Object.assign(new Error("参考图参数无效"), { status: 400 });
    }
    const { filename, contentBase64 } = item as { filename?: unknown; contentBase64?: unknown };
    extraReferences.push(parseImagePayload(filename, contentBase64));
  }
  return extraReferences;
}

function parseUploadedBatchAssets(raw: unknown): {
  assets: BatchAsset[];
  assetMap: Map<string, { id: string; filename: string }>;
} {
  if (raw === undefined || raw === null) return { assets: [], assetMap: new Map() };
  if (!Array.isArray(raw) || raw.length > 30) {
    throw Object.assign(new Error("单次分镜批次最多上传 30 张本地参考图"), { status: 400 });
  }
  const assets: BatchAsset[] = [];
  const assetMap = new Map<string, { id: string; filename: string }>();
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw Object.assign(new Error("上传参考图参数无效"), { status: 400 });
    }
    const { key, filename, contentBase64 } = item as { key?: unknown; filename?: unknown; contentBase64?: unknown };
    if (typeof key !== "string" || !key.trim() || key.length > 100 || assetMap.has(key)) {
      throw Object.assign(new Error("上传参考图标识无效或重复"), { status: 400 });
    }
    const parsed = parseImagePayload(filename, contentBase64);
    const id = randomUUID();
    assets.push({ id, filename: parsed.filename, bytes: parsed.bytes });
    assetMap.set(key, { id, filename: parsed.filename });
  }
  return { assets, assetMap };
}

async function createRuntime(): Promise<StudioRuntime> {
  const root = getStudioDataDir();
  await ensureDirectory(root);
  const canonicalDataRoot = await checkedRoot(root);
  const db = openStudioDb(canonicalDataRoot);

  let comfyRef: ComfyClient | null = null;
  let queueRef: QueueEngine | null = null;
  let pipelineEngineRef: PipelineEngine | null = null;

  const syncMonitor = (clientCount?: number) => {
    if (!comfyRef) return;
    const count = clientCount ?? events.clientCount();
    if (count > 0 || queueRef?.isRunning()) comfyRef.startMonitor();
    else comfyRef.stopMonitor();
  };

  const events = createEventHub(count => syncMonitor(count));

  const savedServer = db.getMeta<string | undefined>("comfy_url");
  const initialServer = comfyAddress(savedServer || process.env.COMFYUI_URL || "http://127.0.0.1:18190");

  const comfy = createComfyClient({
    server: initialServer,
    onStatus: status => events.emit("comfy:status", status),
    onProgress: progress => events.emit("comfy:progress", progress),
    onLatentPreview: preview => events.emit("comfy:preview", preview),
    beforeBuildWorkflow: async () => {
      await refreshWorkflowBindings();
    },
  });
  comfyRef = comfy;

  const getAiRuntime = () => ({
    config: resolveEffectiveAiConfig(db),
    apiKey: db.getMeta<string | null>("ai_api_key"),
  });

  const queue = createQueueEngine({
    db,
    events,
    getComfyClient: () => comfy,
    getAiRuntime,
    onActivityChange: () => syncMonitor(),
    onBatchChanged: batch => pipelineEngineRef?.syncBatchToPipeline(batch),
  });
  queueRef = queue;

  const pipelineEngine = createPipelineEngine({
    db,
    events,
    getQueue: () => queue,
    getComfyClient: () => comfy,
    getAiRuntime,
  });
  pipelineEngineRef = pipelineEngine;

  const runtime: StudioRuntime = {
    canonicalDataRoot,
    db,
    events,
    comfy,
    queue,
    pipelineEngine,
    queueStarted: false,
    scans: new Map(),
    activeDrafts: new Map(),
  };
  activeRuntime = runtime;
  return runtime;
}

async function getRuntime({ startQueue = true } = {}): Promise<StudioRuntime> {
  if (!runtimePromise) {
    runtimePromise = createRuntime().catch(error => {
      runtimePromise = null;
      throw error;
    });
  }
  const runtime = await runtimePromise;
  // 首页单独生成提示词时，不恢复或执行工作台的渲染任务。
  if (startQueue && !runtime.queueStarted) {
    runtime.queue.start();
    runtime.queueStarted = true;
  }
  return runtime;
}

function registerScan(runtime: StudioRuntime, scan: ScanEntry) {
  const id = randomUUID();
  runtime.scans.set(id, scan);
  if (runtime.scans.size > 40) {
    const oldest = runtime.scans.keys().next().value;
    if (oldest) runtime.scans.delete(oldest);
  }
  return { id, ...scan };
}

function isKnownWorkspaceRoot(runtime: StudioRuntime, candidate: string): boolean {
  if (!candidate) return false;
  const normalized = resolve(candidate);
  if (normalized === runtime.canonicalDataRoot) return true;
  for (const s of runtime.scans.values()) {
    if (resolve(s.root) === normalized) return true;
  }
  for (const ws of runtime.db.listWorkspaces()) {
    if (resolve(ws.rootPath) === normalized) return true;
  }
  for (const b of runtime.db.listBatches(60)) {
    if (resolve(b.workspaceRoot) === normalized) return true;
  }
  return false;
}

function resolveEffectiveAiConfig(db: StudioDb): AiConfig {
  const saved = db.getMeta<Partial<AiConfig> | null>("ai_config", null);
  if (saved) return normalizeAiConfig(saved);
  const savedKey = db.getMeta<string | null>("ai_api_key", null);
  if (!savedKey) {
    const hostModel = getDefaultHostAiModel();
    if (hostModel) {
      return normalizeAiConfig({
        ...defaultAiConfig,
        source: "host",
        providerId: hostModel.providerId,
        modelId: hostModel.modelId,
        model: hostModel.label,
      });
    }
  }
  return normalizeAiConfig(defaultAiConfig);
}

function getAiSettings(runtime: StudioRuntime): AiConfig {
  return resolveEffectiveAiConfig(runtime.db);
}

async function resolveMedia(runtime: StudioRuntime, root: string, folder: string, filename: string, includeMetadata = false) {
  const video = extname(filename).toLowerCase() === ".mp4";
  const record = video || includeMetadata ? runtime.db.getGeneration(root, folder, filename) : null;
  if (video && record?.mode !== "h3") {
    throw Object.assign(new Error("未找到已登记的 H3 视频"), { status: 404 });
  }
  const file = await resourcePath(root, folder, filename, { video });
  const type = video ? "video/mp4" : (imageMime(filename) || "application/octet-stream");
  return { file, type, record };
}

async function streamMediaFile(req: Request, res: Response, filePath: string, type: string, hasVersionQuery: boolean) {
  const st = await lstat(filePath);
  if (!st.isFile()) throw Object.assign(new Error("资源文件已变化"), { status: 404 });
  const video = type === "video/mp4";
  const etag = video ? `"${st.mtimeMs}-${st.size}-${st.ino}"` : `"${Math.trunc(st.mtimeMs)}-${st.size}"`;
  const headers: Record<string, string | number> = {
    ETag: etag,
    "Cache-Control": hasVersionQuery ? "private, max-age=31536000, immutable" : "private, no-cache",
    ...(video ? { "Accept-Ranges": "bytes" } : {}),
  };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const ifRange = req.headers["if-range"];
  if (video && typeof req.headers.range === "string" && (!ifRange || ifRange === etag)) {
    const range = byteRange(req.headers.range, st.size);
    if (!range) {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${st.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      ...headers,
      "Content-Type": type,
      "Content-Length": range.end - range.start + 1,
      "Content-Range": `bytes ${range.start}-${range.end}/${st.size}`,
    });
    await pipeline(createReadStream(filePath, range), res).catch(() => {});
    return;
  }
  res.writeHead(200, { ...headers, "Content-Type": type, "Content-Length": st.size });
  await pipeline(createReadStream(filePath), res).catch(() => {});
}

async function refreshWorkflowBindings(): Promise<{
  bindings: Record<WorkflowKind, StudioWorkflowBindingInfo | null>;
  serverPresets: string[];
}> {
  const bindings: Record<WorkflowKind, StudioWorkflowBindingInfo | null> = {
    qwen: null,
    krea: null,
    h3: null,
  };
  const overrides: Partial<Record<WorkflowKind, WorkflowGraph>> = {};
  const serverSet = new Set<string>();
  try {
    const { items } = await listWorkflows();
    for (const item of items) {
      if (item.baseUrl?.trim()) serverSet.add(item.baseUrl.trim().replace(/\/+$/, ""));
    }
    for (const kind of ["qwen", "krea", "h3"] as const) {
      const purpose = studioWorkflowBindingMap[kind];
      const matched = items.find(item => item.bindings.includes(purpose));
      if (!matched) continue;
      let compatible = false;
      try {
        const detail = await getWorkflowDetail(matched.id);
        const graph = resolveExecutableApiPrompt(detail.workflowJson, detail.apiPromptJson);
        if (isCompatibleStudioGraph(kind, graph)) {
          overrides[kind] = graph;
          compatible = true;
        }
      } catch {
        compatible = false;
      }
      bindings[kind] = {
        id: matched.id,
        name: matched.name,
        currentVersion: matched.currentVersion,
        baseUrl: matched.baseUrl,
        status: matched.validation.status,
        compatible,
      };
    }
  } catch {
    // 工作流管理目录尚未初始化或读取失败时，安全回退内置模板
  }
  setBoundWorkflowOverrides(overrides);
  return { bindings, serverPresets: [...serverSet] };
}

export async function syncBuiltinWorkflowsToManager() {
  const runtime = await getRuntime();
  const server = runtime.comfy.getStatus().server;
  const { items } = await listWorkflows();
  const created: string[] = [];
  const existing: string[] = [];

  for (const def of getBuiltinWorkflowDefs()) {
    const bound = items.find(item => item.bindings.includes(def.binding));
    if (bound) {
      existing.push(bound.name);
      continue;
    }
    const createdItem = await createWorkflow({
      name: def.name,
      category: def.category,
      description: def.description,
      baseUrl: server,
      apiPromptJson: def.apiPromptJson,
      bindings: [def.binding],
      changeNote: "由制片工坊自动同步内置工作流",
    });
    created.push(createdItem.name);
  }

  const { bindings, serverPresets } = await refreshWorkflowBindings();
  return { created, existing, workflowBindings: bindings, comfyServerPresets: serverPresets };
}

export async function getBootstrap() {
  const runtime = await getRuntime();
  const aiConfig = getAiSettings(runtime);
  const [aiKeyConfigured, workflowState] = await Promise.all([
    isAiConfigReady(aiConfig, runtime.db.getMeta<string | null>("ai_api_key")),
    refreshWorkflowBindings(),
  ]);
  return {
    version: "2.0.0",
    dataDir: runtime.canonicalDataRoot,
    server: runtime.comfy.getStatus().server,
    comfyStatus: runtime.comfy.getStatus(),
    workflowBindings: workflowState.bindings,
    comfyServerPresets: workflowState.serverPresets,
    defaults,
    defaultSystemPrompt,
    defaultStoryboardSystemPrompt,
    defaultPipelinePlanSystemPrompt,
    defaultStoryExpandSystemPrompt,
    storyboardSystemPrompt: runtime.db.getMeta<string | null>("storyboard_system_prompt", null),
    defaultImageAnalyzeSystemPrompt,
    imageAnalyzeSystemPrompt: runtime.db.getMeta<string | null>("image_analyze_system_prompt", null),
    defaultH3SystemPrompt,
    defaultH3MultiShotSystemPrompt,
    sizes,
    workflows: workflowSchemas,
    workspaces: runtime.db.listWorkspaces(),
    recipes: runtime.db.listRecipes(),
    batches: runtime.queue.listBatches(),
    aiConfig,
    aiKeyConfigured,
    defaultApprovalPolicy: runtime.db.getMeta<ApprovalPolicy>("default_approval_policy", "first"),
  };
}

async function buildAiProfile(runtime: StudioRuntime): Promise<AiProfile> {
  const aiConfig = getAiSettings(runtime);
  const aiKeyConfigured = await isAiConfigReady(aiConfig, runtime.db.getMeta<string | null>("ai_api_key"));
  return { aiConfig, aiKeyConfigured, defaultAiConfig };
}

export async function getAiProfile(): Promise<AiProfile> {
  const runtime = await getRuntime({ startQueue: false });
  return buildAiProfile(runtime);
}

export async function saveAiProfile(data: {
  aiConfig?: Partial<AiConfig>;
  aiApiKey?: string;
}): Promise<AiProfile> {
  const runtime = await getRuntime({ startQueue: false });
  if (data.aiConfig !== undefined) {
    const current = getAiSettings(runtime);
    const normalized = normalizeAiConfig({ ...current, ...data.aiConfig });
    runtime.db.setMeta("ai_config", normalized);
  }
  if (data.aiApiKey !== undefined) {
    const trimmed = typeof data.aiApiKey === "string" ? data.aiApiKey.trim() : "";
    runtime.db.setMeta("ai_api_key", trimmed || null);
  }
  const profile = await buildAiProfile(runtime);
  runtime.events.emit("ai:configChanged", profile);
  return profile;
}

export async function fetchAiModels(
  data: { endpoint?: string; aiApiKey?: string } = {},
  signal?: AbortSignal,
): Promise<string[]> {
  const runtime = await getRuntime({ startQueue: false });
  const current = getAiSettings(runtime);
  const endpoint = typeof data.endpoint === "string" && data.endpoint.trim() ? data.endpoint.trim() : current.endpoint;
  const savedKey = runtime.db.getMeta<string | null>("ai_api_key");
  const apiKey = typeof data.aiApiKey === "string" && data.aiApiKey.trim()
    ? data.aiApiKey.trim()
    : endpoint === current.endpoint
      ? savedKey
      : null;
  return listRemoteModels({ endpoint, apiKey, signal });
}

export async function attachEventStream(req: Request, res: Response) {
  const runtime = await getRuntime();
  runtime.events.attach(req, res);
  runtime.events.emit("comfy:status", runtime.comfy.getStatus());
}

export async function scanWorkspaceResources(directory?: string) {
  const runtime = await getRuntime();
  const scan = await scanResources(directory || runtime.canonicalDataRoot, { withStats: true });
  const workspaces = runtime.db.touchWorkspace(scan.root);
  return { ...registerScan(runtime, scan), workspaces };
}

export async function runFileOperation(payload: {
  root?: string;
  op: "delete" | "restore" | "promote-variant" | "rename";
  folder: string;
  filename: string;
  newName?: string;
  targetFilename?: string;
  trashName?: string;
}) {
  const runtime = await getRuntime();
  const target = await checkedRoot(payload.root || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, target)) throw new ConflictError("工作目录未注册");
  const { op, folder, filename, newName, targetFilename, trashName } = payload;
  if (op === "delete") {
    const result = await softDeleteFile(target, folder, filename);
    runtime.db.deleteGeneration(target, folder, filename);
    runtime.events.emit("resources:changed", { root: target, folder });
    return result;
  }
  if (op === "restore") {
    if (!trashName) throw Object.assign(new Error("缺少回收站文件名"), { status: 400 });
    const result = await restoreTrashFile(target, trashName, folder, filename);
    runtime.events.emit("resources:changed", { root: target, folder });
    return result;
  }
  if (op === "promote-variant") {
    if (!targetFilename) throw Object.assign(new Error("缺少目标文件名"), { status: 400 });
    const result = await promoteVariant(target, folder, filename, targetFilename);
    runtime.db.renameGeneration(target, folder, filename, targetFilename);
    runtime.events.emit("resources:changed", { root: target, folder });
    return result;
  }
  if (op === "rename") {
    if (!newName) throw Object.assign(new Error("缺少新文件名"), { status: 400 });
    const result = await renameResourceFile(target, folder, filename, newName);
    runtime.db.renameGeneration(target, folder, filename, result.to);
    runtime.events.emit("resources:changed", { root: target, folder });
    return result;
  }
  throw Object.assign(new Error(`未知的文件操作: ${op}`), { status: 400 });
}

export async function saveResourceToAssets(payload: {
  root?: string;
  folder: string;
  filename: string;
  targetFolder?: string;
}) {
  const runtime = await getRuntime();
  const target = await checkedRoot(payload.root || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, target)) throw new ConflictError("工作目录未注册，请重新扫描");
  const { file } = await resolveMedia(runtime, target, payload.folder, payload.filename);
  const content = await readFile(file);
  const safeSubDir = (payload.targetFolder || (payload.folder === "." ? "默认" : payload.folder))
    .replaceAll("\\", "/")
    .split("/")
    .map(part => part.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim())
    .filter(part => part && part !== "." && part !== "..");
  const dirParts = ["制片工坊", ...safeSubDir];
  let currentDir = "";
  for (const segment of dirParts) {
    currentDir = currentDir ? `${currentDir}/${segment}` : segment;
    try {
      await createAssetDirectory(currentDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const cleanName = payload.filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "asset.bin";
  const ext = extname(cleanName);
  const stem = ext ? cleanName.slice(0, -ext.length) : cleanName;
  for (let index = 1; index < 1000; index++) {
    const candidate = index === 1 ? `${stem}${ext}` : `${stem}_${index}${ext}`;
    const assetPath = `${currentDir}/${candidate}`;
    try {
      const saved = await writeAssetFile(assetPath, content);
      return { assetPath: saved.path };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Object.assign(new Error("目标素材库目录下同名文件过多，请更换名称"), { status: 409 });
}

export async function getResourceMeta(reqRoot: string | undefined, folder: string, filename: string) {
  const runtime = await getRuntime();
  const target = await checkedRoot(reqRoot || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, target)) throw new ConflictError("工作目录未注册，请重新扫描");
  const { file, record } = await resolveMedia(runtime, target, folder, filename, true);
  const st = await lstat(file);
  let pngMeta: Awaited<ReturnType<typeof readPngMetadata>> = null;
  if (/\.png$/i.test(filename)) {
    pngMeta = await readPngMetadata(file).catch(() => null);
  }
  return {
    root: target,
    folder,
    filename,
    size: Math.trunc(st.size),
    mtimeMs: Math.trunc(st.mtimeMs),
    width: record?.width ?? pngMeta?.width ?? null,
    height: record?.height ?? pngMeta?.height ?? null,
    mode: record?.mode ?? pngMeta?.mode ?? null,
    prompt: record?.prompt ?? pngMeta?.prompt ?? null,
    negative: record?.negative ?? pngMeta?.negative ?? null,
    seed: record?.seed ?? pngMeta?.seed ?? null,
    referenceFile: record?.referenceFile ?? null,
    params: record?.params ?? null,
    rating: record?.rating ?? 0,
    promotedFolder: record?.promotedFolder ?? null,
    createdAt: record?.createdAt ?? Math.trunc(st.mtimeMs),
  };
}

export async function getInbox(reqRoot?: string) {
  const runtime = await getRuntime();
  const target = await checkedRoot(reqRoot || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, target)) {
    runtime.db.touchWorkspace(target);
  }
  return scanInbox(target, runtime.db);
}

export async function promoteInbox(reqRoot: string | undefined, filenames: string[]) {
  const runtime = await getRuntime();
  const target = await checkedRoot(reqRoot || runtime.canonicalDataRoot);
  const result = await promoteInboxFiles(target, filenames, runtime.db);
  runtime.events.emit("resources:changed", { root: target });
  return result;
}

export async function rateInboxImage(reqRoot: string | undefined, folder: string, filename: string, rating: number) {
  const runtime = await getRuntime();
  const target = await checkedRoot(reqRoot || runtime.canonicalDataRoot);
  await resourcePath(target, folder, filename);
  return runtime.db.setGenerationRating(target, folder, filename, rating);
}

export async function saveWorkspacePrefs(root: string, lastPreview?: string | null, lastReference?: string | null) {
  const runtime = await getRuntime();
  const target = await checkedRoot(root);
  return runtime.db.touchWorkspace(target, { lastPreview, lastReference });
}

export async function removeWorkspace(root: string) {
  const runtime = await getRuntime();
  return runtime.db.removeWorkspace(root);
}

export async function listRecipes(scope?: string) {
  const runtime = await getRuntime();
  return runtime.db.listRecipes(scope);
}

export async function saveRecipe(data: Partial<Recipe>) {
  const runtime = await getRuntime();
  const saved = runtime.db.saveRecipe(data);
  return { saved, recipes: runtime.db.listRecipes() };
}

export async function deleteRecipe(id: string) {
  const runtime = await getRuntime();
  runtime.db.deleteRecipe(id);
  return { recipes: runtime.db.listRecipes() };
}

export async function listBatches() {
  const runtime = await getRuntime();
  return runtime.queue.listBatches();
}

export async function createBatch(data: Record<string, any>) {
  const runtime = await getRuntime();
  const extraReferences = parseExtraReferences(data.extraReferences);
  if (extraReferences.length && data.mode !== "qwen") {
    throw Object.assign(new Error("只有 Qwen 批量图生图支持共用参考图"), { status: 400 });
  }
  const { assets, assetMap } = data.mode === "storyboard"
    ? parseUploadedBatchAssets(data.uploadedReferences)
    : { assets: [], assetMap: new Map<string, { id: string; filename: string }>() };
  const scan = data.resourceId ? (runtime.scans.get(String(data.resourceId)) ?? null) : null;
  if (data.resourceId && !scan) {
    throw new ConflictError("资源列表已过期，请刷新文件夹");
  }
  const targetRoot = scan
    ? await scanResources(scan.root, { validateOnly: true })
    : await checkedRoot(data.root || runtime.canonicalDataRoot);
  runtime.db.touchWorkspace(targetRoot);
  const { mode, jobs, outputFolder } = await buildBatchJobs(targetRoot, data, scan, assetMap);
  const approvalPolicy = (data.approvalPolicy ?? runtime.db.getMeta("default_approval_policy", "first")) as ApprovalPolicy;
  const isPerShotH3 = mode === "h3" && Array.isArray(data.shots);
  const isMergedH3 = isPerShotH3 && Boolean(data.mergedStoryboardVideo);
  const stylePreset = data.stylePreset && typeof data.stylePreset === "object"
    ? {
        id: typeof data.stylePreset.id === "string" ? data.stylePreset.id : "custom",
        label: typeof data.stylePreset.label === "string" ? data.stylePreset.label : "",
        prompt: typeof data.stylePreset.prompt === "string" ? data.stylePreset.prompt : "",
      }
    : undefined;
  const batch = runtime.queue.enqueueBatch({
    workspaceRoot: targetRoot,
    mode,
    title: typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : isPerShotH3
        ? (isMergedH3 ? `H3 多镜合集视频` : `H3 分镜视频 (${jobs.length} 条)`)
        : undefined,
    approvalPolicy,
    extraReferences,
    assets,
    config: {
      reference: data.reference ?? null,
      filename: data.filename ?? null,
      width: mode === "h3" ? jobs[0]!.width : (data.width ?? 1024),
      height: mode === "h3" ? jobs[0]!.height : (data.height ?? 1024),
      params: mode === "h3" ? jobs[0]!.params : (data.params ?? null),
      ...(outputFolder ? { outputFolder } : {}),
      ...(mode === "storyboard" ? { parentFolder: data.parentFolder ?? "." } : {}),
      ...(data.replaceOriginal === true ? { replaceOriginal: true } : {}),
      ...(data.replaceOriginal === true && typeof data.replaceSourceFilename === "string" && data.replaceSourceFilename.trim()
        ? { replaceSourceFilename: data.replaceSourceFilename.trim() }
        : {}),
      ...(stylePreset?.prompt ? { stylePreset } : {}),
      ...(mode === "storyboard" && data.aiReview?.enabled === true
        ? {
            aiReview: {
              enabled: true,
              maxRetries: Math.min(3, Math.max(1, Math.round(Number(data.aiReview.maxRetries) || 2))),
            },
          }
        : {}),
      ...(isPerShotH3
        ? {
            perJobPrompts: true,
            ...(isMergedH3 ? { mergedStoryboardVideo: true } : {}),
            ...(!isMergedH3 && data.autoConcat === true && jobs.length >= 2 ? { autoConcat: true } : {}),
            ...(typeof data.sourceBatchId === "string" && data.sourceBatchId.trim()
              ? { sourceStoryboardBatchId: data.sourceBatchId.trim() }
              : {}),
          }
        : {}),
    },
    jobs,
  });
  if (mode === "storyboard" && outputFolder) {
    runtime.events.emit("resources:changed", { root: targetRoot, folder: outputFolder, mode });
  }
  return batch;
}

export async function controlBatch(batchId: string, action: string, extra: Record<string, any> = {}) {
  const runtime = await getRuntime();
  const batch = await runtime.queue.control(batchId, action, extra);
  return { batch, batches: runtime.queue.listBatches() };
}

export async function reorderBatches(batchIds: string[]) {
  const runtime = await getRuntime();
  return runtime.queue.reorder(batchIds);
}

export async function concatBatchVideos(
  payload: {
    root?: string;
    folder: string;
    filenames: string[];
    sourceStoryboardBatchId?: string;
    pipelineId?: string;
    outputTemplate?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime();
  const targetRoot = await checkedRoot(payload.root || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, targetRoot)) {
    throw new ConflictError("工作目录未注册，请重新扫描");
  }
  const stitched = await concatH3Videos({
    workspaceRoot: targetRoot,
    folder: payload.folder,
    filenames: payload.filenames,
    outputTemplate: payload.outputTemplate,
    batchId: payload.sourceStoryboardBatchId ?? null,
    db: runtime.db,
    signal,
  });

  if (payload.sourceStoryboardBatchId) {
    const sbBatch = runtime.db.getBatch(payload.sourceStoryboardBatchId);
    if (sbBatch) {
      const prev = Array.isArray(sbBatch.config.stitchedVideos)
        ? (sbBatch.config.stitchedVideos as StitchedVideoRecord[])
        : [];
      runtime.db.updateBatch(sbBatch.id, {
        config: {
          ...sbBatch.config,
          stitchedVideos: [stitched, ...prev].slice(0, 30),
        },
      });
    }
  }

  if (payload.pipelineId) {
    runtime.pipelineEngine.recordStitchedVideo(payload.pipelineId, stitched);
  }

  runtime.events.emit("resources:changed", { root: targetRoot, folder: payload.folder, mode: "h3" });
  const batches = runtime.queue.listBatches();
  runtime.events.emit("queue:updated", { batches });
  return { stitched, batches };
}

export async function startAiDraft(payload: {
  requirement: string;
  count: number;
  systemPrompt?: string;
  stream?: boolean;
}, controller = new AbortController()) {
  const runtime = await getRuntime({ startQueue: false });
  if (runtime.activeDrafts.size >= 1) throw new ConflictError("已有提示词正在起草中");
  const draftId = randomUUID();
  const systemPrompt = payload.systemPrompt ?? runtime.db.listRecipes("ai_system").find(r => r.isDefault)?.prompt ?? defaultSystemPrompt;
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  runtime.activeDrafts.set(draftId, { controller });

  if (payload.stream === true) {
    void (async () => {
      try {
        const prompts = await draftPrompts(payload.requirement, payload.count, {
          systemPrompt,
          config,
          apiKey,
          signal: controller.signal,
          onBatch: progress => {
            runtime.events.emit("draft:progress", { draftId, ...progress });
          },
        });
        runtime.events.emit("draft:done", { draftId, prompts });
      } catch (error) {
        const err = error as Error & { partialPrompts?: string[] };
        runtime.events.emit("draft:error", {
          draftId,
          cancelled: err.name === "AbortError",
          error: err.message,
          partialPrompts: err.partialPrompts ?? [],
        });
      } finally {
        runtime.activeDrafts.delete(draftId);
      }
    })();
    return { draftId, async: true as const };
  }

  try {
    const prompts = await draftPrompts(payload.requirement, payload.count, {
      systemPrompt,
      config,
      apiKey,
      signal: controller.signal,
    });
    return { draftId, prompts, async: false as const };
  } finally {
    runtime.activeDrafts.delete(draftId);
  }
}

export async function cancelAiDraft(draftId: string) {
  const runtime = await getRuntime({ startQueue: false });
  const entry = runtime.activeDrafts.get(draftId);
  if (entry) entry.controller.abort();
  return { cancelled: Boolean(entry) };
}

export async function refineAiPrompts(
  payload: { mode?: string; prompt: string; negative?: string; feedback: string },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime({ startQueue: false });
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  return refinePrompts(payload, { config, apiKey, signal });
}

export async function analyzeImageToPrompt(
  payload: {
    uploadedImage?: { filename: string; contentBase64: string };
    workspaceImage?: { root?: string; folder: string; filename: string };
    requirement?: string;
    systemPrompt?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime({ startQueue: false });
  let bytes: Buffer;
  let mime: string;

  if (payload.uploadedImage) {
    const parsed = parseImagePayload(payload.uploadedImage.filename, payload.uploadedImage.contentBase64);
    bytes = parsed.bytes;
    mime = imageMime(parsed.filename) || "image/png";
  } else if (payload.workspaceImage) {
    const targetRoot = await checkedRoot(payload.workspaceImage.root || runtime.canonicalDataRoot);
    if (!isKnownWorkspaceRoot(runtime, targetRoot)) {
      throw new ConflictError("工作目录未注册，请重新扫描");
    }
    const filePath = await resourcePath(targetRoot, payload.workspaceImage.folder, payload.workspaceImage.filename);
    const raw = await readFile(filePath, { signal });
    bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (!bytes.length) throw Object.assign(new Error("图片文件为空"), { status: 400 });
    if (bytes.length > maxReferenceBytes) {
      throw Object.assign(new Error("单张图片不能超过 16 MB"), { status: 413 });
    }
    mime = imageMime(payload.workspaceImage.filename) || "image/png";
  } else {
    throw Object.assign(new Error("请先上传或选择一张图片"), { status: 400 });
  }

  const systemPrompt = payload.systemPrompt?.trim()
    ? payload.systemPrompt
    : (runtime.db.getMeta<string | null>("image_analyze_system_prompt", null) || defaultImageAnalyzeSystemPrompt);
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  return analyzeImagePrompt(
    {
      imageMimeType: mime,
      imageBase64: bytes.toString("base64"),
      requirement: payload.requirement ?? "",
      systemPrompt,
    },
    { config, apiKey, signal },
  );
}

export async function testComfyConnection() {
  const runtime = await getRuntime();
  return runtime.comfy.testConnection();
}

export async function checkH3Models() {
  const runtime = await getRuntime();
  const { missing } = await runtime.comfy.checkH3Models({ refresh: true });
  return { missing };
}

export async function updateSettings(data: {
  server?: string;
  aiConfig?: Partial<AiConfig>;
  aiApiKey?: string;
  defaultApprovalPolicy?: ApprovalPolicy;
  storyboardSystemPrompt?: string | null;
  imageAnalyzeSystemPrompt?: string | null;
}) {
  const runtime = await getRuntime();
  if (data.server !== undefined) {
    const next = comfyAddress(data.server);
    runtime.db.setMeta("comfy_url", next);
    runtime.comfy.setServer(next);
  }
  if (data.aiConfig !== undefined) {
    const current = getAiSettings(runtime);
    const normalized = normalizeAiConfig({ ...current, ...data.aiConfig });
    runtime.db.setMeta("ai_config", normalized);
  }
  if (data.aiApiKey !== undefined) {
    const trimmed = typeof data.aiApiKey === "string" ? data.aiApiKey.trim() : "";
    runtime.db.setMeta("ai_api_key", trimmed || null);
  }
  if (data.aiConfig !== undefined || data.aiApiKey !== undefined) {
    runtime.events.emit("ai:configChanged", await buildAiProfile(runtime));
  }
  if (data.defaultApprovalPolicy !== undefined) {
    if (!["first", "none", "every"].includes(data.defaultApprovalPolicy)) {
      throw Object.assign(new Error("无效的默认审核策略"), { status: 400 });
    }
    runtime.db.setMeta("default_approval_policy", data.defaultApprovalPolicy);
  }
  if (data.storyboardSystemPrompt !== undefined) {
    if (data.storyboardSystemPrompt === null || !data.storyboardSystemPrompt.trim()) {
      runtime.db.setMeta("storyboard_system_prompt", null);
    } else {
      runtime.db.setMeta("storyboard_system_prompt", validateSystemPrompt(data.storyboardSystemPrompt));
    }
  }
  if (data.imageAnalyzeSystemPrompt !== undefined) {
    if (data.imageAnalyzeSystemPrompt === null || !data.imageAnalyzeSystemPrompt.trim()) {
      runtime.db.setMeta("image_analyze_system_prompt", null);
    } else {
      runtime.db.setMeta("image_analyze_system_prompt", validateSystemPrompt(data.imageAnalyzeSystemPrompt));
    }
  }
  return getBootstrap();
}

export async function streamScannedResource(
  req: Request,
  res: Response,
  scanId: string,
  folderIndex: number,
  fileIndex: number,
  hasVersion: boolean,
) {
  const runtime = await getRuntime();
  const scan = runtime.scans.get(scanId);
  const entry = scan?.folders[folderIndex];
  const filename = entry?.files[fileIndex];
  if (!scan || !entry || !filename) {
    res.status(404).json({ code: 404, data: null, message: "图片已失效，请重新扫描" });
    return;
  }
  const file = await resourcePath(scan.root, entry.folder, filename);
  await streamMediaFile(req, res, file, imageMime(filename) || "application/octet-stream", hasVersion);
}

export async function streamWorkspaceFile(
  req: Request,
  res: Response,
  reqRoot: string | undefined,
  folder: string,
  filename: string,
  hasVersion: boolean,
) {
  const runtime = await getRuntime();
  const target = await checkedRoot(reqRoot || runtime.canonicalDataRoot);
  if (!isKnownWorkspaceRoot(runtime, target)) {
    res.status(403).json({ code: 403, data: null, message: "目录未授权" });
    return;
  }
  const { file, type } = await resolveMedia(runtime, target, folder, filename);
  await streamMediaFile(req, res, file, type, hasVersion);
}

export async function streamBatchPreview(req: Request, res: Response, batchId: string) {
  const runtime = await getRuntime();
  const batch = runtime.queue.getBatch(batchId);
  const preview = batch?.mode !== "h3" ? runtime.queue.getPreview(batchId) : undefined;
  if (preview) {
    res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store", "Content-Length": preview.length });
    res.end(preview);
    return;
  }
  const job = batch?.items.find(item => item.id === batch.reviewJobId) ?? batch?.items[0];
  if (batch && job?.status === "saved" && job.folder && job.outputFile) {
    const { file, type } = await resolveMedia(runtime, batch.workspaceRoot, job.folder, job.outputFile);
    await streamMediaFile(req, res, file, type, false);
    return;
  }
  res.status(404).json({ code: 404, data: null, message: "预览不可用" });
}

export async function streamBatchAsset(_req: Request, res: Response, batchId: string, assetId: string) {
  const runtime = await getRuntime();
  const asset = runtime.db.getBatchAsset(batchId, assetId);
  if (!asset) {
    res.status(404).json({ code: 404, data: null, message: "批次参考图不存在" });
    return;
  }
  const type = imageMime(asset.filename) || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": asset.bytes.byteLength,
  });
  res.end(asset.bytes);
}

export async function streamPipelineAsset(_req: Request, res: Response, pipelineId: string, assetId: string) {
  const runtime = await getRuntime();
  const asset = runtime.db.getPipelineAsset(pipelineId, assetId);
  if (!asset) {
    res.status(404).json({ code: 404, data: null, message: "流水线参考图不存在" });
    return;
  }
  const type = imageMime(asset.filename) || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": asset.bytes.byteLength,
  });
  res.end(asset.bytes);
}

export async function streamStoryAsset(_req: Request, res: Response, storyId: string, assetId: string) {
  const runtime = await getRuntime();
  const asset = runtime.db.getStoryAsset(storyId, assetId);
  if (!asset) {
    res.status(404).json({ code: 404, data: null, message: "故事参考图不存在" });
    return;
  }
  const type = imageMime(asset.filename) || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": asset.bytes.byteLength,
  });
  res.end(asset.bytes);
}

export async function listPipelines(reqRoot?: string): Promise<VideoPipelineRecord[]> {
  const runtime = await getRuntime();
  if (reqRoot) {
    const target = await checkedRoot(reqRoot);
    return runtime.db.listPipelines(target);
  }
  return runtime.db.listPipelines();
}

export async function createPipeline(payload: {
  root?: string;
  title?: string;
  parentFolder?: string;
  aspectRatio?: PipelineAspectRatio;
}): Promise<VideoPipelineRecord> {
  const runtime = await getRuntime();
  const targetRoot = await checkedRoot(payload.root || runtime.canonicalDataRoot);
  runtime.db.touchWorkspace(targetRoot);
  const approvalPolicy = runtime.db.getMeta<ApprovalPolicy>("default_approval_policy", "first");
  const data = createDefaultPipelineData({
    parentFolder: payload.parentFolder ?? ".",
    aspectRatio: payload.aspectRatio ?? "16:9",
    approvalPolicy,
  });
  const created = runtime.db.savePipeline({
    workspaceRoot: targetRoot,
    title: payload.title?.trim() || "未命名视频流水线",
    data,
  });
  runtime.events.emit("pipeline:updated", { pipeline: created });
  return created;
}

export async function savePipeline(payload: {
  id: string;
  title?: string;
  data: Record<string, unknown>;
}): Promise<VideoPipelineRecord> {
  const runtime = await getRuntime();
  const existing = runtime.db.getPipeline(payload.id);
  if (!existing) throw new ConflictError("未找到对应的视频流水线项目");
  const nextTitle = payload.title !== undefined ? (payload.title.trim() || existing.title) : existing.title;
  let saved = runtime.db.savePipeline({
    id: existing.id,
    workspaceRoot: existing.workspaceRoot,
    title: nextTitle,
    data: payload.data as unknown as VideoPipelineData,
  });
  if (runtime.pipelineEngine.syncPipelineAssetsToStory(saved)) {
    saved = runtime.db.savePipeline({
      id: saved.id,
      workspaceRoot: saved.workspaceRoot,
      title: saved.title,
      data: saved.data,
    });
  }
  runtime.events.emit("pipeline:updated", { pipeline: saved });
  return saved;
}

export async function deletePipeline(id: string): Promise<{ deleted: boolean }> {
  const runtime = await getRuntime();
  const existing = runtime.db.getPipeline(id);
  if (existing?.data.autoRun.active) {
    runtime.pipelineEngine.stopAutoRun(id);
  }
  runtime.db.deletePipeline(id);
  runtime.events.emit("pipeline:deleted", { id });
  return { deleted: true };
}

export async function uploadPipelineAsset(payload: {
  pipelineId: string;
  filename: string;
  contentBase64: string;
}): Promise<{ assetId: string; filename: string }> {
  const runtime = await getRuntime();
  const pipeline = runtime.db.getPipeline(payload.pipelineId);
  if (!pipeline) throw new ConflictError("未找到对应的视频流水线项目");
  const parsed = parseImagePayload(payload.filename, payload.contentBase64);
  const saved = runtime.db.savePipelineAsset({
    pipelineId: pipeline.id,
    filename: parsed.filename,
    bytes: parsed.bytes,
  });
  return { assetId: saved.id, filename: saved.filename };
}

export async function planPipeline(
  payload: {
    script: string;
    count?: number;
    aspectRatio?: PipelineAspectRatio;
    styleLabel?: string;
    stylePrompt?: string;
    characters?: { name: string; description?: string }[];
    existingLooks?: { id: string; characterIndex: number; name: string; outfitDescription?: string; ready: boolean }[];
    existingScenes?: { id: string; name: string; description?: string; ready: boolean }[];
    storyContext?: string;
    systemPrompt?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime({ startQueue: false });
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  return planVideoPipeline(payload, { config, apiKey, signal });
}

export async function submitPipelineAssets(payload: {
  pipelineId: string;
  lookIds?: string[];
  sceneIds?: string[];
  force?: boolean;
}) {
  const runtime = await getRuntime();
  const batches = await runtime.pipelineEngine.submitAssets(payload.pipelineId, payload);
  return { batches, pipeline: runtime.db.getPipeline(payload.pipelineId) };
}

export async function submitPipelineShots(payload: {
  pipelineId: string;
  shotIds?: string[];
  force?: boolean;
  rerollSeed?: boolean;
  approvalPolicy?: ApprovalPolicy;
}) {
  const runtime = await getRuntime();
  const batch = await runtime.pipelineEngine.submitShots(payload.pipelineId, payload);
  return { batch, pipeline: runtime.db.getPipeline(payload.pipelineId) };
}

export async function generatePipelineVideoPrompts(
  payload: {
    pipelineId: string;
    mode?: "perShot" | "merged";
    shotIds?: string[];
    overwrite?: boolean;
    h3SingleSystemPrompt?: string;
    h3MultiSystemPrompt?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime();
  const pipeline = await runtime.pipelineEngine.generateVideoPrompts(payload.pipelineId, payload, signal);
  return { pipeline };
}

export async function submitPipelineVideo(payload: {
  pipelineId: string;
  mode?: "perShot" | "merged";
  shotIds?: string[];
  approvalPolicy?: ApprovalPolicy;
}) {
  const runtime = await getRuntime();
  const batch = await runtime.pipelineEngine.submitVideo(payload.pipelineId, payload);
  return { batch, pipeline: runtime.db.getPipeline(payload.pipelineId) };
}

export async function controlPipelineAutoRun(payload: {
  pipelineId: string;
  action: "start" | "stop";
  h3SingleSystemPrompt?: string;
  h3MultiSystemPrompt?: string;
}) {
  const runtime = await getRuntime();
  const pipeline = payload.action === "start"
    ? await runtime.pipelineEngine.startAutoRun(payload.pipelineId, {
        h3SingleSystemPrompt: payload.h3SingleSystemPrompt,
        h3MultiSystemPrompt: payload.h3MultiSystemPrompt,
      })
    : runtime.pipelineEngine.stopAutoRun(payload.pipelineId);
  return { pipeline };
}

function createDefaultStoryData(options: {
  parentFolder?: string;
  aspectRatio?: PipelineAspectRatio;
} = {}): VideoStoryData {
  return {
    background: "",
    premise: "",
    outline: "",
    episodeCountMode: "auto",
    targetEpisodeCount: 4,
    aspectRatio: options.aspectRatio ?? "16:9",
    stylePresetId: "none",
    customStyleText: "",
    videoStylePresetId: "none",
    videoCustomStyleText: "",
    parentFolder: options.parentFolder ?? ".",
    storyFolder: null,
    characters: [],
    sharedLooks: [],
    sharedScenes: [],
    episodes: [],
    compiledVideos: [],
  };
}

function sanitizeFolderSegment(value: string, fallback: string): string {
  const cleaned = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 48);
  return cleaned || fallback;
}

export async function listStories(reqRoot?: string): Promise<VideoStoryRecord[]> {
  const runtime = await getRuntime();
  if (reqRoot) {
    const target = await checkedRoot(reqRoot);
    return runtime.db.listStories(target);
  }
  return runtime.db.listStories();
}

export async function createStory(payload: {
  root?: string;
  title?: string;
  parentFolder?: string;
  aspectRatio?: PipelineAspectRatio;
}): Promise<VideoStoryRecord> {
  const runtime = await getRuntime();
  const targetRoot = await checkedRoot(payload.root || runtime.canonicalDataRoot);
  runtime.db.touchWorkspace(targetRoot);
  const data = createDefaultStoryData({
    parentFolder: payload.parentFolder ?? ".",
    aspectRatio: payload.aspectRatio ?? "16:9",
  });
  const created = runtime.db.saveStory({
    workspaceRoot: targetRoot,
    title: payload.title?.trim() || "未命名多集故事",
    data,
  });
  runtime.events.emit("story:updated", { story: created });
  return created;
}

export async function saveStory(payload: {
  id: string;
  title?: string;
  data: Record<string, unknown>;
}): Promise<VideoStoryRecord> {
  const runtime = await getRuntime();
  const existing = runtime.db.getStory(payload.id);
  if (!existing) throw new ConflictError("未找到对应的故事项目");
  const nextTitle = payload.title !== undefined ? (payload.title.trim() || existing.title) : existing.title;
  const saved = runtime.db.saveStory({
    id: existing.id,
    workspaceRoot: existing.workspaceRoot,
    title: nextTitle,
    data: payload.data as unknown as VideoStoryData,
  });
  runtime.events.emit("story:updated", { story: saved });
  return saved;
}

export async function deleteStory(id: string): Promise<{ deleted: boolean }> {
  const runtime = await getRuntime();
  runtime.db.deleteStory(id);
  runtime.events.emit("story:deleted", { id });
  return { deleted: true };
}

export async function uploadStoryAsset(payload: {
  storyId: string;
  filename: string;
  contentBase64: string;
}): Promise<{ assetId: string; filename: string }> {
  const runtime = await getRuntime();
  const story = runtime.db.getStory(payload.storyId);
  if (!story) throw new ConflictError("未找到对应的故事项目");
  const parsed = parseImagePayload(payload.filename, payload.contentBase64);
  const saved = runtime.db.saveStoryAsset({
    storyId: story.id,
    filename: parsed.filename,
    bytes: parsed.bytes,
  });
  return { assetId: saved.id, filename: saved.filename };
}

export async function expandStory(
  payload: {
    background?: string;
    premise: string;
    episodeCount?: number;
    aspectRatio?: PipelineAspectRatio;
    styleLabel?: string;
    stylePrompt?: string;
    characters?: { name: string; description?: string }[];
    systemPrompt?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime({ startQueue: false });
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  return expandStoryPlan(payload, { config, apiKey, signal });
}

export async function rewriteEpisode(
  payload: {
    storyTitle?: string;
    background?: string;
    outline?: string;
    episodeNumber: number;
    currentTitle?: string;
    currentSynopsis?: string;
    prevSummary?: string;
    nextSummary?: string;
    feedback?: string;
    characters?: { name: string; description?: string }[];
    styleLabel?: string;
    stylePrompt?: string;
  },
  signal?: AbortSignal,
) {
  const runtime = await getRuntime({ startQueue: false });
  const config = getAiSettings(runtime);
  const apiKey = runtime.db.getMeta<string | null>("ai_api_key");
  return rewriteStoryEpisode(payload, { config, apiKey, signal });
}

export async function openStoryEpisode(payload: {
  storyId: string;
  episodeId: string;
}): Promise<{ story: VideoStoryRecord; pipeline: VideoPipelineRecord }> {
  const runtime = await getRuntime();
  const story = runtime.db.getStory(payload.storyId);
  if (!story) throw new ConflictError("未找到对应的故事项目");
  const episode = story.data.episodes.find(e => e.id === payload.episodeId);
  if (!episode) throw new ConflictError("未找到对应的剧集");

  if (episode.pipelineId) {
    const existingPipeline = runtime.db.getPipeline(episode.pipelineId);
    if (existingPipeline) {
      let dirty = false;
      for (const storyChar of story.data.characters) {
        if (!existingPipeline.data.characters.some(c => c.id === storyChar.id)) {
          existingPipeline.data.characters.push({ ...storyChar });
          dirty = true;
        }
      }
      for (const sharedLook of story.data.sharedLooks) {
        if (!existingPipeline.data.looks.some(l => l.sharedAssetId === sharedLook.id)) {
          existingPipeline.data.looks.push({
            id: randomUUID(),
            characterId: sharedLook.characterId,
            sharedAssetId: sharedLook.id,
            name: sharedLook.name,
            outfitDescription: sharedLook.outfitDescription,
            useBaseDirectly: sharedLook.useBaseDirectly,
            prompt: sharedLook.prompt,
            outfitRefImage: null,
            overrideImage: sharedLook.image,
            outputFolder: null,
            outputFile: null,
            batchId: null,
            jobId: null,
            seed: null,
            status: sharedLook.image || sharedLook.useBaseDirectly ? "ready" : "idle",
            error: null,
          });
          dirty = true;
        }
      }
      for (const sharedScene of story.data.sharedScenes) {
        if (!existingPipeline.data.scenes.some(s => s.sharedAssetId === sharedScene.id)) {
          existingPipeline.data.scenes.push({
            id: randomUUID(),
            sharedAssetId: sharedScene.id,
            name: sharedScene.name,
            description: sharedScene.description,
            mode: sharedScene.mode,
            prompt: sharedScene.prompt,
            sourceImage: sharedScene.mode === "direct" ? sharedScene.image : null,
            overrideImage: sharedScene.mode === "direct" ? null : sharedScene.image,
            outputFolder: null,
            outputFile: null,
            batchId: null,
            jobId: null,
            seed: null,
            status: sharedScene.image ? "ready" : "idle",
            error: null,
          });
          dirty = true;
        }
      }
      if (dirty) {
        const updated = runtime.db.savePipeline({
          id: existingPipeline.id,
          workspaceRoot: existingPipeline.workspaceRoot,
          title: existingPipeline.title,
          data: existingPipeline.data,
        });
        runtime.events.emit("pipeline:updated", { pipeline: updated });
        return { story, pipeline: updated };
      }
      return { story, pipeline: existingPipeline };
    }
  }

  const approvalPolicy = runtime.db.getMeta<ApprovalPolicy>("default_approval_policy", "first");
  const epLabel = `第${String(episode.episodeNumber).padStart(2, "0")}集`;
  const epSafeName = sanitizeFolderSegment(episode.title, epLabel);
  const data = createDefaultPipelineData({
    parentFolder: story.data.storyFolder || story.data.parentFolder || ".",
    aspectRatio: story.data.aspectRatio,
    approvalPolicy,
  });
  data.storyId = story.id;
  data.episodeId = episode.id;
  data.episodeNumber = episode.episodeNumber;
  data.script = episode.synopsis;
  data.shotCount = episode.suggestedShots || 6;
  data.stylePresetId = story.data.stylePresetId;
  data.customStyleText = story.data.customStyleText;
  data.videoStylePresetId = story.data.videoStylePresetId;
  data.videoCustomStyleText = story.data.videoCustomStyleText;
  data.subfolderName = `${epLabel}_${epSafeName}`;
  data.characters = story.data.characters.map(c => ({ ...c }));
  data.looks = story.data.sharedLooks.map<PipelineCharacterLook>(sharedLook => ({
    id: randomUUID(),
    characterId: sharedLook.characterId,
    sharedAssetId: sharedLook.id,
    name: sharedLook.name,
    outfitDescription: sharedLook.outfitDescription,
    useBaseDirectly: sharedLook.useBaseDirectly,
    prompt: sharedLook.prompt,
    outfitRefImage: null,
    overrideImage: sharedLook.image,
    outputFolder: null,
    outputFile: null,
    batchId: null,
    jobId: null,
    seed: null,
    status: sharedLook.image || sharedLook.useBaseDirectly ? "ready" : "idle",
    error: null,
  }));
  data.scenes = story.data.sharedScenes.map<PipelineScene>(sharedScene => ({
    id: randomUUID(),
    sharedAssetId: sharedScene.id,
    name: sharedScene.name,
    description: sharedScene.description,
    mode: sharedScene.mode,
    prompt: sharedScene.prompt,
    sourceImage: sharedScene.mode === "direct" ? sharedScene.image : null,
    overrideImage: sharedScene.mode === "direct" ? null : sharedScene.image,
    outputFolder: null,
    outputFile: null,
    batchId: null,
    jobId: null,
    seed: null,
    status: sharedScene.image ? "ready" : "idle",
    error: null,
  }));

  const pipelineTitle = `${epLabel} · ${episode.title || "未命名剧集"}`;
  const createdPipeline = runtime.db.savePipeline({
    workspaceRoot: story.workspaceRoot,
    title: pipelineTitle,
    data,
  });
  episode.pipelineId = createdPipeline.id;
  const savedStory = runtime.db.saveStory({
    id: story.id,
    workspaceRoot: story.workspaceRoot,
    title: story.title,
    data: story.data,
  });
  runtime.events.emit("pipeline:updated", { pipeline: createdPipeline });
  runtime.events.emit("story:updated", { story: savedStory });
  return { story: savedStory, pipeline: createdPipeline };
}

export async function concatStoryEpisodes(
  payload: {
    storyId: string;
    clips: { folder: string; filename: string }[];
    outputTemplate?: string;
  },
  signal?: AbortSignal,
): Promise<{ stitched: StitchedVideoRecord; story: VideoStoryRecord }> {
  const runtime = await getRuntime();
  const story = runtime.db.getStory(payload.storyId);
  if (!story) throw new ConflictError("未找到对应的故事项目");
  const folder = story.data.storyFolder || story.data.parentFolder || payload.clips[0]?.folder || ".";
  const stitched = await concatH3Videos({
    workspaceRoot: story.workspaceRoot,
    folder,
    clips: payload.clips,
    outputTemplate: payload.outputTemplate || `${sanitizeFolderSegment(story.title, "故事合集")}_全集拼接`,
    db: runtime.db,
    signal,
  });
  story.data.compiledVideos = [stitched, ...story.data.compiledVideos].slice(0, 30);
  const savedStory = runtime.db.saveStory({
    id: story.id,
    workspaceRoot: story.workspaceRoot,
    title: story.title,
    data: story.data,
  });
  runtime.events.emit("resources:changed", { root: story.workspaceRoot, folder, mode: "h3" });
  runtime.events.emit("story:updated", { story: savedStory });
  return { stitched, story: savedStory };
}

export async function shutdownAvatarStudio() {
  if (!activeRuntime) return;
  const runtime = activeRuntime;
  activeRuntime = null;
  runtimePromise = null;
  for (const { controller } of runtime.activeDrafts.values()) controller.abort();
  runtime.activeDrafts.clear();
  runtime.pipelineEngine.shutdown();
  runtime.comfy.close();
  runtime.events.close();
  if (runtime.queueStarted) await runtime.queue.shutdown();
  runtime.db.close();
}
