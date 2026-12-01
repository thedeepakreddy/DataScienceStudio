import { describe, expect, it } from 'vitest';
import { fixPrompt } from './fixPrompt';
import type { Issue } from './types';

describe('the fix prompt for Claude', () => {
  it('has what is needed to fix the error, and names no person', () => {
    const i: Issue = {
      id: 'x', service: 'engine', level: 'error', message: "ml.automl: Input contains NaN in column 'tenure'", count: 41, users: 17,
      names: ['Priya Sharma', 'priya@acme.io'], first: Date.UTC(2026, 10, 30), last: Date.UTC(2026, 11, 1), status: 'new', version: 'engine 2.0.0',
      sample: { t: 0, stack: 'Traceback…\nValueError: Input X contains NaN.', request: 'POST /v2/run/ml.automl · 418 ms', status: 422, browser: 'Chrome 131', os: 'macOS', acct: 'email:priya@acme.io', city: 'Pune' },
    };
    const p = fixPrompt(i);
    expect(p).toContain('thedeepakreddy/DataScienceStudio');
    expect(p).toContain('mlops_service/');
    expect(p).toContain('41 times, 17 people');
    expect(p).toContain('POST /v2/run/ml.automl · 418 ms → 422');
    expect(p).toContain('ValueError: Input X contains NaN.');
    expect(p).toContain('CLAUDE.md');
    for (const secret of ['Priya', 'priya@acme.io', 'Pune']) expect(p).not.toContain(secret);
  });
});
