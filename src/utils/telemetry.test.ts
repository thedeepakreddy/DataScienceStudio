import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import { createTelemetry, isOwner, ownerEmails, parseAgent, useOf, type OwnerEvent } from '../../telemetry';
import { maskIp, placeFrom } from '../../geo';

// A small studio: the session comes from test headers; the collector and the suspension check
// run in front of a few routes, as in server.ts.
const sent: OwnerEvent[][] = [];
let failSend = false;
const tel = createTelemetry({
  version: 'test-1',
  geo: ip => (ip.endsWith('127.0.0.1') || ip === '::1' ? { city: 'Lyon', country: 'FR', lat: 45.8, lon: 4.8 } : null),
  send: async evs => { if (failSend) throw new Error('down'); sent.push(evs); },
  readState: async () => ({ suspended: { 'email:bad@example.com': { scope: 'all', reason: 'bot' }, 'email:noai@example.com': { scope: 'ai', reason: 'cost' } }, announcement: { text: 'Maintenance at 6 pm', on: true } }),
});
const app = express();
app.use((req, _res, next) => {
  const email = req.get('x-test-email');
  req.session = email ? { sid: 's', kind: 'user', email, provider: 'google', acct: `email:${email}`, name: 'Test', iat: 0, exp: 9e9 } as any
    : { sid: 's', kind: 'anon', iat: 0, exp: 9e9 } as any;
  req.workspace = email ? 'u-1' : 'anon-abc';
  next();
});
app.use(tel.middleware);
app.use(express.json());
app.use(tel.enforce);
app.post('/api/engine/run/ml.automl', (_req, res) => { res.json({ ok: true }); });
app.post('/api/sql-assistant', (_req, res) => { res.json({ sql: 'SELECT 1' }); });
app.get('/api/data', (_req, res) => { res.json({}); });
app.post('/api/boom', (_req, res) => { res.status(500).json({ error: 'Database exploded' }); });
app.post('/api/engine/broken', (_req, res) => { res.status(500).json({ error: 'engine-side' }); });
app.get('/api/limited', (_req, res) => { res.status(429).json({ error: 'slow down' }); });
app.post('/api/telemetry/error', (req, res) => { res.status(tel.browserError(req, req.body) ? 204 : 400).end(); });
let base = '';
let server: any;
beforeAll(async () => {
  await tel.refreshState();
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server?.close(); tel.stop(); });

const call = (path: string, init: RequestInit & { email?: string } = {}) => fetch(base + path, {
  ...init, headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ...(init.email ? { 'x-test-email': init.email } : {}), ...(init.headers as any) },
});
const settle = () => new Promise(r => setTimeout(r, 30));

describe('the owner collector', () => {
  it('notes who is here (account, device, browser, rough place, masked network) once every few minutes', async () => {
    const r = await call('/api/data', { email: 'ana@example.com' });
    const cookie = r.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^dss_device=d-[A-Za-z0-9_-]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax/);
    await call('/api/data', { email: 'ana@example.com', headers: { cookie: cookie.split(';')[0] } });
    await settle(); await tel.flush();
    const seen = sent.flat().filter(e => e.kind === 'seen' && e.acct === 'email:ana@example.com');
    expect(seen).toHaveLength(1);                     // the second request with the same device isn't "seen" again
    expect(seen[0]).toMatchObject({ email: 'ana@example.com', name: 'Test', provider: 'google', ws: 'u-1', browser: 'Chrome 131', os: 'macOS',
      mobile: false, city: 'Lyon', country: 'FR', lat: 45.8, lon: 4.8, net: '127.0.0.0/24', device: cookie.split(';')[0].split('=')[1] });
    expect(JSON.stringify(seen[0])).not.toContain('127.0.0.1');   // never the full address
  });

  it('counts uses, studio failures (with the message), rate-limit refusals; leaves engine-side failures to the engine', async () => {
    sent.length = 0;
    await call('/api/engine/run/ml.automl', { method: 'POST', body: '{}', email: 'bo@example.com' });
    await call('/api/sql-assistant', { method: 'POST', body: '{}' });
    await call('/api/boom', { method: 'POST', body: '{}' });
    await call('/api/engine/broken', { method: 'POST', body: '{}' });
    await call('/api/limited');
    await settle(); await tel.flush();
    const evs = sent.flat();
    expect(evs.filter(e => e.kind === 'use').map(e => [e.acct, e.what, e.ok])).toEqual([['email:bo@example.com', 'engine:ml.automl', true], ['anon-abc', 'ai', true]]);
    const errs = evs.filter(e => e.kind === 'error');
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ service: 'studio', status: 500, message: 'POST /api/boom 500 — Database exploded', version: 'test-1', browser: 'Chrome 131' });
    expect(evs.filter(e => e.kind === 'limit')).toHaveLength(1);
  });

  it('keeps browser errors with their stack and page', async () => {
    sent.length = 0;
    expect((await call('/api/telemetry/error', { method: 'POST', body: JSON.stringify({ message: 'TypeError: x is undefined', stack: 'at DashGrid (DashGrid.tsx:131)', where: '/dashboard' }) })).status).toBe(204);
    expect((await call('/api/telemetry/error', { method: 'POST', body: '{}' })).status).toBe(400);
    await tel.flush();
    expect(sent.flat().find(e => e.kind === 'error')).toMatchObject({ service: 'browser', message: 'TypeError: x is undefined', stack: 'at DashGrid (DashGrid.tsx:131)', where: '/dashboard', acct: 'anon-abc', city: 'Lyon' });
  });

  it('keeps events when the engine is down and sends them later', async () => {
    sent.length = 0; failSend = true;
    await call('/api/sql-assistant', { method: 'POST', body: '{}' });
    await settle(); await tel.flush();
    expect(tel.queued).toBeGreaterThan(0);
    failSend = false; await tel.flush();
    expect(tel.queued).toBe(0);
    expect(sent.flat().some(e => e.kind === 'use')).toBe(true);
  });

  it('refuses suspended accounts: everything, or only AI', async () => {
    const all = await call('/api/data', { email: 'bad@example.com' });
    expect(all.status).toBe(403);
    expect(await all.json()).toMatchObject({ code: 'suspended', scope: 'all' });
    expect((await call('/api/data', { email: 'noai@example.com' })).status).toBe(200);
    const ai = await call('/api/sql-assistant', { method: 'POST', body: '{}', email: 'noai@example.com' });
    expect(ai.status).toBe(403);
    expect((await ai.json()).error).not.toContain('cost');          // the owner's private reason stays private
    expect(tel.state.announcement.text).toBe('Maintenance at 6 pm');
  });
});

