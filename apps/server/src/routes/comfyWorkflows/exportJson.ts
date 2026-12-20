import u from "@/utils";
import { Router } from "express";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", async (_req, res) => {
  const bundle = await u.comfyWorkflow.exportWorkflowsBundle();
  res.json(success(bundle));
});
