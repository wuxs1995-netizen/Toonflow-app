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
    storyId: z.string().max(100).optional(),
    episodeId: z.string().max(100).optional(),
    aiBinding: aiBindingSchema,
    storyTitle: z.string().max(120).optional(),
    background: z.string().max(4000).optional(),
    outline: z.string().max(6000).optional(),
    episodeNumber: z.number().int().min(1).max(100),
    currentTitle: z.string().max(120).optional(),
    currentSynopsis: z.string().max(6000).optional(),
    prevSummary: z.string().max(3000).optional(),
    nextSummary: z.string().max(3000).optional(),
    feedback: z.string().max(2000).optional(),
    characters: z.array(z.object({
      name: z.string().max(64),
      description: z.string().max(300).optional(),
    })).max(10).optional(),
    styleLabel: z.string().max(80).optional(),
    stylePrompt: z.string().max(1200).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 单集重写服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const result = await u.avatarStudio.rewriteEpisode(req.body, controller.signal);
      if (!res.destroyed) res.json(success(result));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
