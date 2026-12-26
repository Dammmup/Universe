import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, noise2 } from './noise';
import { withLite } from './detail';
import { grower, spreadGround, unit } from './foliage';
import { seededRandom } from './geo';
import { leafUv, paddleEdge } from './leafForms';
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
            // Каждое восьмое дерево обгоняет соседей: верх полога — не стриженая изгородь
            const k = palm ? 0.75 + u * 0.55 : (giant ? 1.5 + v * 0.35 : 0.72 + u * 0.4 - edge * 0.12 + (u > 0.83 ? 0.24 : 0));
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
    /** Сколько неба видно с высоты y: под пологом темно, над кронами светло. */
    tex.userData = {
        light(x, y, z) {
            const i = Math.min(n - 1, Math.max(0, Math.floor(((x - cx) / size + 0.5) * n)));
            const j = Math.min(n - 1, Math.max(0, Math.floor(((z - cz) / size + 0.5) * n)));
            const [low, high] = [ground[j * n + i], top[j * n + i]];
            return mix(1, mix(0.32, 1, ramp(low + 0.5, Math.max(high, low + 3), y + 0.6)), ramp(1, 6, high - low));
        },
    };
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
// aLeaf: место в лист-атласе (lib/leafForms.js) и вид — 0 кора, от 1 ветка
// кроны, от 2 большой лист у земли; дробная часть — трепет на ветру.

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Какие ветки у породы: чем торчит крона и чем закрыта изнутри. */
const SPECIES = {
    laurel: { twigs: ['laurel', 'laurel', 'feather'], mass: ['mass'] },
    fig: { twigs: ['fig', 'fig', 'laurel'], mass: ['mass', 'spray'] },
    feather: { twigs: ['feather', 'feather', 'laurel'], mass: ['spray'] },
    kapok: { twigs: ['hand', 'hand', 'laurel'], mass: ['spray', 'mass'] },
    cecropia: { twigs: ['umbrella', 'umbrella', 'fig'], mass: ['mass'] },
};

/**
 * Карточка с веткой: base — черешок, axis — куда растёт, n — наружу кроны.
 * bow — насколько выгнута, cuts — на сколько колен согнута.
 */
function sprig(g, name, { base, axis, side, n, long, wide, bow = 0.16, cuts = 1, tones, flip = false, kind = 1, loose = 0.9 }) {
    const lift = unit(cross(side, axis));
    const up = dot(lift, n) < 0 ? -1 : 1;
    // Своя сторона карточки слышна в свете, но крона остаётся круглой
    const face = unit(n.map((q, k) => q + lift[k] * up * 0.45));
    g.sheet(Array.from({ length: cuts + 1 }, (_, i) => {
        const t = i / cuts;
        const out = bow * long * (4 * t * (1 - t) - 0.55 * t * t) * up;
        return [-1, 1].map((s) => ({
            p: base.map((q, k) => q + axis[k] * long * t + side[k] * wide * s + lift[k] * out),
            n: face,
            tone: mix(tones[0], tones[1], t),
            leaf: [...leafUv(name, flip ? 0.5 - s / 2 : 0.5 + s / 2, t), kind + t * loose],
        }));
    }));
}

/** Тёмная середина купола: закрывает небо за ветками, сама из той же листвы. */
function heart(g, rand, [x, y, z], [rx, ry, rz], k, tone) {
    const ball = new THREE.IcosahedronGeometry(1, 0);
    const pos = ball.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
        const [s, t] = [0.05 + rand() * 0.3, 0.05 + rand() * 0.3];
        g.sheet([[0, 1], [2, 2]].map((row, r) => row.map((c, q) => {
            const d = [pos.getX(i + c), pos.getY(i + c), pos.getZ(i + c)];
            return { p: [x + d[0] * rx * k, y + d[1] * ry * k, z + d[2] * rz * k], n: d, tone: tone * mix(0.6, 1.1, d[1] * 0.5 + 0.5), leaf: [...leafUv('dense', s + (r ? 0.3 : q * 0.6), t + r * 0.6), 1] };
        })));
    }
}

