import * as THREE from 'three';
import { FAR_LONG, mix, packer, ramp, ring, turnLimb } from './cityForms';
import { seededRandom } from './geo';
import { PLAIN, block, castShadows, circle, skylineOf, spin, wallsGeometry } from './massing';
import { fbm, noise2 } from './noise';

/**
 * Каир с крыши старого города: терраса на нуле, улицы — на GROUND ниже.
 * Единица — метр, даль сжата: за Нилом поля, кирпичные кварталы и плато с
 * пирамидами. Дома — «тела» из massing.js; shift у них — высота, на которой
 * дом обломится при «Варварстве».
 */
export const GROUND = -21;
export const EYE = [1.5, 11.5, 25];
/** Закат слева: грани пирамид делятся на огонь и тень. */
export const SUN = [-0.9, 0.29, -0.3];
export const DECK = { x0: -27, x1: 27, z0: -3, z1: 42 };
export const WATER = GROUND - 1.5;
/** На сколько падает Нил, когда верховья перекрыты. */
export const DROP = 3.7;
export const LAND = { x: -230, z: -330, size: 460 };

/** Берега: z ближнего и дальнего, остров с башней. */
export const nearBank = (x) => -97 + 4 * Math.sin(x * 0.021 + 0.7);
export const farBank = (x) => -232 + 13 * Math.sin(x * 0.0085 + 2);
export const ISLE = { x: 108, z: -168, a: 56, b: 21 };
/** Метры до берега: больше нуля — вода. */
export function riverAt(x, z) {
    const isle = (Math.hypot((x - ISLE.x) / ISLE.a, (z - ISLE.z) / ISLE.b) - 1) * ISLE.b;
    return Math.min(nearBank(x) - z, z - farBank(x), isle);
}

/** Пирамиды: место, полуширина основания, высота, поворот. Хуфу, Хафра, Менкаура и три малых. */
export const PLATEAU = GROUND + 15;
export const PYRAMIDS = [
    { x: 132, z: -590, half: 104, h: 134 },
    { x: -66, z: -650, half: 98, h: 128, cap: true },
    { x: -262, z: -700, half: 50, h: 62 },
    { x: -330, z: -668, half: 18, h: 22 }, { x: -372, z: -684, half: 17, h: 17 }, { x: 246, z: -520, half: 17, h: 20 },
].map((p) => ({ ...p, turn: 0.72 }));
export const SPHINX = { x: 30, z: -478 };
export const TOWER = { x: 106, z: -166, h: 88 };
export const STELE = { x: 6.6, z: 0.6, turn: -0.62, wide: 2.9, tall: 4.35 };
export const DANCER = { x: -4.6, z: 3.4 };
export const LOFT = { x: -15.5, z: 0.4 };

/** Земля без песка: русло, острова, плато. */
export function groundAt(x, z) {
    const d = riverAt(x, z);
    if (d > 0) return -1.6 * ramp(0, 2.5, d) - 1.2 * ramp(2, 9, d) - 4.4 * ramp(12, 40, d) * (0.45 + 0.75 * (fbm(x * 0.017, z * 0.03, 3, 41) * 0.5 + 0.5));
    const up = ramp(-414, -438, z) * (PLATEAU - GROUND);
    return up + ramp(-430, -760, z) * (fbm(x * 0.006, z * 0.008, 4, 9) * 16 + 6) * ramp(0.7, 1.6, Math.min(...PYRAMIDS.map((p) => Math.hypot(x - p.x, z - p.z) / (p.half * 1.3))));
}

/** Сколько песка наметёт «Песок забвения». */
export function sandAt(x, z) {
    if (riverAt(x, z) > -1) return riverAt(x, z) > 0 ? 0.8 : 1;
    let y = ramp(-250, -440, z) * (5 + fbm(x * 0.012, z * 0.016, 3, 77) * 9 + 8 * Math.max(0, fbm(x * 0.03, z * 0.02, 2, 5)));
    if (z > nearBank(x)) y = 2.4 + 3.2 * Math.max(0, fbm(x * 0.05, z * 0.05, 3, 15) + 0.4);
    PYRAMIDS.forEach((p) => {
        // С наветренной стороны гора песка пологая, с подветренной — круче
        const [dx, dz] = [x - p.x, z - p.z];
        const r = Math.hypot(dx * (dx < 0 ? 0.8 : 1.15), dz) / p.half;
        y = Math.max(y, p.h * 0.74 * (1 - ramp(0.1, 1.9, r)) * (0.9 + 0.2 * noise2(x * 0.03, z * 0.03, 6)));
    });
    y = Math.max(y, 13.5 * (1 - ramp(8, 62, Math.hypot(x - SPHINX.x, (z - SPHINX.z + 16) * 0.8))));
    return y;
}

// ─── План города ────────────────────────────────────────────────────────────

/** Виды стен: штукатурка, голый кирпич в бетонном каркасе, полосатый камень, резной купол, балконы, сырец. */
export const [PLASTER, BRICK, ABLAQ, CARVED, BALCONY, MUD] = [0, 1, 2, 3, 4, 5];
/** Дом не ломается. */
export const WHOLE = 999;

const PAINTS = ['#c9a87c', '#d8bd94', '#b89468', '#cbb08a', '#a98a66', '#d6c3a0', '#bfa07a'];
const CLAY = ['#9a6d54', '#8f6049', '#a67c61', '#87634f'];

