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
    folder: z.string().min(1).max(300),
    filename: z.string().min(1).max(255),
    pipelineId: z.string().max(100).optional(),
    storyId: z.string().max(100).optional(),
    operation: z.enum(["interpolate", "upscale", "burnSubtitles"]),
    factor: z.union([z.literal(2), z.literal(4)]).optional(),
    scale: z.union([z.literal(2), z.literal(4)]).optional(),
    srtContent: z.string().max(200_000).optional(),
    fontSize: z.number().min(12).max(48).optional(),
    marginV: z.number().min(8).max(180).optional(),
    position: z.enum(["bottom", "top"]).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用视频本地后处理服务"), { status: 403 });
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const data = await u.avatarStudio.postProcessVideo(req.body, controller.signal);
      if (!res.destroyed) res.json(success(data));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
