export type WorkflowKind = "qwen" | "krea" | "h3";
export type BatchMode = WorkflowKind | "refine" | "storyboard";
export type RecipeScope = WorkflowKind | "ai_system";
export type ApprovalPolicy = "first" | "none" | "every";
export type NavTab = "library" | "create" | "storyboard" | "imagePrompt" | "inbox" | "recipes" | "queue" | "settings";

export interface WorkflowParamField {
  key: string;
  label: string;
  type: "boolean" | "number" | "integer" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: number[];
  default: boolean | number;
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
  params: Record<string, boolean | number> | null;
  isDefault: boolean;
  updatedAt: number;
}

export type JobReferenceSpec =
  | { kind: "workspace"; folder: string; filename: string }
  | { kind: "upload"; assetId: string; filename: string };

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
  params: Record<string, boolean | number>;
  status: "pending" | "running" | "uploading" | "queued_comfy" | "downloading" | "saved" | "failed" | "skipped" | "cancelled";
  comfyPromptId: string | null;
  error: string | null;
  durationMs: number | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface BatchStylePreset {
  id: string;
  label: string;
  prompt: string;
}

export interface StitchedVideoRecord {
  id: string;
  folder: string;
  filename: string;
  clipCount: number;
  clipFiles: string[];
  width: number;
  height: number;
  durationMs: number;
  createdAt: number;
}

export interface BatchRecord {
  id: string;
  workspaceRoot: string;
  mode: BatchMode;
  title: string;
  approvalPolicy: ApprovalPolicy;
  reviewJobId?: string;
  state: "queued" | "running" | "pausing" | "paused" | "awaiting_review" | "first_failed" | "completed" | "completed_with_errors" | "cancelled";
  config: Record<string, unknown> & {
    extraReferences?: string[];
    stylePreset?: BatchStylePreset;
    mergedStoryboardVideo?: boolean;
    autoConcat?: boolean;
    stitchStatus?: "running" | "done" | "failed";
    stitchError?: string | null;
    stitchedVideos?: StitchedVideoRecord[];
    sourceStoryboardBatchId?: string;
    outputFolder?: string;
  };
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

export interface BootstrapData {
  version: string;
  dataDir: string;
  server: string;
  comfyStatus: ComfyStatus;
  defaults: { prompt: string; negative: string };
  defaultSystemPrompt: string;
  defaultStoryboardSystemPrompt: string;
  storyboardSystemPrompt: string | null;
  defaultImageAnalyzeSystemPrompt: string;
  imageAnalyzeSystemPrompt: string | null;
  defaultH3SystemPrompt: string;
  defaultH3MultiShotSystemPrompt: string;
  sizes: [number, number][];
  workflows: Record<WorkflowKind, WorkflowSchema>;
  workspaces: WorkspaceEntry[];
  recipes: Recipe[];
  batches: BatchRecord[];
  aiConfig: AiConfig;
  aiKeyConfigured: boolean;
  defaultApprovalPolicy: ApprovalPolicy;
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
  params: Record<string, boolean | number> | null;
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

export interface ImageMetadata {
  root: string;
  folder: string;
  filename: string;
  size: number;
  mtimeMs: number;
  width: number | null;
  height: number | null;
  mode: string | null;
  prompt: string | null;
  negative: string | null;
  seed: number | null;
  referenceFile: string | null;
  params: Record<string, boolean | number> | null;
  rating: number;
  promotedFolder: string | null;
  createdAt: number;
}

export interface LightboxItem {
  id: string;
  root: string;
  folder: string;
  filename: string;
  url: string;
  compareUrl?: string;
  compareLabel?: string;
  label: string;
  rating?: number;
  promotedFolder?: string | null;
  selectable?: boolean;
  canRate?: boolean;
  canDelete?: boolean;
  canPromoteVariant?: boolean;
  canRegenerate?: boolean;
  defaultTargetFilename?: string;
}

export interface RegenerateImageTarget {
  root: string;
  folder: string;
  filename: string;
  url: string;
}

export interface ReuseDraftPayload {
  targetTab: "library" | "create";
  prompt: string;
  negative?: string;
  width?: number | null;
  height?: number | null;
  seed?: number | null;
  params?: Record<string, boolean | number> | null;
}

export interface ToastMessage {
  id: string;
  kind: "info" | "success" | "error" | "warn";
  text: string;
  undo?: {
    label: string;
    action: () => Promise<void>;
  };
}

export interface LiveProgress {
  promptId: string | null;
  node: string | null;
  step: number;
  maxSteps: number;
  previewDataUrl?: string | null;
}

export interface DraftStreamState {
  draftId: string | null;
  running: boolean;
  completed: number;
  total: number;
  prompts: string[];
  error: string | null;
}
