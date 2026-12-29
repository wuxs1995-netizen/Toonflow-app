import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    directory: z.string().optional(),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.scanWorkspaceResources(req.body.directory);
    res.json(success(result));
  },
);
