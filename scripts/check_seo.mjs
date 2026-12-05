#!/usr/bin/env node
/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Checks what search engines see on a running studio:
 *   node scripts/check_seo.mjs https://www.datasciencestudio.run.place
 *   node scripts/check_seo.mjs http://localhost:3000     (a local production build)
 *
 * robots.txt (naming AI crawlers), llms.txt, indexnow.txt and sitemap.xml answer 200 with the right types; every sitemap address is on the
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
check(/^User-agent: GPTBot$/m.test(robotsText) && /^User-agent: ClaudeBot$/m.test(robotsText), 'names AI crawlers (GPTBot, ClaudeBot, …)');

console.log('\nllms.txt and IndexNow');
const llms = await get(`${base}/llms.txt`);
const llmsText = await llms.text();
check(llms.status === 200 && /^text\/plain/.test(llms.headers.get('content-type') || ''), 'llms.txt answers 200 as text', `got ${llms.status} ${llms.headers.get('content-type')}`);
check(llmsText.startsWith('# Data Science Studio\n') && llmsText.includes(`](${CANONICAL}/features/)`), 'llms.txt names the site and links the pages');
const key = await get(`${base}/indexnow.txt`);
check(key.status === 200 && /^[0-9a-f]{32}\s*$/.test(await key.text()), 'indexnow.txt holds the IndexNow key', `got ${key.status}`);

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
  // Every other address must reach the canonical page in one permanent redirect (301 or 308).
  console.log('\nother addresses (one permanent redirect to the canonical one)');
  const others = [CANONICAL.replace('https://', 'http://'), CANONICAL.replace('://www.', '://'), CANONICAL.replace('https://www.', 'http://')];
  for (const other of others) {
    try {
      const hops = [];
      let url = `${other}/`;
      for (let i = 0; i < 5; i++) {
        const r = await get(url);
        const to = r.headers.get('location');
        hops.push(`${r.status}${to ? ` → ${to}` : ''}`);
        if (!(r.status >= 300 && r.status < 400) || !to) break;
        url = new URL(to, url).href;
      }
      const first = Number(hops[0].slice(0, 3));
      const problems = [];
      if (![301, 308].includes(first)) problems.push(`first answer is ${first}, not 301/308`);
      if (url !== `${CANONICAL}/`) problems.push(`ends at ${url}`);
      if (hops.length > 2) problems.push(`${hops.length - 1} redirects`);
      check(!problems.length, `${other}/ → ${CANONICAL}/`, `${problems.join(', ')} (${hops.join(', ')})`);
    } catch (e) {
      bad(`${other}/ doesn't answer (${e.cause?.code || e.message})`);
    }
  }
}

console.log(failed ? `\n${failed} check(s) failed.\n` : '\nAll checks passed.\n');
process.exit(failed ? 1 : 0);
