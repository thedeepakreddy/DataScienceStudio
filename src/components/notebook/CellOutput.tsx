/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// A cell's result, made easy to read: one line of what happened (time, tables read and saved,
// variables made or changed), then each output in its best form: a living table, a single value
// shown large, a chart you can enlarge, folded text, and errors in plain words with the line.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Copy, Download, Expand, MemoryStick, Plus, Minus, Pencil, Table as TableIcon, X } from 'lucide-react';
import type { JupyterOutput } from '../../notebook/jupyter';
import { stripAnsi } from '../../notebook/jupyter';
import type { FramePage } from '../../notebook/kernelClient';
import { TABLE_MIME, explainError, fold, singleValue, type ChartColumn, type ExplainedError, type VariableChange } from '../../notebook/outputs';
import DataTable, { type FetchPage } from './DataTable';
import PinButton, { type PinInput } from '../pins/PinButton';

export const fmtMs = (ms?: number) => ms == null ? '' : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

/** The run in one line of facts. */
export function RunFacts({ ms, reads, kept, writes, changes, memoryMb }: {
  ms?: number; reads?: Record<string, number>; kept?: Record<string, number>; writes?: Array<{ name: string; version: number; rows?: number | null }>;
  changes?: VariableChange[]; memoryMb?: number | null;
}) {
  const made = (changes ?? []).filter(c => c.what === 'new');
  const changed = (changes ?? []).filter(c => c.what === 'changed');
  const removed = (changes ?? []).filter(c => c.what === 'removed');
  const chip = 'inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-[11.5px] font-medium whitespace-nowrap';
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="What happened">
      <span className={`${chip} bg-green/10 text-green`}><Check className="w-3 h-3" /> Ran in {fmtMs(ms)}</span>
      {Object.entries(reads ?? {}).map(([n, v]) => <span key={`r${n}`} className={`${chip} bg-fill text-label-2`}><TableIcon className="w-3 h-3" /> read {n} v{v}</span>)}
      {Object.entries(kept ?? {}).map(([n, v]) => <span key={`k${n}`} className={`${chip} bg-fill text-label-2`}><TableIcon className="w-3 h-3" /> kept {n} v{v}</span>)}
      {(writes ?? []).map(w => <span key={`w${w.name}`} className={`${chip} bg-blue/10 text-blue`}><TableIcon className="w-3 h-3" /> saved {w.name} v{w.version}{w.rows != null ? ` · ${w.rows.toLocaleString()} rows` : ''}</span>)}
      {made.map(c => <span key={`n${c.name}`} className={`${chip} bg-teal/10 text-teal`} title={c.detail}><Plus className="w-3 h-3" /> {c.name}{c.detail && c.kind === 'table' ? ` · ${c.detail}` : ''}</span>)}
      {changed.map(c => <span key={`c${c.name}`} className={`${chip} bg-orange/10 text-orange`} title={c.detail}><Pencil className="w-3 h-3" /> {c.name}{c.detail ? ` · ${c.detail}` : ''}</span>)}
      {removed.map(c => <span key={`d${c.name}`} className={`${chip} bg-fill text-label-3`}><Minus className="w-3 h-3" /> {c.name}</span>)}
      {memoryMb != null && <span className={`${chip} text-label-3`}><MemoryStick className="w-3 h-3" /> {memoryMb >= 1024 ? `${(memoryMb / 1024).toFixed(1)} GB` : `${Math.round(memoryMb)} MB`}</span>}
    </div>
  );
}

export interface OutputContext {
  /** Columns and variables an error might have meant. */
  names?: string[];
  /** The variable the cell's last line shows (its table can page from the kernel). */
  shown?: string | null;
  /** The expression a single value came from, its label. */
  computed?: string | null;
  fetchPage?: FetchPage | null;
  onChart?: (x: ChartColumn, y: ChartColumn | null) => void;
  onOpenTable?: (name: string | null, page: FramePage) => void;
  /** Puts the suggested name in place of the missing one, and runs again. */
  onUseName?: (wrong: string, right: string) => void;
  onShowLine?: (line: number) => void;
  fix?: React.ReactNode;
  /** Pinning one output (by its index in the cell's outputs) to the Dashboard and Report; null when it can't be pinned. */
  pinFor?: (index: number) => PinInput | null;
}

