import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({ draftId: z.string().min(1) }),
  async (req, res) => {
    const data = await u.avatarStudio.cancelAiDraft(req.body.draftId);
    res.json(success(data));
  },
);
