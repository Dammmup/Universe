import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { erode, refine, sampleGrid } from './erosion';
import { fbm, noise2 } from './noise';
import { dice } from './paths';

/**
 * Остров под стеклом: шесть краёв Земли на одном круге. Счёт — в долях
 * радиуса шара; земля лежит на GROUND ниже его середины и доходит до стекла.
 */
export const GROUND = -0.27;
export const EDGE = 0.955;
const RISE = 2.25;
/** Радиус дна: чаша с пластами чуть меньше стекла. */
export const BOWL = 0.965;
export const BIOMES = ['arctic', 'taiga', 'mountains', 'desert', 'jungle', 'ocean'];
const TURN = Math.PI * 2; const STEP = TURN / BIOMES.length;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const spot = (r, turns) => [Math.cos(turns * TURN) * r, Math.sin(turns * TURN) * r];

export const VOLCANO = { at: spot(0.60, 0.29), r: 0.24, h: 0.27 };
export const OASIS = { at: spot(0.60, 0.515), r: 0.065 };
export const LAKE = { at: spot(0.63, 0.165), r: 0.105 };
export const ISLE = { at: spot(0.60, 0.845), r: 0.12, h: 0.075 };
/** Река: с ледника в джунгли и в море. [x, z, ширина] */
export const RIVER = [[0.13, 0.50, 0.010], [0.24, 0.585, 0.014], [0.37, 0.625, 0.018], [0.50, 0.675, 0.024], [0.60, 0.725, 0.032], [0.66, 0.775, 0.05]].map(([r, t, w]) => [...spot(r, t), w]);

/** Доли краёв в точке: сумма единица, границы неровные. */
export function biomesAt(x, z, out = new Float32Array(6)) {
    const r = Math.hypot(x, z); let sum = 0;
    const a = Math.atan2(z, x) + (noise2(x * 3.4, z * 3.4, 3) * 0.24 + noise2(x * 9, z * 9, 4) * 0.08) * ramp(0.05, 0.4, r);
    for (let i = 0; i < 6; i += 1) {
        let d = Math.abs(a - i * STEP) % TURN; if (d > Math.PI) d = TURN - d;
        // К середине хребет расходится во все стороны
        const wide = i === 2 ? 1 + 2.6 * ramp(0.42, 0.10, r) : 1;
        out[i] = ramp(STEP * 0.62 * wide, STEP * 0.40 * wide, d) + 1e-4; sum += out[i];
    }
    for (let i = 0; i < 6; i += 1) out[i] /= sum;
    return out;
}

/** Насколько точка в реке: 1 — на стрежне, 0 — на берегу, меньше — суша. */
export function riverAt(x, z) {
    let best = -9;
    for (let i = 0; i < RIVER.length - 1; i += 1) {
        const [ax, az, aw] = RIVER[i]; const [bx, bz, bw] = RIVER[i + 1]; const dx = bx - ax; const dz = bz - az;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
        const wiggle = noise2(x * 11, z * 11, 21) * 0.012; const d = Math.hypot(x - ax - dx * t + wiggle, z - az - dz * t - wiggle);
        best = Math.max(best, 1 - d / mix(aw, bw, t));
    }
    return best;
}
const dune = (x, z) => { const u = (x * 0.8 + z * 0.6) * 9.5 + fbm(x * 3, z * 3, 2, 31) * 1.5; const f = u - Math.floor(u); return (f < 0.72 ? ramp(0, 1, f / 0.72) : ramp(1, 0, (f - 0.72) / 0.28)) * (0.55 + 0.45 * noise2(x * 4, z * 4, 33)); };

/** Вершины хребта: [x, z, ширина, мощь]. */
const PEAKS = [[-0.02, 0.17, 0.13, 1], [0.15, 0.30, 0.11, 0.78], [-0.17, 0.27, 0.10, 0.62], [0.06, 0.44, 0.11, 0.70], [0.22, 0.52, 0.10, 0.42]];

