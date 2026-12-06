/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The owner dashboard: black, liquid glass, Apple-style. Every section takes its data as props,
// so the live app (OwnerApp) and design previews render the same screens.
import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity, AlertTriangle, Ban, Bell, Bug, ChevronRight, CircleDollarSign, Copy, Gauge, Github, Globe2, HeartPulse, LayoutDashboard, LogOut,
  Mail, MapPin, Megaphone, MonitorSmartphone, Search, Server, Settings, ShieldAlert, SlidersHorizontal, Ticket, Users, X,
} from 'lucide-react';
import { AiLimitRow } from './AiView';
import { PersonLimits, type PersonChange } from './LimitsView';
import AppIcon from '../components/AppIcon';
import AiIcon from '../components/AiIcon';
import Globe, { type GlobePoint } from './Globe';
import { avatarUrl, getAvatar } from '../utils/avatar';
import Pulse from './Pulse';
import { Backdrop, Btn, C, FONT, Flag, Glass, Kpi, Panel, Pill, Segmented, levelTint } from './ui';
import type { Flag as FlagT, Issue, LogRow, Overview, Reservations, Service, UsagePolicy, UsageRow, UserDetail, UserRow } from './types';
import Orb from '../components/Orb';

export type Section = 'overview' | 'users' | 'errors' | 'abuse' | 'ai' | 'limits' | 'sales' | 'usage' | 'health' | 'settings';
export const NAV: [Section, string, React.ComponentType<{ className?: string }>][] = [
  ['overview', 'Overview', LayoutDashboard], ['users', 'Users', Users], ['errors', 'Errors & logs', Bug], ['abuse', 'Abuse & security', ShieldAlert],
  ['ai', 'AI', AiIcon], ['limits', 'Limits', SlidersHorizontal], ['sales', 'Sales', CircleDollarSign], ['usage', 'Usage', Gauge], ['health', 'Health', HeartPulse], ['settings', 'Settings', Settings],
];

const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const axis = { tick: { fontSize: 11, fill: C.text3 }, axisLine: false, tickLine: false } as const;
const tip = { contentStyle: { background: 'rgba(28,28,30,0.92)', border: `0.5px solid ${C.line}`, borderRadius: 14, color: C.text, fontSize: 12 }, cursor: { stroke: 'rgba(255,255,255,0.15)' } };
const providerLabel: Record<string, string> = { google: 'Google', github: 'GitHub', email: 'Email link', oidc: 'Single sign-on', anonymous: 'Not signed in' };
const pct = (a: number, b: number) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} %` : undefined);

// ------------------------------------------------------------------ shell
export function Shell({ section, onSection, alerts, owner, children, tone = 'calm' }: {
  section: Section; onSection: (s: Section) => void; alerts: Partial<Record<Section, number>>; owner: string; children: React.ReactNode; tone?: 'calm' | 'warn' | 'alert';
}) {
  const title = NAV.find(n => n[0] === section)![1];
  return (
    <div className="owner-root relative isolate min-h-screen text-[15px] antialiased" style={{ color: C.text, fontFamily: FONT, colorScheme: 'dark' }}>
      {/* Apple's sans-serif for every title here (the studio's display serif stays in the studio). */}
      <style>{`.owner-root h1, .owner-root h2, .owner-root h3 { font-family: inherit; }
