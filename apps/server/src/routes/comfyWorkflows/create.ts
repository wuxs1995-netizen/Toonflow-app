import u from "@/utils";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const bindingEnum = z.enum([
  "mainImage",
  "imageEdit",
  "wardrobe",
  "faceSwap",
  "studioQwen",
  "studioKrea",
  "studioH3",
]);
const router = Router();

export default router.post(
  "/",
  validateFields({
    name: z.string().min(1),
    description: z.string().optional(),
    category: z.string().optional(),
    purpose: z.string().optional(),
    baseUrl: z.string().optional(),
    workflowJson: z.string().optional(),
    apiPromptJson: z.string().optional(),
    modelLinks: z.string().optional(),
    modelNotes: z.string().optional(),
    isDefault: z.boolean().optional(),
    bindings: z.array(bindingEnum).optional(),
    changeNote: z.string().optional(),
  }),
  async (req, res) => {
    const created = await u.comfyWorkflow.createWorkflow(req.body);
    res.json(success(created));
  },
);
