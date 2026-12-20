import { randomUUID } from "node:crypto";
import { basename, dirname, extname, resolve } from "node:path";
import { copyFile, existsSync, mkdir, readFile, rm, stat, writeAtomic } from "@toonflow/file";
import conf from "@/utils/conf";
import type {
  ComfyWorkflowBindingPurpose,
  ComfyWorkflowDetail,
  ComfyWorkflowFileItem,
  ComfyWorkflowGlobalModelEntry,
  ComfyWorkflowPromptBinding,
  ComfyWorkflowRevision,
  ComfyWorkflowRun,
  ComfyWorkflowSummary,
} from "./types";
import {
  commonWorkflowFileId,
  compareWorkflowRevisions,
  countModelLinkLines,
  inferWorkflowCategory,
  normalizeModelLinks,
  parseModelLinkEntry,
  redactSensitiveText,
  sha256Text,
  validateComfyWorkflow,
} from "./validator";

interface WorkflowIndexFile {
  version: number;
  items: ComfyWorkflowSummary[];
}

interface CommonFilesIndex {
  items: ComfyWorkflowFileItem[];
}

interface RunsIndex {
  items: ComfyWorkflowRun[];
}

interface RevisionsFile {
  items: ComfyWorkflowRevision[];
}

const maxRunsPerStore = 300;
const maxRevisionsPerWorkflow = 200;

function nowIso(): string {
  return new Date().toISOString();
}

export function getComfyWorkflowRoot(): string {
  return resolve(dirname(conf.path), "comfyWorkflows");
}

function getIndexPath(): string {
  return resolve(getComfyWorkflowRoot(), "index.json");
}

function getItemPath(workflowId: string): string {
  return resolve(getComfyWorkflowRoot(), "items", `${workflowId}.json`);
}

function getRevisionsPath(workflowId: string): string {
  return resolve(getComfyWorkflowRoot(), "revisions", `${workflowId}.json`);
}

function getRunsPath(): string {
  return resolve(getComfyWorkflowRoot(), "runs.json");
}

function getCommonFilesPath(): string {
  return resolve(getComfyWorkflowRoot(), "commonFiles.json");
}

export function getFilesDirectory(workflowId: string): string {
  return resolve(getComfyWorkflowRoot(), "files", workflowId);
}

export function getOutputsDirectory(runId: string): string {
  return resolve(getComfyWorkflowRoot(), "outputs", runId);
}

export function assertSafeId(id: string, label = "ID"): string {
  const clean = id.trim();
  if (!clean || !/^[a-zA-Z0-9_-]{1,80}$/.test(clean)) {
    throw Object.assign(new Error(`无效的 ${label}`), { status: 400 });
  }
  return clean;
}

function sanitizeFilename(raw: string): string {
  const base = basename(raw || "file.bin").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim();
  return base || "file.bin";
}

async function ensureDir(dirPath: string): Promise<void> {
  await mkdir(dirPath, { recursive: true });
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const text = await readFile(filePath, "utf8");
    return JSON.parse(text) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await ensureDir(dirname(filePath));
  await writeAtomic(filePath, JSON.stringify(data, null, 2));
}

