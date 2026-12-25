/**
 * Лёгкие копии готовых моделей: для телефонов и для миров «Итога», где модель
 * величиной с ладонь. Лепить заново не нужно — сетка упрощается с оглядкой на
 * нормали и слои ткани, чтобы срезы и края остались на своих местах.
 *
 *   node scripts/lighten.mjs          # cell-lo.bin и mind-lo.bin
 */
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readSolids } from '../src/lib/solids.js';
import { writeSolids } from './pack.mjs';

const DIR = 'public/models/';
/** keep — доля треугольников; error — на сколько поверхность вправе сдвинуться. */
const MODELS = [
    { name: 'cell', keep: 0.36, error: 0.022, keys: ['kind'], range: 16.5, bytes: ['paint', 'run'] },
    { name: 'mind', keep: 0.45, error: 0.012, keys: ['kind', 'mirror'], range: 7, bytes: [] },
];

function pick(list, size, remap, count) {
    const out = new list.constructor(count * size);
    remap.forEach((to, from) => { if (to < count) for (let c = 0; c < size; c += 1) out[to * size + c] = list[from * size + c]; });
    return out;
}

function lighten(part, { keep, error, bytes }) {
    const count = part.position.length / 3;
    const layers = bytes.filter((k) => part[k]);
    const stride = 3 + layers.length;
    const look = new Float32Array(count * stride);
    for (let i = 0; i < count; i += 1) {
        for (let c = 0; c < 3; c += 1) look[i * stride + c] = part.normal[i * 3 + c];
        layers.forEach((k, j) => { look[i * stride + 3 + j] = part[k][i]; });
    }
    const goal = Math.floor((part.index.length * keep) / 3) * 3;
    const [lod] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(part.index), part.position, 3, look, stride, [0.03, 0.03, 0.03, ...layers.map(() => 0.12)], null, goal, error, ['ErrorAbsolute']);
    const [remap, left] = MeshoptSimplifier.compactMesh(lod);
    const byte = (list) => Uint8Array.from(pick(list, 1, remap, left), (v) => Math.round(v * 255));
    return {
        ...part, index: lod, position: pick(part.position, 3, remap, left), normal: pick(part.normal, 3, remap, left), sky: byte(part.sky),
        ...Object.fromEntries(layers.map((k) => [k, byte(part[k])])),
    };
}

await MeshoptSimplifier.ready;
for (const model of MODELS) {
    const file = fs.readFileSync(`${DIR}${model.name}.bin`);
    const parts = readSolids(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)).map((p) => lighten(p, model));
    writeSolids(`${DIR}${model.name}-lo.bin`, parts, model.keys, model);
}
