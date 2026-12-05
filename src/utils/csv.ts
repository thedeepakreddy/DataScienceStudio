/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The one CSV writer (RFC 4180) for every download and upload: tables, notebooks, reports, the
// copy of the data sent to the engine. Values round-trip through the studio's importer and pandas:
// 0 and false are written as 0 and false (never blanks); an empty or missing cell is an empty
// field; a field with a comma, quote, CR or LF, or leading/trailing spaces, is quoted with quotes
// doubled; dates are ISO 8601; objects are JSON. Values are written exactly, never changed (no
// prefixes against spreadsheet formulas), because these files are data to be read back.

/** One field. */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (v instanceof Date) s = Number.isNaN(v.getTime()) ? '' : v.toISOString();
  else if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'object') s = JSON.stringify(v);
  else s = String(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows as CSV: a header row, then one line per row (columns in the given order), CRLF-free, ending in a newline. */
export function toCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const lines = [columns.map(csvField).join(',')];
  for (const r of rows) lines.push(columns.map(c => csvField(r[c])).join(','));
  return lines.join('\n') + '\n';
}