/** Рельеф: сетка n×n на квадрате [-1, 1]. Вода стоит на нуле. */
export function buildIsland(n = 176) {
    const S = 100; const half = n >> 1; const B = new Float32Array(6);
    const setup = (size) => {
        const up = new Float32Array(size * size); const fixed = new Uint8Array(size * size);
        for (let i = 0; i < up.length; i += 1) {
            const x = ((i % size) / (size - 1)) * 2 - 1; const z = (Math.floor(i / size) / (size - 1)) * 2 - 1; const r = Math.hypot(x, z);
            biomesAt(x, z, B); const m = B[2];
            // Самые высокие вершины — у середины круга, к краю хребет спадает
            const peaks = PEAKS.reduce((v, [px, pz, w, k]) => Math.max(v, k * Math.exp(-(((x - px) ** 2 + (z - pz) ** 2) / (w * w)))), 0);
            up[i] = m * (0.09 + 0.95 * peaks) * (0.85 + 0.55 * noise2(x * 7, z * 7, 12)) * ramp(1.02, 0.8, r);
            fixed[i] = m < 0.12 || r > 1.02 ? 1 : 0;
        }
        return { up, fixed };
    };
    const rough = setup(half); let h = new Float32Array(half * half);
    for (let i = 0; i < h.length; i += 1) h[i] = rough.fixed[i] ? 0 : 0.4 + rough.up[i] * 6 + noise2(i * 0.31, i * 0.017, 5) * 0.4;
    erode(h, { n: half, cell: (2 * S) / (half - 1), uplift: rough.up, fixed: rough.fixed, steps: 42, k: 0.12, talus: 1.15 });
    const { up, fixed } = setup(n); h = refine(h, half, n);
    erode(h, { n, cell: (2 * S) / (n - 1), uplift: up.map((v) => v * 0.5), fixed, steps: 8, k: 0.10, talus: 1.25 });

    for (let i = 0; i < h.length; i += 1) {
        const x = ((i % n) / (n - 1)) * 2 - 1; const z = (Math.floor(i / n) / (n - 1)) * 2 - 1; const r = Math.hypot(x, z);
        const [arctic, taiga, mount, desert, jungle, ocean] = biomesAt(x, z, B); const rough3 = fbm(x * 5, z * 5, 3, 7);
        let y = (h[i] / S) * RISE + mount * (0.014 + 0.02 * ramp(4, 14, h[i]) * fbm(x * 16, z * 16, 3, 61));
        y += arctic * (0.018 + 0.05 * ramp(0.55, 0.15, r) + 0.010 * rough3) + taiga * (0.026 + 0.026 * rough3) + jungle * (0.022 + 0.030 * rough3);
        y += desert * (0.018 + 0.036 * dune(x, z));
        const cone = Math.hypot(x - VOLCANO.at[0], z - VOLCANO.at[1]) / VOLCANO.r;
        if (cone < 1) y = Math.max(y, VOLCANO.h * (1 - cone) ** 1.6 + 0.02 - 0.09 * ramp(0.16, 0.05, cone));
        // Море: полого у берега, глубже к стеклу, со своим островом и рифом
        const isle = ISLE.h * Math.max(0, 1 - Math.hypot(x - ISLE.at[0], z - ISLE.at[1]) / ISLE.r) ** 0.8 * 1.7 - 0.02;
        y = mix(y, Math.max(-0.035 - 0.085 * ramp(0.35, 0.95, r) + 0.018 * rough3, ISLE.h * 0.2 * Math.exp(-((Math.hypot(x - ISLE.at[0], z - ISLE.at[1]) / 0.16) ** 2)) - 0.03, isle), ramp(0.42, 0.62, ocean));
        const lake = 1 - Math.hypot((x - LAKE.at[0]) * 1.25, z - LAKE.at[1]) / LAKE.r + noise2(x * 13, z * 13, 17) * 0.16; if (lake > -0.4) y = mix(y, lake > 0 ? -0.004 - 0.022 * ramp(0, 0.7, lake) : 0.007, ramp(-0.4, 0, lake));
        const pool = 1 - Math.hypot(x - OASIS.at[0], z - OASIS.at[1]) / OASIS.r; if (pool > -0.8) y = mix(y, pool > 0 ? -0.004 - 0.012 * pool : 0.006, ramp(-0.8, 0, pool));
        const run = riverAt(x, z); if (run > -1.4 && ocean < 0.7) y = mix(y, run > 0 ? -0.004 - 0.016 * ramp(0, 0.8, run) : 0.007, ramp(-1.4, 0, run));
        h[i] = y;
    }
    const island = { n, h, ...horizonOf({ h, n }) };
    return { ...island, height: (x, z) => sampleGrid(h, n, (x * 0.5 + 0.5) * (n - 1), (z * 0.5 + 0.5) * (n - 1)) };
}

