import * as THREE from 'three';
import { fbm, noise2 } from './noise';
import { spreadGround } from './foliage';
import { seededRandom } from './geo';
import { sculptor } from './sculpt';

/** Формы пустыни: дюны, оазис, скалы, пальмы, караван, шатёр, фенек. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

export const SANDS = { size: 270, x: 0, z: -52 };
/** Низкое Солнце сбоку: склоны горят, осыпи в тени. Ночью оттуда светит Луна. */
export const EVENING = [0.86, 0.38, 0.16];
export const TENT = { x: 5.4, z: 6.5, turn: -0.5 };
export const FIRE = { x: 3.6, z: 13.4 };
export const FENNEC = { x: 3.1, z: 24.6, turn: 2.5 };
export const SNAG = { x: 9.4, z: 21.5 };
/** Столбы песчаника на горизонте: место, высота, толщина. */
export const TOWERS = [[-46, -74, 21, 6.2], [-38, -84, 15, 4.6], [-59, -88, 27, 7.4], [22, -112, 25, 7], [33, -104, 17, 5.4], [64, -92, 23, 7.2], [-8, -124, 19, 6.4], [51, -118, 30, 8]];
export const ARCH = { x: 72, z: -78, turn: -0.35, scale: 1.35 };

/** Ветер дует справа налево и к зрителю. */
const WIND = [-0.86, 0.51];

/** Профиль дюны: пологий подъём, острый гребень, осыпь. f — фаза 0…1. */
function duneShape(f) {
    if (f < 0.7) { const s = f / 0.7; return s * s * (2.1 - 1.1 * s); }
    return (1 - (f - 0.7) / 0.3) ** 1.18;
}

const fract = (v) => v - Math.floor(v);

/** Больше нуля — вода оазиса, меньше — берег. */
export const pool = (x, z) => 1 - Math.hypot((x + 8) / 10, (z - 7) / 6.6) + fbm(x * 0.13, z * 0.13, 3, 7) * 0.3;

export function duneHeight(x, z) {
    const along = x * WIND[0] + z * WIND[1];
    const across = x * WIND[1] - z * WIND[0];
    const phase = along / 41 + fbm(across * 0.013, along * 0.006, 3, 31) * 1.15 + 0.85;
    const big = fract(phase);
    // Каждая дюна своей высоты: номер меняется там, где высота равна нулю
    const swell = 0.66 + noise2(across * 0.021, Math.floor(phase) * 1.7, 8) * 0.5;
    const far = 1 + ramp(-28, -110, z) * 0.95;
    let y = duneShape(big) * 8.6 * swell * far;
    const small = fract((along * 0.94 + across * 0.3) / 14.5 + fbm(across * 0.035, along * 0.02, 2, 12) * 0.9);
    y += duneShape(small) * 1.15 * mix(1, 0.3, ramp(0.5, 0.7, big)) * (0.5 + noise2(across * 0.05, along * 0.05, 5) * 0.5) * ramp(-75, -35, z) * ramp(85, 50, Math.abs(x));
    y += fbm(x * 0.02, z * 0.02, 2, 3) * 1.4;
    // Низина оазиса и ровная площадка зрителя
    const hollow = ramp(30, 14, Math.hypot(x - 1, (z - 8) * 1.3));
    y = mix(y, 0.75 + fbm(x * 0.09, z * 0.09, 3, 2) * 0.55, hollow);
    const stand = ramp(17, 7, Math.hypot(x - 1, (z - 34) * 0.85));
    y = mix(y, 1.55 + fbm(x * 0.1, z * 0.1, 2, 4) * 0.7 + (z - 30) * 0.05, stand);
    y = Math.max(0.28, y + 0.35);
    const w = pool(x, z);
    if (w > -0.35) y = mix(y, 0.2, ramp(-0.35, -0.02, w));
    if (w > -0.02) y = mix(0.2, -0.12 - ramp(0, 0.6, w) * 1.7, ramp(-0.02, 0.06, w));
    return y;
}

