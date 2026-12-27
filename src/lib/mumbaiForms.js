import * as THREE from 'three';
import { mix, packer, ramp, ring, toWorld, turnLimb } from './cityForms';
import { seededRandom } from './geo';
import { block, circle, glowMap, skylineOf, soft, spin, wallsGeometry } from './massing';
import { fbm } from './noise';
import { cellOf } from './posters';

/**
 * Мумбаи с пешеходного моста: мокрая площадь между кинотеатром и
 * поликлиникой, железная дорога, склон из жестяных крыш, башни в тучах и бухта
 * с вантовым мостом. Единица — метр, площадь на нуле.
 *
 * shift у домов — на сколько метров их сдвинет «Солидарность»: лачуги и
 * верхушки башен уходят вниз, спрятанные под землёй дома поднимаются.
 */
export const EYE = [0, 19, 42];
/** Просвет под тучами слева впереди: крыши и лужи ловят его как зеркало. */
export const SUN = [-0.72, 0.24, -0.62];
export const SEA = -2;
/** С этой высоты башни растворяются в облаке. */
export const CLOUD = 64;
export const RAIL = { y: 0.75, tracks: [-9.4, -13.9, -18.8, -23.3], z0: -6.6, z1: -26 };
export const WALL = { z: -5.4, h: 2.1 };
export const ROADS = [{ z: 11.6, dir: 1 }, { z: 15.4, dir: -1 }];
/** Фасады стоят к площади под углом: x, z — середина, turn — поворот. */
export const CINEMA = { x: 22.6, z: 1.4, turn: -0.56, half: 11, h: 15 };
export const CLINIC = { x: -24, z: 2.2, turn: 0.46, half: 9.5, h: 10.6 };
/** Съёмочная площадка. */
export const SET = { x: 6.2, z: 2.6 };
export const PIPE = { a: [-7, -28], b: [40, -186], r: 0.95 };

export { toWorld };

/** Метры до берега: больше нуля — вода. Бухта — слева за трущобами. */
export const seaAt = (x, z) => Math.min(-186 + 9 * Math.sin(x * 0.03 + 1) - z, -34 + (-186 - z) * 0.2 + 7 * Math.sin(z * 0.035) - x);
/** Склон: справа крыши поднимаются, слева остаётся вид на воду. */
export function groundAt(x, z) {
    const sea = seaAt(x, z);
    const land = 19 * ramp(-34, -165, z) * ramp(-46, 24, x) * (1 - 0.7 * ramp(-185, -300, z)) + 1.2 * ramp(-30, -90, z);
    return sea > -14 ? mix(land, -5, ramp(-14, 3, sea)) : land;
}
const alongPipe = (x, z) => {
    const [[ax, az], [bx, bz]] = [PIPE.a, PIPE.b];
    const [dx, dz] = [bx - ax, bz - az];
    const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
    return [t, Math.hypot(x - ax - dx * t, z - az - dz * t)];
};

/** Не задевает ли дом водовод: проверяем углы и середины стен. */
const offPipe = (x, z, pts) => pts.every(([u, v], i) => { const [p, q] = pts[(i + 1) % pts.length]; return [[u, v], [(u + p) / 2, (v + q) / 2]].every(([a, b]) => alongPipe(x + a, z + b)[1] > 2.7); });

// ─── План города ────────────────────────────────────────────────────────────

/** Виды стен. Номер зерна у лачуг меньше 1000 — по нему шейдер узнаёт жестяную крышу. */
export const [HUT, STAINED, GLASS, LUXE, FRESH, PAINTED, SKELETON] = [0, 1, 2, 3, 4, 5, 6];

const TIN = ['#3f7fb5', '#5b8fa8', '#8d9496', '#a7643d', '#c4b69a', '#58a08c', '#c98b9a', '#d0a548', '#7f8f6a', '#b4523f', '#6d7f94', '#d9d2c0'];
const GAY = ['#3f8fc0', '#e39a4a', '#d8607a', '#54a884', '#e6c25a', '#8f7fc0', '#d9d0bc', '#c96a4a'];
const OLD = ['#8d8677', '#9c8f7c', '#a59a88', '#7f7a70', '#8a7d6c', '#958f86'];

/** Место башен: x, z, полуразмеры, высота, вид. Первая — дом-башня миллиардера из сдвинутых этажей. */
export const TOWERS = [
    [62, -300, 12, 10, 178, LUXE], [20, -338, 11, 11, 216, GLASS], [96, -330, 13, 11, 196, GLASS], [138, -290, 11, 12, 158, LUXE],
    [-4, -300, 9, 9, 142, LUXE], [176, -340, 14, 12, 230, GLASS], [44, -400, 13, 13, 250, LUXE], [118, -410, 14, 12, 240, GLASS],
    [214, -300, 12, 12, 170, LUXE], [252, -370, 14, 14, 210, GLASS], [-26, -372, 10, 10, 176, GLASS], [84, -252, 9, 9, 118, STAINED],
    [160, -236, 10, 9, 104, SKELETON], [200, -240, 11, 9, 92, STAINED], [30, -258, 8, 10, 86, SKELETON], [292, -320, 14, 12, 186, LUXE],
];

export function planCity() {
    const rand = seededRandom(0x3b0a);
    const out = [];
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const put = (b) => { out.push({ seed: 1000 + Math.floor(rand() * 900), shift: 0, smooth: false, ...b }); };
    const box = (x, z, y0, y1, pts, more) => put({ x, z, rings: [y0, y1].map((y) => ({ y, pts })), ...more });

    // Кварталы по бокам площади: задняя стена — вдоль путей
    const side = (list, more) => { const [x, z] = [list.reduce((s, p) => s + p[0], 0) / list.length, list.reduce((s, p) => s + p[1], 0) / list.length]; box(x, z, 0, more.h, list.map(([a, b]) => [a - x, b - z]), { ...more, near: true }); };
    const [r, l] = [toWorld(CINEMA, [-CINEMA.half, 0, 0]), toWorld(CINEMA, [CINEMA.half, 0, 0])];
    side([[58, -5.9], [58, l[2]], [l[0], l[2]], [r[0], r[2]], [r[0], -5.9]], { h: CINEMA.h, style: PAINTED, tone: '#d8a07c', cinema: true });
    const [p, q] = [toWorld(CLINIC, [CLINIC.half, 0, 0]), toWorld(CLINIC, [-CLINIC.half, 0, 0])];
    side([[p[0], -5.9], [p[0], p[2]], [q[0], q[2]], [-58, q[2]], [-58, -5.9]], { h: CLINIC.h, style: PAINTED, tone: '#b9c9b4', clinic: true });

    // Лачуги: тесно, крыша к крыше, иногда второй и третий ярус
    const step = 5.3;
    for (let gz = -30; gz > -184; gz -= step) for (let gx = -190; gx <= 230; gx += step) {
        const [x, z] = [gx + (rand() - 0.5) * 1.5 + (Math.round(gz / step) % 2) * 2.4, gz + (rand() - 0.5) * 1.3];
        if (Math.abs(x - 10) > 62 - (z + 30) * 0.95) continue;
        const [t, off] = alongPipe(x, z);
        if (seaAt(x, z) > -9 || (t > -0.05 && t < 1.05 && off < 4.4) || rand() < 0.045) continue;
        // Храм и мечеть держат место
        if (HOLY.some((h) => Math.hypot(h.x - x, h.z - z) < h.r)) continue;
        const y = groundAt(x, z);
        const turn = fbm(x * 0.02, z * 0.02, 2, 5) * 0.5 + (rand() - 0.5) * 0.12;
        const [a, b] = [2 + rand() * 0.75, 2 + rand() * 0.7];
        if (!offPipe(x, z, spin(block(a + 0.4, b + 0.4), turn))) continue;
        const floors = rand() < 0.42 ? 2 : rand() < 0.16 ? 3 : 1;
        const h = floors * 2.5 + rand() * 0.5;
        const seed = Math.floor(rand() * 990) + 1;
        const down = -(h + 1.6);
        const slant = (rand() - 0.5) * 0.24;
        box(x, z, y - 0.8, y + h, spin(block(a, b), turn), { style: HUT, tone: pick(TIN), seed, shift: down, hut: true, a, b, h, y, turn, floors, slant });
        // Крыша — лист внахлёст, шире стен
        box(x, z, y + h, y + h + 0.13, spin(block(a + 0.32 + rand() * 0.2, b + 0.32 + rand() * 0.2), turn), { style: HUT, tone: pick(TIN), seed: seed + 0.5 + Math.max(-1, Math.min(1, turn)) * 0.4, shift: down, slant, sheet: true });
    }
    // Кварталы «Солидарности»: ждут под землёй, стоят просторнее
    for (let gz = -33; gz > -182; gz -= 12.8) for (let gx = -190; gx <= 230; gx += 13.6) {
        const [x, z] = [gx + (rand() - 0.5) * 2.5, gz + (rand() - 0.5) * 2];
        const [t, off] = alongPipe(x, z);
        if (Math.abs(x - 10) > 58 - (z + 30) * 0.95 || seaAt(x, z) > -16 || (t > -0.05 && t < 1.05 && off < 6) || HOLY.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 6)) continue;
        const y = groundAt(x, z);
        const h = 9.6 + Math.floor(rand() * 3) * 3.2;
        const turn = fbm(x * 0.02, z * 0.02, 2, 5) * 0.4;
        if (!offPipe(x, z, spin(block(5.2, 4.4), turn))) continue;
        const seed = 1000 + Math.floor(rand() * 900);
        const rise = { seed, shift: h + 2.4, hidden: true };
        box(x, z, y - h - 2.4, y - 2.4, spin(block(5.2, 4.4), turn), { ...rise, style: FRESH, tone: pick(GAY), y, h, turn, home: true });
        // Баки с водой на крыше: вода теперь есть у каждого
        [[-2.6, -1.6], [2.4, 1.2]].forEach(([u, v]) => { const [[dx, dz]] = spin([[u, v]], turn); box(x + dx, z + dz, y - 2.4, y - 0.9, circle(9, 0.95), { ...rise, style: PAINTED, tone: '#20252a', smooth: true }); });
    }
    // Старые дома в подтёках по краям
    [[-78, -38], [-96, -52], [-84, -72], [-112, -84], [-104, -110], [-132, -118], [-70, -52], [92, -40], [112, -50], [128, -74], [104, -66], [146, -96], [160, -66], [176, -120], [80, -39], [-128, -60], [-156, -92], [196, -150], [214, -110]].forEach(([x, z]) => {
        const h = 14 + rand() * 17;
        box(x, z, groundAt(x, z) - 1, groundAt(x, z) + h, spin(block(7 + rand() * 2.5, 6 + rand() * 2), (rand() - 0.5) * 0.4), { style: STAINED, tone: pick(OLD), old: true });
    });
    HOLY.forEach((h) => (h.kind ? mosque(put, h) : temple(put, h)));

    // Башни. shift уводит их к высоте обычного дома
    TOWERS.forEach(([x, z, a, b, h, style], i) => {
        const y = groundAt(x, z) - 1;
        const low = 42 + (i % 4) * 7;
        const more = { style, seed: 1100 + i * 7, tone: style === GLASS ? ['#7f97a6', '#8fa39f', '#6f8496'][i % 3] : style === LUXE ? ['#cfc8bb', '#c2b9ad', '#d6d2c8'][i % 3] : '#8f897d', shift: -(h - low), tower: true };
        if (i === 0) {
            // Дом-башня: пачки этажей со сдвигом и сады между ними
            let at = y;
            for (let k = 0; at < y + h - 6; k += 1) {
                const tall = 7 + rand() * 9;
                const [dx, dz] = [(rand() - 0.5) * 5, (rand() - 0.5) * 4];
                const w = 0.86 + rand() * 0.3;
                box(x + dx, z + dz, at, at + tall, block(a * w, b * w), { ...more, seed: more.seed + k });
                box(x, z, at + tall, at + tall + 3.4, block(a * 0.5, b * 0.5), { ...more, style: SKELETON, seed: more.seed + k });
                at += tall + 3.4;
            }
            return;
        }
        const pts = i % 3 === 1 ? soft(a, b, 3.4) : i % 5 === 2 ? circle(8, a * 1.06, b * 1.06, Math.PI / 8) : block(a, b);
        const rings = [{ y, pts }, { y: y + h * 0.72, pts }, { y: y + h * 0.72, pts: pts.map(([u, v]) => [u * 0.84, v * 0.84]), cut: true }, { y: y + h, pts: pts.map(([u, v]) => [u * 0.84, v * 0.84]) }];
        put({ x, z, rings, ...more });
    });
    return out;
}

