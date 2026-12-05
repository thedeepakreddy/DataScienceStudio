/*
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 *
 * Writes public/pricing/index.html from src/plans.ts (see src/seo/pricingPage.ts).
 *   npx tsx scripts/gen_pricing.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildPricingPage } from '../src/seo/pricingPage';
import { CAPABILITIES } from '../src/engine/contract.generated';

const out = path.resolve('public/pricing/index.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buildPricingPage(Object.keys(CAPABILITIES).length));
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
