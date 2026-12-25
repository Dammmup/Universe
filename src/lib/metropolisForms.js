import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { packer } from './cityForms';
import { fbm, noise2 } from './noise';
import { dice } from './paths';

/**
 * Ночной город под стеклом: семь районов — семь городов слоя «Общество» —
 * сходятся к одной площади. Счёт — в долях радиуса шара, улицы лежат на нуле.
 */
export const GROUND = -0.32;
export const EDGE = 0.94;
export const BOWL = 0.965;
export const TOWNS = ['tokyo', 'newyork', 'shenzhen', 'dubai', 'cairo', 'mumbai', 'amsterdam'];
export const RINGS = [0.36, 0.67];
const TURN = Math.PI * 2; const STEP = TURN / 7; const LEAN = Math.tan(STEP / 2);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;

/** Из осей района (u — от площади к краю, v — поперёк) в оси города. */
export const townAt = (k, u, v) => { const a = k * STEP; return [Math.cos(a) * u - Math.sin(a) * v, Math.sin(a) * u + Math.cos(a) * v]; };
/** Район точки и её место в его осях. */
function whereIs(x, z) {
    const k = ((Math.round(Math.atan2(z, x) / STEP) % 7) + 7) % 7; const a = k * STEP;
    return [k, Math.cos(a) * x + Math.sin(a) * z, -Math.sin(a) * x + Math.cos(a) * z];
}
const nile = (u) => 0.10 * Math.sin(u * 5.2 + 0.4) - 0.02;
/** Вода: гавань, залив, Нил и каналы. Больше нуля — мокро. */
function wetAt(k, u, v) {
    const r = Math.hypot(u, v); const wave = noise2(u * 9 + k * 5, v * 9, 8) * 0.018;
    if (k === 1) return r - 0.795 + wave;
    if (k === 3) return Math.min(r - 0.80 + wave, Math.hypot((u - 0.885) * 1.1, v + 0.06) - 0.045);
    if (k === 4) return r > 0.20 ? 0.026 + u * 0.012 - Math.abs(v - nile(u) + wave * 0.4) : -1;
    if (k === 6) return Math.max(...[0.46, 0.56, 0.77, 0.865].map((c) => 0.0125 - Math.abs(r - c)), r > 0.42 ? 0.0105 - Math.abs(v) : -1);
    return -1;
}
/** Чем застроен район: сторона квартала, ширина улицы, высоты, сколько домов в квартале. */
const STYLE = [
    { cell: 0.066, street: 0.013, low: 0.030, high: 0.135, split: [2, 3], power: 1.6 },
    { cell: 0.074, street: 0.015, low: 0.075, high: 0.330, split: [1, 2], power: 1.5 },
    { cell: 0.078, street: 0.017, low: 0.050, high: 0.290, split: [1, 2], power: 1.8 },
    { cell: 0.064, street: 0.018, low: 0.026, high: 0.250, split: [1, 2], power: 2.0 },
    { cell: 0.050, street: 0.009, low: 0.012, high: 0.036, split: [2, 3], power: 1.4 },
    { cell: 0.050, street: 0.007, low: 0.011, high: 0.040, split: [3, 4], power: 1.8 },
    { cell: 0.050, street: 0.012, low: 0.026, high: 0.042, split: [1, 4], power: 1.0 },
];
/** Места достопримечательностей: [район, u, v, радиус пустого места]. */
const PLACES = {
    pagoda: [0, 0.79, 0.13, 0.062], gate: [0, 0.80, -0.02, 0.035], lattice: [0, 0.52, -0.09, 0.052], crown: [1, 0.51, 0.02, 0.055], twins: [2, 0.52, 0.0, 0.055], works: [2, 0.80, 0.02, 0.105],
    needle: [3, 0.52, 0.02, 0.070], pyramids: [4, 0.80, -0.16, 0.135], mosque: [4, 0.50, 0.105, 0.052], arch: [5, 0.85, 0.02, 0.055], palace: [5, 0.55, -0.02, 0.055], mill: [6, 0.905, 0.20, 0.038], church: [6, 0.62, 0.10, 0.030],
};
const PARKS = [[1, 0.60, -0.17, 0.075], [2, 0.30, 0.06, 0.03], [0, 0.79, 0.13, 0.062], [6, 0.70, -0.15, 0.045], [3, 0.52, 0.02, 0.060]];
const near = (list, k, u, v, more = 0) => list.some(([p, a, b, r]) => p === k && Math.hypot(u - a, v - b) < r + more);

