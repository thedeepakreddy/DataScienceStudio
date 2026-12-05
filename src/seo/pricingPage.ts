/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The /pricing/ page (public/pricing/index.html): plain HTML that search engines and AI assistants
// read without JavaScript, written from src/plans.ts so it says what the server enforces. It looks
// like the feature pages. Regenerate it after changing the plans:
//   npx tsx scripts/gen_pricing.ts
// (a test fails when the file and this builder disagree).
import { compareRows, DEFAULT_PLAN_POLICY, PLAN_INFO, planItems, SPEED_NOTE, WINDOW_NOTE, workUnitsNote, type PlanPolicy } from '../plans';
import { SITE_ORIGIN } from './site';

const CSS = `  :root { --bg: #fbfbfd; --text: #1d1d1f; --muted: #6e6e73; --line: #e5e5ea; --link: #0066cc; --card: #ffffff; }
  @media (prefers-color-scheme: dark) { :root { --bg: #000; --text: #f5f5f7; --muted: #a1a1a6; --line: #2c2c2e; --link: #2997ff; --card: #1c1c1e; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 17px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  a { color: var(--link); }
  .site { border-bottom: 1px solid var(--line); }
  .site nav { max-width: 860px; margin: 0 auto; padding: 14px 20px; display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: baseline; font-size: 0.92rem; }
  .site .home { font-weight: 600; color: var(--text); text-decoration: none; margin-right: auto; }
  .site a[aria-current="page"] { color: var(--text); font-weight: 600; text-decoration: none; }
  main { max-width: 760px; margin: 0 auto; padding: 44px 20px 72px; }
  h1 { font-size: clamp(1.9rem, 5vw, 2.6rem); line-height: 1.15; letter-spacing: -0.02em; margin: 0 0 14px; }
  .lede { font-size: 1.15rem; color: var(--muted); margin: 0 0 8px; }
  h2 { font-size: 1.35rem; letter-spacing: -0.01em; margin: 2.4rem 0 0.5rem; }
  h3 { font-size: 1.05rem; margin: 1.4rem 0 0.3rem; }
  ul { padding-left: 1.2rem; } li { margin: 0.25rem 0; }
  code { font-size: 0.9em; background: var(--line); padding: 1px 5px; border-radius: 5px; }
  figure { margin: 1.6rem 0; } figure img { width: 100%; height: auto; border: 1px solid var(--line); border-radius: 12px; display: block; }
  figcaption { color: var(--muted); font-size: 0.88rem; margin-top: 6px; }
  table { border-collapse: collapse; width: 100%; font-size: 0.93rem; } td, th { border-bottom: 1px solid var(--line); padding: 8px 6px; text-align: left; vertical-align: top; }
  .cta { margin: 2.6rem 0 0; padding: 20px 22px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
  .cta p { margin: 0.3rem 0; } .cta a.go { font-weight: 600; }
  .muted { color: var(--muted); font-size: 0.92rem; }
  footer { border-top: 1px solid var(--line); }
  footer nav { max-width: 860px; margin: 0 auto; padding: 22px 20px 0; font-size: 0.9rem; }
  footer nav p { margin: 0 0 8px; font-weight: 600; } footer nav p a { color: var(--text); text-decoration: none; }
  footer nav ul { list-style: none; padding: 0; margin: 0; columns: 3 180px; column-gap: 20px; } footer nav li { margin: 0 0 6px; break-inside: avoid; }
  .site span span { color: var(--muted); } .site .crumb { display: inline-flex; flex-wrap: wrap; gap: 0 8px; }
  footer div { max-width: 860px; margin: 0 auto; padding: 22px 20px 40px; font-size: 0.9rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin: 1.6rem 0; }
  .plan { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 18px 18px 10px; }
  .plan h3 { margin: 0; } .plan .price { font-size: 1.6rem; font-weight: 600; margin: 6px 0 0; } .plan .price span { font-size: 0.9rem; font-weight: 400; color: var(--muted); }
  .plan ul { font-size: 0.93rem; padding-left: 1.1rem; }
  .scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; } .scroll table { min-width: 640px; }
  th[scope="row"] { font-weight: 500; } td small, th small { display: block; color: var(--muted); font-weight: 400; font-size: 0.82rem; margin-top: 2px; }`;

