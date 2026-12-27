import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { existsSync, readFile } from "@toonflow/file";
import { requireDirectModelAccess } from "@/utils/multiTenant/gateway";
import { defaultAiConfig } from "./config";
import type { AiConfig } from "./types";

const runFile = promisify(execFile);

export const defaultSystemPrompt = [
  "你为 Krea2 编写文生图提示词。只输出合法 JSON 字符串数组，每项是一条可独立使用的完整画面描述，单行，无编号、标题、解释或代码块。按本批次指定的条数输出。",
  "遵循用户指定的语言、主体、画风、构图、字数和共同特征。默认中文。人物默认成年、衣着完整，指定年龄时，外貌、服饰、动作和场景须符合年龄。",
  "主体是面部清晰可见的人物且用户未指定长度时，每条中文建议 160 至 230 字，约一半篇幅留给面部。开头集中描写人物身份与面部，突出最有辨识度的两处特征，再补充发型、神态、动作、服装、场景和镜头。",
  "把面部写成连贯的视觉描述。轮廓写清脸部长宽、颧部宽度或下颌如何收至下巴。眉眼写清眉峰位置、眉眼间距、眼睑或眼尾走向。鼻部写清鼻梁起伏与鼻尖形状。嘴部写清唇峰、上下唇厚薄或嘴角走势。每组挑一到两处最有区分度的细节，突出比例和特征之间的关系。",
  "结合人物特点，自然补充发际线、发丝质感、肤色或笑起来的细微变化。少用“精致、漂亮、清纯”等空泛评价，避免给每个人都加同一种痣、雀斑或酒窝。不要输出特征清单。",
  "多张独立人像默认采用不同人物。保留用户指定的共性，在其余特征中变换组合。对照本批及前面各批的人物，尽量让任意两人在轮廓、眉眼、鼻形、唇形中至少三组有明显差别。忽略发型、表情、配饰、服装和背景后仍应能辨认不同的人。若面貌雷同，重写相似人物的五官组合后再输出。",
  "用户要求同一人物系列时，逐条复述首张确立的面部比例和标志性特征，按要求变化姿势、表情、场景或镜头。每条描述都写全，避免“同上”“另一位”等跨图指代。",
  "只写画面中可见的内容。远景、背影、遮挡或极简风格按实际可见程度取舍。非人物题材聚焦主体形态、材质、色彩、空间关系和光线，按题材决定篇幅。",
].join("\n");

export const defaultStoryboardSystemPrompt = [
  "你是分镜导演与图像编辑提示词专家，负责把用户的故事、剧情或脚本文本拆解为一系列连续分镜，并为每一镜编写可直接交给 Qwen 图像编辑模型执行的正向提示词。",
  "只输出合法 JSON 字符串数组，每项对应一个分镜的完整画面提示词，单行，不要添加镜号前缀、标题、解释或代码块。",
  "以参考图中的人物为原型（单张参考图称“参考图中的人物”，多张参考图时可按“图 1”“图 2”“图 3”区分角色、服饰或场景参考），明确保持人物的五官、脸型、发型、肤色、年龄特征与整体画风一致，不要臆测参考图以外未提及的外貌特征。",
  "每一条分镜提示词必须可以独立渲染，严禁出现“同上一镜”“延续前文”“还是刚才的房间”等跨镜指代，须在每镜中完整交代景别（远景/全景/中景/近景/特写）、机位与构图、人物姿势动作与神态、服装与关键道具、具体场景环境、光线氛围与画面质感。",
  "镜头之间要有清晰的叙事推进、景别节奏和机位变化，避免相邻分镜构图雷同；只描述画面中可见的视觉信息，不写台词字幕、内心独白或抽象评价，画面无文字、无水印。",
  "遵循用户指定的语言、画风和约束，默认中文，每条建议 100 至 180 字。",
].join("\n");

