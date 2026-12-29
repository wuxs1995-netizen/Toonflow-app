import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      pipelineId: z.string().min(1),
      assetId: z.string().min(1),
    },
    "query",
  ),
  async (req, res) => {
    await u.avatarStudio.streamPipelineAsset(req, res, String(req.query.pipelineId), String(req.query.assetId));
  },
);
