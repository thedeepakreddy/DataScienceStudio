// DESIGN PREVIEW ONLY (dev tool, sample data). Open with: npx vite --port 5174, then /owner-preview.html?tab=overview
// Delete src/ownerPreview/ and owner-preview.html before merging to main.
// DESIGN PREVIEW ONLY — sample data, never committed.
import React from 'react';
import { AbuseView, ErrorsView, HealthView, IssueSheet, OverviewView, SalesView, SettingsView, Shell, UsageView, UserSheet, UsersView, type Section } from '../owner/OwnerDashboard';
import type { Issue, Overview, UserDetail, UserRow } from '../owner/types';

const now = Date.now();
const H = 3600_000;
const series = Array.from({ length: 30 }, (_, i) => ({ day: new Date(now - (29 - i) * 86400_000).toISOString().slice(0, 10), active: Math.round(180 + i * 9 + 40 * Math.sin(i / 2)), signups: Math.round(12 + i * 0.8 + 6 * Math.cos(i)), errors: Math.round(8 + 10 * Math.abs(Math.sin(i / 3))), uses: Math.round(1400 + i * 60 + 300 * Math.sin(i / 2)) }));
const names = ['Bengaluru', 'New York', 'London', 'Paris', 'Berlin', 'São Paulo', 'Lagos', 'Singapore', 'Tokyo', 'San Francisco', 'Sydney', 'Mumbai', 'Dubai', 'Toronto'];
const cities = [[12.97, 77.59, 420, 22], [40.71, -74.0, 380, 18], [51.5, -0.12, 210, 9], [48.85, 2.35, 120, 4], [52.52, 13.4, 160, 6], [-23.55, -46.63, 140, 5], [6.52, 3.37, 90, 3], [1.35, 103.8, 110, 6], [35.68, 139.69, 95, 2], [37.77, -122.42, 260, 12], [-33.87, 151.2, 70, 1], [19.07, 72.87, 300, 14], [25.2, 55.27, 60, 2], [43.65, -79.38, 85, 3]];
const overview: Overview = {
  kpis: { users: 12480, signedIn: 9480, activeToday: 1032, online: 87, active: 6240, activePrev: 5310, errors24h: 96, errorsPrev24h: 73, newUsers: 1220 },
  series, countries: [['IN', 3120], ['US', 2410], ['GB', 980], ['DE', 760], ['BR', 640], ['NG', 410], ['SG', 380]],
  methods: { google: 5740, github: 2620, email: 1120, anonymous: 3000 },
  mostUsed: [['engine:ml.automl', 8120], ['sql', 6400], ['ai', 5930], ['kernel:python', 4210], ['engine:stats.ab_test', 2210], ['engine:ts.forecast', 1890], ['kernel:r', 640], ['github:save', 610]],
  attention: [{ level: 'high', text: 'New error: ml.automl — Input contains NaN · 17 people', where: 'errors' }, { level: 'high', text: 'Heavy usage: visitor anon-7f3c… (Ashburn, US)', where: 'abuse' }, { level: 'medium', text: '4 accounts on one device (Singapore)', where: 'abuse' }, { level: 'medium', text: 'Notebook kernels: 6 out-of-memory crashes', where: 'health' }],
  points: cities.map(([lat, lon, n, on], i) => ({ lat, lon, n, online: on, errors: i === 0 || i === 4 ? 2 : 0, label: names[i] })),
};
const rows: UserRow[] = [
  { acct: 'email:priya@acme.io', name: 'Priya Sharma', email: 'priya@acme.io', provider: 'google', city: 'Bengaluru', country: 'IN', first: now - 50 * 24 * H, last: now - 120_000, runs: 418, ai: 1210, errors: 3, devices: 2, risk: 'low' },
  { acct: 'email:lucas@datafirm.fr', name: 'Lucas Martin', email: 'lucas@datafirm.fr', provider: 'github', city: 'Paris', country: 'FR', first: now - 90 * 24 * H, last: now - 12 * 60_000, runs: 291, ai: 640, errors: 1, devices: 1, risk: 'low' },
  { acct: 'anon-7f3c9a', provider: 'anonymous', city: 'Ashburn', country: 'US', first: now - 5 * H, last: now - 20_000, runs: 1904, ai: 4800, errors: 0, devices: 1, risk: 'high' },
  { acct: 'email:chen.wei@gmail.com', name: 'Chen Wei', email: 'chen.wei@gmail.com', provider: 'email', city: 'Singapore', country: 'SG', first: now - 3 * 24 * H, last: now - H, runs: 37, ai: 85, errors: 2, devices: 3, risk: 'medium' },
  { acct: 'email:amara@health.ng', name: 'Amara Okafor', email: 'amara@health.ng', provider: 'google', city: 'Lagos', country: 'NG', first: now - 100 * 24 * H, last: now - 26 * H, runs: 166, ai: 302, errors: 0, devices: 1, risk: 'low' },
  { acct: 'email:tb22@mailinator.com', name: null, email: 'tb22@mailinator.com', provider: 'email', city: 'Frankfurt', country: 'DE', first: now - 30 * H, last: now - 3 * H, runs: 980, ai: 2900, errors: 0, devices: 1, risk: 'high', suspended: { by: 'deepak', at: now - 2 * H, reason: 'bot', scope: 'all' } },
];
const user: UserDetail = {
  acct: 'email:chen.wei@gmail.com', name: 'Chen Wei', email: 'chen.wei@gmail.com', provider: 'email', city: 'Singapore', country: 'SG', first: now - 3 * 24 * H, last: now - H,
  devices: [{ id: 'd-91ab77c2', browser: 'Chrome 131', os: 'macOS', city: 'Singapore', country: 'SG', first: now - 3 * 24 * H, last: now - H }, { id: 'd-22fe0b19', browser: 'Safari', os: 'iPhone', city: 'Singapore', country: 'SG', first: now - 2 * 24 * H, last: now - 20 * H }, { id: 'd-91ab77c2', browser: 'Chrome', os: 'Windows', city: 'Kuala Lumpur', country: 'MY', first: now - 3 * 24 * H, last: now - 50 * H }],
  places: [], counts: { runs: 37, ai: 85, errors: 2, limited: 0 }, sharedDeviceWith: ['c.w.2@gmail.com', 'wei.c@outlook.com'],
  activity: [{ t: now - H, kind: 'use', what: 'engine:stats.ab_test', ms: 812 }, { t: now - 1.1 * H, kind: 'use', what: 'github:save' }, { t: now - 1.3 * H, kind: 'error', service: 'engine', message: 'ml.automl: Input contains NaN' }, { t: now - 1.5 * H, kind: 'seen', city: 'Singapore' }],
  note: '', flags: [{ id: 'device:d-91ab', kind: 'Many accounts, one device', level: 'medium', who: 'device d-91ab…', detail: '3 accounts used this browser in 7 days.', accts: [] }],
};
const issues: Issue[] = [
  { id: 'a', service: 'engine', level: 'error', message: 'ml.automl: ValueError: Input contains NaN', count: 41, users: 17, names: ['Priya Sharma', 'Lucas Martin', 'Amara Okafor'], first: now - 36 * H, last: now - 240_000, status: 'new', version: 'engine 2.0.0',
    sample: { t: now - 240_000, stack: 'Traceback (most recent call last):\n  File "engine/capabilities/ml.py", line 212, in automl\n    model.fit(X_train, y_train)\n  File "sklearn/ensemble/_forest.py", line 345, in fit\nValueError: Input X contains NaN.', request: 'POST /v2/run/ml.automl · 418 ms', where: 'Model step · agent ML Engineer', browser: 'Chrome 131', os: 'macOS', city: 'Bengaluru', country: 'IN' } },
  { id: 'b', service: 'browser', level: 'error', message: 'TypeError: Cannot read properties of undefined (reading "columns") — DashGrid', count: 23, users: 9, names: ['Lucas Martin'], first: now - 2 * H, last: now - 540_000, status: 'new', version: 'studio 5c0d8e0', sample: { t: now - 540_000 } },
  { id: 'c', service: 'kernels', level: 'error', message: 'Kernel died: out of memory (R, 2.1 GB)', count: 6, users: 4, names: ['Amara Okafor'], first: now - 5 * H, last: now - H, status: 'investigating', sample: { t: now - H } },
  { id: 'd', service: 'studio', level: 'warn', message: 'ARC 429: free model rate limited — used Gemini instead', count: 312, users: 88, names: [], first: now - 200 * H, last: now - 120_000, status: 'known', sample: { t: now } },
];
const issueSeries = series.slice(-14).map((d, i) => ({ day: d.day, engine: 4 + (i % 5), studio: 2 + (i % 3), kernels: i % 2, browser: 1 + (i % 4) }));
const log = [
  { t: now - 3000, kind: 'error', service: 'engine', who: 'Priya Sharma', message: 'POST /v2/run/ml.automl 422 — Input contains NaN in column "tenure" (418 ms)' },
  { t: now - 6000, kind: 'use', who: 'Priya Sharma', what: 'agent run · 7 tasks · 0 AI calls' },
  { t: now - 14000, kind: 'limit', service: 'studio', who: 'anon-7f3c…', message: 'AI: 61 of 60 per minute — refused' },
  { t: now - 21000, kind: 'error', service: 'browser', who: 'Lucas Martin', message: 'TypeError in DashGrid.tsx:131 · Chrome 131 · macOS · /dashboard' },
  { t: now - 32000, kind: 'use', who: 'Lucas Martin', what: 'kernel:python · notebook “Churn deep dive”' },
  { t: now - 50000, kind: 'owner', who: 'deepak', action: 'suspend', target: 'tb22@mailinator.com' },
];
const flags = [
  { id: '1', kind: 'Heavy usage', level: 'high' as const, who: 'Visitor anon-7f3c… (Ashburn, US)', detail: '1,904 analyses and 4,800 AI calls in 24 h.', accts: [] },
  { id: '2', kind: 'Many free workspaces, one network', level: 'high' as const, who: '185.220.101.0/24 (Frankfurt, DE)', detail: '37 anonymous workspaces from one network in 24 h.', accts: [] },
  { id: '3', kind: 'Many accounts, one device', level: 'medium' as const, who: 'device d-91ab… (Singapore)', detail: '3 accounts used this browser in 7 days: chen.wei@gmail.com, c.w.2@gmail.com, wei.c@outlook.com', accts: [] },
  { id: '4', kind: 'Throwaway email', level: 'medium' as const, who: 'tb22@mailinator.com', detail: 'Signed in with a disposable email domain (mailinator.com).', accts: [] },
];

