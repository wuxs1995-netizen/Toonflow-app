import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({ batchIds: z.array(z.string().min(1)) }),
  async (req, res) => {
    const data = await u.avatarStudio.reorderBatches(req.body.batchIds);
    res.json(success(data));
  },
);