/**
 * Горизонт в узлах сетки: как высоко загораживает небо рельеф с каждой из
 * восьми сторон. Из него берутся и мягкая тень в долинах, и тень от солнца —
 * мир под стеклом поворачивается, а солнце стоит.
 */
function horizonOf({ h, n }) {
    const cell = 2 / (n - 1); const sides = Array.from({ length: 8 }, () => new Float32Array(n * n)); const open = new Float32Array(n * n);
    sides.forEach((out, k) => {
        const way = [1.5, 3, 5, 8, 13, 20, 30].map((d) => { const dx = Math.round(Math.cos((k / 8) * TURN) * d); const dz = Math.round(Math.sin((k / 8) * TURN) * d); return [dx, dz, Math.hypot(dx, dz) * cell]; });
        for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
            const y = Math.max(0, h[j * n + i]); let top = 0;
            for (const [dx, dz, d] of way) { const p = i + dx; const q = j + dz; if (p >= 0 && q >= 0 && p < n && q < n) top = Math.max(top, (h[q * n + p] - y) / d); }
            out[j * n + i] = top; open[j * n + i] += (1 - top / Math.sqrt(1 + top * top)) / 8;
        }
    });
    return { sides, open };
}
/** Быстрая выборка между узлами. */
const pickAt = (grid, n, x, z) => {
    const u = clamp((x * 0.5 + 0.5) * (n - 1), 0, n - 1.001); const v = clamp((z * 0.5 + 0.5) * (n - 1), 0, n - 1.001); const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j; const o = j * n + i;
    return (grid[o] * (1 - a) + grid[o + 1] * a) * (1 - b) + (grid[o + n] * (1 - a) + grid[o + n + 1] * a) * b;
};

const horizonAt = ({ sides, n }, x, z, east, west) => { for (let k = 0; k < 8; k += 1) (k < 4 ? east : west).push(pickAt(sides[k], n, x, z)); };

function polar(rings, sides, at) {
    const index = [];
    for (let j = 0; j <= rings; j += 1) for (let i = 0; i < sides; i += 1) at((j / rings), (i / sides) * TURN);
    for (let j = 0; j < rings; j += 1) for (let i = 0; i < sides; i += 1) { const a = j * sides + i; const b = j * sides + ((i + 1) % sides); index.push(a, b, a + sides, b, b + sides, a + sides); }
    return index;
}
function mesh(attributes, index) {
    const g = new THREE.BufferGeometry();
    Object.entries(attributes).forEach(([k, [data, size]]) => g.setAttribute(k, new THREE.Float32BufferAttribute(data, size)));
    g.setIndex(index); return g;
}

/** Земля, вода и чаша с пластами. */
export function islandGeometry(island, low = false) {
    const { height } = island; const rings = low ? 60 : 120; const sides = low ? 180 : 360; const B = new Float32Array(6);
    const pos = []; const nor = []; const a = []; const b = []; const sky = []; const e = 0.006; const east = []; const west = []; const N = new THREE.Vector3();
    const index = polar(rings, sides, (t, turn) => {
        const r = EDGE * t ** 0.92; const x = Math.cos(turn) * r; const z = Math.sin(turn) * r; const y = height(x, z); biomesAt(x, z, B);
        N.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
        pos.push(x, y, z); nor.push(N.x, N.y, N.z); a.push(B[0], B[1], B[2]); b.push(B[3], B[4], B[5]); sky.push(pickAt(island.open, island.n, x, z)); horizonAt(island, x, z, east, west);
    });
    const land = mesh({ position: [pos, 3], normal: [nor, 3], aNorth: [a, 3], aSouth: [b, 3], aSky: [sky, 1], aEast: [east, 4], aWest: [west, 4] }, index);

    // Вода — те же узлы на нулевой высоте; сухие треугольники не нужны
    const wet = []; const deep = []; const sea = [];
    for (let i = 0; i < pos.length; i += 3) { wet.push(pos[i], 0, pos[i + 2]); deep.push(-pos[i + 1]); sea.push(b[i + 2]); }
    const shore = []; for (let i = 0; i < index.length; i += 3) if (Math.max(deep[index[i]], deep[index[i + 1]], deep[index[i + 2]]) > -0.004) shore.push(index[i], index[i + 1], index[i + 2]);
    const water = mesh({ position: [wet, 3], aDeep: [deep, 1], aSea: [sea, 1] }, shore);

    // Чаша: от кромки земли вниз по стеклу до самого дна
    const down = low ? 26 : 48; const cup = []; const top = []; const ca = []; const cb = []; const cupIndex = polar(down, sides, (t, turn) => {
        const x = Math.cos(turn) * EDGE; const z = Math.sin(turn) * EDGE; const y0 = height(x, z); biomesAt(x, z, B);
        const from = Math.asin(clamp((y0 + GROUND) / BOWL, -1, 1)); const lat = mix(from, -Math.PI / 2, t); const c = Math.cos(lat) * (t === 0 ? EDGE : BOWL * Math.min(1, Math.cos(lat) * BOWL > EDGE ? EDGE / (Math.cos(lat) * BOWL) : 1));
        cup.push(Math.cos(turn) * c * (t === 0 ? 1 : 1), t === 0 ? y0 : Math.sin(lat) * BOWL - GROUND, Math.sin(turn) * c); top.push(y0); ca.push(B[0], B[1], B[2]); cb.push(B[3], B[4], B[5]);
    });
    // Дуга строится по радиусу шара: лежащие на ней точки уже на стекле
    for (let i = 0; i < cup.length; i += 3) { const r = Math.hypot(cup[i], cup[i + 2]); const want = Math.min(EDGE, Math.sqrt(Math.max(0, BOWL * BOWL - (cup[i + 1] + GROUND) ** 2))); if (r > 1e-5) { cup[i] *= want / r; cup[i + 2] *= want / r; } }
    const bowl = mesh({ position: [cup, 3], aTop: [top, 1], aNorth: [ca, 3], aSouth: [cb, 3] }, cupIndex);
    return [land, water, bowl];
}

