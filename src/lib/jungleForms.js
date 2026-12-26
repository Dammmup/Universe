import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, noise2 } from './noise';
import { grower, spreadGround, unit } from './foliage';
import { seededRandom } from './geo';
import { sculptor } from './sculpt';

/** Формы джунглей: река, ярусы леса, сейба, пальмы, лианы, звери. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

export const WILDS = { size: 250, x: 4, z: -46 };
/** Солнце слева впереди, за сейбой: правый берег на свету, листва просвечивает. */
export const NOON = [-0.52, 0.6, -0.6];
/** Насколько падает река в засуху. */
export const DROUGHT = -1.75;
/** Откуда идёт вырубка и докуда дойдёт. */
export const CUT = { x: 27, z: -20, r: 34 };
export const KAPOK = { x: -10.5, z: 23.5 };
/** Ствол, упавший в реку: на нём лежит ягуар. */
export const BRIDGE = { x: -1.6, z: 21.4, turn: -0.34 };
export const DOZER = { x: 27.5, z: -6, turn: 2.5 };

/** Ось реки: у зрителя она справа, дальше уходит за поворот. */
const axis = (z) => 5 + 10 * Math.sin((20 - z) * 0.028) + ramp(20, 46, z) * 15;

/** Больше нуля — русло, меньше — берег. */
export function river(x, z) {
    const wide = 11.5 + noise2(z * 0.05, 3.3, 9) * 2.5;
    const main = 1 - Math.abs(x - axis(z)) / wide + fbm(x * 0.07, z * 0.07, 3, 17) * 0.24;
    // Тихая заводь слева: здесь растут кувшинки
    const cove = 1 - Math.hypot((x + 3) / 7.5, (z - 11) / 6.5) + fbm(x * 0.12, z * 0.12, 2, 5) * 0.2;
    return Math.max(main, cove);
}

export function wildsHeight(x, z) {
    const w = river(x, z);
    const land = Math.max(0, -w);
    let y = 0.3 + Math.min(1.5, land * 2.6) + fbm(x * 0.05, z * 0.05, 4, 41) * 1.1 * ramp(0.05, 0.6, land);
    y += ramp(-30, -130, z) * (9 + fbm(x * 0.02, z * 0.02, 3, 19) * 12);
    y += ramp(44, 120, Math.abs(x)) * (6 + fbm(x * 0.02, z * 0.02, 2, 23) * 6);
    y = Math.max(0.14, y);
    // Русло с отмелями: в засуху они выходят наружу косами
    const bed = -0.25 - ramp(0, 0.42, w) * 2.1 + fbm(x * 0.09, z * 0.05, 3, 61) * 1.1 * ramp(0.05, 0.3, w);
    return w > -0.03 ? mix(Math.min(y, 0.22), Math.min(bed, -0.12), ramp(-0.03, 0.04, w)) : y;
}

/** Дальше этой очереди пила не идёт: дерево либо упало совсем, либо стоит. */
export const CUT_EDGE = 1.0;
/** Очередь вырубки: 0 — первые, больше CUT_EDGE — останутся стоять. */
export const cutAt = (x, z) => Math.hypot(x - CUT.x, (z - CUT.z) * 0.9) / CUT.r + noise2(x * 0.1, z * 0.1, 13) * 0.16;

export const wildsGeometry = (segments) => spreadGround(segments, wildsHeight);

// ─── Расстановка ────────────────────────────────────────────────────────────

/** Поляна зрителя и место сейбы. */
const open = (x, z) => (z > 17 && Math.abs(x + 1.5) < 9.5 - Math.max(0, z - 30) * 0.1) || Math.hypot(x - KAPOK.x, z - KAPOK.z) < 3.4;

