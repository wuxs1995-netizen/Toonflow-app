import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields({ scope: z.string().optional() }, "query"),
  async (req, res) => {
    const scope = typeof req.query.scope === "string" && req.query.scope ? req.query.scope : undefined;
    const data = await u.avatarStudio.listRecipes(scope);
    res.json(success(data));
  },
);