/** Мечеть: куб с порталом, резной купол и минарет из четырёх ярусов. */
function mosque(put, { x, z, turn, size, dome, minaret, side, tone, seed }) {
    const Y = (v) => GROUND + v;
    const h = size * 0.62;
    const at = (a, b) => { const [[p, q]] = spin([[a, b]], turn); return [x + p, z + q]; };
    const rings = (list, sides, spun = turn) => list.map(([r, y]) => ({ y: Y(y), pts: circle(sides, r, r, spun) }));
    put({ x, z, rings: [0, h].map((y) => ({ y: Y(y), pts: spin(block(size * 0.62, size * 0.5), turn) })), style: ABLAQ, tone, seed, shift: h * 0.8, sacred: true });
    // Зубцы-лилии по краю крыши
    for (let k = -5; k <= 5; k += 1) [-1, 1].forEach((s) => { const [px, pz] = at((k / 5) * size * 0.58, s * size * 0.48); put({ x: px, z: pz, rings: [[h, 0.8], [h + 1.4, 0.8], [h + 2.3, 0.08]].map(([y, r]) => ({ y: Y(y), pts: spin(block(r, 0.25), turn) })), style: PLAIN, tone, seed, shift: h * 0.5, sacred: true }); });
    const [dx, dz] = at(-side * size * 0.2, 0);
    // Барабан и купол со стрельчатым верхом
    put({ x: dx, z: dz, rings: rings([[dome * 1.12, h - 0.4], [dome * 1.12, h + 2], [dome, h + 3.4]], 8), style: ABLAQ, tone, seed, shift: h + 9, sacred: true });
    put({ x: dx, z: dz, rings: rings([[dome * 0.98, h + 3.4], [dome * 0.98, h + 6]], 28), style: ABLAQ, tone, seed, smooth: true, shift: h + 9, sacred: true });
    const cup = Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [dome * (t < 0.12 ? 1 + t * 0.35 : Math.max(0.012, 1.04 * Math.cos(((t - 0.12) / 0.88) * Math.PI * 0.5) ** 0.82)), h + 6 + dome * 1.5 * t ** 1.06]; });
    put({ x: dx, z: dz, rings: rings(cup, 40), style: CARVED, tone, seed, smooth: true, round: true, shift: dome * 0.85, sacred: true });
    put({ x: dx, z: dz, rings: rings([[0.16, h + 5.9 + dome * 1.5], [0.42, h + 6.6 + dome * 1.5], [0.12, h + 7.1 + dome * 1.5], [0.3, h + 7.7 + dome * 1.5], [0.04, h + 9.6 + dome * 1.5]], 8), style: PLAIN, tone: '#c9a14a', seed, smooth: true, round: true, shift: -40, sacred: true });
    // Минарет: квадрат, восьмигранник, круг, «луковица». Балконы на сталактитах
    const [mx, mz] = at(side * size * 0.48, size * 0.3);
    const k = minaret / 44;
    const lift = (y) => y * k;
    put({ x: mx, z: mz, rings: [0, 21].map((y) => ({ y: Y(lift(y)), pts: spin(block(2.3 * k, 2.3 * k), turn) })), style: ABLAQ, tone, seed, shift: WHOLE, sacred: true });
    const tiers = [
        [[[2.2, 21], [3.3, 22.6], [3.3, 23.5]], 8, PLAIN], [[[2, 23.5], [2, 32]], 8, ABLAQ],
        [[[1.9, 32], [2.8, 33.4], [2.8, 34.2]], 12, PLAIN], [[[1.45, 34.2], [1.35, 39]], 12, CARVED],
        [[[1.4, 39], [2.05, 40], [2.05, 40.5], [0.75, 40.6], [0.7, 42], [1.15, 43.4], [1, 44.6], [0.3, 46], [0.12, 47.6]], 12, PLAIN],
    ];
    tiers.forEach(([list, sides, style]) => put({ x: mx, z: mz, rings: rings(list.map(([r, y]) => [r * k, lift(y)]), sides), style, tone, seed, smooth: sides > 8, round: style === PLAIN, shift: lift(29) - lift(list[0][1]), sacred: true }));
}

export function planCity() {
    const rand = seededRandom(0xca170);
    const out = [];
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const put = (b) => {
        const body = { seed: Math.floor(rand() * 900) + 1, shift: WHOLE, smooth: false, ...b };
        // Излом выше крыши — значит, тело цело
        if (body.shift >= body.rings[body.rings.length - 1].y - body.rings[0].y) body.shift = WHOLE;
        out.push(body);
    };
    mosque(put, { x: 41, z: -52, turn: 0.24, size: 23, dome: 7, minaret: 45, side: -1, tone: '#d3ab7c', seed: 41 });
    mosque(put, { x: -47, z: -66, turn: -0.3, size: 20, dome: 5.6, minaret: 40, side: 1, tone: '#cda57a', seed: 83 });
    mosque(put, { x: -112, z: -44, turn: 0.1, size: 18, dome: 5, minaret: 36, side: -1, tone: '#d8b489', seed: 17 });
    mosque(put, { x: 108, z: -72, turn: -0.15, size: 17, dome: 4.6, minaret: 34, side: 1, tone: '#c99f73', seed: 62 });
    const free = (x, z, r) => !out.some((b) => b.sacred && Math.hypot(b.x - x, b.z - z) < r + (b.rings[0].pts.reduce((m, p) => Math.max(m, Math.hypot(...p)), 0)));

    // Старый город: кривые переулки, крыши под террасой
    for (let gx = -200; gx <= 215; gx += 12.5) for (let gz = -14; gz > -92; gz -= 12.2) {
        const [x, z] = [gx + (rand() - 0.5) * 3 + (Math.round(gz / 12.2) % 2) * 5, gz + (rand() - 0.5) * 2.4];
        const [a, b] = [4 + rand() * 1.5, 3.9 + rand() * 1.3];
        if (z - b < Math.max(nearBank(x) + 9, ROAD.z + 4.6) || !free(x, z, 5)) continue;
        const turn = fbm(x * 0.013, z * 0.02, 2, 3) * 0.55 + (rand() - 0.5) * 0.08;
        const h = (z > -30 ? 11.5 : z > -64 ? 9 : 7.5) + rand() * (z > -64 ? 6 : 2.6);
        const style = rand() < 0.56 ? PLASTER : BRICK;
        const tone = pick(style === BRICK ? CLAY : PAINTS);
        const cut = rand() < 0.45 ? h * (0.35 + rand() * 0.45) : WHOLE;
        const seed = Math.floor(rand() * 900) + 1;
        put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(a, b), turn) })), style, tone, shift: cut, seed, old: true, turn, a, b, h });
        // Недостроенный этаж: в Каире дом растёт вместе с семьёй
        if (rand() < 0.34) { const [[dx, dz]] = spin([[a * 0.3 * (rand() > 0.5 ? 1 : -1), 0]], turn); put({ x: x + dx, z: z + dz, rings: [h, h + 2.9].map((y) => ({ y: GROUND + y, pts: spin(block(a * 0.62, b * 0.9), turn) })), style: BRICK, tone: pick(CLAY), shift: cut === WHOLE ? WHOLE : -40, seed, upper: true }); }
    }
    // Остров: современные дома среди зелени
    for (let i = 0; i < 9; i += 1) { const [x, z] = [ISLE.x - 40 + i * 10 + rand() * 3, ISLE.z - 5 + rand() * 12]; if (Math.hypot(x - TOWER.x, z - TOWER.z) < 13 || riverAt(x, z) > -9) continue; const h = 13 + rand() * 13; put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(4.2, 3.6), rand() * 0.3) })), style: BALCONY, tone: pick(PAINTS), shift: rand() < 0.5 ? h * 0.6 : WHOLE }); }
    // За Нилом: деревни в полях, потом стена кирпичных кварталов у самого плато
    for (let i = 0; i < 74; i += 1) { const x = -420 + rand() * 900; const z = farBank(x) - 14 - rand() * 92; const h = 4 + rand() * 4; if (out.some((b) => Math.hypot(b.x - x, b.z - z) < 12)) continue; put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(4 + rand() * 0.01, 3.4), rand() * 0.6) })), style: MUD, tone: pick(PAINTS) }); }
    for (let gx = -470; gx <= 560; gx += 17) for (let gz = -352; gz > -412; gz -= 17) {
        const [x, z] = [gx + (rand() - 0.5) * 7, gz + (rand() - 0.5) * 6];
        // Просвет, чтобы сфинкс был виден целиком
        const low = Math.abs(x - 27) < 34;
        const h = low ? 6 + rand() * 3 : 11 + rand() * 13;
        put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(5.4 + rand() * 0.01, 5.2), 0.2 + (rand() - 0.5) * 0.2) })), style: rand() < 0.72 ? BRICK : BALCONY, tone: pick(rand() < 0.75 ? CLAY : PAINTS), shift: rand() < 0.35 ? h * 0.55 : WHOLE });
    }
    return out;
}

export const cityGeometry = wallsGeometry;
/** Контур для отражений: вид с середины реки, вместе с пирамидами. */
export const outlineTexture = (plan) => skylineOf([...plan, ...PYRAMIDS.map((p) => ({ x: p.x, z: p.z, tone: '#b98b5c', rings: Array.from({ length: 12 }, (_, i) => ({ y: PLATEAU + (p.h * i) / 11, pts: spin(block(p.half, p.half), p.turn, 1.001 - i / 11) })) })), { x: TOWER.x, z: TOWER.z, tone: '#cdbb9d', rings: [0, 0.5, 1].map((t) => ({ y: GROUND + TOWER.h * t, pts: circle(8, 4) })) }], { x: 10, y: WATER, z: -165 });

