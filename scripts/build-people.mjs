/**
 * Лепит людей (scripts/people.mjs) в public/models/crowd: файл на человека, в
 * нём три копии — для середины сцены (lo), для полусотни пикселей (mini) и для
 * дали, теней и отражений (dot). Подробной нет: ближе восьми метров камера в
 * городах не подходит. Город грузит только своих.
 *
 *   node scripts/build-people.mjs                             # всех
 *   ONLY=man,suit ROUGH=1.5 OUT=папка node scripts/build-people.mjs   # посмотреть
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSolids } from '../src/lib/solids.js';
import { cookAll, lighten, shade, writeSolids } from './pack.mjs';
import { PEOPLE } from './people.mjs';

const only = process.env.ONLY?.split(',') ?? Object.keys(PEOPLE);
const rough = Number(process.env.ROUGH ?? 1);
const dir = process.env.OUT ?? 'public/models/crowd';
const crowd = only.flatMap((who) => PEOPLE[who]().map((s) => ({ ...s, h: s.h * rough, who })));
const started = Date.now();
const parts = await cookAll(import.meta.url, crowd);
// Каждый заслоняет только себя
parts.forEach((p) => { p.occlude = p.who; });
shade(parts, { rays: 24, reach: 0.16 });

const how = { range: 1.3, bytes: ['tint', 'rig'] };
/** Грубая сетка срезает выпуклости: волосы и ткань отодвинуты от кожи, чтобы та не проступала. */
const puff = (p, by) => (/-(hair|scarf|turban|cap|top|low|gown|coat|hood|vest|blouse|pallu|tape|tie)$/.test(p.name) ? { ...p, position: p.position.map((v, i) => v + p.normal[i] * by * (/-(hair|tape|tie|pallu)$/.test(p.name) ? 1.7 : 1)) } : p);
const light = (list, level, keep, error, dye, by) => list.map((p) => ({ ...lighten(puff(p, by), { tint: 4, rig: 4 }, { keep, error, near: 0.01, dye }), level }));
fs.mkdirSync(dir, { recursive: true });
const size = (file) => Math.round(fs.statSync(file).size / 1024); const tris = (list) => list.reduce((n, p) => n + p.index.length / 3, 0);
// Подробная форма нужна только на время сборки: с неё снимают копии
const sketch = path.join(os.tmpdir(), `people-${process.pid}.bin`);
only.forEach((who) => {
    writeSolids(sketch, parts.filter((p) => p.who === who), ['who', 'neck'], how);
    const packed = fs.readFileSync(sketch); const whole = readSolids(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
    const copies = [light(whole, 'lo', 0.24, 0.006, 0.012, 0.0015), light(whole, 'mini', 0.075, 0.02, 0.006, 0.0065), light(whole, 'dot', 0.026, 0.05, 0.004, 0.011)];
    const file = `${dir}/${who}.bin`; writeSolids(file, copies.flat(), ['who', 'neck', 'level'], how);
    console.log(who.padEnd(11), copies.map((list) => Math.round(tris(list))).join(' / '), 'треугольников,', size(file), 'КБ');
});
fs.rmSync(sketch);
console.log(`${only.length} человек — ${Math.round((Date.now() - started) / 1000)} с`);
