import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { mkdir, writeAtomic } from "@toonflow/file";
import type {
  ComfyWorkflowCaptureResult,
  ComfyWorkflowDiagnoseResult,
  ComfyWorkflowPromptBinding,
  ComfyWorkflowRetryPlanItem,
  ComfyWorkflowRun,
} from "./types";
import {
  getOutputsDirectory,
  getRunById,
  getWorkflowDetail,
  getWorkflowRevisions,
  upsertRun,
} from "./store";
import { buildComfyErrorDiagnostics, resolveExecutableApiPrompt } from "./validator";

const negativeHintPattern = /negative|neg|bad|ugly|unwanted|反向|负向/i;

function normalizeBaseUrl(raw?: string): string {
  const cleaned = (raw ?? "http://127.0.0.1:8188").trim().replace(/\/+$/, "");
  return cleaned || "http://127.0.0.1:8188";
}

function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => variables[key] ?? "");
}

function applyPromptBindingsAndInputs(
  rawGraph: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }>,
  options: {
    prompt: string;
    negativePrompt: string;
    uploadedImageName?: string;
    bindings: ComfyWorkflowPromptBinding[];
  },
): Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: Record<string, unknown> }> {
  const graph = structuredClone(rawGraph);
  const boundKeys = new Set<string>();

  for (const binding of options.bindings) {
    if (!binding.enabled) continue;
    const node = graph[binding.nodeId];
    if (!node) continue;
    node.inputs[binding.inputKey] = renderTemplate(binding.content, binding.variableValues ?? {});
    boundKeys.add(`${binding.nodeId}:${binding.inputKey}`);
  }

  const seed = Math.floor(Math.random() * 2_147_483_647);
  let promptPlaceholderReplaced = false;

  for (const [nodeId, node] of Object.entries(graph)) {
    for (const [key, value] of Object.entries(node.inputs)) {
      if (boundKeys.has(`${nodeId}:${key}`)) continue;
      if (typeof value === "string") {
        let next = value;
        if (/\{\{\s*prompt\s*\}\}|\$\{prompt\}/i.test(next)) {
          next = next.replace(/\{\{\s*prompt\s*\}\}|\$\{prompt\}/gi, options.prompt);
          promptPlaceholderReplaced = true;
        }
        if (/\{\{\s*negative_prompt\s*\}\}|\$\{negative_prompt\}/i.test(next)) {
          next = next.replace(/\{\{\s*negative_prompt\s*\}\}|\$\{negative_prompt\}/gi, options.negativePrompt);
        }
        if (options.uploadedImageName && /\{\{\s*reference_image\s*\}\}|\$\{reference_image\}/i.test(next)) {
          next = next.replace(/\{\{\s*reference_image\s*\}\}|\$\{reference_image\}/gi, options.uploadedImageName);
        }
        if (/\{\{\s*seed\s*\}\}|\$\{seed\}/i.test(next)) {
          next = next.replace(/\{\{\s*seed\s*\}\}|\$\{seed\}/gi, String(seed));
        }
        node.inputs[key] = next;
      }
    }
  }

  // 若未使用占位符，自动注入首个正向/负向 CLIPTextEncode 节点与 LoadImage 节点
  if (!promptPlaceholderReplaced && options.prompt.trim()) {
    let injectedPositive = false;
    let injectedNegative = false;
    for (const [nodeId, node] of Object.entries(graph)) {
      const lower = node.class_type.toLowerCase();
      if (!lower.includes("cliptextencode")) continue;
      if (boundKeys.has(`${nodeId}:text`)) continue;
      const title = typeof node._meta?.title === "string" ? node._meta.title : "";
      const isNeg = negativeHintPattern.test(title);
      if (isNeg && !injectedNegative && options.negativePrompt.trim()) {
        node.inputs.text = options.negativePrompt;
        injectedNegative = true;
      } else if (!isNeg && !injectedPositive) {
        node.inputs.text = options.prompt;
        injectedPositive = true;
      }
    }
  }

  if (options.uploadedImageName) {
    for (const node of Object.values(graph)) {
      if (node.class_type.toLowerCase().includes("loadimage")) {
        node.inputs.image = options.uploadedImageName;
        break;
      }
    }
  }

  return graph;
}

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10000): Promise<{ ok: boolean; status: number; text: string; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { ok: response.ok, status: response.status, text, json };
  } finally {
    clearTimeout(timer);
  }
}

