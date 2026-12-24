import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, noise2, ridged } from './noise';
import { seededRandom } from './geo';
import { sculptor } from './sculpt';

/** Формы тайги: земля и озеро, ели, осины, грибница, лось. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Участок, для которого построена карта леса. */
export const WOODS = { size: 240, x: 0, z: -44 };
/** Солнце встаёт из-за леса слева: осины светятся насквозь. */
export const DAWN = [-0.66, 0.36, -0.5];
/** Откуда пошёл огонь и как далеко он дойдёт. */
export const FIRE = { x: 5, z: -33, r: 23 };
export const CABIN = { x: 15.5, z: -13.5, turn: -0.35 };
export const MOOSE = { x: -5.2, z: 17.5, turn: 0.35 };
/** Поваленная ель на переднем плане. */
export const LOG = { x: 6.6, z: 24.6, turn: 0.42 };
/** Ели у самого края кадра: рамка для озера. */
const FRAME = [[-7.6, 20.4, 0.98], [-9.6, 22.4, 1.2], [10.9, 20.2, 1.08], [12.9, 22, 0.86], [-11, 18.6, 0.7]];
/** Мостки: от берега у сруба в озеро. */
export const DOCK = { x: 11.6, z: -8.6, turn: 1.9, length: 5.4 };

/** Озеро: больше нуля — вода, меньше — суша. */
export function pond(x, z) {
    const main = 1 - Math.hypot((x + 4) / 27, (z - 3) / 14.5) + fbm(x * 0.06, z * 0.06, 3, 15) * 0.34;
    // Заводь уходит в глубину леса — взгляду есть куда идти
    const bay = 1 - Math.hypot((x + 12 + (z + 20) * 0.35) / 8.5, (z + 19) / 19) + fbm(x * 0.09, z * 0.09, 2, 6) * 0.3;
    return Math.max(main, bay);
}

export function woodsHeight(x, z) {
    const w = pond(x, z);
    const land = Math.max(0, -w);
    // Канадский щит: пологие гранитные лбы, сглаженные ледником
    let y = 0.32 + Math.min(1.1, land * 2.4) + fbm(x * 0.045, z * 0.045, 4, 21) * 1.5 * ramp(0.02, 0.5, land);
    y += ramp(0.25, 0.9, land) * ramp(0.42, 0.8, ridged(x * 0.03, z * 0.03, 3, 4)) * 1.5;
    y += ramp(-24, -120, z) * (13 + fbm(x * 0.018, z * 0.018, 3, 9) * 13);
    y += ramp(40, 110, Math.abs(x)) * (7 + fbm(x * 0.02, z * 0.02, 2, 31) * 6);
    y = Math.max(0.16, y);
    if (w > -0.03) y = mix(Math.min(y, 0.22), -0.2 - ramp(0, 0.5, w) * 3, ramp(-0.03, 0.035, w));
    return y;
}

/** Когда огонь дойдёт до точки: 0 — сразу, 1 — последней; больше 1.2 — не дойдёт. */
export const fireAt = (x, z) => Math.hypot(x - FIRE.x, (z - FIRE.z) * 1.15) / FIRE.r + noise2(x * 0.13, z * 0.13, 7) * 0.24
    // Двор сруба расчищен: огонь обходит его стороной
    + ramp(9, 4, Math.hypot(x - CABIN.x, z - CABIN.z)) * 0.8;

