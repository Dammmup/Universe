import * as THREE from 'three';
import { mix, packer, ramp, ring } from './cityForms';
import { seededRandom } from './geo';
import { SHOPS, pressCell } from './latin';

/**
 * Нью-Йорк: набережная Бруклина на закате. Единица — метр. Улица идёт вдоль z:
 * справа кирпичные дома, слева бульвар и река, за рекой — Манхэттен, поперёк
 * всего — Бруклинский мост. Даль сжата: мост вдвое меньше настоящего, а
 * Манхэттен ближе, иначе он был бы полоской на горизонте.
 */

/** Линия домов, бордюры, край причала, уровень воды. */
export const WALL = 15;
export const CURB = [1, 11];
export const QUAY = -11;
export const WATER = -2.4;
/** Поперечная улица между кварталами: дома расступаются. */
export const GAP = { z0: -16, z1: -4 };
export const CROSSWALK = { z0: -3.8, z1: -0.8 };
/** Откуда смотрим: по этой точке в застройке оставлен просвет для солнца. */
export const EYE = [4, 36];
const SUN_AZ = -0.66;
export const SUN = [Math.sin(SUN_AZ), 0.165, -Math.cos(SUN_AZ)];
/** Мост: начало оси, направление, высота полотна, где стоят башни. */
export const BRIDGE = { at: [40, -78], dir: [-0.805, -0.5933], deck: 19, half: 7.4, top: 46, towers: [82, 252], ends: [-74, 330] };
/** Берег Манхэттена: точка на урезе воды, вдоль берега и вглубь. */
export const SHORE = { at: [-196, -252], along: [0.5933, -0.805], inland: [-0.805, -0.5933] };

export const BRICK = 0;
export const STONE = 1;
export const GLASS = 2;
export const IRON = 3;
const PLAIN = 9;

/** Середина углового дома, где экран и бегущая строка. */
const CORNER = GAP.z0 - 7.5;

const onShore = (s, v) => [0, 1].map((k) => SHORE.at[k] + SHORE.along[k] * s + SHORE.inland[k] * v);
/** Точка моста: a — вдоль, b — поперёк. */
export const onBridge = (a, b) => [BRIDGE.at[0] + BRIDGE.dir[0] * a - BRIDGE.dir[1] * b, BRIDGE.at[1] + BRIDGE.dir[1] * a + BRIDGE.dir[0] * b];

// ─── Застройка ──────────────────────────────────────────────────────────────

const BRICKS = ['#8a4632', '#7a3b2b', '#9a5a40', '#6e3a30', '#a56a4a', '#83503c', '#93705a'];
const PAINTS = ['#c9c0ae', '#b7b0a4', '#8d958f', '#d6cdb8'];

/** Дома: { x, z — центр, w, d, turn, h, y, style, seed, tone, near, top, cut }. */
export function planTown() {
    const rand = seededRandom(0x4e59);
    const out = [];
    const put = (b) => {
        const y = b.y ?? 0;
        // Где дом обломится, когда за ним перестанут смотреть
        const cut = b.cut ?? (b.near ? y + b.h * (0.72 + rand() * 0.22) : y + b.h * (0.25 + rand() * 0.45));
        out.push({ turn: 0, seed: Math.floor(rand() * 900) + 1, near: false, ...b, y, top: y + b.h, cut });
    };
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const front = (z1, z0, first) => {
        let z = z1;
        let i = 0;
        while (z - 7 > z0) {
            const w = Math.min(z - z0, i === 0 && first ? first : 8 + rand() * 4.5);
            const d = 15 + rand() * 3;
            const iron = rand() > 0.7 && !(i === 0 && first);
            put({ x: WALL + d / 2, z: z - w / 2, w: d, d: w - 0.06, h: 4.2 + 3.5 * (i === 0 && first ? 5 : Math.round(3 + rand() * 2.4)), style: iron ? IRON : BRICK, tone: iron ? pick(PAINTS) : pick(BRICKS), near: true, lot: i });
            z -= w;
            i += 1;
        }
    };
    front(64, GAP.z1);
    front(GAP.z0, -72, 15);
    front(-116, -190);
    // Вдоль поперечной улицы и второй ряд
    [[34.5, 1], [47, 0], [60, 1], [73, 0]].forEach(([x]) => [GAP.z1 + 8, GAP.z0 - 8].forEach((z) => put({ x: x + 6, z, w: 12.4, d: 15.9, h: 14 + rand() * 12, style: BRICK, tone: pick(BRICKS), near: true })));
    for (let i = 0; i < 16; i += 1) {
        const [w, h] = [13 + rand() * 9, 22 + rand() * 26];
        const [x, z] = [52 + rand() * 90, 34 - i * 14 - rand() * 6];
        const [bx, bz] = [x - BRIDGE.at[0], z - BRIDGE.at[1]];
        if (Math.abs(bx * BRIDGE.dir[1] - bz * BRIDGE.dir[0]) < 22 || Math.abs(z + 10) < 22) continue;
        put({ x, z, w, d: w * 0.9, h, style: pick([BRICK, STONE, STONE]), tone: pick([...BRICKS, '#a89a84']) });
    }

    // ── Манхэттен ──
    const turn = Math.atan2(-SHORE.along[1], SHORE.along[0]);
    const azimuth = (x, z) => Math.atan2(x - EYE[0], -(z - EYE[1]));
    const far = (s, v, b) => {
        const [x, z] = onShore(s, v);
        const long = Math.hypot(x - EYE[0], z - EYE[1]);
        // Просвет до самого горизонта, чтобы солнце садилось между домами
        const off = Math.abs(azimuth(x, z) - SUN_AZ) - Math.max(b.w, b.d) * 0.62 / long;
        const h = off < 0.022 && !b.keep ? Math.min(b.h, 9 + (s % 5)) : b.h;
        put({ x, z, turn, ...b, h });
    };
    const rise = (s) => 20 + 58 * Math.exp(-(((s + 92) / 52) ** 2)) + 46 * Math.exp(-(((s - 118) / 74) ** 2)) + 20 * Math.exp(-(((s - 260) / 60) ** 2));
    for (let row = 0; row < 5; row += 1) {
        for (let s = -250; s < 420;) {
            const w = 11 + rand() * 11;
            const top = rise(s) * (0.35 + rand() ** 1.6 * 0.95) * (0.55 + row * 0.17);
            const style = top > 55 && rand() > 0.45 ? GLASS : rand() > 0.35 ? STONE : BRICK;
            const tone = style === GLASS ? pick(['#5f7480', '#6a7a86', '#4d5c66']) : style === STONE ? pick(['#a8987f', '#b7a88e', '#8f836f', '#9c8f80']) : pick(BRICKS);
            far(s + w / 2, 8 + row * 25 + rand() * 7, { w: w - 1.5, d: 13 + rand() * 7, h: Math.max(9, top), style, tone, step: style === STONE && top > 36 });
            s += w + rand() * 3;
        }
    }
    // Узнаваемые: Эмпайр-стейт, Крайслер, Вулворт, Башня Свободы
    const stack = (s, v, tiers, tone, style, spire) => tiers.reduce((y, [w, d, h]) => { far(s, v, { w, d, h, y, style, tone, keep: true, cut: 34 + rand() * 12 }); return y + h; }, 0) && spire;
    stack(104, 46, [[34, 24, 20], [27, 19, 16], [21, 15, 56], [16, 12, 9], [10, 9, 7]], '#b3a488', STONE);
    stack(176, 40, [[24, 24, 26], [17, 17, 44], [12.5, 12.5, 9]], '#a9a89f', STONE);
    stack(-58, 30, [[26, 24, 40], [13, 13, 30], [9, 9, 8]], '#c3b79c', STONE);
    stack(-138, 40, [[24, 22, 44], [15, 14, 24]], '#b09c80', STONE);
    return out;
}
/** Шпили и крыши: [s, v, y, профиль [радиус, высота], граней, цвет]. */
export const SPIRES = [
    [104, 46, 108, [[3.4, 0], [3, 5], [1.5, 8], [1.1, 14], [0.4, 15], [0.25, 27], [0.02, 28]], 10, '#b9b3a4'],
    [176, 40, 79, [[8.4, 0], [7.4, 4], [5.6, 8.5], [3.6, 13], [1.8, 18], [0.5, 23], [0.02, 34]], 12, '#c8cdd0'],
    [-58, 30, 78, [[6.4, 0], [4.2, 7], [2, 13], [0.4, 18], [0.02, 21]], 4, '#5d8a76'],
    [-138, 40, 68, [[10, 0], [4.5, 11], [0.5, 21], [0.02, 25]], 4, '#5d8a76'],
];
/** Башня Свободы: квадрат внизу, повёрнутый квадрат наверху. */
export const FREEDOM = { s: -104, v: 66, half: 9.6, h: 118, mast: 34, foot: 12 };

