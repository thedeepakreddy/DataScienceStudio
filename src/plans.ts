/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The plans, in one place: what each one costs and what it gets. The server's usage limits
// (usage.ts) start from these numbers, and every page that describes the plans (the front page's
// Plans section, /pricing/, the Account sheet) is written from them, so what people read is what
// the server enforces. The owner can change the limits in the owner dashboard; the front page then
// shows the live numbers (GET /api/plans/limits), and these stay the defaults.

export type PlanTier = 'guest' | 'free' | 'pro' | 'team';
export type PaidPlan = 'pro' | 'team';

export interface PlanLimits {
  /** AI allowance in US dollars the studio pays, per 5 hours and per week (people only ever see shares). */
  ai5h: number; aiWeek: number;
  /** Studio work units per 5 hours and per week. */
  studio5h: number; studioWeek: number;
  /** Python or R notebooks running at once. */
  notebooks: number;
  /** The biggest file one upload may be, in MB. */
  uploadMb: number;
  /** Scheduled pipelines on at once. */
  schedules: number;
}

export type WorkUnit = 'analysis' | 'sql' | 'forecast' | 'text' | 'train' | 'automl' | 'pipeline' | 'predict' | 'notebookMinute' | 'upload10Mb';

export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  guest: { ai5h: 0, aiWeek: 0, studio5h: 15, studioWeek: 30, notebooks: 0, uploadMb: 10, schedules: 0 },
  free: { ai5h: 0.10, aiWeek: 0.50, studio5h: 100, studioWeek: 400, notebooks: 2, uploadMb: 100, schedules: 0 },
  pro: { ai5h: 1.20, aiWeek: 5.00, studio5h: 800, studioWeek: 4000, notebooks: 6, uploadMb: 1000, schedules: 10 },
  team: { ai5h: 2.00, aiWeek: 8.00, studio5h: 2000, studioWeek: 10000, notebooks: 10, uploadMb: 2000, schedules: 20 },
};

/** How much each kind of work counts on the Studio meter. */
export const WORK_UNITS: Record<WorkUnit, number> = {
  analysis: 1, sql: 1, forecast: 3, text: 3, train: 5, automl: 10, pipeline: 5, predict: 0.2, notebookMinute: 2, upload10Mb: 1,
};

/** Calls made with a person's own ARC key count this many times less on the AI meter. */
export const OWN_KEY_FACTOR = 10;
/** The plans that may add their own ARC key. */
export const OWN_KEY_PLANS: PlanTier[] = ['pro', 'team'];

/** What the plans' numbers are, as the front page fetches them (the owner may have changed them). */
export interface PlanPolicy { tiers: Record<PlanTier, PlanLimits>; units: Record<WorkUnit, number>; ownKeyFactor: number; ownKeyTiers: PlanTier[] }
export const DEFAULT_PLAN_POLICY: PlanPolicy = { tiers: PLAN_LIMITS, units: WORK_UNITS, ownKeyFactor: OWN_KEY_FACTOR, ownKeyTiers: OWN_KEY_PLANS };

export interface PlanInfo { id: 'free' | PaidPlan; name: string; price: number; per: string; blurb: string; available: boolean }
export const PLAN_INFO: PlanInfo[] = [
  { id: 'free', name: 'Free', price: 0, per: 'forever', blurb: 'The whole studio, to learn and to do real projects.', available: true },
  { id: 'pro', name: 'Pro', price: 19, per: 'a month', blurb: 'For people who analyse data and use the agents every day.', available: false },
  { id: 'team', name: 'Ultra', price: 49, per: 'a month per person', blurb: 'For people and teams with the biggest workloads.', available: false },
];

/** People see the `team` plan as Ultra (its id stays `team`, so saved reservations and limits keep working). */
export const PLAN_NAME: Record<PlanTier, string> = { guest: 'No account', free: 'Free', pro: 'Pro', team: 'Ultra' };

/** Speed: Free runs on a free shared engine; Pro on faster Google Cloud engines; Ultra on faster ones still. */
export const SPEED_TITLE = 'Faster on Pro, fastest on Ultra';
export const SPEED_NOTE = 'Free runs on a free shared cloud engine, which can be slow with big files and heavy jobs. The money from Pro and Ultra pays for faster Google Cloud engines: Pro runs the same work quicker than Free, and Ultra runs on much faster engines, quicker still than Pro. The AI is the same on every plan.';
/** How the limits work, in one sentence. */
export const WINDOW_NOTE = 'Each limit has a 5-hour window and a weekly window, both starting with your first use; whichever runs out first pauses that kind of work until it starts again.';