export function woodsGeometry(segments) {
    const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const half = 150;
    const spread = (t) => Math.sign(t) * half * (0.26 * Math.abs(t) + 0.74 * Math.abs(t) ** 2.4);
    for (let i = 0; i < pos.count; i += 1) {
        const x = spread(pos.getX(i));
        const z = spread(pos.getZ(i)) + 2;
        pos.setXYZ(i, x, woodsHeight(x, z), z);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

// ─── Расстановка леса ───────────────────────────────────────────────────────

/** Просветы: вид от камеры на озеро, двор сруба, лось. */
function open(x, z) {
    if (Math.hypot(x - CABIN.x, z - CABIN.z) < 5.2) return true;
    if (Math.hypot(x - DOCK.x, z - DOCK.z) < 3) return true;
    if (Math.hypot(x - MOOSE.x, z - MOOSE.z) < 3) return true;
    // Поляна перед зрителем расширяется к воде
    return z > 12 && Math.abs(x - 1) < 15 - (z - 12) * 0.12;
}

/**
 * Деревья: ели стеной, осины золотыми куртинами вдоль воды. Сетка с
 * дрожанием вместо случайных точек: стволы не слипаются, и лес ровной густоты.
 */
export function plantWoods({ step = 2.3 } = {}) {
    const rand = seededRandom(0x7a16a);
    const trees = [];
    for (let z = 46; z > -132; z -= step * mix(1, 1.5, ramp(-40, -110, z))) {
        const wide = z > 10 ? 62 : 84;
        for (let x = -wide; x < wide; x += step) {
            const px = x + (rand() - 0.5) * step * 0.95;
            const pz = z + (rand() - 0.5) * step * 0.95;
            const u = rand();
            const v = rand();
            const r = rand() * Math.PI * 2;
            const w = pond(px, pz);
            if (w > -0.09 || open(px, pz) || u > 0.9) continue;
            const grove = noise2(px * 0.055, pz * 0.055, 12) + ramp(-0.55, -0.1, w) * 0.22;
            const gold = grove > 0.27 && v > 0.22;
            const shore = ramp(-0.12, -0.4, w);
            const k = (gold ? 0.62 + v * 0.35 : 0.62 + v * v * 0.75) * mix(0.72, 1, shore);
            trees.push({ x: px, y: woodsHeight(px, pz) - 0.08, z: pz, k, r, u: u / 0.9, v, gold, fire: fireAt(px, pz) });
        }
    }
    FRAME.forEach(([x, z, k], i) => {
        trees.push({ x, y: woodsHeight(x, z) - 0.08, z, k, r: i * 1.7, u: 0.12 + i * 0.19, v: 0.5, gold: false, fire: fireAt(x, z) });
    });
    return trees;
}

/** Карта леса для шейдеров: R — земля, G — верх крон, B — золото осин, A — очередь огня. */
export function woodsTexture(trees, n = 320) {
    const { size, x: cx, z: cz } = WOODS;
    const top = new Float32Array(n * n);
    const ground = new Float32Array(n * n);
    const gold = new Float32Array(n * n);
    const data = new Uint16Array(n * n * 4);
    const cell = size / n;
    const half = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < n * n; i += 1) {
        const x = cx + (((i % n) + 0.5) / n - 0.5) * size;
        const z = cz + ((Math.floor(i / n) + 0.5) / n - 0.5) * size;
        ground[i] = woodsHeight(x, z);
        top[i] = ground[i];
        data[i * 4 + 3] = half(fireAt(x, z));
    }
    trees.forEach((t) => {
        const gx = ((t.x - cx) / size + 0.5) * n;
        const gz = ((t.z - cz) / size + 0.5) * n;
        const tall = (t.gold ? 6.4 : 8.4) * t.k;
        const reach = t.gold ? 2.6 : 1.5;
        const far = Math.ceil((reach * 1.6) / cell);
        for (let j = Math.floor(gz) - far; j <= gz + far; j += 1) {
            for (let i = Math.floor(gx) - far; i <= gx + far; i += 1) {
                if (i < 0 || j < 0 || i >= n || j >= n) continue;
                const d = Math.hypot(i + 0.5 - gx, j + 0.5 - gz) * cell;
                const at = j * n + i;
                top[at] = Math.max(top[at], t.y + tall * (1 - (d / reach) ** (t.gold ? 3 : 1)));
                if (t.gold) gold[at] = Math.max(gold[at], 1 - d / (reach * 1.6));
            }
        }
    });
    for (let i = 0; i < n * n; i += 1) {
        data[i * 4] = half(ground[i]);
        data[i * 4 + 1] = half(top[i]);
        data[i * 4 + 2] = half(gold[i]);
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

// ─── Грибница ───────────────────────────────────────────────────────────────

/** Участок земли перед зрителем, где видна подземная сеть. */
export const WEB = { size: 52, x: 0, z: 22 };

/**
 * Нити от ствола к стволу и к грибам: извилистые, с боковыми корешками.
 * R — яркость нити, G — путь вдоль неё (по нему бежит сигнал).
 */
export function myceliumTexture(nodes, n = 512) {
    const data = new Uint8Array(n * n * 4);
    const rand = seededRandom(0x3f11);
    const spot = (x, z, power, phase, wide) => {
        const gx = ((x - WEB.x) / WEB.size + 0.5) * n;
        const gz = ((z - WEB.z) / WEB.size + 0.5) * n;
        const far = Math.ceil(wide * 2);
        for (let j = Math.floor(gz) - far; j <= gz + far; j += 1) {
            for (let i = Math.floor(gx) - far; i <= gx + far; i += 1) {
                if (i < 0 || j < 0 || i >= n || j >= n) continue;
                const glow = power * Math.exp(-(((i + 0.5 - gx) ** 2 + (j + 0.5 - gz) ** 2) / (wide * wide)));
                const at = (j * n + i) * 4;
                if (glow * 255 > data[at]) { data[at] = glow * 255; data[at + 1] = (phase % 1) * 255; }
            }
        }
    };
    const thread = (x0, z0, x1, z1, power, phase, branch) => {
        const long = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.ceil(long / 0.07);
        const seed = rand() * 90;
        const [nx, nz] = [-(z1 - z0) / long, (x1 - x0) / long];
        for (let i = 0; i <= steps; i += 1) {
            const t = i / steps;
            const off = Math.sin(Math.PI * t) * (fbm(t * long * 0.45 + seed, seed, 3, 8) * 1.5);
            const x = mix(x0, x1, t) + nx * off;
            const z = mix(z0, z1, t) + nz * off;
            spot(x, z, power, phase + t * long * 0.11, (branch ? 1.05 : 0.75) * (n / 640));
            if (branch && rand() < 0.045) {
                const a = rand() * 6.283;
                const l = 0.5 + rand() * 1.5;
                thread(x, z, x + Math.cos(a) * l, z + Math.sin(a) * l, power * 0.6, phase + t * long * 0.11, false);
            }
        }
    };
    let links = 0;
    nodes.forEach((a, i) => {
        // Каждый узел держится за трёх ближайших соседей
        nodes.map((b, j) => ({ b, j, d: Math.hypot(a.x - b.x, a.z - b.z) }))
            .filter(({ j, d }) => j > i && d < 9)
            .sort((p, q) => p.d - q.d)
            .slice(0, 3)
            .forEach(({ b }) => { links += 1; thread(a.x, a.z, b.x, b.z, 0.75 + rand() * 0.25, rand(), true); });
    });
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    tex.userData = { links };
    return tex;
}

// ─── Деревья ────────────────────────────────────────────────────────────────

/** Копит треугольники дерева: место, нормаль, цвет и метку листа (u, v, вид). */
function grower() {
    const position = [];
    const normal = [];
    const color = [];
    const leaf = [];
    const push = (p, n, tone, l) => { position.push(...p); normal.push(...n); color.push(tone, tone, tone); leaf.push(...l); };
    return {
        quad(a, b, c, d, n, tones, la, lb, lc, ld) {
            push(a, n, tones[0], la); push(b, n, tones[0], lb); push(c, n, tones[1], lc);
            push(a, n, tones[0], la); push(c, n, tones[1], lc); push(d, n, tones[1], ld);
        },
        /** Ствол или сук: сужающаяся труба. kind 0 — кора, 3 — береста. */
        tube(points, radii, sides, kind, tone = 1) {
            for (let i = 0; i < points.length - 1; i += 1) {
                for (let s = 0; s < sides; s += 1) {
                    const at = (j, q) => {
                        const a = (q / sides) * Math.PI * 2;
                        return [[points[j][0] + Math.cos(a) * radii[j], points[j][1], points[j][2] + Math.sin(a) * radii[j]], [Math.cos(a), 0.12, Math.sin(a)], tone, [q / sides, points[j][1], kind]];
                    };
                    const [a, b, c, d] = [at(i, s), at(i, s + 1), at(i + 1, s + 1), at(i + 1, s)];
                    [a, c, b, a, d, c].forEach((v) => push(...v));
                }
            }
        },
        done() {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
            geo.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 3));
            return geo;
        },
    };
}

const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };

