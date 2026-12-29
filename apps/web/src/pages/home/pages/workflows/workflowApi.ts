import http from "@/lib/http";

export type ComfyWorkflowHealthStatus = "ready" | "warning" | "error";
export type ComfyWorkflowRunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ComfyWorkflowRunType = "test" | "campaign" | "tool";
export type ComfyWorkflowBindingPurpose =
  | "mainImage"
  | "imageEdit"
  | "wardrobe"
  | "faceSwap"
  | "studioQwen"
  | "studioKrea"
  | "studioH3";

export interface ComfyWorkflowNodeCandidate {
  nodeId: string;
  classType: string;
  title: string;
  field?: string;
}

export interface ComfyWorkflowModelNode {
  nodeId: string;
  classType: string;
  title: string;
  models: string[];
}

export interface ComfyWorkflowValidation {
  ready: boolean;
  status: ComfyWorkflowHealthStatus;
  rawFormat: "api" | "ui" | "empty" | "invalid";
  usesExplicitApiPrompt: boolean;
  conversionRequired: boolean;
  conversionOk: boolean;
  nodeCount: number;
  linkCount: number;
  apiNodeCount: number;
  errors: string[];
  warnings: string[];
  promptCandidates: ComfyWorkflowNodeCandidate[];
  imageCandidates: ComfyWorkflowNodeCandidate[];
  outputCandidates: ComfyWorkflowNodeCandidate[];
  modelNodes: ComfyWorkflowModelNode[];
  workflowHash: string;
  apiHash: string;
  contentHash: string;
}

