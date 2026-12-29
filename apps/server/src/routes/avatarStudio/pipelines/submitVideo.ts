import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    pipelineId: z.string().min(1).max(100),
    mode: z.enum(["perShot", "grouped", "merged"]).optional(),
    shotIds: z.array(z.string().min(1).max(100)).max(100).optional(),
    groupIds: z.array(z.string().min(1).max(100)).max(40).optional(),
    approvalPolicy: z.enum(["first", "none", "every"]).optional(),
  }),
  async (req, res) => {
    const result = await u.avatarStudio.submitPipelineVideo(req.body);
    res.status(202).json(success(result));
  },
);
