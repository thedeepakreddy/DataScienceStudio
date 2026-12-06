/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The owner's Limits page: each plan's usage limits (AI and Studio, per 5 hours and per week, and
// the caps: notebooks at once, upload size, scheduled pipelines), what each kind of work costs,
// everyone's usage (fullest first), and for any person: another plan, a multiplier, their own
// numbers, until a date; a reset; extra usage. Each change for a person reaches them as a notice
// in the studio. Numbers are what the studio counted; nothing here is estimated.
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Gauge, Gift, RotateCcw, Search, Users } from 'lucide-react';
import { Btn, C, Kpi, Panel, Pill, Segmented } from './ui';
import { usd } from './AiView';
import type { PlanTier, TierLimits, UsageMeters, UsageOverview, UsagePolicy, UsageRow, UsageTier } from './types';
import Orb from '../components/Orb';

export type PersonChange = {
  tier?: UsageTier | null; scale?: number | null; limits?: Partial<TierLimits> | null; until?: number | null;
  reset?: { meters?: ('ai' | 'studio')[]; windows?: ('s' | 'w')[] }; extra?: { ai?: number; studio?: number }; message?: string;
};

const PLANS: PlanTier[] = ['guest', 'free', 'pro', 'team'];
const PLAN_NAME: Record<UsageTier, string> = { guest: 'Guest', free: 'Free', pro: 'Pro', team: 'Ultra', unlimited: 'Unlimited' };
const PLAN_TINT: Record<UsageTier, string> = { guest: C.text2, free: C.teal, pro: '#E9D7B8', team: C.purple, unlimited: C.green };
const FIELDS: { k: keyof TierLimits; label: string; money?: boolean; unit?: string }[] = [
  { k: 'ai5h', label: 'AI per 5 hours', money: true }, { k: 'aiWeek', label: 'AI per week', money: true },
  { k: 'studio5h', label: 'Studio per 5 hours', unit: 'units' }, { k: 'studioWeek', label: 'Studio per week', unit: 'units' },
  { k: 'notebooks', label: 'Notebooks at once' }, { k: 'uploadMb', label: 'Biggest upload', unit: 'MB' }, { k: 'schedules', label: 'Scheduled pipelines' },
];
const UNIT_NAMES: Record<string, string> = {
  analysis: 'Analysis or test', sql: 'SQL query', forecast: 'Forecast', text: 'Text analysis', train: 'Model training', automl: 'AutoML',
  pipeline: 'Pipeline run', predict: 'Prediction', notebookMinute: 'Notebook, per minute', upload10Mb: 'Upload, per 10 MB',
};
const tintOf = (pct: number) => (pct >= 100 ? C.red : pct >= 80 ? C.orange : C.blue);
const fmt = (money: boolean | undefined, v: number | null | undefined) => (v == null ? '—' : money ? usd(v) : Math.round(v).toLocaleString());
const inBox = 'w-full rounded-xl px-2.5 h-9 bg-transparent outline-none text-[14px] tabular-nums';
const boxStyle = { background: 'rgba(255,255,255,0.06)', color: C.text } as const;
const until = (t: number | null) => {
  if (!t) return '';
  const min = Math.max(1, Math.round((t - Date.now()) / 60_000));
  return min < 60 ? `in ${min} min` : min < 2880 ? `in ${Math.round(min / 60)} h` : `in ${Math.round(min / 1440)} days`;
};

/** One window: a thin bar, the percent, and (for the owner) the amounts. */
export function MeterBar({ label, w, money }: { label: string; w: UsageMeters['ai']['s']; money?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[12px]" style={{ color: C.text2 }}>
        <span className="truncate">{label}</span>
        <span className="tabular-nums" style={{ color: w.pct >= 80 ? tintOf(w.pct) : C.text2 }}>{w.pct}%</span>
      </div>
      <div className="mt-1 h-[5px] rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, w.pct)}%`, background: tintOf(w.pct) }} />
      </div>
      <p className="mt-1 text-[11px] tabular-nums truncate" style={{ color: C.text3 }}>
        {w.limit == null ? 'no limit' : `${fmt(money, w.used)} of ${fmt(money, w.limit)}`}{w.resetsAt ? ` · resets ${until(w.resetsAt)}` : ''}
      </p>
    </div>
  );
}