/** Коробки домов. aWall: метры по стене и её размер; aStyle: вид, зерно, излом, верх. */
export function townGeometry(plan) {
    const [position, normal, color, wall, style] = [[], [], [], [], []];
    const c = new THREE.Color();
    const rand = seededRandom(0x7031);
    const block = (b, x0, x1, z0, z1, y0, y1, kind, seed, lift = 0) => {
        const [co, si] = [Math.cos(b.turn), Math.sin(b.turn)];
        const at = ([x, y, z]) => [b.x + x * co + z * si, y, b.z - x * si + z * co];
        const face = (pts, n, w, h, k, q) => {
            const uv = [[0, lift], [w, lift], [w, lift + h], [0, lift + h]];
            [0, 1, 2, 0, 2, 3].forEach((i) => {
                position.push(...at(pts[i]));
                normal.push(n[0] * co + n[2] * si, n[1], -n[0] * si + n[2] * co);
                color.push(c.r, c.g, c.b);
                wall.push(...uv[i], w, lift + h);
                style.push(k, q, b.cut, b.top);
            });
        };
        const [w, d, h] = [x1 - x0, z1 - z0, y1 - y0];
        face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], w, h, kind, seed);
        face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], w, h, kind, seed + 1);
        face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], d, h, kind, seed + 2);
        face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], d, h, kind, seed + 3);
        face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], w, d, PLAIN, seed);
    };
    plan.forEach((b) => {
        const [w, d] = [b.w / 2, b.d / 2];
        c.set(b.tone);
        const body = b.step ? b.h * 0.6 : b.h;
        // Дома вдали стоят на земле без витрин: сдвигаем рисунок выше первого этажа
        const lift = b.near ? 0 : 4.2 + b.y;
        block(b, -w, w, -d, d, b.y, b.y + body, b.style, b.seed, lift);
        if (b.step) {
            // Закон 1916 года: чем выше, тем уже
            block(b, -w * 0.78, w * 0.78, -d * 0.78, d * 0.78, b.y + body, b.y + b.h * 0.84, b.style, b.seed, lift + body);
            block(b, -w * 0.5, w * 0.5, -d * 0.5, d * 0.5, b.y + b.h * 0.84, b.y + b.h, b.style, b.seed, lift + b.h * 0.84);
        }
        if (!b.near) return;
        // Парапет, труба, выход на крышу
        const y = b.y + b.h;
        c.multiplyScalar(0.8);
        [[-w, w, d - 0.3, d], [-w, w, -d, -d + 0.3], [-w, -w + 0.3, -d, d], [w - 0.3, w, -d, d]].forEach((r) => block(b, ...r, y, y + 0.9, PLAIN, b.seed));
        const [rx, rz] = [mix(-w + 3, w - 3, rand()), mix(-d + 2, d - 2, rand())];
        block(b, rx - 1.4, rx + 1.4, rz - 1.2, rz + 1.2, y, y + 2.6, PLAIN, b.seed);
        const cz = rand() > 0.5 ? d - 0.9 : -d + 0.9;
        block(b, -w + 2, -w + 2.8, cz - 0.5, cz + 0.5, y, y + 2.4, PLAIN, b.seed);
    });
    const geo = new THREE.BufferGeometry();
    [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['aWall', wall, 4], ['aStyle', style, 4]].forEach(([name, data, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data, n)));
    return geo;
}

