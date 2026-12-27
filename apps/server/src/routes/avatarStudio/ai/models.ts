import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    endpoint: z.string().optional(),
    aiApiKey: z.string().optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const models = await u.avatarStudio.fetchAiModels(req.body, controller.signal);
      if (!res.destroyed) res.json(success({ models }));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
