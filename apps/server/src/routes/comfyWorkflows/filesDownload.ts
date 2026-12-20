import u from "@/utils";
import { Router } from "express";
import { createReadStream } from "@toonflow/file";

const router = Router();

export default router.get("/", async (req, res) => {
  const info = await u.comfyWorkflow.resolveDownloadFile({
    workflowId: req.query.workflowId ? String(req.query.workflowId) : undefined,
    fileId: req.query.fileId ? String(req.query.fileId) : undefined,
    runId: req.query.runId ? String(req.query.runId) : undefined,
    outputFile: req.query.outputFile ? String(req.query.outputFile) : undefined,
  });
  res.setHeader("Content-Type", info.mimeType);
  const inline = req.query.inline === "1";
  const encoded = encodeURIComponent(info.filename);
  res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`);
  createReadStream(info.absolutePath).pipe(res);
});
