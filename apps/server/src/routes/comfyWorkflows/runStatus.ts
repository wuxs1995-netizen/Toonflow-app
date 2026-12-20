import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", validateFields({ runId: z.string().min(1) }, "query"), async (req, res) => {
  const run = await u.comfyWorkflow.getRunById(String(req.query.runId ?? ""));
  res.json(success(run));
});
