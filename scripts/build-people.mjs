/**
 * Лепит людей (scripts/people.mjs) в public/models/people: на человека два
 * файла. кто.bin — подробный, кто-lite.bin — две лёгкие копии сразу: средняя
 * даль и человек ростом в полсотни пикселей. Город грузит только своих.
 *
 *   node scripts/build-people.mjs                             # всех
 *   ONLY=man,suit ROUGH=1.5 OUT=папка node scripts/build-people.mjs   # посмотреть
 */
import fs from 'node:fs';
import { readSolids } from '../src/lib/solids.js';
import { cookAll, lighten, shade, writeSolids } from './pack.mjs';
import { PEOPLE } from './people.mjs';

const only = process.env.ONLY?.split(',') ?? Object.keys(PEOPLE);
const rough = Number(process.env.ROUGH ?? 1);
const dir = process.env.OUT ?? 'public/models/people';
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
only.forEach((who) => {
    const file = `${dir}/${who}.bin`; writeSolids(file, parts.filter((p) => p.who === who), ['who', 'neck'], how);
    const packed = fs.readFileSync(file); const whole = readSolids(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
    const [lo, mini] = [light(whole, 'lo', 0.24, 0.006, 0.012, 0.0015), light(whole, 'mini', 0.075, 0.02, 0.006, 0.0065)];
    writeSolids(`${dir}/${who}-lite.bin`, [...lo, ...mini], ['who', 'neck', 'level'], how);
    console.log(who.padEnd(11), [tris(whole), tris(lo), tris(mini)].map(Math.round).join(' / '), 'треугольников,', size(file), '+', size(`${dir}/${who}-lite.bin`), 'КБ');
});
console.log(`${only.length} человек — ${Math.round((Date.now() - started) / 1000)} с`);
