/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The audit of 3 Dec 2026 downloaded /server.cjs and /server.cjs.map from the live site.
import { describe, expect, it } from 'vitest';
import { isPrivateBuildFile } from '../../publicFiles';

describe('server files are never public', () => {
  it('refuses the server bundle and source maps, however they are spelled', () => {
    for (const p of ['/server.cjs', '/server.cjs.map', '/SERVER.CJS', '/%73erver.cjs', '/assets/index-AijgABFc.js.map', '/x/../server.cjs', '/assets/chunk.mjs', '/%E0%A4%A']) {
      expect(isPrivateBuildFile(p), p).toBe(true);
    }
  });
  it('serves the app, its assets and public files', () => {
    for (const p of ['/', '/index.html', '/assets/index-AijgABFc.js', '/assets/index-Ct7dJ0dR.css', '/logo.png', '/robots.txt', '/sitemap.xml', '/llms.txt', '/indexnow.txt', '/privacy.html', '/avatars/default.webp', '/fonts/SourceSerif4-Variable.woff2']) {
      expect(isPrivateBuildFile(p), p).toBe(false);
    }
  });
});
