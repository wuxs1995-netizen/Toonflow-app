import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      batchId: z.string().min(1),
      jobId: z.string().min(1),
      attempt: z.coerce.number().int().min(1),
    },
    "query",
  ),
  async (req, res) => {
    await u.avatarStudio.streamReviewImage(
      req,
      res,
      String(req.query.batchId),
      String(req.query.jobId),
      Number(req.query.attempt),
    );
  },
);
