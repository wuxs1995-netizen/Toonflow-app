import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", validateFields({ jobId: z.string().min(1) }, "query"), (req, res) => {
  const job = u.comfyWorkflow.getRemoteDeployJob(String(req.query.jobId ?? ""));
  res.json(success(job));
});
