// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { newJupyterCell } from './jupyter';
import { htmlTable, jupyterPinResult, pinHeadlineFor, pinTitle, pinnedOutputs } from './pins';

const PANDAS = `<div><style scoped>.dataframe tbody tr th { vertical-align: top; }</style>
<table border="1" class="dataframe"><thead><tr style="text-align: right;"><th></th><th>region</th><th>total</th></tr></thead>
<tbody><tr><th>0</th><td>N</td><td>15</td></tr><tr><th>1</th><td>S</td><td>2.5</td></tr></tbody></table></div>`;

describe('notebook pins', () => {
  it('reads a pandas table into rows, numbers as numbers, without running anything', () => {
    expect(htmlTable(PANDAS)).toEqual({ columns: ['', 'region', 'total'], rows: [{ '': 0, region: 'N', total: 15 }, { '': 1, region: 'S', total: 2.5 }] });
    expect(htmlTable('<script>alert(1)</script><p>no table</p>')).toBeNull();
    // A grouped result: pandas names the index on a second header row.
    const grouped = '<table><thead><tr><th></th><th>amount</th></tr><tr><th>region</th><th></th></tr></thead><tbody><tr><th>E</th><td>7</td></tr></tbody></table>';
    expect(htmlTable(grouped)).toEqual({ columns: ['region', 'amount'], rows: [{ region: 'E', amount: 7 }] });
  });

  it('keeps what the cell showed: charts, tables and printed text, not errors or figure reprs', () => {
    const outs = pinnedOutputs([
      { output_type: 'stream', name: 'stdout', text: 'Saved sales v3\n' },
      { output_type: 'display_data', data: { 'image/png': 'iVBOR', 'text/plain': '<Figure size 640x480>' } },
      { output_type: 'execute_result', data: { 'text/html': PANDAS, 'text/plain': 'df' } },
      { output_type: 'execute_result', data: { 'text/plain': '<Figure size 640x480 with 1 Axes>' } },
      { output_type: 'error', ename: 'X', evalue: 'y', traceback: [] },
    ]);
    expect(outs.map(o => o.kind)).toEqual(['text', 'image', 'table']);
  });

  it('titles a pin from the cell’s first comment, and says where it came from', () => {
    expect(pinTitle('# Revenue by region\ndf.groupby("r").sum()', 'Q3', 4)).toBe('Revenue by region');
    expect(pinTitle('-- Top customers\nSELECT 1', 'Q3', null)).toBe('Top customers');
    expect(pinTitle('df.head()', 'Q3 analysis', 2)).toBe('Q3 analysis, cell [2]');
    const cell = { ...newJupyterCell('code', 'df.plot()'), executionCount: 3, reads: { sales: 2 }, kept: { old: 1 },
      outputs: [{ output_type: 'display_data' as const, data: { 'image/png': 'iVBOR' } }] };
    const r = jupyterPinResult(cell, 'python', 'Q3');
    expect(r.reads).toEqual({ old: 1, sales: 2 });
    expect(pinHeadlineFor(r)).toBe('A chart from the Python notebook “Q3”, using old v1, sales v2.');
  });
});
