/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Finds the site's HTML pages on disk (Node only): in the build (dist/), or in the source
 * (index.html and public/) while developing.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { BuiltPage } from './site';

/** Every .html file under a folder, with its path relative to that folder. Built assets are skipped. */
export function htmlPages(root: string, skip: string[] = ['assets']): BuiltPage[] {
  const out: BuiltPage[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) { if (!skip.includes(rel)) walk(full); }
      else if (entry.name.endsWith('.html')) out.push({ file: rel, html: fs.readFileSync(full, 'utf8') });
    }
  };
  walk(root);
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/** The pages as the built site will serve them, read from the source: index.html plus public/. */
export function sourcePages(repo: string): BuiltPage[] {
  return [{ file: 'index.html', html: fs.readFileSync(path.join(repo, 'index.html'), 'utf8') }, ...htmlPages(path.join(repo, 'public'))];
}
