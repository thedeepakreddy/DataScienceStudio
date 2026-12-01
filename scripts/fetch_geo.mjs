/* global process, fetch, AbortSignal, console, Buffer */
// Downloads the DB-IP Lite city database (CC BY 4.0, "IP geolocation by DB-IP", https://db-ip.com)
// for the owner dashboard's rough places. This month's file, else last month's (a new month's
// file appears a day or two in). Never fails the build: without it, places stay empty.
//   node scripts/fetch_geo.mjs [out=geo/dbip-city-lite.mmdb]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const out = process.argv[2] || 'geo/dbip-city-lite.mmdb';
fs.mkdirSync(path.dirname(out), { recursive: true });
const month = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const now = new Date();
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
for (const m of [month(now), month(prev)]) {
  const url = `https://download.db-ip.com/free/dbip-city-lite-${m}.mmdb.gz`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) { console.log(`[geo] ${url}: ${r.status}`); continue; }
    const data = zlib.gunzipSync(Buffer.from(await r.arrayBuffer()));
    fs.writeFileSync(out, data);
    console.log(`[geo] saved ${out} (${(data.length / 1048576).toFixed(0)} MB, ${m}). IP geolocation by DB-IP.`);
    process.exit(0);
  } catch (err) {
    console.log(`[geo] ${url}: ${err?.message || err}`);
  }
}
console.log('[geo] no location database: the owner dashboard will show no places.');
