# Vast.ai ComfyUI 部署脚本

主脚本：

```bash
bash setupKrea2AndH3VastAi.sh all
```

请把整个 `deployScripts` 目录复制到 Vast.ai 持久化 Volume，不要只复制 `.sh` 文件，因为旁边的 `workflows` 目录包含要自动导入的 JSON。

脚本会在 `/workspace/ComfyUI` 下执行以下操作：

- 安装 Krea2、H3、Flux2、Qwen Image 2.1 Edit 和 RH Storyboard 所需的自定义节点；
- Krea2 额外安装 `ComfyUI-Custom-Scripts`、`ComfyUI-SeedVR2_VideoUpscaler` 和 `RES4LYF`，以覆盖其可选的 SeedVR2 放大组；
- 下载 Qwen Edit 的主模型、文本编码器、VAE、两个 LoRA、SAM 和三个检测模型；
- 用 `aria2c` 多连接、断点续传下载 Krea2 和 H3 的模型；
- 用 `aria2c` 下载 RisuAI Flux2 重绘和 SeedVR2 所需模型；
- Civitai 和 Hugging Face 模型统一使用 `aria2c` 多连接、断点续传下载；
- H3 默认只下载当前默认流程所需模型，备用量化/扩散模型可用 `DOWNLOAD_H3_ALTERNATIVES=1` 开启；
- Krea2 只下载当前工作流使用的主模型，不下载“备选模型/多版本记录”中的模型；
- 已存在且完整的模型自动跳过；
- 已存在的自定义节点目录保留，不重复覆盖；
- `Comfyui-Resolution-Master` 和 `ComfyUI-H3-AnimeCadence` 直接作为自定义节点使用，不执行会触发 setuptools 包发现错误的 editable 安装；
- 自动把四个画布工作流 JSON 复制到 ComfyUI 的工作流目录；
- 已存在且不同的工作流会先备份，再覆盖为脚本附带版本；
- 安装完成后在队列为空时重启 ComfyUI。

常用模式：

```bash
# 只部署 Krea2
bash setupKrea2AndH3VastAi.sh krea2

# 只部署 H3
bash setupKrea2AndH3VastAi.sh h3

# 只部署 Qwen Image 2.1 Edit（Linux 版）
bash setupKrea2AndH3VastAi.sh qwenEdit

# 只部署 RH Storyboard LLM 节点和示例工作流
bash setupKrea2AndH3VastAi.sh storyboard

# 只安装自定义节点
bash setupKrea2AndH3VastAi.sh nodes

# 只下载模型
bash setupKrea2AndH3VastAi.sh models

# 只复制工作流 JSON
bash setupKrea2AndH3VastAi.sh workflows
```

如果 ComfyUI 根目录或端口不同：

```bash
COMFY_ROOT=/workspace/ComfyUI COMFY_PORT=8188 bash setupKrea2AndH3VastAi.sh all
```

如果不希望脚本重启 ComfyUI：

```bash
RESTART_COMFY=0 bash setupKrea2AndH3VastAi.sh all
```

建议把 `deployScripts` 放在 Vast.ai 的持久化 Volume 中，把以下目录也放在同一个 Volume：

```text
/workspace/ComfyUI/models
/workspace/ComfyUI/custom_nodes
/workspace/ComfyUI/user/default/workflows
```

注意：Vast.ai 实例的 `/workspace` 是否持久化取决于实例配置。若 `workspace_is_volume=false`，实例 recycle/destroy 后模型、节点和工作流都会丢失，需要把 `deployScripts` 和模型同步到外部持久化存储。

脚本旁边的 `workflows` 目录已经包含四个工作流 JSON。执行 `all`、对应模式或 `workflows` 后，会自动复制到：

```text
/workspace/ComfyUI/user/default/workflows/
```

对应文件：

```text
krea2SfwNsfwUncensoredImageToV10.json
h3SeedHunterV36FoxFurEssence.json
qwenEditLinux.json
RH_configurable_director_1_to_12_scenes.json
```

执行后直接在 ComfyUI 工作流列表中打开即可，不需要再从 Toonflow 手动导入。

Qwen Edit 需要 ComfyUI 内置的 `TextEncodeQwenImage21` 节点。打开 `qwenEditLinux.json` 后，在 #74 选择参考图，在 #64 填写编辑指令。Linux 版已移除仅支持 Windows 的 DLSS5 节点。可选放大节点 #91 默认旁路，手动启用前需准备 `models/upscale_models/4x-UltraSharp.pth`。

## RH Storyboard LLM

`storyboard` 模式会安装 `ComfyUI_RH_Storyboard_LLM` 及其 `openai` 依赖，并导入
`RH_configurable_director_1_to_12_scenes.json`。该工作流使用可配置导演节点生成
1–12 个连续分镜，默认 API 地址为 `http://127.0.0.1:8000/v1`；请在 ComfyUI
中按目标服务填写 API 地址、Key 和模型名称。示例不包含参考图，接入自己的
`LoadImage` 节点即可。

不要同时启用旧版 `ComfyUI_RH_LLM_API`，因为两个包都会注册 `RH_LLMAPI_NODE`。
脚本检测到旧包时只会发出警告，不会替你删除已有节点目录。

如果要固定其他上游版本，可覆盖：

```bash
STORYBOARD_NODE_REVISION=<git-commit> bash setupKrea2AndH3VastAi.sh storyboard
```

Krea 工作流还引用了一个没有下载地址的可选 LoRA：

```text
western_innie_pussy_epoch_10.safetensors
```

该 LoRA 在原工作流中默认关闭，不影响默认流程。若要启用，需要先在 ComfyUI 中手动补齐这个文件。

## RisuAI 双阶段重绘

部署包另外包含：

```text
risuWorkflows/DA_flux2_klein-9b_RisuAI_redraw_API.json
```

这是给 RisuAI 使用的 API Prompt，不是 ComfyUI 画布工作流，不要把它替换到
`/workspace/ComfyUI/user/default/workflows/` 中打开。将文件内容粘贴到 RisuAI
的“重绘工作流”字段即可。

RisuAI 的主工作流仍使用 Krea2；启用自动重绘后，会把第一阶段场景图和人物参考图
分别传入 `{{risu_image}}` 与 `{{risu_reference}}`，再执行这个 Flux2 工作流。
当前脚本已经安装该工作流依赖的 DemonAlone 节点，并下载以下 Flux2 模型：

```text
models/diffusion_models/Klein/flux2Klein9BINT8_9b.safetensors
models/loras/lenovo_flux9.safetensors
models/text_encoders/qwen_3_8b_fp8mixed.safetensors
models/vae/flux2-vae.safetensors
```
