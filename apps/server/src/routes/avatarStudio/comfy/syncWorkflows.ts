import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post("/", async (_req, res) => {
  const data = await u.avatarStudio.syncBuiltinWorkflowsToManager();
  res.json(success(data));
});
