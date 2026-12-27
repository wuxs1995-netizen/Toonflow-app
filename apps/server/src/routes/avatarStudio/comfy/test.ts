import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.get("/", async (_req, res) => {
  const data = await u.avatarStudio.testComfyConnection();
  res.json(success(data));
});