/**
 * Ель: мутовки поникших лап вокруг ствола. Каждая лапа — изогнутая лента,
 * хвою на ней вырезает шейдер. detail: 1 — вблизи,
 * 0.5 — вблизи в лёгком режиме, 0 — вдали: одни скрещённые силуэты.
 */
export function spruceGeometry(seed, detail) {
    const rand = seededRandom(seed * 1931);
    const g = grower();
    const tall = 8.2;
    const slim = 0.8 + rand() * 0.5;
    const whorls = detail === 1 ? 25 : 15;
    const arms = detail === 1 ? 7 : 6;
    g.tube([[0, 0, 0], [0.02, tall * 0.4, 0], [0, tall * 0.97, 0]], [0.15, 0.085, 0.008], detail ? 7 : 4, 0);
    const base = 0.13 + rand() * 0.05;
    // Силуэты: вблизи закрывают просветы у ствола, вдали это всё дерево
    const cards = detail ? 2 : 3;
    const girth = slim * (detail ? 0.85 : 1.62);
    for (let i = 0; i < cards; i += 1) {
        const a = (i / cards) * Math.PI + rand() * 0.4;
        const [cx, sz] = [Math.cos(a) * girth, Math.sin(a) * girth];
        const low = tall * (base - 0.05);
        const tone = detail ? 0.42 : 0.72;
        const u = i + seed * 3;
        g.quad([-cx, low, -sz], [cx, low, sz], [cx, tall, sz], [-cx, tall, -sz], unit([-sz, 1.1, cx]), [tone * 0.75, tone * 1.15], [u, -1, 4], [u, 1, 4], [u + 0.999, 1, 4], [u + 0.999, -1, 4]);
    }
    if (!detail) return g.done();
    for (let w = 0; w < whorls; w += 1) {
        const t = w / (whorls - 1);
        const y = tall * mix(base, 0.975, t ** 0.93);
        const reach = slim * (1.42 * (1 - t) ** 0.82 + 0.1) * (0.82 + rand() * 0.34);
        const droop = mix(0.62, -0.35, t ** 1.3);
        for (let q = 0; q < arms; q += 1) {
            if (rand() < 0.07) continue;
            const a = (q / arms) * Math.PI * 2 + w * 2.4 + (rand() - 0.5) * 0.5;
            const long = reach * (0.78 + rand() * 0.4);
            const wide = (detail === 1 ? 0.3 : 0.44) * long + 0.09;
            // Лапы лежат не плашмя: с уровня глаз видна их ширина
            const roll = (rand() - 0.5) * 1.5;
            const [cx, sz] = [Math.cos(a), Math.sin(a)];
            const lift = (rand() - 0.5) * 0.14;
            const cuts = detail === 1 ? 3 : 2;
            const spine = (s) => {
                const out = long * s;
                // Лапа провисает и у конца снова приподнимается
                return [cx * out, y + lift - droop * long * (s * 0.95 - s * s * s * 0.32), sz * out];
            };
            const tone = 0.62 + rand() * 0.3;
            for (let c = 0; c < cuts; c += 1) {
                const [s0, s1] = [c / cuts, (c + 1) / cuts];
                const [p, r] = [spine(s0), spine(s1)];
                const width = (s) => wide * (0.42 + 1.25 * s * (1.25 - s));
                const side = (o, s, k) => [o[0] - sz * width(s) * k, o[1] + (roll * k - 0.12) * width(s), o[2] + cx * width(s) * k];
                const n = unit([cx * 0.75, 0.62, sz * 0.75]);
                // Внутри кроны темно, на концах лап светло
                g.quad(side(p, s0, -1), side(p, s0, 1), side(r, s1, 1), side(r, s1, -1), n, [tone * mix(0.3, 1, s0), tone * mix(0.3, 1.12, s1)], [s0, -1, 1], [s0, 1, 1], [s1, 1, 1], [s1, -1, 1]);
            }
        }
    }
    return g.done();
}

