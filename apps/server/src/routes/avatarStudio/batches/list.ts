import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.get("/", async (_req, res) => {
  const data = await u.avatarStudio.listBatches();
  res.json(success(data));
});