/** План города в текстуре: вода, свет улиц, зелень, песок. */
export function planTexture(size = 640) {
    const data = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j += 1) for (let i = 0; i < size; i += 1) {
        const x = ((i + 0.5) / size) * 2 - 1; const z = ((j + 0.5) / size) * 2 - 1; const r = Math.hypot(x, z); if (r > 0.99) continue;
        const [k, u, v] = whereIs(x, z); const s = STYLE[k]; const wet = wetAt(k, u, v); const o = (j * size + i) * 4;
        const avenue = clamp((0.011 - (u * LEAN - Math.abs(v)) * Math.cos(STEP / 2)) / 0.004); const loop = Math.max(...RINGS.map((c) => clamp((0.0125 - Math.abs(r - c)) / 0.004)));
        const gap = Math.min(Math.abs(((u / s.cell) % 1) - 0.5), Math.abs((((v + 5) / s.cell) % 1) - 0.5)); const lane = clamp((gap - 0.5 + (s.street / s.cell) * 0.62) / 0.05);
        const open = near(Object.values(PLACES), k, u, v); const green = near(PARKS, k, u, v) ? 1 : 0;
        data[o] = 255 * clamp(wet / 0.004 + 0.5); data[o + 1] = 255 * Math.max(avenue, loop, open || r > EDGE - 0.02 ? 0 : lane * (k === 6 ? 0.3 : 0.55), r < 0.075 ? 0.8 : 0);
        data[o + 2] = 255 * green; data[o + 3] = 255 * (k === 4 || k === 3 ? clamp(0.5 + 0.5 * fbm(x * 6, z * 6, 2, 4)) : 0);
    }
    const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 8; map.needsUpdate = true;
    return map;
}