export function Meters({ m }: { m: UsageMeters }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <MeterBar label="AI · 5 hours" w={m.ai.s} money /><MeterBar label="AI · week" w={m.ai.w} money />
      <MeterBar label="Studio · 5 hours" w={m.studio.s} /><MeterBar label="Studio · week" w={m.studio.w} />
    </div>
  );
}

/** The owner's controls for one person (also in their sheet under Users). */
export function PersonLimits({ row, policy, onAct, busy }: { row: UsageRow; policy: UsagePolicy; onAct: (c: PersonChange) => void; busy?: boolean }) {
  const rule = row.rule ?? {};
  const [tier, setTier] = useState<string>(rule.tier ?? '');
  const [scale, setScale] = useState<string>(String(rule.scale ?? 1));
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(rule.limits ?? {}).map(([k, v]) => [k, String(v)])));
  const [end, setEnd] = useState<string>(rule.until ? new Date(rule.until).toISOString().slice(0, 10) : '');
  const [message, setMessage] = useState('');
  const [meter, setMeter] = useState<'both' | 'ai' | 'studio'>('both');
  const [extraN, setExtraN] = useState('1');
  const plan = (tier || row.base) as UsageTier;
  const planLimits = plan === 'unlimited' ? null : policy.tiers[plan as PlanTier];
  const meters = meter === 'both' ? (['ai', 'studio'] as const) : ([meter] as const);
  const send = (c: PersonChange) => { onAct({ ...c, ...(message.trim() ? { message: message.trim() } : {}) }); setMessage(''); };
  const save = () => {
    const limits: Partial<TierLimits> = {};
    for (const [k, v] of Object.entries(own)) if (v.trim() !== '' && Number.isFinite(Number(v))) limits[k as keyof TierLimits] = Number(v);
    send({ tier: tier ? (tier as UsageTier) : null, scale: Number(scale) === 1 ? null : Number(scale), limits: Object.keys(limits).length ? limits : null,
      until: end ? new Date(`${end}T23:59:59`).getTime() : null });
  };

  return (
    <div className="space-y-5">
      <Meters m={row.meters} />
      {(row.meters.ai.extra || row.meters.studio.extra) ? (
        <p className="text-[13px]" style={{ color: C.text2 }}><Gift className="inline w-4 h-4 mr-1" style={{ color: C.green }} />
          Extra usage left: {row.meters.ai.extra ? `AI ${usd(row.meters.ai.extra)}` : ''}{row.meters.ai.extra && row.meters.studio.extra ? ' · ' : ''}{row.meters.studio.extra ? `Studio ${Math.round(row.meters.studio.extra)} units` : ''}</p>
      ) : null}

      <section className="space-y-3">
        <h4 className="text-[14px] font-semibold">Plan and limits</h4>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={tier} onChange={setTier} options={[['', `Default (${PLAN_NAME[row.base]})`], ...PLANS.map(p => [p, PLAN_NAME[p]] as [string, string]), ['unlimited', 'Unlimited']]} />
        </div>
        {plan !== 'unlimited' && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: C.text2 }}>
              <span>Multiply the plan’s limits</span>
              <Segmented value={['0.5', '1', '2', '5', '10'].includes(scale) ? scale : ''} onChange={setScale} options={[['0.5', '½×'], ['1', '1×'], ['2', '2×'], ['5', '5×'], ['10', '10×']]} />
              <input aria-label="Multiplier" value={scale} onChange={e => setScale(e.target.value.replace(/[^0-9.]/g, ''))} className={`${inBox} !w-20`} style={boxStyle} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FIELDS.slice(0, 4).map(f => (
                <label key={f.k} className="text-[12px]" style={{ color: C.text2 }}>{f.label}{f.money ? ' ($)' : ''}
                  <input inputMode="decimal" value={own[f.k] ?? ''} onChange={e => setOwn(o => ({ ...o, [f.k]: e.target.value.replace(/[^0-9.]/g, '') }))}
                    placeholder={planLimits ? String(+(planLimits[f.k] * (Number(scale) || 1)).toFixed(2)) : ''} className={`${inBox} mt-1`} style={boxStyle} />
                </label>
              ))}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[12px]" style={{ color: C.text2 }}>Until (empty: no end)
            <input type="date" value={end} onChange={e => setEnd(e.target.value)} className={`${inBox} mt-1 !w-44`} style={{ ...boxStyle, colorScheme: 'dark' }} />
          </label>
          <Btn kind="primary" onClick={save}>{busy ? <><Orb state="connecting" ink="dark" label="Saving" /> Saving…</> : 'Save and tell them'}</Btn>
        </div>
      </section>

      <section className="space-y-3">
        <h4 className="text-[14px] font-semibold">Reset or give extra</h4>
        <Segmented<'both' | 'ai' | 'studio'> value={meter} onChange={setMeter} options={[['both', 'AI and Studio'], ['ai', 'AI'], ['studio', 'Studio']]} />
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => send({ reset: { meters: [...meters], windows: ['s'] } })}><RotateCcw className="w-4 h-4" /> Reset 5 hours</Btn>
          <Btn onClick={() => send({ reset: { meters: [...meters], windows: ['w'] } })}><RotateCcw className="w-4 h-4" /> Reset week</Btn>
          <Btn onClick={() => send({ reset: { meters: [...meters], windows: ['s', 'w'] } })}><RotateCcw className="w-4 h-4" /> Reset both</Btn>
        </div>
        {plan !== 'unlimited' && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: C.text2 }}>
            <span>Give</span>
            <Segmented value={extraN} onChange={setExtraN} options={[['1', '1'], ['2', '2'], ['5', '5'], ['10', '10']]} />
            <span>extra 5-hour {extraN === '1' ? 'allowance' : 'allowances'}</span>
            <Btn onClick={() => send({ extra: Object.fromEntries(meters.map(m => [m, Number(extraN)])) })}><Gift className="w-4 h-4" /> Give</Btn>
          </div>
        )}
        <p className="text-[12px]" style={{ color: C.text3 }}>Extra usage is used only after the plan’s limit runs out, and doesn’t expire.</p>
      </section>

      <label className="block text-[12px]" style={{ color: C.text2 }}>A message with the next change (optional)
        <textarea value={message} onChange={e => setMessage(e.target.value.slice(0, 400))} rows={2} placeholder="Thanks for testing the studio!"
          className="mt-1 w-full rounded-xl px-3 py-2 bg-transparent outline-none text-[14px]" style={boxStyle} />
      </label>
      <p className="text-[12px]" style={{ color: C.text3 }}>They get a notification in the studio for every change.{row.rule?.by ? ` Last changed by ${row.rule.by}.` : ''}</p>
    </div>
  );
}

