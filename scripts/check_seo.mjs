#!/usr/bin/env node
/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Checks what search engines see on a running studio:
 *   node scripts/check_seo.mjs https://www.datasciencestudio.run.place
 *   node scripts/check_seo.mjs http://localhost:3000     (a local production build)
 *
 * robots.txt and sitemap.xml answer 200 with the right types; every sitemap address is on the
 * canonical host, answers 200 with HTML, links to itself as canonical and isn't noindex; the
 * front page has its content in the HTML; /owner is noindex; an unknown address is 404.
 * When the base isn't the canonical host, sitemap addresses are fetched from the base instead.
 * Exits 1 if anything fails. No dependencies (Node 18+).
 */
const CANONICAL = 'https://www.datasciencestudio.run.place';
const base = (process.argv[2] || CANONICAL).replace(/\/+$/, '');
let failed = 0;
const ok = (msg) => console.log(`  ✓ ${msg}`);
const bad = (msg) => { failed++; console.log(`  ✗ ${msg}`); };
const check = (cond, msg, why = '') => (cond ? ok(msg) : bad(why ? `${msg}: ${why}` : msg));
const get = (url, init) => fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'studio-seo-check' }, ...init });
const local = (u) => (base === CANONICAL ? u : u.replace(CANONICAL, base));

console.log(`\nChecking ${base}\n`);

console.log('robots.txt');
const robots = await get(`${base}/robots.txt`);
const robotsText = await robots.text();
check(robots.status === 200, '200', `got ${robots.status}`);
check(/^text\/plain/.test(robots.headers.get('content-type') || ''), 'text/plain', robots.headers.get('content-type'));
check(robotsText.includes(`Sitemap: ${CANONICAL}/sitemap.xml`), `points to ${CANONICAL}/sitemap.xml`);
check(/^User-agent: \*$/m.test(robotsText) && !/^Disallow: \/$/m.test(robotsText), 'lets crawlers in');

console.log('\nsitemap.xml');
const sitemap = await get(`${base}/sitemap.xml`);
const xml = await sitemap.text();
check(sitemap.status === 200, '200', `got ${sitemap.status}`);
check(/xml/.test(sitemap.headers.get('content-type') || ''), 'XML content type', sitemap.headers.get('content-type'));
check(xml.startsWith('<?xml') && xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'sitemaps.org urlset');
const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'));
check(locs.length > 0, `${locs.length} addresses`);
for (const loc of locs) {
  const where = local(loc);
  const r = await get(where);
  const html = await r.text();
  const head = html.split(/<\/head>/i)[0];
  const canonical = head.match(/<link[^>]+rel="canonical"[^>]*href="([^"]+)"|<link[^>]+href="([^"]+)"[^>]*rel="canonical"/i);
  const href = canonical && (canonical[1] || canonical[2]);
  const problems = [];
  if (!loc.startsWith(`${CANONICAL}/`)) problems.push('not on the canonical host');
  if (r.status !== 200) problems.push(`status ${r.status}${r.headers.get('location') ? ` → ${r.headers.get('location')}` : ''}`);
  if (!/text\/html/.test(r.headers.get('content-type') || '')) problems.push(`type ${r.headers.get('content-type')}`);
  if (href !== loc) problems.push(`canonical ${href}`);
  if (/noindex/i.test(r.headers.get('x-robots-tag') || '') || /<meta[^>]+name="robots"[^>]+noindex/i.test(head)) problems.push('noindex');
  check(!problems.length, loc, problems.join(', '));
}

console.log('\nfront page content (what crawlers without JavaScript read)');
const front = await (await get(`${base}/`)).text();
check(/<div data-prerender>[\s\S]*<h1[\s>]/.test(front), 'prerendered headline in the HTML');
check(front.includes('application/ld+json'), 'structured data (JSON-LD)');
check(/property="og:image" content="https:\/\//.test(front), 'sharing image');

console.log('\nprivate and unknown addresses');
const owner = await get(`${base}/owner`);
check(/noindex/i.test(owner.headers.get('x-robots-tag') || ''), '/owner is noindex', `X-Robots-Tag: ${owner.headers.get('x-robots-tag')}`);
const missing = await get(`${base}/this-page-does-not-exist-${Date.now()}`);
check(missing.status === 404, 'unknown address is 404', `got ${missing.status}`);

if (base === CANONICAL) {
  console.log('\nother hosts (should redirect to the canonical one)');
  for (const other of [CANONICAL.replace('https://', 'http://'), CANONICAL.replace('://www.', '://')]) {
    try {
      const r = await get(`${other}/`);
      const to = r.headers.get('location') || '';
      check(r.status >= 300 && r.status < 400 && to.startsWith(CANONICAL), `${other}/ redirects to ${CANONICAL}`, `got ${r.status}${to ? ` → ${to}` : ''}`);
    } catch (e) {
      console.log(`  - ${other}/ doesn't answer (${e.cause?.code || e.message}); fine if nobody links to it`);
    }
  }
}

console.log(failed ? `\n${failed} check(s) failed.\n` : '\nAll checks passed.\n');
process.exit(failed ? 1 : 0);