/** Дома и деревья: матрицы и жребии экземпляров. */
export function plotHouses(low = false) {
    const rnd = dice(77); const beds = { box: [[], []], gable: [[], []], tree: [[], []] };
    const M = new THREE.Matrix4(); const Q = new THREE.Quaternion(); const P = new THREE.Vector3(); const S = new THREE.Vector3(); const Y = new THREE.Vector3(0, 1, 0);
    const put = (form, k, u, v, w, h, d, y = 0, turn = 0) => {
        const [x, z] = townAt(k, u, v); M.compose(P.set(x, y, z), Q.setFromAxisAngle(Y, -k * STEP + turn), S.set(w, h, d));
        beds[form][0].push(...M.elements); beds[form][1].push(k, rnd(), rnd(), y > 0 ? 1 : 0);
    };
    const free = (k, u, v, half) => {
        const r = Math.hypot(u, v);
        return Math.abs(v) + half < u * LEAN - 0.012 && r + half < EDGE - 0.012 && r - half > 0.085 && RINGS.every((c) => Math.abs(r - c) > half + 0.012)
            && !near(Object.values(PLACES), k, u, v, half * 0.8) && !near(PARKS, k, u, v, half * 0.7) && [[0, 0], [half, half], [half, -half], [-half, half], [-half, -half]].every(([a, b]) => wetAt(k, u + a, v + b) < -0.002);
    };
    STYLE.forEach((s, k) => {
        if (k === 6) {
            // Набережные: узкие дома плечом к плечу вдоль каналов
            [0.42, 0.50, 0.525, 0.60, 0.735, 0.81, 0.835, 0.90].forEach((r) => {
                const w = low ? 0.022 : 0.0145; const n = Math.floor((STEP * r) / w);
                for (let i = 0; i < n; i += 1) { const a = (i / n - 0.5) * STEP; const [u, v] = [Math.cos(a) * r, Math.sin(a) * r]; if (!free(k, u, v, 0.009) || rnd() > 0.96) continue; put('gable', k, u, v, 0.020, mix(s.low, s.high, rnd()), w * 0.94, 0, -a); }
            });
        }
        for (let u = s.cell * 1.5; u < EDGE; u += s.cell) for (let j = -9; j <= 9; j += 1) {
            const v = j * s.cell; if (k === 6 && Math.hypot(u, v) > 0.40) continue;
            const [a, b] = s.split; const n = a + Math.floor(rnd() * (b - a + 1)); const m = a + Math.floor(rnd() * (b - a + 1)); const inner = s.cell - s.street;
            for (let p = 0; p < n; p += 1) for (let q = 0; q < m; q += 1) {
                const w = inner / n; const d = inner / m; const [cu, cv] = [u - inner / 2 + w * (p + 0.5), v - inner / 2 + d * (q + 0.5)];
                if (!free(k, cu, cv, Math.max(w, d) / 2) || rnd() > (low ? 0.75 : 0.95)) continue;
                const r = Math.hypot(cu, cv); const core = Math.exp(-(((r - 0.44) / 0.20) ** 2)); const h = mix(s.low, s.high, rnd() ** s.power * (0.25 + 0.75 * core));
                const fill = 0.82 + rnd() * 0.14; put('box', k, cu, cv, w * fill, h, d * fill);
                // Высокие уступают кверху: второй и третий объём
                if (h > 0.11 && rnd() > 0.3) { put('box', k, cu, cv, w * fill * 0.68, h * 0.26, d * fill * 0.68, h); if (rnd() > 0.5) put('box', k, cu, cv, w * fill * 0.16, h * 0.20, d * fill * 0.16, h * 1.26); }
            }
        }
    });
    PARKS.forEach(([k, a, b, r]) => { for (let i = 0; i < (low ? 14 : 60); i += 1) { const t = rnd() * TURN; const d = r * 0.94 * Math.sqrt(rnd()); const [u, v] = [a + Math.cos(t) * d, b + Math.sin(t) * d]; if (near(Object.values(PLACES), k, u, v, -0.022)) continue; const s = 0.011 + rnd() * 0.010; put('tree', k, u, v, s, s * 1.3, s); } });
    for (let i = 0; i < 46; i += 1) { const u = 0.24 + rnd() * 0.66; const v = nile(u) + (rnd() > 0.5 ? 1 : -1) * (0.036 + u * 0.012); if (Math.abs(v) < u * LEAN - 0.015) put('tree', 4, u, v, 0.010, 0.017, 0.010); }
    return Object.entries(beds).map(([form, [matrices, lots]]) => { const geometry = form === 'tree' ? new THREE.IcosahedronGeometry(0.62, 1).translate(0, 0.55, 0) : form === 'gable' ? gable() : new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); geometry.setAttribute('aLot', new THREE.InstancedBufferAttribute(new Float32Array(lots), 4)); return { form, geometry, matrices: new Float32Array(matrices), count: lots.length / 4 }; });
}
/** Дом с щипцом на улицу: стены до 0,72 высоты, дальше скаты. */
function gable() {
    const c = packer(); const [a, e] = [0.5, 0.72];
    c.box(0, 0, 0, 1, e, 1, '#fff');
    [1, -1].forEach((s) => { const q = [[a * s, e, a * s], [a * s, e, -a * s], [a * s, 1, 0], [a * s, 1, 0]]; c.quad(...q, '#fff'); });
    c.quad([-a, e, a], [a, e, a], [a, 1, 0], [-a, 1, 0], '#fff'); c.quad([a, e, -a], [-a, e, -a], [-a, 1, 0], [a, 1, 0], '#fff');
    const g = c.done(); g.deleteAttribute('color'); g.deleteAttribute('aGlow'); return g;
}

