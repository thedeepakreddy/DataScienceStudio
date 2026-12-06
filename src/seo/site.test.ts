import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { AI_CRAWLERS, appRoute, buildLlmsTxt, buildRobots, buildSitemap, canonicalRedirect, INDEXNOW_KEY_FILE, llmsPages, pageProblems, pathForFile, readMeta, sitemapFromPages, SITE_ORIGIN } from './site';
import { sourcePages } from './files';

const repo = path.resolve(__dirname, '../..');
const pages = sourcePages(repo);
const page = (file: string) => pages.find(p => p.file === file)!;

/** Parses XML strictly; fails the test on any syntax error. */
function parseXml(text: string): Document {
  const doc = new new JSDOM('').window.DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) throw new Error(`invalid XML: ${err.textContent}`);
  return doc;
}

describe('canonical address', () => {
  it('is the https www host, with no trailing slash', () => {
    expect(SITE_ORIGIN).toBe('https://www.datasciencestudio.run.place');
  });
});

describe('public pages', () => {
  it('are the front page, the feature pages, pricing, the privacy policy and the terms', () => {
    expect(pages.map(p => pathForFile(p.file))).toEqual([
      '/', '/ai-agents/', '/dashboards/', '/data-cleaning/', '/data-exploration/', '/data-import/', '/features/', '/machine-learning/',
      '/notebooks/', '/pricing/', '/privacy.html', '/reports/', '/segmentation/', '/statistics/', '/tableau-power-bi-import/', '/terms.html',
      '/text-analysis/', '/time-series/', '/workspace/',
    ]);
  });

  it.each(pages.map(p => [p.file]))('%s has a title, description, canonical link and sharing tags', file => {
    const p = page(file);
    const meta = readMeta(p.html);
    expect(pageProblems(pathForFile(file), meta)).toEqual([]);
    // Sharing previews say the same as search results.
    expect(meta.social['og:title']).toBe(meta.title);
    expect(meta.social['twitter:title']).toBe(meta.title);
    expect(meta.social['og:description']).toBe(meta.description);
    expect(meta.social['twitter:description']).toBe(meta.description);
    expect(meta.social['twitter:card']).toBe('summary_large_image');
  });

  it('have different titles and descriptions', () => {
    const metas = pages.map(p => readMeta(p.html));
    expect(new Set(metas.map(m => m.title)).size).toBe(pages.length);
    expect(new Set(metas.map(m => m.description)).size).toBe(pages.length);
  });

  it('share images that exist, and the large one is 1200 × 630', () => {
    for (const p of pages) {
      const m = readMeta(p.html);
      for (const k of ['og:image', 'twitter:image']) {
        const file = path.join(repo, 'public', m.social[k].slice(SITE_ORIGIN.length));
        expect(fs.existsSync(file), `${p.file} ${k}`).toBe(true);
      }
    }
    const png = fs.readFileSync(path.join(repo, 'public/og-image.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});

describe('structured data (JSON-LD)', () => {
  const meta = readMeta(page('index.html').html);
  const graph = (meta.jsonLd[0] as { '@graph': Record<string, any>[] })['@graph'];
  const byType = (t: string) => graph.find(n => n['@type'] === t)!;

  it('describes the organisation, the website and the app', () => {
    expect(meta.jsonLdErrors).toEqual([]);
    expect((meta.jsonLd[0] as Record<string, unknown>)['@context']).toBe('https://schema.org');
    expect(graph.map(n => n['@type'])).toEqual(['Organization', 'WebSite', 'WebApplication']);
    expect(byType('WebApplication').description).toBe(meta.description);
    expect(byType('WebSite').publisher['@id']).toBe(byType('Organization')['@id']);
    expect(byType('WebApplication').publisher['@id']).toBe(byType('Organization')['@id']);
  });

  it('only states facts found elsewhere in the repository', () => {
    // The founder is the copyright holder named in the license.
    const license = fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8');
    expect(license).toContain(`Copyright (c) 2026 ${byType('Organization').founder.name}`);
    // The one offer is the Free plan, shown on the front page as $0.
    const plans = fs.readFileSync(path.join(repo, 'src/plans.ts'), 'utf8');
    expect(plans).toMatch(/id: 'free', name: 'Free', price: 0,/);
    expect(fs.readFileSync(path.join(repo, 'src/components/landingSections.tsx'), 'utf8')).toContain('>${p.price}<');
    expect(byType('WebApplication').offers).toEqual({ '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' });
    // The logo is a real file of the stated size.
    const logo = fs.readFileSync(path.join(repo, 'public/logo.png'));
    expect([logo.readUInt32BE(16), logo.readUInt32BE(20)]).toEqual([byType('Organization').logo.width, byType('Organization').logo.height]);
  });
});

describe('sitemap.xml', () => {
  const { urls, problems } = sitemapFromPages(pages);
  const xml = buildSitemap(urls);

  it('lists every public page on the canonical host', () => {
    expect(problems).toEqual([]);
    // The front page, the feature pages in public/<name>/index.html (with their index, /features/),
    // pricing, and the privacy policy and terms; nothing private, duplicate or noindex.
    const features = ['ai-agents', 'dashboards', 'data-cleaning', 'data-exploration', 'data-import', 'features', 'machine-learning', 'notebooks',
      'pricing', 'reports', 'segmentation', 'statistics', 'tableau-power-bi-import', 'text-analysis', 'time-series', 'workspace'];
    expect([...urls].sort()).toEqual([
      `${SITE_ORIGIN}/`, ...features.map(f => `${SITE_ORIGIN}/${f}/`), `${SITE_ORIGIN}/privacy.html`, `${SITE_ORIGIN}/terms.html`,
    ].sort());
    expect(urls).toHaveLength(19);
  });

  it('is valid sitemaps.org XML', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    const doc = parseXml(xml);
    const root = doc.documentElement;
    expect(root.localName).toBe('urlset');
    expect(root.namespaceURI).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
    const locs = [...root.getElementsByTagName('loc')].map(l => l.textContent);
    expect(locs).toEqual(urls);
    expect([...root.children].every(c => c.localName === 'url' && c.children.length === 1)).toBe(true);
  });

  it('never lists private or app-only addresses', () => {
    for (const u of urls) {
      const { pathname, search, hash, protocol, host } = new URL(u);
      expect(protocol).toBe('https:');
      expect(host).toBe('www.datasciencestudio.run.place');
      expect(search + hash).toBe('');
      expect(pathname).not.toMatch(/^\/(api|owner)\b/);
    }
  });

  it('escapes special characters', () => {
    expect(buildSitemap([`${SITE_ORIGIN}/a?b=1&c=<2>`])).toContain('<loc>https://www.datasciencestudio.run.place/a?b=1&amp;c=&lt;2&gt;</loc>');
    expect(() => parseXml(buildSitemap([`${SITE_ORIGIN}/a?b=1&c='"`]))).not.toThrow();
  });
});

describe('sitemap generation follows the pages', () => {
  const html = (p: string, extra = '') => `<!doctype html><html lang="en"><head><title>A page about something</title>
    <meta name="description" content="${'A description long enough to be useful in a search result. '.repeat(1)}">
    <link rel="canonical" href="${SITE_ORIGIN}${p}">
    ${['og:type', 'og:site_name', 'og:title', 'og:description', 'og:image:alt'].map(k => `<meta property="${k}" content="x">`).join('')}
    <meta property="og:url" content="${SITE_ORIGIN}${p}"><meta property="og:image" content="${SITE_ORIGIN}/og-image.png">
    <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="x"><meta name="twitter:description" content="x">
    <meta name="twitter:image" content="${SITE_ORIGIN}/og-image.png">${extra}</head><body><svg><title>not the page title</title></svg></body></html>`;

  it('adds a new public page automatically', () => {
    const r = sitemapFromPages([{ file: 'index.html', html: html('/') }, { file: 'pricing.html', html: html('/pricing.html') }, { file: 'docs/index.html', html: html('/docs/') }]);
    expect(r.problems).toEqual([]);
    expect(r.urls).toEqual([`${SITE_ORIGIN}/`, `${SITE_ORIGIN}/docs/`, `${SITE_ORIGIN}/pricing.html`]);
  });

  it('leaves out noindex pages', () => {
    const r = sitemapFromPages([{ file: 'index.html', html: html('/') }, { file: 'draft.html', html: html('/draft.html', '<meta name="robots" content="noindex, nofollow">') }]);
    expect(r.urls).toEqual([`${SITE_ORIGIN}/`]);
  });

  it('refuses a page whose canonical link is missing or points elsewhere', () => {
    const missing = html('/new.html').replace(/<link rel="canonical"[^>]*>/, '');
    const wrongHost = html('/new.html').replace(`href="${SITE_ORIGIN}/new.html"`, 'href="https://askdeepakai-studio.a.run.app/new.html"');
    for (const bad of [missing, wrongHost]) {
      const r = sitemapFromPages([{ file: 'new.html', html: bad }]);
      expect(r.urls).toEqual([]);
      expect(r.problems.join()).toMatch(/new\.html: canonical is/);
    }
  });

  it('reads tags in any attribute order and quoting, and ignores titles outside <head>', () => {
    const m = readMeta(`<html lang='en'><head><title>Tom &amp; Jerry&#39;s page</title><meta content='Desc &quot;x&quot;' name='description'><link href="${SITE_ORIGIN}/x" rel="canonical"></head><body><title>no</title></body></html>`);
    expect(m).toMatchObject({ lang: 'en', title: "Tom & Jerry's page", description: 'Desc "x"', canonical: `${SITE_ORIGIN}/x` });
  });
});

describe('robots.txt', () => {
  const robots = buildRobots();

  it('lets crawlers read the public pages and points to the sitemap', () => {
    const lines = robots.split('\n');
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Allow: /');
    expect(lines).not.toContain('Disallow: /');
    expect(lines).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
  });

  it('keeps crawlers out of the API without naming private screens', () => {
    expect(robots).toContain('Disallow: /api/');
    expect(robots).not.toMatch(/owner|workspace|admin/i);
    // Every rule line is a valid directive.
    for (const l of robots.split('\n').filter(l => l && !l.startsWith('#'))) expect(l).toMatch(/^(User-agent|Allow|Disallow|Sitemap): \S+$/);
  });

  it('names the AI crawlers and assistants, with the same rules as everyone', () => {
    const groups = robots.split('\n\n').map(g => g.split('\n').filter(l => l && !l.startsWith('#')));
    const ai = groups.find(g => g.includes('User-agent: GPTBot'))!;
    for (const a of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Google-Extended', 'PerplexityBot', 'Applebot-Extended']) {
      expect(AI_CRAWLERS).toContain(a);
      expect(ai).toContain(`User-agent: ${a}`);
    }
    const rules = (g: string[]) => g.filter(l => !l.startsWith('User-agent:'));
    expect(rules(ai)).toEqual(rules(groups.find(g => g.includes('User-agent: *'))!));
    expect(rules(ai)).toEqual(['Allow: /', 'Disallow: /api/']);
  });

  it('doesn\'t block a page listed in the sitemap', () => {
    for (const u of sitemapFromPages(pages).urls) expect(new URL(u).pathname.startsWith('/api/')).toBe(false);
  });
});

describe('page addresses the server answers', () => {
  it('serves the app at its own addresses and 404s the rest', () => {
    expect(appRoute('/')).toEqual({ status: 200, noindex: false });
    expect(appRoute('/owner')).toEqual({ status: 200, noindex: true });
    expect(appRoute('/owner/')).toEqual({ status: 200, noindex: true });
    expect(appRoute('/pricing')).toEqual({ status: 404, noindex: true });
    expect(appRoute('/owner/secret')).toEqual({ status: 404, noindex: true });
    expect(appRoute('/api/nothing')).toEqual({ status: 404, noindex: true });
  });

  it('maps built files to the addresses they are served at', () => {
    expect(pathForFile('index.html')).toBe('/');
    expect(pathForFile('privacy.html')).toBe('/privacy.html');
    expect(pathForFile('docs/index.html')).toBe('/docs/');
    expect(pathForFile('docs\\guide.html')).toBe('/docs/guide.html');
  });
});

describe('redirects to the canonical address', () => {
  it('sends the bare domain to www in one permanent redirect, keeping the path and query', () => {
    expect(canonicalRedirect('datasciencestudio.run.place', '/', 'GET')).toEqual({ status: 301, location: `${SITE_ORIGIN}/` });
    expect(canonicalRedirect('DataScienceStudio.run.place:443', '/privacy.html?x=1', 'HEAD')).toEqual({ status: 301, location: `${SITE_ORIGIN}/privacy.html?x=1` });
    expect(canonicalRedirect('datasciencestudio.run.place.', '/sitemap.xml', 'GET')?.location).toBe(`${SITE_ORIGIN}/sitemap.xml`);
  });

  it('keeps the method for anything but GET and HEAD', () => {
    expect(canonicalRedirect('datasciencestudio.run.place', '/api/auth/email/start', 'POST')).toEqual({ status: 308, location: `${SITE_ORIGIN}/api/auth/email/start` });
  });

  it('leaves the canonical host, Cloud Run and local addresses alone (no loop)', () => {
    for (const host of ['www.datasciencestudio.run.place', 'askdeepakai-studio-123.us-central1.run.app', 'localhost:3000', '127.0.0.1:3100', undefined]) {
      expect(canonicalRedirect(host, '/', 'GET')).toBeNull();
    }
    // The destination itself is never redirected again.
    expect(canonicalRedirect(new URL(SITE_ORIGIN).host, '/', 'GET')).toBeNull();
  });

  it('never redirects off the site', () => {
    expect(canonicalRedirect('datasciencestudio.run.place', '//evil.example/x', 'GET')?.location).toBe(`${SITE_ORIGIN}/`);
    expect(canonicalRedirect('datasciencestudio.run.place', 'http://evil.example/', 'GET')?.location).toBe(`${SITE_ORIGIN}/`);
  });
});

describe('llms.txt', () => {
  const { urls } = sitemapFromPages(pages);
  const listed = llmsPages(pages, urls);
  const txt = buildLlmsTxt(listed);

  it('follows llmstxt.org: a title, a summary, then sections of links', () => {
    const lines = txt.split('\n');
    expect(lines[0]).toBe('# Data Science Studio');
    expect(lines[2]).toBe(`> ${readMeta(page('index.html').html).description}`);
    expect(lines).toContain('## Features');
    expect(lines).toContain('## Policies');
    for (const l of lines.filter(l => l.startsWith('- '))) expect(l).toMatch(/^- \[[^\]]+\]\(https:\/\/www\.datasciencestudio\.run\.place\/[^)]*\)(: .+)?$/);
  });

  it('lists every page in the sitemap except the front page, in the pages\' own words', () => {
    for (const p of listed.filter(p => p.url !== `${SITE_ORIGIN}/`)) {
      expect(p.description.length).toBeGreaterThan(50);
      expect(txt).toContain(`](${p.url}): ${p.description}`);
    }
    expect(txt.match(/^- \[/gm)).toHaveLength(urls.length);   // every page but the front page, plus the sitemap
  });
});

describe('feature pages: structured data', () => {
  const features = pages.filter(p => /\/index\.html$/.test(p.file) && p.file !== 'index.html');

  it.each(features.map(p => [p.file]))('%s says what it is, where it sits and which app it describes', file => {
    const meta = readMeta(page(file).html);
    const url = SITE_ORIGIN + pathForFile(file);
    const graph = (meta.jsonLd[0] as { '@graph': Record<string, any>[] })['@graph'];
    const web = graph.find(n => n['@type'] === 'WebPage' || n['@type'] === 'CollectionPage')!;
    expect(web).toMatchObject({ '@id': `${url}#webpage`, url, name: meta.title, description: meta.description, isPartOf: { '@id': `${SITE_ORIGIN}/#website` }, about: { '@id': `${SITE_ORIGIN}/#app` } });
    const crumbs = graph.find(n => n['@type'] === 'BreadcrumbList')!.itemListElement.map((i: any) => i.item);
    expect(crumbs[0]).toBe(`${SITE_ORIGIN}/`);
    expect(crumbs[crumbs.length - 1]).toBe(url);
    // The ids it points to exist on the front page.
    const home = JSON.stringify(readMeta(page('index.html').html).jsonLd);
    expect(home).toContain(`"${SITE_ORIGIN}/#website"`);
    expect(home).toContain(`"${SITE_ORIGIN}/#app"`);
  });
});

describe('IndexNow', () => {
  it('has one key in a public file the deploy reads', () => {
    expect(fs.readFileSync(path.join(repo, 'public', INDEXNOW_KEY_FILE), 'utf8')).toMatch(/^[0-9a-f]{32}\n?$/);
    expect(fs.readFileSync(path.join(repo, 'scripts/deploy_studio_cloudrun.sh'), 'utf8')).toContain('api.indexnow.org/indexnow');
  });
});

describe('pricing page', () => {
  it('is written from the plans the server enforces (run npx tsx scripts/gen_pricing.ts after changing them)', async () => {
    const { buildPricingPage } = await import('./pricingPage');
    const { CAPABILITIES } = await import('../engine/contract.generated');
    expect(page('pricing/index.html').html).toBe(buildPricingPage(Object.keys(CAPABILITIES).length));
  });

  it('says Pro and Ultra run on faster engines and is listed for AI assistants under Plans', () => {
    expect(page('pricing/index.html').html).toContain('Faster Google Cloud engines');
    expect(page('pricing/index.html').html).not.toContain('same speed');
    const { urls } = sitemapFromPages(pages);
    expect(urls).toContain(`${SITE_ORIGIN}/pricing/`);
    const txt = buildLlmsTxt(llmsPages(pages, urls));
    expect(txt).toMatch(/## Plans\n\n- \[Plans and pricing: Free, Pro and Ultra\]\(https:\/\/www\.datasciencestudio\.run\.place\/pricing\/\)/);
  });

  it('is linked from every feature page', () => {
    for (const p of pages.filter(p => /\/index\.html$/.test(p.file) && p.file !== 'index.html' && p.file !== 'pricing/index.html')) expect(p.html).toContain('href="/pricing/"');
  });
});
