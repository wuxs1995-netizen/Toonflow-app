import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Context, ImageContent, Message, TextContent } from "@earendil-works/pi-ai";
import { existsSync, readFile } from "@toonflow/file";
import { getConfiguredModel, getConfiguredProviders, listAiModels, providerSchema, streamAi } from "@/utils/ai";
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

export const defaultPipelinePlanSystemPrompt = [
  "你是资深视频分镜导演、美术造型指导与 Qwen 2.1 Edit / Krea2 提示词专家。你的任务是将用户的故事、剧情或脚本文本拆解为一套可直接执行的「视频生成流水线方案」，一次性规划好：人物服饰定妆清单、固定场景空镜清单、以及按资产精准绑定参考图的连续分镜脚本。",
  "必须只输出一个严格合法的 JSON 对象，不要包含 Markdown 代码块、解释或多余前后缀，顶层字段固定为：title、looks、scenes、shots。",
  "",
  "一、人物服饰造型规划（looks）：",
  "1. 根据用户提供的基础人物编号（characterIndex，从 1 开始，若用户未提供则默认 characterIndex = 1）和剧情中的穿搭需求规划造型。",
  "2. 核心原则：只要剧情中出现人物服饰变化、或明确指定了特定穿着，必须先为该穿搭创建一条定妆造型（useBaseDirectly: false），编写可直接给 Qwen 图生图生成定妆照的正向提示词（prompt）：以图 1 中的基础人物为原型，严格保持人物五官、脸型、发型、肤色与年龄一致，换穿具体描述的服装鞋帽与配饰，正面或微侧全身/七分身自然站姿，简洁纯浅灰/中性无缝影棚背景、干净均匀柔和自然光，完整清晰呈现穿搭版型、颜色与材质细节，画面无杂物、无文字、无水印（90~160字）。",
  "3. 若角色在全片或某些镜头中无需换装、直接沿用基础人物图原有穿搭，则设置 useBaseDirectly: true 且 prompt 留空字符串。",
  "4. 同一套服装跨多个镜头复用同一条 look key（如 look_1），不要为同一套衣服重复创建多条定妆。",
  "",
  "二、固定场景基准图规划（scenes）：",
  "1. 识别脚本中反复出现（>=2 镜）或需要严格保持空间结构、陈设与光线氛围一致的核心场景，创建 scenes 条目（key 如 scene_1、scene_2）。",
  "2. 为每个固定场景编写可直接给 Krea2 文生图生成场景基准图的正向提示词（prompt）：清晰描述空间布局、核心陈设道具、光线方向与色温、时间天气及用户指定的画面风格；必须明确强调“无人空镜，画面中不出现任何人物、无文字、无水印”（90~160字）。",
  "3. 如果故事均为零散单次场景无需统一复现，scenes 可返回空数组 []。",
  "",
  "三、分镜脚本与参考图精准绑定（shots）：",
  "1. 每镜必须指定 lookKeys（字符串数组，引用 looks 中的 key）和 sceneKey（引用 scenes 中的 key 或 null）。",
  "2. 硬限制：每镜最多只能绑定 3 张参考图，即 lookKeys.length + (sceneKey ? 1 : 0) <= 3，且每镜至少绑定 1 项参考。参考图位次固定按「lookKeys 顺序在前、sceneKey 在后」排列为 图 1、图 2、图 3。",
  "3. 每镜的 Qwen 分镜正向提示词（prompt）必须准确对应实际绑定的图序：",
  "   - 例如绑定 lookKeys=[\"look_1\"]、sceneKey=\"scene_1\" 时，写明“以图 1 中穿着……的人物为主角，置于图 2 的……场景中”，并保持图 1 人物五官、发型、服饰与图 2 场景空间光线高度一致；",
  "   - 双人同框且有固定场景时，图 1 与图 2 分别指代两位对应造型的角色，图 3 指代固定场景；",
  "   - 未绑定 sceneKey 时，只在图 1（或图 1/图 2）基础上直接完整描写该镜独立环境背景。",
  "4. 每条分镜 prompt 必须独立可渲染，严禁出现“同上一镜”“延续前文”等跨镜指代，须写全景别、机位构图、人物动作姿态与神态、关键道具、光线氛围与画面风格（100~180字），画面无文字、无水印。",
  "5. 同时为每镜生成 videoMotion（35~110字）：描述该镜转为视频时的动态动作、运镜（推拉摇移跟）、环境声效以及贴合剧情的简短自然台词（无台词则写明无台词），供后续 H3 视频阶段使用；并给出建议时长 durationSec（3 至 8 秒整数）。",
  "",
  "严格按以下 JSON 结构输出：",
  "{\"title\":\"短片标题(16字内)\",\"looks\":[{\"key\":\"look_1\",\"characterIndex\":1,\"name\":\"造型简称\",\"outfitDescription\":\"服饰简述\",\"useBaseDirectly\":false,\"prompt\":\"Qwen定妆提示词\"}],\"scenes\":[{\"key\":\"scene_1\",\"name\":\"场景简称\",\"description\":\"场景简述\",\"prompt\":\"Krea2空镜提示词\"}],\"shots\":[{\"name\":\"第 01 镜\",\"lookKeys\":[\"look_1\"],\"sceneKey\":\"scene_1\",\"prompt\":\"Qwen分镜正向提示词\",\"videoMotion\":\"视频动作、运镜与可选简短台词\",\"durationSec\":5}]}",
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

export function getDefaultHostAiModel(): { providerId: string; modelId: string; label: string } | null {
  for (const item of getConfiguredProviders()) {
    if (!item || typeof item !== "object") continue;
    const provider = item as { id?: unknown; models?: unknown };
    if (typeof provider.id !== "string" || !provider.id.trim() || !Array.isArray(provider.models)) continue;
    const valid = providerSchema.safeParse(item);
    if (!valid.success) continue;
    const model = valid.data.models.find(m => m.id.trim());
    if (model) {
      return {
        providerId: provider.id,
        modelId: model.id,
        label: model.label || model.id,
      };
    }
  }
  return null;
}

export async function isAiConfigReady(cfg: AiConfig, customApiKey: string | null): Promise<boolean> {
  if (cfg.source === "host") {
    if (!cfg.providerId || !cfg.modelId) return false;
    try {
      const models = await listAiModels();
      if (models.some(m => m.providerId === cfg.providerId && m.modelId === cfg.modelId)) return true;
      await getConfiguredModel(cfg.providerId, cfg.modelId);
      return true;
    } catch {
      return false;
    }
  }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(cfg.endpoint)) return true;
  return hasLocalKey(customApiKey, cfg.endpoint);
}

async function resolveAuthKey(
  cfg: AiConfig,
  apiKey: string | null | undefined,
  readKey: typeof readLocalKey,
  missingMessage: string,
): Promise<string> {
  if (cfg.source === "host") {
    if (!cfg.providerId || !cfg.modelId) {
      throw Object.assign(new Error("请先在设置中选择一个 Toonflow 语言模型"), { status: 400 });
    }
    await getConfiguredModel(cfg.providerId, cfg.modelId);
    return "";
  }
  let key = "";
  try {
    key = await readKey(apiKey, cfg.endpoint);
  } catch {
    // 忽略本机 DPAPI 读取失败
  }
  const isLocalEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(cfg.endpoint);
  if (!key && !isLocalEndpoint) {
    throw Object.assign(new Error(missingMessage), { status: 400 });
  }
  return key || "";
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

const legacyDefaultMaxTokens = 4096;
const maxAllowedTokens = 65536;

export function normalizeAiConfig(raw: unknown = {}): AiConfig {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const providerId = typeof input.providerId === "string" ? input.providerId.trim() : "";
  const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  const source: "host" | "custom" = input.source === "host"
    ? "host"
    : input.source === "custom"
      ? "custom"
      : (providerId && modelId ? "host" : "custom");
  const endpoint = typeof input.endpoint === "string" && input.endpoint.trim()
    ? input.endpoint.trim()
    : defaultAiConfig.endpoint;
  const parsed = URL.parse(endpoint);
  if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) {
    throw Object.assign(new Error("请填写有效的 AI 接口地址（http 或 https）"), { status: 400 });
  }
  parsed.pathname = normalizeEndpointPath(parsed.pathname);
  const rawModel = typeof input.model === "string" && input.model.trim() ? input.model.trim() : "";
  const model = source === "host"
    ? (rawModel || modelId || defaultAiConfig.model)
    : (rawModel || defaultAiConfig.model);
  const temperature = Number.isFinite(Number(input.temperature))
    ? Math.min(2, Math.max(0, Number(input.temperature)))
    : defaultAiConfig.temperature;
  const maxTokens = Number.isInteger(Number(input.maxTokens))
    ? Math.min(maxAllowedTokens, Math.max(256, Number(input.maxTokens)))
    : defaultAiConfig.maxTokens;
  const batchSize = Number.isInteger(Number(input.batchSize))
    ? Math.min(25, Math.max(1, Number(input.batchSize)))
    : defaultAiConfig.batchSize;
  return {
    source,
    ...(providerId ? { providerId } : {}),
    ...(modelId ? { modelId } : {}),
    endpoint: parsed.href,
    model,
    temperature,
    maxTokens,
    batchSize,
  };
}

