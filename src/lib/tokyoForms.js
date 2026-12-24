import * as THREE from 'three';
import { seededRandom } from './geo';
import { TALL_WORDS, WIDE_WORDS, wordCell } from './kana';

/**
 * Токио: перекрёсток под дождём. Единица — метр. Проспект идёт вдоль z,
 * поперечная улица — вдоль x, зритель стоит у окна второго этажа.
 */
const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

export const ROAD = 9;
export const WALL = 13;
/** Поперечная улица: полотно и линия домов. */
export const CROSS = { z0: 10, z1: 24, mid: 17, wall: 6 };
/** Эстакада пересекает проспект. */
export const RAIL = { z0: -34.5, z1: -26, y: 7.4, tracks: [-28.1, -32.3] };
export const TEMPLE = { x0: -45, x1: -14, z0: -24, z1: 5, pagoda: [-32, -13] };
export const BIG_SCREEN = { x0: 15.5, x1: 31.5, y0: 9, y1: 23, z: 6.35 };
export const SIDE_SCREEN = { z0: -13, z1: 3, y0: 10, y1: 19, x: 12.62 };
export const BEACON = [3.5, -250];
export const CITY = { x: 160, z: 200, cx: 0, cz: -50 };

// ─── Сборщик: положение, нормаль, цвет и свечение вершин ────────────────────

/** glow — во сколько раз вершина ярче своего цвета; меньше нуля — мигает. */
export function packer() {
    const [position, normal, color, glow] = [[], [], [], []];
    const c = new THREE.Color();
    const tone = (v) => (v?.isColor ? v : c.set(v).clone());
    const vert = (p, n, k, g) => { position.push(...p); normal.push(...n); color.push(k.r, k.g, k.b); glow.push(g); };
    const quad = (a, b, d, e, col, g = 0) => {
        const k = tone(col);
        const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [e[0] - a[0], e[1] - a[1], e[2] - a[2]]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n) || 1;
        const m = n.map((q) => q / l);
        [a, b, d, a, d, e].forEach((p) => vert(p, m, k, g));
    };
    const box = (x, y, z, w, h, d, col, g = 0) => {
        const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
        quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, g);
        quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, g);
        quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, g);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, g);
        quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, g);
        quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, g);
    };
    /** Балка между двумя точками. */
    const beam = (a, b, r, col, g = 0) => {
        const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
        const side = new THREE.Vector3(-dir.z, 0, dir.x);
        if (side.length() < 0.01) side.set(1, 0, 0);
        side.normalize();
        const up = side.clone().cross(dir);
        const at = (p, i, s, t) => p[i] + (side.getComponent(i) * s + up.getComponent(i) * t) * r;
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        ring.forEach(([s, t], i) => {
            const [s2, t2] = ring[(i + 1) % 4];
            const P = (p, u, v) => [0, 1, 2].map((q) => at(p, q, u, v));
            quad(P(a, s, t), P(a, s2, t2), P(b, s2, t2), P(b, s, t), col, g);
        });
    };
    /**
     * Обшивка по кольцам: rings[j] — точки сечения. Нормали гладкие.
     * paint(j, i) → [цвет, свечение].
     */
    const skin = (rings, paint, closed = true) => {
        const n = rings[0].length;
        const nor = rings.map((ring, j) => ring.map((p, i) => {
            const before = rings[Math.max(0, j - 1)][i];
            const after = rings[Math.min(rings.length - 1, j + 1)][i];
            const left = closed ? ring[(i + n - 1) % n] : ring[Math.max(0, i - 1)];
            const right = closed ? ring[(i + 1) % n] : ring[Math.min(n - 1, i + 1)];
            const [u, v] = [[0, 1, 2].map((k) => right[k] - left[k]), [0, 1, 2].map((k) => after[k] - before[k])];
            const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const l = Math.hypot(...m);
            return l > 1e-9 ? m.map((q) => q / l) : [0, 1, 0];
        }));
        for (let j = 0; j < rings.length - 1; j += 1) {
            for (let i = 0; i < (closed ? n : n - 1); i += 1) {
                const i2 = (i + 1) % n;
                const [col, g = 0] = paint(j, i);
                const k = tone(col);
                [[j, i], [j, i2], [j + 1, i2], [j, i], [j + 1, i2], [j + 1, i]].forEach(([a, b]) => vert(rings[a][b], nor[a][b], k, g));
            }
        }
    };
    /** Вращение профиля [радиус, высота] вокруг оси y в точке x, z. */
    const turn = (x, y, z, profile, sides, paint) => skin(profile.map(([r, h]) => Array.from({ length: sides }, (_, i) => {
        const a = -(i / sides) * Math.PI * 2;
        return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
    })), paint);
    const done = () => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
        geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
        return geo;
    };
    return { vert, quad, box, beam, skin, turn, done };
}

// ─── Застройка ──────────────────────────────────────────────────────────────

/** Виды фасада: контора со стеклом, плитка с окнами, жильё с балконами. */
export const OFFICE = 0;
export const TILE = 1;
export const HOMES = 2;

/** Дома: { x0, x1, z0, z1, h, style, seed, tone }. */
export function planCity() {
    const rand = seededRandom(0x70c10);
    const out = [];
    const tones = ['#8d8a86', '#a39a8c', '#6f7278', '#b3aca0', '#7c6a5e', '#5d6470', '#c0b8aa'];
    const put = (x0, x1, z0, z1, h, style) => out.push({ x0, x1, z0, z1, h, style, seed: Math.floor(rand() * 900) + 1, tone: tones[Math.floor(rand() * tones.length)] });
    const kind = () => [OFFICE, TILE, TILE, HOMES][Math.floor(rand() * 4)];
    // Угловой дом с большим экраном и его сосед
    put(WALL, 34, -16, CROSS.wall, 27, OFFICE);
    put(WALL, 29, -25, -16.4, 39, TILE);
    // Дома вдоль поперечной улицы
    for (let x = 34.4; x < 112;) { const w = 8 + rand() * 8; put(x, x + w - 0.4, -13 - rand() * 8, CROSS.wall - rand() * 0.6, 15 + rand() * 20, kind()); x += w; }
    for (let x = TEMPLE.x0 - 0.6; x > -112;) { const w = 8 + rand() * 8; put(x - w + 0.4, x, -13 - rand() * 8, CROSS.wall - rand() * 0.6, 14 + rand() * 18, kind()); x -= w; }
    // Обе стороны проспекта за эстакадой
    [-1, 1].forEach((side) => {
        for (let z = RAIL.z0 - 1.5; z > -150;) {
            const d = 7 + rand() * 8;
            const deep = 13 + rand() * 9;
            const far = ramp(-40, -150, z);
            const [a, b] = [side * (WALL + rand() * 0.6), side * (WALL + deep)];
            put(Math.min(a, b), Math.max(a, b), z - d + 0.35, z, 17 + rand() * 20 + far * 28, kind());
            z -= d;
        }
        // Вторые ряды: видны только их верхи
        for (let i = 0; i < 26; i += 1) {
            const w = 12 + rand() * 12;
            const x = side * (38 + rand() * 80);
            const z = -46 - rand() * 110;
            put(x - w / 2, x + w / 2, z - w / 2, z + w / 2, 26 + rand() * 44, rand() > 0.4 ? OFFICE : HOMES);
        }
        // Башни Синдзюку на горизонте
        for (let i = 0; i < 15; i += 1) {
            const w = 18 + rand() * 18;
            const x = side * (30 + rand() * 190);
            const z = -175 - rand() * 130;
            put(x - w / 2, x + w / 2, z - w / 2, z + w / 2, 70 + rand() * 90 * (1 - Math.abs(x) / 320), OFFICE);
        }
    });
    return out;
}