/** Ярусы: полог, пальмы у воды, редкие великаны над всеми. */
export function plantWilds({ step = 3.3 } = {}) {
    const rand = seededRandom(0x1a6e2);
    const trees = [];
    for (let z = 48; z > -136; z -= step * mix(1, 1.45, ramp(-40, -110, z))) {
        for (let x = -84; x < 92; x += step) {
            const px = x + (rand() - 0.5) * step * 0.9;
            const pz = z + (rand() - 0.5) * step * 0.9;
            const [u, v, r, w] = [rand(), rand(), rand() * Math.PI * 2, river(px, pz)];
            if (w > -0.12 || open(px, pz)) continue;
            const edge = 1 - ramp(-0.16, -0.6, w);
            const palm = v < 0.1 + edge * 0.16;
            const giant = !palm && u > 0.955 && w < -0.5;
            const k = palm ? 0.75 + u * 0.55 : (giant ? 1.5 + v * 0.35 : 0.72 + u * 0.42 - edge * 0.12);
            trees.push({ x: px, y: wildsHeight(px, pz) - 0.12, z: pz, k, r, u, v, kind: palm ? 'palm' : 'tree', giant, cut: cutAt(px, pz) });
            // Подрост: низкие деревья закрывают просветы между стволами
            if (z < -70 || edge < 0.02) continue;
            const a = r * 3.1;
            const [qx, qz] = [px + Math.cos(a) * step * 0.55, pz + Math.sin(a) * step * 0.55];
            if (river(qx, qz) > -0.1 || open(qx, qz)) continue;
            trees.push({ x: qx, y: wildsHeight(qx, qz) - 0.3, z: qz, k: 0.36 + v * 0.24, r: a, u: (u * 3.7) % 1, v: (v * 5.3) % 0.97, kind: 'tree', giant: false, young: true, cut: cutAt(qx, qz) });
        }
    }
    return trees;
}