function resolveRequestMaxTokens(cfg: AiConfig): number {
  // ACT: 早期配置将默认 maxTokens=4096 持久化进 sqlite 且前端未开放修改，推理模型（reasoning 与正文共享配额）和长分镜极易截断；
  // 若旧默认值在特定小上下文接口触发 HTTP 400 超限，requestChatCompletion 会自动回退到 cfg.maxTokens 重试一次。
  if (cfg.maxTokens === legacyDefaultMaxTokens) return defaultAiConfig.maxTokens;
  return cfg.maxTokens;
}

function isMaxTokensLimitError(status: number, detail: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /max_tokens|max_completion_tokens|context[_\s-]?length|maximum context|too large/i.test(detail);
}

interface ChatCompletionResult {
  rawText: string;
  finishReason: string;
  hasReasoning: boolean;
  requestedMaxTokens: number;
  completionTokens: number | null;
  reasoningTokens: number | null;
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map(part => {
        if (typeof part === "string") return part;
        if (!part || typeof part !== "object") return "";
        const item = part as { type?: unknown; text?: unknown };
        if (item.type === "thinking" || item.type === "reasoning") return "";
        return typeof item.text === "string" ? item.text : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function stripThinking(content: unknown): string {
  let text = extractMessageText(content);
  if (!text) return "";
  text = text.replace(/<(?:think|thought|reasoning)>[\s\S]*?<\/(?:think|thought|reasoning)>/gi, "");
  // 某些推理模型聊天模板把开标签放在提示词末尾，响应中只包含闭合标签 </think>。
  const closeMatches = [...text.matchAll(/<\/(?:think|thought|reasoning)>/gi)];
  const lastClose = closeMatches.at(-1);
  if (lastClose?.index !== undefined) {
    text = text.slice(lastClose.index + lastClose[0].length);
  }
  text = text.trim();
  // 思考过程未闭合就被截断时，整段均为未完成的思维链，不能当作正文解析。
  if (/^<(?:think|thought|reasoning)>/i.test(text)) return "";
  return text;
}

function logParseFailure(task: string, cfg: AiConfig, completion: ChatCompletionResult) {
  const preview = completion.rawText.length > 360
    ? `${completion.rawText.slice(0, 180)} ... ${completion.rawText.slice(-180)}`
    : completion.rawText;
  console.warn("[avatarStudio:promptAi] 响应解析失败", {
    task,
    model: cfg.model,
    finishReason: completion.finishReason || "unknown",
    requestedMaxTokens: completion.requestedMaxTokens,
    completionTokens: completion.completionTokens,
    reasoningTokens: completion.reasoningTokens,
    hasReasoning: completion.hasReasoning,
    contentLength: completion.rawText.length,
    preview,
  });
}

function buildTruncatedError(completion: ChatCompletionResult): Error {
  const msg = !stripThinking(completion.rawText) && completion.hasReasoning
    ? `AI 思考过程耗尽最大输出长度（${completion.requestedMaxTokens} tokens）被截断，未输出正文提示词，请精简要求或切换非思考模型后重试`
    : `AI 输出达到最大长度限制（${completion.requestedMaxTokens} tokens）被截断，未能生成完整提示词，请减少分镜数量、精简脚本或切换非思考模型后重试`;
  return Object.assign(new Error(msg), { status: 502 });
}

function toPiAiUserParts(content: unknown): (TextContent | ImageContent)[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [{ type: "text", text: String(content ?? "") }];
  const parts: (TextContent | ImageContent)[] = [];
  for (const item of content) {
    if (typeof item === "string") {
      parts.push({ type: "text", text: item });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const part = item as { type?: string; text?: string; image_url?: { url?: string } };
    if (part.type === "text" && typeof part.text === "string") {
      parts.push({ type: "text", text: part.text });
    } else if (part.type === "image_url" && typeof part.image_url?.url === "string") {
      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(part.image_url.url);
      if (match) {
        parts.push({ type: "image", mimeType: match[1]!, data: match[2]! });
      }
    }
  }
  return parts.length ? parts : [{ type: "text", text: "" }];
}

async function requestHostChatCompletion({
  messages,
  cfg,
  signal,
  abortMessage,
  timeoutMessage,
  httpErrorPrefix,
}: {
  messages: { role: string; content: unknown }[];
  cfg: AiConfig;
  signal?: AbortSignal;
  abortMessage: string;
  timeoutMessage: string;
  httpErrorPrefix: string;
}): Promise<ChatCompletionResult> {
  if (!cfg.providerId || !cfg.modelId) {
    throw Object.assign(new Error("请先在设置中选择一个 Toonflow 语言模型"), { status: 400 });
  }
  const configured = await getConfiguredModel(cfg.providerId, cfg.modelId);
  const systemParts: string[] = [];
  const piMessages: Message[] = [];
  const now = Date.now();

  for (const item of messages) {
    if (item.role === "system") {
      const text = extractMessageText(item.content).trim();
      if (text) systemParts.push(text);
      continue;
    }
    if (item.role === "assistant") {
      piMessages.push({
        role: "assistant",
        content: [{ type: "text", text: extractMessageText(item.content) }],
        api: configured.provider.protocol,
        provider: configured.publicProviderId,
        model: configured.publicModelId,
        usage: {
          input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: "stop",
        timestamp: now,
      });
      continue;
    }
    const parts = toPiAiUserParts(item.content);
    const prev = piMessages.at(-1);
    // 合并相邻 user 消息以兼容严格要求角色交替的协议（如 Anthropic）。
    if (prev && prev.role === "user") {
      const prevParts: (TextContent | ImageContent)[] = typeof prev.content === "string"
        ? [{ type: "text", text: prev.content }]
        : [...prev.content];
      prev.content = [...prevParts, ...parts];
    } else {
      const onlyText = parts.length === 1 && parts[0]?.type === "text";
      piMessages.push({
        role: "user",
        content: onlyText ? (parts[0] as TextContent).text : parts,
        timestamp: now,
      });
    }
  }

  const context: Context = {
    ...(systemParts.length ? { systemPrompt: systemParts.join("\n\n") } : {}),
    messages: piMessages,
  };

  const timeout = AbortSignal.timeout(120_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let result;
  try {
    const stream = streamAi(configured, context, combined);
    result = await stream.result();
  } catch (error) {
    if (signal?.aborted) throw new DOMException(abortMessage, "AbortError");
    if (timeout.aborted || (error as Error)?.name === "TimeoutError") {
      throw Object.assign(new Error(timeoutMessage), { status: 504 });
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw Object.assign(new Error(`${httpErrorPrefix}${detail ? `：${detail}` : ""}`), { status: 502 });
  }

  if (result.stopReason === "aborted") {
    if (signal?.aborted) throw new DOMException(abortMessage, "AbortError");
    throw Object.assign(new Error(timeoutMessage), { status: 504 });
  }
  if (result.stopReason === "error") {
    const detail = result.errorMessage?.trim();
    throw Object.assign(new Error(`${httpErrorPrefix}${detail ? `：${detail}` : ""}`), { status: 502 });
  }

  const rawText = result.content
    .filter((part): part is TextContent => part.type === "text")
    .map(part => part.text)
    .join("\n");
  const hasReasoning = result.content.some(part => part.type === "thinking")
    || /<(?:think|thought|reasoning)>/i.test(rawText);

  return {
    rawText,
    finishReason: result.stopReason === "length" ? "length" : result.stopReason,
    hasReasoning,
    requestedMaxTokens: configured.model.maxOutputTokens,
    completionTokens: typeof result.usage?.output === "number" ? result.usage.output : null,
    reasoningTokens: null,
  };
}

async function requestChatCompletion({
  messages,
  key,
  fetchImpl,
  cfg,
  temperature,
  signal,
  abortMessage,
  timeoutMessage,
  httpErrorPrefix,
}: {
  messages: { role: string; content: unknown }[];
  key: string;
  fetchImpl: typeof fetch;
  cfg: AiConfig;
  temperature: number;
  signal?: AbortSignal;
  abortMessage: string;
  timeoutMessage: string;
  httpErrorPrefix: string;
}): Promise<ChatCompletionResult> {
  signal?.throwIfAborted();
  if (cfg.source === "host") {
    return requestHostChatCompletion({
      messages,
      cfg,
      signal,
      abortMessage,
      timeoutMessage,
      httpErrorPrefix,
    });
  }
  requireDirectModelAccess();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;

  const sendOnce = async (requestedMaxTokens: number) => {
    const timeout = AbortSignal.timeout(120_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    let result: any;
    try {
      response = await fetchImpl(cfg.endpoint, {
        method: "POST",
        redirect: "error",
        signal: combined,
        headers,
        body: JSON.stringify({
          model: cfg.model,
          messages,
          temperature,
          max_tokens: requestedMaxTokens,
          stream: false,
        }),
      });
      if (response.ok) result = await response.json();
    } catch (error) {
      if (signal?.aborted) throw new DOMException(abortMessage, "AbortError");
      if ((error as Error)?.name === "TimeoutError") throw Object.assign(new Error(timeoutMessage), { status: 504 });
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
      return { ok: false as const, status: response.status, detail };
    }
    const choice = result?.choices?.[0];
    const message = choice?.message;
    const rawText = extractMessageText(message?.content);
    const hasReasoning = Boolean(
      extractMessageText(message?.reasoning_content)
      || extractMessageText(message?.reasoning)
      || /<(?:think|thought|reasoning)>/i.test(rawText),
    );
    const usage = result?.usage;
    return {
      ok: true as const,
      data: {
        rawText,
        finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : "",
        hasReasoning,
        requestedMaxTokens,
        completionTokens: typeof usage?.completion_tokens === "number" ? usage.completion_tokens : null,
        reasoningTokens: typeof usage?.completion_tokens_details?.reasoning_tokens === "number"
          ? usage.completion_tokens_details.reasoning_tokens
          : null,
      },
    };
  };

  const preferredMaxTokens = resolveRequestMaxTokens(cfg);
  let attempt = await sendOnce(preferredMaxTokens);
  if (!attempt.ok && preferredMaxTokens > cfg.maxTokens && isMaxTokensLimitError(attempt.status, attempt.detail)) {
    attempt = await sendOnce(cfg.maxTokens);
  }
  if (!attempt.ok) {
    throw Object.assign(
      new Error(`${httpErrorPrefix}，HTTP ${attempt.status}${attempt.detail ? `：${attempt.detail}` : ""}`),
      { status: 502 },
    );
  }
  return attempt.data;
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
  formatRetryHint = false,
) {
  const messages: { role: string; content: string }[] = [
    { role: "system", content: systemPrompt },
  ];
  const retryNote = formatRetryHint
    ? "\n注意：请严格只输出一个合法 JSON 字符串数组（以 [ 开头、以 ] 结尾），不要附带解释、标题或代码块，字符串内部不要使用未转义的英文双引号。"
    : "";
  if (count === 1 && /subject_definitions/i.test(systemPrompt)) {
    messages.push({ role: "user", content: requirement });
    return messages;
  }
  if (count === 0) {
    messages.push({
      role: "user",
      content: `${requirement}\n\n请根据上述内容合理拆分为连续的多条提示词（通常 3 至 12 条，如内容明确指定数量则按指定数量输出）。只返回 JSON 字符串数组，每个元素是一条完整提示词。${retryNote}`,
    });
    return messages;
  }
  const history = [...prompts];
  const request: string[] = [];
  if (history.length > batchSize) {
    const earlier = history.slice(0, -batchSize).map((prompt, index) =>
      (index === 0 ? prompt : Array.from(prompt).slice(0, 100).join("")));
    request.push("更早批次的首条全文和其余条目的开头，仅供核对人物与构图，无需复述这些条目。", JSON.stringify(earlier));
  }
  const amount = Math.min(batchSize, count - history.length);
  request.push(`总计 ${count} 条，本次请生成第 ${history.length + 1} 至 ${history.length + amount} 条，共 ${amount} 条，避免重复。`);
  request.push(`只返回 JSON 字符串数组，每个元素是一条完整提示词。${retryNote}`);
  if (history.length) {
    messages.push(
      { role: "user", content: requirement },
      { role: "assistant", content: JSON.stringify(history.slice(-batchSize)) },
      { role: "user", content: request.join("\n") },
    );
  } else {
    messages.push({ role: "user", content: `${requirement}\n\n${request.join("\n")}` });
  }
  return messages;
}

function nextNonWsIndex(text: string, from: number): number {
  let i = from;
  while (i < text.length && /\s/.test(text[i]!)) i++;
  return i;
}

function repairJsonCommon(raw: string): string {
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
    } else if (ch === ",") {
      const next = nextNonWsIndex(raw, i + 1);
      if (raw[next] === "]" || raw[next] === "}") continue;
    }
    out += ch;
  }
  return out;
}

function repairUnescapedQuotesInStringArray(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return trimmed;
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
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
    if (!inString) {
      if (ch === "\"") {
        inString = true;
        out += ch;
        continue;
      }
      if (ch === ",") {
        const next = nextNonWsIndex(trimmed, i + 1);
        if (next === trimmed.length - 1 && trimmed[next] === "]") continue;
      }
      out += ch;
      continue;
    }
    if (ch === "\n") { out += "\\n"; continue; }
    if (ch === "\r") { continue; }
    if (ch === "\t") { out += "\\t"; continue; }
    if (ch === "\"") {
      const next = nextNonWsIndex(trimmed, i + 1);
      const isArrayEnd = next === trimmed.length - 1 && trimmed[next] === "]";
      let isElemSeparator = false;
      if (trimmed[next] === ",") {
        const afterComma = nextNonWsIndex(trimmed, next + 1);
        isElemSeparator = trimmed[afterComma] === "\"" || (afterComma === trimmed.length - 1 && trimmed[afterComma] === "]");
      }
      if (isArrayEnd || isElemSeparator) {
        inString = false;
        out += "\"";
      } else {
        out += "\\\"";
      }
      continue;
    }
    out += ch;
  }
  return out;
}

function pickPromptField(row: unknown): string | null {
  if (typeof row === "string") return row.trim() || null;
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const obj = row as Record<string, unknown>;
  for (const key of ["prompt", "positivePrompt", "positive_prompt", "positive", "promptText", "prompt_text", "description", "content", "text"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function extractStringsFromParsed(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map(pickPromptField)
      .filter((item): item is string => Boolean(item));
  }
  if (!value || typeof value !== "object") return [];
  const obj = value as Record<string, unknown>;
  for (const key of ["prompts", "storyboard", "shots", "scenes", "items", "list", "results", "data"]) {
    if (Array.isArray(obj[key])) {
      const extracted = extractStringsFromParsed(obj[key]);
      if (extracted.length) return extracted;
    }
  }
  for (const val of Object.values(obj)) {
    if (Array.isArray(val)) {
      const extracted = extractStringsFromParsed(val);
      if (extracted.length) return extracted;
    }
  }
  return [];
}

function tryParseJsonValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const attempts = [trimmed, repairJsonCommon(trimmed)];
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    attempts.push(repairUnescapedQuotesInStringArray(trimmed));
  }
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch {
      // 继续尝试下一种修复策略
    }
  }
  return null;
}

function tryParseArray(raw: string): string[] {
  const parsed = tryParseJsonValue(raw);
  return parsed ? extractStringsFromParsed(parsed) : [];
}

function extractBalancedContainers(text: string): string[] {
  const arrays: string[] = [];
  const objects: string[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text[i];
    if (open !== "[" && open !== "{") {
      i++;
      continue;
    }
    const stack: string[] = [open === "[" ? "]" : "}"];
    let inString = false;
    let escaped = false;
    let j = i + 1;
    for (; j < text.length && stack.length > 0; j++) {
      const ch = text[j]!;
      if (escaped) { escaped = false; continue; }
      if (inString) {
        if (ch === "\\") escaped = true;
        else if (ch === "\"") inString = false;
        continue;
      }
      if (ch === "\"") { inString = true; continue; }
      if (ch === "[") stack.push("]");
      else if (ch === "{") stack.push("}");
      else if (ch === "]" || ch === "}") {
        if (stack[stack.length - 1] === ch) stack.pop();
        else break;
      }
    }
    if (stack.length === 0) {
      const slice = text.slice(i, j);
      if (open === "[") arrays.push(slice);
      else objects.push(slice);
      i = j;
    } else {
      i++;
    }
  }
  arrays.sort((a, b) => b.length - a.length);
  objects.sort((a, b) => b.length - a.length);
  return [...arrays, ...objects];
}

function extractCompletedStringsFromTruncatedArray(text: string): string[] {
  const start = text.indexOf("[");
  if (start < 0) return [];
  const items: string[] = [];
  let i = nextNonWsIndex(text, start + 1);
  while (i < text.length && text[i] === "\"") {
    let escaped = false;
    let j = i + 1;
    let closed = false;
    for (; j < text.length; j++) {
      const ch = text[j]!;
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === "\"") { closed = true; break; }
    }
    if (!closed) break;
    const afterQuote = nextNonWsIndex(text, j + 1);
    const sep = text[afterQuote];
    if (sep !== "," && sep !== "]") break;
    const rawLiteral = repairJsonCommon(text.slice(i, j + 1));
    try {
      const value = JSON.parse(rawLiteral);
      if (typeof value === "string" && value.trim()) items.push(value.trim());
    } catch {
      break;
    }
    if (sep === "]") break;
    i = nextNonWsIndex(text, afterQuote + 1);
  }
  return items;
}

function parseNumberedPromptList(text: string): string[] {
  const trimmed = text.trim();
  // 避免把损坏的 JSON 源码当成编号纯文本列表。
  if (!trimmed || trimmed.startsWith("[") || trimmed.startsWith("{")) return [];
  const headerRe = /^(?:[ \t]*#{1,4}[ \t]+|[ \t]*[-*•][ \t]+|[ \t]*)(?:\*\*)?(?:(?:第[ \t]*(\d+)[ \t]*[镜场幕条]|(?:镜头|分镜|画面|提示词|Shot|Scene)[ \t]*(\d+))(?:(?:\*\*)?[ \t]*[：:.\-—]|(?:\*\*)?[ \t]*\n)|(\d+)[ \t]*[.)、:：])[ \t]*(?:\*\*)?[ \t]*/gim;
  const matches = [...trimmed.matchAll(headerRe)];
  if (matches.length < 2) return [];
  const nums = matches.map(m => Number(m[1] || m[2] || m[3]));
  if (nums[0] !== 1) return [];
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] !== nums[i - 1]! + 1) return [];
  }
  const items: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i]!.index! + matches[i]![0].length;
    const end = i + 1 < matches.length ? matches[i + 1]!.index! : trimmed.length;
    const body = trimmed
      .slice(start, end)
      .replace(/\s*\n+\s*/g, " ")
      .replace(/^[“"']+|[”"']+$/g, "")
      .trim();
    if (body.length < 15) return [];
    items.push(body);
  }
  return items;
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

function parsePrompts(content: unknown, count: number, finishReason = ""): string[] {
  const text = stripThinking(content);
  if (!text) return [];

  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      const parsed = tryParseArray(match[1].trim());
      if (parsed.length) return parsed;
    }
  }

