import { constants, copyFile, lstat, mkdir, readdir, rmdir } from "@toonflow/file";
import { join } from "node:path";
import { validatePngName } from "./avatarName";
import { isInternalDir } from "./resources";
import { textFolder } from "./textJobs";

export async function ensureDirectory(dir: string) {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw Object.assign(new Error(`目录不可用 ${dir}`), { status: 400 });
}

export async function isFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function listFolders(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const names = [".", ...entries.filter(entry => entry.isDirectory() && !isInternalDir(entry.name)).map(entry => entry.name)];
  const available = await Promise.all(names.map(name => isFile(join(root, name, "1.png"))));
  return names.filter((_, index) => available[index])
    .sort((a, b) => a.localeCompare(b, "zh", { numeric: true }));
}

export async function nextNumber(root: string): Promise<string> {
  const entries = await readdir(root, { withFileTypes: true });
  let max = 0n;
  for (const entry of entries) {
    if (entry.isDirectory() && /^\d+$/.test(entry.name)) {
      const number = BigInt(entry.name);
      if (number > max) max = number;
    }
  }
  return String(max + 1n);
}

export async function candidatePath(root: string, output: string): Promise<string> {
  const folder = join(root, textFolder);
  validatePngName(output);
  if (!(await lstat(folder)).isDirectory()) throw Object.assign(new Error("候选图路径无效"), { status: 400 });
  const path = join(folder, output);
  if (!(await isFile(path))) throw Object.assign(new Error("候选图文件不存在"), { status: 404 });
  return path;
}

export async function prepareFolder(root: string, source: string, signal?: AbortSignal): Promise<string> {
  const path = await candidatePath(root, source);
  let number = BigInt(await nextNumber(root));
  // 以 mkdir 的结果为准，兼容同时手动新建的编号文件夹。
  while (true) {
    signal?.throwIfAborted();
    const dir = join(root, String(number));
    try {
      await mkdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      number++;
      continue;
    }
    try {
      signal?.throwIfAborted();
      await copyFile(path, join(dir, "1.png"), constants.COPYFILE_EXCL);
      return String(number);
    } catch (error) {
      await rmdir(dir).catch(() => {});
      throw error;
    }
  }
}
