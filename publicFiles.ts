/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// dist/ is both the public web root and where the server bundle is built (the container starts
// `node dist/server.cjs`). The server's own files must never be downloadable: they hold its code
// and internal addresses. These paths answer 404 before the static file server sees them.

/** True for a request path that names the server bundle, a source map or another server-only file. */
export function isPrivateBuildFile(urlPath: string): boolean {
  let p: string;
  try { p = decodeURIComponent(urlPath); } catch { return true; }   // a malformed path is never a real asset
  p = p.replace(/\\/g, '/').toLowerCase();
  const name = p.split('/').pop() ?? '';
  return /\.(c|m)?js\.map$|\.map$/.test(name)     // source maps (they contain source code)
    || /^server\.(c|m)?js$/.test(name)                // the server bundle, at any depth
    || /\.(cjs|mjs)$/.test(name);                     // other Node bundles; the browser app is .js
}
