export const comfyModelDirectories = [
  { label: "Checkpoints (checkpoints)", value: "/workspace/ComfyUI/models/checkpoints" },
  { label: "Diffusion Models / UNET (diffusion_models)", value: "/workspace/ComfyUI/models/diffusion_models" },
  { label: "UNET (unet)", value: "/workspace/ComfyUI/models/unet" },
  { label: "LoRA (loras)", value: "/workspace/ComfyUI/models/loras" },
  { label: "VAE (vae)", value: "/workspace/ComfyUI/models/vae" },
  { label: "Text Encoders (text_encoders)", value: "/workspace/ComfyUI/models/text_encoders" },
  { label: "CLIP (clip)", value: "/workspace/ComfyUI/models/clip" },
  { label: "CLIP Vision (clip_vision)", value: "/workspace/ComfyUI/models/clip_vision" },
  { label: "ControlNet (controlnet)", value: "/workspace/ComfyUI/models/controlnet" },
  { label: "Upscale Models (upscale_models)", value: "/workspace/ComfyUI/models/upscale_models" },
  { label: "Ultralytics BBox (ultralytics/bbox)", value: "/workspace/ComfyUI/models/ultralytics/bbox" },
];

export function normalizeDownloadUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  if (!url) return "";
  return url.replace(/(https?:\/\/huggingface\.co\/[^\s"'`]+)\/blob\//i, "$1/resolve/");
}

export function extractFilenameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(normalizeDownloadUrl(rawUrl));
    const parts = parsed.pathname.split("/").filter(Boolean);
    return decodeURIComponent(parts[parts.length - 1] || "");
  } catch {
    return "";
  }
}

export function inferModelDirectory(filename: string, url: string): string {
  const lower = `${filename} ${url}`.toLowerCase();
  if (/lora|lycoris/.test(lower)) return "/workspace/ComfyUI/models/loras";
  if (/vae|ae\.safetensors/.test(lower)) return "/workspace/ComfyUI/models/vae";
  if (/upscale|4x|2x|esrgan|nomos|ultrasharp/.test(lower)) return "/workspace/ComfyUI/models/upscale_models";
  if (/bbox|yolo|face_yolov8|adetailer/.test(lower)) return "/workspace/ComfyUI/models/ultralytics/bbox";
  if (/controlnet|union|instantid/.test(lower)) return "/workspace/ComfyUI/models/controlnet";
  if (/clip_vision|siglip/.test(lower)) return "/workspace/ComfyUI/models/clip_vision";
  if (/t5|qwen.*enc|text_encoder|umt5|gemma/.test(lower)) return "/workspace/ComfyUI/models/text_encoders";
  if (/clip/.test(lower)) return "/workspace/ComfyUI/models/clip";
  if (/unet|flux|klein|wan|ltx|z_image|krea/.test(lower)) return "/workspace/ComfyUI/models/diffusion_models";
  return "/workspace/ComfyUI/models/checkpoints";
}

export function buildWgetCommand(targetDir: string, filename: string, rawUrl: string): string {
  const url = normalizeDownloadUrl(rawUrl);
  if (!url) return "";
  const cleanDir = targetDir.trim().replace(/\/+$/, "");
  const cleanFile = filename.trim() || extractFilenameFromUrl(url);
  if (cleanFile) {
    return `wget -c -O '${cleanDir}/${cleanFile}' '${url}'`;
  }
  return `wget -c -P '${cleanDir}' '${url}'`;
}

