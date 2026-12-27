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
      folder: z.string().optional(),
      name: z.string().min(1),
    },
    "query",
  ),
  async (req, res) => {
    const root = typeof req.query.root === "string" ? req.query.root : undefined;
    const folder = typeof req.query.folder === "string" && req.query.folder ? req.query.folder : ".";
    const name = String(req.query.name);
    const data = await u.avatarStudio.getResourceMeta(root, folder, name);
    res.json(success(data));
  },
);
