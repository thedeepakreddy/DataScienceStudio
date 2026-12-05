/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useState } from 'react';
import { ThinkingOrb } from 'thinking-orbs';
import type { OrbState } from 'thinking-orbs';

/**
 * The app's one activity indicator - a dotted "thinking orb" from the
 * thinking-orbs package (MIT, Jakub Antalik). Each state is a distinct
 * animation, chosen to match what is actually happening:
 *
 *   working     agent analysis, model download, server-side statistics
 *   searching   quality audit, AI hunting for hypotheses
 *   solving     model training, statistical tests, building the dashboard
 *   listening   waiting to hear back from the ML engine or Gemini
 *   connecting  waking the ML engine, connecting a database
 *   weaving     combining data + goal into a plan, assembling a pipeline
 *   composing   AI writing text: replies, explanations, reports, SQL
 *   breathing   AI thinking about the dataset; the idle assistant
 *   shaping     adding columns or rows from the assistant
 *
 * Sizes are the two hand-tuned designs the package ships: 20 sits inline
 * with text and buttons, 64 is the large standalone indicator.
 * Black and white, like the buttons: dark dots in the light appearance, light dots in the dark one.
 * `onAccent` is for a filled button (black in light, white in dark), so its dots are the opposite of
 * the page's and always show on the button. `ai` marks the AI's own work (the Ask AI chat, the
 * agents, AI writing): those dots are terracotta orange, a deeper shade on light pages so they stay
 * easy to see. Plain loading (opening files, waking the engine) stays black and white.
 */
export const AI_ORANGE = { light: '#C15F3C', dark: '#E8825F' } as const;
const readDark = () => typeof document !== 'undefined' && (document.documentElement.dataset.theme
  ? document.documentElement.dataset.theme === 'dark'
  : !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);

function useDark() {
  const [dark, setDark] = useState(readDark);
  useEffect(() => {
    const o = new MutationObserver(() => setDark(readDark()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setDark(readDark());
    mq?.addEventListener?.('change', on);
    return () => { o.disconnect(); mq?.removeEventListener?.('change', on); };
  }, []);
  return dark;
}

export default function Orb({
  state,
  size = 20,
  onAccent = false,
  ink,
  label,
  ai = false,
  className = '',
}: {
  state: OrbState;
  size?: 20 | 32 | 64;
  onAccent?: boolean;
  /** The AI's own work: orange dots. */
  ai?: boolean;
  /** Pins the dots: 'dark' dots for a light surface, 'light' dots for a dark one. */
  ink?: 'dark' | 'light';
  label?: string;
  className?: string;
}) {
  const dark = useDark();
  return (
    <ThinkingOrb
      state={state}
      size={size}
      theme={ink ? (ink === 'dark' ? 'light' : 'dark') : onAccent ? (dark ? 'light' : 'dark') : 'auto'}
      color={ai ? ((ink ? ink === 'light' : onAccent ? !dark : dark) ? AI_ORANGE.dark : AI_ORANGE.light) : undefined}
      aria-label={label}
      className={`shrink-0 ${className}`}
    />
  );
}

/** A loading line: the orb and what is happening ("Loading your runs…"). */
export function Loading({ text = 'Loading…', state = 'connecting', className = '' }: { text?: string; state?: OrbState; className?: string }) {
  return (
    <p className={`flex items-center gap-2 text-sm text-label-2 ${className}`} role="status" aria-live="polite">
      <Orb state={state} label={text} /> {text}
    </p>
  );
}
