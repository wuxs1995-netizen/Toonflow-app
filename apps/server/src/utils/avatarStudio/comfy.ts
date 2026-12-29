import { createHash, randomUUID } from "node:crypto";
import { constants, copyFile, link, lstat, open, readFile, unlink, type FileHandle } from "@toonflow/file";
import { extname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { crc32 } from "node:zlib";
import { diagnoseComfyInstance } from "@/utils/comfyWorkflow";
import { validateMp4Name, validatePngName } from "./avatarName";
import { imageMime } from "./resources";
import type { BatchReference, ComfyDevice, ComfyStatus, WorkflowParams } from "./types";
import { buildWorkflow, defaults, h3Models, saveNode } from "./workflows";

export { defaults };

export function validPng(png: Uint8Array, width?: number, height?: number): boolean {
  const buf = Buffer.isBuffer(png) ? png : Buffer.from(png);
  if (buf.length < 45 || buf.toString("hex", 0, 8) !== "89504e470d0a1a0a"
    || buf.readUInt32BE(8) !== 13 || buf.toString("ascii", 12, 16) !== "IHDR") return false;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (!w || !h || (width !== undefined && w !== width) || (height !== undefined && h !== height)) return false;

  let hasData = false;
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const end = offset + 8 + size;
    if (end + 4 > buf.length || crc32(buf.subarray(offset + 4, end)) !== buf.readUInt32BE(end)) {
      return false;
    }
    if (type === "IDAT" && size > 0) hasData = true;
    if (type === "IEND") return hasData && size === 0 && end + 4 === buf.length;
    offset = end + 4;
  }
  return false;
}

export async function readPngMetadata(filePath: string) {
  const buf = Buffer.from(await readFile(filePath));
  if (buf.length < 33 || buf.toString("hex", 0, 8) !== "89504e470d0a1a0a") return null;
  let width: number | null = null;
  let height: number | null = null;
  const texts: Record<string, string> = {};
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd + 4 > buf.length) break;
    if (type === "IHDR" && size >= 8) {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
    } else if (type === "tEXt" && size > 0 && size < 512_000) {
      const chunk = buf.subarray(dataStart, dataEnd);
      const sep = chunk.indexOf(0);
      if (sep > 0) {
        const key = chunk.toString("latin1", 0, sep);
        const val = chunk.toString("utf8", sep + 1);
        texts[key] = val;
      }
    } else if (type === "iTXt" && size > 0 && size < 512_000) {
      const chunk = buf.subarray(dataStart, dataEnd);
      const sep1 = chunk.indexOf(0);
      if (sep1 > 0 && sep1 + 2 < chunk.length && chunk[sep1 + 1] === 0) {
        const key = chunk.toString("latin1", 0, sep1);
        const sep2 = chunk.indexOf(0, sep1 + 3);
        if (sep2 >= 0) {
          const sep3 = chunk.indexOf(0, sep2 + 1);
          if (sep3 >= 0) texts[key] = chunk.toString("utf8", sep3 + 1);
        }
      }
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  let extractedPrompt: string | null = null;
  let extractedNegative: string | null = null;
  let extractedSeed: number | null = null;
  let extractedMode: string | null = null;
  if (texts.prompt) {
    try {
      const graph = JSON.parse(texts.prompt) as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>;
      for (const node of Object.values(graph)) {
        if (!node || typeof node !== "object") continue;
        if (node.class_type === "TextEncodeQwenImage21") {
          extractedMode = "qwen";
          if (typeof node.inputs?.prompt === "string") extractedPrompt = node.inputs.prompt;
          if (typeof node.inputs?.negative_prompt === "string") extractedNegative = node.inputs.negative_prompt;
        } else if (node.class_type === "CLIPTextEncode" && typeof node.inputs?.text === "string" && !extractedPrompt) {
          extractedPrompt = node.inputs.text;
          extractedMode = extractedMode ?? "krea";
        }
        if (extractedSeed === null) {
          if (Number.isSafeInteger(node.inputs?.noise_seed)) extractedSeed = node.inputs!.noise_seed as number;
          else if (Number.isSafeInteger(node.inputs?.seed)) extractedSeed = node.inputs!.seed as number;
        }
      }
    } catch {
      // 忽略无法解析的 prompt 块
    }
  }
  return {
    width,
    height,
    prompt: extractedPrompt,
    negative: extractedNegative,
    seed: extractedSeed,
    mode: extractedMode,
  };
}

