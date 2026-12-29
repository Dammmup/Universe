import * as THREE from 'three';
import { cellOf } from './canalSigns';
import { farCarGeometry, mix, packer, ramp, toWorld, turnLimb } from './cityForms';
import { seededRandom } from './geo';
import { fbm } from './noise';

/**
 * Амстердам с высоты третьего этажа: канал уходит от моста вдаль и сворачивает
 * влево, потому что все каналы города — кольца вокруг одной точки. За последним
 * кольцом лежит польдер, за ним дамба, а за дамбой море, и стоит оно выше улиц.
 *
 * Поэтому у всего здесь две координаты: s — метры вдоль канала, off — метры
 * поперёк (справа больше нуля). at() переводит их в мир, canalAt() обратно;
 * тот же пересчёт есть в шейдере. Единица — метр, набережная на нуле.
 */
export const EYE = [-8, 24, 44];
/** Солнце над левым плечом: правый берег на свету, левый в тени. */
export const SUN = [-0.72, 0.66, 0.2];
/** Радиус кольца и место, где прямой участок становится дугой. */
export const BEND = { r: 160, s: 12 };
export const CENTER = [-BEND.r, -BEND.s];
/** Полуширина канала и линия домов. */
export const HALF = 11;
export const FRONT = 20;
/** Соседние каналы кольцом: [ближний край, дальний] по off. */
export const RINGS = [[64, 80], [-80, -64]];
/** Вода: обычная и когда дамба прорвана, — до вторых этажей. */
export const WATER = { usual: -1.6, flood: 3.9, sea: 6 };
/** Край города, дно польдера, подошва, гребень и дальний откос дамбы. */
export const DIKE = { town: 108, low: -2.2, toe: 172, top: [187, 192], sea: 201, h: 8.4, gap: 0.86, half: 0.055 };
export const BRIDGE = { z: -4, half: 4.4, rise: 1.9, reach: 14.5 };
export const DRAW = 118;
export const UNI = { s: 47, half: 13, h: 15 };
export const COURT = { s: 88, half: 14, h: 13.5 };
export const TOWER = { s: 168, off: 40 };

/** Место на карте города; turn — куда смотрит канал. */
export function at(s, off) {
    if (s <= BEND.s) return { x: off, z: -s, turn: 0 };
    const t = (s - BEND.s) / BEND.r;
    return { x: CENTER[0] + (BEND.r + off) * Math.cos(t), z: CENTER[1] - (BEND.r + off) * Math.sin(t), turn: t };
}
export function canalAt(x, z) {
    if (z >= CENTER[1]) return [-z, x];
    const [a, b] = [x - CENTER[0], CENTER[1] - z];
    return [BEND.s + BEND.r * Math.atan2(b, a), Math.hypot(a, b) - BEND.r];
}
/** Дом с фасадом на линии off; face: −1 смотрит к центру кольца, +1 наружу. */
const lot = (s, off, face) => { const p = at(s, off); return { x: p.x, z: p.z, turn: p.turn + (face * Math.PI) / 2 }; };
/** Насколько дуга на расстоянии off короче или длиннее оси. */
const stretch = (off) => BEND.r / (BEND.r + off);

export const inCanal = (off) => Math.abs(off) < HALF || RINGS.some(([a, b]) => off > a && off < b);
export function groundAt(x, z) {
    const [, off] = canalAt(x, z);
    if (off < DIKE.town) return 0;
    const d = DIKE;
    if (off < d.toe) return d.low * ramp(d.town, d.town + 8, off);
    if (off < d.top[0]) return mix(d.low, d.h, (off - d.toe) / (d.top[0] - d.toe));
    if (off < d.top[1]) return d.h;
    return mix(d.h, WATER.sea - 1.5, Math.min(1, (off - d.top[1]) / (d.sea - d.top[1])));
}
/** Настил горбатого моста. */
export const deckAt = (x) => Math.max(0, BRIDGE.rise * (1 - (x / BRIDGE.reach) ** 2));

// ─── Дома ───────────────────────────────────────────────────────────────────

/** Виды поверхностей в шейдере стен. */
export const [WALL, SIDE, ROOF, TRIM, LIBRARY, PALACE] = [0, 1, 2, 3, 4, 5];
const BRICKS = ['#6f4236', '#573229', '#80513f', '#3d2f2c', '#644036', '#8a5a47', '#332d2e', '#93684f'];
const PAINTED = ['#b9b09b', '#87907f', '#b0946c', '#6a777c', '#c2bcae'];
const TILES = ['#8c5641', '#7a4b3b', '#965f47', '#565253', '#6a473d', '#454449'];

/** Верх фасада от правого карниза к левому: [a, y] над полушириной w и карнизом e. */
function gableLine(type, w, e, rise) {
    const right = {
        // Ступени, шея с завитками, колокол, прямой карниз, простой щипец
        step: Array.from({ length: 5 }, (_, i) => [[w * (1 - i * 0.2), e + (rise * i) / 5], [w * (1 - i * 0.2), e + (rise * (i + 1)) / 5]]).flat(),
        neck: [[w, e], [w, e + 0.35], [w * 0.82, e + 0.5], [w * 0.62, e + 1.1], [w * 0.5, e + rise * 0.72], [w * 0.55, e + rise * 0.76], [w * 0.36, e + rise * 0.9]],
        bell: [[w, e], [w, e + 0.3], [w * 0.8, e + rise * 0.16], [w * 0.66, e + rise * 0.36], [w * 0.54, e + rise * 0.62], [w * 0.4, e + rise * 0.82], [w * 0.2, e + rise * 0.95]],
        flat: [[w, e], [w, e + 0.35]],
        spout: [[w, e], [w * 0.2, e + rise * 0.84], [w * 0.2, e + rise]],
    }[type];
    const left = right.map(([a, y]) => [-a, y]).reverse();
    return type === 'neck' || type === 'bell' ? [...right, [0, e + rise], ...left] : [...right, ...left];
}
const RISE = { step: 4.2, neck: 4.4, bell: 3.9, flat: 0.35, spout: 3.8 };

/** Ряды домов: линия фасада, куда смотрят, глубина, этажи, от и до по s. */
const ROWS = [
    { off: FRONT, face: -1, depth: 12, floors: [3, 4], from: -36, to: 258, near: true },
    { off: -FRONT, face: 1, depth: 12, floors: [3, 4], from: -36, to: 235, near: true },
    { off: 56, face: 1, depth: 11, floors: [3, 3], from: -30, to: 250 },
    { off: -56, face: -1, depth: 11, floors: [3, 4], from: -10, to: 230 },
    { off: 90, face: -1, depth: 10, floors: [2, 3], from: -20, to: 250 },
    { off: -90, face: 1, depth: 10, floors: [3, 4], from: 0, to: 230 },
    { off: -124, face: -1, depth: 9, floors: [3, 3], from: 0, to: 230 },
];
const TAKEN = [UNI, COURT];
/** Лавки первых этажей: слово из атласа вывесок и берег. */
const SHOPS = ['bakery', 'cheese', 'books', 'cafe', 'bikes', 'flowers', 'waffles', 'antiques'];

export function planHouses() {
    const rand = seededRandom(0xa3d);
    const out = [];
    let shop = 0;
    ROWS.forEach((row, r) => {
        const k = stretch(row.off);
        let last = '';
        for (let s = row.from; s < row.to;) {
            const w = 5.2 + rand() * 2.6 + (row.near ? 0 : 0.8);
            const ds = w * (s > BEND.s ? k : 1);
            const mid = s + ds / 2;
            s += ds + 0.04;
            if (r === 0 && TAKEN.some((b) => mid + ds / 2 > b.s - b.half * k - 0.6 && mid - ds / 2 < b.s + b.half * k + 0.6)) continue;
            // Переулки: просвет между домами каждые семь-восемь участков
            if (rand() < (row.near ? 0.06 : 0.1)) continue;
            const floors = row.floors[Math.floor(rand() * 2)];
            const types = ['step', 'neck', 'bell', 'flat', 'spout', 'neck', 'bell', 'flat'].filter((t) => t !== last);
            const gable = types[Math.floor(rand() * types.length)];
            last = gable;
            const painted = rand() < 0.2;
            const tall = 3.35 + rand() * 0.3;
            const use = gable === 'spout' && rand() < 0.6 ? 2 : row.near && rand() < 0.34 ? 1 : 0;
            const h = {
                ...lot(mid, row.off, row.face), s: mid, off: row.off, row: r, w, depth: row.depth, floors, eaves: floors * tall, gable, rise: RISE[gable] * (0.86 + rand() * 0.24) * Math.min(1, w / 6.4),
                tone: (painted ? PAINTED : BRICKS)[Math.floor(rand() * (painted ? 5 : 8))], trim: rand() < 0.75 ? '#cdc6b4' : '#b3a37e', roof: TILES[Math.floor(rand() * 6)], seed: Math.floor(rand() * 900), use, near: Boolean(row.near && mid < 135),
            };
            if (use === 1 && h.near && mid > 2) { h.shop = SHOPS[shop % SHOPS.length]; shop += 1; }
            out.push(h);
        }
    });
    // Две большие постройки правого берега
    out.push({ ...lot(UNI.s, FRONT, -1), s: UNI.s, off: FRONT, row: 0, w: UNI.half * 2, depth: 15, floors: 3, eaves: UNI.h, gable: 'flat', rise: 0.35, tone: '#7b4a3a', trim: '#cdc6b4', roof: '#59645d', seed: 5, use: 0, near: true, kind: LIBRARY });
    out.push({ ...lot(COURT.s, FRONT, -1), s: COURT.s, off: FRONT, row: 0, w: COURT.half * 2, depth: 15, floors: 2, eaves: COURT.h, gable: 'flat', rise: 0.35, tone: '#b8ae98', trim: '#cdc6b4', roof: '#62676a', seed: 9, use: 0, near: true, kind: PALACE });
    return out;
}

