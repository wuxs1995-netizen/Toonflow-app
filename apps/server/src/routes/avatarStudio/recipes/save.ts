import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    id: z.string().optional(),
    name: z.string().min(1).max(64),
    scope: z.enum(["qwen", "krea", "h3", "ai_system", "storyboard_system", "h3_single_system", "h3_multi_system"]),
    prompt: z.string().min(1).max(16000),
    negative: z.string().optional(),
    defaultFilename: z.string().nullable().optional(),
    defaultWidth: z.number().int().nullable().optional(),
    defaultHeight: z.number().int().nullable().optional(),
    params: z.record(z.string(), z.union([z.boolean(), z.number()])).nullable().optional(),
    isDefault: z.boolean().optional(),
  }),
  async (req, res) => {
    const data = await u.avatarStudio.saveRecipe(req.body);
    res.json(success(data));
  },
);