async function publish(temp: string, destination: string) {
  try {
    await link(temp, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "";
    if (!["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM", "EXDEV", "EISDIR"].includes(code)) throw error;
    await copyFile(temp, destination, constants.COPYFILE_EXCL);
  }
}

// 只读取顶层 box 的头部，跳过媒体数据，检查 FFmpeg 输出是否被截断。
async function validMp4(file: FileHandle, length: number, signal?: AbortSignal): Promise<boolean> {
  const header = Buffer.alloc(16);
  let hasMovie = false;
  let hasData = false;
  let offset = 0;
  for (let boxes = 0; offset < length; boxes++) {
    signal?.throwIfAborted();
    if (boxes >= 10000) return false;
    const { bytesRead } = await file.read(header, 0, header.length, offset);
    if (bytesRead < 8) return false;
    const type = header.toString("latin1", 4, 8);
    let size = header.readUInt32BE(0);
    const headerSize = size === 1 ? 16 : 8;
    if (bytesRead < headerSize) return false;
    if (size === 1) size = Number(header.readBigUInt64BE(8));
    else if (size === 0) size = length - offset;
    if (size < headerSize || size > length - offset) return false;
    if (offset === 0 && (type !== "ftyp" || size < headerSize + 8)) return false;
    if (type === "moov" && size >= headerSize + 8) hasMovie = true;
    if (type === "mdat" && size > headerSize) hasData = true;
    offset += size;
  }
  return hasMovie && hasData;
}

async function writeVideo(file: FileHandle, response: Response, signal?: AbortSignal) {
  const maxBytes = 1024 ** 3;
  if (!response.body) throw new Error("下载的视频为空");
  let length = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("下载的视频超过 1 GB");
      await file.writeFile(value, { signal });
    }
  } finally {
    reader.releaseLock();
  }
  const expected = response.headers.get("content-length");
  if ((expected !== null && !response.headers.has("content-encoding") && length !== Number(expected))
    || !(await validMp4(file, length, signal))) {
    throw new Error("下载结果不是完整的 MP4 视频");
  }
}