function PlansEditor({ policy, onSave }: { policy: UsagePolicy; onSave: (p: Partial<UsagePolicy>) => void }) {
  const [tiers, setTiers] = useState(() => JSON.parse(JSON.stringify(policy.tiers)) as UsagePolicy['tiers']);
  const [units, setUnits] = useState({ ...policy.units });
  const [other, setOther] = useState({ aiCallUsd: policy.aiCallUsd, deviceFactor: policy.deviceFactor, networkFactor: policy.networkFactor, guestNetworkFactor: policy.guestNetworkFactor, ownKeyFactor: policy.ownKeyFactor });
  const [ownTiers, setOwnTiers] = useState<PlanTier[]>(policy.ownKeyTiers);
  const set = (t: PlanTier, k: keyof TierLimits, v: string) => setTiers(x => ({ ...x, [t]: { ...x[t], [k]: Number(v.replace(/[^0-9.]/g, '')) || 0 } }));
  return (
    <div className="space-y-6">
      <div className="overflow-x-auto -mx-1">
        <table className="w-full min-w-[560px] text-[14px]">
          <thead><tr style={{ color: C.text2 }}><th className="text-left font-medium py-2 px-1">Limit</th>{PLANS.map(p => <th key={p} className="text-left font-medium py-2 px-1"><Pill tint={PLAN_TINT[p]}>{PLAN_NAME[p]}</Pill></th>)}</tr></thead>
          <tbody>
            {FIELDS.map(f => (
              <tr key={f.k} style={{ borderTop: `0.5px solid ${C.line}` }}>
                <td className="py-2 px-1" style={{ color: C.text2 }}>{f.label}{f.money ? ' ($)' : f.unit ? ` (${f.unit})` : ''}</td>
                {PLANS.map(p => <td key={p} className="py-1.5 px-1"><input aria-label={`${PLAN_NAME[p]} ${f.label}`} inputMode="decimal" value={String(tiers[p][f.k])} onChange={e => set(p, f.k, e.target.value)} className={inBox} style={boxStyle} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h4 className="text-[14px] font-semibold">What work costs on the Studio meter</h4>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {Object.keys(units).map(k => (
            <label key={k} className="text-[12px]" style={{ color: C.text2 }}>{UNIT_NAMES[k] ?? k}
              <input inputMode="decimal" value={String(units[k])} onChange={e => setUnits(u => ({ ...u, [k]: Number(e.target.value.replace(/[^0-9.]/g, '')) || 0 }))} className={`${inBox} mt-1`} style={boxStyle} />
            </label>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {([['aiCallUsd', 'ARC or Gemini call ($)'], ['ownKeyFactor', 'Own ARC key: times further'], ['deviceFactor', 'One device: allowances'], ['networkFactor', 'One network, Free: allowances'], ['guestNetworkFactor', 'One network, guests: allowances']] as const).map(([k, l]) => (
          <label key={k} className="text-[12px]" style={{ color: C.text2 }}>{l}
            <input inputMode="decimal" value={String(other[k])} onChange={e => setOther(o => ({ ...o, [k]: Number(e.target.value.replace(/[^0-9.]/g, '')) || 0 }))} className={`${inBox} mt-1`} style={boxStyle} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: C.text2 }}>
        <span>Who may add their own ARC key</span>
        {(['free', 'pro', 'team'] as PlanTier[]).map(t => {
          const on = ownTiers.includes(t);
          return <button key={t} type="button" aria-pressed={on} onClick={() => setOwnTiers(x => (on ? x.filter(y => y !== t) : [...x, t]))}
            className="rounded-full px-3 h-8 text-[13px] font-medium" style={{ background: on ? 'rgba(10,132,255,0.22)' : 'rgba(255,255,255,0.06)', color: on ? C.text : C.text2 }}>{PLAN_NAME[t]}</button>;
        })}
        <span style={{ color: C.text3 }}>Guests never; you always.</span>
      </div>
      <p className="text-[12px] leading-relaxed" style={{ color: C.text3 }}>
        Each window starts at a person’s first use: 5 hours, and a week. Whichever runs out first stops them; AI then uses the built-in versions and work waits for the window to start again.
        Claude’s calls count at their real cost; a call on someone’s own ARC key counts {other.ownKeyFactor}× less, so it isn’t unlimited. Guests and Free accounts are also counted per device and per network (the numbers above are how many allowances all their accounts share), so new accounts or cleared cookies don’t start over.
      </p>
      <Btn kind="primary" onClick={() => onSave({ tiers, units, ...other, ownKeyTiers: ownTiers })}>Save plans</Btn>
    </div>
  );
}

export function LimitsView({ data, onPolicy, onPerson, onResetAll, busy }: {
  data: UsageOverview; onPolicy: (p: Partial<UsagePolicy>) => void; onPerson: (acct: string, c: PersonChange) => void;
  onResetAll: (c: { meters: ('ai' | 'studio')[]; windows: ('s' | 'w')[]; message: string }) => void; busy?: boolean;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [rMeter, setRMeter] = useState<'both' | 'ai' | 'studio'>('both');
  const [rWin, setRWin] = useState<'s' | 'w' | 'both'>('s');
  const [rMsg, setRMsg] = useState('');
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return ql ? data.rows.filter(r => [r.key, r.name, r.email, PLAN_NAME[r.tier]].some(v => v && String(v).toLowerCase().includes(ql))) : data.rows;
  }, [data.rows, q]);
  const custom = data.rows.filter(r => r.rule).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="People counted (8 days)" value={data.total} icon={Users} tint={C.blue} />
        <Kpi label="Near a limit (80%+)" value={data.near} icon={Gauge} tint={C.orange} />
        <Kpi label="At a limit now" value={data.atLimit} icon={AlertTriangle} tint={C.red} />
        <Kpi label="With their own rule" value={custom} icon={Gift} tint={C.green} />
      </div>

      <Panel title="People" action={
        <label className="flex items-center gap-2 rounded-full px-3 h-9" style={{ background: 'rgba(255,255,255,0.06)' }}>
          <Search className="w-4 h-4" style={{ color: C.text3 }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search people" className="bg-transparent outline-none text-[14px] w-32 sm:w-48" style={{ color: C.text }} />
        </label>}>
        {rows.length ? (
          <ul className="divide-y" style={{ borderColor: C.line }}>
            {rows.map(r => (
              <li key={r.key} className="py-3" style={{ borderColor: C.line }}>
                <button type="button" onClick={() => setOpen(o => (o === r.key ? null : r.key))} className="w-full text-left grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)] gap-3 items-center" aria-expanded={open === r.key}>
                  <span className="min-w-0 flex items-center gap-2">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{r.name || r.email || (r.key.startsWith('anon-') ? 'Guest' : r.key)}</span>
                      <span className="block truncate text-[12px]" style={{ color: C.text3 }}>{r.email && r.name ? r.email : r.key}</span>
                    </span>
                    <Pill tint={PLAN_TINT[r.tier]}>{PLAN_NAME[r.tier]}{r.rule?.scale ? ` ×${r.rule.scale}` : ''}{r.rule?.limits ? ' · own' : ''}</Pill>
                    {r.rule?.until ? <span className="text-[11px] whitespace-nowrap" style={{ color: C.text3 }}>until {new Date(r.rule.until).toLocaleDateString()}</span> : null}
                  </span>
                  <Meters m={r.meters} />
                </button>
                {open === r.key && (
                  <div className="mt-4 rounded-[20px] p-4" style={{ background: 'rgba(255,255,255,0.04)' }}>
                    <PersonLimits key={JSON.stringify(r.rule)} row={r} policy={data.policy} busy={busy} onAct={c => onPerson(r.acct, c)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-center text-[14px]" style={{ color: C.text2 }}>{q ? 'Nobody matches.' : 'Nobody has used the studio in the last 8 days.'}</p>}
      </Panel>

      <Panel title="Plans">
        <PlansEditor key={JSON.stringify(data.policy.tiers) + JSON.stringify(data.policy.units)} policy={data.policy} onSave={onPolicy} />
      </Panel>

      <Panel title="Reset everyone">
        <div className="space-y-3">
          <p className="text-[14px]" style={{ color: C.text2 }}>Starts everyone’s windows again, for example after an outage. Everyone gets a notification.{data.globalReset ? ` Last done ${new Date(data.globalReset).toLocaleString()}.` : ''}</p>
          <div className="flex flex-wrap gap-2">
            <Segmented<'both' | 'ai' | 'studio'> value={rMeter} onChange={setRMeter} options={[['both', 'AI and Studio'], ['ai', 'AI'], ['studio', 'Studio']]} />
            <Segmented<'s' | 'w' | 'both'> value={rWin} onChange={setRWin} options={[['s', '5 hours'], ['w', 'Week'], ['both', 'Both']]} />
          </div>
          <input value={rMsg} onChange={e => setRMsg(e.target.value.slice(0, 400))} placeholder="Message (optional): Sorry about this morning’s outage." className={`${inBox} !h-10`} style={boxStyle} />
          <Btn kind="danger" onClick={() => onResetAll({ meters: rMeter === 'both' ? ['ai', 'studio'] : [rMeter], windows: rWin === 'both' ? ['s', 'w'] : [rWin], message: rMsg })}><RotateCcw className="w-4 h-4" /> Reset everyone</Btn>
        </div>
      </Panel>

      {data.shared.length > 0 && (
        <Panel title="Shared devices and networks near their ceiling">
          <ul className="space-y-3">
            {data.shared.map(s => (
              <li key={s.key} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)] gap-3 items-center">
                <span className="text-[14px]">{s.kind === 'network' ? 'A network' : 'A device'} · {PLAN_NAME[s.tier]} accounts <span className="text-[12px]" style={{ color: C.text3 }}>({s.factor}× one allowance, shared)</span></span>
                <Meters m={s.meters} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
