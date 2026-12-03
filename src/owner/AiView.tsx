/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The owner's AI page: which AI answers (Claude, ARC, Gemini, in the order chosen here), which Claude
// model and how hard it thinks, the daily spending limits (everyone together, and each person), and
// what AI cost today. Every dollar figure adds up the usage Claude reported for each call.
import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDown, ArrowUp, Brain, CircleDollarSign, Database, Gauge, Zap } from 'lucide-react';
import { Btn, C, Kpi, Panel, Pill, Segmented } from './ui';
import type { AiRoute, AiSettings, AiSpend } from './types';
import Orb from '../components/Orb';

export const ROUTE_INFO: Record<AiRoute, { name: string; detail: string; tint: string }> = {
  claude: { name: 'Claude', detail: 'Anthropic API, paid per token', tint: '#D97757' },
  arc: { name: 'ARC', detail: 'Your ARC: free models and keys it picks', tint: C.blue },
  gemini: { name: 'Gemini', detail: 'Google Gemini key on the server', tint: C.teal },
};
const MODELS: [string, string][] = [['claude-haiku-5-5', 'Haiku 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-opus-5-5', 'Opus 5.5']];
const MODEL_PRICE: Record<string, string> = {
  'claude-haiku-5-5': '$0.10 in · $0.50 out per million tokens',
  'claude-sonnet-5-5': '$2 in · $10 out per million tokens',
  'claude-opus-5-5': '$4 in · $20 out per million tokens',
};
const axis = { tick: { fontSize: 11, fill: C.text3 }, axisLine: false, tickLine: false } as const;
const tip = { contentStyle: { background: 'rgba(28,28,30,0.92)', border: `0.5px solid ${C.line}`, borderRadius: 14, color: C.text, fontSize: 12 }, cursor: { fill: 'rgba(255,255,255,0.05)' } };

