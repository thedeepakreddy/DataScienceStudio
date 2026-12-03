import { describe, expect, it } from 'vitest';
import { mainScript } from './newVersion';

describe('new version check', () => {
  it('finds the built main script in a page', () => {
    expect(mainScript('<head><script type="module" crossorigin src="/assets/index-AbC123.js"></script></head>')).toBe('/assets/index-AbC123.js');
    expect(mainScript('<script src="/assets/index-Z9.js" type="module"></script>')).toBe('/assets/index-Z9.js');
    expect(mainScript('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });
});