// ---------------------------------------------------------------- wording

const n = (v: number) => Math.round(v).toLocaleString('en-US');
export const size = (mb: number) => (mb >= 1000 ? `${n(mb / 1000)} GB` : `${n(mb)} MB`);
/** "12×" (one decimal when it isn't whole). */
export const times = (a: number, b: number) => {
  const k = b > 0 ? a / b : 0;
  return `${Number.isInteger(Math.round(k * 10) / 10) ? Math.round(k) : (Math.round(k * 10) / 10).toFixed(1)}×`;
};
const each = (count: number, what: string) => `${n(count)} ${what}${count === 1 ? '' : 's'}`;

/** What a 5-hour Studio window holds, in things people know. */
export function workExamples(units5h: number, u: Record<WorkUnit, number>): string {
  const a = Math.floor(units5h / u.analysis);
  return `about ${n(a)} ${a === 1 ? 'analysis' : 'analyses'}, ${each(Math.floor(units5h / u.train), 'model training')} or ${each(Math.floor(units5h / u.automl), 'AutoML run')}`;
}

/** The AI allowance in words: never dollars, only how it compares with Free. */
export function aiText(t: PlanTier, p: PlanPolicy): string {
  const l = p.tiers[t], f = p.tiers.free;
  if (l.ai5h <= 0 && l.aiWeek <= 0) return 'Not included';
  if (t === 'free') return 'Included, a starter allowance';
  return `${times(l.ai5h, f.ai5h)} Free every 5 hours, ${times(l.aiWeek, f.aiWeek)} every week`;
}

/** The checklist on each plan's card. */
export function planItems(id: PlanInfo['id'], p: PlanPolicy, engineCount: number): string[] {
  const l = p.tiers[id], f = p.tiers.free, u = p.units;
  const own = p.ownKeyTiers.includes(id);
  if (id === 'free') return [
    `All seven steps and all ${engineCount} engine analyses, AutoML included`,
    `${n(l.studio5h)} work units every 5 hours and ${n(l.studioWeek)} a week: ${workExamples(l.studio5h, u)}`,
    'AI agents powered by Claude, with a starter AI allowance',
    `Jupyter (Python and R) and SQL notebooks, ${n(l.notebooks)} running at once`,
    `Uploads up to ${size(l.uploadMb)}`,
    'Work saved, versioned and synced across your devices',
  ];
  return [
    id === 'pro' ? 'Everything in Free' : 'Everything in Pro, with higher limits',
    id === 'pro' ? 'Faster Google Cloud engines: the same work runs quicker than on Free'
      : 'Much faster Google Cloud engines: the same work runs even quicker than on Pro',
    `${times(l.studio5h, f.studio5h)} the work of Free: ${n(l.studio5h)} units every 5 hours, ${n(l.studioWeek)} a week`,
    `${times(l.ai5h, f.ai5h)} the AI allowance of Free every 5 hours (${times(l.aiWeek, f.aiWeek)} weekly)`,
    `${n(l.notebooks)} notebooks at once, uploads up to ${size(l.uploadMb)}`,
    `${n(l.schedules)} scheduled pipelines that re-run your work`,
    ...(own ? [`Your own ARC key for AI: its calls count ${p.ownKeyFactor}× less`] : []),
  ];
}

export interface CompareRow { label: string; values: Record<PlanTier, string>; note?: string }

