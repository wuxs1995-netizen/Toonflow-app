import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ connectInfo: z.string().min(1) }), (req, res) => {
  const parsed = u.comfyWorkflow.parseVastConnectInfo(String(req.body.connectInfo));
  res.json(success(parsed));
});