/** Храм с шикхарой и мечеть с зелёным куполом посреди крыш. */
export const HOLY = [{ x: -22, z: -70, r: 9 }, { x: 44, z: -88, r: 9, kind: 1 }];
function temple(put, { x, z }) {
    const y = groundAt(x, z);
    const rings = (list, n, turn = 0) => list.map(([r, h]) => ({ y: y + h, pts: circle(n, r, r, turn) }));
    put({ x, z, rings: rings([[6.2, -1], [6.2, 1.4]], 4, Math.PI / 4), style: PAINTED, tone: '#e8b98a' });
    put({ x, z, rings: rings([[4.6, 1.4], [4.6, 5.4]], 4, Math.PI / 4), style: PAINTED, tone: '#e58f5a' });
    const tower = Array.from({ length: 10 }, (_, i) => { const t = i / 9; return [4.5 * (1 - t ** 1.9 * 0.86), 5.4 + t * 11]; });
    put({ x, z, rings: rings(tower, 12), style: PAINTED, tone: '#ef8a3c', smooth: true, round: true });
    put({ x, z, rings: rings([[1.3, 16.4], [1.5, 17], [0.5, 17.6], [0.6, 18.1], [0.06, 19.4]], 10), style: PAINTED, tone: '#f2c24a', smooth: true, round: true });
}
function mosque(put, { x, z }) {
    const y = groundAt(x, z);
    const rings = (list, n, turn = 0) => list.map(([r, h]) => ({ y: y + h, pts: circle(n, r, r, turn) }));
    put({ x, z, rings: [-1, 7].map((h) => ({ y: y + h, pts: block(6.4, 5) })), style: PAINTED, tone: '#e4e6da' });
    const cup = Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [3.4 * Math.cos(t * 1.55) ** 0.8 + 0.03, 8 + 4.6 * t]; });
    put({ x, z, rings: rings([[3.3, 7], [3.3, 8]], 20), style: PAINTED, tone: '#e4e6da', smooth: true });
    put({ x, z, rings: rings(cup, 20), style: PAINTED, tone: '#2f8f62', smooth: true, round: true });
    [-1, 1].forEach((s) => { put({ x: x + s * 7.2, z: z + 4, rings: rings([[0.95, -1], [0.85, 15]], 10), style: PAINTED, tone: '#e4e6da', smooth: true }); put({ x: x + s * 7.2, z: z + 4, rings: rings([[1.4, 15], [1.4, 15.7], [0.8, 15.8], [0.75, 17.6], [1, 18.2], [0.05, 20.4]], 10), style: PAINTED, tone: '#2f8f62', smooth: true, round: true }); });
}

export const cityGeometry = wallsGeometry;
/** Контур башен для отражений в лёгком режиме и на стёклах. */
export const outlineTexture = (plan) => skylineOf(plan.filter((b) => !b.sheet && !b.near && !(b.hut && b.z > -120)), { x: 0, y: 1, z: 6 });

/** Земля сеткой: площадь ровная, дальше склон и берег. */
export function landGeometry(detail) {
    const [nx, nz] = detail ? [96, 84] : [70, 64];
    const [position, normal, index] = [[], [], []];
    const P = (i, j) => { const u = (i / nx) * 2 - 1; const x = Math.sign(u) * (Math.abs(u) * 210 + Math.abs(u) ** 3 * 420); const z = -6 - (j / nz) ** 1.35 * 560; return [x, groundAt(x, z), z]; };
    for (let j = 0; j <= nz; j += 1) for (let i = 0; i <= nx; i += 1) {
        const [x, y, z] = P(i, j);
        position.push(x, y, z);
        const n = new THREE.Vector3(groundAt(x - 1, z) - groundAt(x + 1, z), 2, groundAt(x, z - 1) - groundAt(x, z + 1)).normalize();
        normal.push(n.x, n.y, n.z);
        if (i && j) { const [a, b, c, d] = [(j - 1) * (nx + 1) + i - 1, (j - 1) * (nx + 1) + i, j * (nx + 1) + i, j * (nx + 1) + i - 1]; index.push(a, b, c, a, c, d); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setIndex(index);
    return geo;
}

// ─── Крыши и переулки ───────────────────────────────────────────────────────

/** Жизнь на жести: синие тенты под камнями и шинами, тарелки, бочки, бельё, лестницы. */
export function roofsGeometry(plan, low) {
    const { box, quad, turn, skin, beam, done } = packer();
    const rand = seededRandom(0x7a99);
    const cloth = ['#d8463a', '#f0b41e', '#2f8fc0', '#e8e2d2', '#c84f8a', '#3f9a6a', '#7a4fa0'];
    plan.filter((b) => b.hut).forEach((b, n) => {
        if (b.z < (low ? -78 : -108)) return;
        const top = b.y + b.h + 0.15;
        const at = (u, v) => { const [[p, q]] = spin([[u * b.a, v * b.b]], b.turn); return [b.x + p, top + p * b.slant, b.z + q]; };
        const kind = rand();
        if (kind < 0.36) {
            // Тент: обвисает между краями, прижат шинами и камнями
            const tone = rand() < 0.72 ? '#28639f' : rand() < 0.5 ? '#c4c1b2' : '#b8602c';
            const [u0, v0] = [-1.15 + rand() * 0.3, -1.15 + rand() * 0.3];
            const [u1, v1] = [u0 + 1.3 + rand() * 0.8, v0 + 1.3 + rand() * 0.8];
            const S = (i, j) => { const p = at(mix(u0, u1, i / 3), mix(v0, v1, j / 3)); const rim = i % 3 === 0 || j % 3 === 0; return [p[0], p[1] + (rim ? 0.03 : 0.1 + ((i * 7 + j * 3 + n) % 5) * 0.035), p[2]]; };
            for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) quad(S(i, j + 1), S(i + 1, j + 1), S(i + 1, j), S(i, j), tone, 41);
            for (let k = 0; k < 3; k += 1) { const p = at(mix(u0, u1, 0.15 + rand() * 0.7), mix(v0, v1, 0.1 + rand() * 0.8)); if (rand() < 0.5) turn(p[0], p[1] + 0.08, p[2], [[0.14, 0], [0.32, 0.02], [0.34, 0.12], [0.14, 0.14], [0.14, 0.01]], 8, () => ['#141414']); else box(p[0], p[1] + 0.05, p[2], 0.26, 0.16, 0.2, '#8a7f70'); }
        }
        if (rand() < 0.2) {
            const p = at((rand() - 0.5) * 1.5, (rand() - 0.5) * 1.5);
            const [nx, ny, nz] = [-0.5, 0.55, 0.67];
            const face = new THREE.Vector3(nx, ny, nz).normalize();
            const u = new THREE.Vector3(0, 1, 0).cross(face).normalize();
            const v = face.clone().cross(u);
            const hoop = (k, d) => Array.from({ length: 9 }, (_, q) => { const t = (q / 9) * 6.2832; return [0, 1, 2].map((c) => [p[0], p[1] + 0.7, p[2]][c] + (u.getComponent(c) * Math.cos(t) + v.getComponent(c) * Math.sin(t)) * 0.42 * k + face.getComponent(c) * d); });
            skin([hoop(1, 0.1), hoop(0.55, 0.03), hoop(0.02, 0)], () => ['#b9bdbd']);
            skin([hoop(0.02, -0.03), hoop(1, 0.1)], () => ['#8f9494']);
            beam(p, [p[0], p[1] + 0.7, p[2]], 0.03, '#666');
        }
        if (rand() < 0.22) { const p = at((rand() - 0.5) * 1.3, (rand() - 0.5) * 1.3); turn(p[0], p[1], p[2], [[0.36, 0], [0.4, 0.3], [0.38, 0.62], [0.4, 0.95], [0.32, 1.02], [0.01, 1.03]], 9, () => [rand() < 0.75 ? '#1d5fae' : '#20252a']); }
        if (rand() < 0.13 && b.z > -90) {
            const [p, q] = [at(-0.95, 0.9), at(0.95, 0.9)];
            [p, q].forEach((s) => beam(s, [s[0], s[1] + 1.8, s[2]], 0.03, '#6b5a48'));
            for (let i = 0; i < 5; i += 1) { const [t, w, d] = [0.06 + i * 0.18, 0.14, 0.6 + rand() * 0.6]; const L = (s, h) => [mix(p[0], q[0], s), mix(p[1], q[1], s) + 1.75 - h, mix(p[2], q[2], s)]; quad(L(t, d), L(t + w, d), L(t + w, 0), L(t, 0), cloth[(n + i * 3) % 7], 45); }
        }
        if (b.floors > 1 && rand() < 0.3) { const p = at(1.06, 0.2); const g = [p[0] + 0.7, b.y, p[2] + 0.2]; [-0.18, 0.18].forEach((s) => beam([g[0], g[1], g[2] + s], [p[0], p[1] - 0.2, p[2] + s], 0.03, '#8a6a44')); for (let k = 1; k < 9; k += 1) { const t = k / 9; beam([mix(g[0], p[0], t), mix(g[1], p[1] - 0.2, t), g[2] - 0.18], [mix(g[0], p[0], t), mix(g[1], p[1] - 0.2, t), g[2] + 0.18], 0.02, '#8a6a44'); } }
        // Навес над дверью и лампочка в переулке
        if (b.z > -96 && rand() < 0.4) { const [p, q] = [at(-0.7, 1), at(0.7, 1)]; const y = b.y + 2.2; const [ox, oz] = [-Math.sin(b.turn) * 1.1, Math.cos(b.turn) * 1.1]; quad([p[0] + ox, y - 0.35, p[2] + oz], [q[0] + ox, y - 0.35, q[2] + oz], [q[0], y, q[2]], [p[0], y, p[2]], cloth[n % 7], 41); if (rand() < 0.45) box(mix(p[0], q[0], 0.5) + ox * 0.6, y - 0.42, mix(p[2], q[2], 0.5) + oz * 0.6, 0.16, 0.2, 0.16, '#ffc37a', 3); }
    });
    return done();
}

/** Два водовода через трущобы: по ним ходят, как по улице. */
export function pipesGeometry() {
    const { skin, box, done } = packer();
    const { a, b, r } = PIPE;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    [-1.25, 1.25].forEach((off, k) => {
        const rings = [];
        for (let s = 0; s <= long; s += 4) {
            const [x, z] = [a[0] + ux * s - uz * off, a[1] + uz * s + ux * off];
            const y = groundAt(x, z) + 1.5;
            rings.push(Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * 6.2832; return [x - uz * Math.cos(t) * r, y + Math.sin(t) * r, z + ux * Math.cos(t) * r]; }));
            if (s % 12 === 0) box(x, y - 2.4, z, 0.7, 1.7, 0.7, '#8a857a');
        }
        skin(rings.map((r) => r.reverse()), (j, i) => [(j % 6 === 5) ? '#5a3a28' : i % 5 ? ['#6d4a36', '#55606a'][k] : '#7d5a42']);
    });
    return done();
}
/** Точка на верху трубы: t — доля пути. */
export function pipeAt(t, off) {
    const { a, b, r } = PIPE;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const [x, z] = [a[0] + ux * long * t - uz * off, a[1] + uz * long * t + ux * off];
    return [x, groundAt(x, z) + 1.5 + r, z, Math.atan2(-uz, ux)];
}