/** Осина: белый ствол, тонкие сучья и пучки дрожащих листьев. */
export function aspenGeometry(seed, detail) {
    const rand = seededRandom(seed * 677);
    const g = grower();
    const tall = 6.3;
    const lean = [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6];
    const trunk = (t) => [lean[0] * t * t, tall * t, lean[1] * t * t];
    const cuts = detail ? 6 : 2;
    g.tube(Array.from({ length: cuts + 1 }, (_, i) => trunk(i / cuts)), Array.from({ length: cuts + 1 }, (_, i) => mix(0.115, 0.012, (i / cuts) ** 0.8)), detail ? 7 : 4, 3);
    const bunches = detail ? 58 : 17;
    const heart = [lean[0] * 0.5, tall * 0.7, lean[1] * 0.5];
    for (let i = 0; i < bunches; i += 1) {
        const t = mix(0.36, 1, (i + rand() * 0.6) / bunches);
        const a = i * 2.4 + rand();
        const out = (0.32 + rand() * 0.95) * Math.sin(Math.PI * Math.min(1, (t - 0.26) * 1.28)) ** 0.7 + 0.08;
        const from = trunk(t - 0.05);
        const at = [from[0] + Math.cos(a) * out, from[1] + 0.22 + out * 0.34, from[2] + Math.sin(a) * out];
        if (detail && i % 2 === 0) g.tube([from, at], [0.022, 0.006], 3, 0, 1.3);
        const size = (detail ? 0.33 : 0.62) * (0.8 + rand() * 0.5);
        const u = unit([rand() - 0.5, (rand() - 0.5) * 0.7, rand() - 0.5]);
        const w = unit([u[1] * 0.4 - u[2], u[2] * 0.2 + 0.7 * (rand() - 0.2), u[0] - u[1] * 0.3]);
        const n = unit([at[0] - heart[0], (at[1] - heart[1]) * 0.6 + 0.55, at[2] - heart[2]]);
        const corner = (p, q) => at.map((c, k) => c + (u[k] * p + w[k] * q) * size);
        const deep = 0.62 + 0.38 * Math.min(1, out / 1.1);
        const cell = i * 3.7;
        g.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), n, [deep * 0.92, deep * 1.08], [cell, 0, 2], [cell + 1, 0, 2], [cell + 1, 1, 2], [cell, 1, 2]);
    }
    return g.done();
}

