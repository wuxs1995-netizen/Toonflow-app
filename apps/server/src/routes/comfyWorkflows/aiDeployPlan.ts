import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post(
  "/",
  validateFields({
    workflowId: z.string().min(1),
    providerId: z.string().optional(),
    modelId: z.string().optional(),
    userInstruction: z.string().optional(),
    connectInfo: z.string().optional(),
    comfyRoot: z.string().optional(),
    mode: z.enum(["ai", "template"]).optional(),
    includeWorkflowUpload: z.boolean().optional(),
    includeCustomNodes: z.boolean().optional(),
    restartComfy: z.boolean().optional(),
  }),
  async (req, res) => {
    const mode = req.body.mode === "template" ? "template" : "ai";
    if (mode === "template") {
      const detail = await u.comfyWorkflow.getWorkflowDetail(String(req.body.workflowId));
      const script = u.comfyWorkflow.buildDefaultDeployScript({
        workflowName: detail.name,
        workflowJson: detail.workflowJson,
        modelLinks: detail.modelLinks,
        purpose: detail.purpose,
        comfyRoot: String(req.body.comfyRoot || "/workspace/ComfyUI"),
        includeWorkflowUpload: req.body.includeWorkflowUpload ?? true,
        includeCustomNodes: req.body.includeCustomNodes ?? true,
        restartComfy: req.body.restartComfy ?? false,
      });
      return res.json(success({
        summary: "已基于正式模型下载记录（modelLinks）与工作流 JSON 生成标准部署脚本（已自动排除备选记录 modelNotes）。",
        script,
        warnings: [],
      }));
    }

    const providerId = String(req.body.providerId ?? "").trim();
    const modelId = String(req.body.modelId ?? "").trim();
    if (!providerId || !modelId) {
      return res.status(400).json({ code: 400, data: null, message: "请先选择一个已配置的外部 AI 模型" });
    }

    const result = await u.comfyWorkflow.planDeploymentWithAi({
      workflowId: String(req.body.workflowId),
      providerId,
      modelId,
      userInstruction: req.body.userInstruction,
      connectInfo: req.body.connectInfo,
      comfyRoot: req.body.comfyRoot,
    });
    res.json(success(result));
  },
);
