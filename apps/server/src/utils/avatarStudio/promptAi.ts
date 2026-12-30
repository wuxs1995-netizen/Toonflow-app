import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Context, ImageContent, Message, TextContent } from "@earendil-works/pi-ai";
import { existsSync, readFile } from "@toonflow/file";
import { getConfiguredModel, getConfiguredProviders, listAiModels, providerSchema, streamAi } from "@/utils/ai";
import { requireDirectModelAccess } from "@/utils/multiTenant/gateway";
import { defaultAiConfig } from "./config";
import { shrinkImageForVision } from "./mediaVision";
import type { AiConfig, ShotFirstFrameMode, ShotTransitionType, StudioAiBinding, StudioAiModelRef } from "./types";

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
  "5. 同时为每镜规划视频动态与剪辑衔接（切忌把各镜当成孤立短片）：",
  "   - videoMotion（40~120字）：写清该镜的动态动作、运镜（推拉摇移跟）、环境声效、贴合剧情的简短自然台词（无台词则写明无台词），并明确交代本镜结尾如何自然引出下一镜（禁止每镜都在动作彻底结束并停稳定格后才切）；",
  "   - durationSec（2 至 8 秒，可精确到 0.5 秒，如 2.5、3、3.5、4.5、5、6）：必须从整部短片的叙事节奏出发拉开长短对比，切忌全部平均填 5 秒——氛围建立/纯空镜/瞬时反应动作给 2~3.5 秒，常规动作或简短台词（≤8字）给 4~5 秒，较长台词（9~18字）或核心情绪/结尾悬念给 5~6.5 秒；",
  "   - entryCue（15~50字）：本镜开头如何承接上一镜的动势、视线、光效或声音（第 1 镜写开场起势）；",
  "   - exitCue（15~50字）：本镜最后 0.6~1.2 秒必须把什么动作、视线、光线或声音递给下一镜，确保动作中剪辑（Cut on Action），绝不出现前镜刹停后镜撞击之类的矛盾（最后一镜写收束余韵）；",
  "   - transitionOut：本镜切往下一镜的转场方式，仅允许 \"cut\"（常规硬切，默认）、\"flashWhite\"（强光/过曝/穿越闪白）、\"fadeBlack\"（大时间跨度/昏迷黑场）、\"dissolve\"（回忆/舒缓叠化）；最后一镜填 \"cut\"。",
  "",
  "严格按以下 JSON 结构输出：",
  "{\"title\":\"短片标题(16字内)\",\"looks\":[{\"key\":\"look_1\",\"characterIndex\":1,\"name\":\"造型简称\",\"outfitDescription\":\"服饰简述\",\"useBaseDirectly\":false,\"prompt\":\"Qwen定妆提示词\"}],\"scenes\":[{\"key\":\"scene_1\",\"name\":\"场景简称\",\"description\":\"场景简述\",\"prompt\":\"Krea2空镜提示词\"}],\"shots\":[{\"name\":\"第 01 镜\",\"lookKeys\":[\"look_1\"],\"sceneKey\":\"scene_1\",\"prompt\":\"Qwen分镜正向提示词\",\"videoMotion\":\"视频动作、运镜与可选简短台词\",\"durationSec\":3.5,\"entryCue\":\"入画承接\",\"exitCue\":\"出画递出给下一镜的动势或信号\",\"transitionOut\":\"cut\"}]}",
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
  "硬性约束：本次实际上传的参考图仅有用户列表明确给出的 <Picture 1> 至 <Picture N>（每张对应一个完整分镜画面），严禁引用大于 N 的图片编号，也不得把原始生图提示词里的“图 1/图 2/图 3”混同为 H3 的参考图编号。",
  "语言硬约束（极其重要）：整条 H3 提示词的 6 个段落正文必须全部使用自然英文书写，中文仅允许出现在 <d>[Chinese] 台词内容</d> 标签内部！严禁在 <d> 前面、</d> 后面以及 <d></d> 标签外的任何位置出现中文字符或中文全角标点（防止视频模型将标签外的中文误识别为对白输出）；用户输入中的中文画面、音色、声场与动作信息须准确转写为一致的英文描述。",
  "必须严格按以下 6 个英文段落键名顺序组织（保留 <Subject 1>、<Picture 1>、[Shot 1]、At 00:xx.xxx、(S1): <d>[Chinese] 台词内容</d> 等 H3 原生语法）：",
  "1. subject_definitions:",
  "   定义核心角色与场景主体（如 <Subject 1> is the character in <Picture 1>.），概括跨镜保持一致的核心外貌、发型与服饰；多人出场时按出场图号补充 <Subject 2> 等，且跨镜复用同一主体名。",
  "2. summary:",
  "   以 [reference generation] 开头，一句话概括整体画面风格（严格贯彻用户指定的预设风格）、画质质感与多镜头连续叙事属性。",
  "3. retention_analysis:",
  "   逐条列出 <Picture 1> 至 <Picture N>（例如 <Picture 1>: fully_preserved - ...），明确说明每张参考分镜图对应哪一镜的画面、人物身份、服装、场景与风格特征。",
  "4. detailed_description:",
  "   按用户提供的精确实际时长，将全部 N 个分镜按顺序编排为紧凑连贯的多镜头时间轴，每个镜头标明精确起止时间范围与对应参考图，且总时长严格覆盖到末帧：",
  "   - 第 1 镜格式：[Shot 1] (00:00.000 - 00:xx.xxx): 基于 <Picture 1>，描述起始景别、动作起势、表情变化、运镜方式与画面细节；若用户注明固定首帧，必须从 <Picture 1> 当前构图自然启动。",
  "   - 后续镜头格式：At 00:xx.xxx, hard cut to [Shot 2] (00:xx.xxx - 00:yy.yyy): 切至 <Picture 2> 的构图与场景（若为白光过曝或闪回切场可写 flash white cut / match cut），描述本镜连贯动作、情绪递进与镜头运动……依此类推直至 [Shot N] 结束于目标实际总时长。",
  "   - 剪辑连贯性硬要求：采用动作中剪辑（Cut on Action）与视线/声音接切，前一个镜头最后 0.5~0.8 秒必须主动向下一镜递出动势、转身、视线转向或光效变化，严禁每个镜头都在动作彻底停死并静止发呆后才硬切！若本条属于全集多个场次之一，还须落实本段开头的入画承接与结尾的出画递出。",
  "   - 对白与口型（非静音模式下允许并支持根据脚本或剧情情绪在合适镜头加入简短自然对白；若脚本已有台词则忠实放进标签）：",
  "     * 单人对白写为 (S1): <d>[Chinese] 台词内容</d>（英文用 [English]、日文用 [Japanese] 等）；多人同说写为 (S1,S2): <d>[Chinese] 台词内容</d>；若用户提供了全集角色音色锚点表，必须严格沿用指定的说话人编号（S1/S2/S3），并将固定音色描述转写为跨镜一致的英文，同一角色跨镜绝不换编号或变声。",
  "     * 画外音用英文注明 off-screen 并写明画内可见角色嘴唇闭合（lips remain closed）；跨镜续说可用 <scenetrans>，中途截断可用 <cutoff>。",
  "     * 每镜 <d></d> 内最多 1 句简短台词，控制语速不超过约 5 字/秒（确保在该镜时间窗内从容念完，长句拆镜）；<d> 前面的音色、语气、动作起势与 </d> 后面的收尾动作、闭唇状态、出画递出及后续描写必须全部使用英文书写，严禁在 <d> 前面或 </d> 后面接任何中文字符或中文全角标点（例如 speaks softly in a warm young female voice (S1): <d>[Chinese] 台词内容</d> After speaking, <Subject 1> lowers her gaze and closes her lips tightly, with no further speech.）。",
  "     * 无对白的镜头（或静音模式）必须用英文显式写明 No dialogue, lips remain closed throughout.",
  "   - 严格贯彻用户指定的风格预设（如手机实拍的手持微晃与生活感、电影写实的镜头语言、日系胶片光影等），统一用英文描述。",
  "5. overall_soundscape:",
  "   用英文写清贯穿全段及随镜自然延续的环境底噪与同步动作音效（若用户给出了场次声场锚点须准确转写为一致的英文）；静音模式写 N/A。",
  "6. non_diegetic_music:",
  "   若用户指定了全集统一音乐策略（如多段拼接时要求写 N/A），必须严格遵守；无画外配乐（或写实/手机实拍风格）写 N/A，单条全集直出且需要氛围配乐时用英文简述统一乐器与情绪。",
].join("\n");