/** Контур города над водой по азимуту: по нему отражается даль без второго прохода. */
export function skylineTexture(plan, n = 1024) {
    const data = new Float32Array(n * 4);
    const from = [-46, -10];
    const mark = (x, z, y, tone) => {
        const [dx, dz] = [x - from[0], z - from[1]];
        const at = Math.floor(((Math.atan2(dx, -dz) / (Math.PI * 2)) + 0.5) * n) * 4;
        const tall = y / Math.hypot(dx, dz);
        if (tall > data[at + 3]) data.set([tone.r, tone.g, tone.b, tall], at);
    };
    const c = new THREE.Color();
    plan.forEach((b) => {
        c.set(b.tone);
        const [co, si] = [Math.cos(b.turn), Math.sin(b.turn)];
        const tiers = b.step ? [[1, 0.6], [0.78, 0.84], [0.5, 1]] : [[1, 1]];
        tiers.forEach(([k, up]) => {
            for (let i = 0; i <= 40; i += 1) {
                const u = (i / 40) * 2 - 1;
                [[u, 1], [u, -1], [1, u], [-1, u]].forEach(([x, z]) => {
                    const [px, pz] = [x * b.w * 0.5 * k, z * b.d * 0.5 * k];
                    mark(b.x + px * co + pz * si, b.z - px * si + pz * co, b.y + b.h * up - WATER, c);
                });
            }
        });
    });
    const out = new Uint16Array(data.length);
    data.forEach((v, i) => { out[i] = THREE.DataUtils.toHalfFloat(v); });
    const tex = new THREE.DataTexture(out, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/** Шпили, Башня Свободы, карнизы, козырьки и крыльца. */
export function trimGeometry(plan) {
    const { box, quad, turn, done } = packer();
    SPIRES.forEach(([s, v, y, profile, sides, tone]) => { const [x, z] = onShore(s, v); turn(x, y, z, profile, sides, () => [tone]); });
    {
        const { s, v, half, h, mast, foot } = FREEDOM;
        const [cx, cz] = onShore(s, v);
        const corner = (i, r, twist) => { const a = twist + (i * Math.PI) / 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; };
        const low = [0, 1, 2, 3].map((i) => corner(i, half * 1.414, 0.94));
        const high = [0, 1, 2, 3].map((i) => corner(i, half * 1.02, 0.94 + Math.PI / 4));
        box(cx, 0, cz, 16, foot, 16, '#8b9aa4');
        for (let i = 0; i < 4; i += 1) {
            const j = (i + 1) % 4;
            // Восемь граней: треугольники вверх и вниз
            quad([low[i][0], foot, low[i][1]], [high[i][0], h, high[i][1]], [low[j][0], foot, low[j][1]], [low[j][0], foot, low[j][1]], '#7d95a6');
            quad([high[i][0], h, high[i][1]], [high[j][0], h, high[j][1]], [low[j][0], foot, low[j][1]], [low[j][0], foot, low[j][1]], '#92a9b8');
        }
        turn(cx, h, cz, [[4.4, 0], [4.4, 1.6], [0.7, 2], [0.4, mast * 0.7], [0.05, mast]], 8, () => ['#aeb6bb']);
        box(cx, h + mast, cz, 0.7, 0.7, 0.7, '#ff4a30', -3);
    }
    plan.filter((b) => b.near && b.w < 19 && Math.abs(b.x - b.w / 2 - WALL) < 0.01).forEach((b) => {
        const top = b.h;
        const tone = b.style === IRON ? b.tone : ['#6e6a5c', '#8d7f68', '#4d5a50', '#59493c'][b.seed % 4];
        // Карниз с кронштейнами вдоль улицы
        box(WALL - 0.34, top - 0.1, b.z, 0.72, 0.28, b.d, tone);
        box(WALL - 0.2, top - 0.62, b.z, 0.42, 0.5, b.d - 0.1, tone);
        for (let z = b.z - b.d / 2 + 0.4; z < b.z + b.d / 2 - 0.2; z += 0.95) box(WALL - 0.3, top - 0.56, z, 0.56, 0.44, 0.2, tone);
        box(WALL - 0.12, 4.08, b.z, 0.26, 0.24, b.d - 0.1, tone);
        // Полосатый козырёк над витриной
        if (b.seed % 3 !== 0 && b.z > -80) {
            const cloth = [['#7d1f1c', '#e8e0cc'], ['#1f4d3a', '#e8e0cc'], ['#1d3554', '#d9d3c2'], ['#c08a2a', '#efe6d0']][b.seed % 4];
            const [z0, n] = [b.z - b.d / 2 + 0.7, Math.floor((b.d - 1.4) / 0.42)];
            for (let i = 0; i < n; i += 1) {
                const [a, e] = [z0 + i * 0.42, z0 + (i + 1) * 0.42];
                quad([WALL - 1.5, 2.55, a], [WALL - 1.5, 2.55, e], [WALL - 0.02, 3.25, e], [WALL - 0.02, 3.25, a], cloth[i % 2]);
                quad([WALL - 1.5, 2.3, a], [WALL - 1.5, 2.3, e], [WALL - 1.5, 2.55, e], [WALL - 1.5, 2.55, a], cloth[i % 2]);
            }
        }
        // Крыльцо жилого подъезда
        const door = b.z - b.d / 2 + 1.5;
        [0, 1, 2].forEach((i) => box(WALL - 0.2 - i * 0.28, 0, door, 0.4 + i * 0.02, 0.48 - i * 0.16, 1.7, '#8f8272'));
    });
    return done();
}

/** Пролёт пожарной лестницы на этаж: площадка, перила, марш. Лицом к −x. */
export function escapeGeometry() {
    const { box, beam, done } = packer();
    const iron = '#241f1d';
    const [long, deep, floor] = [4.6, 1.05, 3.5];
    for (let i = 0; i < 7; i += 1) box(-0.08 - i * 0.155, -0.03, 0, 0.09, 0.05, long, iron);
    [[-deep, 1.02], [-deep, 0.55]].forEach(([x, y]) => box(x, y, 0, 0.045, 0.045, long, iron));
    [-long / 2, long / 2].forEach((z) => [1.02, 0.55].forEach((y) => box(-deep / 2, y, z, deep, 0.045, 0.045, iron)));
    for (let i = 0; i <= 14; i += 1) box(-deep, 0, -long / 2 + (i / 14) * long, 0.022, 1.02, 0.022, iron);
    [-long / 2, long / 2].forEach((z) => [0.35, 0.7].forEach((x) => box(-x, 0, z, 0.022, 1.02, 0.022, iron)));
    // Кронштейны и наклонный марш на следующий этаж
    [-long / 2 + 0.3, long / 2 - 0.3].forEach((z) => beam([-deep + 0.05, 0, z], [0, -0.75, z], 0.03, iron));
    [-0.42, -0.95].forEach((x) => {
        beam([x, 0, -1.5], [x, floor, 1.3], 0.04, iron);
        beam([x, 0.8, -1.5], [x, floor + 0.8, 1.3], 0.02, iron);
    });
    for (let i = 1; i < 12; i += 1) box(-0.68, (i / 12) * floor, mix(-1.5, 1.3, i / 12), 0.52, 0.03, 0.2, iron);
    return done();
}
/** Где висят лестницы: на каждом кирпичном доме у улицы, со второго этажа. */
export function planEscapes(plan) {
    return plan.filter((b) => b.near && b.style === BRICK && b.z > -75 && Math.abs(b.z - CORNER) > 1 && Math.abs(b.x - b.w / 2 - WALL) < 0.01).flatMap((b) => {
        const floors = Math.round((b.cut - 4.2) / 3.5) - 1;
        const z = b.z + (b.seed % 2 ? 1 : -1) * Math.max(0, b.d / 2 - 3.4);
        return Array.from({ length: Math.max(0, floors) }, (_, i) => ({ p: [WALL, 4.2 + 3.5 * i + 0.35, z], s: [1, 1, i % 2 ? -1 : 1], r: 0 }));
    });
}

/** Водонапорный бак на ножках: ни один дом выше шести этажей без него не живёт. */
export function tankGeometry() {
    const { beam, turn, done } = packer();
    const [wood, iron] = ['#7a5a40', '#2c2825'];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, z], i, all) => {
        beam([x * 1.25, 0, z * 1.25], [x * 1.1, 3.1, z * 1.1], 0.07, iron);
        const [nx, nz] = all[(i + 1) % 4];
        beam([x * 1.25, 0.3, z * 1.25], [nx * 1.1, 2.9, nz * 1.1], 0.03, iron);
    });
    turn(0, 3.1, 0, [[0.01, 0], [1.7, 0], [1.62, 3.2]], 18, (j, i) => [i % 2 ? wood : '#6b4d36']);
    [0.35, 1.1, 1.9, 2.8].forEach((y) => turn(0, 3.1 + y, 0, [[1.69 - y * 0.02, 0], [1.72 - y * 0.02, 0.03], [1.69 - y * 0.02, 0.07]], 18, () => [iron]));
    turn(0, 6.3, 0, [[1.85, 0], [0.9, 0.85], [0.02, 1.4]], 18, () => ['#5b4a3e']);
    return done();
}
export function planTanks(plan) {
    return plan.filter((b) => b.near && b.h > 17 && b.seed % 5 < 3).map((b) => ({ p: [b.x - b.w * 0.18, b.h, b.z + ((b.seed % 7) / 7 - 0.5) * (b.d - 5)], s: [1, 1, 1], r: b.seed }));
}

// ─── Мост ───────────────────────────────────────────────────────────────────

/** Каменные башни с двумя стрельчатыми арками, фермы, тросы веером. */
export function bridgeGeometry(detail) {
    const { quad, beam, done } = packer();
    const at = (a, b, y) => { const [x, z] = onBridge(a, b); return [x, y, z]; };
    const slab = (a0, a1, b0, b1, y0, y1, tone, g = 0) => {
        const P = (i, j, k) => at(i ? a1 : a0, j ? b1 : b0, k ? y1 : y0);
        quad(P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1), tone, g);
        quad(P(1, 0, 0), P(0, 0, 0), P(0, 0, 1), P(1, 0, 1), tone, g);
        quad(P(1, 1, 0), P(1, 0, 0), P(1, 0, 1), P(1, 1, 1), tone, g);
        quad(P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1), tone, g);
        quad(P(0, 1, 1), P(1, 1, 1), P(1, 0, 1), P(0, 0, 1), tone, g);
        quad(P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0), tone, g);
    };
    const { deck, half, top, towers, ends } = BRIDGE;
    const stone = '#a08a6c';
    const steel = '#6b5746';
    towers.forEach((a) => {
        slab(a - 4.6, a + 4.6, -11, 11, WATER - 2, 5, '#8c7a62');
        slab(a - 3.8, a + 3.8, -10, 10, 5, deck - 1.6, stone);
        [[-10, -6.6], [-1.7, 1.7], [6.6, 10]].forEach(([b0, b1]) => {
            slab(a - 3.2, a + 3.2, b0, b1, deck - 1.6, 40, stone);
            // Контрфорсы
            slab(a - 3.8, a + 3.8, (b0 + b1) / 2 - 0.8, (b0 + b1) / 2 + 0.8, deck - 1.6, 38.5, '#97825f');
        });
        // Стрельчатые арки: полосы от свода до верха
        const n = detail ? 14 : 8;
        [-1, 1].forEach((side) => {
            const vault = (u) => 30 + 6.6 * (1 - Math.abs(u) ** 1.7) ** 0.75;
            for (let i = 0; i < n; i += 1) {
                const [u0, u1] = [(i / n) * 2 - 1, ((i + 1) / n) * 2 - 1];
                const [b0, b1] = [side * 4.15 + u0 * 2.45, side * 4.15 + u1 * 2.45];
                const [y0, y1] = [vault(u0), vault(u1)];
                quad(at(a + 3.2, b1, y1), at(a + 3.2, b0, y0), at(a + 3.2, b0, 40), at(a + 3.2, b1, 40), stone);
                quad(at(a - 3.2, b0, y0), at(a - 3.2, b1, y1), at(a - 3.2, b1, 40), at(a - 3.2, b0, 40), stone);
                quad(at(a - 3.2, b0, y0), at(a + 3.2, b0, y0), at(a + 3.2, b1, y1), at(a - 3.2, b1, y1), '#7d6b52');
            }
        });
        [[40, 41, 10.6, 3.9], [41, 43.6, 10.1, 3.5], [43.6, 44.6, 10.9, 4.3], [44.6, top, 10.3, 3.7]].forEach(([y0, y1, b, t]) => slab(a - t, a + t, -b, b, y0, y1, '#93805f'));
    });
    // Полотно и фермы жёсткости по бокам
    slab(ends[0], ends[1], -half, half, deck - 1.5, deck - 0.6, '#4c4038');
    slab(ends[0], ends[1], -2, 2, deck + 2.3, deck + 2.6, '#7d654c');
    const step = detail ? 4 : 6;
    [-half, half].forEach((b) => {
        slab(ends[0], ends[1], b - 0.15, b + 0.15, deck + 1.9, deck + 2.2, steel);
        slab(ends[0], ends[1], b - 0.2, b + 0.2, deck - 1.7, deck - 1.2, steel);
        for (let a = ends[0]; a < ends[1]; a += step) {
            beam(at(a, b, deck - 1.4), at(a, b, deck + 2), 0.1, steel);
            beam(at(a, b, deck - 1.4), at(a + step, b, deck + 2), 0.07, steel);
            if (detail) beam(at(a, b, deck + 2), at(a + step, b, deck - 1.4), 0.07, steel);
        }
    });
    // Подход к мосту: каменные опоры на берегу
    for (let a = ends[0]; a < 62; a += 17) {
        if (a > 20 && a < 48) continue;
        slab(a - 1.6, a + 1.6, -half, half, -1, deck - 1.5, '#8a5a45');
    }
    // Несущие тросы и подвески
    const [t0, t1] = towers;
    const cableY = (a) => {
        // Боковые пролёты провисают от башни к земле
        if (a < t0) return mix(deck + 1.6, top - 1.4, Math.max(0, 1 - (t0 - a) / 66) ** 1.4);
        if (a > t1) return mix(deck + 1.6, top - 1.4, Math.max(0, 1 - (a - t1) / 66) ** 1.4);
        const u = ((a - t0) / (t1 - t0)) * 2 - 1;
        return deck + 3.2 + (top - deck - 4.6) * u * u;
    };
    const lines = detail ? [-half, -2.2, 2.2, half] : [-half, half];
    lines.forEach((b) => {
        for (let a = t0 - 66; a < t1 + 66; a += 5) beam(at(a, b, cableY(a)), at(Math.min(a + 5, t1 + 66), b, cableY(Math.min(a + 5, t1 + 66))), 0.2, '#8a8175');
        for (let a = t0 - 62; a < t1 + 64; a += step) {
            const y = cableY(a);
            if (y > deck + 2.6) beam(at(a, b, deck), at(a, b, y), 0.045, '#8a8175');
        }
        // Ванты веером от верха башни
        [t0, t1].forEach((t) => [-1, 1].forEach((s) => { for (let k = 1; k <= (detail ? 11 : 6); k += 1) beam(at(t, b, top - 2), at(t + (s * k * 54) / (detail ? 11 : 6), b, deck + 2), 0.045, '#8a8175'); }));
    });
    // Гирлянда огней по внешним тросам
    [-half, half].forEach((b) => { for (let a = t0 - 60; a < t1 + 62; a += 6.5) { const y = cableY(a); slab(a - 0.16, a + 0.16, b - 0.16, b + 0.16, y + 0.2, y + 0.52, '#ffe3b0', 2.4); } });
    return done();
}

