/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import type { NotebookPinResult } from '../../notebook/pins';
import { DataTable } from '../stats/methodKit';

/** A pinned notebook result: its charts, tables, values and text, drawn natively (so it prints in the PDF). */
export default function NotebookPinBody({ result }: { result: NotebookPinResult }) {
  if (!result?.outputs?.length) return <p className="text-sm text-label-2">The cell showed nothing to pin when it last ran.</p>;
  return (
    <div className="space-y-3">
      {result.outputs.map((o, i) => o.kind === 'image'
        ? <img key={i} alt="Chart from a notebook cell" className="max-w-full h-auto rounded-lg" style={o.width ? { width: o.width } : undefined} src={`data:${o.mime};base64,${o.data}`} />
        : o.kind === 'table'
          ? (
            <div key={i}>
              <DataTable limit={20} rows={o.rows} columns={o.columns.map(c => ({ key: c, label: c }))} />
              {o.total && o.total > 20 ? <p className="text-xs text-label-3 mt-1">First 20 of {o.total.toLocaleString()} rows.</p> : null}
            </div>
          )
          : o.kind === 'value'
            ? (
              <div key={i} className="space-y-1">
                {o.label && <p className="font-mono text-[12px] text-label-2 truncate">{o.label}</p>}
                <p className="font-display font-semibold text-[40px] leading-none tracking-tight text-label tabular-nums break-words">{o.value}</p>
              </div>
            )
            : <pre key={i} className="whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed text-label max-h-60 overflow-auto">{o.text}</pre>)}
    </div>
  );
}