/** Все дома одной формой. aWall: метры по стене и её размер, aStyle: вид, зерно. */
export function cityGeometry(plan) {
    const [position, normal, color, wall, style] = [[], [], [], [], []];
    const c = new THREE.Color();
    const rand = seededRandom(0xb10c);
    const face = (a, b, d, e, n, w, h, kind, seed, lift = 0) => {
        const uv = [[0, lift], [w, lift], [w, lift + h], [0, lift + h]];
        [[a, 0], [b, 1], [d, 2], [a, 0], [d, 2], [e, 3]].forEach(([p, i]) => {
            position.push(...p);
            normal.push(...n);
            color.push(c.r, c.g, c.b);
            wall.push(...uv[i], w, lift + h);
            style.push(kind, seed);
        });
    };
    const block = (x0, x1, z0, z1, y0, y1, kind, seed, lift) => {
        const [w, d, h] = [x1 - x0, z1 - z0, y1 - y0];
        face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], w, h, kind, seed, lift);
        face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], w, h, kind, seed + 1, lift);
        face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], d, h, kind, seed + 2, lift);
        face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], d, h, kind, seed + 3, lift);
        face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], w, d, 9, seed, 0);
    };
    plan.forEach((b) => {
        c.set(b.tone);
        const [w, d] = [b.x1 - b.x0, b.z1 - b.z0];
        const tall = b.h > 60;
        // Высотка сужается уступами, как велит закон о свете для соседей
        const low = tall ? b.h * (0.62 + rand() * 0.2) : b.h;
        block(b.x0, b.x1, b.z0, b.z1, 0, low, b.style, b.seed, 0);
        if (tall) block(b.x0 + w * 0.12, b.x1 - w * 0.12, b.z0 + d * 0.12, b.z1 - d * 0.12, low, b.h, b.style, b.seed, Math.ceil(low / 3.6) * 3.6);
        // Парапет и хозяйство на крыше
        c.set('#55565a');
        [[b.x0, b.x1, b.z1 - 0.25, b.z1], [b.x0, b.x1, b.z0, b.z0 + 0.25], [b.x0, b.x0 + 0.25, b.z0, b.z1], [b.x1 - 0.25, b.x1, b.z0, b.z1]].forEach((r) => block(...r, low, low + 1, 9, b.seed, 0));
        if (tall) return;
        const units = 2 + Math.floor(rand() * 4);
        for (let i = 0; i < units; i += 1) {
            c.set(['#6d6f72', '#8b8d8e', '#4c5054'][i % 3]);
            const [uw, uh] = [1.2 + rand() * 2.6, 1 + rand() * 2.4];
            const x = mix(b.x0 + 1, b.x1 - uw - 1, rand());
            const z = mix(b.z0 + 1, b.z1 - uw - 1, rand());
            block(x, x + uw, z, z + uw * (0.6 + rand() * 0.4), low, low + uh, 9, b.seed + i, 0);
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 4));
    geo.setAttribute('aStyle', new THREE.Float32BufferAttribute(style, 2));
    return geo;
}

// ─── Вывески ────────────────────────────────────────────────────────────────

const NEON = ['#ff2f6d', '#2fd8ff', '#ffc62f', '#ff5a24', '#a45cff', '#3dff9a', '#ff3b30', '#f4f1e8'];

/**
 * Вывески: { x, y, z — низ по центру, w, h, side: грань к зрителю 'z' или к
 * проспекту 'x', cell, c, lit: 0 трубка на тёмном, 1 световой короб, d }.
 */
export function planSigns(plan) {
    const rand = seededRandom(0x5169);
    const out = [];
    const add = (s) => out.push({ c: NEON[Math.floor(rand() * NEON.length)], lit: rand() > 0.5 ? 1 : 0, d: rand(), ...s });
    plan.forEach((b) => {
        const avenue = Math.min(Math.abs(b.x0), Math.abs(b.x1)) < WALL + 1 && b.z1 < 4;
        const front = b.z1 > 4 && b.h < 60;
        if (avenue && b.z1 > -125) {
            // Вывески-флаги торчат поперёк тротуара, одна над другой
            const side = b.x0 > 0 ? 1 : -1;
            const face = side > 0 ? b.x0 : b.x1;
            const rows = b.z1 > -90 ? 2 : 1;
            for (let r = 0; r < rows; r += 1) {
                const z = mix(b.z1 - 0.8, b.z0 + 0.8, rows === 1 ? 0.3 : 0.1 + r * 0.6);
                for (let y = 5.4 + rand() * 1.5; y < Math.min(b.h - 4, 27);) {
                    const h = 3.6 + rand() * 4.4;
                    const w = h * 0.25;
                    if (rand() > 0.16) add({ x: face - side * (w / 2 + 0.25), y, z, w, h, side: 'z', tall: true, i: Math.floor(rand() * TALL_WORDS.length) });
                    y += h + 0.5 + rand() * 1.4;
                }
            }
            if (rand() > 0.3) add({ x: face - side * 0.12, y: 3.9, z: (b.z0 + b.z1) / 2, w: Math.min(5.6, b.z1 - b.z0 - 1), h: 1.3, side: 'x', tall: false, i: Math.floor(rand() * WIDE_WORDS.length), turn: side, lit: 1 });
        }
        if (front) {
            const [w, mid] = [b.x1 - b.x0, (b.x0 + b.x1) / 2];
            add({ x: mid, y: 3.9, z: b.z1 + 0.12, w: Math.min(6.4, w - 1.4), h: 1.5, side: 'z', tall: false, i: Math.floor(rand() * WIDE_WORDS.length), lit: 1 });
            if (b.x0 === WALL) return;
            for (let k = 0; k < 2; k += 1) {
                const h = 5 + rand() * 4;
                if (b.h > h + 9) add({ x: mix(b.x0 + 1.2, b.x1 - 1.2, k ? 0.96 : 0.06), y: 6.5 + rand() * (b.h - h - 9), z: b.z1 + 0.14, w: h * 0.25, h, side: 'z', tall: true, i: Math.floor(rand() * TALL_WORDS.length) });
            }
            // Щит на крыше
            if (rand() > 0.35) add({ x: mid, y: b.h + 1.6, z: b.z1 - 0.8, w: Math.min(w - 1, 11), h: Math.min(w - 1, 11) / 4, side: 'z', tall: false, i: Math.floor(rand() * WIDE_WORDS.length), lit: 0 });
        }
    });
    // Угол с большим экраном: вывеска над входом и столбик у угла
    add({ x: 14.6, y: 6.4, z: CROSS.wall + 0.3, w: 1.0, h: 4.0, side: 'z', tall: true, i: 9, c: '#ff2f6d', lit: 0 });
    add({ x: 23.5, y: 28.4, z: CROSS.wall - 0.7, w: 14, h: 3.5, side: 'z', tall: false, i: 0, c: '#f4f1e8', lit: 0 });
    return out;
}

