#!/usr/bin/env bash
set -Eeuo pipefail

# Usage:
#   bash setupKrea2AndH3VastAi.sh all
#   bash setupKrea2AndH3VastAi.sh krea2
#   bash setupKrea2AndH3VastAi.sh h3
#   bash setupKrea2AndH3VastAi.sh flux2
#   bash setupKrea2AndH3VastAi.sh qwenEdit
#   bash setupKrea2AndH3VastAi.sh storyboard
#   bash setupKrea2AndH3VastAi.sh nodes
#   bash setupKrea2AndH3VastAi.sh models
#   bash setupKrea2AndH3VastAi.sh workflows
#
# The model URLs below come from the Toonflow workflow records.
# Keep this file on the persistent Vast.ai volume, not only in the temporary
# ComfyUI container layer.

MODE="${1:-all}"
COMFY_ROOT="${COMFY_ROOT:-/workspace/ComfyUI}"
COMFY_PYTHON="${COMFY_PYTHON:-/venv/main/bin/python}"
COMFY_PORT="${COMFY_PORT:-18188}"
RESTART_COMFY="${RESTART_COMFY:-1}"
DOWNLOAD_H3_ALTERNATIVES="${DOWNLOAD_H3_ALTERNATIVES:-0}"
STORYBOARD_NODE_REPO="${STORYBOARD_NODE_REPO:-https://github.com/wuxs1995-netizen/ComfyUI_RH_Storyboard_LLM.git}"
STORYBOARD_NODE_REVISION="${STORYBOARD_NODE_REVISION:-66c7d76be4970d342d3d7c6add82417e41944fa5}"
NODE_ROOT="${COMFY_ROOT}/custom_nodes"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKFLOW_DIR="${WORKFLOW_DIR:-${SCRIPT_DIR}/workflows}"
WORKFLOW_TARGET="${COMFY_ROOT}/user/default/workflows"

case "${MODE}" in
  all|krea2|h3|flux2|qwenEdit|storyboard|nodes|models|workflows)
    ;;
  *)
    echo "Usage: $0 [all|krea2|h3|flux2|qwenEdit|storyboard|nodes|models|workflows]" >&2
    exit 2
    ;;
esac

if [[ ! -d "${COMFY_ROOT}" ]]; then
  echo "ComfyUI directory not found: ${COMFY_ROOT}" >&2
  echo "Set COMFY_ROOT=/path/to/ComfyUI and run again." >&2
  exit 1
fi

mkdir -p \
  "${NODE_ROOT}" \
  "${COMFY_ROOT}/models/unet" \
  "${COMFY_ROOT}/models/diffusion_models" \
  "${COMFY_ROOT}/models/clip" \
  "${COMFY_ROOT}/models/text_encoders" \
  "${COMFY_ROOT}/models/vae" \
  "${COMFY_ROOT}/models/vae_approx" \
  "${COMFY_ROOT}/models/loras" \
  "${COMFY_ROOT}/models/latent_upscale_models" \
  "${COMFY_ROOT}/models/model_patches" \
  "${WORKFLOW_TARGET}"

