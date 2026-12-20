import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", validateFields({ id: z.string().min(1) }, "query"), async (req, res) => {
  const id = String(req.query.id ?? "");
  const detail = await u.comfyWorkflow.getWorkflowDetail(id);
  res.json(success(detail));
});
