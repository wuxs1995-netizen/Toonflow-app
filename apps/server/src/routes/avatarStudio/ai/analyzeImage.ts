import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    uploadedImage: z.object({
      filename: z.string().min(1).max(255),
      contentBase64: z.string().min(1),
    }).optional(),
    workspaceImage: z.object({
      root: z.string().min(1).optional(),
      folder: z.string().min(1).max(300),
      filename: z.string().min(1).max(255),
    }).optional(),
    requirement: z.string().max(4000).optional(),
    systemPrompt: z.string().max(16000).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.analyzeImageToPrompt(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
