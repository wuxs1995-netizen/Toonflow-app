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
    characterIds: z.array(z.string().min(1).max(100)).max(20).optional(),
    force: z.boolean().optional(),
    size: z.string().max(32).optional(),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.submitStoryCharacters(req.body);
    res.status(202).json(success(result));
  },
);
