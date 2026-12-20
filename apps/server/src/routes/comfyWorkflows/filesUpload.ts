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
    filename: z.string().min(1),
    contentBase64: z.string().min(1),
    mimeType: z.string().optional(),
  }),
  async (req, res) => {
    const item = await u.comfyWorkflow.saveUploadedFile(req.body);
    res.json(success(item));
  },
);