// ─── Набережная и улица ─────────────────────────────────────────────────────

export const LAMPS = [15, -2, -22, -42, -62, -84].map((z) => [0.2, z, -1]).concat([22, 4, -20, -40, -60].map((z) => [11.6, z, 1]));
export const TREES = [[-2.6, 0.5, 0.95], [-2.2, -13, 1.05], [-2.8, -28, 1.2], [-2.4, -46, 1.1], [-3, -64, 1.15], [-2.5, -84, 1]];
export const STACK = [4.95, 9.5];
export const STAND = { x: -7.6, z: 7 };
export const SIGNAL = { pole: [11.5, -4.6], at: [6.4, -4.6] };

export function quayGeometry() {
    const { box, beam, quad, turn, done } = packer();
    const [iron, wood, granite] = ['#23292a', '#8a6a4a', '#8d877c'];
    const [z0, z1] = [-170, 70];
    const mid = (z0 + z1) / 2;
    // Причальная стена с брусьями
    quad([QUAY, WATER - 1, z0], [QUAY, WATER - 1, z1], [QUAY, 0, z1], [QUAY, 0, z0], '#5f5a50');
    box(QUAY + 0.3, -0.02, mid, 0.7, 0.2, z1 - z0, granite);
    for (let z = z1; z > -90; z -= 3) box(QUAY - 0.14, WATER - 1, z, 0.28, 2.7, 0.3, '#4a3b2e');
    // Перила
    for (let z = z1; z > -120; z -= 2) box(QUAY + 0.3, 0.15, z, 0.07, 1, 0.07, iron);
    [1.12, 0.78, 0.45].forEach((y) => box(QUAY + 0.3, y, mid, y > 1 ? 0.09 : 0.04, y > 1 ? 0.06 : 0.035, z1 - z0, iron));
    // Бордюры
    box(CURB[0], 0, mid, 0.24, 0.15, z1 - z0, granite);
    [[z1, GAP.z1 - 1.5], [GAP.z0 + 1.5, z0]].forEach(([a, b]) => box(CURB[1], 0, (a + b) / 2, 0.24, 0.15, Math.abs(a - b), granite));
    [GAP.z1 - 1.5, GAP.z0 + 1.5].forEach((z) => box(61, 0, z, 100, 0.15, 0.24, granite));
    // Фонари с завитком
    LAMPS.forEach(([x, z, s]) => {
        turn(x, 0, z, [[0.26, 0], [0.24, 0.25], [0.13, 0.5], [0.1, 1.2], [0.07, 1.4], [0.055, 5.2]], 9, () => [iron]);
        const hook = Array.from({ length: 11 }, (_, i) => { const t = Math.PI * (1 - i / 9); return [x + s * (-0.55 - Math.cos(t) * -0.55) * -1 * -1, 5.2 + Math.sin(t) * 0.62 + (i > 9 ? -0.1 : 0), z]; });
        hook.slice(1).forEach((p, i) => beam(hook[i], p, 0.035, iron));
        const end = hook[hook.length - 1];
        turn(end[0], end[1] - 0.5, z, [[0.05, 0.42], [0.24, 0.34], [0.26, 0.26]].reverse(), 10, () => [iron]);
        turn(end[0], end[1] - 0.68, z, [[0.02, 0], [0.13, 0.05], [0.19, 0.2], [0.2, 0.42]], 10, () => ['#ffdca4', 1.5]);
    });
    // Скамьи лицом к реке
    [27, 17.5, -4.5, -18, -34, -52].forEach((z) => {
        [0, 1, 2, 3].forEach((i) => box(-5.4 - i * 0.13, 0.44, z, 0.11, 0.05, 1.9, wood));
        [0, 1, 2].forEach((i) => box(-5.27 + i * 0.03, 0.58 + i * 0.16, z, 0.05, 0.12, 1.9, wood));
        [-0.85, 0, 0.85].forEach((d) => { box(-5.6, 0, z + d, 0.45, 0.44, 0.05, iron); box(-5.24, 0.4, z + d, 0.05, 0.62, 0.05, iron); });
    });
    // Гидранты, ящик, урны
    [[11.7, 10.5], [11.7, -27]].forEach(([x, z]) => {
        turn(x, 0, z, [[0.17, 0], [0.17, 0.08], [0.12, 0.1], [0.12, 0.5], [0.15, 0.53], [0.12, 0.62], [0.02, 0.72]], 10, () => ['#8f2a20']);
        box(x, 0.34, z, 0.42, 0.12, 0.12, '#8f2a20');
    });
    box(12, 0.18, 18.5, 0.5, 0.9, 0.55, '#1f3f78');
    turn(12, 1.08, 18.5, [[0.33, 0], [0.24, 0.18], [0.01, 0.26]], 12, () => ['#1f3f78']);
    [[-0.4, 9.6], [12, -1], [-0.4, -14]].forEach(([x, z]) => turn(x, 0, z, [[0.24, 0], [0.31, 0.9], [0.27, 0.9], [0.2, 0.05]], 12, () => ['#37443c']));
    // Труба с паром: полосатая, стоит прямо на мостовой
    turn(STACK[0], 0, STACK[1], Array.from({ length: 9 }, (_, i) => [[0.24, Math.floor((i + 1) / 2) * 0.62], 0]).map(([p]) => p), 14, (j) => [Math.floor(j / 2) % 2 ? '#e9e4d8' : '#d8541c']);
    turn(STACK[0], 0, STACK[1], [[0.62, 0], [0.62, 0.06], [0.25, 0.12]], 14, () => ['#3a3632']);
    // Киоск: зелёный, с навесом; газеты светятся
    {
        const { x, z } = STAND;
        const green = '#24493c';
        box(x, 0, z, 2.2, 0.75, 3.8, green);
        box(x - 0.9, 0.75, z, 0.4, 1.75, 3.8, green);
        [-1.8, 1.8].forEach((d) => box(x, 0.75, z + d, 2.2, 1.75, 0.16, green));
        box(x + 0.2, 2.5, z, 3, 0.16, 4.3, '#1c3a30');
        for (let i = 0; i < 9; i += 1) quad([x + 1.7, 2.2, z - 2.15 + i * 0.478], [x + 1.7, 2.2, z - 2.15 + (i + 1) * 0.478].map((v, k) => (k === 2 ? v : v)), [x + 1.7, 2.52, z - 2.15 + (i + 1) * 0.478], [x + 1.7, 2.52, z - 2.15 + i * 0.478], i % 2 ? '#e8e0cc' : '#24493c');
        const tones = ['#d8cfc0', '#c9402f', '#e0b03a', '#3f78b8', '#efe9dc', '#4f8f5a', '#e07a9a', '#1c1e22'];
        for (let r = 0; r < 4; r += 1) for (let i = 0; i < 9; i += 1) box(x - 0.66, 0.82 + r * 0.4, z - 1.55 + i * 0.385, 0.03, 0.34, 0.29, tones[(i * 3 + r * 5) % 8], 0.42);
        for (let i = 0; i < 6; i += 1) box(x + 0.75, 0.75, z - 1.5 + i * 0.6, 0.42, 0.12 + (i % 3) * 0.07, 0.42, i % 2 ? '#e2ddd0' : '#cfc8b8', 0.05);
        box(x + 0.1, 2.36, z, 0.2, 0.1, 3, '#ffe2b0', 1.6);
    }
    // Светофор на вылете: жёлтые коробки
    {
        const { pole, at } = SIGNAL;
        turn(pole[0], 0, pole[1], [[0.15, 0], [0.1, 6.2], [0.01, 6.25]], 9, () => ['#4a5250']);
        beam([pole[0], 5.7, pole[1]], [at[0] - 0.4, 6.15, at[1]], 0.06, '#4a5250');
        [0, 3.4].forEach((d) => { box(at[0] + d, 4.95, at[1], 0.36, 1.1, 0.3, '#d9a11c'); [0.18, 0.54, 0.9].forEach((y) => box(at[0] + d, 4.95 + y + 0.1, at[1] + 0.24, 0.3, 0.03, 0.2, '#b98714')); });
        box(pole[0] - 0.9, 3.3, pole[1], 1.5, 0.26, 0.03, '#1c5a3c');
        box(pole[0], 2.2, pole[1] + 0.2, 0.36, 0.42, 0.16, '#d9a11c');
    }
    return done();
}

