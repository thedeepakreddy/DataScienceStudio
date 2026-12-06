import { describe, expect, it } from 'vitest';
import { ringView, LOW_LEFT_PCT, type UsageInfo } from '../utils/useUsage';
import { ringSummary } from './UsageRing';
import { took } from './ChatRunCard';
import { SOLAR } from './icons/solar.generated';
import solar from '@iconify-json/solar/icons.json';

const win = (pct: number, resetsAt: number | null = null) => ({ pct, resetsAt });
const usage = (over: Partial<UsageInfo> = {}, studio = [10, 5], ai = [20, 8]): UsageInfo => ({
  plan: 'free', planName: 'Free', signedIn: true, unlimited: false, ready: true,
  meters: { studio: { s: win(studio[0], Date.now() + 2 * 3600_000), w: win(studio[1]), extra: false }, ai: { s: win(ai[0]), w: win(ai[1]), extra: false } },
  caps: null, custom: false, until: null, notices: [], unread: 0, ...over,
});

describe('usage ring', () => {
  it('shows what is left of the tightest limit, green above 20%', () => {
    const v = ringView(usage({}, [38, 21], [34, 12]))!;
    expect(v).toMatchObject({ left: 62, tone: 'ok', meter: 'studio', win: 's' });
  });

  it('turns red at 20% left or less, and is empty at the limit', () => {
    expect(LOW_LEFT_PCT).toBe(20);
    expect(ringView(usage({}, [80, 10]))!.tone).toBe('low');
    expect(ringView(usage({}, [79, 10]))!.tone).toBe('ok');
    expect(ringView(usage({}, [10, 10], [40, 100]))).toMatchObject({ left: 0, tone: 'low', meter: 'ai', win: 'w' });
    expect(ringView(usage({}, [130, 10]))!.left).toBe(0);
  });

  it('ignores the AI meter for guests (they have none) and hides for unlimited accounts', () => {
    expect(ringView(usage({ signedIn: false, plan: 'guest' }, [30, 10], [100, 100]))!.meter).toBe('studio');
    expect(ringView(usage({ unlimited: true }))).toBeNull();
    expect(ringView(null)).toBeNull();
  });

  it('says which limit is tight and when it starts again', () => {
    expect(ringSummary(ringView(usage({}, [38, 21]))!)).toMatch(/^Your tightest limit · starts again in /);
    expect(ringSummary(ringView(usage({}, [88, 21]))!)).toMatch(/^Studio work, this 5 hours · starts again in /);
    expect(ringSummary({ left: 0, tone: 'low', meter: 'ai', win: 'w', resetsAt: null })).toBe('AI limit reached, this week · starts with your next use');
  });
});

describe('run card', () => {
  it('says how long a step took', () => {
    expect(took({ startedAt: 1000, endedAt: 1400 })).toBe('0.4 s');
    expect(took({ startedAt: 1000, endedAt: 1020 })).toBe('under 0.1 s');
    expect(took({ startedAt: 0, endedAt: 12_300 })).toBe('12 s');
    expect(took({ startedAt: 0, endedAt: 65_000 })).toBe('1 min 5 s');
    expect(took({ startedAt: 5, endedAt: undefined })).toBeNull();
  });
});

describe('icons', () => {
  it('are the Solar icons themselves (regenerate with scripts/gen_icons.ts)', () => {
    const bodies = new Set(Object.values((solar as { icons: Record<string, { body: string }> }).icons).map(i => i.body));
    for (const [name, i] of Object.entries(SOLAR)) expect(bodies.has(i.body), name).toBe(true);
  });
});