export function normalizeModelLinksText(raw: string): string {
  if (!raw.trim()) return "";
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    line = line.replace(/(https?:\/\/huggingface\.co\/[^\s"'`]+)\/blob\//gi, "$1/resolve/");
    if (/^wget\s+/i.test(line) && !/\s-c(?:\s|$)/.test(line)) {
      line = line.replace(/^wget\s+/i, "wget -c ");
    }
    const key = line.replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  return lines.join("\n");
}

export function extractDownloadCommandsOnly(raw: string): string {
  return normalizeModelLinksText(raw)
    .split("\n")
    .filter(line => /^(wget|curl|aria2c|hf\s+download)/i.test(line))
    .join("\n");
}

export function buildRunpodScript(raw: string): string {
  const cmds = extractDownloadCommandsOnly(raw).split("\n").filter(Boolean);
  if (cmds.length === 0) return "";
  const dirs = new Set<string>();
  for (const cmd of cmds) {
    const oMatch = cmd.match(/(?:-O|--output-document)\s+["']?([^"'\s]+)["']?/);
    if (oMatch) {
      const idx = oMatch[1].lastIndexOf("/");
      if (idx > 0) dirs.add(oMatch[1].slice(0, idx));
    }
    const pMatch = cmd.match(/(?:-P|--directory-prefix)\s+["']?([^"'\s]+)["']?/);
    if (pMatch) dirs.add(pMatch[1]);
  }
  const mkdirLines = Array.from(dirs).map(dir => `mkdir -p '${dir}'`);
  return [
    "#!/usr/bin/env bash",
    ...mkdirLines,
    "",
    ...cmds,
    'echo "All workflow models downloaded."',
  ].join("\n");
}

function escapeSingleQuote(value: string): string {
  return value.replace(/'/g, "'\\''");
}

export function buildAria2Script(raw: string): string {
  const cmds = extractDownloadCommandsOnly(raw).split("\n").filter(Boolean);
  if (cmds.length === 0) return "";
  const lines = [
    "#!/usr/bin/env bash",
    "(",
    "  set -uo pipefail",
    "",
    "  if ! command -v aria2c >/dev/null 2>&1; then",
    '    echo "[INFO] aria2c not found, installing aria2..."',
    '    SUDO=""',
    '    if [ "${EUID:-$(id -u)}" -ne 0 ] && command -v sudo >/dev/null 2>&1; then SUDO="sudo"; fi',
    "    if command -v apt-get >/dev/null 2>&1; then",
    "      $SUDO apt-get update -qq && $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq aria2 || true",
    "    elif command -v dnf >/dev/null 2>&1; then",
    "      $SUDO dnf install -y aria2 || true",
    "    elif command -v yum >/dev/null 2>&1; then",
    "      $SUDO yum install -y aria2 || true",
    "    elif command -v apk >/dev/null 2>&1; then",
    "      $SUDO apk add --no-cache aria2 || true",
    "    fi",
    "  fi",
    "",
    "  download_with_aria2() {",
    '    local dir="$1"',
    '    local file="$2"',
    '    local url="$3"',
    '    mkdir -p "$dir"',
    '    if [ -n "$file" ] && [ -s "$dir/$file" ] && [ ! -f "$dir/$file.aria2" ]; then',
    '      echo "[SKIP] Already exists: $dir/$file"',
    "      return 0",
    "    fi",
    "    if command -v aria2c >/dev/null 2>&1; then",
    '      if [ -n "$file" ]; then',
    '        aria2c -c -x 16 -s 16 --auto-file-renaming=false -d "$dir" -o "$file" "$url"',
    "      else",
    '        aria2c -c -x 16 -s 16 --auto-file-renaming=false -d "$dir" "$url"',
    "      fi",
    "    else",
    '      echo "[WARN] aria2c unavailable, falling back to wget -c"',
    '      if [ -n "$file" ]; then',
    '        wget -c -O "$dir/$file" "$url"',
    "      else",
    '        wget -c -P "$dir" "$url"',
    "      fi",
    "    fi",
    "  }",
    "",
  ];

  for (const cmd of cmds) {
    if (/^(hf\s+download|huggingface-cli\s+download)/i.test(cmd)) {
      lines.push(`  ${cmd}`);
      continue;
    }
    const urlMatch = cmd.match(/https?:\/\/[^\s"'`]+/i);
    if (!urlMatch) continue;
    const url = urlMatch[0];
    const oMatch = cmd.match(/(?:-O|--output-document)\s+["']?([^"'\s]+)["']?/);
    const pMatch = cmd.match(/(?:-P|--directory-prefix)\s+["']?([^"'\s]+)["']?/);
    let dir = "/workspace/ComfyUI/models/checkpoints";
    let filename = extractFilenameFromUrl(url);
    if (oMatch) {
      const idx = oMatch[1].lastIndexOf("/");
      if (idx > 0) {
        dir = oMatch[1].slice(0, idx);
        filename = oMatch[1].slice(idx + 1);
      }
    } else if (pMatch) {
      dir = pMatch[1];
    }
    lines.push(
      `  download_with_aria2 '${escapeSingleQuote(dir)}' '${escapeSingleQuote(filename)}' '${escapeSingleQuote(url)}'`,
    );
  }

  lines.push('  echo "All downloads finished."', ")");
  return lines.join("\n");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTime(iso?: string): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", { hour12: false });
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolvePromise(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("读取本地文件失败"));
    reader.readAsDataURL(file);
  });
}
