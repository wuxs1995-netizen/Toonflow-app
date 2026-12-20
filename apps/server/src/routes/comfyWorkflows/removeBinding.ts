import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.delete(
  "/",
  validateFields({ workflowId: z.string().min(1), bindingId: z.string().min(1) }, "query"),
  async (req, res) => {
    await u.comfyWorkflow.removePromptBinding(String(req.query.workflowId ?? ""), String(req.query.bindingId ?? ""));
    res.json(success({ removed: true }));
  },
);