/** Карта леса: R — земля, G — верх крон, B — очередь вырубки, A — густота. */
export function wildsTexture(trees, n = 320) {
    const { size, x: cx, z: cz } = WILDS;
    const ground = new Float32Array(n * n);
    const top = new Float32Array(n * n);
    const data = new Uint16Array(n * n * 4);
    const cell = size / n;
    const half = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < n * n; i += 1) {
        const x = cx + (((i % n) + 0.5) / n - 0.5) * size;
        const z = cz + ((Math.floor(i / n) + 0.5) / n - 0.5) * size;
        ground[i] = wildsHeight(x, z);
        top[i] = ground[i];
        data[i * 4 + 2] = half(cutAt(x, z));
    }
    trees.forEach((t) => {
        const gx = ((t.x - cx) / size + 0.5) * n;
        const gz = ((t.z - cz) / size + 0.5) * n;
        const reach = (t.kind === 'palm' ? 2.2 : 3.6) * t.k;
        const tall = (t.kind === 'palm' ? 8 : 11.5) * t.k;
        const far = Math.ceil(reach / cell);
        for (let j = Math.floor(gz) - far; j <= gz + far; j += 1) {
            for (let i = Math.floor(gx) - far; i <= gx + far; i += 1) {
                if (i < 0 || j < 0 || i >= n || j >= n) continue;
                const d = Math.hypot(i + 0.5 - gx, j + 0.5 - gz) * cell;
                if (d < reach) top[j * n + i] = Math.max(top[j * n + i], t.y + tall * (1 - 0.35 * (d / reach) ** 2));
            }
        }
    });
    for (let i = 0; i < n * n; i += 1) {
        data[i * 4] = half(ground[i]);
        data[i * 4 + 1] = half(top[i]);
        data[i * 4 + 3] = half(ramp(1, 6, top[i] - ground[i]));
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/** Точки в прямоугольнике, где accept(русло, x, z) согласен. */
export function strewWilds(seed, count, [x0, x1, z0, z1], gap, accept) {
    const rand = seededRandom(seed);
    const out = [];
    for (let i = 0; i < count * 14 && out.length < count; i += 1) {
        const x = mix(x0, x1, rand());
        const z = mix(z0, z1, rand());
        if (!accept(river(x, z), x, z)) continue;
        if (gap && out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
        out.push({ x, y: wildsHeight(x, z), z, u: rand(), v: rand(), r: rand() * Math.PI * 2 });
    }
    return out;
}

// ─── Растения ───────────────────────────────────────────────────────────────
// Вид в aLeaf.z: 0 — кора, 1 — ветка с листьями, 2 — перистая вайя,
// 3 — цельный широкий лист, 4 — тёмная сердцевина кроны.

/** Комок кроны: тёмная сердцевина и ветки с листьями вокруг неё. */
function lobe(g, rand, [x, y, z], [rx, ry, rz], cards, size, detail) {
    const core = new THREE.IcosahedronGeometry(1, detail);
    const pos = core.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const k = 0.7 * (1 + noise2(p[0] * 2.3 + x, p[1] * 2.3 + p[2] * 2.1 + z, 4) * 0.28);
        pos.setXYZ(i, x + p[0] * rx * k, y + p[1] * ry * k, z + p[2] * rz * k);
        // Масса листьев круглая, без граней — и вершины у соседей общие
        core.attributes.normal.setXYZ(i, ...unit([p[0] / rx, p[1] / ry, p[2] / rz]));
    }
    g.solid(core, 4, (_, h) => mix(0.35, 0.8, ramp(y - ry, y + ry, h)));
    for (let i = 0; i < cards; i += 1) {
        // Спираль по верхним двум третям кроны: снизу она пустая
        const h = 1 - ((i + rand() * 0.7) / cards) * 1.45;
        const a = i * 2.4 + rand() * 0.6;
        const ring = Math.sqrt(Math.max(0, 1 - h * h));
        const d = [Math.cos(a) * ring, h, Math.sin(a) * ring];
        const at = [x + d[0] * rx * 0.95, y + d[1] * ry * 0.95, z + d[2] * rz * 0.95];
        const n = unit([d[0], d[1] * 0.8 + 0.45, d[2]]);
        // Ветка лежит на поверхности кроны, как черепица, концом вниз и наружу
        const tilt = 0.25 + rand() * 0.5;
        const wry = () => (rand() - 0.5) * 0.7;
        const out = unit([Math.cos(a) * h + d[0] * tilt + wry(), -ring + d[1] * tilt + wry(), Math.sin(a) * h + d[2] * tilt + wry()]);
        const side = unit([-Math.sin(a) + wry(), wry(), Math.cos(a) + wry()]);
        const s = size * (0.75 + rand() * 0.5);
        const corner = (p, q) => at.map((c, j) => c + (side[j] * p + out[j] * q) * s);
        const deep = mix(0.55, 1.05, ramp(-0.5, 0.8, h));
        const cell = i * 3.3 + x * 5;
        g.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), n, [deep * 0.82, deep * 1.12], [cell, 0, 1], [cell + 1, 0, 1], [cell + 1, 1, 1], [cell, 1, 1]);
    }
}

/**
 * Дерево полога: голый ствол, развилка, несколько куполов. detail: 1 — рядом,
 * 0.5 — за рекой, 0 — вдали, -1 — задние ряды, где видны одни макушки.
 */
