/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Search engines: the site's canonical address, robots.txt, the sitemap and the rules every
 * public page's metadata must follow. Pure functions only (no files, no DOM), shared by the
 * build (scripts/seo_build.ts), the server and the tests.
 *
 * The public pages are the HTML files the site serves: index.html (the front page) and the
 * pages in public/ (privacy.html, terms.html). The sitemap is built from those files, so a new
 * page is listed as soon as it is added with a canonical link to its own address. A page that
 * should stay out of search says so with <meta name="robots" content="noindex">.
 */

/** The address search engines should show. Every canonical link, og:url and sitemap entry uses it. */
export const SITE_ORIGIN = 'https://www.datasciencestudio.run.place';
export const SITE_NAME = 'Data Science Studio';

/**
 * Paths crawlers are asked not to fetch. Only the API: it holds sign-in, workspaces and user
 * data, never a page. Private screens such as /owner are kept out of search with a noindex
 * header instead, so robots.txt doesn't advertise where they are.
 */
export const CRAWL_DISALLOW = ['/api/'];

/**
 * Other addresses of the same site that must send visitors to the canonical one. Cloud Run's
 * domain mapping serves the bare domain as-is and can't redirect between hosts, so the app does.
 * (Its *.run.app address is left alone: deploy checks and sign-in callbacks may use it, and the
 * canonical link already points search engines to www.)
 */
export const REDIRECT_HOSTS = ['datasciencestudio.run.place'];

/**
 * Where a request to another address of the site goes: one permanent redirect straight to the
 * same path and query on the canonical address. 301 for GET and HEAD; 308 otherwise, so a form
 * or API call keeps its method and body.
 */
export function canonicalRedirect(host: string | undefined, url: string, method: string): { status: 301 | 308; location: string } | null {
  const name = (host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!REDIRECT_HOSTS.includes(name)) return null;
  const path = url.startsWith('/') && !url.startsWith('//') ? url : '/';
  return { status: method === 'GET' || method === 'HEAD' ? 301 : 308, location: SITE_ORIGIN + path };
}

/** Paths the single-page app answers itself. Anything else is a 404 (the app still loads). */
const APP_ROUTES: { pattern: RegExp; index: boolean }[] = [
  { pattern: /^\/$/, index: true },                 // the front page, then the studio
  { pattern: /^\/owner\/?$/, index: false },        // the owner dashboard: never in search
];

/** How the server answers a page request that isn't a file: its status, and whether to add noindex. */
export function appRoute(pathname: string): { status: 200 | 404; noindex: boolean } {
  const route = APP_ROUTES.find(r => r.pattern.test(pathname));
  if (!route) return { status: 404, noindex: true };
  return { status: 200, noindex: !route.index };
}

/** The address a built HTML file is served at: index.html → /, privacy.html → /privacy.html, docs/index.html → /docs/. */
export function pathForFile(relative: string): string {
  const p = relative.replace(/\\/g, '/').replace(/^\/+/, '');
  if (p === 'index.html') return '/';
  if (p.endsWith('/index.html')) return `/${p.slice(0, -'index.html'.length)}`;
  return `/${p}`;
}

// ------------------------------------------------------------------ reading a page's metadata

export interface PageMeta {
  lang: string | null;
  title: string | null;
  description: string | null;
  canonical: string | null;
  robots: string | null;
  /** og:* and twitter:* values, by property or name. */
  social: Record<string, string>;
  /** Parsed JSON-LD blocks; a block that isn't valid JSON is reported in jsonLdErrors. */
  jsonLd: unknown[];
  jsonLdErrors: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
  if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()];
  if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
  if (/^#\d/.test(e)) return String.fromCodePoint(Number(e.slice(1)));
  return m;
});

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? '');
  return out;
}

