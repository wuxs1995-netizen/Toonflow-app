#!/usr/bin/env bash
set -euo pipefail

cd /workspace/ComfyUI/user/default/workflows
sourceFile='_xX_utkbec1_NSFW_ref2I_QWEN_IMAGE_2.1_Xx~.json'
targetFile=qwenEditLinux.json
tempFile=$(mktemp ./qwenEditXXXXXXXX)
jq -ce --arg id "$(cat /proc/sys/kernel/random/uuid)" '
  def node($id): .nodes[] | select(.id == $id);
  select(node(102).type == "DLSS5Settings" and node(103).type == "DLSS5EnhanceImages"
    and node(104).type == "Image Comparer (rgthree)"
    and node(99).outputs[0].links == [252,253] and node(90).inputs[0].link == 254)
  | .id = $id
  | .nodes |= map(select(.id != 102 and .id != 103 and .id != 104))
  | .groups |= map(select(.title != "DLSS5"))
  | .links |= map(select(.[0] < 250 or .[0] > 253))
  | (.links[] | select(.[0] == 254)) = [254,99,0,90,0,"IMAGE"]
  | (node(99).outputs[0].links) = [254]
' "$sourceFile" > "$tempFile"
ln -- "$tempFile" "$targetFile"
unlink "$tempFile"
echo "已生成 $targetFile"
