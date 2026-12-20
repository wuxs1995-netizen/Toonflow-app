import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    runIds: z.array(z.string().min(1)).min(1).max(20),
    versionMode: z.enum(["original", "current"]).optional(),
  }),
  async (req, res) => {
    const versionMode = req.body.versionMode === "current" ? "current" : "original";
    const items = await u.comfyWorkflow.buildRetryPlan(req.body.runIds, versionMode);
    res.json(success({ items }));
  },
);