// ─── Железная дорога ────────────────────────────────────────────────────────

/** Рельсы, контактная сеть, стена с рекламой, переход над путями. */
export function railGeometry() {
    const { box, beam, quad, done } = packer();
    const steel = '#5d646a';
    RAIL.tracks.forEach((z) => [-0.84, 0.84].forEach((s) => box(0, RAIL.y - 0.16, z + s, 330, 0.16, 0.09, '#8d8f92')));
    for (let x = -150; x <= 150; x += 42) {
        [RAIL.z0 + 0.4, RAIL.z1 + 0.1].forEach((z) => { box(x, 0, z, 0.36, 8.2, 0.36, steel); });
        beam([x, 8, RAIL.z0 + 0.4], [x, 8, RAIL.z1 + 0.1], 0.12, steel);
        beam([x, 7.2, RAIL.z0 + 0.4], [x, 7.2, RAIL.z1 + 0.1], 0.07, steel);
        for (let k = 0; k < 9; k += 1) { const [p, q] = [k / 9, (k + 1) / 9].map((t) => mix(RAIL.z0 + 0.4, RAIL.z1 + 0.1, t)); beam([x, k % 2 ? 8 : 7.2, p], [x, k % 2 ? 7.2 : 8, q], 0.045, steel); }
        RAIL.tracks.forEach((z) => { beam([x, 7.2, z], [x, 6.2, z], 0.04, '#7a2f22'); });
    }
    RAIL.tracks.forEach((z) => { for (let x = -150; x < 150; x += 42) for (let k = 0; k < 6; k += 1) { const sag = (t) => 6.9 - Math.sin(t * Math.PI) * 0.55; beam([x + k * 7, sag(k / 6), z], [x + (k + 1) * 7, sag((k + 1) / 6), z], 0.018, '#17181a'); } beam([-150, 6.1, z], [150, 6.1, z], 0.016, '#17181a'); });
    // Стена у площади
    box(0, 0, WALL.z, 34, WALL.h, 0.3, '#b9ad98');
    box(0, WALL.h, WALL.z, 34.2, 0.14, 0.44, '#8f8778');
    // Переход: фермы, крыша из синего листа, лестница
    const x = -38;
    const [z0, z1] = [RAIL.z0 + 1.2, RAIL.z1 - 1.4];
    [z0, (z0 + z1) / 2, z1].forEach((z) => [-1.5, 1.5].forEach((s) => box(x + s, 0, z, 0.4, 6.9, 0.4, steel)));
    box(x, 6.9, (z0 + z1) / 2, 3.6, 0.3, z0 - z1 + 1, '#7f8488');
    [-1.75, 1.75].forEach((s) => { beam([x + s, 8.3, z0 + 0.5], [x + s, 8.3, z1 - 0.5], 0.06, '#d8c23a'); for (let z = z0; z > z1; z -= 2) { beam([x + s, 7.2, z], [x + s, 9.9, z], 0.05, '#d8c23a'); beam([x + s, 7.2, z], [x + s, 8.3, z - 2], 0.035, '#d8c23a'); } });
    for (let z = z0 + 0.6; z > z1 - 0.6; z -= 1) { quad([x - 2.2, 10, z], [x, 10.7, z], [x, 10.7, z - 1], [x - 2.2, 10, z - 1], '#2f6fae'); quad([x, 10.7, z], [x + 2.2, 10, z], [x + 2.2, 10, z - 1], [x, 10.7, z - 1], '#3a7ab8'); }
    return done();
}

/** Рекламные клетки и вывески: x, y, z — левый нижний угол по лицу. kind: 0 краска, 1 неон, 2 световой короб; show — гаснет вместе с кино. */
export function boardsGeometry() {
    const data = { position: [], normal: [], aBoard: [], aKind: [] };
    const put = (corners, name, kind, show, part = [0, 1]) => {
        const [u0, v0, u1, v1] = cellOf(name);
        const [a, b] = part.map((t) => mix(u0, u1, t));
        const [p, q, r] = corners.map((c) => new THREE.Vector3(...c));
        const n = q.clone().sub(p).cross(r.clone().sub(p)).normalize();
        const uv = [[a, v0], [b, v0], [b, v1], [a, v1]];
        const loc = [[0, 0], [1, 0], [1, 1], [0, 1]];
        [0, 1, 2, 0, 2, 3].forEach((k) => { data.position.push(...corners[k]); data.normal.push(n.x, n.y, n.z); data.aBoard.push(...uv[k], ...loc[k]); data.aKind.push(kind, show); });
    };
    const on = (house, x, y, w, h, out, name, kind, show, part) => put([[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]].map(([a, b]) => toWorld(house, [a, b, out])), name, kind, show, part);
    // Кинотеатр
    on(CINEMA, 2.6, 6.2, 12, 8, 0.24, 'poster', 0, 1);
    on(CINEMA, 1.6, 4.28, 15.2, 1.24, 3.32, 'marquee', 2, 1);
    on(CINEMA, 2.6, 15.6, 9, 4, 0.5, 'neon', 1, 1);
    on(CINEMA, -7.6, 6.4, 2.6, 11.4, 1.62, 'tall', 1, 1);
    on(CINEMA, -9.9, 0.7, 1.7, 2.4, 0.2, 'small', 2, 1);
    on(CINEMA, 9.7, 0.7, 1.7, 2.4, 0.2, 'title', 2, 1);
    // Поликлиника
    on(CLINIC, 0.6, 3.25, 9, 1.28, 1.72, 'clinic', 2, 0);
    // Станция и реклама вдоль путей
    put([[-9.6, 2.5, WALL.z + 0.2], [-3.4, 2.5, WALL.z + 0.2], [-3.4, 3.92, WALL.z + 0.2], [-9.6, 3.92, WALL.z + 0.2]], 'station', 0, 0);
    for (let k = 0; k < 4; k += 1) { const x = -15.4 + k * 7.4; put([[x, 0.12, WALL.z + 0.17], [x + 7, 0.12, WALL.z + 0.17], [x + 7, 2.02, WALL.z + 0.17], [x, 2.02, WALL.z + 0.17]], 'wall', 0, 0, k % 2 ? [0.5, 1] : [0, 0.5]); }
    put([[-11.4, 2.35, 1.72], [-8.2, 2.35, 1.72], [-8.2, 3.35, 1.72], [-11.4, 3.35, 1.72]], 'chai', 2, 0);
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['aBoard', 4], ['aKind', 2]].forEach(([name, k]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data[name], k)));
    return geo;
}

export const CAR = { long: 20.6, wide: 3.5, tall: 3.75 };
/** Вагон электрички вдоль x: сиреневая полоса, решётки, двери нараспашку. head — с кабиной в +x. */
export function trainGeometry(head) {
    const { box, quad, beam, skin, done } = packer();
    const [l, w, h] = [CAR.long / 2 - 0.25, CAR.wide / 2, CAR.tall];
    const [white, lilac, dark] = ['#d9dcdc', '#5b3f8f', '#14161a'];
    const doors = [-6.6, 0, 6.6];
    const y0 = 0.95;
    box(0, 0.45, 0, l * 2, 0.5, w * 1.7, '#22252a');
    [-7.4, 7.4].forEach((x) => [-1, 1].forEach((s) => [-1, 1].forEach((k) => box(x + k * 1.1, 0, s * 0.84, 0.86, 0.86, 0.14, '#3a3d42'))));
    [-1, 1].forEach((s) => {
        const face = (x0, x1, a, b, col, g = 0, out = 0) => quad(...(s > 0 ? [[x0, a, w + out], [x1, a, w + out], [x1, b, w + out], [x0, b, w + out]] : [[x1, a, -w - out], [x0, a, -w - out], [x0, b, -w - out], [x1, b, -w - out]]), col, g);
        const gap = 0.72;
        const stops = [-l, ...doors.flatMap((d) => [d - gap, d + gap]), l];
        for (let k = 0; k < stops.length; k += 2) {
            const [a, b] = [stops[k], stops[k + 1]];
            face(a, b, y0, 1.75, white);
            face(a, b, 1.75, 2, lilac);
            face(a, b, 3.05, 3.4, lilac);
            face(a, b, 3.4, h, white);
            // Окна: внутри свет и головы, снаружи решётка
            const n = Math.max(1, Math.round((b - a) / 1.35));
            for (let i = 0; i < n; i += 1) { const [p, q] = [mix(a, b, i / n) + 0.14, mix(a, b, (i + 1) / n) - 0.14]; face(p, q, 2.1, 2.95, '#ffdca0', 0.42, 0.01); [0.3, 0.62].forEach((t, j) => face(mix(p, q, t) - 0.13, mix(p, q, t) + 0.13, 2.1, 2.52 + ((i + j) % 3) * 0.06, '#241a16', 0, 0.02)); [2.3, 2.52, 2.74].forEach((y) => face(p, q, y, y + 0.025, '#7f858a', 0, 0.035)); }
            face(a, b, 2, 2.1, white); face(a, b, 2.95, 3.05, white);
            if (n > 0) [[a, a + 0.14], [b - 0.14, b]].forEach(([p, q]) => face(p, q, 2.1, 2.95, white));
            for (let i = 1; i < n; i += 1) face(mix(a, b, i / n) - 0.14, mix(a, b, i / n) + 0.14, 2.1, 2.95, white);
        }
        // Проём: тёмный тамбур с лампой, поручень посередине
        doors.forEach((d) => { quad(...(s > 0 ? [[d - gap, y0, 0.5], [d + gap, y0, 0.5], [d + gap, 3.4, 0.5], [d - gap, 3.4, 0.5]] : [[d + gap, y0, -0.5], [d - gap, y0, -0.5], [d - gap, 3.4, -0.5], [d + gap, 3.4, -0.5]]), '#6a5238', 0.7); face(d - gap, d + gap, 3.4, h, white); [-1, 1].forEach((k) => quad([d + k * gap, y0, s * 0.5], [d + k * gap, y0, s * w], [d + k * gap, 3.4, s * w], [d + k * gap, 3.4, s * 0.5], k * s > 0 ? '#8f9496' : '#777c80')); [-1, 1].forEach((k) => quad([d + k * gap, y0, s * w], [d + k * gap, y0, s * 0.5], [d + k * gap, 3.4, s * 0.5], [d + k * gap, 3.4, s * w], '#8f9496')); beam([d, y0, s * (w - 0.05)], [d, 3.4, s * (w - 0.05)], 0.028, '#d9c14a'); });
    });
    // Крыша дугой, пол тамбуров, торцы
    skin([-l, l].map((x) => Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * Math.PI; return [x, h + Math.sin(t) * 0.42, Math.cos(t) * w]; })), () => ['#a9aeb0'], false);
    quad([-l, y0, w], [l, y0, w], [l, y0, -w], [-l, y0, -w], '#4a4d50');
    [-1, 1].forEach((s) => { const X = s * l; const tone = s > 0 && head ? '#e9c21f' : white; quad(...(s > 0 ? [[X, y0, w], [X, y0, -w], [X, h, -w], [X, h, w]] : [[X, y0, -w], [X, y0, w], [X, h, w], [X, h, -w]]), tone); });
    if (head) {
        const X = l + 0.02;
        [-0.95, 0.95].forEach((z) => quad([X, 2.15, z + 0.72], [X, 2.15, z - 0.72], [X, 3.25, z - 0.72], [X, 3.25, z + 0.72], dark));
        quad([X, 1.4, 0.3], [X, 1.4, -0.3], [X, 1.8, -0.3], [X, 1.8, 0.3], '#fff2d0', 9);
        quad([X, 1, w], [X, 1, -w], [X, 1.25, -w], [X, 1.25, w], '#b0201a');
        // Токоприёмник
        beam([-4, h + 0.4, 0.5], [-5.4, h + 1.1, 0.5], 0.035, dark); beam([-5.4, h + 1.1, 0.5], [-4, 6.1, 0], 0.03, dark); beam([-4, 6.1, -0.8], [-4, 6.1, 0.8], 0.04, dark);
    } else [-5, 0, 5].forEach((x) => box(x, h + 0.35, 0, 2.2, 0.22, 1.1, '#8d9294'));
    return done();
}