  const direct = tryParseArray(text);
  if (direct.length) return direct;

  for (const container of extractBalancedContainers(text)) {
    const parsed = tryParseArray(container);
    if (parsed.length) return parsed;
  }

  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start >= 0 && end > start) {
    const parsed = tryParseArray(text.slice(start, end + 1));
    if (parsed.length) return parsed;
  }

  const braceStart = text.indexOf("{");
  const braceEnd = text.lastIndexOf("}");
  if (braceStart >= 0 && braceEnd > braceStart) {
    const parsed = tryParseArray(text.slice(braceStart, braceEnd + 1));
    if (parsed.length) return parsed;
  }

  // 非截断情况下偶发漏写末尾右中括号（例如 ["第一镜", "第二镜"）
  if (finishReason !== "length" && start >= 0 && end < start && /["}]\s*$/.test(text)) {
    const parsed = tryParseArray(`${text.slice(start).trim()}]`);
    if (parsed.length) return parsed;
  }

  // 定数批量被长度截断时，安全回收前序已完整闭合的条目，交由后续批次继续补齐。
  if (count > 1 && finishReason === "length" && start >= 0) {
    const recovered = extractCompletedStringsFromTruncatedArray(text);
    if (recovered.length) return recovered;
  }

  if (count === 1) {
    const single = stripSinglePromptEnvelope(text);
    if (single) return [single];
  }

  if (finishReason !== "length") {
    const numbered = parseNumberedPromptList(text);
    if (numbered.length) return numbered;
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
): Promise<{ prompts: string[]; completion: ChatCompletionResult }> {
  const completion = await requestChatCompletion({
    messages,
    key,
    fetchImpl,
    cfg,
    temperature: cfg.temperature,
    signal,
    abortMessage: "已取消起草",
    timeoutMessage: "AI 请求超时，请重试",
    httpErrorPrefix: "AI 服务请求失败",
  });
  const prompts = parsePrompts(completion.rawText, count, completion.finishReason);
  if (!prompts.length) logParseFailure("draft", cfg, completion);
  return { prompts, completion };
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
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

  const prompts = new Set<string>();
  const autoCount = count === 0;
  const maxAttempts = autoCount || (count === 1 && !onBatch) ? 2 : Math.ceil(count / cfg.batchSize) + 2;
  let lastCompletion: ChatCompletionResult | null = null;
  let formatRetryHint = false;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      signal?.throwIfAborted();
      const messages = buildMessages(requirement.trim(), count, prompts, systemPrompt, cfg.batchSize, formatRetryHint);
      const { prompts: batch, completion } = await requestBatch(messages, key || "", fetchImpl, cfg, count, signal);
      lastCompletion = completion;
      const added: string[] = [];
      for (const prompt of batch) {
        if (!prompts.has(prompt)) {
          prompts.add(prompt);
          added.push(prompt);
        }
        if (!autoCount && prompts.size === count) break;
      }
      if (added.length) {
        formatRetryHint = false;
        onBatch?.({ added, prompts: [...prompts], completed: prompts.size, total: autoCount ? prompts.size : count });
      }
      if (autoCount ? prompts.size > 0 : prompts.size === count) return [...prompts];
      if (completion.finishReason === "length" && !batch.length) {
        throw buildTruncatedError(completion);
      }
      formatRetryHint = !batch.length;
    } catch (error) {
      if (prompts.size > 0) (error as { partialPrompts?: string[] }).partialPrompts = [...prompts];
      throw error;
    }
  }
  const insufficient = (lastCompletion?.finishReason === "length" && prompts.size === 0
    ? buildTruncatedError(lastCompletion)
    : Object.assign(
        new Error(autoCount ? "AI 未能解析出有效的分镜提示词，请重试或调整提示词" : "AI 返回的有效提示词数量不足，请重试"),
        { status: 502 },
      )) as Error & { partialPrompts?: string[] };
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
  const parsed = tryParseJsonValue(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
}

