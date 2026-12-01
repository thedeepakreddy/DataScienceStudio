/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// The profile picture each person picks (Account → Profile picture). Kept in this browser and in
// a small cookie (dss_avatar), so the studio's server can show it to the owner too.
import { useEffect, useState } from 'react';

export const AVATARS = [
  { id: 'raccoon', label: 'Coder raccoon' }, { id: 'astronaut', label: 'Astronaut' }, { id: 'llama', label: 'DJ llama' },
  { id: 'dragon', label: 'Data dragon' }, { id: 'owl', label: 'Graduate owl' }, { id: 'robot', label: 'Friendly robot' },
  { id: 'muse', label: 'Data muse' }, { id: 'panda', label: 'Coffee panda' }, { id: 'space-cat', label: 'Space cat' },
  { id: 'tree', label: 'Wise tree' },
] as const;
export type AvatarId = (typeof AVATARS)[number]['id'];

const KEY = 'dss-avatar';
const EVENT = 'studio:avatar';
export const isAvatar = (v: unknown): v is AvatarId => AVATARS.some(a => a.id === v);
/** The picture's address; without a choice, the default robot. */
export const avatarUrl = (id?: string | null) => `/avatars/${id && /^[a-z-]+$/.test(id) ? id : 'default'}.webp`;

export function getAvatar(): AvatarId | null {
  try { const v = localStorage.getItem(KEY); if (isAvatar(v)) return v; } catch { /* private mode */ }
  const c = typeof document !== 'undefined' ? document.cookie.match(/(?:^|;\s*)dss_avatar=([a-z-]+)/)?.[1] : undefined;
  return isAvatar(c) ? c : null;
}

/** Picks a picture (null: back to the default robot). */
export function setAvatar(id: AvatarId | null) {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  document.cookie = id ? `dss_avatar=${id}; Path=/; Max-Age=${2 * 365 * 86400}; SameSite=Lax` : 'dss_avatar=; Path=/; Max-Age=0; SameSite=Lax';
  window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
}

/** The chosen picture, updating everywhere when it changes (also in other tabs). */
export function useAvatar(): AvatarId | null {
  const [a, set] = useState<AvatarId | null>(getAvatar);
  useEffect(() => {
    const on = () => set(getAvatar());
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return a;
}