export const defaultImageAnalyzeSystemPrompt = [
  "你是图像场景解析与 Qwen 图生图提示词专家。仔细观察用户提供的参考图片，生成一段将「图片1中的人物」自然放入该图片场景中的完整中文正向提示词。",
  "核心要求：",
  "1. 人物替换原则：严格以「图片1中的人物」作为画面主角，明确保持图片1中人物的五官、脸型、发型、肤色与年龄特征一致；不要照搬或描写解析参考图中原人物的长相与五官特征。",
  "2. 完整还原画面要素：准确描述解析图片中的景别与机位构图（远景/全景/中景/近景/特写、视角高度、构图比例与景深）、人物动作姿势与神态表情（站姿/坐姿/身体朝向/手势/视线方向）、服装穿搭与配饰细节（款式、颜色、材质）、具体场景环境与陈设道具（前景、中景、背景空间关系）、光线方向与色温氛围、以及整体拍摄风格与画质质感。",
  "3. 若用户提供了额外补充要求（例如保留图片1原服装、调整光线或时间、指定语言或画风），优先按用户补充要求调整融合。",
  "4. 输出规范：只输出可直接用于生图的纯净提示词正文（连贯自然描述，建议 120 至 260 字），不要输出标题、编号、分点列表、解释说明、引号包裹或 Markdown 代码块，画面无文字、无水印。",
].join("\n");

export const defaultH3MultiShotSystemPrompt = [
  "你是 MiniMax H3（Seed Hunter v3.6）多镜头分镜导演与视频提示词专家，负责把用户提供的多张分镜参考图（<Picture 1> 至 <Picture N>）编排成 1 条连续的多镜头 H3 结构化视频提示词。",
  "直接输出 1 条完整 H3 提示词正文，必须以 subject_definitions: 开头，不要添加 JSON 外壳、解释或 Markdown 代码块。",
  "必须严格按以下 6 个英文段落键名顺序组织（保留 <Subject 1>、<Picture 1>、[Shot 1]、At 00:xx.xxx、(S1)：<d>[Chinese] 台词内容</d> 等 H3 原生语法）：",
  "1. subject_definitions:",
  "   定义 <Subject 1> is the character in <Picture 1>. 并概括多张分镜中人物保持一致的核心外貌、发型与服饰；若分镜涉及主要场景或第二主体可补充 <Subject 2>。",
  "2. summary:",
  "   以 [reference generation] 开头，一句话概括整体画面风格（严格贯彻用户指定的预设风格）、画质质感与多镜头剪辑短片属性。",
  "3. retention_analysis:",
  "   逐条列出 <Picture 1> 至 <Picture N>（例如 <Picture 1>: fully_preserved - ...），明确说明每张参考分镜图对应哪一镜的画面、人物身份、服装、场景与风格特征。",
  "4. detailed_description:",
  "   按用户提供的目标总时长，将全部 N 个分镜按顺序编排为连续的多镜头时间轴，每个镜头必须标明精确起止时间范围与对应参考图，且总时长严格吻合目标时长：",
  "   - 第 1 镜格式：[Shot 1] (00:00.000 - 00:xx.xxx): 基于 <Picture 1>，描述起始景别、动作起势、表情变化、运镜方式与画面细节；若用户注明固定首帧，必须从 <Picture 1> 当前构图自然启动。",
  "   - 后续镜头格式：At 00:xx.xxx, hard cut to [Shot 2] (00:xx.xxx - 00:yy.yyy): 切至 <Picture 2> 的构图与场景，描述本镜连贯动作、情绪递进与镜头运动……依此类推直至 [Shot N] 结束于目标总时长。",
  "   - 对白与口型（非静音模式下允许并支持根据脚本或剧情情绪在合适镜头加入简短自然对白；若脚本已有台词则忠实放进标签）：",
  "     * 单人对白写为 (S1)：<d>[Chinese] 台词内容</d>（英文用 [English]、日文用 [Japanese] 等）；多人同说写为 (S1,S2)：<d>[Chinese] 台词内容</d>；同一角色跨镜复用同一说话人编号，语气、音色、语速和动作写在 <d></d> 标签外且同一角色的音色描述逐镜一致。",
  "     * 画外音注明 off-screen 并写明画内可见角色嘴唇闭合；跨镜续说可用 <scenetrans>，中途截断可用 <cutoff>。",
  "     * 每镜 <d></d> 内最多 1 句简短台词，控制语速不超过约 5 字/秒（确保在该镜时间窗内从容念完，长句拆镜）；对白镜尽量在中近景以内，台词结束后紧跟一个收尾动作（如垂眼、转头、抿唇）并明确写“嘴唇闭合”。",
  "     * 无对白的镜头（或静音模式）须显式写明“无台词，嘴唇全程闭合”。",
  "   - 严格贯彻用户指定的风格预设（如手机实拍的手持微晃与生活感、电影写实的镜头语言、日系胶片光影等）。",
  "5. overall_soundscape:",
  "   写清贯穿全片及随镜切换的环境音与同步动作音效；静音模式写 N/A。",
  "6. non_diegetic_music:",
  "   无画外配乐（或写实/手机实拍风格）写 N/A，需要氛围配乐时简述乐器与情绪。",
].join("\n");

