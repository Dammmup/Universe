import * as THREE from 'three';
import { mix, packer, ramp, toWorld, turnLimb } from './cityForms';
import { seededRandom } from './geo';
import { hanziStrokes } from './hanzi';
import { block, circle, glowMap, skylineOf, soft, spin, wallsGeometry } from './massing';
import { fbm } from './noise';
import { cellOf } from './portSigns';

/**
 * Шэньчжэнь с портовой вышки на рассвете: слева цех с открытыми воротами, по
 * центру причал с беспилотными тележками, справа вода и судно под кранами, за
 * бухтой — башни в смоге. Единица — метр, причал на нуле.
 *
 * shift у башен — рисунок их светодиодов: 0 — нет, 1 — столбы, 2 — волна,
 * 3 — искры, 4 — кольца.
 */
export const EYE = [0, 21, 46];
/** Солнце встаёт за бухтой, между трубами и кранами. */
export const SUN = [-0.262, 0.125, -0.957];
export const SEA = -3.2;
/** Причал: кромка у воды и дальний конец. */
export const QUAY = { x: 15, end: -212 };
export const RAILS = [13, -4];
/** Последний кран ждёт судна: стрела поднята. */
export const CRANES = [-61.8, -100.5, -178];
/** Высота балки, шарнир стрелы, вершина. Сюда же кран ставит контейнер. */
export const CRANE = { y: 30, hinge: 15, back: -20, reach: 30, top: [10, 46], drop: 3.5 };
export const SHIP = { x: 30, bow: -12, stern: -152, half: 11, deck: 4.6 };
export const HALL = { x: -23.5, z: -15, turn: 0.34, half: 15, deep: 10, h: 8.6 };
export const BOOTH = { x: -5.4, z: -17.5 };
export const MAST = { x: -6, z: -24.5, h: 25 };
export const BOX = { long: 12.2, wide: 2.44, tall: 2.59 };

const RED = '#c8401f';
const STEEL = '#8d979e';

// ─── Вода и суша ────────────────────────────────────────────────────────────