/** Флажки поперёк улицы: у каждого свой цвет, и все на одной верёвке. aGlow > 40 — ткань. */
export const LINES = [[18, 6.6, 20, 9.4], [2, 6.4, 3, 9], [-20, 6.4, -24, 9.4], [-40, 6.4, -44, 9]];
export function garlandGeometry() {
    const { beam, quad, done } = packer();
    const tones = ['#c8372d', '#e8b53a', '#2f6fb0', '#3f8f5a', '#e8e2d2', '#d9722c', '#7a4a9a', '#58b0b8'];
    LINES.forEach(([z0, y0, z1, y1], k) => {
        const n = 34;
        const at = (t) => [mix(0.2, WALL, t), mix(y0, y1, t) - Math.sin(Math.PI * t) * 1.3, mix(z0, z1, t)];
        for (let i = 0; i < n; i += 1) {
            const [a, b] = [at(i / n), at((i + 1) / n)];
            beam(a, b, 0.012, '#3a332c');
            const m = at((i + 0.5) / n);
            quad([a[0] + 0.03, a[1], a[2]], [m[0], m[1] - 0.46, m[2]], [m[0], m[1] - 0.46, m[2]], [b[0] - 0.03, b[1], b[2]], tones[(i * 3 + k) % 8], 45);
        }
    });
    return done();
}

/** Тележка с хот-догами под зонтом. */
export function cartGeometry() {
    const { box, turn, beam, done } = packer();
    box(0, 0.45, 0, 1, 0.75, 1.9, '#b9bdbf');
    box(0, 1.2, 0, 1.06, 0.06, 1.96, '#d4d7d8');
    box(-0.52, 0.55, 0, 0.02, 0.5, 1.7, '#c8372d');
    for (let i = 0; i < 5; i += 1) box(-0.54, 0.62, -0.68 + i * 0.34, 0.02, 0.34, 0.22, '#f0d27a', 0.1);
    [-0.6, 0.6].forEach((z) => [-1, 1].forEach((s) => turn(s * 0.46, 0.05, z, [[0.01, 0], [0.12, 0.02], [0.24, 0.24], [0.12, 0.46], [0.01, 0.48]], 9, () => ['#17181a'])));
    beam([0, 1.2, 0.2], [0, 2.7, 0.2], 0.025, '#d8d8d4');
    turn(0, 2.25, 0.2, [[1.35, 0], [0.9, 0.3], [0.02, 0.52]], 8, (j, i) => [i % 2 ? '#e9b62e' : '#1f4f9a']);
    return done();
}

/** Бетонная секция стены: сегрегация перегораживает и бульвар, и тротуар. */
export function barrierGeometry() {
    const { quad, box, beam, done } = packer();
    const pts = [[-0.7, 0], [-0.7, 0.12], [-0.22, 0.45], [-0.13, 2.7], [0.13, 2.7], [0.22, 0.45], [0.7, 0.12], [0.7, 0]];
    const w = 0.97;
    pts.slice(1).forEach((q, i) => { const p = pts[i]; quad([-w, p[1], -p[0]], [w, p[1], -p[0]], [w, q[1], -q[0]], [-w, q[1], -q[0]], '#a09a8e'); });
    [-w, w].forEach((x) => pts.slice(1).forEach((q, i) => { const p = pts[i]; const m = [x, 0, 0]; quad(m, [x, p[1], -p[0] * Math.sign(x)], [x, q[1], -q[0] * Math.sign(x)], m, '#8c877c'); }));
    box(0, 2.7, 0, 1.94, 0.06, 0.34, '#7d786e');
    [-0.9, 0.9].forEach((x) => beam([x, 2.7, 0], [x, 3.25, 0.22], 0.025, '#4a4640'));
    [2.95, 3.12, 3.25].forEach((y, i) => box(0, y, 0.1 + i * 0.06, 1.94, 0.014, 0.014, '#6d675e'));
    return done();
}
/** Стены гетто: { p, r }. Поперёк бульвара и вдоль проезжей части. */
export const BARRIERS = (() => {
    const out = [];
    [20.5, 11.6, -6.6, -24].forEach((z) => { for (let x = -9.7; x < 0.3; x += 1.96) out.push({ p: [x, 0, z], r: 0 }); });
    for (let z = 34; z > -34; z -= 1.96) if (z > CROSSWALK.z1 + 0.6 || z < CROSSWALK.z0 - 0.6) out.push({ p: [0.45, 0, z], r: Math.PI / 2 });
    [12.4, -20].forEach((z) => { for (let x = 12.1; x < 15; x += 1.96) out.push({ p: [x, 0, z], r: 0 }); });
    return out.map((b, i) => ({ ...b, s: [1, 1, 1], d: (i * 0.618) % 1 }));
})();
/** Дворы между стенами: сюда расходится толпа, каждый цвет — в свой. */
export const YARDS = [[-9.6, -0.8, 12.8, 19.4], [-9.6, -0.8, -5.2, 10.2], [-9.6, -0.8, -22.6, -8], [11.8, 14.5, -18, -1]];

