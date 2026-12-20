import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import type { Context } from "@earendil-works/pi-ai";
import { getConfiguredModel, streamAi } from "@/utils/ai";
import { getWorkflowDetail } from "./store";
import { parseModelLinkEntry, normalizeModelLinks } from "./validator";

export const vastConnectInfoScript = `#!/usr/bin/env bash
set -Eeuo pipefail

# Run this inside a Vast.ai instance, then copy the block between
# CODEX_VAST_CONNECT_BEGIN / CODEX_VAST_CONNECT_END to Toonflow.
#
# The embedded value is a public SSH key, not a private key.

CODEX_PUBLIC_KEY="\${CODEX_PUBLIC_KEY:-ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPn8YLQ6AaszXtXMAnYbfHVyD9WvOZPV5E+gPVR5t+rx codex-vast-ai}"
JUPYTER_PORT="\${JUPYTER_PORT:-8080}"

if [[ "\${EUID}" -eq 0 ]]; then
  SUDO=()
else
  SUDO=(sudo)
fi

SSH_DIR=/root/.ssh
AUTHORIZED_KEYS="\${SSH_DIR}/authorized_keys"

"\${SUDO[@]}" install -d -m 700 "\${SSH_DIR}"
"\${SUDO[@]}" touch "\${AUTHORIZED_KEYS}"
"\${SUDO[@]}" chmod 600 "\${AUTHORIZED_KEYS}"

if ! "\${SUDO[@]}" grep -qxF "\${CODEX_PUBLIC_KEY}" "\${AUTHORIZED_KEYS}"; then
  printf '%s\\n' "\${CODEX_PUBLIC_KEY}" | "\${SUDO[@]}" tee -a "\${AUTHORIZED_KEYS}" >/dev/null
fi

SSH_STATUS="UNAVAILABLE"
if [[ -x /usr/sbin/sshd ]]; then
  "\${SUDO[@]}" mkdir -p /run/sshd
  if "\${SUDO[@]}" /usr/sbin/sshd -t; then
    if ss -lntp '( sport = :22 )' 2>/dev/null | grep -q LISTEN; then
      SSH_STATUS="LISTENING"
    else
      "\${SUDO[@]}" /usr/sbin/sshd || true
      sleep 1
      if ss -lntp '( sport = :22 )' 2>/dev/null | grep -q LISTEN; then
        SSH_STATUS="STARTED"
      else
        SSH_STATUS="FAILED_TO_START"
      fi
    fi
  else
    SSH_STATUS="CONFIG_INVALID"
  fi
fi

PUBLIC_IP="\${PUBLIC_IPADDR:-}"
if [[ -z "\${PUBLIC_IP}" ]] && command -v curl >/dev/null 2>&1; then
  PUBLIC_IP="$(curl -fsS --connect-timeout 5 --max-time 10 https://api.ipify.org 2>/dev/null || true)"
fi

SSH_PORT="\${VAST_TCP_PORT_22:-}"
CAPABILITIES=""
if [[ -z "\${SSH_PORT}" ]] && command -v vast-capabilities >/dev/null 2>&1; then
  CAPABILITIES="$(vast-capabilities 2>/dev/null || true)"
fi
if [[ -z "\${SSH_PORT}" && -n "\${CAPABILITIES}" ]] && command -v jq >/dev/null 2>&1; then
  SSH_PORT="$(
    jq -r '
      [
        .instance.open_ports[]?
        | select((.container_port | tonumber?) == 22)
        | .public_port
      ][0] // empty
    ' <<<"\${CAPABILITIES}" 2>/dev/null || true
  )"
fi

JUPYTER_LOCAL_URL=""
JUPYTER_TOKEN=""
if command -v jupyter >/dev/null 2>&1; then
  JUPYTER_LOCAL_URL="$(jupyter server list 2>/dev/null | awk '/token=/{print $1; exit}')"
  if [[ "\${JUPYTER_LOCAL_URL}" == *token=* ]]; then
    JUPYTER_TOKEN="\${JUPYTER_LOCAL_URL#*token=}"
    JUPYTER_TOKEN="\${JUPYTER_TOKEN%%&*}"
  fi
fi

TUNNELS_JSON=""
JUPYTER_TUNNEL=""
if command -v curl >/dev/null 2>&1; then
  TUNNELS_JSON="$(curl -fsS --connect-timeout 3 --max-time 8 http://localhost:11111/get-all-quick-tunnels 2>/dev/null || true)"
fi
if [[ -n "\${TUNNELS_JSON}" ]] && command -v jq >/dev/null 2>&1; then
  JUPYTER_TUNNEL="$(
    jq -r --arg port ":\${JUPYTER_PORT}" '
      [
        .[]?
        | select((.targetUrl // "") | contains($port))
        | .tunnelUrl
      ][0] // empty
    ' <<<"\${TUNNELS_JSON}" 2>/dev/null || true
  )"
elif [[ -n "\${TUNNELS_JSON}" ]] && command -v python3 >/dev/null 2>&1; then
  JUPYTER_TUNNEL="$(
    JUPYTER_PORT="\${JUPYTER_PORT}" python3 -c '
import json, os, sys
try:
    items = json.load(sys.stdin)
    port = ":" + os.environ["JUPYTER_PORT"]
    print(next((x.get("tunnelUrl", "") for x in items if port in x.get("targetUrl", "")), ""))
except Exception:
    print("")
' <<<"\${TUNNELS_JSON}" 2>/dev/null || true
  )"
fi

INSTANCE_ID="\${CONTAINER_ID:-\${VAST_CONTAINERLABEL:-unknown}}"
HOST_NAME="$(hostname 2>/dev/null || true)"
GPU_INFO="$(nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>/dev/null | head -n 1 || true)"

echo
echo "CODEX_VAST_CONNECT_BEGIN"
echo "INSTANCE_ID=\${INSTANCE_ID}"
echo "HOSTNAME=\${HOST_NAME}"
echo "SSH_INTERNAL_STATUS=\${SSH_STATUS}"

if [[ -n "\${PUBLIC_IP}" && -n "\${SSH_PORT}" ]]; then
  echo "SSH_DIRECT=ssh -p \${SSH_PORT} root@\${PUBLIC_IP}"
else
  echo "SSH_DIRECT=UNAVAILABLE (copy the Direct SSH command from Vast.ai)"
fi

if [[ -n "\${JUPYTER_TUNNEL}" && -n "\${JUPYTER_TOKEN}" ]]; then
  echo "JUPYTER_API=\${JUPYTER_TUNNEL%/}/?token=\${JUPYTER_TOKEN}"
elif [[ -n "\${JUPYTER_LOCAL_URL}" ]]; then
  echo "JUPYTER_LOCAL=\${JUPYTER_LOCAL_URL}"
  echo "JUPYTER_API=UNAVAILABLE (create/refresh a tunnel targeting https://localhost:\${JUPYTER_PORT})"
else
  echo "JUPYTER_API=UNAVAILABLE (no token-enabled Jupyter server detected)"
fi

echo "GPU=\${GPU_INFO:-unknown}"
echo "CODEX_VAST_CONNECT_END"
echo
echo "Security: this block may contain a temporary Jupyter access token."
echo "Share it only for the current support session, then restart Jupyter to rotate the token."
`;

