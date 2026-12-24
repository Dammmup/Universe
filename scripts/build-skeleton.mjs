/**
 * Лепит скелет (scripts/bones.mjs) в public/models/skeleton.bin и пишет опорные
 * точки в src/data/skeletonMarks.js.
 *
 *   node scripts/build-skeleton.mjs
 *
 * Правая половина в файл не попадает — браузер отражает левую.
 */
import fs from 'node:fs';
import { loadSkin } from './surface.mjs';
import { boneList } from './bones.mjs';
import { cookAll, shade, writeSolids } from './pack.mjs';

const { bones, spine, marks } = boneList(loadSkin());
const parts = await cookAll(import.meta.url, bones);
shade(parts);
writeSolids('public/models/skeleton.bin', parts, ['kind', 'mirror', 'shin', 'hollow', 'tooth']);
const r3 = (v) => v.map((c) => Math.round(c * 1000) / 1000);
fs.writeFileSync('src/data/skeletonMarks.js', `/**
 * Опорные точки скелета (левая сторона). Пишет scripts/build-skeleton.mjs —
 * руками не править.
 */
export const SPINE = ${JSON.stringify(spine.map((v) => r3([v.y, v.z])))};
export const MARKS = ${JSON.stringify(Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, typeof v === 'number' ? v : (Array.isArray(v[0]) ? v.map(r3) : r3(v))])), null, 4)};
`);
