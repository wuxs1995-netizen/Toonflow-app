import { Router } from "express";
import u from "@/utils";

const router = Router();

export default router.get("/", async (req, res) => {
  await u.avatarStudio.attachEventStream(req, res);
});