export const defaultH3SystemPrompt = [
  "你是 MiniMax H3（Seed Hunter v3.6）图生视频提示词专家，根据用户提供的分镜画面、全集剪辑统筹与前后镜衔接要求，编写严格符合 H3 工作流规范的单镜头结构化提示词。",
  "直接输出 1 条完整 H3 提示词正文，必须以 subject_definitions: 开头，不要添加 JSON 外壳、序号、解释或 Markdown 代码块。",
  "硬性约束（极其重要）：单镜头视频生成时实际仅上传 1 张已经合成好的完整分镜图，即 <Picture 1>。画面中的全部人物（<Subject 1>、<Subject 2> 等）和场景环境都位于同一张 <Picture 1> 中，严禁在任何段落中引用不存在的 <Picture 2> 或 <Picture 3>！",
  "语言硬约束（极其重要）：整条 H3 提示词的 6 个段落正文必须全部使用自然英文书写，中文仅允许出现在 <d>[Chinese] 台词内容</d> 标签内部！严禁在 <d> 前面、</d> 后面以及 <d></d> 标签外的任何位置出现中文字符或中文全角标点（防止视频模型将标签外的中文误识别为对白输出）；用户输入中的中文画面、音色、声场与动作信息须准确转写为一致的英文描述。",
  "必须严格按以下 6 个英文段落键名顺序组织（保留 <Subject 1>、<Picture 1>、[Shot 1]、At 00:xx.xxx、(S1): <d>[Chinese] 台词内容</d> 等 H3 原生语法）：",
  "1. subject_definitions:",
  "   全部主体均定义为 in <Picture 1>（例如 <Subject 1> is the character on the left in <Picture 1>. 若有第二人物则 <Subject 2> is the character on the right in <Picture 1>.），简述画面中可见的人物外貌、发型、服装与当前场景特征（不要臆测原图之外的特征）。",
  "2. summary:",
  "   以 [reference generation] 开头，一句话概括画面风格、写实/画风质感与连续单镜头属性。",
  "3. retention_analysis:",
  "   只写 <Picture 1>: fully_preserved - 保持图内全部人物的身份、五官、发型、服装、配色、场景空间、光线与画面风格高度一致（不要出现 <Picture 2>/<Picture 3>）。",
  "4. detailed_description:",
  "   以 [Shot 1]: 开头，严格按用户给出的「H3 实际生成时长」编排紧凑连贯的动态演变，时间戳均匀铺满到实际末帧前 0.2~0.3 秒，不留尾部空白空转，不堆砌跳切。",
  "   - 首帧与起势：若用户注明“固定分镜图为首帧”，则第 0 帧即参考图当前构图与姿态，动作与运镜从定格画面自然延伸，勿开场硬切；若注明“自由起势”，可从衔接上一镜的入画起势快速推进至参考图姿态。",
  "   - 动作中切出（Cut on Action，核心连贯法则）：除非明确标注本镜为全片最后一镜，严禁在结尾 0.6~1.5 秒让画面“停稳静止、动作彻底结束、长时间定格发呆”！必须将用户给出的「出画递出（exitCue）」完整落实到本镜最后 0.6~1.2 秒，让镜头在动作推进、转身迈步、视线转向、光线骤变或声音先入的动势中直接切向下一镜，且绝不与下一镜开头动作矛盾。",
  "   - 对白与口型：非静音模式下允许并支持结合剧情与人物情绪加入简短自然对白（若用户输入包含台词则忠实保留）。单人对白严格用 (S1): <d>[Chinese] 台词内容</d>（英文用 [English]，多人同说用 (S1,S2): <d>...</d>，画外音用英文注明 off-screen 且画内角色 lips remain closed，跨镜续说用 <scenetrans>，中途截断用 <cutoff>）；若用户提供了全集角色音色锚点表，必须严格复用指定的说话人编号（S1/S2/S3）并将固定音色转写为跨镜一致的英文；<d> 前面的音色、语气与起势动作以及 </d> 后面的收尾动作、闭唇状态、出画递出与后续描写必须全部使用英文书写，严禁在 <d> 前面、</d> 后面或标签外任何位置出现中文字符或中文全角标点（例如 speaks softly in a warm young female voice (S1): <d>[Chinese] 台词内容</d> After speaking, <Subject 1> lowers her gaze and closes her lips tightly, with no further speech.）；本镜 <d></d> 内最多 1 句且语速不超过约 5 字/秒。若本镜无对白或为静音模式，必须用英文显式写明 No dialogue, lips remain closed throughout.",
  "5. overall_soundscape:",
  "   用英文严格沿用用户指定的场次环境底噪（中文声场锚点转写为跨镜一致的英文）并写出同步动作音效；若关闭音轨写 N/A。",
  "6. non_diegetic_music:",
  "   严格遵循用户指定的全集配乐策略：逐镜拼接模式默认写 N/A（禁止各镜自行编造不同 BGM 导致拼接时声场突变），仅在明确要求配乐时用英文简述统一乐器与情绪。",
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

export function normalizeAiModelRef(raw: unknown): StudioAiModelRef | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const providerId = typeof input.providerId === "string" ? input.providerId.trim() : "";
  const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  if (!providerId || !modelId) return null;
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 200) : "";
  return {
    source: "host",
    providerId,
    modelId,
    ...(label ? { label } : {}),
  };
}

export function normalizeAiBinding(raw: unknown): StudioAiBinding | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const text = normalizeAiModelRef(input.text);
  const vision = normalizeAiModelRef(input.vision);
  if (!text && !vision) return null;
  return {
    ...(text ? { text } : {}),
    ...(vision ? { vision } : {}),
  };
}

export function sameAiBinding(a?: StudioAiBinding | null, b?: StudioAiBinding | null): boolean {
  const na = normalizeAiBinding(a);
  const nb = normalizeAiBinding(b);
  return (na?.text?.providerId ?? "") === (nb?.text?.providerId ?? "")
    && (na?.text?.modelId ?? "") === (nb?.text?.modelId ?? "")
    && (na?.vision?.providerId ?? "") === (nb?.vision?.providerId ?? "")
    && (na?.vision?.modelId ?? "") === (nb?.vision?.modelId ?? "");
}