export function canopyGeometry(seed, detail) {
    const rand = seededRandom(seed * 911);
    const g = grower();
    const tall = 8.6;
    const lean = [(rand() - 0.5) * 1.2, (rand() - 0.5) * 1.2];
    const trunk = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    const fine = detail === 1;
    const mid = detail > 0;
    const cuts = mid ? (fine ? 5 : 3) : 1;
    if (detail >= 0) g.tube(Array.from({ length: cuts + 1 }, (_, i) => trunk(i / cuts)), Array.from({ length: cuts + 1 }, (_, i) => mix(0.27, 0.11, i / cuts) + (i === 0 ? 0.12 : 0)), fine ? 8 : (mid ? 6 : 4), 0);
    const lobes = fine ? 7 : (mid ? 5 : (detail < 0 ? 2 : 3));
    for (let i = 0; i < lobes; i += 1) {
        const a = i * 2.4 + rand();
        const out = i === 0 ? 0 : 1.25 + rand() * 0.95;
        const at = [lean[0] + Math.cos(a) * out, tall + 0.9 - out * 0.42 + rand() * 0.7, lean[1] + Math.sin(a) * out];
        const r = (mid ? 1.35 : (detail < 0 ? 2.1 : 1.75)) * (0.8 + rand() * 0.45);
        if (mid) g.tube([trunk(0.72 + rand() * 0.15), at], [0.09, 0.03], fine ? 4 : 3, 0);
        lobe(g, rand, at, [r, r * 0.8, r], fine ? 36 : (mid ? 18 : (detail < 0 ? 9 : 10)), fine ? 0.55 : (mid ? 0.72 : (detail < 0 ? 1.2 : 1.0)), fine ? 1 : 0);
    }
    return g.done();
}

/** Сейба: корни-доски, светлый гладкий ствол, крона зонтом выше полога. */
export function kapokGeometry(detail) {
    const rand = seededRandom(0x5e1ba);
    const g = grower();
    const tall = 17;
    const body = new THREE.CylinderGeometry(1, 1, tall, detail ? 56 : 10, detail ? 34 : 4, true).translate(0, tall / 2, 0);
    const pos = body.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        // Ряды сетки сгущаются к земле, где корни
        const h = tall * (y / tall) ** 1.9;
        const a = Math.atan2(z, x);
        const plank = Math.max(0, Math.cos(a * 3 + Math.sin(h * 0.7) * 0.25 + 0.6)) ** 7;
        const r = mix(0.72, 0.4, h / tall) + plank * 2.5 * Math.exp(-h * 0.85) + noise2(a * 2, h * 0.8, 5) * 0.05 + Math.exp(-h * 1.6) * 0.2;
        pos.setXYZ(i, Math.cos(a) * r, h - 0.2, Math.sin(a) * r);
    }
    body.computeVertexNormals();
    g.solid(body, 0, (x, h, z) => mix(1.7, 1.15, Math.min(1, Math.hypot(x, z) - 0.4)) * (h < 0.3 ? 0.7 : 1));
    for (let i = 0; i < 9; i += 1) {
        const a = i * 2.4 + rand() * 0.4;
        const out = i === 0 ? 0.3 : 2.4 + rand() * 2.6;
        const at = [Math.cos(a) * out, tall + 0.6 - out * 0.12 + rand() * 0.8, Math.sin(a) * out];
        g.tube([[0, tall * 0.86, 0], [at[0] * 0.55, tall * 0.96, at[2] * 0.55], at], [0.26, 0.15, 0.05], detail ? 6 : 4, 0, 1.4);
        const r = 1.9 + rand() * 0.7;
        lobe(g, rand, at, [r, r * 0.5, r], detail ? 34 : 12, detail ? 0.62 : 1.0, detail ? 2 : 0);
    }
    return g.done();
}

/** Вайя: изогнутая лента, листочки на ней вырезает шейдер. */
function frond(g, from, dir, long, wide, rise, sag, cuts, tone) {
    const spine = (t) => [from[0] + dir[0] * long * t * (1 - 0.12 * t), from[1] + long * (rise * t - sag * t * t), from[2] + dir[1] * long * t * (1 - 0.12 * t)];
    for (let c = 0; c < cuts; c += 1) {
        const [s0, s1] = [c / cuts, (c + 1) / cuts];
        // Две половины листа приподняты над осью желобком
        [-1, 1].forEach((side) => {
            const edge = (s) => { const p = spine(s); return [p[0] - dir[1] * wide * side, p[1] + wide * 0.28, p[2] + dir[0] * wide * side]; };
            const n = unit([dir[0] * 0.3 + dir[1] * side * 0.45, 0.85, dir[1] * 0.3 - dir[0] * side * 0.45]);
            g.quad(spine(s0), edge(s0), edge(s1), spine(s1), n, [tone * mix(0.6, 1, s0), tone * mix(0.6, 1.05, s1)], [s0, 0, 2], [s0, side, 2], [s1, side, 2], [s1, 0, 2]);
        });
    }
}