export interface ParsedVastConnectInfo {
  instanceId: string;
  hostname: string;
  sshStatus: string;
  sshDirect: string;
  sshUser: string;
  sshHost: string;
  sshPort: number;
  jupyterApi: string;
  jupyterBaseUrl: string;
  jupyterToken: string;
  comfyUrl: string;
  gpu: string;
  availableMethods: Array<"ssh" | "jupyter">;
  warnings: string[];
}

export interface RemoteDeployJob {
  jobId: string;
  workflowId: string;
  workflowName: string;
  method: "ssh" | "jupyter";
  status: "pending" | "running" | "completed" | "failed";
  exitCode: number | null;
  log: string;
  createdAt: string;
  completedAt: string;
}

const deployJobs = new Map<string, RemoteDeployJob>();

export function parseVastConnectInfo(raw: string): ParsedVastConnectInfo {
  const warnings: string[] = [];
  const blockMatch = raw.match(/CODEX_VAST_CONNECT_BEGIN([\s\S]*?)CODEX_VAST_CONNECT_END/);
  const source = blockMatch ? blockMatch[1] : raw;
  const fields: Record<string, string> = {};

  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim().toUpperCase();
    const value = trimmed.slice(eq + 1).trim();
    if (key) fields[key] = value;
  }

  const sshDirect = fields.SSH_DIRECT && !fields.SSH_DIRECT.startsWith("UNAVAILABLE") ? fields.SSH_DIRECT : "";
  let sshUser = "root";
  let sshHost = "";
  let sshPort = 22;

  if (sshDirect) {
    const portMatch = sshDirect.match(/-p\s+(\d+)/);
    if (portMatch) sshPort = Number(portMatch[1]);
    const targetMatch = sshDirect.match(/([a-zA-Z0-9._-]+)@([a-zA-Z0-9._:-]+)/);
    if (targetMatch) {
      sshUser = targetMatch[1];
      sshHost = targetMatch[2];
    }
  }

  const jupyterApi = fields.JUPYTER_API && !fields.JUPYTER_API.startsWith("UNAVAILABLE") ? fields.JUPYTER_API : "";
  let jupyterBaseUrl = "";
  let jupyterToken = "";
  if (jupyterApi) {
    try {
      const parsed = new URL(jupyterApi);
      jupyterToken = parsed.searchParams.get("token") ?? "";
      jupyterBaseUrl = `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
    } catch {
      warnings.push("JUPYTER_API 地址格式无法解析");
    }
  }

  const comfyUrl = fields.COMFYUI_API && !fields.COMFYUI_API.startsWith("UNAVAILABLE") ? fields.COMFYUI_API : "";
  const availableMethods: Array<"ssh" | "jupyter"> = [];
  if (sshHost && sshPort) availableMethods.push("ssh");
  if (jupyterBaseUrl && jupyterToken) availableMethods.push("jupyter");

  if (availableMethods.length === 0) {
    warnings.push("未解析到可用的 SSH_DIRECT 或 JUPYTER_API 连接通道，请检查粘贴的连接块内容。");
  }

  return {
    instanceId: fields.INSTANCE_ID ?? "",
    hostname: fields.HOSTNAME ?? "",
    sshStatus: fields.SSH_INTERNAL_STATUS ?? "",
    sshDirect,
    sshUser,
    sshHost,
    sshPort,
    jupyterApi,
    jupyterBaseUrl,
    jupyterToken,
    comfyUrl,
    gpu: fields.GPU ?? "",
    availableMethods,
    warnings,
  };
}

function escapeSingleQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

function remapComfyPath(rawPath: string, comfyRoot: string): string {
  if (!rawPath) return `${comfyRoot}/models/checkpoints`;
  return rawPath
    .replace(/\/workspace\/runpod-slim\/ComfyUI/g, comfyRoot)
    .replace(/\/workspace\/ComfyUI/g, comfyRoot);
}

export function buildDefaultDeployScript(params: {
  workflowName: string;
  workflowJson: string;
  modelLinks: string;
  purpose: string;
  comfyRoot: string;
  includeWorkflowUpload: boolean;
  includeCustomNodes: boolean;
  restartComfy: boolean;
}): string {
  const comfyRoot = (params.comfyRoot || "/workspace/ComfyUI").trim().replace(/\/+$/, "");
  const safeName = params.workflowName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "workflow";
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    `COMFY_ROOT='${escapeSingleQuotes(comfyRoot)}'`,
    'echo "=== [1/4] Checking ComfyUI directory & aria2c: ${COMFY_ROOT} ==="',
    'mkdir -p "${COMFY_ROOT}/models" "${COMFY_ROOT}/user/default/workflows"',
    "",
    "if ! command -v aria2c >/dev/null 2>&1; then",
    '  echo "aria2c not found, attempting to install aria2..."',
    "  if command -v apt-get >/dev/null 2>&1; then",
    "    (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq aria2) || true",
    "  fi",
    "fi",
    "",
    "download_file() {",
    '  local dir="$1"',
    '  local file="$2"',
    '  local url="$3"',
    '  mkdir -p "${dir}"',
    '  if [[ -n "${file}" && -s "${dir}/${file}" && ! -f "${dir}/${file}.aria2" ]]; then',
    '    echo "[SKIP] Already exists: ${dir}/${file}"',
    "    return 0",
    "  fi",
    "  if command -v aria2c >/dev/null 2>&1; then",
    '    if [[ -n "${file}" ]]; then',
    '      aria2c -c -x 16 -s 16 --auto-file-renaming=false --summary-interval=15 -d "${dir}" -o "${file}" "${url}"',
    "    else",
    '      aria2c -c -x 16 -s 16 --auto-file-renaming=false --summary-interval=15 -d "${dir}" "${url}"',
    "    fi",
    "  else",
    '    echo "[WARN] aria2c unavailable, falling back to wget -c"',
    '    if [[ -n "${file}" ]]; then',
    '      wget -c -O "${dir}/${file}" "${url}"',
    "    else",
    '      wget -c -P "${dir}" "${url}"',
    "    fi",
    "  fi",
    "}",
    "",
  ];

  const cleanLinks = normalizeModelLinks(params.modelLinks)
    .split("\n")
    .filter(line => line.trim() && !line.trim().startsWith("#"));

  if (cleanLinks.length > 0) {
    lines.push('echo "=== [2/4] Downloading required workflow models via aria2c ==="');
    for (const cmd of cleanLinks) {
      if (/^(hf\s+download|huggingface-cli\s+download)/i.test(cmd)) {
        lines.push(remapComfyPath(cmd, comfyRoot));
        continue;
      }
      const parsed = parseModelLinkEntry(cmd);
      if (parsed && parsed.url) {
        const targetDir = remapComfyPath(parsed.targetDir, comfyRoot);
        lines.push(
          `download_file '${escapeSingleQuotes(targetDir)}' '${escapeSingleQuotes(parsed.filename)}' '${escapeSingleQuotes(parsed.url)}'`,
        );
      } else if (/^mkdir\s+-p/i.test(cmd)) {
        lines.push(remapComfyPath(cmd, comfyRoot));
      }
    }
    lines.push("");
  } else {
    lines.push('echo "=== [2/4] No modelLinks configured, skipping model download ==="', "");
  }

  if (params.includeCustomNodes && params.purpose.trim()) {
    const nodeCmds = params.purpose
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => /^(cd |git clone|\/venv|python|pip |supervisorctl)/.test(line));
    if (nodeCmds.length > 0) {
      lines.push('echo "=== [3/4] Installing custom nodes from purpose notes ==="');
      for (const cmd of nodeCmds) {
        lines.push(remapComfyPath(cmd, comfyRoot));
      }
      lines.push("");
    }
  }

  if (params.includeWorkflowUpload && params.workflowJson.trim()) {
    const b64 = Buffer.from(params.workflowJson, "utf8").toString("base64");
    lines.push('echo "=== [4/4] Deploying workflow JSON into ComfyUI ==="');
    lines.push(`printf '%s' '${b64}' | base64 -d > "\${COMFY_ROOT}/user/default/workflows/${escapeSingleQuotes(safeName)}.json"`);
    lines.push(`echo "Workflow saved to \${COMFY_ROOT}/user/default/workflows/${escapeSingleQuotes(safeName)}.json"`);
    lines.push("");
  }

  if (params.restartComfy) {
    lines.push('if command -v supervisorctl >/dev/null 2>&1; then supervisorctl restart comfyui || true; fi');
  }

  lines.push('echo "=== Deployment finished ==="');
  return lines.join("\n");
}

export async function planDeploymentWithAi(params: {
  workflowId: string;
  providerId: string;
  modelId: string;
  userInstruction?: string;
  connectInfo?: string;
  comfyRoot?: string;
}): Promise<{ summary: string; script: string; warnings: string[] }> {
  const detail = await getWorkflowDetail(params.workflowId);
  const parsed = params.connectInfo ? parseVastConnectInfo(params.connectInfo) : null;
  const comfyRoot = (params.comfyRoot || "/workspace/ComfyUI").trim() || "/workspace/ComfyUI";

  const configured = await getConfiguredModel(params.providerId, params.modelId);
  const systemPrompt = [
    "你是资深 ComfyUI & Vast.ai 运维部署专家。",
    "你需要根据工作流信息、模型下载记录、备选模型记录（仅参考，除非用户明确指定否则不要下载备选模型）、自定义节点说明以及远端 GPU 环境，输出一份清晰、安全、幂等的 Bash 部署脚本。",
    "规则：",
    "1. 只输出 JSON，不要包含额外解释，JSON 结构严格为：{\"summary\": \"中文部署计划说明\", \"warnings\": [\"注意事项\"], \"script\": \"完整可执行 bash 脚本\"}。",
    "2. 脚本开头使用 #!/usr/bin/env bash 和 set -euo pipefail，下载前自动 mkdir -p，优先使用 aria2c -c -x 16 -s 16 --auto-file-renaming=false 高速断点续传（若无 aria2c 自动尝试 apt-get install -y aria2 或回退 wget -c），已存在非空文件且无 .aria2 时直接跳过。",
    "3. 不要把敏感 Token 硬编码进日志，所有 ComfyUI 路径优先使用指定的 COMFY_ROOT。",
    "4. 不要下载「备选/记录型模型 (modelNotes)」，除非用户的额外指令明确点名要下载其中某一个。",
  ].join("\n");

  const modelNodesSummary = detail.validation.modelNodes
    .slice(0, 20)
    .map(node => `- #${node.nodeId} ${node.classType}: ${node.models.join(", ") || "(未显式写出文件名)"}`)
    .join("\n");

  const userPrompt = [
    `工作流名称：${detail.name}`,
    `分类：${detail.category}`,
    `目标 ComfyUI 根目录：${comfyRoot}`,
    `远端实例信息：${parsed ? `GPU=${parsed.gpu || "未知"}, Host=${parsed.hostname || "未知"}, SSH=${parsed.sshStatus || "未知"}` : "未提供"}`,
    "",
    "【正式模型下载记录（modelLinks）】",
    detail.modelLinks.trim() || "（空）",
    "",
    "【备选模型 / 版本记录（modelNotes，仅作记录，默认不下载）】",
    detail.modelNotes?.trim() || "（空）",
    "",
    "【用途备注 / 自定义节点安装说明（purpose）】",
    detail.purpose.trim() || "（空）",
    "",
    "【工作流中识别到的模型节点】",
    modelNodesSummary || "（无）",
    "",
    "【用户额外部署指令】",
    params.userInstruction?.trim() || "请生成标准部署脚本：下载正式模型、安装必要自定义节点（如有）。",
  ].join("\n");

  const context: Context = {
    systemPrompt,
    messages: [{ role: "user", content: userPrompt, timestamp: Date.now() }],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const stream = streamAi(configured, context, controller.signal);
    const message = await stream.result();
    const rawText = message.content
      .filter((item): item is { type: "text"; text: string } => item.type === "text")
      .map(item => item.text)
      .join("\n")
      .trim();

    if (!rawText) throw new Error("外部 AI 模型未返回有效内容");

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const obj = JSON.parse(jsonMatch[0]) as { summary?: string; script?: string; warnings?: unknown[] };
        if (typeof obj.script === "string" && obj.script.trim()) {
          return {
            summary: typeof obj.summary === "string" ? obj.summary : "AI 已生成部署脚本",
            script: obj.script.trim(),
            warnings: Array.isArray(obj.warnings) ? obj.warnings.map(String) : [],
          };
        }
      } catch {
        // 降级为提取代码块
      }
    }

    const codeMatch = rawText.match(/```(?:bash|sh)?\s*([\s\S]*?)```/i);
    return {
      summary: "AI 已生成部署脚本（从回复中提取）",
      script: codeMatch ? codeMatch[1].trim() : rawText,
      warnings: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function startRemoteDeploy(params: {
  workflowId: string;
  connectInfo: string;
  script: string;
  method?: "auto" | "ssh" | "jupyter";
  sshKeyPath?: string;
  comfyRoot?: string;
  uploadWorkflowJson?: boolean;
}): Promise<RemoteDeployJob> {
  const detail = await getWorkflowDetail(params.workflowId);
  const parsed = parseVastConnectInfo(params.connectInfo);
  if (parsed.availableMethods.length === 0) {
    throw Object.assign(new Error("未从连接信息块中解析到可用的 SSH 或 Jupyter 连接地址"), { status: 400 });
  }

  let chosenMethod: "ssh" | "jupyter";
  if (params.method === "ssh" && parsed.availableMethods.includes("ssh")) chosenMethod = "ssh";
  else if (params.method === "jupyter" && parsed.availableMethods.includes("jupyter")) chosenMethod = "jupyter";
  else chosenMethod = parsed.availableMethods.includes("jupyter") ? "jupyter" : "ssh";

  const jobId = randomUUID().replace(/-/g, "").slice(0, 16);
  const job: RemoteDeployJob = {
    jobId,
    workflowId: detail.id,
    workflowName: detail.name,
    method: chosenMethod,
    status: "pending",
    exitCode: null,
    log: `[${new Date().toLocaleTimeString()}] 已创建远端部署任务 (${chosenMethod.toUpperCase()})...\n`,
    createdAt: new Date().toISOString(),
    completedAt: "",
  };
  deployJobs.set(jobId, job);

  let finalScript = params.script.trim();
  if (params.uploadWorkflowJson && detail.workflowJson.trim() && !finalScript.includes("user/default/workflows")) {
    const comfyRoot = (params.comfyRoot || "/workspace/ComfyUI").trim().replace(/\/+$/, "");
    const safeName = detail.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "workflow";
    const b64 = Buffer.from(detail.workflowJson, "utf8").toString("base64");
    finalScript += `\nmkdir -p '${comfyRoot}/user/default/workflows'\nprintf '%s' '${b64}' | base64 -d > '${comfyRoot}/user/default/workflows/${safeName}.json'\necho "Workflow JSON deployed: ${comfyRoot}/user/default/workflows/${safeName}.json"\n`;
  }

  if (chosenMethod === "ssh") {
    void runViaSsh(job, parsed, finalScript, params.sshKeyPath);
  } else {
    void runViaJupyter(job, parsed, finalScript);
  }

  return job;
}

export function getRemoteDeployJob(jobId: string): RemoteDeployJob {
  const found = deployJobs.get(jobId);
  if (!found) throw Object.assign(new Error("未找到对应的远端部署任务"), { status: 404 });
  return found;
}

function appendJobLog(job: RemoteDeployJob, chunk: string) {
  job.log += chunk;
  if (job.log.length > 200_000) {
    job.log = `...(日志过长已截断前半部分)...\n${job.log.slice(-180_000)}`;
  }
}

async function runViaSsh(job: RemoteDeployJob, parsed: ParsedVastConnectInfo, script: string, sshKeyPath?: string): Promise<void> {
  job.status = "running";
  appendJobLog(job, `连接目标：ssh -p ${parsed.sshPort} ${parsed.sshUser}@${parsed.sshHost}\n`);

  const args = [
    "-o", "StrictHostKeyChecking=no",
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=15",
    "-p", String(parsed.sshPort),
  ];
  if (sshKeyPath?.trim()) {
    args.push("-i", sshKeyPath.trim());
  }
  args.push(`${parsed.sshUser}@${parsed.sshHost}`, "bash -s");

  await new Promise<void>(resolvePromise => {
    const child = spawn("ssh", args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    child.stdout.on("data", data => appendJobLog(job, data.toString("utf8")));
    child.stderr.on("data", data => appendJobLog(job, data.toString("utf8")));
    child.on("error", err => {
      appendJobLog(job, `\nSSH 启动失败：${err.message}\n`);
      job.status = "failed";
      job.exitCode = -1;
      job.completedAt = new Date().toISOString();
      resolvePromise();
    });
    child.on("close", code => {
      job.exitCode = code ?? -1;
      job.status = code === 0 ? "completed" : "failed";
      job.completedAt = new Date().toISOString();
      appendJobLog(job, `\n=== SSH 执行结束，退出码：${job.exitCode} ===\n`);
      resolvePromise();
    });
    child.stdin.write(`${script}\n`);
    child.stdin.end();
  });
}

async function runViaJupyter(job: RemoteDeployJob, parsed: ParsedVastConnectInfo, script: string): Promise<void> {
  job.status = "running";
  const headers = {
    Authorization: `token ${parsed.jupyterToken}`,
    "Content-Type": "application/json",
  };
  const remoteScriptName = `.toonflow_deploy_${job.jobId}.sh`;
  const remoteLogName = `.toonflow_deploy_${job.jobId}.log`;
  const remoteDoneName = `.toonflow_deploy_${job.jobId}.exit`;

  try {
    appendJobLog(job, `连接 Jupyter API：${parsed.jupyterBaseUrl}\n`);
    // 1. 通过 Contents API 上传部署脚本
    const uploadRes = await fetch(`${parsed.jupyterBaseUrl}/api/contents/${encodeURIComponent(remoteScriptName)}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        type: "file",
        format: "text",
        content: script,
      }),
    });
    if (!uploadRes.ok) {
      throw new Error(`通过 Jupyter 上传部署脚本失败 (HTTP ${uploadRes.status}): ${await uploadRes.text()}`);
    }
    appendJobLog(job, `已上传部署脚本至远端 ${remoteScriptName}\n`);

    // 2. 创建临时 Terminal 并通过 WebSocket 下发后台执行命令
    const termRes = await fetch(`${parsed.jupyterBaseUrl}/api/terminals`, { method: "POST", headers });
    if (!termRes.ok) {
      throw new Error(`创建 Jupyter 终端失败 (HTTP ${termRes.status}): ${await termRes.text()}`);
    }
    const term = (await termRes.json()) as { name: string };
    const wsUrl = `${parsed.jupyterBaseUrl.replace(/^http/i, "ws")}/terminals/websocket/${encodeURIComponent(term.name)}?token=${encodeURIComponent(parsed.jupyterToken)}`;

    await new Promise<void>((resolveWs, rejectWs) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        rejectWs(new Error("连接 Jupyter Terminal WebSocket 超时"));
      }, 15000);
      ws.addEventListener("open", () => {
        const runnerCmd = `(bash "${remoteScriptName}" > "${remoteLogName}" 2>&1; echo $? > "${remoteDoneName}") &\n`;
        ws.send(JSON.stringify(["stdin", runnerCmd]));
        setTimeout(() => {
          clearTimeout(timer);
          ws.close();
          resolveWs();
        }, 1200);
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        rejectWs(new Error("Jupyter Terminal WebSocket 连接失败"));
      });
    });

    appendJobLog(job, "已通过 Jupyter Terminal 启动远端部署，正在轮询执行日志...\n");

    // 3. 轮询日志文件和退出码（最长 20 分钟）
    const deadline = Date.now() + 20 * 60 * 1000;
    let lastLogLen = 0;
    while (Date.now() < deadline) {
      const logRes = await fetch(`${parsed.jupyterBaseUrl}/api/contents/${encodeURIComponent(remoteLogName)}?format=text&type=file`, { headers }).catch(() => null);
      if (logRes?.ok) {
        const logData = (await logRes.json()) as { content?: string };
        const text = typeof logData.content === "string" ? logData.content : "";
        if (text.length > lastLogLen) {
          appendJobLog(job, text.slice(lastLogLen));
          lastLogLen = text.length;
        }
      }

      const doneRes = await fetch(`${parsed.jupyterBaseUrl}/api/contents/${encodeURIComponent(remoteDoneName)}?format=text&type=file`, { headers }).catch(() => null);
      if (doneRes?.ok) {
        const doneData = (await doneRes.json()) as { content?: string };
        const code = Number(String(doneData.content ?? "").trim());
        job.exitCode = Number.isFinite(code) ? code : 1;
        job.status = job.exitCode === 0 ? "completed" : "failed";
        job.completedAt = new Date().toISOString();
        appendJobLog(job, `\n=== Jupyter 远端执行结束，退出码：${job.exitCode} ===\n`);
        // 清理临时终端
        await fetch(`${parsed.jupyterBaseUrl}/api/terminals/${encodeURIComponent(term.name)}`, { method: "DELETE", headers }).catch(() => null);
        return;
      }

      await new Promise(timer => setTimeout(timer, 2500));
    }

    job.status = "failed";
    job.exitCode = -1;
    job.completedAt = new Date().toISOString();
    appendJobLog(job, "\n远端部署轮询超时（20 分钟）\n");
  } catch (error) {
    job.status = "failed";
    job.exitCode = -1;
    job.completedAt = new Date().toISOString();
    appendJobLog(job, `\nJupyter 远端部署失败：${error instanceof Error ? error.message : String(error)}\n`);
  }
}
