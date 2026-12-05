/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Code2, MessageSquareText, Workflow } from 'lucide-react';
import { AGENTS } from '../swarm/agents';
import { CAPABILITIES as ENGINE_CAPABILITIES } from '../engine/contract.generated';
import { CountUp, Reveal, useInView } from './landingPanels';
import AiIcon from './AiIcon';
import type { AgentRole } from '../swarm/agents';
import { compareRows, PLAN_INFO, planItems, SPEED_NOTE, WINDOW_NOTE, type PaidPlan, type PlanPolicy, type PlanTier } from '../plans';
import { usePlanPolicy } from '../utils/usePlanPolicy';

// The front page's selling sections: the problems the studio solves, what sets it apart (each with
// a small live picture of the real feature), Claude inside, the plans, and the closing call.
// Everything described here exists in the studio; the plans' prices are the owner's.

const ENGINE_COUNT = Object.keys(ENGINE_CAPABILITIES).length;
const AGENT_COUNT = Object.keys(AGENTS).length;
const TITLES = Object.values(ENGINE_CAPABILITIES as Record<string, { title: string }>).map(c => c.title);

export const C = {
  card: 'rgba(16,16,16,0.86)', line: 'rgba(255,255,255,0.08)', text: '#f5f5f5', soft: '#d6d6d6', mute: '#8b8b8b', dim: '#5c5c5c',
  green: '#7ee787', coral: '#D97757', coralLight: '#F0A27F', champagne: '#E9D7B8',
};
const still = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const H2 = { fontSize: 'clamp(40px, 5.4vw, 80px)', letterSpacing: '-0.03em' } as const;

/** Eyebrow + headline with an italic serif accent, the page's section opener. */
function Heading({ eyebrow, children, center = false, className = '' }: { eyebrow: React.ReactNode; children: React.ReactNode; center?: boolean; className?: string }) {
  return (
    <div className={`${center ? 'text-center mx-auto' : ''} ${className}`}>
      <p className="font-eyebrow text-[15px] sm:text-[16px] tracking-[0.22em] uppercase inline-flex items-center gap-2.5" style={{ color: C.mute }}>{eyebrow}</p>
      <h2 data-skew className="mt-6 font-semibold leading-[1.0]" style={H2}>{children}</h2>
    </div>
  );
}
const Em = ({ children, color }: { children: React.ReactNode; color?: string }) => (
  <em className="font-normal italic" style={{ fontFamily: 'var(--font-display)', color: color ?? C.champagne }}>{children}</em>
);

/** Steps through 0..n-1 every `ms` while on screen (and holds still for reduced motion). */
function useTicker(n: number, ms: number, active: boolean, hold = 0) {
  const [k, setK] = useState(still() ? n - 1 : 0);
  useEffect(() => {
    if (!active || still()) return;
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const next = () => { i = (i + 1) % (n + hold); setK(Math.min(i, n - 1)); t = setTimeout(next, ms); };
    t = setTimeout(next, ms);
    return () => clearTimeout(t);
  }, [n, ms, active, hold]);
  return k;
}

// ------------------------------------------------------------------ problems

const PROBLEMS: Array<{ was: string; fix: string }> = [
  { was: 'One project, five tools: a SQL client, a notebook, a BI tool, slides, and the data copied between them.',
    fix: 'One studio. The same data flows through seven steps, from the first file to the final report.' },
  { was: 'AI assistants that sound sure and make up the numbers.',
    fix: 'AI writes the words, plans and code. Every number is computed by a real engine, and a verifier recomputes it.' },
  { was: 'A notebook that drifts away from the dashboard built on it.',
    fix: 'Notebooks, steps, agents and teammates share live tables. Change one, and everything built on it knows.' },
  { was: 'Results nobody can reproduce a month later.',
    fix: 'Every result keeps its code, parameters and seed, and opens again as a Jupyter notebook.' },
];

