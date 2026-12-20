import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ baseUrl: z.string().optional() }), async (req, res) => {
  const result = await u.comfyWorkflow.captureApiPromptFromComfy(req.body.baseUrl);
  res.json(success(result));
});
