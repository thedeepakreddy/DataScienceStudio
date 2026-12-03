/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useState } from 'react';
import { History, Plus, X } from 'lucide-react';
import { engine, type CatalogHistory } from '../../engine/client';
import { changesAsCode, replayable, studioStep, where } from '../../notebook/whatChanged';
import Orb from '../Orb';

const PRIMARY = 'btn btn-sm bg-label text-canvas hover:opacity-90';

/**
 * What happened to a table between two versions: each step, where and by whom it was made,
 * and its code (studio steps in the notebook's language). In the Jupyter Notebook,
 * "Insert as a cell" adds code that rebuilds the newer version from the older one.
 */
export default function WhatChanged({ name, from, to, language, onInsert, onClose }: {
  name: string; from: number | null; to?: number; language: 'python' | 'r' | 'sql';
  onInsert?: (code: string) => void; onClose: () => void;
}) {
  const [h, setH] = useState<CatalogHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    engine.catalog.history(name, from, to).then(r => { if (live) setH(r); }).catch(err => { if (live) setError((err as Error).message); });
    return () => { live = false; };
  }, [name, from, to]);

  const codeLang = language === 'sql' ? 'python' : language;
  const asCell = h && language !== 'sql' ? changesAsCode(h, language) : null;

  return (
    <section className="card !rounded-[18px] p-5 space-y-4" aria-label={`What changed in ${name}`} data-agent="notebook-what-changed">
      <div className="flex flex-wrap items-center gap-3">
        <History className="w-4 h-4 text-blue" />
        <p className="flex-1 font-display font-semibold text-[19px] text-label">
          What changed in {name}{h ? <span className="text-label-2 font-normal">{h.from ? ` · v${h.from} → v${h.to}` : ` · up to v${h.to}`}</span> : null}
        </p>
        {asCell && onInsert && (
          <button type="button" className={PRIMARY} data-agent="notebook-insert-changes" onClick={() => onInsert(asCell.code)}>
            <Plus className="w-3.5 h-3.5" /> Insert as a cell
          </button>
        )}
        <button type="button" className="btn btn-icon w-8 h-8" aria-label="Close" onClick={onClose}><X className="w-4 h-4" /></button>
      </div>
      {!h && !error && <p className="text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Loading…</p>}
      {error && <p className="text-sm text-red">{error}</p>}
      {h && h.undone.length > 0 && (
        <p className="text-sm text-orange">Undone on the way: {h.undone.map(u => `v${u.version} “${u.label}”`).join(', ')}.</p>
      )}
      {h && h.steps.length === 0 && <p className="text-sm text-label-2">Nothing changed.</p>}
      <ol className="space-y-3">
        {h?.steps.map(v => {
          const code = replayable(v, codeLang) ?? v.code ?? null;
          const lang = replayable(v, codeLang) ? codeLang : v.codeLanguage;
          return (
            <li key={v.version} className="rounded-[14px] bg-well p-3.5 space-y-2">
              <p className="text-sm text-label flex flex-wrap items-center gap-x-2">
                <span className="inline-flex items-center h-[22px] px-2.5 rounded-full bg-blue/10 text-blue text-xs font-semibold">v{v.version}</span>
                <span className="font-medium">{v.label || 'Saved'}</span>
                <span className="text-label-2">· {where(v)}{v.actor ? ` · ${v.actor}` : ''}{v.rows != null ? ` · ${v.rows.toLocaleString()} rows` : ''}</span>
              </p>
              {code
                ? (
                  <div className="rounded-xl bg-raised overflow-hidden">
                    <span className="block px-3 pt-2 text-[11px] font-semibold tracking-[0.08em] text-label-3">
                      {(lang ?? 'code').toUpperCase()}{studioStep(v) ? ' · REPLAYS THIS STEP' : ''}
                    </span>
                    <pre className="px-3 pb-2.5 pt-1 font-mono text-[12.5px] leading-relaxed text-label whitespace-pre-wrap">{code}</pre>
                  </div>
                )
                : <p className="text-xs text-label-2">No code was recorded for this version (an import, or a change made outside a step).</p>}
            </li>
          );
        })}
      </ol>
      {asCell && (asCell.loaded > 0) && (
        <p className="text-xs text-label-2">
          {asCell.replayed} step{asCell.replayed === 1 ? '' : 's'} replay as code; {asCell.loaded} load the version {asCell.loaded === 1 ? 'it' : 'they'} saved,
          because {asCell.loaded === 1 ? 'that step' : 'those steps'} depended on something else (an import, SQL, or another notebook’s variables).
        </p>
      )}
    </section>
  );
}
