/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import AiIcon from '../AiIcon';
import { peerColor, peerName, type Peer } from '../../notebook/useCollab';

const initials = (p: Peer) => (p.agent ? '' : (p.who || '?').replace(/@.*$/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?');

/** Who else has this notebook open (people, and agents working for them). */
export function PeerChips({ peers }: { peers: Peer[] }) {
  if (!peers.length) return null;
  return (
    <span className="inline-flex items-center gap-1.5 h-[30px] pl-1.5 pr-3 rounded-full bg-fill text-[13px] font-medium text-label" data-agent="notebook-peers"
      title={peers.map(peerName).join(', ')}>
      <span className="flex -space-x-1.5">
        {peers.slice(0, 4).map(p => (
          <span key={p.tab} className="w-[22px] h-[22px] rounded-full grid place-items-center text-[10px] font-semibold text-white ring-2 ring-canvas"
            style={{ background: peerColor(p.tab) }} aria-hidden>
            {p.agent ? <AiIcon className="w-3 h-3" /> : initials(p)}
          </span>
        ))}
      </span>
      {peers.length === 1 ? `${peerName(peers[0])} is here` : `${peers.length} here`}
    </span>
  );
}

/** On a cell: who is in it now (or which agent is writing it). */
export function PeerTag({ peers }: { peers: Peer[] }) {
  const p = peers[0];
  return (
    <span className="absolute right-40 -top-px z-10 rounded-b-lg px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: peerColor(p.tab) }}>
      {p.agent ? `${p.agent} is writing…` : peerName(p)}{peers.length > 1 ? ` +${peers.length - 1}` : ''}
    </span>
  );
}
