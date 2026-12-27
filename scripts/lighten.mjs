/**
 * Лёгкие копии готовых моделей: lo — для телефонов и шара «Итога», взятого в
 * руки, mini — для шаров в кольце, где модель величиной с ладонь. Лепить заново не нужно — сетка упрощается с оглядкой на
 * нормали и слои ткани, чтобы срезы и края остались на своих местах.
 *
 *   node scripts/lighten.mjs          # cell-lo, cell-mini, mind-lo, mind-mini
 */
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readSolids } from '../src/lib/solids.js';
import { lighten, writeSolids } from './pack.mjs';

const DIR = 'public/models/';
/** keep — доля треугольников; error — на сколько поверхность вправе сдвинуться. */
const MODELS = [
    { name: 'cell', keys: ['kind'], range: 16.5, bytes: ['paint', 'run'], levels: { lo: { keep: 0.36, error: 0.022 }, mini: { keep: 0.09, error: 0.09 } } },
    { name: 'mind', keys: ['kind', 'mirror'], range: 7, bytes: [], levels: { lo: { keep: 0.45, error: 0.012 }, mini: { keep: 0.13, error: 0.05 } } },
];

await MeshoptSimplifier.ready;
for (const model of MODELS) {
    const file = fs.readFileSync(`${DIR}${model.name}.bin`);
    const parts = readSolids(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    Object.entries(model.levels).forEach(([level, how]) => {
        writeSolids(`${DIR}${model.name}-${level}.bin`, parts.map((p) => lighten(p, Object.fromEntries(model.bytes.map((k) => [k, 1])), how)), model.keys, model);
    });
}