/** Стены, крыши и белый камень. aWall: вдоль фасада, вверх, ширина, карниз; aStyle: вид, зерно, назначение, этажи. */
export function housesGeometry(plan, detail) {
    const data = { position: [], normal: [], color: [], aWall: [], aStyle: [] };
    const c = new THREE.Color();
    plan.forEach((h) => {
        const [w, D, e, top] = [h.w / 2, h.depth, h.eaves, h.eaves + h.rise];
        let back = false;
        const tri = (list, kind, tone) => {
            c.set(tone);
            const p = list.map((v) => toWorld(h, v));
            const [u, v] = [[0, 1, 2].map((k) => p[1][k] - p[0][k]), [0, 1, 2].map((k) => p[2][k] - p[0][k])];
            const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const l = Math.hypot(...n);
            if (l < 1e-7) return;
            p.forEach((q, i) => {
                const [a, y, b] = list[i];
                data.position.push(...q);
                data.normal.push(n[0] / l, n[1] / l, n[2] / l);
                data.color.push(c.r, c.g, c.b);
                data.aWall.push(kind === WALL || kind >= LIBRARY ? a + w : b, y, h.w, e);
                data.aStyle.push(kind, h.seed, back ? 3 : h.use, h.floors);
            });
        };
        const quad = (a, b, d, f, kind, tone) => { tri([a, b, d], kind, tone); tri([a, d, f], kind, tone); };
        const box = (a, y, b, x, t, z, kind, tone) => {
            const [a0, a1, y1, b0, b1] = [a - x / 2, a + x / 2, y + t, b - z / 2, b + z / 2];
            quad([a0, y, b1], [a1, y, b1], [a1, y1, b1], [a0, y1, b1], kind, tone);
            quad([a1, y, b1], [a1, y, b0], [a1, y1, b0], [a1, y1, b1], kind, tone);
            quad([a0, y, b0], [a0, y, b1], [a0, y1, b1], [a0, y1, b0], kind, tone);
            quad([a0, y1, b1], [a1, y1, b1], [a1, y1, b0], [a0, y1, b0], kind, tone);
            quad([a0, y, b0], [a1, y, b0], [a1, y, b1], [a0, y, b1], kind, tone);
        };
        const line = gableLine(h.gable, w, e, h.rise);
        const face = [[w, 0], ...line, [-w, 0]];
        for (let i = 0; i < face.length - 1; i += 1) tri([[0, 0, 0], [...face[i], 0], [...face[i + 1], 0]], h.kind ?? WALL, h.tone);
        quad([w, 0, 0], [w, 0, -D], [w, e, -D], [w, e, 0], SIDE, h.tone);
        quad([-w, 0, -D], [-w, 0, 0], [-w, e, 0], [-w, e, -D], SIDE, h.tone);
        const ridge = h.kind ? e + 3 : h.gable === 'flat' ? e + Math.min(3, w) : top - 0.35;
        const hip = h.gable === 'flat' ? w * (h.kind ? 0.4 : 0.8) : 0;
        // Сзади — такие же окна, но без дверей и витрин
        back = true;
        quad([-w, 0, -D], [-w, e, -D], [w, e, -D], [w, 0, -D], WALL, h.tone);
        if (!hip) tri([[w, e, -D], [-w, e, -D], [0, ridge, -D]], WALL, h.tone);
        back = false;
        const flat = h.kind ? w - 4.5 : 0;
        quad([w, e, -0.2], [w, e, -D], [flat, ridge, -D + hip], [flat, ridge, -0.2 - hip], ROOF, h.roof);
        quad([-w, e, -D], [-w, e, -0.2], [-flat, ridge, -0.2 - hip], [-flat, ridge, -D + hip], ROOF, h.roof);
        if (hip) {
            quad([-w, e, -0.2], [w, e, -0.2], [flat, ridge, -0.2 - hip], [-flat, ridge, -0.2 - hip], ROOF, h.roof);
            quad([w, e, -D], [-w, e, -D], [-flat, ridge, -D + hip], [flat, ridge, -D + hip], ROOF, h.roof);
            if (flat) quad([-flat, ridge, -0.2 - hip], [flat, ridge, -0.2 - hip], [flat, ridge, -D + hip], [-flat, ridge, -D + hip], ROOF, h.roof);
        }
        // Трубы
        const side = h.seed % 2 ? 1 : -1;
        box(side * w * 0.55, e, -D * 0.3, 0.7, Math.max(1.4, ridge - e + 0.4), 1, SIDE, '#6b3a2c');
        if (!h.near && !detail) return;
        // Мансардное окно на переднем скате
        if (hip && !h.kind && w > 2.7 && h.seed % 5 < 3) {
            box(0, e + 0.5, -1.35, 1.7, 1.5, 1.7, TRIM, h.trim);
            box(0, e + 2, -1.2, 2, 0.12, 2.1, TRIM, '#4a4a4c');
            [-0.38, 0.38].forEach((a) => quad([a - 0.32, e + 0.72, -0.48], [a + 0.32, e + 0.72, -0.48], [a + 0.32, e + 1.82, -0.48], [a - 0.32, e + 1.82, -0.48], TRIM, '#161b20'));
        }
        // Белый камень по краю фронтона и его толщина
        if (h.gable === 'flat') {
            box(0, e - 0.35, 0.16, h.w + 0.3, 0.62, 0.62, TRIM, h.trim);
            box(0, e + 0.27, 0.22, h.w + 0.5, 0.16, 0.86, TRIM, h.trim);
        } else {
            for (let i = 0; i < line.length - 1; i += 1) {
                const [p, q] = [line[i], line[i + 1]];
                const inset = ([a, y]) => { const [dx, dy] = [-a, e - 1 - y]; const l = Math.hypot(dx, dy) || 1; return [a + (dx / l) * 0.26, y + (dy / l) * 0.26]; };
                const [r, t] = [inset(q), inset(p)];
                quad([...p, 0.12], [...q, 0.12], [...r, 0.12], [...t, 0.12], TRIM, h.trim);
                quad([...p, -0.3], [...q, -0.3], [...q, 0.12], [...p, 0.12], TRIM, h.trim);
            }
            // Балка с крюком: мебель поднимают через окно
            box(0, top - 0.75, 0.55, 0.2, 0.24, 1.1, TRIM, '#d8d2c2');
        }
    });
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['color', 3], ['aWall', 4], ['aStyle', 4]].forEach(([name, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data[name], n)));
    return geo;
}

/** Крыльца, маркизы лавок, ставни складов: всё, что выступает из стены. */
export function porchGeometry(plan) {
    const { box, quad, beam, turn, done } = packer();
    const local = (h) => (a, y, b, x, t, z, tone, g) => {
        const P = (i, j, k) => toWorld(h, [a + (i * x) / 2, y + j * t, b + (k * z) / 2]);
        quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), tone, g);
        quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), tone, g);
        quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), tone, g);
        quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), tone, g);
    };
    plan.filter((h) => h.near && !h.kind).forEach((h) => {
        const put = local(h);
        const door = (h.seed % 2 ? 1 : -1) * (h.w / 2 - 1.05);
        if (h.use === 0) {
            for (let i = 0; i < 4; i += 1) put(door, 0, 0.35 + (3 - i) * 0.3, 1.5, 0.22 * (i + 1), 0.7, '#8f959a');
            [-0.72, 0.72].forEach((d) => { beam(toWorld(h, [door + d, 0.3, 1.5]), toWorld(h, [door + d, 1.75, 0.3]), 0.025, '#1c2422'); beam(toWorld(h, [door + d, 0, 1.55]), toWorld(h, [door + d, 1.1, 1.55]), 0.025, '#1c2422'); });
            // Кусты и лавочка у стены
            if (h.seed % 3 === 0) { put(-door * 0.5, 0, 0.4, 1.7, 0.45, 0.5, '#6b4a2f'); put(-door * 0.5, 0.45, 0.4, 1.7, 0.08, 0.5, '#8a6440'); } else for (let i = 0; i < 3; i += 1) { const a = -door * 0.75 + i * 0.7; const [x, y, z] = toWorld(h, [a, 0, 0.42]); turn(x, y, z, [[0.17, 0], [0.24, 0.36]], 8, () => ['#8a5540']); bush(turn, x, 0.32, z, 0.34, ['#5f8238', '#a04a64', '#54782f'][(h.seed + i) % 3]); }
        }
        if (h.use === 1) {
            const n = 8;
            const tones = [['#a02e28', '#c4bcab'], ['#2f6b4a', '#c4bcab'], ['#d08a1f', '#c8bea4'], ['#2f4f86', '#c4bcab']][h.seed % 4];
            for (let i = 0; i < n; i += 1) {
                const [a0, a1] = [mix(-h.w / 2 + 0.3, h.w / 2 - 0.3, i / n), mix(-h.w / 2 + 0.3, h.w / 2 - 0.3, (i + 1) / n)];
                quad(toWorld(h, [a0, 2.55, 1.6]), toWorld(h, [a1, 2.55, 1.6]), toWorld(h, [a1, 3.15, 0.05]), toWorld(h, [a0, 3.15, 0.05]), tones[i % 2], 41);
                quad(toWorld(h, [a0, 2.3, 1.6]), toWorld(h, [a1, 2.3, 1.6]), toWorld(h, [a1, 2.55, 1.6]), toWorld(h, [a0, 2.55, 1.6]), tones[i % 2], 41);
            }
            // Ящики с товаром
            for (let i = 0; i < 4; i += 1) { put(-h.w / 2 + 1 + i * 1.15, 0, 1, 0.95, 0.62, 0.7, '#8a6440'); put(-h.w / 2 + 1 + i * 1.15, 0.62, 1, 0.8, 0.16, 0.56, ['#b8842a', '#9a3a30', '#6f8a3c', '#c8b884'][(i + h.seed) % 4]); }
        }
    });
    box(0, -30, 0, 0.01, 0.01, 0.01, '#000000');
    return done();
}

