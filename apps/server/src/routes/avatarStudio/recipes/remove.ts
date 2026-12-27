import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({ id: z.string().min(1) }),
  async (req, res) => {
    const data = await u.avatarStudio.deleteRecipe(req.body.id);
    res.json(success(data));
  },
);
