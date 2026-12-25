/**
 * Лепит мозг и нейроны (scripts/brain.mjs) в public/models/mind.bin.
 *
 *   node scripts/build-mind.mjs                                   # всё
 *   ONLY=cortex OUT=часть.bin node scripts/build-mind.mjs         # посмотреть часть
 */
import { mindSolids } from './brain.mjs';
import { cookAll, shade, writeSolids } from './pack.mjs';

const only = process.env.ONLY?.split(',') ?? [];
const started = Date.now();
const parts = await cookAll(import.meta.url, mindSolids().filter((s) => !only.length || only.includes(s.name)));
console.log(`слеплено за ${Math.round((Date.now() - started) / 1000)} с`);
const big = parts.filter((p) => p.occlude === 'brain'); const small = parts.filter((p) => p.occlude !== 'brain');
if (big.length) shade(big, { rays: 24, reach: 1.1 });
if (small.length) shade(small, { rays: 16, reach: 0.12 });
writeSolids(process.env.OUT ?? 'public/models/mind.bin', parts, ['kind', 'mirror'], { range: 7 });
console.log(parts.map((p) => `${p.name} ${p.index.length / 3}`).join(', '), `— всего ${Math.round((Date.now() - started) / 1000)} с`);
