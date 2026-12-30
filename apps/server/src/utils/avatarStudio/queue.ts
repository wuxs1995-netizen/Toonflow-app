import { randomUUID } from "node:crypto";
import { readFile, writeAtomic } from "@toonflow/file";
import { join } from "node:path";
import type { ComfyClient } from "./comfy";
import { sizes } from "./config";
import type { StudioDb } from "./db";
import type { EventHub } from "./events";
import { ConflictError } from "./jobs";
import { extractVideoContactSheet } from "./mediaVision";
import { reviewGeneratedVideo, reviewStoryboardImage } from "./promptAi";
import { ensureReviewDir, imageMime, promoteVariant, resolveFolderDir, resourcePath, reviewImagePath, softDeleteFile } from "./resources";
import { textFolder } from "./textJobs";
import type {
  AiConfig,
  ApprovalPolicy,
  BatchAsset,
  BatchJob,
  BatchJobInput,
  BatchMode,
  BatchRecord,
  BatchReference,
  JobAiReviewAttempt,
  JobAiReviewResult,
  StoryboardAiReviewConfig,
} from "./types";
import { concatH3Videos, type ConcatBgmSpec, type ConcatClipSpec, type StitchedVideoRecord } from "./videoConcat";
import { normalizeParams, workflowSchemas } from "./workflows";
import { ensureDirectory, prepareFolder } from "./workspace";

export type QueueEngine = ReturnType<typeof createQueueEngine>;

