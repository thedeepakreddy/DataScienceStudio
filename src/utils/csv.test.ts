/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// CSV exports keep every value (the table export used to write 0 and false as blanks).
import { describe, expect, it } from 'vitest';
import { csvField, toCsv } from './csv';
import { parseCSV } from './csvParser';
import { rowsToCsv } from './provenance';

describe('CSV fields', () => {
  it('writes 0 and false as values and empty cells as empty fields', () => {
    expect([0, false, -1.5, null, undefined, '', NaN].map(csvField)).toEqual(['0', 'false', '-1.5', '', '', '', '']);
  });
  it('quotes commas, quotes, CR/LF and edge spaces, doubling quotes', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line1\r\nline2')).toBe('"line1\r\nline2"');
    expect(csvField(' padded ')).toBe('" padded "');
    expect(csvField('=SUM(A1)')).toBe('=SUM(A1)');   // data is written exactly; nothing is prefixed
    expect(csvField(new Date('2024-02-01T00:00:00Z'))).toBe('2024-02-01T00:00:00.000Z');
    expect(csvField({ a: 1 })).toBe('"{""a"":1}"');
  });
});

describe('round trip through the studio importer', () => {
  it('keeps 0, false, blanks, commas, quotes and line breaks', () => {
    const rows = [
      { n: 0, b: false, t: 'a,b', q: 'say "hi"', nl: 'two\nlines', e: null },
      { n: 2.5, b: true, t: 'plain', q: '', nl: 'one', e: null },
      { n: -1, b: false, t: 'x', q: 'y', nl: 'z', e: null },
    ];
    const csv = toCsv(['n', 'b', 't', 'q', 'nl', 'e'], rows);
    const back = parseCSV(csv, 'round.csv').rows;
    expect(back.map(r => r.n)).toEqual([0, 2.5, -1]);
    expect(back.map(r => r.b)).toEqual([false, true, false]);
    expect(back.map(r => r.t)).toEqual(['a,b', 'plain', 'x']);
    expect(back.map(r => r.q)).toEqual(['say "hi"', null, 'y']);
    expect(back.map(r => r.nl)).toEqual(['two\nlines', 'one', 'z']);
    expect(back.map(r => r.e)).toEqual([null, null, null]);
  });
  it('the report and engine copies use the same writer', () => {
    const rows = [{ a: 0, b: false }];
    expect(rowsToCsv(rows, ['a', 'b'])).toBe(toCsv(['a', 'b'], rows));
    expect(toCsv(['a', 'b'], rows)).toBe('a,b\n0,false\n');
  });
});
