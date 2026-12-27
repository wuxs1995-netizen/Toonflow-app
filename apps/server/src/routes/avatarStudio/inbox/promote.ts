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
    filenames: z.array(z.string().min(1)).min(1),
  }),
  async (req, res) => {
    const data = await u.avatarStudio.promoteInbox(req.body.root, req.body.filenames);
    res.json(success(data));
  },
);