/** Reads the metadata in a page's <head> (the body is ignored, so prerendered content can't confuse it). */
export function readMeta(html: string): PageMeta {
  const head = html.split(/<\/head>/i)[0];
  const lang = attrs(html.match(/<html\b[^>]*>/i)?.[0] ?? '').lang ?? null;
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const meta: PageMeta = { lang, title: title != null ? decode(title).trim() : null, description: null, canonical: null, robots: null, social: {}, jsonLd: [], jsonLdErrors: [] };
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(tag);
    const key = (a.property || a.name || '').toLowerCase();
    if (!key || a.content == null) continue;
    if (key === 'description') meta.description = a.content.trim();
    else if (key === 'robots') meta.robots = a.content.trim().toLowerCase();
    else if (key.startsWith('og:') || key.startsWith('twitter:')) meta.social[key] = a.content.trim();
  }
  for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(tag);
    if ((a.rel || '').toLowerCase().split(/\s+/).includes('canonical') && a.href) meta.canonical = a.href;
  }
  for (const m of head.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { meta.jsonLd.push(JSON.parse(m[1])); } catch (e) { meta.jsonLdErrors.push((e as Error).message); }
  }
  return meta;
}

export const isNoindex = (m: PageMeta) => !!m.robots && /\bnoindex\b|\bnone\b/.test(m.robots);

// ------------------------------------------------------------------ the rules for a public page

/** Every absolute URL inside a JSON-LD value. */
function urlsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') { if (/^https?:\/\//.test(value)) out.push(value); }
  else if (Array.isArray(value)) value.forEach(v => urlsIn(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => urlsIn(v, out));
  return out;
}

/**
 * What's wrong with an indexable page's metadata (empty when it's right). The limits keep the
 * title and description whole in search results.
 */
export function pageProblems(path: string, m: PageMeta, origin = SITE_ORIGIN): string[] {
  const p: string[] = [];
  const url = origin + path;
  if (!m.lang) p.push('<html> has no lang');
  if (!m.title) p.push('no <title>');
  else if (m.title.length < 10 || m.title.length > 70) p.push(`title is ${m.title.length} characters (keep it 10–70)`);
  if (!m.description) p.push('no meta description');
  else if (m.description.length < 50 || m.description.length > 170) p.push(`description is ${m.description.length} characters (keep it 50–170)`);
  if (m.canonical !== url) p.push(`canonical is ${m.canonical ?? 'missing'}, expected ${url}`);
  const need = ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
  for (const k of need) if (!m.social[k]) p.push(`no ${k}`);
  if (m.social['og:url'] && m.social['og:url'] !== url) p.push(`og:url is ${m.social['og:url']}, expected ${url}`);
  for (const k of ['og:image', 'twitter:image']) {
    const v = m.social[k];
    if (v && !v.startsWith(`${origin}/`)) p.push(`${k} must be an absolute address on ${origin}`);
  }
  p.push(...m.jsonLdErrors.map(e => `JSON-LD isn't valid JSON: ${e}`));
  for (const u of m.jsonLd.flatMap(b => urlsIn(b))) {
    if (u.startsWith('https://schema.org')) continue;
    if (!u.startsWith(`${origin}/`) && u !== origin) p.push(`JSON-LD links to ${u}, not ${origin}`);
  }
  return p;
}

// ------------------------------------------------------------------ sitemap and robots.txt

export interface BuiltPage { file: string; html: string }

/**
 * The sitemap's addresses from the site's HTML files: every page that isn't noindex, after
 * checking its metadata. A page with problems stops the build, so a broken page never ships
 * silently and a new public page can't be left out by mistake.
 */