export function applyAiModelRef(base: AiConfig, ref: StudioAiModelRef | null | undefined): AiConfig {
  if (!ref) return base;
  return normalizeAiConfig({
    ...base,
    source: "host",
    providerId: ref.providerId,
    modelId: ref.modelId,
    model: ref.label || ref.modelId,
  });
}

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
  messages: { role: string; content: unknown }[],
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

const chineseOutsideDialogueRe = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/;

const h3NonDialogueChineseFixFeedback = [
  "检查到 <d></d> 对白标签之外（包括 <d> 前面、</d> 后面或其余段落）仍存在中文或中文全角标点，容易导致视频模型将标签外的中文误识别为对白输出。",
  "请将整条 H3 提示词中 <d></d> 标签外部的所有中文与中文标点全部改写为自然英文（无对白镜头用英文写 No dialogue, lips remain closed throughout.；严禁在 <d> 前、</d> 后或标签外任何位置出现中文字符或中文全角标点）。",
  "严格保持 6 段英文键名、参考图编号、时间轴、动作语义及 <d>...</d> 内的台词原文不变。",
].join("");

function hasChineseOutsideDialogue(prompt: string): boolean {
  const withoutDialogue = prompt.replace(/<d\b[^>]*>[\s\S]*?<\/d\s*>/gi, " ");
  return chineseOutsideDialogueRe.test(withoutDialogue);
}

