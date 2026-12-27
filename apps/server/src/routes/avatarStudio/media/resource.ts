import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";

const router = Router();

export default router.get(
  "/",
  validateFields(
    {
      scanId: z.string().min(1),
      folderIndex: z.string().regex(/^\d+$/),
      fileIndex: z.string().regex(/^\d+$/),
      v: z.string().optional(),
    },
    "query",
  ),
  async (req, res) => {
    await u.avatarStudio.streamScannedResource(
      req,
      res,
      String(req.query.scanId),
      Number(req.query.folderIndex),
      Number(req.query.fileIndex),
      typeof req.query.v === "string" && req.query.v.length > 0,
    );
  },
);
