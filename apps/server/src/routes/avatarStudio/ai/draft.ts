import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    requirement: z.string().max(8000).trim().min(1),
    count: z.number().int().min(0).max(100),
    systemPrompt: z.string().max(16000).optional(),
    stream: z.boolean().optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    if (!req.body.stream) res.once("close", () => controller.abort());
    try {
      const result = await u.avatarStudio.startAiDraft(req.body, controller);
      if (result.async) {
        res.status(202).json(success({ draftId: result.draftId }));
        return;
      }
      if (!res.destroyed) res.json(success({ draftId: result.draftId, prompts: result.prompts }));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