export function createQueueEngine({
  db,
  events,
  getComfyClient,
  getAiRuntime,
  onActivityChange,
  onBatchChanged,
}: {
  db: StudioDb;
  events: EventHub;
  getComfyClient: () => ComfyClient;
  getAiRuntime?: () => { config: AiConfig; apiKey: string | null };
  onActivityChange?: (active: boolean) => void;
  onBatchChanged?: (batch: BatchRecord) => void;
}) {
  let activeBatchId: string | null = null;
  let activeJobId: string | null = null;
  let activeController: AbortController | null = null;
  let activePromise: Promise<void> | null = null;
  let shuttingDown = false;
  const previews = new Map<string, Buffer>();

  function notifyBatch(batchId: string) {
    if (!onBatchChanged) return;
    const latest = db.getBatch(batchId);
    if (latest) onBatchChanged(latest);
  }

  function emitQueue(extra?: Record<string, unknown>) {
    events?.emit("queue:updated", {
      batches: db.listBatches(60),
      activeBatchId,
      activeJobId,
      ...extra,
    });
  }

  function getPreview(batchId: string): Buffer | undefined {
    return previews.get(batchId);
  }

  function start() {
    db.recoverInterruptedBatches();
    void pump();
  }

  function defaultTitle(mode: BatchMode, count: number): string {
    if (mode === "h3") return `H3 图生视频 (${count} 条)`;
    if (mode === "storyboard") return `Qwen 分镜 (${count} 镜)`;
    const label = mode === "krea" ? "Krea2 文生图" : mode === "refine" ? "建档 Qwen 精修" : "Qwen 图生图";
    return `${label} (${count} 张)`;
  }

  function enqueueBatch({
    workspaceRoot,
    mode,
    title,
    approvalPolicy = "first",
    config = {},
    jobs,
    extraReferences = [],
    assets = [],
  }: {
    workspaceRoot: string;
    mode: BatchMode;
    title?: string;
    approvalPolicy?: ApprovalPolicy;
    config?: Record<string, unknown>;
    jobs: BatchJobInput[];
    extraReferences?: BatchReference[];
    assets?: BatchAsset[];
  }): BatchRecord {
    if (!Array.isArray(jobs) || !jobs.length) throw Object.assign(new Error("任务列表不能为空"), { status: 400 });
    if (!["first", "none", "every"].includes(approvalPolicy)) {
      throw Object.assign(new Error("无效的审核策略"), { status: 400 });
    }
    const nextConfig = extraReferences.length
      ? { ...config, extraReferences: extraReferences.map(ref => ref.filename) }
      : config;
    const id = randomUUID();
    const batch = db.createBatch(
      { id, workspaceRoot, mode, title: title || defaultTitle(mode, jobs.length), approvalPolicy, state: "queued", config: nextConfig },
      jobs,
      extraReferences,
      assets,
    );
    emitQueue();
    void pump();
    return batch;
  }

  async function pump() {
    if (activePromise || shuttingDown) return;
    const all = db.listBatches(50);
    const blocking = all.find(b => ["running", "pausing", "awaiting_review", "first_failed"].includes(b.state));
    if (blocking && blocking.state !== "running") return;

    const target = blocking?.state === "running" ? blocking : db.getNextQueuedBatch();
    if (!target) return;

    activeBatchId = target.id;
    onActivityChange?.(true);
    activePromise = runBatch(target.id).finally(() => {
      const finishedId = target.id;
      activePromise = null;
      activeBatchId = null;
      activeJobId = null;
      activeController = null;
      onActivityChange?.(false);
      emitQueue();
      notifyBatch(finishedId);
      if (!shuttingDown) void pump();
    });
  }

  async function maybeAutoConcatBatch(batchId: string) {
    const fresh = db.getBatch(batchId);
    if (!fresh || fresh.mode !== "h3" || fresh.config.autoConcat !== true || fresh.config.mergedStoryboardVideo) return;
    const savedJobs = fresh.items
      .filter(j => j.status === "saved" && Boolean(j.folder) && Boolean(j.outputFile))
      .sort((a, b) => a.seq - b.seq);
    if (savedJobs.length < 2) return;
    const folder = savedJobs[0]!.folder!;
    if (!savedJobs.every(j => j.folder === folder)) return;

    db.updateBatch(batchId, {
      config: { ...fresh.config, stitchStatus: "running", stitchError: null },
    });
    emitQueue();

    try {
      const rawTransitions = Array.isArray(fresh.config.transitions)
        ? (fresh.config.transitions as ("cut" | "flashWhite" | "fadeBlack" | "dissolve")[])
        : undefined;
      const rawTransitionDurations = Array.isArray(fresh.config.transitionDurations)
        ? (fresh.config.transitionDurations as number[])
        : undefined;
      const pipelineId = typeof fresh.config.pipelineId === "string" ? fresh.config.pipelineId : "";
      const linkedPipeline = pipelineId ? db.getPipeline(pipelineId) : null;
      let resolvedClips: ConcatClipSpec[] | undefined;
      let loudnorm = true;
      let bgm: ConcatBgmSpec | null = null;

      if (linkedPipeline) {
        loudnorm = linkedPipeline.data.loudnormEnabled !== false;
        if (linkedPipeline.data.bgm?.assetId) {
          const asset = db.getPipelineAsset(linkedPipeline.id, linkedPipeline.data.bgm.assetId);
          if (asset) {
            bgm = {
              bytes: asset.bytes,
              filename: asset.filename,
              volume: linkedPipeline.data.bgm.volume,
              ducking: linkedPipeline.data.bgm.ducking,
              fadeOutSec: linkedPipeline.data.bgm.fadeOutSec,
            };
          }
        }
        const links = Array.isArray(fresh.config.pipelineItems)
          ? (fresh.config.pipelineItems as { jobId?: string; kind?: string; itemId?: string }[])
          : [];
        const linkByJobId = new Map(links.filter(l => l?.jobId).map(l => [l.jobId!, l]));
        resolvedClips = savedJobs.map(job => {
          const link = linkByJobId.get(job.id);
          const item = link?.kind === "videoGroup"
            ? linkedPipeline.data.videoGroups?.find(g => g.id === link.itemId)
            : link?.kind === "video"
              ? linkedPipeline.data.shots.find(s => s.id === link.itemId)
              : undefined;
          return {
            folder: job.folder!,
            filename: job.outputFile,
            trimStartSec: item?.trimStartSec,
            trimEndSec: item?.trimEndSec,
            speed: item?.speed,
            muteAudio: item?.muteAudio,
          };
        });
      }

      const stitched = await concatH3Videos({
        workspaceRoot: fresh.workspaceRoot,
        folder,
        filenames: resolvedClips ? undefined : savedJobs.map(j => j.outputFile),
        clips: resolvedClips,
        transitions: rawTransitions,
        transitionDurations: rawTransitionDurations,
        loudnorm,
        bgm,
        batchId: fresh.id,
        db,
      });
      const latest = db.getBatch(batchId) ?? fresh;
      const prev = Array.isArray(latest.config.stitchedVideos)
        ? (latest.config.stitchedVideos as StitchedVideoRecord[])
        : [];
      db.updateBatch(batchId, {
        config: {
          ...latest.config,
          stitchStatus: "done",
          stitchError: null,
          stitchedVideos: [stitched, ...prev].slice(0, 20),
        },
      });
      events?.emit("resources:changed", { root: fresh.workspaceRoot, folder, mode: "h3" });
    } catch (error) {
      const latest = db.getBatch(batchId) ?? fresh;
      db.updateBatch(batchId, {
        config: {
          ...latest.config,
          stitchStatus: "failed",
          stitchError: error instanceof Error ? error.message : String(error),
        },
      });
    }
    emitQueue();
  }

  async function runBatch(batchId: string) {
    let batch = db.getBatch(batchId);
    if (!batch) return;
    let extraReferences: BatchReference[] | undefined;
    let batchAssets: Map<string, BatchAsset> | undefined;
    const uploadCache = new Map<string, string>();
    if (!batch.startedAt) db.updateBatch(batchId, { startedAt: Date.now() });
    db.updateBatch(batchId, { state: "running" });
    emitQueue();

    while (!shuttingDown) {
      batch = db.getBatch(batchId);
      if (!batch || !["running", "pausing"].includes(batch.state)) return;

      const pendingJobs = batch.items.filter(j => j.status === "pending");
      if (!pendingJobs.length) {
        const hasFailed = batch.items.some(j => j.status === "failed");
        if (!hasFailed) await maybeAutoConcatBatch(batchId);
        db.updateBatch(batchId, {
          state: hasFailed ? "completed_with_errors" : "completed",
          finishedAt: Date.now(),
        });
        previews.delete(batchId);
        return;
      }

      const job = pendingJobs[0]!;
      const isFirstGate = batch.approvalPolicy === "first" && job.seq === 0 && batch.items.length > 1;
      const isEveryGate = batch.approvalPolicy === "every" && pendingJobs.length > 1;
      const needPreview = isFirstGate || isEveryGate;

      activeJobId = job.id;
      activeController = new AbortController();
      const { signal } = activeController;
      const started = Date.now();
      db.updateJob(job.id, { status: "running", error: null, comfyPromptId: null });
      emitQueue();

      let saved = false;
      try {
        if (batch.config.extraReferences?.length) {
          extraReferences ??= db.getBatchReferences(batchId);
          if (extraReferences.length !== batch.config.extraReferences.length) {
            throw new Error("批次共用参考图缺失，请重新上传并创建批次");
          }
        }
        if (job.references?.some(ref => ref.kind === "upload") && !batchAssets) {
          batchAssets = new Map(db.getBatchAssets(batchId).map(asset => [asset.id, asset]));
        }
        await executeJob(batch, job, signal, needPreview, extraReferences, batchAssets, uploadCache);
        db.updateJob(job.id, {
          status: "saved",
          durationMs: Date.now() - started,
          finishedAt: Date.now(),
        });
        saved = true;
        events?.emit("resources:changed", { root: batch.workspaceRoot, folder: job.folder, mode: batch.mode });
        notifyBatch(batchId);
      } catch (error) {
        if (signal.aborted) return;
        const err = error as Error & { cause?: Error };
        const message = [err.message, err.cause?.message].filter(Boolean).join(" ");
        db.updateJob(job.id, {
          status: "failed",
          error: message,
          durationMs: Date.now() - started,
          finishedAt: Date.now(),
        });
        notifyBatch(batchId);
      }

      activeJobId = null;
      activeController = null;
      batch = db.getBatch(batchId);
      if (!batch || batch.state === "cancelled") return;

      const remaining = batch.items.filter(j => j.status === "pending").length;
      if (remaining === 0) {
        const hasFailed = batch.items.some(j => j.status === "failed");
        if (!hasFailed) await maybeAutoConcatBatch(batchId);
        db.updateBatch(batchId, {
          state: hasFailed ? "completed_with_errors" : "completed",
          finishedAt: Date.now(),
        });
        previews.delete(batchId);
        return;
      }

      if (isFirstGate) {
        const nextState = saved ? "awaiting_review" : "first_failed";
        db.updateBatch(batchId, { state: nextState });
        emitQueue({ reviewBatchId: nextState === "awaiting_review" ? batchId : undefined });
        return;
      }

      if (isEveryGate && saved) {
        db.updateBatch(batchId, { state: "awaiting_review" });
        emitQueue({ reviewBatchId: batchId });
        return;
      }

      if (batch.state === "pausing") {
        db.updateBatch(batchId, { state: "paused" });
        return;
      }
    }
  }

  async function executeJob(
    batch: BatchRecord,
    job: BatchJob,
    signal: AbortSignal,
    needPreview: boolean,
    extraReferences?: BatchReference[],
    batchAssets?: Map<string, BatchAsset>,
    uploadCache?: Map<string, string>,
  ) {
    const root = batch.workspaceRoot;
    let folder = job.folder;

    if (batch.mode === "krea") {
      folder = folder || textFolder;
      await ensureDirectory(join(root, folder));
    } else if (batch.mode === "refine" && job.sourceFile && !folder) {
      folder = await prepareFolder(root, job.sourceFile, signal);
      db.updateJob(job.id, { folder });
      job.folder = folder;
    }

    if (!folder) throw new Error("任务目标目录缺失");

    let refFile: string | undefined;
    let resolvedReferences: BatchReference[] | undefined;

    if (batch.mode === "storyboard" || job.references?.length) {
      await ensureDirectory(join(root, folder));
      if (!job.references?.length) throw new Error("分镜任务缺少参考图");
      resolvedReferences = [];
      for (const spec of job.references) {
        if (spec.kind === "workspace") {
          const refPath = await resourcePath(root, spec.folder, spec.filename);
          const bytes = await readFile(refPath, { signal });
          resolvedReferences.push({ filename: spec.filename, bytes });
        } else {
          const asset = batchAssets?.get(spec.assetId) ?? db.getBatchAsset(batch.id, spec.assetId);
          if (!asset) throw new Error(`上传参考图「${spec.filename}」缺失，请重新创建批次`);
          resolvedReferences.push({ filename: asset.filename, bytes: asset.bytes });
        }
      }
      refFile = job.referenceFile ?? resolvedReferences[0]?.filename;
    } else {
      refFile = batch.mode === "krea" ? undefined : (job.referenceFile || "1.png");
      if (refFile) {
        await resourcePath(root, folder, refFile);
      }
    }

    signal.throwIfAborted();
    const targetDir = join(root, folder);
    const rawAiReview = (batch.mode === "storyboard" || batch.mode === "h3")
      ? (batch.config.aiReview as StoryboardAiReviewConfig | undefined)
      : undefined;
    const snapshotAiConfig = batch.config.aiConfig;
    const hasAiRuntime = Boolean(snapshotAiConfig || getAiRuntime);
    const isVideoReview = batch.mode === "h3" && Boolean(rawAiReview?.enabled && hasAiRuntime);
    const isImageReview = batch.mode === "storyboard" && Boolean(rawAiReview?.enabled && hasAiRuntime);
    const aiReviewEnabled = isImageReview || isVideoReview;
    const maxRetries = aiReviewEnabled
      ? Math.min(isVideoReview ? 2 : 3, Math.max(1, Math.round(Number(rawAiReview?.maxRetries) || (isVideoReview ? 1 : 2))))
      : 0;
    const stylePreset = batch.config.stylePreset as { label?: string; prompt?: string } | undefined;

    const initialPrompt = job.prompt;
    let currentPrompt = job.prompt;
    let currentNegative = job.negative ?? "";
    let currentSeed: number | undefined = job.seed ?? undefined;
    let finalFilename = job.outputFile;
    let finalSeed: number | null = job.seed;
    let finalParams = job.params;
    const reviewHistory: JobAiReviewAttempt[] = [];
    let finalAiReview: JobAiReviewResult | null = null;
    const reviewDir = aiReviewEnabled ? await ensureReviewDir(root) : null;

    let videoReviewRefs: { filename: string; mimeType: string; bytes: Uint8Array }[] | null = null;
    if (isVideoReview) {
      if (resolvedReferences?.length) {
        videoReviewRefs = resolvedReferences.slice(0, 4).map(ref => ({
          filename: ref.filename,
          mimeType: imageMime(ref.filename) || "image/png",
          bytes: ref.bytes,
        }));
      } else if (refFile) {
        try {
          const refPath = await resourcePath(root, folder, refFile);
          const bytes = await readFile(refPath, { signal });
          videoReviewRefs = [{
            filename: refFile,
            mimeType: imageMime(refFile) || "image/png",
            bytes,
          }];
        } catch {
          videoReviewRefs = [];
        }
      }
    }

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      signal.throwIfAborted();
      const settings = {
        mode: batch.mode === "storyboard" ? "qwen" : batch.mode,
        prompt: currentPrompt,
        negative: currentNegative,
        width: job.width,
        height: job.height,
        seed: currentSeed,
        reference: resolvedReferences ? undefined : refFile,
        extraReferences: resolvedReferences ? undefined : extraReferences,
        resolvedReferences,
        params: job.params ?? {},
      };

      let capturedSeed: number | null = currentSeed ?? null;
      let capturedParams = job.params;
      const candidateSeedName = isImageReview
        ? `${job.id}_a${attempt}_${randomUUID().slice(0, 6)}.png`
        : isVideoReview
          ? `${job.id}_v${attempt}_${randomUUID().slice(0, 6)}.jpg`
          : undefined;
      const isRetryAttempt = isImageReview && attempt > 1;
      const outputDir = isRetryAttempt ? reviewDir! : targetDir;
      const outputTargetName = isRetryAttempt ? candidateSeedName! : job.outputFile;

      const result = await getComfyClient().generate(outputDir, settings, outputTargetName, {
        signal,
        detailed: true,
        uploadCache,
        onPreview: needPreview && batch.mode !== "h3" ? png => { previews.set(batch.id, png); } : undefined,
        onSubmitted: (promptId, meta) => {
          if (meta?.seed !== undefined) capturedSeed = meta.seed;
          if (meta?.params) capturedParams = meta.params;
          db.updateJob(job.id, {
            comfyPromptId: promptId,
            seed: capturedSeed ?? null,
            params: capturedParams,
          });
          emitQueue();
        },
        onPhase: phase => {
          db.updateJob(job.id, { status: phase });
          emitQueue();
        },
      });

      signal.throwIfAborted();
      const savedFilename = typeof result === "string" ? result : result.filename;
      finalSeed = typeof result === "object" && result?.seed !== undefined ? result.seed : capturedSeed;
      finalParams = typeof result === "object" && result?.params ? result.params : capturedParams;

      let generatedBytes: Buffer | null = null;
      let candidateFile: string | undefined;

      if (isVideoReview) {
        // 视频质检每次尝试都保留独立 MP4 并登记，便于用户在历史拍次中任意回选。
        finalFilename = savedFilename;
        db.recordGeneration({
          workspaceRoot: root,
          folder,
          filename: savedFilename,
          mode: batch.mode,
          prompt: currentPrompt,
          negative: "",
          width: job.width,
          height: job.height,
          seed: finalSeed ?? null,
          referenceFile: refFile ?? null,
          params: finalParams,
          batchId: batch.id,
          batchJobId: job.id,
        });
      } else if (isRetryAttempt) {
        candidateFile = savedFilename;
        generatedBytes = Buffer.from(await readFile(join(reviewDir!, candidateFile), { signal }));
        await writeAtomic(join(targetDir, finalFilename), generatedBytes);
      } else {
        // 仅在新图完整落盘后才将旧图移入回收站并接管原文件名，避免参考图即自身或失败时丢失原图。
        finalFilename = savedFilename;
        const replaceJobIds = Array.isArray(batch.config.replaceJobIds) ? batch.config.replaceJobIds : null;
        const shouldReplaceOriginal = batch.config.replaceOriginal === true
          && batch.mode !== "h3"
          && (!replaceJobIds || replaceJobIds.includes(job.id));
        if (shouldReplaceOriginal) {
          if (savedFilename.toLowerCase() !== job.outputFile.toLowerCase()) {
            await promoteVariant(root, folder, savedFilename, job.outputFile);
            finalFilename = job.outputFile;
          }
          const sourceToTrash = typeof batch.config.replaceSourceFilename === "string"
            ? batch.config.replaceSourceFilename.trim()
            : "";
          if (sourceToTrash && sourceToTrash.toLowerCase() !== finalFilename.toLowerCase()) {
            try {
              await softDeleteFile(root, folder, sourceToTrash);
              db.deleteGeneration(root, folder, sourceToTrash);
            } catch {
              // 原文件可能已被移动或删除
            }
          }
        }
        if (isImageReview && reviewDir && candidateSeedName) {
          generatedBytes = Buffer.from(await readFile(join(targetDir, finalFilename), { signal }));
          await writeAtomic(join(reviewDir, candidateSeedName), generatedBytes);
          candidateFile = candidateSeedName;
        }
      }

      if (!aiReviewEnabled) break;

      const reviewingState: JobAiReviewResult = {
        status: "reviewing",
        attempts: attempt,
        retries: attempt - 1,
        maxRetries,
        passed: false,
        reason: reviewHistory.at(-1)?.reason ?? "",
        summary: reviewHistory.at(-1)?.summary,
        ...(attempt > 1 ? { originalPrompt: initialPrompt } : {}),
        selectedAttempt: attempt,
        history: [...reviewHistory],
      };
      db.updateJob(job.id, {
        status: "reviewing",
        comfyPromptId: null,
        seed: finalSeed ?? null,
        params: finalParams,
        aiReview: reviewingState,
      });
      emitQueue();

      let review;
      try {
        const fallbackRuntime = getAiRuntime?.();
        const reviewConfig = snapshotAiConfig ?? fallbackRuntime!.config;
        const reviewApiKey = reviewConfig.source === "host"
          ? null
          : (fallbackRuntime?.apiKey ?? null);
        if (isVideoReview) {
          const sheet = await extractVideoContactSheet(join(targetDir, finalFilename), signal);
          if (reviewDir && candidateSeedName) {
            await writeAtomic(join(reviewDir, candidateSeedName), sheet.bytes);
            candidateFile = candidateSeedName;
          }
          review = await reviewGeneratedVideo(
            {
              prompt: currentPrompt,
              durationSec: typeof finalParams.seconds === "number" ? finalParams.seconds : undefined,
              styleLabel: stylePreset?.label,
              stylePrompt: stylePreset?.prompt,
              contactSheet: sheet,
              references: videoReviewRefs ?? [],
              previousAttempts: reviewHistory.map(item => ({
                attempt: item.attempt,
                reason: item.reason,
                summary: item.summary,
              })),
              attempt,
              maxRetries,
            },
            {
              config: reviewConfig,
              apiKey: reviewApiKey,
              signal,
            },
          );
        } else {
          const bytesToReview = generatedBytes ?? Buffer.from(await readFile(join(targetDir, finalFilename), { signal }));
          const reviewRefs = (resolvedReferences ?? []).map(ref => ({
            filename: ref.filename,
            mimeType: imageMime(ref.filename) || "image/png",
            bytes: ref.bytes,
          }));
          review = await reviewStoryboardImage(
            {
              prompt: currentPrompt,
              negative: currentNegative,
              styleLabel: stylePreset?.label,
              stylePrompt: stylePreset?.prompt,
              generatedImage: {
                mimeType: imageMime(finalFilename) || "image/png",
                bytes: bytesToReview,
              },
              references: reviewRefs,
              previousAttempts: reviewHistory.map(item => ({
                attempt: item.attempt,
                reason: item.reason,
                summary: item.summary,
              })),
              attempt,
              maxRetries,
            },
            {
              config: reviewConfig,
              apiKey: reviewApiKey,
              signal,
            },
          );
        }
      } catch (error) {
        if (signal.aborted) throw error;
        const err = error as Error & { cause?: Error };
        const errMsg = [err.message, err.cause?.message].filter(Boolean).join(" ") || "AI 质检失败";
        reviewHistory.push({
          attempt,
          passed: false,
          reason: "",
          error: errMsg,
          prompt: currentPrompt,
          negative: currentNegative,
          seed: finalSeed ?? null,
          ...(candidateFile ? { imageFile: candidateFile } : {}),
          ...(isVideoReview ? { videoFile: finalFilename, videoFolder: folder } : {}),
          createdAt: Date.now(),
        });
        finalAiReview = {
          status: "error",
          attempts: attempt,
          retries: attempt - 1,
          maxRetries,
          passed: false,
          reason: reviewHistory.at(-2)?.reason ?? "",
          error: errMsg,
          ...(attempt > 1 ? { originalPrompt: initialPrompt } : {}),
          selectedAttempt: attempt,
          history: [...reviewHistory],
        };
        break;
      }

      signal.throwIfAborted();
      reviewHistory.push({
        attempt,
        passed: review.passed,
        reason: review.reason,
        ...(review.summary ? { summary: review.summary } : {}),
        prompt: currentPrompt,
        negative: currentNegative,
        ...(!review.passed && review.prompt ? { adjustedPrompt: review.prompt } : {}),
        ...(!review.passed && review.negative !== undefined ? { adjustedNegative: review.negative } : {}),
        seed: finalSeed ?? null,
        ...(candidateFile ? { imageFile: candidateFile } : {}),
        ...(isVideoReview ? { videoFile: finalFilename, videoFolder: folder } : {}),
        createdAt: Date.now(),
      });

      if (review.passed) {
        finalAiReview = {
          status: "passed",
          attempts: attempt,
          retries: attempt - 1,
          maxRetries,
          passed: true,
          reason: review.reason,
          summary: reviewHistory.length > 1 ? reviewHistory[reviewHistory.length - 2]?.summary : undefined,
          ...(attempt > 1 ? { originalPrompt: initialPrompt } : {}),
          selectedAttempt: attempt,
          history: [...reviewHistory],
        };
        break;
      }

      if (attempt <= maxRetries) {
        const nextPrompt = review.prompt?.trim() || currentPrompt;
        const nextNegative = review.negative !== undefined ? review.negative.trim() : currentNegative;
        currentPrompt = nextPrompt;
        currentNegative = nextNegative;
        currentSeed = undefined;

        const retryingState: JobAiReviewResult = {
          status: "retrying",
          attempts: attempt,
          retries: attempt,
          maxRetries,
          passed: false,
          reason: review.reason,
          summary: review.summary,
          originalPrompt: initialPrompt,
          selectedAttempt: attempt,
          history: [...reviewHistory],
        };
        db.updateJob(job.id, {
          status: "running",
          prompt: currentPrompt,
          negative: currentNegative,
          seed: null,
          aiReview: retryingState,
        });
        job.prompt = currentPrompt;
        job.negative = currentNegative;
        emitQueue();
        continue;
      }

      finalAiReview = {
        status: "exhausted",
        attempts: attempt,
        retries: attempt - 1,
        maxRetries,
        passed: false,
        reason: review.reason,
        summary: review.summary,
        ...(attempt > 1 ? { originalPrompt: initialPrompt } : {}),
        selectedAttempt: attempt,
        history: [...reviewHistory],
      };
      break;
    }

    db.updateJob(job.id, {
      folder,
      outputFile: finalFilename,
      prompt: currentPrompt,
      negative: currentNegative,
      seed: finalSeed ?? null,
      params: finalParams,
      ...(aiReviewEnabled ? { aiReview: finalAiReview } : {}),
    });
    job.folder = folder;
    job.outputFile = finalFilename;
    job.prompt = currentPrompt;
    job.negative = currentNegative;

    db.recordGeneration({
      workspaceRoot: root,
      folder,
      filename: finalFilename,
      mode: batch.mode,
      prompt: currentPrompt,
      negative: currentNegative,
      width: job.width,
      height: job.height,
      seed: finalSeed ?? null,
      referenceFile: refFile ?? null,
      params: finalParams,
      batchId: batch.id,
      batchJobId: job.id,
    });

    if (batch.mode === "refine" && job.sourceFile) {
      db.markGenerationPromoted(root, textFolder, job.sourceFile, folder);
    }
  }

  async function control(batchId: string, action: string, payload: Record<string, any> = {}): Promise<BatchRecord | null> {
    const batch = db.getBatch(batchId);
    if (!batch) throw new ConflictError("未找到该批次");

    if (action === "pause") {
      if (batch.state === "running") {
        db.updateBatch(batchId, { state: "pausing" });
      } else if (batch.state === "queued") {
        db.updateBatch(batchId, { state: "paused" });
      } else {
        throw new ConflictError("当前状态不支持暂停");
      }
      emitQueue();
      return db.getBatch(batchId);
    }

    if (action === "resume" || action === "start-now") {
      if (!["paused", "queued"].includes(batch.state)) {
        throw new ConflictError("仅可恢复已暂停或排队中的批次");
      }
      if (action === "start-now") {
        const minOrder = Math.min(0, ...db.listBatches(50).map(b => b.sortOrder));
        db.updateBatch(batchId, { sortOrder: minOrder - 1 });
      }
      db.updateBatch(batchId, { state: "queued" });
      emitQueue();
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "approve") {
      if (batch.state !== "awaiting_review") throw new ConflictError("该批次未处于待审核状态");
      previews.delete(batchId);
      db.updateBatch(batchId, { state: "running" });
      emitQueue();
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "reroll-first") {
      if (!["awaiting_review", "first_failed"].includes(batch.state)) {
        throw new ConflictError("仅在待审核或首项失败时可重跑当前结果");
      }
      const reviewJob = batch.items.find(job => job.id === batch.reviewJobId) ?? batch.items[0];
      if (!reviewJob) throw new ConflictError("批次任务为空");

      if (payload.discardPrevious && reviewJob.status === "saved" && reviewJob.folder && reviewJob.outputFile) {
        try {
          await softDeleteFile(batch.workspaceRoot, reviewJob.folder, reviewJob.outputFile, { video: batch.mode === "h3" });
          db.deleteGeneration(batch.workspaceRoot, reviewJob.folder, reviewJob.outputFile);
        } catch {
          // 用户可能已经自行移动或删除文件
        }
      }

      const patch = payload.patch || {};
      const nextPrompt = typeof patch.prompt === "string" && patch.prompt.trim() ? patch.prompt : reviewJob.prompt;
      const nextNegative = typeof patch.negative === "string" ? patch.negative : reviewJob.negative;
      const nextParams = patch.params ? normalizeParams(batch.mode, patch.params) : reviewJob.params;
      const nextSeed = patch.seed !== undefined && patch.seed !== null && patch.seed !== ""
        ? Number(patch.seed)
        : null;

      db.updateJob(reviewJob.id, {
        status: "pending",
        error: null,
        comfyPromptId: null,
        aiReview: null,
        prompt: nextPrompt,
        negative: nextNegative,
        seed: Number.isSafeInteger(nextSeed) && nextSeed! >= 0 ? nextSeed : null,
        params: nextParams,
      });

      if (payload.applyToBatch) {
        const keepPerJobPrompt = batch.mode === "krea"
          || batch.mode === "storyboard"
          || Boolean(batch.config.perJobPrompts);
        for (const job of batch.items) {
          if (job.status !== "pending") continue;
          db.updateJob(job.id, {
            prompt: keepPerJobPrompt ? job.prompt : nextPrompt,
            negative: nextNegative,
            params: nextParams,
          });
        }
      }

      previews.delete(batchId);
      db.updateBatch(batchId, { state: "running" });
      emitQueue();
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "cancel") {
      const isActive = activeBatchId === batchId;
      if (isActive && activeController) {
        activeController.abort();
        const runningJob = batch.items.find(j => j.id === activeJobId);
        if (runningJob?.comfyPromptId) {
          await getComfyClient().cancelPrompt(runningJob.comfyPromptId);
        }
        await activePromise;
      }
      const fresh = db.getBatch(batchId);
      if (fresh) {
        for (const job of fresh.items) {
          if (!["saved", "failed", "skipped"].includes(job.status)) {
            db.updateJob(job.id, { status: "cancelled" });
          }
        }
        db.updateBatch(batchId, { state: "cancelled", finishedAt: Date.now() });
      }
      previews.delete(batchId);
      emitQueue();
      notifyBatch(batchId);
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "regenerate-job") {
      const requestedIds = Array.isArray(payload.jobIds) && payload.jobIds.length
        ? [...new Set(payload.jobIds.filter((id: unknown): id is string => typeof id === "string" && Boolean(id.trim())))]
        : typeof payload.jobId === "string" && payload.jobId.trim()
          ? [payload.jobId.trim()]
          : [];
      if (!requestedIds.length) throw Object.assign(new Error("请选择至少一个要重新生成的任务"), { status: 400 });

      const targetJobs = requestedIds
        .map(id => batch.items.find(j => j.id === id))
        .filter((job): job is BatchJob => Boolean(job))
        .sort((a, b) => a.seq - b.seq);
      if (targetJobs.length !== requestedIds.length) throw new ConflictError("未找到目标任务");

      for (const job of targetJobs) {
        if (activeJobId === job.id || ["running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(job.status)) {
          throw new ConflictError(`任务「${job.name}」正在执行中，请等待完成或先取消`);
        }
      }

      const patch = (payload.patch && typeof payload.patch === "object" ? payload.patch : {}) as Record<string, unknown>;
      const isSingle = targetJobs.length === 1;
      const singlePrompt = isSingle && typeof patch.prompt === "string" ? patch.prompt.trim() : null;
      if (isSingle && typeof patch.prompt === "string" && !singlePrompt) {
        throw Object.assign(new Error("请输入有效的提示词"), { status: 400 });
      }
      const hasNegativePatch = Object.hasOwn(patch, "negative") && typeof patch.negative === "string";
      const hasParamsPatch = Boolean(patch.params);

      let nextWidth: number | undefined;
      let nextHeight: number | undefined;
      if (patch.width !== undefined || patch.height !== undefined) {
        const w = Number(patch.width);
        const h = Number(patch.height);
        const allowedSizes = batch.mode === "h3" ? workflowSchemas.h3.sizes! : sizes;
        if (!allowedSizes.some(([aw, ah]) => aw === w && ah === h)) {
          throw Object.assign(new Error("请选择有效的输出尺寸"), { status: 400 });
        }
        nextWidth = w;
        nextHeight = h;
      }

      const keepSeeds = Boolean(payload.keepSeeds);
      let baseSeed: number | null = null;
      if (!keepSeeds && Object.hasOwn(patch, "seed")) {
        if (patch.seed !== null && patch.seed !== "" && patch.seed !== undefined) {
          const n = Number(patch.seed);
          if (!Number.isSafeInteger(n) || n < 0) {
            throw Object.assign(new Error("seed 必须是 0 至 9007199254740991 的整数"), { status: 400 });
          }
          baseSeed = n;
        }
      }

      const discardPrevious = payload.discardPrevious !== false;
      const normalizedParams = hasParamsPatch ? normalizeParams(batch.mode, patch.params) : null;
      const changedFolders = new Set<string>();

      for (let idx = 0; idx < targetJobs.length; idx++) {
        const job = targetJobs[idx]!;
        if (discardPrevious && job.status === "saved" && job.folder && job.outputFile) {
          try {
            await softDeleteFile(batch.workspaceRoot, job.folder, job.outputFile, { video: batch.mode === "h3" });
            db.deleteGeneration(batch.workspaceRoot, job.folder, job.outputFile);
            changedFolders.add(job.folder);
          } catch {
            // 用户可能已经自行移动或删除文件
          }
        }

        const jobSeed = keepSeeds
          ? job.seed
          : baseSeed !== null
            ? baseSeed + idx
            : null;
        if (jobSeed !== null && !Number.isSafeInteger(jobSeed)) {
          throw Object.assign(new Error("seed 超出有效整数范围"), { status: 400 });
        }

        db.updateJob(job.id, {
          status: "pending",
          error: null,
          comfyPromptId: null,
          aiReview: null,
          durationMs: null,
          finishedAt: null,
          prompt: singlePrompt ?? job.prompt,
          negative: hasNegativePatch ? (patch.negative as string) : job.negative,
          ...(nextWidth !== undefined && nextHeight !== undefined ? { width: nextWidth, height: nextHeight } : {}),
          seed: jobSeed,
          params: normalizedParams ?? job.params,
        });
      }

      for (const folder of changedFolders) {
        events?.emit("resources:changed", { root: batch.workspaceRoot, folder, mode: batch.mode });
      }

      if (nextWidth !== undefined && nextHeight !== undefined && targetJobs.length === batch.items.length) {
        db.updateBatch(batchId, {
          config: { ...batch.config, width: nextWidth, height: nextHeight },
        });
      }

      const targetIdSet = new Set(targetJobs.map(j => j.id));
      const reviewTargetId = batch.reviewJobId ?? batch.items[0]?.id;
      const isReviewTarget = batch.state === "awaiting_review" && Boolean(reviewTargetId && targetIdSet.has(reviewTargetId));
      if (isReviewTarget) {
        previews.delete(batchId);
        db.updateBatch(batchId, { state: "running", finishedAt: null });
      } else if (["completed", "completed_with_errors", "cancelled", "first_failed"].includes(batch.state)) {
        db.updateBatch(batchId, { state: "queued", finishedAt: null });
      }
      emitQueue();
      notifyBatch(batchId);
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "select-review-attempt") {
      const jobId = typeof payload.jobId === "string" ? payload.jobId.trim() : "";
      const attemptNum = Number(payload.attempt);
      if (!jobId || !Number.isInteger(attemptNum) || attemptNum < 1) {
        throw Object.assign(new Error("请选择有效的任务与质检轮次"), { status: 400 });
      }
      const job = batch.items.find(j => j.id === jobId);
      if (!job) throw new ConflictError("未找到目标任务");
      if (activeJobId === job.id || ["running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(job.status)) {
        throw new ConflictError("该任务正在执行中，请等待质检完成后再挑选过程图");
      }
      if (job.status !== "saved" || !job.folder || !job.outputFile) {
        throw new ConflictError("仅可为已完成的任务切换质检过程图");
      }
      if (!imageMime(job.outputFile)) {
        throw Object.assign(new Error("目标输出文件名无效"), { status: 400 });
      }
      const aiReview = job.aiReview;
      const picked = aiReview?.history?.find(item => item.attempt === attemptNum);
      if (!aiReview || !picked?.imageFile) {
        throw new ConflictError("未找到该轮对应的质检过程图像");
      }

      const candidatePath = await reviewImagePath(batch.workspaceRoot, picked.imageFile);
      const targetDir = await resolveFolderDir(batch.workspaceRoot, job.folder);
      const bytes = Buffer.from(await readFile(candidatePath));
      await writeAtomic(join(targetDir, job.outputFile), bytes);

      const reviewTargetId = batch.reviewJobId ?? batch.items[0]?.id;
      if (batch.state === "awaiting_review" && batch.mode !== "h3" && reviewTargetId === job.id) {
        previews.set(batchId, bytes);
      }

      const now = Date.now();
      const nextPrompt = typeof picked.prompt === "string" && picked.prompt.trim() ? picked.prompt : job.prompt;
      const nextNegative = typeof picked.negative === "string" ? picked.negative : job.negative;
      const nextSeed = picked.seed !== undefined ? picked.seed : job.seed;
      const nextAiReview: JobAiReviewResult = {
        ...aiReview,
        selectedAttempt: picked.attempt,
        manualPicked: true,
      };

      db.updateJob(job.id, {
        prompt: nextPrompt,
        negative: nextNegative,
        seed: nextSeed,
        aiReview: nextAiReview,
        finishedAt: now,
      });
      db.recordGeneration({
        workspaceRoot: batch.workspaceRoot,
        folder: job.folder,
        filename: job.outputFile,
        mode: batch.mode,
        prompt: nextPrompt,
        negative: nextNegative,
        width: job.width,
        height: job.height,
        seed: nextSeed,
        referenceFile: job.referenceFile,
        params: job.params,
        batchId: batch.id,
        batchJobId: job.id,
        createdAt: now,
      });

      events?.emit("resources:changed", { root: batch.workspaceRoot, folder: job.folder, mode: batch.mode });
      emitQueue();
      notifyBatch(batchId);
      return db.getBatch(batchId);
    }

    if (action === "retry-job") {
      const job = batch.items.find(j => j.id === payload.jobId);
      if (!job || !["failed", "cancelled"].includes(job.status)) {
        throw new ConflictError("仅可重试失败或已取消的任务");
      }
      db.updateJob(job.id, { status: "pending", error: null, comfyPromptId: null, aiReview: null });
      if (["completed", "completed_with_errors", "cancelled", "first_failed"].includes(batch.state)) {
        db.updateBatch(batchId, { state: "queued", finishedAt: null });
      }
      emitQueue();
      notifyBatch(batchId);
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "retry-failed") {
      const failed = batch.items.filter(j => j.status === "failed");
      if (!failed.length) throw new ConflictError("该批次没有失败的任务");
      for (const job of failed) {
        db.updateJob(job.id, { status: "pending", error: null, comfyPromptId: null, aiReview: null });
      }
      if (["completed", "completed_with_errors", "cancelled", "first_failed"].includes(batch.state)) {
        db.updateBatch(batchId, { state: "queued", finishedAt: null });
      }
      emitQueue();
      notifyBatch(batchId);
      void pump();
      return db.getBatch(batchId);
    }

    if (action === "remove-job") {
      const job = batch.items.find(j => j.id === payload.jobId && j.status === "pending");
      if (!job) throw new ConflictError("仅可移除等待中的任务");
      db.deleteJob(job.id);
      const updated = db.getBatch(batchId)!;
      const remaining = updated.items.filter(j => ["pending", "running", "uploading", "queued_comfy", "downloading", "reviewing"].includes(j.status));
      if (!remaining.length) {
        const hasFailed = updated.items.some(j => j.status === "failed");
        db.updateBatch(batchId, {
          state: hasFailed ? "completed_with_errors" : "completed",
          finishedAt: Date.now(),
        });
        previews.delete(batchId);
      }
      emitQueue();
      return db.getBatch(batchId);
    }

    if (action === "clone") {
      const oldAssets = db.getBatchAssets(batchId);
      const assetIdMap = new Map<string, string>();
      const clonedAssets: BatchAsset[] = oldAssets.map(asset => {
        const nextId = randomUUID();
        assetIdMap.set(asset.id, nextId);
        return { id: nextId, filename: asset.filename, bytes: asset.bytes };
      });
      const newJobs: BatchJobInput[] = batch.items.map(job => ({
        name: job.name,
        folder: batch.mode === "refine" ? null : job.folder,
        referenceFile: job.referenceFile,
        references: job.references?.map(ref =>
          ref.kind === "upload" ? { ...ref, assetId: assetIdMap.get(ref.assetId) ?? ref.assetId } : ref,
        ),
        sourceFile: job.sourceFile,
        outputFile: job.outputFile,
        width: job.width,
        height: job.height,
        prompt: job.prompt,
        negative: job.negative,
        seed: payload.keepSeeds ? job.seed : null,
        params: job.params,
      }));
      return enqueueBatch({
        workspaceRoot: batch.workspaceRoot,
        mode: batch.mode,
        title: `${batch.title} (重跑)`,
        approvalPolicy: batch.approvalPolicy,
        config: batch.config,
        extraReferences: db.getBatchReferences(batchId),
        assets: clonedAssets,
        jobs: newJobs,
      });
    }

    if (action === "delete") {
      if (["running", "pausing"].includes(batch.state)) {
        throw new ConflictError("请先取消或暂停正在运行的批次");
      }
      previews.delete(batchId);
      db.deleteBatch(batchId);
      emitQueue();
      return null;
    }

    throw Object.assign(new Error(`未知的控制指令: ${action}`), { status: 400 });
  }

  function reorder(batchIds: string[]) {
    if (!Array.isArray(batchIds)) throw Object.assign(new Error("无效的排序参数"), { status: 400 });
    db.reorderBatches(batchIds);
    emitQueue();
    return db.listBatches(60);
  }

  async function shutdown() {
    shuttingDown = true;
    if (activeController) {
      activeController.abort();
    }
    if (activePromise) {
      await activePromise.catch(() => {});
    }
    db.recoverInterruptedBatches();
  }

  return {
    start,
    enqueueBatch,
    control,
    reorder,
    getPreview,
    isRunning: () => activePromise !== null,
    listBatches: () => db.listBatches(60),
    getBatch: (id: string) => db.getBatch(id),
    shutdown,
  };
}