export function Problems() {
  return (
    <section id="lp-problems" data-scene="1" data-cursor-scene="problems" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 scroll-mt-24">
      <Reveal><Heading eyebrow="Why it exists">The problems it <Em>solves</Em>.</Heading></Reveal>
      <ol className="mt-16">
        {PROBLEMS.map((p, i) => (
          <li key={p.was} data-strike className="lp-hairline-top grid grid-cols-1 lg:grid-cols-[96px_1fr_1fr] gap-x-10 gap-y-5 py-10 sm:py-12">
            <span className="font-numeral text-[22px] leading-none pt-2" style={{ color: C.dim }}>{String(i + 1).padStart(2, '0')}</span>
            <p className="text-[26px] sm:text-[34px] leading-[1.18] tracking-[-0.015em]" style={{ fontFamily: 'var(--font-display)' }}>
              <span data-was className="lp-strike">{p.was}</span>
            </p>
            <p data-fix className="text-[18px] sm:text-[20px] leading-relaxed lg:pt-2.5" style={{ color: C.soft }}>
              <Check className="inline w-5 h-5 mr-2.5 -mt-1" style={{ color: C.green }} strokeWidth={2.4} />{p.fix}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------------ what sets it apart

/** A feature tile: its live picture on top, its name and one line below; a light follows the pointer. */
function Tile({ label, title, text, className = '', children, href, linkText }: { label: string; title: string; text: string; className?: string; children: React.ReactNode; /** A page that explains the feature (a normal link, so search engines follow it). */ href?: string; linkText?: string }) {
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--sx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--sy', `${e.clientY - r.top}px`);
  };
  return (
    <Reveal className={`lp-lux lp-glass rounded-[28px] overflow-hidden flex flex-col ${className}`}>
      <article data-tile={label} onPointerMove={onMove} className="lp-spot relative flex flex-col h-full">
        <div className="relative flex-1 min-h-[260px] px-7 pt-7 sm:px-9 sm:pt-9">{children}</div>
        <div className="relative px-7 pb-8 pt-6 sm:px-9 sm:pb-9">
          <h3 className="text-[25px] sm:text-[28px] font-semibold leading-tight tracking-[-0.01em]" style={{ fontFamily: 'var(--font-display)' }}>{title}</h3>
          <p className="mt-2.5 text-[16px] sm:text-[17px] leading-relaxed max-w-[560px]" style={{ color: C.mute }}>{text}</p>
          {href && <a href={href} className="lp-foot mt-4 inline-block text-[15px] underline underline-offset-4">{linkText}</a>}
        </div>
      </article>
    </Reveal>
  );
}

const PLAN: Array<{ role: AgentRole; task: string }> = [
  { role: 'data_engineer', task: 'Fill the gaps in tenure and fix the types' },
  { role: 'statistician', task: 'Test whether churn differs across plans' },
  { role: 'ml_engineer', task: 'Train a churn model and explain it' },
  { role: 'verifier', task: 'Recompute every number independently' },
  { role: 'dashboard_designer', task: 'Build the dashboard and the report' },
];

function AgentsVisual() {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  const k = useTicker(PLAN.length + 1, 1150, seen, 3);
  return (
    <div ref={ref}>
      <p className="text-[13px] uppercase tracking-[0.18em]" style={{ color: C.dim }}>Your goal</p>
      <p className="mt-2 text-[19px] sm:text-[21px] leading-snug" style={{ fontFamily: 'var(--font-display)' }}>“Find why customers leave, and build a dashboard.”</p>
      <ol className="mt-6 space-y-1">
        {PLAN.map((s, i) => {
          const state = i < k ? 'done' : i === k ? 'run' : 'wait';
          return (
            <li key={s.role} className="flex items-center gap-3.5 py-2 text-[15px] sm:text-[16px] transition-opacity duration-500" style={{ opacity: state === 'wait' ? 0.38 : 1 }}>
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: AGENTS[s.role].color, boxShadow: state === 'run' ? `0 0 0 5px color-mix(in srgb, ${AGENTS[s.role].color} 22%, transparent)` : 'none', transition: 'box-shadow 400ms' }} />
              <span className="w-[150px] shrink-0 hidden sm:block" style={{ color: C.mute }}>{AGENTS[s.role].name}</span>
              <span className="flex-1 min-w-0 truncate">{s.task}</span>
              <span className="w-16 text-right text-[13px] shrink-0" style={{ color: state === 'done' ? C.green : C.dim }}>
                {state === 'done' ? <Check className="inline w-4 h-4" strokeWidth={2.6} /> : state === 'run' ? <span className="lp-dots">working</span> : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ZeroVisual() {
  return (
    <div className="h-full flex flex-col">
      <p data-bignum className="font-numeral leading-[0.8]" style={{ fontSize: 'clamp(120px, 13vw, 190px)', letterSpacing: '-0.04em' }}>0</p>
      <p className="mt-3 text-[15px]" style={{ color: C.mute }}>numbers written by AI</p>
      <dl className="mt-auto pt-6 text-[14.5px]">
        {([['Words, plans, code', 'Claude'], ['Every number', 'the engine'], ['Checked by', 'the Verification Agent']] as const).map(([a, b]) => (
          <div key={a} className="lp-hairline-top flex justify-between gap-4 py-2.5"><dt style={{ color: C.mute }}>{a}</dt><dd>{b}</dd></div>
        ))}
      </dl>
    </div>
  );
}

function SyncVisual() {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  const phase = useTicker(3, 1300, seen, 2);   // 0 cell runs, 1 the change travels, 2 the studio has it
  return (
    <div ref={ref} className="grid grid-cols-1 sm:grid-cols-[1.45fr_auto_1fr] items-center gap-3 sm:gap-4">
      <div className="rounded-[16px] p-4" style={{ background: '#0b0b0b', border: `1px solid ${C.line}` }}>
        <p className="text-[11.5px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>Jupyter · Python</p>
        <pre className="mt-3 text-[11.5px] xl:text-[12.5px] leading-[1.75] whitespace-pre overflow-hidden" style={{ fontFamily: '"Geist Mono", ui-monospace, monospace', color: '#e6e6e6' }}>
          df = studio.table(<span style={{ color: '#79c0ff' }}>"orders"</span>){'\n'}
          df[<span style={{ color: '#79c0ff' }}>"margin"</span>] = df.revenue - df.cost{'\n'}
          studio.save(df, <span style={{ color: '#79c0ff' }}>"orders"</span>)
        </pre>
      </div>
      <div className="relative hidden sm:block w-12 h-px" style={{ background: C.line }} aria-hidden="true">
        <span className="absolute top-1/2 -translate-y-1/2 w-2 h-2 rounded-full transition-all ease-out" style={{ left: phase >= 1 ? 'calc(100% - 8px)' : '0%', opacity: phase === 1 ? 1 : 0, transitionDuration: '1100ms', background: C.champagne, boxShadow: `0 0 12px ${C.champagne}` }} />
      </div>
      <div className="rounded-[16px] p-4" style={{ background: '#0b0b0b', border: `1px solid ${phase === 2 ? 'rgba(233,215,184,0.45)' : C.line}`, transition: 'border-color 500ms' }}>
        <p className="text-[11.5px] uppercase tracking-[0.16em]" style={{ color: C.dim }}>Studio · orders</p>
        <div className="mt-3 grid grid-cols-3 gap-x-2 text-[12px] sm:text-[13px] tabular-nums">
          {['revenue', 'cost', 'margin'].map(h => <span key={h} className="pb-1.5" style={{ color: h === 'margin' ? (phase === 2 ? C.champagne : 'transparent') : C.mute, transition: 'color 500ms' }}>{h}</span>)}
          {[[120, 80], [95, 70], [210, 150]].map(([r, c]) => (
            <React.Fragment key={r}>
              <span>{r}</span><span>{c}</span>
              <span style={{ opacity: phase === 2 ? 1 : 0, transition: 'opacity 500ms' }}>{r - c}</span>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function AnalysesVisual() {
  const list = [...TITLES, ...TITLES];
  return (
    <div className="h-full grid grid-cols-[auto_1fr] gap-6 sm:gap-10 items-center">
      <div>
        <p className="font-numeral leading-[0.85]" style={{ fontSize: 'clamp(84px, 8vw, 128px)', letterSpacing: '-0.04em' }}><CountUp to={ENGINE_COUNT} duration={1600} /></p>
        <p className="mt-2 text-[15px]" style={{ color: C.mute }}>analyses</p>
      </div>
      <div className="lp-ticker relative h-[230px] overflow-hidden" aria-label={`${ENGINE_COUNT} engine analyses`}>
        <ul className="lp-ticker-track space-y-2.5 text-[15px] sm:text-[16px]" style={{ animationDuration: `${TITLES.length * 1.6}s` }}>
          {list.map((t, i) => <li key={i} aria-hidden={i >= TITLES.length} className="truncate" style={{ color: i % 3 === 0 ? C.text : C.mute }}>{t}</li>)}
        </ul>
      </div>
    </div>
  );
}

function BiVisual() {
  const [ref, seen] = useInView<HTMLDivElement>(0.4, true);
  const bars = [0.42, 0.66, 0.5, 0.88, 0.72, 0.95, 0.61];
  return (
    <div ref={ref} className="flex items-end gap-5 sm:gap-8 h-full">
      <div className="space-y-2.5 pb-1 shrink-0">
        {['Sales.twbx', 'Finance.pbix'].map(f => (
          <p key={f} className="text-[13.5px] px-3.5 py-2 rounded-full" style={{ border: `1px solid ${C.line}`, fontFamily: '"Geist Mono", ui-monospace, monospace' }}>{f}</p>
        ))}
      </div>
      <ArrowRight className="w-5 h-5 mb-3 shrink-0" style={{ color: C.dim }} />
      <div className="flex-1 h-[170px] flex items-end gap-2 sm:gap-2.5 pb-1" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={i} className="flex-1 rounded-t-[6px] origin-bottom" style={{
            height: `${b * 100}%`, transform: `scaleY(${seen || still() ? 1 : 0})`, transition: `transform 900ms cubic-bezier(.2,.8,.2,1) ${i * 90}ms`,
            background: i === 5 ? C.champagne : 'rgba(245,245,245,0.16)',
          }} />
        ))}
      </div>
    </div>
  );
}

function ReproVisual() {
  return (
    <div className="rounded-[16px] p-5" style={{ background: '#0b0b0b', border: `1px solid ${C.line}` }}>
      <p className="text-[12.5px] flex justify-between" style={{ color: C.dim }}><span>churn_model.ipynb</span><span>exported from a run</span></p>
      <pre className="mt-3 text-[12.5px] sm:text-[13.5px] leading-[1.75] whitespace-pre-wrap" style={{ fontFamily: '"Geist Mono", ui-monospace, monospace', color: '#e6e6e6' }}>
        <span style={{ color: C.dim }}># The same analysis, the same answer</span>{'\n'}
        result = studio.run(<span style={{ color: '#79c0ff' }}>"ml.automl"</span>,{'\n'}
        {'    '}table=<span style={{ color: '#79c0ff' }}>"customers"</span>,{'\n'}
        {'    '}params={'{'}<span style={{ color: '#79c0ff' }}>"target"</span>: <span style={{ color: '#79c0ff' }}>"churned"</span>{'}'}){'\n'}
        <span style={{ color: C.dim }}># parameters, seed and data version recorded</span>
      </pre>
    </div>
  );
}

export function Standout() {
  return (
    <section id="lp-standout" data-cursor-scene="standout" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 scroll-mt-24">
      <Reveal className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-10 items-end">
        <Heading eyebrow="What sets it apart">Built for answers you can <Em>trust</Em>.</Heading>
        <p className="text-[18px] sm:text-[20px] leading-relaxed lg:pb-3" style={{ color: C.soft }}>
          Most tools give you one piece: a notebook, a dashboard or a chatbot. The studio joins them, and adds what none of them do on their own.
        </p>
      </Reveal>
      <div className="mt-14 grid grid-cols-1 lg:grid-cols-6 gap-5">
        <Tile label="Agents that do the work" className="lg:col-span-4" title={`${AGENT_COUNT} agents that do the work, on your page`} href="/ai-agents/" linkText="How the AI agents work"
          text="Give a goal in plain English. They plan it, split it across specialists and run every step where you can watch, pause or undo it."><AgentsVisual /></Tile>
        <Tile label="Numbers from real engines" className="lg:col-span-2" title="Numbers you can trust"
          text="AI never writes a metric. The engine computes it, and a second agent re-checks risky results."><ZeroVisual /></Tile>
        <Tile label="Notebooks in sync" className="lg:col-span-3" title="Notebooks in live sync" href="/notebooks/" linkText="About the notebooks"
          text="Save a table in a Python or R cell and it is in the studio about a second later, with lineage and reactive cells."><SyncVisual /></Tile>
        <Tile label="Engine analyses" className="lg:col-span-3" title="Serious statistics, no code" href="/statistics/" linkText="Statistical tests without code"
          text="Causal inference, Bayesian tests, survival, forecasting and AutoML across 12+ model families, with assumptions checked."><AnalysesVisual /></Tile>
        <Tile label="Tableau and Power BI" className="lg:col-span-3" title="Bring your Tableau and Power BI" href="/tableau-power-bi-import/" linkText="Importing Tableau and Power BI files"
          text="Open a workbook and get a dashboard you can edit, filter and pin to your report."><BiVisual /></Tile>
        <Tile label="Reproducible" className="lg:col-span-3" title="Every result, reproducible"
          text="Each analysis keeps its code, parameters, seed and data version, and exports as a notebook."><ReproVisual /></Tile>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Claude

const CLAUDE_POINTS = [
  { Icon: Workflow, title: 'Plans the work', text: `Turns your goal into a plan and hands each part to the right one of ${AGENT_COUNT} specialists.` },
  { Icon: Code2, title: 'Writes the code', text: 'SQL, Python and R that run in real notebooks on your tables, so every step can be read and run again.' },
  { Icon: MessageSquareText, title: 'Explains the results', text: 'Reads what the engines found and tells you what it means, in plain words, for your report.' },
];

export function ClaudeInside() {
  return (
    <section id="lp-claude" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 scroll-mt-24">
      <Reveal className="text-center">
        <p className="font-eyebrow text-[15px] sm:text-[16px] tracking-[0.22em] uppercase inline-flex items-center gap-2.5" style={{ color: C.coralLight }}><AiIcon className="w-[22px] h-[22px]" /> Powered by Claude</p>
        <h2 className="mt-6 font-semibold leading-[0.95]" style={{ fontSize: 'clamp(56px, 9vw, 150px)', letterSpacing: '-0.035em' }}>
          <span style={{ color: C.coralLight }}>Claude</span> <Em color={C.text}>inside</Em>.
        </h2>
        <p className="mt-8 mx-auto max-w-[780px] text-[18px] sm:text-[21px] leading-relaxed" style={{ color: C.soft }}>
          Claude, by Anthropic, is the studio&rsquo;s AI. It reads what you ask, plans the work and drives every agent, while the numbers still come from real engines. If Claude can&rsquo;t answer, a backup model may step in, and without any AI the studio uses built-in answers.
        </p>
      </Reveal>
      <div className="mt-16 grid grid-cols-1 md:grid-cols-3">
        {CLAUDE_POINTS.map(({ Icon, title, text }, i) => (
          <Reveal key={title} className={`py-8 md:py-2 md:px-10 ${i ? 'lp-hairline-top md:border-t-0 md:border-l' : ''}`} style={{ borderColor: C.line }}>
            <Icon className="w-7 h-7" style={{ color: C.coralLight }} strokeWidth={1.6} />
            <h3 className="mt-6 text-[26px] font-semibold" style={{ fontFamily: 'var(--font-display)' }}>{title}</h3>
            <p className="mt-3 text-[17px] leading-relaxed" style={{ color: C.mute }}>{text}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ plans

export type PlanId = PaidPlan;
const PLAN_COLUMNS: { id: PlanTier; name: string }[] = [
  { id: 'guest', name: 'No account' }, { id: 'free', name: 'Free' }, { id: 'pro', name: 'Pro' }, { id: 'team', name: 'Team' },
];

/** Every difference between the plans, from the same numbers the server enforces. */
function PlanTable({ policy }: { policy: PlanPolicy }) {
  const rows = compareRows(policy, ENGINE_COUNT);
  return (
    <div className="mt-16">
      <Reveal><h3 className="text-center text-[30px] sm:text-[40px] font-semibold" style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>Compare the plans</h3></Reveal>
      <div className="mt-8 hidden md:block rounded-[26px] lp-lux lp-glass overflow-x-auto overscroll-x-contain" role="region" aria-label="Plan comparison" tabIndex={0}>
        <table className="w-full min-w-[760px] text-left text-[15px]">
          <thead>
            <tr>
              <th scope="col" className="py-5 pl-6 pr-4 font-normal text-[13px] uppercase tracking-[0.16em]" style={{ color: C.mute }}>What you get</th>
              {PLAN_COLUMNS.map(c => (
                <th key={c.id} scope="col" className="py-5 px-4 text-[17px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: c.id === 'pro' ? C.champagne : C.text }}>{c.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.label} style={{ borderTop: `1px solid ${C.line}` }}>
                <th scope="row" className="py-4 pl-6 pr-4 align-top font-normal w-[26%]" style={{ color: C.soft }}>
                  {r.label}
                  {r.note && <span className="block mt-1 text-[12.5px] leading-snug" style={{ color: C.dim }}>{r.note}</span>}
                </th>
                {PLAN_COLUMNS.map(c => <td key={c.id} className="py-4 px-4 align-top leading-snug" style={{ color: c.id === 'pro' ? C.text : C.soft }}>{r.values[c.id]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phones: each row stacked, the four plans two by two (no sideways scrolling). */}
      <ul className="mt-8 md:hidden rounded-[26px] lp-lux lp-glass divide-y" style={{ borderColor: C.line }} aria-label="Plan comparison">
        {rows.map(r => (
          <li key={r.label} className="px-5 py-5" style={{ borderColor: C.line }}>
            <p className="text-[15px] font-medium" style={{ color: C.text }}>{r.label}</p>
            {r.note && <p className="mt-1 text-[12.5px] leading-snug" style={{ color: C.dim }}>{r.note}</p>}
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
              {PLAN_COLUMNS.map(c => (
                <div key={c.id} className="min-w-0">
                  <dt className="text-[12px] uppercase tracking-[0.12em]" style={{ color: c.id === 'pro' ? C.champagne : C.mute }}>{c.name}</dt>
                  <dd className="mt-0.5 text-[14.5px] leading-snug" style={{ color: C.soft }}>{r.values[c.id]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="mt-8 mx-auto max-w-[900px] space-y-2 text-center text-[14.5px] leading-relaxed" style={{ color: C.mute }}>
        <p><strong className="font-semibold" style={{ color: C.soft }}>Same speed on every plan.</strong> {SPEED_NOTE.replace(/^Every plan runs on the same engines at the same speed\. /, '')}</p>
        <p>{WINDOW_NOTE} AI allowances are shown compared with Free; you never see or pay for AI by the call.</p>
        <p>Pro and Team are planned and not on sale yet; their limits may change before launch. <a href="/pricing/" className="lp-foot underline underline-offset-4">Plans and limits in full</a>.</p>
      </div>
    </div>
  );
}

export function Plans({ cta, onStart, reserved, busy, note, onReserve, onCancel }: {
  cta: string; onStart: () => void; reserved: PlanId | null; busy: boolean; note: string | null;
  onReserve: (p: PlanId) => void; onCancel: () => void;
}) {
  const policy = usePlanPolicy();
  return (
    <section id="lp-plans" data-scene="4" data-cursor-scene="plans" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 scroll-mt-24">
      <Reveal><Heading eyebrow="Plans" center>Start free. <Em>Grow</Em> when you&rsquo;re ready.</Heading></Reveal>
      <Reveal><p className="mt-12 mx-auto max-w-[720px] text-center text-[17px] sm:text-[19px] leading-relaxed" style={{ color: C.soft }}>Every plan has the whole studio at the same speed. Bigger plans let you do more: more work, more AI, more notebooks, bigger files and scheduled pipelines.</p></Reveal>
      <div className="mt-16 grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {PLAN_INFO.map((p, i) => {
          const paid = p.id !== 'free';
          const mine = paid && reserved === p.id;
          const featured = p.id === 'pro';
          return (
            <div key={p.id} data-from={i === 0 ? 'left' : i === 2 ? 'right' : undefined} data-reveal={i === 1 ? '' : undefined}
              className={`relative rounded-[30px] ${featured ? 'lp-sheen' : ''}`}>
              <div className={`relative h-full rounded-[30px] p-8 sm:p-10 flex flex-col ${featured ? '' : 'lp-lux lp-glass'}`}
                style={featured ? { background: 'linear-gradient(180deg, #1a1712 0%, #0e0d0b 100%)', boxShadow: '0 40px 120px -40px rgba(233,215,184,0.28), inset 0 1px 0 rgba(255,255,255,0.08)' } : undefined}>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[30px] font-semibold" style={{ fontFamily: 'var(--font-display)', color: featured ? C.champagne : C.text }}>{p.name}</h3>
                  {paid && <span className="text-[12.5px] px-3 py-1 rounded-full" style={{ border: `1px solid ${featured ? 'rgba(233,215,184,0.4)' : C.line}`, color: featured ? C.champagne : C.mute }}>Coming soon</span>}
                </div>
                <p className="mt-2 text-[16px]" style={{ color: C.mute }}>{p.blurb}</p>
                <p className="mt-9 flex items-baseline gap-2.5">
                  <span className="font-numeral leading-none" style={{ fontSize: 76, letterSpacing: '-0.04em' }}>${p.price}</span>
                  <span className="text-[15px]" style={{ color: C.mute }}>{p.per}</span>
                </p>
                <div className="my-8 h-px" style={{ background: featured ? 'rgba(233,215,184,0.18)' : C.line }} />
                <ul className="space-y-3.5 text-[16px] leading-snug">
                  {planItems(p.id, policy, ENGINE_COUNT).map(t => <li key={t} className="flex items-start gap-3"><Check className="w-[18px] h-[18px] mt-[3px] shrink-0" style={{ color: featured ? C.champagne : C.mute }} strokeWidth={2.2} /><span style={{ color: C.soft }}>{t}</span></li>)}
                </ul>
                <div className="mt-auto pt-10">
                  {!paid && <button type="button" onClick={onStart} className="w-full h-[58px] rounded-full bg-white text-black text-[17px] hover:bg-white/90 transition-colors">{cta}</button>}
                  {paid && !mine && (
                    <button type="button" disabled={busy} data-cur={`reserve-${p.id}`} onClick={() => onReserve(p.id as PlanId)}
                      className={`w-full h-[58px] rounded-full text-[17px] transition-colors disabled:opacity-60 ${featured ? 'text-black hover:brightness-105' : 'lp-outline-btn'}`}
                      style={featured ? { background: C.champagne } : undefined}>
                      {busy ? 'Reserving…' : `Reserve ${p.name}`}
                    </button>
                  )}
                  {mine && (
                    <div className="h-[58px] rounded-full flex items-center justify-between pl-6 pr-2" style={{ border: `1px solid ${featured ? 'rgba(233,215,184,0.45)' : C.line}` }}>
                      <span className="inline-flex items-center gap-2 text-[16px]" style={{ color: featured ? C.champagne : C.text }}><Check className="w-4 h-4" strokeWidth={2.6} /> {p.name} reserved</span>
                      <button type="button" disabled={busy} onClick={onCancel} className="h-10 px-4 rounded-full text-[14px] lp-foot">Cancel</button>
                    </div>
                  )}
                  {paid && <p className="mt-3 text-center text-[13px]" style={{ color: C.dim }}>Planned, not available yet. Reserving is free: no card, nothing to pay now.</p>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p aria-live="polite" className="mt-8 min-h-[24px] text-center text-[15px]" style={{ color: C.soft }}>{note}</p>
      <PlanTable policy={policy} />
    </section>
  );
}

// ------------------------------------------------------------------ the closing call

export function FinalCta({ cta, onStart, onPlans }: { cta: string; onStart: () => void; onPlans: () => void }) {
  return (
    <section className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-44">
      <Reveal className="text-center">
        <h2 className="mx-auto max-w-[1100px] font-semibold leading-[0.98]" style={{ fontSize: 'clamp(44px, 6.6vw, 110px)', letterSpacing: '-0.035em' }}>
          Your data deserves a <Em>whole team</Em>.
        </h2>
        <p className="mt-7 text-[18px] sm:text-[21px]" style={{ color: C.soft }}>Open the studio, bring a file, and watch it work.</p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <button type="button" onClick={onStart} className="h-[62px] px-9 rounded-full bg-white text-black text-[17px] inline-flex items-center gap-2 hover:bg-white/90 transition-colors">{cta} <ArrowRight className="w-4 h-4" /></button>
          <button type="button" onClick={onPlans} className="h-[62px] px-9 rounded-full text-[17px] lp-outline-btn">See plans</button>
        </div>
      </Reveal>
    </section>
  );
}