/** Какой участок канала (по s) лежит в карте рядов. */
export const ROWS_AT = { from: -40, long: 320 };
/** Оба берега одной картой: цвет дома и высота его фронтона. По ней считают тени и отражения. */
export function rowsTexture(plan, n = 1024) {
    const data = new Float32Array(n * 2 * 4);
    const c = new THREE.Color();
    plan.filter((h) => Math.abs(h.off) === FRONT).forEach((h) => {
        const half = (h.w / 2) * (h.s > BEND.s ? stretch(h.off) : 1);
        const px = (s) => ((s - ROWS_AT.from) / ROWS_AT.long) * n;
        c.set(h.tone);
        for (let i = Math.max(0, Math.round(px(h.s - half))); i < Math.min(n, Math.round(px(h.s + half))); i += 1) data.set([c.r, c.g, c.b, h.eaves + h.rise * 0.6 + (h.gable === 'flat' ? 1.2 : 0)], ((h.off > 0 ? 0 : n) + i) * 4);
    });
    const half = new Uint16Array(data.length);
    data.forEach((v, i) => { half[i] = THREE.DataUtils.toHalfFloat(v); });
    const tex = new THREE.DataTexture(half, n, 2, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

// ─── Университет, дворец правосудия, башня ──────────────────────────────────

const inner = (b) => (a, y, d) => toWorld(lot(b.s, FRONT, -1), [a, y, d]);
/** Где стоит глобус на фронтоне. */
export const GLOBE = { ...lot(UNI.s, FRONT, -1), y: UNI.h + 5.6 };

/** Колонны, фронтоны, лестницы, купол — в мировых координатах. */
export function stoneGeometry() {
    const { quad, turn, beam, done } = packer();
    const [white, shade] = ['#c8bfab', '#a09784'];
    [UNI, COURT].forEach((b, k) => {
        const P = inner(b);
        const slab = (a, y, d, w, h, t, tone, g) => {
            const Q = (i, j, m) => P(a + (i * w) / 2, y + j * h, d + (m * t) / 2);
            quad(Q(-1, 0, 1), Q(1, 0, 1), Q(1, 1, 1), Q(-1, 1, 1), tone, g);
            quad(Q(1, 0, 1), Q(1, 0, -1), Q(1, 1, -1), Q(1, 1, 1), tone, g);
            quad(Q(-1, 0, -1), Q(-1, 0, 1), Q(-1, 1, 1), Q(-1, 1, -1), tone, g);
            quad(Q(-1, 1, 1), Q(1, 1, 1), Q(1, 1, -1), Q(-1, 1, -1), tone, g);
            quad(Q(-1, 0, -1), Q(1, 0, -1), Q(1, 0, 1), Q(-1, 0, 1), tone, g);
        };
        const half = k ? 8.4 : 5.4;
        const n = k ? 6 : 4;
        const out = k ? 2.3 : 0.7;
        const base = k ? 1.6 : 0.5;
        const h = b.h - base - 1.6;
        // Лестница, колонны, антаблемент, фронтон
        for (let i = 0; i < (k ? 6 : 2); i += 1) slab(0, 0, out + 0.6 + (k ? 5 - i : 1 - i) * 0.32, half * 2 + 1.2, 0.27 * (i + 1), 0.7 + (k ? 0 : 0.2), shade);
        if (k) slab(0, 0, out * 0.5, half * 2 + 1, base, out + 0.8, shade);
        for (let i = 0; i < n; i += 1) {
            const a = mix(-half + 0.6, half - 0.6, i / (n - 1));
            const [x, , z] = P(a, 0, out);
            turn(x, base, z, [[0.72, 0], [0.72, 0.25], [0.56, 0.35], [0.5, h * 0.5], [0.44, h - 0.7], [0.72, h - 0.3], [0.74, h]], 12, () => [white]);
        }
        slab(0, b.h - 1.6, out * 0.5 + 0.1, half * 2 + 0.9, 1.7, out + 1.3, white);
        const [y0, y1, d] = [b.h + 0.1, b.h + (k ? 4 : 3), out + 0.8];
        const front = (pts, tone) => { for (let i = 1; i < pts.length - 1; i += 1) quad(P(...pts[0]), P(...pts[i]), P(...pts[i + 1]), P(...pts[i + 1]), tone); };
        front([[-half - 0.5, y0, d], [half + 0.5, y0, d], [0, y1, d]], white);
        front([[-half + 1, y0 + 0.4, d + 0.02], [half - 1, y0 + 0.4, d + 0.02], [0, y1 - 0.7, d + 0.02]], k ? '#c7b58c' : '#a8b4b0');
        [-1, 1].forEach((s) => { const e = [[s * (half + 0.5), y0, d], [s * (half + 0.5), y0, -2], [0, y1, -2], [0, y1, d]].map((p) => P(...p)); quad(...(s > 0 ? e : e.reverse()), '#7c8488'); });
        // Рельеф фронтона: фигуры намечены
        for (let i = -4; i <= 4; i += 1) { const t = 1 - Math.abs(i) / 5; const [x, y, z] = P(i * half * 0.16, y0 + 0.45, d + 0.1); turn(x, y, z, [[0.24, 0], [0.3, 0.4 * t + 0.1], [0.2, 0.9 * t + 0.1], [0.001, 1.3 * t + 0.1]], 6, () => [k ? '#e8d9b0' : white]); }
        // Углы: пилястры и урны
        [-1, 1].forEach((s) => { slab(s * (b.half - 0.5), 0, 0.12, 1, b.h - 0.4, 0.3, white); const [x, y, z] = P(s * (b.half - 0.6), b.h + 0.4, -0.2); turn(x, y, z, [[0.5, 0], [0.3, 0.3], [0.6, 0.9], [0.5, 1.2], [0.2, 1.4], [0.001, 1.8]], 8, () => [white]); });
    });
    // Купол обсерватории за фронтоном университета
    const [dx, , dz] = inner(UNI)(7.5, 0, -8);
    turn(dx, UNI.h + 1.5, dz, [[3.6, 0], [3.6, 2.6], [3.8, 2.7], [3.58, 2.72]], 20, () => ['#d8d2c0']);
    turn(dx, UNI.h + 4.2, dz, [[3.6, 0], [3.4, 1.2], [2.6, 2.5], [1.4, 3.3], [0.001, 3.6]], 20, (j, i) => [i === 9 || i === 10 ? '#141a1e' : '#6fa392']);
    beam([dx, UNI.h + 5.6, dz], [dx - 3.6, UNI.h + 8.6, dz + 1.6], 0.42, '#c9a04a');
    // Подставка глобуса
    const [gx, , gz] = inner(UNI)(0, 0, 0.3);
    turn(gx, UNI.h + 2.6, gz, [[1.1, 0], [0.7, 0.4], [0.5, 1], [0.8, 1.3]], 10, () => ['#c9a04a']);
    // Флаги перед дворцом
    [-10.6, 10.6].forEach((a) => {
        const P = inner(COURT);
        beam(P(a, 0, 3), P(a, 12, 3), 0.09, '#e8e6e0');
        ['#ae1c28', '#ffffff', '#21468b'].forEach((tone, i) => { for (let j = 0; j < 4; j += 1) quad(P(a + j * 0.95, 10.9 - i * 0.75, 3), P(a + (j + 1) * 0.95, 10.9 - i * 0.75, 3), P(a + (j + 1) * 0.95, 11.65 - i * 0.75, 3), P(a + j * 0.95, 11.65 - i * 0.75, 3), tone, 45); });
    });
    return done();
}
/** Глобус радиусом 1.9: суша, океан, латунное кольцо. Середина в нуле. */
export function globeGeometry() {
    const { turn, skin, done } = packer();
    const [n, m] = [26, 52];
    turn(0, 0, 0, Array.from({ length: n + 1 }, (_, i) => { const t = (i / n - 0.5) * Math.PI; return [Math.max(0.001, Math.cos(t) * 1.9), Math.sin(t) * 1.9]; }), m, (j, i) => {
        const [t, a] = [((j + 0.5) / n - 0.5) * Math.PI, (i / m) * Math.PI * 2];
        const land = fbm(Math.cos(a) * Math.cos(t) * 1.5 + 4, Math.sin(a) * Math.cos(t) * 1.5 + t * 1.3 + 7, 3, 11);
        return [Math.abs(t) > 1.25 ? '#eef2f2' : land > 0.03 ? '#c79a3a' : '#2d6c9c'];
    });
    const arc = [[2.05, -0.07], [2.2, -0.07], [2.2, 0.07], [2.05, 0.07]];
    skin(Array.from({ length: 25 }, (_, i) => { const t = (i / 24) * Math.PI * 2; return arc.map(([r, z]) => [Math.cos(t) * r, Math.sin(t) * r, z]); }), () => ['#d9ad4c']);
    return done();
}
/** Черепаха, на которой держится плоская Земля. */
export function turtleGeometry() {
    const { turn, box, skin, done } = packer();
    turn(0, 0.35, 0, [[1.5, 0], [1.5, 0.15], [1.1, 0.75], [0.001, 1.05]], 12, (j, i) => [(i + j) % 2 ? '#4f6b34' : '#6d8740']);
    turn(0, 0.2, 0, [[0.001, 0], [1.4, 0.05], [1.5, 0.15]], 12, () => ['#b8a86a']);
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => box(a * 1.1, 0, b * 1, 0.55, 0.35, 0.4, '#8a9a58'));
    skin([[1.4, 0.24], [1.8, 0.28], [2.15, 0.2], [2.3, 0.01]].map(([x, r]) => Array.from({ length: 8 }, (_, i) => { const t = -(i / 8) * Math.PI * 2; return [x, 0.62 + Math.sin(t) * r, Math.cos(t) * r]; })), () => ['#8a9a58']);
    return done();
}
/** Правосудие с весами на вершине фронтона: чаши отдельно, их качает scalesGeometry. */
export const JUSTICE = { ...lot(COURT.s, FRONT, -1), y: COURT.h + 4 };
export function justiceGeometry() {
    const { turn, beam, done } = packer();
    const gold = '#d8a93c';
    turn(0, 0, 0, [[0.9, 0], [0.7, 0.3], [0.62, 0.5]], 10, () => ['#e4ddcb']);
    turn(0, 0.5, 0, [[0.62, 0], [0.42, 1.4], [0.34, 1.9], [0.5, 2.5], [0.3, 2.8], [0.13, 2.9], [0.24, 3.1], [0.22, 3.35], [0.001, 3.5]], 10, () => [gold]);
    beam([-0.4, 2.8, 0], [-1.3, 1.4, 0.5], 0.09, gold);
    beam([-1.3, 1.4, 0.5], [-1.3, -0.3, 0.6], 0.06, '#e8e2d0');
    beam([0.4, 2.9, 0], [0.9, 4.2, 0.2], 0.09, gold);
    return done();
}
export function scalesGeometry() {
    const { turn, beam, done } = packer();
    const gold = '#e6bb4e';
    beam([-1.5, 0, 0], [1.5, 0, 0], 0.07, gold);
    [-1.5, 1.5].forEach((x) => { [-0.4, 0.4].forEach((d) => beam([x, 0, 0], [x + d, -1.2, 0], 0.025, gold)); turn(x, -1.4, 0, [[0.001, 0], [0.4, 0.06], [0.6, 0.24]], 10, () => [gold]); });
    return done();
}

/** Западная башня: кирпич, белые ярусы, часы и синяя корона; рядом неф. */
export function towerGeometry() {
    const { box, turn, beam, quad, done } = packer();
    const p = at(TOWER.s, TOWER.off);
    const [x, z] = [p.x, p.z];
    const [brick, white, lead] = ['#8b4a36', '#e2dac6', '#5f7f8c'];
    box(x, 0, z, 9.4, 26, 9.4, brick);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(x + a * 4.5, 0, z + b * 4.5, 1, 26, 1, white));
    [8, 17].forEach((y) => [0, 1, 2, 3].forEach((k) => { const [a, b] = [[0, 1], [1, 0], [0, -1], [-1, 0]][k]; box(x + a * 4.72, y, z + b * 4.72, a ? 0.1 : 1.8, 5, a ? 1.8 : 0.1, '#1d2226'); box(x + a * 4.7, y - 0.4, z + b * 4.7, a ? 0.3 : 2.6, 0.4, a ? 2.6 : 0.3, white); }));
    box(x, 26, z, 10.8, 0.9, 10.8, white);
    box(x, 26.9, z, 8, 9, 8, white);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => turn(x + a * 4.4, 26.9, z + b * 4.4, [[0.6, 0], [0.4, 0.8], [0.7, 1.7], [0.001, 2.6]], 8, () => [white]));
    // Часы на все стороны
    [[0, 1], [1, 0], [0, -1], [-1, 0]].forEach(([a, b]) => {
        const N = 18;
        const at3 = (t, r, d) => [x + a * d + b * Math.cos(t) * r, 31.6 + Math.sin(t) * r, z + b * d - a * Math.cos(t) * r];
        const ringOf = (r0, r1, tone, d) => { for (let i = 0; i < N; i += 1) { const [t, u] = [(i / N) * 6.2832, ((i + 1) / N) * 6.2832]; quad(at3(t, r1, d), at3(u, r1, d), at3(u, r0, d), at3(t, r0, d), tone, tone === '#1f3f7a' ? 0 : 0.25); } };
        ringOf(0, 2.5, '#1f3f7a', 4.06);
        ringOf(2.1, 2.7, '#d8a93c', 4.1);
        beam(at3(1.2, 0, 4.16), at3(1.2, 1.9, 4.16), 0.1, '#e8c060', 0.3);
        beam(at3(2.7, 0, 4.16), at3(2.7, 1.4, 4.16), 0.12, '#e8c060', 0.3);
    });
    box(x, 35.9, z, 9, 0.7, 9, white);
    turn(x, 36.6, z, [[3.5, 0], [3.5, 5.6], [4, 5.8], [4, 6.2]], 8, (j, i) => [j ? white : i % 2 ? white : lead]);
    turn(x, 42.8, z, [[2.7, 0], [2.7, 4.2], [3.1, 4.4], [3, 4.8]], 8, (j, i) => [j ? white : i % 2 ? white : lead]);
    // Императорская корона: синяя с золотом
    turn(x, 47.6, z, [[2, 0], [2.7, 1], [2.9, 2], [2.4, 3], [1.4, 3.7], [0.5, 4.1], [0.4, 4.8], [0.001, 5]], 14, (j, i) => [j === 0 || i % 4 === 0 ? '#d8a93c' : '#2a5fb0']);
    beam([x, 52.4, z], [x, 56, z], 0.09, '#d8a93c');
    turn(x, 53.6, z, [[0.001, 0], [0.42, 0.42], [0.001, 0.84]], 8, () => ['#e6bb4e']);
    // Неф уходит вдоль кольца
    const n = at(TOWER.s + 24, TOWER.off - 1);
    const at2 = (a, y, b) => toWorld({ x: n.x, z: n.z, turn: n.turn - Math.PI / 2 }, [a, y, b]);
    quad(at2(-18, 0, 6), at2(18, 0, 6), at2(18, 11, 6), at2(-18, 11, 6), brick);
    quad(at2(18, 0, -6), at2(-18, 0, -6), at2(-18, 11, -6), at2(18, 11, -6), brick);
    quad(at2(-18, 11, 6.4), at2(18, 11, 6.4), at2(18, 18, 0), at2(-18, 18, 0), '#6a737c');
    quad(at2(18, 11, -6.4), at2(-18, 11, -6.4), at2(-18, 18, 0), at2(18, 18, 0), '#6a737c');
    [-18, 18].forEach((a) => { const e = [at2(a, 0, 6), at2(a, 0, -6), at2(a, 11, -6), at2(a, 11, 6)]; quad(...(a > 0 ? e : e.reverse()), brick); const g = [at2(a, 11, 6), at2(a, 11, -6), at2(a, 18, 0), at2(a, 18, 0)]; quad(...(a > 0 ? g : [g[1], g[0], g[2], g[3]]), brick); });
    for (let i = -2; i <= 2; i += 1) quad(at2(i * 6.8 - 1.1, 3, 6.06), at2(i * 6.8 + 1.1, 3, 6.06), at2(i * 6.8 + 1.1, 9.4, 6.06), at2(i * 6.8 - 1.1, 9.4, 6.06), '#25303a');
    return done();
}

// ─── Набережные и мосты ─────────────────────────────────────────────────────

