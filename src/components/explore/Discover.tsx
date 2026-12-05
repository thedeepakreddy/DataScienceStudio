/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Explore's Discover view: what stands out, every column up close, and how columns relate. Every
// chart is drawn from the rows (see explore.ts); nothing is estimated by AI.
import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Calendar, Hash, ToggleLeft, Type } from 'lucide-react';
import type { Dataset } from '../../types';
import { useDark } from '../import/studioGlass';
import { useWidth } from '../stats/StatCharts';
import { SF, SF_ROUNDED, ink, niceTicks, sys } from '../model/theatre/apple';
import PinButton from '../pins/PinButton';
import { snapshotPin } from '../pins/SnapshotBody';
import { correlations, distribution, findings, fmt, frequencies, groupMeans, numberColumns, pearson, points, timeline, trend, values, type Distribution, type Finding } from './explore';

const TYPE_ICON: Record<string, React.ElementType> = { numeric: Hash, categorical: Type, boolean: ToggleLeft, datetime: Calendar };
const KIND: Record<string, string> = { numeric: 'Number', categorical: 'Category', boolean: 'Yes / no', datetime: 'Date' };

// ------------------------------------------------------------------ charts
/** A histogram: the median as a rule with a capsule, the average dashed, the unusual zone shaded. */
function Histogram({ dist, height = 220, mini = false, markOutliers = !mini }: { dist: Distribution; height?: number; mini?: boolean; markOutliers?: boolean }) {
  const dark = useDark(), c = ink(dark), blue = sys('blue', dark), orange = sys('orange', dark);
  const [ref, W] = useWidth(mini ? 260 : 640);
  const L = mini ? 0 : 6, R = mini ? 0 : 46, T = mini ? 4 : 30, B = mini ? 4 : 26, H = height;
  const maxC = Math.max(...dist.bins.map(b => b.count), 1);
  const ticks = mini ? [] : niceTicks(0, maxC, 3);
  const X = (v: number) => L + ((v - dist.min) / (dist.max - dist.min || 1)) * (W - L - R);
  const Y = (cnt: number) => T + (1 - cnt / (ticks.length ? Math.max(maxC, ticks[ticks.length - 1]) : maxC)) * (H - T - B);
  const bw = (W - L - R) / dist.bins.length;
  const xt = mini ? [] : niceTicks(dist.min, dist.max, Math.max(3, Math.floor(W / 120))).filter(v => v >= dist.min && v <= dist.max);
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className="w-full">
      <svg width={W} height={H} className="block overflow-visible" role="img" aria-label={`Distribution: median ${fmt(dist.median)}, from ${fmt(dist.min)} to ${fmt(dist.max)}`} style={{ fontFamily: SF }}>
        {!mini && dist.outliers > 0 && (<>
          {dist.low > dist.min && <rect x={L} y={T} width={Math.max(0, X(dist.low) - L)} height={H - T - B} fill={orange} opacity={0.08} />}
          {dist.high < dist.max && <rect x={X(dist.high)} y={T} width={Math.max(0, W - R - X(dist.high))} height={H - T - B} fill={orange} opacity={0.08} />}
        </>)}
        {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke={c.grid} strokeDasharray="2 3" /><text x={W - R + 8} y={Y(t) + 4} fontSize={11} fill={c.secondary}>{t}</text></g>)}
        {dist.bins.map((b, i) => {
          const h = (H - T - B) - (Y(b.count) - T);
          const out = markOutliers && dist.outliers > 0 && (b.to <= dist.low || b.from >= dist.high);
          return <motion.rect key={i} x={L + i * bw + 1} width={Math.max(1, bw - 2)} rx={Math.min(3, bw / 4)} fill={out ? orange : mini && markOutliers ? 'rgba(142,142,147,0.45)' : blue} opacity={mini ? 0.9 : 0.9}
            initial={{ y: H - B, height: 0 }} animate={{ y: Y(b.count), height: Math.max(0, h) }} transition={{ duration: 0.5, delay: i * 0.012, ease: [0.25, 0.1, 0.25, 1] }} />;
        })}
        {!mini && (<>
          <line x1={X(dist.mean)} x2={X(dist.mean)} y1={T} y2={H - B} stroke={c.label} strokeOpacity={0.45} strokeDasharray="3 3" />
          <line x1={X(dist.median)} x2={X(dist.median)} y1={T - 6} y2={H - B} stroke={c.label} strokeWidth={1.5} />
          {(() => { const t = `Median ${fmt(dist.median)}`, w = t.length * 6.6 + 18, x = Math.max(L + w / 2, Math.min(W - R - w / 2, X(dist.median))); return <g><rect x={x - w / 2} y={T - 28} width={w} height={20} rx={10} fill={c.label} /><text x={x} y={T - 14} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={dark ? '#000' : '#fff'}>{t}</text></g>; })()}
          {xt.map(v => <text key={v} x={X(v)} y={H - 7} textAnchor="middle" fontSize={11} fill={c.secondary}>{fmt(v)}</text>)}
        </>)}
      </svg>
    </div>
  );
}

