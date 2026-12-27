/**
 * Лепит зверей джунглей (scripts/beasts.mjs) в public/models/beasts.bin и
 * лёгкую копию beasts-lo.bin.
 *
 *   node scripts/build-beasts.mjs                                   # всех
 *   ONLY=jaguar OUT=часть.bin node scripts/build-beasts.mjs         # посмотреть одного
 */
import fs from 'node:fs';
import { BEASTS } from './beasts.mjs';
import { readSolids } from '../src/lib/solids.js';
import { cookAll, lighten, shade, writeSolids } from './pack.mjs';

const only = process.env.ONLY?.split(',') ?? Object.keys(BEASTS);
// ROUGH=1.6 — крупнее сетка: посмотреть форму за несколько секунд
const rough = Number(process.env.ROUGH ?? 1);
const herd = Object.entries(BEASTS).filter(([name]) => only.includes(name)).map(([name, make]) => ({ name, ...make() }));
const solids = herd.flatMap((b) => b.solids.map((s) => ({ ...s, h: s.h * rough, beast: b.name })));
const started = Date.now();
const cooked = await cookAll(import.meta.url, solids);
const parts = [...cooked, ...herd.flatMap((b) => b.ready.map((p) => ({ ...p, beast: b.name })))];
herd.forEach((b) => { const mesh = parts.find((p) => p.name === b.name); mesh.bones = b.rig; if (b.coat) { mesh.spots = b.coat(mesh); console.log(`  ${b.name}: пятен ${mesh.spots.length / 12}`); } });
// Каждый зверь заслоняет только себя: стоят они порознь
parts.forEach((p) => { p.occlude = p.beast; });
shade(parts, { rays: 26, reach: 0.35 });
const file = process.env.OUT ?? 'public/models/beasts.bin'; const how = [['beast', 'spots', 'bones'], { range: 2, bytes: ['tint', 'rig', 'comb'] }];
writeSolids(file, parts, ...how);
// Лёгкая копия: телефону хватает трети треугольников; глаза и перья уже просты
const packed = fs.readFileSync(file); const whole = readSolids(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
writeSolids(file.replace(/\.bin$/, '-lo.bin'), whole.map((p) => (/eye|plumes|flying|morpho/.test(p.name)
    ? { ...p, ...Object.fromEntries(['sky', 'tint', 'rig', 'comb'].map((k) => [k, Uint8Array.from(p[k], (v) => Math.round(v * 255))])) }
    : lighten(p, { tint: 4, rig: 4, comb: 4 }, { keep: 0.34, error: 0.006, near: 0.02, dye: 0.03 }))), ...how);
console.log(parts.map((p) => `${p.name} ${p.index.length / 3}`).join(', '), `— ${Math.round((Date.now() - started) / 1000)} с`);