/** Сколько метров до берега: больше нуля — вода. */
export function seaAt(x, z) {
    const port = Math.min(QUAY.x - x, z - QUAY.end);
    const west = -92 + 10 * Math.sin(z * 0.031) - x;
    const north = -372 - z + 7 * Math.sin(x * 0.021 + 1);
    return -Math.max(port, west, north);
}
const HILLS = [[-300, -430, 130, 64, 66], [-168, -452, 62, 44, 50], [-420, -300, 90, 120, 58], [-90, -500, 70, 40, 34], [240, -540, 160, 40, 46]];
export function groundAt(x, z) {
    const sea = seaAt(x, z);
    if (sea > 0) return SEA - 0.4 - Math.min(sea * 0.3, 3);
    if (x > -92 && z > QUAY.end) return 0;
    const rise = HILLS.reduce((s, [a, b, w, d, h]) => s + h * Math.exp(-(((x - a) / w) ** 2) - ((z - b) / d) ** 2), 0);
    return mix(SEA - 0.4, 0, ramp(0, 5, -sea)) + rise * ramp(-316, -372, z + Math.max(0, -190 - x)) * (0.72 + 0.56 * fbm(x * 0.021, z * 0.021, 3, 7));
}
/** Дальняя суша сеткой: холмы, берег с электростанцией, набережная города. */
export function landGeometry(detail) {
    const [nx, nz] = detail ? [96, 48] : [58, 30];
    const [position, normal, index] = [[], [], []];
    const X = (i) => mix(-560, 460, i / nx);
    const Z = (j) => mix(QUAY.end, -580, j / nz);
    for (let j = 0; j <= nz; j += 1) {
        for (let i = 0; i <= nx; i += 1) {
            const [x, z] = [X(i), Z(j)];
            position.push(x, groundAt(x, z), z);
            const n = new THREE.Vector3(groundAt(x - 4, z) - groundAt(x + 4, z), 8, groundAt(x, z - 4) - groundAt(x, z + 4)).normalize();
            normal.push(n.x, n.y, n.z);
            if (i < nx && j < nz) { const a = j * (nx + 1) + i; index.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); }
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setIndex(index);
    return geo;
}
/** Бетон порта и стенка причала с кранцами. */
export function quayGeometry() {
    const { quad, done } = packer();
    const [x0, x1, z0, z1] = [-240, QUAY.x, QUAY.end - 3, 70];
    // Мелкая сетка, чтобы интерполяция в шейдере не теряла точность
    for (let i = 0; i < 6; i += 1) for (let j = 0; j < 6; j += 1) { const [a, b, c, d] = [mix(x0, x1, i / 6), mix(x0, x1, (i + 1) / 6), mix(z0, z1, j / 6), mix(z0, z1, (j + 1) / 6)]; quad([a, 0, d], [b, 0, d], [b, 0, c], [a, 0, c], '#ffffff'); }
    quad([x1, SEA - 2, z1], [x1, SEA - 2, z0], [x1, 0, z0], [x1, 0, z1], '#ffffff');
    quad([x1, SEA - 2, z0], [x0, SEA - 2, z0], [x0, 0, z0], [x1, 0, z0], '#ffffff');
    return done();
}
/** Отмель, которая поднимется справа, когда порт уступит место мангровам. */
export const BANK = { x: 39, z: -1, a: 14, b: 9 };
export function bankGeometry() {
    const { skin, done } = packer();
    const rings = [[1, -1.6], [0.86, -0.3], [0.62, 0.45], [0.3, 0.75], [0.001, 0.8]].map(([k, y]) => Array.from({ length: 22 }, (_, i) => { const t = -(i / 22) * Math.PI * 2; const r = k * (1 + 0.16 * Math.sin(t * 3 + 1) + 0.08 * Math.sin(t * 5)); return [BANK.x + Math.cos(t) * BANK.a * r, SEA + y, BANK.z + Math.sin(t) * BANK.b * r]; }));
    skin(rings, (j) => [['#4a4234', '#5a5040', '#4f5a34', '#47602e'][j]]);
    return done();
}

// ─── План города за бухтой ──────────────────────────────────────────────────

const [RIBS, BAMBOO, SMOOTH, GREEN, GLASS, HOMES, DORM] = [0, 1, 2, 3, 4, 5, 6];
const GLASSES = ['#7d93a6', '#8798a0', '#6f8794', '#93a3ad', '#5f7a8c', '#a3a9a8'];
const PLASTERS = ['#b9a99a', '#a8b0ae', '#c2b5a0', '#a79a94', '#b4bab8'];

const profile = (pts, steps) => steps.map(([y, k, cut]) => ({ y, pts: pts.map(([x, z]) => [x * k, z * k]), cut }));
const thin = (x, z, y0, y1, r, seed) => ({ x, z, rings: profile(circle(6, r), [[y0, 1], [y1, 0.4]]), style: 9, seed, tone: '#9aa2a8', shift: 0 });

export function planCity() {
    const rand = seededRandom(0x5e2);
    const out = [];
    const add = (x, z, rings, style, tone, shift, more) => out.push({ x, z, rings, style, tone, shift, seed: Math.floor(rand() * 900), ...more });
    // Пять узнаваемых башен; высоты сжаты вместе с расстоянием
    add(58, -436, profile(soft(13, 13, 3.6), [[0, 1], [96, 0.88], [124, 0.7], [137, 0.34], [143, 0.12], [160, 0.015]]), RIBS, '#a9bccb', 1, { hero: 'ping' });
    add(-34, -414, profile(circle(20, 13), [[0, 0.78], [16, 0.92], [44, 1], [70, 0.94], [92, 0.76], [106, 0.46], [114, 0.1]]), BAMBOO, '#b4c4cf', 4, { smooth: true, round: true });
    add(112, -452, profile(soft(9, 17, 6), [[0, 1], [92, 0.97], [112, 0.84], [123, 0.6], [129, 0.16]]), SMOOTH, '#8fb0c6', 2, { smooth: true });
    add(158, -424, profile(block(13, 9), [[0, 1], [78, 1], [78, 0.62, true], [92, 0.62]]), GREEN, '#3f8f6c', 3);
    out.push(thin(155, -424, 92, 116, 0.8, 3), thin(161, -424, 92, 116, 0.8, 4));
    add(-92, -432, profile(circle(8, 13, 13, 0.39), [[0, 1], [70, 1], [70, 0.7, true], [78, 0.7]]), GLASS, '#6d8fae', 1);
    out.push(thin(-92, -432, 78, 104, 1, 5));
    const busy = [[58, -436, 26], [-34, -414, 24], [112, -452, 28], [158, -424, 24], [-92, -432, 24]];
    // Остальные: два ряда высоток и жильё между ними
    for (let row = 0; row < 3; row += 1) {
        for (let x = -168; x < 330; x += 15 + rand() * 9) {
            const z = -392 - row * 30 - rand() * 16;
            const near = Math.exp(-(((x - 60) / 120) ** 2));
            const h = row === 0 ? 14 + rand() * 26 * (0.5 + near) : 26 + rand() * (34 + 52 * near);
            const [a, b] = [5 + rand() * 4, 5 + rand() * 4];
            if (busy.some(([bx, bz, r]) => Math.hypot(x - bx, z - bz) < r) || (x > -190 && x < -110 && row > 1)) continue;
            const home = rand() < (row === 0 ? 0.6 : 0.3);
            const pts = rand() < 0.25 && !home ? soft(a, b, 3) : spin(block(a, b), (rand() - 0.5) * 0.5);
            add(x, z, h > 46 && rand() < 0.5 ? profile(pts, [[0, 1], [h * 0.82, 1], [h * 0.82, 0.72, true], [h, 0.72]]) : profile(pts, [[0, 1], [h, 1]]), home ? HOMES : GLASS, (home ? PLASTERS : GLASSES)[Math.floor(rand() * 5)], home || rand() < 0.35 ? 0 : 1 + Math.floor(rand() * 4));
        }
    }
    // Общежития рабочих за штабелями
    for (let i = 0; i < 13; i += 1) {
        const [x, z] = [-104 - (i % 3) * 24 - rand() * 4, -66 - Math.floor(i / 3) * 34 - rand() * 5];
        add(x, z, profile(spin(block(9, 5.4), 0.06), [[0, 1], [19 + Math.floor(rand() * 3) * 3, 1]]), DORM, PLASTERS[i % 5], 0, { dorm: true });
    }
    return out;
}
export const cityGeometry = wallsGeometry;
export const outlineTexture = (plan) => skylineOf(plan.filter((b) => !b.dorm), { x: 30, y: SEA, z: -40 });

// ─── Электростанция ─────────────────────────────────────────────────────────

export const CHIMNEYS = [[-118, -238, 92], [-146, -252, 92], [-172, -270, 78]];
export function powerGeometry() {
    const { box, beam, turn, done } = packer();
    CHIMNEYS.forEach(([x, z, h]) => {
        const steps = 12;
        // Кольца парами: полосы краски должны кончаться резко
        turn(x, 0, z, Array.from({ length: steps * 2 + 1 }, (_, i) => { const k = Math.min(1, Math.ceil(i / 2) / steps - (i % 2 ? 1 / steps - 0.0001 : 0)); return [mix(5.6, 3.1, k), h * k]; }), 18, (j) => [Math.floor(j / 2) >= 7 ? (Math.floor(j / 2) % 2 ? '#c23a2a' : '#d8d6d0') : '#a9a49b']);
        turn(x, h, z, [[3.1, 0], [2.7, 0.2], [2.6, -2]], 18, () => ['#1c1a18']);
        [0, 2.1, 4.2].forEach((a) => box(x + Math.cos(a) * 3.3, h - 3, z + Math.sin(a) * 3.3, 0.9, 0.9, 0.9, '#ff2a16', -9));
    });
    [[-206, -300, 1], [-242, -286, 0.92]].forEach(([x, z, k]) => turn(x, 0, z, [[25, 0], [21.5, 14], [18.2, 30], [16.4, 44], [16.6, 52], [17.8, 60], [16.8, 60], [15.4, 50]].map(([r, y]) => [r * k, y * k]), 26, (j) => [j > 5 ? '#4b4a47' : '#aaa69d']));
    // Котельные, газоходы, угольная галерея
    [[-128, -226, 26, 34, 16], [-156, -238, 24, 30, 16], [-104, -230, 16, 20, 14]].forEach(([x, z, w, h, d]) => { box(x, 0, z, w, h, d, '#7f8f9c'); box(x, h, z, w * 0.6, 4, d * 0.6, '#6c7a86'); for (let i = 0; i < 4; i += 1) box(x - w / 2 + (i + 0.5) * (w / 4), h * 0.5, z + d / 2 + 0.05, w / 9, h * 0.32, 0.1, '#ffd9a0', 0.9); });
    beam([-74, 2, -222], [-116, 27, -226], 1.7, '#8d8a82');
    beam([-116, 27, -240], [-118, 30, -238], 2.2, '#8d8a82');
    [-84, -98].forEach((x) => box(x, 0, -224, 1.4, 14, 1.4, '#6f7478'));
    return done();
}

// ─── Краны ──────────────────────────────────────────────────────────────────

/** Причальный кран: x — как в мире, z — от своей середины. Стрела отдельно. */
export function craneGeometry() {
    const { box, beam, done } = packer();
    const { y, back, hinge, top } = CRANE;
    const w = 7.6;
    RAILS.forEach((x) => {
        [-w, w].forEach((z) => { beam([x, 1.7, z], [x, 27, z], 0.62, RED); [-1.9, 1.9].forEach((d) => { box(x, 0.35, z + d, 0.7, 1.1, 2.6, '#2b2f33'); }); });
        beam([x, 2, -w - 1.6], [x, 2, w + 1.6], 0.66, RED);
        beam([x, 27, -w], [x, 27, w], 0.6, RED);
        box(x, 27.4, 0, 1.3, y - 27.4, 5.4, RED);
    });
    [-w, w].forEach((z) => {
        beam([RAILS[1], 11.5, z], [RAILS[0], 11.5, z], 0.5, RED);
        beam([RAILS[1], 27, z], [RAILS[0], 27, z], 0.55, RED);
        beam([RAILS[1], 11.5, z], [RAILS[0], 27, z], 0.24, RED);
        // Прожекторы под порталом
        [-1, 4.5, 10].forEach((x) => { box(x, 26, z * 0.97, 1, 0.35, 0.5, '#2b2f33'); box(x, 25.93, z * 0.97, 0.8, 0.06, 0.4, '#f2f6ff', 5); });
        beam([RAILS[0], 27, z], [top[0], top[1], Math.sign(z) * 1.6], 0.36, RED);
        beam([RAILS[1], 27, z], [top[0], top[1], Math.sign(z) * 1.6], 0.28, RED);
    });
    [-2.1, 2.1].forEach((z) => {
        beam([back, y, z], [hinge, y, z], 0.5, RED);
        beam([top[0], top[1], z * 0.76], [back + 1, y + 0.6, z], 0.13, '#5a5f63');
    });
    for (let x = back; x <= hinge; x += 5) beam([x, y, -2.1], [x, y, 2.1], 0.22, RED);
    beam([top[0], top[1], -2], [top[0], top[1], 2], 0.4, RED);
    box(top[0], top[1] + 0.5, 0, 0.5, 0.6, 0.5, '#ff2a16', -10);
    // Машинное отделение и лестница на ноге
    box(-12.5, y + 0.7, 0, 9, 4, 6, '#d9dcda');
    [-15, -12.5, -10].forEach((x) => box(x, y + 2.4, 3.02, 1.4, 1, 0.06, '#fff0c8', 1.4));
    for (let k = 0; k < 6; k += 1) { const [a, b] = [k % 2 ? 2.4 : -2.4, k % 2 ? -2.4 : 2.4]; beam([RAILS[1] - 1.1, 2 + k * 4.1, w + a - 3], [RAILS[1] - 1.1, 6.1 + k * 4.1, w + b - 3], 0.1, '#d8c23a'); }
    // Номерной щит обращён к городу и к зрителю
    box(4.5, 27.7, w + 0.4, 9, 1.8, 0.16, '#eceae2');
    return done();
}
/** Стрела над водой: шарнир в нуле, поднимается, когда порт стоит. */
export function boomGeometry() {
    const { box, beam, done } = packer();
    const l = CRANE.reach;
    [-2.1, 2.1].forEach((z) => { beam([0, 0, z], [l, 0, z], 0.5, RED); [6, 14, 22].forEach((x) => { box(x, -0.72, z, 1, 0.2, 0.4, '#f2f6ff', 5); }); });
    for (let x = 1; x <= l; x += 4.8) beam([x, 0, -2.1], [x, 0, 2.1], 0.22, RED);
    box(l, 0.5, 0, 0.5, 0.6, 0.5, '#ff2a16', -10);
    return done();
}
/** Куда крепятся ванты стрелы, метры от шарнира. */
export const STAYS = [14, 28];
/** Каретка с кабиной; пустая кабина освещена только при ручном труде. */
export function trolleyGeometry() {
    const { box, done } = packer();
    box(0, -1, 0, 4.6, 0.9, 4.6, '#e0b020');
    box(-3.6, -3.4, 0, 2, 2.3, 2, '#c9d2d6');
    box(-2.58, -3, 0, 0.06, 1.5, 1.7, '#bfe6ff', 1.3);
    box(-3.6, -3, 1.02, 1.6, 1.5, 0.06, '#bfe6ff', 1.3);
    return done();
}
/** Захват: длинной стороной вдоль z, низ в нуле. */
export function spreaderGeometry() {
    const { box, done } = packer();
    [-1, 1].forEach((s) => { box(s * 0.75, 0.05, 0, 0.3, 0.34, BOX.long, '#e8b81c'); box(0, 0.02, s * (BOX.long / 2 - 0.15), BOX.wide, 0.42, 0.34, '#e8b81c'); });
    box(0, 0.3, 0, 1.5, 0.7, 3.4, '#e8b81c');
    [-1, 1].forEach((s) => box(0, 0.44, s * 6.12, 0.5, 0.18, 0.08, '#ff5a1a', 5));
    return done();
}

/** Козловой кран над штабелем: 21 метр между ногами, ходит вдоль z. */
export function gantryGeometry() {
    const { box, beam, done } = packer();
    const [w, h, tone] = [10.6, 19, '#2f7fa8'];
    [-w, w].forEach((x) => { [-4, 4].forEach((z) => { beam([x, 1.2, z], [x, h, z], 0.38, tone); box(x, 0.2, z, 0.8, 1.1, 2.4, '#23272b'); }); beam([x, 1.5, -5], [x, 1.5, 5], 0.42, tone); beam([x, h, -4], [x, h, 4], 0.4, tone); beam([x, 2, -4], [x, h, 4], 0.16, tone); });
    [-2.4, 2.4].forEach((z) => { beam([-w - 1, h + 0.5, z], [w + 1, h + 0.5, z], 0.55, tone); [-6, 0, 6].forEach((x) => box(x, h - 0.35, z, 1.2, 0.2, 0.4, '#f2f6ff', 5)); });
    box(-2, h + 0.9, 0, 3.4, 1.4, 5.4, '#e0b020');
    box(w + 0.9, 6, 0, 1.6, 2.2, 3.4, '#d9dcda');
    [-w, w].forEach((x) => box(x, h + 1, 0, 0.4, 0.4, 0.4, '#ffa02a', -8));
    return done();
}

// ─── Контейнеры и судно ─────────────────────────────────────────────────────

/** Один контейнер длинной стороной вдоль z, низ в нуле. aGlow: 1 — торец с дверями. */
export function containerGeometry() {
    const { quad, done } = packer();
    const [a, h, l] = [BOX.wide / 2, BOX.tall, BOX.long / 2];
    [-1, 1].forEach((s) => {
        quad(...(s > 0 ? [[a, 0, l], [a, 0, -l], [a, h, -l], [a, h, l]] : [[-a, 0, -l], [-a, 0, l], [-a, h, l], [-a, h, -l]]), '#ffffff', 0);
        quad(...(s > 0 ? [[-a, 0, l], [a, 0, l], [a, h, l], [-a, h, l]] : [[a, 0, -l], [-a, 0, -l], [-a, h, -l], [a, h, -l]]), '#ffffff', s > 0 ? 1 : 2);
    });
    quad([-a, h, l], [a, h, l], [a, h, -l], [-a, h, -l], '#ffffff', 3);
    return done();
}
export const PAINTS = ['#b5342a', '#1f5f9c', '#2c7f52', '#d07a1c', '#c9c4b8', '#7a2f3a', '#157a86', '#d8a41c', '#39495c', '#a84a24'];
const paint = (rand) => new THREE.Color(PAINTS[Math.floor(rand() * PAINTS.length)]).multiplyScalar(0.75 + rand() * 0.35);

/** Штабеля на складе. d — очередь, в которой они исчезнут вместе с работой. */
export const BLOCKS = [-21, -46, -71].flatMap((x) => [-38, -99, -160].map((z) => ({ x, z })));
export function planYard() {
    const rand = seededRandom(0x7a4d);
    const out = [];
    BLOCKS.forEach(({ x, z }, b) => {
        for (let row = 0; row < 6; row += 1) {
            for (let k = 0; k < 4; k += 1) {
                const tall = Math.min(5, 1 + Math.floor(rand() * 3 + rand() * 3 - (k === 0 ? 0.6 : 0)));
                for (let t = 0; t < tall; t += 1) out.push({ p: [x + (row - 2.5) * 2.78 + (rand() - 0.5) * 0.08, t * BOX.tall, z - 6.4 - k * 12.7 + (rand() - 0.5) * 0.1], c: paint(rand), d: Math.min(0.99, (t + rand()) / 5), block: b });
            }
        }
    });
    return out;
}
/** Палубный груз. */
export function planDeck() {
    const rand = seededRandom(0xdec);
    const out = [];
    for (let bay = 0; bay < 7; bay += 1) {
        const z = -36 - bay * 12.9;
        const rows = bay === 0 ? 6 : 8;
        for (let row = 0; row < rows; row += 1) {
            const tall = Math.min(5, (bay === 0 ? 2 : 3) + Math.floor(rand() * 2.6));
            for (let t = 0; t < tall; t += 1) out.push({ p: [SHIP.x + (row - (rows - 1) / 2) * 2.5, SHIP.deck + 0.9 + t * BOX.tall, z], c: paint(rand), d: rand() });
        }
    }
    return out;
}

/** Полуширина судна у воды и на палубе. */
export function hullAt(z) {
    const taper = (from, to, p) => (z < from ? 1 : Math.max(0, 1 - ((z - from) / (to - from)) ** p) ** 0.62);
    const aft = 0.86 + 0.14 * ramp(SHIP.stern, SHIP.stern + 26, z);
    return [SHIP.half * aft * taper(-66, SHIP.bow - 7, 1.7), SHIP.half * aft ** 0.4 * taper(-44, SHIP.bow, 2.2)];
}
export function shipGeometry() {
    const { box, beam, quad, skin, turn, done } = packer();
    const { x, bow, stern, deck, half } = SHIP;
    const zs = [...Array.from({ length: 6 }, (_, i) => mix(stern, -66, i / 5)), ...Array.from({ length: 12 }, (_, i) => mix(-60, bow, (i / 11) ** 0.82))];
    const top = (z) => deck + 3.4 * ramp(-46, -22, z);
    const levels = [1, 0.62, 0.3, 0.12, 0, -0.16];
    const rings = zs.map((z) => {
        const [wl, dk] = hullAt(z);
        const side = levels.map((f) => [f > 0 ? mix(wl, dk, f ** 1.3) : wl * 0.96, SEA + (top(z) - SEA) * f]);
        // У носа борта сходятся на форштевне, а он наклонён вперёд
        const lean = (f) => (f - 1) * 7 * ramp(-40, bow, z) * (z > -40 ? 1 : 0);
        return [...side.map(([w, y], i) => [x - w, y, z + lean(levels[i]) * 0.55]), ...side.slice().reverse().map(([w, y], i) => [x + w, y, z + lean(levels[levels.length - 1 - i]) * 0.55])];
    });
    skin(rings, (j, i) => { const k = Math.min(i, levels.length * 2 - 2 - i); return [k >= 3 ? '#8a2c20' : '#1b4266']; }, false);
    // Палуба, фальшборт, корма
    zs.slice(0, -1).forEach((z, j) => { const [a, b] = [rings[j], rings[j + 1]]; const n = a.length - 1; quad([a[0][0], a[0][1] - 0.9 * ramp(-46, -30, z), a[0][2]], [b[0][0], b[0][1] - 0.9 * ramp(-46, -30, zs[j + 1]), b[0][2]], [b[n][0], b[n][1] - 0.9 * ramp(-46, -30, zs[j + 1]), b[n][2]], [a[n][0], a[n][1] - 0.9 * ramp(-46, -30, z), a[n][2]], '#7a3b2c'); });
    quad([x + half * 0.95, SEA - 1, stern], [x - half * 0.95, SEA - 1, stern], [x - half * 0.95, deck, stern], [x + half * 0.95, deck, stern], '#1b4266');
    // Крышки трюмов и поперечные мостки
    for (let bay = 0; bay < 8; bay += 1) { const z = -29.6 - bay * 12.9; box(x, deck, z, half * (bay ? 1.9 : 1.3), 5.4, 0.5, '#8a9298'); }
    for (let bay = 0; bay < 7; bay += 1) box(x, deck - 0.1, -36 - bay * 12.9, half * (bay ? 1.86 : 1.4), 0.95, 12.2, '#7d3a2b');
    // Надстройка: каюты, мостик во всю ширину, труба, мачта
    const s = -134;
    box(x, deck, s, 17, 17, 9, '#dcdeda');
    box(x, deck + 17, s + 0.5, 23, 2.8, 5, '#e6e8e4');
    for (let lvl = 0; lvl < 5; lvl += 1) for (let i = 0; i < 7; i += 1) box(x - 7 + i * 2.34, deck + 2 + lvl * 3, s + 4.52, 0.9, 1, 0.08, (lvl * 3 + i) % 4 ? '#ffe2ac' : '#29323a', (lvl * 3 + i) % 4 ? 1.3 : 0);
    box(x, deck + 18.1, s + 3.03, 22, 1.2, 0.1, '#cfe8ff', 0.5);
    box(x, deck, s - 9, 7, 21, 6, '#1b4266');
    box(x, deck + 15, s - 9, 7.1, 2.6, 6.1, '#d8a41c');
    beam([x, deck + 19.8, s], [x, deck + 28, s], 0.24, '#dcdeda');
    box(x, deck + 28, s, 0.5, 0.5, 0.5, '#fff6dc', 9);
    // Бак: мачта, брашпили, якорь
    beam([x, deck + 2.4, -21], [x, deck + 12, -21], 0.2, '#dcdeda');
    box(x, deck + 12, -21, 0.4, 0.4, 0.4, '#fff6dc', 9);
    [-3, 3].forEach((d) => { box(x + d, deck + 2, -25.5, 2, 1.3, 1.6, '#39434b'); turn(x + d * 1.35, deck + 2, -22.5, [[0.42, 0], [0.42, 0.8], [0.55, 0.85], [0.001, 0.9]], 8, () => ['#39434b']); });
    return done();
}
/** Буксир ждёт у носа: x — вдоль, нос к +x, ватерлиния в нуле. */
export const TUG = { x: 55, z: -40, turn: 2.5 };
export function tugGeometry() {
    const { box, beam, skin, quad, turn, done } = packer();
    const hull = [[-6.4, 0.74, 1.3], [-4, 0.96, 1.2], [1, 1, 1.5], [4.6, 0.72, 2.2], [6.9, 0.06, 2.9]].map(([x, k, y]) => [[x, y, 2.6 * k], [x - 0.3, -1, 2.1 * k], [x - 0.3, -1, -2.1 * k], [x, y, -2.6 * k]]);
    skin(hull, (j, i) => [i === 1 ? '#7a2c22' : '#23282e'], false);
    hull.slice(0, -1).forEach((a, j) => quad(a[0], hull[j + 1][0], hull[j + 1][3], a[3], '#7a3b2c'));
    quad(hull[0][2], hull[0][1], hull[0][0], hull[0][3], '#23282e');
    // Кранцы из старых шин
    [-5, -2.6, -0.2, 2.2].forEach((x) => [-1, 1].forEach((s) => box(x, 0.1, s * 2.62, 0.9, 1, 0.34, '#0e0f11')));
    box(0.6, 1.2, 0, 5.4, 2.1, 3.4, '#e3ddd0');
    box(1.4, 3.3, 0, 2.8, 2, 2.8, '#d2521c');
    [[2.82, 0, 0.06, 2.3], [1.4, 1.42, 2.3, 0.06], [1.4, -1.42, 2.3, 0.06]].forEach(([x, z, w, d]) => box(x, 4, z, w, 0.8, d, '#ffe0a8', 1.1));
    box(1.4, 5.3, 0, 3.2, 0.16, 3.2, '#e3ddd0');
    turn(-1.4, 3.3, 0, [[0.5, 0], [0.46, 1.9], [0.3, 1.9]], 10, () => ['#d2521c']);
    beam([1.4, 5.4, 0], [1.2, 9, 0], 0.07, '#e3ddd0');
    box(1.2, 9, 0, 0.26, 0.26, 0.26, '#fff6dc', 11);
    box(1.3, 7.6, 0, 0.2, 0.2, 0.2, '#ff3a22', 9);
    turn(-4, 1.2, 0, [[0.6, 0], [0.6, 0.9], [0.8, 0.95], [0.001, 1]], 10, () => ['#39434b']);
    return done();
}
/** Судно на рейде: силуэт с огнями, длинной стороной вдоль x. */
export function farShipGeometry() {
    const { box, skin, quad, done } = packer();
    const rand = seededRandom(0xfa5);
    const hull = [[-46, 0.9], [-30, 1], [30, 1], [42, 0.6], [49, 0.03]].map(([x, k]) => [[x, 5, 8 * k], [x - (k < 0.9 ? 2 : 0), 0, 7 * k], [x - (k < 0.9 ? 3 : 0), -2, 6 * k], [x - (k < 0.9 ? 3 : 0), -2, -6 * k], [x - (k < 0.9 ? 2 : 0), 0, -7 * k], [x, 5, -8 * k]]);
    skin(hull, (j, i) => [i > 0 && i < 4 ? '#7a2c22' : '#2a3a48'], false);
    hull.slice(0, -1).forEach((a, j) => quad(a[0], hull[j + 1][0], hull[j + 1][5], a[5], '#6b4a3c'));
    quad([-46, -2, -6], [-46, -2, 6], [-46, 5, 7.2], [-46, 5, -7.2], '#2a3a48');
    for (let i = 0; i < 6; i += 1) box(-18 + i * 10, 5, 0, 9.4, 4 + Math.floor(rand() * 4) * 2.4, 14, PAINTS[Math.floor(rand() * 9)]);
    box(-34, 5, 0, 8, 17, 14, '#d8dad6');
    [8, 12, 16].forEach((y) => box(-29.9, y, 0, 0.1, 1, 11, '#ffe2ac', 2.4));
    box(-34, 23, 0, 0.9, 0.9, 0.9, '#fff6dc', 14);
    box(44, 9, 0, 0.8, 0.8, 0.8, '#fff6dc', 14);
    return done();
}
/** Рейд: первые стоят всегда, остальные копятся, когда связь пропала. */
export const ROADSTEAD = [[92, -286, 0.24], [-52, -318, -0.3], [150, -238, 2.9], [126, -172, 0.3], [204, -226, 2.85], [160, -140, 0.12], [118, -330, 2.7]].map(([x, z, r], i) => ({ p: [x, SEA, z], s: [0.8, 0.8, 0.8], r, d: i / 8, late: i > 2 }));

// ─── Цех ────────────────────────────────────────────────────────────────────

/** Три линии вдоль фасада: b — глубина от середины, speed — м/с. */
export const LINES = [{ b: 5.4, speed: 0.55 }, { b: -0.6, speed: 0.32 }, { b: -6.6, speed: 0.55 }];
export const BELT = 0.92;

/** Цех в своих координатах: a вдоль фасада, z к зрителю. Ворота распахнуты. */
export function hallGeometry() {
    const { box, beam, quad, done } = packer();
    const { half, deep, h } = HALL;
    const [wall, frame, floor] = ['#b9c3c8', '#d8dcdc', '#3a7a62'];
    quad([-half, 0.04, deep], [half, 0.04, deep], [half, 0.04, -deep], [-half, 0.04, -deep], floor);
    // Дорожки: жёлтые линии вокруг каждой линии сборки
    LINES.forEach(({ b }) => [-2.6, 2.6].forEach((d) => quad([-half + 0.6, 0.05, b + d + 0.07], [half - 0.6, 0.05, b + d + 0.07], [half - 0.6, 0.05, b + d - 0.07], [-half + 0.6, 0.05, b + d - 0.07], '#d9b41c')));
    // Стены: задняя, боковые с цоколем
    box(0, 0, -deep - 0.15, half * 2 + 0.6, h, 0.3, wall);
    [-1, 1].forEach((s) => { box(s * (half + 0.15), 0, 0, 0.3, h, deep * 2 + 0.6, wall); box(s * (half + 0.32), 0, 0, 0.1, 1.1, deep * 2 + 0.7, '#2b5f94'); });
    // Каркас: колонны фасада, ригель, раздвинутые створки
    for (let i = 0; i <= 5; i += 1) { const a = -half + (i * half * 2) / 5; box(a, 0, deep, 0.42, 7.2, 0.42, frame); if (i && i < 5) box(a, 0, -1.6, 0.34, 7.2, 0.34, frame); }
    box(0, 7.1, deep, half * 2 + 0.8, 1.5, 0.5, '#2b5f94');
    [-1, 1].forEach((s) => { box(s * (half - 1.6), 0.1, deep + 0.42, 3.1, 6.9, 0.14, '#ced5d6'); for (let k = 0; k < 4; k += 1) box(s * (half - 1.6), 1 + k * 1.6, deep + 0.5, 2.7, 0.12, 0.04, '#8f9a9e'); });
    // Пилообразная крыша: стекло к зрителю светится, скат уходит назад
    const teeth = 4;
    const run = (deep * 2) / teeth;
    for (let k = 0; k < teeth; k += 1) {
        const z1 = deep - k * run;
        const z0 = z1 - run;
        quad([-half - 0.3, h, z1], [half + 0.3, h, z1], [half + 0.3, h + 2.1, z1], [-half - 0.3, h + 2.1, z1], k ? '#8f9a9e' : '#3a4348');
        if (k) for (let i = 0; i < 10; i += 1) { const a = -half + 0.4 + i * 3; quad([a, h + 0.35, z1 + 0.03], [a + 2.5, h + 0.35, z1 + 0.03], [a + 2.5, h + 1.8, z1 + 0.03], [a, h + 1.8, z1 + 0.03], '#f6fbff', 0.42); }
        quad([-half - 0.3, h + 2.1, z1], [half + 0.3, h + 2.1, z1], [half + 0.3, h + 0.1, z0], [-half - 0.3, h + 0.1, z0], '#7f8b90');
        [-1, 1].forEach((s) => { const X = s * (half + 0.3); quad(...(s > 0 ? [[X, h, z1], [X, h, z0], [X, h + 0.1, z0], [X, h + 2.1, z1]] : [[X, h, z0], [X, h, z1], [X, h + 2.1, z1], [X, h + 0.1, z0]]), wall); });
    }
    quad([-half - 0.3, h, -deep], [half + 0.3, h, -deep], [half + 0.3, h, deep], [-half - 0.3, h, deep], '#c9d2d4', 0.12);
    // Каркас лозунга
    for (let i = 0; i <= 13; i += 1) { const a = -half + 0.6 + i * ((half * 2 - 1.2) / 13); beam([a, h, deep + 0.1], [a, h + 3.4, deep + 0.1], 0.05, '#3a3f43'); beam([a, h + 2.6, deep + 0.1], [a, h + 1.2, deep - 1.6], 0.04, '#3a3f43'); }
    [0.7, 3.3].forEach((y) => beam([-half + 0.4, h + y, deep + 0.1], [half - 0.4, h + y, deep + 0.1], 0.05, '#3a3f43'));
    // Конвейеры
    LINES.forEach(({ b }, k) => {
        const w = k === 1 ? 1.15 : 0.62;
        const y = k === 1 ? 0.5 : BELT;
        box(0, y - 0.16, b, half * 2 - 1.2, 0.14, w * 2, '#23282c');
        [-1, 1].forEach((s) => box(0, y - 0.18, b + s * (w + 0.06), half * 2 - 1.2, 0.26, 0.1, '#d5dadb'));
        for (let a = -half + 1.2; a < half; a += 2.8) [-1, 1].forEach((s) => box(a, 0.04, b + s * w * 0.86, 0.12, y - 0.2, 0.12, '#8d979c'));
    });
    // Стеллажи у задней стены, шкафы управления со светом
    for (let i = 0; i < 9; i += 1) { const a = -half + 2 + i * 3.25; [0.5, 1.9, 3.3].forEach((y, j) => { box(a, y, -deep + 0.8, 2.9, 0.1, 1, '#c86a1c'); box(a - 0.7, y + 0.1, -deep + 0.8, 1.1, 0.9, 0.8, PAINTS[(i + j) % 9]); box(a + 0.7, y + 0.1, -deep + 0.8, 1, 0.7 + ((i + j) % 3) * 0.15, 0.8, '#b08a5c'); }); }
    LINES.forEach(({ b }) => [-12.5, -4, 5].forEach((a) => { box(a, 0.04, b - 2.2, 0.9, 1.7, 0.5, '#e2e6e6'); box(a, 1.2, b - 1.94, 0.6, 0.35, 0.04, '#5fe6ff', 1.8); }));
    // Светильники под крышей видны в проёме
    [6.5, 0.5, -5.5].forEach((z) => box(0, 6.95, z, half * 2 - 3, 0.1, 0.28, '#f4faff', 1.6));
    // Кондиционеры и трубы на боковой стене
    for (let i = 0; i < 5; i += 1) box(half + 0.75, 3.4, -7.5 + i * 3.4, 0.9, 1.2, 1.7, '#cdd2d2');
    return done();
}

/** Где стоят роботы: у каждой линии по обе стороны, лицом к ней. */
export const ROBOTS = LINES.flatMap(({ b }, line) => [-1, 1].flatMap((s) => [-11.2, -7.6, -4, -0.4, 3.2, 6.8, 10.4].map((a, i) => ({ a: a + (s > 0 ? 0 : 1.6), b: b + s * (line === 1 ? 2.05 : 1.65), face: s > 0 ? Math.PI / 2 : -Math.PI / 2, line, seed: (i * 0.37 + line * 0.23 + (s > 0 ? 0.5 : 0)) % 1 }))));
/**
 * Рука-робот. Каждое звено собрано вокруг своего шарнира, цепочку складывает
 * шейдер. aGlow — номер звена: 0 тумба, 1 поворотный стол, 2 плечо,
 * 3 предплечье, 4 захват, 5 лампа. Плечо — вверх, предплечье — вперёд (+x).
 */
export const ARM = { base: 0.62, upper: 1.05, fore: 1.0 };
export function robotGeometry() {
    const { box, beam, turn, done } = packer();
    const [orange, dark] = ['#ea6a14', '#2a2e31'];
    turn(0, 0, 0, [[0.36, 0], [0.36, 0.12], [0.24, 0.16], [0.22, 0.4]], 8, () => [dark, 0]);
    turn(0, 0.4, 0, [[0.27, 0], [0.27, 0.16], [0.16, 0.3], [0.001, 0.32]], 8, () => [orange, 1]);
    box(0, 0.7, -0.24, 0.1, 0.1, 0.1, '#ffffff', 5);
    beam([0, -0.06, 0.02], [0, ARM.upper, 0.02], 0.12, orange, 2);
    box(0, -0.12, 0.17, 0.26, 0.26, 0.12, dark, 2);
    beam([-0.24, 0, 0], [ARM.fore, 0, 0], 0.09, orange, 3);
    box(-0.2, -0.13, 0, 0.3, 0.26, 0.26, orange, 3);
    box(0, -0.26, 0, 0.1, 0.24, 0.1, dark, 4);
    box(0, -0.34, 0, 0.34, 0.08, 0.2, dark, 4);
    return done();
}

/** Телевизор на ленте: экран к зрителю. aGlow 1 — экран. */
export function tvGeometry() {
    const { box, quad, done } = packer();
    box(0, 0.12, 0, 1.7, 1, 0.09, '#15181b');
    box(0, 0, 0, 0.7, 0.14, 0.4, '#2a2e31');
    quad([-0.8, 0.17, 0.05], [0.8, 0.17, 0.05], [0.8, 1.07, 0.05], [-0.8, 1.07, 0.05], '#ffffff', 1);
    return done();
}

// ─── Надписи ────────────────────────────────────────────────────────────────

/**
 * Щиты с картинкой. aKind.x: 0 краска, 1 неон без подложки, 2 световой короб,
 * 3 экран сети, 4 булочки. aKind.y — гаснет ли вместе с цехом.
 */
export const NOTICE = { x: -9.6, z: -5.4, turn: 0.3 };
export const BUNS = { x: -19.5, z: 13.4, turn: 0.2 };
export function signsGeometry() {
    const data = { position: [], normal: [], aBoard: [], aKind: [] };
    const board = (at, name, a0, a1, y0, y1, b, kind, own, turned = 0) => {
        const [u0, v0, u1, v1] = cellOf(name);
        const turn = at.turn + turned;
        const n = [Math.sin(turn), 0, Math.cos(turn)];
        const P = (a, y) => toWorld({ ...at, turn }, [a, y, b]);
        const [A, B, C, D] = [[P(a0, y0), u0, v0], [P(a1, y0), u1, v0], [P(a1, y1), u1, v1], [P(a0, y1), u0, v1]];
        [A, B, C, A, C, D].forEach(([p, u, v]) => { data.position.push(...p); data.normal.push(...n); data.aBoard.push(u, v); data.aKind.push(kind, own); });
    };
    const { half, deep, h } = HALL;
    board(HALL, 'slogan', -half + 0.5, half - 0.5, h + 0.72, h + 3.22, deep + 0.2, 1, 1);
    board(HALL, 'made', -5.6, 5.6, 7.24, 8.46, deep + 0.27, 2, 1);
    // Имя судна на скуле: углы щита лежат прямо на обшивке
    const plate = ([z, y]) => [SHIP.x - hullAt(z)[1] * mix(0.93, 1, (y - SEA) / (SHIP.deck - SEA)) - 0.35 - 0.02 * Math.max(0, z + 44), y, z];
    const [hu0, hv0, hu1, hv1] = cellOf('hull');
    [[-55, 0, hu0, hv0], [-34, 0.3, hu1, hv0], [-34, 4.6, hu1, hv1], [-55, 0, hu0, hv0], [-34, 4.6, hu1, hv1], [-55, 4.1, hu0, hv1]].forEach(([z, y, u, v]) => { data.position.push(...plate([z, y])); data.normal.push(-0.98, 0, 0.2); data.aBoard.push(u, v); data.aKind.push(4, 0); });
    board({ ...BOOTH, turn: 0.12 }, 'net', -1.9, 1.9, 3.35, 5.7, 2.45, 3, 0);
    board({ ...BUNS }, 'buns', -0.85, 0.85, 2.02, 2.62, 0.78, 2, 0);
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['aBoard', 2], ['aKind', 2]].forEach(([k, n]) => geo.setAttribute(k, new THREE.Float32BufferAttribute(data[k], n)));
    return geo;
}
/** Доска объявлений: её ставят, когда сеть молчит. */
export function noticeGeometry() {
    const { box, done } = packer();
    [-2, 2].forEach((a) => box(a, 0, 0, 0.12, 2.5, 0.12, '#5a4028'));
    box(0, 0.75, -0.02, 4.3, 1.75, 0.08, '#5a4028');
    box(0, 2.5, 0.1, 4.6, 0.08, 0.6, '#7a5a34');
    box(-1.2, 2.36, 0.3, 0.3, 0.08, 0.1, '#ffd9a0', 6);
    box(1.2, 2.36, 0.3, 0.3, 0.08, 0.1, '#ffd9a0', 6);
    return done();
}
export function noticeBoardGeometry() {
    const [u0, v0, u1, v1] = cellOf('notice');
    const geo = new THREE.BufferGeometry();
    const P = [[-2.05, 0.8, 0.05, u0, v0], [2.05, 0.8, 0.05, u1, v0], [2.05, 2.45, 0.05, u1, v1], [-2.05, 2.45, 0.05, u0, v1]];
    const list = [0, 1, 2, 0, 2, 3].map((i) => P[i]);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((p) => p.slice(0, 3)), 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(list.flatMap(() => [0, 0, 1]), 3));
    geo.setAttribute('aBoard', new THREE.Float32BufferAttribute(list.flatMap((p) => p.slice(3)), 2));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(list.flatMap(() => [2, 0]), 2));
    return geo;
}