/** A scatter plot with its least-squares line. */
function Scatter({ d, a, b, height = 300, mini = false }: { d: Dataset; a: string; b: string; height?: number; mini?: boolean }) {
  const dark = useDark(), c = ink(dark), blue = sys('blue', dark);
  const [ref, W] = useWidth(mini ? 260 : 640);
  const pts = useMemo(() => points(d, a, b, mini ? 160 : 600), [d, a, b, mini]);
  const line = useMemo(() => trend(d, a, b), [d, a, b]);
  if (pts.length < 3) return <p className="text-[13px] text-label-2">Not enough rows with both values.</p>;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)], [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const L = mini ? 2 : 8, R = mini ? 2 : 52, T = mini ? 4 : 10, B = mini ? 4 : 26, H = height;
  const X = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const yt = mini ? [] : niceTicks(y0, y1, 4).filter(v => v >= y0 && v <= y1), xt = mini ? [] : niceTicks(x0, x1, Math.max(3, Math.floor(W / 120))).filter(v => v >= x0 && v <= x1);
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className="w-full">
      <svg width={W} height={H} className="block overflow-visible" role="img" aria-label={`${b} against ${a}`} style={{ fontFamily: SF }}>
        {yt.map(v => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={c.grid} strokeDasharray="2 3" /><text x={W - R + 8} y={Y(v) + 4} fontSize={11} fill={c.secondary}>{fmt(v)}</text></g>)}
        {xt.map(v => <text key={v} x={X(v)} y={H - 7} textAnchor="middle" fontSize={11} fill={c.secondary}>{fmt(v)}</text>)}
        {pts.map((p, i) => <motion.circle key={i} cx={X(p.x)} cy={Y(p.y)} r={mini ? 2.4 : 3.6} fill={blue} fillOpacity={0.55} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(0.6, i * 0.002) }} />)}
        {line && <motion.line x1={X(x0)} y1={Y(line.slope * x0 + line.intercept)} x2={X(x1)} y2={Y(line.slope * x1 + line.intercept)} stroke={c.label} strokeWidth={mini ? 1.5 : 2} strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, delay: 0.3 }} />}
      </svg>
    </div>
  );
}

function ShareBar({ share, colour }: { share: number; colour: string }) {
  return <span className="block h-3 rounded-full bg-fill overflow-hidden"><motion.span className="block h-full rounded-full" style={{ background: colour }} initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 0.7 }} /></span>;
}

// ------------------------------------------------------------------ the view
const SAMPLE = 20_000;

