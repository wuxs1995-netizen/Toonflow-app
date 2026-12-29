import { randomUUID } from "node:crypto";
import { lstat, readdir, realpath, rename } from "@toonflow/file";
import { extname, isAbsolute, join, parse, relative, resolve } from "node:path";
import type { StudioDb } from "./db";
import { textFolder } from "./textJobs";
import type { FileStat, InboxData, InboxItem, ScannedFolder } from "./types";
import { ensureDirectory, nextNumber, prepareFolder } from "./workspace";

export const trashDirName = ".studio-trash";
export const reviewDirName = ".studio-review";

export function isInternalDir(name: string): boolean {
  return name === trashDirName || name === reviewDirName;
}
const order = new Intl.Collator("zh-CN", { numeric: true });
const mimeTypes = new Map<string, string>([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".bmp", "image/bmp"],
  [".gif", "image/gif"],
]);

const audioMimeTypes = new Map<string, string>([
  [".mp3", "audio/mpeg"],
  [".wav", "audio/wav"],
  [".m4a", "audio/mp4"],
  [".aac", "audio/aac"],
  [".ogg", "audio/ogg"],
  [".flac", "audio/flac"],
]);

export function validName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0
    && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name)
    && !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name);
}

export function imageMime(filename: unknown): string | undefined {
  if (validName(filename)) return mimeTypes.get(extname(filename).toLowerCase());
  return undefined;
}

export function audioMime(filename: unknown): string | undefined {
  if (validName(filename)) return audioMimeTypes.get(extname(filename).toLowerCase());
  return undefined;
}

export async function checkedRoot(input: unknown): Promise<string> {
  let path = typeof input === "string" ? input.trim() : "";
  if (path.startsWith("\"") && path.endsWith("\"")) path = path.slice(1, -1);
  if (!isAbsolute(path) || (process.platform === "win32"
    && (parse(path).root.length === 1 || /^[\\/]{2}[?.][\\/]/.test(path)))) {
    throw Object.assign(new Error("请输入资源文件夹的绝对路径"), { status: 400 });
  }
  const root = resolve(path);
  try {
    if ((await lstat(root)).isDirectory()) {
      const canonical = await realpath(root);
      if (!relative(root, canonical)) return canonical;
    }
  } catch {
    throw Object.assign(new Error("资源文件夹不存在或无法访问"), { status: 404 });
  }
  throw Object.assign(new Error("请选择真实文件夹，路径中不能包含符号链接或目录联接"), { status: 400 });
}

export async function scanResources(input: unknown, options: { validateOnly: true }): Promise<string>;
export async function scanResources(
  input: unknown,
  options?: { validateOnly?: false; withStats?: boolean },
): Promise<{ root: string; folders: ScannedFolder[]; skipped: number }>;
export async function scanResources(
  input: unknown,
  { validateOnly = false, withStats = false }: { validateOnly?: boolean; withStats?: boolean } = {},
) {
  const root = await checkedRoot(input);
  if (validateOnly) return root;
  const folders: ScannedFolder[] = [];
  let skipped = 0;

  async function scan(dir: string, folder: string) {
    let entries;
    try {
      if (folder !== "." && !(await lstat(dir)).isDirectory()) return;
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      if (folder === ".") throw Object.assign(new Error("无法读取资源文件夹"), { status: 400 });
      skipped++;
      return;
    }

    const files: string[] = [];
    for (const entry of entries) {
      if (entry.isFile() && imageMime(entry.name)) files.push(entry.name);
      if (entry.isDirectory() && !isInternalDir(entry.name) && validName(entry.name)) {
        const child = folder === "." ? entry.name : `${folder}/${entry.name}`;
        await scan(join(dir, entry.name), child);
      }
    }
    if (files.length) {
      files.sort(order.compare);
      if (withStats) {
        const meta: Record<string, FileStat> = {};
        await Promise.all(files.map(async name => {
          try {
            const st = await lstat(join(dir, name));
            if (st.isFile()) {
              meta[name] = { size: Math.trunc(st.size), mtimeMs: Math.trunc(st.mtimeMs) };
            }
          } catch {
            // 忽略并发消失的文件
          }
        }));
        folders.push({ folder, files, meta });
      } else {
        folders.push({ folder, files });
      }
    }
  }

  await scan(root, ".");
  folders.sort((a, b) => order.compare(a.folder, b.folder));
  return { root, folders, skipped };
}