export async function diagnoseComfyInstance(rawBaseUrl?: string): Promise<ComfyWorkflowDiagnoseResult> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const startedAt = Date.now();
  try {
    const [statsRes, queueRes, objectInfoRes] = await Promise.all([
      fetchJsonWithTimeout(`${baseUrl}/system_stats`, {}, 8000),
      fetchJsonWithTimeout(`${baseUrl}/queue`, {}, 8000),
      fetchJsonWithTimeout(`${baseUrl}/object_info`, {}, 10000).catch(() => ({ ok: false, status: 0, text: "", json: null })),
    ]);

    if (!statsRes.ok) {
      return {
        baseUrl,
        online: false,
        latencyMs: Date.now() - startedAt,
        error: `HTTP ${statsRes.status}: ${statsRes.text.slice(0, 200)}`,
        queueRunning: 0,
        queuePending: 0,
        nodeTypeCount: 0,
        system: null,
      };
    }

    const statsObj = (statsRes.json && typeof statsRes.json === "object" ? statsRes.json : {}) as Record<string, unknown>;
    const sysObj = (statsObj.system && typeof statsObj.system === "object" ? statsObj.system : {}) as Record<string, unknown>;
    const rawDevices = Array.isArray(statsObj.devices) ? statsObj.devices : [];
    const devices = rawDevices.map(item => {
      const dev = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        name: String(dev.name ?? "GPU"),
        type: String(dev.type ?? "cuda"),
        vramTotalMb: Math.round(Number(dev.vram_total ?? 0) / (1024 * 1024)),
        vramFreeMb: Math.round(Number(dev.vram_free ?? 0) / (1024 * 1024)),
      };
    });

    const queueObj = (queueRes.json && typeof queueRes.json === "object" ? queueRes.json : {}) as Record<string, unknown>;
    const queueRunning = Array.isArray(queueObj.queue_running) ? queueObj.queue_running.length : 0;
    const queuePending = Array.isArray(queueObj.queue_pending) ? queueObj.queue_pending.length : 0;
    const nodeTypeCount = objectInfoRes.ok && objectInfoRes.json && typeof objectInfoRes.json === "object"
      ? Object.keys(objectInfoRes.json as Record<string, unknown>).length
      : 0;

    return {
      baseUrl,
      online: true,
      latencyMs: Date.now() - startedAt,
      error: "",
      queueRunning,
      queuePending,
      nodeTypeCount,
      system: {
        os: typeof sysObj.os === "string" ? sysObj.os : undefined,
        pythonVersion: typeof sysObj.python_version === "string" ? sysObj.python_version : undefined,
        comfyuiVersion: typeof sysObj.comfyui_version === "string" ? sysObj.comfyui_version : undefined,
        devices,
      },
    };
  } catch (error) {
    return {
      baseUrl,
      online: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
      queueRunning: 0,
      queuePending: 0,
      nodeTypeCount: 0,
      system: null,
    };
  }
}

export async function captureApiPromptFromComfy(rawBaseUrl?: string): Promise<ComfyWorkflowCaptureResult> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  let capturedPrompt: Record<string, unknown> | null = null;
  let promptId = "";
  let source: "queue" | "history" = "history";

  const queueRes = await fetchJsonWithTimeout(`${baseUrl}/queue`, {}, 8000);
  if (queueRes.ok && queueRes.json && typeof queueRes.json === "object") {
    const q = queueRes.json as Record<string, unknown>;
    const running = Array.isArray(q.queue_running) ? q.queue_running : [];
    const pending = Array.isArray(q.queue_pending) ? q.queue_pending : [];
    const first = running[0] ?? pending[0];
    if (Array.isArray(first) && first.length >= 3 && first[2] && typeof first[2] === "object") {
      promptId = String(first[1] ?? "");
      capturedPrompt = first[2] as Record<string, unknown>;
      source = "queue";
    }
  }

  if (!capturedPrompt) {
    const historyRes = await fetchJsonWithTimeout(`${baseUrl}/history?max_items=5`, {}, 10000);
    if (!historyRes.ok || !historyRes.json || typeof historyRes.json !== "object") {
      throw Object.assign(new Error(`无法从 ComfyUI (${baseUrl}) 获取运行历史`), { status: 502 });
    }
    const entries = Object.entries(historyRes.json as Record<string, unknown>);
    for (const [id, item] of entries.reverse()) {
      if (!item || typeof item !== "object") continue;
      const promptTuple = (item as Record<string, unknown>).prompt;
      if (Array.isArray(promptTuple) && promptTuple.length >= 3 && promptTuple[2] && typeof promptTuple[2] === "object") {
        promptId = id;
        capturedPrompt = promptTuple[2] as Record<string, unknown>;
        source = "history";
        break;
      }
    }
  }

  if (!capturedPrompt) {
    throw Object.assign(new Error("ComfyUI 队列与历史中暂无可捕获的运行记录，请先在 ComfyUI 中执行一次工作流"), { status: 404 });
  }

  const missingNodeTypes: string[] = [];
  try {
    const infoRes = await fetchJsonWithTimeout(`${baseUrl}/object_info`, {}, 10000);
    if (infoRes.ok && infoRes.json && typeof infoRes.json === "object") {
      const available = new Set(Object.keys(infoRes.json as Record<string, unknown>));
      for (const node of Object.values(capturedPrompt)) {
        if (node && typeof node === "object" && typeof (node as Record<string, unknown>).class_type === "string") {
          const classType = (node as Record<string, unknown>).class_type as string;
          if (!available.has(classType) && !missingNodeTypes.includes(classType)) {
            missingNodeTypes.push(classType);
          }
        }
      }
    }
  } catch {
    // 忽略 object_info 探测失败
  }

  return {
    apiPromptJson: JSON.stringify(capturedPrompt, null, 2),
    nodeCount: Object.keys(capturedPrompt).length,
    promptId,
    missingNodeTypes,
    source,
  };
}