// ─── Причал ─────────────────────────────────────────────────────────────────

/** Мачты освещения: [x, z, высота]. */
export const FLOODS = [[-9.2, -32, 27], [-9.2, -92, 27], [-9.2, -152, 27], [-58, -92, 27], [-58, -30, 27], [-40, 14.5, 12]];

/** Передвижной свет у кромки причала. */
export const LAMP = [11, 13.6];
/** Всё, что стоит на бетоне: диспетчерская, вышка связи, мачты, тележка, мелочь. */
export function propsGeometry() {
    const { box, beam, turn, done } = packer();
    // Диспетчерская на ногах: стекло по кругу
    const { x, z } = BOOTH;
    [[-1.9, -1.7], [1.9, -1.7], [-1.9, 1.7], [1.9, 1.7]].forEach(([a, b]) => box(x + a, 0, z + b, 0.3, 2.8, 0.3, STEEL));
    box(x, 2.8, z, 4.6, 0.3, 4.4, '#dfe3e2');
    box(x, 3.1, z, 4.2, 2.8, 4, '#25323a');
    box(x - 2.14, 3.7, z, 0.06, 1.5, 3.4, '#ffe0a8', 0.9);
    box(x + 2.14, 3.7, z, 0.06, 1.5, 3.4, '#ffe0a8', 0.9);
    box(x, 5.9, z, 5, 0.35, 4.8, '#dfe3e2');
    for (let k = 0; k < 7; k += 1) box(x - 3 - (k % 2) * 0.02, 0.4 * k, z + 1.6 - k * 0.42, 1, 0.08, 0.36, '#d8c23a');
    // Вышка: решётка на трёх ногах, антенны в два яруса, тарелки
    const m = MAST;
    const leg = (i, y) => { const t = i * 2.094 + 0.5; const r = mix(1.15, 0.34, y / m.h); return [m.x + Math.cos(t) * r, y, m.z + Math.sin(t) * r]; };
    for (let i = 0; i < 3; i += 1) {
        beam(leg(i, 0), leg(i, m.h), 0.075, '#e8e6e0');
        for (let k = 0; k < 10; k += 1) { const [a, b] = [(k * m.h) / 10, ((k + 1) * m.h) / 10]; beam(leg(i, a), leg((i + 1) % 3, b), 0.035, k % 2 ? '#c8401f' : '#e8e6e0'); beam(leg(i, b), leg((i + 1) % 3, b), 0.035, k % 2 ? '#c8401f' : '#e8e6e0'); }
    }
    [m.h - 1.2, m.h - 4.6].forEach((y) => { turn(m.x, y - 0.9, m.z, [[0.98, 0], [0.98, 0.1], [0.9, 0.1]], 12, () => [STEEL]); for (let i = 0; i < 6; i += 1) { const t = i * 1.047; box(m.x + Math.cos(t) * 1.1, y - 0.8, m.z + Math.sin(t) * 1.1, 0.34, 2, 0.34, '#f2f2ee'); } });
    [[0.4, 12, 0.8], [2.3, 14.4, 0.6]].forEach(([t, y, r]) => turn(m.x + Math.cos(t) * 1.2, y, m.z + Math.sin(t) * 1.2, [[0.001, 0], [r * 0.7, 0.14], [r, 0.42]], 12, () => ['#eceae4']));
    box(m.x, m.h, m.z, 0.12, 1.5, 0.12, '#e8e6e0');
    box(m.x, m.h + 1.5, m.z, 0.34, 0.34, 0.34, '#ff2a16', -10);
    // Мачты прожекторов
    FLOODS.forEach(([a, b, h]) => { beam([a, 0, b], [a, h, b], h > 20 ? 0.24 : 0.12, '#aab2b6'); const n = h > 20 ? 6 : 2; for (let i = 0; i < n; i += 1) { const t = (i / n) * 6.283 + 0.5; box(a + Math.cos(t) * 1.1, h - 0.4, b + Math.sin(t) * 1.1, 0.75, 0.22, 0.75, '#2c3236'); box(a + Math.cos(t) * 1.1, h - 0.45, b + Math.sin(t) * 1.1, 0.6, 0.06, 0.6, '#f2f6ff', 7); } });
    // Кнехты и кранцы вдоль кромки
    for (let k = 0; k < 14; k += 1) { const b = 34 - k * 14; turn(QUAY.x - 0.75, 0, b, [[0.34, 0], [0.24, 0.12], [0.22, 0.46], [0.38, 0.56], [0.34, 0.72], [0.001, 0.76]], 8, () => ['#d8a41c']); box(QUAY.x + 0.24, -2.4, b + 5, 0.48, 2, 1.3, '#14171a'); }
    box(QUAY.x - 0.16, 0, -70, 0.3, 0.26, 208, '#d8a41c');
    // Поддоны с коробками у ворот
    [[2.5, 12.2], [4.6, 12.6], [3.4, 14.4], [-9, 12.4], [-11.2, 13]].forEach(([a, b], i) => { const [px, , pz] = toWorld(HALL, [a, 0, b]); box(px, 0, pz, 1.3, 0.14, 1.1, '#9a7a4c'); const n = 1 + (i % 3); for (let k = 0; k < n; k += 1) box(px + (k % 2) * 0.04, 0.14 + k * 0.62, pz, 1.16 - k * 0.04, 0.6, 1, k % 2 ? '#b3895a' : '#c49a68'); });
    // Погрузчик с поддоном, конусы, бухта троса
    const lift = { x: -1.4, z: 12.6, turn: 0.5 };
    const part = (a, y, b, w, h, d, col, g) => { const [px, , pz] = toWorld(lift, [a, 0, b]); box(px, y, pz, w, h, d, col, g); };
    part(0, 0.35, 0, 1.5, 0.8, 1.2, '#e8b01c');
    part(-0.75, 0.5, 0, 0.6, 0.9, 1.1, '#3a3f44');
    [[0.55, 0.55], [0.55, -0.55], [-0.6, 0.55], [-0.6, -0.55]].forEach(([a, b]) => { part(a, 0, b, 0.62, 0.62, 0.24, '#121416'); const [px, , pz] = toWorld(lift, [a, 0, b * 0.8]); beam([px, 1.1, pz], [px, 2.25, pz], 0.045, '#3a3f44'); });
    part(0, 2.25, 0, 1.4, 0.08, 1.1, '#3a3f44');
    part(-0.65, 2.33, 0, 0.18, 0.16, 0.18, '#ffa02a', -8);
    [-0.35, 0.35].forEach((b) => { const [px, , pz] = toWorld(lift, [0.95, 0, b]); beam([px, 0.1, pz], [px, 2.7, pz], 0.06, '#3a3f44'); part(1.6, 0.42, b, 1.2, 0.07, 0.14, '#8d979e'); });
    part(1.75, 0.5, 0, 1.1, 0.14, 1.2, '#9a7a4c');
    [0.64, 1.24].forEach((y) => part(1.75, y, 0, 1, 0.58, 1.05, y > 1 ? '#c49a68' : '#b3895a'));
    [[8.9, 11.2], [6.6, 11.9], [4.2, 12], [1.9, 11.4], [12, 9.4]].forEach(([a, b]) => { box(a, 0, b, 0.42, 0.05, 0.42, '#1c1e20'); turn(a, 0.05, b, [[0.17, 0], [0.12, 0.25]], 8, () => ['#ff5a14']); turn(a, 0.3, b, [[0.12, 0], [0.08, 0.16]], 8, () => ['#f2f0ea']); turn(a, 0.46, b, [[0.08, 0], [0.03, 0.22], [0.001, 0.23]], 8, () => ['#ff5a14']); });
    [0, 0.16, 0.32].forEach((y) => turn(12.4, y, 13.4, [[1, 0], [1, 0.14], [0.55, 0.15], [0.55, 0.02]], 14, () => ['#8a7a5a']));
    // Передвижная осветительная мачта у кромки
    const [lx, lz] = LAMP;
    box(lx, 0.35, lz, 1.2, 0.9, 2, '#e8b01c');
    [-0.7, 0.7].forEach((d) => box(lx, 0, lz + d, 1.5, 0.6, 0.6, '#121416'));
    beam([lx, 1.2, lz], [lx, 7.2, lz], 0.07, '#aab2b6');
    beam([lx - 0.9, 7.2, lz], [lx + 0.9, 7.2, lz], 0.05, '#aab2b6');
    [-0.75, -0.25, 0.25, 0.75].forEach((d) => { box(lx + d, 6.75, lz - 0.02, 0.4, 0.34, 0.16, '#2c3236'); box(lx + d, 6.79, lz - 0.12, 0.34, 0.26, 0.05, '#fff1d8', 5); box(lx + d, 6.71, lz, 0.34, 0.04, 0.2, '#fff1d8', 5); });
    // Зарядные стойки
    PARKED.forEach(({ p: [a, , b] }) => { box(a + 2.05, 0, b - 5.6, 0.5, 1.7, 0.4, '#e2e6e6'); box(a + 2.05, 1.25, b - 5.38, 0.34, 0.24, 0.04, '#5aff9a', 4); box(a + 2.05, 0, b - 5.6, 0.9, 0.12, 0.8, '#d8a41c'); beam([a + 1.8, 0.9, b - 5.6], [a + 1.44, 0.7, b - 5.2], 0.05, '#17191b'); });
    // Скутеры рабочих
    for (let i = 0; i < 9; i += 1) {
        const [px, , pz] = toWorld(HALL, [-13.6 + i * 0.95, 0, 15.4]);
        const tone = ['#c8263a', '#2f6fc0', '#e8e6e0', '#2a2e33', '#2f8f5a'][i % 5];
        box(px, 0.3, pz, 0.26, 0.24, 1.1, tone);
        box(px, 0.62, pz - 0.35, 0.26, 0.14, 0.62, '#17191b');
        beam([px, 0.3, pz + 0.55], [px, 1, pz + 0.42], 0.06, tone);
        beam([px - 0.28, 1, pz + 0.4], [px + 0.28, 1, pz + 0.4], 0.025, '#17191b');
        [-0.6, 0.62].forEach((d) => box(px, 0, pz + d, 0.12, 0.44, 0.44, '#101214'));
    }
    // Тележка с паровыми булочками
    const cart = (a, y, b, w, h, d, col, g) => { const [px, , pz] = toWorld(BUNS, [a, 0, b]); box(px, y, pz, w, h, d, col, g); };
    cart(0, 0.45, 0, 1.8, 0.55, 0.95, '#b3201a');
    cart(0, 1, 0, 1.9, 0.06, 1.05, '#c9cdcd');
    [-0.5, 0.05, 0.6].forEach((a, i) => { const [px, , pz] = toWorld(BUNS, [a, 0, 0]); turn(px, 1.06, pz, [[0.24, 0], [0.24, 0.36 + (i % 2) * 0.18], [0.001, 0.42 + (i % 2) * 0.18]], 10, () => ['#c99a5a']); });
    [[-0.86, -0.42], [0.86, -0.42], [-0.86, 0.42], [0.86, 0.42]].forEach(([a, b]) => { const [px, , pz] = toWorld(BUNS, [a, 0, b]); beam([px, 0, pz], [px, 2.6, pz], 0.03, '#8d979e'); });
    cart(0, 2.6, 0.1, 2.3, 0.07, 1.6, '#d8a41c');
    cart(0.3, 2.35, 0, 0.16, 0.2, 0.16, '#ffdf9a', 8);
    return done();
}

