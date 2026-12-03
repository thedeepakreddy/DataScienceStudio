/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// How a snapshot pin looks on the dashboard: its numbers, bars, line and table, exactly as pinned.
import React from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SnapshotResult } from '../../utils/workspaceStore';
import { DataTable } from '../stats/methodKit';
import { Bars } from '../model/charts';

const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

export default function SnapshotBody({ result }: { result: SnapshotResult }) {
  const r = result ?? {};
  return (
    <div className="space-y-4">
      {r.stats && r.stats.length > 0 && (
        // Fits any card width: as many columns as there is room for.
        <dl className="grid gap-px bg-separator rounded-xl overflow-hidden" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
          {r.stats.map(([k, v]) => (
            <div key={k} className="bg-surface px-3.5 py-2.5 min-w-0">
              <dt className="text-xs text-label-2 truncate" title={k}>{k}</dt>
              <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-label truncate" title={v}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {r.bars && r.bars.length > 0 && <Bars rows={r.bars} format={r.barsFormat === 'percent' ? v => `${(v * 100).toFixed(1)} %` : undefined} />}
      {r.line && r.line.x.length > 1 && (
        <div className="h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={r.line.x.map((x, i) => Object.fromEntries([['x', x], ...r.line!.series.map(s => [s.name, s.values[i]])]))}>
              <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="2 3" vertical={false} />
              <XAxis dataKey="x" tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} minTickGap={24} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} width={44} />
              <Tooltip />
              {r.line.series.map((s, i) => <Line key={s.name} dataKey={s.name} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {r.table && r.table.rows.length > 0 && (
        <DataTable limit={12} columns={r.table.columns.map((c, i) => ({ key: String(i), label: c }))}
          rows={r.table.rows.map(row => Object.fromEntries(row.map((v, i) => [String(i), v])))} />
      )}
      {r.text && r.text.length > 0 && <ul className="space-y-1.5 text-sm text-label list-disc pl-5">{r.text.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      {r.note && <p className="text-xs text-label-3">{r.note}</p>}
    </div>
  );
}

/** Builds a snapshot pin for PinButton: `source` names where it came from (e.g. "Statistics · Compare two columns"). */
export function snapshotPin(source: string, title: string, headline: string, result: SnapshotResult) {
  return { title, headline, view: { kind: 'snapshot' as const, source }, capability: 'studio.snapshot', params: {}, result };
}
