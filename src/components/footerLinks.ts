/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The links both footers share (the front page's and the studio's), so they always agree.

export interface FooterLink { href: string; label: string; external?: boolean; note?: string }

/** Feature pages (public/<name>/index.html); /features/ links to every one. Normal links, so search engines follow them. */
export const GUIDES: FooterLink[] = [
  { href: '/features/', label: 'All features' }, { href: '/data-import/', label: 'Data import' }, { href: '/statistics/', label: 'Statistics' },
  { href: '/machine-learning/', label: 'Machine learning' }, { href: '/time-series/', label: 'Time series' }, { href: '/text-analysis/', label: 'Text analysis' },
  { href: '/dashboards/', label: 'Dashboards' }, { href: '/notebooks/', label: 'Notebooks' }, { href: '/ai-agents/', label: 'AI agents' },
];

/** Deepak Reddy's products. */
export const PRODUCTS: FooterLink[] = [
  { href: '/', label: 'Data Science Studio' },
  { href: 'https://arc-ai.run.place', label: 'ARC', note: 'AI Runtime & Connectivity', external: true },
];

export const LEGAL: FooterLink[] = [
  { href: '/privacy.html', label: 'Privacy' },
  { href: '/terms.html', label: 'Terms' },
];

/** The studio footer's Company column: what the plans include, then the policies. */
export const COMPANY: FooterLink[] = [{ href: '/pricing/', label: 'Pricing' }, ...LEGAL];

/** The owner named in the copyright line (the full name is in LICENSE). */
export const COPYRIGHT = `© ${new Date().getFullYear()} Deepak Reddy`;
