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
    op: z.enum(["delete", "restore", "promote-variant", "rename"]),
    folder: z.string().min(1),
    filename: z.string().min(1),
    newName: z.string().optional(),
    targetFilename: z.string().optional(),
    trashName: z.string().optional(),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.runFileOperation(req.body);
    res.json(success(result));
  },
);
