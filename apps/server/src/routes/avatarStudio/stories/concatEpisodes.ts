import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    storyId: z.string().min(1).max(100),
    clips: z.array(z.object({
      folder: z.string().min(1).max(300),
      filename: z.string().min(1).max(255),
    })).min(2).max(100),
    outputTemplate: z.string().max(180).optional(),
  }),
  async (req, res) => {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.concatStoryEpisodes(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