/** Ком: икосаэдр с неровностями. */
function lump(detail, rough, seed, squash = 1) {
    const raw = new THREE.IcosahedronGeometry(1, detail); raw.deleteAttribute('uv'); raw.deleteAttribute('normal'); const g = mergeVertices(raw); raw.dispose(); const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]; const k = 1 + rough * noise2(x * 2.6 + seed, y * 2.6 + z * 2.1, seed); p.setXYZ(i, x * k, y * k * squash, z * k); }
    g.computeVertexNormals(); return g;
}
/** Складывает части: у каждой вершины — номер ткани (0 — листва, 1 — ствол). */
function join(parts) {
    const pos = []; const nor = []; const cloth = [];
    parts.forEach(([g, kind]) => { const f = g.index ? g.toNonIndexed() : g; pos.push(...f.getAttribute('position').array); nor.push(...f.getAttribute('normal').array); for (let i = 0; i < f.getAttribute('position').count; i += 1) cloth.push(kind); if (f !== g) f.dispose(); g.dispose(); });
    // Общие вершины соседних граней считаются один раз
    return mergeVertices(mesh({ position: [pos, 3], normal: [nor, 3], aCloth: [cloth, 1] }, Array.from({ length: pos.length / 3 }, (_, i) => i)));
}
const cone = (r, h, y, sides) => new THREE.ConeGeometry(r, h, sides, 1, true).translate(0, y + h / 2, 0);
/** far — для шара в кольце: дерево там в несколько точек высотой. */
const FORMS = {
    spruce: (far) => join([[cone(0.36, 0.52, 0.12, far ? 5 : 8), 0], [cone(0.28, 0.44, 0.38, far ? 5 : 8), 0], [cone(0.18, 0.40, 0.62, far ? 5 : 7), 0], [new THREE.CylinderGeometry(0.05, 0.06, 0.2, far ? 3 : 5, 1, true).translate(0, 0.08, 0), 1]]),
    crown: (far) => join([[lump(far ? 0 : 2, 0.75, 3, 0.66).scale(0.5, 0.5, 0.5).translate(0, 0.62, 0), 0], [new THREE.CylinderGeometry(0.045, 0.07, 0.5, far ? 3 : 5, 1, true).translate(0, 0.25, 0), 1]]),
    palm: () => {
        const parts = [[new THREE.CylinderGeometry(0.025, 0.045, 0.8, 5, 3, true).translate(0, 0.4, 0), 1]];
        for (let k = 0; k < 8; k += 1) {
            const leaf = new THREE.PlaneGeometry(0.46, 0.13, 4, 1).translate(0.23, 0, 0); const p = leaf.getAttribute('position');
            for (let i = 0; i < p.count; i += 1) { const x = p.getX(i) / 0.46; p.setY(i, p.getY(i) * Math.sin(Math.PI * (0.12 + x * 0.86))); p.setZ(i, 0.10 * Math.sin(x * 2.6) - 0.20 * x * x + Math.abs(p.getY(i)) * -0.4); }
            leaf.rotateX(-Math.PI / 2); leaf.rotateY((k / 8) * TURN + (k % 2) * 0.2); leaf.translate(0, 0.8, 0); leaf.computeVertexNormals(); parts.push([leaf, 0]);
        }
        return join(parts);
    },
    berg: () => { const g = lump(1, 0.7, 8, 0.8).toNonIndexed(); g.computeVertexNormals(); return join([[g.translate(0, 0.25, 0), 0]]); },
    bush: (far) => join([[lump(far ? 0 : 1, 0.5, 5, 0.7).scale(0.5, 0.5, 0.5).translate(0, 0.2, 0), 0]]),
};

