import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

const aiModelRefSchema = z.object({
  source: z.literal("host"),
  providerId: z.string().trim().min(1).max(100),
  modelId: z.string().trim().min(1).max(200),
  label: z.string().max(200).optional(),
});

const aiBindingSchema = z.object({
  text: aiModelRefSchema.nullable().optional(),
  vision: aiModelRefSchema.nullable().optional(),
}).nullable().optional();

export default router.post(
  "/",
  validateFields({
    mode: z.enum(["qwen", "krea", "h3", "refine", "storyboard"]).optional(),
    prompt: z.string().trim().min(1).max(16000),
    negative: z.string().max(8000).optional(),
    feedback: z.string().trim().min(1).max(4000),
    pipelineId: z.string().max(100).optional(),
    storyId: z.string().max(100).optional(),
    episodeId: z.string().max(100).optional(),
    aiBinding: aiBindingSchema,
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.refineAiPrompts(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