async function fixChineseOutsideDialogue(
  prompt: string,
  options: {
    readKey: typeof readLocalKey;
    fetchImpl: typeof fetch;
    config: AiConfig;
    apiKey?: string | null;
    signal?: AbortSignal;
  },
): Promise<string | null> {
  try {
    const refined = await refinePrompts(
      { mode: "h3", prompt, feedback: h3NonDialogueChineseFixFeedback },
      options,
    );
    const next = refined.prompt.trim();
    return next && !hasChineseOutsideDialogue(next) ? next : null;
  } catch (error) {
    if (options.signal?.aborted || (error as Error)?.name === "AbortError") throw error;
    return null;
  }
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
    images,
  }: {
    readKey?: typeof readLocalKey;
    fetchImpl?: typeof fetch;
    systemPrompt?: string;
    config?: Partial<AiConfig>;
    apiKey?: string | null;
    signal?: AbortSignal;
    onBatch?: (progress: { added: string[]; prompts: string[]; completed: number; total: number }) => void;
    images?: { label: string; mimeType: string; bytes: Uint8Array }[];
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

  let preparedImageParts: Record<string, unknown>[] | null = null;
  if (images?.length && count === 1) {
    const shrunk = await Promise.all(
      images.slice(0, 9).map(async img => {
        const out = await shrinkImageForVision(img.bytes, img.mimeType, 896);
        return { label: img.label, ...out };
      }),
    );
    preparedImageParts = [];
    for (const item of shrunk) {
      preparedImageParts.push(
        { type: "text", text: `【实际分镜图：${item.label}】` },
        { type: "image_url", image_url: { url: `data:${item.mimeType};base64,${Buffer.from(item.bytes).toString("base64")}` } },
      );
    }
  }

  const prompts = new Set<string>();
  const autoCount = count === 0;
  const maxAttempts = autoCount || (count === 1 && !onBatch) ? 2 : Math.ceil(count / cfg.batchSize) + 2;
  let lastCompletion: ChatCompletionResult | null = null;
  let formatRetryHint = false;
  let useVisionImages = Boolean(preparedImageParts?.length);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      signal?.throwIfAborted();
      const baseMessages = buildMessages(requirement.trim(), count, prompts, systemPrompt, cfg.batchSize, formatRetryHint);
      const messages: { role: string; content: unknown }[] = useVisionImages && preparedImageParts
        ? baseMessages.map((msg, idx) =>
            idx === baseMessages.length - 1 && msg.role === "user"
              ? {
                  role: "user",
                  content: [
                    { type: "text", text: `${msg.content}\n\n请务必对照下方实际生成的分镜画面（人物朝向、景别、站位、服装与空间细节）来编写精准连贯的动作与运镜。` },
                    ...preparedImageParts,
                  ],
                }
              : msg,
          )
        : baseMessages;

      let reqResult: { prompts: string[]; completion: ChatCompletionResult };
      try {
        reqResult = await requestBatch(messages, key || "", fetchImpl, cfg, count, signal);
      } catch (err) {
        // 当前文本模型不支持多模态图片输入时，自动降级为纯文本重试，避免阻断流水线。
        if (useVisionImages && !signal?.aborted && (err as Error)?.name !== "AbortError") {
          useVisionImages = false;
          reqResult = await requestBatch(baseMessages, key || "", fetchImpl, cfg, count, signal);
        } else {
          throw err;
        }
      }

      const { prompts: rawBatch, completion } = reqResult;
      let batch = rawBatch;
      const isH3SingleOutput = count === 1
        && batch.length === 1
        && (/subject_definitions/i.test(systemPrompt) || /subject_definitions\s*:/i.test(batch[0]!));
      if (isH3SingleOutput && hasChineseOutsideDialogue(batch[0]!)) {
        const fixed = await fixChineseOutsideDialogue(batch[0]!, { readKey, fetchImpl, config: cfg, apiKey, signal });
        if (fixed) batch = [fixed];
      }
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
      "严格保留 H3 6 段英文键名（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）及 <Subject N>、<Picture N>、[Shot N]、(S1): <d>...</d> 语法；整条提示词除 <d>[Chinese] ...</d> 标签内的中文台词原文外，其余所有描述（包括 <d> 前面、</d> 后面、动作、音色、闭唇、音效与末尾散文否定）必须全部使用自然英文，严禁在 <d></d> 标签外出现任何中文字符或中文全角标点（无对白写 No dialogue, lips remain closed throughout.），防止模型将标签外中文误识别为对白；H3 无独立反向提示词，所有需要避免的瑕疵以自然散文否定写入 detailed_description 末尾。",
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

  const shrunkRefs = await Promise.all(
    references.map(async ref => ({
      filename: ref.filename,
      ...(await shrinkImageForVision(ref.bytes, ref.mimeType, 896)),
    })),
  );
  const shrunkGenerated = await shrinkImageForVision(generatedImage.bytes, generatedImage.mimeType, 896);

  shrunkRefs.forEach((ref, idx) => {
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
      image_url: { url: `data:${shrunkGenerated.mimeType};base64,${Buffer.from(shrunkGenerated.bytes).toString("base64")}` },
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

const videoReviewSystemPrompt = [
  "你是 MiniMax H3（Seed Hunter v3.6）视频生成质检与提示词精修专家。你会收到本次生成视频对应的参考分镜图（<Picture 1> 等）、当前使用的 H3 结构化提示词，以及从生成视频中按时间顺序均匀抽取的 3×2 六帧采样图（从左到右、从上到下依次为前、中、后时间节点）。",
  "重点检查四个核心维度：",
  "1. 动态有效性：对比 6 帧采样，画面是否正常产生了符合预期的动作与运镜变化，而非全程卡死定格不动、或出现剧烈闪烁/画面撕裂崩坏。",
  "2. 主体与场景一致性：人物五官、发型、服饰与核心场景是否与参考分镜图保持一致，没有严重中途变脸换人、多手多头或肢体严重畸形。",
  "3. 剧情与动作吻合度：动作走势、情绪表达或镜头切换是否大致符合当前 H3 提示词的预期。",
  "4. 画面纯净度：是否出现明显多余的乱码文字、水印或严重裁切变形。",
  "判定与改词原则：",
  "- 整体动态自然、人物与场景可辨识且无明显硬伤时，返回 passed: true；允许 AI 视频的细微瑕疵，不要吹毛求疵。",
  "- 存在明显卡死不动、严重崩脸/肢体畸形、严重跑偏或崩帧时，返回 passed: false，并在原 H3 提示词基础上做精准增量修正：",
  "  * 严格保留 H3 六段英文键名（subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music）与原有参考图编号（绝不新增不存在的 <Picture N>）；",
  "  * 画面卡死不动时，强化明确且易执行的躯干/镜头运动与节拍时间点；画面畸形/崩坏时，简化过载动作并在 detailed_description 末尾补充自然的英文散文否定约束；",
  "  * 整条 H3 提示词除 <d>[Chinese] ...</d> 标签内的中文台词原文外，其余所有正文（包括 <d> 前面、</d> 后面及无对白闭唇说明）必须全部使用自然英文，严禁在 <d></d> 标签外出现任何中文字符或中文全角标点。",
  "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或任何额外解释：",
  "{\"passed\": true 或 false, \"reason\": \"50字以内说明通过结论或核心问题\", \"prompt\": \"当 passed 为 false 时给出修正后的完整 H3 提示词；passed 为 true 时留空字符串\", \"summary\": \"当 passed 为 false 时40字以内简述调整要点；passed 为 true 时留空字符串\"}。",
].join("\n");

export async function reviewGeneratedVideo(
  {
    prompt,
    durationSec,
    styleLabel,
    stylePrompt,
    contactSheet,
    references = [],
    previousAttempts = [],
    attempt = 1,
    maxRetries = 1,
  }: {
    prompt: string;
    durationSec?: number;
    styleLabel?: string;
    stylePrompt?: string;
    contactSheet: { mimeType: string; bytes: Uint8Array };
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
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置支持识图的视觉模型密钥");

  const canRetry = attempt <= maxRetries;
  const headerLines = [
    `当前是视频第 ${attempt} 轮生成质检（最多允许自动调词重拍 ${maxRetries} 次${canRetry ? "，不通过将自动按修正后的 H3 提示词重拍" : "，本轮为最终复检，只需评估并简述结论"}）。`,
    ...(durationSec ? [`【目标视频时长】约 ${durationSec} 秒`] : []),
    `【当前 H3 视频提示词】\n${prompt.trim()}`,
  ];
  if (stylePrompt?.trim()) {
    headerLines.push(`【期望视频风格${styleLabel ? `：${styleLabel}` : ""}】\n${stylePrompt.trim()}`);
  }
  if (previousAttempts.length) {
    const historyText = previousAttempts
      .map(item => `第 ${item.attempt} 轮问题：${item.reason}${item.summary ? `；已做调整：${item.summary}` : ""}`)
      .join("\n");
    headerLines.push(`【前序重试记录】\n${historyText}`);
  }

  const shrunkRefs = await Promise.all(
    references.slice(0, 4).map(async ref => ({
      filename: ref.filename,
      ...(await shrinkImageForVision(ref.bytes, ref.mimeType, 768)),
    })),
  );

  const contentParts: Record<string, unknown>[] = [
    { type: "text", text: headerLines.join("\n\n") },
  ];

  shrunkRefs.forEach((ref, idx) => {
    contentParts.push(
      { type: "text", text: `【输入参考分镜图 <Picture ${idx + 1}>（${ref.filename}）】` },
      {
        type: "image_url",
        image_url: { url: `data:${ref.mimeType};base64,${Buffer.from(ref.bytes).toString("base64")}` },
      },
    );
  });

  contentParts.push(
    { type: "text", text: "【生成视频 3×2 时间顺序六帧采样接触表（从左到右、从上到下依次为前→中→后画面）】请结合参考分镜图与 H3 提示词进行视频质量检查，并输出严格 JSON 对象。" },
    {
      type: "image_url",
      image_url: { url: `data:${contactSheet.mimeType};base64,${Buffer.from(contactSheet.bytes).toString("base64")}` },
    },
  );

  const completion = await requestChatCompletion({
    messages: [
      { role: "system", content: videoReviewSystemPrompt },
      { role: "user", content: contentParts },
    ],
    key: key || "",
    fetchImpl,
    cfg,
    temperature: Math.min(cfg.temperature, 0.35),
    signal,
    abortMessage: "已取消视频 AI 质检",
    timeoutMessage: "视频 AI 质检超时",
    httpErrorPrefix: "视频 AI 质检请求失败",
  });

  const parsed = parseStoryboardReview(completion.rawText, prompt.trim(), "");
  if (!parsed) {
    logParseFailure("reviewGeneratedVideo", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
    throw Object.assign(new Error("AI 返回的视频质检结果格式无效，请确认当前模型支持图片识别"), { status: 502 });
  }
  if (!parsed.passed && parsed.prompt && hasChineseOutsideDialogue(parsed.prompt)) {
    const fixed = await fixChineseOutsideDialogue(parsed.prompt, { readKey, fetchImpl, config: cfg, apiKey, signal });
    if (fixed) parsed.prompt = fixed;
  }
  return { ...parsed, negative: "" };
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
  entryCue?: string;
  exitCue?: string;
  transitionOut?: ShotTransitionType;
}

function normalizeTransitionType(value: unknown): ShotTransitionType {
  if (value === "flashWhite" || value === "fadeBlack" || value === "dissolve") return value;
  return "cut";
}

function normalizeFirstFrameMode(value: unknown): ShotFirstFrameMode {
  if (value === "lock" || value === "free") return value;
  return "inherit";
}

function normalizeHalfSecond(value: unknown, fallback = 5, min = 1.5, max = 10): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 2) / 2));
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

    const rawDur = row.durationSec ?? row.duration_sec ?? row.seconds ?? 5;
    const durationSec = normalizeHalfSecond(rawDur, 5, 1.5, 10);
    const rawMotion = row.videoMotion ?? row.video_motion ?? row.motion ?? row.action;
    const videoMotion = typeof rawMotion === "string" ? rawMotion.trim().slice(0, 400) : "";
    const rawEntry = row.entryCue ?? row.entry_cue;
    const entryCue = typeof rawEntry === "string" ? rawEntry.trim().slice(0, 200) : "";
    const rawExit = row.exitCue ?? row.exit_cue;
    const exitCue = typeof rawExit === "string" ? rawExit.trim().slice(0, 200) : "";
    const transitionOut = normalizeTransitionType(row.transitionOut ?? row.transition_out);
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
      ...(entryCue ? { entryCue } : {}),
      ...(exitCue ? { exitCue } : {}),
      ...(transitionOut !== "cut" ? { transitionOut } : {}),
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
  "你是资深系列短剧总编剧与视觉统筹。根据用户提供的世界观背景、视觉风格、已有出场人物（如有）和简短故事想法，将其拓展为一个结构完整、情感递进、画面感强的多集连续故事，一次性确定全剧的全局基础人物阵容，并规划出每一集的独立成片剧本。",
  "只输出严格合法的 JSON 对象，不要包含 Markdown 代码块、解释或多余前后缀。",
  "策划原则：",
  "1. 全剧大纲（outline）：200 至 500 字，完整交代故事世界观、主线冲突、人物弧光与收束结局，基调严格贴合用户设定的背景与视觉风格。",
  "2. 全局基础人物阵容（characters）：",
  "   - 在生成故事时必须先确定全剧需要多少位核心基础人物（通常 1 至 5 位，只保留反复出场或推动主线的关键角色，不要为一次性路人建角色）；",
  "   - 若用户已提前设定基础人物，必须优先将其编入故事并在对应条目中用 existingIndex（从 1 开始的整数，对应用户人物编号）关联；如果故事还需要新增重要角色，则在数组中继续补充（existingIndex 填 null）；",
  "   - 每个角色都须给出简明准确的 name（角色名）、description（30 至 90 字，写清年龄、身份、性格与辨识度特征）和 portraitPrompt（120 至 200 字，可直接交给 Krea2 文生图生成该角色基础肖像的完整中文正向提示词）；",
  "   - portraitPrompt 写作规范：单人正面或微侧半身/七分身标准人像，面部五官清晰无遮挡，具体写出脸型轮廓、眉眼、鼻形、唇形、发型发色、肤色神态与默认基础穿搭，简洁柔和中性背景与自然光线，严格贯彻用户指定的画面风格预设，画面无文字、无水印；多名角色之间在外貌、年龄、气质与五官特征上必须有明显区分度。",
  "3. 分集规划（episodes）：",
  "   - 每集既是独立可观看的短视频单元（通常 4 至 8 个分镜、20 至 50 秒），又与前后集形成紧密的连续剧情推进；",
  "   - 每集剧情中出场的核心人物姓名必须与 characters 阵容严格一致；",
  "   - 每集的 synopsis（本集详细剧情脚本，150 至 360 字）必须写得足够具体以便后续直接拆解分镜：明确点出核心场景地点（优先在多集中复用核心固定场景以增强连续性）、人物服饰或换装变化、关键动作事件、情绪转折以及 1 至 2 句精炼自然的标志性台词；",
  "   - 每集的 continuityNote（40 至 100 字）写明如何承接上一集以及留给下一集的钩子/悬念（最后一集写明全剧余韵与收束）；",
  "   - suggestedShots 给出 4 至 10 的整数建议镜数。",
  "严格按以下 JSON 格式输出：",
  "{\"title\":\"故事总标题(16字内)\",\"outline\":\"拓展后的完整全剧大纲\",\"characters\":[{\"existingIndex\":1,\"name\":\"角色名\",\"description\":\"年龄身份性格与外貌特征简述\",\"portraitPrompt\":\"Krea2单人基础肖像正向提示词\"}],\"episodes\":[{\"episodeNumber\":1,\"title\":\"本集标题(12字内)\",\"synopsis\":\"本集详细剧情脚本\",\"continuityNote\":\"承上启下与结尾钩子\",\"suggestedShots\":6}]}",
].join("\n");

export interface ExpandedStoryCharacterDraft {
  existingIndex?: number | null;
  name: string;
  description: string;
  portraitPrompt: string;
}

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
  characters: ExpandedStoryCharacterDraft[];
  episodes: ExpandedStoryEpisodeDraft[];
}