async function uploadReferenceImageToComfy(baseUrl: string, filename: string, contentBase64: string): Promise<string> {
  const bytes = Buffer.from(contentBase64, "base64");
  const form = new FormData();
  form.append("image", new Blob([bytes]), filename || "reference.png");
  form.append("overwrite", "true");
  const response = await fetch(`${baseUrl}/upload/image`, { method: "POST", body: form });
  if (!response.ok) {
    throw new Error(`上传参考图到 ComfyUI 失败 (HTTP ${response.status})`);
  }
  const data = (await response.json()) as { name?: string };
  if (!data.name) throw new Error("ComfyUI 上传参考图未返回文件名");
  return data.name;
}

export async function startTestRun(params: {
  workflowId: string;
  prompt?: string;
  negativePrompt?: string;
  baseUrl?: string;
  referenceImageName?: string;
  referenceImageBase64?: string;
  revisionVersion?: number;
  runType?: "test" | "campaign" | "tool";
  sourceLabel?: string;
}): Promise<ComfyWorkflowRun> {
  const detail = await getWorkflowDetail(params.workflowId);
  let workflowJson = detail.workflowJson;
  let apiPromptJson = detail.apiPromptJson;
  let version = detail.currentVersion;
  let workflowHash = detail.validation.workflowHash;
  let apiHash = detail.validation.apiHash;

  if (params.revisionVersion && params.revisionVersion !== detail.currentVersion) {
    const revisions = await getWorkflowRevisions(detail.id);
    const rev = revisions.find(item => item.versionNumber === params.revisionVersion);
    if (!rev) throw Object.assign(new Error(`未找到历史版本 v${params.revisionVersion}`), { status: 404 });
    workflowJson = rev.workflowJson;
    apiPromptJson = rev.apiPromptJson;
    version = rev.versionNumber;
    workflowHash = rev.workflowHash;
    apiHash = rev.apiHash;
  }

  const baseUrl = normalizeBaseUrl(params.baseUrl || detail.baseUrl);
  const runId = randomUUID().replace(/-/g, "");
  const now = new Date().toISOString();
  const run: ComfyWorkflowRun = {
    id: runId,
    workflowId: detail.id,
    workflowName: detail.name,
    status: "queued",
    runType: params.runType ?? "test",
    sourceType: params.runType ?? "test",
    sourceId: detail.id,
    sourceLabel: params.sourceLabel || `${detail.name} 独立测试`,
    tool: "",
    cancelRequested: false,
    prompt: params.prompt ?? "",
    negativePrompt: params.negativePrompt ?? "",
    baseUrl,
    workflowHash,
    apiHash,
    revisionVersion: version,
    promptId: "",
    durationMs: 0,
    outputFiles: [],
    error: "",
    diagnostics: null,
    createdAt: now,
    startedAt: "",
    completedAt: "",
  };

  await upsertRun(run);

  void executeRunInBackground(run, {
    workflowJson,
    apiPromptJson,
    bindings: detail.promptBindings ?? [],
    referenceImageName: params.referenceImageName,
    referenceImageBase64: params.referenceImageBase64,
  });

  return run;
}