function toSummary(detail: ComfyWorkflowDetail): ComfyWorkflowSummary {
  return {
    id: detail.id,
    name: detail.name,
    description: detail.description,
    category: detail.category,
    purpose: detail.purpose,
    baseUrl: detail.baseUrl,
    isDefault: detail.isDefault,
    bindings: [...detail.bindings],
    currentVersion: detail.currentVersion,
    contentHash: detail.contentHash,
    revisionHash: detail.revisionHash,
    validation: detail.validation,
    fileCount: detail.files.length,
    modelLinkCount: countModelLinkLines(detail.modelLinks),
    hasApiPrompt: Boolean(detail.apiPromptJson.trim()),
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

function computeRevisionHash(payload: {
  name: string;
  description: string;
  category: string;
  purpose: string;
  baseUrl: string;
  contentHash: string;
}): string {
  return sha256Text(JSON.stringify(payload));
}

async function readIndex(): Promise<ComfyWorkflowSummary[]> {
  const data = await readJsonFile<WorkflowIndexFile>(getIndexPath(), { version: 1, items: [] });
  return Array.isArray(data.items) ? data.items : [];
}

async function writeIndex(items: ComfyWorkflowSummary[]): Promise<void> {
  await writeJsonFile(getIndexPath(), { version: 1, items });
}

export async function listWorkflows(): Promise<{
  items: ComfyWorkflowSummary[];
  stats: { total: number; ready: number; warning: number; error: number; bound: number; categories: string[] };
}> {
  const items = await readIndex();
  const sorted = [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const categories = Array.from(new Set(sorted.map(item => item.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN"));
  return {
    items: sorted,
    stats: {
      total: sorted.length,
      ready: sorted.filter(item => item.validation.status === "ready").length,
      warning: sorted.filter(item => item.validation.status === "warning").length,
      error: sorted.filter(item => item.validation.status === "error").length,
      bound: sorted.filter(item => item.bindings.length > 0 || item.isDefault).length,
      categories,
    },
  };
}

export async function getWorkflowDetail(workflowId: string): Promise<ComfyWorkflowDetail> {
  const id = assertSafeId(workflowId, "工作流 ID");
  const detail = await readJsonFile<ComfyWorkflowDetail | null>(getItemPath(id), null);
  if (!detail) throw Object.assign(new Error("未找到指定工作流"), { status: 404 });
  return { ...detail, modelNotes: detail.modelNotes ?? "" };
}

export async function saveWorkflowDetail(detail: ComfyWorkflowDetail): Promise<void> {
  await writeJsonFile(getItemPath(detail.id), detail);
  const index = await readIndex();
  const summary = toSummary(detail);
  const existingPos = index.findIndex(item => item.id === detail.id);
  if (existingPos >= 0) index[existingPos] = summary;
  else index.unshift(summary);
  await writeIndex(index);
}

export async function getWorkflowRevisions(workflowId: string): Promise<ComfyWorkflowRevision[]> {
  const id = assertSafeId(workflowId, "工作流 ID");
  const data = await readJsonFile<RevisionsFile>(getRevisionsPath(id), { items: [] });
  return Array.isArray(data.items) ? [...data.items].sort((a, b) => b.versionNumber - a.versionNumber) : [];
}

async function saveWorkflowRevisions(workflowId: string, revisions: ComfyWorkflowRevision[]): Promise<void> {
  const trimmed = [...revisions]
    .sort((a, b) => b.versionNumber - a.versionNumber)
    .slice(0, maxRevisionsPerWorkflow);
  await writeJsonFile(getRevisionsPath(workflowId), { items: trimmed });
}

function buildRevisionRecord(detail: ComfyWorkflowDetail, versionNumber: number, changeNote: string, createdAt = nowIso()): ComfyWorkflowRevision {
  return {
    id: randomUUID().replace(/-/g, ""),
    workflowId: detail.id,
    versionNumber,
    contentHash: detail.contentHash,
    workflowHash: detail.validation.workflowHash,
    apiHash: detail.validation.apiHash,
    name: detail.name,
    description: detail.description,
    category: detail.category,
    purpose: detail.purpose,
    baseUrl: detail.baseUrl,
    workflowJson: detail.workflowJson,
    apiPromptJson: detail.apiPromptJson,
    modelLinks: detail.modelLinks,
    modelNotes: detail.modelNotes ?? "",
    changeNote,
    createdAt,
  };
}

export async function createWorkflow(input: {
  name: string;
  description?: string;
  category?: string;
  purpose?: string;
  baseUrl?: string;
  workflowJson?: string;
  apiPromptJson?: string;
  modelLinks?: string;
  modelNotes?: string;
  isDefault?: boolean;
  bindings?: ComfyWorkflowBindingPurpose[];
  changeNote?: string;
}): Promise<ComfyWorkflowDetail> {
  const name = input.name.trim();
  if (!name) throw Object.assign(new Error("工作流名称不能为空"), { status: 400 });

  const workflowJson = input.workflowJson ?? "";
  const apiPromptJson = input.apiPromptJson ?? "";
  const modelLinks = normalizeModelLinks(input.modelLinks ?? "");
  const modelNotes = redactSensitiveText((input.modelNotes ?? "").trim());
  const category = inferWorkflowCategory(name, workflowJson, input.category ?? "");
  const purpose = redactSensitiveText((input.purpose ?? "").trim());
  const description = (input.description ?? "").trim();
  const baseUrl = (input.baseUrl ?? "http://127.0.0.1:8188").trim() || "http://127.0.0.1:8188";
  const validation = validateComfyWorkflow({ workflowJson, apiPromptJson, modelLinks });
  const revisionHash = computeRevisionHash({ name, description, category, purpose, baseUrl, contentHash: validation.contentHash });
  const now = nowIso();
  const id = randomUUID().replace(/-/g, "");
  const bindings = Array.from(new Set(input.bindings ?? []));

  const detail: ComfyWorkflowDetail = {
    id,
    name,
    description,
    category,
    purpose,
    baseUrl,
    isDefault: Boolean(input.isDefault),
    bindings,
    currentVersion: 1,
    contentHash: validation.contentHash,
    revisionHash,
    validation,
    fileCount: 0,
    modelLinkCount: countModelLinkLines(modelLinks),
    hasApiPrompt: Boolean(apiPromptJson.trim()),
    workflowJson,
    apiPromptJson,
    modelLinks,
    modelNotes,
    files: [],
    promptBindings: [],
    createdAt: now,
    updatedAt: now,
  };

  if (detail.isDefault) await clearOtherDefaults(id);
  if (bindings.length > 0) await clearConflictingBindings(id, bindings);

  await saveWorkflowDetail(detail);
  await saveWorkflowRevisions(id, [buildRevisionRecord(detail, 1, input.changeNote?.trim() || "初始版本", now)]);
  return detail;
}

export async function updateWorkflow(
  workflowId: string,
  input: {
    name?: string;
    description?: string;
    category?: string;
    purpose?: string;
    baseUrl?: string;
    workflowJson?: string;
    apiPromptJson?: string;
    modelLinks?: string;
    modelNotes?: string;
    isDefault?: boolean;
    bindings?: ComfyWorkflowBindingPurpose[];
    changeNote?: string;
    forceNewVersion?: boolean;
  },
): Promise<ComfyWorkflowDetail> {
  const existing = await getWorkflowDetail(workflowId);
  const name = input.name !== undefined ? input.name.trim() : existing.name;
  if (!name) throw Object.assign(new Error("工作流名称不能为空"), { status: 400 });

  const description = input.description !== undefined ? input.description.trim() : existing.description;
  const category = input.category !== undefined ? input.category.trim() : existing.category;
  const purpose = input.purpose !== undefined ? redactSensitiveText(input.purpose.trim()) : existing.purpose;
  const baseUrl = input.baseUrl !== undefined ? (input.baseUrl.trim() || "http://127.0.0.1:8188") : existing.baseUrl;
  const workflowJson = input.workflowJson !== undefined ? input.workflowJson : existing.workflowJson;
  const apiPromptJson = input.apiPromptJson !== undefined ? input.apiPromptJson : existing.apiPromptJson;
  const modelLinks = input.modelLinks !== undefined ? normalizeModelLinks(input.modelLinks) : existing.modelLinks;
  const modelNotes = input.modelNotes !== undefined ? redactSensitiveText(input.modelNotes.trim()) : (existing.modelNotes ?? "");
  const isDefault = input.isDefault !== undefined ? Boolean(input.isDefault) : existing.isDefault;
  const bindings = input.bindings !== undefined ? Array.from(new Set(input.bindings)) : existing.bindings;

  const validation = validateComfyWorkflow({ workflowJson, apiPromptJson, modelLinks });
  const revisionHash = computeRevisionHash({ name, description, category, purpose, baseUrl, contentHash: `${validation.contentHash}|${sha256Text(modelNotes)}` });
  const now = nowIso();

  const shouldBumpVersion = Boolean(input.forceNewVersion) || revisionHash !== existing.revisionHash;
  const currentVersion = shouldBumpVersion ? existing.currentVersion + 1 : existing.currentVersion;

  const updated: ComfyWorkflowDetail = {
    ...existing,
    name,
    description,
    category,
    purpose,
    baseUrl,
    isDefault,
    bindings,
    currentVersion,
    contentHash: validation.contentHash,
    revisionHash,
    validation,
    modelLinkCount: countModelLinkLines(modelLinks),
    hasApiPrompt: Boolean(apiPromptJson.trim()),
    workflowJson,
    apiPromptJson,
    modelLinks,
    modelNotes,
    updatedAt: now,
  };

  if (isDefault && !existing.isDefault) await clearOtherDefaults(existing.id);
  if (input.bindings !== undefined && bindings.length > 0) await clearConflictingBindings(existing.id, bindings);

  await saveWorkflowDetail(updated);
  if (shouldBumpVersion) {
    const revisions = await getWorkflowRevisions(existing.id);
    revisions.unshift(buildRevisionRecord(updated, currentVersion, input.changeNote?.trim() || `更新至 v${currentVersion}`, now));
    await saveWorkflowRevisions(existing.id, revisions);
  }
  return updated;
}

async function clearOtherDefaults(exceptId: string): Promise<void> {
  const index = await readIndex();
  const toClear = index.filter(item => item.isDefault && item.id !== exceptId);
  for (const item of toClear) {
    const detail = await readJsonFile<ComfyWorkflowDetail | null>(getItemPath(item.id), null);
    if (detail) {
      detail.isDefault = false;
      await writeJsonFile(getItemPath(detail.id), detail);
    }
    item.isDefault = false;
  }
  if (toClear.length > 0) await writeIndex(index);
}

async function clearConflictingBindings(exceptId: string, bindings: ComfyWorkflowBindingPurpose[]): Promise<void> {
  const bindingSet = new Set(bindings);
  const index = await readIndex();
  let changed = false;
  for (const item of index) {
    if (item.id === exceptId) continue;
    const next = item.bindings.filter(b => !bindingSet.has(b));
    if (next.length !== item.bindings.length) {
      changed = true;
      item.bindings = next;
      const detail = await readJsonFile<ComfyWorkflowDetail | null>(getItemPath(item.id), null);
      if (detail) {
        detail.bindings = next;
        await writeJsonFile(getItemPath(detail.id), detail);
      }
    }
  }
  if (changed) await writeIndex(index);
}

export async function setDefaultWorkflow(workflowId: string): Promise<ComfyWorkflowDetail> {
  const detail = await getWorkflowDetail(workflowId);
  await clearOtherDefaults(detail.id);
  detail.isDefault = true;
  detail.updatedAt = nowIso();
  await saveWorkflowDetail(detail);
  return detail;
}

export async function duplicateWorkflow(workflowId: string): Promise<ComfyWorkflowDetail> {
  const source = await getWorkflowDetail(workflowId);
  const created = await createWorkflow({
    name: `${source.name} (副本)`,
    description: source.description,
    category: source.category,
    purpose: source.purpose,
    baseUrl: source.baseUrl,
    workflowJson: source.workflowJson,
    apiPromptJson: source.apiPromptJson,
    modelLinks: source.modelLinks,
    modelNotes: source.modelNotes,
    isDefault: false,
    bindings: [],
    changeNote: `从「${source.name}」复制创建`,
  });

  if (source.files.length > 0) {
    const targetDir = getFilesDirectory(created.id);
    await ensureDir(targetDir);
    const copiedFiles: ComfyWorkflowFileItem[] = [];
    for (const file of source.files) {
      const srcPath = resolve(getComfyWorkflowRoot(), file.relativePath);
      if (!existsSync(srcPath)) continue;
      const newFileId = randomUUID().replace(/-/g, "");
      const safeName = sanitizeFilename(file.filename);
      const relativePath = `files/${created.id}/${newFileId}-${safeName}`;
      await copyFile(srcPath, resolve(getComfyWorkflowRoot(), relativePath));
      copiedFiles.push({
        id: newFileId,
        workflowId: created.id,
        filename: safeName,
        relativePath,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        createdAt: nowIso(),
      });
    }
    created.files = copiedFiles;
    created.fileCount = copiedFiles.length;
    await saveWorkflowDetail(created);
  }

  return created;
}

export async function removeWorkflow(workflowId: string, force = false): Promise<void> {
  const detail = await getWorkflowDetail(workflowId);
  if (!force && (detail.isDefault || detail.bindings.length > 0)) {
    throw Object.assign(new Error("该工作流当前被设为默认或已绑定业务用途，请先解除绑定后再删除"), { status: 409 });
  }
  const index = await readIndex();
  await writeIndex(index.filter(item => item.id !== detail.id));
  await rm(getItemPath(detail.id), { force: true });
  await rm(getRevisionsPath(detail.id), { force: true });
  await rm(getFilesDirectory(detail.id), { recursive: true, force: true });
}

export async function compareRevisionsByVersion(workflowId: string, fromVersion: number, toVersion?: number) {
  const detail = await getWorkflowDetail(workflowId);
  const revisions = await getWorkflowRevisions(detail.id);
  const fromRev = revisions.find(item => item.versionNumber === fromVersion);
  if (!fromRev) throw Object.assign(new Error(`未找到版本 v${fromVersion}`), { status: 404 });
  const targetVer = toVersion ?? detail.currentVersion;
  const toRev = revisions.find(item => item.versionNumber === targetVer)
    ?? buildRevisionRecord(detail, detail.currentVersion, "当前版本", detail.updatedAt);
  return compareWorkflowRevisions(detail.id, fromRev, toRev);
}

export async function restoreRevision(workflowId: string, revisionId: string): Promise<ComfyWorkflowDetail> {
  const revisions = await getWorkflowRevisions(workflowId);
  const target = revisions.find(item => item.id === revisionId);
  if (!target) throw Object.assign(new Error("未找到指定历史版本"), { status: 404 });
  return updateWorkflow(workflowId, {
    name: target.name,
    description: target.description,
    category: target.category,
    purpose: target.purpose,
    baseUrl: target.baseUrl,
    workflowJson: target.workflowJson,
    apiPromptJson: target.apiPromptJson,
    modelLinks: target.modelLinks,
    modelNotes: target.modelNotes ?? "",
    changeNote: `恢复自版本 v${target.versionNumber}`,
    forceNewVersion: true,
  });
}

// ---------- 文件管理（关联文件 & 全局公共文件） ----------

export async function listCommonFiles(): Promise<ComfyWorkflowFileItem[]> {
  const data = await readJsonFile<CommonFilesIndex>(getCommonFilesPath(), { items: [] });
  return Array.isArray(data.items) ? data.items : [];
}

export async function saveUploadedFile(params: {
  workflowId: string;
  filename: string;
  contentBase64: string;
  mimeType?: string;
}): Promise<ComfyWorkflowFileItem> {
  const isCommon = params.workflowId === commonWorkflowFileId;
  const targetId = isCommon ? commonWorkflowFileId : assertSafeId(params.workflowId, "工作流 ID");
  if (!isCommon) await getWorkflowDetail(targetId);

  const safeName = sanitizeFilename(params.filename);
  const buffer = Buffer.from(params.contentBase64, "base64");
  if (buffer.byteLength > 25 * 1024 * 1024) {
    throw Object.assign(new Error("单个文件大小不能超过 25MB"), { status: 400 });
  }
  const fileId = randomUUID().replace(/-/g, "");
  const dir = getFilesDirectory(targetId);
  await ensureDir(dir);
  const relativePath = `files/${targetId}/${fileId}-${safeName}`;
  await writeAtomic(resolve(getComfyWorkflowRoot(), relativePath), buffer);

  const item: ComfyWorkflowFileItem = {
    id: fileId,
    workflowId: targetId,
    filename: safeName,
    relativePath,
    mimeType: params.mimeType || guessMimeType(safeName),
    sizeBytes: buffer.byteLength,
    createdAt: nowIso(),
  };

  if (isCommon) {
    const list = await listCommonFiles();
    list.unshift(item);
    await writeJsonFile(getCommonFilesPath(), { items: list });
  } else {
    const detail = await getWorkflowDetail(targetId);
    detail.files.unshift(item);
    detail.fileCount = detail.files.length;
    detail.updatedAt = nowIso();
    await saveWorkflowDetail(detail);
  }
  return item;
}

export async function removeUploadedFile(workflowId: string, fileId: string): Promise<void> {
  const isCommon = workflowId === commonWorkflowFileId;
  const safeFileId = assertSafeId(fileId, "文件 ID");
  if (isCommon) {
    const list = await listCommonFiles();
    const target = list.find(item => item.id === safeFileId);
    if (!target) throw Object.assign(new Error("未找到公共文件"), { status: 404 });
    await rm(resolve(getComfyWorkflowRoot(), target.relativePath), { force: true });
    await writeJsonFile(getCommonFilesPath(), { items: list.filter(item => item.id !== safeFileId) });
    return;
  }
  const detail = await getWorkflowDetail(workflowId);
  const target = detail.files.find(item => item.id === safeFileId);
  if (!target) throw Object.assign(new Error("未找到工作流文件"), { status: 404 });
  await rm(resolve(getComfyWorkflowRoot(), target.relativePath), { force: true });
  detail.files = detail.files.filter(item => item.id !== safeFileId);
  detail.fileCount = detail.files.length;
  detail.updatedAt = nowIso();
  await saveWorkflowDetail(detail);
}

export async function resolveDownloadFile(params: {
  workflowId?: string;
  fileId?: string;
  runId?: string;
  outputFile?: string;
}): Promise<{ absolutePath: string; filename: string; mimeType: string }> {
  const root = getComfyWorkflowRoot();
  if (params.runId && params.outputFile) {
    const safeRunId = assertSafeId(params.runId, "运行 ID");
    const safeFile = sanitizeFilename(params.outputFile);
    const abs = resolve(getOutputsDirectory(safeRunId), safeFile);
    if (!abs.startsWith(root) || !existsSync(abs)) {
      throw Object.assign(new Error("输出文件不存在"), { status: 404 });
    }
    return { absolutePath: abs, filename: safeFile, mimeType: guessMimeType(safeFile) };
  }

  const safeFileId = assertSafeId(params.fileId ?? "", "文件 ID");
  const isCommon = params.workflowId === commonWorkflowFileId;
  const target = isCommon
    ? (await listCommonFiles()).find(item => item.id === safeFileId)
    : (await getWorkflowDetail(params.workflowId ?? "")).files.find(item => item.id === safeFileId);

  if (!target) throw Object.assign(new Error("文件记录不存在"), { status: 404 });
  const abs = resolve(root, target.relativePath);
  if (!abs.startsWith(root) || !existsSync(abs)) {
    throw Object.assign(new Error("磁盘文件不存在"), { status: 404 });
  }
  return { absolutePath: abs, filename: target.filename, mimeType: target.mimeType || guessMimeType(target.filename) };
}

function guessMimeType(filename: string): string {
  const ext = extname(filename).toLowerCase();
  const map: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".json": "application/json",
    ".sh": "text/x-sh",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".cube": "application/octet-stream",
  };
  return map[ext] ?? "application/octet-stream";
}

// ---------- 节点提示词绑定 ----------

export async function listPromptBindings(workflowId: string): Promise<ComfyWorkflowPromptBinding[]> {
  const detail = await getWorkflowDetail(workflowId);
  return detail.promptBindings ?? [];
}

export async function savePromptBinding(
  workflowId: string,
  input: {
    id?: string;
    nodeId: string;
    inputKey: string;
    templateName?: string;
    content: string;
    variableValues?: Record<string, string>;
    enabled?: boolean;
  },
): Promise<ComfyWorkflowPromptBinding> {
  const detail = await getWorkflowDetail(workflowId);
  const nodeId = input.nodeId.trim();
  const inputKey = input.inputKey.trim() || "text";
  if (!nodeId) throw Object.assign(new Error("节点 ID 不能为空"), { status: 400 });

  const now = nowIso();
  const bindings = detail.promptBindings ?? [];
  const existingIdx = bindings.findIndex(item => (input.id ? item.id === input.id : item.nodeId === nodeId && item.inputKey === inputKey));
  const record: ComfyWorkflowPromptBinding = {
    id: existingIdx >= 0 ? bindings[existingIdx].id : randomUUID().replace(/-/g, ""),
    workflowId: detail.id,
    nodeId,
    inputKey,
    templateName: (input.templateName ?? "").trim(),
    content: input.content,
    variableValues: input.variableValues ?? {},
    enabled: input.enabled ?? true,
    createdAt: existingIdx >= 0 ? bindings[existingIdx].createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) bindings[existingIdx] = record;
  else bindings.push(record);

  detail.promptBindings = bindings;
  detail.updatedAt = now;
  await saveWorkflowDetail(detail);
  return record;
}

export async function removePromptBinding(workflowId: string, bindingId: string): Promise<void> {
  const detail = await getWorkflowDetail(workflowId);
  const safeId = assertSafeId(bindingId, "绑定 ID");
  detail.promptBindings = (detail.promptBindings ?? []).filter(item => item.id !== safeId);
  detail.updatedAt = nowIso();
  await saveWorkflowDetail(detail);
}

// ---------- 运行历史 ----------

export async function listRuns(workflowId?: string, limit = 50): Promise<ComfyWorkflowRun[]> {
  const data = await readJsonFile<RunsIndex>(getRunsPath(), { items: [] });
  const list = Array.isArray(data.items) ? data.items : [];
  const filtered = workflowId ? list.filter(item => item.workflowId === workflowId) : list;
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, Math.min(Math.max(limit, 1), 200));
}

export async function getRunById(runId: string): Promise<ComfyWorkflowRun> {
  const safeId = assertSafeId(runId, "运行 ID");
  const data = await readJsonFile<RunsIndex>(getRunsPath(), { items: [] });
  const found = (data.items ?? []).find(item => item.id === safeId);
  if (!found) throw Object.assign(new Error("未找到运行记录"), { status: 404 });
  return found;
}

export async function upsertRun(run: ComfyWorkflowRun): Promise<void> {
  const data = await readJsonFile<RunsIndex>(getRunsPath(), { items: [] });
  const list = Array.isArray(data.items) ? data.items : [];
  const pos = list.findIndex(item => item.id === run.id);
  if (pos >= 0) list[pos] = run;
  else list.unshift(run);
  const trimmed = list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, maxRunsPerStore);
  await writeJsonFile(getRunsPath(), { items: trimmed });
}

// ---------- 全局 Model 下载记录聚合 & 导入导出 ----------

export async function listGlobalModelEntries(): Promise<ComfyWorkflowGlobalModelEntry[]> {
  const index = await readIndex();
  const entries: ComfyWorkflowGlobalModelEntry[] = [];
  for (const summary of index) {
    if (summary.modelLinkCount === 0) continue;
    const detail = await readJsonFile<ComfyWorkflowDetail | null>(getItemPath(summary.id), null);
    if (!detail || !detail.modelLinks.trim()) continue;
    for (const line of detail.modelLinks.split(/\r?\n/)) {
      const parsed = parseModelLinkEntry(line);
      if (!parsed) continue;
      entries.push({
        workflowId: detail.id,
        workflowName: detail.name,
        category: detail.category,
        command: line.trim(),
        filename: parsed.filename,
        targetDir: parsed.targetDir,
        url: parsed.url,
      });
    }
  }
  return entries;
}

export async function exportWorkflowsBundle(): Promise<{
  format: string;
  exportedAt: string;
  workflows: ComfyWorkflowDetail[];
  commonFiles: ComfyWorkflowFileItem[];
}> {
  const index = await readIndex();
  const workflows: ComfyWorkflowDetail[] = [];
  for (const summary of index) {
    const detail = await readJsonFile<ComfyWorkflowDetail | null>(getItemPath(summary.id), null);
    if (detail) workflows.push(detail);
  }
  const commonFiles = await listCommonFiles();
  return {
    format: "toonflow-comfy-workflows-v1",
    exportedAt: nowIso(),
    workflows,
    commonFiles,
  };
}

export async function importWorkflowsBundle(bundle: {
  workflows?: Array<Partial<ComfyWorkflowDetail>>;
}): Promise<{ imported: number; updated: number; skipped: number }> {
  const list = Array.isArray(bundle.workflows) ? bundle.workflows : [];
  const existingIndex = await readIndex();
  const byName = new Map(existingIndex.map(item => [item.name, item]));
  let imported = 0;
  let updated = 0;
  let skipped = 0;

  for (const raw of list) {
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) {
      skipped += 1;
      continue;
    }
    const found = byName.get(name);
    if (found) {
      await updateWorkflow(found.id, {
        description: raw.description,
        category: raw.category,
        purpose: raw.purpose,
        baseUrl: raw.baseUrl,
        workflowJson: raw.workflowJson,
        apiPromptJson: raw.apiPromptJson,
        modelLinks: raw.modelLinks,
        changeNote: "从 JSON 备份导入更新",
      });
      updated += 1;
    } else {
      await createWorkflow({
        name,
        description: raw.description,
        category: raw.category,
        purpose: raw.purpose,
        baseUrl: raw.baseUrl,
        workflowJson: raw.workflowJson,
        apiPromptJson: raw.apiPromptJson,
        modelLinks: raw.modelLinks,
        changeNote: "从 JSON 备份导入",
      });
      imported += 1;
    }
  }
  return { imported, updated, skipped };
}

export async function getFileDiskSize(filePath: string): Promise<number> {
  try {
    const info = await stat(filePath);
    return info.size;
  } catch {
    return 0;
  }
}