/** Сетка по дуге: rows — off с шагом, y(off, s) — высота. Обход лицом вверх. */
/** open — какие полосы (по середине) не закрывать. */
function sheet(rows, from, to, steps, height, open = () => false) {
    const [position, normal, index] = [[], [], []];
    const n = rows.length;
    for (let j = 0; j <= steps; j += 1) {
        const s = mix(from, to, j / steps);
        rows.forEach((off, i) => {
            const p = at(s, off);
            const y = height(off, s);
            position.push(p.x, y, p.z);
            const [a, b] = [rows[Math.max(0, i - 1)], rows[Math.min(n - 1, i + 1)]];
            const slope = (height(b, s) - height(a, s)) / (b - a);
            const k = Math.hypot(1, slope);
            normal.push((-slope * Math.cos(p.turn)) / k, 1 / k, (slope * Math.sin(p.turn)) / k);
            if (i < n - 1 && j < steps && !open((off + rows[i + 1]) / 2)) { const v = j * n + i; index.push(v, v + 1, v + n + 1, v, v + n + 1, v + n); }
        });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setIndex(index);
    return geo;
}
/** Земля города и польдера: над каналами её нет, дамба с проёмом — отдельно. */
export function groundGeometry(detail) {
    const rows = [-159, -140, -120, -100, -80, -64, -44, -20, -11, 0, 11, 20, 44, 64, 80, 100, 108, 112, 116, 130, 150, 172];
    return sheet(rows, -90, 440, detail ? 220 : 110, (off) => { const p = at(100, off); return groundAt(p.x, p.z); }, inCanal);
}
/** Где кольцо замыкается: дальше полукруга каналы не идут. */
const ROUND = [-110, BEND.s + BEND.r * Math.PI];
/**
 * Вода в плоскости зеркала, поставленной в position: [в берегах, разлив]. В
 * берегах она только в каналах и в канавах польдера, в разлив — всюду до гребня дамбы.
 */
export function waterGeometry([px, , pz], detail) {
    const steps = detail ? 260 : 130;
    const flat = () => 0;
    const ditches = [];
    for (let s = Math.ceil(ROUND[0] / 34) * 34 + 17; s < ROUND[1] - 1; s += 34) ditches.push(sheet([120, 144, 168], s - 0.95, s + 0.95, 1, flat));
    const banks = [[-HALF - 0.1, HALF + 0.1], ...RINGS.map(([a, b]) => [a - 0.1, b + 0.1]), [169, 171.5]].map((rows) => sheet(rows, ...ROUND, steps, flat));
    const crest = DIKE.top[0] + 1;
    const yard = new THREE.PlaneGeometry(360 + crest - px, 122).rotateX(-Math.PI / 2).translate((crest - 360 + px) / 2, 0, CENTER[1] + 61);
    return [[...banks, ...ditches], [sheet([-BEND.r, 0, crest], BEND.s, ROUND[1], steps, flat), yard]].map((parts) => {
        const position = [];
        parts.forEach((g) => {
            const { array } = g.attributes.position;
            g.index.array.forEach((v) => position.push(array[v * 3] - px, pz - array[v * 3 + 2], 0));
            g.dispose();
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
        return geo;
    });
}
const ARC = (t) => BEND.s + t * BEND.r;
/** Дамба кольцом. part: 0 — всё, кроме проёма, 1 — сам проём. */
export function dikeGeometry(part) {
    const { quad, done } = packer();
    const d = DIKE;
    const line = [[d.toe - 3, d.low], [d.toe, d.low], [d.top[0], d.h], [d.top[1], d.h], [d.sea, WATER.sea - 1.5]];
    const [a, b] = [ARC(d.gap - d.half), ARC(d.gap + d.half)];
    const run = (from, to, n) => {
        for (let j = 0; j < n; j += 1) {
            const [s, t] = [mix(from, to, j / n), mix(from, to, (j + 1) / n)];
            line.slice(0, -1).forEach(([off, y], i) => {
                const [o2, y2] = line[i + 1];
                const P = (v, o, h) => { const p = at(v, o); return [p.x, h, p.z]; };
                quad(P(s, off, y), P(s, o2, y2), P(t, o2, y2), P(t, off, y), ['#5f7d38', '#6b8a3e', '#8d8a80', '#6f7478'][i]);
            });
        }
    };
    if (part) run(a, b, 4);
    else { run(-90, a, 60); run(b, 440, 46); }
    // Торцы проёма: рваная земля
    if (!part) [[a, 1], [b, -1]].forEach(([s, k]) => { const pts = line.slice(1).map(([o, y]) => { const p = at(s, o); return [p.x, y, p.z]; }); const foot = line.slice(1).map(([o]) => { const p = at(s, o); return [p.x, d.low - 1, p.z]; }); for (let i = 0; i < pts.length - 1; i += 1) quad(...(k > 0 ? [foot[i + 1], foot[i], pts[i], pts[i + 1]] : [foot[i], foot[i + 1], pts[i + 1], pts[i]]), '#5a4632'); });
    return done();
}
/** Море за дамбой: кольцо до самого горизонта. */
export const seaGeometry = () => sheet([DIKE.sea - 4, 260, 420, 800, 1240], -200, 520, 90, () => WATER.sea);
/** Вода, которая рвётся в проём: язык от моря до польдера. v — вдоль потока. */
export function breachGeometry() {
    const rows = 14;
    const cols = 12;
    const [position, uv, index] = [[], [], []];
    for (let j = 0; j <= rows; j += 1) {
        const v = j / rows;
        const off = mix(DIKE.sea, DIKE.toe - 34, v);
        const y = mix(WATER.sea + 0.3, DIKE.low + 1.4, ramp(0.12, 0.62, v)) + 1.1 * Math.exp(-(((v - 0.68) / 0.1) ** 2));
        for (let i = 0; i <= cols; i += 1) {
            const u = i / cols;
            const wide = DIKE.half * (0.96 + 1.5 * ramp(0.5, 1, v));
            const p = at(ARC(DIKE.gap + mix(-wide, wide, u)), off);
            position.push(p.x, y, p.z);
            uv.push(u, v);
            if (i < cols && j < rows) { const a = j * (cols + 1) + i; index.push(a, a + cols + 1, a + cols + 2, a, a + cols + 2, a + 1); }
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return geo;
}

/** Стенки каналов: [off, куда смотрит]. aGlow не нужен — красит шейдер земли. */
export function wallsGeometry() {
    const { quad, done } = packer();
    [[HALF, -1], [-HALF, 1], [64, 1], [80, -1], [-64, -1], [-80, 1]].forEach(([off, face]) => {
        const n = Math.abs(off) === HALF ? 90 : 50;
        for (let j = 0; j < n; j += 1) {
            const [p, q] = [at(mix(-90, 330, j / n), off), at(mix(-90, 330, (j + 1) / n), off)];
            const e = [[p.x, -4.5, p.z], [q.x, -4.5, q.z], [q.x, 0, q.z], [p.x, 0, p.z]];
            quad(...(face < 0 ? [e[1], e[0], e[3], e[2]] : e), '#6b4a3a');
        }
    });
    return done();
}
/** Каналы, засыпанные под стоянки. */
export function fillGeometry() {
    const strips = [[-HALF, HALF], ...RINGS].map(([a, b]) => sheet([a, (a + b) / 2, b], -90, 330, 90, () => -0.03));
    const geo = new THREE.BufferGeometry();
    const [position, normal] = [[], []];
    strips.forEach((g) => { const p = g.toNonIndexed(); position.push(...p.attributes.position.array); normal.push(...p.attributes.normal.array); p.dispose(); g.dispose(); });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    return geo;
}

const IRON = '#1d2a26';
/** Мост перед камерой: три арки, каменная кромка, решётка, фонари. */
export function bridgeGeometry() {
    const { quad, beam, box, turn, done } = packer();
    const { z, half, reach } = BRIDGE;
    const n = 30;
    const X = (i) => mix(-reach, reach, i / n);
    // Свод: где под точкой x пусто
    const arch = (x) => { const k = [[0, 4.7, 2.35], [-8, 2.4, 1.5], [8, 2.4, 1.5]].find(([c, r]) => Math.abs(x - c) < r); return k ? WATER.usual + k[2] * Math.sqrt(1 - ((x - k[0]) / k[1]) ** 2) : -4.5; };
    for (let i = 0; i < n; i += 1) {
        const [a, b] = [X(i), X(i + 1)];
        const [ya, yb] = [deckAt(a), deckAt(b)];
        // Мостовая с тёмными колеями посередине
        [[-half, -2.6, '#8f8478'], [-2.6, 2.6, '#6f5148'], [2.6, half, '#8f8478']].forEach(([p, q, tone]) => quad([a, ya + 0.02, z + q], [b, yb + 0.02, z + q], [b, yb + 0.02, z + p], [a, ya + 0.02, z + p], tone));
        if (Math.abs(a + b) / 2 > HALF + 0.01) continue;
        for (let k = 0; k < 4; k += 1) {
            const [p, q] = [mix(a, b, k / 4), mix(a, b, (k + 1) / 4)];
            const [lp, lq] = [arch(p), arch(q)];
            const [hp, hq] = [deckAt(p) - 0.28, deckAt(q) - 0.28];
            [-1, 1].forEach((s) => {
                const f = z + s * (half + 0.12);
                const e = [[p, lp, f], [q, lq, f], [q, hq, f], [p, hp, f]];
                quad(...(s > 0 ? e : [e[1], e[0], e[3], e[2]]), '#6d3e30');
                // Белый камень: кромка настила сверху и сбоку, дуга свода
                const top = [[p, hp + 0.32, z + s * half], [q, hq + 0.32, z + s * half], [q, hq + 0.32, f + s * 0.1], [p, hp + 0.32, f + s * 0.1]];
                quad(...(s > 0 ? [top[3], top[2], top[1], top[0]] : top), '#d6cdb8');
                const g = [[p, hp, f + s * 0.1], [q, hq, f + s * 0.1], [q, hq + 0.32, f + s * 0.1], [p, hp + 0.32, f + s * 0.1]];
                quad(...(s > 0 ? g : [g[1], g[0], g[3], g[2]]), '#d6cdb8');
                if (lp > -4 && lq > -4) { const w = [[p, lp, f + s * 0.05], [q, lq, f + s * 0.05], [q, lq + 0.3, f + s * 0.05], [p, lp + 0.3, f + s * 0.05]]; quad(...(s > 0 ? w : [w[1], w[0], w[3], w[2]]), '#d6cdb8'); }
            });
            if (lp > -4 && lq > -4) quad([p, lp, z - half], [q, lq, z - half], [q, lq, z + half], [p, lp, z + half], '#3d2a24');
        }
    }
    [-1, 1].forEach((s) => {
        const f = z + s * half;
        for (let i = 0; i < 24; i += 1) {
            const [a, b] = [mix(-12, 12, i / 24), mix(-12, 12, (i + 1) / 24)];
            [0.16, 1.05].forEach((h) => beam([a, deckAt(a) + h, f], [b, deckAt(b) + h, f], h > 1 ? 0.045 : 0.025, IRON));
            [0, 0.5].forEach((k) => { const x = mix(a, b, k); beam([x, deckAt(x), f], [x, deckAt(x) + 1.05, f], k ? 0.014 : 0.03, IRON); });
            beam([a, deckAt(a) + 0.2, f], [b, deckAt(b) + 1, f], 0.012, IRON);
        }
        // Ящики с тюльпанами на решётке
        [-8.6, -2.9, 2.9, 8.6].forEach((x, k) => {
            box(x, deckAt(x) + 0.62, f + s * 0.24, 2.1, 0.32, 0.36, '#3a4a3e');
            for (let i = 0; i < 26; i += 1) { const [u, v] = [(i * 0.618) % 1, (i * 0.381) % 1]; const [px, pz, py] = [x - 0.95 + u * 1.9, f + s * (0.1 + v * 0.28), deckAt(x) + 0.94]; box(px, py, pz, 0.05, 0.14, 0.05, '#4d8a34'); box(px, py + 0.13, pz, 0.13, 0.15, 0.13, [['#e02a2a', '#ff5a3a'], ['#ffb81f', '#ffd84a'], ['#e0418a', '#ff86b8'], ['#8a3ac8', '#f2efe6']][k][i % 2]); }
        });
        [-12.6, 12.6].forEach((x) => lampAt(beam, box, turn, x, deckAt(x), f));
    });
    return done();
}
/** Фонарь с короной: столб, стеклянный шестигранник, крышка. */
function lampAt(beam, box, turn, x, y, z) {
    turn(x, y, z, [[0.2, 0], [0.16, 0.5], [0.07, 0.7], [0.055, 3.2], [0.12, 3.3]], 8, () => [IRON]);
    turn(x, y + 3.3, z, [[0.14, 0], [0.26, 0.62]], 6, () => ['#ffe6b0', 0.8]);
    turn(x, y + 3.92, z, [[0.32, 0], [0.2, 0.16], [0.07, 0.24], [0.001, 0.4]], 6, () => [IRON]);
}
/** Места фонарей на набережных. */
export const LAMPS = [24, 46, 70, 100, 132, 160].flatMap((s) => [-1, 1].map((k) => [s + (k > 0 ? 6 : 0), k * 12]));

/** Белый разводной мост: ворота-виселицы, коромысла, цепи. */
export function drawbridgeGeometry() {
    const { quad, beam, done } = packer();
    const p = at(DRAW, 0);
    const P = (a, y, b) => toWorld(p, [a, y, b]);
    const white = '#efece2';
    const deck = (x) => 1.1 * (1 - (x / 15) ** 2);
    for (let i = 0; i < 16; i += 1) { const [a, b] = [mix(-15, 15, i / 16), mix(-15, 15, (i + 1) / 16)]; quad(P(a, deck(a), 2.4), P(b, deck(b), 2.4), P(b, deck(b), -2.4), P(a, deck(a), -2.4), '#7a6248'); [-1, 1].forEach((s) => { const e = [P(a, deck(a) - 0.5, s * 2.45), P(b, deck(b) - 0.5, s * 2.45), P(b, deck(b), s * 2.45), P(a, deck(a), s * 2.45)]; quad(...(s > 0 ? e : [e[1], e[0], e[3], e[2]]), white); beam(P(a, deck(a) + 1, s * 2.4), P(b, deck(b) + 1, s * 2.4), 0.07, white); beam(P(a, deck(a), s * 2.4), P(a, deck(a) + 1, s * 2.4), 0.05, white); }); }
    [-5.6, 5.6].forEach((x) => {
        const k = Math.sign(x);
        [-2.4, 2.4].forEach((b) => {
            beam(P(x, -3, b), P(x, 9.2, b), 0.26, white);
            // Коромысло: одним концом над серединой пролёта, другим над берегом
            beam(P(x - k * 5.4, 9.3, b), P(x + k * 6.4, 8.5, b), 0.17, white);
            beam(P(x - k * 5.3, 9.2, b), P(x - k * 5.3, deck(0.3), b), 0.035, '#c9c5ba');
            beam(P(x + k * 1.6, 2, b), P(x, 5, b), 0.14, white);
        });
        beam(P(x, 9.2, -2.9), P(x, 9.2, 2.9), 0.3, white);
        beam(P(x + k * 6.2, 8.5, -2.5), P(x + k * 6.2, 8.5, 2.5), 0.34, '#d8d4c8');
        [-1, 1].forEach((s) => beam(P(x, 7.4, s * 2.4), P(x, 9.1, s * 0.9), 0.1, white));
        [-8.4, 8.4].forEach((d) => beam(P(d, -3.5, 0), P(d, 0.4, 0), 0.8, '#5a4a3c'));
    });
    return done();
}

/** Фонари, кнехты, деревянные сваи, навес кафе и книжные лотки — всё мелкое у воды. */
export const CAFE = { s: 11, off: -17.7 };
export const STALLS = [-9, -3, 3].map((d) => ({ ...lot(UNI.s + d, 12.9, 1), s: UNI.s + d }));
export function propsGeometry() {
    const { quad, box, beam, turn, done } = packer();
    LAMPS.forEach(([s, off]) => { const p = at(s, off); lampAt(beam, box, turn, p.x, 0, p.z); });
    for (let s = -30; s < 150; s += 7) [-1, 1].forEach((k) => { const p = at(s, k * 11.5); turn(p.x, 0, p.z, [[0.11, 0], [0.09, 0.5], [0.13, 0.62], [0.001, 0.72]], 7, () => ['#7a2f26']); });
    [18, 34, 58, 82, 106].forEach((s) => [-1, 1].forEach((k) => { const p = at(s + k * 3, k * 6.2); [0, 0.28].forEach((d) => beam([p.x + d, -4, p.z], [p.x + d * 0.6, 0.5 - d, p.z + d], 0.14, '#4a3a2c')); }));
    // Кафе: столики и зонты
    for (let i = 0; i < 6; i += 1) {
        const p = at(CAFE.s + (i - 2.5) * 2.5, CAFE.off);
        turn(p.x, 0, p.z, [[0.24, 0], [0.04, 0.05], [0.04, 0.7], [0.42, 0.72], [0.001, 0.76]], 10, () => ['#8a6440']);
        if (i % 2 === 0) { beam([p.x, 0.7, p.z], [p.x, 2.6, p.z], 0.03, '#e8e2d0'); turn(p.x, 2.2, p.z, [[1.5, 0], [0.001, 0.62]], 8, (j, k) => [k % 2 ? '#c8362c' : '#f2ead8', 41]); }
        [-0.75, 0.75].forEach((d) => { box(p.x + d, 0.42, p.z, 0.42, 0.05, 0.42, '#3a2f28'); box(p.x + d * 1.25, 0.42, p.z, 0.05, 0.5, 0.42, '#3a2f28'); [-0.16, 0.16].forEach((e) => box(p.x + d + e, 0, p.z + e, 0.04, 0.42, 0.04, '#3a2f28')); });
    }
    box(0, -30, 0, 0.01, 0.01, 0.01, '#000');
    quad([0, -30, 0], [0.01, -30, 0], [0.01, -30, 0.01], [0, -30, 0.01], '#000');
    return done();
}
/** Книжный лоток в своих координатах, лицом к +z. */
export function stallGeometry() {
    const { box, quad, beam, done } = packer();
    const rand = seededRandom(0xb00c);
    box(0, 0, 0, 3.6, 0.8, 1.2, '#5a4030');
    [[-1.8, -0.6], [1.8, -0.6], [-1.8, 0.6], [1.8, 0.6]].forEach(([x, z]) => beam([x, 0, z], [x, 2.6, z], 0.045, '#d8d2c0'));
    for (let i = 0; i < 6; i += 1) { const a = -1.95 + i * 0.65; quad([a, 2.5, 0.95], [a + 0.65, 2.5, 0.95], [a + 0.65, 2.9, -0.7], [a, 2.9, -0.7], i % 2 ? '#2f4f86' : '#eee6d4', 41); }
    const tones = ['#8a2f2a', '#2f5a86', '#c9a04a', '#3f6f4a', '#e8dfc8', '#5a3a6a', '#d0703a', '#2a2f38'];
    for (let row = 0; row < 3; row += 1) for (let x = -1.65; x < 1.6;) { const w = 0.07 + rand() * 0.09; const h = 0.24 + rand() * 0.14; box(x + w / 2, 0.8 + row * 0.1, 0.36 - row * 0.36, w * 0.92, h, 0.26, tones[Math.floor(rand() * 8)]); x += w; }
    return done();
}

// ─── Польдер ────────────────────────────────────────────────────────────────

/** Мельницы у подошвы дамбы качают воду наверх. */
export const MILLS = [[0.3, 156], [0.52, 160], [0.72, 155], [1.02, 158], [1.2, 154], [1.42, 158]].map(([t, off], i) => { const p = at(ARC(t), off); return { x: p.x, z: p.z, seed: (i * 0.37) % 1 }; });
export const MILL = { hub: 15.5, out: 3.4 };
export function millGeometry() {
    const { turn, box, beam, done } = packer();
    turn(0, 0, 0, [[4.4, 0], [4.2, 3.2], [4.3, 3.3]], 8, () => ['#8b4a36']);
    turn(0, 3.3, 0, [[5.6, 0], [5.6, 0.2], [3.9, 0.25]], 8, () => ['#d8d2c0']);
    turn(0, 3.5, 0, [[3.9, 0], [2.4, 10.4]], 8, () => ['#6b5f4c']);
    turn(0, 13.9, 0, [[2.7, 0], [2.8, 0.6], [2.3, 2.4], [1.2, 3.4], [0.001, 3.7]], 10, () => ['#3f3a33']);
    beam([0, MILL.hub, 0], [0, MILL.hub, MILL.out], 0.34, '#2a2622');
    [-1, 1].forEach((s) => { box(s * 2.6, 6.2, 2.4, 0.7, 1.1, 0.1, '#e8e2d0'); box(s * 1.4, 0, 4.15, 1, 2.2, 0.1, '#2f6b4a'); });
    [-1, 1].forEach((s) => beam([s * 1.6, 13.6, -2], [0, 3.6, -7], 0.12, '#d8d2c0'));
    return done();
}
export function sailsGeometry() {
    const { beam, quad, done } = packer();
    for (let k = 0; k < 4; k += 1) {
        const [c, s] = [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)];
        const P = (u, r, z) => [c * r - s * u, s * r + c * u, z];
        beam([0, 0, 0], P(0, 12.4, 0), 0.17, '#5a4a38');
        quad(P(0.1, 2.2, 0.12), P(0.1, 12, 0.12), P(2.1, 12, 0.3), P(2.1, 2.2, 0.3), '#d9c7a0');
        quad(P(2.1, 2.2, 0.3), P(2.1, 12, 0.3), P(0.1, 12, 0.12), P(0.1, 2.2, 0.12), '#b9a67f');
        for (let i = 0; i < 6; i += 1) beam(P(-0.7, 2.4 + i * 1.9, 0.14), P(2.2, 2.4 + i * 1.9, 0.34), 0.05, '#5a4a38');
    }
    return done();
}
/** Корова или овца издалека, головой к +x. */
export function cowGeometry() {
    const { box, done } = packer();
    box(0, 0.62, 0, 1.5, 0.72, 0.6, '#f2efe8');
    box(-0.32, 0.72, 0, 0.6, 0.64, 0.62, '#15151a');
    box(0.95, 0.95, 0, 0.5, 0.36, 0.32, '#15151a');
    box(1.18, 0.95, 0, 0.12, 0.24, 0.26, '#e8b8a8');
    [[-0.6, -0.2], [-0.6, 0.2], [0.55, -0.2], [0.55, 0.2]].forEach(([x, z]) => box(x, 0, z, 0.15, 0.65, 0.15, '#e8e4da'));
    return done();
}
export function planHerd() {
    const rand = seededRandom(0xc0);
    return Array.from({ length: 46 }, (_, i) => { const p = at(ARC(0.15 + rand() * 1.25), i % 3 ? 118 + rand() * 48 : 176 + rand() * 7); return { p: [p.x, groundAt(p.x, p.z), p.z], s: [1.25, 1.25, 1.25], r: rand() * 6.28, d: rand() }; });
}
/** Парусники и старый корабль за дамбой. y — уровень моря. */
export const SAILS = [[0.26, 250, 0.4], [0.44, 330, 1.2], [0.6, 236, 0.2], [0.68, 420, 0.9], [1.0, 262, 1.5], [1.12, 360, 0.6], [0.36, 520, 0.8], [0.8, 560, 1.1]].map(([t, off, r]) => { const p = at(ARC(t), off); return { p: [p.x, WATER.sea, p.z], r }; });
export function sailboatGeometry() {
    const { skin, quad, beam, done } = packer();
    skin([[-4, 0.7, 0.9], [0, 1, 0.8], [3, 0.7, 1], [5, 0.04, 1.3]].map(([x, k, y]) => [[x, y, 1.3 * k], [x, -0.2, 0.8 * k], [x, -0.2, -0.8 * k], [x, y, -1.3 * k]]), () => ['#24486e'], false);
    beam([0.6, 0.6, 0], [0.6, 13, 0], 0.09, '#d8d2c0');
    [1, -1].forEach((s) => { const a = [[0.3, 1.8, 0.02 * s], [-4.6, 1.8, 0.5], [0.3, 12.4, 0.02 * s], [0.3, 12.4, 0.02 * s]]; const b = [[1, 1.6, 0.02 * s], [4.8, 1.4, 0.4], [0.8, 11, 0.02 * s], [0.8, 11, 0.02 * s]]; quad(...(s > 0 ? [a[1], a[0], a[2], a[3]] : a), '#f4f0e4', 40); quad(...(s > 0 ? b : [b[1], b[0], b[2], b[3]]), '#f4f0e4', 40); });
    return done();
}
export const GALLEON = (() => { const p = at(ARC(0.52), 216); return { x: p.x, z: p.z, turn: p.turn + 1.9 }; })();
export function galleonGeometry() {
    const { skin, beam, quad, box, done } = packer();
    const hull = [[-13, 0.8, 6.4], [-9, 0.96, 4.6], [0, 1, 2.8], [8, 0.8, 3.4], [13, 0.1, 5]].map(([x, k, y]) => [[x, y, 3.6 * k], [x, 1, 3.9 * k], [x - 0.6, -1, 2.6 * k], [x - 0.6, -1, -2.6 * k], [x, 1, -3.9 * k], [x, y, -3.6 * k]]);
    skin(hull, (j, i) => [i === 0 || i === 4 ? '#8a5a30' : '#3a2a1e'], false);
    quad(hull[0][2], hull[0][1], hull[0][0], hull[0][5], '#c08a3a');
    quad(hull[0][3], hull[0][2], hull[0][5], hull[0][4], '#c08a3a');
    hull.slice(0, -1).forEach((a, j) => quad(a[0], hull[j + 1][0], hull[j + 1][5], a[5], '#a07a4a'));
    [[-7, 17], [0, 22], [7, 18]].forEach(([x, h], k) => {
        beam([x, 2, 0], [x, h, 0], 0.22, '#5a4028');
        [0.36, 0.62, 0.85].slice(0, k ? 3 : 2).forEach((t, i) => {
            const [y0, y1, w0, w1] = [h * t - 0.8, h * (t + 0.2), 5.4 - i * 1.2, 4.6 - i * 1.3];
            [1, -1].forEach((s) => { const e = [[x + 0.3, y0, w0], [x + 1.5, (y0 + y1) / 2, w0], [x + 0.3, y1, w1]]; const m = e.map(([a, b, c]) => [a, b, -c]); quad(...(s > 0 ? [e[0], m[0], m[1], e[1]] : [m[0], e[0], e[1], m[1]]), '#efe4c8', 40); quad(...(s > 0 ? [e[1], m[1], m[2], e[2]] : [m[1], e[1], e[2], m[2]]), '#efe4c8', 40); });
        });
        box(x - 0.9, h, 0, 1.8, 0.8, 0.05, ['#ae1c28', '#f08a1f', '#21468b'][k]);
    });
    beam([12, 4.8, 0], [18, 8, 0], 0.16, '#5a4028');
    return done();
}

// ─── Лодки ──────────────────────────────────────────────────────────────────

/** Обводы вдоль x, нос к +x: [x, доля полуширины, борт]. */
const hullOf = (skin, quad, list, w, tones, deck) => {
    const r = list.map(([x, k, y]) => [[x, y, w * k], [x - 0.1, -0.35, w * 0.86 * k], [x - 0.1, -0.35, -w * 0.86 * k], [x, y, -w * k]]);
    skin(r, (j, i) => [tones[i === 1 ? 1 : 0]], false);
    r.slice(0, -1).forEach((a, j) => quad(a[0], r[j + 1][0], r[j + 1][3], a[3], deck));
    quad(r[0][2], r[0][1], r[0][0], r[0][3], tones[0]);
};
/** Куст: приземистый шар из граней. */
const bush = (turn, x, y, z, r, tone) => turn(x, y, z, [[r * 0.62, 0], [r, r * 0.55], [r * 0.78, r * 1.2], [0.001, r * 1.5]], 7, (j, i) => [(i + j) % 3 ? tone : '#4a6b30']);
/** Сидящий человек по пояс: в лодке ног не видно. */
const sitter = (turn, x, y, z, tone, hair) => {
    turn(x, y, z, [[0.24, 0], [0.22, 0.4], [0.24, 0.62], [0.09, 0.74]], 7, () => [tone]);
    turn(x, y + 0.73, z, [[0.07, 0], [0.125, 0.12], [0.1, 0.24], [0.001, 0.29]], 7, (j) => [j > 1 ? hair : '#d9a582']);
};
const GARB = ['#9a3a32', '#3a5876', '#c4bba6', '#b48c34', '#46624c', '#b0707e', '#7a94ac', '#d0ccc2', '#3a3f4a'];
const HAIRS = ['#3a2a1e', '#a8854a', '#6b4a2c', '#8a8680'];
/** Плавучий дом: kind меняет раскраску и крышу. */
export function houseboatGeometry(kind) {
    const { skin, quad, box, beam, turn, done } = packer();
    const [hull, wall, roof] = [['#23303a', '#b8482f', '#d8d2c0'], ['#3a2f28', '#3f6f58', '#8a8f92'], ['#1f2a44', '#e0d6bc', '#6a3a2c']][kind];
    hullOf(skin, quad, [[-8.6, 0.86, 0.9], [-7, 1, 0.75], [5, 1, 0.75], [7.6, 0.72, 0.95], [9, 0.12, 1.3]], 2.2, [hull, '#7a2f26'], '#8a7a62');
    box(-1.6, 0.75, 0, 11, 1.9, 3.5, wall);
    box(-1.6, 2.65, 0, 11.5, 0.16, 3.9, roof);
    for (let i = 0; i < 6; i += 1) [-1, 1].forEach((s) => { box(-6 + i * 1.8, 1.25, s * 1.77, 1.15, 0.95, 0.05, '#efeade'); box(-6 + i * 1.8, 1.33, s * 1.8, 0.95, 0.78, 0.04, i % 3 ? '#26323a' : '#ffd9a0', i % 3 ? 0 : 0.35); });
    // На крыше сад, велосипед и печная труба
    turn(2.4, 2.8, 0.9, [[0.13, 0], [0.13, 0.9], [0.22, 0.95], [0.001, 1.15]], 8, () => ['#2a2e31']);
    for (let i = 0; i < 9; i += 1) { const [x, z] = [-6.4 + ((i * 2.7) % 8), -1.3 + ((i * 1.3) % 2.6)]; turn(x, 2.81, z, [[0.2, 0], [0.27, 0.3]], 7, () => ['#8a5540']); bush(turn, x, 3.05, z, 0.32 + (i % 3) * 0.09, ['#5f8238', '#6f9142', '#a8506a', '#b8912c'][(i + kind) % 4]); }
    for (let i = 0; i < 3; i += 1) bush(turn, 5.2 + i * 0.75, 0.78, 1 - i, 0.42, ['#5f8238', '#a89a3a', '#54782f'][i]);
    beam([7.4, 0.9, 0], [7.4, 3.6, 0], 0.04, '#d8d2c0');
    return done();
}
/** Открытый прогулочный катер: ряды скамей, полная палуба людей. */
export function cruiserGeometry() {
    const { skin, quad, box, turn, done } = packer();
    hullOf(skin, quad, [[-8.8, 0.8, 0.7], [-7.4, 1, 0.65], [5.6, 1, 0.65], [8, 0.66, 0.85], [9.4, 0.1, 1.1]], 1.8, ['#f2efe6', '#a02a24'], '#b89a6a');
    [-1, 1].forEach((s) => { box(-0.7, 0.62, s * 1.62, 11.4, 0.5, 0.07, '#33454c'); box(-0.7, 1.12, s * 1.62, 11.5, 0.06, 0.12, '#d8d3c6'); });
    box(5.1, 0.62, 0, 0.08, 1.05, 2.9, '#2b3a42');
    for (let i = 0; i < 10; i += 1) {
        const x = -5.9 + i * 1.08;
        box(x - 0.22, 0.62, 0, 0.4, 0.36, 2.8, '#7a5a3c');
        [-1.05, -0.42, 0.42, 1.05].forEach((z, k) => { const n = i * 4 + k; if (n % 7 !== 3) sitter(turn, x - 0.18, 0.76, z, GARB[(n * 5) % 9], HAIRS[(n * 3) % 4]); });
    }
    sitter(turn, -7.3, 0.9, 0, '#1f2a3a', '#d0ccc2');
    return done();
}
/** Открытый шлюп с компанией. */
export function sloopGeometry() {
    const { skin, quad, box, turn, done } = packer();
    hullOf(skin, quad, [[-3.3, 0.84, 0.62], [-1.6, 1, 0.55], [1.4, 0.94, 0.6], [2.9, 0.5, 0.8], [3.6, 0.06, 0.95]], 1.1, ['#2f5a4a', '#6b4a2c'], '#a8804e');
    box(0, 0.62, 0, 1.6, 0.4, 0.7, '#d8d2c0');
    [[-2.4, 0], [-1.3, 0.72], [-1.2, -0.72], [0.2, 0.74], [0.4, -0.74], [1.6, 0.5]].forEach(([x, z], i) => sitter(turn, x, 0.55, z, GARB[(i * 4 + 1) % 9], HAIRS[i % 4]));
    return done();
}
/** Баржа с цветами: ведёрки тюльпанов рядами, по цвету на ряд. */
export const BARGES = [[-9.5, 8.6], [22, 8.6]].map(([s, off]) => ({ s, off }));
export function bargeGeometry(detail) {
    const { skin, quad, box, beam, done } = packer();
    hullOf(skin, quad, [[-6.6, 0.8, 0.75], [-5.4, 1, 0.65], [5, 1, 0.65], [6.4, 0.7, 0.8], [7, 0.3, 0.95]], 1.95, ['#2f4a3a', '#7a2f26'], '#8a6a44');
    const rand = seededRandom(0x701);
    const tones = ['#e0231f', '#ffb51c', '#f0508f', '#7d2fb8', '#f6f1e6', '#ff6a1f', '#c4164a', '#ffe14a'];
    const [rows, cols] = [6, 11];
    for (let i = 0; i < cols; i += 1) {
        for (let j = 0; j < rows; j += 1) {
            const [x, z] = [-5.2 + i * 0.98, -1.5 + j * 0.6];
            const y = 0.68 + (j < 3 ? 0.42 - j * 0.14 : (j - 3) * 0.14);
            box(x, y, z, 0.62, 0.34, 0.42, '#3a4a4e');
            const tone = tones[(i + Math.floor(j / 3) * 3) % 8];
            const n = detail ? 13 : 6;
            box(x, y + 0.3, z, 0.6, 0.2, 0.42, '#4d8a34');
            for (let k = 0; k < n; k += 1) { const [u, v] = [(k * 0.618 + rand() * 0.1) % 1, (k * 0.381 + rand() * 0.1) % 1]; const s = detail ? 0.11 : 0.17; box(x - 0.29 + u * 0.58, y + 0.5 + rand() * 0.12, z - 0.2 + v * 0.4, s, s * 1.35, s, tone); }
        }
    }
    [[-5.8, -1.7], [5.4, -1.7], [-5.8, 1.7], [5.4, 1.7]].forEach(([x, z]) => beam([x, 0.7, z], [x, 3, z], 0.04, '#e8e2d0'));
    for (let i = 0; i < 10; i += 1) { const x = -6 + i * 1.16; quad([x, 3, 0.1], [x + 1.16, 3, 0.1], [x + 1.16, 3.35, -1.9], [x, 3.35, -1.9], i % 2 ? '#2f7a4a' : '#f2ead8', 41); quad([x, 3.35, -1.9], [x + 1.16, 3.35, -1.9], [x + 1.16, 3, 0.1], [x, 3, 0.1], i % 2 ? '#2f7a4a' : '#f2ead8', 41); }
    return done();
}
/** Стоянки: [s, off, вид]. */
export const MOORED = [[34, -8.7, 0], [56, -8.7, 1], [78, -8.7, 2], [100, -8.7, 1], [142, -8.7, 0], [66, 8.7, 2], [92, 8.7, 0], [140, 8.7, 1], [164, 8.7, 2], [-26, -8.7, 1]].map(([s, off, kind]) => ({ s, off, kind }));
/** Оранжевая лодка спасателей: весь экипаж в жилетах. */
export function dinghyGeometry() {
    const { skin, turn, box, done } = packer();
    const tube = [[-2.2, -0.9], [0.9, -0.9], [2, -0.35], [2.3, 0], [2, 0.35], [0.9, 0.9], [-2.2, 0.9]].map(([x, z], i, all) => { const [p, q] = [all[Math.max(0, i - 1)], all[Math.min(6, i + 1)]]; const l = Math.hypot(q[0] - p[0], q[1] - p[1]); const n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; return Array.from({ length: 7 }, (_, k) => { const t = (k / 7) * Math.PI * 2; return [x + n[0] * Math.cos(t) * 0.3, 0.3 + Math.sin(t) * 0.3, z + n[1] * Math.cos(t) * 0.3]; }); });
    skin(tube, () => ['#ff6a14']);
    box(-0.3, 0.08, 0, 3.6, 0.1, 1.5, '#2a2f33');
    box(-2.4, 0.2, 0, 0.4, 0.9, 0.4, '#1d2226');
    [[-1.6, 0], [-0.4, 0.45], [-0.3, -0.45], [0.9, 0.2]].forEach(([x, z], i) => { turn(x, 0.2, z, [[0.24, 0], [0.24, 0.6], [0.27, 0.95], [0.1, 1.1]], 7, () => [i < 2 ? '#ff8a1c' : '#5a6f86']); turn(x, 1.26, z, [[0.07, 0], [0.13, 0.12], [0.001, 0.3]], 7, (j) => [j && i < 2 ? '#f2f2ee' : '#d9a582']); });
    return done();
}
/** Что плавает после потопа: ящик, доски, бочка. */
export function flotsamGeometry(kind) {
    const { box, turn, beam, done } = packer();
    if (kind === 0) { box(0, -0.2, 0, 0.9, 0.5, 0.6, '#8a6440'); box(0, 0.24, 0, 0.94, 0.08, 0.64, '#a07a50'); }
    if (kind === 1) [[0, 0], [0.24, 0.5], [-0.3, -0.45]].forEach(([x, z], i) => beam([x - 1.4, 0.03, z], [x + 1.3, 0.05, z + (i - 1) * 0.3], 0.1, ['#7a5a3a', '#94724a', '#5f4630'][i]));
    if (kind === 2) turn(0, -0.25, 0, [[0.001, 0], [0.3, 0], [0.36, 0.42], [0.3, 0.84], [0.001, 0.84]], 10, (j) => [j % 2 ? '#6b4a30' : '#8a5a38']);
    return done();
}
export function swanGeometry() {
    const { skin, turn, box, done } = packer();
    skin([[-0.75, 0.02, 0.42], [-0.5, 0.2, 0.3], [0, 0.3, 0.26], [0.35, 0.2, 0.24], [0.5, 0.02, 0.24]].map(([x, r, y]) => Array.from({ length: 9 }, (_, i) => { const t = -(i / 9) * Math.PI * 2; return [x, y + Math.sin(t) * r * 0.75, Math.cos(t) * r]; })), () => ['#f6f4ee']);
    turnLimb(skin, [[0.5, 0.95, 0, 0.05], [0.44, 0.75, 0, 0.05], [0.36, 0.5, 0, 0.06], [0.42, 0.24, 0, 0.09]], 6, '#f6f4ee', 0);
    turn(0.56, 0.9, 0, [[0.001, 0], [0.09, 0.06], [0.001, 0.15]], 7, () => ['#f6f4ee']);
    box(0.7, 0.92, 0, 0.18, 0.05, 0.07, '#e8762a');
    return done();
}
/** Жёлтый вертолёт спасателей. Винт отдельно. */
export function copterGeometry() {
    const { skin, beam, box, done } = packer();
    skin([[-7.4, 0.12, 2.1], [-3, 0.4, 2.1], [-1.4, 1.1, 1.6], [0.6, 1.25, 1.5], [2.2, 1, 1.4], [3.2, 0.3, 1.2]].map(([x, r, y]) => Array.from({ length: 12 }, (_, i) => { const t = -(i / 12) * Math.PI * 2; return [x, y + Math.sin(t) * r, Math.cos(t) * r * 0.86]; })), (j, i) => [j > 2 && (i < 1 || i > 5) && i !== 11 ? '#1d2a32' : j === 1 ? '#d8262a' : '#ffc21c']);
    beam([-7.2, 2, 0], [-7.8, 3.9, 0], 0.2, '#ffc21c');
    [-1, 1].forEach((s) => { beam([-1.6, 0, s], [2, 0, s], 0.06, '#2a2f33'); [-0.9, 1.1].forEach((x) => beam([x, 0, s], [x, 0.7, s * 0.7], 0.05, '#2a2f33')); });
    beam([0, 2.6, 0], [0, 3.2, 0], 0.14, '#2a2f33');
    box(0, 0.2, 0, 0.3, 0.3, 0.3, '#ff2a16', -9);
    return done();
}
export function rotorGeometry() {
    const { box, done } = packer();
    box(0, 0, 0, 11, 0.05, 0.34, '#2a2f33');
    box(0, 0, 0, 0.34, 0.05, 11, '#2a2f33');
    return done();
}

// ─── Велосипеды ─────────────────────────────────────────────────────────────

const WHEEL = 0.35;
/** Голландский велосипед носом к +x. frame — цвет рамы, tag — чем пометить части. */
function bike(pack, sides, frame, tag) {
    const { skin, beam, box } = pack;
    const wheel = (x) => { const r = [[WHEEL, 0.02], [WHEEL + 0.018, 0], [WHEEL, -0.02], [WHEEL - 0.035, 0]].map(([q, z]) => Array.from({ length: sides + 1 }, (_, i) => { const t = (i / sides) * Math.PI * 2; return [x + Math.cos(t) * q, WHEEL + Math.sin(t) * q, z]; })); skin([...r, r[0]], () => ['#14161a', tag.dark], false); [0, 1, 2].forEach((k) => { const t = k * 1.047; beam([x - Math.cos(t) * WHEEL, WHEEL - Math.sin(t) * WHEEL, 0], [x + Math.cos(t) * WHEEL, WHEEL + Math.sin(t) * WHEEL, 0], 0.005, '#9aa0a4', tag.dark); }); };
    wheel(-0.54);
    wheel(0.56);
    const tube = (a, b, r = 0.02) => beam(a, b, r, frame, tag.frame);
    tube([-0.54, WHEEL, 0], [-0.05, 0.3, 0]);
    tube([-0.05, 0.3, 0], [-0.24, 0.92, 0]);
    tube([-0.05, 0.3, 0], [0.4, 0.86, 0], 0.024);
    tube([-0.16, 0.66, 0], [0.42, 0.93, 0], 0.024);
    tube([-0.54, WHEEL, 0], [-0.2, 0.8, 0]);
    tube([0.38, 1.02, 0], [0.56, WHEEL, 0], 0.024);
    beam([0.36, 1.08, -0.27], [0.36, 1.08, 0.27], 0.016, '#1b1d20', tag.dark);
    box(-0.26, 0.92, 0, 0.26, 0.07, 0.18, '#1b1d20', tag.dark);
    box(-0.56, 0.74, 0, 0.4, 0.03, 0.14, '#1b1d20', tag.dark);
}
/** Он же вдали: плоские обода и три трубы. */
function farBike({ quad, beam, box }, frame, tag) {
    [-0.54, 0.56].forEach((x) => {
        for (let i = 0; i < 8; i += 1) {
            const P = (k, r) => { const t = (k / 8) * Math.PI * 2; return [x + Math.cos(t) * r, WHEEL + Math.sin(t) * r, 0]; };
            const e = [P(i, WHEEL - 0.045), P(i, WHEEL + 0.02), P(i + 1, WHEEL + 0.02), P(i + 1, WHEEL - 0.045)];
            quad(...e, '#14161a', tag.dark);
            quad(...e.reverse(), '#14161a', tag.dark);
        }
    });
    [[[-0.54, WHEEL, 0], [-0.2, 0.8, 0]], [[-0.05, 0.3, 0], [0.42, 0.93, 0]], [[0.38, 1.05, 0], [0.56, WHEEL, 0]]].forEach(([a, b]) => beam(a, b, 0.028, frame, tag.frame));
    beam([0.36, 1.08, -0.27], [0.36, 1.08, 0.27], 0.02, '#1b1d20', tag.dark);
    box(-0.4, 0.8, 0, 0.5, 0.08, 0.16, '#1b1d20', tag.dark);
}
/** Велосипед у перил. */
export function bikeGeometry(detail, far = false) {
    const pack = packer();
    if (far) {
        farBike(pack, '#ffffff', { dark: 0, frame: 0 });
        pack.box(0.62, 0.86, 0, 0.28, 0.24, 0.36, '#b89a6a');
        return pack.done();
    }
    bike(pack, detail ? 12 : 9, '#ffffff', { dark: 0, frame: 0 });
    pack.box(0.62, 0.86, 0, 0.28, 0.24, 0.36, '#b89a6a');
    return pack.done();
}
/**
 * Велосипедист: aGlow — часть. 1 и 2 — ноги (position.y — доля пути от бедра к
 * педали, гнёт их шейдер), 3 — куртка, 5 — волосы, 0 — кожа, 6 — рама, 7 —
 * тёмное, 8 — ящик с детьми, виден не у всех, 9 — букет в корзине.
 */
export function cyclistGeometry(detail) {
    const pack = packer();
    const { skin, turn, box, quad, done } = pack;
    bike(pack, detail ? 12 : 8, '#ffffff', { dark: 7, frame: 6 });
    const n = detail ? 7 : 5;
    [1, 2].forEach((part) => skin([[0, 0.085], [0.25, 0.08], [0.5, 0.062], [0.75, 0.05], [1, 0.045]].map(([t, r]) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, t, Math.sin(a) * r]; })), () => ['#1d2026', part]));
    const torso = [[-0.28, 0.93, 0.13, 0.16], [-0.24, 1.1, 0.12, 0.15], [-0.18, 1.3, 0.12, 0.17], [-0.13, 1.44, 0.1, 0.17], [-0.1, 1.51, 0.05, 0.06]];
    skin(torso.map(([x, y, a, b]) => Array.from({ length: n + 2 }, (_, i) => { const t = -(i / (n + 2)) * Math.PI * 2; return [x + Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff', 3]);
    [-1, 1].forEach((s) => turnLimb(skin, [[-0.13, 1.42, s * 0.19, 0.055], [0.08, 1.22, s * 0.25, 0.045], [0.34, 1.1, s * 0.23, 0.032]], 5, '#ffffff', 3));
    turn(-0.08, 1.5, 0, [[0.045, 0], [0.05, 0.05], [0.09, 0.09], [0.1, 0.16], [0.08, 0.23], [0.001, 0.27]], n, () => ['#d9a582', 0]);
    turn(-0.11, 1.59, 0, [[0.104, 0], [0.116, 0.08], [0.09, 0.16], [0.001, 0.2]], n, () => ['#ffffff', 5]);
    // Ящик спереди и двое детей в нём
    const [a, b] = [0.62, 1.5];
    [-1, 1].forEach((s) => quad(...(s > 0 ? [[a, 0.34, 0.28], [b, 0.4, 0.28], [b + 0.1, 0.86, 0.34], [a, 0.86, 0.34]] : [[b, 0.4, -0.28], [a, 0.34, -0.28], [a, 0.86, -0.34], [b + 0.1, 0.86, -0.34]]), '#a8804e', 8));
    quad([b, 0.4, 0.28], [b, 0.4, -0.28], [b + 0.1, 0.86, -0.34], [b + 0.1, 0.86, 0.34], '#a8804e', 8);
    quad([a, 0.34, -0.28], [a, 0.34, 0.28], [a, 0.86, 0.34], [a, 0.86, -0.34], '#a8804e', 8);
    [[0.85, 0.1, '#e8c02a'], [1.2, -0.08, '#d83a5a']].forEach(([x, z, tone]) => { turn(x, 0.55, z, [[0.13, 0], [0.14, 0.3], [0.06, 0.42]], 6, () => [tone, 8]); turn(x, 0.95, z, [[0.06, 0], [0.1, 0.09], [0.001, 0.22]], 6, (j) => [j ? '#c9a05a' : '#e8b896', 8]); });
    box(1.66, WHEEL - 0.25, 0, 0.5, 0.5, 0.05, '#14161a', 8);
    for (let i = 0; i < 7; i += 1) box(0.56 + ((i * 0.618) % 1) * 0.22, 1.02 + (i % 3) * 0.05, -0.12 + ((i * 0.381) % 1) * 0.24, 0.07, 0.09, 0.07, ['#e0231f', '#ffb51c', '#f0508f'][i % 3], 9);
    return done();
}
/** Велосипедист вдали: те же части, втрое меньше граней. */
export function farCyclistGeometry() {
    const pack = packer();
    const { skin, turn, box, done } = pack;
    farBike(pack, '#ffffff', { dark: 7, frame: 6 });
    const ring = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2));
    [1, 2].forEach((part) => skin([[0, 0.085], [0.5, 0.064], [1, 0.05]].map(([t, r]) => ring(4, (a) => [Math.cos(a) * r, t, Math.sin(a) * r])), () => ['#1d2026', part]));
    skin([[-0.28, 0.93, 0.13, 0.16], [-0.18, 1.3, 0.12, 0.18], [-0.1, 1.51, 0.05, 0.06]].map(([x, y, a, b]) => ring(6, (t) => [x + Math.cos(-t) * a, y, Math.sin(-t) * b])), () => ['#ffffff', 3]);
    [-1, 1].forEach((s) => turnLimb(skin, [[-0.13, 1.42, s * 0.19, 0.055], [0.08, 1.22, s * 0.25, 0.045], [0.34, 1.1, s * 0.23, 0.034]], 4, '#ffffff', 3));
    turn(-0.08, 1.5, 0, [[0.045, 0], [0.095, 0.1], [0.1, 0.16]], 6, () => ['#d9a582', 0]);
    turn(-0.1, 1.64, 0, [[0.115, 0], [0.09, 0.12], [0.001, 0.16]], 6, () => ['#ffffff', 5]);
    box(1.08, 0.36, 0, 0.9, 0.48, 0.6, '#a8804e', 8);
    [[0.85, 0.1, '#e8c02a'], [1.2, -0.08, '#d83a5a']].forEach(([x, z, tone]) => box(x, 0.8, z, 0.2, 0.36, 0.2, tone, 8));
    box(0.66, 1.0, 0, 0.24, 0.16, 0.26, '#e0502f', 9);
    return done();
}
/** Дорожки: по две на берег и две через мост. at(u) → [x, y, z, поворот], u в метрах. */
export const LANES = [
    ...[[14.2, 1], [15.7, -1], [-14.2, -1], [-15.7, 1]].map(([off, dir]) => ({ off, dir, from: -36, long: 172 })),
    ...[1, -1].map((dir) => ({ bridge: true, dir, long: 34 })),
];
export function laneAt(lane, u) {
    if (lane.bridge) { const x = lane.dir * (u - lane.long / 2); return [x, deckAt(x) + 0.02, BRIDGE.z + lane.dir * 1.3, lane.dir > 0 ? 0 : Math.PI]; }
    const p = at(lane.dir > 0 ? lane.from + u : lane.from + lane.long - u, lane.off);
    return [p.x, 0.01, p.z, p.turn + (lane.dir * Math.PI) / 2];
}
/** Велосипеды у перил моста, вдоль воды и у стен. */
export function planParked(low) {
    const rand = seededRandom(0xb1c);
    const tones = ['#1d2226', '#2a3238', '#7a1f1c', '#1f4a6a', '#e8e2d0', '#2f6b4a', '#d8a41c', '#4a2a5a', '#15181a'];
    const out = [];
    const add = (x, y, z, r, lean = 0.12) => out.push({ p: [x, y, z], r, tilt: [lean * (rand() < 0.5 ? 1 : -1), 0], c: tones[Math.floor(rand() * 9)], d: rand(), s: [1, 0.96 + rand() * 0.08, 1] });
    [-1, 1].forEach((k) => { for (let x = -11.4; x < 11.6; x += 0.62 + rand() * (low ? 1.4 : 0.55)) add(x, deckAt(x) + 0.02, BRIDGE.z + k * (BRIDGE.half - 0.42), Math.PI / 2 + (k > 0 ? 0.42 : -0.42) + (rand() < 0.5 ? Math.PI : 0) + (rand() - 0.5) * 0.3); });
    [-1, 1].forEach((k) => { for (let s = 6; s < 112; s += 0.75 + rand() * (low ? 3.2 : 1.7)) { if (rand() < 0.3 || (k > 0 && s > UNI.s - 13 && s < UNI.s + 9)) continue; const p = at(s, k * 12.25); add(p.x, 0, p.z, p.turn + (rand() - 0.5) * 0.4 + (k > 0 ? 0 : Math.PI)); } });
    return out;
}

// ─── Деревья ────────────────────────────────────────────────────────────────

/** Вяз: высокий ствол, раскидистая крона майской зелени. */
export function elmGeometry(seed, detail, leaves = detail ? 1500 : 290) {
    const rand = seededRandom(seed * 811 + 5);
    const { vert, beam, turn, done } = packer();
    const bark = '#4a4036';
    turn(0, 0, 0, [[0.34, 0], [0.24, 0.8], [0.2, 4.2], [0.14, 5.6]], 7, () => [bark]);
    const limbs = Array.from({ length: detail ? 11 : 7 }, (_, i) => { const a = i * 2.4 + rand(); const r = 1.2 + rand() * 1.9; return [Math.cos(a) * r, 6.6 + rand() * 4, Math.sin(a) * r]; });
    limbs.forEach((p) => beam([0, 4 + rand() * 1.3, 0], p.map((v, j) => (j === 1 ? v - 0.5 : v * 0.86)), 0.05, bark));
    const heaps = [...limbs, [0, 10.4, 0], [0.4, 8.4, -0.3]].map((p) => ({ p, r: 1.5 + rand() * 0.8 }));
    const c = new THREE.Color();
    const tones = ['#5f8432', '#73963a', '#4e762e', '#86a546'].map((t) => new THREE.Color(t));
    // Меньше листьев — крупнее каждый: крона не редеет
    const span = detail ? 0.19 : 0.42 * Math.sqrt(290 / leaves);
    for (let i = 0; i < leaves; i += 1) {
        const h = heaps[i % heaps.length];
        const v = new THREE.Vector3(rand() - 0.5, rand() - 0.45, rand() - 0.5).normalize();
        const k = h.r * (0.5 + 0.5 * rand() ** 0.4);
        const o = [h.p[0] + v.x * k, h.p[1] + v.y * k * 0.8, h.p[2] + v.z * k];
        const size = span * (0.75 + rand() * 0.6);
        const [a, t] = [rand() * 6.283, rand() * 1.3];
        const u = [Math.cos(a), Math.sin(t) * 0.35, Math.sin(a)];
        const w = [-Math.sin(a) * Math.cos(t), Math.sin(t) * 0.6 - 0.2, Math.cos(a) * Math.cos(t)];
        const out = new THREE.Vector3(o[0], (o[1] - 8.6) * 0.8 + 0.8, o[2]).normalize().toArray();
        c.copy(tones[Math.floor(rand() * 4)]).multiplyScalar(0.62 + 0.42 * ramp(6, 11.5, o[1]) + rand() * 0.16);
        const g = 60 + rand();
        [[-0.9, -0.5], [0.9, -0.5], [0.1, 1], [-0.9, -0.5], [0.1, 1], [-0.7, 0.6]].forEach(([x, y]) => vert(o.map((q, j) => q + (u[j] * x + w[j] * y) * size), out, c, g));
    }
    return done();
}
export function planElms() {
    const rand = seededRandom(0xe13);
    const out = [];
    const put = (s, off, k, far) => { const p = at(s, off); out.push({ p: [p.x, 0, p.z], s: [k, k * (0.94 + rand() * 0.14), k], r: rand() * 6.28, d: rand(), far, kind: Math.floor(rand() * 3) }); };
    // Перед двумя дворцами деревьев нет: их должно быть видно
    for (let s = -20; s < 230; s += 11 + rand() * 3) { put(s, -12.9, 0.86 + rand() * 0.2, s > 70); if (!(s > UNI.s - 16 && s < COURT.s + 18) && s > 14) put(s + 4, 12.9, 0.78 + rand() * 0.16, s > 70); }
    for (let i = 0; i < 90; i += 1) { const off = [38, -38, 60, -60, 86, -86, 104, -106][i % 8] + (rand() - 0.5) * 5; const s = rand() * 240; if (Math.abs(off - TOWER.off) < 9 && s > TOWER.s - 12 && s < TOWER.s + 48) continue; put(s, off, 0.62 + rand() * 0.3, true); }
    for (let i = 0; i < 26; i += 1) put(ARC(0.1 + rand() * 1.4), 116 + rand() * 50, 0.5 + rand() * 0.3, true);
    return out;
}

// ─── Город машин ────────────────────────────────────────────────────────────

/** Стоянка на месте канала и две пробки вдоль берегов. */
export function planCars(low) {
    // Вблизи и в движении — подробные кузова (виды 0 и 1), вдали — простые (2 и 3)
    const near = (s) => (!low && s < 62 ? 0 : 2);
    const rand = seededRandom(0xca4);
    const parked = [];
    for (let s = -34; s < 190; s += low ? 3.6 : 2.75) [-8.3, 8.3].forEach((off) => { if (rand() < 0.08 || Math.abs(s - 4) < 8) return; const p = at(s, off); parked.push({ x: p.x, z: p.z, turn: p.turn + (off > 0 ? Math.PI : 0) + (rand() - 0.5) * 0.05, kind: (rand() < 0.4 ? 1 : 0) + near(s), tone: Math.floor(rand() * 9), d: rand() }); });
    const lanes = [[14.6, 1], [-14.6, -1], [2.2, 1], [-2.2, -1]].map(([off, dir], k) => ({ off, dir, from: -40, long: 230, cars: Array.from({ length: low ? 18 : 32 }, () => ({ kind: (rand() < 0.35 ? 1 : 0) + near(0), tone: Math.floor(rand() * 9), gap: rand() })), seed: k }));
    return { parked, lanes };
}

// ─── Произвол и невежество ──────────────────────────────────────────────────

/** Шлагбаум на мосту, будка и бочки с огнём. */
export const BARRELS = [[-6.6, -9.8], [9.4, 1.6], [13.6, -20], [12.8, -62]].map(([x, z]) => ({ x, z }));
export function blockGeometry() {
    const { box, beam, turn, done } = packer();
    const { z } = BRIDGE;
    const y = deckAt(3.4);
    box(3.4, y, z + 3.4, 1, 1.2, 0.8, '#2a2e33');
    for (let i = 0; i < 8; i += 1) beam([3.4, y + 1.1, z + 3.2 - i * 0.85], [3.4, y + 1.1, z + 2.35 - i * 0.85], 0.07, i % 2 ? '#d8262a' : '#f2f2ee');
    box(5.4, deckAt(5.4), z + 3.1, 1.7, 2.5, 1.7, '#22262b');
    box(4.53, deckAt(5.4) + 1.3, z + 3.1, 0.04, 0.8, 1.2, '#ffd9a0', 0.9);
    box(5.4, deckAt(5.4) + 2.5, z + 3.1, 0.3, 0.3, 0.3, '#2a6aff', -12);
    // Бетонные клинья и колючая проволока
    [[1.6, 3.2], [1.6, 0], [1.6, -3.2]].forEach(([x, d]) => { turn(x, deckAt(x), z + d, [[0.75, 0], [0.3, 0.9], [0.001, 0.92]], 4, () => ['#8d8a82']); });
    BARRELS.forEach((b) => turn(b.x, Math.abs(b.z - z) < 5 ? deckAt(b.x) : 0, b.z, [[0.34, 0], [0.34, 0.5], [0.36, 0.52], [0.34, 0.95], [0.28, 0.95], [0.26, 0.6]], 10, (j) => [j > 3 ? '#ff7a2a' : '#5a4038', j > 3 ? 4 : 0]));
    // Чёрные машины с синими маяками
    return done();
}
/** Чёрный внедорожник с маяками на крыше. */
export function patrolGeometry() {
    const { box, done } = packer();
    box(-0.1, 1.95, 0, 0.34, 0.16, 1.5, '#0c1420');
    [-1, 1].forEach((s) => box(-0.1, 1.97, s * 0.46, 0.36, 0.2, 0.52, s > 0 ? '#1440ff' : '#2a6aff', s > 0 ? -26 : -18));
    const [car, bar] = [farCarGeometry(2), done()];
    const geo = new THREE.BufferGeometry();
    Object.keys(car.attributes).forEach((k) => { const [a, b] = [car.attributes[k], bar.attributes[k]]; geo.setAttribute(k, new THREE.Float32BufferAttribute([...a.array, ...b.array], a.itemSize)); });
    car.dispose();
    bar.dispose();
    return geo;
}
export const PATROL = [{ x: -4.5, z: BRIDGE.z - 0.4, turn: 0.1 }, ...[-6, 0, 6].map((d) => { const p = lot(COURT.s + d, 14.6, -1); return { x: p.x, z: p.z, turn: p.turn + 0.1 * d }; }), (() => { const p = at(64, 15); return { x: p.x, z: p.z, turn: p.turn + Math.PI / 2 }; })()];
/** Подмостки шарлатана на ступенях университета, лицом к каналу, и костёр из книг. */
export const QUACK = { ...lot(UNI.s, 16.9, -1), s: UNI.s };
export const FIRE = (() => { const p = at(UNI.s + 9, 14.6); return { x: p.x, z: p.z }; })();
export function quackGeometry() {
    const { box, quad, beam, turn, done } = packer();
    box(0, 0, 0, 5.4, 0.9, 2.6, '#6b4a2f');
    [-2.6, 2.6].forEach((x) => beam([x, 0.9, -1.2], [x, 4.4, -1.2], 0.07, '#5a4028'));
    for (let i = 0; i < 8; i += 1) { const x = -2.7 + i * 0.675; quad([x, 0.9, -1.2], [x + 0.675, 0.9, -1.2], [x + 0.675, 3.1, -1.2], [x, 3.1, -1.2], i % 2 ? '#6a2a7a' : '#e0b030', 45); }
    // Склянки с чудо-маслом
    for (let i = 0; i < 9; i += 1) turn(-1.6 + i * 0.4, 1.7, 0.5, [[0.1, 0], [0.1, 0.2], [0.03, 0.27], [0.03, 0.36], [0.001, 0.37]], 6, () => [['#6ae06a', '#e06ad0', '#ffb030'][i % 3], 0.8]);
    box(0, 0.9, 0.5, 3.8, 0.8, 0.6, '#8a6440');
    return done();
}
export function pyreGeometry() {
    const { box, done } = packer();
    const rand = seededRandom(0xf1);
    for (let i = 0; i < 90; i += 1) { const r = rand() ** 0.6 * 1.7; const a = rand() * 6.28; box(Math.cos(a) * r, (1.7 - r) * 0.7 * rand(), Math.sin(a) * r, 0.2 + rand() * 0.2, 0.08, 0.26 + rand() * 0.14, ['#8a2f2a', '#2f5a86', '#e8dfc8', '#3f3a33', '#1d1a18'][Math.floor(rand() * 5)]); }
    return done();
}

// ─── Надписи ────────────────────────────────────────────────────────────────

/** Щиты: aKind.x — 0 крашеная доска, 1 полотнище; aKind.y — чем оно держится: 0 всегда. */
function boards(list) {
    const data = { position: [], normal: [], aBoard: [], aKind: [] };
    list.forEach(({ at: h, name, a: [a0, a1], y: [y0, y1], b, kind = 0, rows = 1 }) => {
        const [u0, v0, u1, v1] = cellOf(name);
        const n = [Math.sin(h.turn), 0, Math.cos(h.turn)];
        for (let r = 0; r < rows; r += 1) {
            const [t0, t1] = [r / rows, (r + 1) / rows];
            const P = (a, t) => [toWorld(h, [a, mix(y0, y1, t), b]), mix(v0, v1, t), t];
            const [A, B, C, D] = [P(a0, t0), P(a1, t0), P(a1, t1), P(a0, t1)];
            [[A, u0], [B, u1], [C, u1], [A, u0], [C, u1], [D, u0]].forEach(([[p, v, t], u]) => { data.position.push(...p); data.normal.push(...n); data.aBoard.push(u, v); data.aKind.push(kind, 1 - t); });
        }
    });
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['aBoard', 2], ['aKind', 2]].forEach(([k, n]) => geo.setAttribute(k, new THREE.Float32BufferAttribute(data[k], n)));
    return geo;
}
export function signsGeometry(plan) {
    const shops = plan.filter((h) => h.shop).map((h) => { const half = Math.min(h.w / 2 - 0.25, 2.6); return { at: h, name: h.shop, a: [-half, half], y: [3.2, 3.2 + half / 3.2], b: 0.1 }; });
    return boards([...shops, { at: lot(UNI.s, FRONT, -1), name: 'university', a: [-5, 5], y: [UNI.h - 1.35, UNI.h - 0.1], b: 1.42 }, { at: lot(COURT.s, FRONT, -1), name: 'palace', a: [-7, 7], y: [COURT.h - 1.5, COURT.h - 0.05], b: 2.98 }]);
}
/** Полотнище поверх колонн дворца: сворачивается в шейдере по aKind.y. */
export const bannerGeometry = () => boards([{ at: lot(COURT.s, FRONT, -1), name: 'banner', a: [-7.4, 7.4], y: [2.4, COURT.h - 0.2], b: 3.3, kind: 1, rows: 14 }]);
export const quackSignGeometry = () => boards([{ at: QUACK, name: 'quack', a: [-2.7, 2.7], y: [3.1, 4.45], b: -1.1 }, { at: lot(UNI.s, FRONT, -1), name: 'flat', a: [-5.4, 5.4], y: [5.5, 8.2], b: 1.5 }]);