installAria2() {
  if command -v aria2c >/dev/null 2>&1; then
    return 0
  fi

  echo "[INFO] aria2c not found, attempting to install aria2."
  if [[ "${EUID:-$(id -u)}" -eq 0 ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      apt-get update -qq
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq aria2
    elif command -v dnf >/dev/null 2>&1; then
      dnf install -y aria2
    elif command -v yum >/dev/null 2>&1; then
      yum install -y aria2
    elif command -v apk >/dev/null 2>&1; then
      apk add --no-cache aria2
    fi
  elif command -v sudo >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      sudo apt-get update -qq
      sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq aria2
    elif command -v dnf >/dev/null 2>&1; then
      sudo dnf install -y aria2
    elif command -v yum >/dev/null 2>&1; then
      sudo yum install -y aria2
    elif command -v apk >/dev/null 2>&1; then
      sudo apk add --no-cache aria2
    fi
  fi

  if command -v aria2c >/dev/null 2>&1; then
    echo "[OK] aria2c is ready."
  else
    echo "[WARN] aria2c could not be installed; downloads will fall back to wget -c."
  fi
}

downloadFile() {
  local dir="$1"
  local filename="$2"
  local url="$3"
  local target="${dir}/${filename}"

  mkdir -p "${dir}"
  if [[ -s "${target}" && ! -f "${target}.aria2" ]]; then
    echo "[SKIP] ${filename}"
    return 0
  fi

  echo "[GET] ${filename}"
  if command -v aria2c >/dev/null 2>&1; then
    aria2c \
      --continue=true \
      --allow-overwrite=true \
      --auto-file-renaming=false \
      --file-allocation=none \
      --max-connection-per-server=16 \
      --split=16 \
      --min-split-size=10M \
      --max-tries=5 \
      --retry-wait=5 \
      --connect-timeout=15 \
      --timeout=60 \
      --dir="${dir}" \
      --out="${filename}" \
      "${url}"
  else
    wget -c -O "${target}" "${url}"
  fi
}

installNode() {
  local repo="$1"
  local directory="$2"
  local revision="${3:-}"
  local destination="${NODE_ROOT}/${directory}"

  if [[ -e "${destination}" || -L "${destination}" ]]; then
    echo "[SKIP] custom node ${directory}"
    return 0
  fi

  echo "[NODE] ${directory}"
  export GIT_TERMINAL_PROMPT=0

  if [[ -n "${revision}" ]]; then
    local stage
    stage="$(mktemp -d "${COMFY_ROOT}/.toonflow-node.XXXXXXXX")"
    git init -q "${stage}"
    git -C "${stage}" remote add origin "${repo}"
    git -C "${stage}" fetch -q --depth=1 origin "${revision}"
    git -C "${stage}" checkout -q --detach "${revision}"
    mv "${stage}" "${destination}"
  else
    git clone --depth=1 "${repo}" "${destination}"
  fi

  # These ComfyUI nodes are loaded directly from custom_nodes. Their pyproject
  # metadata triggers setuptools package auto-discovery, but they do not need
  # to be installed as editable Python packages.
  if [[ "${directory}" == "Comfyui-Resolution-Master" || "${directory}" == "ComfyUI-H3-AnimeCadence" ]]; then
    echo "[INFO] ${directory} is installed as a custom node; skipping pip -e."
    return 0
  fi

  if [[ -x "${COMFY_PYTHON}" && -f "${destination}/requirements.txt" ]]; then
    if [[ "${directory}" == "comfyui_nvidia_rtx_nodes" ]]; then
      "${COMFY_PYTHON}" -m pip install \
        --disable-pip-version-check \
        --no-input \
        --extra-index-url "https://pypi.nvidia.com" \
        -r "${destination}/requirements.txt"
    else
      "${COMFY_PYTHON}" -m pip install \
        --disable-pip-version-check \
        --no-input \
        -r "${destination}/requirements.txt"
    fi
  elif [[ -x "${COMFY_PYTHON}" && -f "${destination}/pyproject.toml" ]]; then
    "${COMFY_PYTHON}" -m pip install \
      --disable-pip-version-check \
      --no-input \
      -e "${destination}" || echo "[WARN] ${directory} editable install failed; keeping the custom node and continuing."
  fi
}

installWorkflow() {
  local source="$1"
  local filename="$2"
  local target="${WORKFLOW_TARGET}/${filename}"

  if [[ ! -s "${source}" ]]; then
    echo "[ERROR] workflow file not found: ${source}" >&2
    echo "[ERROR] Copy the whole deployScripts directory or set WORKFLOW_DIR." >&2
    return 1
  fi
  if [[ -s "${target}" ]] && cmp -s "${source}" "${target}"; then
    echo "[SKIP] workflow ${filename}"
    return 0
  fi
  if [[ -e "${target}" ]]; then
    local backup="${target}.backup.$(date +%Y%m%d-%H%M%S)"
    cp -- "${target}" "${backup}"
    echo "[BACKUP] ${target} -> ${backup}"
  fi
  cp -- "${source}" "${target}"
  echo "[WORKFLOW] ${target}"
}

installCommonNodes() {
  installNode "https://github.com/rgthree/rgthree-comfy.git" "rgthree-comfy"
  installNode "https://github.com/chrisgoringe/cg-use-everywhere.git" "cg-use-everywhere"
  installNode "https://github.com/yolain/ComfyUI-Easy-Use.git" "ComfyUI-Easy-Use"
  installNode "https://github.com/kijai/ComfyUI-KJNodes.git" "ComfyUI-KJNodes"
  installNode "https://github.com/ltdrdata/ComfyUI-Impact-Pack.git" "ComfyUI-Impact-Pack"
  installNode "https://github.com/ltdrdata/was-node-suite-comfyui.git" "was-node-suite-comfyui"
  installNode "https://github.com/Azornes/Comfyui-Resolution-Master.git" "Comfyui-Resolution-Master"
  installNode "https://github.com/chflame163/ComfyUI_LayerStyle.git" "ComfyUI_LayerStyle"
  installNode "https://github.com/alexopus/ComfyUI-Image-Saver.git" "ComfyUI-Image-Saver"
  installNode "https://github.com/PGCRT/CRT-Nodes.git" "CRT-Nodes"
}

installKreaNodes() {
  installNode \
    "https://github.com/K3nt3L/ComfyUI-Krea2-Enhancer.git" \
    "ComfyUI-Krea2-Enhancer" \
    "20dd940569107dde1deb5a9a796c528ff6e78b6f"
  installNode \
    "https://github.com/pythongosssss/ComfyUI-Custom-Scripts.git" \
    "ComfyUI-Custom-Scripts"
  installNode \
    "https://github.com/ainvfx/ComfyUI-SeedVR2_VideoUpscaler.git" \
    "ComfyUI-SeedVR2_VideoUpscaler"
  installNode \
    "https://github.com/ClownsharkBatwing/RES4LYF.git" \
    "RES4LYF"

  if [[ -x "${COMFY_PYTHON}" ]]; then
    "${COMFY_PYTHON}" -m pip install \
      --disable-pip-version-check \
      --no-input \
      --no-deps \
      "opencv-contrib-python==5.1.0.95"
  fi
}

installH3Nodes() {
  installNode \
    "https://github.com/tazmannner/ComfyUI-H3-AnimeCadence.git" \
    "ComfyUI-H3-AnimeCadence" \
    "2973202d2039a4165414146e1d8b2c4ce7d17eaf"
  installNode \
    "https://github.com/matlowai/ComfyUI-MAINodes.git" \
    "ComfyUI-MAINodes" \
    "6c0c2d488f4b815740affe976445935b83727031"
  installNode \
    "https://github.com/Luisacaotica/ComfyUI-MiniMaxH3Mod.git" \
    "ComfyUI-MiniMaxH3Mod" \
    "54f93eb6569fe35c9303e9bceb1c8b66c5722bbf"
  installNode \
    "https://github.com/igorls/comfyui-h3-editor.git" \
    "comfyui-h3-editor" \
    "c37a11c7c83bf3d2e12c9a4539f6bc46b74a8ed3"
  installNode \
    "https://github.com/T8mars/comfyui-minimax-h3-audio-T8.git" \
    "comfyui-minimax-h3-audio-T8" \
    "523e1af41530d83bc5e38825d43b8d48430669d3"
  installNode "https://github.com/Adudeguyman/ComfyUI-Fantastic-MiniMaxH3-PromptBuilder.git" "ComfyUI-Fantastic-MiniMaxH3-PromptBuilder"
  installNode "https://github.com/pixaroma/ComfyUI-Pixaroma.git" "ComfyUI-Pixaroma"
  installNode "https://github.com/ethanfel/ComfyUI-H3-Prompt-IDE.git" "ComfyUI-H3-Prompt-IDE"
  installNode "https://github.com/GACLove/ComfyUI-VFI.git" "ComfyUI-VFI"
  installNode "https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git" "ComfyUI-VideoHelperSuite"
  installNode "https://github.com/ClownsharkBatwing/RES4LYF.git" "RES4LYF"
  installNode "https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes.git" "comfyui_nvidia_rtx_nodes"

  if [[ -x "${COMFY_PYTHON}" ]]; then
    "${COMFY_PYTHON}" -m pip install \
      --disable-pip-version-check \
      --no-input \
      "gguf>=0.13.0" \
      "cryptography>=42" \
      "imageio-ffmpeg>=0.5" \
      safetensors \
      numpy \
      Pillow

    echo "[INFO] Installing NVIDIA VFX runtime. This is optional for non-NVIDIA or non-RTX instances."
    "${COMFY_PYTHON}" -m pip install \
      --disable-pip-version-check \
      --no-input \
      --extra-index-url "https://pypi.nvidia.com" \
      nvidia-vfx || echo "[WARN] nvidia-vfx installation failed; mute the RTXVideoSuperResolution group if unused."
  fi
}

downloadKreaModels() {
  # Keep only the model used by the workflow. Backup/multi-version models are
  # intentionally excluded to reduce disk usage.
  downloadFile \
    "${COMFY_ROOT}/models/unet" \
    "Pornmaster_krea2_Turbo_bf16_v4.safetensors" \
    "https://civitai.red/api/download/models/3373630?fileId=3261969&token=e9306235227dda8dab8652a7f1f4817c"
  downloadFile \
    "${COMFY_ROOT}/models/clip" \
    "qwen3VL4BAbliteratedComfyui_v10.safetensors" \
    "https://civitai.red/api/download/models/3070870?fileId=2949789&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "KNPV3_1.safetensors" \
    "https://civitai.red/api/download/models/3071760?fileId=2950664&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "lenovo_krea2.safetensors" \
    "https://civitai.com/api/download/models/3075606?fileId=2954661&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/vae" \
    "qwen_image_vae.safetensors" \
    "https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI/resolve/main/split_files/vae/qwen_image_vae.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "realcumk2.safetensors" \
    "https://civitai.red/api/download/models/3161164?fileId=3041564&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "Flat_chest_Innie_pussy_krea2_V1.safetensors" \
    "https://civitai.red/api/download/models/3118444?fileId=2998737&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "Chipmunking_SeaEng_Krea2.safetensors" \
    "https://civitai.red/api/download/models/3120406?fileId=3000728&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "KNP_000003000.safetensors" \
    "https://civitai.red/api/download/models/3147117?fileId=3027612&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "Krea_2_innie_82_rank_128.safetensors" \
    "https://civitai.red/api/download/models/3150334?fileId=3030968&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "penis_size_krea2_v2_loraholic.safetensors" \
    "https://civitai.red/api/download/models/3154138?fileId=3034914&token=dae003299fee98e5f7f68a4c59ec3953"
  echo "[WARN] Skipping Innie_pussy.safetensors: the workflow record URL currently returns 404."
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "krea2-mobile-snapshot-v2.safetensors" \
    "https://civitai.red/api/download/models/3230319?fileId=3112643&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "PornMaster_Krea2_Asian_slider_V1.safetensors" \
    "https://civitai.red/api/download/models/3101650?fileId=2981447&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "POV_Sideview_Deepthroat_Krea_2_krea2_3303792_epoch_18.safetensors" \
    "https://civitai.red/api/download/models/3306391?fileId=3191464&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "k_cheekblugeblowjob.safetensors" \
    "https://civitai.red/api/download/models/3155633?fileId=3036438&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "K_excessivecum.safetensors" \
    "https://civitai.red/api/download/models/3221218?fileId=3103203&token=dae003299fee98e5f7f68a4c59ec3953"

  echo "[WARN] Krea workflow references western_innie_pussy_epoch_10.safetensors, but the workflow record has no download URL for it. It is disabled by default."
}

downloadH3Models() {
  downloadFile \
    "${COMFY_ROOT}/models/vae" \
    "minimax_h3_audio_vae_fp32.safetensors" \
    "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/vae" \
    "minimax_h3_video_vae_int8_convrot.safetensors" \
    "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/text_encoders" \
    "qwen3vl_32b_minimax_h3_int8_convrot.safetensors" \
    "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/vae_approx" \
    "taeh3.safetensors" \
    "https://huggingface.co/Kijai/MiniMax-H3-TAE/resolve/main/vae_approx/taeh3.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/diffusion_models" \
    "Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors" \
    "https://huggingface.co/OliviaRossi/Minimax-H3-Sulphur3-10Erosmax-SingularityV2-TriPrism-TurboFusion/resolve/main/Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/latent_upscale_models" \
    "minimax_h3_latent_upscaler_2d_conv_v1_fp16.safetensors" \
    "https://huggingface.co/LBH-123-AI/Minimax_h3_latent_Upscaler/resolve/main/minimax_h3_latent_upscaler_2d_conv_v1/minimax_h3_latent_upscaler_2d_conv_v1_fp16.safetensors"

  if [[ "${DOWNLOAD_H3_ALTERNATIVES}" == "1" ]]; then
    downloadFile \
      "${COMFY_ROOT}/models/vae" \
      "minimax_h3_video_vae_fp16.safetensors" \
      "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_fp16.safetensors"
    downloadFile \
      "${COMFY_ROOT}/models/text_encoders" \
      "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors" \
      "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"
    downloadFile \
      "${COMFY_ROOT}/models/diffusion_models" \
      "minimax_h3_fl2va_pruned_int8_convrot.safetensors" \
      "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    downloadFile \
      "${COMFY_ROOT}/models/diffusion_models" \
      "minimax_h3_ref2va_pruned_int8_convrot.safetensors" \
      "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors"
  else
    echo "[INFO] H3 alternative models skipped; set DOWNLOAD_H3_ALTERNATIVES=1 to download them."
  fi
}

installFlux2Nodes() {
  installNode \
    "https://github.com/DemonAlone/DemonAlone-nodes-ComfyUI.git" \
    "DemonAlone-nodes-ComfyUI"
  installNode \
    "https://github.com/DemonAlone/DemonAlone-JS_Addon-ComfyUI.git" \
    "DemonAlone-JS_Addon-ComfyUI"
  installNode \
    "https://github.com/DemonAlone/DemonAlone-StyleSelector-ComfyUI.git" \
    "DemonAlone-StyleSelector-ComfyUI"
  installNode \
    "https://github.com/Fannovel16/comfyui_controlnet_aux.git" \
    "comfyui_controlnet_aux"
  installNode \
    "https://github.com/willmiao/ComfyUI-Lora-Manager.git" \
    "ComfyUI-Lora-Manager"
}

installQwenEditNodes() {
  installNode "https://github.com/ltdrdata/ComfyUI-Impact-Subpack.git" "comfyui-impact-subpack"
  installNode "https://github.com/Suzie1/ComfyUI_Comfyroll_CustomNodes.git" "ComfyUI_Comfyroll_CustomNodes"
}

installStoryboardNodes() {
  if [[ -e "${NODE_ROOT}/ComfyUI_RH_LLM_API" || -e "${NODE_ROOT}/ComfyUI_RH_LLM_API-main" ]]; then
    echo "[WARN] An older ComfyUI_RH_LLM_API installation was found."
    echo "[WARN] Disable it before restarting ComfyUI; both packages register RH_LLMAPI_NODE."
  fi
  installNode \
    "${STORYBOARD_NODE_REPO}" \
    "ComfyUI_RH_Storyboard_LLM" \
    "${STORYBOARD_NODE_REVISION}"
}

downloadQwenEditModels() {
  downloadFile \
    "${COMFY_ROOT}/models/text_encoders" \
    "qwen3vl_8b_int8_convrot.safetensors" \
    "https://huggingface.co/abenzerps/Qwen-Image-2.1-Uncensored-GGUF/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/vae" \
    "qwen_image_2.1_vae_bf16.safetensors" \
    "https://huggingface.co/abenzerps/Qwen-Image-2.1-Uncensored-GGUF/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "Qwen-Image-2.1_NSFW_Image_Edit.safetensors" \
    "https://huggingface.co/RunningHubAI/rh-qwen-image-2.1-aio-nsfw-lora/resolve/main/Qwen-Image-2.1%20NSFW%20Image%20Edit.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "NSFW_Qwen_by_TheseAlpacas_V2.safetensors" \
    "https://huggingface.co/cdkkkk/setup/resolve/main/qwen21/NSFW%20Qwen%20by%20TheseAlpacas%20V2.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/unet" \
    "qwen-image-2.1-UC-int8_convrot.safetensors" \
    "https://huggingface.co/Nivee2B/Qwen-Image-2.1-Uncensored-Quantized/resolve/main/qwen-image-2.1-UC-int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/sams" \
    "sam_vit_b_01ec64.pth" \
    "https://huggingface.co/datasets/Gourieff/ReActor/resolve/main/models/sams/sam_vit_b_01ec64.pth"
  downloadFile \
    "${COMFY_ROOT}/models/ultralytics/bbox" \
    "face_yolov8m.pt" \
    "https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt"
  downloadFile \
    "${COMFY_ROOT}/models/ultralytics/bbox" \
    "female-breast-v4.7.pt" \
    "https://huggingface.co/Bryan32/Adetailer/resolve/main/female-breast-v4.7.pt"
  downloadFile \
    "${COMFY_ROOT}/models/ultralytics/bbox" \
    "pussyV2.pt" \
    "https://huggingface.co/art0123/Models_collection/resolve/8b8725dddfea29f5ddd6fad1dd3dd2b6730a9251/bbox/pussyV2.pt"
}

downloadFlux2Models() {
  downloadFile \
    "${COMFY_ROOT}/models/diffusion_models/Klein" \
    "flux2Klein9BINT8_9b.safetensors" \
    "https://civitai.com/api/download/models/3079984?fileId=2959248"
  downloadFile \
    "${COMFY_ROOT}/models/loras" \
    "lenovo_flux9.safetensors" \
    "https://civitai.red/api/download/models/2682771?fileId=2569291&token=dae003299fee98e5f7f68a4c59ec3953"
  downloadFile \
    "${COMFY_ROOT}/models/text_encoders" \
    "qwen_3_8b_fp8mixed.safetensors" \
    "https://huggingface.co/Comfy-Org/flux2-klein-9B/resolve/main/split_files/text_encoders/qwen_3_8b_fp8mixed.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/vae" \
    "flux2-vae.safetensors" \
    "https://huggingface.co/Comfy-Org/flux2-dev/resolve/main/split_files/vae/flux2-vae.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/model_patches/SEEDVR2" \
    "seedvr2_7b_int8_convrot.safetensors" \
    "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_7b_int8_convrot.safetensors"
  downloadFile \
    "${COMFY_ROOT}/models/model_patches" \
    "ema_vae_fp16.safetensors" \
    "https://huggingface.co/numz/SeedVR2_comfyUI/resolve/main/ema_vae_fp16.safetensors"
}

restartComfy() {
  if [[ "${RESTART_COMFY}" != "1" ]]; then
    echo "[INFO] ComfyUI restart disabled: RESTART_COMFY=${RESTART_COMFY}"
    return 0
  fi
  if ! command -v supervisorctl >/dev/null 2>&1; then
    echo "[INFO] supervisorctl not found; restart ComfyUI manually after this script."
    return 0
  fi

  if command -v wget >/dev/null 2>&1 && wget -q -T 5 -O /tmp/toonflow-comfy-queue.json "http://127.0.0.1:${COMFY_PORT}/queue"; then
    if command -v jq >/dev/null 2>&1 && jq -e '(.queue_running | length) > 0 or (.queue_pending | length) > 0' /tmp/toonflow-comfy-queue.json >/dev/null; then
      echo "[WARN] ComfyUI queue is busy; skipping restart to avoid interrupting jobs."
      echo "[INFO] Run: supervisorctl restart comfyui"
      return 0
    fi
  fi

  echo "[INFO] Restarting ComfyUI so custom nodes become available."
  supervisorctl restart comfyui || echo "[WARN] supervisorctl restart failed; restart ComfyUI manually."
}

if [[ "${MODE}" != "nodes" && "${MODE}" != "workflows" && "${MODE}" != "storyboard" ]]; then
  installAria2
fi

if [[ "${MODE}" != "models" && "${MODE}" != "workflows" && "${MODE}" != "storyboard" ]]; then
  installCommonNodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "nodes" || "${MODE}" == "krea2" ]]; then
  installKreaNodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "nodes" || "${MODE}" == "h3" ]]; then
  installH3Nodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "nodes" || "${MODE}" == "flux2" ]]; then
  installFlux2Nodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "nodes" || "${MODE}" == "qwenEdit" ]]; then
  installQwenEditNodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "nodes" || "${MODE}" == "storyboard" ]]; then
  installStoryboardNodes
