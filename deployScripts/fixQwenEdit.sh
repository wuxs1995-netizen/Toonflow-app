#!/usr/bin/env bash
set -euo pipefail

cd /workspace/ComfyUI/user/default/workflows
workflow='_xX_utkbec1_NSFW_ref2I_QWEN_IMAGE_2.1_Xx~.json'
nodeType='LayerColor: BrightnessContrastV2'
curl -fsS --max-time 20 http://127.0.0.1:18188/object_info |
  jq -e --arg name "$nodeType" 'has($name)' >/dev/null

current=$(jq -er '.nodes[] | select(.id == 101) | .type' "$workflow")
case "$current" in
  "$nodeType") echo "节点 #101 已修复"; exit 0 ;;
  'LayerColor: Brightness  Contrast'|'LayerColor: Brightness & Contrast') ;;
  *) echo "节点 #101 类型不匹配，停止修改" >&2; exit 1 ;;
esac

backup=$(mktemp "../qwenEditBackupXXXXXXXX")
cp -p -- "$workflow" "$backup"
echo "备份文件：$(realpath "$backup")"
tempFile=$(mktemp ./qwenEditXXXXXXXX)
jq -ce --arg name "$nodeType" '
  (.nodes[] | select(.id == 101)) |=
    (.type = $name | .properties["Node name for S&R"] = $name)
' "$backup" > "$tempFile"
cmp -s "$workflow" "$backup" || { echo "工作流已被其他操作修改，停止保存" >&2; exit 1; }
mv -- "$tempFile" "$workflow"
echo "已修复节点 #101，请重新打开工作流"
