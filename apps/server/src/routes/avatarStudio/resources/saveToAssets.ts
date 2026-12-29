import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    root: z.string().optional(),
    folder: z.string().min(1),
    filename: z.string().min(1),
    targetFolder: z.string().max(240).optional(),
  }),
  async (req, res) => {
    const data = await u.avatarStudio.saveResourceToAssets(req.body);
    res.json(success(data));
  },
);