/** Колючая проволока по перилам и цепь буёв — граница закрыта. */
export function wireGeometry() {
    const { beam, done } = packer();
    const at = (i) => { const t = i * 0.9; return [QUAY + 0.3 + Math.cos(t) * 0.36, 1.5 + Math.sin(t) * 0.36, 46 - i * 0.075]; };
    for (let i = 0; i < 1250; i += 1) beam(at(i), at(i + 1), 0.014, i % 5 ? '#8f8a80' : '#c9c2b4');
    return done();
}
export const BUOYS = Array.from({ length: 34 }, (_, i) => ({ p: [-14 - i * 4.4, WATER, -26 - i * 2.2 - Math.sin(i * 0.5) * 2.4], s: [1, 1, 1], r: i, d: (i * 0.37) % 1 }));
export function buoyGeometry() {
    const { turn, box, done } = packer();
    turn(0, -0.3, 0, [[0.02, 0], [0.75, 0.15], [0.8, 0.6], [0.35, 1], [0.2, 2.2], [0.02, 2.3]], 12, (j) => [j === 2 ? '#e8e2d2' : '#c8431c']);
    box(0, 2, 0, 0.22, 0.26, 0.22, '#ff3a20', -3);
    return done();
}

/** Платан: ветвистый ствол и жёлтая листва. aGlow 60…61 — лист. */
export function planeTreeGeometry(seed, detail) {
    const rand = seededRandom(seed * 733);
    const { beam, vert, done } = packer();
    const tips = [];
    const grow = (p, d, long, r, depth) => {
        const q = p.map((v, i) => v + d[i] * long);
        beam(p, q, r, depth > 2 ? '#8b7f6a' : '#6d6050');
        if (depth < 3) tips.push(q);
        if (!depth) return;
        for (let i = 0; i < 3; i += 1) {
            const a = rand() * 1.4 + i * 2.1;
            const n = [d[0] * 0.75 + Math.cos(a) * 0.62, d[1] * 0.7 + 0.22 + rand() * 0.2, d[2] * 0.75 + Math.sin(a) * 0.62];
            const l = Math.hypot(...n);
            grow(q, n.map((v) => v / l), long * (0.66 + rand() * 0.12), r * 0.58, depth - 1);
        }
    };
    grow([0, 0, 0], [0.03, 1, 0.02], 2.9, 0.17, 4);
    const c = new THREE.Color();
    const tones = ['#c98a1c', '#d9a42a', '#b8651a', '#a8781e', '#8f8a2a', '#d06a22'].map((t) => new THREE.Color(t));
    const each = detail ? 34 : 15;
    tips.forEach((p) => {
        for (let i = 0; i < each; i += 1) {
            const v = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.8, rand() - 0.5).normalize().multiplyScalar(0.12 + rand() ** 0.7 * 0.85);
            const at = [p[0] + v.x, p[1] + v.y, p[2] + v.z];
            const s = (detail ? 0.1 : 0.15) * (0.7 + rand() * 0.6);
            const [a, t] = [rand() * 6.283, rand() * 1.5];
            const u = [Math.cos(a), Math.sin(t) * 0.5, Math.sin(a)];
            const w = [-Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)];
            c.copy(tones[Math.floor(rand() * 6)]).multiplyScalar(0.7 + rand() * 0.5);
            const n = new THREE.Vector3(...u).cross(new THREE.Vector3(...w)).normalize();
            const g = 60 + rand();
            [[-0.8, -0.5], [0.8, -0.5], [0.15, 1], [-0.8, -0.5], [0.15, 1], [-0.55, 0.45]].forEach(([x, y]) => vert(at.map((o, k) => o + (u[k] * x + w[k] * y) * s), n.toArray(), c, g));
        }
    });
    return done();
}

// ─── Корабли ────────────────────────────────────────────────────────────────

/** Нос к +x, ватерлиния y = 0. 0 контейнеровоз, 1 паром, 2 буксир, 3 парусник. */
export function shipGeometry(kind) {
    const { box, skin, beam, quad, turn, done } = packer();
    const rand = seededRandom(0x5417 + kind);
    const [long, wide, side, tone] = [[62, 9, 4.6, '#27465e'], [34, 9, 2.2, '#d9761f'], [13, 4.4, 1.6, '#8a2a22'], [13, 3.2, 1, '#ece6d8']][kind];
    const h = long / 2;
    const both = kind === 1;
    const rows = 12;
    const hull = Array.from({ length: rows + 1 }, (_, j) => {
        const t = j / rows;
        const x = mix(-h, h, t);
        const nose = ramp(0.68, 1, t);
        const k = (1 - nose ** 1.6 * 0.97) * (both ? 1 - ramp(0.32, 0, t) ** 1.6 * 0.97 : kind === 3 ? 0.55 + 0.45 * ramp(0, 0.35, t) : 1);
        const y = side * (1 + (kind === 1 ? 0 : nose * 0.35));
        return ring(x, Math.max(0.05, (wide / 2) * k), -1, y, 14, 0.4);
    });
    // Корма закрыта
    hull.unshift(hull[0].map(([x, y]) => [x, y, 0]));
    skin(hull, (j, i) => { const s = Math.sin(((i + 0.5) / 14) * Math.PI * 2); return [s > 0.8 ? '#5d5a52' : s < -0.55 ? '#6b2a22' : tone]; });
    if (kind === 0) {
        const tones = ['#b5402a', '#2f6a9a', '#c9992e', '#3f7a52', '#a8a49a', '#7a3f6a', '#cf6a2c'];
        for (let b = 0; b < 8; b += 1) for (let r = 0; r < 4; r += 1) {
            const tiers = 2 + Math.floor(rand() * 3);
            for (let t = 0; t < tiers; t += 1) box(-15 + b * 5.2, side + t * 1.9, -3.3 + r * 2.2, 4.9, 1.82, 2.1, tones[Math.floor(rand() * 7)]);
        }
        box(-23, side, 0, 5, 9.5, 8.2, '#e6e2d6');
        box(-22.6, side + 9.5, 0, 3.6, 1.6, 9.4, '#efece2');
        for (let k = 0; k < 4; k += 1) box(-20.45, side + 1.4 + k * 2, 0, 0.06, 0.7, 7, '#ffd9a0', k === 3 ? 0.7 : 0.35);
        box(-27, side, 0, 2.6, 7.5, 2.8, '#27465e');
        beam([-22.6, side + 11, 0], [-22.6, side + 15, 0], 0.12, '#d8d4c8');
    } else if (kind === 1) {
        [[0, 28, 8.4], [2.6, 25, 7.8], [5, 14, 6]].forEach(([y, l, w], k) => {
            box(0, side + y, 0, l, 2.5, w, k === 2 ? '#efe9da' : '#d9761f');
            box(0, side + y + 2.45, 0, l + 0.8, 0.14, w + 0.6, '#efe9da');
            [-1, 1].forEach((s) => { for (let x = -l / 2 + 0.8; x < l / 2 - 0.8; x += 1.5) quad(...(s > 0 ? [[x, side + y + 0.9, w / 2 + 0.02], [x + 1, side + y + 0.9, w / 2 + 0.02], [x + 1, side + y + 1.9, w / 2 + 0.02], [x, side + y + 1.9, w / 2 + 0.02]] : [[x + 1, side + y + 0.9, -w / 2 - 0.02], [x, side + y + 0.9, -w / 2 - 0.02], [x, side + y + 1.9, -w / 2 - 0.02], [x + 1, side + y + 1.9, -w / 2 - 0.02]]), '#ffe0aa', 0.85); });
        });
        [-4, 4].forEach((x) => turn(x, side + 7.4, 0, [[0.9, 0], [0.8, 2.6], [0.6, 2.6]], 12, () => ['#23282c']));
    } else if (kind === 2) {
        box(0.6, side, 0, 5, 2.2, 3, '#ddd3bd');
        box(1.6, side + 2.2, 0, 2.8, 1.8, 2.4, '#e8dfca');
        box(3.02, side + 2.9, 0, 0.05, 0.7, 2, '#ffe0aa', 0.6);
        turn(-2, side, 0, [[0.6, 0], [0.55, 3.4], [0.4, 3.4]], 12, () => ['#c98a1c']);
        for (let i = 0; i < 9; i += 1) turn(-5 + i * 1.25, 0.7, i % 2 ? 2.15 : -2.15, [[0.1, 0], [0.36, 0.1], [0.36, 0.5], [0.1, 0.6]], 8, () => ['#141516']);
    } else {
        box(0, side, 0, 4.4, 0.5, 1.5, '#8a5a34');
        beam([0.8, side, 0], [0.8, side + 14, 0], 0.09, '#7a5a3a');
        beam([0.8, side + 1.2, 0], [-5.6, side + 1.4, 0.5], 0.07, '#7a5a3a');
        // Грот и стаксель, надутые ветром: aGlow 45 — ткань просвечивает
        const sail = (a, b, c, belly) => {
            const at = (u, v) => { const p = a.map((q, k) => q + (b[k] - q) * u * (1 - v) + (c[k] - q) * v); p[2] += Math.sin(Math.PI * Math.min(1, u)) * (1 - v) * belly; return p; };
            for (let i = 0; i < 5; i += 1) for (let j = 0; j < 6; j += 1) quad(at(i / 5, j / 6), at((i + 1) / 5, j / 6), at((i + 1) / 5, (j + 1) / 6), at(i / 5, (j + 1) / 6), '#efe4cc', 41);
        };
        sail([0.7, side + 1.5, 0], [-5.4, side + 1.6, 0.5], [0.7, side + 13.6, 0], 0.8);
        sail([1.2, side + 1.2, 0.2], [6.3, side + 0.5, 0], [0.9, side + 12, 0], 0.7);
    }
    return done();
}
/** Рейсы: курс [начало, конец] по воде, скорость, форма, сдвиг. */
export const VOYAGES = [
    { kind: 0, a: [-40, -330], b: [-190, 60], v: 3.4, shift: 0.36 },
    { kind: 1, a: [-16, -74], b: [-184, -196], v: 5.2, shift: 0.42 },
    { kind: 1, a: [-172, -150], b: [-34, 30], v: 4.8, shift: 0.75 },
    { kind: 2, a: [-28, 60], b: [-52, -250], v: 4, shift: 0.24 },
    { kind: 3, a: [-60, -170], b: [-74, 60], v: 2.2, shift: 0.55 },
    { kind: 3, a: [-108, 40], b: [-120, -190], v: 1.8, shift: 0.62 },
];

