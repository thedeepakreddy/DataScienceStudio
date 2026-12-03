/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { apiFetch } from '../utils/api';
import type { JupyterOutput, KernelLanguage, TableWrite } from './jupyter';

/**
 * The studio's notebook kernels (Python and R), through the studio's server: it adds the
 * kernel service's token and the visitor's workspace, so a kernel only ever sees that
 * workspace's tables.
 */

export interface KernelSession {
  id: string;
  language: KernelLanguage;
  status: 'idle' | 'busy';
  executionCount: number;
  idleSeconds: number;
  /** Memory the kernel is using, in MB (where the server can tell). */
  memoryMb?: number | null;
}

export interface Completion { matches: Array<{ text: string; type?: string | null }>; from: number; to: number; busy?: boolean }
export interface KernelVariable { name: string; kind: 'table' | 'number' | 'text' | 'boolean' | 'array' | 'collection' | 'model' | 'chart' | 'other'; type: string; shape?: number[]; memory?: number; preview?: string }
export interface FrameColumn {
  name: string; dtype: string; kind: 'number' | 'text' | 'date' | 'boolean'; missing: number; distinct: number | null;
  min?: number | string | null; max?: number | string | null; mean?: number | null; median?: number | null; bins?: number[];
  top?: Array<{ value: string; count: number }>;
}
/** A page of a data frame with every column's facts (also the interactive table output's payload). */
export interface FramePage { columns: FrameColumn[]; rows: unknown[][]; index: unknown[] | null; indexName: string | null; total: number; allRows: number; offset: number }
type Answer<T> = ({ ok: true } & T) | { ok: false; error: string; busy?: boolean; unsupported?: boolean };

export interface ExecuteResult {
  status: 'ok' | 'error' | 'timeout';
  outputs: JupyterOutput[];
  error: { ename: string; evalue: string; traceback: string[] } | null;
  reads: Record<string, number>;
  /** Versions asked for by number (kept on purpose: never out of date). */
  kept?: Record<string, number>;
  writes: TableWrite[];
  executionCount: number | null;
  ms: number;
  language: KernelLanguage;
}

export interface KernelInfo {
  languages: KernelLanguage[];
  limits: { perWorkspace: number; idleMinutes: number; memoryMb: number; cellTimeoutSeconds: number };
  sessions: KernelSession[];
}

export class KernelApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown, slow = false): Promise<T> {
  const init: RequestInit = { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) };
  // Slow calls (starting a kernel, running a cell) go through the background-job layer, so a
  // cell can run for minutes without the browser dropping the request.
  const res = slow ? await apiFetch(`/api/kernel/${path}`, init) : await fetch(`/api/kernel/${path}`, init);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new KernelApiError(data?.detail || data?.error || `The notebook kernel answered ${res.status}.`, res.status, data?.code);
  return data as T;
}

export const kernels = {
  info: () => call<KernelInfo>('GET', 'info'),
  list: () => call<KernelSession[]>('GET', 'sessions'),
  start: (language: KernelLanguage) => call<KernelSession>('POST', 'sessions', { language }, true),
  /** Runs a cell. `where` names the notebook and cell, so a table it saves records the cell that made it. */
  execute: (id: string, code: string, where: { notebook?: string | null; cell?: string } = {}) =>
    call<ExecuteResult>('POST', `sessions/${id}/execute`, { code, ...(where.notebook ? { notebook: where.notebook } : {}), ...(where.cell ? { cell: where.cell } : {}) }, true),
  interrupt: (id: string) => call<{ interrupted: string }>('POST', `sessions/${id}/interrupt`, {}),
  restart: (id: string) => call<KernelSession>('POST', `sessions/${id}/restart`, {}, true),
  /** What could come next at the cursor, from the running kernel (empty while a cell runs). */
  complete: (id: string, code: string, cursor: number) => call<Completion>('POST', `sessions/${id}/complete`, { code, cursor }),
  /** The kernel's help for the name at the cursor. */
  inspect: (id: string, code: string, cursor: number) => call<{ found: boolean; text: string; busy?: boolean }>('POST', `sessions/${id}/inspect`, { code, cursor }),
  variables: (id: string) => call<Answer<{ variables: KernelVariable[] }>>('GET', `sessions/${id}/variables`),
  frame: (id: string, name: string, o: { offset?: number; limit?: number; sort?: string | null; desc?: boolean; search?: string } = {}) => {
    const q = new URLSearchParams({ name, offset: String(o.offset ?? 0), limit: String(o.limit ?? 100), desc: String(!!o.desc) });
    if (o.sort) q.set('sort', o.sort);
    if (o.search) q.set('search', o.search);
    return call<Answer<FramePage>>('GET', `sessions/${id}/frame?${q}`);
  },
  stop: (id: string) => call<{ stopped: string }>('DELETE', `sessions/${id}`),
};
