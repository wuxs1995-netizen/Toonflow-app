import u from "@/utils";
import { Router } from "express";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", async (_req, res) => {
  const items = await u.comfyWorkflow.listGlobalModelEntries();
  res.json(success({ items }));
});
