import { describe, expect, it } from 'vitest';
import { TEMPLATES, guessFields } from './templates';
import type { CapabilityName } from '../engine/contract.generated';

const CAPS: CapabilityName[] = ['ml.automl', 'exp.ab_test', 'ts.forecast', 'unsup.cluster', 'causal.propensity'];

describe('notebook templates', () => {
  const cols = ['customer_id', 'order_date', 'region', 'amount', 'variant', 'converted', 'promo', 'age', 'Churn'];
  it('guess sensible columns, never one twice', () => {
    const ab = TEMPLATES.find(t => t.id === 'ab')!;
    expect(guessFields(ab, cols)).toEqual({ variant: 'variant', metric: 'converted' });
    const rfm = TEMPLATES.find(t => t.id === 'rfm')!;
    expect(guessFields(rfm, cols)).toEqual({ id: 'customer_id', date: 'order_date', amount: 'amount' });
    const causal = TEMPLATES.find(t => t.id === 'causal')!;
    expect(guessFields(causal, cols).covariates).toBe('region, age');
  });
  it('write cells in every language they offer, using only real engine analyses', () => {
    for (const t of TEMPLATES) {
      for (const lang of t.languages) {
        const f = guessFields(t, cols);
        const cells = t.cells(lang, 'Orders 2024', f);
        expect(cells.length).toBeGreaterThan(1);
        const src = cells.map(c => c.source).join('\n');
        expect(src).toContain(lang === 'python' ? 'studio.table("Orders 2024")' : 'studio::table("Orders 2024")');
        for (const m of src.matchAll(/studio(?:\.|::)run\("([^"]+)"/g)) expect(CAPS).toContain(m[1]);
      }
    }
  });
});