/** Короба вывесок одной формой: лицо с письмом, бока тёмные. */
export function signsGeometry(signs) {
    const [position, normal, color, uv, sign] = [[], [], [], [], []];
    const c = new THREE.Color();
    signs.forEach((s) => {
        c.set(s.c);
        const cell = wordCell(s.i, s.tall);
        const deep = 0.12;
        const flat = (u, v, w) => (s.side === 'z' ? [s.x + u, s.y + v, s.z + w] : [s.x - s.turn * w, s.y + v, s.z + s.turn * u]);
        const nor = (u, v, w) => (s.side === 'z' ? [u, v, w] : [-s.turn * w, v, s.turn * u]);
        const [a, h] = [s.w / 2, s.h];
        const face = (pts, n, text) => [0, 1, 2, 0, 2, 3].forEach((k) => {
            position.push(...flat(...pts[k]));
            normal.push(...nor(...n));
            color.push(c.r, c.g, c.b);
            const [tu, tv] = [[0, 0], [1, 0], [1, 1], [0, 1]][k];
            uv.push(mix(cell[0], cell[2], tu), mix(cell[1], cell[3], tv));
            sign.push(text ? s.lit : 2, s.d);
        });
        face([[-a, 0, deep], [a, 0, deep], [a, h, deep], [-a, h, deep]], [0, 0, 1], true);
        face([[a, 0, -deep], [-a, 0, -deep], [-a, h, -deep], [a, h, -deep]], [0, 0, -1], true);
        face([[a, 0, deep], [a, 0, -deep], [a, h, -deep], [a, h, deep]], [1, 0, 0], false);
        face([[-a, 0, -deep], [-a, 0, deep], [-a, h, deep], [-a, h, -deep]], [-1, 0, 0], false);
        face([[-a, h, deep], [a, h, deep], [a, h, -deep], [-a, h, -deep]], [0, 1, 0], false);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aSign', new THREE.Float32BufferAttribute(sign, 2));
    return geo;
}

// ─── Свет улицы ─────────────────────────────────────────────────────────────

/** Фонари: вдоль проспекта и поперечной улицы. */
export const LAMPS = [
    ...[-1, 1].flatMap((s) => [-6, -46, -68, -90, -112].map((z) => [s * 9.8, z, s])),
    [-24, 9.2, 0], [27, 9.2, 0], [-48, 9.2, 0], [52, 9.2, 0],
];

/** Все источники для карты света: [x, z, высота, цвет, сила, гаснет ли с неоном]. */
export function lightSources(signs) {
    const white = '#ffe3bd';
    const out = signs.filter((s) => s.y < 26).map((s) => {
        const off = s.side === 'z' ? [0, 1.4] : [-s.turn * 1.4, 0];
        return [s.x + off[0], s.z + off[1], s.y + s.h * 0.4, s.c, s.w * s.h * (s.lit ? 0.55 : 0.4)];
    });
    LAMPS.forEach(([x, z, s]) => out.push([x - s * 1.8, z + (s ? 0 : 1.6), 7, white, 7]));
    // Большой экран заливает перекрёсток, витрины — тротуары
    [18, 23.5, 29].forEach((x) => out.push([x, 9.5, 9, '#7fb4ff', 22]));
    [-10, -4, 1].forEach((z) => out.push([10.5, z, 9, '#ff7fb0', 9]));
    for (let z = -42; z > -140; z -= 7) [-1, 1].forEach((s) => out.push([s * 11.6, z, 2, '#ffe9cf', 2.2]));
    for (let x = 15; x < 78; x += 6) out.push([x, 7.6, 2, '#ffe9cf', 2.4]);
    for (let x = -48; x > -78; x -= 6) out.push([x, 7.6, 2, '#ffe9cf', 2.4]);
    return out;
}

/** Карта света улицы (вид сверху): сколько цветного света падает на землю. */
export function glowTexture(sources, w = 128, h = 160) {
    const data = new Float32Array(w * h * 3);
    const c = new THREE.Color();
    sources.forEach(([x, z, y, tone, power]) => {
        c.set(tone);
        const reach = 26;
        const px = (v) => ((v - CITY.cx) / CITY.x + 0.5) * w;
        const pz = (v) => ((v - CITY.cz) / CITY.z + 0.5) * h;
        for (let j = Math.max(0, Math.floor(pz(z - reach))); j < Math.min(h, pz(z + reach)); j += 1) {
            for (let i = Math.max(0, Math.floor(px(x - reach))); i < Math.min(w, px(x + reach)); i += 1) {
                const dx = ((i + 0.5) / w - 0.5) * CITY.x + CITY.cx - x;
                const dz = ((j + 0.5) / h - 0.5) * CITY.z + CITY.cz - z;
                const r2 = dx * dx + dz * dz;
                if (r2 > reach * reach) continue;
                const k = (power / (r2 + y * y * 0.8 + 5)) * (1 - r2 / (reach * reach));
                const at = (j * w + i) * 3;
                data[at] += c.r * k;
                data[at + 1] += c.g * k;
                data[at + 2] += c.b * k;
            }
        }
    });
    const out = new Uint16Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
        for (let k = 0; k < 3; k += 1) out[i * 4 + k] = THREE.DataUtils.toHalfFloat(data[i * 3 + k]);
        out[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

// ─── Улица: эстакада, фонари, провода, автоматы ─────────────────────────────

/** Всё неподвижное на улице, кроме домов и храма. */
export function streetGeometry() {
    const { box, beam, quad, turn, done } = packer();
    const rand = seededRandom(0x57ee7);
    const steel = '#4b5a55';
    const dark = '#2c3033';
    // Эстакада: балки с рёбрами над проспектом, опоры, перила
    const [z0, z1, y] = [RAIL.z0, RAIL.z1, RAIL.y];
    box(0, y - 1.7, (z0 + z1) / 2, 260, 1.4, z1 - z0 - 0.4, '#5a5d5e');
    [z0, z1].forEach((z) => {
        box(0, y - 1.9, z, 260, 1.9, 0.28, steel);
        box(0, y - 0.06, z, 260, 0.16, 0.6, '#5c6d66');
        box(0, y - 1.98, z, 260, 0.16, 0.6, '#5c6d66');
        for (let x = -60; x <= 60; x += 1.6) box(x, y - 1.85, z + Math.sign(z - (z0 + z1) / 2) * 0.2, 0.12, 1.75, 0.14, steel);
        for (let x = -100; x <= 100; x += 2.5) box(x, y + 0.1, z, 0.06, 1.05, 0.06, dark);
        box(0, y + 1.1, z, 260, 0.06, 0.06, dark);
        box(0, y + 0.6, z, 260, 0.04, 0.04, dark);
    });
    // Габаритная полоса: сколько высоты под мостом
    for (let x = -8.5; x < 8.5; x += 1) quad([x, y - 1.95, z1 + 0.32], [x + 0.5, y - 1.95, z1 + 0.32], [x + 1, y - 1.5, z1 + 0.32], [x + 0.5, y - 1.5, z1 + 0.32], '#d8a21c', 0.12);
    for (let x = -106; x <= 106; x += 11) {
        if (Math.abs(x) < 9) continue;
        [z0 + 1.2, z1 - 1.2].forEach((z) => box(x, 0, z, 1, y - 1.8, 1, '#6a6b69'));
        box(x, y - 2.5, (z0 + z1) / 2, 1.2, 0.8, z1 - z0 - 0.6, '#6a6b69');
    }
    [-10.6, 10.6].forEach((x) => [z0 + 0.6, z1 - 0.6].forEach((z) => { box(x, 0, z, 0.7, y - 1.9, 0.7, steel); box(x, 0, z, 1.1, 0.5, 1.1, '#7c7b76'); }));
    // Рельсы, опоры контактной сети и провод
    RAIL.tracks.forEach((z) => [-0.53, 0.53].forEach((d) => box(0, y - 0.3, z + d, 260, 0.16, 0.08, '#8b8f92')));
    for (let x = -96; x <= 96; x += 24) {
        [z0 + 0.35, z1 - 0.35].forEach((z) => box(x, y - 0.2, z, 0.18, 6, 0.18, dark));
        box(x, y + 5.6, (z0 + z1) / 2, 0.16, 0.2, z1 - z0 - 0.7, dark);
    }
    RAIL.tracks.forEach((z) => { box(0, y + 4.55, z, 260, 0.03, 0.03, dark); box(0, y + 5.2, z, 260, 0.025, 0.025, dark); });
    // Красные фонарики закусочных под эстакадой
    for (let i = 0; i < 22; i += 1) {
        const x = (i < 11 ? -14.5 - i * 1.7 : 14.5 + (i - 11) * 1.7);
        turn(x, y - 3.5, z1 + 0.55, [[0.08, 0], [0.24, 0.12], [0.29, 0.36], [0.24, 0.6], [0.08, 0.72]], 10, () => ['#ff4a24', 1.5]);
    }
    // Фонари
    LAMPS.forEach(([x, z, s]) => {
        turn(x, 0, z, [[0.14, 0], [0.11, 0.8], [0.07, 1], [0.055, 7.4], [0.01, 7.45]], 8, () => ['#3a3f42']);
        const to = s ? [x - s * 2, 7.7, z] : [x, 7.7, z + 2];
        beam([x, 7.3, z], to, 0.045, '#3a3f42');
        box(to[0], 7.58, to[2], s ? 0.9 : 0.3, 0.1, s ? 0.3 : 0.9, '#4a4f52');
        box(to[0], 7.54, to[2], s ? 0.8 : 0.22, 0.05, s ? 0.22 : 0.8, '#ffe6c4', 2.6);
    });
    // Столбы с трансформаторами и паутина проводов вдоль поперечной улицы
    const poles = [-104, -84, -66, -50, 36, 50, 66, 84, 104];
    poles.forEach((x) => {
        turn(x, 0, 6.9, [[0.19, 0], [0.13, 11.5], [0.01, 11.55]], 9, () => ['#77756f']);
        [9.4, 10.3, 11].forEach((h) => box(x, h, 6.9, 0.1, 0.1, 1.8, '#5c5f60'));
        turn(x + 0.42, 7.6, 6.9, [[0.01, 0], [0.3, 0], [0.3, 0.95], [0.01, 1]], 10, () => ['#8f938f']);
    });
    const cable = (a, b, sag) => {
        const at = (t) => [mix(a[0], b[0], t), mix(a[1], b[1], t) - Math.sin(Math.PI * t) * sag, mix(a[2], b[2], t)];
        for (let i = 0; i < 8; i += 1) beam(at(i / 8), at((i + 1) / 8), 0.022, '#15171a');
    };
    [poles.filter((x) => x < 0), poles.filter((x) => x > 0)].forEach((row) => row.slice(1).forEach((x, i) => {
        for (let k = 0; k < 7; k += 1) cable([row[i], 9.4 + (k % 3) * 0.8, 6.1 + (k % 4) * 0.5], [x, 9.4 + (k % 3) * 0.8, 6.1 + (k % 4) * 0.5], 0.35 + rand() * 0.5);
    }));
    // Автоматы с напитками: светятся на каждом углу
    [[12.3, -20, -1], [12.3, -21.3, -1], [-12.3, -40, 1], [-12.3, -41.3, 1], [36.5, 6.6, 0], [37.8, 6.6, 0], [-47.5, 6.6, 0], [12.3, -52, -1]].forEach(([x, z, s], k) => {
        const body = ['#c8282c', '#e6e8ea', '#2b63b8'][k % 3];
        const face = (u, v0, v1, w, col, g) => (s ? box(x + s * 0.42, v0, z + u, 0.03, v1 - v0, w, col, g) : box(x + u, v0, z + 0.42, w, v1 - v0, 0.03, col, g));
        box(x, 0, z, s ? 0.8 : 1.1, 1.9, s ? 1.1 : 0.8, body);
        face(0, 0.95, 1.8, 0.96, '#eaf4ff', 1.6);
        for (let r = 0; r < 3; r += 1) for (let i = 0; i < 6; i += 1) (s ? box(x + s * 0.45, 1.02 + r * 0.26, z - 0.4 + i * 0.16, 0.03, 0.18, 0.08, NEON[(i + r * 2) % 7], 0.35) : box(x - 0.4 + i * 0.16, 1.02 + r * 0.26, z + 0.45, 0.08, 0.18, 0.03, NEON[(i + r * 2) % 7], 0.35));
    });
    // Столбики и ограждение вдоль тротуаров
    for (let z = -8; z > -24; z -= 2) [-1, 1].forEach((s) => box(s * 9.4, 0, z, 0.09, 0.85, 0.09, '#8f9396'));
    [-1, 1].forEach((s) => { box(s * 9.4, 0.78, -15.5, 0.06, 0.07, 16, '#8f9396'); box(s * 9.4, 0.42, -15.5, 0.05, 0.05, 16, '#8f9396'); });
    // Бордюры
    [-1, 1].forEach((s) => {
        box(s * (ROAD + 0.1), 0, -74, 0.2, 0.13, 160, '#7d7c78');
        box(s * 70, 0, CROSS.z0 - 0.1, 114, 0.13, 0.2, '#7d7c78');
        box(s * 70, 0, CROSS.z1 + 0.1, 114, 0.13, 0.2, '#7d7c78');
    });
    // Мачты светофоров, сами огни рисует сцена
    SIGNALS.forEach(({ pole, at }) => {
        turn(pole[0], 0, pole[1], [[0.12, 0], [0.09, 6.1], [0.01, 6.15]], 8, () => ['#5c6163']);
        beam([pole[0], 5.9, pole[1]], [at[0], 5.9, at[1]], 0.05, '#5c6163');
        const along = Math.abs(at[2]) > 0.5;
        box(at[0], 5.35, at[1], along ? 1.35 : 0.26, 0.42, along ? 0.26 : 1.35, '#23282a');
    });
    return done();
}

/** Светофоры: столб, коробка и куда она смотрит (z или x). phase — чей сигнал. */
export const SIGNALS = [
    { pole: [-9.6, 9.4], at: [-5.4, 9.4, 1], phase: 0 },
    { pole: [9.6, 24.6], at: [5.4, 24.6, -1], phase: 0 },
    { pole: [-9.6, 9.6], at: [-9.6, 13, 0], phase: 1 },
    { pole: [9.6, 24.4], at: [9.6, 21, 0], phase: 1 },
];

/** Токийская башня: решётка в бело-оранжевых поясах. */
export function beaconGeometry() {
    const { beam, box, done } = packer();
    const tall = 150;
    const half = (t) => 21 * (1 - t) ** 2.1 + 1.2 * (1 - t) + 0.5;
    const levels = 22;
    const at = (j, s, u) => { const t = j / levels; return [half(t) * s, tall * t, half(t) * u]; };
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let j = 0; j < levels; j += 1) {
        const tone = j < 13 || j % 2 ? '#ff5a1c' : '#ffe9d6';
        const g = 0.85 + 0.35 * (1 - j / levels);
        const thick = mix(0.75, 0.22, j / levels);
        corners.forEach(([s, u], i) => {
            const [s2, u2] = corners[(i + 1) % 4];
            beam(at(j, s, u), at(j + 1, s, u), thick, tone, g);
            beam(at(j, s, u), at(j + 1, s2, u2), thick * 0.5, tone, g);
            beam(at(j, s2, u2), at(j + 1, s, u), thick * 0.5, tone, g);
            beam(at(j + 1, s, u), at(j + 1, s2, u2), thick * 0.45, tone, g);
        });
    }
    box(0, 62, 0, 15, 5, 15, '#fff0dc', 1.5);
    box(0, 104, 0, 7, 3, 7, '#fff0dc', 1.5);
    box(0, tall, 0, 0.7, 18, 0.7, '#ff5a1c', 0.8);
    box(0, tall + 18, 0, 1.3, 1.3, 1.3, '#ff2a1a', -4);
    return done();
}

/** Красные огни на крышах высоток: мигают. */
export function roofLightsGeometry(plan) {
    const { box, done } = packer();
    plan.filter((b) => b.h > 58).forEach((b) => [[b.x0, b.z1], [b.x1, b.z1], [b.x0, b.z0], [b.x1, b.z0]].forEach(([x, z], i) => {
        const pull = 0.13;
        const [mx, mz] = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
        if (i < 2) box(mix(x, mx, pull * 2), b.h + 0.4, mix(z, mz, pull * 2), 0.9, 0.9, 0.9, '#ff2414', -5);
    }));
    return done();
}

// ─── Поезда, машины, люди ───────────────────────────────────────────────────

/** Скруглённое сечение: точки по кругу, полуширина a, от y0 до y1. */
const ring = (x, a, y0, y1, n, power = 0.32) => Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const e = (v) => Math.sign(v) * Math.abs(v) ** power;
    return [x, (y0 + y1) / 2 + e(s) * ((y1 - y0) / 2), e(c) * a];
});

export const CAR_LONG = 19.6;

/** Вагон вдоль x. kind: 0 — городской с зелёной полосой, 1 — синкансэн; nose — кабина. */
export function trainGeometry(kind, nose) {
    const { box, skin, quad, done } = packer();
    const rand = seededRandom(0x7a1 + kind * 7 + (nose ? 3 : 0));
    const half = CAR_LONG / 2 - 0.15;
    const shell = kind ? '#e9edf0' : '#b9bfc3';
    const [a, y0, y1] = [1.45, 0.55, 3.85];
    const xs = [-half, -half + 0.12];
    const cuts = nose && kind ? [half - 7, half - 5.4, half - 3.8, half - 2.2, half - 0.9, half - 0.05] : [half - 0.12, half];
    const rings = [...xs, ...cuts].map((x) => {
        const p = nose && kind ? ramp(half - 7, half, x) ** 1.35 : 0;
        return ring(x, a * (1 - p * 0.62), y0 + 0.02, mix(y1, 1.35, p), 20, mix(0.3, 0.7, p));
    });
    skin(rings, (j, i) => [i < 1 || i > 18 || (i > 8 && i < 11) ? '#9aa1a6' : shell]);
    const last = rings[rings.length - 1];
    last.forEach((p, i) => { const q = last[(i + 1) % last.length]; quad([p[0], (y0 + y1) / 2 * (kind && nose ? 0.45 : 1), 0], p, q, q, nose ? '#20262b' : '#6b7074'); });
    rings[0].forEach((p, i) => { const q = rings[0][(i + 1) % 20]; quad([p[0], (y0 + y1) / 2, 0], q, p, p, '#6b7074'); });
    box(0, 0.05, 0, CAR_LONG - 2.4, 0.6, 2.2, '#2b2e30');
    [-6.6, 6.6].forEach((x) => box(x, 0, 0, 2.6, 0.7, 2, '#1c1e20'));
    const end = nose && kind ? half - 6.6 : half - 0.7;
    [-1, 1].forEach((s) => {
        const z = s * (a + 0.012);
        const pane = (x0, x1, v0, v1, col, g, out = 0) => (s > 0
            ? quad([x0, v0, z + out], [x1, v0, z + out], [x1, v1, z + out], [x0, v1, z + out], col, g)
            : quad([x1, v0, z - out], [x0, v0, z - out], [x0, v1, z - out], [x1, v1, z - out], col, g));
        // Полоса вдоль борта: по ней поезд узнают
        pane(-half + 0.1, end + 0.6, kind ? 1.55 : 3.05, kind ? 1.75 : 3.2, kind ? '#1c4fa8' : '#5fae2c', 0.25);
        if (!kind) pane(-half + 0.1, end + 0.6, 1.5, 1.62, '#5fae2c', 0.2);
        const step = kind ? 1.05 : 1.62;
        for (let x = -half + 0.7; x + step * 0.8 < end; x += step) {
            const door = !kind && Math.round((x + half) / step) % 3 === 1;
            const tone = new THREE.Color('#fff2d8').multiplyScalar(0.75 + rand() * 0.3);
            pane(x, x + step * (kind ? 0.55 : 0.8), door ? 1.15 : kind ? 2.05 : 1.85, kind ? 2.7 : 2.85, tone, 0.95);
            if (door) pane(x + step * 0.39, x + step * 0.42, 0.75, 2.95, '#5b6064', 0, 0.01);
            // Головы и плечи пассажиров против света
            if (rand() > 0.35) {
                const cx = x + step * (0.15 + rand() * 0.4);
                const foot = door ? 1.15 : kind ? 2.05 : 1.85;
                pane(cx, cx + 0.34, foot, foot + 0.3 + rand() * 0.1, '#2a2420', 0.05, 0.008);
                pane(cx + 0.09, cx + 0.25, foot + 0.3, foot + 0.55 + rand() * 0.12, '#2a2420', 0.05, 0.008);
            }
        }
    });
    if (nose) {
        const [x, y] = kind ? [half - 0.75, 1.25] : [half + 0.03, 1.2];
        [-0.75, 0.75].forEach((z) => box(x, y, z * (kind ? 0.72 : 1), 0.12, 0.2, 0.34, '#fff6e0', 3.5));
        if (!kind) { quad([x, 1.9, 1.15], [x, 1.9, -1.15], [x, 3.2, -1.15], [x, 3.2, 1.15], '#27353f', 0.3); quad([x + 0.01, 3.3, 0.7], [x + 0.01, 3.3, -0.7], [x + 0.01, 3.6, -0.7], [x + 0.01, 3.6, 0.7], '#ffb040', 1.6); } else quad([half - 3.7, 2.62, 0.55], [half - 3.7, 2.62, -0.55], [half - 5, 3.22, -0.6], [half - 5, 3.22, 0.6], '#1b2329');
    }
    for (let x = -7; x < 8; x += 4.6) box(x, y1 - 0.02, 0, 2.4, 0.28, 1.5, '#8d9397');
    return done();
}

/** Машина вдоль x, нос к +x. kind: 0 седан, 1 такси, 2 кей-кар, 3 автобус. aGlow > 20 — стоп-сигнал. */
export function carGeometry(kind) {
    const { box, skin, turn, quad, done } = packer();
    const [long, a, roof] = [[4.5, 0.86, 1.42], [4.4, 0.85, 1.72], [3.4, 0.74, 1.76], [10.4, 1.24, 3.1]][kind];
    const h = long / 2;
    const paint = new THREE.Color(1, 1, 1);
    const glass = '#0f1519';
    const N = 16;
    const bus = kind === 3;
    const hood = bus ? 1.2 : 0.86;
    // Кузов: низ, крылья, капот и багажник
    const body = [[-h, 0.72], [-h + 0.12, 0.93], [-h + 0.8, 1], [0, 1], [h - 0.9, 0.98], [h - 0.18, 0.9], [h, 0.66]].map(([x, k]) => ring(x, a * mix(0.86, 1, k), 0.26, 0.26 + (hood - 0.2) * k + 0.06, N, 0.42));
    skin(body, () => [paint]);
    [body[0], body[6]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], 0.55, 0], ...(j ? [p, q, q] : [q, p, p]), paint); }));
    // Кабина: стёкла тёмные, крыша в цвет
    const cab = bus ? [[-h + 0.05, 1], [-h + 0.25, 1], [h - 0.4, 1], [h - 0.05, 0.94]] : [[[-1.75, 0.02], [-1.2, 0.96], [-0.2, 1], [0.35, 0.97], [1.3, 0.02]], [[-2.0, 0.02], [-1.85, 0.94], [-0.3, 1], [0.65, 0.97], [1.45, 0.02]], [[-1.62, 0.02], [-1.55, 0.95], [-0.2, 1], [0.85, 0.97], [1.3, 0.02]]][kind];
    const cabin = cab.map(([x, k]) => ring(x, a * mix(0.94, 0.84, bus ? 0.2 : k), hood - 0.12, mix(hood + 0.04, roof, k), N, 0.36));
    skin(cabin, (j, i) => { const side = Math.sin(((i + 0.5) / N) * Math.PI * 2); return side > 0.93 && (bus || (j > 0 && j < cab.length - 2)) ? [paint] : [glass, bus && side < 0.9 ? 0 : 0]; });
    if (bus) for (let x = -h + 0.6; x < h - 1; x += 1.35) [-1, 1].forEach((s) => quad([x, 1.55, s * a * 0.985], ...(s > 0 ? [[x + 1.15, 1.55, a * 0.985], [x + 1.15, 2.55, a * 0.95], [x, 2.55, a * 0.95]] : [[x, 2.55, -a * 0.95], [x + 1.15, 2.55, -a * 0.95], [x + 1.15, 1.55, -a * 0.985]]), '#ffeccb', 0.6));
    // Стойка между дверями
    if (!bus) [-1, 1].forEach((s) => box(-0.35, hood - 0.02, s * a * 0.9, 0.09, roof - hood - 0.08, 0.05, '#0a0c0e'));
    // Колёса
    const axle = bus ? 3.1 : h - 0.85;
    const wheel = bus ? 0.48 : 0.32;
    [-axle, axle].forEach((x) => [-1, 1].forEach((s) => {
        const rim = [[0.001, 0.13], [wheel * 0.55, 0.13], [wheel * 0.62, 0.1], [wheel, 0.09], [wheel, -0.1]];
        const pts = rim.map(([r, d]) => Array.from({ length: 14 }, (_, i) => { const t = (i / 14) * Math.PI * 2 * s; return [x + Math.cos(t) * r, wheel + Math.sin(t) * r, s * (a - 0.1 + d)]; }));
        skin(pts, (j) => [j < 2 ? '#8b9094' : '#101214']);
    }));
    // Фары, стоп-сигналы, номер
    [-1, 1].forEach((s) => {
        // Огни светят только в свою сторону: коробки сияли бы и сверху
        const [zf, zr, tall] = [s * a * 0.66, s * a * 0.7, bus ? 0.4 : 0.17];
        box(h - 0.12, 0.54, zf, 0.16, 0.19, 0.4, '#23282c');
        quad([h - 0.03, 0.56, zf + 0.17], [h - 0.03, 0.56, zf - 0.17], [h - 0.03, 0.71, zf - 0.17], [h - 0.03, 0.71, zf + 0.17], '#fff3dc', 3.6);
        box(-h + 0.12, 0.6, zr, 0.16, tall + 0.04, 0.32, '#23282c');
        quad([-h + 0.03, 0.62, zr - 0.14], [-h + 0.03, 0.62, zr + 0.14], [-h + 0.03, 0.62 + tall, zr + 0.14], [-h + 0.03, 0.62 + tall, zr - 0.14], '#ff1a0c', 24);
    });
    box(-h - 0.02, 0.5, 0, 0.03, 0.17, 0.36, '#e8e8e0', 0.5);
    if (kind === 1) { box(-0.3, roof - 0.02, 0, 0.2, 0.17, 0.5, '#ffdf8a', 1.3); box(0.95, hood + 0.12, 0.35, 0.02, 0.1, 0.24, '#ff3a1a', 3); }
    if (bus) box(h - 0.03, 2.62, 0, 0.05, 0.3, 1.7, '#ffa63a', 2.4);
    turn(0, 0.12, 0, [[0.001, 0], [a * 0.9, 0], [a * 0.9, 0.16]], 8, () => ['#08090a']);
    return done();
}

