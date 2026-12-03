/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// A sheet that always fits the screen: a drawer from the right on wide screens, a sheet from the
// bottom on phones (full width, scrolls inside, never cut off). Escape or the backdrop closes it.
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

export default function Sheet({ open, onClose, title, subtitle, children, footer, wide = false, agent }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode;
  /** Wider drawer (the chart builder). */ wide?: boolean; agent?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [open, onClose]);
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={title} data-agent={agent}>
          <motion.div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className={`absolute bg-raised flex flex-col overflow-hidden ${phone ? 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-[22px]' : `top-3 right-3 bottom-3 ${wide ? 'w-[min(920px,calc(100vw-24px))]' : 'w-[min(420px,calc(100vw-24px))]'} rounded-[22px]`}`}
            style={{ boxShadow: '0 24px 80px rgba(0,0,0,0.28), 0 0 0 0.5px rgba(0,0,0,0.12)' }}
            initial={phone ? { y: '100%' } : { x: 40, opacity: 0 }} animate={phone ? { y: 0 } : { x: 0, opacity: 1 }} exit={phone ? { y: '100%' } : { x: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}>
            {phone && <span className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-label/20 shrink-0" aria-hidden />}
            <header className="flex items-start gap-3 px-5 pt-4 pb-3 border-b border-separator shrink-0">
              <div className="flex-1 min-w-0">
                <h2 className="text-[19px] font-semibold text-label font-sans">{title}</h2>
                {subtitle && <p className="text-[13px] text-label-2">{subtitle}</p>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close" data-agent="sheet-close" className="w-8 h-8 rounded-full bg-fill flex items-center justify-center text-label-2 hover:text-label shrink-0"><X className="w-4 h-4" /></button>
            </header>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
            {footer && <footer className="px-5 py-3 border-t border-separator shrink-0" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>{footer}</footer>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
