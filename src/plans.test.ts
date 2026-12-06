import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, DEFAULT_TIERS, DEFAULT_UNITS } from '../usage';
import { compareRows, DEFAULT_PLAN_POLICY, planItems, reasonOf, upgradeFor, workExamples } from './plans';

describe('plans', () => {
  it('are the numbers the server enforces', () => {
    expect(DEFAULT_TIERS).toEqual(DEFAULT_PLAN_POLICY.tiers);
    expect(DEFAULT_UNITS).toEqual(DEFAULT_PLAN_POLICY.units);
    expect(DEFAULT_POLICY.ownKeyFactor).toBe(DEFAULT_PLAN_POLICY.ownKeyFactor);
    expect(DEFAULT_POLICY.ownKeyTiers).toEqual(DEFAULT_PLAN_POLICY.ownKeyTiers);
  });

  it('describe the work in things people know', () => {
    expect(workExamples(100, DEFAULT_UNITS)).toBe('about 100 analyses, 20 model trainings or 10 AutoML runs');
  });

  it('list real limits on each card', () => {
    const free = planItems('free', DEFAULT_PLAN_POLICY, 119);
    expect(free).toContain('Uploads up to 100 MB');
    expect(free.join(' ')).toContain('100 work units every 5 hours and 400 a week');
    const pro = planItems('pro', DEFAULT_PLAN_POLICY, 119);
    expect(pro).toContain('8× the work of Free: 800 units every 5 hours, 4,000 a week');
    expect(pro).toContain('12× the AI allowance of Free every 5 hours (10× weekly)');
    expect(pro).toContain('6 notebooks at once, uploads up to 1 GB');
    expect(planItems('team', DEFAULT_PLAN_POLICY, 119)).toContain('20 scheduled pipelines that re-run your work');
  });

  it('say Pro runs on faster engines and Ultra on faster still, and never show dollars', () => {
    const rows = compareRows(DEFAULT_PLAN_POLICY, 119);
    expect(rows.find(r => r.label === 'Speed')!.values).toEqual({ guest: 'Free shared engine, slower', free: 'Free shared engine, slower', pro: 'Faster Google Cloud engines', team: 'Much faster Google Cloud engines, quicker than Pro' });
    expect(planItems('pro', DEFAULT_PLAN_POLICY, 119)).toContain('Faster Google Cloud engines: the same work runs quicker than on Free');
    expect(planItems('team', DEFAULT_PLAN_POLICY, 119)).toContain('Much faster Google Cloud engines: the same work runs even quicker than on Pro');
    expect(planItems('team', DEFAULT_PLAN_POLICY, 119)).toContain('20× the work of Free: 2,000 units every 5 hours, 10,000 a week');
    expect(planItems('free', DEFAULT_PLAN_POLICY, 119).join(' ')).not.toMatch(/faster/i);
    expect(JSON.stringify(rows.filter(r => r.label !== 'Price'))).not.toMatch(/\$/);
    expect(rows.find(r => r.label.startsWith('AI'))!.values.pro).toBe('12× Free every 5 hours, 10× every week');
  });
});

describe('upgrade suggestions', () => {
  it('ask guests to sign in, free people to reserve Pro and Pro people Ultra', () => {
    expect(upgradeFor('guest', 'studio')).toMatchObject({ to: 'free', action: 'signin', button: 'Sign in free' });
    expect(upgradeFor('guest', 'studio')!.text).toContain('6.7× the work');
    expect(upgradeFor('free', 'studio')).toMatchObject({ to: 'pro', action: 'reserve', button: 'Reserve Pro' });
    expect(upgradeFor('free', 'studio')!.text).toBe('Pro gets 8× the work: 800 units every 5 hours and 4,000 a week. Pro is coming soon: reserve it free, with no card.');
    expect(upgradeFor('free', 'ai')!.text).toContain('12× the AI allowance every 5 hours, and you can add your own ARC key');
    expect(upgradeFor('free', 'schedules')!.text).toContain('Pro runs up to 10 scheduled pipelines');
    expect(upgradeFor('pro', 'upload')!.text).toContain('Ultra uploads files up to 2 GB');
    expect(upgradeFor('pro', 'ai')!.text).not.toContain('ARC key');
  });

  it('suggest nothing on the biggest plans', () => {
    expect(upgradeFor('team', 'studio')).toBeNull();
    expect(upgradeFor('unlimited', 'ai')).toBeNull();
  });

  it('read the reason from a stopped request', () => {
    expect(reasonOf('ai')).toBe('ai');
    expect(reasonOf('upload')).toBe('upload');
    expect(reasonOf('studio')).toBe('studio');
    expect(reasonOf(undefined)).toBe('studio');
  });
});

describe('live plan limits', async () => {
  const { readPlanPolicy } = await import('./utils/usePlanPolicy');
  it('use the owner’s numbers and keep defaults for anything missing or odd', () => {
    const p = readPlanPolicy({ tiers: { pro: { studio5h: 900, uploadMb: -1 } }, units: { train: 6 }, ownKeyTiers: ['team', 'nope'] });
    expect(p.tiers.pro.studio5h).toBe(900);
    expect(p.tiers.pro.uploadMb).toBe(1000);
    expect(p.tiers.free).toEqual(DEFAULT_PLAN_POLICY.tiers.free);
    expect(p.units.train).toBe(6);
    expect(p.ownKeyTiers).toEqual(['team']);
    expect(readPlanPolicy(null)).toEqual(DEFAULT_PLAN_POLICY);
  });
});

describe('the engine’s copy of the plans', () => {
  it('has the same default limits', async () => {
    const fs = await import('node:fs');
    const py = fs.readFileSync(new URL('../mlops_service/engine/usage.py', import.meta.url), 'utf8');
    for (const [tier, l] of Object.entries(DEFAULT_PLAN_POLICY.tiers)) {
      const line = py.match(new RegExp(`"${tier}": \\{"ai5h"[^}]*\\}`))![0];
      const parsed = JSON.parse(line.slice(line.indexOf('{')));
      expect(parsed, tier).toEqual(l);
    }
  });
});
