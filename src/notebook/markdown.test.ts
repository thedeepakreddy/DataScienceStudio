import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, safeHref } from './markdown';

describe('notebook markdown', () => {
  it('reads headings, lists, quotes, code blocks, tables and rules', () => {
    const b = parseMarkdown('# One\n#### Four\n\n- a\n- b\n\n3. x\n4. y\n\n> said\n\n```python\nx = 1\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n---\n\nplain *it* **bold**');
    expect(b.map(x => x.t)).toEqual(['h', 'h', 'ul', 'ol', 'quote', 'pre', 'table', 'hr', 'p']);
    expect(b[1]).toMatchObject({ t: 'h', level: 4 });
    expect(b[3]).toMatchObject({ t: 'ol', start: 3 });
    expect(b[5]).toEqual({ t: 'pre', lang: 'python', v: 'x = 1' });
    expect(b[6]).toMatchObject({ t: 'table', head: [[{ t: 'text', v: 'A' }], [{ t: 'text', v: 'B' }]] });
  });

  it('reads bold, italics, code and links', () => {
    expect(parseInline('a **b** *c* `d` [e](https://x.org)')).toEqual([
      { t: 'text', v: 'a ' }, { t: 'b', c: [{ t: 'text', v: 'b' }] }, { t: 'text', v: ' ' }, { t: 'i', c: [{ t: 'text', v: 'c' }] },
      { t: 'text', v: ' ' }, { t: 'code', v: 'd' }, { t: 'text', v: ' ' }, { t: 'link', href: 'https://x.org', c: [{ t: 'text', v: 'e' }] },
    ]);
    // snake_case names stay as they are.
    expect(parseInline('total_charges_v2')).toEqual([{ t: 'text', v: 'total_charges_v2' }]);
  });

  it('never makes a script link', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(parseInline('[x](javascript:alert(1))').some(i => i.t === 'link')).toBe(false);
    expect(parseInline('<script>alert(1)</script>')).toEqual([{ t: 'text', v: '<script>alert(1)</script>' }]);
  });
});
