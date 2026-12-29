import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    id: z.string().min(1).max(100),
    title: z.string().max(120).optional(),
    data: z.record(z.string(), z.unknown()),
  }),
  async (req, res) => {
    const saved = await u.avatarStudio.savePipeline(req.body);
    res.json(success(saved));
  },
);