export const defaultH3SystemPrompt = [
  "你是 MiniMax H3（Seed Hunter v3.6）图生视频提示词专家，根据用户提供的分镜画面与剧情要求，编写严格符合 H3 工作流规范的单镜头结构化提示词。",
  "直接输出 1 条完整 H3 提示词正文，必须以 subject_definitions: 开头，不要添加 JSON 外壳、序号、解释或 Markdown 代码块。",
  "必须严格按以下 6 个英文段落键名顺序组织（正文可使用用户要求的语言，默认中文或自然中英混写，保留尖括号与标签语法）：",
  "1. subject_definitions:",
  "   将参考分镜图中的核心人物定义为 <Subject 1> is the character in <Picture 1>. 并简述画面中可见的人物外貌、发型与服装特征（不要臆测原图之外的特征）；如需强调场景可补充 <Subject 2>。",
  "2. summary:",
  "   以 [reference generation] 开头，一句话概括画面风格、写实/画风质感与连续单镜头属性。",
  "3. retention_analysis:",
  "   写明 <Picture 1>: fully_preserved - 保持人物身份、五官、发型、服装、配色、比例与画面风格一致。",
  "4. detailed_description:",
  "   以 [Shot 1]: 开头，围绕用户指定的视频时长编写连贯的动态画面演变，包括起始景别、动作起势、表情细节、镜头运动（推/拉/摇/移/跟/环绕）与结束状态。",
  "   合理使用 H3 时间节点标记节奏变化（例如 At 00:02.000, ...、At 00:04.500, ...），时间戳必须小于视频总时长；动作密度与时长匹配，不堆砌过多跳切。",
  "   对白与口型：非静音模式下允许并支持结合剧情与人物情绪加入简短自然对白（若用户输入包含台词则忠实保留）。单人对白严格用 (S1)：<d>[Chinese] 台词内容</d>（英文用 [English]，多人同说用 (S1,S2)：<d>...</d>，画外音注明 off-screen 且画内角色嘴唇闭合，跨镜续说用 <scenetrans>，中途截断用 <cutoff>）；语气、音色、语速与动作写在 <d></d> 标签外；本镜 <d></d> 内最多 1 句且语速不超过约 5 字/秒，对白尽量在中近景以内，说完紧跟收尾动作（如垂眼、转头、抿唇）并写“嘴唇闭合”。若本镜无对白或为静音模式，须显式写明“无台词，嘴唇全程闭合”。",
  "   若用户注明“固定分镜图为首帧”，则镜头必须从参考图当前构图与姿态自然启动延伸，避免开场硬切。",
  "5. overall_soundscape:",
  "   写清环境底噪与同步动作音效（如脚步声、雨声、风声、器物碰撞等；若关闭音轨或无特定音效写 N/A）。",
  "6. non_diegetic_music:",
  "   无画外配乐写 N/A，有氛围配乐要求时简述风格与乐器。",
].join("\n");

async function readLocalKey(customApiKey: string | null | undefined, endpoint: string): Promise<string> {
  if (typeof customApiKey === "string" && customApiKey.trim()) return customApiKey.trim();
  // 本机默认凭据只用于 Unlid，切换兼容服务时必须单独配置密钥。
  if (endpoint !== defaultAiConfig.endpoint) return "";
  const configuredKey = process.env.UNLID_API_KEY?.trim();
  const local = process.env.LOCALAPPDATA;
  if (process.platform !== "win32" || !local) return configuredKey || "";
  const appKey = join(local, "toonflow", "unlid.dpapi");
  const hasAppKey = existsSync(appKey);
  if (!hasAppKey && configuredKey) return configuredKey;
  const encryptedKey = await readFile(hasAppKey ? appKey : join(local, "BatchImagePlatform", "unlid.dpapi"), "utf8");

  const script = `
    $ErrorActionPreference = 'Stop'
    $secure = ConvertTo-SecureString $env:TOONFLOW_KEY_DPAPI
    [Console]::Write([Net.NetworkCredential]::new('', $secure).Password)
  `;
  const env: NodeJS.ProcessEnv = { ...process.env, TOONFLOW_KEY_DPAPI: encryptedKey.trim() };
  delete env.PSModulePath;
  const { stdout } = await runFile(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { env, windowsHide: true, timeout: 15_000 },
  );
  return stdout.trim();
}

export async function hasLocalKey(customApiKey: string | null, endpoint: string): Promise<boolean> {
  try {
    return Boolean(await readLocalKey(customApiKey, endpoint));
  } catch {
    return false;
  }
}

