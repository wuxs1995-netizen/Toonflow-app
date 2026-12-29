import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    pipelineId: z.string().min(1).max(100),
    filename: z.string().min(1).max(255),
    contentBase64: z.string().min(1),
  }),
  async (req, res) => {
    const saved = await u.avatarStudio.uploadPipelineAsset(req.body);
    res.json(success(saved));
  },
);