/** Пальма асаи: тонкий высокий ствол и шапка дугой. */
export function acaiGeometry(seed, detail) {
    const rand = seededRandom(seed * 557);
    const g = grower();
    const tall = 6.6;
    const lean = [(rand() - 0.5) * 1.5, (rand() - 0.5) * 1.5];
    const cuts = detail ? 7 : 2;
    const at = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    g.tube(Array.from({ length: cuts + 1 }, (_, i) => at(i / cuts)), Array.from({ length: cuts + 1 }, (_, i) => mix(0.13, 0.075, i / cuts)), detail ? 7 : 4, 0, 1.5);
    const count = detail ? 13 : 8;
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.3;
        const t = i / count;
        frond(g, at(1), [Math.cos(a), Math.sin(a)], 2.3 + rand() * 0.6, detail ? 0.5 : 0.62, mix(1.0, 0.1, t), mix(0.95, 0.75, t), detail ? 6 : 3, 0.8 + rand() * 0.3);
    }
    return g.done();
}

/** Папоротник: розетка вай у земли. */
export function fernGeometry(seed, count = 9) {
    const rand = seededRandom(seed * 313);
    const g = grower();
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.4;
        frond(g, [0, 0.03, 0], [Math.cos(a), Math.sin(a)], 0.85 + rand() * 0.35, 0.16, 0.85 + rand() * 0.4, 0.95, 5, 0.75 + rand() * 0.35);
    }
    return g.done();
}

/** Цельные листья на черешках: филодендрон (широкий) и геликония (вёсла). */
export function broadleafGeometry(seed, tall) {
    const rand = seededRandom(seed * 197);
    const g = grower();
    const count = tall ? 7 : 11;
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.5;
        const dir = [Math.cos(a), Math.sin(a)];
        const stem = tall ? 0.9 + rand() * 0.9 : 0.35 + rand() * 0.65;
        const lean = tall ? 0.22 : 0.62;
        const base = [dir[0] * stem * lean, stem * (tall ? 1 : 0.8), dir[1] * stem * lean];
        g.tube([[0, 0, 0], base], [0.028, 0.014], 4, 0, 1.6);
        const long = tall ? 1.25 + rand() * 0.5 : 0.62 + rand() * 0.3;
        const wide = tall ? 0.24 : 0.27 + rand() * 0.08;
        const rise = tall ? 0.75 : 0.18;
        const sag = tall ? 0.62 : 0.75;
        const cuts = 6;
        const tone = 0.72 + rand() * 0.4;
        const spine = (t) => [base[0] + dir[0] * long * t, base[1] + long * (rise * t - sag * t * t), base[2] + dir[1] * long * t];
        for (let c = 0; c < cuts; c += 1) {
            const [s0, s1] = [c / cuts, (c + 1) / cuts];
            [-1, 1].forEach((side) => {
                const edge = (s) => { const p = spine(s); return [p[0] - dir[1] * wide * side, p[1] + wide * 0.3, p[2] + dir[0] * wide * side]; };
                const n = unit([dir[0] * 0.35 * s0 + dir[1] * side * 0.4, 0.9, dir[1] * 0.35 * s0 - dir[0] * side * 0.4]);
                g.quad(spine(s0), edge(s0), edge(s1), spine(s1), n, [tone, tone], [s0, 0, 3], [s0, side, 3], [s1, side, 3], [s1, 0, 3]);
            });
        }
    }
    return g.done();
}

