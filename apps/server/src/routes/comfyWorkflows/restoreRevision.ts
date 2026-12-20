import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    id: z.string().min(1),
    revisionId: z.string().min(1),
  }),
  async (req, res) => {
    const restored = await u.comfyWorkflow.restoreRevision(String(req.body.id), String(req.body.revisionId));
    res.json(success(restored));
  },
);
