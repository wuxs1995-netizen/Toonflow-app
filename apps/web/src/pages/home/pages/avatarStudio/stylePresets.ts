export interface StoryboardStylePreset {
  id: string;
  label: string;
  shortDesc: string;
  imagePrompt: string;
  videoPrompt: string;
}

export const storyboardStylePresets: StoryboardStylePreset[] = [
  {
    id: "none",
    label: "不限定风格",
    shortDesc: "按脚本内容和参考图原画风自然发挥",
    imagePrompt: "",
    videoPrompt: "",
  },
  {
    id: "phoneSnapshot",
    label: "手机实拍",
    shortDesc: "真实生活随拍、手持自然光、无棚拍磨皮感",
    imagePrompt: "手机实拍生活随拍风格，真实自然环境光，广角/标准手机镜头透视，生活化自然构图与抓拍感，保留真实皮肤纹理、发丝细节与日常场景杂物，避免影楼棚拍布光、过度磨皮和CG塑料感。",
    videoPrompt: "手机手持实拍Vlog质感，轻微自然的呼吸感手持微晃，真实日常环境光线与手机直出色彩，动作松弛生活化不摆拍；环境音保持真实手机现场收音感，non_diegetic_music 使用 N/A。",
  },
  {
    id: "cinematicRealism",
    label: "电影写实",
    shortDesc: "35mm 电影镜头质感、电影布光与浅景深",
    imagePrompt: "电影写实实拍风格，35mm 电影镜头质感，自然浅景深与层次分明的电影级布光，柔和胶片动态范围与克制高级调色，讲究前景层次与电影叙事构图。",
    videoPrompt: "电影级写实实拍风格，平稳流畅的电影摄影机运镜（缓推、跟拍、微摇），自然景深与电影质感布光，精准剪辑节奏与细腻环境声场。",
  },
  {
    id: "japaneseFilm",
    label: "日系胶片",
    shortDesc: "柔和通透自然光、清淡胶片颗粒与空气感",
    imagePrompt: "日系胶片摄影风格，柔和通透的自然窗光或漫射天光，清淡低饱和胶片色彩、轻微细腻颗粒与高光柔润空气感，构图留白克制安静。",
    videoPrompt: "日系胶片电影质感，镜头运动舒缓克制，柔和自然光影与细腻空气感，人物微表情和动作轻柔自然，声场安静清透。",
  },
  {
    id: "hkRetro",
    label: "港风复古",
    shortDesc: "90年代霓虹光影、浓郁胶片色与复古氛围",
    imagePrompt: "90年代港风胶片电影风格，霓虹暖橙与青绿色光影对比，浓郁胶片色彩、轻微暗角与胶片颗粒感，充满复古都市夜色情绪与故事张力。",
    videoPrompt: "90年代港风胶片质感，迷离霓虹光影与温暖复古色调，带情绪感的手持或缓慢推拉运镜，充满氛围感与都市环境声。",
  },
  {
    id: "kdramaClean",
    label: "韩剧清透",
    shortDesc: "干净柔光、精致肤色、情绪近景氛围",
    imagePrompt: "韩剧精品实拍风格，干净柔和的漫射主光与通透轮廓光，细腻自然的肤色与浅景深虚化，构图清新现代、突出人物细腻情绪。",
    videoPrompt: "韩剧实拍镜头质感，柔和稳定运镜与细腻焦段切换，强调眼神交流与微表情情绪流露，干净柔美的环境氛围。",
  },
  {
    id: "documentary",
    label: "纪实抓拍",
    shortDesc: "现场自然光、克制真实、临场跟拍感",
    imagePrompt: "纪实摄影抓拍风格，完全依赖现场真实环境光，平实克制的色彩与真实细节，不刻意摆拍的生动姿态，呈现强临场感。",
    videoPrompt: "纪录片手持跟拍质感，镜头以观察者视角自然跟随主体，克制真实的现场光线与原生环境音效，non_diegetic_music 使用 N/A。",
  },
  {
    id: "anime2d",
    label: "二次元动画",
    shortDesc: "剧场版日系动画线条、通透光影与上色",
    imagePrompt: "高品质日系剧场版 2D 动画风格，干净流畅的线条、通透光影层次与细腻赛璐璐上色，严格保持参考图角色的二次元画风与五官比例。",
    videoPrompt: "高品质日系剧场版 2D 动画风格，流畅动画帧感与富有表现力的镜头调度，光影流动通透，严格保持二次元角色画风一致。",
  },
  {
    id: "guofeng",
    label: "唯美国风",
    shortDesc: "东方意境构图、典雅光影与传统服饰质感",
    imagePrompt: "唯美国风电影美学，典雅东方构图与意境光线（薄雾、烛火、天光），精致传统服饰织物质感与克制雅致色调。",
    videoPrompt: "唯美国风电影质感，飘逸克制的运镜与衣袂发丝自然微动，东方光影意境与细腻环境声（风声、铃声、衣料摩挲）。",
  },
  {
    id: "custom",
    label: "自定义风格",
    shortDesc: "自由输入任何画面与拍摄风格要求",
    imagePrompt: "",
    videoPrompt: "",
  },
];

export interface ResolvedStylePreset {
  id: string;
  label: string;
  imagePrompt: string;
  videoPrompt: string;
}

export function resolveStylePreset(presetId: string, customText: string): ResolvedStylePreset {
  if (presetId === "custom") {
    const trimmed = customText.trim();
    return {
      id: "custom",
      label: trimmed ? `自定义：${trimmed.slice(0, 14)}` : "自定义风格",
      imagePrompt: trimmed,
      videoPrompt: trimmed,
    };
  }
  const found = storyboardStylePresets.find(item => item.id === presetId) ?? storyboardStylePresets[0]!;
  return {
    id: found.id,
    label: found.label,
    imagePrompt: found.imagePrompt,
    videoPrompt: found.videoPrompt,
  };
}
