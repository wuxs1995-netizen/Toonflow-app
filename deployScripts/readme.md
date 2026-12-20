# Vast.ai ComfyUI 部署脚本

主脚本：

```bash
bash setupKrea2AndH3VastAi.sh all
```

请把整个 `deployScripts` 目录复制到 Vast.ai 持久化 Volume，不要只复制 `.sh` 文件，因为旁边的 `workflows` 目录包含要自动导入的 JSON。

脚本会在 `/workspace/ComfyUI` 下执行以下操作：

- 安装两个工作流所需的自定义节点；
- 用 `aria2c` 多连接、断点续传下载 Krea2 和 H3 的模型；
- 已存在且完整的模型自动跳过；
- 已存在的自定义节点目录保留，不重复覆盖；
- 自动把两个工作流 JSON 复制到 ComfyUI 的工作流目录；
- 已存在且不同的工作流会先备份，再覆盖为脚本附带版本；
- 安装完成后在队列为空时重启 ComfyUI。

常用模式：

```bash
# 只部署 Krea2
bash setupKrea2AndH3VastAi.sh krea2

# 只部署 H3
bash setupKrea2AndH3VastAi.sh h3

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

脚本旁边的 `workflows` 目录已经包含两个工作流 JSON。执行 `all`、`krea2` 或 `h3` 后，会自动复制到：

```text
/workspace/ComfyUI/user/default/workflows/
```

对应文件：

```text
krea2SfwNsfwUncensoredImageToV10.json
h3SeedHunterV36FoxFurEssence.json
```

执行后直接在 ComfyUI 工作流列表中打开即可，不需要再从 Toonflow 手动导入。

Krea 工作流还引用了一个没有下载地址的可选 LoRA：

```text
western_innie_pussy_epoch_10.safetensors
```

该 LoRA 在原工作流中默认关闭，不影响默认流程。若要启用，需要先在 ComfyUI 中手动补齐这个文件。