/** Карта земли: R — тени домов, B — вытоптанные места у стен. */
export function drawLand(ctx, size, plan) {
    const k = size / LAND.size;
    const X = (x) => (x - LAND.x) * k;
    const Z = (z) => (z - LAND.z) * k;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighten';
    castShadows(ctx, plan.filter((b) => b.z > LAND.z - 60), { X, Z, sun: SUN, ground: GROUND, style: '#ff0000' });
    ctx.fillStyle = '#0000ff';
    plan.forEach((b) => { if (b.rings[0].y > GROUND + 1) return; ctx.beginPath(); ctx.arc(X(b.x), Z(b.z), 8 * k, 0, 7); ctx.fill(); });
}

/** Земля полосами: старый город, русло, поля, плато. aRise — песок забвения, aSandy — нормаль с ним. */
export function landGeometry(detail) {
    const nx = detail ? 170 : 110;
    const bands = detail ? [10, 44, 26, 70] : [6, 30, 14, 46];
    const X = (u) => { const s = u * 2 - 1; return 20 + Math.sign(s) * (Math.abs(s) * 230 + Math.abs(s) ** 3 * 620); };
    const lines = [];
    bands.forEach((n, k) => { for (let j = k ? 1 : 0; j <= n; j += 1) lines.push([k, j / n]); });
    const Z = (x, [k, t]) => {
        const stops = [-1, nearBank(x) + 0.6, farBank(x) - 0.6, -412, -1120];
        return mix(stops[k], stops[k + 1], k === 3 ? t ** 1.15 : t);
    };
    const P = (i, j) => { const x = X(i / nx); return [x, Z(x, lines[j])]; };
    const [position, normal, rise, sandy, index] = [[], [], [], [], []];
    const tilt = (f, x, z) => { const e = 1.2; const n = new THREE.Vector3(f(x - e, z) - f(x + e, z), 2 * e, f(x, z - e) - f(x, z + e)).normalize(); return [n.x, n.y, n.z]; };
    for (let j = 0; j < lines.length; j += 1) for (let i = 0; i <= nx; i += 1) {
        const [x, z] = P(i, j);
        position.push(x, groundAt(x, z), z);
        normal.push(...tilt(groundAt, x, z));
        rise.push(sandAt(x, z));
        sandy.push(...tilt((a, b) => groundAt(a, b) + sandAt(a, b), x, z));
        if (j && i) { const [a, b, c, d] = [(j - 1) * (nx + 1) + i - 1, (j - 1) * (nx + 1) + i, j * (nx + 1) + i, j * (nx + 1) + i - 1]; index.push(a, b, c, a, c, d); }
    }
    const geo = new THREE.BufferGeometry();
    [['position', position, 3], ['normal', normal, 3], ['aRise', rise, 1], ['aSandy', sandy, 3]].forEach(([name, d, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(d, n)));
    geo.setIndex(index);
    return geo;
}

// ─── Памятники ──────────────────────────────────────────────────────────────

/** Все пирамиды сразу. Ребро выщерблено, грани плоские: кладку рисует шейдер. */
export function pyramidsGeometry() {
    const { quad, done } = packer();
    PYRAMIDS.forEach((p, n) => {
        const rows = p.h > 40 ? 34 : 10;
        const at = (j, k) => {
            const t = j / rows;
            const cap = p.cap && t > 0.78 ? 0.018 : 0;
            const chip = cap ? 0 : (noise2(j * 1.7, k * 3.1, 21 + n) - 0.5) * 0.02 * (1 - t);
            const r = p.half * Math.max(0.004, 1 - t * 0.985 + cap + chip);
            // k: углы и середины сторон, середина чуть вогнута
            const [cx, cz] = [[1, -1], [1.0, 0], [1, 1], [0, 1.0], [-1, 1], [-1.0, 0], [-1, -1], [0, -1.0]][k % 8];
            const [[x, z]] = spin([[cx * r, cz * r]], p.turn);
            return [p.x + x, PLATEAU - 3 + (p.h + 3) * t, p.z + z];
        };
        for (let j = 0; j < rows; j += 1) for (let k = 0; k < 8; k += 1) quad(at(j, k + 1), at(j, k), at(j + 1, k), at(j + 1, k + 1), p.cap && j / rows >= 0.78 ? '#d9c4a0' : '#c39a68');
    });
    return done();
}

/** Сфинкс лицом к городу (вдоль +x до поворота): лапы, грудь, голова в платке. */
export function sphinxGeometry() {
    const { skin, box, quad, done } = packer();
    const [stone, worn, face] = ['#c29a69', '#ab8456', '#cfa878'];
    const body = [[-36, 1.6, 6], [-34, 4.6, 9.5], [-24, 5.4, 11.5], [-10, 5, 10.8], [4, 5, 11.6], [11, 5.2, 13], [15, 4.4, 12.4], [17, 2.6, 9]].map(([x, a, y]) => ring(x, a, -1, y, 14, 0.62));
    skin(body, (j, i) => [(i + j) % 3 ? stone : worn]);
    [-1, 1].forEach((s) => {
        skin([[8, 1.7, 4.4], [20, 1.7, 3.8], [33, 1.8, 3.4], [36.5, 1.4, 2.6]].map(([x, a, y]) => ring(x, a, -1, y, 10, 0.45).map(([p, q, r]) => [p, q, r + s * 4])), () => [worn]);
        quad(...[[36.5, -1, s * 4 + 1.4], [36.5, -1, s * 4 - 1.4], [36.5, 2.6, s * 4 - 1.2], [36.5, 2.6, s * 4 + 1.2]], stone);
        skin([[-33, 1.6, 6], [-20, 2.4, 7.4], [-14, 1, 4]].map(([x, a, y]) => ring(x, a, -1, y, 8, 0.6).map(([p, q, r]) => [p, q, r + s * 5]))
            , () => [worn]);
    });
    // Грудь между лапами, потом платок: крылья расходятся к плечам
    skin([[-1, 5.6, 5.6], [5, 5.2, 5.4], [9.5, 4.2, 4.6], [11.5, 3, 3.6]].map(([y, a, b]) => Array.from({ length: 16 }, (_, i) => { const t = -(i / 16) * Math.PI * 2; return [12.4 + Math.cos(t) * a, y, Math.sin(t) * b]; })), (j, i) => [(i + j) % 3 ? stone : worn]);
    skin([[9, 3.4, 5.4], [11.2, 4.2, 6.3], [14.5, 4.2, 5.4], [17.4, 3.6, 4.1], [19.4, 2.8, 2.9], [20.3, 0.2, 0.2]].map(([y, a, b]) => Array.from({ length: 16 }, (_, i) => { const t = -(i / 16) * Math.PI * 2; return [10.8 + Math.cos(t) * a * (Math.cos(t) > 0 ? 0.72 : 1), y, Math.sin(t) * b]; })), (j) => [j % 2 ? stone : worn]);
    skin([[12.2, 1.2, 1.3], [13.2, 2.2, 2.2], [15.4, 2.5, 2.35], [17.8, 2.2, 2.3], [18.6, 1, 1.4]].map(([y, a, b]) => Array.from({ length: 14 }, (_, i) => { const t = -(i / 14) * Math.PI * 2; return [12 + Math.cos(t) * a, y, Math.sin(t) * b]; })), () => [face]);
    [-1, 1].forEach((s) => box(14.1, 16, s * 1, 0.5, 0.5, 1, '#6d4f31'));
    box(14.4, 13.9, 0, 0.4, 0.35, 1.5, '#7c5a38');
    return done();
}

/** Каирская башня: бетонная решётка, раскрытая наверху, как лотос. */
export function latticeGeometry() {
    const { beam, turn, done } = packer();
    const h = TOWER.h;
    const tone = '#d2bd9a';
    const wide = (t) => mix(5.6, 3.9, ramp(0, 0.6, t)) + 2.2 * ramp(0.8, 1, t);
    const n = 10;
    const rows = 15;
    const at = (i, j) => { const t = j / rows; const a = ((i + (j % 2) * 0.5) / n) * Math.PI * 2; return [Math.cos(a) * wide(t), h * 0.86 * t, Math.sin(a) * wide(t)]; };
    for (let j = 0; j < rows; j += 1) for (let i = 0; i < n; i += 1) [0, 1].forEach((s) => beam(at(i, j), at(j % 2 ? i + s : i - s, j + 1), 0.27, tone));
    turn(0, 0, 0, [[2.6, 0], [2.4, h * 0.86], [5.4, h * 0.87], [5.4, h * 0.9], [4.2, h * 0.905], [4.2, h * 0.94], [2, h * 0.945], [1.6, h], [0.25, h + 1], [0.08, h + 14]], 16, () => ['#a48f70']);
    turn(0, -1, 0, [[11, 0], [11, 4], [7, 4.6], [0.1, 4.8]], 20, () => ['#bfa988']);
    return done();
}

// ─── Крыши ──────────────────────────────────────────────────────────────────

/** Каркас голубятни: столбы, полки-клети, лестница. */
function loft({ box, beam }, x, y, z, k) {
    const woods = ['#8a5a34', '#a87142', '#6f8a8f', '#b04a34'];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => beam([x + a * 1.5 * k, y, z + b * 1.5 * k], [x + a * 1.35 * k, y + 6.4 * k, z + b * 1.35 * k], 0.09 * k, woods[0]));
    [2.1, 3.6, 5.1].forEach((h, j) => {
        box(x, y + h * k, z, 3.3 * k, 0.1 * k, 3.3 * k, woods[1]);
        for (let i = -3; i <= 3; i += 1) { [-1, 1].forEach((s) => { box(x + i * 0.45 * k, y + (h + 0.1) * k, z + s * 1.45 * k, 0.05 * k, 1.05 * k, 0.05 * k, woods[(i + j + 6) % 4]); box(x + s * 1.45 * k, y + (h + 0.1) * k, z + i * 0.45 * k, 0.05 * k, 1.05 * k, 0.05 * k, woods[(i + j + 5) % 4]); }); }
        box(x, y + (h + 0.1) * k, z - 0.2 * k, 2.5 * k, 0.95 * k, 2 * k, woods[(j + 2) % 4]);
    });
    box(x, y + 6.4 * k, z, 3.6 * k, 0.12 * k, 3.6 * k, woods[1]);
    [[-1.2, 0.3], [0.9, -0.8], [0.2, 1.1]].forEach(([a, b]) => beam([x + a * k, y + 6.4 * k, z + b * k], [x + a * k, y + 8.2 * k, z + b * k], 0.03 * k, woods[0]));
    [-0.3, 0.3].forEach((s) => beam([x + s * k, y, z + 2.9 * k], [x + s * k, y + 5.2 * k, z + 1.6 * k], 0.045 * k, woods[1]));
    for (let i = 1; i < 11; i += 1) { const t = i / 11; beam([x - 0.3 * k, y + 5.2 * k * t, z + mix(2.9, 1.6, t) * k], [x + 0.3 * k, y + 5.2 * k * t, z + mix(2.9, 1.6, t) * k], 0.03 * k, woods[1]); }
}