// ─── Тележки, машины, люди ──────────────────────────────────────────────────

/** Петля под кранами: туда у склада, обратно у воды. s — метры пути. */
export const LOOP = { x0: -1.4, x1: 8.4, z0: 3, z1: -192 };
const LOOP_R = (LOOP.x1 - LOOP.x0) / 2;
const LOOP_LONG = LOOP.z0 - LOOP.z1;
export const loopLength = 2 * LOOP_LONG + 2 * Math.PI * LOOP_R;
/** [x, z, поворот]: поворот 0 — нос к −z. */
export function loopAt(s) {
    const arc = Math.PI * LOOP_R;
    const mid = (LOOP.x0 + LOOP.x1) / 2;
    let u = ((s % loopLength) + loopLength) % loopLength;
    if (u < LOOP_LONG) return [LOOP.x0, LOOP.z0 - u, 0];
    u -= LOOP_LONG;
    if (u < arc) { const t = u / LOOP_R; return [mid - Math.cos(t) * LOOP_R, LOOP.z1 - Math.sin(t) * LOOP_R, -t]; }
    u -= arc;
    if (u < LOOP_LONG) return [LOOP.x1, LOOP.z1 + u, Math.PI];
    const t = (u - LOOP_LONG) / LOOP_R;
    return [mid + Math.cos(t) * LOOP_R, LOOP.z0 + Math.sin(t) * LOOP_R, Math.PI - t];
}
/** Маленькая петля перед воротами: роботы-тележки, а без них — люди с тачками. */
export const PATH = { x: -11.5, z: 5, a: 6.6, b: 2.9 };
export const pathAt = (u) => { const t = u * Math.PI * 2; return [PATH.x + Math.cos(t) * PATH.a, PATH.z + Math.sin(t) * PATH.b, Math.atan2(-PATH.b * Math.cos(t), -PATH.a * Math.sin(t))]; };

