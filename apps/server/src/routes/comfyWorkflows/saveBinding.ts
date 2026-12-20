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
    id: z.string().optional(),
    nodeId: z.string().min(1),
    inputKey: z.string().min(1),
    templateName: z.string().optional(),
    content: z.string(),
    variableValues: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().optional(),
  }),
  async (req, res) => {
    const { workflowId, ...rest } = req.body;
    const saved = await u.comfyWorkflow.savePromptBinding(String(workflowId), rest);
    res.json(success(saved));
  },
);
