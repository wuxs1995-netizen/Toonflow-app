import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      id: z.string().min(1),
      fromVersion: z.string().min(1),
      toVersion: z.string().optional(),
    },
    "query",
  ),
  async (req, res) => {
    const fromVersion = Number(req.query.fromVersion);
    const toVersion = req.query.toVersion ? Number(req.query.toVersion) : undefined;
    const result = await u.comfyWorkflow.compareRevisionsByVersion(String(req.query.id ?? ""), fromVersion, toVersion);
    res.json(success(result));
  },
);