/** Опушка: куст, стеной закрывающий низ леса. detail: 1, 0.5 — те же листья на простой сердцевине, 0. */
export function thicketGeometry(seed, detail) {
    const rand = seededRandom(seed * 1213);
    const g = grower();
    for (let i = 0; i < 3; i += 1) {
        const a = i * 2.1 + rand();
        const r = 0.8 + rand() * 0.4;
        lobe(g, rand, [Math.cos(a) * 0.75, 0.6 + rand() * 0.75, Math.sin(a) * 0.75], [r, r * 0.85, r], detail ? 20 : 9, detail ? 0.42 : 0.62, detail === 1 ? 1 : 0);
    }
    return g.done();
}

/** Занавес лиан: плети с листьями, свисающие с опушки до воды. */
export function curtainGeometry(seed) {
    const rand = seededRandom(seed * 389);
    const g = grower();
    for (let i = 0; i < 9; i += 1) {
        const x = (i - 4) * 0.42 + (rand() - 0.5) * 0.3;
        const z = (rand() - 0.5) * 0.7;
        const long = 2.6 + rand() * 3;
        const cuts = Math.round(long / 0.55);
        for (let c = 0; c < cuts; c += 1) {
            const y = -c * 0.55;
            const s = 0.36 * (1 - (c / cuts) * 0.45);
            const a = rand() * 6.283;
            const d = [Math.cos(a) * s, Math.sin(a) * s];
            const cell = i * 2.7 + c * 1.3;
            const tone = mix(1.05, 0.7, c / cuts);
            g.quad([x - d[0], y - 0.62, z - d[1]], [x + d[0], y - 0.62, z + d[1]], [x + d[0], y + 0.1, z + d[1]], [x - d[0], y + 0.1, z - d[1]], unit([rand() - 0.5, 0.5, 0.8]), [tone * 0.85, tone], [cell, 0, 1], [cell + 1, 0, 1], [cell + 1, 1, 1], [cell, 1, 1]);
        }
    }
    return g.done();
}

/** Главная лиана: откуда, куда, провис. На ней сидят ара. */
const SWING = [[KAPOK.x + 0.4, 10.5, KAPOK.z + 0.2], [KAPOK.x + 10, 17.5, KAPOK.z - 3], 6];

/** Точка на главной лиане. */
export const swingAt = (t) => [mix(SWING[0][0], SWING[1][0], t), mix(SWING[0][1], SWING[1][1], t) - SWING[2] * 4 * t * (1 - t), mix(SWING[0][2], SWING[1][2], t)];

/** Лианы у сейбы: провисшие канаты и прямые плети в мировых координатах. */
export function lianaGeometry() {
    const rand = seededRandom(0x11a4a);
    const g = grower();
    const rope = (a, b, sag, r) => {
        const cuts = 22;
        const pts = Array.from({ length: cuts + 1 }, (_, i) => {
            const t = i / cuts;
            const twist = Math.sin(t * 19 + sag) * 0.07;
            return [mix(a[0], b[0], t) + twist, mix(a[1], b[1], t) - sag * 4 * t * (1 - t), mix(a[2], b[2], t) + Math.cos(t * 17) * 0.07];
        });
        g.tube(pts, pts.map(() => r * (0.85 + rand() * 0.3)), 6, 0, 1.1);
    };
    const { x, z } = KAPOK;
    rope(...SWING, 0.055);
    rope([x + 0.3, 8.2, z + 0.5], [x + 5.2, 17, z + 1], 4.6, 0.04);
    rope([x - 0.2, 11, z + 0.4], [x + 3.4, 17, z + 3], 6.6, 0.035);
    for (let i = 0; i < 6; i += 1) {
        const px = x + 1.1 + i * 1.15 + rand() * 0.5;
        const pz = z + (rand() - 0.5) * 3;
        rope([px, 17.5, pz], [px + (rand() - 0.5) * 0.7, 1.2 + rand() * 3.4, pz + (rand() - 0.5) * 0.5], 0.04, 0.02 + rand() * 0.02);
    }
    return g.done();
}

