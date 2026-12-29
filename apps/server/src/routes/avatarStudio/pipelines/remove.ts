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
  }),
  async (req, res) => {
    const result = await u.avatarStudio.deletePipeline(req.body.id);
    res.json(success(result));
  },
);