/** Люди в дверях вагона со стороны зрителя: держатся за поручень, свешиваются наружу. */
export function hangersGeometry(detail) {
    const { skin, turn, done } = packer();
    const rand = seededRandom(0x4a9);
    const shirts = ['#e8e4d8', '#3f7fc0', '#c8402f', '#e0b03a', '#5a8f6a', '#8f9aa6', '#d87a4a', '#b0b8c0', '#6a4f8a', '#f0ead8'];
    const skins = ['#8a5a3a', '#6f452c', '#9c6a44', '#7d5033'];
    const n = detail ? 8 : 6;
    const person = (x, z, s, lean, reach) => {
        const [shirt, face] = [shirts[Math.floor(rand() * 10)], skins[Math.floor(rand() * 4)]];
        const y = 0.95;
        const L = (h) => z + s * lean * (h / 1.65) ** 1.4;
        [-0.08, 0.1].forEach((dx) => turnLimb(skin, [[x + dx, y + 0.82, L(0.82), 0.085], [x + dx * 1.2, y + 0.42, L(0.42), 0.065], [x + dx, y + 0.02, z, 0.05]], n, ['#23262e', '#3a332c', '#2c3a52'][Math.floor(rand() * 3)], 0));
        skin([[0.78, 0.13], [1.02, 0.14], [1.3, 0.18], [1.4, 0.1]].map(([h, r]) => Array.from({ length: n }, (_, i) => { const t = -(i / n) * 6.2832; return [x + Math.cos(t) * r * 1.15, y + h, L(h) + Math.sin(t) * r * 0.75]; })), () => [shirt]);
        const hand = reach ? [x + (rand() - 0.5) * 0.2, y + 1.95, z] : [x + 0.3 * (rand() > 0.5 ? 1 : -1), y + 1.75, z];
        turnLimb(skin, [[...hand.slice(0, 2), hand[2], 0.035], [mix(x, hand[0], 0.6) + 0.1, y + 1.55, mix(L(1.4), hand[2], 0.5), 0.045], [x + 0.14, y + 1.34, L(1.34), 0.055]], 5, rand() < 0.5 ? face : shirt, 0);
        turnLimb(skin, [[x - 0.17, y + 1.34, L(1.34), 0.055], [x - 0.24, y + 1.08, L(1.08) + s * 0.05, 0.045], [x - 0.2, y + 0.84, L(0.86) + s * 0.08, 0.035]], 5, shirt, 0);
        turn(x, y + 1.42, L(1.5), [[0.045, 0], [0.085, 0.06], [0.095, 0.15], [0.075, 0.23]], n, () => [face]);
        turn(x, y + 1.55, L(1.52), [[0.1, 0], [0.104, 0.06], [0.07, 0.13], [0.001, 0.15]], n, () => ['#120c0a']);
    };
    [-6.6, 0, 6.6].forEach((d) => [1].forEach((s) => {
        [[-0.46, 0.42], [-0.02, 0.6], [0.42, 0.36]].forEach(([dx, lean]) => person(d + dx, s * (CAR.wide / 2 - 0.12), s, lean * (0.7 + rand() * 0.5), true));
        [[-0.28, 0], [0.24, 0]].forEach(([dx]) => person(d + dx, s * (CAR.wide / 2 - 0.6), s, 0.06, false));
    }));
    return done();
}

// ─── Кинотеатр, поликлиника, площадка ───────────────────────────────────────

/** Ар-деко: башня с рёбрами, козырёк с лампами, двери. В своих осях, лицо в +z. */
export function cinemaGeometry() {
    const { box, quad, beam, done } = packer();
    const { half, h } = CINEMA;
    const [cream, red, pink] = ['#e6cfae', '#a8332c', '#ff4f8a'];
    // Цоколь, пояски, рамка афиши
    box(0, 0, 0.12, half * 2, 0.5, 0.26, '#5a2f2a');
    [[5.7, 0.36], [14.5, 0.5], [15, 0.8]].forEach(([y, d]) => box(1.6, y, d / 2, half * 2 - 3.2, 0.34, d, cream));
    [[-3.75, 6, 0.36, 8.5], [8.95, 6, 0.36, 8.5]].forEach(([x, y, w, tall]) => box(x, y, 0.2, w, tall, 0.42, red));
    // Башня: ступени в плане и пять рёбер
    const tx = -7.6;
    box(tx, 0, 0.55, 5.2, 18.6, 1.4, cream);
    box(tx, 18.6, 0.3, 4.2, 1.4, 1, cream);
    box(tx, 20, 0.1, 2.8, 1.1, 0.7, red);
    [-2.3, -1.75, 1.75, 2.3].forEach((dx) => { box(tx + dx, 5.6, 1.35, 0.28, 14.6 - Math.abs(dx), 0.34, red); box(tx + dx, 5.6, 1.56, 0.07, 14.2 - Math.abs(dx), 0.06, dx % 1 ? pink : '#4fc4ff', 1.5); });
    beam([tx, 21, 0.1], [tx, 24, 0.1], 0.06, '#8d8f92');
    // Козырёк: светится снизу рядами ламп, по кромке бегут огни
    box(1.6, 4.1, 1.7, 15.6, 1.6, 3.2, red);
    box(1.6, 5.72, 1.75, 16, 0.12, 3.5, cream);
    for (let i = 0; i < 15; i += 1) for (let j = 0; j < 3; j += 1) box(-5.6 + i, 4.02, 0.7 + j * 1, 0.24, 0.08, 0.24, '#ffd890', 3);
    for (let i = 0; i <= 38; i += 1) [4.12, 5.6].forEach((y, k) => box(-6.1 + i * 0.405, y, 3.36, 0.13, 0.13, 0.1, '#ffcf6a', (i + k) % 3 ? 2 : -3.4));
    // Неоновые линии вдоль карниза
    [15.45, 5.62].forEach((y, k) => box(1.6, y, k ? 3.52 : 0.82, half * 2 - 4, 0.09, 0.05, k ? '#4fc4ff' : pink, 1.5));
    // Стойка вывески на крыше
    [-1, 2.6, 6.2].forEach((x) => { beam([x, 15.2, 0.2], [x, 19.6, 0.4], 0.07, '#3a3d42'); beam([x, 15.2, -1.6], [x, 18.4, 0.3], 0.05, '#3a3d42'); });
    // Двери: тёплый холл за стеклом
    for (let i = 0; i < 6; i += 1) { const x = -3.9 + i * 2.2; quad([x - 0.95, 0.3, 0.16], [x + 0.95, 0.3, 0.16], [x + 0.95, 3.5, 0.16], [x - 0.95, 3.5, 0.16], '#ffb468', 0.42); box(x, 0.3, 0.2, 0.07, 3.2, 0.1, '#b98a3c'); box(x - 1.04, 0.3, 0.22, 0.2, 3.4, 0.2, red); box(x + 0.25, 1.4, 0.26, 0.05, 0.7, 0.06, '#e8c46a'); }
    box(1.6, 0, 1.4, 14.6, 0.3, 2.8, '#7a6a5c'); box(1.6, 0, 3, 15.2, 0.15, 0.6, '#8a7a6a');
    // Окна сбоку от башни и кондиционеры
    [7, 9.4, 11.8].forEach((y) => { quad([10, y, 0.03], [10.8, y, 0.03], [10.8, y + 1.5, 0.03], [10, y + 1.5, 0.03], '#ffcf8a', 0.35); });
    [[9.9, 3.9], [10.2, 13.2]].forEach(([x, y]) => box(x, y, 0.35, 0.9, 0.6, 0.6, '#b9bab6'));
    box(0, h, -0.1, half * 2, 0.6, 0.4, cream);
    return done();
}

