import { outputName } from "./avatarName";

export const textFolder = "文生图";
export const textFilename = "Krea2_{时间}_{序号}";

export interface TextJobInputRow {
  prompt: string;
  filename?: string;
  width?: number;
  height?: number;
  seed?: number;
}

export interface ParsedTextJob {
  name: string;
  folder: string;
  output: string;
  width: number;
  height: number;
  settings: {
    mode: "krea";
    prompt: string;
    width: number;
    height: number;
    seed?: number;
  };
}

export function textJobs(
  entries: unknown,
  allowedSizes: [number, number][],
  defaults: { width?: number; height?: number; filename?: string } = {},
): ParsedTextJob[] {
  if (!Array.isArray(entries) || !entries.length) {
    throw Object.assign(new Error("请输入非空 JSON 数组"), { status: 400 });
  }
  const date = new Date();
  return entries.map((entry, index) => {
    const row = (typeof entry === "string" ? { prompt: entry } : entry) as Partial<TextJobInputRow> | null;
    const prefix = `第 ${index + 1} 项：`;
    if (typeof row?.prompt !== "string" || !row.prompt.trim()) {
      throw Object.assign(new Error(`${prefix}请填写 prompt`), { status: 400 });
    }
    const width = row.width ?? defaults.width ?? 1024;
    const height = row.height ?? defaults.height ?? 1024;
    const seed = row.seed;
    if (!allowedSizes.some(([w, h]) => width === w && height === h)) {
      throw Object.assign(new Error(`${prefix}请选择预设中的宽高组合`), { status: 400 });
    }
    if (seed !== undefined && (!Number.isSafeInteger(seed) || seed < 0)) {
      throw Object.assign(new Error(`${prefix}seed 必须是 0 至 9007199254740991 的整数`), { status: 400 });
    }
    const name = String(index + 1).padStart(3, "0");
    const template = row.filename ?? defaults.filename ?? textFilename;
    if (typeof template !== "string") {
      throw Object.assign(new Error(`${prefix}filename 必须是字符串`), { status: 400 });
    }
    let output: string;
    try {
      output = outputName(template.replaceAll("{序号}", name), textFolder, date);
    } catch (error) {
      throw Object.assign(new Error(`${prefix}${error instanceof Error ? error.message : String(error)}`), { status: 400 });
    }
    return {
      name,
      folder: textFolder,
      output,
      width,
      height,
      settings: { mode: "krea", prompt: row.prompt, width, height, seed },
    };
  });
}
