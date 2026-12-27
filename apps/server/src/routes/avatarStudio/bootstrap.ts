import { Router } from "express";
import u from "@/utils";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", async (_req, res) => {
  const data = await u.avatarStudio.getBootstrap();
  res.json(success(data));
});