.owner-spot-light { background: radial-gradient(420px circle at var(--mx, -999px) var(--my, -999px), rgba(255,255,255,0.075), transparent 45%); opacity: 0; transition: opacity .3s; }
.owner-spot:hover .owner-spot-light { opacity: 1; }
@keyframes owner-spin { to { transform: rotate(360deg); } }`}</style>
      <Backdrop tone={tone} />
      {/* Floating glass sidebar (desktop) */}
      <Glass as="aside" radius={30} strength="regular" className="hidden lg:flex fixed left-4 top-4 bottom-4 w-[248px] flex-col p-3 z-20">
        <div className="flex items-center gap-3 px-3 pt-2 pb-5">
          <AppIcon size={36} tone="onDark" />
          <div className="leading-tight"><p className="text-[15px] font-semibold">Data Science Studio</p><p className="text-[12px]" style={{ color: C.text2 }}>Owner</p></div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Sections">
          {NAV.map(([id, label, Icon]) => {
            const on = id === section;
            return (
              <button key={id} type="button" onClick={() => onSection(id)} data-owner-nav={id}
                className="relative flex items-center gap-3 rounded-[14px] px-3 h-10 text-[14px] text-left transition-colors" style={{ color: on ? C.text : C.text2 }}>
                {on && <motion.span layoutId="nav-on" className="absolute inset-0 rounded-[14px]" style={{ background: 'rgba(255,255,255,0.12)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)' }} transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <Icon className="relative w-[18px] h-[18px]" /><span className="relative flex-1 font-medium">{label}</span>
                {alerts[id] ? <span className="relative min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center" style={{ background: id === 'errors' ? C.red : C.orange, color: '#fff' }}>{alerts[id]}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto px-3 pb-2 text-[12px] flex items-center gap-2" style={{ color: C.text3 }}><img src={avatarUrl(getAvatar())} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" /><span className="truncate flex-1">{owner}</span><a href="/" title="Back to the studio"><LogOut className="w-4 h-4" /></a></div>
      </Glass>

      <div className="lg:pl-[280px]">
        {/* Glass top bar */}
        <header className="sticky top-0 z-10 px-4 sm:px-6 pt-4">
          <Glass as="div" radius={22} strength="soft" className="h-14 flex items-center gap-3 px-5">
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">{title}</h1>
            <span className="ml-auto hidden sm:flex items-center gap-2 text-[12px]" style={{ color: C.text2 }}><span className="w-2 h-2 rounded-full" style={{ background: C.green }} /> Live</span>
            <button type="button" className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: C.fill }} aria-label="Notifications"><Bell className="w-[17px] h-[17px]" /></button>
          </Glass>
        </header>
        <main className="px-4 sm:px-6 pt-5 pb-32 lg:pb-10 max-w-[1500px]">
          <AnimatePresence mode="wait">
            <motion.div key={section} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>{children}</motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* iPhone-style glass tab bar (phones and tablets): four sections and More, as iOS does. */}
      <TabBar section={section} onSection={onSection} alerts={alerts} />
    </div>
  );
}

function TabBar({ section, onSection, alerts }: { section: Section; onSection: (s: Section) => void; alerts: Partial<Record<Section, number>> }) {
  const [more, setMore] = useState(false);
  const main = NAV.slice(0, 4);
  const rest = NAV.slice(4);
  const inMore = rest.some(([id]) => id === section);
  const tab = (id: Section | 'more', label: string, Icon: React.ComponentType<{ className?: string }>, on: boolean, dot: boolean, go: () => void) => (
    <button key={id} type="button" onClick={go} className="relative flex-1 h-14 rounded-[20px] flex flex-col items-center justify-center gap-1 text-[10px] font-medium"
      style={{ color: on ? C.blue : C.text2, background: on ? 'rgba(255,255,255,0.10)' : 'transparent' }}>
      <Icon className="w-[22px] h-[22px]" />{label}
      {dot && <span className="absolute top-2 right-[calc(50%-16px)] w-2 h-2 rounded-full" style={{ background: id === 'errors' ? C.red : C.orange }} />}
    </button>
  );
  return (
    <div className="lg:hidden">
      <AnimatePresence>{more && (
        <motion.div initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} className="fixed right-3 bottom-[88px] z-40 w-56">
          <Glass radius={24} strength="strong" thick className="p-1.5">
            {rest.map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => { setMore(false); onSection(id); }} className="w-full flex items-center gap-3 rounded-[18px] px-3 h-11 text-[15px]"
                style={{ color: id === section ? C.blue : C.text, background: id === section ? 'rgba(255,255,255,0.08)' : 'transparent' }}><Icon className="w-[19px] h-[19px]" />{label}</button>
            ))}
          </Glass>
        </motion.div>)}</AnimatePresence>
      <Glass as="nav" radius={30} strength="strong" tint="rgba(14,14,16,0.88)" className="fixed left-3 right-3 bottom-3 z-30 h-[68px] px-1.5 flex items-center gap-1" aria-label="Sections">
        {main.map(([id, label, Icon]) => tab(id, label.split(' ')[0], Icon, id === section, !!alerts[id], () => { setMore(false); onSection(id); }))}
        {tab('more', 'More', Settings, inMore || more, false, () => setMore(m => !m))}
      </Glass>
    </div>
  );
}

// ------------------------------------------------------------------ overview
export function OverviewView({ data, onGo, updated = 'just now', days = '30', onDays }: { data: Overview; onGo: (s: Section) => void; updated?: string; days?: string; onDays?: (d: string) => void }) {
  const k = data.kpis;
  const tone = k.errors24h > Math.max(20, k.errorsPrev24h * 2) ? 'alert' : data.attention.some(a => a.level === 'high') ? 'warn' : 'calm';
  const totalMethods = Object.values(data.methods).reduce((a, b) => a + b, 0) || 1;
  const maxCountry = Math.max(1, ...data.countries.map(c => c[1]));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.45fr] gap-5">
        <Pulse tone={tone} online={k.online} activeToday={k.activeToday} errors24h={k.errors24h} updated={updated} />
        <Panel title="Where people are, right now" pad="p-5">
          <Globe points={data.points ?? []} hub={[...(data.points ?? [])].filter(p => p.online).sort((a, b) => (b.online ?? 0) - (a.online ?? 0))[0]} height={420} />
          <div className="mt-2 flex flex-wrap gap-3 text-[12px]" style={{ color: C.text2 }}>
            <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: C.green }} /> online</span>
            <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: C.blue }} /> users</span>
            <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: C.red }} /> errors</span>
          </div>
        </Panel>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <Kpi label="Users" value={k.users} delta={`+${k.newUsers.toLocaleString()} new`} deltaNote={`in ${days} d`} icon={Users} tint={C.blue} spark={data.series.map(r => r.signups)} />
        <Kpi label="Signed in" value={k.signedIn} icon={Github} tint={C.purple} />
        <Kpi label={`Active (${days} d)`} value={k.active} delta={pct(k.active, k.activePrev)} good={k.active >= k.activePrev} icon={Activity} tint={C.green} spark={data.series.map(r => r.active)} />
        <Kpi label="Active today" value={k.activeToday} icon={Globe2} tint={C.teal} spark={data.series.map(r => r.uses)} />
        <Kpi label="Errors (24 h)" value={k.errors24h} delta={pct(k.errors24h, k.errorsPrev24h)} good={k.errors24h <= k.errorsPrev24h} icon={Bug} tint={C.red} spark={data.series.map(r => r.errors)} />
        <Kpi label="Revenue" value={0} icon={CircleDollarSign} tint={C.yellow} format={() => '—'} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Panel title="Active people and sign-ups" className="xl:col-span-2" action={<Segmented value={days} onChange={onDays} options={[['7', '7 d'], ['30', '30 d'], ['90', '90 d']]} />}>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.series}>
                <defs>
                  <linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.blue} stopOpacity={0.45} /><stop offset="1" stopColor={C.blue} stopOpacity={0} /></linearGradient>
                  <linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.green} stopOpacity={0.35} /><stop offset="1" stopColor={C.green} stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" {...axis} tickFormatter={d => String(d).slice(5)} interval={Math.max(0, Math.round(data.series.length / 5) - 1)} /><YAxis {...axis} width={34} /><Tooltip {...tip} />
                <Area dataKey="active" name="Active" stroke={C.blue} strokeWidth={2.5} fill="url(#gA)" />
                <Area dataKey="signups" name="Sign-ups" stroke={C.green} strokeWidth={2} fill="url(#gS)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Needs your attention">
          {data.attention.length ? (
            <ul className="space-y-1">
              {data.attention.map(a => (
                <li key={a.text}>
                  <button type="button" onClick={() => onGo(a.where as Section)} className="w-full flex items-start gap-3 rounded-2xl p-2.5 text-left hover:bg-white/5">
                    <span className="mt-1 w-2 h-2 rounded-full shrink-0" style={{ background: levelTint(a.level) }} />
                    <span className="flex-1 text-[14px] leading-snug">{a.text}</span><ChevronRight className="w-4 h-4 shrink-0 mt-0.5" style={{ color: C.text3 }} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-[14px]" style={{ color: C.text2 }}>Nothing needs you right now.</p>}
        </Panel>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Panel title="Countries">
          <ul className="space-y-3">{data.countries.slice(0, 7).map(([c, n]) => (
            <li key={c} className="flex items-center gap-3 text-[14px]"><Flag c={c} /><span className="w-10" style={{ color: C.text2 }}>{c}</span>
              <span className="flex-1 h-[6px] rounded-full overflow-hidden" style={{ background: C.fill }}><motion.span initial={{ width: 0 }} animate={{ width: `${(n / maxCountry) * 100}%` }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} className="block h-full rounded-full" style={{ background: `linear-gradient(90deg, ${C.blue}, ${C.teal})` }} /></span>
              <span className="w-14 text-right tabular-nums">{n.toLocaleString()}</span></li>))}</ul>
        </Panel>
        <Panel title="How people sign in">
          <ul className="space-y-3.5">{Object.entries(data.methods).sort((a, b) => b[1] - a[1]).map(([m, n]) => {
            const tint = m === 'google' ? C.blue : m === 'github' ? C.text : m === 'email' ? C.purple : C.text3;
            return (
              <li key={m}><div className="flex justify-between text-[14px]"><span>{providerLabel[m] ?? m}</span><span className="tabular-nums" style={{ color: C.text2 }}>{Math.round((n / totalMethods) * 100)} %</span></div>
                <div className="mt-1.5 h-[6px] rounded-full" style={{ background: C.fill }}><div className="h-full rounded-full" style={{ width: `${(n / totalMethods) * 100}%`, background: tint }} /></div></li>
            );
          })}</ul>
        </Panel>
        <Panel title="Most used">
          <ol className="space-y-2.5">{data.mostUsed.slice(0, 7).map(([w, n], i) => (
            <li key={w} className="flex items-center gap-3 text-[14px]"><span className="w-5 text-[12px] tabular-nums" style={{ color: C.text3 }}>{i + 1}</span><span className="flex-1 truncate">{w.replace(/^engine:/, '')}</span><span className="tabular-nums" style={{ color: C.text2 }}>{n.toLocaleString()}</span></li>))}</ol>
        </Panel>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ users
export function UsersView({ rows, total, onOpen, query, onQuery }: { rows: UserRow[]; total: number; onOpen: (acct: string) => void; query: string; onQuery: (q: string) => void }) {
  return (
    <Panel pad="p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2 p-2">
        <Glass radius={999} strength="soft" className="flex-1 min-w-[14rem] h-10 flex items-center gap-2 px-4">
          <Search className="w-4 h-4" style={{ color: C.text3 }} />
          <input value={query} onChange={e => onQuery(e.target.value)} placeholder="Search name, email, city, country" className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-[rgba(235,235,245,0.38)]" />
        </Glass>
        <Segmented value="last" options={[['last', 'Recent'], ['risk', 'Risk'], ['runs', 'Usage']]} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-[14px]">
          <thead><tr className="text-left text-[12px]" style={{ color: C.text3 }}>{['Person', 'Signed in with', 'Place', 'Last active', 'Analyses', 'AI calls', 'Devices', 'Risk', ''].map(h => <th key={h} className="font-medium px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map(u => (
            <tr key={u.acct} onClick={() => onOpen(u.acct)} className="cursor-pointer hover:bg-white/[0.04]" style={{ borderTop: `0.5px solid ${C.line}` }}>
              <td className="px-3 py-3"><div className="flex items-center gap-3">
                <img src={`/avatars/${u.avatar && /^[a-z-]+$/.test(u.avatar) ? u.avatar : 'default'}.webp`} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                <span className="min-w-0"><span className="block font-medium truncate">{u.name || (u.provider === 'anonymous' ? 'Visitor' : u.email)}</span><span className="block text-[12px] truncate" style={{ color: C.text3 }}>{u.email || u.acct}</span></span>
              </div></td>
              <td className="px-3" style={{ color: C.text2 }}>{providerLabel[u.provider] ?? u.provider}</td>
              <td className="px-3 whitespace-nowrap"><Flag c={u.country} /> <span style={{ color: C.text2 }}>{[u.city, u.country].filter(Boolean).join(', ') || '—'}</span></td>
              <td className="px-3 whitespace-nowrap" style={{ color: C.text2 }}>{ago(u.last)}</td>
              <td className="px-3 tabular-nums">{u.runs.toLocaleString()}</td><td className="px-3 tabular-nums">{u.ai.toLocaleString()}</td><td className="px-3 tabular-nums">{u.devices}</td>
              <td className="px-3">{u.suspended ? <Pill tint={C.red}>Suspended</Pill> : <Pill tint={levelTint(u.risk)}>{u.risk}</Pill>}</td>
              <td className="px-3"><ChevronRight className="w-4 h-4" style={{ color: C.text3 }} /></td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="px-3 pt-3 text-[12px]" style={{ color: C.text3 }}>{rows.length} of {total.toLocaleString()} · places are approximate (from the network address; IP geolocation by DB-IP)</p>
    </Panel>
  );
}

/** A side sheet (desktop) or bottom sheet (phone), on strong glass. */
export function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.55)' }} onClick={onClose} />
      <motion.div initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 34 }} className="relative w-full lg:max-w-[560px] max-h-[92vh] lg:max-h-none lg:m-3">
        <Glass as="aside" radius={32} strength="strong" thick className="h-full flex flex-col overflow-hidden" style={{ maxHeight: 'inherit' }}>
          <button type="button" onClick={onClose} className="absolute right-4 top-4 w-9 h-9 rounded-full flex items-center justify-center z-10" style={{ background: C.fill }} aria-label="Close"><X className="w-[18px] h-[18px]" /></button>
          <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">{children}</div>
        </Glass>
      </motion.div>
    </div>
  );
}

export function UserSheet({ u, onClose, onAction, usage, onUsage }: {
  u: UserDetail; onClose: () => void; onAction: (action: string, extra?: Record<string, unknown>) => void;
  usage?: { row: UsageRow; policy: UsagePolicy } | null; onUsage?: (c: PersonChange) => void;
}) {
  const [note, setNote] = useState(u.note);
  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center gap-4 pr-10">
        <img src={`/avatars/${u.avatar && /^[a-z-]+$/.test(u.avatar) ? u.avatar : 'default'}.webp`} alt="" className="w-16 h-16 rounded-full object-cover shrink-0" />
        <div className="min-w-0"><h2 className="text-[24px] font-bold tracking-[-0.02em] truncate">{u.name || u.email || 'Visitor'}</h2>
          <p className="text-[14px] truncate" style={{ color: C.text2 }}>{u.email ?? u.acct} · {providerLabel[u.provider ?? 'anonymous']}</p>
          <p className="text-[13px] flex items-center gap-1" style={{ color: C.text3 }}><MapPin className="w-3.5 h-3.5" /> {[u.city, u.country].filter(Boolean).join(', ') || 'Unknown place'} · since {new Date(u.first).toLocaleDateString()}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {u.suspended ? <Btn kind="primary" onClick={() => onAction('unsuspend')}>Lift suspension</Btn> : <Btn kind="danger" onClick={() => onAction('suspend', { scope: 'all' })}><Ban className="w-4 h-4" /> Suspend</Btn>}
        {!u.suspended && <Btn onClick={() => onAction('suspend', { scope: 'ai' })}>Block AI only</Btn>}
        {u.email && <Btn onClick={() => { window.location.href = `mailto:${u.email}`; }}><Mail className="w-4 h-4" /> Email</Btn>}
      </div>
      {u.suspended && <div className="rounded-[20px] p-4 text-[14px]" style={{ background: 'rgba(255,255,255,0.06)' }}><b style={{ color: C.red }}>Suspended</b> {u.suspended.scope === 'ai' ? '(AI only) ' : ''}by {u.suspended.by}, {ago(u.suspended.at)}{u.suspended.reason ? ` — “${u.suspended.reason}”` : ''}</div>}
      {u.flags.map(f => <div key={f.id} className="rounded-[20px] p-4 text-[14px]" style={{ background: 'rgba(255,255,255,0.06)' }}><b style={{ color: levelTint(f.level) }}>{f.kind}.</b> <span style={{ color: C.text2 }}>{f.detail}</span></div>)}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([['Analyses', u.counts.runs], ['AI calls', u.counts.ai], ['Errors hit', u.counts.errors], ['Rate-limited', u.counts.limited]] as const).map(([k, v]) => (
          <div key={k} className="rounded-[20px] p-3" style={{ background: 'rgba(255,255,255,0.06)' }}><p className="text-[12px]" style={{ color: C.text2 }}>{k}</p><p className="text-[22px] font-semibold tabular-nums">{v.toLocaleString()}</p></div>))}
      </div>
      {u.aiToday && <AiLimitRow today={u.aiToday} onSet={v => onAction('ai-limit', { usd: v })} />}
      {usage && onUsage && <section><h3 className="text-[15px] font-semibold mb-3">Usage limits</h3>
        <PersonLimits key={JSON.stringify(usage.row.rule)} row={usage.row} policy={usage.policy} onAct={onUsage} /></section>}
      <section><h3 className="text-[15px] font-semibold mb-2">Devices</h3>
        <ul className="space-y-2">{u.devices.map((d, i) => (
          <li key={`${d.id}${i}`} className="flex items-center gap-3 rounded-2xl p-3" style={{ background: 'rgba(255,255,255,0.05)' }}>
            <MonitorSmartphone className="w-5 h-5" style={{ color: C.text2 }} />
            <span className="flex-1 min-w-0 text-[14px]">{[d.browser, d.os].filter(Boolean).join(' · ') || 'Unknown device'}<span className="block text-[12px]" style={{ color: C.text3 }}><Flag c={d.country} /> {[d.city, d.country].filter(Boolean).join(', ')} · device {d.id.slice(0, 8)}…</span></span>
            <span className="text-[12px]" style={{ color: C.text3 }}>{ago(d.last)}</span>
          </li>))}</ul>
        {u.sharedDeviceWith.length > 0 && <p className="mt-2 text-[13px]" style={{ color: C.orange }}>Also used on these devices: {u.sharedDeviceWith.join(', ')}</p>}
      </section>
      <section><h3 className="text-[15px] font-semibold mb-2">Recent activity</h3>
        <ol className="space-y-2 text-[13px]">{u.activity.slice(0, 12).map((a, i) => (
          <li key={i} className="flex gap-3"><span className="w-16 tabular-nums" style={{ color: C.text3 }}>{clock(a.t).slice(0, 5)}</span>
            <span style={{ color: a.kind === 'error' ? C.red : C.text2 }}>{a.kind === 'use' ? `${a.what}${a.ms ? ` · ${a.ms} ms` : ''}` : a.kind === 'error' ? `${a.service}: ${a.message}` : a.kind === 'seen' ? `Opened the studio${a.city ? ` in ${a.city}` : ''}` : a.kind}</span></li>))}</ol>
      </section>
      <section><h3 className="text-[15px] font-semibold mb-2">Private note</h3>
        <textarea value={note} onChange={e => setNote(e.target.value)} onBlur={() => note !== u.note && onAction('note', { text: note })} rows={3}
          className="w-full rounded-2xl p-3 text-[14px] outline-none resize-none" style={{ background: 'rgba(255,255,255,0.06)', color: C.text }} placeholder="Only owners see notes." /></section>
    </Sheet>
  );
}

// ------------------------------------------------------------------ errors
export function ErrorsView({ issues, series, log, onOpen, filter, onFilter }: {
  issues: Issue[]; series: Record<string, number | string>[]; log: LogRow[]; onOpen: (id: string) => void; filter: string; onFilter: (f: string) => void;
}) {
  const open = issues.filter(i => i.status !== 'resolved');
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Open issues" value={open.length} icon={Bug} tint={C.red} />
        <Kpi label="New" value={issues.filter(i => i.status === 'new').length} icon={AlertTriangle} tint={C.orange} />
        <Kpi label="People affected" value={open.reduce((a, i) => a + i.users, 0)} icon={Users} tint={C.purple} />
        <Kpi label="Errors (period)" value={issues.reduce((a, i) => a + i.count, 0)} icon={Activity} tint={C.teal} />
      </div>
      <Panel title="Errors by service">
        <div style={{ height: 190 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}><CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} /><XAxis dataKey="day" {...axis} tickFormatter={d => String(d).slice(5)} /><YAxis {...axis} width={28} /><Tooltip {...tip} />
              {[['engine', C.red], ['studio', C.orange], ['kernels', C.purple], ['browser', C.teal]].map(([k, c]) => <Bar key={k} dataKey={k} stackId="s" fill={c} radius={k === 'browser' ? [6, 6, 0, 0] : 0} />)}</BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <Panel title="Issues" action={<Segmented value={filter} onChange={onFilter} options={[['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']]} />}>
        <ul className="space-y-1">{issues.map(i => (
          <li key={i.id}><button type="button" onClick={() => onOpen(i.id)} className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-3 py-3 text-left hover:bg-white/5">
            <span className="w-2 h-2 rounded-full" style={{ background: levelTint(i.level) }} /><Pill>{i.service}</Pill>
            <span className="flex-1 min-w-[16rem] text-[14px] font-medium">{i.message}<span className="block text-[12px] font-normal" style={{ color: C.text3 }}>first {ago(i.first)} · last {ago(i.last)}{i.version ? ` · ${i.version}` : ''}</span></span>
            <span className="text-[13px] tabular-nums w-24" style={{ color: C.text2 }}>{i.count.toLocaleString()}×</span>
            <span className="text-[13px] tabular-nums w-20" style={{ color: C.text2 }}>{i.users} people</span>
            <Pill tint={i.status === 'new' ? C.red : i.status === 'resolved' ? C.green : C.text2}>{i.status}</Pill>
          </button></li>))}</ul>
      </Panel>
      <Panel title="Live log" pad="p-4 sm:p-5">
        <div className="rounded-2xl overflow-x-auto font-mono text-[12px]" style={{ background: 'rgba(0,0,0,0.45)' }}>
          {log.map((r, i) => (
            <div key={i} className="flex gap-3 px-3 py-2 min-w-[760px]" style={{ borderTop: i ? `0.5px solid ${C.line}` : undefined }}>
              <span style={{ color: C.text3 }}>{clock(r.t)}</span>
              <span className="w-12" style={{ color: r.kind === 'error' ? C.red : r.kind === 'limit' ? C.orange : r.kind === 'owner' ? C.purple : C.text2 }}>{r.kind === 'use' ? 'info' : r.kind}</span>
              <span className="w-16" style={{ color: C.blue }}>{r.service ?? (r.kind === 'use' ? 'studio' : '')}</span>
              <span className="w-44 truncate" style={{ color: C.text2 }}>{r.who}</span>
              <span>{r.message ?? r.what ?? (r.action ? `${r.action} ${r.target}` : '')}</span>
            </div>))}
        </div>
      </Panel>
    </div>
  );
}

export function IssueSheet({ i, onClose, onStatus, fixPrompt }: { i: Issue; onClose: () => void; onStatus: (s: string) => void; fixPrompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet onClose={onClose}>
      <div className="pr-10"><div className="flex gap-2"><Pill tint={levelTint(i.level)}>{i.level}</Pill><Pill>{i.service}</Pill></div>
        <h2 className="mt-3 text-[22px] font-bold tracking-[-0.02em] leading-tight">{i.message}</h2>
        <p className="mt-1 text-[14px]" style={{ color: C.text2 }}>{i.count.toLocaleString()} times · {i.users} people · first {ago(i.first)}{i.version ? ` · ${i.version}` : ''}</p></div>
      <div className="flex flex-wrap gap-2">
        <Segmented value={i.status} onChange={onStatus} options={[['new', 'New'], ['investigating', 'Looking'], ['known', 'Known'], ['resolved', 'Resolved']]} />
        <Btn kind="primary" onClick={() => { void navigator.clipboard?.writeText(fixPrompt); setCopied(true); }}><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy fix prompt for Claude'}</Btn>
      </div>
      {i.sample.stack && <section><h3 className="text-[15px] font-semibold mb-2">Stack trace</h3><pre className="rounded-2xl p-4 text-[12px] overflow-x-auto" style={{ background: 'rgba(0,0,0,0.5)', color: C.text }}>{i.sample.stack}</pre></section>}
      <section><h3 className="text-[15px] font-semibold mb-2">Last time</h3>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-[14px]">{([['When', new Date(i.sample.t).toLocaleString()], ['Who', i.names[0]], ['Where', i.sample.where], ['Request', i.sample.request ?? i.sample.path], ['Status', i.sample.status], ['Device', [i.sample.browser, i.sample.os].filter(Boolean).join(' · ')], ['Place', [i.sample.city, i.sample.country].filter(Boolean).join(', ')]] as [string, unknown][]).filter(([, v]) => v).map(([k, v]) => (
          <React.Fragment key={k}><dt style={{ color: C.text3 }}>{k}</dt><dd>{String(v)}</dd></React.Fragment>))}</dl></section>
      <section><h3 className="text-[15px] font-semibold mb-2">People affected</h3><p className="text-[14px]" style={{ color: C.text2 }}>{i.names.join(', ')}{i.users > i.names.length ? `, +${i.users - i.names.length}` : ''}</p></section>
    </Sheet>
  );
}

// ------------------------------------------------------------------ abuse
export function AbuseView({ flags, rules, heaviest, suspendedCount, onAct }: {
  flags: FlagT[]; rules: Record<string, number>; heaviest: { who: string; ai: number; runs: number }[]; suspendedCount: number; onAct: (f: FlagT, action: 'suspend' | 'dismiss' | 'review') => void;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Open flags" value={flags.length} icon={ShieldAlert} tint={C.orange} />
        <Kpi label="High risk" value={flags.filter(f => f.level === 'high').length} icon={AlertTriangle} tint={C.red} />
        <Kpi label="Suspended" value={suspendedCount} icon={Ban} tint={C.pink} />
        <Kpi label="Shared devices" value={flags.filter(f => f.kind.startsWith('Many accounts')).length} icon={MonitorSmartphone} tint={C.purple} />
      </div>
      <Panel title="Flags">
        {flags.length ? <ul className="space-y-2">{flags.map(f => (
          <li key={f.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.04)' }}>
            <span className="mt-1.5 w-2.5 h-2.5 rounded-full" style={{ background: levelTint(f.level), boxShadow: `0 0 12px ${levelTint(f.level)}` }} />
            <div className="flex-1 min-w-[16rem]"><p className="text-[15px] font-medium">{f.kind} <span style={{ color: C.text2 }}>· {f.who}</span></p><p className="text-[13px] mt-0.5" style={{ color: C.text2 }}>{f.detail}</p></div>
            <div className="flex gap-2"><Btn onClick={() => onAct(f, 'review')}>Review</Btn><Btn kind="danger" onClick={() => onAct(f, 'suspend')}>Suspend</Btn><Btn kind="plain" onClick={() => onAct(f, 'dismiss')}>Dismiss</Btn></div>
          </li>))}</ul> : <p className="text-[14px]" style={{ color: C.text2 }}>Nothing suspicious right now.</p>}
      </Panel>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Heaviest users · 24 h">
          <div style={{ height: 230 }}><ResponsiveContainer width="100%" height="100%">
            <BarChart layout="vertical" data={heaviest}><XAxis type="number" {...axis} /><YAxis type="category" dataKey="who" {...axis} width={110} /><Tooltip {...tip} />
              <Bar dataKey="ai" name="AI calls" stackId="u" fill={C.orange} /><Bar dataKey="runs" name="Analyses" stackId="u" fill={C.purple} radius={[0, 6, 6, 0]} /></BarChart>
          </ResponsiveContainer></div>
        </Panel>
        <Panel title="What raises a flag">
          <ul className="space-y-3 text-[14px]">{([['More analyses a day than', rules.heavy_runs_24h], ['More AI calls a day than', rules.heavy_ai_24h], ['Accounts on one device (7 d)', rules.shared_device_accounts_7d], ['Free workspaces from one network (24 h)', rules.network_workspaces_24h], ['Rate-limit refusals in an hour', rules.rate_limited_1h]] as const).map(([k, v]) => (
            <li key={k} className="flex items-center justify-between gap-3"><span>{k}</span><Pill>{v?.toLocaleString()}</Pill></li>))}
            <li className="flex items-center justify-between gap-3"><span>Throwaway email domains</span><Pill>flag</Pill></li></ul>
        </Panel>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ sales, usage, health, settings
/** Sales: before payments exist, the plans people reserved on the front page (one per person). */
export function SalesView({ data }: { data: Reservations | null }) {
  if (!data) return <Panel><p className="py-10 flex items-center justify-center gap-2 text-[15px]" style={{ color: C.text2 }} role="status"><Orb state="connecting" ink="light" label="Loading reservations" /> Loading reservations…</p></Panel>;
  const planName = { pro: 'Pro', team: 'Ultra' } as const;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Plans reserved" value={data.total} icon={Ticket} tint={C.orange} spark={data.series.map(d => d.reserved)} />
        <Kpi label={`Pro · $${data.prices.pro} a month`} value={data.plans.pro} icon={Users} tint={C.blue} />
        <Kpi label={`Ultra · $${data.prices.team} a month`} value={data.plans.team} icon={Users} tint={C.purple} />
        <Kpi label="A month, if all of them pay" value={data.monthlyUsd} format={v => `$${Math.round(v).toLocaleString()}`} icon={CircleDollarSign} tint={C.green} />
      </div>
      <Panel title="Reserved per day (30 days)">
        <div style={{ height: 180 }}><ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.series}><CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis dataKey="day" {...axis} tickFormatter={d => String(d).slice(5)} interval={6} /><YAxis {...axis} width={32} allowDecimals={false} /><Tooltip {...tip} />
            <Bar dataKey="reserved" name="Reserved" fill={C.orange} radius={[6, 6, 0, 0]} /></BarChart>
        </ResponsiveContainer></div>
      </Panel>
      <Panel title="Who reserved">
        {data.rows.length ? (
          <ul className="divide-y" style={{ borderColor: C.line }}>
            {data.rows.map(r => (
              <li key={r.acct} className="py-2.5 flex items-center gap-3 text-[14px]">
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium">{r.name || r.email || r.acct}</span>
                  {r.email && r.name && <span className="block truncate text-[12.5px]" style={{ color: C.text3 }}>{r.email}</span>}
                </span>
                {r.country && <span className="text-[12.5px] hidden sm:inline" style={{ color: C.text3 }}>{r.country}</span>}
                <Pill tint={r.plan === 'pro' ? C.blue : C.purple}>{planName[r.plan]}</Pill>
                <span className="tabular-nums text-[12.5px] w-[92px] text-right" style={{ color: C.text2 }}>{new Date(r.at).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-center text-[14px]" style={{ color: C.text2 }}>No reservations yet. People reserve Pro or Ultra from the plans on the front page.</p>}
        <p className="mt-4 text-[12.5px]" style={{ color: C.text3 }}>Nobody has paid: a reservation is a signed-in person saying they want the plan. When payments are added with Stripe, this page shows revenue and payments too.</p>
      </Panel>
    </div>
  );
}

export function UsageView({ mostUsed, series }: { mostUsed: [string, number][]; series: Overview['series'] }) {
  const total = (p: string) => mostUsed.filter(([w]) => w.startsWith(p)).reduce((a, [, n]) => a + n, 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Engine analyses (30 d)" value={total('engine:')} icon={Server} tint={C.blue} /><Kpi label="AI calls (30 d)" value={total('ai')} icon={Activity} tint={C.purple} />
        <Kpi label="Notebook runs (30 d)" value={total('kernel')} icon={Gauge} tint={C.green} /><Kpi label="GitHub saves (30 d)" value={total('github:save')} icon={Github} tint={C.text} />
      </div>
      <Panel title="Everything used, per day">
        <div style={{ height: 220 }}><ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series}><defs><linearGradient id="gU" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.purple} stopOpacity={0.45} /><stop offset="1" stopColor={C.purple} stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} /><XAxis dataKey="day" {...axis} tickFormatter={d => String(d).slice(5)} interval={6} /><YAxis {...axis} width={40} /><Tooltip {...tip} />
            <Area dataKey="uses" name="Uses" stroke={C.purple} strokeWidth={2.5} fill="url(#gU)" /></AreaChart>
        </ResponsiveContainer></div>
      </Panel>
      <Panel title="All features">
        <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2.5 text-[14px]">{mostUsed.map(([w, n]) => <li key={w} className="flex justify-between"><span>{w}</span><span className="tabular-nums" style={{ color: C.text2 }}>{n.toLocaleString()}</span></li>)}</ul>
        <p className="mt-4 text-[12px]" style={{ color: C.text3 }}>Costs are in Google Cloud Billing (console.cloud.google.com/billing), with the budget alert the engine script set.</p>
      </Panel>
    </div>
  );
}

export function HealthView({ services }: { services: Service[] }) {
  const tint = (s: Service['status']) => (s === 'up' ? C.green : s === 'degraded' ? C.orange : C.red);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
      {services.map(s => (
        <Panel key={s.id}>
          <div className="flex items-center gap-3"><span className="relative flex w-3 h-3">{s.status !== 'up' && <span className="absolute inset-0 rounded-full animate-ping" style={{ background: tint(s.status) }} />}<span className="relative w-3 h-3 rounded-full" style={{ background: tint(s.status), boxShadow: `0 0 14px ${tint(s.status)}` }} /></span>
            <h3 className="text-[17px] font-semibold flex-1">{s.name}</h3><Pill tint={tint(s.status)}>{s.status === 'up' ? 'Working' : s.status === 'degraded' ? 'Slow' : 'Down'}</Pill></div>
          <p className="mt-4 text-[40px] font-semibold tabular-nums tracking-[-0.03em]">{s.ms == null ? '—' : <>{s.ms}<span className="text-[18px] ml-1" style={{ color: C.text2 }}>ms</span></>}</p>
          <p className="text-[13px]" style={{ color: C.text2 }}>{s.id}{s.version ? ` · ${s.version}` : ''}</p>
          {s.detail && <p className="mt-2 text-[13px]" style={{ color: C.text3 }}>{s.detail}</p>}
        </Panel>))}
    </div>
  );
}

export function SettingsView({ owners, announcement, audit, onAnnounce }: {
  owners: string[]; announcement: { text: string; on: boolean }; audit: { t: number; actor: string; action: string; target?: string; reason?: string }[]; onAnnounce: (text: string, on: boolean) => void;
}) {
  const [text, setText] = useState(announcement.text);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Panel title="Announcement for everyone">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3} className="w-full rounded-2xl p-3 text-[14px] outline-none resize-none" style={{ background: 'rgba(255,255,255,0.06)', color: C.text }} placeholder="For example: maintenance on Sunday 02:00–02:30 UTC." />
        <div className="mt-3 flex flex-wrap gap-2"><Btn kind="primary" onClick={() => onAnnounce(text, true)}><Megaphone className="w-4 h-4" /> Show to everyone</Btn>{announcement.on && <Btn onClick={() => onAnnounce(text, false)}>Hide</Btn>}</div>
        {announcement.on && <p className="mt-3 text-[13px]" style={{ color: C.green }}>Showing now: “{announcement.text}”</p>}
      </Panel>
      <Panel title="Owners">
        <ul className="space-y-2 text-[14px]">{owners.map(o => <li key={o} className="flex items-center justify-between"><span>{o}</span><Pill tint={C.blue}>Owner</Pill></li>)}</ul>
        <p className="mt-3 text-[12px]" style={{ color: C.text3 }}>Owners are set with OWNER_EMAILS when deploying the studio.</p>
      </Panel>
      <Panel title="What owners did" className="lg:col-span-2">
        <ul className="space-y-2 text-[14px]">{audit.length ? audit.map((a, i) => (
          <li key={i} className="flex gap-4"><span className="w-28 tabular-nums" style={{ color: C.text3 }}>{ago(a.t)}</span><span><b>{a.actor}</b> <span style={{ color: C.text2 }}>{a.action}{a.target ? ` ${a.target}` : ''}{a.reason ? ` — “${a.reason}”` : ''}</span></span></li>))
          : <li style={{ color: C.text2 }}>Nothing yet.</li>}</ul>
      </Panel>
    </div>
  );
}

export type { GlobePoint };