/** Жизнь на крышах: тарелки, баки, бельё, голубятни, будки, ветроловы. */
export function roofsGeometry(plan, low) {
    const tools = packer();
    const { box, quad, turn, skin, beam, done } = tools;
    const rand = seededRandom(0x200f);
    const cloths = ['#e8e0d0', '#b5432f', '#3f6f9a', '#e0b04a', '#5a8a6a', '#d9d2c4', '#7a4a6a'];
    plan.filter((b) => b.old).forEach((b, n) => {
        if (low && b.z < -62) return;
        const y = GROUND + b.h;
        const at = (u, v) => { const [[p, q]] = spin([[u * b.a, v * b.b]], b.turn); return [b.x + p, b.z + q]; };
        // Парапет
        const rim = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(u, v));
        const inner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(u * 0.94, v * 0.94));
        const wall = new THREE.Color(b.tone).multiplyScalar(0.92);
        rim.forEach((p, i) => { const [q, r, s] = [rim[(i + 1) % 4], inner[(i + 1) % 4], inner[i]]; const t = y + 0.8; quad([q[0], y, q[1]], [p[0], y, p[1]], [p[0], t, p[1]], [q[0], t, q[1]], wall); quad([p[0], t, p[1]], [s[0], t, s[1]], [r[0], t, r[1]], [q[0], t, q[1]], wall); quad([s[0], y, s[1]], [r[0], y, r[1]], [r[0], t, r[1]], [s[0], t, s[1]], wall); });
        const busy = rand();
        const [sx, sz] = at((rand() - 0.5) * 1.1, -0.45 + rand() * 0.3);
        if (busy < 0.55) { box(sx, y, sz, 2.3, 2.3, 2.1, wall); box(sx, y, sz + 1.07, 0.85, 1.8, 0.04, '#3f5d58'); }
        // Тарелки смотрят на один спутник
        for (let i = 0; i < 1 + Math.floor(rand() * 3); i += 1) {
            const [x, z] = at((rand() - 0.5) * 1.6, (rand() - 0.2) * 1.4);
            const r = 0.5 + rand() * 0.35;
            const n1 = new THREE.Vector3(-0.35, 0.62, 0.7).normalize();
            const u1 = new THREE.Vector3(0, 1, 0).cross(n1).normalize();
            const v1 = n1.clone().cross(u1);
            const hoop = (k, d) => Array.from({ length: 12 }, (_, q) => { const t = (q / 12) * Math.PI * 2; return [0, 1, 2].map((c) => [x, y + 1.1, z][c] + (u1.getComponent(c) * Math.cos(t) + v1.getComponent(c) * Math.sin(t)) * r * k + n1.getComponent(c) * d); });
            skin([hoop(1, 0.2 * r), hoop(0.6, 0.06 * r), hoop(0.02, 0)], () => ['#d5d0c4']);
            skin([hoop(0.02, -0.03), hoop(0.6, 0.02 * r), hoop(1, 0.2 * r)], () => ['#a39a88']);
            beam([x, y, z], [x, y + 1.1, z], 0.04, '#77706a');
        }
        if (busy > 0.3) { const [x, z] = at(0.62, 0.5 - rand()); [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]].forEach(([p, q]) => box(x + p, y, z + q, 0.08, 1, 0.08, '#6b5a48')); turn(x, y + 1, z, [[0.62, 0], [0.66, 0.1], [0.62, 1.1], [0.2, 1.35], [0.01, 1.36]], 12, () => [['#3f6f9a', '#c9c2b2', '#35393c'][n % 3]]); }
        if (busy > 0.42 && b.z > -66) {
            // Бельё на верёвке
            const [p, q] = [at(-0.85, 0.75), at(0.85, 0.6)];
            [p, q].forEach(([x, z]) => beam([x, y, z], [x, y + 2.1, z], 0.04, '#6b5a48'));
            beam([p[0], y + 2, p[1]], [q[0], y + 2, q[1]], 0.012, '#d8d2c6');
            for (let i = 0; i < 6; i += 1) { const t = 0.08 + i * 0.145; const w = 0.09 + rand() * 0.035; const drop = 0.7 + rand() * 0.8; const L = (s, h) => [mix(p[0], q[0], s), y + 2 - h, mix(p[1], q[1], s)]; quad(L(t, drop), L(t + w, drop), L(t + w, 0), L(t, 0), cloths[(n + i * 3) % 7], 45); }
        }
        if (n % 9 === 4) { const [x, z] = at(0, 0); loft(tools, x, y, z, 0.8); }
        // Ветролов: наклонный короб к северу
        if (n % 7 === 2) { const [x, z] = at(-0.4, 0.1); box(x, y, z, 1.9, 1.5, 1.7, wall); quad([x - 0.95, y + 1.5, z + 0.85], [x + 0.95, y + 1.5, z + 0.85], [x + 0.95, y + 3, z - 0.85], [x - 0.95, y + 3, z - 0.85], '#a5805a'); [-1, 1].forEach((s) => { const e = [[x + s * 0.95, y + 1.5, z + 0.85], [x + s * 0.95, y + 1.5, z - 0.85], [x + s * 0.95, y + 3, z - 0.85]]; quad(...(s > 0 ? [e[0], e[1], e[2], e[2]] : [e[1], e[0], e[2], e[2]]), wall); }); }
        for (let i = 0; i < 3; i += 1) { const [x, z] = at((rand() - 0.5) * 1.7, (rand() - 0.5) * 1.7); box(x, y, z, 0.3 + rand() * 0.9, 0.2 + rand() * 0.5, 0.3 + rand() * 0.6, ['#7a6a58', '#8d5a3c', '#5e6a66', '#b59a72'][i + (n % 2)]); }
    });
    return done();
}