/**
 * Пешеход лицом к +x, рост 1. Цвет вершины с синим > 1 — метка: куртку
 * и зонт красит шейдер. aGlow здесь — часть тела: 1 левая нога, 2 правая,
 * 3 куртка, 4 зонт, 5 волосы или кепка.
 */
export function walkerGeometry(umbrella, detail) {
    const { skin, turn, beam, done } = packer();
    const sides = detail ? 9 : 6;
    const trousers = '#1d2026';
    [-1, 1].forEach((s) => {
        const leg = [[0.5, 0.055, 0], [0.27, 0.042, 0.008], [0.05, 0.034, -0.005]];
        turnLimb(skin, leg.map(([y, r, x]) => [x, y, s * 0.052, r]), sides, trousers, s < 0 ? 1 : 2);
        turnLimb(skin, [[-0.02, 0.045, s * 0.052, 0.03], [0.075, 0.03, s * 0.054, 0.026], [0.1, 0.02, s * 0.054, 0.004]], sides, '#0d0e10', s < 0 ? 1 : 2);
    });
    // Пальто: полы, талия, плечи
    const coat = [[0.4, 0.1, 0.125], [0.52, 0.088, 0.11], [0.63, 0.075, 0.1], [0.75, 0.078, 0.118], [0.82, 0.06, 0.1], [0.855, 0.03, 0.04]];
    skin(coat.map(([y, rx, rz]) => Array.from({ length: sides + 2 }, (_, i) => { const t = -(i / (sides + 2)) * Math.PI * 2; return [Math.cos(t) * rx, y, Math.sin(t) * rz]; })), () => ['#ffffff', 3]);
    const hand = umbrella ? [0.13, 0.72, 0.06] : [0.05, 0.46, 0.13];
    [[1, hand], [-1, [0.03, 0.45, -0.14]]].forEach(([s, h]) => {
        turnLimb(skin, [[0, 0.8, s * 0.1, 0.034], [umbrella && s > 0 ? 0.05 : 0, 0.64, s * 0.135, 0.03], [...h, 0.022]], 6, '#ffffff', 3);
    });
    turn(0.012, 0.855, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.056, 0.08], [0.046, 0.12], [0.001, 0.142]], sides, () => ['#d9a582', 0]);
    turn(-0.004, 0.905, 0, [[0.058, 0], [0.066, 0.045], [0.05, 0.088], [0.001, 0.104]], sides, () => ['#ffffff', 5]);
    if (umbrella) {
        beam([0.12, 0.7, 0.05], [0.05, 1.22, 0.02], 0.005, '#c9ccd0', 0);
        // Купол из восьми клиньев: спицы оттягивают край
        const dome = [[0.31, 1.06], [0.24, 1.145], [0.13, 1.195], [0.001, 1.215]].map(([r, y]) => Array.from({ length: 16 }, (_, i) => {
            const t = -(i / 16) * Math.PI * 2;
            const k = i % 2 ? 0.93 : 1;
            return [0.06 + Math.cos(t) * r * k, y + (i % 2 ? r * 0.05 : 0), 0.02 + Math.sin(t) * r * k];
        }));
        skin(dome, () => ['#ffffff', 4]);
    }
    return done();
}

