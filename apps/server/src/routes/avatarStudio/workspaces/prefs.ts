import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    root: z.string().min(1),
    lastPreview: z.string().nullable().optional(),
    lastReference: z.string().nullable().optional(),
  }),
  async (req, res) => {
    const data = await u.avatarStudio.saveWorkspacePrefs(req.body.root, req.body.lastPreview, req.body.lastReference);
    res.json(success(data));
  },
);
