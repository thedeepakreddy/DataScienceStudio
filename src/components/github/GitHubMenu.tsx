/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useRef, useState } from 'react';
import { FileUp, Github, Upload } from 'lucide-react';
import GitHubDialog, { type OpenProps, type SaveProps } from './GitHubDialog';

/**
 * A GitHub button for a toolbar: open a file from a repository, or save to one.
 * `agent` prefixes the controls' data-agent tags (e.g. "jupyter" → jupyter-github-open).
 */
export default function GitHubMenu({ agent, open, save }: {
  agent: string;
  open: Omit<OpenProps, 'mode'>;
  save: Omit<SaveProps, 'mode'>;
}) {
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<'open' | 'save' | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setMenu(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [menu]);

  const item = (kind: 'open' | 'save', label: string, icon: React.ReactNode) => (
    <button type="button" role="menuitem" data-agent={`${agent}-github-${kind}`}
      className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-label hover:bg-fill text-left"
      onClick={() => { setMenu(false); setDialog(kind); }}>
      <span className="text-label-2">{icon}</span>{label}
    </button>
  );

  return (
    <div ref={root} className="relative inline-flex">
      <button type="button" className="btn btn-icon w-[30px] h-[30px]" aria-label="GitHub" title="Open from or save to GitHub"
        aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)} data-agent={`${agent}-github`}>
        <Github className="w-4 h-4" />
      </button>
      {menu && (
        <div role="menu" className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-2xl bg-raised shadow-xl border border-separator p-1.5">
          {item('open', 'Open from GitHub', <FileUp className="w-4 h-4" />)}
          {item('save', 'Save to GitHub', <Upload className="w-4 h-4" />)}
        </div>
      )}
      {dialog === 'open' && <GitHubDialog mode="open" {...open} onClose={() => setDialog(null)} />}
      {dialog === 'save' && <GitHubDialog mode="save" {...save} onClose={() => setDialog(null)} />}
    </div>
  );
}
