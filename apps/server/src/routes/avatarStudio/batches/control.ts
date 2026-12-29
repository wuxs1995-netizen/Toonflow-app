import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    batchId: z.string().min(1),
    action: z.enum([
      "pause",
      "resume",
      "start-now",
      "approve",
      "reroll-first",
      "regenerate-job",
      "select-review-attempt",
      "cancel",
      "retry-job",
      "retry-failed",
      "remove-job",
      "clone",
      "delete",
    ]),
    jobId: z.string().optional(),
    jobIds: z.array(z.string().min(1)).min(1).max(100).optional(),
    attempt: z.number().int().min(1).optional(),
    discardPrevious: z.boolean().optional(),
    applyToBatch: z.boolean().optional(),
    keepSeeds: z.boolean().optional(),
    patch: z.record(z.string(), z.unknown()).optional(),
  }),
  async (req, res) => {
    const { batchId, action, ...extra } = req.body;
    const data = await u.avatarStudio.controlBatch(batchId, action, extra);
    res.json(success(data));
  },
);
