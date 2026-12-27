import { mkdir } from "@toonflow/file";
import { join } from "node:path";
import { defaultName, outputName, videoName } from "./avatarName";
import { sizes } from "./config";
import { resolveFolderDir, resourcePath, trashDirName, validName } from "./resources";
import { textFolder, textJobs } from "./textJobs";
import type { BatchJobInput, BatchMode, JobReferenceSpec, ScannedFolder } from "./types";
import { normalizeParams, workflowSchemas } from "./workflows";
import { ensureDirectory, listFolders } from "./workspace";

export class ConflictError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export function validatePrompt({ prompt, negative }: { prompt: unknown; negative: unknown }) {
  if (typeof prompt !== "string" || !prompt.trim() || typeof negative !== "string") {
    throw Object.assign(new Error("请输入提示词"), { status: 400 });
  }
}

function validateSeed(seed: unknown): number | null {
  if (seed === undefined || seed === null || seed === "") return null;
  const n = Number(seed);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw Object.assign(new Error("seed 必须是 0 至 9007199254740991 的整数"), { status: 400 });
  }
  return n;
}

function validateVariations(value: unknown): number {
  if (value === undefined || value === null) return 1;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 8) {
    throw Object.assign(new Error("单张抽数（variations）需为 1 至 8 的整数"), { status: 400 });
  }
  return n;
}

function editSettings(data: Record<string, any>, mode: "qwen" | "h3" = "qwen") {
  validatePrompt({ prompt: data.prompt, negative: data.negative ?? "" });
  const video = mode === "h3";
  const allowedSizes = video ? workflowSchemas.h3.sizes! : sizes;
  const [defaultWidth, defaultHeight] = video ? allowedSizes[0]! : [1024, 1024];
  const width = data.width ?? defaultWidth;
  const height = data.height ?? defaultHeight;
  if (!allowedSizes.some(([w, h]) => width === w && height === h)) {
    throw Object.assign(new Error("请选择有效的输出尺寸"), { status: 400 });
  }
  return {
    prompt: data.prompt as string,
    negative: video ? "" : ((data.negative ?? "") as string),
    width: Number(width),
    height: Number(height),
    seed: validateSeed(data.seed),
    variations: validateVariations(data.variations),
    params: normalizeParams(mode, data.params),
  };
}

function formatTimestamp(date: Date): string {
  return date.toLocaleString("sv-SE", { hour12: false }).replaceAll(":", "-");
}

function renderSubfolderName(template: unknown, date: Date): string {
  const raw = typeof template === "string" && template.trim() ? template.trim() : "分镜_{时间}";
  const rendered = raw.replaceAll("{时间}", formatTimestamp(date)).trim();
  if (!validName(rendered) || rendered === trashDirName || rendered.length > 100) {
    throw Object.assign(new Error("分镜文件夹名称无效，请勿包含路径或特殊符号"), { status: 400 });
  }
  return rendered;
}

