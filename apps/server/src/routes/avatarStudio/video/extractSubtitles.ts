import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    root: z.string().min(1).optional(),
    folder: z.string().min(1).max(300).optional(),
    filename: z.string().min(1).max(255).optional(),
    pipelineId: z.string().max(100).optional(),
    source: z.enum(["whisper", "script"]).optional(),
    language: z.enum(["auto", "zh", "en", "ja", "ko"]).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用字幕提取服务"), { status: 403 });
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.extractVideoSubtitles(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