/** Где что растёт: [форма, край, сколько, рост, условие]. */
const CROPS = [
    ['spruce', 1, 1150, [0.040, 0.082], (y, slope) => y > 0.004 && slope < 0.9],
    ['spruce', 2, 420, [0.028, 0.055], (y, slope) => y > 0.004 && y < 0.15 && slope < 0.75],
    ['crown', 4, 820, [0.046, 0.092], (y) => y > 0.004],
    ['palm', 3, 26, [0.055, 0.085], (y, _, x, z) => y > 0.003 && Math.hypot(x - OASIS.at[0], z - OASIS.at[1]) < OASIS.r * 1.9],
    ['palm', 5, 30, [0.045, 0.075], (y) => y > 0.004 && y < 0.07],
    ['bush', 3, 120, [0.010, 0.024], (y) => y > 0.004],
    ['berg', 0, 60, [0.012, 0.040], (y, _, x, z) => Math.hypot(x, z) > 0.45 && y < 0.05],
    ['berg', 5, 22, [0.012, 0.046], (y, _, x, z, b) => y < -0.01 && b[0] > 0.10],
];

/** Расставляет лес: на каждую форму — матрицы и жребии экземпляров. */
export function plantIsland(island, low = false) {
    const { height } = island; const rnd = dice(41); const beds = {}; const B = new Float32Array(6);
    const M = new THREE.Matrix4(); const Q = new THREE.Quaternion(); const P = new THREE.Vector3(); const S = new THREE.Vector3(); const Y = new THREE.Vector3(0, 1, 0);
    CROPS.forEach(([form, biome, many, [small, big], fits]) => {
        const count = Math.round(many * (low ? 0.4 : 1)); let made = 0;
        for (let tries = 0; tries < count * 14 && made < count; tries += 1) {
            const r = EDGE * 0.985 * Math.sqrt(rnd()); const t = rnd() * TURN; const x = Math.cos(t) * r; const z = Math.sin(t) * r; biomesAt(x, z, B);
            if (B[biome] < 0.3 + rnd() * 0.45 && !(biome === 5 && form === 'berg')) continue;
            const y = height(x, z); const slope = Math.hypot(height(x + 0.01, z) - y, height(x, z + 0.01) - y) / 0.01;
            if (!fits(y, slope, x, z, B)) continue;
            const size = mix(small, big, rnd() ** 1.6) * (form === 'crown' && rnd() > 0.95 ? 1.45 : 1); const wide = 0.85 + rnd() * 0.3;
            if (Math.hypot(x, z) + size * 0.4 > EDGE) continue;
            const bed = (beds[form] ??= { matrices: [], lots: [], east: [], west: [] });
            const floats = biome === 5 && form === 'berg';
            M.compose(P.set(x, floats ? -0.004 : y - size * 0.03, z), Q.setFromAxisAngle(Y, rnd() * TURN), S.set(size * wide, size, size * wide));
            bed.matrices.push(...M.elements); bed.lots.push(rnd(), rnd(), biome, floats ? 1 : 0); horizonAt(island, x, z, bed.east, bed.west); made += 1;
        }
    });
    return Object.entries(beds).map(([form, { matrices, lots, east, west }]) => {
        const own = Object.entries({ aLot: lots, aEast: east, aWest: west }).map(([k, v]) => [k, new THREE.InstancedBufferAttribute(new Float32Array(v), 4)]);
        // Пока шар стоит в кольце, кроны хватает и грубой
        const [near, far] = [false, true].map((rough) => { const g = FORMS[form](rough); own.forEach(([k, v]) => g.setAttribute(k, v)); return g; });
        return { form, geometry: near, far, matrices: new Float32Array(matrices), count: lots.length / 4 };
    });
}