// ─── Терраса ────────────────────────────────────────────────────────────────

/** Ковры: середина, полуразмеры, поворот. Узор рисует шейдер пола. */
export const CARPETS = [[DANCER.x, DANCER.z, 3.1, 3.1, 0], [-11.2, 6.2, 1.7, 2.7, 0.35], [2.2, 7.2, 2.6, 1.6, -0.18], [14.6, 6.4, 3, 2, 0.06]];
/** Фонари на верёвках: [x, y, z]. */
export const LANTERNS = [];
const ROPES = [[[-15.2, 6.2, 0.4], [6.4, 6, -1.6]], [[-15.2, 6.2, 0.4], [10.6, 4.6, 11.6]], [[6.4, 6, -1.6], [19.4, 4.2, 3.2]]];
ROPES.forEach(([a, b], r) => { const n = [9, 8, 5][r]; for (let i = 1; i < n; i += 1) { const t = i / n; LANTERNS.push([mix(a[0], b[0], t), mix(a[1], b[1], t) - Math.sin(t * Math.PI) * 1.5, mix(a[2], b[2], t)]); } });

export function deckGeometry() {
    const { quad, box, done } = packer();
    const { x0, x1, z0, z1 } = DECK;
    quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], '#ffffff');
    quad([x0, GROUND, z0], [x0, GROUND, z1], [x0, 0, z1], [x0, 0, z0], '#ffffff');
    quad([x1, GROUND, z1], [x1, GROUND, z0], [x1, 0, z0], [x1, 0, z1], '#ffffff');
    quad([x1, GROUND, z0], [x0, GROUND, z0], [x0, 0, z0], [x1, 0, z0], '#ffffff');
    // Ступень у парапета
    box(0, 0, z0 + 0.7, x1 - x0, 0.16, 0.7, '#ffffff');
    return done();
}