/** Чоул: поликлиника внизу, над ней две деревянные галереи и черепица. */
export function clinicGeometry() {
    const { box, quad, beam, turn, done } = packer();
    const { half, h } = CLINIC;
    const [wood, tile, wall] = ['#6d4a30', '#9a4630', '#dfe8dc'];
    const cloth = ['#e0b03a', '#c84f6a', '#3f8fb0', '#f0ead8', '#5a9a6a'];
    // Белый кафель первого этажа, окна приёмной
    box(0, 0, 0.06, half * 2, 3.15, 0.14, wall);
    for (let i = 0; i < 5; i += 1) { const x = -7.2 + i * 3.6; if (i === 2) { quad([x - 1, 0.1, 0.16], [x + 1, 0.1, 0.16], [x + 1, 2.7, 0.16], [x - 1, 2.7, 0.16], '#cfeedd', 0.42); [-1.08, 0, 1.08].forEach((d) => box(x + d, 0.1, 0.2, 0.09, 2.7, 0.1, '#5a8a72')); } else { quad([x - 1.1, 0.95, 0.15], [x + 1.1, 0.95, 0.15], [x + 1.1, 2.6, 0.15], [x - 1.1, 2.6, 0.15], '#c4e6d2', 0.3); [-1.12, 0, 1.12].forEach((d) => box(x + d, 0.9, 0.18, 0.07, 1.75, 0.08, '#8fae9c')); } }
    // Навес и скамья для ожидающих
    box(0, 3.05, 0.9, half * 2 - 0.4, 0.12, 1.7, '#3f7f62');
    for (let x = -8.4; x <= 8.5; x += 4.2) beam([x, 0, 1.6], [x, 3.05, 1.6], 0.055, '#5a8a72');
    [-5.4, 5].forEach((x) => { box(x, 0.42, 0.62, 4, 0.07, 0.42, wood); [-1.7, 0, 1.7].forEach((d) => box(x + d, 0, 0.62, 0.08, 0.42, 0.36, '#3a3d42')); });
    // Галереи: столбики, перила, двери, свет в комнатах, бельё
    [3.4, 6.7].forEach((y, f) => {
        box(0, y - 0.18, 0.75, half * 2, 0.2, 1.5, wood);
        for (let x = -half + 0.2; x <= half; x += 2.32) { box(x, y, 1.4, 0.15, 3.1, 0.15, wood); box(x, y + 2.7, 1.4, 0.7, 0.1, 0.1, wood); }
        box(0, y + 1.02, 1.4, half * 2, 0.09, 0.12, wood);
        for (let x = -half + 0.3; x < half; x += 0.29) box(x, y, 1.4, 0.05, 1.02, 0.05, '#7d5638');
        for (let i = 0; i < 6; i += 1) { const x = -7.9 + i * 3.15; const lit = (i * 7 + f * 3) % 5 < 3; quad([x - 0.5, y, 0.05], [x + 0.5, y, 0.05], [x + 0.5, y + 2.2, 0.05], [x - 0.5, y + 2.2, 0.05], lit ? '#ffc070' : '#3a5a5a', lit ? 0.7 : 0); [-1, 1].forEach((k) => box(x + k * 0.72, y, 0.12, 0.42, 2.2, 0.06, '#3f7f7a')); quad([x + 1.1, y + 0.9, 0.05], [x + 2, y + 0.9, 0.05], [x + 2, y + 2.1, 0.05], [x + 1.1, y + 2.1, 0.05], lit ? '#ffd9a0' : '#2a3436', lit ? 0.4 : 0); }
        for (let i = 0; i < 9; i += 1) { if ((i + f) % 3 === 0) continue; const x = -8 + i * 1.86; quad([x, y + 1.55, 1.5], [x + 0.75, y + 1.55, 1.5], [x + 0.75, y + 2.6, 1.5], [x, y + 2.6, 1.5], cloth[(i * 2 + f) % 5], 45); }
    });
    // Скат с черепицей рядами
    for (let j = 0; j < 9; j += 1) { const [a, b] = [j / 9, (j + 1) / 9]; const P = (t, up = 0) => [mix(2, -3.2, t), mix(h - 0.8, h + 1.9, t) + up]; const [z0, y0] = P(a, 0.09); const [z1, y1] = P(b); quad([-half - 0.4, y0, z0], [half + 0.4, y0, z0], [half + 0.4, y1, z1], [-half - 0.4, y1, z1], j % 2 ? tile : '#a8523a'); quad([-half - 0.4, y0 - 0.14, z0], [half + 0.4, y0 - 0.14, z0], [half + 0.4, y0, z0], [-half - 0.4, y0, z0], '#5a281c'); }
    // Крест на кронштейне, водосток
    box(8.4, 4.6, 2.2, 0.16, 0.16, 1.4, '#3a3d42');
    beam([half - 0.1, 0, 0.3], [half - 0.1, h - 0.8, 0.3], 0.07, '#7f8488');
    turn(-half + 0.8, 0, 2.4, [[0.3, 0], [0.42, 0.5], [0.36, 0.5], [0.01, 0.42]], 12, () => ['#a4582f']);
    return done();
}

/** Столб с зелёным крестом у входа на площадь. */
export const CROSS = [-11.6, 4.6, 6.6];
/** Всё мелкое на площади: чайная тележка, цветочница, плиты, решётки, столбы с путаницей проводов. */
export function squareGeometry() {
    const { box, quad, beam, turn, done } = packer();
    const rand = seededRandom(0x5c9);
    // Чай: прилавок, примус, навес из синего тента
    const [cx, cz] = [-9.8, 1];
    box(cx, 0, cz, 3, 0.95, 1.1, '#7d4a2c'); box(cx, 0.95, cz, 3.2, 0.06, 1.3, '#b9bab6');
    [[-1.6, -0.9], [1.6, -0.9], [1.6, 0.9], [-1.6, 0.9]].forEach(([a, b]) => beam([cx + a, 0, cz + b], [cx + a, b > 0 ? 2.35 : 2.8, cz + b], 0.04, '#6b5a48'));
    for (let i = 0; i < 4; i += 1) { const S = (u, v) => [cx + mix(-1.9, 1.9, u), mix(2.85, 2.36, v) - Math.sin(u * Math.PI) * 0.12 * v, cz + mix(-1.1, 1.3, v)]; quad(S(i / 4, 1), S((i + 1) / 4, 1), S((i + 1) / 4, 0), S(i / 4, 0), '#1f6fc4', 41); }
    turn(cx - 0.7, 1.01, cz, [[0.2, 0], [0.3, 0.1], [0.28, 0.32], [0.12, 0.42], [0.1, 0.5], [0.01, 0.52]], 12, () => ['#c9ccd0']);
    turn(cx + 0.1, 1.01, cz, [[0.24, 0], [0.24, 0.3], [0.2, 0.3], [0.19, 0.06], [0.01, 0.06]], 12, () => ['#8f9296']);
    for (let i = 0; i < 9; i += 1) turn(cx + 0.6 + (i % 3) * 0.17, 1.01, cz - 0.2 + Math.floor(i / 3) * 0.17, [[0.04, 0], [0.05, 0.11], [0.001, 0.1]], 7, () => ['#b5723a', 0.15]);
    box(cx, 2.3, cz + 0.3, 0.13, 0.17, 0.13, '#ffd08a', 8);
    // Цветочница: корзины бархатцев и гирлянды
    const [fx, fz] = [-14.6, 5];
    [[0, 0, '#f08a1c'], [0.75, 0.15, '#f5c21e'], [-0.7, 0.2, '#d8354a'], [0.2, 0.75, '#f3ead8']].forEach(([a, b, tone]) => { turn(fx + a, 0, fz + b, [[0.24, 0], [0.34, 0.26], [0.3, 0.27]], 12, () => ['#8a6236']); for (let i = 0; i < 26; i += 1) { const [t, r] = [i * 2.4, 0.3 * Math.sqrt(i / 26)]; turn(fx + a + Math.cos(t) * r, 0.24 + (0.3 - r) * 0.5, fz + b + Math.sin(t) * r, [[0.02, 0], [0.065, 0.04], [0.05, 0.09], [0.001, 0.1]], 5, () => [tone]); } });
    beam([fx - 1.2, 0, fz - 0.5], [fx - 1.2, 1.9, fz - 0.5], 0.03, '#6b5a48'); beam([fx + 1.2, 0, fz - 0.5], [fx + 1.2, 1.9, fz - 0.5], 0.03, '#6b5a48'); beam([fx - 1.2, 1.85, fz - 0.5], [fx + 1.2, 1.85, fz - 0.5], 0.025, '#6b5a48');
    for (let i = 0; i < 9; i += 1) for (let k = 0; k < 9; k += 1) turn(fx - 1.05 + i * 0.26, 1.72 - k * 0.1, fz - 0.5, [[0.01, 0], [0.05, 0.05], [0.01, 0.1]], 5, () => [i % 3 === 0 ? '#f3ead8' : i % 3 === 1 ? '#f08a1c' : '#f5c21e']);
    // Столбы и провода внахлёст
    const poles = [[-15.6, 8.6], [13.6, 9], [-1.5, -4.6], [16.6, -4.2]];
    poles.forEach(([x, z]) => { box(x, 0, z, 0.26, 8.6, 0.26, '#6f6d68'); box(x, 7.6, z, 1.7, 0.12, 0.14, '#54524e'); box(x, 6.4, z + 0.2, 0.5, 0.8, 0.35, '#7f8488'); });
    [[0, 1], [0, 2], [1, 3], [2, 3], [1, 2]].forEach(([a, b]) => { for (let k = 0; k < 5; k += 1) { const [p, q] = [poles[a], poles[b]]; const [ya, yb, sag] = [7.7 - rand() * 1.3, 7.7 - rand() * 1.3, 0.5 + rand() * 1.1]; const P = (t) => [mix(p[0], q[0], t) + (k - 2) * 0.14, mix(ya, yb, t) - Math.sin(t * Math.PI) * sag, mix(p[1], q[1], t)]; for (let i = 0; i < 10; i += 1) beam(P(i / 10), P((i + 1) / 10), 0.014, '#0d0e10'); } });
    // Уличный фонарь над площадью
    [[-15.6, 8.6, 1], [13.6, 9, -1]].forEach(([x, z, s]) => { beam([x, 8.4, z], [x + s * 2, 9, z], 0.05, '#54524e'); box(x + s * 2, 8.86, z, 0.7, 0.1, 0.28, '#ffd9a0', 7); });
    // Крест поликлиники на столбе: виден со всей площади
    const [gx, gy, gz] = CROSS;
    beam([gx, 0, gz], [gx, gy - 0.7, gz], 0.06, '#7f8488');
    box(gx, gy - 0.72, gz, 1.5, 1.44, 0.16, '#e6ebe4');
    [[0.36, 1.12], [1.12, 0.36]].forEach(([a, b]) => box(gx, gy - b / 2, gz + 0.07, a, b, 0.1, '#1fd07a', 2.4));
    // Бордюр: белый с чёрным
    for (let x = -30; x < 30; x += 1.2) box(x + 0.6, 0, 9.45, 1.2, 0.16, 0.28, Math.round(x / 1.2) % 2 ? '#8f8b80' : '#2a2b2d');
    return done();
}

/** Съёмка под дождём: кран с камерой, приборы на штативах, помост. Уходит, когда гаснет кино. */
export const LAMPS = [[-1.4, 5.2, -2.6, '#ff4fa0'], [13.4, 5.4, -1.8, '#4fb4ff'], [-0.6, 4.6, 8, '#ffc46a']];
export function crewGeometry() {
    const { box, beam, turn, quad, done } = packer();
    LAMPS.forEach(([x, y, z, tone]) => {
        [0, 2.09, 4.19].forEach((a) => beam([x, 1.5, z], [x + Math.cos(a) * 0.8, 0, z + Math.sin(a) * 0.8], 0.035, '#23262a'));
        beam([x, 1.4, z], [x, y, z], 0.04, '#23262a');
        const to = new THREE.Vector3(SET.x - x, 0.6 - y, SET.z - z).normalize();
        const P = (d) => [x + to.x * d, y + to.y * d, z + to.z * d];
        beam(P(-0.35), P(0.35), 0.34, '#1a1c20');
        const [u, v] = [new THREE.Vector3(-to.z, 0, to.x).normalize(), new THREE.Vector3()];
        v.crossVectors(to, u);
        const F = (a, b) => { const c = P(0.37); return [0, 1, 2].map((k) => c[k] + u.getComponent(k) * a * 0.3 + v.getComponent(k) * b * 0.3); };
        quad(F(-1, -1), F(1, -1), F(1, 1), F(-1, 1), tone, 9);
        quad(F(-1, 1), F(1, 1), F(1, -1), F(-1, -1), tone, 9);
    });
    // Кран: тележка на рельсах, стрела с противовесом, камера
    const [kx, kz] = [1.6, 8.3];
    [-0.5, 0.5].forEach((s) => box(kx + 1.5, 0, kz + s, 7.5, 0.07, 0.08, '#8d8f92'));
    box(kx, 0.1, kz, 1.7, 0.3, 1.3, '#2a2d32');
    beam([kx, 0.4, kz], [kx, 2.1, kz], 0.12, '#3a3d42');
    beam([kx - 1.9, 1.5, kz + 0.4], [kx + 4.2, 4.3, kz - 1.5], 0.08, '#c9ccd0');
    beam([kx - 1.7, 1.9, kz + 0.4], [kx + 4.2, 4.5, kz - 1.5], 0.035, '#c9ccd0');
    box(kx - 2, 1.05, kz + 0.45, 0.6, 0.7, 0.5, '#23262a');
    box(kx + 4.3, 3.9, kz - 1.6, 0.5, 0.42, 0.36, '#15171a'); turn(kx + 4.45, 3.95, kz - 1.9, [[0.1, 0], [0.13, 0.2], [0.01, 0.2]], 8, () => ['#2a2d32']);
    // Монитор режиссёра и ящики
    box(-2.4, 0, 6.6, 0.8, 0.8, 0.5, '#4a3a2a'); box(-2.4, 0.8, 6.6, 0.75, 0.5, 0.08, '#15171a'); quad([-2.72, 0.85, 6.65], [-2.08, 0.85, 6.65], [-2.08, 1.25, 6.65], [-2.72, 1.25, 6.65], '#8fc4e0', 1.2);
    [[-3.6, 7.2], [12.6, 5.6], [13.2, 5.2]].forEach(([x, z], i) => box(x, 0, z, 0.8, 0.45 + i * 0.1, 0.5, '#2a2d32'));
    return done();
}

