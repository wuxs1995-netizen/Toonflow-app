import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.get("/", async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) {
    throw Object.assign(new Error("仅允许本机页面使用 AI 提示词服务"), { status: 403 });
  }
  const data = await u.avatarStudio.getAiProfile();
  res.json(success(data));
});
