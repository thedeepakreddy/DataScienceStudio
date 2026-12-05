/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Runs after `vite build` (see package.json "build"):
 *   1. Prerenders the front page into dist/index.html, from the same React component visitors
 *      see, so crawlers that don't run JavaScript read the real page. Browsers with JavaScript
 *      hide it (index.html adds the "js" class) and the app draws the page as before.
 *   2. Checks every built HTML page's title, description, canonical link, sharing tags and
 *      JSON-LD (src/seo/site.ts), and stops the build if one is wrong.
 *   3. Writes dist/sitemap.xml from those pages (noindex pages left out), dist/robots.txt, and
 *      dist/llms.txt (a guide for AI assistants made from the same pages' titles and descriptions).
 *
 *   npx tsx scripts/seo_build.ts [distDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildLlmsTxt, buildRobots, buildSitemap, INDEXNOW_KEY_FILE, llmsPages, sitemapFromPages, SITE_ORIGIN } from '../src/seo/site';
import { htmlPages } from '../src/seo/files';

const dist = path.resolve(process.argv[2] || 'dist');
const fail = (msg: string): never => { console.error(`\n[seo] ${msg}\n`); process.exit(1); };
if (!fs.existsSync(path.join(dist, 'index.html'))) fail(`No ${dist}/index.html. Run vite build first.`);

// ---------------------------------------------------------------- 1. prerender the front page
// A first visit in a browser with no saved state: no query string, reduced motion (so the page
// is fully revealed, with no intro and no half-typed words), nobody signed in.
const g = globalThis as Record<string, unknown>;
g.window = {
  location: { search: '', pathname: '/', hash: '', href: `${SITE_ORIGIN}/`, origin: SITE_ORIGIN },
  matchMedia: (q: string) => ({ matches: /prefers-reduced-motion/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  addEventListener() {}, removeEventListener() {},
};
const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const Landing = (await import('../src/components/Landing')).default;
const markup = renderToStaticMarkup(React.createElement(Landing, { onStart: () => {}, session: undefined }));
delete g.window;
if (!/<h1[\s>]/.test(markup) || markup.length < 5000) fail('The prerendered front page has no headline. Did Landing change?');

const indexPath = path.join(dist, 'index.html');
const index = fs.readFileSync(indexPath, 'utf8');
const ROOT = '<div id="root"></div>';
if (!index.includes(ROOT)) fail(`dist/index.html has no empty ${ROOT} to prerender into.`);
fs.writeFileSync(indexPath, index.replace(ROOT, `<div id="root"><div data-prerender>${markup}</div></div>`));

// ---------------------------------------------------------------- 2 + 3. check pages, write the files
const built = htmlPages(dist);
const { urls, problems } = sitemapFromPages(built);
if (problems.length) {
  fail(`Fix these pages (or mark a private page <meta name="robots" content="noindex">):\n  - ${problems.join('\n  - ')}`);
}
if (!urls.includes(`${SITE_ORIGIN}/`)) fail('The front page is missing from the sitemap.');
fs.writeFileSync(path.join(dist, 'sitemap.xml'), buildSitemap(urls));
fs.writeFileSync(path.join(dist, 'robots.txt'), buildRobots());
fs.writeFileSync(path.join(dist, 'llms.txt'), buildLlmsTxt(llmsPages(built, urls)));
if (!/^[0-9a-f]{32}\n?$/.test(fs.readFileSync(path.join(dist, INDEXNOW_KEY_FILE), 'utf8'))) fail(`dist/${INDEXNOW_KEY_FILE} should hold one IndexNow key (32 hex characters).`);
console.log(`[seo] front page prerendered (${Math.round(markup.length / 1024)} KB); sitemap and llms.txt: ${urls.length} pages`);
for (const u of urls) console.log(`  ${u}`);