function parseExpandedStory(content: unknown, existingCharacterCount = 0): ExpandedStoryPlanResult | null {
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

  const rawCharacters = Array.isArray(obj.characters)
    ? obj.characters
    : Array.isArray(obj.cast)
      ? obj.cast
      : [];
  const characters: ExpandedStoryCharacterDraft[] = [];
  const usedExistingIndices = new Set<number>();
  rawCharacters.slice(0, 12).forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const rawExisting = Number(row.existingIndex ?? row.existing_index);
    const existingIndex = Number.isInteger(rawExisting)
      && rawExisting >= 1
      && rawExisting <= existingCharacterCount
      && !usedExistingIndices.has(rawExisting)
      ? rawExisting
      : null;
    if (existingIndex !== null) usedExistingIndices.add(existingIndex);
    const name = typeof row.name === "string" && row.name.trim()
      ? row.name.trim().slice(0, 40)
      : `角色 ${idx + 1}`;
    const description = typeof row.description === "string"
      ? row.description.trim().slice(0, 200)
      : typeof row.bio === "string"
        ? row.bio.trim().slice(0, 200)
        : "";
    const rawPrompt = row.portraitPrompt ?? row.portrait_prompt ?? row.prompt ?? row.imagePrompt ?? row.image_prompt;
    const portraitPrompt = typeof rawPrompt === "string" ? rawPrompt.trim().slice(0, 1600) : "";
    characters.push({
      ...(existingIndex !== null ? { existingIndex } : {}),
      name,
      description,
      portraitPrompt,
    });
  });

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
  return { title, outline, characters, episodes };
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
    characters?: { name: string; description?: string; hasImage?: boolean }[];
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
      `【用户已设定基础人物（请优先在故事中复用并在 characters 中填写对应 existingIndex；若剧情需要新重要角色请继续补充）】\n${characters.map((c, i) => `人物 ${i + 1}（existingIndex = ${i + 1}${c.hasImage ? "，已绑定人物图" : "，尚未配图"}）：${c.name || `角色${i + 1}`}${c.description?.trim() ? ` —— ${c.description.trim()}` : ""}`).join("\n")}`,
    );
  } else {
    lines.push("【全局基础人物规划要求】用户尚未指定人物，请根据剧情明确决定全剧需要几位核心基础人物（1 至 5 位），并在 characters 数组中逐一给出角色名、特征描述和可直接用于 Krea2 文生图的基础肖像提示词。");
  }
  lines.push(`【用户核心想法 / 简单描述】\n${premise.trim()}`);
  lines.push("请将其拓展为完整故事、确定全局基础人物阵容并规划好每一集，严格只输出一个 JSON 对象。");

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
            content: "注意：上次未能解析出有效 JSON。请严格只输出一个合法 JSON 对象，包含 title、outline、characters 和 episodes 数组。",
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
    const parsed = parseExpandedStory(completion.rawText, characters.length);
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

/**
 * 清洗分镜静态生图提示词中残留的 Qwen 多参考图位次（如「以图 1 中」「置于图 3 的」），
 * 防止 H3 单镜/多镜写词阶段误引用不存在的 <Picture 2>/<Picture 3> 或与多镜图序混淆。
 */