export function terraceGeometry() {
    const tools = packer();
    const { box, quad, turn, skin, beam, done } = tools;
    const { x0, x1, z0 } = DECK;
    const [stone, wood, brass] = ['#c7a679', '#6e4427', '#b98a3c'];
    // Парапет с восьмигранными просветами
    box(0, 0.62, z0 + 0.15, x1 - x0, 0.2, 0.42, stone);
    for (let x = x0 + 0.3; x < x1; x += 0.95) { box(x, 0, z0 + 0.15, 0.32, 0.62, 0.3, stone); box(x + 0.475, 0.22, z0 + 0.15, 0.2, 0.2, 0.16, stone); beam([x + 0.16, 0.04, z0 + 0.15], [x + 0.79, 0.6, z0 + 0.15], 0.045, stone); beam([x + 0.79, 0.04, z0 + 0.15], [x + 0.16, 0.6, z0 + 0.15], 0.045, stone); }
    [x0, -9, 11, x1].forEach((x) => { box(x, 0, z0 + 0.15, 0.7, 1.05, 0.6, stone); turn(x, 1.05, z0 + 0.15, [[0.3, 0], [0.34, 0.12], [0.2, 0.42], [0.01, 0.62]], 10, () => [stone]); });
    loft(tools, LOFT.x, 0, LOFT.z, 1);
    // Верёвки с фонарями; столб для дальнего конца
    beam([10.6, 0, 11.6], [10.6, 4.7, 11.6], 0.06, wood);
    beam([6.4, 0, -1.6], [6.4, 6.1, -1.6], 0.07, wood);
    ROPES.forEach(([a, b]) => { for (let i = 0; i < 16; i += 1) { const P = (t) => [mix(a[0], b[0], t), mix(a[1], b[1], t) - Math.sin(t * Math.PI) * 1.5, mix(a[2], b[2], t)]; beam(P(i / 16), P((i + 1) / 16), 0.014, '#3a2a1c'); } });
    LANTERNS.forEach(([x, y, z], i) => {
        const glass = ['#ffb24a', '#ff6a3a', '#5fd0b0', '#ffd27a', '#6aa8ff'][i % 5];
        beam([x, y, z], [x, y - 0.16, z], 0.012, brass);
        turn(x, y - 0.3, z, [[0.17, 0], [0.12, 0.06], [0.02, 0.15]], 6, () => [brass]);
        turn(x, y - 0.72, z, [[0.1, 0], [0.16, 0.1], [0.17, 0.32], [0.13, 0.42]], 6, () => [glass, 0.85]);
        turn(x, y - 0.8, z, [[0.02, 0], [0.13, 0.04], [0.1, 0.08]], 6, () => [brass]);
    });
    // Навес из полосатой хаямии справа
    const [ax, az, aw, ad] = [15.6, 6.4, 7.6, 6.6];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v]) => beam([ax + u * aw / 2, 0, az + v * ad / 2], [ax + u * aw / 2, v > 0 ? 3.1 : 3.7, az + v * ad / 2], 0.06, wood));
    const stripes = ['#a5281f', '#ead9b4', '#1f4f7a', '#ead9b4'];
    for (let i = 0; i < 20; i += 1) for (let j = 0; j < 6; j += 1) {
        const at = (u, v) => [ax + (u - 0.5) * aw, mix(3.72, 3.12, v) - 0.34 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI), az + (v - 0.5) * ad];
        quad(at(i / 20, (j + 1) / 6), at((i + 1) / 20, (j + 1) / 6), at((i + 1) / 20, j / 6), at(i / 20, j / 6), stripes[i % 4], 41);
        if (j === 5) { const [p, q] = [at(i / 20, 1), at((i + 1) / 20, 1)]; quad([p[0], p[1] - 0.45, p[2]], [q[0], q[1] - 0.45, q[2]], q, p, stripes[i % 4], 45); }
    }
    // Лавки с подушками, медные столики, чай
    const cushion = (x, y, z, w, d, tone) => skin([[0, 0.8], [0.08, 1], [0.2, 1], [0.27, 0.82], [0.3, 0.02]].map(([h, k]) => [[1, -1], [1, 1], [-1, 1], [-1, -1]].flatMap(([p, q], i, all) => { const [r, s] = all[(i + 1) % 4]; return [0, 0.5].map((t) => [x + mix(p, r, t) * w * k * (t ? 1.03 : 0.92), y + h, z + mix(q, s, t) * d * k * (t ? 1.03 : 0.92)]); })), () => [tone]);
    [[15.6, 9.1, 3.2, 0.5], [12.4, 6.6, 0.5, 2]].forEach(([x, z, w, d]) => { box(x, 0, z, w * 2, 0.34, d * 2, wood); box(x, 0.34, z, w * 1.96, 0.12, d * 1.96, '#8f2f26'); });
    [[13.6, 9.2], [15.2, 9.2], [16.9, 9.2], [18.2, 9.2]].forEach(([x, z], i) => cushion(x, 0.46, z, 0.36, 0.3, ['#d8a23a', '#1f4f7a', '#c8bfa8', '#a5281f'][i]));
    [[-8.6, 6.6], [-7.6, 0.4], [-1.2, 6.8], [0.4, 1.6], [-9.6, 3.4], [1.2, 5]].forEach(([x, z], i) => cushion(x, 0, z, 0.42, 0.42, ['#a5281f', '#d8a23a', '#1f4f7a', '#7c3f63', '#c8bfa8', '#4f7a5a'][i]));
    [[15.4, 6.4, 0.75], [-11.4, 5.4, 0.55], [2.6, 7.4, 0.5]].forEach(([x, z, r]) => {
        [0, 1, 2].forEach((i) => { const a = i * 2.09; beam([x + Math.cos(a) * r * 0.6, 0, z + Math.sin(a) * r * 0.6], [x - Math.cos(a) * r * 0.5, 0.44, z - Math.sin(a) * r * 0.5], 0.028, wood); });
        turn(x, 0.44, z, [[0.01, 0], [r, 0], [r, 0.035], [r * 0.93, 0.02], [0.01, 0.02]], 22, () => [brass]);
        turn(x + 0.1, 0.47, z, [[0.06, 0], [0.11, 0.05], [0.1, 0.13], [0.04, 0.2], [0.045, 0.23], [0.01, 0.27]], 12, () => ['#d9b25a']);
        beam([x + 0.19, 0.55, z], [x + 0.32, 0.66, z], 0.014, '#d9b25a');
        [[-0.2, 0.1], [-0.05, -0.22], [0.24, 0.2]].forEach(([p, q]) => turn(x + p, 0.47, z + q, [[0.022, 0], [0.034, 0.09], [0.001, 0.085]], 8, () => ['#8a2f12', 0.25]));
    });
    // Кадки с базиликом и олеандром
    [[-20.5, 1.2], [-19.4, 8.4], [11.8, -1.2], [21.6, 0.6], [22.2, 10.2]].forEach(([x, z], n) => {
        turn(x, 0, z, [[0.3, 0], [0.46, 0.5], [0.5, 0.56], [0.42, 0.56], [0.4, 0.48], [0.01, 0.48]], 14, () => ['#a4582f']);
        for (let i = 0; i < 90; i += 1) { const [a, r, h] = [i * 2.4, 0.12 + 0.5 * Math.sqrt((i % 30) / 30), 0.6 + (i % 17) * 0.065]; const p = [x + Math.cos(a) * r, h + 0.1, z + Math.sin(a) * r]; const s = 0.13; quad([p[0] - s, p[1], p[2]], [p[0], p[1] - s * 0.5, p[2] + s], [p[0] + s, p[1] + s * 0.4, p[2]], [p[0], p[1] + s, p[2] - s * 0.6], n % 2 && i % 5 === 0 ? '#d9688a' : ['#3f5f2c', '#527a38', '#64853f'][i % 3], 60.4); }
    });
    return done();
}

/** Книги, лютня и барабаны: то, что исчезнет при «Варварстве». */
export function loreGeometry() {
    const { box, quad, turn, skin, beam, done } = packer();
    const rand = seededRandom(0xb00c);
    const covers = ['#7a2f22', '#2f4f5f', '#5f6a3a', '#a5803a', '#4a2f4f', '#8a5a34', '#1f3f35'];
    // Стопки книг и раскрытая на пюпитре
    [[-0.9, -0.9, 9], [-0.2, -1.4, 6], [1.1, -1.1, 11], [1.8, -0.7, 5], [-10.6, 8, 8], [3.6, 6.4, 7], [8.7, 1.8, 8]].forEach(([x, z, n]) => {
        let y = 0.03;
        for (let i = 0; i < n; i += 1) { const [w, h, d] = [0.42 + rand() * 0.12, 0.05 + rand() * 0.05, 0.3 + rand() * 0.08]; const [ox, oz] = [(rand() - 0.5) * 0.09, (rand() - 0.5) * 0.09]; const tone = covers[Math.floor(rand() * 7)]; box(x + ox, y, z + oz, w, 0.012, d, tone); box(x + ox - 0.012, y + 0.012, z + oz, w - 0.03, h, d - 0.02, '#e6d8b8'); box(x + ox, y + 0.012 + h, z + oz, w, 0.012, d, tone); box(x + ox + w / 2 - 0.008, y, z + oz, 0.016, h + 0.024, d, tone); y += h + 0.026; }
    });
    { const [x, z] = [3.4, 1.7]; [-1, 1].forEach((s) => { beam([x + s * 0.3, 0, z + 0.2], [x - s * 0.24, 0.72, z + 0.1], 0.03, '#6e4427'); quad([x, 0.62, z + 0.36], [x + s * 0.42, 0.72, z + 0.36], [x + s * 0.42, 0.86, z - 0.16], [x, 0.76, z - 0.16], '#efe2c2'); }); }
    // Уд: корпус-капля, гриф; барабаны дарбука и рик
    { const [x, y, z] = [-8.9, 0.5, 0.9]; skin([[-0.42, 0.02], [-0.36, 0.13], [-0.2, 0.2], [0, 0.19], [0.22, 0.09], [0.3, 0.03]].map(([t, r]) => Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [x + t, y + Math.sin(a) * r, z - Math.cos(a) * r * 0.72]; })), (j, i) => [i % 2 ? '#8a4f26' : '#b57a3c']); beam([x + 0.28, y, z], [x + 0.82, y + 0.12, z], 0.028, '#2a1c12'); beam([x + 0.82, y + 0.12, z], [x + 0.9, y - 0.02, z], 0.024, '#2a1c12'); }
    [[-7.2, -0.3], [-10, 2.3]].forEach(([x, z]) => turn(x, 0, z, [[0.1, 0], [0.11, 0.2], [0.2, 0.42], [0.2, 0.5], [0.01, 0.5]], 14, (j) => [j === 3 ? '#ead9b4' : '#a4582f']));
    return done();
}

