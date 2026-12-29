import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

const clipSchema = z.object({
  folder: z.string().min(1).max(300),
  filename: z.string().min(1).max(255),
  trimStartSec: z.number().min(0).max(20).optional(),
  trimEndSec: z.number().min(0).max(20).optional(),
  speed: z.number().min(0.5).max(2).optional(),
  muteAudio: z.boolean().optional(),
});

export default router.post(
  "/",
  validateFields({
    root: z.string().min(1).optional(),
    folder: z.string().min(1).max(300),
    filenames: z.array(z.string().min(1).max(255)).min(2).max(100).optional(),
    clips: z.array(clipSchema).min(2).max(100).optional(),
    transitions: z.array(z.enum(["cut", "flashWhite", "fadeBlack", "dissolve"])).max(100).optional(),
    transitionDurations: z.array(z.number().min(0.1).max(1.5)).max(100).optional(),
    loudnorm: z.boolean().optional(),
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
