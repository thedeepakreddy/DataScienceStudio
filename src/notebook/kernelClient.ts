/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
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
}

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
  stop: (id: string) => call<{ stopped: string }>('DELETE', `sessions/${id}`),
};
