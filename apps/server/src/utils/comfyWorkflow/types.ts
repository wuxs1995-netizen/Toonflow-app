export type ComfyWorkflowFormat = "api" | "ui" | "empty" | "invalid";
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
  rawFormat: ComfyWorkflowFormat;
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
  modelNotes: string;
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
    devices: Array<{
      name: string;
      type: string;
      vramTotalMb: number;
      vramFreeMb: number;
    }>;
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
