/**
 * Лепит людей (scripts/people.mjs) в public/models/people.bin и две лёгкие
 * копии: people-lo.bin и people-mini.bin.
 *
 *   node scripts/build-people.mjs                             # всех
 *   ONLY=man ROUGH=1.5 OUT=часть.bin node scripts/build-people.mjs   # посмотреть одного
 */
import fs from 'node:fs';
import { readSolids } from '../src/lib/solids.js';
import { cookAll, lighten, shade, writeSolids } from './pack.mjs';
import { PEOPLE } from './people.mjs';

const only = process.env.ONLY?.split(',') ?? Object.keys(PEOPLE);
const rough = Number(process.env.ROUGH ?? 1);
const crowd = only.flatMap((who) => PEOPLE[who]().map((s) => ({ ...s, h: s.h * rough, who })));
const started = Date.now();
const parts = await cookAll(import.meta.url, crowd);
// Каждый заслоняет только себя
parts.forEach((p) => { p.occlude = p.who; });
shade(parts, { rays: 24, reach: 0.16 });
const file = process.env.OUT ?? 'public/models/people.bin'; const how = [['who', 'neck'], { range: 1.1, bytes: ['tint', 'rig'] }];
writeSolids(file, parts, ...how);
const packed = fs.readFileSync(file); const whole = readSolids(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
// lo — средняя даль и лёгкий режим, mini — человек ростом в полсотни пикселей
/** Грубая сетка срезает выпуклости: волосы и ткань отодвинуты от кожи, чтобы та не проступала. */
const puff = (p, by) => (/-(hair|scarf|top|low|gown)$/.test(p.name) ? { ...p, position: p.position.map((v, i) => v + p.normal[i] * by * (p.name.endsWith('hair') ? 1.7 : 1)) } : p);
const light = (name, keep, error, dye, by) => writeSolids(file.replace(/\.bin$/, `-${name}.bin`), whole.map((p) => lighten(puff(p, by), { tint: 4, rig: 4 }, { keep, error, near: 0.01, dye })), ...how);
light('lo', 0.24, 0.006, 0.012, 0.0015);
light('mini', 0.075, 0.02, 0.006, 0.0065);
const count = (who) => parts.filter((p) => p.who === who).reduce((n, p) => n + p.index.length / 3, 0);
console.log(only.map((who) => `${who} ${count(who)}`).join(', '), `— ${Math.round((Date.now() - started) / 1000)} с`);
