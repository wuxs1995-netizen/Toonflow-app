import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    server: z.string().optional(),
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
    defaultApprovalPolicy: z.enum(["first", "none", "every"]).optional(),
    storyboardSystemPrompt: z.string().max(16000).nullable().optional(),
    imageAnalyzeSystemPrompt: z.string().max(16000).nullable().optional(),
  }),
  async (req, res) => {
    if ((req.body.aiConfig !== undefined || req.body.aiApiKey !== undefined) && !u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    const data = await u.avatarStudio.updateSettings(req.body);
    res.json(success(data));
  },
);