const square = (c, x, z, y0, a, y1, b, col, g = 0) => {
    const at = (y, s, i) => [x + [s, s, -s, -s][i], y, z + [s, -s, -s, s][i]];
    for (let i = 0; i < 4; i += 1) { const n = (i + 1) % 4; c.quad(at(y0, a, i), at(y0, a, n), at(y1, b, n), at(y1, b, i), col, g); }
};
const LAMP = '#ffc27a';
/** Силуэты, по которым узнают город. x — от площади, y — вверх. */
const BUILD = {
    pagoda(c) {
        c.box(0, 0, 0, 0.074, 0.006, 0.074, '#6d6a66');
        for (let i = 0; i < 5; i += 1) { const y = 0.006 + i * 0.028; const s = 0.024 - i * 0.0026; c.box(0, y, 0, s * 1.5, 0.017, s * 1.5, '#d2683a', 0.55); square(c, 0, 0, y + 0.014, s * 1.75, y + 0.019, s * 1.25, '#28343c'); square(c, 0, 0, y + 0.019, s * 1.25, y + 0.029, s * 0.62, '#33424b'); }
        c.beam([0, 0.146, 0], [0, 0.196, 0], 0.0014, '#e8b85a', 0.8);
    },
    gate(c) { [-1, 1].forEach((s) => c.beam([0, 0, s * 0.017], [0, 0.042, s * 0.015], 0.0024, '#e2412a', 0.7)); c.box(0, 0.042, 0, 0.007, 0.005, 0.056, '#e2412a', 0.7); c.box(0, 0.031, 0, 0.004, 0.0035, 0.040, '#e2412a', 0.7); },
    lattice(c) {
        const leg = (y) => 0.032 * (1 - y / 0.30) ** 1.9 + 0.0028; const n = 9;
        for (let i = 0; i < n; i += 1) { const [y0, y1] = [(i / n) * 0.30, ((i + 1) / n) * 0.30]; const [a, b] = [leg(y0), leg(y1)]; const col = i % 2 ? '#f2ece4' : '#ff5a2a'; [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(([p, q], j, all) => { const [p2, q2] = all[(j + 1) % 4]; c.beam([p * a, y0, q * a], [p * b, y1, q * b], 0.0017, col, 0.85); c.beam([p * a, y0, q * a], [p2 * b, y1, q2 * b], 0.0009, col, 0.6); c.beam([p * b, y1, q * b], [p2 * b, y1, q2 * b], 0.0009, col, 0.6); }); }
        c.box(0, 0.128, 0, 0.026, 0.010, 0.026, '#fff0d8', 1.1); c.box(0, 0.216, 0, 0.012, 0.006, 0.012, '#fff0d8', 1.1); c.beam([0, 0.30, 0], [0, 0.352, 0], 0.0011, '#ff5a2a', 1);
    },
    crown(c) {
        [[0.074, 0, 0.07], [0.056, 0.07, 0.16], [0.042, 0.23, 0.13], [0.028, 0.36, 0.035], [0.018, 0.395, 0.03]].forEach(([w, y, h], i) => { c.box(0, y, 0, w, h, w * 0.82, '#8d8574', i > 2 ? 0.75 : 0); for (let s = -2; s <= 2; s += 1) [-1, 1].forEach((f) => c.box((s * w) / 5.4, y, (f * w * 0.82) / 2, w * 0.05, h, 0.0016, '#d8cba8', i > 2 ? 1 : 0.16)); });
        square(c, 0, 0, 0.425, 0.0075, 0.462, 0.0012, '#cfe0ff', 0.9); c.beam([0, 0.46, 0], [0, 0.535, 0], 0.0011, '#e8f0ff', 1);
    },
    twins(c) {
        [-1, 1].forEach((s) => { const h = 0.40 - s * 0.03; c.turn(0, 0, s * 0.026, [[0.021, 0], [0.0225, h * 0.35], [0.0195, h * 0.75], [0.012, h * 0.95], [0.002, h]], 20, (j) => ['#31526a', j > 2 ? 0.9 : 0.10]); for (let y = 0.02; y < h * 0.9; y += 0.0125) c.turn(0, y, s * 0.026, [[0.0232, 0], [0.0232, 0.0022]], 20, () => ['#57d4ff', 0.75]); });
        c.box(0, 0.205, 0, 0.012, 0.010, 0.040, '#bff0ff', 0.9);
    },
    works(c) {
        [[-0.05, -0.045], [-0.05, 0.03], [0.035, 0.045]].forEach(([x, z]) => { c.box(x, 0, z, 0.070, 0.024, 0.046, '#4c5258'); for (let i = 0; i < 4; i += 1) { const a = x - 0.035 + i * 0.0175; c.quad([a, 0.024, z + 0.023], [a + 0.0175, 0.024, z + 0.023], [a + 0.0175, 0.024, z - 0.023], [a, 0.024, z - 0.023], '#3b4046'); c.quad([a, 0.024, z + 0.023], [a, 0.024, z - 0.023], [a, 0.035, z - 0.023], [a, 0.035, z + 0.023], '#ffd9a0', 0.7); c.quad([a, 0.035, z + 0.023], [a, 0.035, z - 0.023], [a + 0.0175, 0.024, z - 0.023], [a + 0.0175, 0.024, z + 0.023], '#565d64'); } });
        CHIMNEYS.forEach(([x, z]) => c.turn(x, 0, z, [[0.0085, 0], [0.006, 0.09], [0.0052, 0.125], [0.0062, 0.130]], 12, (j) => [j === 1 ? '#c94a3a' : '#b7b2aa', j === 2 ? 0.8 : 0.1])); [[0.06, 0.0], [0.082, 0.018]].forEach(([x, z]) => c.turn(x, 0, z, [[0.013, 0], [0.013, 0.022], [0.009, 0.028], [0, 0.030]], 16, () => ['#8a9298', 0.05]));
    },
    needle(c) {
        const h = 0.66; const wing = (t) => 0.036 * (1 - t) ** 0.85 + 0.0035;
        for (let k = 0; k < 3; k += 1) for (let i = 0; i < 11; i += 1) { const t = (i * 3 + k) / 34; const top = h * 0.90 * ((i * 3 + k + 3) / 36); const a = (k / 3) * TURN; const w = wing(t); c.turn(Math.cos(a) * w * 0.62, h * 0.90 * Math.max(0, (i * 3 + k) / 36), Math.sin(a) * w * 0.62, [[w * 0.42, 0], [w * 0.42, top - h * 0.90 * ((i * 3 + k) / 36)], [0, top - h * 0.90 * ((i * 3 + k) / 36)]], 10, (j) => [j ? '#ffe2b0' : '#8fa6b8', j ? 0.9 : 0.13]); c.turn(Math.cos(a) * w * 0.62, top - 0.002, Math.sin(a) * w * 0.62, [[w * 0.45, 0], [w * 0.45, 0.0016]], 10, () => ['#ffe9c4', 1.1]); }
        c.turn(0, 0, 0, [[0.017, 0], [0.012, h * 0.45], [0.0055, h * 0.88], [0.0016, h * 0.93], [0.0006, h]], 12, (j) => ['#a9bccb', j > 1 ? 1 : 0.22]);
    },
    pyramids(c) { [[0.035, -0.045, 0.058, 0.090], [-0.05, 0.022, 0.046, 0.071], [-0.085, 0.078, 0.028, 0.043]].forEach(([x, z, s, h]) => { const n = 14; for (let i = 0; i < n; i += 1) { const [a, b] = [s * (1 - i / n), s * (1 - (i + 1) / n)]; const [y0, y1] = [(i / n) * h, ((i + 1) / n) * h]; square(c, x, z, y0, a, y1, a - (a - b) * 0.35, '#d9a860', 0.10); square(c, x, z, y1, a - (a - b) * 0.35, y1, b, '#c08f4e', 0.10); } }); },
    mosque(c) { c.box(0, 0, 0, 0.056, 0.024, 0.050, '#cdb288', 0.10); c.turn(0, 0.024, 0, [[0.017, 0], [0.018, 0.008], [0.0155, 0.018], [0.009, 0.026], [0.001, 0.031]], 20, () => ['#e8d5a6', 0.28]); [[-1, -1], [1, 1]].forEach(([x, z]) => c.turn(x * 0.027, 0, z * 0.024, [[0.0042, 0], [0.0036, 0.060], [0.0058, 0.062], [0.0058, 0.065], [0.0028, 0.067], [0.0028, 0.082], [0.0036, 0.085], [0.0004, 0.096]], 10, (j) => ['#e2cda0', j > 0 && j < 4 ? 1 : 0.25])); },
    arch(c) { [-1, 1].forEach((s) => { c.box(0, 0, s * 0.020, 0.024, 0.044, 0.018, '#d8a860', 0.28); c.turn(0, 0.052, s * 0.026, [[0.0042, 0], [0.0036, 0.016], [0.0050, 0.018], [0.0004, 0.026]], 10, () => ['#f0c988', 0.6]); }); c.box(0, 0.036, 0, 0.024, 0.008, 0.024, '#d8a860', 0.28); c.box(0, 0.044, 0, 0.027, 0.009, 0.062, '#e2b670', 0.36); c.box(0, 0.002, 0, 0.004, 0.034, 0.021, LAMP, 0.8); },
    palace(c) { c.box(0, 0, 0, 0.052, 0.030, 0.082, '#c79a6a', 0.22); for (let i = -3; i <= 3; i += 1) [-1, 1].forEach((f) => c.box(f * 0.0262, 0.005, i * 0.0112, 0.0012, 0.017, 0.0056, '#ffd08a', 0.9)); c.turn(0, 0.030, 0, [[0.013, 0], [0.013, 0.010], [0.0145, 0.018], [0.010, 0.028], [0.001, 0.036]], 20, () => ['#e7c79a', 0.45]); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => c.turn(x * 0.022, 0.030, z * 0.036, [[0.005, 0], [0.005, 0.008], [0.0058, 0.012], [0.0004, 0.019]], 10, () => ['#e7c79a', 0.45])); },
    mill(c) { c.turn(0, 0, 0, [[0.0125, 0], [0.0085, 0.036], [0.0095, 0.038], [0.0065, 0.046], [0.0004, 0.049]], 12, (j) => [j ? '#3a2f28' : '#8d6a4c', 0.12]); c.box(0.0085, 0.012, 0, 0.003, 0.007, 0.005, LAMP, 1); },
    church(c) { c.box(0, 0, 0, 0.034, 0.028, 0.018, '#9a5a42', 0.05); c.quad([-0.017, 0.028, 0.009], [0.017, 0.028, 0.009], [0.017, 0.040, 0], [-0.017, 0.040, 0], '#3a3f48'); c.quad([0.017, 0.028, -0.009], [-0.017, 0.028, -0.009], [-0.017, 0.040, 0], [0.017, 0.040, 0], '#3a3f48'); c.box(-0.021, 0, 0, 0.012, 0.060, 0.012, '#a9694c', 0.16); c.box(-0.021, 0.060, 0, 0.0095, 0.012, 0.0095, '#e6dcc8', 0.7); square(c, -0.021, 0, 0.072, 0.0055, 0.100, 0.0005, '#4f6a66'); },
    bridge(c) {
        const [u, half, deck, top] = [0.868, 0.36, 0.030, 0.105]; const at = [-0.17, 0.17]; const sag = (v) => (Math.abs(v) < 0.17 ? deck + 0.006 + (top - deck - 0.006) * (v / 0.17) ** 2 : top - (top - deck) * ((Math.abs(v) - 0.17) / (half - 0.17)) ** 0.8);
        c.box(u, deck - 0.003, 0, 0.018, 0.003, half * 2, '#5a6068', 0.05); at.forEach((v) => { [-1, 1].forEach((s) => c.box(u + s * 0.0095, 0, v, 0.0045, top + 0.004, 0.009, '#a89c86', 0.24)); [0.052, 0.075, top - 0.004].forEach((y) => c.box(u, y, v, 0.019, 0.006, 0.007, '#a89c86', 0.24)); });
        [-1, 1].forEach((s) => { for (let i = 0; i < 60; i += 1) { const [a, b] = [-half + (i / 60) * half * 2, -half + ((i + 1) / 60) * half * 2]; c.beam([u + s * 0.0095, sag(a), a], [u + s * 0.0095, sag(b), b], 0.0007, '#dfe8ff', 0.5); if (i % 2) c.beam([u + s * 0.0095, deck, a], [u + s * 0.0095, sag(a), a], 0.0003, '#aab4c4', 0.2); if (i % 3 === 0) c.box(u + s * 0.0095, sag(a), a, 0.0022, 0.0022, 0.0022, '#fff2d0', 2); } });
    },
};
export const CHIMNEYS = [[0.005, -0.055], [0.025, -0.055], [0.045, -0.055]];
export const MILL = PLACES.mill;
/** Все силуэты одной сеткой; aTown — чей это район. */
export function landmarkGeometry() {
    const parts = Object.entries(BUILD).map(([name, build]) => {
        const c = packer(); build(c); const g = c.done(); const [k, u, v] = PLACES[name] ?? [1, 0, 0]; const [x, z] = townAt(k, u, v);
        g.rotateY(-k * STEP); g.translate(x, 0, z); g.setAttribute('aTown', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(k), 1)); return g;
    });
    const all = mergeGeometries(parts); parts.forEach((g) => g.dispose()); return all;
}
export function sailsGeometry() { const c = packer(); for (let i = 0; i < 4; i += 1) { const a = (i / 4) * TURN; const [s, n] = [Math.sin(a), Math.cos(a)]; c.beam([0, 0, 0], [0, n * 0.034, s * 0.034], 0.0008, '#d8c8a8', 0.3); const p = (l, w) => [0, n * l - s * w, s * l + n * w]; c.quad(p(0.008, 0), p(0.034, 0), p(0.034, 0.007), p(0.008, 0.007), '#e8dcc0', 0.35); } const g = c.done(); g.setAttribute('aTown', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(6), 1)); return g; }