/** Поваленный ствол: кора клочьями, обломки сучьев, сверху мох. Лежит вдоль x. */
export function logGeometry() {
    const { add, limb, done } = sculptor();
    const long = 6.4;
    const trunk = new THREE.CylinderGeometry(0.2, 0.31, long, 18, 40).rotateZ(Math.PI / 2);
    const pos = trunk.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const a = Math.atan2(z, y);
        const k = 1 + fbm(x * 0.9, a * 1.6, 3, 5) * 0.22 + noise2(x * 5, a * 4, 3) * 0.08;
        pos.setXYZ(i, x + (Math.abs(x) > long / 2 - 0.01 ? noise2(y * 9, z * 9, 2) * 0.16 : 0), y * k + Math.sin(x * 0.5) * 0.05, z * k);
    }
    trunk.computeVertexNormals();
    add(trunk, '#4b3a2c');
    for (let i = 0; i < 9; i += 1) {
        const x = -2.7 + i * 0.66;
        const a = -1.1 + ((i * 2.4) % 2.2);
        const l = 0.42 + ((i * 0.37) % 0.4);
        limb([x, Math.cos(a) * 0.2, Math.sin(a) * 0.2], [x + 0.14, Math.cos(a) * l, Math.sin(a) * l], 0.04, 0.012, '#6a5a4b');
    }
    const geo = done();
    // Мох нарастает сверху и пятнами
    const { position, normal, color } = geo.attributes;
    const moss = new THREE.Color('#5c6a22');
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i += 1) {
        const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
        if (Math.hypot(y, z) > 0.42) continue;
        const grow = ramp(0.35, 0.85, normal.getY(i) + fbm(x * 1.4, z * 3, 3, 8) * 0.9);
        c.fromBufferAttribute(color, i).multiplyScalar(0.7 + noise2(x * 9, z * 14 + y * 9, 6) * 0.5).lerp(moss, grow * 0.9);
        color.setXYZ(i, c.r, c.g, c.b);
    }
    return geo;
}