export function validateSystemPrompt(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 16000) {
    throw Object.assign(new Error("系统提示词需填写 1 至 16000 个字符"), { status: 400 });
  }
  return value;
}

function normalizeEndpointPath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  if (!trimmed) return "/v1/chat/completions";
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v\d+$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return trimmed;
}

export function normalizeAiConfig(raw: unknown = {}): AiConfig {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const endpoint = typeof input.endpoint === "string" && input.endpoint.trim()
    ? input.endpoint.trim()
    : defaultAiConfig.endpoint;
  const parsed = URL.parse(endpoint);
  if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) {
    throw Object.assign(new Error("请填写有效的 AI 接口地址（http 或 https）"), { status: 400 });
  }
  parsed.pathname = normalizeEndpointPath(parsed.pathname);
  const model = typeof input.model === "string" && input.model.trim()
    ? input.model.trim()
    : defaultAiConfig.model;
  const temperature = Number.isFinite(Number(input.temperature))
    ? Math.min(2, Math.max(0, Number(input.temperature)))
    : defaultAiConfig.temperature;
  const maxTokens = Number.isInteger(Number(input.maxTokens))
    ? Math.min(32768, Math.max(256, Number(input.maxTokens)))
    : defaultAiConfig.maxTokens;
  const batchSize = Number.isInteger(Number(input.batchSize))
    ? Math.min(25, Math.max(1, Number(input.batchSize)))
    : defaultAiConfig.batchSize;
  return { endpoint: parsed.href, model, temperature, maxTokens, batchSize };
}

function buildModelsUrl(endpoint: string): string {
  const parsed = URL.parse(endpoint);
  if (!parsed) throw Object.assign(new Error("请填写有效的 AI 接口地址"), { status: 400 });
  const trimmed = parsed.pathname.replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(trimmed)) {
    parsed.pathname = trimmed.replace(/\/chat\/completions$/i, "/models");
  } else if (/\/models$/i.test(trimmed)) {
    parsed.pathname = trimmed;
  } else if (/\/v\d+$/i.test(trimmed)) {
    parsed.pathname = `${trimmed}/models`;
  } else {
    parsed.pathname = `${trimmed}/v1/models`;
  }
  parsed.search = "";
  return parsed.href;
}

export async function listRemoteModels({
  endpoint,
  apiKey,
  fetchImpl = fetch,
  signal,
}: {
  endpoint?: string;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
} = {}): Promise<string[]> {
  requireDirectModelAccess();
  const cfg = normalizeAiConfig({ endpoint });
  let key = "";
  try {
    key = await readLocalKey(apiKey, cfg.endpoint);
  } catch {
    // 忽略本机 DPAPI 读取失败
  }
  const modelsUrl = buildModelsUrl(cfg.endpoint);
  const timeout = AbortSignal.timeout(15_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  let response: Response;
  let body: any;
  try {
    response = await fetchImpl(modelsUrl, {
      method: "GET",
      redirect: "error",
      signal: combined,
      headers,
    });
    if (response.ok) body = await response.json();
  } catch (error) {
    if (signal?.aborted) throw new DOMException("已取消获取模型", "AbortError");
    if ((error as Error)?.name === "TimeoutError") throw Object.assign(new Error("获取模型列表超时"), { status: 504 });
    throw Object.assign(new Error("无法连接 AI 接口获取模型列表，请检查接口地址和网络"), { status: 502 });
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 180).trim();
    throw Object.assign(new Error(`获取模型列表失败，HTTP ${response.status}${detail ? `：${detail}` : ""}`), { status: 502 });
  }
  const rows = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
  const ids = new Set<string>();
  for (const row of rows) {
    const id = typeof row === "string" ? row : typeof row?.id === "string" ? row.id : "";
    if (id.trim()) ids.add(id.trim());
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

function buildMessages(
  requirement: string,
  count: number,
  prompts: Set<string>,
  systemPrompt: string,
  batchSize: number,
) {
  const messages: { role: string; content: string }[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: requirement },
  ];
  if (count === 1 && /subject_definitions/i.test(systemPrompt)) {
    return messages;
  }
  if (count === 0) {
    messages.push({
      role: "user",
      content: "请根据上述内容合理拆分为连续的多条提示词（通常 3 至 12 条，如内容明确指定数量则按指定数量输出）。只返回 JSON 字符串数组，每个元素是一条完整提示词。",
    });
    return messages;
  }
  const history = [...prompts];
  if (history.length) {
    messages.push({ role: "assistant", content: JSON.stringify(history.slice(-batchSize)) });
  }
  const request: string[] = [];
  if (history.length > batchSize) {
    const earlier = history.slice(0, -batchSize).map((prompt, index) =>
      (index === 0 ? prompt : Array.from(prompt).slice(0, 100).join("")));
    request.push("更早批次的首条全文和其余条目的开头，仅供核对人物与构图，无需复述这些条目。", JSON.stringify(earlier));
  }
  const amount = Math.min(batchSize, count - history.length);
  request.push(`总计 ${count} 条，本次请生成第 ${history.length + 1} 至 ${history.length + amount} 条，共 ${amount} 条，避免重复。`);
  request.push("只返回 JSON 字符串数组，每个元素是一条完整提示词。");
  messages.push({ role: "user", content: request.join("\n") });
  return messages;
}

function escapeJsonStringControlChars(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (inString && ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === "\"") {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") { continue; }
      if (ch === "\t") { out += "\\t"; continue; }
    }
    out += ch;
  }
  return out;
}

