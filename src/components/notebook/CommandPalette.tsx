/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// ⌘K: every notebook action, found by typing a few letters and run with Enter. The same list,
// filtered to "insert" actions, is the menu that opens on "/" in an empty cell or on a "+".
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CornerDownLeft, Search } from 'lucide-react';

export interface Command {
  id: string;
  label: string;
  group: string;
  hint?: string;
  keys?: string;
  icon?: React.ComponentType<{ className?: string }>;
  run: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** "Mod+Enter" → "⌘↩" on a Mac, "Ctrl+Enter" elsewhere. */
export const keyLabel = (k: string) => isMac
  ? k.replace(/Mod\+?/g, '⌘').replace(/Shift\+?/g, '⇧').replace(/Alt\+?/g, '⌥').replace(/Enter/g, '↩').replace(/Escape/g, 'esc')
  : k.replace(/Mod/g, 'Ctrl').replace(/Escape/g, 'Esc');

/** Letters in order (so "rua" finds "Run all"), best when they start words. */
export function score(query: string, text: string): number {
  const q = query.toLowerCase().trim(), t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 100;
  if (t.includes(` ${q}`)) return 80;
  if (t.includes(q)) return 60;
  let i = 0, s = 0;
  for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) { s += j === 0 || t[j - 1] === ' ' ? 4 : 1; i++; }
  return i === q.length ? s : 0;
}

export default function CommandPalette({ open, onClose, commands, placeholder = 'Search actions', title = 'Actions', agent = 'jupyter-palette' }: {
  open: boolean; onClose: () => void; commands: Command[]; placeholder?: string; title?: string; agent?: string;
}) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (open) { setQ(''); setSel(0); setTimeout(() => input.current?.focus(), 20); } }, [open]);

  const shown = useMemo(() => commands
    .map(c => ({ c, s: Math.max(score(q, c.label), score(q, `${c.group} ${c.label}`) * 0.8, c.hint ? score(q, c.hint) * 0.5 : 0) }))
    .filter(x => x.s > 0)
    .sort((a, b) => (q ? b.s - a.s : 0))
    .map(x => x.c), [commands, q]);
  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const run = (c: Command) => { onClose(); setTimeout(c.run, 0); };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[96] flex items-start justify-center px-3 pt-[12vh]" role="dialog" aria-modal="true" aria-label={title} data-agent={agent}>
          <motion.div className="absolute inset-0 bg-black/25" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className="relative w-full max-w-[560px] rounded-[18px] bg-raised overflow-hidden"
            style={{ boxShadow: '0 30px 90px rgba(0,0,0,0.3), 0 0 0 0.5px var(--separator-strong)' }}
            initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }} transition={{ duration: 0.16 }}>
            <label className="flex items-center gap-2.5 px-4 h-[52px] border-b border-separator">
              <Search className="w-4 h-4 text-label-3" />
              <span className="sr-only">{title}</span>
              <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} data-agent={`${agent}-search`}
                className="flex-1 bg-transparent !outline-none !shadow-none !ring-0 border-0 text-[16px] text-label placeholder:text-label-3"
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(shown.length - 1, s + 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
                  else if (e.key === 'Enter') { e.preventDefault(); if (shown[sel]) run(shown[sel]); }
                  else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
                }} />
              <kbd className="text-[11px] text-label-3 font-sans">esc</kbd>
            </label>
            <ul ref={list} className="max-h-[min(420px,60vh)] overflow-y-auto overscroll-contain p-1.5" role="listbox" aria-label={title}>
              {shown.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-label-2">Nothing matches “{q}”.</li>}
              {shown.map((c, i) => {
                const head = !q && (i === 0 || shown[i - 1].group !== c.group);
                const Icon = c.icon;
                return (
                  <React.Fragment key={c.id}>
                    {head && <li className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-[0.08em] text-label-3 uppercase" role="presentation">{c.group}</li>}
                    <li role="option" aria-selected={i === sel} data-agent={`${agent}-${c.id}`}
                      className={`flex items-center gap-3 px-3 py-2 rounded-[11px] cursor-pointer ${i === sel ? 'bg-blue text-white' : 'text-label'}`}
                      onMouseMove={() => setSel(i)} onClick={() => run(c)}>
                      {Icon && <Icon className={`w-4 h-4 shrink-0 ${i === sel ? 'text-white' : 'text-label-2'}`} />}
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] truncate">{c.label}</span>
                        {c.hint && <span className={`block text-[12px] truncate ${i === sel ? 'text-white/80' : 'text-label-2'}`}>{c.hint}</span>}
                      </span>
                      {c.keys && <kbd className={`text-[11.5px] font-sans tracking-wide ${i === sel ? 'text-white/85' : 'text-label-3'}`}>{keyLabel(c.keys)}</kbd>}
                      {i === sel && !c.keys && <CornerDownLeft className="w-3.5 h-3.5 text-white/80" />}
                    </li>
                  </React.Fragment>
                );
              })}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Every keyboard shortcut, in groups, for the "Keyboard shortcuts" sheet. */
export const SHORTCUTS: Array<{ group: string; items: Array<[string, string]> }> = [
  { group: 'Anywhere', items: [['Mod+K', 'Search every action'], ['Mod+S', 'Save now'], ['Mod+Shift+Enter', 'Run all cells'], ['?', 'These shortcuts (outside a cell)']] },
  { group: 'Typing in a cell', items: [['Shift+Enter', 'Run, then go to the next cell'], ['Mod+Enter', 'Run and stay'], ['Alt+Enter', 'Run, then add a cell below'],
    ['Tab', 'Complete a name (or indent)'], ['Shift+Tab', 'Help for the name before the cursor'], ['Mod+/', 'Comment or uncomment lines'], ['Mod+F', 'Find in the cell'], ['/', 'Insert menu (in an empty cell)'], ['Escape', 'Leave the cell (to move between cells)']] },
  { group: 'Moving between cells (after Escape)', items: [['Enter', 'Edit the selected cell'], ['↑ ↓  or  K J', 'Select the cell above or below'], ['A  /  B', 'Add a cell above / below'],
    ['D D', 'Delete the selected cell'], ['Z', 'Undo delete'], ['C  /  X  /  V', 'Copy / cut / paste a cell below'], ['M  /  Y', 'Make it a text / code cell'], ['Shift+Enter', 'Run the selected cell']] },
];

export function ShortcutList() {
  return (
    <div className="space-y-5">
      {SHORTCUTS.map(g => (
        <section key={g.group}>
          <p className="text-[11px] font-semibold tracking-[0.08em] text-label-3 uppercase mb-1.5">{g.group}</p>
          <ul className="rounded-[14px] bg-well divide-y divide-separator">
            {g.items.map(([k, what]) => (
              <li key={k + what} className="flex items-center gap-3 px-3.5 py-2 text-[13.5px]">
                <span className="flex-1 text-label">{what}</span>
                <kbd className="shrink-0 rounded-[7px] bg-raised px-2 py-0.5 text-[12px] font-sans text-label-2" style={{ boxShadow: '0 0.5px 0 var(--separator-strong), 0 0 0 0.5px var(--separator)' }}>{keyLabel(k)}</kbd>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
