import { describe, expect, it } from 'vitest';
import { bannerText, upgradeReason } from './UsagePanel';
import type { UsageInfo } from '../utils/useUsage';

const info = (plan: UsageInfo['plan'], ai: number, studio: number, signedIn = true): UsageInfo => ({
  plan, planName: plan, signedIn, unlimited: false, ready: true, custom: false, until: null, notices: [], unread: 0, caps: null,
  meters: { ai: { s: { pct: ai, resetsAt: Date.now() + 3_600_000 }, w: { pct: 10, resetsAt: null }, extra: false },
    studio: { s: { pct: studio, resetsAt: Date.now() + 3_600_000 }, w: { pct: 10, resetsAt: null }, extra: false } },
});

describe('the usage banner', () => {
  it('says which limit stopped the work, without repeating the upgrade card', () => {
    const b = bannerText(null, 'You’ve reached your 5-hour Studio limit. It starts again in 2 h. Pro, coming soon, has much more.', 'studio');
    expect(b).toEqual({ text: 'You’ve reached your 5-hour Studio limit. It starts again in 2 h.', level: 'stop', reason: 'studio' });
    expect(bannerText(null, 'Free uploads files up to 100 MB.', 'upload')!.reason).toBe('upload');
    expect(bannerText(null, 'Scheduled pipelines aren’t part of the Free plan.', 'schedules')!.reason).toBe('schedules');
  });

  it('warns near a limit and names the meter for the suggestion', () => {
    expect(bannerText(info('free', 85, 20), null)).toMatchObject({ level: 'warn', reason: 'ai' });
    expect(bannerText(info('free', 10, 100), null)).toMatchObject({ level: 'stop', reason: 'studio' });
    expect(bannerText(info('free', 10, 20), null)).toBeNull();
  });

  it('suggests what the person uses most in the Account sheet', () => {
    expect(upgradeReason(info('free', 60, 20))).toBe('ai');
    expect(upgradeReason(info('free', 10, 20))).toBe('studio');
    expect(upgradeReason(info('guest', 0, 10, false))).toBe('ai');
  });
});
