import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

const referenceInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("workspace"),
    folder: z.string().min(1),
    filename: z.string().min(1).max(255),
  }),
  z.object({
    kind: z.literal("upload"),
    uploadKey: z.string().min(1).max(100),
  }),
]);

export default router.post(
  "/",
  validateFields({
    mode: z.enum(["qwen", "krea", "h3", "refine", "storyboard"]).optional(),
    resourceId: z.string().optional(),
    root: z.string().optional(),
    targetFolder: z.string().min(1).max(300).optional(),
    reference: z.string().optional(),
    referenceFolder: z.string().min(1).max(300).optional(),
    replaceOriginal: z.boolean().optional(),
    replaceSourceFilename: z.string().min(1).max(255).optional(),
    names: z.array(z.string()).optional(),
    filenames: z.array(z.string()).optional(),
    jobs: z.array(z.unknown()).optional(),
    parentFolder: z.string().optional(),
    subfolderName: z.string().max(120).optional(),
    sourceBatchId: z.string().max(100).optional(),
    mergedStoryboardVideo: z.boolean().optional(),
    autoConcat: z.boolean().optional(),
    stylePreset: z.object({
      id: z.string().max(64),
      label: z.string().max(64),
      prompt: z.string().max(1000),
    }).optional(),
    aiReview: z.object({
      enabled: z.boolean(),
      maxRetries: z.number().int().min(1).max(3).optional(),
    }).optional(),
    sharedReferences: z.array(referenceInputSchema).max(3).optional(),
    shots: z.array(z.object({
      name: z.string().max(120).optional(),
      folder: z.string().min(1).optional(),
      referenceFile: z.string().min(1).max(255).optional(),
      referenceFiles: z.array(z.string().min(1).max(255)).min(1).max(9).optional(),
      prompt: z.string().min(1),
      filename: z.string().max(200).optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      seconds: z.number().min(1).max(20).optional(),
      seed: z.union([z.number(), z.string(), z.null()]).optional(),
      references: z.array(referenceInputSchema).max(3).optional(),
    })).max(100).optional(),
    uploadedReferences: z.array(z.object({
      key: z.string().min(1).max(100),
      filename: z.string().min(1).max(255),
      contentBase64: z.string().min(1),
    })).max(30).optional(),
    prompt: z.string().optional(),
    negative: z.string().optional(),
    width: z.number().int().optional(),
    height: z.number().int().optional(),
    filename: z.string().optional(),
    seed: z.union([z.number(), z.string(), z.null()]).optional(),
    variations: z.number().int().optional(),
    approvalPolicy: z.enum(["first", "none", "every"]).optional(),
    params: z.record(z.string(), z.union([z.boolean(), z.number()])).optional(),
    title: z.string().optional(),
    extraReferences: z.array(z.object({
      filename: z.string().min(1).max(255),
      contentBase64: z.string().min(1),
    })).max(2).optional(),
  }),
  async (req, res) => {
    const batch = await u.avatarStudio.createBatch(req.body);
    res.status(202).json(success(batch));
  },
);