/**
 * Крона из куполов. Снаружи — гроздья листвы черепицей, из них торчат живые
 * ветки; что спряталось внутрь соседнего купола, не строится вовсе, а в щелях
 * между куполами темно. Свет падает и по высоте: верх яркий, низ в тени.
 */
function crown(g, rand, lobes, { species = 'laurel', mass, twigs, size, cuts = 1, core = 0.6, floor = -0.55, kind = 1 }) {
    const { twigs: outer, mass: inner } = SPECIES[species];
    const low = Math.min(...lobes.map((l) => l.at[1] - l.r[1]));
    const high = Math.max(...lobes.map((l) => l.at[1] + l.r[1]));
    const mid = [0, 1, 2].map((k) => lobes.reduce((s, l) => s + l.at[k], 0) / lobes.length);
    lobes.forEach((lobe, own) => {
        if (core) heart(g, rand, lobe.at, lobe.r, core, 0.34);
        const spin = rand() * 6.283;
        [[mass, inner, 0.86, 1.18, true], [twigs, outer, 0.98, 1, false]].forEach(([count, cells, sink, grow, tile]) => {
            for (let i = 0; i < count; i += 1) {
                const h = mix(0.96, floor, (i + rand() * 0.8) / count);
                const a = spin + i * 2.4 + (tile ? 0 : 1.3) + rand() * 0.6;
                const ring = Math.sqrt(Math.max(0, 1 - h * h));
                const d = [Math.cos(a) * ring, h, Math.sin(a) * ring];
                const p = lobe.at.map((q, k) => q + d[k] * lobe.r[k] * sink);
                // Насколько точка утонула в соседних куполах
                let gap = 0;
                let lost = false;
                lobes.forEach((o, k) => {
                    if (k === own) return;
                    const far = Math.hypot(...p.map((q, c) => (q - o.at[c]) / o.r[c]));
                    if (far < 0.7) lost = true;
                    gap += Math.max(0, 1.3 - far);
                });
                if (lost) continue;
                const out = unit(p.map((q, k) => q - mid[k]));
                const n = unit(d.map((q, k) => q * 0.75 + out[k] * 0.45 + (k === 1 ? 0.22 : 0)));
                const wry = (v) => (rand() - 0.5) * v;
                // Черепица лежит по куполу, ветка торчит из него и клонится вниз
                const jut = tile ? 0.12 + rand() * 0.25 : 0.45 + rand() * 0.55;
                const axis = unit([Math.cos(a) * h * 0.8 + d[0] * jut + wry(0.6), -ring * 0.9 + d[1] * jut + 0.1 + wry(0.5), Math.sin(a) * h * 0.8 + d[2] * jut + wry(0.6)]);
                const side = unit(cross(axis, unit(n.map((q) => q + wry(0.9)))));
                const s = size * grow * (0.78 + rand() * 0.44);
                const shade = mix(0.42, 1.1, ramp(low, high, p[1]) ** 0.8) * Math.exp(-gap * 0.75) * (0.82 + rand() * 0.36);
                sprig(g, cells[Math.floor(rand() * cells.length)], {
                    base: p.map((q, k) => q - axis[k] * s * (tile ? 1 : 0.62)), axis, side, n, long: s * 2, wide: s,
                    cuts, tones: [shade * (tile ? 0.8 : 0.62), shade * 1.12], flip: rand() > 0.5, kind,
                });
            }
        });
    });
}

/**
 * Дерево полога: голый ствол, развилка, несколько куполов. detail: 1 — рядом,
 * 0.5 — за рекой, 0 — вдали, -1 — задние ряды, где видны одни макушки.
 */
