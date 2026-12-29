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
    lookIds: z.array(z.string().min(1).max(100)).max(50).optional(),
    sceneIds: z.array(z.string().min(1).max(100)).max(50).optional(),
    force: z.boolean().optional(),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.submitPipelineAssets(req.body);
    res.status(202).json(success(result));
  },
);
