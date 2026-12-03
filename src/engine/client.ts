/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Typed client for Engine v2, used by every studio panel that talks to the engine.
 *
 * The browser never calls the engine directly: requests go to this app's
 * server at /api/engine/*, which adds the engine token and forwards them to
 * <engine>/v2/*. Long requests go through `apiFetch`, so they survive Safari's
 * 60-second limit and appear in the jobs panel.
 *
 * Parameter types come from contract.generated.ts, which is generated from the
 * engine itself; client.test.ts fails if an engine route has no method here.
 */
import { apiFetch } from '../utils/api';
import type { CapabilityName, CapabilityParams, EngineRoute } from './contract.generated';

export * from './contract.generated';

// ------------------------------------------------------------------ response shapes
export type ColumnKind = 'integer' | 'number' | 'boolean' | 'datetime' | 'date' | 'duration' | 'text';

export interface DatasetColumn {
  name: string;
  type: ColumnKind;
  storageType: string;
}

export interface DatasetMeta {
  id: string;
  fingerprint: string;
  name: string;
  rows: number;
  columns: DatasetColumn[];
  bytes?: number;
  createdAt?: string;
  source?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface Manifest {
  engineVersion: string;
  python: string;
  libraries: Record<string, string>;
  capability: CapabilityName;
  params: Record<string, unknown>;
  paramsFingerprint: string;
  dataset: { id: string; name?: string; rows?: number; columns: number; fingerprint: string } | null;
  seed: number;
  finishedAt: string;
  durationMs: number;
}

/** Every capability result: its own fields plus notes and the reproducibility manifest. */
export type CapabilityResult<T = Record<string, unknown>> = T & { notes?: string[]; manifest: Manifest };

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface EngineJob {
  id: string;
  kind: string;
  label: string;
  status: JobStatus;
  progress: number;
  message: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: { message: string; code: string } | null;
  /** Real intermediate results a job sends while it runs (e.g. AutoML's fold scores), in order. */
  live?: Record<string, unknown>[];
  cacheKey?: string | null;
}

export type RunMode = 'auto' | 'sync' | 'job';

export type RunResponse =
  | { status: 'done'; cached: boolean; result: CapabilityResult; runId: string }
  | { status: 'queued'; job: EngineJob; runId: string };

export interface RunRecord {
  id: string;
  capability: CapabilityName | string;
  experiment: string | null;
  tags: string[];
  source: 'api' | 'pipeline' | 'schedule' | 'notebook';
  /** Who started it (the signed-in person, or a notebook kernel). */
  actor?: string | null;
  status: 'running' | 'queued' | 'done' | 'error';
  startedAt: string;
  finishedAt?: string;
  dataset: { id: string; name?: string; fingerprint?: string } | null;
  params: Record<string, unknown>;
  paramsFingerprint: string;
  seed: number;
  metrics?: Record<string, number | string | boolean>;
  modelId?: string;
  datasetId?: string;
  jobId?: string;
  error?: string;
  cached?: boolean;
  durationSeconds?: number;
}

export type ModelStage = 'none' | 'staging' | 'production' | 'archived';

export interface ModelMeta {
  id: string;
  name: string | null;
  version: number | null;
  stage: ModelStage;
  createdAt: string;
  task: 'classification' | 'regression';
  target: string;
  features: string[];
  featureTypes: Record<string, ColumnKind | null>;
  classes: string[] | null;
  positiveClass: string | null;
  family: string;
  label: string;
  scoring: string;
  cvMean: number;
  testMetrics: Record<string, number>;
  conformal: Record<string, number> | null;
  threshold: number | null;
  description?: string | null;
  tags?: string[];
  approvedBy?: string;
  approvedAt?: string;
  history?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface Prediction {
  prediction: string | number;
  decision?: string;
  prediction_set?: string[];
  lower?: number;
  upper?: number;
  reasons?: Array<{ feature: string; value: unknown; typical: unknown; effect: number }>;
  [probability: `probability_${string}`]: number;
}

export interface PredictResponse {
  model: { id: string; name: string | null; version: number | null; stage: ModelStage };
  predictions: Prediction[];
  milliseconds: number;
}

export interface TextModelInfo {
  key: string;
  task: 'embedding' | 'sentiment' | 'zero_shot' | 'entities';
  title: string;
  languages: string;
  license: string;
  source: string;
  revision: string;
  dimensions: number | null;
  maxTokens: number;
  attribution: string | null;
  installed: boolean;
  default: boolean;
}

export interface EngineInfo {
  engineVersion: string;
  libraries: Record<string, string>;
  storage: 'local' | 'gcs';
  capabilities: number;
  areas: string[];
  maxUploadMb: number;
  /** The workspace this request ran in (the studio's server sets it from the visitor's session). */
  tenant?: string | null;
  tenantRequired?: boolean;
}

/** One version of a named dataset in the workspace catalog. */
export interface CatalogVersion {
  version: number;
  datasetId: string;
  parent: number | null;
  label: string;
  surface: CatalogSurface;
  actor?: string | null;
  createdAt: string;
  rows?: number | null;
  clientRef?: string | null;
  forced?: boolean;
  operation?: Record<string, unknown> | null;
  code?: string | null;
  codeLanguage?: 'sql' | 'python' | 'r' | null;
  /** Other tables (name → version) this version was made from: its lineage. */
  inputs?: Record<string, number> | null;
}
/** What changed between two versions of a table, along its versions' parents. */
export interface CatalogHistory {
  name: string;
  from: number | null;
  to: number;
  /** The last version both share (null: no shared history). */
  common: number | null;
  /** From the shared version to `to`, oldest first, with operation and code. */
  steps: CatalogVersion[];
  /** Versions `from` had that `to` doesn't (undone, or another line of work). */
  undone: CatalogVersion[];
  complete: boolean;
}
/** What each table was made from, and what is out of date. */
export interface CatalogLineage {
  seq: number;
  /** Tables, inputs first: the order to update them in. */
  order: string[];
  tables: Array<{
    name: string; head: number; label?: string; surface?: CatalogSurface; actor?: string | null; codeLanguage?: 'sql' | 'python' | 'r' | null;
    inputs: Record<string, number>; staleInputs: Array<{ name: string; used: number; now: number }>; upstreamOutOfDate: string[];
    outOfDate: boolean; notebook: string | null; cell: string | null; refreshable: boolean;
  }>;
  models: Array<{ id: string; name?: string | null; version?: number | null; stage?: string; table: string; trainedOn: number; now: number; outOfDate: boolean }>;
  notebooks: Array<{ id: string; name: string; language: 'sql' | 'python' | 'r'; reads: string[]; outOfDateCells: number; cells: string[] }>;
  /** The studio's dashboards and pinned results, per table, and those built on an older version. */
  dashboards?: Array<{ table: string; now: number; items: number; outOfDate: Array<{ kind: 'pin' | 'dashboard'; id: string; title: string; builtOn: number }> }>;
  outOfDate: string[];
}
export type CatalogSurface = 'studio' | 'notebook' | 'agent' | 'api' | 'schedule';
/** A named dataset: every version, and which one is current (head). */
export interface CatalogDataset {
  name: string;
  head: number;
  createdAt?: string;
  current: CatalogVersion | null;
  versions: CatalogVersion[];
}
/** Something that happened in the workspace (seq orders them). */
export interface CatalogEvent {
  seq: number;
  at: string;
  kind: 'dataset.version' | 'dataset.head' | 'run.finished' | string;
  name?: string;
  version?: number;
  previous?: number;
  parent?: number | null;
  label?: string;
  surface?: CatalogSurface;
  actor?: string;
  origin?: string;
  runId?: string;
  capability?: string;
  status?: string;
  /** notebook.saved / notebook.deleted */
  notebookId?: string;
  /** run.finished: the run's tags (a notebook run carries notebook:<id> and cell:<id>), and where it was started. */
  tags?: string[];
  source?: 'api' | 'pipeline' | 'schedule' | 'notebook';
  revision?: number;
}
export interface CatalogVersionBody {
  dataset_id: string;
  base: number | null;
  label?: string;
  surface?: CatalogSurface;
  origin?: string;
  operation?: Record<string, unknown> | null;
  code?: string;
  code_language?: 'sql' | 'python' | 'r';
  /** Other tables (name → version) this version was made from. */
  inputs?: Record<string, number>;
  client_ref?: string;
  force?: boolean;
}

/** A notebook SQL result. `read` says which version of each table it used. */
export interface CatalogQueryResult {
  columns: string[];
  types: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  read: Record<string, number>;
  ms: number;
  where: 'cloud' | 'browser';
  saved?: { name: string; version: number; datasetId: string; rows: number };
}
/** A notebook stored on the engine (Jupyter nbformat 4 JSON inside). */
export interface StoredNotebookMeta {
  id: string;
  name: string;
  /** The notebook's kind: a SQL Notebook, or a Jupyter Notebook in Python or R. */
  language?: 'sql' | 'python' | 'r';
  revision: number;
  updatedAt: string;
  updatedBy?: string | null;
  cells: number;
}

/** What the person told the studio about themselves (see engine `GET /v2/tenant/profile`). */
export interface PersonProfile {
  ageConfirmed: boolean | null;
  birthYear: number | null;
  phone: string | null;
  answeredAt: number | null;
  skipped: boolean;
  minAge: number;
}

/** The caller's own engine workspace: what it holds and its storage quota. */
export interface WorkspaceInfo {
  tenant: string | null;
  datasets: number;
  models: number;
  runs: number;
  schedules: number;
  bytesUsed: number;
  bytesQuota: number | null;
  /** For anonymous workspaces: days of inactivity after which the engine erases it. */
  anonymousRetentionDays: number | null;
}

export interface PipelineStep<N extends CapabilityName = CapabilityName> {
  capability: N;
  /** A dataset id, or "$prev" for the dataset the previous step produced. */
  dataset_id?: string | null;
  /** Values may be "$prev" / "$prev_model" to use the previous step's dataset or model. */
  params?: Partial<CapabilityParams[N]> | Record<string, unknown>;
}

export interface PipelineBody {
  steps: PipelineStep[];
  seed?: number;
  experiment?: string | null;
  name?: string | null;
}

export interface Schedule {
  id: string;
  name: string | null;
  steps: PipelineStep[];
  seed: number;
  experiment: string | null;
  everyMinutes: number;
  enabled: boolean;
  createdAt: string;
  nextRunAt: number;
  lastRun?: { at: string; jobId: string };
  runs?: string[];
}

export interface AuditEvent {
  at: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  actor: string | null;
  client: string | null;
}

export interface RunOptions {
  datasetId?: string | null;
  seed?: number;
  /** "sync" (default) keeps one request open, which Cloud Run needs to give the work CPU; "job" returns at once. */
  mode?: RunMode;
  useCache?: boolean;
  experiment?: string | null;
  tags?: string[];
  signal?: AbortSignal;
}

export interface WaitOptions extends RunOptions {
  /** Called with progress (0–1) and a message while a job runs. */
  onProgress?: (progress: number, message: string) => void;
  pollMs?: number;
  /** Give up after this long (the job keeps running on the engine). */
  timeoutMs?: number;
  /** Called with the job's live events so far, each time it is checked (polled about every 0.7 s while set). */
  onLive?: (events: Record<string, unknown>[], job: EngineJob) => void;
  /** Called once the job exists, with its id (to stop it). */
  onJob?: (jobId: string) => void;
}

// ------------------------------------------------------------------ errors
/** An engine refusal ({detail, code}) or a studio proxy failure ({error}), with the HTTP status. */
export class EngineApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'EngineApiError';
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface EngineClientOptions {
  /** Where the studio's engine proxy lives. */
  base?: string;
  /** For long JSON calls (runs, pipelines, predictions): apiFetch by default (background job + jobs panel). */
  fetch?: Fetch;
  /** For quick reads and file uploads: the browser's fetch by default. */
  plainFetch?: Fetch;
  /** Sent as X-Engine-User, so the audit log and approvals know who acted. */
  user?: string;
}

const enc = encodeURIComponent;
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${enc(k)}=${enc(String(v))}`);
  return q.length ? `?${q.join('&')}` : '';
}

/**
 * Which engine route each client method calls. client.test.ts checks this
 * covers ENGINE_ROUTES exactly, so a new engine endpoint can't go unwired.
 */
export const CLIENT_ROUTES = {
  info: 'GET /v2/info',
  capabilities: 'GET /v2/capabilities',
  textModels: 'GET /v2/text-models',
  'datasets.list': 'GET /v2/datasets',
  'datasets.fromRows': 'POST /v2/datasets',
  'datasets.upload': 'POST /v2/datasets/upload',
  'datasets.uploadUrl': 'POST /v2/datasets/upload-url',
  'files.upload': 'POST /v2/files/upload',
  'datasets.get': 'GET /v2/datasets/{ds_id}',
  'datasets.remove': 'DELETE /v2/datasets/{ds_id}',
  'datasets.preview': 'GET /v2/datasets/{ds_id}/preview',
  'datasets.query': 'POST /v2/datasets/{ds_id}/query',
  run: 'POST /v2/run/{name}',
  'jobs.list': 'GET /v2/jobs',
  'jobs.get': 'GET /v2/jobs/{job_id}',
  'jobs.result': 'GET /v2/jobs/{job_id}/result',
  'jobs.cancel': 'POST /v2/jobs/{job_id}/cancel',
  'models.list': 'GET /v2/models',
  'models.get': 'GET /v2/models/{ref}',
  'models.update': 'PATCH /v2/models/{model_id}',
  'models.remove': 'DELETE /v2/models/{model_id}',
  'models.card': 'GET /v2/models/{ref}/card',
  'models.downloadUrl': 'GET /v2/models/{ref}/download',
  'models.monitoring': 'GET /v2/models/{ref}/monitoring',
  'models.predict': 'POST /v2/models/{ref}/predict',
  'runs.list': 'GET /v2/runs',
  'runs.get': 'GET /v2/runs/{run_id}',
  'runs.compare': 'POST /v2/runs/compare',
  'runs.methods': 'GET /v2/runs/{run_id}/methods',
  'runs.notebookUrl': 'GET /v2/runs/{run_id}/notebook',
  experiments: 'GET /v2/experiments',
  'pipelines.run': 'POST /v2/pipelines/run',
  'schedules.list': 'GET /v2/schedules',
  'schedules.create': 'POST /v2/schedules',
  'schedules.update': 'PATCH /v2/schedules/{sid}',
  'schedules.remove': 'DELETE /v2/schedules/{sid}',
  'schedules.tick': 'POST /v2/schedules/tick',
  audit: 'GET /v2/audit',
  'catalog.get': 'GET /v2/catalog',
  'catalog.dataset': 'GET /v2/catalog/datasets/{name}',
  'catalog.downloadUrl': 'GET /v2/catalog/datasets/{name}/data',
  'catalog.history': 'GET /v2/catalog/datasets/{name}/history',
  'catalog.lineage': 'GET /v2/catalog/lineage',
  'catalog.refresh': 'POST /v2/catalog/datasets/{name}/refresh',
  'catalog.addVersion': 'POST /v2/catalog/datasets/{name}/versions',
  'catalog.setHead': 'POST /v2/catalog/datasets/{name}/head',
  'catalog.changes': 'GET /v2/catalog/changes',
  'catalog.query': 'POST /v2/catalog/query',
  'projects.list': 'GET /v2/projects',
  'projects.get': 'GET /v2/projects/{name}',
  'projects.save': 'PUT /v2/projects/{name}',
  'notebooks.list': 'GET /v2/notebooks',
  'notebooks.get': 'GET /v2/notebooks/{nb_id}',
  'notebooks.create': 'POST /v2/notebooks',
  'notebooks.save': 'PUT /v2/notebooks/{nb_id}',
  'notebooks.remove': 'DELETE /v2/notebooks/{nb_id}',
  'workspace.get': 'GET /v2/tenant',
  'workspace.erase': 'DELETE /v2/tenant',
  'workspace.profile': 'GET /v2/tenant/profile',
  'workspace.saveProfile': 'PUT /v2/tenant/profile',
} as const satisfies Record<string, EngineRoute>;

export function createEngineClient(options: EngineClientOptions = {}) {
  const base = (options.base ?? '/api/engine').replace(/\/+$/, '');
  const longFetch: Fetch = options.fetch ?? apiFetch;
  const plainFetch: Fetch = options.plainFetch ?? ((url, init) => fetch(url, init));
  const userHeader: Record<string, string> = options.user ? { 'X-Engine-User': options.user } : {};

  async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, long = false): Promise<T> {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const doFetch = long && !isForm ? longFetch : plainFetch;
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { ...userHeader, ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      signal,
    });
    const text = await res.text();
    let parsed: any = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) {
      const detail = parsed?.detail ?? parsed?.error;
      const message = typeof detail === 'string' ? detail
        : Array.isArray(detail) ? detail.map((d: any) => `${(d.loc || []).slice(1).join('.')}: ${d.msg}`).join('; ')
          : text || `HTTP ${res.status}`;
      throw new EngineApiError(res.status, parsed?.code ?? (res.status === 422 ? 'invalid_params' : 'http_error'), message);
    }
    return parsed as T;
  }

  const datasets = {
    list: () => call<DatasetMeta[]>('GET', '/datasets'),
    fromRows: (rows: Array<Record<string, unknown>>, name = 'dataset') => call<DatasetMeta>('POST', '/datasets', { name, rows }, undefined, true),
    /** Up to ~30 MB through Cloud Run; use uploadLarge for bigger files. */
    upload: (file: Blob, name?: string, filename = (file as File).name || 'upload.csv') => {
      const form = new FormData();
      form.append('file', file, filename);
      if (name) form.append('name', name);
      return call<DatasetMeta>('POST', '/datasets/upload', form);
    },
    uploadUrl: (filename: string, contentType = 'application/octet-stream') =>
      call<{ url: string; method: 'PUT'; headers: Record<string, string>; gcsUri: string; expiresInSeconds: number }>(
        'POST', '/datasets/upload-url', { filename, content_type: contentType }),
    get: (id: string) => call<DatasetMeta>('GET', `/datasets/${enc(id)}`),
    remove: (id: string) => call<{ deleted: string }>('DELETE', `/datasets/${enc(id)}`),
    preview: (id: string, limit = 50) => call<{ columns: string[]; rows: Array<Record<string, unknown>> }>('GET', `/datasets/${enc(id)}/preview${query({ limit })}`),
    /** Read-only SQL over the dataset, which is the view `data`. */
    query: (id: string, sql: string, limit = 1000) =>
      call<{ columns: string[]; rows: Array<Record<string, unknown>>; truncated?: boolean; [k: string]: unknown }>('POST', `/datasets/${enc(id)}/query`, { sql, limit }, undefined, true),
  };

  async function run<N extends CapabilityName>(name: N, params: CapabilityParams[N], opts: RunOptions = {}): Promise<RunResponse> {
    return call<RunResponse>('POST', `/run/${enc(name)}`, {
      dataset_id: opts.datasetId ?? null, params, seed: opts.seed ?? 42, mode: opts.mode ?? 'sync',
      use_cache: opts.useCache ?? true, experiment: opts.experiment ?? null, tags: opts.tags ?? [],
    }, opts.signal, true);
  }

  const jobs = {
    list: (limit = 50) => call<EngineJob[]>('GET', `/jobs${query({ limit })}`),
    get: (id: string) => call<EngineJob>('GET', `/jobs/${enc(id)}`),
    result: <T = Record<string, unknown>>(id: string) => call<CapabilityResult<T>>('GET', `/jobs/${enc(id)}/result`),
    cancel: (id: string) => call<EngineJob>('POST', `/jobs/${enc(id)}/cancel`),
  };

  /** Runs a capability and resolves with its result, following the job if the engine queued one. */
  async function runAndWait<N extends CapabilityName, T = Record<string, unknown>>(
    name: N, params: CapabilityParams[N], opts: WaitOptions = {},
  ): Promise<CapabilityResult<T> & { runId: string }> {
    const first = await run(name, params, opts);
    if (first.status === 'done') return { ...(first.result as CapabilityResult<T>), runId: first.runId };
    const started = Date.now();
    let job = first.job;
    opts.onJob?.(job.id);
    let delay = opts.pollMs ?? 500;
    while (job.status === 'queued' || job.status === 'running') {
      if (opts.signal?.aborted) {
        await jobs.cancel(job.id).catch(() => undefined);
        throw new DOMException('Aborted', 'AbortError');
      }
      if (opts.timeoutMs && Date.now() - started > opts.timeoutMs) throw new EngineApiError(504, 'timeout', 'The analysis is taking too long; it is still running on the engine.');
      await sleep(delay, opts.signal).catch(async (err) => { await jobs.cancel(job.id).catch(() => undefined); throw err; });
      delay = opts.onLive ? 700 : Math.min(delay * 1.5, 3000);
      job = await jobs.get(job.id);
      opts.onProgress?.(job.progress, job.message);
      if (opts.onLive) opts.onLive(job.live ?? [], job);
    }
    if (job.status !== 'done') throw new EngineApiError(job.status === 'cancelled' ? 499 : 500, job.error?.code ?? job.status, job.error?.message ?? `The analysis ${job.status}.`);
    return { ...(await jobs.result<T>(job.id)), runId: first.runId };
  }

  /** Files bigger than Cloud Run's 32 MB request cap go straight to Cloud Storage, then are imported. */
  async function uploadLarge(file: File, name?: string, opts: WaitOptions = {}): Promise<DatasetMeta> {
    const target = await datasets.uploadUrl(file.name, file.type || 'application/octet-stream');
    const put = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file, signal: opts.signal });
    if (!put.ok) throw new EngineApiError(put.status, 'upload_failed', `Uploading to Cloud Storage failed (HTTP ${put.status}).`);
    const res = await runAndWait('connect.gcs', { uri: target.gcsUri, name: name ?? file.name }, { ...opts, useCache: false });
    return (res as unknown as { dataset: DatasetMeta }).dataset;
  }

  /** A Tableau or Power BI workbook: kept by the engine for connect.bi (large files go through Cloud Storage). */
  async function importWorkbook(file: File, name?: string, opts: WaitOptions = {}) {
    if (file.size <= 30 * 1024 * 1024) {
      const form = new FormData();
      form.append('file', file, file.name);
      const up = await call<{ file_id: string; filename: string; bytes: number }>('POST', '/files/upload', form);
      return runAndWait('connect.bi', { file_id: up.file_id, ...(name ? { name } : {}) }, { ...opts, useCache: false });
    }
    const target = await datasets.uploadUrl(file.name, file.type || 'application/octet-stream');
    const put = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file, signal: opts.signal });
    if (!put.ok) throw new EngineApiError(put.status, 'upload_failed', `Uploading to Cloud Storage failed (HTTP ${put.status}).`);
    return runAndWait('connect.bi', { uri: target.gcsUri, ...(name ? { name } : {}) }, { ...opts, useCache: false });
  }

  const models = {
    list: (filter: { name?: string; stage?: ModelStage } = {}) => call<ModelMeta[]>('GET', `/models${query(filter)}`),
    /** `ref` is a model id, or name, name@production, name@staging, name@latest, name@v3. */
    get: (ref: string) => call<ModelMeta>('GET', `/models/${enc(ref)}`),
    update: (id: string, patch: { stage?: ModelStage; name?: string; description?: string; tags?: string[]; approved_by?: string; note?: string }) =>
      call<ModelMeta>('PATCH', `/models/${enc(id)}`, patch),
    remove: (id: string) => call<{ deleted: string }>('DELETE', `/models/${enc(id)}`),
    card: (ref: string) => call<{ id: string; markdown: string }>('GET', `/models/${enc(ref)}/card`),
    /** A link the browser can open to download the model file (through the studio proxy). */
    downloadUrl: (ref: string) => `${base}/models/${enc(ref)}/download`,
    monitoring: (ref: string, limit = 100) => call<Array<Record<string, unknown>>>('GET', `/models/${enc(ref)}/monitoring${query({ limit })}`),
    predict: (ref: string, rows: Array<Record<string, unknown>>, opts: { explain?: boolean; reasons?: number; log?: boolean } = {}) =>
      call<PredictResponse>('POST', `/models/${enc(ref)}/predict`, { rows, explain: opts.explain ?? false, reasons: opts.reasons ?? 3, log: opts.log ?? true }, undefined, true),
  };

  const runs = {
    list: (filter: { experiment?: string; capability?: string; limit?: number } = {}) => call<RunRecord[]>('GET', `/runs${query(filter)}`),
    get: (id: string) => call<RunRecord & { result: CapabilityResult | null; job?: EngineJob }>('GET', `/runs/${enc(id)}`),
    compare: (ids: string[]) => call<{
      runs: Array<Pick<RunRecord, 'id' | 'capability' | 'experiment' | 'startedAt' | 'dataset' | 'seed' | 'status'>>;
      params: Array<{ param: string; values: unknown[]; differs: boolean }>;
      metrics: Array<{ metric: string; values: unknown[] }>;
    }>('POST', '/runs/compare', { ids }),
    methods: (id: string) => call<{ runId: string; capability: string; text: string; references: string[]; markdown: string }>('GET', `/runs/${enc(id)}/methods`),
    /** A link that downloads a Jupyter notebook reproducing the run. */
    notebookUrl: (id: string, engineUrl?: string) => `${base}/runs/${enc(id)}/notebook${query({ engine_url: engineUrl })}`,
  };

  const schedules = {
    list: () => call<Schedule[]>('GET', '/schedules'),
    create: (body: PipelineBody & { every_minutes: number; enabled?: boolean; start_at?: number }) => call<Schedule>('POST', '/schedules', body),
    update: (id: string, patch: { enabled?: boolean; every_minutes?: number; name?: string }) => call<Schedule>('PATCH', `/schedules/${enc(id)}`, patch),
    remove: (id: string) => call<{ deleted: string }>('DELETE', `/schedules/${enc(id)}`),
    tick: (wait = false) => call<{ started: Array<{ schedule: string; job: string; status?: JobStatus }> }>('POST', `/schedules/tick${query({ wait })}`, undefined, undefined, wait),
  };

  return {
    info: () => call<EngineInfo>('GET', '/info'),
    capabilities: (area?: string) => call<Array<{ name: CapabilityName; area: string; title: string; summary: string; needsDataset: boolean; heavy: boolean;
      tags: string[]; cacheable: boolean; params: Record<string, unknown> }>>('GET', `/capabilities${query({ area })}`),
    textModels: () => call<TextModelInfo[]>('GET', '/text-models'),
    datasets: { ...datasets, uploadLarge },
    importWorkbook,
    run,
    runAndWait,
    jobs,
    models,
    runs,
    experiments: () => call<Array<{ experiment: string; runs: number; capabilities: string[]; lastRunAt: string }>>('GET', '/experiments'),
    pipelines: {
      run: (body: PipelineBody) => call<{ status: 'queued'; job: EngineJob }>('POST', '/pipelines/run', body, undefined, true),
    },
    schedules,
    audit: (limit = 200) => call<AuditEvent[]>('GET', `/audit${query({ limit })}`),
    /** The workspace catalog shared by the studio, notebooks and agents (named datasets and their versions). */
    catalog: {
      get: () => call<{ seq: number; datasets: CatalogDataset[] }>('GET', '/catalog'),
      dataset: (name: string, version?: number) =>
        call<CatalogDataset | CatalogVersion>('GET', `/catalog/datasets/${enc(name)}${query({ version })}`),
      /** What changed from version `from` to `to` (default: the current one), with each step's code. */
      history: (name: string, from?: number | null, to?: number) =>
        call<CatalogHistory>('GET', `/catalog/datasets/${enc(name)}/history${query({ from: from ?? undefined, to })}`),
      /** What every table was made from, and what is out of date (tables, models, notebook cells). */
      lineage: () => call<CatalogLineage>('GET', '/catalog/lineage'),
      /** Makes a SQL-made table again from the latest versions of its inputs. */
      refresh: (name: string, body: { base?: number; origin?: string } = {}) =>
        call<{ name: string; version: number; datasetId: string; rows?: number; read: Record<string, number>; label: string }>('POST', `/catalog/datasets/${enc(name)}/refresh`, body),
      /** A link that downloads a whole table (the latest version, or the one named) as CSV or Parquet. */
      downloadUrl: (name: string, opts: { version?: number; format?: 'csv' | 'parquet' } = {}) =>
        `${base}/catalog/datasets/${enc(name)}/data${query({ version: opts.version, format: opts.format ?? 'csv' })}`,
      /** Records a new version; refused with 409 version_conflict when `base` is no longer the head. */
      addVersion: (name: string, body: CatalogVersionBody) => call<CatalogVersion>('POST', `/catalog/datasets/${enc(name)}/versions`, body),
      setHead: (name: string, body: { version: number; base: number | null; reason?: string; surface?: CatalogSurface; origin?: string; force?: boolean }) =>
        call<CatalogDataset>('POST', `/catalog/datasets/${enc(name)}/head`, body),
      /** Activity after `after`; with `wait` (s) it waits for the next change (live updates). */
      changes: (after = 0, wait = 0, signal?: AbortSignal) =>
        call<{ seq: number; events: CatalogEvent[]; truncated: boolean }>('GET', `/catalog/changes${query({ after, wait })}`, undefined, signal),
      /** Read-only SQL where every named dataset is a table; `save_as` also saves the full result as a new version. */
      query: (body: { sql: string; limit?: number; versions?: Record<string, number>; save_as?: string; save_base?: number | null;
        save_label?: string; origin?: string; force?: boolean }, signal?: AbortSignal) =>
        call<CatalogQueryResult>('POST', '/catalog/query', body, signal),
    },
    /** The studio's work around each table (pinned results, dashboards, analysis history), shared by devices and teammates. */
    projects: {
      list: () => call<Array<{ name: string; revision: number; updatedAt: string; updatedBy?: string | null; pins: number; dashboards: number; runs: number }>>('GET', '/projects'),
      get: (name: string) => call<{ name: string; revision: number; updatedAt?: string; updatedBy?: string | null; project: Record<string, unknown> }>('GET', `/projects/${enc(name)}`),
      save: (name: string, project: Record<string, unknown>, baseRevision: number, origin?: string) =>
        call<{ name: string; revision: number; updatedAt: string }>('PUT', `/projects/${enc(name)}`, { project, base_revision: baseRevision, origin }),
    },
    /** Notebooks, stored per workspace in Jupyter format; saves are revision-checked. */
    notebooks: {
      list: () => call<StoredNotebookMeta[]>('GET', '/notebooks'),
      get: (id: string) => call<StoredNotebookMeta & { notebook: Record<string, unknown> }>('GET', `/notebooks/${enc(id)}`),
      create: (name: string, notebook: Record<string, unknown>, origin?: string) =>
        call<StoredNotebookMeta>('POST', '/notebooks', { name, notebook, origin }),
      save: (id: string, name: string, notebook: Record<string, unknown>, baseRevision: number, origin?: string) =>
        call<StoredNotebookMeta>('PUT', `/notebooks/${enc(id)}`, { name, notebook, base_revision: baseRevision, origin }),
      remove: (id: string) => call<{ deleted: string }>('DELETE', `/notebooks/${enc(id)}`),
    },
    workspace: {
      get: () => call<WorkspaceInfo>('GET', '/tenant'),
      /** Erases everything this workspace stored on the engine. Cannot be undone. */
      erase: () => call<{ erased: string; files: number }>('DELETE', '/tenant'),
      /** The person's answers: an age check (only the birth year is kept) and an optional phone number. */
      profile: () => call<PersonProfile>('GET', '/tenant/profile'),
      saveProfile: (body: { birth_date?: string; phone?: string; skipped?: boolean }) => call<PersonProfile>('PUT', '/tenant/profile', body),
    },
  };
}

export type EngineClient = ReturnType<typeof createEngineClient>;

/** The studio's shared client. */
export const engine = createEngineClient();