export interface ComfyWorkflowFileItem {
  id: string;
  workflowId: string;
  filename: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ComfyWorkflowPromptBinding {
  id: string;
  workflowId: string;
  nodeId: string;
  inputKey: string;
  templateName: string;
  content: string;
  variableValues: Record<string, string>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ComfyWorkflowSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  baseUrl: string;
  isDefault: boolean;
  bindings: ComfyWorkflowBindingPurpose[];
  currentVersion: number;
  contentHash: string;
  revisionHash: string;
  validation: ComfyWorkflowValidation;
  fileCount: number;
  modelLinkCount: number;
  hasApiPrompt: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ComfyWorkflowDetail extends ComfyWorkflowSummary {
  workflowJson: string;
  apiPromptJson: string;
  modelLinks: string;
  modelNotes: string;
  files: ComfyWorkflowFileItem[];
  promptBindings: ComfyWorkflowPromptBinding[];
}

export interface ParsedVastConnectInfo {
  instanceId: string;
  hostname: string;
  sshStatus: string;
  sshDirect: string;
  sshUser: string;
  sshHost: string;
  sshPort: number;
  jupyterApi: string;
  jupyterBaseUrl: string;
  jupyterToken: string;
  comfyUrl: string;
  gpu: string;
  availableMethods: Array<"ssh" | "jupyter">;
  warnings: string[];
}

export interface RemoteDeployJob {
  jobId: string;
  workflowId: string;
  workflowName: string;
  method: "ssh" | "jupyter";
  status: "pending" | "running" | "completed" | "failed";
  exitCode: number | null;
  log: string;
  createdAt: string;
  completedAt: string;
}

export interface AiModelCatalogItem {
  providerId: string;
  providerLabel: string;
  protocol: string;
  modelId: string;
  label: string;
}

export interface ComfyWorkflowRevision {
  id: string;
  workflowId: string;
  versionNumber: number;
  contentHash: string;
  workflowHash: string;
  apiHash: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  baseUrl: string;
  workflowJson: string;
  apiPromptJson: string;
  modelLinks: string;
  changeNote: string;
  createdAt: string;
}

export interface ComfyWorkflowRevisionDiffNode {
  nodeId: string;
  classType: string;
  title: string;
  changedInputs?: string[];
}

export interface ComfyWorkflowRevisionCompareResult {
  workflowId: string;
  fromVersion: number;
  toVersion: number;
  metadataChanges: Array<{ field: string; label: string; before: string; after: string }>;
  addedNodes: ComfyWorkflowRevisionDiffNode[];
  removedNodes: ComfyWorkflowRevisionDiffNode[];
  modifiedNodes: ComfyWorkflowRevisionDiffNode[];
  addedModelLinks: string[];
  removedModelLinks: string[];
  apiDiffLines: string[];
  apiDiffTruncated: boolean;
}

export interface ComfyWorkflowErrorNode {
  nodeId: string;
  nodeType: string;
  title: string;
  message: string;
  exceptionType?: string;
}

export interface ComfyWorkflowDiagnostics {
  failedNodes: ComfyWorkflowErrorNode[];
  suggestions: string[];
  rawStatus?: string;
}

export interface ComfyWorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  status: ComfyWorkflowRunStatus;
  runType: ComfyWorkflowRunType;
  sourceType: string;
  sourceId: string;
  sourceLabel: string;
  tool: string;
  cancelRequested: boolean;
  prompt: string;
  negativePrompt: string;
  baseUrl: string;
  workflowHash: string;
  apiHash: string;
  revisionVersion: number;
  promptId: string;
  durationMs: number;
  outputFiles: string[];
  error: string;
  diagnostics: ComfyWorkflowDiagnostics | null;
  createdAt: string;
  startedAt: string;
  completedAt: string;
}

export interface ComfyWorkflowRetryPlanItem {
  runId: string;
  workflowId: string;
  workflowName: string;
  canRetry: boolean;
  reason: string;
  versionMode: "original" | "current";
  originalVersion: number;
  targetVersion: number;
  runType: ComfyWorkflowRunType;
  sourceLabel: string;
  prompt: string;
  negativePrompt: string;
  baseUrl: string;
  warnings: string[];
}

export interface ComfyWorkflowDiagnoseResult {
  baseUrl: string;
  online: boolean;
  latencyMs: number;
  error: string;
  queueRunning: number;
  queuePending: number;
  nodeTypeCount: number;
  system: {
    os?: string;
    pythonVersion?: string;
    comfyuiVersion?: string;
    devices: Array<{ name: string; type: string; vramTotalMb: number; vramFreeMb: number }>;
  } | null;
}

export interface ComfyWorkflowCaptureResult {
  apiPromptJson: string;
  nodeCount: number;
  promptId: string;
  missingNodeTypes: string[];
  source: "queue" | "history";
}

export interface ComfyWorkflowGlobalModelEntry {
  workflowId: string;
  workflowName: string;
  category: string;
  command: string;
  filename: string;
  targetDir: string;
  url: string;
}

export const commonWorkflowFileId = "__common__";

export const bindingLabels: Record<ComfyWorkflowBindingPurpose, string> = {
  mainImage: "主图生成",
  imageEdit: "图像编辑",
  wardrobe: "人物换装",
  faceSwap: "人物换脸",
  studioQwen: "制片工坊 · Qwen 精修",
  studioKrea: "制片工坊 · Krea2 文生图",
  studioH3: "制片工坊 · H3 图生视频",
};

export const workflowApi = {
  list: () => http<{
    items: ComfyWorkflowSummary[];
    stats: { total: number; ready: number; warning: number; error: number; bound: number; categories: string[] };
  }>({ method: "GET", url: "/api/comfyWorkflows/list" }),

  detail: (id: string) => http<ComfyWorkflowDetail>({ method: "GET", url: "/api/comfyWorkflows/detail", params: { id } }),

  create: (data: Partial<ComfyWorkflowDetail> & { name: string; changeNote?: string }) =>
    http<ComfyWorkflowDetail>({ method: "POST", url: "/api/comfyWorkflows/create", data }),

  update: (data: Partial<ComfyWorkflowDetail> & { id: string; changeNote?: string }) =>
    http<ComfyWorkflowDetail>({ method: "PUT", url: "/api/comfyWorkflows/update", data }),

  remove: (id: string, force = false) =>
    http<{ removed: boolean }>({ method: "DELETE", url: "/api/comfyWorkflows/remove", params: { id, force: force ? "true" : "false" } }),

  duplicate: (id: string) => http<ComfyWorkflowDetail>({ method: "POST", url: "/api/comfyWorkflows/duplicate", data: { id } }),

  setDefault: (id: string) => http<ComfyWorkflowDetail>({ method: "POST", url: "/api/comfyWorkflows/setDefault", data: { id } }),

  validate: (data: { workflowJson?: string; apiPromptJson?: string; modelLinks?: string }) =>
    http<ComfyWorkflowValidation>({ method: "POST", url: "/api/comfyWorkflows/validate", data }),

  captureApiPrompt: (baseUrl: string) =>
    http<ComfyWorkflowCaptureResult>({ method: "POST", url: "/api/comfyWorkflows/captureApiPrompt", data: { baseUrl }, timeout: 30000 }),

  diagnose: (baseUrl: string) =>
    http<ComfyWorkflowDiagnoseResult>({ method: "POST", url: "/api/comfyWorkflows/diagnose", data: { baseUrl }, timeout: 20000 }),

  revisions: (id: string) =>
    http<{ items: ComfyWorkflowRevision[] }>({ method: "GET", url: "/api/comfyWorkflows/revisions", params: { id } }),

  compareRevisions: (id: string, fromVersion: number, toVersion?: number) =>
    http<ComfyWorkflowRevisionCompareResult>({
      method: "GET",
      url: "/api/comfyWorkflows/compareRevisions",
      params: { id, fromVersion: String(fromVersion), ...(toVersion ? { toVersion: String(toVersion) } : {}) },
    }),

  restoreRevision: (id: string, revisionId: string) =>
    http<ComfyWorkflowDetail>({ method: "POST", url: "/api/comfyWorkflows/restoreRevision", data: { id, revisionId } }),

  runs: (workflowId?: string, limit = 50) =>
    http<{ items: ComfyWorkflowRun[] }>({
      method: "GET",
      url: "/api/comfyWorkflows/runs",
      params: { ...(workflowId ? { workflowId } : {}), limit: String(limit) },
    }),

  testRun: (data: {
    workflowId: string;
    prompt?: string;
    negativePrompt?: string;
    baseUrl?: string;
    referenceImageName?: string;
    referenceImageBase64?: string;
    revisionVersion?: number;
  }) => http<ComfyWorkflowRun>({ method: "POST", url: "/api/comfyWorkflows/testRun", data, timeout: 40000 }),

  cancelRun: (runId: string) => http<ComfyWorkflowRun>({ method: "POST", url: "/api/comfyWorkflows/cancelRun", data: { runId } }),

  retryPlan: (runIds: string[], versionMode: "original" | "current") =>
    http<{ items: ComfyWorkflowRetryPlanItem[] }>({ method: "POST", url: "/api/comfyWorkflows/retryPlan", data: { runIds, versionMode } }),

  retryRun: (runIds: string[], versionMode: "original" | "current") =>
    http<{ runs: ComfyWorkflowRun[] }>({ method: "POST", url: "/api/comfyWorkflows/retryRun", data: { runIds, versionMode } }),

  commonFiles: () => http<{ items: ComfyWorkflowFileItem[] }>({ method: "GET", url: "/api/comfyWorkflows/commonFiles" }),

  uploadFile: (data: { workflowId: string; filename: string; contentBase64: string; mimeType?: string }) =>
    http<ComfyWorkflowFileItem>({ method: "POST", url: "/api/comfyWorkflows/filesUpload", data, timeout: 60000 }),

  removeFile: (workflowId: string, fileId: string) =>
    http<{ removed: boolean }>({ method: "DELETE", url: "/api/comfyWorkflows/filesRemove", params: { workflowId, fileId } }),

  saveBinding: (data: {
    workflowId: string;
    id?: string;
    nodeId: string;
    inputKey: string;
    templateName?: string;
    content: string;
    variableValues?: Record<string, string>;
    enabled?: boolean;
  }) => http<ComfyWorkflowPromptBinding>({ method: "POST", url: "/api/comfyWorkflows/saveBinding", data }),

  removeBinding: (workflowId: string, bindingId: string) =>
    http<{ removed: boolean }>({ method: "DELETE", url: "/api/comfyWorkflows/removeBinding", params: { workflowId, bindingId } }),

  globalModels: () => http<{ items: ComfyWorkflowGlobalModelEntry[] }>({ method: "GET", url: "/api/comfyWorkflows/globalModels" }),

  exportJson: () => http<{ format: string; exportedAt: string; workflows: ComfyWorkflowDetail[]; commonFiles: ComfyWorkflowFileItem[] }>({
    method: "GET",
    url: "/api/comfyWorkflows/exportJson",
    timeout: 60000,
  }),

  importJson: (workflows: Array<Record<string, unknown>>) =>
    http<{ imported: number; updated: number; skipped: number }>({
      method: "POST",
      url: "/api/comfyWorkflows/importJson",
      data: { workflows },
      timeout: 60000,
    }),

  fileDownloadUrl: (workflowId: string, fileId: string, inline = false) =>
    `/api/comfyWorkflows/filesDownload?workflowId=${encodeURIComponent(workflowId)}&fileId=${encodeURIComponent(fileId)}${inline ? "&inline=1" : ""}`,

  outputImageUrl: (runId: string, outputFile: string) =>
    `/api/comfyWorkflows/filesDownload?runId=${encodeURIComponent(runId)}&outputFile=${encodeURIComponent(outputFile)}&inline=1`,

  vastConnectScript: () =>
    http<{ filename: string; script: string }>({ method: "GET", url: "/api/comfyWorkflows/vastConnectScript" }),

  vastParse: (connectInfo: string) =>
    http<ParsedVastConnectInfo>({ method: "POST", url: "/api/comfyWorkflows/vastParse", data: { connectInfo } }),

  listAiModels: () =>
    http<AiModelCatalogItem[]>({ method: "GET", url: "/api/ai/models" }),

  aiDeployPlan: (data: {
    workflowId: string;
    providerId?: string;
    modelId?: string;
    userInstruction?: string;
    connectInfo?: string;
    comfyRoot?: string;
    mode?: "ai" | "template";
    includeWorkflowUpload?: boolean;
    includeCustomNodes?: boolean;
    restartComfy?: boolean;
  }) =>
    http<{ summary: string; script: string; warnings: string[] }>({
      method: "POST",
      url: "/api/comfyWorkflows/aiDeployPlan",
      data,
      timeout: 120000,
    }),

  remoteDeploy: (data: {
    workflowId: string;
    connectInfo: string;
    script: string;
    method?: "auto" | "ssh" | "jupyter";
    sshKeyPath?: string;
    comfyRoot?: string;
    uploadWorkflowJson?: boolean;
  }) =>
    http<RemoteDeployJob>({ method: "POST", url: "/api/comfyWorkflows/remoteDeploy", data, timeout: 30000 }),

  deployJob: (jobId: string) =>
    http<RemoteDeployJob>({ method: "GET", url: "/api/comfyWorkflows/deployJob", params: { jobId } }),
};