/** Круг города и чаша под ним: разрез с тоннелями. */
export function discGeometry(low = false) {
    const disc = new THREE.CircleGeometry(EDGE, low ? 96 : 192).rotateX(-Math.PI / 2); const line = []; const from = Math.asin(GROUND / BOWL); const n = low ? 24 : 40;
    for (let i = 0; i <= n; i += 1) { const a = mix(-Math.PI / 2, from, i / n); const r = Math.cos(a) * BOWL; line.push(new THREE.Vector2(Math.max(1e-4, Math.min(r, EDGE)), Math.sin(a) * BOWL - GROUND)); }
    line.push(new THREE.Vector2(EDGE, 0)); return [disc, new THREE.LatheGeometry(line, low ? 96 : 192)];
}
/** Машины: [кольцо или проспект, место, скорость, ряд]. */
export function trafficGeometry(low = false) {
    const n = low ? 260 : 900; const rnd = dice(5); const lot = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) { const ring = rnd() < 0.55; const side = rnd() > 0.5 ? 1 : -1; lot.set([ring ? RINGS[rnd() < 0.35 ? 0 : 1] : -1 - Math.floor(rnd() * 7), rnd(), side * (0.014 + rnd() * 0.008), side * (0.0028 + (rnd() > 0.5 ? 0.0036 : 0))], i * 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLot', new THREE.BufferAttribute(lot, 4)); return g;
}
/** Бумажные фонари: загораются над городом, когда кончается война. */
export function lanternGeometry() {
    const n = 150; const rnd = dice(23); const lot = new Float32Array(n * 4); for (let i = 0; i < n; i += 1) lot.set([rnd() * TURN, 0.12 + Math.sqrt(rnd()) * 0.62, rnd(), rnd()], i * 4);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLot', new THREE.BufferAttribute(lot, 4)); return g;
}
