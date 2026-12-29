import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    pipelineId: z.string().min(1).max(100),
    mode: z.enum(["perShot", "grouped", "merged"]).optional(),
    shotIds: z.array(z.string().min(1).max(100)).max(100).optional(),
    groupIds: z.array(z.string().min(1).max(100)).max(40).optional(),
    overwrite: z.boolean().optional(),
    replanDirecting: z.boolean().optional(),
    h3SingleSystemPrompt: z.string().max(16000).optional(),
    h3MultiSystemPrompt: z.string().max(16000).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const result = await u.avatarStudio.generatePipelineVideoPrompts(req.body, controller.signal);
      if (!res.destroyed) res.json(success(result));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
