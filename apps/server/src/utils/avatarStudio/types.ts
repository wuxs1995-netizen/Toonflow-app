export type WorkflowKind = "qwen" | "krea" | "h3";
export type BatchMode = WorkflowKind | "refine" | "storyboard";
export type RecipeScope = WorkflowKind | "ai_system";
export type ApprovalPolicy = "first" | "none" | "every";

export type BatchState =
  | "queued"
  | "running"
  | "pausing"
  | "paused"
  | "awaiting_review"
  | "first_failed"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export type JobStatus =
  | "pending"
  | "running"
  | "uploading"
  | "queued_comfy"
  | "downloading"
  | "saved"
  | "failed"
  | "skipped"
  | "cancelled";

export type ParamValue = boolean | number;
export type WorkflowParams = Record<string, ParamValue>;

export interface WorkflowParamField {
  key: string;
  label: string;
  type: "boolean" | "number" | "integer" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: number[];
  default: ParamValue;
  dependsOn?: string;
}

export interface WorkflowSchema {
  id: WorkflowKind;
  name: string;
  kind: "img2img" | "txt2img" | "img2video";
  sizes?: [number, number][];
  params: WorkflowParamField[];
}

export interface WorkspaceEntry {
  rootPath: string;
  name: string;
  lastPreview: string | null;
  lastReference: string | null;
  lastOpenedAt: number;
}

export interface Recipe {
  id: string;
  name: string;
  scope: RecipeScope;
  prompt: string;
  negative: string;
  defaultFilename: string;
  defaultWidth: number | null;
  defaultHeight: number | null;
  params: WorkflowParams | null;
  isDefault: boolean;
  updatedAt: number;
}

export interface BatchReference {
  filename: string;
  bytes: Uint8Array;
}

export interface BatchAsset {
  id: string;
  filename: string;
  bytes: Uint8Array;
}

export type JobReferenceSpec =
  | { kind: "workspace"; folder: string; filename: string }
  | { kind: "upload"; assetId: string; filename: string };

export interface BatchJobInput {
  id?: string;
  name: string;
  folder: string | null;
  referenceFile: string | null;
  references?: JobReferenceSpec[];
  sourceFile: string | null;
  outputFile: string;
  width: number;
  height: number;
  prompt: string;
  negative: string;
  seed: number | null;
  params: WorkflowParams;
}

export interface BatchJob {
  id: string;
  batchId: string;
  seq: number;
  name: string;
  folder: string | null;
  referenceFile: string | null;
  references?: JobReferenceSpec[];
  sourceFile: string | null;
  outputFile: string;
  width: number;
  height: number;
  prompt: string;
  negative: string;
  seed: number | null;
  params: WorkflowParams;
  status: JobStatus;
  comfyPromptId: string | null;
  error: string | null;
  durationMs: number | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface BatchRecord {
  id: string;
  workspaceRoot: string;
  mode: BatchMode;
  title: string;
  approvalPolicy: ApprovalPolicy;
  reviewJobId?: string;
  state: BatchState;
  config: Record<string, unknown> & { extraReferences?: string[] };
  sortOrder: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  items: BatchJob[];
}

export interface ComfyDevice {
  name: string;
  type: string;
  vramTotal?: number;
  vramFree?: number;
}

export interface ComfyStatus {
  server: string;
  connected: boolean;
  queueRemaining: number;
  currentPromptId: string | null;
  currentNode: string | null;
  step: number;
  maxSteps: number;
  devices: ComfyDevice[];
  lastError: string | null;
}

export interface AiConfig {
  endpoint: string;
  model: string;
  temperature: number;
  maxTokens: number;
  batchSize: number;
}

export interface AiProfile {
  aiConfig: AiConfig;
  aiKeyConfigured: boolean;
  defaultAiConfig: AiConfig;
}

export interface FileStat {
  size: number;
  mtimeMs: number;
}

export interface ScannedFolder {
  folder: string;
  files: string[];
  meta?: Record<string, FileStat>;
}

export interface ResourceScan {
  id: string;
  root: string;
  folders: ScannedFolder[];
  skipped: number;
  workspaces?: WorkspaceEntry[];
}

export interface GenerationRecord {
  id: string;
  workspaceRoot: string;
  folder: string;
  filename: string;
  mode: string;
  prompt: string | null;
  negative: string | null;
  width: number | null;
  height: number | null;
  seed: number | null;
  referenceFile: string | null;
  params: WorkflowParams | null;
  batchId: string | null;
  batchJobId: string | null;
  rating: number;
  promotedFolder: string | null;
  createdAt: number;
}

export interface InboxItem {
  filename: string;
  size: number;
  mtimeMs: number;
  id: string | null;
  prompt: string | null;
  negative: string | null;
  width: number | null;
  height: number | null;
  seed: number | null;
  params: WorkflowParams | null;
  batchId: string | null;
  rating: number;
  promotedFolder: string | null;
  createdAt: number;
}

export interface InboxData {
  root: string;
  next: string;
  items: InboxItem[];
}
