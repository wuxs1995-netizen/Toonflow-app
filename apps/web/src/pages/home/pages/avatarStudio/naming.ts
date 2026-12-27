export const defaultQwenName = "头像_{时间}";
export const defaultKreaName = "Krea2_{时间}_{序号}";
export const textFolder = "文生图";

export interface KreaEntryRow {
  id: string;
  prompt: string;
  filename?: string;
  width?: number;
  height?: number;
  seed?: number;
}

function validateStem(stem: string) {
  if (!stem || stem.endsWith(".") || /[<>:"/\\|?*\x00-\x1f]/.test(stem)) {
    throw new Error("请输入有效的文件名，不能包含路径或特殊符号");
  }
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(stem)) {
    throw new Error("该名称为 Windows 保留名称，请换一个");
  }
}

function renderName(template: string, folder: string, date: Date, ext: string): string {
  if (typeof template !== "string") throw new Error("请输入文件名");
  const stamp = date.toLocaleString("sv-SE", { hour12: false }).replaceAll(":", "-");
  const name = template.trim();
  const stem = (name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length).trim() : name)
    .replaceAll("{时间}", stamp)
    .replaceAll("{文件夹}", () => (folder === "." ? "根目录" : folder.split("/").at(-1) ?? "根目录"));
  validateStem(stem);
  if (stem.length > 200) throw new Error("文件名过长，请缩短到 200 个字符以内");
  return stem + ext;
}

export function previewOutputName(template: string, folder: string, date = new Date()): string {
  return renderName(template, folder, date, ".png");
}

export function videoName(template: string, folder: string, date = new Date()): string {
  return renderName(template, folder, date, ".mp4");
}

export function parseRawBatchInput(raw: string): KreaEntryRow[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) throw new Error("JSON 批量输入必须为数组");
    return parsed.map((item, idx) => {
      if (typeof item === "string") {
        return { id: `row-${idx}-${Math.random().toString(36).slice(2, 7)}`, prompt: item };
      }
      if (!item || typeof item !== "object") throw new Error(`第 ${idx + 1} 项格式无效`);
      return {
        id: `row-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        prompt: String((item as Record<string, unknown>).prompt ?? ""),
        filename: typeof (item as Record<string, unknown>).filename === "string" ? String((item as Record<string, unknown>).filename) : undefined,
        width: typeof (item as Record<string, unknown>).width === "number" ? Number((item as Record<string, unknown>).width) : undefined,
        height: typeof (item as Record<string, unknown>).height === "number" ? Number((item as Record<string, unknown>).height) : undefined,
        seed: typeof (item as Record<string, unknown>).seed === "number" ? Number((item as Record<string, unknown>).seed) : undefined,
      };
    });
  }
  return trimmed
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map((line, idx) => ({
      id: `row-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      prompt: line,
    }));
}

export function serializeBatchRows(rows: KreaEntryRow[]): string {
  const hasRich = rows.some(
    r =>
      r.filename
      || r.width !== undefined
      || r.height !== undefined
      || r.seed !== undefined
      || /[\r\n]/.test(r.prompt)
      || /^[[{]/.test(r.prompt.trim()),
  );
  if (!hasRich) {
    return rows.map(r => r.prompt.trim()).filter(Boolean).join("\n");
  }
  return JSON.stringify(
    rows
      .filter(r => r.prompt.trim())
      .map(r => {
        const hasExtra = r.filename || r.width !== undefined || r.height !== undefined || r.seed !== undefined;
        if (!hasExtra) return r.prompt;
        const obj: Record<string, unknown> = { prompt: r.prompt };
        if (r.filename) obj.filename = r.filename;
        if (r.width !== undefined && r.height !== undefined) {
          obj.width = r.width;
          obj.height = r.height;
        }
        if (r.seed !== undefined) obj.seed = r.seed;
        return obj;
      }),
    null,
    2,
  );
}

export function formatBytes(bytes?: number | null): string {
  if (bytes == null || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(ms?: number | null): string {
  if (ms == null || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 59.95) return `${sec.toFixed(1)}s`;
  const totalSec = Math.round(sec);
  const min = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${min}m ${rem}s`;
}

export function formatTime(ts?: number | null): string {
  if (!ts) return "";
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