export async function resourcePath(
  root: string,
  folder: string,
  filename: string,
  { video = false }: { video?: boolean } = {},
): Promise<string> {
  const allowed = video ? validName(filename) && extname(filename).toLowerCase() === ".mp4" : Boolean(imageMime(filename));
  if (typeof folder !== "string" || !allowed) {
    throw Object.assign(new Error("资源路径或文件名无效"), { status: 400 });
  }
  const parts = folder === "." ? [] : folder.split("/");
  if (!parts.every(part => !isInternalDir(part) && validName(part))) {
    throw Object.assign(new Error("资源目录路径无效"), { status: 400 });
  }

  // 扫描后目录可能被替换，每次取文件都重新验证各级目录和最终文件。
  let dir = await checkedRoot(root);
  try {
    for (const part of parts) {
      dir = join(dir, part);
      if (!(await lstat(dir)).isDirectory()) throw Object.assign(new Error("资源目录已变化"), { status: 404 });
    }
    const file = join(dir, filename);
    if ((await lstat(file)).isFile() && await realpath(file) === file) return file;
  } catch (error) {
    if ((error as { status?: number })?.status) throw error;
    throw Object.assign(new Error("资源文件不存在或无法访问"), { status: 404 });
  }
  throw Object.assign(new Error("资源必须为所选目录中的普通文件"), { status: 400 });
}

export async function resolveFolderDir(root: string, folder: string): Promise<string> {
  if (typeof folder !== "string") throw Object.assign(new Error("资源目录路径无效"), { status: 400 });
  const parts = folder === "." ? [] : folder.split("/");
  if (!parts.every(part => !isInternalDir(part) && validName(part))) {
    throw Object.assign(new Error("资源目录路径无效"), { status: 400 });
  }
  let dir = await checkedRoot(root);
  for (const part of parts) {
    dir = join(dir, part);
    if (!(await lstat(dir)).isDirectory()) throw Object.assign(new Error("资源目录不存在或已变化"), { status: 404 });
  }
  return dir;
}

export async function scanInbox(input: string, db?: StudioDb): Promise<InboxData> {
  const root = await checkedRoot(input);
  const next = await nextNumber(root);
  const inboxDir = join(root, textFolder);
  let entries;
  try {
    if (!(await lstat(inboxDir)).isDirectory()) return { root, next, items: [] };
    entries = await readdir(inboxDir, { withFileTypes: true });
  } catch {
    return { root, next, items: [] };
  }

  const genMap = new Map<string, ReturnType<StudioDb["listGenerations"]>[number]>();
  if (db) {
    for (const gen of db.listGenerations(root, { folder: textFolder, limit: 5000 })) {
      genMap.set(gen.filename.toLowerCase(), gen);
    }
  }

  const items: InboxItem[] = [];
  await Promise.all(entries.map(async entry => {
    if (!entry.isFile() || !imageMime(entry.name)) return;
    try {
      const st = await lstat(join(inboxDir, entry.name));
      if (!st.isFile()) return;
      const gen = genMap.get(entry.name.toLowerCase());
      items.push({
        filename: entry.name,
        size: Math.trunc(st.size),
        mtimeMs: Math.trunc(st.mtimeMs),
        id: gen?.id ?? null,
        prompt: gen?.prompt ?? null,
        negative: gen?.negative ?? null,
        width: gen?.width ?? null,
        height: gen?.height ?? null,
        seed: gen?.seed ?? null,
        params: gen?.params ?? null,
        batchId: gen?.batchId ?? null,
        rating: gen?.rating ?? 0,
        promotedFolder: gen?.promotedFolder ?? null,
        createdAt: gen?.createdAt ?? Math.trunc(st.mtimeMs),
      });
    } catch {
      // 忽略无法访问的文件
    }
  }));

  items.sort((a, b) => (b.mtimeMs - a.mtimeMs) || order.compare(b.filename, a.filename));
  return { root, next, items };
}

export async function ensureReviewDir(root: string): Promise<string> {
  const canonicalRoot = await checkedRoot(root);
  const reviewDir = join(canonicalRoot, reviewDirName);
  await ensureDirectory(reviewDir);
  if (!(await lstat(reviewDir)).isDirectory()) throw Object.assign(new Error("质检候选目录不可用"), { status: 500 });
  return reviewDir;
}

export async function reviewImagePath(root: string, filename: string): Promise<string> {
  if (!imageMime(filename)) {
    throw Object.assign(new Error("质检候选图文件名无效"), { status: 400 });
  }
  const canonicalRoot = await checkedRoot(root);
  const reviewDir = join(canonicalRoot, reviewDirName);
  try {
    if (!(await lstat(reviewDir)).isDirectory()) {
      throw Object.assign(new Error("质检候选图不存在或已被清理"), { status: 404 });
    }
    const file = join(reviewDir, filename);
    if ((await lstat(file)).isFile() && await realpath(file) === file) return file;
  } catch (error) {
    if ((error as { status?: number })?.status) throw error;
    throw Object.assign(new Error("质检候选图不存在或无法访问"), { status: 404 });
  }
  throw Object.assign(new Error("质检候选图必须为普通文件"), { status: 400 });
}