/** Лучи прожекторов: конусы от приборов к площадке. aBeam: доля пути, цвет. */
export function beamsGeometry() {
    const { skin, done } = packer();
    LAMPS.forEach(([x, y, z, tone]) => {
        const [a, b] = [new THREE.Vector3(x, y, z), new THREE.Vector3(SET.x, 0, SET.z)];
        const dir = b.clone().sub(a).normalize();
        const u = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
        const v = dir.clone().cross(u);
        const rings = [0, 0.25, 0.5, 0.75, 1].map((t) => Array.from({ length: 20 }, (_, i) => { const s = (i / 20) * 6.2832; const r = mix(0.28, 2.6, t); const c = a.clone().lerp(b, t).addScaledVector(u, Math.cos(s) * r).addScaledVector(v, Math.sin(s) * r); return [c.x, c.y, c.z]; }));
        // Свечение вершины хранит долю пути: вдаль луч слабеет
        for (let j = 0; j < 4; j += 1) skin([rings[j], rings[j + 1]], () => [tone, 1 - j / 4]);
    });
    return done();
}

/**
 * Танцор лицом к +x, рост 1. aGlow — часть тела: 1 и 2 ноги, 3 торс, 4 юбка,
 * 5 волосы, 6 и 7 руки (в покое разведены в стороны, поворот считает шейдер), 0 кожа.
 */
export function dancerGeometry(woman, detail) {
    const { skin, turn, done } = packer();
    const n = detail ? 10 : 7;
    const hoop = (y, a, b, x = 0) => Array.from({ length: n + 2 }, (_, i) => { const t = -(i / (n + 2)) * 6.2832; return [x + Math.cos(t) * a, y, Math.sin(t) * b]; });
    [-1, 1].forEach((s) => turnLimb(skin, [[0, 0.5, s * 0.055, 0.056], [0.01, 0.27, s * 0.06, 0.043], [0, 0.03, s * 0.06, 0.03]], n, '#ffffff', s < 0 ? 1 : 2));
    skin([hoop(0.49, 0.07, 0.095), hoop(0.6, 0.058, 0.078), hoop(0.72, 0.072, 0.105), hoop(0.8, 0.062, 0.115), hoop(0.845, 0.03, 0.04)], () => ['#ffffff', 3]);
    if (woman) skin([hoop(0.05, 0.3, 0.3), hoop(0.06, 0.29, 0.29), hoop(0.25, 0.2, 0.21), hoop(0.42, 0.11, 0.13), hoop(0.55, 0.062, 0.085)], (j) => [j < 2 ? '#f5d060' : '#ffffff', 4]);
    [-1, 1].forEach((s) => {
        const arm = [[0.1, 0.031], [0.2, 0.026], [0.25, 0.024], [0.36, 0.02], [0.41, 0.022], [0.45, 0.006]];
        const list = arm.map(([z, r]) => Array.from({ length: 6 }, (_, i) => { const t = (i / 6) * 6.2832 * -s; return [Math.cos(t) * r, 0.8 + Math.sin(t) * r, s * z]; }));
        skin(list, (j) => [j < 1 ? '#ffffff' : '#a8714a', s < 0 ? 6 : 7]);
    });
    turn(0.01, 0.845, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.055, 0.08], [0.045, 0.118], [0.001, 0.138]], n, () => ['#ffffff', 0]);
    turn(-0.008, 0.9, 0, [[0.055, 0], [0.064, 0.04], [0.048, 0.085], [0.001, 0.1]], n, () => ['#ffffff', 5]);
    if (woman) skin([hoop(0.55, 0.012, 0.012, -0.07), hoop(0.75, 0.022, 0.024, -0.075), hoop(0.93, 0.03, 0.035, -0.045)], () => ['#ffffff', 5]);
    return done();
}
/** Строй: [x, z, женщина, пара впереди]. */
export const DANCERS = [[0, 2.5, 1, 1], [1.5, 2.3, 0, 1], ...[0, 1, 2].flatMap((row) => Array.from({ length: 5 }, (_, i) => [-3.4 + i * 1.75 + (row % 2) * 0.5, 0.6 - row * 1.5, (i + row) % 2, 0]))].map(([x, z, woman, lead]) => ({ x: SET.x + x + 0.2, z: SET.z + z, woman, lead }));

/** Зебу: горб, рога, подгрудок. Стоит или лежит, нос к +x, метры. */
export function cowGeometry(lying) {
    const { skin, beam, turn, done } = packer();
    const [hide, dark] = ['#d8cdb8', '#8f8370'];
    const y = lying ? -0.62 : 0;
    skin([[-0.95, 0.12, 1.02, 1.2], [-0.86, 0.27, 0.86, 1.34], [-0.4, 0.33, 0.68, 1.33], [0.1, 0.33, 0.66, 1.34], [0.42, 0.29, 0.7, 1.52], [0.62, 0.22, 0.76, 1.36], [0.82, 0.15, 0.92, 1.36], [1.02, 0.12, 1.12, 1.5], [1.1, 0.13, 1.22, 1.56], [1.3, 0.1, 1.16, 1.42], [1.46, 0.075, 1.12, 1.28], [1.5, 0.02, 1.16, 1.22]].map(([x, a, y0, y1]) => ring(x, a, y0 + y, y1 + y, 12, 0.8)), (j) => [j > 9 ? dark : hide]);
    [[-0.72, 0.18], [-0.66, -0.18], [0.5, 0.17], [0.56, -0.17]].forEach(([x, z], i) => { if (lying) turnLimb(skin, [[x + (i < 2 ? 0.25 : 0.1), 0.26, z * 1.7, 0.09], [x + (i < 2 ? 0.6 : 0.5), 0.1, z * 2, 0.05], [x + (i < 2 ? 0.75 : 0.75), 0.03, z * 2, 0.045]], 7, hide, 0); else turnLimb(skin, [[x, 0.85, z, 0.12], [x + 0.03, 0.45, z, 0.06], [x, 0.03, z, 0.055]], 7, hide, 0); });
    [-1, 1].forEach((s) => { beam([1.08, 1.52 + y, s * 0.09], [1.02, 1.74 + y, s * 0.24], 0.022, '#5a4a3a'); beam([1.02, 1.74 + y, s * 0.24], [1.08, 1.92 + y, s * 0.2], 0.014, '#c8402f'); beam([1.05, 1.46 + y, s * 0.12], [1, 1.4 + y, s * 0.33], 0.03, dark); });
    beam([-0.95, 1.15 + y, 0], [-1.05, 0.55 + Math.max(y, -0.4), 0.05], 0.018, dark);
    turn(0.86, 0.78 + y, 0, [[0.02, 0], [0.05, 0.1], [0.05, 0.3]], 6, () => ['#f08a1c']);
    return done();
}
export const COWS = [[-4.6, 4.6, 0.6, 1], [-6.4, 6, -0.4, 0]];

// ─── Машины ─────────────────────────────────────────────────────────────────

