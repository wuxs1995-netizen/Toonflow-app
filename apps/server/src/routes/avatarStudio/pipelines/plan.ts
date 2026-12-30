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
    pipelineId: z.string().max(100).optional(),
    storyId: z.string().max(100).optional(),
    episodeId: z.string().max(100).optional(),
    aiBinding: aiBindingSchema,
    script: z.string().max(8000).trim().min(1),
    count: z.number().int().min(0).max(30).optional(),
    aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
    styleLabel: z.string().max(80).optional(),
    stylePrompt: z.string().max(1200).optional(),
    characters: z.array(z.object({
      name: z.string().max(64),
      description: z.string().max(300).optional(),
    })).max(10).optional(),
    existingLooks: z.array(z.object({
      id: z.string().min(1).max(100),
      characterIndex: z.number().int().min(1).max(10),
      name: z.string().max(64),
      outfitDescription: z.string().max(300).optional(),
      ready: z.boolean(),
    })).max(60).optional(),
    existingScenes: z.array(z.object({
      id: z.string().min(1).max(100),
      name: z.string().max(64),
      description: z.string().max(300).optional(),
      ready: z.boolean(),
    })).max(60).optional(),
    storyContext: z.string().max(3000).optional(),
    systemPrompt: z.string().max(16000).optional(),
  }),
  async (req, res) => {
    if (!u.workspace.isLocalWorkspaceRequest(req)) {
      throw Object.assign(new Error("仅允许本机页面使用 AI 策划服务"), { status: 403 });
    }
    u.multiTenant.requireDirectModelAccess();
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const plan = await u.avatarStudio.planPipeline(req.body, controller.signal);
      if (!res.destroyed) res.json(success(plan));
    } catch (error) {
      if (!res.destroyed) throw error;
    }
  },
);