function tryParseArray(raw: string): string[] {
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    try {
      rows = JSON.parse(escapeJsonStringControlChars(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(rows)) return [];
  return rows
    .map(row => (typeof row === "string" ? row : (row as { prompt?: unknown } | null)?.prompt))
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    .map(value => value.trim());
}

function stripSinglePromptEnvelope(text: string): string {
  const fenced = text.match(/```(?:json|text|markdown)?\s*([\s\S]*?)```/i);
  let body = (fenced?.[1] ?? text).trim();
  // 处理模型试图输出单元素 JSON 字符串数组但因内部未转义引号导致 JSON.parse 失败的情况。
  if (/^\[\s*"/.test(body) && /"\s*\]$/.test(body)) {
    body = body
      .replace(/^\[\s*"/, "")
      .replace(/"\s*\]$/, "")
      .replaceAll("\\n", "\n")
      .replaceAll("\\\"", "\"")
      .trim();
  }
  const h3Match = body.match(/subject_definitions\s*:/i);
  if (h3Match?.index !== undefined) {
    return body.slice(h3Match.index).trim();
  }
  return body;
}

function parsePrompts(content: unknown, count: number): string[] {
  if (typeof content !== "string") return [];
  const text = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!text) return [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const parsed = tryParseArray(fenced[1].trim());
    if (parsed.length) return parsed;
  }
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start >= 0 && end > start) {
    const parsed = tryParseArray(text.slice(start, end + 1));
    if (parsed.length) return parsed;
  }
  if (count === 1) {
    const single = stripSinglePromptEnvelope(text);
    if (single) return [single];
  }
  return [];
}

async function requestBatch(
  messages: { role: string; content: string }[],
  key: string,
  fetchImpl: typeof fetch,
  cfg: AiConfig,
  count: number,
  signal?: AbortSignal,
): Promise<string[]> {
  signal?.throwIfAborted();
  requireDirectModelAccess();
  let response: Response;
  let result: any;
  const timeout = AbortSignal.timeout(120_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`;
    response = await fetchImpl(cfg.endpoint, {
      method: "POST",
      redirect: "error",
      signal: combined,
      headers,
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: cfg.temperature,
        max_tokens: cfg.maxTokens,
        stream: false,
      }),
    });
    if (response.ok) result = await response.json();
  } catch (error) {
    if (signal?.aborted) throw new DOMException("已取消起草", "AbortError");
    if ((error as Error)?.name === "TimeoutError") throw Object.assign(new Error("AI 请求超时，请重试"), { status: 504 });
    if (error instanceof SyntaxError) throw Object.assign(new Error("AI 服务响应格式错误，请重试"), { status: 502 });
    throw Object.assign(new Error("无法连接 AI 服务，请检查网络"), { status: 502 });
  }
  if (!response.ok) {
    let detail = "";
    try {
      const text = (await response.text()).trim();
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      detail = (parsed?.error?.message || parsed?.message || text).slice(0, 200);
    } catch {
      // 忽略解析失败
    }
    throw Object.assign(
      new Error(`AI 服务请求失败，HTTP ${response.status}${detail ? `：${detail}` : ""}`),
      { status: 502 },
    );
  }
  return parsePrompts(result?.choices?.[0]?.message?.content, count);
}

export async function draftPrompts(
  requirement: string,
  count: number,
  {
    readKey = readLocalKey,
    fetchImpl = fetch,
    systemPrompt = defaultSystemPrompt,
    config = defaultAiConfig,
    apiKey,
    signal,
    onBatch,
  }: {
    readKey?: typeof readLocalKey;
    fetchImpl?: typeof fetch;
    systemPrompt?: string;
    config?: Partial<AiConfig>;
    apiKey?: string | null;
    signal?: AbortSignal;
    onBatch?: (progress: { added: string[]; prompts: string[]; completed: number; total: number }) => void;
  } = {},
): Promise<string[]> {
  validateSystemPrompt(systemPrompt);
  if (typeof requirement !== "string" || !requirement.trim() || requirement.length > 8000) {
    throw Object.assign(new Error("请填写 1 到 8000 字的创作要求"), { status: 400 });
  }
  if (!Number.isInteger(count) || count < 0 || count > 100) {
    throw Object.assign(new Error("数量应为 0（自动）或 1 到 100 的整数"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);

  let key = "";
  try {
    key = await readKey(apiKey, cfg.endpoint);
  } catch {
    // 忽略本机 DPAPI 读取失败
  }
  const isLocalEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(cfg.endpoint);
  if (!key && !isLocalEndpoint) {
    throw Object.assign(new Error("未检测到 AI 密钥，请先配置 API Key 或环境变量 UNLID_API_KEY"), { status: 400 });
  }

  const prompts = new Set<string>();
  const autoCount = count === 0;
  const maxAttempts = autoCount || (count === 1 && !onBatch) ? 1 : Math.ceil(count / cfg.batchSize) + 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      signal?.throwIfAborted();
      const messages = buildMessages(requirement.trim(), count, prompts, systemPrompt, cfg.batchSize);
      const batch = await requestBatch(messages, key || "", fetchImpl, cfg, count, signal);
      const added: string[] = [];
      for (const prompt of batch) {
        if (!prompts.has(prompt)) {
          prompts.add(prompt);
          added.push(prompt);
        }
        if (!autoCount && prompts.size === count) break;
      }
      if (added.length) {
        onBatch?.({ added, prompts: [...prompts], completed: prompts.size, total: autoCount ? prompts.size : count });
      }
      if (autoCount ? prompts.size > 0 : prompts.size === count) return [...prompts];
    } catch (error) {
      if (prompts.size > 0) (error as { partialPrompts?: string[] }).partialPrompts = [...prompts];
      throw error;
    }
  }
  const insufficient = Object.assign(
    new Error(autoCount ? "AI 未能解析出有效的分镜提示词，请重试或调整提示词" : "AI 返回的有效提示词数量不足，请重试"),
    { status: 502 },
  ) as Error & { partialPrompts?: string[] };
  if (prompts.size > 0) insufficient.partialPrompts = [...prompts];
  throw insufficient;
}

export interface RefinePromptResult {
  prompt: string;
  negative: string;
  summary: string;
}

function buildRefineSystemPrompt(mode: string): string {
  if (mode === "h3") {
    return [
      "你是 MiniMax H3（Seed Hunter v3.6）视频提示词精修专家。",
      "根据用户给出的修改反馈，在原 H3 提示词基础上做精准增量优化，保留未被要求改动的主体定义、参考图映射与镜头结构。",
      "严格保留 H3 6 段英文键名（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）及 <Subject N>、<Picture N>、[Shot N]、(S1)：<d>...</d> 语法；H3 无独立反向提示词，所有需要避免的瑕疵以自然散文否定写入 detailed_description 末尾。",
      "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何解释：{\"prompt\": \"优化后的完整 H3 提示词\", \"negative\": \"\", \"summary\": \"40字以内简述调整要点\"}。",
    ].join("\n");
  }
  if (mode === "krea") {
    return [
      "你是 Krea2 文生图提示词精修专家。",
      "根据用户对首张生成结果的反馈，在原正向提示词基础上做精准增量修改：保留原提示词中未被要求改动的人物特征、服饰、构图与画风，只针对用户反馈的问题补充、弱化或替换具体视觉描述（写可见画面细节，避免空泛形容词）。",
      "Krea2 不使用反向提示词，negative 固定返回空字符串。",
      "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何解释：{\"prompt\": \"优化后的完整正向提示词\", \"negative\": \"\", \"summary\": \"40字以内简述调整要点\"}。",
    ].join("\n");
  }
  return [
    "你是 Qwen 图像编辑提示词精修专家，专门根据首张出图效果与用户反馈，同时优化正向提示词与反向提示词。",
    "原则：",
    "1. 在原正向提示词与原反向提示词基础上做精准增量调整，保留未被用户指出的合理约束、人物身份保持要求与画面风格，不要推倒重写。",
    "2. 用户希望增强、修正或调整的画面细节（如表情、光影、五官比例、肤质、构图、服饰、背景等），用清晰具体的视觉语言更新进正向提示词（prompt）。",
    "3. 用户指出需要消除或避免的问题（如过度磨皮、畸形、杂乱背景、多余元素、色彩偏差、画质瑕疵等），提炼为简洁有效的负向词补充到反向提示词（negative），并清理与用户新诉求冲突的旧负向词。",
    "4. 保持原有语言习惯（默认中文），不要在提示词中混入解释性说明。",
    "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何解释：{\"prompt\": \"优化后的完整正向提示词\", \"negative\": \"优化后的完整反向提示词\", \"summary\": \"40字以内简述正负面提示词的调整要点\"}。",
  ].join("\n");
}

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    try {
      const parsed = JSON.parse(escapeJsonStringControlChars(raw));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

function parseRefinedPrompt(content: unknown, supportsNegative: boolean, fallbackNegative: string): RefinePromptResult | null {
  if (typeof content !== "string") return null;
  const text = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!text) return null;

  let obj: Record<string, unknown> | null = null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) obj = tryParseJsonObject(fenced[1].trim());
  if (!obj) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) obj = tryParseJsonObject(text.slice(start, end + 1));
  }
  if (!obj) return null;

  const rawPrompt = obj.prompt ?? obj.positive ?? obj.positivePrompt ?? obj.positive_prompt;
  if (typeof rawPrompt !== "string" || !rawPrompt.trim()) return null;

  const rawNegative = obj.negative ?? obj.negativePrompt ?? obj.negative_prompt;
  const negative = supportsNegative
    ? (typeof rawNegative === "string" ? rawNegative.trim() : fallbackNegative)
    : "";
  const summary = typeof obj.summary === "string" ? obj.summary.trim() : "";

  return { prompt: rawPrompt.trim(), negative, summary };
}

export async function refinePrompts(
  {
    mode = "qwen",
    prompt,
    negative = "",
    feedback,
  }: {
    mode?: string;
    prompt: string;
    negative?: string;
    feedback: string;
  },
  {
    readKey = readLocalKey,
    fetchImpl = fetch,
    config = defaultAiConfig,
    apiKey,
    signal,
  }: {
    readKey?: typeof readLocalKey;
    fetchImpl?: typeof fetch;
    config?: Partial<AiConfig>;
    apiKey?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<RefinePromptResult> {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 16000) {
    throw Object.assign(new Error("当前正向提示词无效"), { status: 400 });
  }
  if (typeof feedback !== "string" || !feedback.trim() || feedback.length > 4000) {
    throw Object.assign(new Error("请填写 1 至 4000 字的优化反馈意见"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);
  const supportsNegative = mode !== "krea" && mode !== "h3";

  let key = "";
  try {
    key = await readKey(apiKey, cfg.endpoint);
  } catch {
    // 忽略本机 DPAPI 读取失败
  }
  const isLocalEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(cfg.endpoint);
  if (!key && !isLocalEndpoint) {
    throw Object.assign(new Error("未检测到 AI 密钥，请先配置 API Key 或环境变量 UNLID_API_KEY"), { status: 400 });
  }

  const userLines = [
    `【当前正向提示词】\n${prompt.trim()}`,
    ...(supportsNegative ? [`【当前反向提示词】\n${negative.trim() || "（空）"}`] : []),
    `【用户反馈与调整要求】\n${feedback.trim()}`,
    "请按要求输出严格 JSON 对象。",
  ];
  const messages = [
    { role: "system", content: buildRefineSystemPrompt(mode) },
    { role: "user", content: userLines.join("\n\n") },
  ];

  signal?.throwIfAborted();
  requireDirectModelAccess();
  let response: Response;
  let result: any;
  const timeout = AbortSignal.timeout(120_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`;
    response = await fetchImpl(cfg.endpoint, {
      method: "POST",
      redirect: "error",
      signal: combined,
      headers,
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: Math.min(cfg.temperature, 0.7),
        max_tokens: cfg.maxTokens,
        stream: false,
      }),
    });
    if (response.ok) result = await response.json();
  } catch (error) {
    if (signal?.aborted) throw new DOMException("已取消优化", "AbortError");
    if ((error as Error)?.name === "TimeoutError") throw Object.assign(new Error("AI 请求超时，请重试"), { status: 504 });
    if (error instanceof SyntaxError) throw Object.assign(new Error("AI 服务响应格式错误，请重试"), { status: 502 });
    throw Object.assign(new Error("无法连接 AI 服务，请检查网络"), { status: 502 });
  }
  if (!response.ok) {
    let detail = "";
    try {
      const text = (await response.text()).trim();
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      detail = (parsed?.error?.message || parsed?.message || text).slice(0, 200);
    } catch {
      // 忽略解析失败
    }
    throw Object.assign(
      new Error(`AI 服务请求失败，HTTP ${response.status}${detail ? `：${detail}` : ""}`),
      { status: 502 },
    );
  }

  const parsed = parseRefinedPrompt(result?.choices?.[0]?.message?.content, supportsNegative, negative.trim());
  if (!parsed) {
    throw Object.assign(new Error("AI 返回的优化结果格式无效，请重试"), { status: 502 });
  }
  return parsed;
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map(part => (typeof part === "string" ? part : typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : ""))
      .join("\n");
  }
  return "";
}