function parseRefinedPrompt(content: unknown, supportsNegative: boolean, fallbackNegative: string): RefinePromptResult | null {
  const text = stripThinking(content);
  if (!text) return null;

  let obj: Record<string, unknown> | null = null;
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      obj = tryParseJsonObject(match[1].trim());
      if (obj) break;
    }
  }
  if (!obj) {
    for (const container of extractBalancedContainers(text)) {
      if (container.startsWith("{")) {
        obj = tryParseJsonObject(container);
        if (obj) break;
      }
    }
  }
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
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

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

  const completion = await requestChatCompletion({
    messages,
    key: key || "",
    fetchImpl,
    cfg,
    temperature: Math.min(cfg.temperature, 0.7),
    signal,
    abortMessage: "已取消优化",
    timeoutMessage: "AI 请求超时，请重试",
    httpErrorPrefix: "AI 服务请求失败",
  });

  const parsed = parseRefinedPrompt(completion.rawText, supportsNegative, negative.trim());
  if (!parsed) {
    logParseFailure("refine", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
    throw Object.assign(new Error("AI 返回的优化结果格式无效，请重试"), { status: 502 });
  }
  return parsed;
}

function cleanPlainPrompt(raw: string): string {
  const withoutThink = stripThinking(raw);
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
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置支持识图的语言模型或 API Key");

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

  const completion = await requestChatCompletion({
    messages,
    key: key || "",
    fetchImpl,
    cfg,
    temperature: Math.min(cfg.temperature, 0.7),
    signal,
    abortMessage: "已取消解析",
    timeoutMessage: "AI 解析超时，请重试",
    httpErrorPrefix: "AI 识图解析失败",
  });

  const prompt = cleanPlainPrompt(completion.rawText);
  if (!prompt) {
    logParseFailure("analyzeImage", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
    throw Object.assign(new Error("AI 未返回有效的提示词内容，请确认当前模型支持图片识别后重试"), { status: 502 });
  }
  return { prompt };
}

export interface StoryboardImageReviewResult {
  passed: boolean;
  reason: string;
  prompt?: string;
  negative?: string;
  summary?: string;
}

const storyboardReviewSystemPrompt = [
  "你是分镜画面质检与 Qwen 图像编辑提示词优化专家。你需要对比参考图（如有）、当前分镜正向/反向提示词与本次生成的分镜图，判断生成结果是否符合预期；如不符合预期，则针对问题优化提示词以便重新生成。",
  "重点检查三个维度：",
  "1. 内容与指令吻合度：景别、机位构图、人物姿势动作与神态、服装道具、场景环境、光线氛围及指定画面风格是否符合当前分镜正向提示词的核心预期。",
  "2. 参考图一致性（提供了参考图时）：图 1 主角（以及图 2/图 3 服饰或场景参考）的五官、脸型、发型、肤色、年龄特征与人物辨识度是否保持一致，没有严重跑脸、换人或服饰严重跑偏。",
  "3. 画面硬伤：是否存在明显手部/肢体畸形、多余肢体、人物结构崩坏、多余乱码文字/水印、严重裁切或画面崩坏。",
  "判定与调词原则：",
  "- 整体符合核心预期且无明显硬伤时，返回 passed: true；允许构图细节的自然发挥，不要因细微差异吹毛求疵。",
  "- 存在明显偏离预期、人物不像参考图或明显画面瑕疵时，返回 passed: false，并在原正向提示词与原反向提示词基础上做精准增量修正：保留原本正确的设定和参考图指代（如“图 1”“参考图中的人物”），用更具体明确的视觉描写强化或纠正偏差部位，并把需要避免的瑕疵提炼补充到反向提示词，同时清理冲突词。",
  "- 保持原提示词的语言习惯（默认中文），不要在提示词里混入解释说明。",
  "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何额外解释：",
  "{\"passed\": true 或 false, \"reason\": \"50字以内说明通过结论或核心问题\", \"prompt\": \"当 passed 为 false 时给出优化后的完整正向提示词；passed 为 true 时留空字符串\", \"negative\": \"当 passed 为 false 时给出优化后的完整反向提示词；passed 为 true 时留空字符串\", \"summary\": \"当 passed 为 false 时40字以内简述提示词调整要点；passed 为 true 时留空字符串\"}。",
].join("\n");

function parseStoryboardReview(
  content: unknown,
  fallbackPrompt: string,
  fallbackNegative: string,
): StoryboardImageReviewResult | null {
  const text = stripThinking(content);
  if (!text) return null;

  let obj: Record<string, unknown> | null = null;
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      obj = tryParseJsonObject(match[1].trim());
      if (obj) break;
    }
  }
  if (!obj) {
    for (const container of extractBalancedContainers(text)) {
      if (container.startsWith("{")) {
        obj = tryParseJsonObject(container);
        if (obj) break;
      }
    }
  }
  if (!obj) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) obj = tryParseJsonObject(text.slice(start, end + 1));
  }
  if (!obj) return null;

  let passed: boolean | null = null;
  if (typeof obj.passed === "boolean") passed = obj.passed;
  else if (typeof obj.passed === "string") {
    const norm = obj.passed.trim().toLowerCase();
    if (norm === "true" || norm === "pass" || norm === "yes") passed = true;
    else if (norm === "false" || norm === "fail" || norm === "no") passed = false;
  } else if (typeof obj.pass === "boolean") {
    passed = obj.pass;
  }
  if (passed === null) return null;

  const rawReason = obj.reason ?? obj.feedback ?? obj.comment ?? obj.issue;
  const reason = typeof rawReason === "string" && rawReason.trim()
    ? rawReason.trim().slice(0, 300)
    : (passed ? "画面符合预期" : "生成结果与预期存在偏差");

  if (passed) return { passed: true, reason };

  const rawPrompt = obj.prompt ?? obj.positive ?? obj.positivePrompt ?? obj.positive_prompt ?? obj.adjustedPrompt ?? obj.adjusted_prompt;
  const nextPrompt = typeof rawPrompt === "string" && rawPrompt.trim() ? rawPrompt.trim() : fallbackPrompt;
  const rawNegative = obj.negative ?? obj.negativePrompt ?? obj.negative_prompt ?? obj.adjustedNegative ?? obj.adjusted_negative;
  const nextNegative = typeof rawNegative === "string" ? rawNegative.trim() : fallbackNegative;
  const rawSummary = obj.summary ?? obj.changes ?? obj.adjustment;
  const summary = typeof rawSummary === "string" && rawSummary.trim()
    ? rawSummary.trim().slice(0, 200)
    : (nextPrompt !== fallbackPrompt ? "已按质检结果微调提示词" : "换随机种子重绘");

  return {
    passed: false,
    reason,
    prompt: nextPrompt,
    negative: nextNegative,
    summary,
  };
}

