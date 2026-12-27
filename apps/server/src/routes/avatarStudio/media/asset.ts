import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      batchId: z.string().min(1),
      assetId: z.string().min(1),
    },
    "query",
  ),
  async (req, res) => {
    await u.avatarStudio.streamBatchAsset(req, res, String(req.query.batchId), String(req.query.assetId));
  },
);
