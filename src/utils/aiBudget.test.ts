import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_SETTINGS, createAiBudget, describeBudgetStop, readAiSettings } from '../../aiBudget';

describe('AI settings from the owner', () => {
  it('keeps known routes in the owner’s order and falls back to defaults', () => {
    expect(readAiSettings(undefined)).toEqual(DEFAULT_AI_SETTINGS);
    const s = readAiSettings({ routes: ['arc', 'bogus', 'claude', 'arc'], model: 'claude-sonnet-5-5', effort: 'medium', dailyUsd: 1, userDailyUsd: -2, users: { a: 0.1, b: 'x' } });
    expect(s).toEqual({ routes: ['arc', 'claude'], model: 'claude-sonnet-5-5', effort: 'medium', dailyUsd: 1, userDailyUsd: null, users: { a: 0.1 } });
    expect(readAiSettings({ routes: [] }).routes).toEqual([]);   // every route off
    expect(readAiSettings({ model: 'Robert"); DROP' }).model).toBe('claude-haiku-5-5');
  });
});

describe('daily limits', () => {
  it('stops one person at their limit, then everyone at the total, and starts again the next UTC day', () => {
    let now = Date.parse('2026-12-03T10:00:00Z');
    const b = createAiBudget(() => now);
    const s = readAiSettings({ dailyUsd: 0.01, userDailyUsd: 0.004, users: { vip: 0.02 } });
    b.record('ana', 0.003);
    expect(b.check('ana', s)).toBeNull();
    b.record('ana', 0.002);
    expect(b.check('ana', s)).toEqual({ scope: 'person', limit: 0.004, spent: 0.005 });
    expect(b.check('bo', s)).toBeNull();
    b.record('vip', 0.0049);
    expect(b.check('vip', s)).toBeNull();            // their own, higher limit
    b.record('bo', 0.0002);
    expect(b.check('bo', s)?.scope).toBe('everyone');
    expect(describeBudgetStop({ scope: 'person', limit: 1, spent: 1 })).toMatch(/your AI allowance/);
    now = Date.parse('2026-12-04T00:00:01Z');
    expect(b.check('ana', s)).toBeNull();
    expect(b.today).toEqual({ day: '2026-12-04', usd: 0, calls: 0 });
  });

  it('takes the engine’s totals (other servers) without counting twice', () => {
    const now = Date.parse('2026-12-03T10:00:00Z');
    const b = createAiBudget(() => now);
    b.record('ana', 0.002);
    b.sync('2026-12-03', { ana: 0.002, bo: 0.01 });   // ana's call was already sent to the engine
    expect(b.spentBy('ana')).toBe(0.002);
    expect(b.spentBy('bo')).toBe(0.01);
    expect(b.today.usd).toBeCloseTo(0.012, 9);
    b.sync('2026-12-02', { ana: 5 });                 // yesterday's totals don't count today
    expect(b.spentBy('ana')).toBe(0.002);
    expect(b.check('x', readAiSettings({ dailyUsd: 0.012 }))?.scope).toBe('everyone');
  });
});