/** Every difference between the plans, row by row (the front page's table and /pricing/). */
export function compareRows(p: PlanPolicy, engineCount: number): CompareRow[] {
  const all = <T extends string>(f: (t: PlanTier) => T) => ({ guest: f('guest'), free: f('free'), pro: f('pro'), team: f('team') });
  const t = p.tiers;
  return [
    { label: 'Price', values: { guest: '$0', free: '$0', pro: '$19 a month', team: '$49 a month per person' } },
    { label: 'Speed', values: { guest: 'Free shared engine, slower', free: 'Free shared engine, slower', pro: 'Faster Google Cloud engines', team: 'Much faster Google Cloud engines, quicker than Pro' }, note: 'Pro and Ultra pay for faster engines. The AI is the same on every plan.' },
    { label: 'Steps and analyses', values: all(() => `All 7 steps, all ${engineCount} analyses`) },
    { label: 'Studio work every 5 hours', values: all(x => `${n(t[x].studio5h)} units`), note: workUnitsNote(p.units) },
    { label: 'Studio work every week', values: all(x => `${n(t[x].studioWeek)} units`) },
    { label: 'AI agents (Claude)', values: all(x => aiText(x, p)), note: 'Without AI, built-in rules still plan common work and explain results.' },
    { label: 'Your own ARC key for AI', values: all(x => (p.ownKeyTiers.includes(x) ? `Yes, counts ${p.ownKeyFactor}× less` : 'No')) },
    { label: 'Python and R notebooks at once', values: all(x => (t[x].notebooks > 0 ? n(t[x].notebooks) : 'Sign in to use')) },
    { label: 'Biggest upload', values: all(x => size(t[x].uploadMb)) },
    { label: 'Scheduled pipelines', values: all(x => (t[x].schedules > 0 ? n(t[x].schedules) : 'No')) },
    { label: 'Work saved and versioned', values: { guest: 'In this browser', free: 'Yes, on all your devices', pro: 'Yes, on all your devices', team: 'Yes, on all your devices' } },
    { label: 'Available', values: { guest: 'Now', free: 'Now', pro: 'Coming soon, reserve free', team: 'Coming soon, reserve free' } },
  ];
}

export function workUnitsNote(u: Record<WorkUnit, number>): string {
  return `An analysis or SQL query counts ${u.analysis}, a forecast or text analysis ${u.forecast}, model training ${u.train}, AutoML ${u.automl}, `
    + `a pipeline run ${u.pipeline}, a prediction ${u.predict}, a notebook ${u.notebookMinute} a minute and an upload ${u.upload10Mb} per 10 MB.`;
}

// ---------------------------------------------------------------- upgrade suggestions

/** Why the studio suggests a bigger plan: a limit stopped the work, one is nearly used, or the plan leaves a feature out. */
export type UpgradeReason = 'studio' | 'ai' | 'notebooks' | 'upload' | 'schedules';
export interface Upgrade {
  to: 'free' | PaidPlan;
  /** Guests sign in (Free is free); paid plans aren't on sale yet, so they're reserved, free. */
  action: 'signin' | 'reserve';
  text: string;
  button: string;
}

/** The next plan up and what it would give for this reason, or null when there's nothing bigger. Only real numbers. */
export function upgradeFor(plan: string | null | undefined, reason: UpgradeReason, p: PlanPolicy = DEFAULT_PLAN_POLICY): Upgrade | null {
  const t = p.tiers;
  if (plan === 'guest') {
    const f = t.free, g = t.guest;
    const text = {
      studio: `A free account gets ${times(f.studio5h, g.studio5h)} the work (${n(f.studio5h)} units every 5 hours), plus the AI agents and notebooks.`,
      ai: 'A free account includes the AI agents powered by Claude, plus more work and notebooks.',
      notebooks: `A free account runs ${each(f.notebooks, 'Python or R notebook')} at once.`,
      upload: `A free account uploads files up to ${size(f.uploadMb)}.`,
      schedules: 'Sign in for a free account, with the AI agents, notebooks and more work.',
    }[reason];
    return { to: 'free', action: 'signin', text, button: 'Sign in free' };
  }
  if (plan !== 'free' && plan !== 'pro') return null;
  const from = t[plan], to: PaidPlan = plan === 'free' ? 'pro' : 'team', l = t[to], name = PLAN_NAME[to];
  const ownKey = p.ownKeyTiers.includes(to) && !p.ownKeyTiers.includes(plan) ? ', and you can add your own ARC key' : '';
  const text = {
    studio: `${name} gets ${times(l.studio5h, from.studio5h)} the work: ${n(l.studio5h)} units every 5 hours and ${n(l.studioWeek)} a week.`,
    ai: `${name} gets ${times(l.ai5h, from.ai5h)} the AI allowance every 5 hours${ownKey}.`,
    notebooks: `${name} runs ${each(l.notebooks, 'notebook')} at once.`,
    upload: `${name} uploads files up to ${size(l.uploadMb)}.`,
    schedules: `${name} runs up to ${each(l.schedules, 'scheduled pipeline')}.`,
  }[reason];
  return { to, action: 'reserve', text: `${text} ${name} is coming soon: reserve it free, with no card.`, button: `Reserve ${name}` };
}

/** Which reason a stopped request or a meter means. */
export function reasonOf(meter: string | null | undefined): UpgradeReason {
  return meter === 'ai' || meter === 'notebooks' || meter === 'upload' || meter === 'schedules' ? meter : 'studio';
}