export const RIDES = [4.1, 2.8, 9.6, 1.9];
/** 0 — чёрно-жёлтое такси, 1 — моторикша, 2 — красный двухэтажный автобус, 3 — мотоцикл с седоком в плаще. Нос к +x. */
export function rideGeometry(kind) {
    const { box, quad, skin, turn, beam, done } = packer();
    const [glass, black, yellow] = ['#10161a', '#17181a', '#f0b81c'];
    const lamp = (x, y, z, w, back) => (back ? quad([x, y, z - w], [x, y, z + w], [x, y + 0.14, z + w], [x, y + 0.14, z - w], '#ff1a0c', 24) : quad([x, y, z + w], [x, y, z - w], [x, y + 0.16, z - w], [x, y + 0.16, z + w], '#fff0cc', 6));
    const wheel = (x, z, r = 0.3) => { const pts = [[0.001, 0.09], [r * 0.6, 0.09], [r, 0.07], [r, -0.09]].map(([q, d]) => Array.from({ length: 11 }, (_, i) => { const t = (i / 11) * 6.2832 * Math.sign(z || 1); return [x + Math.cos(t) * q, r + Math.sin(t) * q, z + Math.sign(z || 1) * d]; })); skin(pts, (j) => [j < 1 ? '#8b9094' : '#0d0e0f']); };
    if (kind === 0) {
        const N = 12;
        skin([[-2.05, 0.7, 0.35, 0.82], [-1.9, 0.76, 0.28, 0.92], [-1, 0.79, 0.26, 0.96], [0.7, 0.79, 0.26, 0.96], [1.7, 0.75, 0.28, 0.9], [2.02, 0.68, 0.36, 0.8]].map(([x, a, b, c]) => ring(x, a, b, c, N, 0.4)), () => [black]);
        [[-2.05, 0.62], [2.02, 0.62]].forEach(([x], i) => { const r = ring(x, i ? 0.68 : 0.7, 0.36, 0.8, N, 0.4); r.forEach((p, k) => { const q = r[(k + 1) % N]; quad([x, 0.58, 0], ...(i ? [q, p, p] : [p, q, q]), '#2a2c30'); }); });
        skin([[-1.55, 0.05], [-1.1, 0.95], [0.3, 1], [1.1, 0.05]].map(([x, k]) => ring(x, 0.72 - k * 0.07, 0.84, mix(0.92, 1.44, k), N, 0.36)), (j, i) => { const up = Math.sin(((i + 0.5) / N) * 6.2832); return [up > 0.85 && j > 0 && j < 2 ? yellow : glass]; });
        box(-0.4, 1.42, 0, 1.45, 0.06, 1.12, yellow); box(-0.3, 1.48, 0, 0.22, 0.14, 0.42, '#ffe09a', 1.4);
        box(0, 0.6, 0, 3.6, 0.05, 1.63, yellow);
        [-1.25, 1.25].forEach((x) => [-1, 1].forEach((s) => wheel(x, s * 0.7)));
        [-1, 1].forEach((s) => { lamp(2.05, 0.58, s * 0.5, 0.12); lamp(-2.08, 0.58, s * 0.52, 0.1, true); });
    } else if (kind === 1) {
        // Моторикша: нос клином, матерчатый верх
        skin([[-1.3, 0.62, 0.3, 0.86], [-0.6, 0.66, 0.26, 0.9], [0.4, 0.6, 0.26, 0.86], [1, 0.38, 0.28, 0.86], [1.32, 0.14, 0.36, 0.78]].map(([x, a, b, c]) => ring(x, a, b, c, 10, 0.5)), (j) => [j > 1 ? yellow : '#1d6b3f']);
        [-0.63, 0.63].forEach((z) => { beam([0.42, 0.84, z * 0.93], [0.25, 1.62, z * 0.86], 0.03, black); beam([-1.25, 0.8, z * 0.95], [-1.2, 1.6, z * 0.9], 0.03, black); });
        quad([0.62, 0.84, 0.56], [0.62, 0.84, -0.56], [0.3, 1.6, -0.52], [0.3, 1.6, 0.52], '#26333a');
        quad([0.3, 1.6, 0.52], [0.3, 1.6, -0.52], [0.62, 0.84, -0.56], [0.62, 0.84, 0.56], '#26333a');
        skin([[-1.36, 0.6, 1.42, 1.62], [-1.2, 0.66, 1.5, 1.74], [0, 0.66, 1.54, 1.78], [0.5, 0.58, 1.52, 1.68]].map(([x, a, b, c]) => ring(x, a, b, c, 10, 0.5)), () => [yellow]);
        quad([-1.32, 0.8, -0.6], [-1.32, 0.8, 0.6], [-1.34, 1.5, 0.58], [-1.34, 1.5, -0.58], black);
        box(-0.75, 0.75, 0, 0.5, 0.5, 1.1, '#5a2a22'); turn(0.05, 0.78, 0, [[0.16, 0], [0.18, 0.3], [0.1, 0.5], [0.09, 0.56], [0.1, 0.7], [0.01, 0.8]], 8, (j) => [j < 2 ? '#b9a27a' : '#6f452c']);
        wheel(1.05, 0, 0.24); [-1, 1].forEach((s) => { wheel(-0.85, s * 0.56, 0.24); lamp(-1.37, 0.62, s * 0.46, 0.08, true); });
        lamp(1.36, 0.56, 0, 0.1);
    } else if (kind === 2) {
        const [l, w, h] = [4.7, 1.2, 4.35];
        const red = '#c2261c';
        skin([[-l, 0.96], [-l + 0.15, 1], [l - 0.2, 1], [l, 0.94]].map(([x, k]) => ring(x, w * k, 0.35, h * (0.98 + 0.02 * k), 16, 0.26)), () => [red]);
        [-1, 1].forEach((e) => { const r = ring(e * l, w * (e > 0 ? 0.94 : 0.96), 0.35, h * 0.999, 16, 0.26); r.forEach((p, i) => { const q = r[(i + 1) % 16]; quad([e * l, h / 2, 0], ...(e > 0 ? [q, p, p] : [p, q, q]), red); }); });
        [[1.25, 0.95], [2.95, 0.85]].forEach(([y, t]) => { for (let i = 0; i < 6; i += 1) { const x = -l + 0.6 + i * 1.45; [-1, 1].forEach((s) => { const z = s * (w + 0.012); quad(...(s > 0 ? [[x, y, z], [x + 1.2, y, z], [x + 1.2, y + t, z], [x, y + t, z]] : [[x + 1.2, y, z], [x, y, z], [x, y + t, z], [x + 1.2, y + t, z]]), i % 3 === 1 ? '#ffd9a0' : '#ffcb86', 0.5); }); } });
        [1.25, 2.95].forEach((y) => { quad([l + 0.02, y, w * 0.8], [l + 0.02, y, -w * 0.8], [l + 0.02, y + 0.95, -w * 0.8], [l + 0.02, y + 0.95, w * 0.8], glass); quad([-l - 0.02, y, -w * 0.7], [-l - 0.02, y, w * 0.7], [-l - 0.02, y + 0.8, w * 0.7], [-l - 0.02, y + 0.8, -w * 0.7], glass); });
        box(0, 2.42, 0, l * 2 + 0.02, 0.24, w * 2 + 0.03, '#e8dcc0'); quad([l + 0.04, 2.42, 0.9], [l + 0.04, 2.42, -0.9], [l + 0.04, 2.72, -0.9], [l + 0.04, 2.72, 0.9], '#ffb84a', 2);
        [-2.9, 2.9].forEach((x) => [-1, 1].forEach((s) => wheel(x, s * 1.1, 0.46)));
        [-1, 1].forEach((s) => { lamp(l + 0.03, 0.72, s * 0.86, 0.15); lamp(-l - 0.03, 0.8, s * 0.95, 0.1, true); });
    } else {
        [-0.62, 0.62].forEach((x) => { const pts = [[0.2, 0.05], [0.29, 0.05], [0.29, -0.05], [0.2, -0.05], [0.2, 0.05]].map(([q, d]) => Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * 6.2832; return [x + Math.cos(t) * q, 0.29 + Math.sin(t) * q, d]; })); skin(pts, () => ['#0d0e0f']); });
        beam([-0.62, 0.3, 0], [0.1, 0.5, 0], 0.06, '#3a3d42'); beam([0.62, 0.3, 0], [0.42, 0.95, 0], 0.035, '#8b9094'); box(0.12, 0.6, 0, 0.5, 0.2, 0.22, '#8f1f1a'); box(-0.35, 0.68, 0, 0.7, 0.1, 0.24, black); beam([0.4, 0.98, -0.32], [0.4, 0.98, 0.32], 0.02, black);
        // Седок: плащ и шлем
        skin([[-0.18, 0.74, 0.2, 0.24], [-0.16, 0.95, 0.17, 0.2], [-0.08, 1.22, 0.16, 0.22], [-0.03, 1.36, 0.06, 0.08]].map(([x, y, a, b]) => Array.from({ length: 9 }, (_, i) => { const t = -(i / 9) * 6.2832; return [x + Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff']);
        [-1, 1].forEach((s) => { turnLimb(skin, [[-0.04, 1.27, s * 0.2, 0.06], [0.18, 1.08, s * 0.27, 0.05], [0.38, 1, s * 0.26, 0.04]], 6, '#ffffff', 0); turnLimb(skin, [[-0.1, 0.78, s * 0.13, 0.09], [0.2, 0.66, s * 0.17, 0.07], [0.08, 0.32, s * 0.17, 0.05]], 6, '#22252c', 0); });
        turn(-0.01, 1.34, 0, [[0.09, 0], [0.13, 0.08], [0.125, 0.18], [0.07, 0.27], [0.001, 0.28]], 10, () => ['#d8d4c8']);
        lamp(0.66, 0.82, 0, 0.07); lamp(-0.72, 0.62, 0, 0.06, true);
    }
    return done();
}
export const STREET = { from: -64, to: 64 };
export function makeStreet(usual) {
    const rand = seededRandom(0xbe57);
    return ROADS.map(({ z, dir }) => {
        const long = STREET.to - STREET.from;
        const lane = { at: dir > 0 ? (s) => [STREET.from + s, z] : (s) => [STREET.to - s, z], turn: dir > 0 ? 0 : Math.PI, stop: 1e6, end: long, usual, full: usual, speed: 6 + rand() * 1.5, block: 1e6, phase: 0, cars: [], idle: [], wait: 0 };
        let s = long - rand() * 12;
        for (let k = 0; k < usual + 3; k += 1) {
            const u = rand();
            const kind = u < 0.36 ? 0 : u < 0.72 ? 1 : u < 0.82 ? 2 : 3;
            const car = { kind, long: RIDES[kind], s, v: lane.speed * 0.9, seed: rand(), brake: false, tint: rand() };
            (k < usual && s > 8 ? lane.cars : lane.idle).push(car);
            s -= Math.max((long / usual) * (0.55 + rand() * 0.7), 12);
        }
        return lane;
    });
}

// ─── Что приходит с факторами ───────────────────────────────────────────────

/** Скорая с синим маячком. */
export function ambulanceGeometry() {
    const { box, quad, skin, done } = packer();
    skin([[-2.4, 0.9, 0.35, 2.3], [-2.3, 0.95, 0.3, 2.4], [0.9, 0.95, 0.3, 2.4], [1.5, 0.93, 0.3, 1.9], [1.75, 0.9, 0.32, 1.2], [2.35, 0.84, 0.36, 1.05]].map(([x, a, b, c]) => ring(x, a, b, c, 14, 0.3)), () => ['#eef0ee']);
    quad([2.36, 0.5, 0.8], [2.36, 0.5, -0.8], [2.36, 1, -0.8], [2.36, 1, 0.8], '#c9ccd0'); quad([-2.41, 0.5, -0.8], [-2.41, 0.5, 0.8], [-2.41, 2.2, 0.8], [-2.41, 2.2, -0.8], '#dfe2e0');
    quad([1.74, 1.24, 0.8], [1.74, 1.24, -0.8], [1.44, 1.86, -0.78], [1.44, 1.86, 0.78], '#10161a');
    [-1, 1].forEach((s) => { const z = s * 0.965; const P = (x0, x1, y0, y1, c, g) => quad(...(s > 0 ? [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] : [[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]]), c, g); P(-2.2, 1.4, 1, 1.22, '#d8351f'); P(-1.2, -0.96, 1.4, 2.1, '#0d8a4a'); P(-1.43, -0.73, 1.63, 1.87, '#0d8a4a'); P(0.4, 1.2, 1.35, 1.95, '#10161a'); [-1.4, 1.4].forEach((x) => box(x, 0, s * 0.86, 0.7, 0.7, 0.2, '#0d0e0f')); });
    box(0.7, 2.38, 0.35, 0.3, 0.18, 0.5, '#3a7aff', -4); box(0.7, 2.38, -0.35, 0.3, 0.18, 0.5, '#ff3a2a', -4);
    [-1, 1].forEach((s) => { quad([2.38, 0.62, s * 0.6 + 0.14], [2.38, 0.62, s * 0.6 - 0.14], [2.38, 0.8, s * 0.6 - 0.14], [2.38, 0.8, s * 0.6 + 0.14], '#fff0cc', 6); });
    return done();
}
export const AMBULANCES = [[-13.4, 7.6, 0.35], [-6.4, 11.8, 0.05], [3.2, 12, 0]];

/** Палатки приёма, койки под навесом, ограждение. */
export function wardGeometry() {
    const { box, quad, beam, turn, done } = packer();
    const [cloth, shade] = ['#e6ebe4', '#c9d2cb'];
    [[4.4, -1.4], [10.6, 0.6], [5.6, 5.6]].forEach(([x, z], n) => {
        const [a, b] = [2.5, 1.9];
        const top = 2.9;
        const c = [[-a, b], [a, b], [a, -b], [-a, -b]].map(([p, q]) => [x + p, z + q]);
        c.forEach(([p, q]) => beam([p, 0, q], [p, 2.1, q], 0.04, '#7f8488'));
        // Боковые стенки, скаты, свет внутри
        [[1, 2], [2, 3], [3, 0]].forEach(([i, j]) => { quad([c[i][0], 0.05, c[i][1]], [c[j][0], 0.05, c[j][1]], [c[j][0], 2.1, c[j][1]], [c[i][0], 2.1, c[i][1]], shade, 41); });
        quad([x - a - 0.2, 2.05, z + b + 0.25], [x + a + 0.2, 2.05, z + b + 0.25], [x + a + 0.2, top, z], [x - a - 0.2, top, z], cloth, 41);
        quad([x + a + 0.2, 2.05, z - b - 0.25], [x - a - 0.2, 2.05, z - b - 0.25], [x - a - 0.2, top, z], [x + a + 0.2, top, z], cloth, 41);
        [[-1, 1], [1, 1]].forEach(([s]) => quad([x + s * a, 2.1, z + s * b], [x + s * a, 2.1, z - s * b], [x + s * a, top, z], [x + s * a, top, z], shade, 41));
        box(x, 1.95, z, 1.4, 0.08, 0.16, '#eafff4', 8);
        // Зелёный крест на скате
        const P = (u, v) => [x + u, mix(2.05, top, v) + 0.02, mix(z + b + 0.25, z, v) + 0.02];
        quad(P(-0.18, 0.2), P(0.18, 0.2), P(0.18, 0.8), P(-0.18, 0.8), '#0d8a4a'); quad(P(-0.62, 0.4), P(0.62, 0.4), P(0.62, 0.6), P(-0.62, 0.6), '#0d8a4a');
        [-1.4, 0, 1.4].forEach((d, k) => { box(x + d, 0.45, z - 0.3, 0.8, 0.1, 1.9, '#f0f2f0'); box(x + d, 0.55, z - 1.05, 0.6, 0.12, 0.35, '#ffffff'); [-0.8, 0.8].forEach((q) => box(x + d, 0, z - 0.3 + q, 0.7, 0.45, 0.05, '#8d9294')); if ((k + n) % 3 !== 1) { box(x + d, 0.56, z - 0.15, 0.62, 0.2, 1.25, ['#5a8fb0', '#7a9a8a'][k % 2]); turn(x + d, 0.68, z - 0.98, [[0.05, 0], [0.12, 0.07], [0.09, 0.17], [0.001, 0.2]], 8, () => ['#7d5033']); } });
    });
    // Ограждение поперёк площади
    for (let i = 0; i < 9; i += 1) { const x = -13.5 + i * 3.1; [0, 2.6].forEach((d) => beam([x + d, 0, 8.7], [x + d, 1.1, 8.7], 0.03, '#d8c23a')); [0.35, 0.72, 1.08].forEach((y) => beam([x, y, 8.7], [x + 2.6, y, 8.7], 0.022, '#d8c23a')); }
    return done();
}

/**
 * Дерево города, который забыли: воздушные корни и плотная крона. keep — остаётся
 * каждый keep-й лист, зато крупнее: крона той же густоты, но для дали.
 */
export function banyanGeometry(seed, detail, keep = 1) {
    const rand = seededRandom(seed * 911);
    const { beam, vert, done } = packer();
    const tips = [];
    const grow = (p, d, long, r, depth) => {
        const q = p.map((v, i) => v + d[i] * long);
        // Последних веточек за листвой не видно
        if (depth || keep < 3) beam(p, q, r, depth > 2 ? '#5d5244' : '#4c4438');
        if (depth < 3) tips.push(q);
        if (depth === 2 && rand() < 0.5) beam(q, [q[0] + (rand() - 0.5) * 0.4, 0, q[2] + (rand() - 0.5) * 0.4], 0.035, '#6b5f4e');
        if (!depth) return;
        for (let i = 0; i < 3; i += 1) {
            const a = rand() * 1.5 + i * 2.1;
            const n = [d[0] * 0.6 + Math.cos(a) * 0.85, d[1] * 0.5 + 0.2 + rand() * 0.2, d[2] * 0.6 + Math.sin(a) * 0.85];
            const l = Math.hypot(...n);
            grow(q, n.map((v) => v / l), long * (0.74 + rand() * 0.12), r * 0.6, depth - 1);
        }
    };
    grow([0, 0, 0], [0.04, 1, 0.02], 2.3, 0.42, detail ? 4 : 3);
    const c = new THREE.Color();
    const tones = ['#2f5a24', '#3f6f2a', '#4c8030', '#275022', '#5a8f36'].map((t) => new THREE.Color(t));
    const each = detail ? 26 : 14;
    tips.forEach((p) => {
        for (let i = 0; i < each; i += 1) {
            const v = new THREE.Vector3(rand() - 0.5, (rand() - 0.4) * 0.7, rand() - 0.5).normalize().multiplyScalar(0.3 + rand() ** 0.7 * 1.25);
            const at = [p[0] + v.x, p[1] + v.y, p[2] + v.z];
            const s = (detail ? 0.2 : 0.36) * (0.7 + rand() * 0.6) * Math.sqrt(keep) * (keep > 1 ? 0.94 : 1);
            const [a, t] = [rand() * 6.283, rand() * 1.2];
            const u = [Math.cos(a), Math.sin(t) * 0.4, Math.sin(a)];
            const w = [-Math.sin(a) * Math.cos(t), Math.sin(t) * 0.6, Math.cos(a) * Math.cos(t)];
            // Низ кроны темнее: свет приходит сверху
            c.copy(tones[Math.floor(rand() * 5)]).multiplyScalar(0.62 + 0.5 * Math.min(1, Math.max(0, (v.y + 0.8) / 1.6)) + rand() * 0.2);
            const n = new THREE.Vector3(v.x, Math.abs(v.y) + 0.5, v.z).normalize();
            const g = 60 + rand();
            if (i % keep) continue;
            [[-0.9, -0.5], [0.9, -0.5], [0.1, 1], [-0.9, -0.5], [0.1, 1], [-0.6, 0.5]].forEach(([x, y]) => vert(at.map((o, k) => o + (u[k] * x + w[k] * y) * s), n.toArray(), c, g));
        }
    });
    return done();
}
/** Где встанет лес: в трущобах, на путях, на площади. d — очередь. */
export function planForest() {
    const rand = seededRandom(0x9a7);
    const out = [];
    for (let i = 0; i < 210; i += 1) {
        const z = -30 - rand() ** 1.3 * 190;
        const x = 10 + (rand() - 0.5) * 2 * (62 - (z + 30) * 0.95);
        if (seaAt(x, z) > -6) continue;
        const k = 0.9 + rand() * 0.9;
        out.push({ p: [x, groundAt(x, z) - 0.2, z], s: [k, k * (0.9 + rand() * 0.3), k], r: rand() * 6, d: rand() });
    }
    [[-9, -11.6, 0.9], [18, -16.4, 1.1], [-30, -21, 1], [4, -21, 0.8], [-13.5, 6.4, 0.75], [11.8, 4.4, 0.7], [-1.6, -3, 0.62], [33, -11.5, 1]].forEach(([x, z, k], i) => out.push({ p: [x, 0, z], s: [k, k, k], r: i * 1.7, d: i / 9 }));
    return out;
}
/** Кварталам «Солидарности» — деревья между домами. */
export const planGardens = (plan) => { const rand = seededRandom(0x6a4); return plan.filter((b) => b.home).map((b) => { const [x, z] = [b.x + 6.9, b.z + 2 + rand() * 4.5]; const k = 0.42 + rand() * 0.24; return { p: [x, groundAt(x, z) - 0.1, z], s: [k, k, k], r: rand() * 6, d: rand() }; }); };

/** Вантовый мост через бухту: два пилона буквой А, веер вант, огни. */
export const BRIDGE = { a: [-430, -300], b: [34, -432], y: 17, pylons: [0.42, 0.72], tall: 104 };
export function bridgeGeometry(low) {
    const { beam, box, quad, done } = packer();
    const { a, b, y, pylons, tall } = BRIDGE;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const P = (s, h, off = 0) => [a[0] + ux * s - uz * off, h, a[1] + uz * s + ux * off];
    const tone = '#b9bdbf';
    beam(P(0, y), P(long, y), 1.1, '#9aa0a3');
    [-6.5, 6.5].forEach((o) => { beam(P(0, y + 0.8, o), P(long, y + 0.8, o), 0.5, tone); });
    quad(P(0, y + 1.2, 6.5), P(long, y + 1.2, 6.5), P(long, y + 1.2, -6.5), P(0, y + 1.2, -6.5), '#7f8588');
    for (let s = 0; s < long; s += 38) { if (pylons.some((k) => Math.abs(k * long - s) < 60)) continue; box(...P(s, SEA - 2), 3, y + 2, 3, '#9aa0a3'); }
    for (let s = 6; s < long; s += low ? 16 : 9) [-6.5, 6.5].forEach((o) => box(...P(s, y + 3, o), 0.7, 0.7, 0.7, '#ffc98a', 5));
    pylons.forEach((k) => {
        const s = k * long;
        [-1, 1].forEach((o) => { beam(P(s, SEA - 2, o * 10), P(s, y + 30, o * 11), 2, tone); beam(P(s, y + 30, o * 11), P(s, tall * 0.8, 0), 1.7, tone); });
        beam(P(s, tall * 0.76, 0), P(s, tall, 0), 1.9, tone);
        for (let i = 1; i <= (low ? 10 : 16); i += 1) { const d = i * (low ? 9.4 : 6); const top = tall * 0.8 + (i / 16) * tall * 0.17; [-1, 1].forEach((side) => [-6, 6].forEach((o) => beam(P(s, top, 0), P(s + side * d, y + 1, o), 0.13, '#dfe3e4', 0.12))); }
        box(...P(s, tall), 1.2, 1.2, 1.2, '#ff3a20', -6);
    });
    return done();
}

// ─── Свет ───────────────────────────────────────────────────────────────────

/** Площадь, на которую ложится карта света. */
export const LIT = { cx: 0, cz: 2, x: 100, z: 80 };
/** Огни кино и всё остальное лежат в двух картах: гаснут они порознь. */
export function glowTextures() {
    const on = (house, spots) => spots.map(([a, y, b, tone, power]) => { const [x, , z] = toWorld(house, [a, y, b]); return [x, z, y, tone, power]; });
    const cinema = [
        ...on(CINEMA, [[-4, 4, 2, '#ffc070', 26], [1.6, 4, 2.4, '#ffc070', 30], [7.4, 4, 2, '#ffc070', 26], [2.6, 9, 5, '#ff4f8a', 34], [-7.6, 7, 4, '#4fc4ff', 26]]),
        [SET.x, SET.z, 3, '#ffd0a0', 30], [SET.x - 3, SET.z + 0.6, 2.4, '#ff4fa0', 24], [SET.x + 3.4, SET.z - 0.4, 2.4, '#4fa4ff', 26],
    ];
    const town = [
        ...on(CLINIC, [[-5, 2.4, 2.4, '#d2f5e2', 7], [0, 2.4, 2.6, '#d2f5e2', 10], [5, 2.4, 2.4, '#d2f5e2', 7]]),
        [-9.8, 2.2, 2, '#ffb060', 16], [-13.6, 8.6, 7, '#ffc890', 24], [11.6, 9, 7, '#ffc890', 24], [-26, 19, 7, '#ffc890', 14], [24, 20, 7, '#ffc890', 14], [0, 22, 7, '#ffc890', 10],
        [-34, 12, 5, '#ffc890', 10], [36, 13, 5, '#ffc890', 10],
    ];
    return [cinema, town].map((list) => glowMap(list, LIT, 128, 104));
}