/** Виктория: лист-поднос с загнутым краем и прорезью. */
export function lilypadGeometry() {
    const rings = [];
    [[0, 0.93, 0.012, 0.012], [0.93, 1, 0.012, 0.03], [1, 1.02, 0.03, 0.12]].forEach(([r0, r1, y0, y1], k) => {
        const ring = new THREE.RingGeometry(Math.max(0.001, r0), r1, 48, 1, 0.09, Math.PI * 2 - 0.18);
        const pos = ring.attributes.position;
        const color = new Float32Array(pos.count * 3);
        const c = new THREE.Color(k === 2 ? '#7a3f35' : '#5f8a34');
        for (let i = 0; i < pos.count; i += 1) {
            const [x, y] = [pos.getX(i), pos.getY(i)];
            const outer = Math.hypot(x, y) > (r0 + r1) / 2;
            pos.setXYZ(i, x, outer ? y1 : y0, -y);
            const vein = 0.85 + (i % 2) * 0.22;
            color.set([c.r * vein, c.g * vein, c.b * vein], i * 3);
        }
        ring.computeVertexNormals();
        ring.setAttribute('color', new THREE.BufferAttribute(color, 3));
        ring.deleteAttribute('uv');
        rings.push(ring.toNonIndexed());
    });
    return mergeGeometries(rings);
}

/** Цветок: лепестки чашей. rows — [число, длина, подъём, цвет]. */
export function bloomGeometry(rows) {
    const { add, done } = sculptor();
    rows.forEach(([count, long, lift, color], row) => {
        for (let i = 0; i < count; i += 1) {
            const petal = new THREE.SphereGeometry(1, 7, 5).scale(long * 0.5, long * 0.05, long * 0.2).translate(long * 0.5, 0, 0);
            petal.rotateZ(lift).rotateY((i / count) * Math.PI * 2 + row * 0.35).translate(0, 0.06, 0);
            add(petal, color);
        }
    });
    return done();
}

// ─── Звери ──────────────────────────────────────────────────────────────────

/** Ягуар лежит на стволе, свесив лапу и хвост. Смотрит вдоль +x. */
export function jaguarGeometry() {
    const { blob, limb, done } = sculptor();
    const coat = '#c98a3c';
    const pale = '#e6cfa4';
    blob(0.62, 0.24, 0.23, 0, 0.27, 0, coat, 0.03);
    blob(0.3, 0.27, 0.25, 0.42, 0.31, 0, coat, 0.03);
    blob(0.33, 0.28, 0.27, -0.46, 0.27, 0, coat, 0.03);
    limb([0.55, 0.4, 0], [0.84, 0.55, 0], 0.18, 0.15, coat);
    blob(0.19, 0.165, 0.165, 0.94, 0.6, 0, coat, 0.02);
    blob(0.12, 0.085, 0.1, 1.09, 0.545, 0, pale, 0.02);
    blob(0.03, 0.025, 0.035, 1.2, 0.575, 0, '#4a2a22', 0);
    [-1, 1].forEach((s) => {
        blob(0.045, 0.055, 0.04, 0.88, 0.755, s * 0.105, coat, 0);
        blob(0.018, 0.02, 0.02, 1.075, 0.645, s * 0.075, '#1a120a', 0);
        limb([0.5, 0.22, s * 0.2], [0.9, 0.07, s * 0.19], 0.095, 0.07, coat);
        blob(0.11, 0.055, 0.075, 0.98, 0.06, s * 0.19, pale, 0.02);
        limb([-0.5, 0.2, s * 0.22], [-0.2, 0.08, s * 0.27], 0.14, 0.08, coat);
    });
    limb([-0.74, 0.25, 0], [-1.02, 0.05, 0.16], 0.06, 0.05, coat);
    limb([-1.02, 0.05, 0.16], [-1.1, -0.42, 0.3], 0.05, 0.045, coat);
    limb([-1.1, -0.42, 0.3], [-1.02, -0.62, 0.36], 0.045, 0.04, '#33241a');
    return done();
}