/** Беспилотная платформа носом к −z; груз ставится на 1.35 м. */
export const AGV = 1.35;
export function agvGeometry() {
    const { box, done } = packer();
    box(0, 0.55, 0, 2.9, 0.7, 13.4, '#e8ebea');
    box(0, 0.45, 0, 2.96, 0.16, 13.5, '#2a2f33');
    [-1, 1].forEach((s) => {
        box(0, 0.7, s * 6.72, 2.5, 0.34, 0.06, s < 0 ? '#7fe8ff' : '#ff5a3a', s < 0 ? 4 : 2.6);
        box(s * 1.47, 0.84, 0, 0.05, 0.1, 11, '#3fd4ff', 3);
        box(0, 1.25, s * 6.3, 2.7, 0.3, 0.5, '#f0a81c');
        [-4.6, -3.2, 3.2, 4.6].forEach((z) => box(s * 1.15, 0, z, 0.5, 1, 1, '#121416'));
    });
    return done();
}
/** Стоянка с зарядкой: видна на телефоне, где кадр захватывает причал под камерой. */
export const PARKED = [-5.4, -1.2, 3, 7.2].map((x) => ({ p: [x, 0, 28], s: [1, 1, 1] }));
/** Обычный тягач с прицепом: за рулём человек. */
export function truckGeometry() {
    const { box, quad, done } = packer();
    box(0, 1, 0.8, 2.4, 0.3, 12.4, '#4a5258');
    [-1, 1].forEach((s) => [-5.9, -3.6, 4.2, 5.6].forEach((z) => box(s * 1.05, 0, z, 0.4, 1, 1, '#121416')));
    box(0, 0.6, -7.4, 2.5, 1.1, 2.4, '#2f6fc0');
    box(0, 1.7, -7.1, 2.4, 1.5, 1.8, '#2f6fc0');
    quad([1.05, 1.9, -8.03], [-1.05, 1.9, -8.03], [-1.05, 2.95, -8.03], [1.05, 2.95, -8.03], '#ffe0a8', 0.6);
    [-0.85, 0.85].forEach((x) => box(x, 0.85, -8.62, 0.4, 0.24, 0.05, '#fff3dc', 7));
    [-0.9, 0.9].forEach((x) => box(x, 0.9, 7.02, 0.4, 0.2, 0.05, '#ff2a16', 5));
    return done();
}
/** Робот-тележка с коробками, нос к +x. */
export function amrGeometry() {
    const { box, done } = packer();
    box(0, 0.08, 0, 1.3, 0.3, 0.95, '#e8712a');
    box(0.64, 0.18, 0, 0.05, 0.08, 0.8, '#7fe8ff', 5);
    box(0, 0.38, 0, 1.2, 0.06, 0.9, '#2a2f33');
    box(-0.28, 0.44, 0.02, 0.56, 0.6, 0.8, '#c49a68');
    box(0.3, 0.44, -0.04, 0.54, 0.46, 0.76, '#b3895a');
    box(0, 1.04, 0, 0.8, 0.36, 0.6, '#c9a06e');
    return done();
}
/** Тачка с теми же коробками; человек идёт сзади. */
export function cartGeometry() {
    const { box, beam, done } = packer();
    box(0, 0.42, 0, 1.4, 0.07, 0.85, '#8a6a3c');
    [-0.45, 0.45].forEach((x) => [-1, 1].forEach((s) => box(x, 0, s * 0.36, 0.42, 0.42, 0.1, '#17191b')));
    [-1, 1].forEach((s) => beam([-0.68, 0.46, s * 0.32], [-1.02, 1.05, s * 0.32], 0.025, '#8d979e'));
    beam([-1.02, 1.05, -0.32], [-1.02, 1.05, 0.32], 0.025, '#8d979e');
    box(-0.28, 0.49, 0.02, 0.56, 0.6, 0.8, '#c49a68');
    box(0.32, 0.49, -0.04, 0.54, 0.46, 0.76, '#b3895a');
    box(0, 1.09, 0, 0.8, 0.36, 0.6, '#c9a06e');
    return done();
}

