export const defaultName = "头像_{时间}";

function validateStem(stem: string) {
  if (!stem || stem.endsWith(".") || /[<>:"/\\|?*\x00-\x1f]/.test(stem)) {
    throw Object.assign(new Error("请输入有效的文件名，不能包含路径或特殊符号"), { status: 400 });
  }
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(stem)) {
    throw Object.assign(new Error("该名称为 Windows 保留名称，请换一个"), { status: 400 });
  }
}

// 已保存的文件可能含自动追加的重名序号，按实际文件名校验。
function validateName(name: string, ext: string) {
  if (typeof name !== "string" || !name.toLowerCase().endsWith(ext) || name.length > 255 || /[\\/]/.test(name)) {
    throw Object.assign(new Error(`输出必须为当前目录内的 ${ext.slice(1).toUpperCase()} 文件名`), { status: 400 });
  }
  validateStem(name.slice(0, -ext.length));
}

export function validatePngName(name: string) {
  validateName(name, ".png");
}

export function validateMp4Name(name: string) {
  validateName(name, ".mp4");
}

function renderName(template: string, folder: string, date: Date, ext: string): string {
  if (typeof template !== "string") throw Object.assign(new Error("请输入文件名"), { status: 400 });
  const stamp = date.toLocaleString("sv-SE", { hour12: false }).replaceAll(":", "-");
  const name = template.trim();
  const stem = (name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length).trim() : name)
    .replaceAll("{时间}", stamp)
    .replaceAll("{文件夹}", () => (folder === "." ? "根目录" : folder.split("/").at(-1) ?? "根目录"));
  validateStem(stem);
  if (stem.length > 200) throw Object.assign(new Error("文件名过长，请缩短到 200 个字符以内"), { status: 400 });
  return stem + ext;
}

export function outputName(template: string, folder: string, date = new Date()): string {
  return renderName(template, folder, date, ".png");
}

export function videoName(template: string, folder: string, date = new Date()): string {
  return renderName(template, folder, date, ".mp4");
}