export function sitemapFromPages(pages: BuiltPage[], origin = SITE_ORIGIN): { urls: string[]; problems: string[] } {
  const urls: string[] = [];
  const problems: string[] = [];
  for (const { file, html } of pages) {
    const path = pathForFile(file);
    const meta = readMeta(html);
    if (isNoindex(meta)) continue;
    const found = pageProblems(path, meta, origin);
    if (found.length) { problems.push(...found.map(f => `${file}: ${f}`)); continue; }
    urls.push(origin + path);
  }
  urls.sort((a, b) => (a === `${origin}/` ? -1 : b === `${origin}/` ? 1 : a.localeCompare(b)));
  return { urls: [...new Set(urls)], problems };
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** A sitemap (sitemaps.org protocol 0.9). No lastmod: the build can't know when a page's content changed. */
export function buildSitemap(urls: string[]): string {
  const body = urls.map(u => `  <url>\n    <loc>${xml(u)}</loc>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/**
 * AI crawlers and assistants, named so it's plain they're welcome: the training and search
 * crawlers and the agents that fetch a page when someone asks about it. A crawler that finds its
 * own name obeys only that group (RFC 9309), so the group repeats the same rules as everyone's.
 */
export const AI_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',                          // OpenAI
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User',                     // Anthropic
  'Google-Extended', 'Google-CloudVertexBot',                         // Google (Gemini)
  'PerplexityBot', 'Perplexity-User',                                 // Perplexity
  'Applebot', 'Applebot-Extended',                                    // Apple
  'bingbot', 'meta-externalagent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User', 'CCBot',
];

export function buildRobots(origin = SITE_ORIGIN): string {
  const rules = ['Allow: /', ...CRAWL_DISALLOW.map(p => `Disallow: ${p}`)];
  return [
    `# ${SITE_NAME}`,
    '# Search engines, AI assistants and agents are welcome to read every page.',
    'User-agent: *',
    ...rules,
    '',
    '# AI crawlers and assistants, by name: the same rules.',
    ...AI_CRAWLERS.map(a => `User-agent: ${a}`),
    ...rules,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

/** A public page as llms.txt lists it: its address, its title without the site name, and its description. */
export interface LlmsPage { url: string; title: string; description: string }

/** The pages llms.txt lists: those in the sitemap, in its order, with their own title and description. */
export function llmsPages(pages: BuiltPage[], urls: string[], origin = SITE_ORIGIN): LlmsPage[] {
  const byUrl = new Map(pages.map(p => [origin + pathForFile(p.file), readMeta(p.html)]));
  return urls.map(url => ({ url, title: byUrl.get(url)?.title ?? '', description: byUrl.get(url)?.description ?? '' }));
}

/**
 * llms.txt (llmstxt.org): a short Markdown guide to the site for AI assistants, made from the
 * public pages' own titles and descriptions, so it says nothing the pages don't.
 */
export function buildLlmsTxt(pages: LlmsPage[], origin = SITE_ORIGIN): string {
  const home = pages.find(p => p.url === `${origin}/`);
  const name = (t: string) => t.replace(/\s*[·–|-]\s*Data Science Studio\s*$/, '').replace(/^Data Science Studio\s*[–-]\s*/, '').trim();
  const line = (p: LlmsPage) => `- [${name(p.title)}](${p.url}): ${p.description}`;
  const policies = pages.filter(p => /\/(privacy|terms)\.html$/.test(p.url));
  const plans = pages.filter(p => p.url.endsWith('/pricing/'));
  const features = pages.filter(p => p !== home && !policies.includes(p) && !plans.includes(p)).sort((a, b) => (a.url.endsWith('/features/') ? -1 : b.url.endsWith('/features/') ? 1 : 0));
  return [
    `# ${SITE_NAME}`,
    '',
    `> ${home?.description ?? ''}`,
    '',
    `The studio runs in the browser at ${origin}/. It's free to start: sign in, then bring a file or try a sample dataset. Every page below is plain HTML and readable without JavaScript.`,
    '',
    '## Features',
    '',
    ...features.map(line),
    '',
    ...(plans.length ? ['## Plans', '', ...plans.map(line), '', 'Free runs on a free shared cloud engine, which can be slow. Pro will run on faster Google Cloud engines and Ultra on much faster ones, and both allow more work.', ''] : []),
    '## Policies',
    '',
    ...policies.map(line),
    '',
    '## Optional',
    '',
    `- [Sitemap](${origin}/sitemap.xml): every public page`,
    '',
  ].join('\n');
}

/**
 * IndexNow (indexnow.org): the deploy tells Bing and other search engines which pages changed.
 * The key isn't a secret; search engines check it by reading this file on the site.
 */
export const INDEXNOW_KEY_FILE = 'indexnow.txt';