/** Деревянный сампан вдоль x: навес, фонарь и рыбак в соломенной шляпе. */
export function sampanGeometry() {
    const { box, beam, skin, turn, done } = packer();
    const hull = [[-3.6, 0.42, 0.95], [-2.4, 0.86, 0.5], [0, 1, 0.42], [2.2, 0.8, 0.55], [3.9, 0.14, 1.15]].map(([x, k, y]) => [[x, y, 0.95 * k], [x, -0.05, 0.72 * k], [x, -0.3, 0], [x, -0.05, -0.72 * k], [x, y, -0.95 * k]]);
    skin(hull, (j, i) => [i % 3 ? '#4a3220' : '#6b4a2c'], false);
    skin(hull.map((r) => [...r].reverse().map(([x, y, z]) => [x, y + 0.02, z * 0.93])), () => ['#54391f'], false);
    // Навес из циновки
    skin([-1.7, 0.7].map((x) => Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * Math.PI; return [x, 0.5 + Math.sin(t) * 1.1, Math.cos(t) * 0.86]; })), () => ['#8d7a52'], false);
    skin([0.7, -1.7].map((x) => Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * Math.PI; return [x, 0.47 + Math.sin(t) * 1.07, Math.cos(t) * 0.84]; })), () => ['#5a4c34'], false);
    beam([1.4, 0.4, 0.3], [1.5, 2.2, 0.3], 0.03, '#5a4c34');
    box(1.5, 1.9, 0.3, 0.2, 0.28, 0.2, '#ffc46a', 9);
    // Рыбак: ноги, рубаха, шляпа, шест
    const [mx, mz] = [2.3, -0.1];
    [-0.1, 0.1].forEach((d) => turnLimb(skin, [[mx, 1.2, mz + d, 0.09], [mx, 0.4, mz + d, 0.07]], 6, '#3a3f48', 0));
    skin([[1.1, 0.2, 0.17], [1.4, 0.18, 0.16], [1.72, 0.2, 0.14], [1.82, 0.06, 0.06]].map(([y, a, b]) => Array.from({ length: 8 }, (_, i) => { const t = -(i / 8) * Math.PI * 2; return [mx + Math.cos(t) * b, y, mz + Math.sin(t) * a]; })), () => ['#5a6f86']);
    turn(mx, 1.8, mz, [[0.07, 0], [0.11, 0.1], [0.1, 0.2], [0.001, 0.26]], 8, () => ['#b07a52']);
    turn(mx, 1.96, mz, [[0.001, 0.02], [0.4, 0], [0.001, 0.24]], 12, () => ['#c9a860']);
    beam([mx + 0.3, -0.6, mz + 0.5], [mx - 0.1, 3, mz + 0.24], 0.025, '#8a6a3c');
    [-0.2, 0.2].forEach((d) => beam([mx, 1.66, mz + d], [mx + 0.12, 1.36 + d, mz + 0.36], 0.045, '#5a6f86'));
    return done();
}
/** Лодки: первая здесь всегда, остальные вернутся на место порта. */
export const BOATS = [[23.5, 13, 0.6], [30, -6, 2.6], [22, -30, 1.3], [36, -22, 0.2], [27, -54, 2.2], [40, -46, -0.4], [21, -74, 1.8]].map(([x, z, r], i) => ({ x, z, r, seed: (i * 0.37) % 1, late: i > 0 }));