async function saveMedia(
  dir: string,
  output: string | undefined,
  signal: AbortSignal | undefined,
  write: (file: FileHandle) => Promise<void>,
): Promise<string> {
  signal?.throwIfAborted();
  const temp = join(dir, `${randomUUID()}.tmp`);
  const file = await open(temp, "wx+");
  try {
    try {
      await write(file);
    } finally {
      await file.close();
    }
    let filename = output ?? "头像.png";
    for (let index = 2; ; index++) {
      signal?.throwIfAborted();
      try {
        await publish(temp, join(dir, filename));
        return filename;
      } catch (error) {
        if (!output || (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const ext = extname(output);
        filename = `${output.slice(0, -ext.length)}_${index}${ext}`;
      }
    }
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export interface GenerateSettings {
  mode?: string;
  prompt: string;
  negative?: string;
  width?: number;
  height?: number;
  seed?: number;
  reference?: string;
  extraReferences?: BatchReference[];
  resolvedReferences?: BatchReference[];
  params?: WorkflowParams;
}

export interface GenerateOptions {
  signal?: AbortSignal;
  onPreview?: (png: Buffer) => void;
  onSubmitted?: (promptId: string, meta: { seed: number; params: WorkflowParams }) => void;
  onPhase?: (phase: "uploading" | "queued_comfy" | "downloading") => void;
  uploadCache?: Map<string, string>;
  detailed?: boolean;
}

export interface GenerateResult {
  filename: string;
  seed: number;
  params: WorkflowParams;
  promptId: string;
}

export type ComfyClient = ReturnType<typeof createComfyClient>;

export function createComfyClient({
  server,
  fetchImpl = fetch,
  pollIntervalMs = 2000,
  onStatus,
  onProgress,
  onLatentPreview,
  beforeBuildWorkflow,
}: {
  server: string;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
  onStatus?: (status: ComfyStatus) => void;
  onProgress?: (progress: { promptId: string | null; node: string | null; step: number; maxSteps: number }) => void;
  onLatentPreview?: (preview: { promptId: string | null; dataUrl: string }) => void;
  beforeBuildWorkflow?: () => Promise<void>;
}) {
  let base = server.replace(/\/+$/, "");
  const clientId = randomUUID();
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let monitoring = false;
  let closed = false;
  let lastPreviewAt = 0;
  let sharedUploads = new WeakMap<BatchReference[], string[]>();
  let h3ModelCache: {
    server: string;
    result: { missing: string[]; paths: Record<string, string>; scheduler: string };
    expires: number;
  } | undefined;

  const live: ComfyStatus = {
    server: base,
    connected: false,
    queueRemaining: 0,
    currentPromptId: null,
    currentNode: null,
    step: 0,
    maxSteps: 0,
    devices: [],
    lastError: null,
  };

  function emitStatus() {
    onStatus?.({ ...live, devices: [...live.devices] });
  }

  async function request(path: string, { signal, timeoutMs = 60_000, ...options }: RequestInit & { timeoutMs?: number } = {}) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetchImpl(base + path, {
      ...options,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      const details = (await response.text()).slice(0, 800);
      throw new Error(`${path} HTTP ${response.status} ${details}`);
    }
    return response;
  }

  async function checkQueue({ signal }: { signal?: AbortSignal } = {}) {
    const response = await request("/queue", { signal });
    const queue = (await response.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
    if (!Array.isArray(queue?.queue_running)) throw new Error("请检查 ComfyUI 地址");
    return queue;
  }

  async function checkH3Models({ signal, refresh = false }: { signal?: AbortSignal; refresh?: boolean } = {}) {
    const currentServer = base;
    if (!refresh && h3ModelCache?.server === currentServer && Date.now() < h3ModelCache.expires) {
      return h3ModelCache.result;
    }
    const loaders = [...new Set(h3Models.map(m => m.loader))];
    const [schemas, schedulerSchema] = await Promise.all([
      Promise.all(loaders.map(async loader => {
        const response = await request(`/object_info/${loader}`, { signal, timeoutMs: 12_000 });
        const data = (await response.json()) as Record<string, { input?: { required?: Record<string, unknown[]> } }>;
        return data[loader]?.input?.required;
      })),
      request("/object_info/BasicScheduler", { signal, timeoutMs: 12_000 })
        .then(r => r.json() as Promise<Record<string, { input?: { required?: Record<string, unknown[]> } }>>)
        .then(data => data.BasicScheduler?.input?.required?.scheduler)
        .catch(() => undefined),
    ]);
    if (currentServer !== base) throw new Error("检查期间 ComfyUI 地址已变更，请重试");
    const paths: Record<string, string> = {};
    const missing: string[] = [];
    for (const { id, loader, field, filename } of h3Models) {
      const spec = schemas[loaders.indexOf(loader)]?.[field];
      const files = Array.isArray(spec?.[0])
        ? (spec[0] as string[])
        : (spec?.[1] as { options?: string[] } | undefined)?.options;
      if (!Array.isArray(files)) throw new Error(`ComfyUI 未返回 ${loader} 模型列表`);
      const match = files.includes(filename) ? filename : files.find(path => path.split(/[\\/]/).at(-1) === filename);
      if (match) paths[id] = match;
      else missing.push(filename);
    }
    const schedulerOptions = Array.isArray(schedulerSchema?.[0])
      ? (schedulerSchema[0] as string[])
      : (schedulerSchema?.[1] as { options?: string[] } | undefined)?.options;
    // 优先沿用原工作流的 beta57；若 ComfyUI 未安装对应调度器扩展，自动回退至内置 beta。
    const scheduler = Array.isArray(schedulerOptions) && schedulerOptions.length
      ? (schedulerOptions.includes("beta57")
        ? "beta57"
        : schedulerOptions.includes("beta")
          ? "beta"
          : schedulerOptions[0]!)
      : "beta";
    const result = { missing, paths, scheduler };
    h3ModelCache = { server: currentServer, result, expires: Date.now() + (missing.length ? 5000 : 60_000) };
    return result;
  }

  async function testConnection() {
    if (fetchImpl === fetch) {
      const result = await diagnoseComfyInstance(base);
      if (!result.online) {
        return {
          ok: false as const,
          server: base,
          error: result.error || "无法连接 ComfyUI",
        };
      }
      const devices: ComfyDevice[] = (result.system?.devices ?? []).map(d => ({
        name: d.name,
        type: d.type,
        vramTotal: d.vramTotalMb ? d.vramTotalMb * 1024 * 1024 : undefined,
        vramFree: d.vramFreeMb ? d.vramFreeMb * 1024 * 1024 : undefined,
      }));
      live.devices = devices;
      live.queueRemaining = result.queueRunning + result.queuePending;
      live.lastError = null;
      return {
        ok: true as const,
        server: base,
        queueRunning: result.queueRunning,
        queuePending: result.queuePending,
        devices,
      };
    }
    try {
      const [queueRes, statsRes] = await Promise.all([
        request("/queue", { timeoutMs: 5000 }),
        request("/system_stats", { timeoutMs: 5000 }).catch(() => null),
      ]);
      const queue = (await queueRes.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
      if (!Array.isArray(queue?.queue_running)) throw new Error("返回格式不是 ComfyUI");
      const stats = statsRes
        ? (await statsRes.json().catch(() => null)) as { devices?: { name: string; type: string; vram_total?: number; vram_free?: number }[] } | null
        : null;
      const devices: ComfyDevice[] = Array.isArray(stats?.devices)
        ? stats.devices.map(d => ({
            name: d.name,
            type: d.type,
            vramTotal: d.vram_total,
            vramFree: d.vram_free,
          }))
        : [];
      live.devices = devices;
      live.queueRemaining = (queue.queue_running?.length ?? 0) + (queue.queue_pending?.length ?? 0);
      live.lastError = null;
      return {
        ok: true as const,
        server: base,
        queueRunning: queue.queue_running?.length ?? 0,
        queuePending: queue.queue_pending?.length ?? 0,
        devices,
      };
    } catch (error) {
      return {
        ok: false as const,
        server: base,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async function cancelPrompt(promptId: string) {
    if (!promptId) return;
    try {
      await request("/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delete: [promptId] }),
        timeoutMs: 5000,
      }).catch(() => {});
      const queue = await checkQueue().catch(() => null);
      const isRunning = Boolean(
        live.currentPromptId === promptId
        || queue?.queue_running?.some(entry => Array.isArray(entry) && entry[1] === promptId),
      );
      if (isRunning) {
        await request("/interrupt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt_id: promptId }),
          timeoutMs: 5000,
        }).catch(() => {});
      }
    } catch {
      // 尽力中断，不抛出新错误
    }
  }

  function handleWsMessage(data: unknown) {
    if (typeof data === "string") {
      let msg: { type?: string; data?: Record<string, any> };
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      const type = msg.type;
      const payload = msg.data || {};
      if (type === "status") {
        live.queueRemaining = payload.status?.exec_info?.queue_remaining ?? live.queueRemaining;
        emitStatus();
      } else if (type === "execution_start") {
        live.currentPromptId = payload.prompt_id ?? null;
        live.step = 0;
        live.maxSteps = 0;
        emitStatus();
      } else if (type === "executing") {
        if (payload.node === null) {
          live.currentPromptId = null;
          live.currentNode = null;
          live.step = 0;
          live.maxSteps = 0;
        } else {
          live.currentPromptId = payload.prompt_id ?? live.currentPromptId;
          live.currentNode = payload.node ?? null;
        }
        emitStatus();
      } else if (type === "progress") {
        live.currentPromptId = payload.prompt_id ?? live.currentPromptId;
        live.currentNode = payload.node ?? live.currentNode;
        live.step = Number(payload.value) || 0;
        live.maxSteps = Number(payload.max) || 0;
        onProgress?.({
          promptId: live.currentPromptId,
          node: live.currentNode,
          step: live.step,
          maxSteps: live.maxSteps,
        });
      } else if (type === "execution_error") {
        live.currentPromptId = null;
        live.currentNode = null;
        live.step = 0;
        live.maxSteps = 0;
        emitStatus();
      }
      return;
    }

    if (!onLatentPreview) return;
    const now = Date.now();
    if (now - lastPreviewAt < 450) return;
    const toBuf = data instanceof Blob
      ? data.arrayBuffer().then(ab => Buffer.from(ab))
      : data instanceof ArrayBuffer
        ? Promise.resolve(Buffer.from(data))
        : ArrayBuffer.isView(data)
          ? Promise.resolve(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
          : null;
    if (!toBuf) return;
    void toBuf.then(buf => {
      if (buf.length <= 16) return;
      const eventType = buf.readUInt32BE(0);
      const imageType = buf.readUInt32BE(4);
      if (eventType !== 1) return;
      const mime = imageType === 2 ? "image/png" : "image/jpeg";
      const b64 = buf.subarray(8).toString("base64");
      lastPreviewAt = Date.now();
      onLatentPreview({
        promptId: live.currentPromptId,
        dataUrl: `data:${mime};base64,${b64}`,
      });
    }).catch(() => {});
  }

  function connectWs(backoffMs = 2000) {
    if (!monitoring || closed || typeof WebSocket !== "function") return;
    const wsUrl = `${base.replace(/^http/i, "ws")}/ws?clientId=${encodeURIComponent(clientId)}`;
    try {
      const socket = new WebSocket(wsUrl);
      socket.binaryType = "arraybuffer";
      ws = socket;

      socket.addEventListener("open", () => {
        if (ws !== socket) return;
        live.connected = true;
        live.lastError = null;
        backoffMs = 2000;
        void testConnection().then(() => emitStatus()).catch(() => emitStatus());
      });
      socket.addEventListener("message", event => {
        if (ws !== socket) return;
        handleWsMessage(event.data);
      });
      socket.addEventListener("error", () => {
        if (ws !== socket) return;
        live.lastError = "无法连接到 ComfyUI";
      });
      socket.addEventListener("close", () => {
        if (ws !== socket) return;
        ws = null;
        live.connected = false;
        live.currentNode = null;
        live.step = 0;
        live.maxSteps = 0;
        emitStatus();
        if (monitoring && !closed) {
          const nextBackoff = Math.min(10_000, Math.round(backoffMs * 1.5));
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connectWs(nextBackoff);
          }, backoffMs);
          reconnectTimer.unref?.();
        }
      });
    } catch {
      live.connected = false;
      emitStatus();
    }
  }

  function startMonitor() {
    if (closed || monitoring) return;
    monitoring = true;
    connectWs(2000);
  }

  function stopMonitor() {
    monitoring = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      const current = ws;
      ws = null;
      try {
        current.close();
      } catch {
        // 忽略关闭错误
      }
    }
    live.connected = false;
  }

  function setServer(nextServer: string) {
    const normalized = nextServer.replace(/\/+$/, "");
    if (normalized === base) return;
    base = normalized;
    sharedUploads = new WeakMap();
    h3ModelCache = undefined;
    live.server = base;
    if (monitoring) {
      stopMonitor();
      startMonitor();
    }
  }

  async function uploadImage(
    filename: string,
    input: Uint8Array,
    type: string,
    signal?: AbortSignal,
    uploadCache?: Map<string, string>,
  ): Promise<string> {
    const cache = sharedUploads;
    const hash = createHash("sha256").update(input).digest("hex").slice(0, 16);
    const cacheKey = `${base}:${hash}${extname(filename).toLowerCase()}`;
    const cached = uploadCache?.get(cacheKey);
    if (cached) return cached;
    const stableName = `studio_ref_${hash}${extname(filename).toLowerCase()}`;
    const form = new FormData();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    form.append("image", new Blob([copy], { type }), stableName);
    form.append("overwrite", "true");
    const response = await request("/upload/image", { method: "POST", body: form, signal });
    const upload = (await response.json()) as { name?: string; subfolder?: string };
    if (cache !== sharedUploads) throw new Error("上传期间 ComfyUI 地址已变更，请重试");
    if (!upload?.name) throw new Error("上传未返回文件名");
    const remoteName = [upload.subfolder, upload.name].filter(Boolean).join("/");
    uploadCache?.set(cacheKey, remoteName);
    return remoteName;
  }

  async function uploadReferences(
    dir: string,
    settings: GenerateSettings,
    signal?: AbortSignal,
    uploadCache?: Map<string, string>,
  ): Promise<string[]> {
    if (settings.resolvedReferences?.length) {
      const maxRefs = settings.mode === "h3" ? 9 : 3;
      if (settings.resolvedReferences.length > maxRefs) {
        throw new Error(`${settings.mode === "h3" ? "H3" : "Qwen"} 最多支持 ${maxRefs} 张参考图`);
      }
      const uploaded: string[] = [];
      for (const ref of settings.resolvedReferences) {
        const mime = imageMime(ref.filename);
        if (!mime || !(ref.bytes instanceof Uint8Array) || !ref.bytes.length) throw new Error("参考图无效");
        uploaded.push(await uploadImage(ref.filename, ref.bytes, mime, signal, uploadCache));
      }
      return uploaded;
    }
    const extras = settings.mode === "qwen" ? (settings.extraReferences ?? []) : [];
    if (!Array.isArray(extras) || extras.length > 2) throw new Error("最多可上传 2 张共用参考图");
    const filename = settings.reference ?? "1.png";
    const type = imageMime(filename);
    if (!type) throw new Error("参考图文件名或格式无效");
    const path = join(dir, filename);
    if (!(await lstat(path)).isFile()) throw new Error("参考图不可用");
    const input = await readFile(path, { signal });
    const primary = await uploadImage(filename, input, type, signal, uploadCache);
    if (!extras.length) return [primary];

    let uploaded = sharedUploads.get(extras);
    if (!uploaded) {
      uploaded = [];
      for (const extra of extras) {
        const mime = imageMime(extra.filename);
        if (!mime || !(extra.bytes instanceof Uint8Array) || !extra.bytes.length) throw new Error("共用参考图无效");
        uploaded.push(await uploadImage(extra.filename, extra.bytes, mime, signal, uploadCache));
      }
      sharedUploads.set(extras, uploaded);
    }
    return [primary, ...uploaded];
  }

  async function waitForOutput(id: string, nodeId: string, isVideo: boolean, signal?: AbortSignal) {
    const deadline = Date.now() + 60 * 60 * 1000;
    while (Date.now() < deadline) {
      await delay(pollIntervalMs, undefined, { signal });
      const response = await request(`/history/${encodeURIComponent(id)}`, { signal });
      const history = (await response.json()) as Record<string, any>;
      const job = history[id];
      if (!job) continue;
      const error = job.status?.messages?.find(
        ([type]: [string]) => type === "execution_error" || type === "execution_interrupted",
      );
      if (error || job.status?.status_str === "error") {
        throw new Error(error?.[1]?.exception_message || "ComfyUI 任务失败或已中断");
      }
      const result = job.outputs?.[nodeId];
      if (isVideo) {
        for (const list of [result?.gifs, result?.videos, result?.images]) {
          if (!Array.isArray(list)) continue;
          const video = list.find((item: any) => typeof item?.filename === "string" && /\.mp4$/i.test(item.filename));
          if (video) return video as { filename: string; subfolder?: string; type?: string };
        }
        throw new Error("任务已结束，保存节点没有返回 MP4 视频");
      }
      if (result?.images?.[0]?.filename) return result.images[0] as { filename: string; subfolder?: string; type?: string };
      throw new Error("任务已结束，保存节点没有返回图片");
    }
    throw new Error(`等待超过一小时，请在 ComfyUI 中检查任务 ${id}`);
  }

  async function generate(
    dir: string,
    settings: GenerateSettings = defaults,
    output?: string,
    { signal, onPreview, onSubmitted, onPhase, uploadCache, detailed = false }: GenerateOptions = {},
  ): Promise<string | GenerateResult> {
    signal?.throwIfAborted();
    const isVideo = settings.mode === "h3";
    if (output != null) {
      if (isVideo) validateMp4Name(output);
      else validatePngName(output);
    }
    if (!(await lstat(dir)).isDirectory()) throw new Error("输出目录不可用");
    const models = isVideo ? await checkH3Models({ signal }) : null;
    if (models?.missing.length) throw new Error(`ComfyUI 缺少 H3 模型：${models.missing.join("、")}`);
    let references: string[] | undefined;
    if (settings.mode !== "krea") {
      onPhase?.("uploading");
      references = await uploadReferences(dir, settings, signal, uploadCache);
    }
    if (beforeBuildWorkflow) {
      await beforeBuildWorkflow().catch(() => {});
    }
    const { prompt, width, height, seed, params, saveNode: nodeId = saveNode } = buildWorkflow(settings, references);
    if (models) {
      for (const { id, field } of h3Models) prompt[id]!.inputs[field] = models.paths[id];
      if (prompt["22:7"]?.inputs && models.scheduler) {
        prompt["22:7"].inputs.scheduler = models.scheduler;
      }
    }
    onPhase?.("queued_comfy");
    const response = await request("/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, client_id: clientId }),
      signal,
    });
    const { prompt_id: id } = (await response.json()) as { prompt_id?: string };
    if (!id) throw new Error("提交未返回任务编号");
    onSubmitted?.(id, { seed, params });

    let media: { filename: string; subfolder?: string; type?: string };
    try {
      media = await waitForOutput(id, nodeId, isVideo, signal);
    } catch (error) {
      if (signal?.aborted) await cancelPrompt(id);
      throw error;
    }

    onPhase?.("downloading");
    const { filename, subfolder = "", type = "output" } = media;
    const query = new URLSearchParams({ filename, subfolder, type });
    const download = await request(`/view?${query}`, { signal, timeoutMs: isVideo ? 300_000 : 60_000 });
    let saved: string;
    if (isVideo) {
      saved = await saveMedia(dir, output ?? "视频.mp4", signal, file => writeVideo(file, download, signal));
    } else {
      const png = Buffer.from(await download.arrayBuffer());
      if (!validPng(png, width, height)) throw new Error(`下载结果不是完整的 ${width}×${height} PNG`);
      saved = await saveMedia(dir, output, signal, async file => { await file.writeFile(png, { signal }); });
      onPreview?.(png);
    }
    return detailed ? { filename: saved, seed, params, promptId: id } : saved;
  }

  return {
    generate,
    checkQueue,
    checkH3Models,
    cancelPrompt,
    testConnection,
    startMonitor,
    stopMonitor,
    setServer,
    getStatus: (): ComfyStatus => ({ ...live, devices: [...live.devices] }),
    close() {
      closed = true;
      stopMonitor();
    },
  };
}