describe('owner helpers', () => {
  it('owners are signed-in people with a verified email in OWNER_EMAILS', () => {
    const owners = ownerEmails({ OWNER_EMAILS: 'Me@Example.com, other@x.io' });
    const req = (s: any) => ({ session: s }) as any;
    expect(isOwner(req({ kind: 'user', email: 'me@example.com', acct: 'email:me@example.com' }), owners)).toBe(true);
    expect(isOwner(req({ kind: 'user', email: 'me@example.com', acct: 'https://idp|123' }), owners)).toBe(false);   // email not verified
    expect(isOwner(req({ kind: 'user', email: 'you@example.com', acct: 'email:you@example.com' }), owners)).toBe(false);
    expect(isOwner(req({ kind: 'anon' }), owners)).toBe(false);
    expect(ownerEmails({}).size).toBe(0);
  });

  it('masks addresses and keeps only a rounded place', () => {
    expect(maskIp('203.0.113.77')).toBe('203.0.113.0/24');
    expect(maskIp('::ffff:198.51.100.9')).toBe('198.51.100.0/24');
    expect(maskIp('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::/48');
    expect(maskIp('2001:db8::1')).toBe('2001:db8:0::/48');
    expect(maskIp('nonsense')).toBeNull();
    expect(placeFrom({ city: { names: { en: 'Pune' } }, country: { iso_code: 'IN' }, location: { latitude: 18.52043, longitude: 73.85674 } }))
      .toEqual({ city: 'Pune', country: 'IN', lat: 18.5, lon: 73.9 });
    expect(placeFrom(null)).toBeNull();
  });

  it('reads browsers and names what a request uses', () => {
    expect(parseAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'))
      .toEqual({ browser: 'Safari 17', os: 'iPhone', mobile: true });
    expect(parseAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0').browser).toBe('Edge 131');
    expect(useOf('POST', '/api/engine/catalog/query')).toBe('sql');
    expect(useOf('POST', '/api/kernel/sessions', { language: 'r' })).toBe('kernel:r');
    expect(useOf('POST', '/api/github/commit')).toBe('github:save');
    expect(useOf('GET', '/api/engine/run/x')).toBeNull();
  });
});

describe('profile pictures', () => {
  it('the chosen picture goes with "seen", so the owner sees it', async () => {
    sent.length = 0;
    await call('/api/data', { email: 'pic@example.com', headers: { cookie: 'dss_avatar=space-cat' } });
    await call('/api/data', { email: 'pic2@example.com', headers: { cookie: 'dss_avatar=<script>' } });
    await settle(); await tel.flush();
    const seen = sent.flat().filter(e => e.kind === 'seen');
    expect(seen.find(e => e.acct === 'email:pic@example.com')?.avatar).toBe('space-cat');
    expect(seen.find(e => e.acct === 'email:pic2@example.com')?.avatar).toBeUndefined();
  });
});
