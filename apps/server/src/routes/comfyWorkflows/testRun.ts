import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    workflowId: z.string().min(1),
    prompt: z.string().optional(),
    negativePrompt: z.string().optional(),
    baseUrl: z.string().optional(),
    referenceImageName: z.string().optional(),
    referenceImageBase64: z.string().optional(),
    revisionVersion: z.number().int().positive().optional(),
  }),
  async (req, res) => {
    const run = await u.comfyWorkflow.startTestRun(req.body);
    res.json(success(run));
  },
);