/** The feature pages, as their own footer lists them. */
const FEATURE_PAGES: [string, string][] = [
  ['/data-import/', 'Data import'],
  ['/data-cleaning/', 'Data cleaning and quality'],
  ['/data-exploration/', 'Data exploration'],
  ['/statistics/', 'Statistics'],
  ['/machine-learning/', 'Machine learning'],
  ['/time-series/', 'Time series'],
  ['/segmentation/', 'Segments and patterns'],
  ['/text-analysis/', 'Text analysis'],
  ['/dashboards/', 'Dashboards'],
  ['/reports/', 'Reports'],
  ['/notebooks/', 'Notebooks'],
  ['/tableau-power-bi-import/', 'Tableau and Power BI'],
  ['/ai-agents/', 'AI agents'],
  ['/workspace/', 'Versions, GitHub and sign-in'],
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const PRICING_TITLE = 'Plans and pricing: Free, Pro and Team · Data Science Studio';
export const PRICING_DESCRIPTION = 'What Free, Pro and Team include: work and AI limits, notebooks, uploads and scheduled pipelines. Every plan runs at the same speed.';

export function buildPricingPage(engineCount: number, p: PlanPolicy = DEFAULT_PLAN_POLICY, origin = SITE_ORIGIN): string {
  const url = `${origin}/pricing/`;
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: PRICING_TITLE, description: PRICING_DESCRIPTION, inLanguage: 'en',
        isPartOf: { '@id': `${origin}/#website` }, about: { '@id': `${origin}/#app` }, breadcrumb: { '@id': `${url}#breadcrumb` } },
      { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Data Science Studio', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: 'Plans and pricing', item: url },
      ] },
      { '@type': 'OfferCatalog', '@id': `${url}#plans`, name: 'Data Science Studio plans', itemListElement: PLAN_INFO.map(x => ({
        '@type': 'Offer', name: x.name, price: String(x.price), priceCurrency: 'USD', description: x.blurb, url,
        availability: x.available ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      })) },
    ],
  };
  const ldJson = JSON.stringify(ld).replace(/<\//g, '<\\/');
  const cards = PLAN_INFO.map(x => `<section class="plan">
<h3>${x.name}${x.available ? '' : ' <span class="muted">· coming soon</span>'}</h3>
<p class="price">$${x.price} <span>${esc(x.per)}</span></p>
<p class="muted">${esc(x.blurb)}</p>
<ul>
${planItems(x.id, p, engineCount).map(i => `  <li>${esc(i)}</li>`).join('\n')}
</ul>
</section>`).join('\n');
  const cols = [['guest', 'No account'], ['free', 'Free'], ['pro', 'Pro'], ['team', 'Team']] as const;
  const rows = compareRows(p, engineCount).map(r =>
    `  <tr><th scope="row">${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</th>${cols.map(([id]) => `<td>${esc(r.values[id])}</td>`).join('')}</tr>`).join('\n');
  const foot = FEATURE_PAGES.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(PRICING_TITLE)}</title>
<meta name="description" content="${esc(PRICING_DESCRIPTION)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Data Science Studio">
<meta property="og:locale" content="en_US">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(PRICING_TITLE)}">
<meta property="og:description" content="${esc(PRICING_DESCRIPTION)}">
<meta property="og:image" content="${origin}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Data Science Studio">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(PRICING_TITLE)}">
<meta name="twitter:description" content="${esc(PRICING_DESCRIPTION)}">
<meta name="twitter:image" content="${origin}/og-image.png">
<script type="application/ld+json">${ldJson}</script>
<link rel="icon" href="/favicon.png">
<style>
${CSS}
</style>
</head>
<body>
<header class="site">
<nav aria-label="Site">
  <a class="home" href="/">Data Science Studio</a>
  <span class="crumb"><a href="/features/">All features</a> <a href="/pricing/" aria-current="page">Plans and pricing</a></span>
</nav>
</header>
<main>
<h1>Plans and pricing</h1>
<p class="lede">Start free with the whole studio. Pro and Team, coming soon, let you do much more: more work, more AI, more notebooks, bigger files and scheduled pipelines.</p>

<h2>Same speed on every plan</h2>
<p>${esc(SPEED_NOTE)} Free, Pro and Team use the same analysis engines and the same AI, so a model trains just as fast on Free as on Team.</p>

<h2>The plans</h2>
<div class="plans">
${cards}
</div>
<p class="muted">Pro and Team are planned and not on sale yet; their limits may change before launch. You can reserve one for free on the <a href="/#lp-plans">front page</a>, with no card and nothing to pay.</p>

<h2>Compare the plans</h2>
<div class="scroll">
<table>
  <tr><th scope="col">What you get</th>${cols.map(([, n]) => `<th scope="col">${n}</th>`).join('')}</tr>
${rows}
</table>
</div>

<h2>How the limits work</h2>
<ul>
  <li><strong>Two meters.</strong> <em>Studio</em> counts the work you run on the engines; <em>AI</em> counts what the agents and Ask AI use. ${esc(WINDOW_NOTE)}</li>
  <li><strong>Work units.</strong> ${esc(workUnitsNote(p.units))}</li>
  <li><strong>AI is shown as a share.</strong> The Account sheet shows how much of each window you have used, as a percent; you never pay for AI by the call. AI writes words, plans and code; every number comes from the engines.</li>
  <li><strong>Your own ARC key</strong> (Pro and Team): AI calls made with it count ${p.ownKeyFactor}× less on the AI meter.</li>
  <li><strong>When a limit is reached</strong>, that kind of work pauses until its window starts again, and your saved work stays. The studio says when it starts again and suggests the plan that would give you more.</li>
  <li><strong>Without an account</strong> you can try the studio with a small allowance and no AI or notebooks; your work stays in that browser.</li>
</ul>

<div class="cta">
<p><a class="go" href="/">Open Data Science Studio</a>. It's free to start: sign in with one of the accounts the sign-in screen offers, then bring a file or try a sample dataset.</p>
<p class="muted">Questions about the plans? Write to <a href="mailto:support@datasciencestudio.run.place">support@datasciencestudio.run.place</a>.</p>
</div>
</main>
<footer>
<nav aria-label="Features"><p><a href="/features/">All features</a></p><ul>${foot}</ul></nav>
<div><a href="/">Data Science Studio</a> · <a href="/pricing/">Pricing</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></div>
</footer>
</body>
</html>
`;
}