/** Доставочный дрон с посылкой. */
export function droneGeometry() {
    const { box, beam, turn, done } = packer();
    box(0, 0, 0, 0.5, 0.18, 0.34, '#22272b');
    box(0, -0.42, 0, 0.42, 0.36, 0.36, '#c49a68');
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => { beam([a * 0.16, 0.1, b * 0.12], [a * 0.62, 0.16, b * 0.62], 0.03, '#2f353a'); turn(a * 0.62, 0.2, b * 0.62, [[0.36, 0], [0.36, 0.02], [0.001, 0.03]], 10, () => ['#8d979e']); box(a * 0.62, 0.08, b * 0.62, 0.07, 0.06, 0.07, a > 0 ? '#5aff9a' : '#ff3a2a', 9); });
    return done();
}

// ─── Зелёный город ──────────────────────────────────────────────────────────

/** Ветряки на холмах и отмелях бухты: [x, z, высота]. */
export const TURBINES = [[-262, -398, 52], [-214, -420, 50], [-318, -396, 54], [-168, -436, 48], [-128, -350, 46], [-76, -338, 46], [-22, -346, 46]];
export function turbineGeometry() {
    const { turn, box, done } = packer();
    turn(0, -8, 0, [[1.5, 0], [0.75, 8 + 46], [0.001, 8 + 46]], 12, () => ['#eef1f1']);
    box(0, 45.6, 0.4, 1.8, 1.9, 4.6, '#eef1f1');
    return done();
}
export function bladesGeometry() {
    const { skin, turn, done } = packer();
    for (let k = 0; k < 3; k += 1) {
        const a = (k / 3) * Math.PI * 2;
        skin([[0.4, 0.5, 0.3], [4, 1.5, 0.2], [12, 0.95, 0.12], [22, 0.12, 0.03]].map(([r, w, d]) => [[-w * 0.3, d], [w * 0.7, 0], [-w * 0.3, -d]].map(([u, v]) => [Math.sin(a) * r + Math.cos(a) * u, Math.cos(a) * r - Math.sin(a) * u, v])), () => ['#f4f6f6']);
    }
    turn(0, -0.8, 0, [[0.001, 0], [0.8, 0.5], [0.8, 1.1], [0.001, 1.6]], 10, () => ['#eef1f1']);
    return done();
}
/** Солнечные панели на фонарях крыши и трава на скатах цеха, в его координатах. */
export function solarGeometry() {
    const { quad, box, done } = packer();
    const { half, deep, h } = HALL;
    for (let k = 0; k < 4; k += 1) {
        const z1 = deep - k * 5;
        const P = (a, t, up) => [a, h + 2.1 - t * 2 + up, z1 - t * 5];
        for (let i = 0; i < 10; i += 1) {
            const a = -half + 0.4 + i * 3;
            quad(P(a, 0.05, 0.12), P(a + 2.9, 0.05, 0.12), P(a + 2.9, 0.95, 0.12), P(a, 0.95, 0.12), (i + k) % 3 ? '#4c7a30' : '#5d8a36');
            if ((i + k * 2) % 4 === 3) box(a + 1.2, h + 1.1, z1 - 2.5, 1.5, 0.9, 1.5, '#3f6f2a');
            // Панели наклонены к зрителю и закрывают половину стекла
            if (k && (i + k) % 5) { quad([a - 0.05, h + 1.05, z1 + 0.75], [a + 2.75, h + 1.05, z1 + 0.75], [a + 2.75, h + 2.75, z1 - 0.1], [a - 0.05, h + 2.75, z1 - 0.1], '#0f2a5c'); [0.5, 1].forEach((t) => quad([a - 0.05, h + 1.05 + t * 1.67, z1 + 0.77 - t * 0.85], [a + 2.75, h + 1.05 + t * 1.67, z1 + 0.77 - t * 0.85], [a + 2.75, h + 1.09 + t * 1.67, z1 + 0.76 - t * 0.85], [a - 0.05, h + 1.09 + t * 1.67, z1 + 0.76 - t * 0.85], '#c9d6e2')); }
        }
    }
    return done();
}
/** Мангр: ходульные корни дугой и плотная крона. */
export function mangroveGeometry(seed, detail) {
    const rand = seededRandom(seed * 577);
    const { beam, vert, done } = packer();
    const top = [0, 2, 0];
    for (let i = 0; i < 8; i += 1) { const t = i * 0.785 + rand() * 0.4; const r = 0.9 + rand() * 0.7; const knee = [Math.cos(t) * r * 0.55, 1.15, Math.sin(t) * r * 0.55]; beam(top.map((v, k) => (k === 1 ? 1.4 + rand() * 0.5 : v)), knee, 0.06, '#6b5a48'); beam(knee, [Math.cos(t) * r, -0.5, Math.sin(t) * r], 0.05, '#5a4c3c'); }
    beam([0, 1.2, 0], [0.1, 3.4, 0.1], 0.13, '#6b5a48');
    const c = new THREE.Color();
    const tones = ['#2f6a2c', '#3f7f34', '#51903a', '#2a5a28'].map((t) => new THREE.Color(t));
    for (let i = 0; i < (detail ? 420 : 170); i += 1) {
        const v = new THREE.Vector3(rand() - 0.5, rand() - 0.42, rand() - 0.5).normalize();
        const k = 0.55 + 0.45 * rand() ** 0.5;
        const at = [v.x * 2.1 * k, 3.5 + v.y * 1.35 * k, v.z * 2.1 * k];
        const s = (detail ? 0.2 : 0.32) * (0.7 + rand() * 0.6);
        const [a, t] = [rand() * 6.283, rand() * 1.2];
        const u = [Math.cos(a), Math.sin(t) * 0.4, Math.sin(a)];
        const w = [-Math.sin(a) * Math.cos(t), Math.sin(t) * 0.6, Math.cos(a) * Math.cos(t)];
        c.copy(tones[Math.floor(rand() * 4)]).multiplyScalar(0.6 + 0.5 * Math.max(0, (v.y + 0.7) / 1.7) + rand() * 0.2);
        const n = new THREE.Vector3(v.x, Math.abs(v.y) + 0.4, v.z).normalize().toArray();
        const g = 60 + rand();
        [[-0.9, -0.5], [0.9, -0.5], [0.1, 1], [-0.9, -0.5], [0.1, 1], [-0.6, 0.5]].forEach(([x, y]) => vert(at.map((o, q) => o + (u[q] * x + w[q] * y) * s), n, c, g));
    }
    return done();
}
export function planMangroves() {
    const rand = seededRandom(0x3a9);
    const out = [];
    for (let i = 0; i < 26; i += 1) { const [t, r] = [i * 2.4, Math.sqrt((i + 0.5) / 26) * 0.72]; const k = 0.75 + rand() * 0.6; out.push({ p: [BANK.x + Math.cos(t) * BANK.a * r, SEA + 0.1, BANK.z + Math.sin(t) * BANK.b * r], s: [k, k, k], r: rand() * 6, d: rand() }); }
    // И вдоль дальнего берега, где был угольный причал
    for (let i = 0; i < 40; i += 1) { const x = -74 + i * 2.1; const k = 1.4 + rand() * 1.1; out.push({ p: [x, SEA + 0.2, QUAY.end - 6 - rand() * 7], s: [k, k, k], r: rand() * 6, d: rand() }); }
    return out;
}

