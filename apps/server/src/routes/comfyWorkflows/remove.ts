import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.delete(
  "/",
  validateFields({ id: z.string().min(1), force: z.string().optional() }, "query"),
  async (req, res) => {
    const id = String(req.query.id ?? "");
    const force = req.query.force === "true";
    await u.comfyWorkflow.removeWorkflow(id, force);
    res.json(success({ removed: true }));
  },
);
