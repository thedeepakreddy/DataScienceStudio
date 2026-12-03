/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Dataset } from '../types';
import { apiFetch } from '../utils/api';
import { useLogRun } from '../contexts/WorkspaceContext';
import { isIdentifierColumn } from '../utils/csvParser';
import { formatP } from '../utils/pAdjust';
import Orb from './Orb';
import PinButton from './pins/PinButton';
import { snapshotPin } from './pins/SnapshotBody';
import { Group, Row, RowSelect } from './model/theatre/Scenes';
import { EffectRows } from './stats/StatCharts';

interface Coef {
  term: string; estimate: number | null; se: number | null; statistic: number | null; pValue: number | null;
  ci: (number | null)[]; significant: boolean; oddsRatio?: number | null; oddsRatioCi?: (number | null)[];
}
interface RegressionResult {
  kind: 'linear' | 'logistic'; outcome: string; n: number; alpha: number;
  coefficients: Coef[];
  fit: Record<string, number | null | number[]>;
  assumptions: { name: string; passed: boolean; detail: string }[];
  notes: string[];
}

const fmt = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(3) : v.toPrecision(3);

/** Linear or logistic regression: how each predictor relates to an outcome, holding the others fixed. */
export default function StatsRegression({ dataset, preset }: { dataset: Dataset; /** A question to ask straight away (a new `n` asks it again). */ preset?: { outcome: string; predictors: string[]; n: number } }) {
  const logRun = useLogRun();
  const names = dataset.columns.map(c => c.name);
  const [outcome, setOutcome] = useState(dataset.columns.find(c => c.type === 'numeric')?.name ?? names[0] ?? '');
  const [kind, setKind] = useState<'auto' | 'linear' | 'logistic'>('auto');
  const usable = dataset.columns.filter(c => !isIdentifierColumn(c, dataset.rowCount) && c.type !== 'datetime');
  const [predictors, setPredictors] = useState<string[]>(() => usable.filter(c => c.name !== outcome).slice(0, 3).map(c => c.name));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegressionResult | null>(null);

  const outcomeCol = dataset.columns.find(c => c.name === outcome);
  const resolvedKind = kind !== 'auto' ? kind : outcomeCol?.type === 'numeric' && (outcomeCol.distinctCount ?? 3) > 2 ? 'linear' : 'logistic';
  const chosen = predictors.filter(p => p !== outcome && names.includes(p));

  const run = async (o = outcome, preds = chosen, k: 'linear' | 'logistic' = resolvedKind) => {
    const outcome = o, chosen = preds, resolvedKind = k;
    setLoading(true);
    setError(null);
    try {
      const cols = [outcome, ...chosen];
      const res = await apiFetch('/api/stats/regression', {
        method: 'POST',
        body: JSON.stringify({
          data: dataset.rows.map(r => Object.fromEntries(cols.map(c => [c, r[c]]))),
          outcome, predictors: chosen, kind: resolvedKind,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error(body?.error || `The regression couldn’t run (HTTP ${res.status}).`);
      setResult(body);
      const fitText = body.kind === 'linear' ? `R² ${fmt(body.fit.rSquared)}` : `pseudo R² ${fmt(body.fit.pseudoRSquared)}`;
      logRun({ kind: 'regression', title: `${body.kind === 'linear' ? 'Linear' : 'Logistic'} regression of ${outcome}`, summary: `${fitText} · ${body.n} rows`, status: 'succeeded', params: { outcome, predictors: chosen, kind: resolvedKind }, result: body });
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // A question asked from the Statistics home: bring its answer into view when it arrives.
  const revealNext = useRef(false);
  useEffect(() => {
    if (!result || !revealNext.current) return;
    revealNext.current = false;
    requestAnimationFrame(() => document.querySelector('[role="region"][aria-label="Regression result"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [result]);
  useEffect(() => {
    if (!preset) return;
    revealNext.current = true;
    const col = dataset.columns.find(c => c.name === preset.outcome);
    setOutcome(preset.outcome); setPredictors(preset.predictors); setKind('auto');
    void run(preset.outcome, preset.predictors, col?.type === 'numeric' && (col.distinctCount ?? 3) > 2 ? 'linear' : 'logistic');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  return (
    <div className="space-y-6">
      <div>
        <div className="space-y-5" data-agent="area-regression">
          <div>
            <p className="text-[13px] font-semibold text-blue">Linear / logistic regression</p>
            <h3 className="mt-1 text-[24px] sm:text-[28px] leading-[1.15] font-bold tracking-[-0.02em] text-label">What moves the outcome?</h3>
            <p className="mt-2 text-[15px] text-label-2 max-w-2xl">
              See how each column relates to an outcome while the others are held fixed. A number outcome uses linear regression;
              a yes/no outcome uses logistic regression. Text columns are compared against their first category.
            </p>
          </div>
          <div className="space-y-5">
            <Group title="Model">
              <Row label="Outcome" htmlFor="reg-outcome">
                <RowSelect id="reg-outcome" data-agent="reg-outcome" value={outcome} onChange={e => setOutcome(e.target.value)}>
                  {names.map(n => <option key={n} value={n}>{n}</option>)}
                </RowSelect>
              </Row>
              <Row label="Kind" htmlFor="reg-kind" last>
                <RowSelect id="reg-kind" data-agent="reg-kind" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
                  <option value="auto">Automatic ({resolvedKind})</option>
                  <option value="linear">Linear (number outcome)</option>
                  <option value="logistic">Logistic (yes/no outcome)</option>
                </RowSelect>
              </Row>
            </Group>
            <Group title="Columns that might explain it" footer={`${chosen.length} chosen`}>
              {usable.filter(c => c.name !== outcome).map((c, i, all) => (
                <label key={c.name} className="flex items-center gap-3 pl-4 cursor-pointer hover:bg-fill/40">
                  <span className="flex-1 flex items-center justify-between gap-3 py-3 pr-4" style={{ boxShadow: i < all.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                    <span className="text-[15px] text-label">{c.name}</span>
                    <input type="checkbox" className="w-5 h-5 accent-[var(--color-blue,#007aff)]" data-agent={`reg-pred-${c.name}`} checked={predictors.includes(c.name)}
                      onChange={e => setPredictors(e.target.checked ? [...predictors, c.name] : predictors.filter(p => p !== c.name))} />
                  </span>
                </label>
              ))}
            </Group>
        <button type="button" data-agent="reg-run" onClick={() => run()} disabled={loading || chosen.length === 0} aria-busy={loading}
          className="w-full h-[50px] rounded-[14px] bg-label text-canvas text-[17px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-40">
          {loading ? <><Orb state="solving" onAccent label="Fitting the model" /> Fitting…</> : 'Run Regression'}
        </button>
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red/10 px-3 py-2.5 text-sm text-red">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
          </p>
        )}
          </div>
        </div>
      </div>

      {result && (
        <div className="card p-4 sm:p-5 space-y-5 animate-fade-in" role="region" aria-label="Regression result">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex-1 min-w-[16rem]">
              {(() => {
                const sig = result.coefficients.filter(c => c.term !== '(Intercept)' && c.significant).map(c => c.term);
                const p = (result.kind === 'linear' ? result.fit.fPValue : result.fit.lrPValue) as number;
                return <>
                  <p className={`text-[13px] font-semibold ${sig.length ? 'text-green' : 'text-label-2'}`}>{result.kind === 'linear' ? 'Linear' : 'Logistic'} regression · model p {formatP(p).startsWith('<') ? formatP(p) : `= ${formatP(p)}`}</p>
                  <h3 className="mt-1 text-[28px] sm:text-[34px] leading-[1.1] font-bold tracking-[-0.02em] text-label">{sig.length ? `${sig.slice(0, 3).join(', ')}${sig.length > 3 ? ` and ${sig.length - 3} more` : ''} ${sig.length === 1 ? 'moves' : 'move'} ${result.outcome}.` : `Nothing clearly moves ${result.outcome}.`}</h3>
                  <p className="mt-2 text-[16px] text-label-2 max-w-3xl">{result.kind === 'linear' ? `Together the columns explain ${((result.fit.rSquared as number) * 100).toFixed(1)} % of its variation, on ${result.n.toLocaleString()} rows.` : `Right ${((result.fit.accuracy as number) * 100).toFixed(1)} % of the time at a 0.5 cut-off; always guessing the common answer is right ${((result.fit.baseRate as number) * 100).toFixed(1)} %.`}</p>
                </>;
              })()}
            </div>
            <PinButton agent="pin-stats-regression" pin={snapshotPin('Statistics · Regression', `${result.kind === 'linear' ? 'Linear' : 'Logistic'} regression of ${result.outcome ?? 'the outcome'}`,
              result.kind === 'linear' ? `Explains ${((result.fit.rSquared as number) * 100).toFixed(1)} % of the variation (R²), on ${result.n.toLocaleString()} rows.` : `Right ${((result.fit.accuracy as number) * 100).toFixed(1)} % of the time at 0.5, on ${result.n.toLocaleString()} rows.`, {
              stats: result.kind === 'linear'
                ? [['R²', fmt(result.fit.rSquared as number)], ['Adjusted R²', fmt(result.fit.adjRSquared as number)], ['Model p-value', formatP(result.fit.fPValue as number)], ['Rows', result.n.toLocaleString()]]
                : [['Pseudo R²', fmt(result.fit.pseudoRSquared as number)], ['Model p-value', formatP(result.fit.lrPValue as number)], ['Accuracy at 0.5', `${((result.fit.accuracy as number) * 100).toFixed(1)}%`], ['Rows', result.n.toLocaleString()]],
              table: { columns: ['Term', 'Estimate', 'CI low', 'CI high', 'p-value'], rows: result.coefficients.map(c => [c.term, fmt(c.estimate), fmt(c.ci[0]), fmt(c.ci[1]), formatP(c.pValue)]) },
            })} />
          </div>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-separator rounded-xl overflow-hidden">
            {(result.kind === 'linear'
              ? [['R²', fmt(result.fit.rSquared as number)], ['Adjusted R²', fmt(result.fit.adjRSquared as number)], ['Model p-value (F test)', formatP(result.fit.fPValue as number)], ['Rows', result.n.toLocaleString()]]
              : [['Pseudo R² (McFadden)', fmt(result.fit.pseudoRSquared as number)], ['Model p-value (LR test)', formatP(result.fit.lrPValue as number)], ['Accuracy at 0.5', `${((result.fit.accuracy as number) * 100).toFixed(1)}%`], ['Always guessing the common answer', `${((result.fit.baseRate as number) * 100).toFixed(1)}%`]]
            ).map(([k, v]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <dt className="text-xs text-label-2">{k}</dt>
                <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-label">{v}</dd>
              </div>
            ))}
          </dl>
          <EffectRows
            noEffect={result.kind === 'logistic' ? 0 : 0}
            unitNote={result.kind === 'linear' ? `How much ${result.outcome} changes for one unit more of each column, others held fixed.` : 'Each column’s effect on the log-odds (the label is the odds ratio), others held fixed.'}
            terms={result.coefficients.filter(c => c.term !== '(Intercept)' && c.estimate != null && c.ci[0] != null && c.ci[1] != null).map(c => ({
              name: c.term, value: c.estimate as number, lo: c.ci[0] as number, hi: c.ci[1] as number, significant: c.significant,
              label: result.kind === 'logistic' && c.oddsRatio != null ? `×${fmt(c.oddsRatio)}` : fmt(c.estimate),
            }))} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-label-2">
                  {['Term', 'Estimate', `${Math.round((1 - result.alpha) * 100)}% CI`, ...(result.kind === 'logistic' ? ['Odds ratio'] : []), 'p-value'].map(h => <th key={h} className="py-1.5 pr-4 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {result.coefficients.map(c => (
                  <tr key={c.term}>
                    <td className="py-1.5 pr-4 text-label">{c.term}</td>
                    <td className="py-1.5 pr-4 text-label-2">{fmt(c.estimate)}</td>
                    <td className="py-1.5 pr-4 text-label-2">{fmt(c.ci[0])} to {fmt(c.ci[1])}</td>
                    {result.kind === 'logistic' && <td className="py-1.5 pr-4 text-label-2">{c.term === '(Intercept)' ? '—' : fmt(c.oddsRatio)}</td>}
                    <td className={`py-1.5 ${c.significant && c.term !== '(Intercept)' ? 'text-green font-medium' : 'text-label-2'}`}>{formatP(c.pValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-label-2 leading-relaxed">
            {result.kind === 'linear'
              ? `Each estimate is how much ${result.outcome} changes for one unit more of that column, with the others held fixed.`
              : `An odds ratio above 1 means higher odds of the outcome; below 1, lower odds — with the other columns held fixed.`}
            {' '}Green p-values are significant at {result.alpha}. Relationships here are associations, not proof of cause.
          </p>
          {[...result.notes, ...result.assumptions.map(a => `${a.name}: ${a.detail}`)].map(n => (
            <p key={n} className="text-xs text-label-3">{n}</p>
          ))}
        </div>
      )}
    </div>
  );
}