/** Dollars small enough to need four places ($0.0004) but readable when larger ($1.25). */
export const usd = (v: number) => (v === 0 ? '$0' : v < 0.001 ? `$${Number(v.toPrecision(1))}` : v < 0.01 ? `$${Number(v.toPrecision(2))}` : v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString()}`);
const featureName: Record<string, string> = { plan: 'Agent planning', review: 'Agent review', code: 'Notebook code', agent: 'Model agent', sql: 'SQL assistant', check: 'AI checks', other: 'Other' };

/** A dollar box: empty means no limit. */
function Money({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint: string }) {
  return (
    <label className="block">
      <span className="text-[13px]" style={{ color: C.text2 }}>{label}</span>
      <span className="mt-1.5 flex items-center rounded-2xl px-3 h-11" style={{ background: 'rgba(255,255,255,0.06)' }}>
        <span className="text-[15px]" style={{ color: C.text3 }}>$</span>
        <input inputMode="decimal" value={value} onChange={e => onChange(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="No limit"
          className="ml-1 flex-1 min-w-0 bg-transparent outline-none text-[16px] tabular-nums" style={{ color: C.text }} aria-label={label} />
        <span className="text-[12px]" style={{ color: C.text3 }}>a day</span>
      </span>
      <span className="mt-1 block text-[12px]" style={{ color: C.text3 }}>{hint}</span>
    </label>
  );
}

const toBox = (v: number | null | undefined) => (v == null ? '' : String(v));
const fromBox = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function AiView({ data, keys, onSave, saving }: {
  data: AiSpend;
  /** Which routes have a key saved on the server. */
  keys: Record<AiRoute, boolean>;
  onSave: (settings: Partial<AiSettings>) => void;
  saving?: boolean;
}) {
  const s = data.settings;
  const all: AiRoute[] = ['claude', 'arc', 'gemini'];
  const [order, setOrder] = useState<AiRoute[]>([...s.routes, ...all.filter(r => !s.routes.includes(r))]);
  const [on, setOn] = useState<Record<AiRoute, boolean>>({ claude: s.routes.includes('claude'), arc: s.routes.includes('arc'), gemini: s.routes.includes('gemini') });
  const [model, setModel] = useState(s.model);
  const [effort, setEffort] = useState(s.effort);
  const [daily, setDaily] = useState(toBox(s.dailyUsd));
  const [perUser, setPerUser] = useState(toBox(s.userDailyUsd));
  const routes = order.filter(r => on[r]);
  const dirty = JSON.stringify(routes) !== JSON.stringify(s.routes) || model !== s.model || effort !== s.effort
    || fromBox(daily) !== s.dailyUsd || fromBox(perUser) !== s.userDailyUsd;
  const move = (i: number, by: number) => setOrder(o => { const n = [...o]; const j = i + by; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });

  const t = data.today;
  const claudeCalls = data.routes.find(r => r.key === 'claude')?.calls ?? 0;
  const claudeUsd = data.routes.find(r => r.key === 'claude')?.usd ?? 0;
  const perCall = claudeCalls ? claudeUsd / claudeCalls : 0;
  const memory = data.routes.find(r => r.key === 'memory')?.calls ?? 0;
  const left = s.dailyUsd != null ? Math.max(0, s.dailyUsd - t.usd) : null;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="AI spent today" value={t.usd} format={usd} icon={CircleDollarSign} tint="#D97757" spark={data.series.map(d => d.usd)}
          delta={left != null ? `${usd(left)} left` : undefined} deltaNote={left != null ? `of ${usd(s.dailyUsd!)}` : undefined} good={left == null || left > 0} />
        <Kpi label="AI calls today" value={t.calls} icon={Zap} tint={C.purple} spark={data.series.map(d => d.calls)}
          delta={memory ? `${memory.toLocaleString()} answered from memory` : undefined} deltaNote="free" />
        <Kpi label="Prompt read from cache" value={t.cacheShare * 100} format={v => `${Math.round(v)} %`} icon={Database} tint={C.green}
          delta={t.cacheRead ? `${t.cacheRead.toLocaleString()} tokens` : undefined} deltaNote="at a tenth of the price" />
        <Kpi label="Average Claude call" value={perCall} format={usd} icon={Gauge} tint={C.blue}
          delta={perCall ? `≈ ${Math.floor(1 / perCall).toLocaleString()} calls per $1` : undefined} deltaNote="at today’s mix" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Which AI answers" action={<Pill tint={C.text2}>tried in this order</Pill>}>
          <ol className="space-y-2" data-agent="owner-ai-routes">
            {order.map((r, i) => (
              <li key={r} className="flex items-center gap-3 rounded-2xl p-3" style={{ background: 'rgba(255,255,255,0.05)', opacity: on[r] ? 1 : 0.55 }}>
                <span className="w-7 h-7 rounded-full grid place-items-center text-[13px] font-semibold tabular-nums" style={{ background: on[r] ? ROUTE_INFO[r].tint : C.fill, color: on[r] ? '#000' : C.text2 }}>{on[r] ? routes.indexOf(r) + 1 : '–'}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-medium">{ROUTE_INFO[r].name}</span>
                  <span className="block text-[12px] truncate" style={{ color: keys[r] ? C.text3 : C.orange }}>{keys[r] ? ROUTE_INFO[r].detail : r === 'claude' ? 'No key: set ANTHROPIC_API_KEY on the studio' : r === 'arc' ? 'No key: set ARC_API_KEY on the studio' : 'No key: set GEMINI_API_KEY on the studio'}</span>
                </span>
                <button type="button" aria-label={`Move ${ROUTE_INFO[r].name} up`} onClick={() => move(i, -1)} disabled={i === 0} className="w-8 h-8 rounded-full grid place-items-center disabled:opacity-30" style={{ background: C.fill }}><ArrowUp className="w-4 h-4" /></button>
                <button type="button" aria-label={`Move ${ROUTE_INFO[r].name} down`} onClick={() => move(i, 1)} disabled={i === order.length - 1} className="w-8 h-8 rounded-full grid place-items-center disabled:opacity-30" style={{ background: C.fill }}><ArrowDown className="w-4 h-4" /></button>
                <button type="button" role="switch" aria-checked={on[r]} aria-label={`${ROUTE_INFO[r].name} on`} data-agent={`owner-ai-route-${r}`}
                  onClick={() => setOn(o => ({ ...o, [r]: !o[r] }))} className="relative w-[51px] h-[31px] rounded-full transition-colors shrink-0" style={{ background: on[r] ? C.green : C.fill }}>
                  <span className="absolute top-[2px] w-[27px] h-[27px] rounded-full bg-white shadow transition-all" style={{ left: on[r] ? 22 : 2 }} />
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[12px]" style={{ color: C.text3 }}>
            {routes.length ? `Each AI request goes to ${routes.map(r => ROUTE_INFO[r].name).join(', then ')} if the one before can’t answer.` : 'Every route is off: AI features use their built-in versions.'}
            {' '}Visitors who added their own key still use it.
          </p>
        </Panel>

        <Panel title="Claude">
          <p className="text-[13px] mb-2" style={{ color: C.text2 }}>Model</p>
          <Segmented value={model} options={MODELS} onChange={setModel} />
          <p className="mt-1.5 text-[12px]" style={{ color: C.text3 }}>{MODEL_PRICE[model] ?? ''}. Cached prompt reads cost a tenth (Haiku) or less.</p>
          <p className="text-[13px] mt-4 mb-2" style={{ color: C.text2 }}>Thinking</p>
          <Segmented value={effort} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} onChange={v => setEffort(v)} />
          <p className="mt-1.5 text-[12px]" style={{ color: C.text3 }}>Low is enough for plans and code: the engines do the analysis. Higher thinking costs more output tokens.</p>
          <div className="mt-5 grid sm:grid-cols-2 gap-4">
            <Money label="Everyone together" value={daily} onChange={setDaily} hint="Claude stops for everyone at this, until midnight UTC." />
            <Money label="Each person" value={perUser} onChange={setPerUser} hint="Set someone’s own limit from their page in Users." />
          </div>
          <p className="mt-3 text-[12px]" style={{ color: C.text3 }}>At a limit, the next route in the list answers (ARC and Gemini cost nothing here); with none, features use their built-in versions.</p>
          <div className="mt-4 flex items-center gap-3">
            <Btn kind="primary" onClick={() => dirty && !saving && onSave({ routes, model, effort, dailyUsd: fromBox(daily), userDailyUsd: fromBox(perUser) })}>{saving ? <><Orb state="connecting" ink="dark" label="Saving" /> Saving…</> : dirty ? 'Save' : 'Saved'}</Btn>
            {s.at && <span className="text-[12px]" style={{ color: C.text3 }}>Last changed by {s.by} · {new Date(s.at).toLocaleString()}</span>}
          </div>
        </Panel>
      </div>

      <Panel title="AI cost per day (UTC)">
        <div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.series}><CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis dataKey="day" {...axis} tickFormatter={d => String(d).slice(5)} /><YAxis {...axis} width={52} tickFormatter={v => usd(Number(v))} />
            <Tooltip {...tip} formatter={(v: number, n: string) => (n === 'usd' ? [usd(v), 'Spent'] : [v, 'Calls'])} />
            <Bar dataKey="usd" fill="#D97757" radius={[6, 6, 0, 0]} /></BarChart>
        </ResponsiveContainer></div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel title="Today, by person" className="lg:col-span-2">
          {data.users.length ? (
            <ul className="space-y-1.5 text-[14px]">
              {data.users.slice(0, 20).map(u => {
                const limit = s.users[u.acct] ?? s.userDailyUsd;
                return (
                  <li key={u.acct} className="flex items-center gap-3">
                    <span className="flex-1 min-w-0 truncate">{u.who}{u.acct in s.users && <span style={{ color: C.text3 }}> · own limit</span>}</span>
                    <span className="tabular-nums w-16 text-right" style={{ color: C.text2 }}>{u.calls.toLocaleString()}</span>
                    <span className="tabular-nums w-28 text-right">{usd(u.usd)}{limit != null && <span style={{ color: u.usd >= limit ? C.red : C.text3 }}> / {usd(limit)}</span>}</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[14px]" style={{ color: C.text2 }}>No AI calls yet today.</p>}
        </Panel>
        <Panel title="Today, by feature and route">
          <ul className="space-y-1.5 text-[14px]">
            {data.features.map(f => <li key={f.key} className="flex justify-between gap-3"><span className="truncate">{featureName[f.key] ?? f.key}</span><span className="tabular-nums" style={{ color: C.text2 }}>{f.calls.toLocaleString()} · {usd(f.usd)}</span></li>)}
          </ul>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {data.routes.map(r => <Pill key={r.key} tint={ROUTE_INFO[r.key as AiRoute]?.tint ?? C.text2}>{r.key === 'memory' ? 'From memory' : ROUTE_INFO[r.key as AiRoute]?.name ?? r.key} · {r.calls.toLocaleString()}</Pill>)}
          </div>
          {t.failed > 0 && <p className="mt-3 text-[12px]" style={{ color: C.orange }}>{t.failed.toLocaleString()} call{t.failed === 1 ? '' : 's'} failed and moved to the next route.</p>}
          <p className="mt-3 text-[12px] flex items-center gap-1.5" style={{ color: C.text3 }}><Brain className="w-3.5 h-3.5" /> {t.in.toLocaleString()} new + {t.cacheRead.toLocaleString()} cached tokens in, {t.out.toLocaleString()} out.</p>
        </Panel>
      </div>
    </div>
  );
}

/** A person's own daily AI limit, on their page in Users. */
export function AiLimitRow({ today, onSet }: { today: { usd: number; calls: number; limit?: number | null; defaultLimit?: number | null }; onSet: (usd: number | null) => void }) {
  const [box, setBox] = useState(toBox(today.limit));
  const limit = today.limit ?? today.defaultLimit;
  return (
    <section data-agent="owner-user-ai-limit">
      <h3 className="text-[15px] font-semibold mb-2">AI today</h3>
      <p className="text-[14px]" style={{ color: C.text2 }}>{usd(today.usd)} in {today.calls.toLocaleString()} call{today.calls === 1 ? '' : 's'}{limit != null ? ` · limit ${usd(limit)}${today.limit == null ? ' (everyone’s)' : ' (their own)'}` : ' · no limit'}</p>
      <div className="mt-2 flex items-end gap-2">
        <div className="flex-1"><Money label="Their own limit" value={box} onChange={setBox} hint="Empty: the limit for each person applies." /></div>
        <Btn kind="primary" className="mb-6" onClick={() => onSet(fromBox(box))}>Set</Btn>
      </div>
    </section>
  );
}
