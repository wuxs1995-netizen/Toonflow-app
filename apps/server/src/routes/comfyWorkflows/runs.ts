import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get(
  "/",
  validateFields({ workflowId: z.string().optional(), limit: z.string().optional() }, "query"),
  async (req, res) => {
    const workflowId = req.query.workflowId ? String(req.query.workflowId) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const items = await u.comfyWorkflow.listRuns(workflowId, Number.isFinite(limit) ? limit : 50);
    res.json(success({ items }));
  },
);
