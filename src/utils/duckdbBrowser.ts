/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * DuckDB in the browser (WebAssembly), for SQL over data the studio already holds: the
 * same SQL dialect as the engine, so a query moves between the browser (small data) and
 * the cloud (large data) unchanged. Loaded only on first use, from the studio's own server
 * (no third-party CDN), in a Web Worker so the page stays responsive.
 */
import type { AsyncDuckDB } from '@duckdb/duckdb-wasm';

export interface BrowserSqlResult {
  columns: string[];
  types: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  /** Rows the query returns in all (before the display limit). */
  total: number;
  ms: number;
}

let dbPromise: Promise<AsyncDuckDB> | null = null;
let forceMvp = false;

/** Loads DuckDB once; rejects if this browser can't run it (the caller falls back). */
export function loadBrowserSql(): Promise<AsyncDuckDB> {
  dbPromise ??= load().catch(err => { dbPromise = null; throw err; });
  return dbPromise;
}

/** The WebAssembly runtime failed (not a SQL error): start again on DuckDB's most compatible build. */
async function restartCompatible() {
  const old = dbPromise;
  dbPromise = null;
  forceMvp = true;
  await old?.then(db => db.terminate()).catch(() => undefined);
}

async function load(): Promise<AsyncDuckDB> {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const [mvpWasm, mvpWorker, ehWasm, ehWorker] = await Promise.all([
    import('@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'),
    import('@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'),
    import('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'),
    import('@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'),
  ]);
  const mvp = { mainModule: mvpWasm.default, mainWorker: mvpWorker.default };
  const bundle = forceMvp ? { ...mvp, pthreadWorker: null } : await duckdb.selectBundle({
    mvp,
    eh: { mainModule: ehWasm.default, mainWorker: ehWorker.default },
  });
  const worker = new Worker(bundle.mainWorker!);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  return db;
}

/** True when this browser can run DuckDB (WebAssembly and Web Workers). */
export function browserSqlAvailable(): boolean {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
}

function plain(v: unknown): unknown {
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString();
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object' && 'toJSON' in (v as object)) return (v as { toJSON: () => unknown }).toJSON();
  return v;
}

/**
 * Runs one read-only query over the given tables (name → rows) in the browser.
 * The caller validates the SQL first; this creates throwaway tables per call.
 */
export async function runBrowserSql(sql: string, tables: Record<string, Record<string, unknown>[]>, limit = 1000): Promise<BrowserSqlResult> {
  try {
    return await runOnce(sql, tables, limit);
  } catch (err) {
    if (!(err instanceof WebAssembly.RuntimeError) || forceMvp) throw err;
    await restartCompatible();
    return runOnce(sql, tables, limit);
  }
}

/** Columns with explicit types (numbers, true/false, or text), so DuckDB never has to guess. */
async function toArrow(rows: Record<string, unknown>[]) {
  const arrow = await import('apache-arrow');
  const names: string[] = [];
  for (const r of rows.slice(0, 1000)) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  for (const r of rows) for (const k of Object.keys(r)) if (!names.includes(k)) names.push(k);
  const cols: Record<string, import('apache-arrow').Vector> = {};
  for (const name of names) {
    const vals = rows.map(r => r[name]);
    const present = vals.filter(v => v !== null && v !== undefined && v !== '');
    if (present.length && present.every(v => typeof v === 'number' && Number.isFinite(v))) {
      cols[name] = arrow.vectorFromArray(vals.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null)), new arrow.Float64());
    } else if (present.length && present.every(v => typeof v === 'boolean')) {
      cols[name] = arrow.vectorFromArray(vals.map(v => (typeof v === 'boolean' ? v : null)), new arrow.Bool());
    } else {
      cols[name] = arrow.vectorFromArray(vals.map(v => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v))), new arrow.Utf8());
    }
  }
  return new arrow.Table(cols);
}

async function runOnce(sql: string, tables: Record<string, Record<string, unknown>[]>, limit: number): Promise<BrowserSqlResult> {
  const db = await loadBrowserSql();
  const conn = await db.connect();
  const started = performance.now();
  const files: string[] = [];
  try {
    for (const [name, rows] of Object.entries(tables)) {
      await conn.query(`DROP TABLE IF EXISTS "${name}"`);
      await conn.insertArrowTable(await toArrow(rows), { name, create: true });
    }
    const text = sql.trim().replace(/;\s*$/, '');
    const table = await conn.query(`SELECT * FROM (${text}) AS q LIMIT ${limit + 1}`);
    const total = all_(await conn.query(`SELECT COUNT(*) AS n FROM (${text}) AS q`));
    const columns = table.schema.fields.map(f => f.name);
    const types = table.schema.fields.map(f => sqlType(String(f.type)));
    const all = table.toArray().map(r => {
      const o = r.toJSON() as Record<string, unknown>;
      for (const k of Object.keys(o)) o[k] = plain(o[k]);
      return o;
    });
    return { columns, types, rows: all.slice(0, limit), truncated: all.length > limit, total, ms: Math.round((performance.now() - started) * 10) / 10 };
  } finally {
    for (const name of Object.keys(tables)) await conn.query(`DROP TABLE IF EXISTS "${name}"`).catch(() => undefined);
    await conn.close();
    for (const f of files) await db.dropFile(f).catch(() => undefined);
  }
}

function all_(t: { toArray: () => Array<{ toJSON: () => Record<string, unknown> }> }): number {
  const n = t.toArray()[0]?.toJSON().n;
  return typeof n === 'bigint' ? Number(n) : Number(n ?? 0);
}

/** Arrow type names as DuckDB SQL names, so the browser and the cloud describe columns alike. */
export function sqlType(arrowType: string): string {
  const t = arrowType.toLowerCase();
  if (t === 'utf8' || t === 'largeutf8') return 'VARCHAR';
  if (t === 'float64') return 'DOUBLE';
  if (t === 'float32') return 'FLOAT';
  if (t === 'int64') return 'BIGINT';
  if (t === 'int32') return 'INTEGER';
  if (t === 'int16') return 'SMALLINT';
  if (t === 'int8') return 'TINYINT';
  if (t.startsWith('uint')) return `U${sqlType(t.slice(1))}`;
  if (t === 'bool') return 'BOOLEAN';
  if (t.startsWith('date')) return 'DATE';
  if (t.startsWith('timestamp')) return 'TIMESTAMP';
  if (t.startsWith('decimal')) return 'DECIMAL';
  return arrowType.toUpperCase();
}
