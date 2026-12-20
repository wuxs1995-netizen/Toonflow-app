import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    workflowJson: z.string().optional(),
    apiPromptJson: z.string().optional(),
    modelLinks: z.string().optional(),
  }),
  (req, res) => {
    const validation = u.comfyWorkflow.validateComfyWorkflow(req.body);
    res.json(success(validation));
  },
);
