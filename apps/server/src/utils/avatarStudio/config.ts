import { dirname, resolve } from "node:path";
import conf from "@/utils/conf";
import type { AiConfig } from "./types";

export function getStudioDataDir(): string {
  return resolve(dirname(conf.path), "avatarStudio");
}

export const sizes: [number, number][] = [
  [512, 512], [768, 768], [1024, 1024], [1536, 1536],
  [768, 1024], [832, 1216], [1024, 1536], [720, 1280], [1080, 1920],
  [1024, 768], [1216, 832], [1536, 1024], [1280, 720], [1920, 1080],
];

export const defaultAiConfig: AiConfig = {
  endpoint: "https://api.unlid.ai/v1/chat/completions",
  model: "gemma-4-31b-uncensored",
  temperature: 0.85,
  maxTokens: 16384,
  batchSize: 10,
};

export function comfyAddress(input = process.env.COMFYUI_URL || "http://127.0.0.1:18190"): string {
  const url = URL.parse(input);
  if (!url || !["http:", "https:"].includes(url.protocol)
    || url.username || url.password || url.search || url.hash) {
    throw Object.assign(new Error("请提供有效的 ComfyUI 服务地址，例如 http://127.0.0.1:18190"), { status: 400 });
  }
  return url.href.replace(/\/+$/, "");
}
