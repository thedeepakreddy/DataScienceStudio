import { describe, expect, it } from 'vitest';
import { COUNTRY_CODES } from './countryCodes';

describe('country calling codes', () => {
  it('has every country (Hungary included), each once, with a real code', () => {
    const map = new Map(COUNTRY_CODES);
    expect(map.size).toBe(COUNTRY_CODES.length);
    expect(COUNTRY_CODES.length).toBeGreaterThan(220);
    expect(map.get('HU')).toBe('+36');
    expect(map.get('IN')).toBe('+91');
    expect(map.get('US')).toBe('+1');
    for (const [cc, dial] of COUNTRY_CODES) { expect(cc).toMatch(/^[A-Z]{2}$/); expect(dial).toMatch(/^\+\d{1,4}$/); }
  });
});