export function canopyGeometry(seed, detail) {
    const rand = seededRandom(seed * 911);
    const g = grower();
    const species = ['laurel', 'fig', 'feather', 'cecropia', 'laurel'][seed % 5];
    const tall = 8.4;
    const lean = [(rand() - 0.5) * 1.4, (rand() - 0.5) * 1.4];
    const trunk = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    const fine = detail === 1;
    const mid = detail > 0;
    const spots = Array.from({ length: 7 }, (_, i) => {
        const a = i * 2.4 + rand();
        const out = i === 0 ? 0.2 : 1.3 + rand() * 1.15;
        return { a, out, y: tall + 1.05 - out * 0.5 + rand() * 0.8, r: 1.15 + rand() * 0.7, bend: rand() };
    });
    const cuts = mid ? (fine ? 5 : 3) : 1;
    // Внизу под пологом темно — ствол светлеет к кроне
    if (detail >= 0) g.tube(Array.from({ length: cuts + 1 }, (_, i) => trunk(i / cuts)), Array.from({ length: cuts + 1 }, (_, i) => mix(0.25, 0.11, i / cuts) + (i === 0 ? 0.13 : 0)), fine ? 8 : (mid ? 6 : 4), 0, 0.62);
    const few = detail < 0 ? 2 : (mid ? 7 : 3);
    const swell = detail < 0 ? 1.55 : (mid ? 1 : 1.35);
    const lobes = spots.slice(0, few).map(({ a, out, y, r }) => ({ at: [lean[0] + Math.cos(a) * out, y, lean[1] + Math.sin(a) * out], r: [r * swell, r * swell * 0.74, r * swell] }));
    if (mid) lobes.forEach(({ at }, i) => g.tube([trunk(0.7 + spots[i].bend * 0.16), at], [0.085, 0.03], fine ? 4 : 3, 0, 0.7));
    crown(g, rand, lobes, {
        species, cuts: fine ? 2 : 1, core: mid ? 0.62 : 0,
        mass: fine ? 11 : (mid ? 8 : 9), twigs: fine ? 15 : (mid ? 7 : 3),
        size: fine ? 0.6 : (mid ? 0.72 : (detail < 0 ? 1.15 : 0.98)),
    });
    return g.done();
}

/** Дерево у зрителя: в тени и в воде хватает того, что стоит за рекой. */
export const nearTree = (seed) => withLite(canopyGeometry(seed, 1), canopyGeometry(seed, 0.5));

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
    g.solid(body, 0, (x, h, z) => mix(1.7, 1.15, Math.min(1, Math.hypot(x, z) - 0.4)) * (h < 0.3 ? 0.7 : 1) * 0.62);
    const lobes = Array.from({ length: 13 }, (_, i) => {
        const a = i * 2.4 + rand() * 0.4;
        const out = i === 0 ? 0.3 : 1.7 + rand() * 3.6;
        const at = [Math.cos(a) * out, tall + 0.5 - out * 0.1 + rand() * 1.3, Math.sin(a) * out];
        g.tube([[0, tall * 0.86, 0], [at[0] * 0.55, tall * 0.96, at[2] * 0.55], at], [0.26, 0.15, 0.05], detail ? 6 : 4, 0, 0.75);
        const r = 1.35 + rand() * 0.85;
        return { at, r: [r, r * 0.46, r] };
    });
    crown(g, rand, lobes, { species: 'kapok', mass: detail ? 12 : 6, twigs: detail ? 17 : 12, size: detail ? 0.62 : 0.8, cuts: detail ? 2 : 1, core: detail ? 0.6 : 0 });
    return g.done();
}

/**
 * Длинный лист желобком: вайя пальмы и папоротника, весло геликонии. wide —
 * половина ширины, droop — насколько поникли края, back — где начинается
 * пластинка (у сердцевидного листа доли заходят за черешок).
 */
