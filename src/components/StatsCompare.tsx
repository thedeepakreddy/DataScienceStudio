/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, MinusCircle, XCircle } from 'lucide-react';
import { Dataset } from '../types';
import { apiFetch } from '../utils/api';
import { useLogRun } from '../contexts/WorkspaceContext';
import { ADJUST_LABELS, AdjustMethod, adjustPValues, formatP } from '../utils/pAdjust';
import Orb from './Orb';
import PinButton from './pins/PinButton';
import { snapshotPin } from './pins/SnapshotBody';
import { Group, Row, RowSelect, Toggle } from './model/theatre/Scenes';
import { EstimateChart, GroupMeans, ShareBars } from './stats/StatCharts';

interface Assumption { name: string; passed: boolean | null; detail: string; pValue?: number }
interface CompareResult {
  test: string;
  family: string;
  statistic: number | null;
  statisticName: string;
  df: number | number[] | null;
  pValue: number | null;
  significant: boolean;
  alpha: number;
  alternative: string;
  rowsUsed: number;
  rowsDropped: number;
  estimate?: { name: string; value: number | null; ci: (number | null)[]; level: number };
  effectSize?: { name: string; value: number | null; magnitude?: string; rSquared?: number; omegaSquared?: number };
  groups?: { name: string; n: number; mean: number | null; sd: number | null; median: number | null }[];
  assumptions: Assumption[];
  nonParametric?: { test: string; statistic?: number | null; statisticName?: string; pValue?: number | null; significant?: boolean; error?: string } | null;
  recommendNonParametric?: boolean;
  postHoc?: { test: string; comparisons: { groups: string[]; difference: number | null; ci: (number | null)[]; pValue: number | null; significant: boolean }[] };
  contingency?: { rows: string[]; columns: string[]; counts: number[][] };
  valueColumn?: string;
  groupColumn?: string;
}

const num = (v: number | null | undefined, digits = 3) =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : Number(v.toPrecision(Math.max(digits, 1))).toLocaleString(undefined, { maximumFractionDigits: 6 });
const short = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3));

/** Plain-language one-line conclusion for a result. */
function headline(r: CompareResult, a: string, b: string): string {
  const what = r.family === 'correlation' ? `a relationship between ${a} and ${b}`
    : r.family === 'categories' ? `a link between ${a} and ${b}`
    : r.family === 'paired' ? `a difference between ${a} and ${b}`
    : `a difference in ${r.valueColumn ?? a} between the ${r.groupColumn ?? b} groups`;
  return r.significant
    ? `There is statistically significant evidence of ${what} (p ${formatP(r.pValue).startsWith('<') ? formatP(r.pValue) : `= ${formatP(r.pValue)}`}).`
    : `No statistically significant evidence of ${what} at the ${r.alpha} level (p = ${formatP(r.pValue)}). This doesn’t prove there is none.`;
}

export interface SessionTest { id: string; label: string; pValue: number }

