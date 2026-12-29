import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    aiConfig: z.object({
      source: z.enum(["host", "custom"]).optional(),
      providerId: z.string().optional(),
      modelId: z.string().optional(),
      endpoint: z.string().optional(),
      model: z.string().optional(),
      temperature: z.number().optional(),
      maxTokens: z.number().int().optional(),
      batchSize: z.number().int().optional(),
    }).optional(),
    aiApiKey: z.string().optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    const data = await u.avatarStudio.saveAiProfile(req.body);
    res.json(success(data));
  },
);
