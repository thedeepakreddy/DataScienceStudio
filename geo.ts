/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Rough location for the owner dashboard, from the DB-IP Lite city database (CC BY 4.0,
// "IP geolocation by DB-IP", https://db-ip.com). The Docker image downloads it at build time
// (GEOIP_DB). Only the city, the country, a rounded position (about 10 km) and the network
// with its last part removed are kept: never the full IP address.
import fs from 'fs';
import net from 'net';

export type Place = { city?: string; country?: string; lat?: number; lon?: number };
export type GeoLookup = (ip: string) => Place | null;

/** The visitor's network with the host part removed: /24 for IPv4, /48 for IPv6. */
export function maskIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  let a = ip.trim();
  if (a.startsWith('::ffff:') && net.isIPv4(a.slice(7))) a = a.slice(7);
  if (net.isIPv4(a)) return `${a.split('.').slice(0, 3).join('.')}.0/24`;
  if (net.isIPv6(a)) {
    const [head, tail = ''] = a.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const full = a.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
    return `${full.slice(0, 3).map(p => (p || '0').toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/48`;
  }
  return null;
}

/** Turns a database record into the little we keep. */
export function placeFrom(rec: any): Place | null {
  if (!rec) return null;
  const city = rec.city?.names?.en;
  const country = rec.country?.iso_code;
  const lat = rec.location?.latitude, lon = rec.location?.longitude;
  const out: Place = {};
  if (city) out.city = String(city).slice(0, 80);
  if (country) out.country = String(country).slice(0, 2).toUpperCase();
  if (typeof lat === 'number' && typeof lon === 'number') { out.lat = Math.round(lat * 10) / 10; out.lon = Math.round(lon * 10) / 10; }
  return out.country || out.city ? out : null;
}

/** Opens the database if it is there; without it, people simply have no place. */
export async function openGeo(file = process.env.GEOIP_DB || '/app/geo/dbip-city-lite.mmdb'): Promise<GeoLookup | null> {
  if (!fs.existsSync(file)) {
    console.warn(`[owner] no location database at ${file}; places stay empty (set GEOIP_DB).`);
    return null;
  }
  try {
    const maxmind = await import('maxmind');
    const reader = await (maxmind.default ?? maxmind).open(file);
    console.log(`[owner] location database loaded (${file}). IP geolocation by DB-IP.`);
    return (ip: string) => {
      let a = ip.trim();
      if (a.startsWith('::ffff:')) a = a.slice(7);
      if (!net.isIP(a)) return null;
      try { return placeFrom(reader.get(a)); } catch { return null; }
    };
  } catch (err: any) {
    console.warn(`[owner] could not open the location database: ${err?.message || err}`);
    return null;
  }
}
