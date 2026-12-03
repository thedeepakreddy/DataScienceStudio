/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';

/** A four-point sparkle centred at (x, y) with radius r (pinched sides). */
const spark = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x + r * 0.12} ${y - r * 0.12} ${x + r} ${y}Q${x + r * 0.12} ${y + r * 0.12} ${x} ${y + r}Q${x - r * 0.12} ${y + r * 0.12} ${x - r} ${y}Q${x - r * 0.12} ${y - r * 0.12} ${x} ${y - r}Z`;

/**
 * The studio's mark for anything done by AI: the letters "AI" with three sparkles. Use it like
 * a Lucide icon (size and colour from className); never inside a box.
 */
export default function AiIcon({ className = 'w-4 h-4', title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path fillRule="evenodd" d="M1.6 22.5 5.5 12.6h3l3.9 9.9H9.7l-.8-2.2H5.1l-.8 2.2H1.6Zm4.3-4.4h2.2L7 15.1l-1.1 3Z" />
      <rect x="13.4" y="12.6" width="2.6" height="9.9" rx="0.4" />
      <path d={spark(10.2, 6.4, 4.4)} />
      <path d={spark(16.6, 2.6, 2.0)} />
      <path d={spark(19.3, 8.2, 2.8)} />
    </svg>
  );
}