/** Мухомор и подберёзовик: шляпка на ножке. */
export function mushroomGeometry(red) {
    const paint = (geo, color) => {
        const flat = geo.index ? geo.toNonIndexed() : geo;
        flat.deleteAttribute('uv');
        const c = new THREE.Color(color);
        flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flat.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
        return flat;
    };
    const cap = [[0, 0.42], [0.1, 0.41], [0.19, 0.36], [0.245, 0.285], [0.24, 0.262], [0.13, 0.27], [0.04, 0.28]].map(([x, y]) => new THREE.Vector2(x, y));
    const stem = [[0.062, 0], [0.05, 0.06], [0.038, 0.18], [0.036, 0.29]].map(([x, y]) => new THREE.Vector2(x, y));
    const parts = [paint(new THREE.LatheGeometry(cap.reverse(), 16), red ? '#b3200f' : '#6d4526'), paint(new THREE.LatheGeometry(stem, 9), '#e6dcc6')];
    if (red) {
        for (let i = 0; i < 17; i += 1) {
            const a = i * 2.4;
            const t = Math.sqrt((i + 0.5) / 17);
            const r = 0.225 * t;
            const y = 0.42 - 0.13 * t ** 2.4;
            parts.push(paint(new THREE.IcosahedronGeometry(0.014 + (i % 3) * 0.004, 1).translate(Math.cos(a) * r, y, Math.sin(a) * r), '#f3ead8'));
        }
        parts.push(paint(new THREE.ConeGeometry(0.07, 0.03, 10, 1, true).translate(0, 0.21, 0), '#efe6d2'));
    }
    return mergeGeometries(parts);
}