const slopeAt = (x, z) => Math.hypot(duneHeight(x + 0.6, z) - duneHeight(x - 0.6, z), duneHeight(x, z + 0.6) - duneHeight(x, z - 0.6)) / 1.2;

/** Где лежат спящие семена: пологие места, пятнами. 0…1. */
export const seedsAt = (x, z) => ramp(-0.12, 0.3, fbm(x * 0.06, z * 0.06, 3, 14)) * ramp(0.5, 0.25, slopeAt(x, z)) * ramp(0.05, -0.12, pool(x, z));

export const duneGeometry = (segments) => spreadGround(segments, duneHeight);

/** Карта песков: R — высота, G — свет Солнца с тенями дюн, B — верх скал, A — семена. */
export function duneTexture(n = 384) {
    const { size, x: cx, z: cz } = SANDS;
    const cell = size / n;
    const h = new Float32Array(n * n);
    const top = new Float32Array(n * n);
    const data = new Uint16Array(n * n * 4);
    const half = THREE.DataUtils.toHalfFloat;
    const at = (i) => [cx + (((i % n) + 0.5) / n - 0.5) * size, cz + ((Math.floor(i / n) + 0.5) / n - 0.5) * size];
    for (let i = 0; i < n * n; i += 1) {
        const [x, z] = at(i);
        h[i] = duneHeight(x, z);
        top[i] = h[i];
        TOWERS.forEach(([tx, tz, tall, wide]) => { if (Math.hypot(x - tx, z - tz) < wide * 0.62) top[i] = Math.max(top[i], h[i] + tall * 0.95); });
    }
    const peak = top.reduce((a, b) => Math.max(a, b), 0);
    const flat = Math.hypot(EVENING[0], EVENING[2]);
    const [dx, dz] = [EVENING[0] / flat, EVENING[2] / flat];
    const rise = (EVENING[1] / flat) * cell;
    const light = new Float32Array(n * n);
    for (let i = 0; i < n * n; i += 1) {
        const [ix, iz] = [i % n, Math.floor(i / n)];
        const from = h[i] + 0.1;
        let open = 1;
        for (let s = 1; s < 130; s += 1) {
            const ray = from + rise * s;
            if (ray > peak) break;
            const x = Math.round(ix + dx * s);
            const z = Math.round(iz + dz * s);
            if (x < 0 || z < 0 || x >= n || z >= n) break;
            // Край тени тем мягче, чем дальше гребень
            open = Math.min(open, 0.5 + (ray - top[z * n + x]) / (0.03 * s * cell + 0.28));
            if (open <= 0) { open = 0; break; }
        }
        light[i] = open;
    }
    for (let i = 0; i < n * n; i += 1) {
        const [x, z] = at(i);
        data[i * 4] = half(h[i]);
        data[i * 4 + 1] = half(light[i]);
        data[i * 4 + 2] = half(top[i]);
        data[i * 4 + 3] = half(seedsAt(x, z));
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/** Тропа каравана: издалека по гребню большой дюны мимо оазиса. */
export function caravanTrail() {
    const out = [];
    let last = 16;
    for (let z = -8; z >= -62; z -= 2) {
        let best = null;
        for (let x = last - 5; x <= last + 0.5; x += 0.25) {
            // Гребень, но без скачков с одной дюны на другую
            const score = duneHeight(x, z) - Math.abs(x - last) * 0.12;
            if (!best || score > best[0]) best = [score, x];
        }
        last = best[1];
        out.push([last, z]);
    }
    // Сглаживаем: верблюды не ходят зигзагом
    return out.map(([, z], i) => {
        const near = out.slice(Math.max(0, i - 2), i + 3);
        const x = near.reduce((s, p) => s + p[0], 0) / near.length;
        return [x, duneHeight(x, z), z];
    }).reverse();
}

/** Точки на песке, где accept(вода, x, z, уклон) согласен. */
export function strewSand(seed, count, [x0, x1, z0, z1], gap, accept) {
    const rand = seededRandom(seed);
    const out = [];
    for (let i = 0; i < count * 16 && out.length < count; i += 1) {
        const x = mix(x0, x1, rand());
        const z = mix(z0, z1, rand());
        const u = rand();
        if (!accept(pool(x, z), x, z, u)) continue;
        if (gap && out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
        out.push({ x, y: duneHeight(x, z), z, u: rand(), v: rand(), r: rand() * Math.PI * 2 });
    }
    return out;
}

// ─── Скалы ──────────────────────────────────────────────────────────────────

/** Слои песчаника: твёрдые выступают полками, мягкие съедены ветром. */
const strata = (y, seed) => noise2(y * 0.9, seed, 3) * 0.55 + noise2(y * 2.7, seed * 2, 6) * 0.3 + noise2(y * 6.5, seed, 9) * 0.15;

/** Столб высотой 1 и радиусом около 0.5 — размер задаёт расстановка. */
export function towerGeometry(seed) {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 60, 46, false).translate(0, 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const core = Math.hypot(x, z);
        const a = Math.atan2(z, x);
        const [cx, cz] = [Math.cos(a), Math.sin(a)];
        // Глыба, расколотая вертикальными трещинами; у подножия осыпь
        const block = 0.41 + noise2(cx * 1.1 + seed * 3, cz * 1.1, 4) * 0.17 + noise2(cx * 3.1 + seed, cz * 3.1 + y * 1.2, 5) * 0.09;
        const crack = ramp(0.13, 0, Math.abs(noise2(cx * 2.6 + seed * 2, cz * 2.6 + y * 0.6, 4)));
        const talus = ramp(0.26, 0, y) * 0.24;
        const r = block + strata(y * 6, seed) * 0.045 - crack * 0.1 * (1 - talus * 3) + talus + noise2(cx * 5 + y * 7, cz * 5 + seed, 8) * 0.025 - ramp(0.8, 1, y) * 0.05;
        const lid = 1 + noise2(cx * core * 1.7 + seed, cz * core * 1.7, seed) * 0.09;
        pos.setXYZ(i, cx * r * core, y * (y > 0.5 ? 1 + (lid - 1) * (y - 0.5) * 2 : 1), cz * r * core);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

/** Арка: ветер проточил стену насквозь. */
export function archGeometry() {
    const geo = new THREE.TorusGeometry(9, 2.1, 22, 90, Math.PI);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const a = Math.atan2(y, x);
        const [cx, cy] = [Math.cos(a) * 9, Math.sin(a) * 9];
        // Опоры толще свода, полки идут по высоте
        const k = 1 + 0.55 * (1 - Math.sin(a)) ** 2 + strata(y * 0.75, 5) * 0.34 + noise2(x * 0.3, z * 0.5 + y * 0.3, 7) * 0.2;
        pos.setXYZ(i, cx + (x - cx) * k, (cy + (y - cy) * k) * 1.75 + 1.5 - 5 * (1 - Math.sin(a)) ** 4, z * k * 0.9);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

// ─── Растения ───────────────────────────────────────────────────────────────

/**
 * Финиковая пальма: ствол в чешуе старых черешков и шапка из полусотни вай.
 * aFrond: 0 — ствол, дальше доля пути от кроны до кончика листа.
 * detail: 1 — рядом, 0.5 — через озеро, 0 — лёгкий режим.
 */
export function datePalmGeometry(seed, detail) {
    const rand = seededRandom(seed * 2897);
    const position = [];
    const normal = [];
    const color = [];
    const reach = [];
    const c = new THREE.Color();
    const put = (p, n, tone, f) => { position.push(...p); normal.push(...n); color.push(tone.r, tone.g, tone.b); reach.push(f); };
    const tall = 5.6 + rand() * 1.4;
    const lean = [(rand() - 0.5) * 1.3, (rand() - 0.5) * 1.3];
    const at = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    const pick = (near, mid, far) => (detail === 1 ? near : (detail ? mid : far));
    const rows = pick(34, 24, 9);
    const sides = pick(11, 7, 6);
    const bark = new THREE.Color('#7d6248');
    for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < sides; i += 1) {
            const p = (jj, ii) => {
                const t = jj / rows;
                const a = ((ii + (jj % 2) * 0.5) / sides) * Math.PI * 2;
                const r = 0.2 + 0.12 * Math.exp(-t * 14) + (jj % 2) * 0.035 + ramp(0.86, 1, t) * 0.09;
                const [x, y, z] = at(t);
                return [[x + Math.cos(a) * r, y, z + Math.sin(a) * r], [Math.cos(a), 0.25, Math.sin(a)], (jj % 2) * 0.5 + 0.55];
            };
            const [q0, q1, q2, q3] = [p(j, i), p(j, i + 1), p(j + 1, i + 1), p(j + 1, i)];
            [q0, q2, q1, q0, q3, q2].forEach(([v, n, k]) => put(v, n, c.copy(bark).multiplyScalar(k), 0));
        }
    }
    const crown = at(1);
    const fronds = pick(58, 52, 40);
    const leaves = pick(30, 19, 16);
    const green = new THREE.Color('#5d7a35');
    const pale = new THREE.Color('#9aa862');
    const dead = new THREE.Color('#a5855a');
    for (let f = 0; f < fronds; f += 1) {
        const t = f / fronds;
        const a = f * 2.39996 + rand() * 0.2;
        const old = t > 0.8;
        const rise = old ? -0.35 : mix(1.35, -0.05, t ** 1.1);
        const long = (old ? 1.8 : 3.3) * (0.88 + rand() * 0.24);
        const dir = [Math.cos(a), Math.sin(a)];
        const spine = (s) => {
            const out = long * s * (1 - 0.18 * s) * (old ? 0.55 : 1);
            return [crown[0] + dir[0] * out, crown[1] + long * (rise * s * 0.72 - 0.72 * s * s), crown[2] + dir[1] * out];
        };
        for (let i = 0; i < leaves; i += 1) {
            const s = 0.1 + (i / leaves) * 0.9;
            const [p0, p1] = [spine(s), spine(Math.min(1, s + 0.036 * (26 / leaves)))];
            const wide = 0.5 * Math.sin(Math.PI * Math.min(1, s * 0.8 + 0.2)) ** 0.6;
            [-1, 1].forEach((side) => {
                const tip = spine(Math.min(1.08, s + 0.12));
                tip[0] -= dir[1] * wide * side;
                tip[1] += wide * 0.32 - rand() * 0.06;
                tip[2] += dir[0] * wide * side;
                c.lerpColors(old ? dead : green, old ? bark : pale, s * 0.6 + rand() * 0.4);
                const n = [dir[1] * side * 0.4, 0.86, -dir[0] * side * 0.4];
                put(p0, n, c, s * 0.8);
                put(p1, n, c, s * 0.8);
                put(tip, n, c, s);
            });
        }
    }
    // Гроздья фиников под шапкой
    const dates = new THREE.Color('#b06a22');
    for (let i = 0; i < pick(70, 35, 0); i += 1) {
        const a = Math.floor(i / 14) * 1.26 + rand() * 0.35;
        const p = [crown[0] + Math.cos(a) * (0.34 + rand() * 0.18), crown[1] - 0.28 - rand() * 0.55, crown[2] + Math.sin(a) * (0.34 + rand() * 0.18)];
        const r = pick(0.055, 0.075, 0);
        [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(([x, z], k, ring) => {
            const [x2, z2] = ring[(k + 1) % 4];
            [1, -1].forEach((up) => {
                const n = [(x + x2) / 2, up * 0.5, (z + z2) / 2];
                put([p[0] + x * r, p[1], p[2] + z * r], n, dates, 0.02);
                put([p[0], p[1] + up * r * 1.5, p[2]], n, dates, 0.02);
                put([p[0] + x2 * r, p[1], p[2] + z2 * r], n, dates, 0.02);
            });
        });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('aFrond', new THREE.Float32BufferAttribute(reach, 1));
    return geo;
}

/** Сухое дерево: ствол, выбеленный Солнцем, ветви крючьями. */
export function snagGeometry() {
    const rand = seededRandom(0x5a6);
    const { limb, done } = sculptor();
    const grow = (from, dir, long, r, depth) => {
        let p = from;
        let d = dir;
        const cuts = 4;
        for (let i = 0; i < cuts; i += 1) {
            const next = [p[0] + d[0] * long / cuts, p[1] + d[1] * long / cuts, p[2] + d[2] * long / cuts];
            limb(p, next, r * (1 - i * 0.12), r * (1 - (i + 1) * 0.12), i % 2 ? '#8f7f6c' : '#84735f');
            if (depth > 0 && i > 0) {
                const a = rand() * 6.283;
                grow(next, [d[0] * 0.5 + Math.cos(a) * 0.75, d[1] * 0.45 + 0.28 + rand() * 0.2, d[2] * 0.5 + Math.sin(a) * 0.75], long * (0.62 - i * 0.05), r * 0.52, depth - 1);
            }
            p = next;
            d = [d[0] + (rand() - 0.5) * 0.55, d[1] + (rand() - 0.5) * 0.25, d[2] + (rand() - 0.5) * 0.55];
        }
    };
    grow([0, -0.2, 0], [-0.22, 0.95, 0.1], 2.6, 0.17, 2);
    return done();
}

/** Цветок пустыни: стебель, розетка и несколько венчиков из лепестков. */
export function desertFlowerGeometry(seed, plain = false) {
    const rand = seededRandom(seed * 71);
    const position = [];
    const normal = [];
    const color = [];
    const c = new THREE.Color();
    const tri = (a, b, d, n, tone) => [a, b, d].forEach((p) => { position.push(...p); normal.push(...n); color.push(tone.r, tone.g, tone.b); });
    const leaf = new THREE.Color('#5a7a3a');
    const leafy = plain ? 0.04 : 0.025;
    for (let i = 0; i < 6; i += plain ? 2 : 1) {
        const a = i * 1.05 + rand() * 0.4;
        const [x, z] = [Math.cos(a), Math.sin(a)];
        tri([-z * leafy, 0, x * leafy], [z * leafy, 0, -x * leafy], [x * 0.2, 0.07 + rand() * 0.05, z * 0.2], [x * 0.3, 0.95, z * 0.3], leaf);
    }
    const heads = 3 + Math.floor(rand() * 3);
    for (let h = 0; h < heads; h += 1) {
        const a = h * 2.4 + rand();
        const top = [Math.cos(a) * 0.12, 0.17 + rand() * 0.15, Math.sin(a) * 0.12];
        tri([-0.008, 0, 0], [0.008, 0, 0], top, [0.2, 0.5, 0.8], leaf);
        for (let i = 0; i < 5; i += 1) {
            const b = (i / 5) * Math.PI * 2 + a;
            const p = (turn, r, lift) => [top[0] + Math.cos(b + turn) * r, top[1] + lift, top[2] + Math.sin(b + turn) * r];
            c.set('#ffffff').multiplyScalar(0.82 + rand() * 0.18);
            const n = [Math.cos(b) * 0.3, 0.92, Math.sin(b) * 0.3];
            if (plain) { tri(top, p(-0.5, 0.083, 0.018), p(0.5, 0.083, 0.018), n, c); continue; }
            tri(top, p(-0.52, 0.066, 0.02), p(0, 0.088, 0.016), n, c);
            tri(top, p(0, 0.088, 0.016), p(0.52, 0.066, 0.02), n, c);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    return geo;
}

// ─── Люди и звери ───────────────────────────────────────────────────────────

/** Верблюд. pose: 'pack' — идёт с поклажей, 'drink' — пьёт, 'rest' — лежит. */
export function camelGeometry(pose, fine = 1) {
    const { add, blob, limb, done } = sculptor(fine);
    const wool = '#b98a58';
    const pale = '#cfa878';
    const lie = pose === 'rest' ? -0.92 : 0;
    blob(0.86, 0.42, 0.36, 0, 1.52 + lie, 0, wool, 0.05);
    blob(0.42, 0.44, 0.35, 0.5, 1.5 + lie, 0, wool, 0.05);
    blob(0.42, 0.42, 0.34, -0.56, 1.54 + lie, 0, wool, 0.05);
    blob(0.46, 0.44, 0.24, -0.06, 1.94 + lie, 0, wool, 0.08);
    const drink = pose === 'drink';
    const neck = drink ? [[0.8, 1.42, 0], [1.28, 0.86, 0], [1.62, 0.42, 0]] : [[0.8, 1.5 + lie, 0], [1.3, 1.42 + lie, 0], [1.52, 2.2 + lie, 0]];
    limb(neck[0], neck[1], 0.23, 0.15, wool);
    limb(neck[1], neck[2], 0.155, 0.1, wool);
    const h = neck[2];
    const nod = drink ? -0.22 : -0.05;
    blob(0.15, 0.12, 0.1, h[0] + 0.05, h[1] + 0.04, 0, wool, 0.02);
    limb([h[0] + 0.08, h[1] + 0.02, 0], [h[0] + 0.36, h[1] + nod, 0], 0.1, 0.068, pale);
    [-1, 1].forEach((s) => {
        limb([h[0] - 0.04, h[1] + 0.12, s * 0.07], [h[0] - 0.1, h[1] + 0.21, s * 0.1], 0.03, 0.014, wool);
        if (pose === 'rest') {
            limb([0.5, 0.42, s * 0.24], [0.78, 0.1, s * 0.26], 0.13, 0.09, wool);
            limb([0.78, 0.09, s * 0.26], [0.3, 0.07, s * 0.27], 0.075, 0.06, pale);
            limb([-0.6, 0.42, s * 0.24], [-0.22, 0.12, s * 0.33], 0.17, 0.1, wool);
            limb([-0.22, 0.1, s * 0.33], [-0.8, 0.07, s * 0.33], 0.075, 0.06, pale);
            return;
        }
        limb([0.5, 1.3, s * 0.2], [0.55, 0.74, s * 0.19], 0.14, 0.075, wool);
        limb([0.55, 0.74, s * 0.19], [0.52, 0.09, s * 0.19], 0.066, 0.05, pale);
        blob(0.105, 0.05, 0.085, 0.55, 0.05, s * 0.19, pale, 0);
        limb([-0.62, 1.38, s * 0.2], [-0.72, 0.78, s * 0.19], 0.18, 0.08, wool);
        limb([-0.72, 0.78, s * 0.19], [-0.6, 0.09, s * 0.19], 0.068, 0.05, pale);
        blob(0.105, 0.05, 0.085, -0.57, 0.05, s * 0.19, pale, 0);
    });
    limb([-0.96, 1.6 + lie, 0], [-1.1, 1.05 + lie * 0.7, 0], 0.045, 0.025, wool);
    if (pose !== 'drink') {
        // Попона и вьюки: полосатая ткань, мешки по бокам
        const cloth = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, 1.35).scale(0.62, 0.62, 0.43).translate(-0.04, 1.78 + lie, 0);
        add(cloth, '#6e2a20');
        blob(0.2, 0.13, 0.27, -0.06, 2.36 + lie, 0, '#a8834a', 0.05);
        [-1, 1].forEach((s) => {
            blob(0.33, 0.27, 0.17, 0.02, 1.62 + lie, s * 0.47, '#bfa67c', 0.09);
            blob(0.2, 0.2, 0.13, -0.42, 1.68 + lie, s * 0.43, '#46505e', 0.08);
        });
    }
    return done();
}

/** Туарег в синем: стоит или сидит у огня, поджав ноги. Смотрит вдоль +x. */
export function nomadGeometry(seated) {
    const { add, blob, limb, done } = sculptor();
    const robe = '#22365f';
    const fold = '#1a2a4c';
    const scarf = '#ddd2ba';
    const top = seated ? 0.66 : 1.42;
    if (seated) {
        blob(0.3, 0.17, 0.36, 0.02, 0.14, 0, robe, 0.12);
        [-1, 1].forEach((s) => {
            limb([-0.02, 0.18, s * 0.2], [0.34, 0.17, s * 0.36], 0.12, 0.1, robe);
            limb([0.34, 0.15, s * 0.36], [0.33, 0.07, s * -0.02], 0.09, 0.06, fold);
        });
        blob(0.17, 0.3, 0.22, -0.02, 0.42, 0, robe, 0.09);
    } else {
        const skirt = new THREE.CylinderGeometry(0.17, 0.3, top - 0.1, 28, 10).translate(0, (top - 0.1) / 2, 0);
        const pos = skirt.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
            const a = Math.atan2(pos.getZ(i), pos.getX(i));
            const k = 1 + Math.sin(a * 6 + pos.getY(i) * 1.5) * 0.09 * (1 - pos.getY(i) / top);
            pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
        }
        skirt.computeVertexNormals();
        add(skirt, robe);
    }
    // Плечи, рукава и кисти
    blob(0.14, 0.13, 0.23, -0.01, top - 0.04, 0, robe, 0.05);
    [-1, 1].forEach((s) => {
        const elbow = [0.08, top - 0.3, s * 0.29];
        const hand = seated ? [0.33, top - 0.33, s * 0.16] : [0.22, top - 0.5, s * 0.22];
        limb([-0.01, top - 0.02, s * 0.19], elbow, 0.085, 0.08, robe);
        limb(elbow, hand, 0.08, 0.07, fold);
        blob(0.04, 0.03, 0.03, hand[0] + 0.03, hand[1], hand[2], '#5d3d2a', 0);
    });
    // Тагельмуст: складки вокруг головы, открыта полоска глаз, конец на плече
    limb([0, top, 0], [0.02, top + 0.12, 0], 0.07, 0.065, scarf);
    blob(0.092, 0.11, 0.082, 0.03, top + 0.2, 0, '#5d3d2a', 0);
    blob(0.115, 0.062, 0.105, 0.025, top + 0.13, 0, scarf, 0.12);
    blob(0.128, 0.052, 0.12, 0.005, top + 0.265, 0, scarf, 0.14);
    blob(0.115, 0.052, 0.11, -0.005, top + 0.315, 0, scarf, 0.16);
    limb([-0.07, top + 0.2, 0.06], [-0.12, top - 0.2, 0.11], 0.05, 0.035, scarf);
    return done();
}

/** Фенек сидит, навострив уши больше собственной головы. Смотрит вдоль +x. */
export function fennecGeometry() {
    const { add, blob, limb, done } = sculptor();
    const fur = '#e0bb84';
    const pale = '#f3e6cb';
    blob(0.16, 0.12, 0.11, -0.07, 0.14, 0, fur, 0.06);
    limb([-0.05, 0.16, 0], [0.09, 0.33, 0], 0.115, 0.075, fur);
    blob(0.06, 0.1, 0.07, 0.1, 0.25, 0, pale, 0.05);
    blob(0.085, 0.072, 0.08, 0.14, 0.42, 0, fur, 0.03);
    limb([0.17, 0.41, 0], [0.265, 0.385, 0], 0.045, 0.016, pale);
    blob(0.014, 0.012, 0.014, 0.28, 0.388, 0, '#1a1210', 0);
    [-1, 1].forEach((s) => {
        const ear = new THREE.ConeGeometry(0.052, 0.21, 10).scale(0.45, 1, 1).rotateX(s * 0.42).translate(0.11, 0.565, s * 0.09);
        add(ear, fur);
        const inner = new THREE.ConeGeometry(0.036, 0.17, 8).scale(0.35, 1, 1).rotateX(s * 0.42).translate(0.128, 0.56, s * 0.09);
        add(inner, '#f0cdb4');
        blob(0.014, 0.017, 0.013, 0.205, 0.437, s * 0.042, '#120c0a', 0);
        limb([0.09, 0.22, s * 0.05], [0.12, 0.02, s * 0.05], 0.034, 0.022, pale);
        blob(0.08, 0.07, 0.045, -0.06, 0.09, s * 0.09, fur, 0.04);
        blob(0.045, 0.02, 0.026, 0.05, 0.02, s * 0.1, pale, 0);
    });
    limb([-0.2, 0.09, 0.02], [-0.3, 0.05, 0.16], 0.05, 0.062, fur);
    limb([-0.3, 0.05, 0.16], [-0.18, 0.045, 0.27], 0.062, 0.03, fur);
    blob(0.035, 0.03, 0.03, -0.155, 0.045, 0.285, '#4a3524', 0);
    return done();
}

/** Шатёр кочевников: тёмная шерсть на шестах, растяжки, ковёр. Вход к +z. */
export function tentGeometry() {
    const { add, limb, done } = sculptor();
    const [w, d] = [2.9, 1.9];
    // Полотнище провисает между двумя рядами шестов
    const cloth = new THREE.PlaneGeometry(2, 2, 44, 30).rotateX(-Math.PI / 2);
    const pos = cloth.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const [u, v] = [pos.getX(i), pos.getZ(i)];
        const ridge = 1.95 * (1 - Math.abs(u) ** 1.7 * 0.5) * (1 - Math.max(0, -v) ** 1.35 * 0.93 - Math.max(0, v) ** 1.5 * 0.3);
        const poles = Math.abs(Math.sin((u + 1) * Math.PI * 1.5));
        const wall = ramp(0.86, 1, Math.abs(u));
        const y = mix(ridge - 0.17 + poles * 0.17 * (1 - Math.abs(v) * 0.4), 0.06, wall * (v < 0.55 ? 1 : 0.75));
        pos.setXYZ(i, u * w, Math.max(0.03, y), v * d);
    }
    cloth.computeVertexNormals();
    add(cloth, '#4a3123');
    [[-1.93, 1], [0, 1], [1.93, 1]].forEach(([x, v]) => limb([x, 0, d * v * 0.98], [x, 1.42 * (1 - Math.abs(x / w) ** 1.7 * 0.5) + 0.12, d * v * 0.96], 0.035, 0.03, '#8a6a48'));
    [-1, 1].forEach((s) => {
        limb([s * 1.93, 1.05, d], [s * 2.7, 0, d + 1.5], 0.011, 0.011, '#c8b48c');
        limb([s * w * 0.95, 0.3, 0], [s * (w + 1.2), 0, 0.1], 0.011, 0.011, '#c8b48c');
    });
    limb([0, 1.4, d], [0.1, 0, d + 1.7], 0.011, 0.011, '#c8b48c');
    const rug = new THREE.BoxGeometry(3.4, 0.03, 1.9).translate(0, 0.05, d * 0.62);
    add(rug, '#8f2a1f');
    [['#b98f3c', -1.5], ['#b98f3c', 1.5]].forEach(([tone, x]) => add(new THREE.BoxGeometry(0.16, 0.034, 1.9).translate(x, 0.052, d * 0.62), tone));
    // Кувшины и чайник у входа
    [[-1.2, 1.75, 0.16], [-0.95, 1.95, 0.12], [1.45, 1.7, 0.14]].forEach(([x, z, r]) => {
        const jar = new THREE.LatheGeometry([[0.001, 0], [0.6, 0], [1, 0.9], [0.85, 1.7], [0.4, 2.1], [0.5, 2.4]].map(([a, b]) => new THREE.Vector2(a * r, b * r)), 14).translate(x, 0.05, z);
        add(jar, '#9c5a34');
    });
    return done();
}

/** Очаг: камни кругом и поленья шалашом. */
export function hearthGeometry() {
    const { add, limb, done } = sculptor();
    for (let i = 0; i < 9; i += 1) {
        const a = (i / 9) * Math.PI * 2;
        add(new THREE.IcosahedronGeometry(0.1 + (i % 3) * 0.02, 1).scale(1, 0.75, 1).translate(Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42), i % 2 ? '#6d6258' : '#83766a');
    }
    for (let i = 0; i < 6; i += 1) {
        const a = i * 1.05 + 0.3;
        limb([Math.cos(a) * 0.32, 0.03, Math.sin(a) * 0.32], [Math.cos(a) * -0.04, 0.3, Math.sin(a) * -0.04], 0.035, 0.028, '#2a1c14');
    }
    return done();
}