/** Рука или нога: кольца вокруг оси из точек [x, y, z, радиус]. */
function turnLimb(skin, joints, sides, tone, part) {
    skin(joints.map(([x, y, z, r]) => Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2;
        return [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    })), () => [tone, part]);
}

// ─── Храм ───────────────────────────────────────────────────────────────────

/** Крыша с загнутыми углами: половина w, свес, от y вверх на rise. */
function roofRings(cx, cz, w, y, rise, tip, lift, n) {
    const rows = 9;
    return Array.from({ length: rows }, (_, j) => {
        const t = j / (rows - 1);
        const half = mix(w, tip, t);
        const out = [];
        for (let side = 0; side < 4; side += 1) {
            for (let i = 0; i < n; i += 1) {
                const u = (i / n) * 2 - 1;
                const [x, z] = [[u, 1], [1, -u], [-u, -1], [-1, u]][side];
                // Скат вогнутый, углы взлетают
                const corner = Math.abs(u) ** 3.4 * lift * (1 - t) ** 2;
                out.push([cx + x * half * (1 + corner * 0.03), y + rise * t ** 1.55 + corner, cz + z * half * (1 + corner * 0.03)]);
            }
        }
        return out;
    });
}

/** Пагода, ворота с фонарём, каменные фонари, ограда. Подсветка снизу лежит в aGlow. */
export function templeGeometry(detail) {
    const { box, skin, turn, beam, done } = packer();
    const [px, pz] = TEMPLE.pagoda;
    const red = '#b5331f';
    const tile = '#3b4146';
    const cream = '#eaddc2';
    const n = detail ? 14 : 8;
    box(px, 0, pz, 11.5, 0.5, 11.5, '#8a8880');
    box(px, 0.5, pz, 10.4, 0.5, 10.4, '#9c998f');
    for (let f = 0; f < 5; f += 1) {
        const y = 1 + f * 4.7;
        const w = 3.55 - f * 0.36;
        const eave = w + 2.5;
        box(px, y, pz, w * 2, 3.1, w * 2, cream, 0.16);
        // Столбы, балки, решётки, двери
        for (let i = 0; i <= 3; i += 1) {
            const u = mix(-w, w, i / 3);
            [[u, w], [u, -w], [w, u], [-w, u]].forEach(([dx, dz]) => box(px + dx, y, pz + dz, 0.34, 3.1, 0.34, red, 0.3));
        }
        [0.25, 1.5, 2.8].forEach((h) => { box(px, y + h, pz, w * 2 + 0.24, 0.2, w * 2 + 0.24, red, 0.3); });
        box(px, y + 0.45, pz + w + 0.03, w * 0.6, 2.2, 0.08, '#5d2a1c', 0.5);
        [-0.66, 0.66].forEach((u) => { for (let k = -3; k <= 3; k += 1) box(px + u * w + k * 0.13, y + 0.6, pz + w + 0.04, 0.05, 0.85, 0.06, '#3f6a4c', 0.35); });
        // Кронштейны под свесом: три яруса
        for (let k = 0; k < 3; k += 1) box(px, y + 3.0 + k * 0.17, pz, (w + 0.4 + k * 0.45) * 2, 0.13, (w + 0.4 + k * 0.45) * 2, k % 2 ? '#d8b25a' : red, 0.42);
        for (let i = 0; i < 18; i += 1) { const u = mix(-eave, eave, (i + 0.5) / 18) * 0.94; [[u, 1, 0], [u, -1, 0], [u, 1, 1], [u, -1, 1]].forEach(([q, s, t]) => (t ? beam([px + s * (w + 0.6), y + 3.55, pz + q], [px + s * (eave - 0.2), y + 3.5, pz + q], 0.05, red, 0.5) : beam([px + q, y + 3.55, pz + s * (w + 0.6)], [px + q, y + 3.5, pz + s * (eave - 0.2)], 0.05, red, 0.5))); }
        const roof = roofRings(px, pz, eave, y + 3.6, f === 4 ? 2.4 : 1.35, f === 4 ? 0.3 : w - 0.2, 0.85, n);
        skin(roof, (j, i) => [i % 2 ? tile : '#2c3135', 0.02]);
        // Испод свеса ловит прожектор
        skin([...roof.slice(0, 2)].reverse().map((r, j) => r.map(([x, yy, z]) => [mix(x, px, j ? 0 : 0.3), yy - 0.12, mix(z, pz, j ? 0 : 0.3)])), () => ['#a8492e', 0.55]);
        // Балкон с перилами
        if (f) [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(([sx, sz]) => { const r = w + 0.62; [0.5, 0.85].forEach((h) => box(px + sx * r, y + h - 0.2, pz + sz * r, sx ? 0.08 : r * 2, 0.08, sz ? 0.08 : r * 2, red, 0.35)); });
        // Колокольчики по углам
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz]) => turn(px + sx * eave * 0.97, y + 3.75, pz + sz * eave * 0.97, [[0.13, 0], [0.09, 0.22], [0.01, 0.3]], 6, () => ['#d8b25a', 0.4]));
    }
    // Шпиль с кольцами
    const top = 1 + 4 * 4.7 + 3.6 + 2.3;
    box(px, top, pz, 0.14, 6.4, 0.14, '#d8b25a', 0.35);
    for (let k = 0; k < 9; k += 1) turn(px, top + 0.9 + k * 0.46, pz, [[0.3, 0], [0.62 - k * 0.03, 0.05], [0.3, 0.1]], 12, () => ['#d8b25a', 0.45]);
    turn(px, top + 6.1, pz, [[0.01, 0], [0.24, 0.24], [0.01, 0.6]], 8, () => ['#ffd98a', 0.9]);

    // Ворота с большим красным фонарём, лицом к перекрёстку
    const [gx, gz] = [-24, 2.4];
    [-3.6, -1.7, 1.7, 3.6].forEach((x) => [-1.1, 1.1].forEach((z) => { box(gx + x, 0, gz + z, 0.62, 0.35, 0.62, '#8a8880'); turn(gx + x, 0.35, gz + z, [[0.25, 0], [0.25, 4.6]], 10, () => [red, 0.34]); }));
    [3.2, 4.4].forEach((y) => box(gx, y, gz, 8.3, 0.34, 2.8, red, 0.34));
    box(gx, 4.7, gz, 8.9, 0.26, 3.4, '#d8b25a', 0.4);
    [-2.65, 2.65].forEach((x) => box(gx + x, 0.35, gz, 1.5, 2.9, 1.9, '#7d2417', 0.18));
    const gate = roofRings(0, 0, 1, 0, 1, 0.42, 0.5, n).map((r) => r.map(([x, y, z]) => [gx + x * 5.9, 4.95 + y * 2.3, gz + z * 3.1]));
    skin(gate, (j, i) => [i % 2 ? tile : '#2c3135', 0.02]);
    skin([gate[1], gate[0]].map((r, j) => r.map(([x, y, z]) => [mix(x, gx, j ? 0 : 0.3), y - 0.1, mix(z, gz, j ? 0 : 0.3)])), () => ['#a8492e', 0.55]);
    box(gx, 7.15, gz, 5.4, 0.42, 0.5, tile);
    turn(gx, 1.75, gz, [[0.5, 0], [0.9, 0.18], [1.12, 0.75], [1.12, 1.35], [0.9, 1.9], [0.5, 2.05]], 18, (j, i) => (j === 0 || j === 4 ? ['#1c1512', 0.1] : [i % 9 > 6 ? '#1c1512' : '#ff3a1c', 1.5]));

    // Дорожка к пагоде и каменные фонари с огнём
    for (let i = 0; i < 9; i += 1) box(mix(-24, -29, i / 8), 0, mix(0, -7, i / 8), 3, 0.05, 1.1, i % 2 ? '#8d8a80' : '#9b978c');
    [[-20.5, -1.5], [-27, -1.5], [-21.5, -6], [-28.5, -4.5], [-23, -10.5], [-41, -4]].forEach(([x, z]) => {
        turn(x, 0, z, [[0.42, 0], [0.4, 0.22], [0.16, 0.3], [0.14, 1.05], [0.36, 1.2], [0.36, 1.28]], 6, () => ['#8f8d84', 0.05]);
        box(x, 1.28, z, 0.42, 0.42, 0.42, '#ffb75a', 1.15);
        turn(x, 1.7, z, [[0.56, 0], [0.3, 0.2], [0.1, 0.26], [0.09, 0.36], [0.01, 0.46]], 6, () => ['#7c7a72', 0.03]);
    });
    // Гирлянда бумажных фонарей над дорожкой
    for (let i = 0; i < 14; i += 1) {
        const t = i / 13;
        const [x, z] = [mix(-40, -15, t), mix(4.4, 4.6, t)];
        if (Math.abs(x - gx) < 5.6) continue;
        turn(x, 2.5 - Math.sin(t * Math.PI * 4) ** 2 * 0.2, z, [[0.09, 0], [0.24, 0.08], [0.28, 0.32], [0.24, 0.56], [0.09, 0.64]], 10, () => ['#ffd9a0', 1.05]);
    }
    beam([-40, 3.2, 4.4], [-29.5, 3.2, 4.45], 0.02, '#1a1a1a');
    beam([-18.5, 3.2, 4.55], [-14.4, 3.2, 4.6], 0.02, '#1a1a1a');
    // Ограда: белёная стена под черепицей
    [[-41.5, 6.6], [-16.8, 4.6]].forEach(([x, w]) => { box(x, 0, 4.6, w, 1.7, 0.4, '#cfc6b2', 0.1); box(x, 1.7, 4.6, w + 0.3, 0.16, 0.9, tile); box(x, 1.86, 4.6, w + 0.1, 0.16, 0.45, tile); });
    return done();
}