// ─── Движение ───────────────────────────────────────────────────────────────

/** Светофор: машины, жёлтый, люди, жёлтый. */
export const CYCLE = { cars: 17, walk: 15, gap: 3 };
export const CYCLE_LONG = CYCLE.cars + CYCLE.walk + CYCLE.gap * 2;
/** who: 0 машины, 1 люди, −1 никому. */
export function signalAt(time) {
    const n = Math.floor(time / CYCLE_LONG);
    const t = time - n * CYCLE_LONG;
    if (t < CYCLE.walk) return { who: 1, t, n };
    if (t < CYCLE.walk + CYCLE.gap) return { who: -1, t: t - CYCLE.walk, n };
    if (t < CYCLE_LONG - CYCLE.gap) return { who: 0, t: t - CYCLE.walk - CYCLE.gap, n };
    return { who: -1, t: t - CYCLE_LONG + CYCLE.gap, n, yellow: true };
}

/** Кузова: 0 седан, 1 такси, 2 внедорожник, 3 автобус, 4 фургон. */
export function makeLanes(seed) {
    const rand = seededRandom(seed);
    const lane = (at, turn, stop, end, usual, speed) => {
        const cars = Array.from({ length: usual + 3 }, () => {
            const u = rand();
            const kind = u < 0.26 ? 0 : u < 0.66 ? 1 : u < 0.86 ? 2 : u < 0.95 ? 3 : 4;
            return { kind, long: [4.5, 4.9, 4.5, 10.4, 6.6][kind], s: 0, v: 0, seed: rand(), brake: false, tint: rand() };
        });
        const out = { at, turn, stop, end, usual, full: usual + 3, speed, block: 0, phase: 0, cars: [], idle: [], wait: 0 };
        let s = stop - 1;
        cars.forEach((car, i) => {
            s -= car.long / 2;
            if (i < usual && s > 0) { car.s = s; out.cars.push(car); } else out.idle.push(car);
            s -= car.long / 2 + 5 + rand() * 13;
        });
        return out;
    };
    return [
        lane((s) => [3, -178 + s], -Math.PI / 2, 178 + CROSSWALK.z0 - 11.5, 246, 9, 9),
        lane((s) => [6.9, 66 - s], Math.PI / 2, 66 - CROSSWALK.z1 - 1, 246, 8, 9),
    ];
}

/** Припаркованные вдоль правого бордюра: [z, кузов, краска 0…1]. */
export const PARKED = [[29, 2, 0.1], [23, 0, 0.5], [4, 2, 0.35], [-22.5, 0, 0.8], [-28.5, 2, 0.62], [-35, 0, 0.2], [-46, 4, 0.9], [-52, 0, 0.44], [-64, 0, 0.7]];

/** Жёлтое такси, внедорожник и фургон: нос к +x, краска — белые вершины. */
export function cabGeometry(kind) {
    const { box, skin, turn, quad, done } = packer();
    const [long, a, roof, hood] = kind === 1 ? [4.9, 0.94, 1.48, 0.92] : kind === 2 ? [4.5, 0.94, 1.82, 1.06] : [6.6, 1.08, 2.9, 1.2];
    const h = long / 2;
    const paint = new THREE.Color(1, 1, 1);
    const glass = '#141b20';
    const N = 16;
    const body = [[-h, 0.72], [-h + 0.14, 0.93], [-h + 0.8, 1], [0, 1], [h - 0.9, 0.98], [h - 0.2, 0.91], [h, 0.68]].map(([x, k]) => ring(x, a * mix(0.88, 1, k), 0.28, 0.28 + (hood - 0.22) * k + 0.06, N, 0.36));
    skin(body, () => [paint]);
    [body[0], body[6]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], 0.55, 0], ...(j ? [q, p, p] : [p, q, q]), paint); }));
    const cab = kind === 1 ? [[-1.72, 0.02], [-1.15, 0.95], [-0.2, 1], [0.42, 0.97], [1.28, 0.02]] : kind === 2 ? [[-2.1, 0.02], [-1.9, 0.95], [-0.2, 1], [0.55, 0.97], [1.25, 0.02]] : [[1.0, 0.02], [1.05, 0.72], [1.8, 0.74], [2.2, 0.7], [2.75, 0.02]];
    skin(cab.map(([x, k]) => ring(x, a * mix(0.94, 0.84, k), hood - 0.12, mix(hood + 0.04, roof, k), N, 0.34)), (j, i) => [Math.sin(((i + 0.5) / N) * Math.PI * 2) > 0.93 && j > 0 && j < cab.length - 2 ? paint : glass]);
    if (kind === 4) { box(-1.15, 0.75, 0, 4.2, 2.25, 2.2, '#8f8878'); quad([-3.2, 1.3, 1.115], [0.8, 1.3, 1.115], [0.8, 2.5, 1.115], [-3.2, 2.5, 1.115], '#a8422c'); quad([0.8, 1.3, -1.115], [-3.2, 1.3, -1.115], [-3.2, 2.5, -1.115], [0.8, 2.5, -1.115], '#a8422c'); }
    if (kind !== 4) [-0.42, 0.5].slice(0, 1).forEach((x) => [-1, 1].forEach((s) => box(x, hood - 0.02, s * a * 0.9, 0.1, roof - hood - 0.08, 0.06, '#0d1012')));
    if (kind === 1) {
        // Шашечки по борту и плафон
        [-1, 1].forEach((s) => { for (let i = 0; i < 12; i += 1) box(-1.2 + i * 0.2, 0.74 + (i % 2) * 0.07, s * a * 1.0, 0.1, 0.07, 0.02, '#17181a'); });
        box(-0.2, roof - 0.02, 0, 0.24, 0.17, 0.62, '#fff1cc', 0.9);
        box(-0.2, roof + 0.15, 0, 0.26, 0.03, 0.66, '#d9a11c');
    }
    const [axle, wheel] = [h - 0.88, kind === 4 ? 0.42 : 0.35];
    [-axle, axle].forEach((x) => [-1, 1].forEach((s) => {
        const pts = [[0.001, 0.13], [wheel * 0.55, 0.13], [wheel * 0.62, 0.1], [wheel, 0.09], [wheel, -0.1]].map(([r, d]) => Array.from({ length: 14 }, (_, i) => { const t = (i / 14) * Math.PI * 2 * s; return [x + Math.cos(t) * r, wheel + Math.sin(t) * r, s * (a - 0.1 + d)]; }));
        skin(pts, (j) => [j < 2 ? '#a5a9ab' : '#121315']);
    }));
    [-1, 1].forEach((s) => {
        const [zf, zr] = [s * a * 0.68, s * a * 0.72];
        box(h - 0.12, 0.6, zf, 0.16, 0.2, 0.42, '#30353a');
        quad([h - 0.03, 0.62, zf + 0.18], [h - 0.03, 0.62, zf - 0.18], [h - 0.03, 0.78, zf - 0.18], [h - 0.03, 0.78, zf + 0.18], '#fff3dc', 2);
        box(-h + 0.12, 0.66, zr, 0.16, 0.22, 0.34, '#2a1512');
        quad([-h + 0.03, 0.68, zr - 0.15], [-h + 0.03, 0.68, zr + 0.15], [-h + 0.03, 0.86, zr + 0.15], [-h + 0.03, 0.86, zr - 0.15], '#ff1a0c', 24);
    });
    [-h - 0.02, h + 0.0].forEach((x) => box(x, 0.36, 0, 0.1, 0.18, a * 1.8, '#9a9da0'));
    box(-h - 0.05, 0.62, 0, 0.03, 0.15, 0.32, '#e3c25a');
    turn(0, 0.14, 0, [[0.001, 0], [a * 0.9, 0], [a * 0.9, 0.16]], 8, () => ['#0b0c0d']);
    return done();
}

