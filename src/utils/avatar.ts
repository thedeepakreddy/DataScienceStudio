/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The profile picture each person picks (Account → Profile picture). Kept in this browser and in
// a small cookie (dss_avatar), so the studio's server can show it to the owner too.
import { useEffect, useState } from 'react';

/** The pictures, in six sets (Account → Profile picture shows one set at a time). */
export const AVATAR_SETS = [
  { id: 'people', label: 'People', items: [
    ['moon-explorer', 'Moon explorer'], ['city-listener', 'City listener'], ['hiker', 'Hiker'], ['traveller', 'Traveller in a hat'], ['bookworm', 'Bookworm'], ['sakura', 'Sakura'],
    ['aurora-beanie', 'Aurora beanie'], ['temple-dj', 'Temple DJ'], ['desert-scarf', 'Desert scarf'], ['neon-coder', 'Neon coder'], ['chemist', 'Chemist'], ['painter', 'Painter'],
    ['snow-beanie', 'Snow beanie'], ['sunset-curls', 'Sunset curls'], ['gamer', 'Gamer'], ['jasmine', 'Jasmine'], ['maple', 'Maple'], ['blossom-music', 'Blossom music'],
    ['alpine', 'Alpine'], ['skater', 'Skater'], ['sun-cap', 'Sun cap'], ['librarian', 'Librarian'], ['forest-curls', 'Forest curls'],
  ] },
  { id: 'pastel', label: 'Pastel', items: [
    ['sunny', 'Sunny'], ['lilac-glasses', 'Lilac glasses'], ['mountain-beard', 'Mountain beard'], ['ginger-beanie', 'Ginger beanie'], ['artist', 'Artist'], ['daydreamer', 'Daydreamer'],
    ['reader', 'Reader'], ['forest-cap', 'Forest cap'], ['analyst', 'Analyst'], ['cloud-gazer', 'Cloud gazer'], ['telescope', 'Telescope'], ['sakura-kimono', 'Sakura kimono'],
  ] },
  { id: 'calm', label: 'Calm', items: [
    ['cat', 'Cat'], ['kid-cap', 'Kid in a cap'], ['bear', 'Bear'], ['goose', 'Goose in a scarf'], ['mountain', 'Mountain'], ['astronaut', 'Astronaut'],
    ['whale', 'Whale'], ['dog-headphones', 'Dog with headphones'], ['garden-robot', 'Garden robot'], ['campfire', 'Campfire'], ['fox', 'Fox'], ['bird', 'Bird'],
  ] },
  { id: 'story', label: 'Storybook', items: [
    ['stargazer', 'Stargazer'], ['scarf-cat', 'Cat in a scarf'], ['polar-bear', 'Polar bear'], ['field-robot', 'Field robot'], ['wizard', 'Wizard'], ['autumn-fox', 'Autumn fox'],
    ['pilot-penguin', 'Pilot penguin'], ['deer', 'Deer'], ['ghost', 'Ghost'], ['scientist', 'Scientist'], ['dragon', 'Dragon'], ['moon-whale', 'Moon whale'],
  ] },
  { id: 'bots', label: 'Bots', items: [
    ['bot', 'Happy bot'], ['bot-cat', 'Cat bot'], ['bot-astronaut', 'Astronaut bot'], ['bot-hood', 'Hooded bot'], ['bot-sprout', 'Sprout bot'], ['bot-dj', 'DJ bot'],
    ['bot-brain', 'Brain bot'], ['bot-fox', 'Fox bot'], ['bot-graduate', 'Graduate bot'], ['bot-visor', 'Visor bot'], ['bot-straw-hat', 'Bot in a straw hat'], ['bot-cloud', 'Cloud bot'],
  ] },
  { id: 'pixel', label: 'Pixel', items: [
    ['pixel-bot', 'Pixel bot'], ['pixel-cat', 'Pixel cat'], ['pixel-astronaut', 'Pixel astronaut'], ['pixel-wizard', 'Pixel wizard'], ['pixel-sprout', 'Pixel sprout'], ['pixel-dj', 'Pixel DJ'],
    ['pixel-brain', 'Pixel brain'], ['pixel-fox', 'Pixel fox'], ['pixel-graduate', 'Pixel graduate'], ['pixel-alien', 'Pixel alien'], ['pixel-ninja', 'Pixel ninja'], ['pixel-cloud', 'Pixel cloud'],
  ] },
] as const;

export const AVATARS = AVATAR_SETS.flatMap(set => set.items.map(([id, label]) => ({ id, label, set: set.id })));
export type AvatarId = (typeof AVATAR_SETS)[number]['items'][number][0];

const KEY = 'dss-avatar';
const EVENT = 'studio:avatar';
export const isAvatar = (v: unknown): v is AvatarId => AVATARS.some(a => a.id === v);
/** The picture's address; without a choice, the default astronaut. */
export const avatarUrl = (id?: string | null) => `/avatars/${id && /^[a-z-]+$/.test(id) ? id : 'default'}.webp`;

export function getAvatar(): AvatarId | null {
  try { const v = localStorage.getItem(KEY); if (isAvatar(v)) return v; } catch { /* private mode */ }
  const c = typeof document !== 'undefined' ? document.cookie.match(/(?:^|;\s*)dss_avatar=([a-z-]+)/)?.[1] : undefined;
  return isAvatar(c) ? c : null;
}

/** Picks a picture (null: back to the default astronaut). */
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