/** Сакура: ветвистый ствол и облако цветков. Лепестки светлее к краю кроны. */
export function sakuraGeometry(seed, detail) {
    const rand = seededRandom(seed * 911);
    const { beam, vert, done } = packer();
    const bark = '#3a2a26';
    const tips = [];
    const grow = (p, d, long, r, depth) => {
        const q = [p[0] + d[0] * long, p[1] + d[1] * long, p[2] + d[2] * long];
        beam(p, q, r, bark, 0.12);
        if (!depth) { tips.push(q); return; }
        for (let i = 0; i < 3; i += 1) {
            const a = rand() * 6.283 + i * 2.1;
            const n = [d[0] * 0.6 + Math.cos(a) * 0.75, d[1] * 0.45 + 0.18 + rand() * 0.3, d[2] * 0.6 + Math.sin(a) * 0.75];
            const l = Math.hypot(...n);
            grow(q, n.map((v) => v / l), long * (0.68 + rand() * 0.14), r * 0.6, depth - 1);
        }
        tips.push(q);
    };
    grow([0, 0, 0], [0.1, 0.99, 0.05], 1.9, 0.17, 3);
    const c = new THREE.Color();
    const each = detail ? 74 : 26;
    const mid = tips.reduce((s, p) => s + p[1], 0) / tips.length;
    tips.filter((p) => p[1] > 2).forEach((p) => {
        for (let i = 0; i < each; i += 1) {
            const v = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.75, rand() - 0.5).normalize().multiplyScalar(0.25 + rand() ** 0.6 * 0.72);
            const at = [p[0] + v.x, p[1] + v.y, p[2] + v.z];
            const s = (detail ? 0.075 : 0.13) * (0.7 + rand() * 0.6);
            const a = rand() * 6.283;
            const t = rand() * 1.4;
            const u = [Math.cos(a), Math.sin(t) * 0.5, Math.sin(a)];
            const w = [-Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)];
            c.set('#f3b3c6').lerp(new THREE.Color('#ffeef2'), rand() * 0.7);
            const n = [v.x, Math.abs(v.y) + 0.4, v.z];
            // Снизу крону подсвечивают фонари
            const g = 0.1 + 0.42 * ramp(mid + 1.6, mid - 1.4, at[1]);
            [[-1, -0.6], [1, -0.6], [0, 1]].forEach(([x, y]) => vert([0, 1, 2].map((k) => at[k] + (u[k] * x + w[k] * y) * s), n, c, g));
        }
    });
    return done();
}

