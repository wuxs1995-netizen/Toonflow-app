import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      root: z.string().optional(),
    },
    "query",
  ),
  async (req, res) => {
    const root = typeof req.query.root === "string" && req.query.root.trim() ? req.query.root.trim() : undefined;
    const stories = await u.avatarStudio.listStories(root);
    res.json(success(stories));
  },
);
