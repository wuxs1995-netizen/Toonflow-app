import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    root: z.string().min(1).optional(),
    folder: z.string().min(1).max(300),
    filenames: z.array(z.string().min(1).max(255)).min(2).max(100),
    sourceStoryboardBatchId: z.string().max(100).optional(),
    pipelineId: z.string().max(100).optional(),
    outputTemplate: z.string().max(180).optional(),
  }),
  async (req, res) => {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.concatBatchVideos(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
