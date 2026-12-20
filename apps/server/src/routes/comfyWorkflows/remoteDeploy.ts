import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    workflowId: z.string().min(1),
    connectInfo: z.string().min(1),
    script: z.string().min(1),
    method: z.enum(["auto", "ssh", "jupyter"]).optional(),
    sshKeyPath: z.string().optional(),
    comfyRoot: z.string().optional(),
    uploadWorkflowJson: z.boolean().optional(),
  }),
  async (req, res) => {
    const job = await u.comfyWorkflow.startRemoteDeploy(req.body);
    res.json(success(job));
  },
);
