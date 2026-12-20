import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ runId: z.string().min(1) }), async (req, res) => {
  const run = await u.comfyWorkflow.cancelWorkflowRun(String(req.body.runId));
  res.json(success(run));
});