async function executeRunInBackground(
  initialRun: ComfyWorkflowRun,
  context: {
    workflowJson: string;
    apiPromptJson: string;
    bindings: ComfyWorkflowPromptBinding[];
    referenceImageName?: string;
    referenceImageBase64?: string;
  },
): Promise<void> {
  const startedAtMs = Date.now();
  const run: ComfyWorkflowRun = { ...initialRun, status: "running", startedAt: new Date().toISOString() };
  await upsertRun(run);

  try {
    const baseGraph = resolveExecutableApiPrompt(context.workflowJson, context.apiPromptJson);
    let uploadedImageName: string | undefined;
    if (context.referenceImageBase64) {
      uploadedImageName = await uploadReferenceImageToComfy(run.baseUrl, context.referenceImageName || "reference.png", context.referenceImageBase64);
    }

    const finalGraph = applyPromptBindingsAndInputs(baseGraph, {
      prompt: run.prompt,
      negativePrompt: run.negativePrompt,
      uploadedImageName,
      bindings: context.bindings,
    });

    const submitRes = await fetchJsonWithTimeout(`${run.baseUrl}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: finalGraph, client_id: `toonflow-${run.id}` }),
    }, 20000);

    if (!submitRes.ok) {
      const jsonObj = (submitRes.json && typeof submitRes.json === "object" ? submitRes.json : {}) as Record<string, unknown>;
      const nodeErrors = jsonObj.node_errors && typeof jsonObj.node_errors === "object"
        ? (jsonObj.node_errors as Record<string, unknown>)
        : undefined;
      run.status = "failed";
      run.error = `ComfyUI prompt 提交失败 (HTTP ${submitRes.status}): ${submitRes.text.slice(0, 600)}`;
      run.diagnostics = buildComfyErrorDiagnostics(run.error, nodeErrors);
      run.durationMs = Date.now() - startedAtMs;
      run.completedAt = new Date().toISOString();
      await upsertRun(run);
      return;
    }

    const submitData = (submitRes.json && typeof submitRes.json === "object" ? submitRes.json : {}) as Record<string, unknown>;
    run.promptId = String(submitData.prompt_id ?? "");
    await upsertRun(run);

    if (!run.promptId) {
      throw new Error("ComfyUI 未返回 prompt_id");
    }

    // 轮询 ComfyUI /history/{promptId} 最多 10 分钟
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Date.now() < deadline) {
      const latest = await getRunById(run.id).catch(() => run);
      if (latest.cancelRequested) {
        run.status = "cancelled";
        run.cancelRequested = true;
        run.error = "已由用户取消运行";
        run.durationMs = Date.now() - startedAtMs;
        run.completedAt = new Date().toISOString();
        await upsertRun(run);
        return;
      }

      const historyRes = await fetchJsonWithTimeout(`${run.baseUrl}/history/${encodeURIComponent(run.promptId)}`, {}, 10000).catch(() => null);
      if (historyRes?.ok && historyRes.json && typeof historyRes.json === "object") {
        const record = (historyRes.json as Record<string, unknown>)[run.promptId] as Record<string, unknown> | undefined;
        if (record) {
          const statusObj = (record.status && typeof record.status === "object" ? record.status : {}) as Record<string, unknown>;
          const statusStr = String(statusObj.status_str ?? "");
          const messages = Array.isArray(statusObj.messages) ? statusObj.messages : [];
          if (statusStr === "error") {
            run.status = "failed";
            run.error = "ComfyUI 执行失败";
            run.diagnostics = buildComfyErrorDiagnostics(run.error, undefined, messages);
            run.durationMs = Date.now() - startedAtMs;
            run.completedAt = new Date().toISOString();
            await upsertRun(run);
            return;
          }

          const outputs = (record.outputs && typeof record.outputs === "object" ? record.outputs : {}) as Record<string, unknown>;
          const savedFiles = await collectOutputsFromHistory(run, outputs);
          run.status = "completed";
          run.outputFiles = savedFiles;
          run.durationMs = Date.now() - startedAtMs;
          run.completedAt = new Date().toISOString();
          await upsertRun(run);
          return;
        }
      }

      await new Promise(resolveTimer => setTimeout(resolveTimer, 1500));
    }

    run.status = "failed";
    run.error = "等待 ComfyUI 执行结果超时（10 分钟）";
    run.diagnostics = buildComfyErrorDiagnostics(run.error);
    run.durationMs = Date.now() - startedAtMs;
    run.completedAt = new Date().toISOString();
    await upsertRun(run);
  } catch (error) {
    run.status = "failed";
    run.error = error instanceof Error ? error.message : String(error);
    run.diagnostics = buildComfyErrorDiagnostics(run.error);
    run.durationMs = Date.now() - startedAtMs;
    run.completedAt = new Date().toISOString();
    await upsertRun(run);
  }
}

async function collectOutputsFromHistory(run: ComfyWorkflowRun, outputs: Record<string, unknown>): Promise<string[]> {
  const saved: string[] = [];
  const outDir = getOutputsDirectory(run.id);
  let index = 0;

  for (const nodeOut of Object.values(outputs)) {
    if (!nodeOut || typeof nodeOut !== "object") continue;
    const obj = nodeOut as Record<string, unknown>;
    const buckets = [obj.images, obj.gifs, obj.videos].filter(Array.isArray) as Array<Array<Record<string, unknown>>>;
    for (const bucket of buckets) {
      for (const item of bucket) {
        const filename = typeof item.filename === "string" ? item.filename : "";
        if (!filename) continue;
        const subfolder = typeof item.subfolder === "string" ? item.subfolder : "";
        const type = typeof item.type === "string" ? item.type : "output";
        const query = new URLSearchParams({ filename, subfolder, type }).toString();
        const res = await fetch(`${run.baseUrl}/view?${query}`).catch(() => null);
        if (!res || !res.ok) continue;
        const bytes = new Uint8Array(await res.arrayBuffer());
        await mkdir(outDir, { recursive: true });
        index += 1;
        const localName = `${String(index).padStart(2, "0")}-${filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")}`;
        await writeAtomic(resolve(outDir, localName), bytes);
        saved.push(localName);
      }
    }
  }
  return saved;
}