function frond(g, name, { from, dir, long, wide, rise, sag, cuts, tone, fold = 0.28, kind = 1, across = 1, back = 0, roll = 0, edge = null }) {
    const spine = (t) => [from[0] + dir[0] * long * t * (1 - 0.12 * t), from[1] + long * (rise * t - sag * t * t), from[2] + dir[1] * long * t * (1 - 0.12 * t)];
    const steps = Array.from({ length: cuts + 1 }, (_, i) => i / cuts);
    g.sheet(steps.map((t) => {
        const q = t - back;
        const p = spine(q);
        const slope = rise - 2 * sag * q;
        const up = unit([-dir[0] * slope, 1, -dir[1] * slope]);
        const side = unit([-dir[1] * Math.cos(roll), Math.sin(roll), dir[0] * Math.cos(roll)]);
        return Array.from({ length: across * 2 + 1 }, (_, j) => {
            const s = (j / across - 1) * (edge ? edge(t) : 1);
            const m = Math.abs(s);
            // Две половины приподняты желобком, края загнуты вниз
            const lift = wide * (fold * m * 2 - fold * 1.1 * m * m);
            const n = unit(up.map((v, k) => v - side[k] * s * fold * (1.2 - 1.6 * m) + (k === 1 ? 0.12 : 0)));
            return { p: p.map((v, k) => v + side[k] * s * wide + up[k] * lift), n, tone: tone * mix(0.62, 1.04, t), leaf: [...leafUv(name, 0.5 + s / 2, t), kind + t * 0.9] };
        });
    }));
}

/** Пальма асаи: тонкий высокий ствол и шапка дугой. */
export function acaiGeometry(seed, detail) {
    const rand = seededRandom(seed * 557);
    const g = grower();
    const tall = 6.6;
    const lean = [(rand() - 0.5) * 1.5, (rand() - 0.5) * 1.5];
    const cuts = detail ? 7 : 2;
    const at = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    g.tube(Array.from({ length: cuts + 1 }, (_, i) => at(i / cuts)), Array.from({ length: cuts + 1 }, (_, i) => mix(0.13, 0.075, i / cuts)), detail ? 7 : 4, 0, 0.8);
    const count = detail ? 15 : 9;
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.3;
        const t = i / count;
        frond(g, 'palm', { from: at(1), dir: [Math.cos(a), Math.sin(a)], long: 2.5 + rand() * 0.6, wide: 0.72, rise: mix(1.05, 0.05, t), sag: mix(0.95, 0.72, t), cuts: detail ? 6 : 3, tone: mix(1.1, 0.62, t) * (0.85 + rand() * 0.3), fold: -0.35, roll: (rand() - 0.5) * 0.5 });
    }
    return g.done();
}

/** Папоротник: розетка вай у земли. */
export function fernGeometry(seed, count = 10) {
    const rand = seededRandom(seed * 313);
    const g = grower();
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.4;
        frond(g, 'fern', { from: [0, 0.03, 0], dir: [Math.cos(a), Math.sin(a)], long: 0.95 + rand() * 0.4, wide: 0.17, rise: 0.85 + rand() * 0.4, sag: 0.95, cuts: 5, tone: 0.75 + rand() * 0.35, fold: -0.2, roll: (rand() - 0.5) * 0.4 });
    }
    return g.done();
}

/** Большие листья на черешках: монстера с филодендроном и геликония (вёсла). */
export function broadleafGeometry(seed, tall) {
    const rand = seededRandom(seed * 197);
    const g = grower();
    const count = tall ? 8 : 12;
    for (let i = 0; i < count; i += 1) {
        const a = i * 2.4 + rand() * 0.5;
        const dir = [Math.cos(a), Math.sin(a)];
        const stem = tall ? 0.9 + rand() * 0.9 : 0.35 + rand() * 0.7;
        const lean = tall ? 0.22 : 0.62;
        const tip = [dir[0] * stem * lean, stem * (tall ? 1 : 0.8), dir[1] * stem * lean];
        const knee = [tip[0] * 0.36, tip[1] * 0.6, tip[2] * 0.36];
        g.tube([[0, 0, 0], knee, tip], [0.026, 0.018, 0.012], 5, 0, 0.7);
        const tone = 0.72 + rand() * 0.4;
        if (tall) {
            frond(g, 'paddle', { from: tip, dir, long: 1.35 + rand() * 0.5, wide: 0.2 + rand() * 0.03, rise: 0.75, sag: 0.62, cuts: 15, across: 2, tone, fold: 0.42, kind: 2, back: 0.03, edge: paddleEdge, roll: (rand() - 0.5) * 0.7 });
        } else {
            const long = 0.66 + rand() * 0.34;
            // Пластинка висит почти отвесно, лицом наружу
            frond(g, (i + seed) % 3 ? 'heart' : 'monstera', { from: tip, dir, long, wide: long * 0.5, rise: 0.12, sag: 0.8, cuts: 6, across: 2, tone, fold: 0.3, kind: 2, back: 0.17, roll: (rand() - 0.5) * 0.9 });
        }
    }
    return g.done();
}

