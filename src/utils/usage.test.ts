import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY, SESSION_MS, baseTier, chargeOf, createUsageLedger, describeStop, effectiveLimits, meterView, readUsagePolicy,
  scaleLimits, usageKey, type Subject,
} from '../../usage';

const free = DEFAULT_POLICY.tiers.free;
const person = (key = 'email:a@x.com', limits = free): Subject => ({ key, limits, scope: 'person' });

describe('usage limits', () => {
  it('treats Gmail dots and +tags as one person, like the engine', () => {
    expect(usageKey('email:John.Smith+promo@Gmail.com')).toBe('email:johnsmith@gmail.com');
    expect(usageKey('email:ana+x@example.com')).toBe('email:ana@example.com');
    expect(usageKey('email:a.na@example.com')).toBe('email:a.na@example.com');
    expect(baseTier(false)).toBe('guest');
    expect(baseTier(true, 'x@mailinator.com')).toBe('guest');
    expect(baseTier(true, 'x@example.com')).toBe('free');
  });

  it('applies the owner’s rule for a person, and drops it when it ends', () => {
    const p = readUsagePolicy({ people: { a: { tier: 'pro', scale: 2 }, b: { limits: { ai5h: 0.5 } }, c: { tier: 'pro', until: 5 } }, tiers: { free: { studio5h: -3 } } });
    expect(p.tiers.free.studio5h).toBe(0);
    expect(effectiveLimits(p, 'a', 'free', 10).limits!.studio5h).toBe(1600);
    expect(effectiveLimits(p, 'b', 'free', 10).limits!.ai5h).toBe(0.5);
    expect(effectiveLimits(p, 'c', 'free', 10).tier).toBe('free');
    expect(effectiveLimits(readUsagePolicy({ people: { u: { tier: 'unlimited' } } }), 'u', 'free', 0).limits).toBeNull();
  });

  it('stops at the limit, lets one last action through, and never lets requests sent together all slip in', () => {
    let now = 1_000_000;
    const led = createUsageLedger(() => now);
    const s = [person()];
    let ok = 0;
    for (let i = 0; i < 30; i++) if (led.reserve(s, 'studio', 10, 'free').ok) ok++;   // 30 AutoML runs at once
    expect(ok).toBe(10);                                                              // 100 units: exactly ten
    const no = led.reserve(s, 'studio', 1, 'free');
    expect(no.ok).toBe(false);
    if (no.stop) {
      expect(no.stop).toMatchObject({ meter: 'studio', window: 's', scope: 'person', resetsAt: 1_000_000 + SESSION_MS });
      expect(describeStop(no.stop, now)).toBe('You’ve reached your 5-hour Studio limit. It starts again in 5 h. Pro, coming soon, has much more.');
    }
    now += SESSION_MS;                                                                // a new 5-hour window
    expect(led.reserve(s, 'studio', 1, 'free').ok).toBe(true);
  });

  it('the week runs out even when 5-hour windows reset', () => {
    let now = 0;
    const led = createUsageLedger(() => now);
    for (let i = 0; i < 4; i++) { expect(led.reserve([person()], 'studio', 100, 'free').ok).toBe(true); now += SESSION_MS; }
    const no = led.reserve([person()], 'studio', 1, 'free');
    expect(no.stop?.window).toBe('w');
  });

  it('uses extra usage only after the plan runs out, and settles the real cost', () => {
    const led = createUsageLedger(() => 0);
    led.load({ 'email:a@x.com': { x: { ai: 0.05 } } });
    const first = led.reserve([person()], 'ai', 0.1, 'free');
    expect(first.ticket?.extraFrom).toBe(null);
    const second = led.reserve([person()], 'ai', 0.004, 'free');
    expect(second.ticket?.extraFrom).toBe('email:a@x.com');
    if (second.ticket) led.settle(second.ticket, 0.01);
    expect(led.entry('email:a@x.com')!.x.ai).toBeCloseTo(0.04);
    expect(led.entry('email:a@x.com')!.ai.s![1]).toBeCloseTo(0.11);
  });

  it('counts guests and free accounts per device and network too, and guests get no AI', () => {
    const led = createUsageLedger(() => 0);
    const guest = DEFAULT_POLICY.tiers.guest;
    const net: Subject = { key: 'g-net:n1', limits: scaleLimits(guest, 2), scope: 'network' };
    for (let i = 0; i < 3; i++) {
      const s = [{ key: `anon-${i}`, limits: guest, scope: 'person' as const }, net];
      expect(led.reserve(s, 'studio', 15, 'guest').ok).toBe(i < 2);                 // a third "new" guest on that network is stopped
    }
    const r = led.reserve([{ key: 'anon-9', limits: guest, scope: 'person' }], 'ai', 0.002, 'guest');
    expect(r.ok).toBe(false);
    if (r.stop) expect(describeStop(r.stop, 0)).toMatch(/AI needs an account/);
  });

  it('merges the engine’s record and keeps what was counted since', () => {
    const led = createUsageLedger(() => 100);
    led.reserve([person()], 'studio', 4, 'free');
    const sent = led.takePending();
    expect(sent).toEqual([{ k: 'email:a@x.com', m: 'studio', a: 4, x: 0, t: 100 }]);
    led.reserve([person()], 'studio', 2, 'free');                                    // counted while the sync was on its way
    led.load({ 'email:a@x.com': { studio: { s: [100, 9], w: [100, 9] } }, __all__: { r: { ai: { s: 0, w: 0 }, studio: { s: 0, w: 0 } } } });
    expect(led.entry('email:a@x.com')!.studio.s![1]).toBe(11);
    expect(meterView(led.entry('email:a@x.com'), free, 100).studio.s.pct).toBe(11);
  });

  it('knows what each request costs', () => {
    const u = DEFAULT_POLICY.units;
    expect(chargeOf('POST', '/api/engine/run/ml.automl', 0, u)).toMatchObject({ meter: 'studio', amount: 10 });
    expect(chargeOf('POST', '/api/engine/run/stats.anova', 0, u)).toMatchObject({ amount: 1 });
    expect(chargeOf('POST', '/api/engine/run/ts.forecast', 0, u)).toMatchObject({ amount: 3 });
    expect(chargeOf('POST', '/api/engine/catalog/query', 0, u)).toMatchObject({ amount: 1 });
    expect(chargeOf('POST', '/api/engine/datasets/upload', 50 * 1024 * 1024, u)).toMatchObject({ amount: 5, kind: 'upload' });
    expect(chargeOf('POST', '/api/kernel/sessions', 0, u)).toEqual({ meter: null, what: 'notebooks' });
    expect(chargeOf('POST', '/api/engine/schedules', 0, u)).toEqual({ meter: null, what: 'schedules' });
    expect(chargeOf('GET', '/api/engine/run/ml.automl', 0, u)).toBeNull();
    expect(chargeOf('POST', '/api/live/publish', 0, u)).toBeNull();
  });
});