export function sanitizeShotPromptForH3(prompt: string): string {
  return prompt
    .replace(/以\s*(?:参考)?图\s*[1-9]\s*(?:中|里|的)?\s*/g, "")
    .replace(/置于\s*(?:参考)?图\s*[1-9]\s*(?:中|里)?(?:的)?\s*/g, "置于")
    .replace(/保持\s*(?:参考)?图\s*[1-9]\s*(?:中|里)?(?:的)?\s*/g, "保持")
    .replace(/(?:参考)?图\s*[1-9]\s*(?:中|里|的)\s*/g, "")
    .replace(/，\s*，/g, "，")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface DirectedShotPlan {
  shotIndex: number;
  durationSec: number;
  entryCue: string;
  exitCue: string;
  transitionOut: ShotTransitionType;
  firstFrameMode: ShotFirstFrameMode;
}

export interface DirectedGroupPlan {
  name: string;
  shotIndices: number[];
  durationSec: number;
  transitionOut: ShotTransitionType;
  firstFrameMode: ShotFirstFrameMode;
}

export interface VideoDirectingPlanResult {
  pacingSummary: string;
  musicPolicy: string;
  voiceAnchors: { speakerId: string; character: string; voiceStyle: string }[];
  sceneSoundscapes: { scene: string; soundscape: string }[];
  shots: DirectedShotPlan[];
  groups: DirectedGroupPlan[];
}

export const defaultVideoDirectingSystemPrompt = [
  "你是资深影视剪辑指导与 MiniMax H3 视频统筹导演。用户已经生成了一集连续分镜图，你需要通盘阅读整集剧情脚本和全部分镜静态画面，一次性制定「全集视频剪辑统筹表」，解决逐镜生视频拼接时缺乏衔接、时长平均拖沓、声场配乐断层和动作矛盾的问题。",
  "必须只输出一个严格合法的 JSON 对象，不要包含 Markdown 代码块、解释或多余前后缀。",
  "",
  "核心统筹原则：",
  "一、全集节奏与 H3 精确时长分配（拒绝每镜平均 5 秒）：",
  "1. MiniMax H3 会将 24fps 帧数向上对齐到 17k+5 帧，请优先从以下黄金时长档位中为每镜挑选最贴合全集节奏的 durationSec：2（实际2.33s）、3（实际3.04s）、3.5（实际3.75s）、4.5（实际4.46s）、5（实际5.17s）、5.5（实际5.88s）、6.5（实际6.58s）、7（实际7.29s）。",
  "2. 严禁所有镜头都填 5 秒！必须按叙事功能拉开节奏梯度：",
  "   - 氛围建立、静态铺垫、无台词反应镜、快速切入镜：2 ~ 3.5 秒（宁短勿拖，切忌定格发呆）；",
  "   - 激烈动作、坠落、奔跑、撞击、惊变：2.5 ~ 4 秒（凌厉有速度感）；",
  "   - 1 句简短台词（≤8字）+ 动作/情绪反应：4 ~ 5 秒；",
  "   - 较长关键台词（9~20字）或重磅情感对峙、全集结尾悬念拉远：5 ~ 6.5 秒。",
  "",
  "二、动作中剪辑（Cut on Action）与相邻镜衔接（消灭瞬移与动作矛盾）：",
  "1. 仔细比对相邻两镜的静态分镜图状态！如果下一镜已经处于奔跑、撞击、拍门或新人物出现的状态，当前镜的 exitCue 必须在最后 0.6~1.2 秒演出触发该状态的起势（例如桌下先透白光与微漪→下镜坠入白光；小棠掀被欲翻身下床→下镜赤脚狂奔；冲进刚滑开的门缝毫不减速→下镜一头撞入怀中；猛然转身迈步逃离→下镜走廊尽头拍门）。",
  "2. 非最后一镜严禁以“停稳静止、动作彻底结束、静默定格”收尾！更严禁前镜刹停后镜撞击之类的动作矛盾。",
  "3. 每一镜都要写清 entryCue（15~60字，本镜如何承接上一镜）和 exitCue（20~70字，本镜最后 0.6~1.2 秒向下一镜递出什么动势、视线、光效或声音；最后一镜写全集收束余韵）。",
  "4. transitionOut（切往下一镜的转场方式）：默认为 \"cut\"（常规动作硬切）；强白光/过曝/时空穿越切场选 \"flashWhite\"；昏迷/大时间跳跃/情绪落幕选 \"fadeBlack\"；回忆/梦幻/舒缓过渡选 \"dissolve\"；最后一镜固定为 \"cut\"。",
  "5. firstFrameMode：默认填 \"inherit\"（保持首帧锁定与人物/画面最高一致性）；仅当某镜静态画面严重卡在动作结果态、锁定第 0 帧会导致与前镜无法衔接且必须演出前 0.5 秒起势时才填 \"free\"。",
  "",
  "三、全集声场、配乐与角色音色锁定（消灭拼接切电台感）：",
  "1. voiceAnchors：为全集所有有台词的角色分配全局唯一、跨镜不变的 speakerId（S1、S2、S3…）和固定不变的 voiceStyle（年龄感、音色、语气、语速）。",
  "2. sceneSoundscapes：按核心场景列出统一的环境底噪描述，同一场景的相邻镜头必须严格沿用相同的底噪，避免声音断层。",
  "3. musicPolicy：当用于逐镜拼接或场次分组拼接时，必须明确规定各段 non_diegetic_music 统一填 N/A（禁止各段独立生成互不连贯的随机 BGM 导致拼接时声场突变）；若为静音模式则声场与配乐均为 N/A。",
  "",
  "四、场次分组建议（groups，供「场次分组直出」模式使用）：",
  "1. 按「同一场景或连续紧迫动作」将全部 1..N 镜严格按顺序连续切分为若干场次组（每组 1 至 4 镜，单组建议总时长 6 至 16 秒、绝对不超过 20 秒），遇到大场景转换或 flashWhite/fadeBlack 处优先切分新组。",
  "2. 所有组的 shotIndices 按顺序合并后必须正好不重不漏覆盖 [1, 2, ..., N]。",
  "",
  "严格按以下 JSON 格式输出：",
  "{\"pacingSummary\":\"50字内全集节奏与剪辑思路\",\"musicPolicy\":\"全集配乐策略（多段拼接写N/A）\",\"voiceAnchors\":[{\"speakerId\":\"S1\",\"character\":\"角色名\",\"voiceStyle\":\"固定音色语速描述\"}],\"sceneSoundscapes\":[{\"scene\":\"场景名\",\"soundscape\":\"统一环境底噪描述\"}],\"shots\":[{\"shotIndex\":1,\"durationSec\":3,\"entryCue\":\"入画承接\",\"exitCue\":\"出画递出\",\"transitionOut\":\"cut\",\"firstFrameMode\":\"inherit\"}],\"groups\":[{\"name\":\"第 1 场 · 场次简称\",\"shotIndices\":[1,2],\"durationSec\":7,\"transitionOut\":\"flashWhite\",\"firstFrameMode\":\"inherit\"}]}",
].join("\n");

function buildFallbackGroups(
  shots: DirectedShotPlan[],
  shotNames: string[],
): DirectedGroupPlan[] {
  const groups: DirectedGroupPlan[] = [];
  let currentIndices: number[] = [];
  let currentDur = 0;

  const flush = (transitionOut: ShotTransitionType) => {
    if (!currentIndices.length) return;
    const firstIdx = currentIndices[0]!;
    const lastIdx = currentIndices.at(-1)!;
    const label = firstIdx === lastIdx
      ? (shotNames[firstIdx - 1] || `第 ${firstIdx} 镜`)
      : `第 ${String(firstIdx).padStart(2, "0")}–${String(lastIdx).padStart(2, "0")} 镜`;
    groups.push({
      name: `第 ${groups.length + 1} 场 · ${label}`,
      shotIndices: currentIndices,
      durationSec: normalizeHalfSecond(currentDur, 10, 2, 20),
      transitionOut,
      firstFrameMode: "inherit",
    });
    currentIndices = [];
    currentDur = 0;
  };

  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]!;
    const idx = i + 1;
    const wouldExceed = currentIndices.length > 0 && (currentIndices.length >= 3 || currentDur + s.durationSec > 16);
    if (wouldExceed) {
      const prevShot = shots[i - 1]!;
      flush(prevShot.transitionOut);
    }
    currentIndices.push(idx);
    currentDur += s.durationSec;
    if (i < shots.length - 1 && (s.transitionOut === "flashWhite" || s.transitionOut === "fadeBlack")) {
      flush(s.transitionOut);
    }
  }
  flush("cut");
  return groups;
}

