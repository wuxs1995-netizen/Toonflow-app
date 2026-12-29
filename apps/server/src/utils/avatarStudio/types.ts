export type WorkflowKind = "qwen" | "krea" | "h3";
export type BatchMode = WorkflowKind | "refine" | "storyboard";
export type SystemRecipeScope = "ai_system" | "storyboard_system" | "h3_single_system" | "h3_multi_system";
export type RecipeScope = WorkflowKind | SystemRecipeScope;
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
  | "reviewing"
  | "saved"
  | "failed"
  | "skipped"
  | "cancelled";

export interface StoryboardAiReviewConfig {
  enabled: boolean;
  maxRetries: number;
}

export interface JobAiReviewAttempt {
  attempt: number;
  passed: boolean;
  reason: string;
  summary?: string;
  adjustedPrompt?: string;
  adjustedNegative?: string;
  seed?: number | null;
  createdAt: number;
}

export interface JobAiReviewResult {
  status: "reviewing" | "retrying" | "passed" | "exhausted" | "error";
  attempts: number;
  retries: number;
  maxRetries: number;
  passed: boolean;
  reason: string;
  summary?: string;
  error?: string;
  originalPrompt?: string;
  history: JobAiReviewAttempt[];
}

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
  aiReview?: JobAiReviewResult | null;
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
  config: Record<string, unknown> & {
    extraReferences?: string[];
    aiReview?: StoryboardAiReviewConfig;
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

export interface StudioWorkflowBindingInfo {
  id: string;
  name: string;
  currentVersion: number;
  baseUrl: string;
  status: "ready" | "warning" | "error";
  compatible: boolean;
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

export type AiConfigSource = "host" | "custom";

export interface AiConfig {
  source?: AiConfigSource;
  providerId?: string;
  modelId?: string;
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

export type PipelineAspectRatio = "16:9" | "9:16" | "1:1";
export type PipelineStep = "plan" | "assets" | "shots" | "video";

export type PipelineImageSource =
  | { kind: "workspace"; folder: string; filename: string }
  | { kind: "pipelineAsset"; assetId: string; filename: string }
  | { kind: "storyAsset"; storyId: string; assetId: string; filename: string };

export interface PipelineCharacter {
  id: string;
  name: string;
  description: string;
  baseImage: PipelineImageSource | null;
}

export interface PipelineCharacterLook {
  id: string;
  characterId: string;
  sharedAssetId?: string | null;
  name: string;
  outfitDescription: string;
  useBaseDirectly: boolean;
  prompt: string;
  outfitRefImage: PipelineImageSource | null;
  overrideImage: PipelineImageSource | null;
  outputFolder: string | null;
  outputFile: string | null;
  batchId: string | null;
  jobId: string | null;
  seed: number | null;
  imageVersion?: number | null;
  status: "idle" | "queued" | "running" | "ready" | "failed";
  error: string | null;
}

export interface PipelineScene {
  id: string;
  sharedAssetId?: string | null;
  name: string;
  description: string;
  mode: "krea" | "qwen" | "direct";
  prompt: string;
  sourceImage: PipelineImageSource | null;
  overrideImage: PipelineImageSource | null;
  outputFolder: string | null;
  outputFile: string | null;
  batchId: string | null;
  jobId: string | null;
  seed: number | null;
  imageVersion?: number | null;
  status: "idle" | "queued" | "running" | "ready" | "failed";
  error: string | null;
}

export type ShotRefBinding =
  | { kind: "look"; lookId: string }
  | { kind: "scene"; sceneId: string }
  | { kind: "image"; source: PipelineImageSource; label?: string };

export interface PipelineShot {
  id: string;
  name: string;
  prompt: string;
  videoMotion: string;
  durationSec: number;
  refs: ShotRefBinding[];
  outputFolder: string | null;
  outputFile: string | null;
  batchId: string | null;
  jobId: string | null;
  seed: number | null;
  imageVersion?: number | null;
  status: "idle" | "queued" | "running" | "ready" | "failed";
  error: string | null;
  h3Prompt: string;
  h3PromptDurationMs: number | null;
  videoBatchId: string | null;
  videoJobId: string | null;
  videoOutputFile: string | null;
  selectedForVideo: boolean;
}

export interface PipelineAutoRunState {
  active: boolean;
  stage: "idle" | "assets" | "shots" | "videoPrompts" | "video" | "done" | "paused" | "failed";
  message: string | null;
  error: string | null;
  updatedAt: number;
}

export interface VideoPipelineData {
  storyId?: string | null;
  episodeId?: string | null;
  episodeNumber?: number | null;
  activeStep: PipelineStep;
  script: string;
  countMode: "auto" | "fixed";
  shotCount: number;
  aspectRatio: PipelineAspectRatio;
  stylePresetId: string;
  customStyleText: string;
  videoStylePresetId: string;
  videoCustomStyleText: string;
  parentFolder: string;
  subfolderName: string;
  outputFolder: string | null;
  assetsFolder: string | null;
  negative: string;
  imageSize: string;
  lookSize: string;
  sceneSize: string;
  seedText: string;
  approvalPolicy: ApprovalPolicy;
  aiReviewEnabled: boolean;
  aiReviewMaxRetries: number;
  qwenParams: WorkflowParams;
  kreaParams: WorkflowParams;
  videoMode: "perShot" | "merged";
  h3Size: string;
  h3SeedText: string;
  h3ApprovalPolicy: ApprovalPolicy;
  h3Params: WorkflowParams;
  autoConcat: boolean;
  mergedH3Prompt: string;
  mergedH3PromptDurationMs: number | null;
  characters: PipelineCharacter[];
  looks: PipelineCharacterLook[];
  scenes: PipelineScene[];
  shots: PipelineShot[];
  assetBatchIds: string[];
  storyboardBatchIds: string[];
  videoBatchIds: string[];
  stitchedVideos: StitchedVideoRecord[];
  autoRun: PipelineAutoRunState;
}

export interface VideoPipelineRecord {
  id: string;
  workspaceRoot: string;
  title: string;
  data: VideoPipelineData;
  createdAt: number;
  updatedAt: number;
}

export interface PipelineAsset {
  id: string;
  pipelineId: string;
  filename: string;
  bytes: Uint8Array;
  createdAt: number;
}

export interface StorySharedLook {
  id: string;
  characterId: string;
  name: string;
  outfitDescription: string;
  useBaseDirectly: boolean;
  prompt: string;
  image: PipelineImageSource | null;
  updatedAt: number;
}

export interface StorySharedScene {
  id: string;
  name: string;
  description: string;
  mode: "krea" | "qwen" | "direct";
  prompt: string;
  image: PipelineImageSource | null;
  updatedAt: number;
}

export interface StoryEpisodeItem {
  id: string;
  episodeNumber: number;
  title: string;
  synopsis: string;
  continuityNote: string;
  suggestedShots: number;
  pipelineId: string | null;
}

export interface VideoStoryData {
  background: string;
  premise: string;
  outline: string;
  episodeCountMode: "auto" | "fixed";
  targetEpisodeCount: number;
  aspectRatio: PipelineAspectRatio;
  stylePresetId: string;
  customStyleText: string;
  videoStylePresetId: string;
  videoCustomStyleText: string;
  parentFolder: string;
  storyFolder: string | null;
  characters: PipelineCharacter[];
  sharedLooks: StorySharedLook[];
  sharedScenes: StorySharedScene[];
  episodes: StoryEpisodeItem[];
  compiledVideos: StitchedVideoRecord[];
}

export interface VideoStoryRecord {
  id: string;
  workspaceRoot: string;
  title: string;
  data: VideoStoryData;
  createdAt: number;
  updatedAt: number;
}

export interface StoryAsset {
  id: string;
  storyId: string;
  filename: string;
  bytes: Uint8Array;
  createdAt: number;
}