/** Костёр из книг: обугленная груда, внутри тлеет. */
export function pyreGeometry() {
    const { quad, done } = packer();
    const rand = seededRandom(0xf12e);
    for (let i = 0; i < 90; i += 1) {
        const [a, r] = [rand() * 6.283, Math.sqrt(rand()) * 1.25];
        const c = new THREE.Vector3(Math.cos(a) * r, 0.05 + (1.25 - r) * 0.55 * rand(), Math.sin(a) * r);
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rand() - 0.5) * 1.6, rand() * 6, (rand() - 0.5) * 1.6));
        const [w, h, d] = [0.23, 0.035 + rand() * 0.03, 0.16];
        const P = (x, y, z) => new THREE.Vector3(x * w, y * h, z * d).applyMatrix4(m).add(c).toArray();
        const tone = ['#17120f', '#241812', '#2f2119', '#5a4a36'][Math.floor(rand() ** 1.6 * 4)];
        const ember = r < 0.8 && rand() < 0.4 ? 3.2 : 0;
        quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), tone);
        quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), ember ? '#ff6a1c' : '#3a2c20', ember);
        quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), ember ? '#ff6a1c' : '#3a2c20', ember);
        quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), '#2a1f18');
        quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), tone);
    }
    return done();
}

/** Стела: плита с полукруглым верхом на ступенчатом цоколе. aFace: место на рисунке, z = 1 — лицо. */
export function steleGeometry() {
    const { wide: w, tall: h } = STELE;
    const [position, normal, face] = [[], [], []];
    const put = (pts, n, f) => pts.forEach((p, i) => { position.push(...p); normal.push(...n); face.push(...(f ? [...f[i], 1] : [p[0] * 0.3, p[1] * 0.3, 0])); });
    const half = w / 2;
    const [y0, d] = [0.62, 0.24];
    const arch = h * 0.86;
    // Контур: прямые бока и пологая дуга
    const line = [[-half, 0], [half, 0], ...Array.from({ length: 17 }, (_, i) => { const t = (i / 16) * Math.PI; return [Math.cos(t) * half, arch + Math.sin(t) * (h - arch)]; })];
    const uv = ([x, y]) => [x / w + 0.5, y / (h * 0.99)];
    const mid = [0, h * 0.45];
    line.forEach((p, i) => {
        const q = line[(i + 1) % line.length];
        const P = ([x, y], z) => [x, y + y0, z];
        put([P(mid, d), P(p, d), P(q, d)], [0, 0, 1], [uv(mid), uv(p), uv(q)]);
        put([P(mid, -d), P(q, -d), P(p, -d)], [0, 0, -1]);
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l, 0];
        put([P(p, d), P(p, -d), P(q, -d), P(p, d), P(q, -d), P(q, d)], n);
    });
    [[0, 0.34, 0.62, 0.72], [0.34, 0.28, 0.3, 0.46]].forEach(([y, tall, dx, dz]) => {
        const [X, Z] = [half + dx, dz];
        const c = [[X, Z], [X, -Z], [-X, -Z], [-X, Z]];
        c.forEach(([x, z], i) => { const [x2, z2] = c[(i + 1) % 4]; const n = [Math.sign(x + x2) * (Math.abs(x + x2) > 0.01 ? 1 : 0), 0, Math.sign(z + z2) * (Math.abs(z + z2) > 0.01 ? 1 : 0)]; const [a, b, e, f] = [[x, y, z], [x2, y, z2], [x2, y + tall, z2], [x, y + tall, z]]; put([a, b, e, a, e, f], n); });
        put([[-X, y + tall, Z], [X, y + tall, Z], [X, y + tall, -Z], [-X, y + tall, Z], [X, y + tall, -Z], [-X, y + tall, -Z]], [0, 1, 0]);
    });
    const geo = new THREE.BufferGeometry();
    [['position', position], ['normal', normal], ['aFace', face]].forEach(([name, a]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(a, 3)));
    return geo;
}

// ─── Люди ───────────────────────────────────────────────────────────────────

/** Сидящий по-турецки, рост 1 в тех же единицах, что walkerGeometry; части те же. */
export function sitterGeometry(detail) {
    const { skin, turn, done } = packer();
    const n = detail ? 12 : 7;
    const robe = [[0, 0.2, 0.25], [0.07, 0.2, 0.26], [0.13, 0.13, 0.17], [0.24, 0.088, 0.115], [0.33, 0.082, 0.122], [0.385, 0.06, 0.1], [0.415, 0.03, 0.04]];
    skin(robe.map(([y, a, b], j) => Array.from({ length: n }, (_, i) => { const t = -(i / n) * Math.PI * 2; return [Math.cos(t) * a + (j < 2 ? 0.05 : 0), y, Math.sin(t) * b]; })), () => ['#ffffff', 3]);
    [-1, 1].forEach((s) => turnLimb(skin, [[0, 0.365, s * 0.1, 0.034], [0.05, 0.22, s * 0.15, 0.032], [0.14, 0.13, s * 0.09, 0.026]], 6, '#ffffff', 3));
    turn(0.012, 0.41, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.056, 0.08], [0.046, 0.12], [0.001, 0.142]], n, () => ['#c58d63', 0]);
    turn(-0.004, 0.462, 0, [[0.06, 0], [0.068, 0.045], [0.052, 0.088], [0.001, 0.106]], n, () => ['#ffffff', 5]);
    return done();
}

