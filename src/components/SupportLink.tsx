/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import { Linkedin, Mail } from 'lucide-react';

/** The studio's public support address (shown in the footers, the creator page and the legal pages). */
export const SUPPORT_EMAIL = 'support@datasciencestudio.run.place';
/** The studio's LinkedIn page. */
export const LINKEDIN_URL = 'https://www.linkedin.com/company/ai-datasciencestudio';

type Tone = 'studio' | 'dark';

const pill: Record<Tone, string> = {
  studio: 'border border-separator text-label-2 hover:text-label hover:bg-fill',
  dark: 'border border-white/15 text-[#c9c9c9] hover:text-white hover:bg-white/[0.06]',
};

/** Email support: a small envelope tile in the studio's blue, then the address. Opens the mail app. */
export function SupportLink({ tone = 'studio', className = '' }: { tone?: Tone; className?: string }) {
  return (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      aria-label={`Email support at ${SUPPORT_EMAIL}`}
      className={`group inline-flex items-center gap-2 rounded-full pl-1 pr-3 py-1 text-xs transition-colors ${pill[tone]} ${className}`}
    >
      <span
        aria-hidden="true"
        className="relative grid place-items-center w-6 h-6 rounded-full text-white shadow-[0_2px_8px_-2px_rgba(10,132,255,0.6)] transition-transform group-hover:-rotate-6 group-hover:scale-105"
        style={{ background: 'linear-gradient(135deg, #5ac8fa 0%, #0a84ff 55%, #5e5ce6 100%)' }}
      >
        <Mail className="w-3.5 h-3.5" strokeWidth={2.2} />
        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#ff9f0a] ring-2 ring-white/90" />
      </span>
      <span className="font-medium tracking-[0.01em] break-all sm:break-normal">{SUPPORT_EMAIL}</span>
    </a>
  );
}

/** The studio on LinkedIn, as a round button that matches the support link. */
export function LinkedinLink({ tone = 'studio', className = '' }: { tone?: Tone; className?: string }) {
  return (
    <a
      href={LINKEDIN_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Data Science Studio on LinkedIn"
      className={`inline-grid place-items-center w-8 h-8 rounded-full transition-colors ${pill[tone]} ${className}`}
    >
      <Linkedin className="w-4 h-4" aria-hidden="true" />
    </a>
  );
}