export async function cancelWorkflowRun(runId: string): Promise<ComfyWorkflowRun> {
  const run = await getRunById(runId);
  run.cancelRequested = true;
  if (run.promptId && (run.status === "queued" || run.status === "running")) {
    await fetchJsonWithTimeout(`${run.baseUrl}/queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delete: [run.promptId] }),
    }, 5000).catch(() => null);
  }
  if (run.status === "queued" || run.status === "running") {
    run.status = "cancelled";
    run.error = "已由用户取消运行";
    run.completedAt = new Date().toISOString();
  }
  await upsertRun(run);
  return run;
}

export async function buildRetryPlan(runIds: string[], versionMode: "original" | "current"): Promise<ComfyWorkflowRetryPlanItem[]> {
  const items: ComfyWorkflowRetryPlanItem[] = [];
  for (const runId of runIds.slice(0, 20)) {
    const run = await getRunById(runId);
    const warnings: string[] = [];
    let canRetry = ["completed", "failed", "cancelled"].includes(run.status);
    let reason = canRetry ? "" : "运行尚未结束，暂不可重试";
    let targetVersion = run.revisionVersion;
    let workflowName = run.workflowName;

    try {
      const detail = await getWorkflowDetail(run.workflowId);
      workflowName = detail.name;
      if (versionMode === "current") {
        targetVersion = detail.currentVersion;
        if (detail.currentVersion !== run.revisionVersion) {
          warnings.push(`将使用当前版本 v${detail.currentVersion} 替代原运行版本 v${run.revisionVersion}。`);
        }
      } else {
        const revisions = await getWorkflowRevisions(detail.id);
        if (!revisions.some(rev => rev.versionNumber === run.revisionVersion)) {
          warnings.push(`原版本 v${run.revisionVersion} 快照缺失，将回退至当前版本 v${detail.currentVersion}。`);
          targetVersion = detail.currentVersion;
        }
      }
      if (!detail.validation.ready) {
        warnings.push("目标工作流当前存在校验错误，重试可能仍会失败。");
      }
    } catch {
      canRetry = false;
      reason = "关联工作流已被删除";
    }

    if (run.runType === "test") {
      warnings.push("独立测试的历史参考图不长期持久化，如需参考图请在测试表单重新上传。");
    }

    items.push({
      runId: run.id,
      workflowId: run.workflowId,
      workflowName,
      canRetry,
      reason,
      versionMode,
      originalVersion: run.revisionVersion,
      targetVersion,
      runType: run.runType,
      sourceLabel: run.sourceLabel,
      prompt: run.prompt,
      negativePrompt: run.negativePrompt,
      baseUrl: run.baseUrl,
      warnings,
    });
  }
  return items;
}

export async function executeRetryRuns(runIds: string[], versionMode: "original" | "current"): Promise<ComfyWorkflowRun[]> {
  const plans = await buildRetryPlan(runIds, versionMode);
  const created: ComfyWorkflowRun[] = [];
  for (const plan of plans) {
    if (!plan.canRetry) continue;
    const nextRun = await startTestRun({
      workflowId: plan.workflowId,
      prompt: plan.prompt,
      negativePrompt: plan.negativePrompt,
      baseUrl: plan.baseUrl,
      revisionVersion: plan.targetVersion,
      runType: plan.runType,
      sourceLabel: `${plan.sourceLabel}（重试）`,
    });
    created.push(nextRun);
  }
  return created;
}