export async function reviewStoryboardImage(
  {
    prompt,
    negative = "",
    styleLabel,
    stylePrompt,
    generatedImage,
    references = [],
    previousAttempts = [],
    attempt = 1,
    maxRetries = 2,
  }: {
    prompt: string;
    negative?: string;
    styleLabel?: string;
    stylePrompt?: string;
    generatedImage: { mimeType: string; bytes: Uint8Array };
    references?: { filename: string; mimeType: string; bytes: Uint8Array }[];
    previousAttempts?: { attempt: number; reason: string; summary?: string }[];
    attempt?: number;
    maxRetries?: number;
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
): Promise<StoryboardImageReviewResult> {
  const cfg = normalizeAiConfig(config);
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先在 API 配置中设置支持识图的视觉模型密钥");

  const canRetry = attempt <= maxRetries;
  const headerLines = [
    `当前是第 ${attempt} 轮生成结果检查（最多允许自动调词重绘 ${maxRetries} 次${canRetry ? "，若不通过将自动按你调整后的提示词重绘" : "，本轮为最终复检，只需评估结果并简述结论"}）。`,
    `【当前分镜正向提示词】\n${prompt.trim()}`,
    `【当前反向提示词】\n${negative.trim() || "（空）"}`,
  ];
  if (stylePrompt?.trim()) {
    headerLines.push(`【期望画面风格${styleLabel ? `：${styleLabel}` : ""}】\n${stylePrompt.trim()}`);
  }
  if (previousAttempts.length) {
    const historyText = previousAttempts
      .map(item => `第 ${item.attempt} 轮问题：${item.reason}${item.summary ? `；已做调整：${item.summary}` : ""}`)
      .join("\n");
    headerLines.push(`【前序重试记录（避免重复同样的问题或来回摇摆）】\n${historyText}`);
  }

  const contentParts: Record<string, unknown>[] = [
    { type: "text", text: headerLines.join("\n\n") },
  ];

  references.forEach((ref, idx) => {
    contentParts.push(
      { type: "text", text: `【参考图 - 图 ${idx + 1}（${ref.filename}）】` },
      {
        type: "image_url",
        image_url: { url: `data:${ref.mimeType};base64,${Buffer.from(ref.bytes).toString("base64")}` },
      },
    );
  });

  contentParts.push(
    { type: "text", text: "【本次生成的分镜图（待检查）】请结合以上参考图与提示词进行质检，并按要求输出严格 JSON 对象。" },
    {
      type: "image_url",
      image_url: { url: `data:${generatedImage.mimeType};base64,${Buffer.from(generatedImage.bytes).toString("base64")}` },
    },
  );

  const completion = await requestChatCompletion({
    messages: [
      { role: "system", content: storyboardReviewSystemPrompt },
      { role: "user", content: contentParts },
    ],
    key: key || "",
    fetchImpl,
    cfg,
    temperature: Math.min(cfg.temperature, 0.4),
    signal,
    abortMessage: "已取消 AI 质检",
    timeoutMessage: "AI 质检超时",
    httpErrorPrefix: "AI 视觉质检请求失败",
  });

  const parsed = parseStoryboardReview(completion.rawText, prompt.trim(), negative.trim());
  if (!parsed) {
    logParseFailure("reviewStoryboardImage", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
    throw Object.assign(new Error("AI 返回的质检结果格式无效，请确认当前模型支持图片识别"), { status: 502 });
  }
  return parsed;
}

export interface PlannedLookDraft {
  key: string;
  characterIndex: number;
  name: string;
  outfitDescription: string;
  useBaseDirectly: boolean;
  prompt: string;
  reuseExistingId?: string | null;
}

export interface PlannedSceneDraft {
  key: string;
  name: string;
  description: string;
  prompt: string;
  reuseExistingId?: string | null;
}

export interface PlannedShotDraft {
  name: string;
  lookKeys: string[];
  sceneKey: string | null;
  prompt: string;
  videoMotion: string;
  durationSec: number;
}

export interface VideoPipelinePlanResult {
  title: string;
  looks: PlannedLookDraft[];
  scenes: PlannedSceneDraft[];
  shots: PlannedShotDraft[];
}

function parsePipelinePlan(
  content: unknown,
  characterCount: number,
  validLookIds: Set<string> = new Set(),
  validSceneIds: Set<string> = new Set(),
): VideoPipelinePlanResult | null {
  const text = stripThinking(content);
  if (!text) return null;

  let obj: Record<string, unknown> | null = null;
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      obj = tryParseJsonObject(match[1].trim());
      if (obj) break;
    }
  }
  if (!obj) {
    obj = tryParseJsonObject(text);
  }
  if (!obj) {
    for (const container of extractBalancedContainers(text)) {
      if (container.startsWith("{")) {
        obj = tryParseJsonObject(container);
        if (obj) break;
      }
    }
  }
  if (!obj) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) obj = tryParseJsonObject(text.slice(start, end + 1));
  }
  if (!obj) return null;

  const rawShots = Array.isArray(obj.shots)
    ? obj.shots
    : Array.isArray(obj.storyboard)
      ? obj.storyboard
      : [];
  if (!rawShots.length) return null;

  const safeCharCount = Math.max(1, characterCount);
  const rawLooks = Array.isArray(obj.looks)
    ? obj.looks
    : Array.isArray(obj.characterLooks)
      ? obj.characterLooks
      : [];
  const looks: PlannedLookDraft[] = [];
  const lookKeys = new Set<string>();

  rawLooks.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const rawKey = typeof row.key === "string" && row.key.trim()
      ? row.key.trim()
      : typeof row.id === "string" && row.id.trim()
        ? row.id.trim()
        : `look_${idx + 1}`;
    if (lookKeys.has(rawKey)) return;
    const rawCharIdx = Number(row.characterIndex ?? row.character_index ?? 1);
    const characterIndex = Number.isInteger(rawCharIdx) && rawCharIdx >= 1 && rawCharIdx <= safeCharCount
      ? rawCharIdx
      : 1;
    const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
    const useBaseDirectly = typeof row.useBaseDirectly === "boolean"
      ? row.useBaseDirectly
      : typeof row.use_base_directly === "boolean"
        ? row.use_base_directly
        : !prompt;
    const name = typeof row.name === "string" && row.name.trim()
      ? row.name.trim().slice(0, 48)
      : (useBaseDirectly ? "基础原图穿搭" : `造型 ${idx + 1}`);
    const outfitDescription = typeof row.outfitDescription === "string" && row.outfitDescription.trim()
      ? row.outfitDescription.trim().slice(0, 200)
      : typeof row.description === "string"
        ? row.description.trim().slice(0, 200)
        : "";
    const rawReuseLookId = typeof row.reuseExistingId === "string"
      ? row.reuseExistingId.trim()
      : typeof row.reuse_existing_id === "string"
        ? row.reuse_existing_id.trim()
        : "";
    const reuseExistingId = rawReuseLookId && validLookIds.has(rawReuseLookId) ? rawReuseLookId : null;
    lookKeys.add(rawKey);
    looks.push({
      key: rawKey,
      characterIndex,
      name,
      outfitDescription,
      useBaseDirectly: reuseExistingId ? false : (useBaseDirectly || !prompt),
      prompt: useBaseDirectly ? "" : prompt,
      ...(reuseExistingId ? { reuseExistingId } : {}),
    });
  });

  if (!looks.length) {
    looks.push({
      key: "look_1",
      characterIndex: 1,
      name: "原图默认穿搭",
      outfitDescription: "沿用基础人物图原穿搭",
      useBaseDirectly: true,
      prompt: "",
    });
    lookKeys.add("look_1");
  }

  const rawScenes = Array.isArray(obj.scenes) ? obj.scenes : [];
  const scenes: PlannedSceneDraft[] = [];
  const sceneKeys = new Set<string>();

  rawScenes.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const rawReuseSceneId = typeof row.reuseExistingId === "string"
      ? row.reuseExistingId.trim()
      : typeof row.reuse_existing_id === "string"
        ? row.reuse_existing_id.trim()
        : "";
    const reuseExistingId = rawReuseSceneId && validSceneIds.has(rawReuseSceneId) ? rawReuseSceneId : null;
    const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
    if (!prompt && !reuseExistingId) return;
    const rawKey = typeof row.key === "string" && row.key.trim()
      ? row.key.trim()
      : typeof row.id === "string" && row.id.trim()
        ? row.id.trim()
        : `scene_${idx + 1}`;
    if (sceneKeys.has(rawKey)) return;
    const name = typeof row.name === "string" && row.name.trim()
      ? row.name.trim().slice(0, 48)
      : `场景 ${idx + 1}`;
    const description = typeof row.description === "string" ? row.description.trim().slice(0, 200) : "";
    sceneKeys.add(rawKey);
    scenes.push({
      key: rawKey,
      name,
      description,
      prompt,
      ...(reuseExistingId ? { reuseExistingId } : {}),
    });
  });

  const shots: PlannedShotDraft[] = [];
  rawShots.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const prompt = pickPromptField(row);
    if (!prompt) return;

    const rawSceneKey = typeof row.sceneKey === "string"
      ? row.sceneKey.trim()
      : typeof row.scene_key === "string"
        ? row.scene_key.trim()
        : "";
    const sceneKey = rawSceneKey && sceneKeys.has(rawSceneKey) ? rawSceneKey : null;

    const rawLookList = Array.isArray(row.lookKeys)
      ? row.lookKeys
      : Array.isArray(row.look_keys)
        ? row.look_keys
        : typeof row.lookKey === "string"
          ? [row.lookKey]
          : [];
    const maxLooks = sceneKey ? 2 : 3;
    const resolvedLookKeys: string[] = [];
    for (const k of rawLookList) {
      if (typeof k === "string" && lookKeys.has(k.trim()) && !resolvedLookKeys.includes(k.trim())) {
        resolvedLookKeys.push(k.trim());
        if (resolvedLookKeys.length >= maxLooks) break;
      }
    }
    if (!resolvedLookKeys.length && !sceneKey && looks[0]) {
      resolvedLookKeys.push(looks[0].key);
    }

    const rawDur = Number(row.durationSec ?? row.duration_sec ?? row.seconds ?? 5);
    const durationSec = Number.isFinite(rawDur) ? Math.min(10, Math.max(2, Math.round(rawDur))) : 5;
    const rawMotion = row.videoMotion ?? row.video_motion ?? row.motion ?? row.action;
    const videoMotion = typeof rawMotion === "string" ? rawMotion.trim().slice(0, 400) : "";
    const pad = rawShots.length >= 100 ? 3 : 2;
    const name = typeof row.name === "string" && row.name.trim()
      ? row.name.trim().slice(0, 40)
      : `第 ${String(idx + 1).padStart(pad, "0")} 镜`;

    shots.push({
      name,
      lookKeys: resolvedLookKeys,
      sceneKey,
      prompt,
      videoMotion,
      durationSec,
    });
  });

  if (!shots.length) return null;

  const title = typeof obj.title === "string" && obj.title.trim()
    ? obj.title.trim().slice(0, 48)
    : "视频分镜项目";

  return { title, looks, scenes, shots };
}

