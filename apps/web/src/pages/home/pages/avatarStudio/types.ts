export type WorkflowKind = "qwen" | "krea" | "h3";
export type BatchMode = WorkflowKind | "refine" | "storyboard";
export type SystemRecipeScope = "ai_system" | "storyboard_system" | "h3_single_system" | "h3_multi_system";
export type RecipeScope = WorkflowKind | SystemRecipeScope;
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

export interface StoryboardAiReviewConfig {
  enabled: boolean;
  maxRetries: number;
}

export interface JobAiReviewAttempt {
  attempt: number;
  passed: boolean;
  reason: string;
  summary?: string;
  error?: string;
  prompt?: string;
  negative?: string;
  adjustedPrompt?: string;
  adjustedNegative?: string;
  seed?: number | null;
  imageFile?: string;
  videoFile?: string;
  videoFolder?: string;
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
  selectedAttempt?: number;
  manualPicked?: boolean;
  history: JobAiReviewAttempt[];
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
  params: Record<string, boolean | number>;
  status: "pending" | "running" | "uploading" | "queued_comfy" | "downloading" | "reviewing" | "saved" | "failed" | "skipped" | "cancelled";
  comfyPromptId: string | null;
  error: string | null;
  aiReview?: JobAiReviewResult | null;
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
  postProcessTag?: string;
  sourceFilename?: string;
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
    aiReview?: StoryboardAiReviewConfig;
    aiConfig?: AiConfig;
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

export interface StudioAiModelRef {
  source: "host";
  providerId: string;
  modelId: string;
  label?: string;
}

export interface StudioAiBinding {
  text?: StudioAiModelRef | null;
  vision?: StudioAiModelRef | null;
}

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

export interface BootstrapData {
  version: string;
  dataDir: string;
  server: string;
  comfyStatus: ComfyStatus;
  workflowBindings?: Record<WorkflowKind, StudioWorkflowBindingInfo | null>;
  comfyServerPresets?: string[];
  defaults: { prompt: string; negative: string };
  defaultSystemPrompt: string;
  defaultStoryboardSystemPrompt: string;
  defaultPipelinePlanSystemPrompt: string;
  defaultStoryExpandSystemPrompt: string;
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
  portraitPrompt?: string;
  batchId?: string | null;
  jobId?: string | null;
  seed?: number | null;
  imageVersion?: number | null;
  status?: "idle" | "queued" | "running" | "ready" | "failed";
  error?: string | null;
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

export type ShotTransitionType = "cut" | "flashWhite" | "fadeBlack" | "dissolve";
export type ShotFirstFrameMode = "inherit" | "lock" | "free";
export type PipelineVideoMode = "perShot" | "grouped" | "merged";

export interface PipelineVoiceAnchor {
  speakerId: string;
  character: string;
  voiceStyle: string;
}

export interface PipelineSceneSoundscape {
  scene: string;
  soundscape: string;
}

export interface PipelineVideoDirecting {
  pacingSummary: string;
  musicPolicy: string;
  voiceAnchors: PipelineVoiceAnchor[];
  sceneSoundscapes: PipelineSceneSoundscape[];
  updatedAt: number;
}

export interface PipelineVideoTake {
  folder: string;
  filename: string;
  batchId?: string | null;
  jobId?: string | null;
  createdAt: number;
  durationMs?: number | null;
  seed?: number | null;
}

export interface PipelineBgmConfig {
  assetId: string;
  filename: string;
  volume?: number;
  ducking?: boolean;
  fadeOutSec?: number;
}

export interface PipelineVideoGroup {
  id: string;
  name: string;
  shotIds: string[];
  durationSec: number;
  transitionOut?: ShotTransitionType;
  transitionDurationSec?: number;
  firstFrameMode?: ShotFirstFrameMode;
  trimStartSec?: number;
  trimEndSec?: number;
  speed?: number;
  muteAudio?: boolean;
  h3Prompt: string;
  h3PromptDurationMs?: number | null;
  videoBatchId?: string | null;
  videoJobId?: string | null;
  videoOutputFolder?: string | null;
  videoOutputFile?: string | null;
  videoUpdatedAt?: number | null;
  videoTakes?: PipelineVideoTake[];
}

export interface PipelineShot {
  id: string;
  name: string;
  prompt: string;
  videoMotion: string;
  durationSec: number;
  entryCue?: string;
  exitCue?: string;
  transitionOut?: ShotTransitionType;
  transitionDurationSec?: number;
  firstFrameMode?: ShotFirstFrameMode;
  trimStartSec?: number;
  trimEndSec?: number;
  speed?: number;
  muteAudio?: boolean;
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
  videoOutputFolder?: string | null;
  videoOutputFile: string | null;
  videoUpdatedAt?: number | null;
  videoTakes?: PipelineVideoTake[];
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
  aiBinding?: StudioAiBinding | null;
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
  qwenParams: Record<string, boolean | number>;
  kreaParams: Record<string, boolean | number>;
  videoMode: PipelineVideoMode;
  h3Size: string;
  h3SeedText: string;
  h3ApprovalPolicy: ApprovalPolicy;
  h3Params: Record<string, boolean | number>;
  autoConcat: boolean;
  loudnormEnabled?: boolean;
  bgm?: PipelineBgmConfig | null;
  visualDirectingEnabled?: boolean;
  videoAiReviewEnabled?: boolean;
  videoAiReviewMaxRetries?: number;
  mergedH3Prompt: string;
  mergedH3PromptDurationMs: number | null;
  videoDirecting?: PipelineVideoDirecting | null;
  videoGroups?: PipelineVideoGroup[];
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

export interface PipelinePlanResult {
  title: string;
  looks: {
    key: string;
    characterIndex: number;
    name: string;
    outfitDescription: string;
    useBaseDirectly: boolean;
    prompt: string;
    reuseExistingId?: string | null;
  }[];
  scenes: {
    key: string;
    name: string;
    description: string;
    prompt: string;
    reuseExistingId?: string | null;
  }[];
  shots: {
    name: string;
    lookKeys: string[];
    sceneKey: string | null;
    prompt: string;
    videoMotion: string;
    durationSec: number;
    entryCue?: string;
    exitCue?: string;
    transitionOut?: ShotTransitionType;
  }[];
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
  aiBinding?: StudioAiBinding | null;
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
  aiBinding?: StudioAiBinding | null;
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

export interface ExpandedStoryEpisodeDraft {
  episodeNumber: number;
  title: string;
  synopsis: string;
  continuityNote: string;
  suggestedShots: number;
}

export interface ExpandedStoryCharacterDraft {
  existingIndex?: number | null;
  name: string;
  description: string;
  portraitPrompt: string;
}

export interface ExpandedStoryPlanResult {
  title: string;
  outline: string;
  characters: ExpandedStoryCharacterDraft[];
  episodes: ExpandedStoryEpisodeDraft[];
}