fi

if [[ "${MODE}" == "all" || "${MODE}" == "models" || "${MODE}" == "krea2" ]]; then
  downloadKreaModels
fi

if [[ "${MODE}" == "all" || "${MODE}" == "models" || "${MODE}" == "h3" ]]; then
  downloadH3Models
fi

if [[ "${MODE}" == "all" || "${MODE}" == "models" || "${MODE}" == "flux2" ]]; then
  downloadFlux2Models
fi

if [[ "${MODE}" == "all" || "${MODE}" == "models" || "${MODE}" == "qwenEdit" ]]; then
  downloadQwenEditModels
fi

if [[ "${MODE}" == "all" || "${MODE}" == "krea2" || "${MODE}" == "workflows" ]]; then
  installWorkflow \
    "${WORKFLOW_DIR}/krea2SfwNsfwUncensoredImageToV10.json" \
    "krea2SfwNsfwUncensoredImageToV10.json"
fi

if [[ "${MODE}" == "all" || "${MODE}" == "h3" || "${MODE}" == "workflows" ]]; then
  installWorkflow \
    "${WORKFLOW_DIR}/h3SeedHunterV36FoxFurEssence.json" \
    "h3SeedHunterV36FoxFurEssence.json"
fi

if [[ "${MODE}" == "all" || "${MODE}" == "qwenEdit" || "${MODE}" == "workflows" ]]; then
  installWorkflow "${WORKFLOW_DIR}/qwenEditLinux.json" "qwenEditLinux.json"
fi

if [[ "${MODE}" == "all" || "${MODE}" == "storyboard" || "${MODE}" == "workflows" ]]; then
  installWorkflow \
    "${WORKFLOW_DIR}/RH_configurable_director_1_to_12_scenes.json" \
    "RH_configurable_director_1_to_12_scenes.json"
fi

if [[ "${MODE}" != "models" && "${MODE}" != "workflows" ]]; then
  restartComfy
fi

echo
echo "=== Toonflow ComfyUI setup finished: ${MODE} ==="
echo "COMFY_ROOT=${COMFY_ROOT}"
echo "Workflow directory=${WORKFLOW_TARGET}"
echo "Next: open the corresponding workflow in ComfyUI and run a small test job."
