/**
 * Лепит клетку (scripts/cell.mjs) в public/models/cell.bin.
 *
 *   node scripts/build-cell.mjs                                  # всё
 *   ONLY=er,golgi OUT=часть.bin node scripts/build-cell.mjs      # посмотреть часть
 */
import { cellSolids, cellThreads } from './cell.mjs';
import { cookAll, shade, writeSolids } from './pack.mjs';

// Через окружение, а не аргументы: его видят и рабочие потоки
const only = process.env.ONLY?.split(',') ?? [];
const solids = cellSolids().filter((s) => !only.length || only.includes(s.name));
const started = Date.now();
const cooked = await cookAll(import.meta.url, solids);
cooked.forEach((p) => {
    const count = p.position.length / 3;
    ['paint', 'run'].forEach((k) => {
        const f = p[k]; if (!f) return;
        p[k] = new Uint8Array(count);
        for (let i = 0; i < count; i += 1) p[k][i] = Math.round(Math.min(1, Math.max(0, f(p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]))) * 255);
    });
});
const parts = [...cooked, ...cellThreads().filter((s) => !only.length || only.includes(s.name))];
// Заготовки лежат в нуле и клетку не заслоняют
parts.forEach((p) => { if (p.kind === 'tool' || p.kind === 'distant') p.occlude = p.name; });
console.log(`слеплено за ${Math.round((Date.now() - started) / 1000)} с`);
shade(parts, { rays: 20, reach: 0.9 });
writeSolids(process.env.OUT ?? 'public/models/cell.bin', parts, ['kind'], { range: 16.5, bytes: ['paint', 'run'] });
console.log(parts.map((p) => `${p.name} ${p.index.length / 3}`).join(', '), `— всего ${Math.round((Date.now() - started) / 1000)} с`);
