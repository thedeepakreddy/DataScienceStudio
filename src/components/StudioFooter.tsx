/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { ArrowUpRight } from 'lucide-react';
import AppIcon from './AppIcon';
import { LinkedinLink, SupportLink } from './SupportLink';
import { COPYRIGHT, GUIDES, LEGAL, PRODUCTS, type FooterLink } from './footerLinks';

function Links({ title, links, wide = false }: { title: string; links: FooterLink[]; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <h2 className="text-[13px] font-semibold text-label">{title}</h2>
      <ul className={`mt-3 grid gap-x-6 gap-y-2.5 ${wide ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {links.map(l => (
          <li key={l.href}>
            <a href={l.href} {...(l.external ? { target: '_blank', rel: 'noopener' } : {})}
              className="inline-flex items-center gap-1 text-[13px] text-label-2 hover:text-label transition-colors">
              {l.label}{l.external && <ArrowUpRight className="w-3 h-3 text-label-3" aria-label="(opens in a new tab)" />}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The studio's footer: what the front page's footer offers, in the studio's own look. */
export default function StudioFooter({ hidden }: { hidden?: boolean }) {
  return (
    <footer className="border-t border-separator" hidden={hidden}>
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-10 pb-8 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-10">
        <div>
          <a href="/" className="inline-flex items-center gap-2.5" aria-label="Data Science Studio, front page">
            <AppIcon size={26} />
            <span className="font-brand text-[18px] leading-none text-label">Data Science Studio</span>
          </a>
          <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-label-2">SQL, statistics, machine learning, dashboards and reports in one studio. Do each step yourself, or hand the whole job to AI agents powered by Claude.</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <LinkedinLink />
            <SupportLink />
          </div>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 sm:grid-cols-4 gap-x-8 gap-y-8">
          <Links title="Guides" links={GUIDES} wide />
          <Links title="Products" links={PRODUCTS} />
          <Links title="Company" links={LEGAL} />
        </nav>
      </div>
      <div className="border-t border-separator">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-4 flex flex-col-reverse sm:flex-row items-center justify-between gap-2 text-[12px] text-label-3">
          <span>{COPYRIGHT}. All rights reserved.</span>
          <span className="flex items-center gap-3">
            {LEGAL.map(l => <a key={l.href} href={l.href} className="hover:text-label transition-colors">{l.label}</a>)}
          </span>
        </div>
      </div>
    </footer>
  );
}
