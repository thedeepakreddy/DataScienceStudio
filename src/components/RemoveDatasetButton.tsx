/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Trash2 } from 'lucide-react';

const RED = { background: 'linear-gradient(180deg, #FF5B50 0%, #E5342A 100%)', boxShadow: '0 1px 0 rgba(255,255,255,0.25) inset, 0 10px 24px -10px rgba(229,52,42,0.75)' };

/**
 * Removes the dataset from this workspace: its versions, runs and session, as "Clear Saved Work"
 * on the History page does. Asks first, because it can't be undone (export a copy to keep one).
 */
export default function RemoveDatasetButton({ filename, onRemove }: { filename: string; onRemove: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative shrink-0">
      <AnimatePresence mode="wait" initial={false}>
        {!asking ? (
          <motion.button key="ask" type="button" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            onClick={() => setAsking(true)} className="btn text-white font-semibold hover:brightness-105 active:scale-[0.98]" style={RED}>
            <Trash2 className="w-4 h-4" /> Remove dataset
          </motion.button>
        ) : (
          <motion.div key="confirm" role="alertdialog" aria-label="Remove the dataset?" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            className="card p-4 max-w-sm space-y-3 sm:absolute sm:right-0 sm:top-0 sm:z-20 sm:w-[22rem] sm:shadow-xl">
            <p className="text-sm text-label">Remove <b className="break-all">{filename}</b> from this workspace, with its saved versions and analyses? This can’t be undone.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} aria-busy={busy} className="btn btn-sm text-white font-semibold" style={RED}
                onClick={async () => { setBusy(true); try { await onRemove(); } finally { setBusy(false); setAsking(false); } }}>
                <Trash2 className="w-4 h-4" /> {busy ? 'Removing…' : 'Remove'}
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
