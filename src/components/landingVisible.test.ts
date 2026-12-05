/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The front page must be visible from the first moment. It used to stay at opacity 0 while the 3D
// intro played (6 to 20 seconds), so Google Search Console's rendered screenshot, slow phones and
// any renderer that took a picture during the intro saw a black screen. The intro now plays behind
// the page; nothing about the page's visibility may depend on it.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const css = readFileSync(join(root, 'src', 'index.css'), 'utf8');
const landing = readFileSync(join(root, 'src', 'components', 'Landing.tsx'), 'utf8');

/** Every CSS rule as [selector, declarations], comments removed (nested blocks are flattened enough for this check). */
const rules = (text: string) => [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]] as const);
const hides = (decl: string) => /opacity\s*:\s*0(?:\.0*)?\s*(?:;|$|!)|visibility\s*:\s*hidden|display\s*:\s*none/.test(decl);

describe('the front page never waits for the intro to be seen', () => {
  it('no CSS rule hides front-page content because of the intro state', () => {
    const bad = rules(css).filter(([sel, decl]) => /data-intro/.test(sel) && hides(decl)).map(([sel]) => sel);
    expect(bad).toEqual([]);
  });

  it('the hero rise starts visible enough to read without JavaScript gating', () => {
    // The rise is a short entrance; it must not be switched off (left at opacity 0) until the intro ends.
    const gated = rules(css).filter(([sel, decl]) => /\.lp-rise/.test(sel) && /data-(intro|landing)/.test(sel) && hides(decl));
    expect(gated).toEqual([]);
  });

  it('the page scrolls from the start and does not swap its content for an intro screen', () => {
    expect(landing).not.toMatch(/intro === 'done' \? 'overflow-y-auto' : 'overflow-hidden'/);
    expect(landing).not.toMatch(/intro === 'playing' &&\s*\(/);
  });
});
