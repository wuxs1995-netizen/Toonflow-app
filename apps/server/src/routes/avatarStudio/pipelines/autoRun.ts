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
    action: z.enum(["start", "stop"]),
    h3SingleSystemPrompt: z.string().max(16000).optional(),
    h3MultiSystemPrompt: z.string().max(16000).optional(),
  }),
  async (req, res) => {
    if (req.body.action === "start") {
      if (!u.workspace.isLocalWorkspaceRequest(req)) {
        throw Object.assign(new Error("仅允许本机页面启动全自动流水线"), { status: 403 });
      }
      u.multiTenant.requireDirectModelAccess();
    }
    const result = await u.avatarStudio.controlPipelineAutoRun(req.body);
    res.json(success(result));
  },
);
