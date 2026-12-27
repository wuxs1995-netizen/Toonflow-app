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
    folder: z.string().optional(),
    filename: z.string().min(1),
    rating: z.number().min(0).max(5),
  }),
  async (req, res) => {
    const folder = typeof req.body.folder === "string" && req.body.folder ? req.body.folder : "文生图";
    const data = await u.avatarStudio.rateInboxImage(req.body.root, folder, req.body.filename, req.body.rating);
    res.json(success(data));
  },
);
