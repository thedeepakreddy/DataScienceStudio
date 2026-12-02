import { describe, expect, it } from 'vitest';
import { PALETTES, paletteColors, paletteStyle } from './palettes';

describe('dashboard palettes', () => {
  it('keeps the studio colours for System', () => {
    expect(paletteColors({ id: 'system' })).toEqual([]);
    expect(paletteStyle(null)).toEqual({});
  });
  it('maps a palette onto the chart colour variables', () => {
    const s = paletteStyle({ id: 'ocean' }) as Record<string, string>;
    expect(s['--chart-1']).toBe(PALETTES.find(p => p.id === 'ocean')!.colors[0]);
    expect(Object.keys(s)).toHaveLength(8);
  });
  it('uses only valid custom colours', () => {
    expect(paletteColors({ id: 'custom', colors: ['#112233', 'red', '#ABCDEF'] })).toEqual(['#112233', '#ABCDEF']);
  });
});