export default function Discover({ dataset: full }: { dataset: Dataset }) {
  const dark = useDark();
  // Very large tables: charts and findings use an evenly spaced sample, so the page stays instant.
  const dataset = useMemo<Dataset>(() => {
    if (full.rows.length <= SAMPLE) return full;
    const step = full.rows.length / SAMPLE;
    return { ...full, rows: Array.from({ length: SAMPLE }, (_, i) => full.rows[Math.floor(i * step)]) };
  }, [full]);
  const sampled = dataset !== full;
  const found = useMemo(() => findings(dataset), [dataset]);
  const pairs = useMemo(() => correlations(dataset), [dataset]);
  const nums = useMemo(() => numberColumns(dataset).slice(0, 16), [dataset]);
  const [col, setCol] = useState<string>(() => (found.find(f => 'column' in f) as any)?.column ?? nums[0] ?? dataset.columns[0]?.name ?? '');
  const [pair, setPair] = useState<{ a: string; b: string } | null>(() => (pairs[0] ? { a: pairs[0].a, b: pairs[0].b } : null));
  useEffect(() => { if (!dataset.columns.some(c => c.name === col)) setCol(dataset.columns[0]?.name ?? ''); }, [dataset, col]);
  useEffect(() => { if (pair && !(nums.includes(pair.a) && nums.includes(pair.b))) setPair(pairs[0] ? { a: pairs[0].a, b: pairs[0].b } : null); }, [nums, pairs, pair]);

  const look = (f: Finding) => {
    if (f.kind === 'pair') { setPair({ a: f.a, b: f.b }); document.getElementById('explore-relate')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else { setCol(f.column); document.getElementById('explore-columns')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  };

  return (
    <div className="space-y-14" style={{ fontFamily: SF }} data-agent="area-discover">
      {/* What stands out */}
      {found.length > 0 && (
        <section className="space-y-4">
          <div>
            <h3 className="text-[26px] sm:text-[32px] leading-[1.1] font-bold tracking-[-0.02em] text-label">What stands out</h3>
            <p className="mt-1 text-[15px] text-label-2">Found by checking every column and every pair of number columns {sampled ? `in an evenly spread sample of ${SAMPLE.toLocaleString()} of your ${full.rows.length.toLocaleString()} rows` : `in your ${full.rows.length.toLocaleString()} rows`}.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {found.map((f, i) => (
              <motion.button key={f.title} type="button" onClick={() => look(f)} data-agent={`explore-finding-${i}`}
                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }} whileHover={{ y: -3 }} whileTap={{ scale: 0.985 }}
                className="group text-left rounded-[22px] bg-raised p-5 flex flex-col gap-3" style={{ boxShadow: 'var(--elevation-2, var(--elevation-1))' }}>
                <span className="text-[12px] font-semibold" style={{ color: sys(f.kind === 'pair' ? 'blue' : f.kind === 'gaps' ? 'red' : f.kind === 'dominant' ? 'purple' : 'orange', dark) }}>
                  {f.kind === 'pair' ? 'Relationship' : f.kind === 'skew' ? 'Shape' : f.kind === 'outliers' ? 'Unusual values' : f.kind === 'dominant' ? 'Imbalance' : 'Gaps'}
                </span>
                <span className="block h-[92px]">
                  {f.kind === 'pair' && <Scatter d={dataset} a={f.a} b={f.b} height={92} mini />}
                  {(f.kind === 'skew' || f.kind === 'outliers') && (() => { const dist = distribution(values(dataset, f.column)); return dist ? <Histogram dist={dist} height={92} mini markOutliers={f.kind === 'outliers'} /> : null; })()}
                  {(f.kind === 'dominant' || f.kind === 'gaps') && (
                    <span className="h-full flex flex-col justify-center gap-2">
                      <span className="text-[34px] leading-none font-semibold tabular-nums text-label" style={{ fontFamily: SF_ROUNDED }}>{Math.round(f.share * 100)} %</span>
                      <ShareBar share={f.share} colour={sys(f.kind === 'gaps' ? 'red' : 'purple', dark)} />
                    </span>
                  )}
                </span>
                <span className="text-[18px] leading-[1.25] font-semibold tracking-[-0.01em] text-label">{f.title}</span>
                <span className="text-[13px] leading-snug text-label-2 flex-1">{f.detail}</span>
                <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-blue">Look closer <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" /></span>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {/* Every column, up close */}
      <section id="explore-columns" className="space-y-4 scroll-mt-28">
        <div>
          <h3 className="text-[26px] sm:text-[32px] leading-[1.1] font-bold tracking-[-0.02em] text-label">Every column, up close</h3>
          <p className="mt-1 text-[15px] text-label-2">Pick a column to see all of its values.</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
          <ul className="rounded-[14px] bg-raised overflow-hidden lg:max-h-[640px] lg:overflow-y-auto flex lg:block overflow-x-auto" style={{ boxShadow: 'var(--elevation-1)' }} role="tablist" aria-label="Columns">
            {dataset.columns.map((c, i) => {
              const Icon = TYPE_ICON[c.type] ?? Type, on = c.name === col;
              return (
                <li key={c.name} className="shrink-0">
                  <button type="button" role="tab" aria-selected={on} data-agent={`explore-col-${c.name}`} onClick={() => setCol(c.name)}
                    className={`w-full text-left pl-4 transition-colors ${on ? 'bg-blue text-white' : 'hover:bg-fill/60'}`}>
                    <span className="flex items-center gap-2.5 py-2.5 pr-4" style={{ boxShadow: i < dataset.columns.length - 1 && !on ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                      <Icon className={`w-4 h-4 shrink-0 ${on ? 'text-white' : 'text-label-3'}`} />
                      <span className="flex-1 min-w-0">
                        <span className={`block text-[14.5px] truncate ${on ? 'text-white font-medium' : 'text-label'}`}>{c.name}</span>
                        <span className={`block text-[11.5px] ${on ? 'text-white/80' : 'text-label-2'}`}>{KIND[c.type] ?? c.type}{c.missingCount ? ` · ${c.missingCount} empty` : ''}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {col && <ColumnDetail dataset={dataset} name={col} onPair={(a, b) => { setPair({ a, b }); document.getElementById('explore-relate')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />}
        </div>
      </section>

      {/* How columns relate */}
      {nums.length >= 2 && (
        <section id="explore-relate" className="space-y-4 scroll-mt-28">
          <div>
            <h3 className="text-[26px] sm:text-[32px] leading-[1.1] font-bold tracking-[-0.02em] text-label">How columns relate</h3>
            <p className="mt-1 text-[15px] text-label-2">Each square is a pair of number columns: blue rise together, red move opposite, pale barely relate. Tap one to see the rows.</p>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-5 items-start">
            <Heatmap dataset={dataset} cols={nums} pairs={pairs} pick={pair} onPick={setPair} />
            {pair && <PairDetail dataset={dataset} a={pair.a} b={pair.b} />}
          </div>
        </section>
      )}
    </div>
  );
}

function ColumnDetail({ dataset, name, onPair }: { dataset: Dataset; name: string; onPair: (a: string, b: string) => void }) {
  const dark = useDark();
  const c = dataset.columns.find(x => x.name === name)!;
  const isNum = c.type === 'numeric';
  const isDate = c.type === 'datetime';
  const dist = useMemo(() => (isNum ? distribution(values(dataset, name)) : null), [dataset, name, isNum]);
  const freq = useMemo(() => (!isNum && !isDate ? frequencies(dataset, name) : []), [dataset, name, isNum, isDate]);
  const total = freq.reduce((a, b) => a + b.count, 0);
  const nums = useMemo(() => numberColumns(dataset), [dataset]);
  const related = useMemo(() => (isNum && nums.includes(name) ? nums.filter(o => o !== name).map(o => ({ o, ...pearson(dataset, name, o) })).filter((x): x is { o: string; r: number; n: number } => x.r !== null).sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 4) : []), [dataset, name, isNum, nums]);
  const [by, setBy] = useState<string>('');
  const groupable = dataset.columns.filter(x => x.type !== 'numeric' && x.type !== 'datetime' && x.distinctCount >= 2 && x.distinctCount <= 20 && x.name !== name).map(x => x.name);
  const valueCols = nums.filter(x => x !== name);
  useEffect(() => { setBy(isDate ? '' : isNum ? (groupable[0] ?? '') : (valueCols[0] ?? '')); }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  const split = useMemo(() => (by && !isDate ? (isNum ? groupMeans(dataset, by, name) : groupMeans(dataset, name, by)) : []), [dataset, by, name, isNum, isDate]);
  const tl = useMemo(() => (isDate ? timeline(dataset, name, by || undefined) : null), [dataset, name, by, isDate]);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const stats: [string, string][] = isDate && tl
    ? [['First', day(tl.first)], ['Last', day(tl.last)], ['Span', `${Math.round((tl.last - tl.first) / 86_400_000).toLocaleString()} days`], ['Empty', c.missingCount.toLocaleString()]]
    : isNum && dist
    ? [['Median', fmt(dist.median)], ['Average', fmt(dist.mean)], ['Spread (sd)', fmt(dist.sd)], ['Range', `${fmt(dist.min)} – ${fmt(dist.max)}`], ['Unusual', dist.outliers.toLocaleString()], ['Empty', c.missingCount.toLocaleString()]]
    : [['Values', c.distinctCount.toLocaleString()], ['Commonest', freq[0] ? `${freq[0].value}` : '—'], ['Its share', freq[0] ? `${Math.round((freq[0].count / Math.max(1, total)) * 100)} %` : '—'], ['Empty', c.missingCount.toLocaleString()]];
  const blue = sys('blue', dark);
  return (
    <motion.div key={name} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card p-5 sm:p-7 space-y-6 min-w-0" role="region" aria-label={`Column ${name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-blue">{KIND[c.type] ?? c.type} · {(dataset.rows.length - c.missingCount).toLocaleString()} values</p>
          <h4 className="mt-0.5 text-[26px] sm:text-[30px] leading-[1.1] font-bold tracking-[-0.02em] text-label break-all">{name}</h4>
        </div>
        <PinButton agent="pin-explore-column" pin={snapshotPin('Explore · Column', name, isDate && tl ? `${name}: ${day(tl.first)} to ${day(tl.last)}` : isNum && dist ? `${name}: median ${fmt(dist.median)}, from ${fmt(dist.min)} to ${fmt(dist.max)}` : `${name}: ${c.distinctCount} values, commonest “${freq[0]?.value ?? '—'}”`, {
          stats, ...(isDate && tl ? { bars: tl.buckets.slice(-24).map(b => ({ label: b.label, value: b.count })), barsFormat: 'number' as const } : isNum && dist ? { bars: dist.bins.map(b => ({ label: `${fmt(b.from)}–${fmt(b.to)}`, value: b.count })), barsFormat: 'number' as const } : { bars: freq.slice(0, 12).map(f => ({ label: f.value, value: f.count / Math.max(1, total) })), barsFormat: 'percent' as const }),
        })} />
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-[14px] bg-fill/60 px-3.5 py-3 min-w-0">
            <dt className="text-[12px] text-label-2">{k}</dt>
            <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-label truncate" style={{ fontFamily: SF_ROUNDED }} title={v}>{v}</dd>
          </div>
        ))}
      </dl>
      {isNum && dist && (
        <figure className="m-0 space-y-2">
          <Histogram dist={dist} />
          <figcaption className="text-[12.5px] text-label-2">How the {dist.n.toLocaleString()} values spread. The solid line is the median, the dashed one the average{dist.outliers ? '; the shaded edges hold the unusual values' : ''}.</figcaption>
        </figure>
      )}
      {isDate && tl && (() => {
        const metric = by && tl.buckets.some(b => b.mean !== null);
        const vals = tl.buckets.map(b => (metric ? b.mean ?? 0 : b.count));
        const top = Math.max(...vals, 1);
        return (
          <figure className="m-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[13px] uppercase tracking-[0.02em] text-label-2">Show</p>
              <select value={by} onChange={e => setBy(e.target.value)} aria-label="What to show over time" className="bg-fill/70 rounded-[8px] px-2.5 py-1 text-[13px] text-label outline-none">
                <option value="">Rows per {tl.unit}</option>
                {valueCols.map(x => <option key={x} value={x}>Average {x} per {tl.unit}</option>)}
              </select>
            </div>
            <div className="flex items-end gap-[3px] h-[200px] pt-6" role="img" aria-label={`${metric ? `Average ${by}` : 'Rows'} per ${tl.unit}`}>
              {tl.buckets.map((b, i) => {
                const v = vals[i];
                return (
                  <div key={b.label} className="group relative flex-1 min-w-[3px] h-full flex items-end" title={`${b.label}: ${metric ? fmt(v) : `${b.count} rows`}`}>
                    <motion.div className="w-full rounded-t-[3px]" style={{ background: blue }} initial={{ height: 0 }} animate={{ height: `${(v / top) * 100}%` }} transition={{ duration: 0.5, delay: Math.min(0.5, i * 0.01) }} />
                    <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-label px-2 py-0.5 text-[11px] text-canvas opacity-0 group-hover:opacity-100">{b.label}: {metric ? fmt(v) : b.count}</span>
                  </div>
                );
              })}
            </div>
            <figcaption className="flex justify-between text-[12px] text-label-2"><span>{tl.buckets[0].label}</span><span>{metric ? `Average ${by}` : 'Rows'} per {tl.unit}</span><span>{tl.buckets[tl.buckets.length - 1].label}</span></figcaption>
          </figure>
        );
      })()}
      {!isNum && !isDate && (
        <ul className="space-y-2" aria-label="Values">
          {freq.slice(0, 12).map((f, i) => (
            <li key={f.value} className="grid grid-cols-[minmax(80px,180px)_1fr_auto] items-center gap-3">
              <span className="text-[14px] text-label truncate" title={f.value}>{f.value}</span>
              <span className="h-6 rounded-[6px] bg-fill/60 overflow-hidden">
                <motion.span className="block h-full rounded-[6px]" style={{ background: i === 0 ? blue : 'rgba(142,142,147,0.55)' }} initial={{ width: 0 }} animate={{ width: `${(f.count / Math.max(1, freq[0].count)) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.03 }} />
              </span>
              <span className="text-[13px] tabular-nums text-label-2 w-[88px] text-right">{f.count.toLocaleString()} · {Math.round((f.count / Math.max(1, total)) * 100)} %</span>
            </li>
          ))}
          {freq.length > 12 && <li className="text-[12px] text-label-3">and {freq.length - 12} more values</li>}
        </ul>
      )}
      {related.length > 0 && (
        <div className="space-y-2 pt-2">
          <p className="text-[13px] uppercase tracking-[0.02em] text-label-2">Moves with</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {related.map(x => (
              <button key={x.o} type="button" onClick={() => onPair(name, x.o)} className="flex items-center gap-3 rounded-[12px] bg-fill/50 hover:bg-fill px-3.5 py-2.5 text-left">
                <span className="flex-1 min-w-0 text-[14px] text-label truncate">{x.o}</span>
                <span className="text-[14px] font-semibold tabular-nums" style={{ color: Math.abs(x.r) >= 0.3 ? sys(x.r > 0 ? 'blue' : 'red', dark) : undefined }}>r {x.r.toFixed(2)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {!isDate && (isNum ? groupable.length > 0 : valueCols.length > 0) && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] uppercase tracking-[0.02em] text-label-2">{isNum ? `Average ${name} by` : 'Average of'}</p>
            <select value={by} onChange={e => setBy(e.target.value)} aria-label={isNum ? 'Group by' : 'Number column'} className="bg-fill/70 rounded-[8px] px-2.5 py-1 text-[13px] text-label outline-none">
              {(isNum ? groupable : valueCols).map(x => <option key={x} value={x}>{x}</option>)}
            </select>
            {!isNum && <p className="text-[13px] uppercase tracking-[0.02em] text-label-2">in each {name}</p>}
          </div>
          {split.length > 0 && (() => {
            const top = Math.max(...split.map(s => s.mean), 0) || 1, lo = Math.min(0, ...split.map(s => s.mean));
            return (
              <ul className="space-y-1.5">
                {split.map(s => (
                  <li key={s.group} className="grid grid-cols-[minmax(80px,160px)_1fr_auto] items-center gap-3">
                    <span className="text-[13.5px] text-label truncate">{s.group}</span>
                    <span className="h-5 rounded-[5px] bg-fill/60 overflow-hidden"><motion.span className="block h-full rounded-[5px]" style={{ background: sys('teal', dark) }} initial={{ width: 0 }} animate={{ width: `${((s.mean - lo) / (top - lo || 1)) * 100}%` }} transition={{ duration: 0.5 }} /></span>
                    <span className="text-[13px] tabular-nums text-label w-[110px] text-right">{fmt(s.mean)} <span className="text-label-3">· {s.n}</span></span>
                  </li>
                ))}
              </ul>
            );
          })()}
        </div>
      )}
    </motion.div>
  );
}

function Heatmap({ dataset, cols, pairs, pick, onPick }: { dataset: Dataset; cols: string[]; pairs: { a: string; b: string; r: number }[]; pick: { a: string; b: string } | null; onPick: (p: { a: string; b: string }) => void }) {
  const dark = useDark(), c = ink(dark);
  const r = (a: string, b: string) => (a === b ? 1 : pairs.find(p => (p.a === a && p.b === b) || (p.a === b && p.b === a))?.r ?? 0);
  const cell = cols.length <= 5 ? 64 : cols.length <= 8 ? 48 : cols.length <= 12 ? 36 : 28;
  const colour = (v: number) => { const base = v >= 0 ? sys('blue', dark) : sys('red', dark); return { background: base, opacity: 0.12 + Math.abs(v) * 0.88 }; };
  void dataset;
  return (
    <div className="card p-4 sm:p-6 overflow-x-auto">
      <table className="border-separate mx-auto" style={{ borderSpacing: 4 }}>
        <thead>
          <tr><th />{cols.map(x => <th key={x} className="relative h-28 p-0 font-normal" style={{ width: cell, minWidth: cell, maxWidth: cell }}><span className="absolute bottom-1 block text-[11.5px] text-label-2 whitespace-nowrap truncate max-w-[140px] origin-bottom-left" style={{ left: cell / 2, transform: 'rotate(-45deg)' }} title={x}>{x}</span></th>)}</tr>
        </thead>
        <tbody>
          {cols.map(a => (
            <tr key={a}>
              <th className="pr-2 text-right text-[12px] font-normal text-label-2 whitespace-nowrap max-w-[170px] truncate" title={a}>{a}</th>
              {cols.map(b => {
                const v = r(a, b), self = a === b, on = !!pick && ((pick.a === a && pick.b === b) || (pick.a === b && pick.b === a));
                return (
                  <td key={b} className="p-0">
                    <button type="button" disabled={self} onClick={() => onPick({ a, b })} data-agent={self ? undefined : `explore-pair-${a}-${b}`} aria-label={`${a} and ${b}: r ${v.toFixed(2)}`}
                      style={{ width: cell, height: cell }} className={`relative rounded-[10px] block transition-transform ${self ? '' : 'hover:scale-110'} ${on ? 'ring-2 ring-offset-2 ring-label ring-offset-[var(--surface,transparent)]' : ''}`}>
                      <span className="absolute inset-0 rounded-[10px]" style={self ? { background: c.grid } : colour(v)} />
                      {!self && (Math.abs(v) >= 0.3 || cell >= 48) && <span className={`relative font-semibold tabular-nums ${cell >= 48 ? 'text-[13px]' : 'text-[10px]'}`} style={{ color: Math.abs(v) > 0.55 ? '#fff' : c.label }}>{v.toFixed(1)}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PairDetail({ dataset, a, b }: { dataset: Dataset; a: string; b: string }) {
  const dark = useDark();
  const { r, n } = useMemo(() => pearson(dataset, a, b), [dataset, a, b]);
  const t = useMemo(() => trend(dataset, a, b), [dataset, a, b]);
  if (r === null) {
    return (
      <div className="card p-5 sm:p-7 min-w-0" role="region" aria-label={`${a} and ${b}`}>
        <p className="text-[13px] font-semibold text-label-2">No correlation · {n.toLocaleString()} rows with both values</p>
        <h4 className="mt-0.5 text-[20px] font-bold tracking-[-0.02em] text-label">{a} and {b} can’t be compared this way</h4>
        <p className="mt-1 text-[14px] text-label-2">A correlation needs at least 3 rows with both values, and both columns must vary.</p>
      </div>
    );
  }
  const words = Math.abs(r) >= 0.7 ? 'Strongly' : Math.abs(r) >= 0.4 ? 'Clearly' : Math.abs(r) >= 0.2 ? 'Slightly' : 'Barely';
  return (
    <motion.div key={`${a}|${b}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card p-5 sm:p-7 space-y-4 min-w-0" role="region" aria-label={`${a} and ${b}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold" style={{ color: Math.abs(r) < 0.2 ? ink(dark).secondary : sys(r > 0 ? 'blue' : 'red', dark) }}>r = {r.toFixed(2)} · {n.toLocaleString()} rows</p>
          <h4 className="mt-0.5 text-[22px] sm:text-[26px] leading-[1.15] font-bold tracking-[-0.02em] text-label">{words} {Math.abs(r) < 0.2 ? 'related' : r > 0 ? 'rise together' : 'move opposite'}: {a} and {b}</h4>
          {t && <p className="mt-1 text-[14px] text-label-2">On average, {b} changes by {fmt(t.slope)} for each 1 more of {a}. A correlation is not proof of cause.</p>}
        </div>
        <PinButton agent="pin-explore-pair" pin={snapshotPin('Explore · Relationship', `${a} and ${b}`, `${a} and ${b}: r = ${r.toFixed(2)} on ${n} rows`, {
          stats: [['Correlation (r)', r.toFixed(3)], ['Rows', n.toLocaleString()], ...(t ? [['Slope', fmt(t.slope)] as [string, string]] : [])],
        })} />
      </div>
      <Scatter d={dataset} a={a} b={b} />
      <p className="text-[12.5px] text-label-2 flex justify-between"><span>→ {a}</span><span>↑ {b}</span></p>
    </motion.div>
  );
}
