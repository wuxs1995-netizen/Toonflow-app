import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync } from "@toonflow/file";
import { basename, join } from "node:path";
import { defaultSystemPrompt } from "./promptAi";
import { textFolder } from "./textJobs";
import type {
  ApprovalPolicy,
  BatchAsset,
  BatchJob,
  BatchJobInput,
  BatchMode,
  BatchRecord,
  BatchReference,
  BatchState,
  GenerationRecord,
  JobAiReviewResult,
  JobReferenceSpec,
  PipelineAsset,
  Recipe,
  RecipeScope,
  StoryAsset,
  VideoPipelineData,
  VideoPipelineRecord,
  VideoStoryData,
  VideoStoryRecord,
  WorkflowParams,
  WorkspaceEntry,
} from "./types";

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export type StudioDb = ReturnType<typeof openStudioDb>;

export function openStudioDb(root: string) {
  const dbPath = join(root, "prompts.sqlite");
  const backupPath = join(root, "prompts.sqlite.v1.bak");
  const existed = existsSync(dbPath);
  const db = new Database(dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(r => r.name),
  );
  if (existed && !tables.has("meta") && !existsSync(backupPath)) {
    try {
      copyFileSync(dbPath, backupPath);
    } catch {
      // 备份失败不阻塞启动
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      root_path TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      last_preview TEXT,
      last_reference TEXT,
      last_opened_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      scope TEXT NOT NULL,
      prompt TEXT NOT NULL,
      negative TEXT NOT NULL DEFAULT '',
      default_filename TEXT,
      default_width INTEGER,
      default_height INTEGER,
      params_json TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      UNIQUE(scope, name)
    );
    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      mode TEXT NOT NULL,
      title TEXT NOT NULL,
      approval_policy TEXT NOT NULL DEFAULT 'first',
      state TEXT NOT NULL,
      config_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      finished_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS batch_references (
      batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL CHECK(slot IN (2, 3)),
      filename TEXT NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (batch_id, slot)
    );
    CREATE TABLE IF NOT EXISTS batch_assets (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      bytes BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_batch_assets_batch ON batch_assets(batch_id);
    CREATE TABLE IF NOT EXISTS batch_jobs (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      name TEXT NOT NULL,
      folder TEXT,
      reference_file TEXT,
      references_json TEXT,
      source_file TEXT,
      output_file TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      negative TEXT NOT NULL DEFAULT '',
      seed INTEGER,
      params_json TEXT,
      status TEXT NOT NULL,
      comfy_prompt_id TEXT,
      error TEXT,
      ai_review_json TEXT,
      duration_ms INTEGER,
      created_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_batch_jobs_batch ON batch_jobs(batch_id, seq);
    CREATE TABLE IF NOT EXISTS generations (
      id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      folder TEXT NOT NULL,
      filename TEXT NOT NULL,
      mode TEXT NOT NULL,
      prompt TEXT,
      negative TEXT,
      width INTEGER,
      height INTEGER,
      seed INTEGER,
      reference_file TEXT,
      params_json TEXT,
      batch_id TEXT,
      batch_job_id TEXT,
      rating INTEGER NOT NULL DEFAULT 0,
      promoted_folder TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(workspace_root, folder, filename)
    );
    CREATE INDEX IF NOT EXISTS idx_generations_root_folder ON generations(workspace_root, folder, created_at DESC);
    CREATE TABLE IF NOT EXISTS video_pipelines (
      id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      title TEXT NOT NULL,
      state_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_video_pipelines_root ON video_pipelines(workspace_root, updated_at DESC);
    CREATE TABLE IF NOT EXISTS pipeline_assets (
      id TEXT PRIMARY KEY,
      pipeline_id TEXT NOT NULL REFERENCES video_pipelines(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      bytes BLOB NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pipeline_assets_pipeline ON pipeline_assets(pipeline_id);
    CREATE TABLE IF NOT EXISTS video_stories (
      id TEXT PRIMARY KEY,
      workspace_root TEXT NOT NULL,
      title TEXT NOT NULL,
      state_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_video_stories_root ON video_stories(workspace_root, updated_at DESC);
    CREATE TABLE IF NOT EXISTS story_assets (
      id TEXT PRIMARY KEY,
      story_id TEXT NOT NULL REFERENCES video_stories(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      bytes BLOB NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_story_assets_story ON story_assets(story_id);
  `);

  const jobColumns = new Set(
    (db.prepare("PRAGMA table_info(batch_jobs)").all() as { name: string }[]).map(c => c.name),
  );
  if (!jobColumns.has("references_json")) {
    db.exec("ALTER TABLE batch_jobs ADD COLUMN references_json TEXT");
  }
  if (!jobColumns.has("ai_review_json")) {
    db.exec("ALTER TABLE batch_jobs ADD COLUMN ai_review_json TEXT");
  }

  const getMetaStmt = db.prepare("SELECT value FROM meta WHERE key = ?");
  const setMetaStmt = db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");
  const delMetaStmt = db.prepare("DELETE FROM meta WHERE key = ?");

  function getMeta<T = unknown>(key: string, fallback?: T): T {
    const row = getMetaStmt.get(key) as { value?: string } | null;
    return row ? parseJson<T>(row.value, fallback as T) : (fallback as T);
  }
  function setMeta(key: string, value: unknown) {
    if (value === undefined || value === null) delMetaStmt.run(key);
    else setMetaStmt.run(key, JSON.stringify(value));
  }

  // 首次初始化与 v1 -> v2 无损迁移
  if (!getMeta("schema_version")) {
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const insertRecipe = db.prepare(`
        INSERT OR IGNORE INTO recipes
          (id, name, scope, prompt, negative, default_filename, default_width, default_height, params_json, is_default, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      if (tables.has("prompts")) {
        const legacyPrompts = db.prepare("SELECT name, prompt, negative FROM prompts").all() as { name: string; prompt: string; negative?: string }[];
        for (const row of legacyPrompts) {
          insertRecipe.run(
            randomUUID(), row.name, "qwen", row.prompt, row.negative ?? "",
            row.name, null, null, null, 0, now,
          );
        }
      }
      let legacySys: string | null = null;
      if (tables.has("settings")) {
        const sysRow = db.prepare("SELECT value FROM settings WHERE key = 'systemPrompt'").get() as { value?: string } | null;
        legacySys = sysRow?.value ?? null;
      }
      insertRecipe.run(
        randomUUID(), "默认人像多变系统词", "ai_system", defaultSystemPrompt, "",
        null, null, null, null, legacySys ? 0 : 1, now,
      );
      if (legacySys && legacySys !== defaultSystemPrompt) {
        insertRecipe.run(
          randomUUID(), "自定义系统提示词（已迁移）", "ai_system", legacySys, "",
          null, null, null, null, 1, now + 1,
        );
      }

      const insertGen = db.prepare(`
        INSERT OR IGNORE INTO generations
          (id, workspace_root, folder, filename, mode, prompt, negative, width, height, seed, reference_file, params_json, batch_id, batch_job_id, rating, promoted_folder, created_at)
        VALUES (?, ?, ?, ?, 'krea', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, NULL, ?)
      `);
      if (tables.has("candidates")) {
        const rows = db.prepare("SELECT id, output FROM candidates ORDER BY rowid").all() as { id?: string; output?: string }[];
        rows.forEach((row, idx) => {
          if (row.output) insertGen.run(row.id || randomUUID(), root, textFolder, row.output, now - (rows.length - idx) * 1000);
        });
      }
      if (tables.has("resource_candidates")) {
        const rows = db.prepare("SELECT id, root, output FROM resource_candidates ORDER BY rowid").all() as { id?: string; root?: string; output?: string }[];
        const roots = new Set<string>();
        rows.forEach((row, idx) => {
          if (row.root && row.output) {
            roots.add(row.root);
            insertGen.run(row.id || randomUUID(), row.root, textFolder, row.output, now - (rows.length - idx) * 1000);
          }
        });
        const upsertWs = db.prepare(`
          INSERT OR IGNORE INTO workspaces (root_path, name, last_preview, last_reference, last_opened_at)
          VALUES (?, ?, NULL, NULL, ?)
        `);
        for (const r of roots) {
          upsertWs.run(r, basename(r) || r, now);
        }
      }
      setMeta("schema_version", 2);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (!getMeta("storyboard_sys_migrated")) {
    const legacyStoryboardSys = getMeta<string | null>("storyboard_system_prompt", null);
    if (typeof legacyStoryboardSys === "string" && legacyStoryboardSys.trim()) {
      const existingCount = (db.prepare("SELECT COUNT(*) AS c FROM recipes WHERE scope = 'storyboard_system'").get() as { c: number }).c;
      if (existingCount === 0) {
        db.prepare(`
          INSERT OR IGNORE INTO recipes
            (id, name, scope, prompt, negative, default_filename, default_width, default_height, params_json, is_default, updated_at)
          VALUES (?, ?, ?, ?, '', NULL, NULL, NULL, NULL, 1, ?)
        `).run(randomUUID(), "自定义默认分镜指令", "storyboard_system", legacyStoryboardSys, Date.now());
      }
    }
    setMeta("storyboard_sys_migrated", 1);
  }

  function mapRecipe(row: Record<string, any> | null): Recipe | null {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      scope: row.scope as RecipeScope,
      prompt: row.prompt,
      negative: row.negative,
      defaultFilename: row.default_filename ?? "",
      defaultWidth: row.default_width ?? null,
      defaultHeight: row.default_height ?? null,
      params: parseJson<WorkflowParams | null>(row.params_json, null),
      isDefault: Boolean(row.is_default),
      updatedAt: row.updated_at,
    };
  }

  function mapJob(row: Record<string, any>): BatchJob {
    const references = parseJson<JobReferenceSpec[] | undefined>(row.references_json, undefined);
    const aiReview = parseJson<JobAiReviewResult | null>(row.ai_review_json, null);
    return {
      id: row.id,
      batchId: row.batch_id,
      seq: row.seq,
      name: row.name,
      folder: row.folder,
      referenceFile: row.reference_file,
      ...(references?.length ? { references } : {}),
      sourceFile: row.source_file,
      outputFile: row.output_file,
      width: row.width,
      height: row.height,
      prompt: row.prompt,
      negative: row.negative,
      seed: row.seed,
      params: parseJson<WorkflowParams>(row.params_json, {}),
      status: row.status,
      comfyPromptId: row.comfy_prompt_id,
      error: row.error,
      ...(aiReview ? { aiReview } : {}),
      durationMs: row.duration_ms,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
    };
  }

  function mapBatch(row: Record<string, any> | null, jobs?: BatchJob[]): BatchRecord | null {
    if (!row) return null;
    let reviewJob: BatchJob | undefined;
    if (row.mode === "h3" && row.approval_policy === "every" && row.state === "awaiting_review") {
      for (const job of jobs ?? []) {
        if (job.status === "saved" && (!reviewJob || (job.finishedAt ?? 0) >= (reviewJob.finishedAt ?? 0))) {
          reviewJob = job;
        }
      }
    }
    return {
      id: row.id,
      workspaceRoot: row.workspace_root,
      mode: row.mode as BatchMode,
      title: row.title,
      approvalPolicy: row.approval_policy as ApprovalPolicy,
      reviewJobId: reviewJob?.id,
      state: row.state as BatchState,
      config: parseJson<Record<string, unknown> & { extraReferences?: string[] }>(row.config_json, {}),
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      items: jobs ?? [],
    };
  }

  function mapGeneration(row: Record<string, any> | null): GenerationRecord | null {
    if (!row) return null;
    return {
      id: row.id,
      workspaceRoot: row.workspace_root,
      folder: row.folder,
      filename: row.filename,
      mode: row.mode,
      prompt: row.prompt,
      negative: row.negative,
      width: row.width,
      height: row.height,
      seed: row.seed,
      referenceFile: row.reference_file,
      params: parseJson<WorkflowParams | null>(row.params_json, null),
      batchId: row.batch_id,
      batchJobId: row.batch_job_id,
      rating: row.rating ?? 0,
      promotedFolder: row.promoted_folder,
      createdAt: row.created_at,
    };
  }

  function mapPipeline(row: Record<string, any> | null): VideoPipelineRecord | null {
    if (!row) return null;
    const data = parseJson<VideoPipelineData | null>(row.state_json, null);
    if (!data) return null;
    return {
      id: row.id,
      workspaceRoot: row.workspace_root,
      title: row.title,
      data,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function mapStory(row: Record<string, any> | null): VideoStoryRecord | null {
    if (!row) return null;
    const data = parseJson<VideoStoryData | null>(row.state_json, null);
    if (!data) return null;
    return {
      id: row.id,
      workspaceRoot: row.workspace_root,
      title: row.title,
      data,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  return {
    getMeta,
    setMeta,

    listWorkspaces(): WorkspaceEntry[] {
      return (db.prepare("SELECT * FROM workspaces ORDER BY last_opened_at DESC LIMIT 20").all() as Record<string, any>[]).map(r => ({
        rootPath: r.root_path,
        name: r.name,
        lastPreview: r.last_preview,
        lastReference: r.last_reference,
        lastOpenedAt: r.last_opened_at,
      }));
    },
    touchWorkspace(
      rootPath: string,
      patch: { name?: string; lastPreview?: string | null; lastReference?: string | null } = {},
    ): WorkspaceEntry[] {
      const existing = db.prepare("SELECT * FROM workspaces WHERE root_path = ?").get(rootPath) as Record<string, any> | null;
      const now = Date.now();
      const name = patch.name ?? existing?.name ?? (basename(rootPath) || rootPath);
      const lastPreview = patch.lastPreview !== undefined ? patch.lastPreview : (existing?.last_preview ?? null);
      const lastReference = patch.lastReference !== undefined ? patch.lastReference : (existing?.last_reference ?? null);
      db.prepare(`
        INSERT INTO workspaces (root_path, name, last_preview, last_reference, last_opened_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(root_path) DO UPDATE SET
          name = excluded.name,
          last_preview = excluded.last_preview,
          last_reference = excluded.last_reference,
          last_opened_at = excluded.last_opened_at
      `).run(rootPath, name, lastPreview, lastReference, now);
      return this.listWorkspaces();
    },
    removeWorkspace(rootPath: string): WorkspaceEntry[] {
      db.prepare("DELETE FROM workspaces WHERE root_path = ?").run(rootPath);
      return this.listWorkspaces();
    },

    listRecipes(scope?: string): Recipe[] {
      const rows = (scope
        ? db.prepare("SELECT * FROM recipes WHERE scope = ? ORDER BY is_default DESC, updated_at DESC, name ASC").all(scope)
        : db.prepare("SELECT * FROM recipes ORDER BY scope ASC, is_default DESC, updated_at DESC, name ASC").all()) as Record<string, any>[];
      return rows.map(r => mapRecipe(r)!);
    },
    getRecipe(id: string): Recipe | null {
      return mapRecipe(db.prepare("SELECT * FROM recipes WHERE id = ?").get(id) as Record<string, any> | null);
    },
    saveRecipe(data: Partial<Recipe>): Recipe {
      const scope = data.scope || "qwen";
      const systemRecipeScopes = new Set(["ai_system", "storyboard_system", "h3_single_system", "h3_multi_system"]);
      if (!["qwen", "krea", "h3"].includes(scope) && !systemRecipeScopes.has(scope)) {
        throw Object.assign(new Error("无效的配方类型"), { status: 400 });
      }
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!name || name.length > 64) {
        throw Object.assign(new Error("请输入 1 至 64 个字符的配方名称"), { status: 400 });
      }
      const prompt = typeof data.prompt === "string" ? data.prompt : "";
      if (!prompt.trim() || prompt.length > 16000) {
        throw Object.assign(new Error("请填写有效的提示词内容"), { status: 400 });
      }
      const negative = typeof data.negative === "string" ? data.negative : "";
      const now = Date.now();
      const isDefault = data.isDefault ? 1 : 0;

      db.exec("BEGIN IMMEDIATE");
      try {
        if (isDefault && systemRecipeScopes.has(scope)) {
          db.prepare("UPDATE recipes SET is_default = 0 WHERE scope = ?").run(scope);
        }
        const byId = data.id ? (db.prepare("SELECT id FROM recipes WHERE id = ?").get(data.id) as { id: string } | null) : null;
        const byName = db.prepare("SELECT id FROM recipes WHERE scope = ? AND name = ?").get(scope, name) as { id: string } | null;
        const id = byId?.id ?? byName?.id ?? randomUUID();
        if (byId && byName && byId.id !== byName.id) {
          db.prepare("DELETE FROM recipes WHERE id = ?").run(byName.id);
        }
        db.prepare(`
          INSERT INTO recipes
            (id, name, scope, prompt, negative, default_filename, default_width, default_height, params_json, is_default, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            scope = excluded.scope,
            prompt = excluded.prompt,
            negative = excluded.negative,
            default_filename = excluded.default_filename,
            default_width = excluded.default_width,
            default_height = excluded.default_height,
            params_json = excluded.params_json,
            is_default = excluded.is_default,
            updated_at = excluded.updated_at
        `).run(
          id,
          name,
          scope,
          prompt,
          negative,
          data.defaultFilename ? String(data.defaultFilename).trim() : null,
          Number.isInteger(data.defaultWidth) ? data.defaultWidth! : null,
          Number.isInteger(data.defaultHeight) ? data.defaultHeight! : null,
          data.params ? JSON.stringify(data.params) : null,
          isDefault,
          now,
        );
        db.exec("COMMIT");
        return this.getRecipe(id)!;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    deleteRecipe(id: string) {
      db.prepare("DELETE FROM recipes WHERE id = ?").run(id);
    },

    listBatches(limit = 50): BatchRecord[] {
      const rows = db.prepare(`
        SELECT * FROM batches
        ORDER BY
          CASE state
            WHEN 'running' THEN 0
            WHEN 'awaiting_review' THEN 1
            WHEN 'first_failed' THEN 2
            WHEN 'pausing' THEN 3
            WHEN 'paused' THEN 4
            WHEN 'queued' THEN 5
            ELSE 6
          END,
          CASE WHEN state IN ('completed', 'completed_with_errors', 'cancelled') THEN 0 ELSE sort_order END ASC,
          created_at DESC
        LIMIT ?
      `).all(limit) as Record<string, any>[];
      const jobsStmt = db.prepare("SELECT * FROM batch_jobs WHERE batch_id = ? ORDER BY seq ASC");
      return rows.map(row => mapBatch(row, (jobsStmt.all(row.id) as Record<string, any>[]).map(mapJob))!);
    },
    getBatch(id: string): BatchRecord | null {
      const row = db.prepare("SELECT * FROM batches WHERE id = ?").get(id) as Record<string, any> | null;
      if (!row) return null;
      const jobs = (db.prepare("SELECT * FROM batch_jobs WHERE batch_id = ? ORDER BY seq ASC").all(id) as Record<string, any>[]).map(mapJob);
      return mapBatch(row, jobs);
    },
    getNextQueuedBatch(): BatchRecord | null {
      const row = db.prepare("SELECT * FROM batches WHERE state = 'queued' ORDER BY sort_order ASC, created_at ASC LIMIT 1").get() as Record<string, any> | null;
      if (!row) return null;
      const jobs = (db.prepare("SELECT * FROM batch_jobs WHERE batch_id = ? ORDER BY seq ASC").all(row.id) as Record<string, any>[]).map(mapJob);
      return mapBatch(row, jobs);
    },
    getBatchReferences(id: string): BatchReference[] {
      const rows = db.prepare("SELECT filename, bytes FROM batch_references WHERE batch_id = ? ORDER BY slot").all(id) as { filename: string; bytes: Uint8Array }[];
      return rows.map(row => ({
        filename: row.filename,
        bytes: Buffer.from(row.bytes),
      }));
    },
    getBatchAssets(id: string): BatchAsset[] {
      const rows = db.prepare("SELECT id, filename, bytes FROM batch_assets WHERE batch_id = ?").all(id) as { id: string; filename: string; bytes: Uint8Array }[];
      return rows.map(row => ({
        id: row.id,
        filename: row.filename,
        bytes: Buffer.from(row.bytes),
      }));
    },
    getBatchAsset(batchId: string, assetId: string): BatchAsset | null {
      const row = db.prepare("SELECT id, filename, bytes FROM batch_assets WHERE batch_id = ? AND id = ?").get(batchId, assetId) as { id: string; filename: string; bytes: Uint8Array } | null;
      if (!row) return null;
      return { id: row.id, filename: row.filename, bytes: Buffer.from(row.bytes) };
    },
    createBatch(
      batch: {
        id: string;
        workspaceRoot: string;
        mode: BatchMode;
        title: string;
        approvalPolicy?: ApprovalPolicy;
        state?: BatchState;
        config?: Record<string, unknown>;
      },
      jobs: BatchJobInput[],
      extraReferences: BatchReference[] = [],
      assets: BatchAsset[] = [],
    ): BatchRecord {
      const maxRow = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM batches").get() as { m: number };
      const now = Date.now();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(`
          INSERT INTO batches
            (id, workspace_root, mode, title, approval_policy, state, config_json, sort_order, created_at, started_at, finished_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
        `).run(
          batch.id,
          batch.workspaceRoot,
          batch.mode,
          batch.title,
          batch.approvalPolicy ?? "first",
          batch.state ?? "queued",
          JSON.stringify(batch.config ?? {}),
          (maxRow?.m ?? 0) + 1,
          now,
        );
        if (extraReferences.length) {
          const insRef = db.prepare("INSERT INTO batch_references (batch_id, slot, filename, bytes) VALUES (?, ?, ?, ?)");
          extraReferences.forEach(({ filename, bytes }, i) => insRef.run(batch.id, i + 2, filename, bytes));
        }
        if (assets.length) {
          const insAsset = db.prepare("INSERT INTO batch_assets (id, batch_id, filename, bytes) VALUES (?, ?, ?, ?)");
          for (const asset of assets) {
            insAsset.run(asset.id, batch.id, asset.filename, asset.bytes);
          }
        }
        const insJob = db.prepare(`
          INSERT INTO batch_jobs
            (id, batch_id, seq, name, folder, reference_file, references_json, source_file, output_file, width, height, prompt, negative, seed, params_json, status, comfy_prompt_id, error, duration_ms, created_at, finished_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, ?, NULL)
        `);
        jobs.forEach((job, idx) => {
          insJob.run(
            job.id ?? randomUUID(),
            batch.id,
            idx,
            job.name,
            job.folder ?? null,
            job.referenceFile ?? null,
            job.references?.length ? JSON.stringify(job.references) : null,
            job.sourceFile ?? null,
            job.outputFile,
            job.width,
            job.height,
            job.prompt,
            job.negative ?? "",
            job.seed ?? null,
            job.params ? JSON.stringify(job.params) : null,
            now,
          );
        });
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return this.getBatch(batch.id)!;
    },
    updateBatch(id: string, patch: Record<string, any>) {
      const sets: string[] = [];
      const vals: any[] = [];
      const mapping: Record<string, string> = {
        state: "state",
        title: "title",
        approvalPolicy: "approval_policy",
        startedAt: "started_at",
        finishedAt: "finished_at",
        sortOrder: "sort_order",
      };
      for (const [k, col] of Object.entries(mapping)) {
        if (Object.hasOwn(patch, k)) {
          sets.push(`${col} = ?`);
          vals.push(patch[k]);
        }
      }
      if (Object.hasOwn(patch, "config")) {
        sets.push("config_json = ?");
        vals.push(JSON.stringify(patch.config));
      }
      if (!sets.length) return;
      vals.push(id);
      db.prepare(`UPDATE batches SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    },
    updateJob(jobId: string, patch: Record<string, any>) {
      const sets: string[] = [];
      const vals: any[] = [];
      const mapping: Record<string, string> = {
        folder: "folder",
        referenceFile: "reference_file",
        outputFile: "output_file",
        width: "width",
        height: "height",
        prompt: "prompt",
        negative: "negative",
        seed: "seed",
        status: "status",
        comfyPromptId: "comfy_prompt_id",
        error: "error",
        durationMs: "duration_ms",
        finishedAt: "finished_at",
      };
      for (const [k, col] of Object.entries(mapping)) {
        if (Object.hasOwn(patch, k)) {
          sets.push(`${col} = ?`);
          vals.push(patch[k]);
        }
      }
      if (Object.hasOwn(patch, "params")) {
        sets.push("params_json = ?");
        vals.push(JSON.stringify(patch.params));
      }
      if (Object.hasOwn(patch, "aiReview")) {
        sets.push("ai_review_json = ?");
        vals.push(patch.aiReview ? JSON.stringify(patch.aiReview) : null);
      }
      if (!sets.length) return;
      vals.push(jobId);
      db.prepare(`UPDATE batch_jobs SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    },
    deleteJob(jobId: string) {
      db.prepare("DELETE FROM batch_jobs WHERE id = ?").run(jobId);
    },
    listFolderJobOutputs(workspaceRoot: string, folder: string): {
      id: string;
      outputFile: string;
      status: string;
      config: Record<string, unknown>;
    }[] {
      const rows = db.prepare(`
        SELECT j.id, j.output_file, j.status, b.config_json
        FROM batch_jobs j
        JOIN batches b ON b.id = j.batch_id
        WHERE b.workspace_root = ? AND j.folder = ?
      `).all(workspaceRoot, folder) as { id: string; output_file: string; status: string; config_json: string }[];
      return rows.map(row => ({
        id: row.id,
        outputFile: row.output_file,
        status: row.status,
        config: parseJson<Record<string, unknown>>(row.config_json, {}),
      }));
    },
    reorderBatches(batchIds: string[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const stmt = db.prepare("UPDATE batches SET sort_order = ? WHERE id = ? AND state = 'queued'");
        batchIds.forEach((id, idx) => stmt.run(idx + 1, id));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    deleteBatch(id: string) {
      db.prepare("DELETE FROM batches WHERE id = ?").run(id);
    },
    recoverInterruptedBatches() {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE batch_jobs SET status = 'pending', comfy_prompt_id = NULL WHERE status IN ('running', 'uploading', 'queued_comfy', 'running_comfy', 'downloading', 'reviewing')").run();
        db.prepare("UPDATE batches SET state = 'paused' WHERE state IN ('running', 'pausing')").run();
        const rows = db.prepare("SELECT id, state_json FROM video_pipelines").all() as { id: string; state_json: string }[];
        const updatePipe = db.prepare("UPDATE video_pipelines SET state_json = ?, updated_at = ? WHERE id = ?");
        const now = Date.now();
        for (const row of rows) {
          const data = parseJson<VideoPipelineData | null>(row.state_json, null);
          if (data?.autoRun?.active) {
            data.autoRun = {
              active: false,
              stage: "paused",
              message: "服务重启已暂停自动续跑，可随时重新开启",
              error: null,
              updatedAt: now,
            };
            updatePipe.run(JSON.stringify(data), now, row.id);
          }
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    listPipelines(workspaceRoot?: string, limit = 80): VideoPipelineRecord[] {
      const rows = (workspaceRoot
        ? db.prepare("SELECT * FROM video_pipelines WHERE workspace_root = ? ORDER BY updated_at DESC LIMIT ?").all(workspaceRoot, limit)
        : db.prepare("SELECT * FROM video_pipelines ORDER BY updated_at DESC LIMIT ?").all(limit)) as Record<string, any>[];
      return rows.map(r => mapPipeline(r)).filter((item): item is VideoPipelineRecord => Boolean(item));
    },
    getPipeline(id: string): VideoPipelineRecord | null {
      return mapPipeline(db.prepare("SELECT * FROM video_pipelines WHERE id = ?").get(id) as Record<string, any> | null);
    },
    savePipeline(entry: { id?: string; workspaceRoot: string; title: string; data: VideoPipelineData }): VideoPipelineRecord {
      const now = Date.now();
      const id = entry.id?.trim() || randomUUID();
      const existing = db.prepare("SELECT created_at FROM video_pipelines WHERE id = ?").get(id) as { created_at: number } | null;
      const createdAt = existing?.created_at ?? now;
      const title = entry.title.trim().slice(0, 120) || "未命名视频项目";
      db.prepare(`
        INSERT INTO video_pipelines (id, workspace_root, title, state_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          state_json = excluded.state_json,
          updated_at = excluded.updated_at
      `).run(id, entry.workspaceRoot, title, JSON.stringify(entry.data), createdAt, now);
      return this.getPipeline(id)!;
    },
    deletePipeline(id: string) {
      db.prepare("DELETE FROM video_pipelines WHERE id = ?").run(id);
    },
    savePipelineAsset(asset: { id?: string; pipelineId: string; filename: string; bytes: Uint8Array }): { id: string; filename: string; createdAt: number } {
      const id = asset.id || randomUUID();
      const createdAt = Date.now();
      db.prepare(`
        INSERT INTO pipeline_assets (id, pipeline_id, filename, bytes, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, asset.pipelineId, asset.filename, asset.bytes, createdAt);
      return { id, filename: asset.filename, createdAt };
    },
    getPipelineAsset(pipelineId: string, assetId: string): PipelineAsset | null {
      const row = db.prepare("SELECT id, pipeline_id, filename, bytes, created_at FROM pipeline_assets WHERE pipeline_id = ? AND id = ?")
        .get(pipelineId, assetId) as { id: string; pipeline_id: string; filename: string; bytes: Uint8Array; created_at: number } | null;
      if (!row) return null;
      return {
        id: row.id,
        pipelineId: row.pipeline_id,
        filename: row.filename,
        bytes: Buffer.from(row.bytes),
        createdAt: row.created_at,
      };
    },

    listStories(workspaceRoot?: string, limit = 80): VideoStoryRecord[] {
      const rows = (workspaceRoot
        ? db.prepare("SELECT * FROM video_stories WHERE workspace_root = ? ORDER BY updated_at DESC LIMIT ?").all(workspaceRoot, limit)
        : db.prepare("SELECT * FROM video_stories ORDER BY updated_at DESC LIMIT ?").all(limit)) as Record<string, any>[];
      return rows.map(r => mapStory(r)).filter((item): item is VideoStoryRecord => Boolean(item));
    },
    getStory(id: string): VideoStoryRecord | null {
      return mapStory(db.prepare("SELECT * FROM video_stories WHERE id = ?").get(id) as Record<string, any> | null);
    },
    saveStory(entry: { id?: string; workspaceRoot: string; title: string; data: VideoStoryData }): VideoStoryRecord {
      const now = Date.now();
      const id = entry.id?.trim() || randomUUID();
      const existing = db.prepare("SELECT created_at FROM video_stories WHERE id = ?").get(id) as { created_at: number } | null;
      const createdAt = existing?.created_at ?? now;
      const title = entry.title.trim().slice(0, 120) || "未命名系列故事";
      db.prepare(`
        INSERT INTO video_stories (id, workspace_root, title, state_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          state_json = excluded.state_json,
          updated_at = excluded.updated_at
      `).run(id, entry.workspaceRoot, title, JSON.stringify(entry.data), createdAt, now);
      return this.getStory(id)!;
    },
    deleteStory(id: string) {
      db.prepare("DELETE FROM video_stories WHERE id = ?").run(id);
    },
    saveStoryAsset(asset: { id?: string; storyId: string; filename: string; bytes: Uint8Array }): { id: string; filename: string; createdAt: number } {
      const id = asset.id || randomUUID();
      const createdAt = Date.now();
      db.prepare(`
        INSERT INTO story_assets (id, story_id, filename, bytes, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, asset.storyId, asset.filename, asset.bytes, createdAt);
      return { id, filename: asset.filename, createdAt };
    },
    getStoryAsset(storyId: string, assetId: string): StoryAsset | null {
      const row = db.prepare("SELECT id, story_id, filename, bytes, created_at FROM story_assets WHERE story_id = ? AND id = ?")
        .get(storyId, assetId) as { id: string; story_id: string; filename: string; bytes: Uint8Array; created_at: number } | null;
      if (!row) return null;
      return {
        id: row.id,
        storyId: row.story_id,
        filename: row.filename,
        bytes: Buffer.from(row.bytes),
        createdAt: row.created_at,
      };
    },

    recordGeneration(entry: {
      id?: string;
      workspaceRoot: string;
      folder: string;
      filename: string;
      mode?: string;
      prompt?: string | null;
      negative?: string | null;
      width?: number | null;
      height?: number | null;
      seed?: number | null;
      referenceFile?: string | null;
      params?: WorkflowParams | null;
      batchId?: string | null;
      batchJobId?: string | null;
      rating?: number;
      promotedFolder?: string | null;
      createdAt?: number;
    }): GenerationRecord | null {
      const now = entry.createdAt ?? Date.now();
      const id = entry.id ?? randomUUID();
      db.prepare(`
        INSERT INTO generations
          (id, workspace_root, folder, filename, mode, prompt, negative, width, height, seed, reference_file, params_json, batch_id, batch_job_id, rating, promoted_folder, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(workspace_root, folder, filename) DO UPDATE SET
          mode = excluded.mode,
          prompt = COALESCE(excluded.prompt, generations.prompt),
          negative = COALESCE(excluded.negative, generations.negative),
          width = COALESCE(excluded.width, generations.width),
          height = COALESCE(excluded.height, generations.height),
          seed = COALESCE(excluded.seed, generations.seed),
          reference_file = COALESCE(excluded.reference_file, generations.reference_file),
          params_json = COALESCE(excluded.params_json, generations.params_json),
          batch_id = COALESCE(excluded.batch_id, generations.batch_id),
          batch_job_id = COALESCE(excluded.batch_job_id, generations.batch_job_id),
          created_at = excluded.created_at
      `).run(
        id,
        entry.workspaceRoot,
        entry.folder,
        entry.filename,
        entry.mode ?? "qwen",
        entry.prompt ?? null,
        entry.negative ?? null,
        entry.width ?? null,
        entry.height ?? null,
        entry.seed ?? null,
        entry.referenceFile ?? null,
        entry.params ? JSON.stringify(entry.params) : null,
        entry.batchId ?? null,
        entry.batchJobId ?? null,
        entry.rating ?? 0,
        entry.promotedFolder ?? null,
        now,
      );
      return this.getGeneration(entry.workspaceRoot, entry.folder, entry.filename);
    },
    getGeneration(workspaceRoot: string, folder: string, filename: string): GenerationRecord | null {
      return mapGeneration(
        db.prepare("SELECT * FROM generations WHERE workspace_root = ? AND folder = ? AND filename = ?")
          .get(workspaceRoot, folder, filename) as Record<string, any> | null,
      );
    },
    listGenerations(workspaceRoot: string, { folder, mode, limit = 1000 }: { folder?: string; mode?: string; limit?: number } = {}): GenerationRecord[] {
      const clauses = ["workspace_root = ?"];
      const params: (string | number)[] = [workspaceRoot];
      if (folder !== undefined) {
        clauses.push("folder = ?");
        params.push(folder);
      }
      if (mode !== undefined) {
        clauses.push("mode = ?");
        params.push(mode);
      }
      params.push(limit);
      return (db.prepare(`SELECT * FROM generations WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`)
        .all(...params) as Record<string, any>[])
        .map(r => mapGeneration(r)!);
    },
    setGenerationRating(workspaceRoot: string, folder: string, filename: string, rating: number): GenerationRecord | null {
      const clamped = Math.min(5, Math.max(0, Math.round(Number(rating) || 0)));
      const existing = this.getGeneration(workspaceRoot, folder, filename);
      if (existing) {
        db.prepare("UPDATE generations SET rating = ? WHERE id = ?").run(clamped, existing.id);
      } else {
        this.recordGeneration({ workspaceRoot, folder, filename, mode: folder === textFolder ? "krea" : "qwen", rating: clamped });
      }
      return this.getGeneration(workspaceRoot, folder, filename);
    },
    markGenerationPromoted(workspaceRoot: string, folder: string, filename: string, promotedFolder: string) {
      const existing = this.getGeneration(workspaceRoot, folder, filename);
      if (existing) {
        db.prepare("UPDATE generations SET promoted_folder = ? WHERE id = ?").run(promotedFolder, existing.id);
      } else {
        this.recordGeneration({ workspaceRoot, folder, filename, mode: "krea", promotedFolder });
      }
    },
    deleteGeneration(workspaceRoot: string, folder: string, filename: string) {
      db.prepare("DELETE FROM generations WHERE workspace_root = ? AND folder = ? AND filename = ?")
        .run(workspaceRoot, folder, filename);
    },
    renameGeneration(workspaceRoot: string, folder: string, oldName: string, newName: string) {
      db.prepare("DELETE FROM generations WHERE workspace_root = ? AND folder = ? AND filename = ?")
        .run(workspaceRoot, folder, newName);
      db.prepare("UPDATE generations SET filename = ? WHERE workspace_root = ? AND folder = ? AND filename = ?")
        .run(newName, workspaceRoot, folder, oldName);
    },

    close: () => db.close(),
  };
}