/** Капибара: бочонок на коротких ногах с тупой мордой. */
export function capybaraGeometry() {
    const { blob, limb, done } = sculptor();
    const fur = '#6f5236';
    blob(0.5, 0.3, 0.27, 0, 0.5, 0, fur, 0.05);
    blob(0.32, 0.31, 0.28, -0.26, 0.5, 0, fur, 0.05);
    limb([0.36, 0.56, 0], [0.62, 0.7, 0], 0.22, 0.16, fur);
    limb([0.6, 0.71, 0], [0.86, 0.66, 0], 0.15, 0.125, '#5c422a');
    [-1, 1].forEach((s) => {
        blob(0.035, 0.045, 0.025, 0.56, 0.86, s * 0.1, '#5d3f24', 0);
        limb([0.3, 0.36, s * 0.16], [0.31, 0.04, s * 0.16], 0.09, 0.055, '#6b4a2a');
        limb([-0.36, 0.36, s * 0.17], [-0.34, 0.04, s * 0.17], 0.11, 0.055, '#6b4a2a');
    });
    return done();
}

/** Кайман на поверхности: видны глаза, ноздри и гребни спины. */
export function caimanGeometry() {
    const { blob, limb, done } = sculptor();
    const skin = '#4a4a34';
    limb([-0.5, 0, 0], [0.7, 0.02, 0], 0.2, 0.17, skin);
    limb([0.7, 0, 0], [1.32, -0.02, 0], 0.15, 0.085, skin);
    limb([-0.5, 0, 0], [-1.9, -0.05, 0.25], 0.17, 0.03, skin);
    [-1, 1].forEach((s) => {
        blob(0.055, 0.05, 0.045, 0.78, 0.145, s * 0.09, '#5c5a3c', 0);
        blob(0.03, 0.025, 0.025, 1.34, 0.06, s * 0.035, skin, 0);
        for (let i = 0; i < 17; i += 1) blob(0.045, 0.045, 0.02, 0.5 - i * 0.13, 0.17 - Math.max(0, i - 7) * 0.012, s * (0.075 - i * 0.003) + Math.max(0, i - 8) * 0.02, '#3b3b2a', 0);
    });
    return done();
}

/** Ара на ветке. Смотрит вдоль +x, хвост вниз. */
export function macawGeometry(blue) {
    const { blob, limb, done } = sculptor();
    const main = blue ? '#1f63c8' : '#c4170f';
    blob(0.1, 0.17, 0.095, 0, 0.2, 0, blue ? '#e8a91c' : main, 0.03);
    blob(0.085, 0.085, 0.078, 0.04, 0.41, 0, main, 0.02);
    blob(0.045, 0.05, 0.052, 0.085, 0.4, 0, '#efe6d8', 0);
    limb([0.11, 0.425, 0], [0.155, 0.355, 0], 0.035, 0.012, '#26211d');
    [-1, 1].forEach((s) => {
        const wing = [-0.03, 0.29, s * 0.085];
        limb(wing, [-0.08, 0.05, s * 0.07], 0.055, 0.03, main);
        limb([-0.06, 0.16, s * 0.088], [-0.13, -0.09, s * 0.045], 0.036, 0.014, blue ? '#1b4fa8' : '#e0b020');
        limb([-0.09, 0.05, s * 0.07], [-0.17, -0.2, s * 0.03], 0.026, 0.01, '#1d4fb4');
    });
    limb([-0.07, 0.06, 0], [-0.22, -0.52, 0], 0.045, 0.012, main);
    return done();
}