export const SAKURA = [[-19.5, -9, 1.35], [-40.5, 0.5, 1.25], [-24, -18, 1.45], [-40, -20, 1.4], [-17.5, -17.5, 1.2], [-36, 1.6, 1]];

/** Парковка на месте храма: разметка, автоматы, табло. */
export function parkingGeometry() {
    const { box, turn, done } = packer();
    const { x0, x1, z0, z1 } = TEMPLE;
    box((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.06, z1 - z0, '#3b3d40');
    for (let r = 0; r < 3; r += 1) for (let i = 0; i <= 10; i += 1) box(x0 + 2.2 + i * 2.7, 0.06, z1 - 4.5 - r * 8.6, 0.12, 0.012, 5, '#d9d9d2', 0.12);
    turn(-15.5, 0, 4, [[0.12, 0], [0.12, 6.2]], 8, () => ['#8b8f92']);
    box(-15.5, 5.2, 4, 1.7, 1.7, 0.3, '#ffcf1a', 1.6);
    // Буква P на табло
    box(-15.85, 5.45, 4.17, 0.2, 1.2, 0.04, '#14161a');
    [[1.05, 0.5], [0.55, 0.5]].forEach(([y, w]) => box(-15.55, 5.4 + y, 4.17, w, 0.2, 0.04, '#14161a'));
    box(-15.3, 5.95, 4.17, 0.2, 0.7, 0.04, '#14161a');
    [[-22, 1], [-34, -12]].forEach(([x, z]) => { turn(x, 0, z, [[0.09, 0], [0.07, 7]], 8, () => ['#5c6163']); box(x, 7, z, 1.6, 0.12, 0.35, '#dff0ff', 2.6); });
    box(-18, 0.06, 4.2, 0.9, 1.6, 0.6, '#d8dadc');
    box(-18, 1, 4.52, 0.6, 0.4, 0.03, '#8fe0ff', 1.6);
    return done();
}
export const PARKED = Array.from({ length: 22 }, (_, i) => ({ x: TEMPLE.x0 + 3.55 + (i % 10) * 2.7, z: TEMPLE.z1 - 4.5 - Math.floor(i / 10) * 8.6 + 2.4, k: i % 7 })).filter((p) => p.k !== 3);

/** Карп-вымпел: их вывешивают к празднику детей. Хвост к −x, пасть в нуле. */
export function carpGeometry() {
    const { skin, done } = packer();
    const cuts = [[0, 0.24, 0.27], [-0.35, 0.29, 0.33], [-0.95, 0.26, 0.3], [-1.6, 0.16, 0.2], [-1.9, 0.1, 0.16], [-2.3, 0.03, 0.42]];
    skin(cuts.map(([x, a, h]) => Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * Math.PI * 2; return [x, Math.sin(t) * h, Math.cos(t) * a]; })), (j, i) => (j === 0 ? ['#ffffff', 0.35] : [(i + j) % 2 ? '#ffffff' : '#d8d8d8', 0.35]));
    return done();
}

