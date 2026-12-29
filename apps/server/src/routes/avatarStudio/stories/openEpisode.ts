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
    episodeId: z.string().min(1).max(100),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.openStoryEpisode(req.body);
    res.json(success(result));
  },
);
