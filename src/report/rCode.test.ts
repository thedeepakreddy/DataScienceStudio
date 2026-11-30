import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stepCode } from './pandasCode';
import { stepCodeR } from './rCode';

// Every studio step as pandas and as R. kernel_service/tests/test_step_code.py runs each pair
// in real pandas and real R on the same data and checks they give the same table; this test
// keeps that fixture in step with the generators (UPDATE_FIXTURES=1 rewrites it).
const FIXTURE = join(__dirname, '../../kernel_service/tests/fixtures/step_code_cases.json');
const DATA = 'region,amount,qty,city,flag\n" north ",10.5,3,Paris,yes\nSouth,,4,berlin,no\nnorth,7,,Paris,1\nEast,2.5,1,  new   york ,true\nSouth,4,4,berlin,no\nSouth,4,4,berlin,no\n';
const OPS: any[] = [
  { op: 'drop_columns', params: { columns: ['flag'] } },
  { op: 'rename_column', params: { from: 'qty', to: 'units' } },
  { op: 'fill_missing', params: { column: 'amount', strategy: 'median' } },
  { op: 'fill_missing', params: { column: 'qty', strategy: 'mean' } },
  { op: 'fill_missing', params: { column: 'amount', strategy: 'value', value: 0 } },
  { op: 'add_column', params: { name: 'source', type: 'categorical', value: 'crm' } },
  { op: 'delete_rows', params: { indices: [0, 2] } },
  { op: 'filter_rows', params: { column: 'amount', operator: 'greater_than', value: 3 } },
  { op: 'filter_rows', params: { column: 'region', operator: 'contains', value: 'NORTH' } },
  { op: 'filter_rows', params: { column: 'amount', operator: 'is_empty' } },
  { op: 'filter_rows', params: { column: 'region', operator: 'not_equals', value: 'South' } },
  { op: 'remove_duplicates', params: {} },
  { op: 'derive_column', params: { source: 'amount', transform: 'log' } },
  { op: 'derive_column', params: { source: 'amount', transform: 'standard', name: 'z' } },
  { op: 'derive_column', params: { source: 'amount', transform: 'minmax' } },
  { op: 'derive_column', params: { source: 'amount', transform: 'divide', other: 'qty', name: 'per' } },
  { op: 'label_encode', params: { column: 'city', order: 'alphabetical' } },
  { op: 'one_hot_encode', params: { column: 'city' } },
  { op: 'standardize_text', params: { column: 'city', case: 'title' } },
  { op: 'standardize_text', params: { column: 'region', case: 'lower' } },
  { op: 'replace_values', params: { column: 'city', from: 'PARIS', to: 'Paris (FR)', matchCase: false } },
  { op: 'convert_type', params: { column: 'flag', to: 'boolean' } },
  { op: 'convert_type', params: { column: 'qty', to: 'numeric' } },
  { op: 'group_aggregate', params: { by: ['region'], aggregations: [{ column: 'amount', fn: 'sum' }, { column: 'qty', fn: 'count' }, { column: 'city', fn: 'count_distinct' }, { column: 'amount', fn: 'median' }] } },
  { op: 'pivot', params: { index: 'region', columns: 'city', values: 'qty', fn: 'sum' } },
  { op: 'add_row', params: { values: { region: 'West', amount: 1 } } },
];

describe('studio steps as R code', () => {
  it('matches the pandas/R fixture that the kernel tests run', () => {
    const now = { data: DATA, cases: OPS.map(o => ({ name: `${o.op} ${JSON.stringify(o.params).slice(0, 60)}`, py: stepCode(o), r: stepCodeR(o) })) };
    if (process.env.UPDATE_FIXTURES || !existsSync(FIXTURE)) writeFileSync(FIXTURE, `${JSON.stringify(now, null, 1)}\n`);
    expect(JSON.parse(readFileSync(FIXTURE, 'utf8'))).toEqual(now);
  });

  it('covers every operation the studio records', () => {
    const covered = new Set(OPS.map(o => o.op));
    for (const op of ['drop_columns', 'rename_column', 'fill_missing', 'add_column', 'add_row', 'delete_rows', 'filter_rows', 'remove_duplicates',
      'derive_column', 'one_hot_encode', 'label_encode', 'standardize_text', 'replace_values', 'convert_type', 'group_aggregate', 'pivot']) {
      expect(covered.has(op), op).toBe(true);
    }
    expect(stepCodeR({ op: 'join', params: { right: { name: 'regions' }, leftKey: 'r', rightKey: 'id', how: 'left' } } as any)).toContain('all.x = TRUE');
  });
});
