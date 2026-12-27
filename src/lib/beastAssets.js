import * as THREE from 'three';
import { coatField } from './beastCoat';
import { modelStore } from './modelStore';
import { readSolids } from './solids';

/**
 * Звери джунглей из public/models/beasts.bin (scripts/build-beasts.mjs):
 * части каждого зверя собраны в одну форму, поверх кожи посажены волоски.
 */

/** Волосков на зверя в HD; в лёгком режиме их нет. */
const HAIRS = { jaguar: 10000, capybara: 1800, resting: 1800 };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Корни волосков: места на коже поровну на единицу площади, где шерсть есть. */
export function roots(data, count, seed = 1) {
    const { position: P, comb: C, index: I } = data; const sum = new Float32Array(I.length / 3); let all = 0;
    for (let f = 0; f < sum.length; f += 1) {
        const [a, b, c] = [0, 1, 2].map((k) => I[f * 3 + k] * 3);
        const n = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
        // Где шерсть длиннее, там её и видно
        all += Math.hypot(...n) * (0.3 + C[I[f * 3] * 4 + 3]) * (C[I[f * 3] * 4 + 3] > 0.03 ? 1 : 0); sum[f] = all;
    }
    let state = seed * 7919; const rnd = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    return Array.from({ length: count }, (_, i) => {
        const goal = ((i + rnd()) / count) * all; let lo = 0; let hi = sum.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < goal) lo = m + 1; else hi = m; }
        const s = Math.sqrt(rnd()); const t = rnd();
        return { face: lo, w: [1 - s, s * (1 - t), s * t], seed: 0.02 + rnd() * 0.98 };
    });
}

/** Склеивает части зверя и сажает волоски: сперва кожа, за ней — волосы. */
export function assemble(parts, hairs = 0) {
    const skin = { position: [], normal: [], tint: [], rig: [], comb: [], sky: [], index: [] }; let from = 0;
    parts.forEach((p) => {
        ['position', 'normal', 'tint', 'rig', 'comb', 'sky'].forEach((k) => { for (let i = 0; i < p[k].length; i += 1) skin[k].push(p[k][i]); });
        for (let i = 0; i < p.index.length; i += 1) skin.index.push(p.index[i] + from);
        from += p.vertices;
    });
    const n = from + hairs * 3; const body = skin.index.length;
    const size = { position: 3, normal: 3, tint: 4, rig: 4, comb: 4 };
    const out = Object.fromEntries(Object.entries(size).map(([k, s]) => { const a = new Float32Array(n * s); a.set(skin[k]); return [k, a]; }));
    // aHair: 0 у корня и 1 на кончике, жребий (ноль — это кожа), край, открытое небо
    const hair = new Float32Array(n * 4); for (let i = 0; i < from; i += 1) hair[i * 4 + 3] = skin.sky[i];
    const index = new Uint32Array(body + hairs * 3); index.set(skin.index);
    if (hairs) roots(skin, hairs).forEach(({ face, w, seed }, h) => {
        const v = [0, 1, 2].map((k) => skin.index[face * 3 + k]);
        for (let k = 0; k < 3; k += 1) {
            const at = from + h * 3 + k;
            Object.entries(size).forEach(([name, s]) => { for (let c = 0; c < s; c += 1) out[name][at * s + c] = v.reduce((sum, i, j) => sum + skin[name][i * s + c] * w[j], 0); });
            hair.set([k === 2 ? 1 : 0, seed, k === 2 ? 0.5 : k, v.reduce((sum, i, j) => sum + skin.sky[i] * w[j], 0)], at * 4);
            index[body + h * 3 + k] = at;
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(out.normal, 3));
    [['aTint', out.tint], ['aRig', out.rig], ['aComb', out.comb], ['aHair', hair]].forEach(([name, list]) => g.setAttribute(name, new THREE.BufferAttribute(Uint8Array.from(list, (v) => Math.round(v * 255)), 4, true)));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? index : Uint16Array.from(index), 1));
    g.computeBoundingSphere(); g.boundingSphere.radius += 0.12;
    // Тень и отражение обходятся без волос (InstancedSet читает spans)
    if (hairs) { g.userData.spans = { full: [0, index.length], lite: [0, body] }; g.setDrawRange(0, index.length); }
    return g;
}

/** Узор шкуры — объёмная картинка вокруг зверя. */
function coatOf(part, step) {
    const box = [0, 1, 2].map((k) => { let lo = 9; let hi = -9; for (let i = k; i < part.position.length; i += 3) { lo = Math.min(lo, part.position[i]); hi = Math.max(hi, part.position[i]); } return [lo - 0.02, hi + 0.02]; });
    const { data, size, lo } = coatField(part.spots, { lo: box.map((b) => b[0]), hi: box.map((b) => b[1]) }, step);
    const texture = new THREE.Data3DTexture(data, ...size);
    Object.assign(texture, { format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, unpackAlignment: 1, needsUpdate: true });
    // Кубик текстуры отвечает за свою середину
    return { texture, lo: lo.map((v) => v - step / 2), span: size.map((v) => v * step) };
}

function dress(buffer, level) {
    const parts = readSolids(buffer); const names = [...new Set(parts.map((p) => p.beast))];
    return Object.fromEntries(names.map((name) => {
        const own = parts.filter((p) => p.beast === name); const main = own.find((p) => p.name === name);
        return [name, { geometry: assemble(own, level === 'full' ? HAIRS[name] ?? 0 : 0), bones: main.bones, coat: main.spots ? coatOf(main, level === 'full' ? 0.0105 : 0.016) : null }];
    }));
}

export const [requestBeasts, useBeasts] = modelStore('beasts', 'Звери не загрузились', dress);