async function createUniqueSubfolder(parentDir: string, baseName: string): Promise<string> {
  for (let index = 1; index < 1000; index++) {
    const candidate = index === 1 ? baseName : `${baseName}_${index}`;
    try {
      await mkdir(join(parentDir, candidate));
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Object.assign(new Error("无法创建分镜文件夹，请更换文件夹名称"), { status: 409 });
}

interface RawReferenceInput {
  kind: "workspace" | "upload";
  folder?: string;
  filename?: string;
  uploadKey?: string;
}

async function resolveStoryboardRefs(
  root: string,
  rawRefs: unknown,
  uploadedAssetsMap: Map<string, { id: string; filename: string }>,
  label: string,
): Promise<JobReferenceSpec[]> {
  if (!Array.isArray(rawRefs)) return [];
  if (rawRefs.length > 3) {
    throw Object.assign(new Error(`${label}最多只能选择 3 张参考图`), { status: 400 });
  }
  const out: JobReferenceSpec[] = [];
  for (const item of rawRefs as RawReferenceInput[]) {
    if (!item || typeof item !== "object") {
      throw Object.assign(new Error(`${label}参考图参数无效`), { status: 400 });
    }
    if (item.kind === "workspace") {
      if (typeof item.folder !== "string" || typeof item.filename !== "string" || !item.filename.trim()) {
        throw Object.assign(new Error(`${label}工作区参考图路径无效`), { status: 400 });
      }
      await resourcePath(root, item.folder, item.filename);
      out.push({ kind: "workspace", folder: item.folder, filename: item.filename });
    } else if (item.kind === "upload") {
      if (typeof item.uploadKey !== "string" || !item.uploadKey) {
        throw Object.assign(new Error(`${label}上传参考图标识缺失`), { status: 400 });
      }
      const asset = uploadedAssetsMap.get(item.uploadKey);
      if (!asset) {
        throw Object.assign(new Error(`${label}引用的上传参考图不存在，请重新选择`), { status: 400 });
      }
      out.push({ kind: "upload", assetId: asset.id, filename: asset.filename });
    } else {
      throw Object.assign(new Error(`${label}不支持的参考图来源`), { status: 400 });
    }
  }
  return out;
}

export async function buildBatchJobs(
  root: string,
  data: Record<string, any>,
  scan: { root: string; folders: ScannedFolder[] } | null,
  uploadedAssetsMap: Map<string, { id: string; filename: string }> = new Map(),
): Promise<{ mode: BatchMode; jobs: BatchJobInput[]; outputFolder?: string }> {
  const mode = (data.mode ?? (Array.isArray(data) ? "krea" : "qwen")) as BatchMode;

  if (mode === "storyboard") {
    const rawShots = Array.isArray(data.shots) ? data.shots : [];
    if (!rawShots.length || rawShots.length > 100) {
      throw Object.assign(new Error("请至少填写 1 条（最多 100 条）分镜提示词"), { status: 400 });
    }
    const defaultWidth = Number(data.width ?? 1280);
    const defaultHeight = Number(data.height ?? 720);
    if (!sizes.some(([w, h]) => defaultWidth === w && defaultHeight === h)) {
      throw Object.assign(new Error("请选择有效的输出尺寸"), { status: 400 });
    }
    const negative = typeof data.negative === "string" ? data.negative : "";
    const baseSeed = validateSeed(data.seed);
    const params = normalizeParams("qwen", data.params);
    const parentFolder = typeof data.parentFolder === "string" && data.parentFolder.trim()
      ? data.parentFolder.trim()
      : ".";
    const parentDir = await resolveFolderDir(root, parentFolder);
    const date = new Date();
    const baseSubfolder = renderSubfolderName(data.subfolderName, date);
    const sharedRefs = await resolveStoryboardRefs(root, data.sharedReferences ?? [], uploadedAssetsMap, "整组共用");

    const pad = rawShots.length >= 100 ? 3 : 2;
    const preparedShots: {
      seqLabel: string;
      prompt: string;
      width: number;
      height: number;
      seed: number | null;
      filenameTemplate?: string;
      references: JobReferenceSpec[];
    }[] = [];

    for (let idx = 0; idx < rawShots.length; idx++) {
      const shot = rawShots[idx] as Record<string, any> | null;
      const seqLabel = String(idx + 1).padStart(pad, "0");
      const label = `第 ${seqLabel} 镜`;
      if (!shot || typeof shot.prompt !== "string" || !shot.prompt.trim()) {
        throw Object.assign(new Error(`${label}：请填写分镜提示词`), { status: 400 });
      }
      const w = shot.width !== undefined && shot.width !== null ? Number(shot.width) : defaultWidth;
      const h = shot.height !== undefined && shot.height !== null ? Number(shot.height) : defaultHeight;
      if (!sizes.some(([aw, ah]) => w === aw && h === ah)) {
        throw Object.assign(new Error(`${label}：请选择有效的输出尺寸`), { status: 400 });
      }
      const ownRefs = Array.isArray(shot.references) && shot.references.length
        ? await resolveStoryboardRefs(root, shot.references, uploadedAssetsMap, label)
        : sharedRefs;
      if (!ownRefs.length) {
        throw Object.assign(new Error(`${label}：请至少指定 1 张参考图（整组共用或本镜单独指定）`), { status: 400 });
      }
      const shotSeed = shot.seed !== undefined && shot.seed !== null && shot.seed !== ""
        ? validateSeed(shot.seed)
        : baseSeed !== null
          ? validateSeed(baseSeed + idx)
          : null;
      const filenameTemplate = typeof shot.filename === "string" && shot.filename.trim()
        ? shot.filename.trim()
        : undefined;
      if (filenameTemplate) {
        outputName(filenameTemplate.replaceAll("{序号}", seqLabel), baseSubfolder, date);
      }
      preparedShots.push({
        seqLabel,
        prompt: shot.prompt.trim(),
        width: w,
        height: h,
        seed: shotSeed,
        filenameTemplate,
        references: ownRefs,
      });
    }

    const actualSubfolder = await createUniqueSubfolder(parentDir, baseSubfolder);
    const outputFolder = parentFolder === "." ? actualSubfolder : `${parentFolder}/${actualSubfolder}`;

    const jobs: BatchJobInput[] = preparedShots.map(item => {
      const outFile = item.filenameTemplate
        ? outputName(item.filenameTemplate.replaceAll("{序号}", item.seqLabel), outputFolder, date)
        : `${item.seqLabel}.png`;
      const primaryRef = item.references[0]!;
      const refDisplay = primaryRef.kind === "workspace"
        ? (primaryRef.folder === "." ? primaryRef.filename : `${primaryRef.folder}/${primaryRef.filename}`)
        : primaryRef.filename;
      return {
        name: `第 ${item.seqLabel} 镜`,
        folder: outputFolder,
        referenceFile: refDisplay,
        references: item.references,
        sourceFile: null,
        outputFile: outFile,
        width: item.width,
        height: item.height,
        prompt: item.prompt,
        negative,
        seed: item.seed,
        params,
      };
    });
    return { mode: "storyboard", jobs, outputFolder };
  }

  if (mode === "krea") {
    const rawEntries = Array.isArray(data) ? data : data.jobs;
    const variations = validateVariations(data.variations);
    const baseSeed = validateSeed(data.seed);
    const params = normalizeParams("krea", data.params);
    const targetFolder = typeof data.targetFolder === "string" && data.targetFolder.trim()
      ? data.targetFolder.trim()
      : null;
    if (targetFolder) {
      await resolveFolderDir(root, targetFolder);
    } else {
      await ensureDirectory(join(root, textFolder));
    }
    const parsed = textJobs(rawEntries, sizes, Array.isArray(data) ? {} : data);
    const destFolder = targetFolder ?? textFolder;
    const expanded: BatchJobInput[] = [];
    for (const job of parsed) {
      for (let v = 0; v < variations; v++) {
        const itemSeed = job.settings.seed !== undefined
          ? job.settings.seed + v
          : baseSeed !== null
            ? baseSeed + expanded.length
            : null;
        const suffixName = variations > 1 ? `${job.name}_v${v + 1}` : job.name;
        expanded.push({
          name: suffixName,
          folder: destFolder,
          referenceFile: null,
          sourceFile: null,
          outputFile: job.output,
          width: job.width,
          height: job.height,
          prompt: job.settings.prompt,
          negative: "",
          seed: itemSeed,
          params,
        });
      }
    }
    return { mode: "krea", jobs: expanded };
  }

  if (mode === "refine") {
    const settings = editSettings(data);
    const files: string[] = Array.isArray(data.filenames) ? data.filenames : [];
    if (!files.length) throw Object.assign(new Error("请先选择要精修的候选图片"), { status: 400 });
    const uniqueFiles = [...new Set(files)];
    for (const file of uniqueFiles) {
      await resourcePath(root, textFolder, file);
    }
    const output = outputName(data.filename ?? "2", textFolder);
    if (output.toLowerCase() === "1.png") {
      throw Object.assign(new Error("1.png 用于存放原图，请另选文件名"), { status: 400 });
    }
    const jobs: BatchJobInput[] = [];
    uniqueFiles.forEach((sourceFile, idx) => {
      const label = String(idx + 1).padStart(3, "0");
      jobs.push({
        name: `${label} · ${sourceFile}`,
        folder: null,
        referenceFile: "1.png",
        sourceFile,
        outputFile: output,
        width: settings.width,
        height: settings.height,
        prompt: settings.prompt,
        negative: settings.negative,
        seed: settings.seed !== null ? settings.seed + idx : null,
        params: settings.params,
      });
    });
    return { mode: "refine", jobs };
  }

  if (mode !== "qwen" && mode !== "h3") {
    throw Object.assign(new Error("未知的生成模式"), { status: 400 });
  }
  const video = mode === "h3";
  if (video && Array.isArray(data.shots)) {
    const rawShots = data.shots;
    if (!rawShots.length || rawShots.length > 100) {
      throw Object.assign(new Error("请至少选择 1 条（最多 100 条）分镜生成视频"), { status: 400 });
    }
    const allowedSizes = workflowSchemas.h3.sizes!;
    const [defaultWidth, defaultHeight] = allowedSizes[0]!;
    const width = Number(data.width ?? defaultWidth);
    const height = Number(data.height ?? defaultHeight);
    if (!allowedSizes.some(([w, h]) => width === w && height === h)) {
      throw Object.assign(new Error("请选择有效的视频尺寸"), { status: 400 });
    }
    const baseSeed = validateSeed(data.seed);
    const baseParams = normalizeParams("h3", data.params);
    const date = new Date();
    const pad = rawShots.length >= 100 ? 3 : 2;
    const jobs: BatchJobInput[] = [];

    for (let idx = 0; idx < rawShots.length; idx++) {
      const shot = rawShots[idx] as Record<string, any> | null;
      const seqLabel = String(idx + 1).padStart(pad, "0");
      const label = `第 ${seqLabel} 镜`;
      if (!shot || typeof shot.prompt !== "string" || !shot.prompt.trim()) {
        throw Object.assign(new Error(`${label}：请填写 H3 视频提示词`), { status: 400 });
      }
      const folder = typeof shot.folder === "string" && shot.folder.trim() ? shot.folder.trim() : "";
      const rawRefFiles = Array.isArray(shot.referenceFiles) && shot.referenceFiles.length
        ? shot.referenceFiles.filter((item: unknown): item is string => typeof item === "string" && Boolean(item.trim())).map(item => item.trim())
        : typeof shot.referenceFile === "string" && shot.referenceFile.trim()
          ? [shot.referenceFile.trim()]
          : [];
      if (!folder || !rawRefFiles.length) {
        throw Object.assign(new Error(`${label}：缺少参考分镜图路径`), { status: 400 });
      }
      if (rawRefFiles.length > 9) {
        throw Object.assign(new Error(`${label}：H3 单条视频最多支持 9 张参考分镜图`), { status: 400 });
      }
      for (const file of rawRefFiles) {
        await resourcePath(root, folder, file);
      }
      const refFile = rawRefFiles[0]!;
      const references: JobReferenceSpec[] | undefined = rawRefFiles.length > 1
        ? rawRefFiles.map(filename => ({ kind: "workspace" as const, folder, filename }))
        : undefined;
      const w = shot.width !== undefined && shot.width !== null ? Number(shot.width) : width;
      const h = shot.height !== undefined && shot.height !== null ? Number(shot.height) : height;
      if (!allowedSizes.some(([aw, ah]) => w === aw && h === ah)) {
        throw Object.assign(new Error(`${label}：请选择有效的视频尺寸`), { status: 400 });
      }
      const shotParams = shot.seconds !== undefined && shot.seconds !== null
        ? normalizeParams("h3", { ...baseParams, seconds: shot.seconds })
        : baseParams;
      const defaultStem = rawRefFiles.length > 1
        ? `分镜合集_${formatTimestamp(date)}`
        : refFile.replace(/\.[^.]+$/, "");
      const outTemplate = typeof shot.filename === "string" && shot.filename.trim()
        ? shot.filename.trim().replaceAll("{序号}", seqLabel)
        : defaultStem;
      const outFile = videoName(outTemplate, folder, date);
      const shotSeed = shot.seed !== undefined && shot.seed !== null && shot.seed !== ""
        ? validateSeed(shot.seed)
        : baseSeed !== null
          ? validateSeed(baseSeed + idx)
          : null;
      jobs.push({
        name: typeof shot.name === "string" && shot.name.trim() ? shot.name.trim() : label,
        folder,
        referenceFile: refFile,
        ...(references ? { references } : {}),
        sourceFile: null,
        outputFile: outFile,
        width: w,
        height: h,
        prompt: shot.prompt.trim(),
        negative: "",
        seed: shotSeed,
        params: shotParams,
      });
    }
    return { mode: "h3", jobs, outputFolder: jobs[0]?.folder ?? undefined };
  }
  const settings = editSettings(data, mode);
  const names = data.names;
  const filename = data.filename ?? (video ? "视频_{时间}" : defaultName);
  if (!Array.isArray(names) || !names.length) {
    throw Object.assign(new Error("请先选择参考图"), { status: 400 });
  }
  const uniqueFolders = [...new Set(names as string[])];
  const explicitRefFolder = typeof data.referenceFolder === "string" && data.referenceFolder.trim()
    ? data.referenceFolder.trim()
    : null;
  const explicitRefName = typeof data.reference === "string" && data.reference.trim()
    ? data.reference.trim()
    : null;

  if (!video && explicitRefFolder && explicitRefName) {
    await resourcePath(root, explicitRefFolder, explicitRefName);
    for (const folder of uniqueFolders) {
      await resolveFolderDir(root, folder);
    }
    const date = new Date();
    const refDisplay = explicitRefFolder === "." ? explicitRefName : `${explicitRefFolder}/${explicitRefName}`;
    const jobs: BatchJobInput[] = [];
    for (const folder of uniqueFolders) {
      const out = outputName(filename, folder, date);
      for (let v = 0; v < settings.variations; v++) {
        jobs.push({
          name: settings.variations > 1 ? `${folder} (#${v + 1})` : folder,
          folder,
          referenceFile: explicitRefFolder === folder ? explicitRefName : refDisplay,
          references: [{ kind: "workspace", folder: explicitRefFolder, filename: explicitRefName }],
          sourceFile: null,
          outputFile: out,
          width: settings.width,
          height: settings.height,
          prompt: settings.prompt,
          negative: settings.negative,
          seed: settings.seed !== null ? validateSeed(settings.seed + jobs.length) : null,
          params: settings.params,
        });
      }
    }
    return { mode, jobs };
  }

  const references = new Map<string, string>();
  if (scan) {
    if (!explicitRefName) {
      throw Object.assign(new Error("请选择参考图文件名"), { status: 400 });
    }
    const target = explicitRefName.toLowerCase();
    for (const { folder, files } of scan.folders) {
      const file = files.find(name => name.toLowerCase() === target);
      if (file) references.set(folder, file);
    }
  } else {
    for (const folder of await listFolders(root)) references.set(folder, "1.png");
  }
  if (uniqueFolders.some(folder => !references.has(folder))) {
    throw Object.assign(new Error("所选目录中找不到对应参考图，请刷新后重试"), { status: 400 });
  }
  const date = new Date();
  const jobs: BatchJobInput[] = [];
  for (const folder of uniqueFolders) {
    const out = video ? videoName(filename, folder, date) : outputName(filename, folder, date);
    const refFile = references.get(folder)!;
    for (let v = 0; v < settings.variations; v++) {
      jobs.push({
        name: settings.variations > 1 ? `${folder} (#${v + 1})` : folder,
        folder,
        referenceFile: refFile,
        sourceFile: null,
        outputFile: out,
        width: settings.width,
        height: settings.height,
        prompt: settings.prompt,
        negative: settings.negative,
        seed: settings.seed !== null ? validateSeed(settings.seed + jobs.length) : null,
        params: settings.params,
      });
    }
  }
  return { mode, jobs };
}