/** Every output of a cell, warnings gathered into one fold. */
export default function CellOutputs({ outputs, ctx }: { outputs: JupyterOutput[]; ctx: OutputContext }) {
  const warnings = outputs.filter(o => o.output_type === 'stream' && o.name === 'stderr') as Array<{ text: string }>;
  const rest = outputs.map((o, i) => [o, i] as const).filter(([o]) => !(o.output_type === 'stream' && o.name === 'stderr'));
  // Each output gets its own pin when there are several to choose from (one alone is the step's pin).
  const pins = ctx.pinFor ? rest.map(([, i]) => ctx.pinFor!(i)) : [];
  const several = pins.filter(Boolean).length > 1;
  return (
    <div className="space-y-3">
      {rest.map(([o, i], k) => several && pins[k]
        ? <div key={i} className="nb-out"><div className="min-w-0 flex-1"><Output output={o} ctx={ctx} /></div><PinButton pin={pins[k]!} compact agent={`jupyter-pin-output-${i}`} label="Pin this to the Dashboard" /></div>
        : <Output key={i} output={o} ctx={ctx} />)}
      {warnings.length > 0 && <Warnings text={warnings.map(w => stripAnsi(w.text)).join('')} />}
    </div>
  );
}

function Warnings({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const count = (text.match(/Warning/g) ?? []).length || 1;
  return (
    <div className="rounded-[12px] bg-orange/[0.07]">
      <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-left text-[12.5px] text-orange font-medium" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {count === 1 ? '1 message' : `${count} messages`} on the side (warnings or progress), not errors
      </button>
      {open && <pre className="px-3 pb-3 whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-label-2 max-h-72 overflow-auto">{text}</pre>}
    </div>
  );
}

function Output({ output: o, ctx }: { key?: React.Key; output: JupyterOutput; ctx: OutputContext }) {
  if (o.output_type === 'stream') return <TextBlock text={stripAnsi(o.text)} />;
  if (o.output_type === 'error') return <ErrorCard err={explainError(o, ctx.names ?? [])} traceback={o.traceback} ctx={ctx} />;
  const d = o.data as Record<string, unknown>;
  const table = d[TABLE_MIME] as FramePage | undefined;
  if (table && Array.isArray(table.columns)) {
    return <DataTable page={table} name={ctx.shown ?? null} fetchPage={ctx.fetchPage} onChart={ctx.onChart} onOpen={ctx.onOpenTable ? () => ctx.onOpenTable!(ctx.shown ?? null, table) : undefined} agent="jupyter-output" />;
  }
  const one = singleValue(o);
  if (one !== null) {
    return (
      <div className="nb-value" data-agent="jupyter-value">
        <span className="nb-value-label">{ctx.computed ? <code>{ctx.computed}</code> : 'Value'}</span>
        <span className="nb-value-number">{one}</span>
      </div>
    );
  }
  const png = d['image/png'] as string | undefined, jpeg = d['image/jpeg'] as string | undefined;
  if (png || jpeg) {
    const size = ((o as { metadata?: Record<string, { width?: number }> }).metadata ?? {})[png ? 'image/png' : 'image/jpeg'];
    return <Figure src={png ? `data:image/png;base64,${png}` : `data:image/jpeg;base64,${jpeg}`} ext={png ? 'png' : 'jpg'} width={size?.width} />;
  }
  if (typeof d['text/html'] === 'string') return <HtmlOutput html={d['text/html'] as string} />;
  if (typeof d['text/plain'] === 'string') return <TextBlock text={stripAnsi(d['text/plain'] as string)} />;
  return null;
}

/** Printed text: folded when long, with a copy button. */
function TextBlock({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const f = fold(text);
  return (
    <div className="group relative rounded-[12px] bg-well/70">
      <pre className="px-3.5 py-2.5 whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-label max-h-[32rem] overflow-auto">{all ? text.replace(/\n$/, '') : f.head}</pre>
      {f.hidden > 0 && (
        <button type="button" className="mx-3.5 mb-2.5 text-[12px] font-medium text-blue" onClick={() => setAll(a => !a)}>
          {all ? 'Show less' : `Show all (${f.hidden.toLocaleString()} more lines)`}
        </button>
      )}
      <button type="button" aria-label="Copy" title="Copy" className="absolute top-1.5 right-1.5 btn btn-icon w-7 h-7 opacity-0 group-hover:opacity-100 focus:opacity-100 bg-raised"
        onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}>
        {copied ? <Check className="w-3.5 h-3.5 text-green" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}

/** A chart: framed, opens full screen, downloads. */
function Figure({ src, ext, width }: { src: string; ext: string; width?: number }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [big]);
  return (
    <figure className="nb-figure group relative inline-block max-w-full rounded-[18px] p-3">
      <button type="button" className="block cursor-zoom-in" onClick={() => setBig(true)} aria-label="Enlarge the chart"><img alt="Chart from the cell" className="max-w-full h-auto rounded-[10px]" src={src} style={width ? { width } : undefined} /></button>
      <span className="absolute top-3 right-3 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <button type="button" className="btn btn-icon w-7 h-7 bg-raised text-label shadow-sm" aria-label="Enlarge" onClick={() => setBig(true)}><Expand className="w-3.5 h-3.5" /></button>
        <a className="btn btn-icon w-7 h-7 bg-raised text-label shadow-sm" aria-label="Download the chart" href={src} download={`chart.${ext}`}><Download className="w-3.5 h-3.5" /></a>
      </span>
      {big && createPortal(
        <div className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-10" role="dialog" aria-label="Chart" onClick={() => setBig(false)}>
          <img alt="Chart from the cell" src={src} className="max-w-full max-h-full rounded-[18px] bg-raised p-4" />
          <button type="button" className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/90 text-[#1d1d1f] flex items-center justify-center" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>, document.body)}
    </figure>
  );
}

/** An error in plain words: where, what it means, a name that was probably meant, and the details folded. */
function ErrorCard({ err, traceback, ctx }: { err: ExplainedError; traceback: string[]; ctx: OutputContext }) {
  const [details, setDetails] = useState(false);
  return (
    <div className="rounded-[16px] bg-red/[0.06] overflow-hidden" role="alert" data-agent="jupyter-error">
      <div className="px-4 pt-3.5 pb-3 space-y-1.5">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-red">
          <AlertTriangle className="w-4 h-4" /> {err.title}
          {err.line != null && (
            <button type="button" className="inline-flex items-center h-[22px] px-2 rounded-full bg-red/10 text-[12px] font-medium" onClick={() => ctx.onShowLine?.(err.line!)}>
              line {err.line}
            </button>
          )}
        </p>
        {err.message && <p className="font-mono text-[12.5px] text-label break-words">{err.message}</p>}
        {err.meaning && <p className="text-[13px] text-label-2">{err.meaning}</p>}
      </div>
      {(err.didYouMean || ctx.fix) && (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          {err.didYouMean && err.missing && (
            <>
              <span className="text-[13px] text-label">Did you mean <code className="font-mono font-semibold">{err.didYouMean}</code>?</span>
              {ctx.onUseName && <button type="button" className="btn btn-sm bg-label text-canvas" data-agent="jupyter-use-name" onClick={() => ctx.onUseName!(err.missing!, err.didYouMean!)}>Use {err.didYouMean} and run</button>}
            </>
          )}
          {ctx.fix}
        </div>
      )}
      {traceback.length > 0 && (
        <div className="border-t border-red/10">
          <button type="button" className="w-full flex items-center gap-1.5 px-4 py-2 text-[12px] text-label-2" onClick={() => setDetails(d => !d)} aria-expanded={details}>
            {details ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />} Full details
          </button>
          {details && <pre className="px-4 pb-3 whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-label-2 max-h-80 overflow-auto">{stripAnsi(traceback.join('\n'))}</pre>}
        </div>
      )}
    </div>
  );
}

/**
 * HTML from a cell (an R table, an interactive chart) in a sandboxed frame: it can't reach the
 * studio, its cookies or its data. It reports its height so the frame fits its content.
 */
export function HtmlOutput({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && typeof e.data?.studioHeight === 'number') setHeight(Math.min(Math.max(e.data.studioHeight, 40), 1200));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const dark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:${dark ? '#f5f5f7' : '#1d1d1f'};background:transparent}
    table{border-collapse:collapse;border:0;font-variant-numeric:tabular-nums}th,td{padding:6px 12px;text-align:right;border:0;border-bottom:1px solid ${dark ? '#38383a' : '#e5e5ea'};white-space:nowrap}
    th{font-weight:600;color:${dark ? '#a1a1a6' : '#6e6e73'}}thead th{border-bottom:1px solid ${dark ? '#48484a' : '#d2d2d7'}}
  </style></head><body>${html}<script>
    const post=()=>parent.postMessage({studioHeight:document.documentElement.scrollHeight},'*');
    new ResizeObserver(post).observe(document.body);post();
  </script></body></html>`;
  return <iframe ref={ref} title="Cell output" sandbox="allow-scripts" srcDoc={doc} className="w-full border-0 bg-transparent" style={{ height }} />;
}