export default function StatsCompare({ dataset, sessionTests, onTestRun, preset }: {
  dataset: Dataset;
  /** A question to ask straight away (a new `n` asks it again). */
  preset?: { a: string; b: string; n: number };
  sessionTests: SessionTest[];
  onTestRun: (t: SessionTest) => void;
}) {
  const logRun = useLogRun();
  const names = dataset.columns.map(c => c.name);
  const numeric = dataset.columns.filter(c => c.type === 'numeric').map(c => c.name);
  const [colA, setColA] = useState(numeric[0] ?? names[0] ?? '');
  const [colB, setColB] = useState(dataset.columns.find(c => c.type !== 'numeric' && c.distinctCount <= 12)?.name ?? names[1] ?? '');
  const [paired, setPaired] = useState(false);
  const [alternative, setAlternative] = useState<'two-sided' | 'greater' | 'less'>('two-sided');
  const [alpha, setAlpha] = useState(0.05);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ r: CompareResult; a: string; b: string } | null>(null);
  const [adjust, setAdjust] = useState<AdjustMethod>('holm');

  const valid = (v: string) => (names.includes(v) ? v : names[0] ?? '');
  const a = valid(colA);
  const b = valid(colB);
  const bothNumeric = numeric.includes(a) && numeric.includes(b);
  const aSel = a, bSel = b, pairedSel = paired && bothNumeric;
  // A question asked from the Statistics home: bring its answer into view when it arrives.
  const revealNext = useRef(false);
  useEffect(() => {
    if (!result || !revealNext.current) return;
    revealNext.current = false;
    requestAnimationFrame(() => document.querySelector('[role="region"][aria-label="Test result"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [result]);
  useEffect(() => {
    if (!preset) return;
    revealNext.current = true;
    setColA(preset.a); setColB(preset.b); setPaired(false);
    void run(preset.a, preset.b, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const run = async (a = aSel, b = bSel, paired = pairedSel) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/stats/compare', {
        method: 'POST',
        body: JSON.stringify({
          data: dataset.rows.map(r => ({ [a]: r[a], [b]: r[b] })),
          columnA: a, columnB: b, paired, alpha, alternative,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error(body?.error || `The test couldn’t run (HTTP ${res.status}).`);
      setResult({ r: body, a, b });
      const label = `${body.test}: ${a} vs ${b}`;
      if (typeof body.pValue === 'number') onTestRun({ id: crypto.randomUUID(), label, pValue: body.pValue });
      logRun({
        kind: 'hypothesis-test',
        title: label,
        summary: `p = ${formatP(body.pValue)} · ${body.significant ? 'significant' : 'not significant'}${body.effectSize?.value != null ? ` · ${body.effectSize.name} ${short(body.effectSize.value)}` : ''}`,
        status: 'succeeded',
        params: { columnA: a, columnB: b, paired, alpha, alternative },
        result: body,
      });
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
      logRun({ kind: 'hypothesis-test', title: `Test: ${a} vs ${b}`, summary: 'Failed', status: 'failed', error: (err as Error).message });
    } finally {
      setLoading(false);
    }
  };

  const adjusted = sessionTests.length >= 2 ? adjustPValues(sessionTests.map(t => t.pValue), adjust) : [];

  return (
    <div className="space-y-6">
      <section className="space-y-5" data-agent="area-compare">
        <div>
          <p className="text-[13px] font-semibold text-blue">Compare two columns</p>
          <h3 className="mt-1 text-[24px] sm:text-[28px] leading-[1.15] font-bold tracking-[-0.02em] text-label">Is it real, or chance?</h3>
          <p className="mt-2 text-[15px] text-label-2 max-w-2xl">
            Pick two columns. The right test is chosen from their types: numbers against groups compares averages, two number columns are
            correlated, and two category columns are tested for a link. Every answer comes with its size, a confidence range and the
            assumptions behind it.
          </p>
        </div>
        <div className="space-y-5">
          <Group title="Columns">
            <Row label="First column" htmlFor="cmp-a">
              <RowSelect id="cmp-a" data-agent="cmp-a" value={a} onChange={e => setColA(e.target.value)}>
                {names.map(n => <option key={n} value={n}>{n}</option>)}
              </RowSelect>
            </Row>
            <Row label="Second column" htmlFor="cmp-b" last={!bothNumeric}>
              <RowSelect id="cmp-b" data-agent="cmp-b" value={b} onChange={e => setColB(e.target.value)}>
                {names.map(n => <option key={n} value={n}>{n}</option>)}
              </RowSelect>
            </Row>
            {bothNumeric && (
              <Row label="Compare as pairs" sub="Two measurements of the same thing on each row (before / after)" last>
                <Toggle on={paired} onChange={setPaired} label="Compare as pairs" agent="cmp-paired" />
              </Row>
            )}
          </Group>
          <Group title="Test">
            <Row label="Direction" htmlFor="cmp-alt">
              <RowSelect id="cmp-alt" data-agent="cmp-alt" value={alternative} onChange={e => setAlternative(e.target.value as typeof alternative)}>
                <option value="two-sided">Any difference (two-sided)</option>
                <option value="greater">First is greater (one-sided)</option>
                <option value="less">First is smaller (one-sided)</option>
              </RowSelect>
            </Row>
            <Row label="Significance level" htmlFor="cmp-alpha" last>
              <RowSelect id="cmp-alpha" data-agent="cmp-alpha" value={alpha} onChange={e => setAlpha(Number(e.target.value))}>
                <option value={0.01}>0.01 (99% confidence)</option>
                <option value={0.05}>0.05 (95% confidence)</option>
                <option value={0.1}>0.10 (90% confidence)</option>
              </RowSelect>
            </Row>
          </Group>
          <button type="button" data-agent="cmp-run" onClick={() => run()} disabled={loading || !a || !b} aria-busy={loading}
            className="w-full h-[50px] rounded-[14px] bg-label text-canvas text-[17px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-40">
            {loading ? <><Orb state="solving" onAccent label="Running the test" /> Running…</> : 'Run Test'}
          </button>
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-red/10 px-3 py-2.5 text-sm text-red">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
            </p>
          )}
        </div>
      </section>

      {result && <ResultCard r={result.r} a={result.a} b={result.b} />}

      {sessionTests.length >= 2 && (
        <div className="card p-4 sm:p-5 space-y-3">
          <h3 className="card-title">Correct for running several tests</h3>
          <p className="text-sm text-label-2">
            You’ve run {sessionTests.length} tests. The more tests, the more likely one looks significant by chance; adjusted p-values account for that.
          </p>
          <select className="input w-auto" aria-label="Correction method" value={adjust} onChange={e => setAdjust(e.target.value as AdjustMethod)}>
            {(Object.keys(ADJUST_LABELS) as AdjustMethod[]).map(m => <option key={m} value={m}>{ADJUST_LABELS[m]}</option>)}
          </select>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead><tr className="text-left text-xs text-label-2"><th className="py-1.5 pr-4 font-medium">Test</th><th className="py-1.5 pr-4 font-medium">p</th><th className="py-1.5 font-medium">Adjusted p</th></tr></thead>
              <tbody className="divide-y divide-separator">
                {sessionTests.map((t, i) => (
                  <tr key={t.id}>
                    <td className="py-1.5 pr-4 text-label">{t.label}</td>
                    <td className="py-1.5 pr-4 text-label-2">{formatP(t.pValue)}</td>
                    <td className={`py-1.5 font-medium ${adjusted[i] < 0.05 ? 'text-green' : 'text-label-2'}`}>{formatP(adjusted[i])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function AssumptionIcon({ passed }: { passed: boolean | null }) {
  if (passed === true) return <CheckCircle2 className="w-4 h-4 text-green shrink-0" aria-label="Met" />;
  if (passed === false) return <XCircle className="w-4 h-4 text-orange shrink-0" aria-label="Not met" />;
  return <MinusCircle className="w-4 h-4 text-label-3 shrink-0" aria-label="Not checked" />;
}

/** The answer in a few words, as a title. */
function verdictTitle(r: CompareResult): string {
  const kind = r.family === 'correlation' ? 'relationship' : r.family === 'categories' ? 'link' : 'difference';
  return r.significant ? `Yes, a real ${kind}.` : `No clear ${kind}.`;
}

function ResultCard({ r, a, b }: { r: CompareResult; a: string; b: string }) {
  const df = Array.isArray(r.df) ? r.df.map(x => short(x)).join(', ') : short(r.df as number);
  const stats: [string, string][] = [
    ['Test', r.test],
    [`${r.statisticName}${r.df !== null ? ` (df ${df})` : ''}`, short(r.statistic)],
    ['p-value', formatP(r.pValue)],
  ];
  if (r.effectSize) stats.push([r.effectSize.name, `${short(r.effectSize.value)}${r.effectSize.magnitude && r.effectSize.magnitude !== 'unknown' ? ` (${r.effectSize.magnitude})` : ''}`]);
  const est = r.estimate;
  const hasRange = est && est.value != null && est.ci[0] != null && est.ci[1] != null;
  const unit = r.family === 'correlation' ? 'relationship' : r.family === 'categories' ? 'link' : 'difference';
  return (
    <div className="space-y-5 animate-fade-in" role="region" aria-label="Test result">
      <div className="card p-5 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1 min-w-[16rem]">
            <p className={`text-[13px] font-semibold ${r.significant ? 'text-green' : 'text-label-2'}`}>{r.test} · p {formatP(r.pValue).startsWith('<') ? formatP(r.pValue) : `= ${formatP(r.pValue)}`}</p>
            <h3 className="mt-1 text-[28px] sm:text-[34px] leading-[1.1] font-bold tracking-[-0.02em] text-label">{verdictTitle(r)}</h3>
            <p className="mt-2 text-[16px] text-label-2 max-w-3xl">{headline(r, a, b)}</p>
          </div>
          <PinButton agent="pin-stats-compare" pin={snapshotPin('Statistics · Compare two columns', `${a} vs ${b}`, headline(r, a, b), {
            stats: [...stats, ...(r.estimate ? [[r.estimate.name, num(r.estimate.value, 4)] as [string, string]] : [])],
            table: r.groups?.length ? { columns: ['Group', 'Rows', 'Mean', 'Std. dev.', 'Median'], rows: r.groups.map(g => [g.name, g.n, num(g.mean, 4), num(g.sd, 4), num(g.median, 4)]) }
              : r.contingency ? { columns: ['', ...r.contingency.columns], rows: r.contingency.rows.map((row, i) => [row, ...r.contingency!.counts[i]]) } : undefined,
            note: `${r.rowsUsed.toLocaleString()} rows used.`,
          })} />
        </div>
        {hasRange && <EstimateChart name={est!.name} value={est!.value as number} lo={est!.ci[0] as number} hi={est!.ci[1] as number} level={est!.level} significant={r.significant} unitLabel={unit} />}
        {r.contingency && <ShareBars rows={r.contingency.rows} columns={r.contingency.columns} counts={r.contingency.counts} rowName={a} columnName={b} />}
        {r.groups && r.groups.length > 0 && r.family !== 'correlation' && r.family !== 'paired' && <GroupMeans groups={r.groups} valueName={r.valueColumn ?? a} />}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <Group title="The numbers" footer={<>{r.rowsUsed.toLocaleString()} rows used{r.rowsDropped ? `; ${r.rowsDropped.toLocaleString()} skipped because a value was missing` : ''}.{r.alternative !== 'two-sided' && ` One-sided test (${r.alternative}).`}</>}>
          {stats.map(([k, v], i) => (
            <Row key={k} label={k} last={i === stats.length - 1 && !est}><span className="text-[15px] text-label-2 tabular-nums text-right">{v}</span></Row>
          ))}
          {est && <Row label={est.name} sub={est.ci[0] !== null ? `${Math.round(est.level * 100)}% confidence interval ${num(est.ci[0], 4)} to ${num(est.ci[1], 4)}` : undefined} last><span className="text-[15px] text-label-2 tabular-nums">{num(est.value, 4)}</span></Row>}
        </Group>
        <Group title="Assumptions" footer={r.nonParametric && !r.nonParametric.error && r.recommendNonParametric ? 'An assumption isn’t met, so the test below, which doesn’t rely on it, is the safer one to report.' : undefined}>
          {r.assumptions.map((x, i) => (
            <Row key={x.name} label={<span className="flex items-center gap-2"><AssumptionIcon passed={x.passed} />{x.name}</span>} sub={x.detail} last={i === r.assumptions.length - 1 && !(r.nonParametric && !r.nonParametric.error)} />
          ))}
          {r.nonParametric && !r.nonParametric.error && (
            <Row last label={<span className={r.recommendNonParametric ? 'text-orange' : ''}>{r.recommendNonParametric ? 'Use instead: ' : 'Check: '}{r.nonParametric.test}</span>}
              sub={`${r.nonParametric.statisticName ?? 'statistic'} = ${short(r.nonParametric.statistic)}, p = ${formatP(r.nonParametric.pValue)} (${r.nonParametric.significant ? 'significant' : 'not significant'})`} />
          )}
        </Group>
      </div>

      {r.groups && r.groups.length > 0 && (
        <Group title="Per group">
          <div className="overflow-x-auto px-4 py-2">
            <table className="w-full text-[15px] tabular-nums">
              <thead><tr className="text-left text-[13px] text-label-2">{['Group', 'Rows', 'Mean', 'Std. dev.', 'Median'].map(h => <th key={h} className="py-1.5 pr-4 font-normal">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-separator">
                {r.groups.map(g => (
                  <tr key={g.name}>
                    <td className="py-2 pr-4 text-label">{g.name}</td>
                    <td className="py-2 pr-4 text-label-2">{g.n.toLocaleString()}</td>
                    <td className="py-2 pr-4 text-label-2">{num(g.mean, 4)}</td>
                    <td className="py-2 pr-4 text-label-2">{num(g.sd, 4)}</td>
                    <td className="py-2 text-label-2">{num(g.median, 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      )}

      {r.contingency && (
        <Group title="Counts">
          <div className="overflow-x-auto px-4 py-2">
            <table className="text-[15px] tabular-nums">
              <thead><tr><th />{r.contingency.columns.map(c => <th key={c} className="px-3 py-1.5 text-[13px] font-normal text-label-2 text-right">{c}</th>)}</tr></thead>
              <tbody>
                {r.contingency.rows.map((row, i) => (
                  <tr key={row}><th className="pr-3 py-1.5 text-left text-[13px] font-normal text-label-2">{row}</th>{r.contingency!.counts[i].map((n, j) => <td key={j} className="px-3 py-1.5 text-right text-label">{n}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      )}

      {r.postHoc && r.postHoc.comparisons.length > 0 && (
        <Group title={`Which groups differ (${r.postHoc.test})`}>
          <div className="overflow-x-auto px-4 py-2">
            <table className="w-full text-[15px] tabular-nums">
              <thead><tr className="text-left text-[13px] text-label-2">{['Groups', 'Difference', 'Confidence interval', 'Adjusted p'].map(h => <th key={h} className="py-1.5 pr-4 font-normal">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-separator">
                {r.postHoc.comparisons.map(c => (
                  <tr key={c.groups.join('|')}>
                    <td className="py-2 pr-4 text-label">{c.groups[0]} − {c.groups[1]}</td>
                    <td className="py-2 pr-4 text-label-2">{num(c.difference, 4)}</td>
                    <td className="py-2 pr-4 text-label-2">{num(c.ci[0], 4)} to {num(c.ci[1], 4)}</td>
                    <td className={`py-2 ${c.significant ? 'text-green font-medium' : 'text-label-2'}`}>{formatP(c.pValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      )}
    </div>
  );
}