// ─── Движение ───────────────────────────────────────────────────────────────

/** Цикл светофора, секунды: проспект, улица, все пешеходы сразу. */
export const CYCLE = { avenue: 13, cross: 8, walk: 19, gap: 2.5 };
export const CYCLE_LONG = CYCLE.avenue + CYCLE.cross + CYCLE.walk + CYCLE.gap * 3;

/** Чей сейчас ход: { who: 0 проспект, 1 улица, 2 люди, −1 никому, t: сколько идёт, n: номер цикла }. */
export function signalAt(time) {
    const n = Math.floor(time / CYCLE_LONG);
    let t = time - n * CYCLE_LONG;
    const turns = [[2, CYCLE.walk], [-1, CYCLE.gap], [0, CYCLE.avenue], [-1, CYCLE.gap], [1, CYCLE.cross], [-1, CYCLE.gap]];
    for (let i = 0; i < turns.length; i += 1) {
        if (t < turns[i][1]) return { who: turns[i][0], t, n, next: i };
        t -= turns[i][1];
    }
    return { who: -1, t: 0, n, next: 5 };
}

/** Углы перекрёстка, где ждут пешеходы. */
export const CORNERS = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
/** Точка ожидания на углу k: u, v — 0…1. */
export function waitAt(k, u, v) {
    const [sx, sz] = CORNERS[k];
    return [sx * (ROAD + 0.7 + u * (u > 0.75 ? 9 : 4.2)), sz ? CROSS.z1 + 0.7 + v * 3 : CROSS.z0 - 0.7 - v * 2.9];
}

/**
 * Полоса движения: машины держат дистанцию и встают у стоп-линии.
 * s — путь вдоль полосы, stop — где линия, end — длина.
 */
export function driveLane(lane, dt, green, jam) {
    const { cars, stop, end } = lane;
    const want = jam ? lane.full : lane.usual;
    cars.sort((a, b) => b.s - a.s);
    cars.forEach((car, i) => {
        const lead = cars[i - 1];
        let room = lead ? lead.s - lead.long / 2 - car.long / 2 - car.s - 1.5 : 1e3;
        if (jam) room = Math.min(room, lane.block - car.long / 2 - car.s);
        else if (!green && car.s + car.long / 2 <= stop + 0.6) room = Math.min(room, stop - car.long / 2 - car.s);
        const safe = Math.min(lane.speed, Math.sqrt(Math.max(0, room) * 2 * 3.2));
        const pull = car.v < safe ? 2.6 : 7;
        car.brake = car.v > safe + 0.15 || car.v < 0.4;
        car.v = Math.max(0, car.v + Math.min(pull * dt, Math.abs(safe - car.v)) * Math.sign(safe - car.v));
        car.s += Math.min(car.v * dt, Math.max(0, room));
    });
    // Уехавшие освобождают место новым у въезда
    lane.cars = cars.filter((car) => { if (car.s > end) lane.idle.push(car); return car.s <= end; });
    lane.wait -= dt;
    const tail = lane.cars.reduce((m, car) => Math.min(m, car.s - car.long / 2), 1e3);
    if (lane.cars.length < want && lane.idle.length && lane.wait < 0 && tail > 8) {
        const car = lane.idle.shift();
        car.s = 0;
        car.v = tail > 25 ? lane.speed * 0.8 : 2;
        lane.cars.push(car);
        lane.wait = jam ? 0.4 : 1.2 + (car.seed * 7) % 2.4;
    }
}

/** Полосы: движение левостороннее. at(s) → [x, z], turn — куда смотрит нос. */
export function makeLanes(seed, jam) {
    const rand = seededRandom(seed);
    const lane = (at, turn, stop, end, usual, full, speed, block, phase) => {
        const cars = Array.from({ length: full }, () => {
            const u = rand();
            const kind = u < 0.36 ? 0 : u < 0.72 ? 1 : u < 0.94 ? 2 : 3;
            return { kind, long: [4.5, 4.4, 3.4, 10.4][kind], s: 0, v: 0, seed: rand(), brake: true, tint: rand() };
        });
        const out = { at, turn, stop, end, usual, full, speed, block, phase, cars: [], idle: [], wait: 0 };
        // Начальная расстановка: в заторе впритык, обычно — через промежутки
        let s = jam ? block : stop;
        cars.forEach((car, i) => {
            s -= car.long / 2;
            if (i < (jam ? full : usual) && s > 0) { car.s = s; out.cars.push(car); } else out.idle.push(car);
            s -= car.long / 2 + (jam ? 1.6 : i < 2 ? 1.8 : 9 + rand() * 16);
        });
        return out;
    };
    const down = (x) => (s) => [x, -165 + s];
    const up = (x) => (s) => [x, 62 - s];
    return [
        lane(down(2.7), -Math.PI / 2, 170, 226, 8, 27, 11, 191, 0),
        lane(down(6.3), -Math.PI / 2, 170, 226, 7, 27, 10, 188, 0),
        lane(up(-2.7), Math.PI / 2, 33, 226, 7, 30, 11, 215, 0),
        lane(up(-6.3), Math.PI / 2, 33, 226, 6, 30, 10, 212, 0),
        lane((s) => [-110 + s, 13.6], 0, 96, 220, 3, 14, 9, 108, 1),
        lane((s) => [110 - s, 20.4], Math.PI, 96, 220, 3, 14, 9, 108, 1),
    ];
}

/** Для тестов и карты: стоит ли точка внутри дома. */
export const insideHouse = (plan, x, z) => plan.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