/** Танцор танура без юбки, рост в метрах: одна рука к небу, другая к земле. */
export function dancerGeometry() {
    const { skin, turn, done } = packer();
    const limb = (list, tone) => turnLimb(skin, list, 8, tone, 0);
    [-1, 1].forEach((s) => { limb([[0, 0.95, s * 0.09, 0.085], [0.02, 0.5, s * 0.1, 0.07], [0, 0.08, s * 0.1, 0.05]], '#e8e0cf'); limb([[0.02, 0.09, s * 0.1, 0.055], [0.07, 0.01, s * 0.1, 0.075]], '#2a1c14'); });
    skin([[0.9, 0.13, 0.17], [1.05, 0.12, 0.155], [1.25, 0.13, 0.19], [1.42, 0.11, 0.19], [1.49, 0.05, 0.07]].map(([y, a, b]) => Array.from({ length: 12 }, (_, i) => { const t = -(i / 12) * Math.PI * 2; return [Math.cos(t) * a, y, Math.sin(t) * b]; })), (j) => [j === 1 ? '#b03a24' : '#f0e8d6']);
    limb([[0.03, 2.02, 0.42, 0.035], [0, 1.75, 0.33, 0.045], [0, 1.43, 0.17, 0.055]], '#f0e8d6');
    limb([[0, 1.43, -0.17, 0.055], [0.02, 1.25, -0.42, 0.046], [0.05, 1.12, -0.66, 0.034]], '#f0e8d6');
    limb([[0.04, 2.13, 0.43, 0.02], [0.03, 2.02, 0.42, 0.034]], '#a8714a');
    limb([[0.05, 1.12, -0.66, 0.034], [0.07, 1.04, -0.74, 0.02]], '#a8714a');
    turn(0.01, 1.47, 0, [[0.05, 0], [0.05, 0.06], [0.085, 0.1], [0.095, 0.17], [0.08, 0.24], [0.001, 0.29]], 12, () => ['#a8714a']);
    turn(0, 1.64, 0, [[0.1, 0], [0.11, 0.06], [0.09, 0.16], [0.02, 0.26], [0.001, 0.27]], 12, (j) => [j === 0 ? '#d8a23a' : '#f0e8d6']);
    return done();
}
/** Юбка тануры: диск с волной по краю, пояса узора. Вращается вокруг y. */
export function skirtGeometry(low) {
    const { quad, done } = packer();
    const [sides, rows] = low ? [36, 9] : [72, 12];
    const bands = ['#f2c43a', '#b3261e', '#f6ead0', '#1c6a4a', '#1c6a4a', '#f2c43a', '#1d4f9a', '#1d4f9a', '#f6ead0', '#b3261e', '#f2c43a', '#14532f'];
    const at = (i, j) => { const [a, t] = [(i / sides) * Math.PI * 2, j / rows]; const r = mix(0.17, 1.62, t); return [Math.cos(a) * r, 0.1 - 0.13 * Math.sin(t * 2.4) + Math.sin(a * 5) * 0.075 * t * t + Math.sin(a * 2 + 1) * 0.09 * t * t, Math.sin(a) * r]; };
    for (let j = 0; j < rows; j += 1) for (let i = 0; i < sides; i += 1) {
        const band = Math.floor((j / rows) * 12);
        const tone = band % 3 === 1 && Math.floor((i / sides) * 36) % 2 ? '#f6ead0' : bands[band];
        quad(at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1), tone, 41);
    }
    return done();
}

// ─── Река ───────────────────────────────────────────────────────────────────

/** Фелюга, нос к +x, вода на нуле: белый корпус и косой парус на длинном рее. */
export function feluccaGeometry() {
    const { skin, quad, box, beam, done } = packer();
    const hull = [[-5.4, 0.62, 0.95], [-3.6, 0.92, 0.8], [0, 1, 0.75], [3, 0.72, 0.95], [5, 0.3, 1.35], [5.9, 0.03, 1.7]].map(([x, k, up]) => [[1, up], [0.82, 0.05], [0, -0.42], [-0.82, 0.05], [-1, up]].map(([s, y]) => [x, y, s * 1.35 * k]));
    hull.unshift(hull[0].map(([x, y]) => [x, y, 0]));
    skin(hull, (j, i) => [i === 0 || i === 3 ? '#e9e4d6' : '#2f5f7a'], false);
    for (let j = 1; j < hull.length - 1; j += 1) { const [a, b, c, d] = [hull[j][4], hull[j][0], hull[j + 1][0], hull[j + 1][4]]; const L = (p) => [p[0], p[1] - 0.22, p[2]]; quad(L(a), L(b), L(c), L(d), '#9a6a40'); }
    beam([1.4, 0.4, 0], [1.4, 7.4, 0], 0.09, '#6e4427');
    const [foot, peak] = [[4.6, 1.5, 0.12], [-3.4, 13.2, 0.12]];
    beam(foot, peak, 0.075, '#7a4f2c');
    // Парус: сетка между реем и свободным углом, ветер выдувает середину
    const clew = [-4.6, 2, 0.5];
    const at = (u, v) => { const p = foot.map((q, k) => mix(q, peak[k], u)); const q = foot.map((c, k) => mix(c, clew[k], u)); return p.map((c, k) => mix(c, mix(q[k], clew[k], v * 0.12), v) + (k === 2 ? Math.sin(v * Math.PI) * Math.sin(u * Math.PI) * 1.25 : 0)); };
    for (let i = 0; i < 9; i += 1) for (let j = 0; j < 6; j += 1) quad(at(i / 9, j / 6), at(i / 9, (j + 1) / 6), at((i + 1) / 9, (j + 1) / 6), at((i + 1) / 9, j / 6), (i + j) % 7 ? '#f0e7d4' : '#e4d7bd', 41);
    [-2.6, -1.2, 0.2].forEach((x) => box(x, 0.42, 0, 0.35, 0.1, 2, '#8a5a34'));
    return done();
}
/** Фелюги: [x, z, путь, скорость, размер]. Все держатся чистой воды. */
export const BOATS = [[-34, -132, 34, 1.5, 1.15], [8, -151, 28, 1.1, 1.05], [-92, -160, 40, 1.7, 1.1], [58, -128, 16, 1.2, 1], [-10, -186, 44, 1.4, 1.1], [-150, -140, 30, 1.2, 1.1], [44, -206, 40, 1.6, 1]];
export const boatAt = ([x, z, long, speed], t) => { const a = (t * speed) / long; return [x + Math.sin(a) * long, z + Math.cos(a * 0.7) * 5, Math.cos(a) >= 0 ? 1 : -1]; };

/** Набережная: две полосы машин между домами и рекой. */
export const ROAD = { z: -90.5, from: -230, to: 250 };
export function makeRoad(usual) {
    const rand = seededRandom(0x7a41);
    return [1, -1].map((dir) => {
        const long = ROAD.to - ROAD.from;
        const z = ROAD.z + dir * 1.7;
        const lane = { at: dir > 0 ? (s) => [ROAD.from + s, z] : (s) => [ROAD.to - s, z], turn: dir > 0 ? 0 : Math.PI, stop: 1e6, end: long, usual, full: usual, speed: 9 + rand() * 2, block: 1e6, phase: 0, cars: [], idle: [], wait: 0 };
        let s = long - rand() * 20;
        for (let k = 0; k < usual + 2; k += 1) {
            const u = rand();
            const kind = u < 0.4 ? 0 : u < 0.72 ? 1 : u < 0.92 ? 2 : 3;
            const car = { kind, long: FAR_LONG[kind], s, v: lane.speed * 0.9, seed: rand(), brake: false, tint: rand() };
            (k < usual && s > 10 ? lane.cars : lane.idle).push(car);
            s -= (long / usual) * (0.6 + rand() * 0.7);
        }
        return lane;
    });
}

/** Пальмы вдоль воды, на острове и в полях. */
export function planPalms(plan) {
    const rand = seededRandom(0xda7e5);
    const out = [];
    const put = (x, z, k = 1) => { if (riverAt(x, z) < -1.2 && !plan.some((b) => Math.hypot(b.x - x, b.z - z) < 6)) out.push({ p: [x, GROUND + groundAt(x, z) - 0.1, z], s: Array(3).fill((0.85 + rand() * 0.5) * k), r: rand() * 6 }); };
    for (let x = -210; x < 230; x += 8 + rand() * 7) put(x, nearBank(x) + 2.2);
    for (let i = 0; i < 40; i += 1) { const a = rand() * 6.283; const r = 0.55 + rand() * 0.35; put(ISLE.x + Math.cos(a) * r * ISLE.a, ISLE.z + Math.sin(a) * r * ISLE.b); }
    for (let i = 0; i < 230; i += 1) { const x = -380 + rand() * 820; put(x, farBank(x) - 2.5 - rand() ** 2.2 * 100, 1.15); }
    return out;
}