// ─── Вывески и экраны ───────────────────────────────────────────────────────

/** Экраны свободной прессы: центр, ширина, высота, поворот, что показывает. */
export const SCREENS = [
    { at: [24, 12.4, GAP.z0 + 0.35], w: 12, h: 7.4, turn: 0, kind: 0 },
    { at: [WALL - 0.3, 11.6, -24], w: 9.4, h: 6, turn: -Math.PI / 2, kind: 1 },
    { at: [18.6, 24.6, 9], w: 10, h: 5.4, turn: -0.62, kind: 2 },
    { at: [18.6, 29, -40], w: 13, h: 6.6, turn: -0.5, kind: 3 },
];
/** Экраны на крышах поднимаем над своим домом. */
export function planScreens(plan) {
    return SCREENS.map((s) => {
        if (s.kind < 2) return s;
        const house = plan.find((b) => b.near && s.at[0] > b.x - b.w / 2 && s.at[0] < b.x + b.w / 2 && Math.abs(s.at[2] - b.z) <= b.d / 2);
        return { ...s, roof: house.h, at: [s.at[0], house.h + 2 + s.h / 2, s.at[2]] };
    });
}
/** Короба экранов и фермы под ними. */
export function framesGeometry(screens) {
    const { quad, beam, done } = packer();
    screens.forEach(({ at, w, h, turn, roof }) => {
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const P = (u, v, d) => [at[0] + u * c + d * s, at[1] + v, at[2] - u * s + d * c];
        const [a, b, e] = [w / 2 + 0.25, h / 2 + 0.25, 0.5];
        const tone = '#25282a';
        quad(P(-a, -b, -0.03), P(a, -b, -0.03), P(a, b, -0.03), P(-a, b, -0.03), tone);
        quad(P(a, -b, -e), P(-a, -b, -e), P(-a, b, -e), P(a, b, -e), tone);
        quad(P(a, -b, -0.03), P(a, -b, -e), P(a, b, -e), P(a, b, -0.03), tone);
        quad(P(-a, -b, -e), P(-a, -b, -0.03), P(-a, b, -0.03), P(-a, b, -e), tone);
        quad(P(-a, b, -0.03), P(a, b, -0.03), P(a, b, -e), P(-a, b, -e), tone);
        quad(P(-a, -b, -e), P(a, -b, -e), P(a, -b, -0.03), P(-a, -b, -0.03), tone);
        if (roof === undefined) return;
        for (let u = -a + 0.4; u < a; u += (2 * a - 0.8) / 4) {
            beam(P(u, -b, -0.3), P(u, roof - at[1] - 7, -0.3), 0.07, tone);
            beam(P(u, 0, -e), P(u, roof - at[1] - 7, -3), 0.06, tone);
        }
    });
    return done();
}

/** Бегущая строка опоясывает угловой дом: вдоль улицы от z, за углом до x. */
export const TICKER_BAND = { y: 7, h: 0.95, x: 30, z: -31 };
/** Лента строки: uv.x — метры от дальнего края. */
export function tickerGeometry() {
    const { y, h, x, z } = TICKER_BAND;
    const [wx, wz] = [WALL - 0.32, GAP.z0 + 0.32];
    const long = wz - z;
    const at = [[wx, z, 0], [wx, wz, long], [x, wz, long + x - wx]];
    const [position, uv] = [[], []];
    at.slice(1).forEach((q, i) => {
        const p = at[i];
        [[p, 0], [q, 0], [q, 1], [p, 0], [q, 1], [p, 1]].forEach(([k, v]) => { position.push(k[0], y + v * h, k[1]); uv.push(k[2], v); });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return geo;
}

/** Вывески лавок: { x, y, z, w, h, side, i, c, lit }. */
export function planShops(plan) {
    const rand = seededRandom(0x5140);
    const tones = ['#7d1f1c', '#1f4d3a', '#1d3554', '#2a2521', '#8a5a1c', '#4a2a4a'];
    let i = 0;
    return plan.filter((b) => b.near && b.z > -76 && Math.abs(b.x - b.w / 2 - WALL) < 0.01).flatMap((b) => {
        const word = i % SHOPS.length;
        i += 1;
        const w = Math.min(6.2, b.d - 1.8);
        const out = [{ x: WALL - 0.14, y: 3.34, z: b.z, w, h: w * 0.115, side: 'x', i: word, c: tones[Math.floor(rand() * 6)], lit: 0 }];
        // Неоновый флажок поперёк тротуара
        if (rand() > 0.35) out.push({ x: WALL - 1.05, y: 4.5 + rand() * 0.8, z: b.z + b.d * 0.3, w: 1.9, h: 0.52, side: 'z', i: word, c: ['#ff4a3a', '#ffb02e', '#3fd0ff', '#ff6fae', '#7dff9a'][Math.floor(rand() * 5)], lit: 1 });
        return out;
    });
}

/** Доски и неон лавок одной формой: лицо с двух сторон, торцы тёмные. */
export function shopSignsGeometry(shops) {
    const [position, normal, color, uv, sign] = [[], [], [], [], []];
    const c = new THREE.Color();
    shops.forEach((s) => {
        c.set(s.c);
        const cell = pressCell(s.i);
        const flat = (u, v, w) => (s.side === 'z' ? [s.x + u, s.y + v, s.z + w] : [s.x - w, s.y + v, s.z + u]);
        const nor = (u, v, w) => (s.side === 'z' ? [u, v, w] : [-w, v, u]);
        const [a, h, e] = [s.w / 2, s.h, 0.07];
        const face = (pts, n, text) => [0, 1, 2, 0, 2, 3].forEach((k) => {
            position.push(...flat(...pts[k]));
            normal.push(...nor(...n));
            color.push(c.r, c.g, c.b);
            const [tu, tv] = [[0, 0], [1, 0], [1, 1], [0, 1]][k];
            uv.push(mix(cell[0], cell[2], tu), mix(cell[1], cell[3], tv));
            sign.push(text ? s.lit : 2, 0);
        });
        face([[-a, 0, e], [a, 0, e], [a, h, e], [-a, h, e]], [0, 0, 1], true);
        face([[a, 0, -e], [-a, 0, -e], [-a, h, -e], [a, h, -e]], [0, 0, -1], true);
        face([[-a, h, e], [a, h, e], [a, h, -e], [-a, h, -e]], [0, 1, 0], false);
        face([[a, 0, e], [a, 0, -e], [a, h, -e], [a, h, e]], [1, 0, 0], false);
        face([[-a, 0, -e], [-a, 0, e], [-a, h, e], [-a, h, -e]], [-1, 0, 0], false);
    });
    const geo = new THREE.BufferGeometry();
    [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['uv', uv, 2], ['aSign', sign, 2]].forEach(([name, data, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data, n)));
    return geo;
}

/** Для тестов: стоит ли точка внутри ближнего дома. */
export const insideTown = (plan, x, z) => plan.some((b) => {
    const [dx, dz] = [x - b.x, z - b.z];
    const [co, si] = [Math.cos(b.turn), Math.sin(b.turn)];
    return Math.abs(dx * co - dz * si) < b.w / 2 && Math.abs(dx * si + dz * co) < b.d / 2;
});