/** Опушка: куст, стеной закрывающий низ леса. detail: 1 — рядом, 0.5 — поодаль, 0 — вдали. */
export function thicketGeometry(seed, detail) {
    const rand = seededRandom(seed * 1213);
    const g = grower();
    const lobes = Array.from({ length: 3 }, (_, i) => {
        const a = i * 2.1 + rand();
        const r = 0.75 + rand() * 0.45;
        return { at: [Math.cos(a) * 0.75, 0.55 + rand() * 0.75, Math.sin(a) * 0.75], r: [r, r * 0.85, r] };
    });
    crown(g, rand, lobes, {
        species: ['cecropia', 'fig', 'laurel', 'feather'][seed % 4], cuts: detail === 1 ? 2 : 1, core: detail ? 0.6 : 0.5,
        mass: detail === 1 ? 8 : (detail ? 6 : 5), twigs: detail === 1 ? 13 : (detail ? 8 : 4), size: detail === 1 ? 0.44 : (detail ? 0.5 : 0.6), floor: -0.35,
    });
    return g.done();
}

/** Куст на берегу: в воде хватает той же формы попроще. */
export const nearThicket = (seed) => withLite(thicketGeometry(seed, 1), thicketGeometry(seed, 0.5));

/** Занавес лиан: плети с листьями, свисающие с опушки до воды. */
export function curtainGeometry(seed) {
    const rand = seededRandom(seed * 389);
    const g = grower();
    for (let i = 0; i < 12; i += 1) {
        const x = (i - 5.5) * 0.34 + (rand() - 0.5) * 0.3;
        const z = (rand() - 0.5) * 0.9;
        const name = rand() > 0.4 ? 'vine' : 'creeper';
        const wide = name === 'vine' ? 0.27 : 0.34;
        const long = wide * 8;
        const end = -(2.4 + rand() * 3.4);
        const a = (rand() - 0.5) * 2.2;
        const side = [Math.cos(a), 0, Math.sin(a)];
        const n = unit([rand() - 0.5, 0.45, 0.8]);
        // Плеть складывается от кончика вверх, лишнее прячется в кроне
        for (let y = end; y < 0; y += long * 0.98) {
            const tones = [mix(0.95, 0.55, Math.min(1, -y / 5.5)), mix(1, 0.6, Math.min(1, -(y + long) / 5.5))];
            sprig(g, name, { base: [x, y, z], axis: [0, 1, 0], side, n, long, wide, bow: 0, tones, flip: rand() > 0.5, loose: 0.25 });
        }
    }
    return g.done();
}

/** Одевает готовую форму в кору джунглей: лежачий ствол сверху зарастёт мхом. */
export function inBark(geometry) {
    const { position, normal } = geometry.attributes;
    const [leaf, color] = [new Float32Array(position.count * 3), new Float32Array(position.count * 3)];
    for (let i = 0; i < position.count; i += 1) {
        const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
        leaf.set([Math.atan2(z, y) / 6.283, x * 2, 0.25], i * 3);
        // Снизу ствол мокрый и тёмный
        color.fill(mix(0.34, 0.8, ramp(-0.9, 0.7, normal.getY(i))), i * 3, i * 3 + 3);
    }
    geometry.setAttribute('aLeaf', new THREE.BufferAttribute(leaf, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    return geometry;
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
        g.tube(pts, pts.map(() => r * (0.85 + rand() * 0.3)), 6, 0, 0.7);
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