export async function planVideoPipeline(
  {
    script,
    count = 0,
    aspectRatio = "16:9",
    styleLabel = "",
    stylePrompt = "",
    characters = [],
    existingLooks = [],
    existingScenes = [],
    storyContext = "",
    systemPrompt = defaultPipelinePlanSystemPrompt,
  }: {
    script: string;
    count?: number;
    aspectRatio?: string;
    styleLabel?: string;
    stylePrompt?: string;
    characters?: { name: string; description?: string }[];
    existingLooks?: { id: string; characterIndex: number; name: string; outfitDescription?: string; ready: boolean }[];
    existingScenes?: { id: string; name: string; description?: string; ready: boolean }[];
    storyContext?: string;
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
): Promise<VideoPipelinePlanResult> {
  validateSystemPrompt(systemPrompt);
  if (typeof script !== "string" || !script.trim() || script.length > 8000) {
    throw Object.assign(new Error("请输入 1 至 8000 字的脚本文本"), { status: 400 });
  }
  if (!Number.isInteger(count) || count < 0 || count > 30) {
    throw Object.assign(new Error("分镜数量需为 0（自动）或 1 至 30 的整数"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

  const charLines = characters.length
    ? characters.map((c, i) => `人物 ${i + 1}（characterIndex = ${i + 1}）：${c.name || `角色${i + 1}`}${c.description?.trim() ? ` —— ${c.description.trim()}` : ""}`)
    : ["人物 1（characterIndex = 1）：主角（用户将绑定其基础人物图）"];

  const userLines: string[] = [
    `【目标画幅比例】${aspectRatio}`,
    `【分镜数量要求】${count === 0 ? "请根据剧情节奏自动合理拆镜（通常 3 至 12 镜，若脚本明确指定镜数则遵循脚本）" : `严格拆分为 ${count} 个连续分镜`}`,
    `【基础人物列表】\n${charLines.join("\n")}`,
  ];
  if (storyContext.trim()) {
    userLines.push(`【所属系列故事背景与大纲参考】\n${storyContext.trim().slice(0, 2000)}`);
  }
  if (existingLooks.length) {
    const lines = existingLooks.map(
      l => `- existingId="${l.id}" | 人物 ${l.characterIndex} | 造型名：${l.name}${l.outfitDescription ? `（${l.outfitDescription}）` : ""} | ${l.ready ? "已有定妆图可直接复用" : "已建档待生成"}`,
    );
    userLines.push(
      `【故事库已有角色服饰造型（本集若穿同套衣服请务必优先复用）】\n${lines.join("\n")}\n说明：复用已有造型时，在 looks 项中填写 "reuseExistingId": "<对应existingId>"，不要为同一套衣服重复新建。`,
    );
  }
  if (existingScenes.length) {
    const lines = existingScenes.map(
      s => `- existingId="${s.id}" | 场景名：${s.name}${s.description ? `（${s.description}）` : ""} | ${s.ready ? "已有固定场景图可直接复用" : "已建档待生成"}`,
    );
    userLines.push(
      `【故事库已有固定场景（本集若回到同场景请务必优先复用）】\n${lines.join("\n")}\n说明：复用已有固定场景时，在 scenes 项中填写 "reuseExistingId": "<对应existingId>"，不要为同一固定场景重复新建。`,
    );
  }
  if (stylePrompt.trim()) {
    userLines.push(`【全局画面风格预设：${styleLabel || "自定义"}】\n所有定妆图、固定场景空镜和分镜画面都必须贯彻以下视觉风格：${stylePrompt.trim()}`);
  }
  userLines.push(`【剧情脚本文本】\n${script.trim()}`);
  userLines.push("请严格按照系统提示的 JSON 格式输出完整的视频策划方案（只输出 JSON 对象本身）。");

  const validLookIds = new Set(existingLooks.map(l => l.id));
  const validSceneIds = new Set(existingScenes.map(s => s.id));
  const baseMessages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userLines.join("\n\n") },
  ];

  let lastCompletion: ChatCompletionResult | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const messages = attempt === 0
      ? baseMessages
      : [
          ...baseMessages,
          {
            role: "user",
            content: "注意：上次未能解析出有效 JSON。请只输出一个完整合法的 JSON 对象（以 { 开头、以 } 结尾），包含 title、looks、scenes、shots，不要输出任何额外说明或代码块。",
          },
        ];
    const completion = await requestChatCompletion({
      messages,
      key: key || "",
      fetchImpl,
      cfg,
      temperature: Math.min(cfg.temperature, 0.75),
      signal,
      abortMessage: "已取消 AI 策划拆解",
      timeoutMessage: "AI 策划拆解超时，请重试",
      httpErrorPrefix: "AI 策划拆解请求失败",
    });
    lastCompletion = completion;
    const parsed = parsePipelinePlan(completion.rawText, characters.length || 1, validLookIds, validSceneIds);
    if (parsed) return parsed;
    logParseFailure("planVideoPipeline", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
  }

  if (lastCompletion?.finishReason === "length") throw buildTruncatedError(lastCompletion);
  throw Object.assign(new Error("AI 返回的视频策划 JSON 无效，请重试或精简脚本"), { status: 502 });
}

export const defaultStoryExpandSystemPrompt = [
  "你是资深系列短剧总编剧与视觉统筹。根据用户提供的世界观背景、视觉风格、出场人物和简短故事想法，将其拓展为一个结构完整、情感递进、画面感强的多集连续故事，并规划出每一集的独立成片剧本。",
  "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块、解释或多余前后缀。",
  "策划原则：",
  "1. 全剧大纲（outline）：200 至 500 字，完整交代故事世界观、主线冲突、人物弧光与收束结局，基调严格贴合用户设定的背景与视觉风格。",
  "2. 分集规划（episodes）：",
  "   - 每集既是独立可观看的短视频单元（通常 4 至 8 个分镜、20 至 50 秒），又与前后集形成紧密的连续剧情推进；",
  "   - 每集的 synopsis（本集详细剧情脚本，150 至 360 字）必须写得足够具体以便后续直接拆解分镜：明确点出核心场景地点（优先在多集中复用核心固定场景以增强连续性）、人物服饰或换装变化、关键动作事件、情绪转折以及 1 至 2 句精炼自然的标志性台词；",
  "   - 每集的 continuityNote（40 至 100 字）写明如何承接上一集以及留给下一集的钩子/悬念（最后一集写明全剧余韵与收束）；",
  "   - suggestedShots 给出 4 至 10 的整数建议镜数。",
  "严格按以下 JSON 格式输出：",
  "{\"title\":\"故事总标题(16字内)\",\"outline\":\"拓展后的完整全剧大纲\",\"episodes\":[{\"episodeNumber\":1,\"title\":\"本集标题(12字内)\",\"synopsis\":\"本集详细剧情脚本\",\"continuityNote\":\"承上启下与结尾钩子\",\"suggestedShots\":6}]}",
].join("\n");

export interface ExpandedStoryEpisodeDraft {
  episodeNumber: number;
  title: string;
  synopsis: string;
  continuityNote: string;
  suggestedShots: number;
}

export interface ExpandedStoryPlanResult {
  title: string;
  outline: string;
  episodes: ExpandedStoryEpisodeDraft[];
}

function parseExpandedStory(content: unknown): ExpandedStoryPlanResult | null {
  const text = stripThinking(content);
  if (!text) return null;

  let obj: Record<string, unknown> | null = null;
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      obj = tryParseJsonObject(match[1].trim());
      if (obj) break;
    }
  }
  if (!obj) obj = tryParseJsonObject(text);
  if (!obj) {
    for (const container of extractBalancedContainers(text)) {
      if (container.startsWith("{")) {
        obj = tryParseJsonObject(container);
        if (obj) break;
      }
    }
  }
  if (!obj) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) obj = tryParseJsonObject(text.slice(start, end + 1));
  }
  if (!obj) return null;

  const rawEpisodes = Array.isArray(obj.episodes) ? obj.episodes : [];
  const episodes: ExpandedStoryEpisodeDraft[] = [];
  rawEpisodes.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const synopsis = typeof row.synopsis === "string" && row.synopsis.trim()
      ? row.synopsis.trim()
      : typeof row.script === "string" && row.script.trim()
        ? row.script.trim()
        : typeof row.summary === "string"
          ? row.summary.trim()
          : "";
    if (!synopsis) return;
    const title = typeof row.title === "string" && row.title.trim()
      ? row.title.trim().slice(0, 48)
      : `第 ${idx + 1} 集`;
    const continuityNote = typeof row.continuityNote === "string"
      ? row.continuityNote.trim().slice(0, 300)
      : typeof row.continuity_note === "string"
        ? row.continuity_note.trim().slice(0, 300)
        : "";
    const rawShots = Number(row.suggestedShots ?? row.suggested_shots ?? 6);
    const suggestedShots = Number.isFinite(rawShots) ? Math.min(16, Math.max(3, Math.round(rawShots))) : 6;
    episodes.push({
      episodeNumber: episodes.length + 1,
      title,
      synopsis,
      continuityNote,
      suggestedShots,
    });
  });

  if (!episodes.length) return null;
  const title = typeof obj.title === "string" && obj.title.trim() ? obj.title.trim().slice(0, 48) : "系列故事";
  const outline = typeof obj.outline === "string" ? obj.outline.trim() : "";
  return { title, outline, episodes };
}

