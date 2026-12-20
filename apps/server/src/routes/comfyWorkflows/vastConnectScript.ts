import u from "@/utils";
import { Router } from "express";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", (_req, res) => {
  res.json(success({
    filename: "vast-connect-info.sh",
    script: u.comfyWorkflow.vastConnectInfoScript,
  }));
});