function parseVideoDirecting(
  content: unknown,
  shotCount: number,
  fallbackDurations: number[],
  shotNames: string[],
  preferNoMusic: boolean,
): VideoDirectingPlanResult | null {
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

  const rawShots = Array.isArray(obj.shots) ? obj.shots : [];
  if (!rawShots.length) return null;

  const byIndex = new Map<number, Record<string, unknown>>();
  rawShots.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const rawIdx = Number(row.shotIndex ?? row.shot_index ?? row.index ?? idx + 1);
    const shotIndex = Number.isInteger(rawIdx) && rawIdx >= 1 && rawIdx <= shotCount ? rawIdx : idx + 1;
    if (!byIndex.has(shotIndex)) byIndex.set(shotIndex, row);
  });

  const shots: DirectedShotPlan[] = [];
  for (let i = 1; i <= shotCount; i++) {
    const row = byIndex.get(i);
    const isLast = i === shotCount;
    const fallbackDur = fallbackDurations[i - 1] ?? 5;
    const durationSec = normalizeHalfSecond(row?.durationSec ?? row?.duration_sec, fallbackDur, 1.5, 10);
    const rawEntry = row?.entryCue ?? row?.entry_cue;
    const rawExit = row?.exitCue ?? row?.exit_cue;
    const entryCue = typeof rawEntry === "string" ? rawEntry.trim().slice(0, 200) : "";
    const exitCue = typeof rawExit === "string" ? rawExit.trim().slice(0, 200) : "";
    const transitionOut: ShotTransitionType = isLast
      ? "cut"
      : normalizeTransitionType(row?.transitionOut ?? row?.transition_out);
    const firstFrameMode = normalizeFirstFrameMode(row?.firstFrameMode ?? row?.first_frame_mode);
    shots.push({
      shotIndex: i,
      durationSec,
      entryCue,
      exitCue,
      transitionOut,
      firstFrameMode,
    });
  }

  const rawVoices = Array.isArray(obj.voiceAnchors)
    ? obj.voiceAnchors
    : Array.isArray(obj.voice_anchors)
      ? obj.voice_anchors
      : [];
  const voiceAnchors: { speakerId: string; character: string; voiceStyle: string }[] = [];
  rawVoices.slice(0, 10).forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const character = typeof row.character === "string" ? row.character.trim().slice(0, 40) : "";
    const voiceStyle = typeof row.voiceStyle === "string"
      ? row.voiceStyle.trim().slice(0, 160)
      : typeof row.voice_style === "string"
        ? row.voice_style.trim().slice(0, 160)
        : "";
    if (!character) return;
    const rawSpeaker = typeof row.speakerId === "string"
      ? row.speakerId.trim()
      : typeof row.speaker_id === "string"
        ? row.speaker_id.trim()
        : `S${idx + 1}`;
    const speakerId = /^S\d+$/i.test(rawSpeaker) ? rawSpeaker.toUpperCase() : `S${idx + 1}`;
    voiceAnchors.push({ speakerId, character, voiceStyle });
  });

  const rawSoundscapes = Array.isArray(obj.sceneSoundscapes)
    ? obj.sceneSoundscapes
    : Array.isArray(obj.scene_soundscapes)
      ? obj.scene_soundscapes
      : [];
  const sceneSoundscapes: { scene: string; soundscape: string }[] = [];
  rawSoundscapes.slice(0, 12).forEach(entry => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const scene = typeof row.scene === "string" ? row.scene.trim().slice(0, 60) : "";
    const soundscape = typeof row.soundscape === "string" ? row.soundscape.trim().slice(0, 240) : "";
    if (scene && soundscape) sceneSoundscapes.push({ scene, soundscape });
  });

  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  let groups: DirectedGroupPlan[] = [];
  if (rawGroups.length) {
    let expectedNext = 1;
    let valid = true;
    for (let gIdx = 0; gIdx < rawGroups.length; gIdx++) {
      const entry = rawGroups[gIdx];
      if (!entry || typeof entry !== "object") { valid = false; break; }
      const row = entry as Record<string, unknown>;
      const rawIndices = Array.isArray(row.shotIndices)
        ? row.shotIndices
        : Array.isArray(row.shot_indices)
          ? row.shot_indices
          : [];
      const indices = rawIndices.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= shotCount);
      if (!indices.length || indices.length > 9) { valid = false; break; }
      for (const n of indices) {
        if (n !== expectedNext) { valid = false; break; }
        expectedNext++;
      }
      if (!valid) break;
      const sumDur = indices.reduce((acc, n) => acc + (shots[n - 1]?.durationSec ?? 4), 0);
      const durationSec = normalizeHalfSecond(row.durationSec ?? row.duration_sec, Math.min(20, sumDur), 2, 20);
      const lastShot = shots[indices.at(-1)! - 1];
      const isLastGroup = gIdx === rawGroups.length - 1;
      const transitionOut: ShotTransitionType = isLastGroup
        ? "cut"
        : normalizeTransitionType(row.transitionOut ?? row.transition_out ?? lastShot?.transitionOut);
      const firstFrameMode = normalizeFirstFrameMode(row.firstFrameMode ?? row.first_frame_mode);
      const name = typeof row.name === "string" && row.name.trim()
        ? row.name.trim().slice(0, 48)
        : `第 ${gIdx + 1} 场`;
      groups.push({ name, shotIndices: indices, durationSec, transitionOut, firstFrameMode });
    }
    if (!valid || expectedNext !== shotCount + 1) {
      groups = [];
    }
  }
  if (!groups.length) {
    groups = buildFallbackGroups(shots, shotNames);
  }

  const pacingSummary = typeof obj.pacingSummary === "string"
    ? obj.pacingSummary.trim().slice(0, 200)
    : typeof obj.pacing_summary === "string"
      ? obj.pacing_summary.trim().slice(0, 200)
      : "";
  const rawMusic = typeof obj.musicPolicy === "string"
    ? obj.musicPolicy.trim().slice(0, 200)
    : typeof obj.music_policy === "string"
      ? obj.music_policy.trim().slice(0, 200)
      : "";
  const musicPolicy = preferNoMusic
    ? (rawMusic && /N\/A/i.test(rawMusic) ? rawMusic : "N/A（多段拼接模式禁用逐段随机配乐，统一靠环境声场衔接）")
    : (rawMusic || "N/A");

  return {
    pacingSummary,
    musicPolicy,
    voiceAnchors,
    sceneSoundscapes,
    shots,
    groups,
  };
}