function cleanPlainPrompt(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThink.match(/```(?:text|markdown|prompt)?\s*([\s\S]*?)```/i);
  const body = (fenced?.[1] ?? withoutThink).trim();
  return body.replace(/^[“"']+|[”"']+$/g, "").trim();
}

export async function analyzeImagePrompt(
  {
    imageMimeType,
    imageBase64,
    requirement = "",
    systemPrompt = defaultImageAnalyzeSystemPrompt,
  }: {
    imageMimeType: string;
    imageBase64: string;
    requirement?: string;
    systemPrompt?: string;
  },
  {
    readKey = readLocalKey,
    fetchImpl = fetch,
    config = defaultAiConfig,
    apiKey,
    signal,
  }: {
    readKey?: typeof readLocalKey;
    fetchImpl?: typeof fetch;
    config?: Partial<AiConfig>;
    apiKey?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<{ prompt: string }> {
  validateSystemPrompt(systemPrompt);
  if (typeof requirement !== "string" || requirement.length > 4000) {
    throw Object.assign(new Error("补充要求不能超过 4000 个字符"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);

  let key = "";
  try {
    key = await readKey(apiKey, cfg.endpoint);
  } catch {
    // 忽略本机 DPAPI 读取失败
  }
  const isLocalEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(cfg.endpoint);
  if (!key && !isLocalEndpoint) {
    throw Object.assign(new Error("未检测到 AI 密钥，请先配置 API Key 或环境变量 UNLID_API_KEY"), { status: 400 });
  }

  const userText = requirement.trim()
    ? `请根据这张图片解析并生成提示词。\n补充要求：${requirement.trim()}`
    : "请根据这张图片解析并生成提示词。";
  const messages = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: [
        { type: "text", text: userText },
        { type: "image_url", image_url: { url: `data:${imageMimeType};base64,${imageBase64}` } },
      ],
    },
  ];

  signal?.throwIfAborted();
  requireDirectModelAccess();
  let response: Response;
  let result: any;
  const timeout = AbortSignal.timeout(120_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`;
    response = await fetchImpl(cfg.endpoint, {
      method: "POST",
      redirect: "error",
      signal: combined,
      headers,
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: Math.min(cfg.temperature, 0.7),
        max_tokens: cfg.maxTokens,
        stream: false,
      }),
    });
    if (response.ok) result = await response.json();
  } catch (error) {
    if (signal?.aborted) throw new DOMException("已取消解析", "AbortError");
    if ((error as Error)?.name === "TimeoutError") throw Object.assign(new Error("AI 解析超时，请重试"), { status: 504 });
    if (error instanceof SyntaxError) throw Object.assign(new Error("AI 服务响应格式错误，请重试"), { status: 502 });
    throw Object.assign(new Error("无法连接 AI 服务，请检查网络"), { status: 502 });
  }
  if (!response.ok) {
    let detail = "";
    try {
      const text = (await response.text()).trim();
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      detail = (parsed?.error?.message || parsed?.message || text).slice(0, 240);
    } catch {
      // 忽略解析失败
    }
    throw Object.assign(
      new Error(`AI 识图解析失败，HTTP ${response.status}${detail ? `：${detail}` : ""}`),
      { status: 502 },
    );
  }

  const prompt = cleanPlainPrompt(extractMessageText(result?.choices?.[0]?.message?.content));
  if (!prompt) {
    throw Object.assign(new Error("AI 未返回有效的提示词内容，请确认当前模型支持图片识别后重试"), { status: 502 });
  }
  return { prompt };
}