export default function OwnerPreview({ tab, drawer }: { tab: string; drawer: string | null }) {
  const section = tab as Section;
  const go = (s: Section) => { location.search = `?tab=${s}`; };
  return (
    <Shell section={section} onSection={go} alerts={{ errors: 2, abuse: 4 }} owner="deepak@…" tone="calm">
      {section === 'overview' && <OverviewView data={overview} onGo={go} updated="3 s ago" />}
      {section === 'users' && <UsersView rows={rows} total={12480} onOpen={() => {}} query="" onQuery={() => {}} />}
      {section === 'errors' && <ErrorsView issues={issues} series={issueSeries} log={log} onOpen={() => {}} filter="open" onFilter={() => {}} />}
      {section === 'abuse' && <AbuseView flags={flags} rules={{ heavy_runs_24h: 500, heavy_ai_24h: 2000, shared_device_accounts_7d: 3, network_workspaces_24h: 10, rate_limited_1h: 100 }} heaviest={[{ who: 'anon-7f3c…', ai: 4800, runs: 1904 }, { who: 'tb22@mail…', ai: 2900, runs: 980 }, { who: 'Priya S.', ai: 1210, runs: 418 }, { who: 'Lucas M.', ai: 640, runs: 291 }]} suspendedCount={14} onAct={() => {}} />}
      {section === 'sales' && <SalesView />}
      {section === 'usage' && <UsageView mostUsed={overview.mostUsed} series={series} />}
      {section === 'health' && <HealthView services={[{ name: 'Studio', id: 'askdeepakai-studio', status: 'up', ms: 142, version: '5c0d8e0' }, { name: 'Engine', id: 'askdeepakai-engine', status: 'up', ms: 310, version: '2.0.0' }, { name: 'Notebook kernels', id: 'askdeepakai-kernels', status: 'degraded', ms: 1280, version: 'Python + R', detail: '3 of 3 kernel slots in use' }, { name: 'AI', id: 'ARC → Gemini', status: 'up', ms: 1800, detail: '4 % of calls used the fallback' }, { name: 'Storage', id: 'gs://askdeepakai-maps-engine', status: 'up', ms: 38, detail: '18.4 GB' }]} />}
      {section === 'settings' && <SettingsView owners={['deepak@…']} announcement={{ text: '', on: false }} audit={[{ t: now - 2 * H, actor: 'deepak', action: 'suspend', target: 'tb22@mailinator.com', reason: 'bot' }]} onAnnounce={() => {}} />}
      {drawer === '1' && section === 'users' && <UserSheet u={user} onClose={() => {}} onAction={() => {}} />}
      {drawer === '1' && section === 'errors' && <IssueSheet i={issues[0]} onClose={() => {}} onStatus={() => {}} fixPrompt="…" />}
    </Shell>
  );
}