export async function softDeleteFile(
  root: string,
  folder: string,
  filename: string,
  { video = false }: { video?: boolean } = {},
) {
  const canonicalRoot = await checkedRoot(root);
  const file = await resourcePath(canonicalRoot, folder, filename, { video });
  const trashDir = join(canonicalRoot, trashDirName);
  await ensureDirectory(trashDir);
  if (!(await lstat(trashDir)).isDirectory()) throw Object.assign(new Error("回收站目录不可用"), { status: 500 });
  const safeBase = `${Date.now()}_${randomUUID().slice(0, 8)}_${filename}`;
  const dest = join(trashDir, safeBase);
  await rename(file, dest);
  return { trashName: safeBase, folder, filename };
}

export async function restoreTrashFile(root: string, trashName: string, folder: string, filename: string) {
  const canonicalRoot = await checkedRoot(root);
  if (!imageMime(trashName) || !imageMime(filename)) {
    throw Object.assign(new Error("恢复参数无效"), { status: 400 });
  }
  const trashFile = join(canonicalRoot, trashDirName, trashName);
  if (!(await lstat(trashFile)).isFile()) throw Object.assign(new Error("回收站中未找到该文件"), { status: 404 });
  const dir = await resolveFolderDir(canonicalRoot, folder);
  const dest = join(dir, filename);
  try {
    await lstat(dest);
    throw Object.assign(new Error("目标位置已存在同名文件，无法直接恢复"), { status: 409 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await rename(trashFile, dest);
  return { folder, filename };
}

export async function promoteVariant(root: string, folder: string, sourceFilename: string, targetFilename: string) {
  const canonicalRoot = await checkedRoot(root);
  const sourceFile = await resourcePath(canonicalRoot, folder, sourceFilename);
  if (!imageMime(targetFilename)) throw Object.assign(new Error("目标文件名无效"), { status: 400 });
  if (sourceFilename.toLowerCase() === targetFilename.toLowerCase()) {
    throw Object.assign(new Error("源文件名与目标文件名相同"), { status: 400 });
  }
  const dir = await resolveFolderDir(canonicalRoot, folder);
  const targetPath = join(dir, targetFilename);
  let replacedTrashName: string | null = null;
  try {
    if ((await lstat(targetPath)).isFile()) {
      const trashed = await softDeleteFile(canonicalRoot, folder, targetFilename);
      replacedTrashName = trashed.trashName;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await rename(sourceFile, targetPath);
  return { folder, from: sourceFilename, to: targetFilename, replacedTrashName };
}

export async function renameResourceFile(root: string, folder: string, oldName: string, newName: string) {
  const canonicalRoot = await checkedRoot(root);
  const oldPath = await resourcePath(canonicalRoot, folder, oldName);
  let target = typeof newName === "string" ? newName.trim() : "";
  if (target && !extname(target)) target += extname(oldName);
  if (!imageMime(target)) throw Object.assign(new Error("请输入有效的图片文件名（如 头像.png）"), { status: 400 });
  if (oldName === target) return { folder, from: oldName, to: target };
  const dir = await resolveFolderDir(canonicalRoot, folder);
  const newPath = join(dir, target);
  if (oldName.toLowerCase() !== target.toLowerCase()) {
    try {
      await lstat(newPath);
      throw Object.assign(new Error("该目录中已存在同名文件"), { status: 409 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  await rename(oldPath, newPath);
  return { folder, from: oldName, to: target };
}

export async function promoteInboxFiles(root: string, filenames: string[], db?: StudioDb, signal?: AbortSignal) {
  const canonicalRoot = await checkedRoot(root);
  if (!Array.isArray(filenames) || !filenames.length) {
    throw Object.assign(new Error("请先选择要建档的图片"), { status: 400 });
  }
  const promoted: { filename: string; folder: string }[] = [];
  for (const filename of filenames) {
    await resourcePath(canonicalRoot, textFolder, filename);
    const folder = await prepareFolder(canonicalRoot, filename, signal ?? new AbortController().signal);
    const gen = db?.getGeneration(canonicalRoot, textFolder, filename);
    db?.markGenerationPromoted(canonicalRoot, textFolder, filename, folder);
    if (gen) {
      db?.recordGeneration({
        workspaceRoot: canonicalRoot,
        folder,
        filename: "1.png",
        mode: gen.mode,
        prompt: gen.prompt,
        negative: gen.negative,
        width: gen.width,
        height: gen.height,
        seed: gen.seed,
        params: gen.params,
        rating: gen.rating,
      });
    }
    promoted.push({ filename, folder });
  }
  return { promoted, next: await nextNumber(canonicalRoot) };
}
