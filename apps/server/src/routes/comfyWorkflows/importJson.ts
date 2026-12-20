import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    workflows: z.array(z.record(z.string(), z.unknown())),
  }),
  async (req, res) => {
    const result = await u.comfyWorkflow.importWorkflowsBundle(req.body);
    res.json(success(result));
  },
);