// ─── Шоу дронов ─────────────────────────────────────────────────────────────

/** Место над бухтой. */
export const SHOW = { x: 142, y: 92, z: -280, wide: 36, tall: 22 };
const along = (lines, n) => {
    const parts = lines.flatMap((l) => l.slice(1).map((q, i) => [l[i], q, Math.hypot(q[0] - l[i][0], q[1] - l[i][1])]));
    const all = parts.reduce((s, p) => s + p[2], 0);
    return Array.from({ length: n }, (_, k) => { let u = ((k + 0.5) / n) * all; const at = parts.find((p) => { if (u <= p[2]) return true; u -= p[2]; return false; }) ?? parts[parts.length - 1]; const t = Math.min(1, u / (at[2] || 1)); return [mix(at[0][0], at[1][0], t), mix(at[0][1], at[1][1], t), 0]; });
};
/**
 * Три фигуры из одних и тех же дронов, в долях полуширины и полувысоты: птица
 * Пэн, по имени которой зовут город, слово «Шэньчжэнь» и земной шар.
 */
export function showFigures(n) {
    const wing = (s) => [
        [[0, 0.1], [s * 0.3, 0.52], [s * 0.62, 0.66], [s, 0.5]],
        ...[0, 1, 2, 3, 4, 5].map((i) => { const t = i / 5; const from = [s * mix(0.16, 0.98, t), mix(0.3, 0.52, Math.sin(t * 2.4))]; return [from, [s * mix(0.12, 0.86, t), mix(-0.12, 0.02, t)]]; }),
        [[s * 0.12, -0.12], [s * 0.42, -0.16], [s * 0.86, 0.02]],
    ];
    const bird = [...wing(-1), ...wing(1), [[0, 0.44], [0.05, 0.3], [0.05, -0.1], [0, -0.36], [-0.05, -0.1], [-0.05, 0.3], [0, 0.44]], [[0, -0.36], [-0.2, -0.86]], [[0, -0.36], [0, -0.96]], [[0, -0.36], [0.2, -0.86]], [[0, 0.44], [0.05, 0.56], [0, 0.66], [-0.05, 0.56], [0, 0.44]]];
    const word = hanziStrokes('深圳', -1, -1, 2, 2, 0.94).map((l) => l.map(([x, y]) => [x, -y]));
    const globe = Array.from({ length: n }, (_, i) => { const y = 1 - ((i + 0.5) / n) * 2; const r = Math.sqrt(1 - y * y); const a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
    return [along(bird, n), along(word, n), globe];
}

// ─── Свет ───────────────────────────────────────────────────────────────────

/** Часть причала, где свет огней лежит на земле. */
export const LIT = { cx: -14, cz: -56, x: 130, z: 190 };
export function glowTexture() {
    const [cool, warm] = ['#dbe9ff', '#ffb45e'];
    const at = (a, b) => { const [x, , z] = toWorld(HALL, [a, 0, b]); return [x, z]; };
    const sources = [
        // Цех: лампы внутри и свет из ворот
        ...[-11, -4, 3, 10].flatMap((a) => [6, -1, -7].map((b) => [...at(a, b), 3.2, '#eaf4ff', 9])),
        ...[-10, -3, 4, 11].map((a) => [...at(a, 12.5), 3, '#eaf4ff', 8]),
        ...FLOODS.map(([x, z, h]) => [x, z + 2, h > 20 ? 11 : 6, h > 20 ? cool : warm, h > 20 ? 150 : 34]),
        ...CRANES.flatMap((z) => [[4, z, 9, cool, 70], [QUAY.x + 5, z, 9, cool, 50]]),
        [BOOTH.x + 1, BOOTH.z + 5, 3, '#4fd0ff', 9],
        [BUNS.x, BUNS.z + 0.6, 2, warm, 11],
        [LAMP[0] - 1.5, LAMP[1] - 4, 5, '#ffdcae', 34],
    ];
    return glowMap(sources, LIT, 130, 190);
}