export async function expandStoryPlan(
  {
    background = "",
    premise,
    episodeCount = 0,
    aspectRatio = "16:9",
    styleLabel = "",
    stylePrompt = "",
    characters = [],
    systemPrompt = defaultStoryExpandSystemPrompt,
  }: {
    background?: string;
    premise: string;
    episodeCount?: number;
    aspectRatio?: string;
    styleLabel?: string;
    stylePrompt?: string;
    characters?: { name: string; description?: string }[];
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
): Promise<ExpandedStoryPlanResult> {
  validateSystemPrompt(systemPrompt);
  if (typeof premise !== "string" || !premise.trim() || premise.length > 6000) {
    throw Object.assign(new Error("请输入 1 至 6000 字的故事想法或简短描述"), { status: 400 });
  }
  if (!Number.isInteger(episodeCount) || episodeCount < 0 || episodeCount > 20) {
    throw Object.assign(new Error("规划集数需为 0（自动）或 1 至 20 的整数"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

  const lines: string[] = [
    `【目标画幅】${aspectRatio}`,
    `【规划剧集数量】${episodeCount === 0 ? "请根据故事体量自动规划 3 至 6 集完整连贯的剧集" : `严格规划为 ${episodeCount} 集连续剧集`}`,
  ];
  if (stylePrompt.trim()) {
    lines.push(`【全局画面风格：${styleLabel || "自定义"}】\n${stylePrompt.trim()}`);
  }
  if (background.trim()) {
    lines.push(`【世界观与背景设定】\n${background.trim()}`);
  }
  if (characters.length) {
    lines.push(
      `【已设定基础人物】\n${characters.map((c, i) => `人物 ${i + 1}：${c.name || `角色${i + 1}`}${c.description?.trim() ? ` —— ${c.description.trim()}` : ""}`).join("\n")}`,
    );
  }
  lines.push(`【用户核心想法 / 简单描述】\n${premise.trim()}`);
  lines.push("请将其拓展为完整故事并规划好每一集，严格只输出一个 JSON 对象。");

  const baseMessages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: lines.join("\n\n") },
  ];

  let lastCompletion: ChatCompletionResult | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const messages = attempt === 0
      ? baseMessages
      : [
          ...baseMessages,
          {
            role: "user",
            content: "注意：上次未能解析出有效 JSON。请严格只输出一个合法 JSON 对象，包含 title、outline 和 episodes 数组。",
          },
        ];
    const completion = await requestChatCompletion({
      messages,
      key: key || "",
      fetchImpl,
      cfg,
      temperature: Math.min(cfg.temperature, 0.85),
      signal,
      abortMessage: "已取消故事拓展规划",
      timeoutMessage: "AI 故事拓展超时，请重试",
      httpErrorPrefix: "AI 故事拓展请求失败",
    });
    lastCompletion = completion;
    const parsed = parseExpandedStory(completion.rawText);
    if (parsed) return parsed;
    logParseFailure("expandStoryPlan", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
  }

  if (lastCompletion?.finishReason === "length") throw buildTruncatedError(lastCompletion);
  throw Object.assign(new Error("AI 返回的故事规划 JSON 无效，请重试"), { status: 502 });
}

export async function rewriteStoryEpisode(
  {
    storyTitle = "",
    background = "",
    outline = "",
    episodeNumber,
    currentTitle = "",
    currentSynopsis = "",
    prevSummary = "",
    nextSummary = "",
    feedback = "",
    characters = [],
    styleLabel = "",
    stylePrompt = "",
  }: {
    storyTitle?: string;
    background?: string;
    outline?: string;
    episodeNumber: number;
    currentTitle?: string;
    currentSynopsis?: string;
    prevSummary?: string;
    nextSummary?: string;
    feedback?: string;
    characters?: { name: string; description?: string }[];
    styleLabel?: string;
    stylePrompt?: string;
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
): Promise<ExpandedStoryEpisodeDraft> {
  const cfg = normalizeAiConfig(config);
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

  const system = [
    "你是系列短剧编剧。根据全剧大纲、前后集剧情与用户的修改意见，重写或扩写指定单集的详细剧情脚本，使其更具画面感、明确交代核心固定场景、服装穿搭细节与自然台词，便于直接进入分镜与视频流水线。",
    "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何解释：",
    "{\"title\":\"本集标题(12字内)\",\"synopsis\":\"180至400字可直接拆镜的本集详细剧情脚本\",\"continuityNote\":\"40至100字承上启下与结尾钩子\",\"suggestedShots\":6}",
  ].join("\n");

  const lines: string[] = [
    `【系列故事】${storyTitle || "未命名故事"} · 正在重写第 ${episodeNumber} 集`,
  ];
  if (background.trim()) lines.push(`【世界观背景】\n${background.trim()}`);
  if (stylePrompt.trim()) lines.push(`【风格预设：${styleLabel || "自定义"}】\n${stylePrompt.trim()}`);
  if (outline.trim()) lines.push(`【全剧大纲】\n${outline.trim().slice(0, 1600)}`);
  if (characters.length) {
    lines.push(`【出场人物】\n${characters.map((c, i) => `人物 ${i + 1}：${c.name}${c.description ? `（${c.description}）` : ""}`).join("\n")}`);
  }
  if (prevSummary.trim()) lines.push(`【上一集剧情】\n${prevSummary.trim().slice(0, 600)}`);
  if (nextSummary.trim()) lines.push(`【下一集剧情】\n${nextSummary.trim().slice(0, 600)}`);
  if (currentTitle.trim() || currentSynopsis.trim()) {
    lines.push(`【当前第 ${episodeNumber} 集原稿】\n标题：${currentTitle}\n内容：${currentSynopsis}`);
  }
  lines.push(`【修改/扩写要求】\n${feedback.trim() || "请扩写得更具戏剧张力、画面细节与人物情绪，并确保与前后集紧密连贯。"}`);

  const completion = await requestChatCompletion({
    messages: [
      { role: "system", content: system },
      { role: "user", content: lines.join("\n\n") },
    ],
    key: key || "",
    fetchImpl,
    cfg,
    temperature: Math.min(cfg.temperature, 0.8),
    signal,
    abortMessage: "已取消单集重写",
    timeoutMessage: "AI 单集重写超时，请重试",
    httpErrorPrefix: "AI 单集重写请求失败",
  });

  const text = stripThinking(completion.rawText);
  let obj: Record<string, unknown> | null = null;
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      obj = tryParseJsonObject(match[1].trim());
      if (obj) break;
    }
  }
  if (!obj) obj = tryParseJsonObject(text);
  if (!obj) {
    for (const container of extractBalancedContainers(text)) {
      if (container.startsWith("{")) {
        obj = tryParseJsonObject(container);
        if (obj) break;
      }
    }
  }
  const synopsis = typeof obj?.synopsis === "string" ? obj.synopsis.trim() : "";
  if (!obj || !synopsis) {
    logParseFailure("rewriteStoryEpisode", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
    throw Object.assign(new Error("AI 返回的单集重写 JSON 无效，请重试"), { status: 502 });
  }
  const rawShots = Number(obj.suggestedShots ?? obj.suggested_shots ?? 6);
  return {
    episodeNumber,
    title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim().slice(0, 48) : (currentTitle || `第 ${episodeNumber} 集`),
    synopsis,
    continuityNote: typeof obj.continuityNote === "string" ? obj.continuityNote.trim().slice(0, 300) : "",
    suggestedShots: Number.isFinite(rawShots) ? Math.min(16, Math.max(3, Math.round(rawShots))) : 6,
  };
}
