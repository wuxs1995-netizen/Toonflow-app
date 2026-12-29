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
    title: z.string().max(120).optional(),
    parentFolder: z.string().max(300).optional(),
    aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
  }),
  async (req, res) => {
    const created = await u.avatarStudio.createPipeline(req.body);
    res.json(success(created));
  },
);