/** Лось: высокие ноги, горб, лопаты рогов. Смотрит вдоль +x. */
export function mooseGeometry() {
    const { blob, limb, add, done } = sculptor();
    const hide = '#6e523c';
    const dark = '#4b382a';
    const pale = '#a8977f';
    blob(0.92, 0.5, 0.4, 0, 1.62, 0, hide, 0.07);
    blob(0.62, 0.55, 0.39, 0.46, 1.74, 0, hide, 0.05);
    blob(0.72, 0.36, 0.29, 0.34, 1.95, 0, hide, 0.04);
    blob(0.56, 0.47, 0.39, -0.55, 1.62, 0, hide, 0.05);
    limb([0.78, 1.95, 0], [1.34, 2.2, 0], 0.32, 0.19, hide);
    limb([1.32, 2.24, 0], [1.84, 1.93, 0], 0.17, 0.115, dark);
    blob(0.17, 0.125, 0.115, 1.9, 1.9, 0, dark, 0.03);
    limb([1.32, 2.02, 0], [1.3, 1.72, 0], 0.075, 0.03, dark);
    [-1, 1].forEach((side) => {
        limb([1.18, 2.36, side * 0.12], [1.06, 2.5, side * 0.32], 0.05, 0.02, hide);
        limb([0.58, 1.5, side * 0.23], [0.62, 0.86, side * 0.21], 0.17, 0.075, hide);
        limb([0.62, 0.86, side * 0.21], [0.6, 0.06, side * 0.21], 0.062, 0.048, pale);
        limb([-0.7, 1.5, side * 0.23], [-0.84, 0.9, side * 0.21], 0.2, 0.08, hide);
        limb([-0.84, 0.9, side * 0.21], [-0.72, 0.06, side * 0.21], 0.06, 0.048, pale);
        // Рог: стебель, широкая лопата и отростки по краю
        limb([1.24, 2.42, side * 0.09], [1.18, 2.52, side * 0.42], 0.042, 0.04, '#a58a63');
        const palm = new THREE.SphereGeometry(1, 14, 8).scale(0.3, 0.035, 0.4).rotateX(-side * 0.72).rotateY(side * 0.2).translate(1.1, 2.76, side * 0.68);
        palm.computeVertexNormals();
        add(palm, '#a58a63');
        for (let i = 0; i < 6; i += 1) {
            const a = -0.5 + i * 0.42;
            const from = [1.1 + Math.cos(a + 0.6) * 0.24, 2.84 + i * 0.012, side * (0.84 + Math.sin(a + 0.6) * 0.1)];
            limb(from, [from[0] + Math.cos(a + 0.6) * 0.14, from[1] + 0.27, from[2] + side * (0.08 + Math.sin(a) * 0.1)], 0.032, 0.009, '#b79d76');
        }
    });
    return done();
}

/** Кустик черники: горсть листьев у самой земли. */
export function shrubGeometry(seed) {
    const rand = seededRandom(seed * 443);
    const g = grower();
    for (let i = 0; i < 13; i += 1) {
        const a = i * 2.4;
        const out = 0.1 + rand() * 0.3;
        const at = [Math.cos(a) * out, 0.1 + rand() * 0.26, Math.sin(a) * out];
        if (i % 3 === 0) g.tube([[0, 0, 0], at], [0.012, 0.004], 3, 0);
        const size = 0.13 + rand() * 0.07;
        const u = unit([Math.cos(a + 1.4), (rand() - 0.5) * 0.5, Math.sin(a + 1.4)]);
        const w = unit([Math.cos(a) * 0.7, 0.6 + rand() * 0.3, Math.sin(a) * 0.7]);
        const corner = (p, q) => at.map((c, k) => c + (u[k] * p + w[k] * q) * size);
        const cell = i * 5.3;
        g.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), unit([at[0], 0.7, at[2]]), [0.6, 1.1], [cell, 0, 2], [cell + 1, 0, 2], [cell + 1, 1, 2], [cell, 1, 2]);
    }
    return g.done();
}

/** Поляна перед зрителем: точки, где accept согласен. */
export function strew(seed, count, box, gap, accept) {
    const rand = seededRandom(seed);
    const [x0, x1, z0, z1] = box;
    const out = [];
    for (let i = 0; i < count * 14 && out.length < count; i += 1) {
        const x = mix(x0, x1, rand());
        const z = mix(z0, z1, rand());
        const w = pond(x, z);
        if (!accept(w, x, z)) continue;
        if (gap && out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
        out.push({ x, y: woodsHeight(x, z), z, u: rand(), v: rand(), r: rand() * Math.PI * 2 });
    }
    return out;
}
