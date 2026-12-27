import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

const router = Router();

export default router.post(
  "/",
  validateFields({
    directory: z.string().optional(),
    browse: z.boolean().optional(),
  }),
  async (req, res) => {
    const allowLocalBrowse = u.workspace.isLocalHostRequest(req);
    const result = await u.avatarStudio.scanWorkspaceResources(req.body.directory, req.body.browse === true, allowLocalBrowse);
    res.json(success(result));
  },
);