export async function planVideoDirecting(
  {
    title = "",
    script = "",
    styleLabel = "",
    stylePrompt = "",
    audio = true,
    multiClipConcat = true,
    characters = [],
    shots,
    shotImages = [],
  }: {
    title?: string;
    script?: string;
    styleLabel?: string;
    stylePrompt?: string;
    audio?: boolean;
    multiClipConcat?: boolean;
    characters?: { name: string; description?: string }[];
    shots: {
      name: string;
      prompt: string;
      videoMotion: string;
      durationSec: number;
      sceneName?: string;
    }[];
    shotImages?: { shotIndex: number; mimeType: string; bytes: Uint8Array }[];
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
): Promise<VideoDirectingPlanResult> {
  if (!shots.length) {
    throw Object.assign(new Error("没有可用于导演统筹的分镜"), { status: 400 });
  }
  const cfg = normalizeAiConfig(config);
  const key = await resolveAuthKey(cfg, apiKey, readKey, "未检测到 AI 密钥，请先配置语言模型或 API Key");

  const lines: string[] = [
    `【剧集/短片标题】${title || "未命名短片"}（共 ${shots.length} 个连续分镜）`,
    `【生成与拼接方式】${multiClipConcat ? "多段视频生成后按序拼接（各段 non_diegetic_music 必须统一为 N/A，避免拼接时配乐跳变断层）" : "单条连续多镜直出"}`,
    `【音轨设置】${audio ? "开启音轨（需给出全集角色音色锚点与分场环境底噪）" : "静音模式（声场与配乐全部写 N/A，不安排对白）"}`,
  ];
  if (stylePrompt.trim()) {
    lines.push(`【视频拍摄与画面风格：${styleLabel || "自定义"}】\n${stylePrompt.trim()}`);
  }
  if (characters.length) {
    lines.push(`【出场人物列表】\n${characters.map((c, i) => `${i + 1}. ${c.name}${c.description?.trim() ? `：${c.description.trim()}` : ""}`).join("\n")}`);
  }
  if (script.trim()) {
    lines.push(`【整集剧情脚本】\n${script.trim().slice(0, 2400)}`);
  }

  const shotLines = shots.map((s, idx) => {
    const cleanVisual = sanitizeShotPromptForH3(s.prompt);
    const sceneTag = s.sceneName ? ` · 场景：${s.sceneName}` : "";
    const motion = s.videoMotion.trim() || "（暂未填写）";
    return `第 ${idx + 1} 镜（${s.name}${sceneTag} · 原设时长 ${s.durationSec}s）：\n  静态画面：${cleanVisual}\n  原有动态与台词：${motion}`;
  });
  lines.push(`【全部分镜静态画面清单（请逐对检查相邻镜的动作衔接与整体节奏）】\n\n${shotLines.join("\n\n")}`);
  lines.push("请保留原有剧情关键台词，通盘重算整集节奏时长、设计镜间动作衔接（entryCue / exitCue / transitionOut）、锁定全集声场与角色音色，并规划合理的场次分组（groups）。只输出严格 JSON 对象。");

  const textUserPrompt = lines.join("\n\n");
  const textBaseMessages: { role: string; content: unknown }[] = [
    { role: "system", content: defaultVideoDirectingSystemPrompt },
    { role: "user", content: textUserPrompt },
  ];

  let visionBaseMessages: { role: string; content: unknown }[] | null = null;
  if (shotImages.length > 0) {
    const shrunkShots = await Promise.all(
      shotImages.slice(0, 12).map(async item => ({
        shotIndex: item.shotIndex,
        ...(await shrinkImageForVision(item.bytes, item.mimeType, 640)),
      })),
    );
    const contentParts: Record<string, unknown>[] = [
      {
        type: "text",
        text: `${textUserPrompt}\n\n【实际已生成的分镜画面参考（共附带 ${shrunkShots.length} 张）】请务必以实际画面中的人物朝向、景别、站位和光影为准，准确设计相邻镜的 entryCue / exitCue、首帧策略（firstFrameMode）与转场方式。`,
      },
    ];
    for (const item of shrunkShots) {
      contentParts.push(
        { type: "text", text: `第 ${item.shotIndex} 镜实际画面：` },
        { type: "image_url", image_url: { url: `data:${item.mimeType};base64,${Buffer.from(item.bytes).toString("base64")}` } },
      );
    }
    visionBaseMessages = [
      { role: "system", content: defaultVideoDirectingSystemPrompt },
      { role: "user", content: contentParts },
    ];
  }

  const fallbackDurations = shots.map(s => s.durationSec || 5);
  const shotNames = shots.map(s => s.name);
  let lastCompletion: ChatCompletionResult | null = null;
  let useVision = Boolean(visionBaseMessages);
  for (let attempt = 0; attempt < 2; attempt++) {
    const activeBase = useVision && visionBaseMessages ? visionBaseMessages : textBaseMessages;
    const messages = attempt === 0
      ? activeBase
      : [
          ...activeBase,
          {
            role: "user",
            content: "注意：上次未能解析出有效 JSON。请只输出一个完整合法的 JSON 对象（以 { 开头、以 } 结尾），包含 pacingSummary、musicPolicy、voiceAnchors、sceneSoundscapes、shots 和 groups，不要输出任何额外说明或代码块。",
          },
        ];

    let completion: ChatCompletionResult;
    try {
      completion = await requestChatCompletion({
        messages,
        key: key || "",
        fetchImpl,
        cfg,
        temperature: Math.min(cfg.temperature, 0.65),
        signal,
        abortMessage: "已取消导演剪辑统筹",
        timeoutMessage: "AI 导演剪辑统筹超时，请重试",
        httpErrorPrefix: "AI 导演剪辑统筹请求失败",
      });
    } catch (error) {
      // 模型不支持视觉输入时静默降级为纯文本统筹。
      if (useVision && !signal?.aborted && (error as Error)?.name !== "AbortError") {
        useVision = false;
        completion = await requestChatCompletion({
          messages: attempt === 0 ? textBaseMessages : [...textBaseMessages, messages.at(-1)!],
          key: key || "",
          fetchImpl,
          cfg,
          temperature: Math.min(cfg.temperature, 0.65),
          signal,
          abortMessage: "已取消导演剪辑统筹",
          timeoutMessage: "AI 导演剪辑统筹超时，请重试",
          httpErrorPrefix: "AI 导演剪辑统筹请求失败",
        });
      } else {
        throw error;
      }
    }
    lastCompletion = completion;
    const parsed = parseVideoDirecting(
      completion.rawText,
      shots.length,
      fallbackDurations,
      shotNames,
      !audio || multiClipConcat,
    );
    if (parsed) return parsed;
    logParseFailure("planVideoDirecting", cfg, completion);
    if (completion.finishReason === "length") throw buildTruncatedError(completion);
  }

  if (lastCompletion?.finishReason === "length") throw buildTruncatedError(lastCompletion);
  throw Object.assign(new Error("AI 返回的导演剪辑统筹 JSON 无效，请重试"), { status: 502 });
}
