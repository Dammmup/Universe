import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, ridged } from './noise';
import { seededRandom } from './geo';

/** Формы океана: атолл, волны, пальмы, кораллы, рыбы, яхта. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

export const ATOLL = { x: 9, z: -13, r: 18 };

/** Точка в полярных координатах атолла: угол, расстояние, радиус кольца здесь. */
function polar(x, z) {
    const dx = (x - ATOLL.x) * 0.84;
    const dz = z - ATOLL.z;
    const a = Math.atan2(dz, dx);
    const ring = ATOLL.r + fbm(Math.cos(a) * 1.6 + 4, Math.sin(a) * 1.6, 3, 21) * 4.5;
    return { a, d: Math.hypot(dx, dz), ring };
}

/** Насколько кольцо поднялось над водой в этом направлении: острова и протоки. */
const motu = (a) => ramp(-0.12, 0.2, fbm(Math.cos(a) * 1.9 + 7.3, Math.sin(a) * 1.9 + 1.1, 2, 33));

export function seabed(x, z) {
    const { a, d, ring } = polar(x, z);
    const n = fbm(x * 0.055, z * 0.055, 4, 61);
    const fine = fbm(x * 0.35, z * 0.35, 3, 17);
    const out = d - ring;
    // Открытый океан: склон рифа круто уходит на глубину
    let y = mix(-1.05 + fine * 0.4, -12 + n * 4, ramp(4.5, 13, out));
    y -= ramp(12, 60, out) * 7;
    if (out < 0) {
        // Лагуна: светлый песок и редкие коралловые головы
        const heads = ramp(0.36, 0.62, fbm(x * 0.21, z * 0.21, 3, 44)) * 2.1;
        y = mix(-1.05 + fine * 0.4, -3.4 + n * 1.1 + heads, ramp(-3, -9, out));
    }
    // Острова на кольце: пологий пляж к лагуне и покруче к океану
    const land = motu(a) * Math.exp(-((out / (out < 0 ? 6.4 : 4.6)) ** 2));
    return y + land * (1.98 + n * 0.8 - fine * 0.25);
}

/** 1 — открытая зыбь, 0 — тихая вода лагуны за рифом. */
export function openness(x, z) {
    const { d, ring } = polar(x, z);
    return mix(0.1, 1, ramp(-1, 7, d - ring));
}

/** Где живёт риф: на мелководье вокруг кольца и на буграх лагуны. */
export function reefness(x, z) {
    const { d, ring } = polar(x, z);
    const y = seabed(x, z);
    const out = d - ring;
    const rim = ramp(0.5, 3, out) * ramp(12, 7, out);
    const heads = out < -4 ? ramp(-3.2, -2, y) : 0;
    return Math.max(rim, heads) * ramp(-0.15, -0.6, y);
}

/** Сетка гуще у центра кадра. grow — насколько резко растёт шаг к краю. */
function spreadPlane(reach, segments, near, grow) {
    const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const spread = (t) => reach * Math.sign(t) * (near * Math.abs(t) + (1 - near) * Math.abs(t) ** grow);
    for (let i = 0; i < pos.count; i += 1) pos.setXYZ(i, spread(pos.getX(i)), 0, spread(pos.getZ(i)));
    geo.deleteAttribute('uv');
    return geo;
}

export function seabedGeometry(segments) {
    const geo = spreadPlane(260, segments, 0.13, 2.8);
    const pos = geo.attributes.position;
    const zones = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i) + 4;
        const z = pos.getZ(i) - 6;
        const y = seabed(x, z);
        pos.setXYZ(i, x, y, z);
        zones[i * 2] = reefness(x, z);
        zones[i * 2 + 1] = ramp(0.4, 0.95, y + fbm(x * 0.4, z * 0.4, 2, 9) * 0.5);
    }
    // x — риф, y — зелень
    geo.setAttribute('aZone', new THREE.BufferAttribute(zones, 2));
    geo.computeVertexNormals();
    return geo;
}

export function waterGeometry(segments) {
    const geo = spreadPlane(470, segments, 0.1, 3);
    geo.computeVertexNormals();
    return geo;
}

export const DEPTH_REACH = 64;

/** Карта глубин для воды: R — высота дна, G — открытость волне. */
export function depthTexture(size = 256) {
    const data = new Uint16Array(size * size * 4);
    const half = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < size; j += 1) {
        for (let i = 0; i < size; i += 1) {
            const x = ((i + 0.5) / size * 2 - 1) * DEPTH_REACH;
            const z = ((j + 0.5) / size * 2 - 1) * DEPTH_REACH;
            const k = (j * size + i) * 4;
            data[k] = half(seabed(x, z));
            data[k + 1] = half(openness(x, z));
            data[k + 3] = half(1);
        }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

// ─── Волны ──────────────────────────────────────────────────────────────────

/**
 * Зыбь — сумма волн Герстнера: гребни острее впадин, частицы ходят по кругу.
 * Один список и для шейдера, и для яхты, которая на этих волнах качается.
 * [длина, высота, поворот от ветра в радианах]
 */
const SWELL = [[24, 0.27, 0], [15.7, 0.2, 0.42], [10.9, 0.14, -0.5], [7.1, 0.085, 0.8], [4.4, 0.05, -0.95], [2.9, 0.03, 0.3]];
const WIND = 2.55;
export const WAVES = SWELL.map(([length, amp, turn]) => {
    const k = (Math.PI * 2) / length;
    return { x: Math.cos(WIND + turn), z: Math.sin(WIND + turn), k, amp, w: Math.sqrt(9.8 * k) * 0.62 };
});
export const CREST = SWELL.reduce((sum, w) => sum + w[1], 0);

export function waveHeight(x, z, t, amp) {
    return WAVES.reduce((sum, w) => sum + Math.sin((x * w.x + z * w.z) * w.k - t * w.w) * w.amp, 0) * amp;
}

// ─── Растения и животные ────────────────────────────────────────────────────

/** Красит всю геометрию и оставляет только общие атрибуты. */
function painted(geo, low, high = low) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    const a = new THREE.Color(low);
    const b = new THREE.Color(high);
    const c = new THREE.Color();
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
        c.lerpColors(a, b, (pos.getY(i) - min.y) / Math.max(1e-4, max.y - min.y)).toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
}

/** Кокосовая пальма: изогнутый ствол и вайи из отдельных листьев. */
export function palmGeometry(seed, leaves = 13) {
    const rand = seededRandom(seed * 7331);
    const lean = 0.5 + rand() * 0.7;
    const height = 3.4 + rand() * 0.8;
    const bendAt = (t) => [lean * t * t, height * t * (1 - 0.06 * t), 0.12 * Math.sin(t * 5 + seed)];
    const trunk = new THREE.CylinderGeometry(1, 1, 1, 7, 12, true).translate(0, 0.5, 0);
    const tp = trunk.attributes.position;
    for (let i = 0; i < tp.count; i += 1) {
        const t = tp.getY(i);
        const [x, y, z] = bendAt(t);
        const r = 0.055 + 0.075 * (1 - t) ** 3 + 0.03 * (1 - t) + (Math.round(t * 12) % 2) * 0.007;
        tp.setXYZ(i, x + tp.getX(i) * r, y, z + tp.getZ(i) * r);
    }
    trunk.computeVertexNormals();
    const [hx, hy, hz] = bendAt(1);

    const position = [];
    const color = [];
    const dark = new THREE.Color('#4a7a28');
    const light = new THREE.Color('#b2c94e');
    const dry = new THREE.Color('#9a7a3c');
    const c = new THREE.Color();
    const push = (p, tone) => { position.push(...p); color.push(tone.r, tone.g, tone.b); };
    const fronds = 13;
    for (let f = 0; f < fronds; f += 1) {
        const turn = (f / fronds) * Math.PI * 2 * 2.618 + rand() * 0.3;
        const rise = 1.05 - (f / fronds) * 1.35;
        const length = 1.75 + rand() * 0.45;
        const dir = [Math.cos(turn), Math.sin(turn)];
        const spine = (t) => {
            const out = length * t * (1 - 0.16 * t);
            return [hx + dir[0] * out, hy + length * (rise * t * 0.75 - 1.05 * t * t), hz + dir[1] * out];
        };
        const old = f > fronds - 3;
        for (let i = 0; i < leaves; i += 1) {
            const t = 0.12 + (i / leaves) * 0.88;
            const p = spine(t);
            const q = spine(Math.min(1, t + 0.055));
            const reach = 0.5 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) ** 0.7;
            [-1, 1].forEach((side) => {
                const tip = spine(Math.min(1.06, t + 0.17));
                tip[0] += -dir[1] * side * reach;
                tip[1] -= reach * (0.42 + rand() * 0.3);
                tip[2] += dir[0] * side * reach;
                c.lerpColors(dark, old ? dry : light, 0.25 + rand() * 0.55);
                const root = c.clone().multiplyScalar(0.7);
                push(p, root); push(side > 0 ? q : tip, side > 0 ? root : c); push(side > 0 ? tip : q, side > 0 ? c : root);
            });
        }
    }
    const crown = new THREE.BufferGeometry();
    crown.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    crown.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    // Листья светятся насквозь: нормаль тянем вверх, чтобы крона не чернела
    crown.computeVertexNormals();
    const nr = crown.attributes.normal;
    const v = new THREE.Vector3();
    for (let i = 0; i < nr.count; i += 1) {
        v.fromBufferAttribute(nr, i);
        if (v.y < 0) v.negate();
        v.y += 0.6;
        v.normalize();
        nr.setXYZ(i, v.x, v.y, v.z);
    }
    const nuts = [0, 1, 2].map((i) => painted(new THREE.IcosahedronGeometry(0.075, 1).translate(hx + Math.cos(i * 2.1) * 0.12, hy - 0.1, hz + Math.sin(i * 2.1) * 0.12), '#6b4a24', '#8a7a34'));
    return mergeGeometries([painted(trunk, '#6d5c48', '#8f7f68'), crown, ...nuts]);
}

/** Ветвистый коралл: ветки растут, расходясь, и светлеют к кончикам. */
function branching(seed, lite) {
    const rand = seededRandom(seed * 911);
    const parts = [];
    const grow = (from, dir, size, level) => {
        const to = from.clone().addScaledVector(dir, size);
        const g = new THREE.CylinderGeometry(size * 0.12, size * 0.17, size, lite ? 3 : 5, 1, lite && level > 0).translate(0, size / 2, 0);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
        g.translate(from.x, from.y, from.z);
        parts.push(g);
        if (level === 0) return;
        const count = 2 + (rand() > 0.6 ? 1 : 0);
        for (let i = 0; i < count; i += 1) {
            const next = dir.clone().add(new THREE.Vector3((rand() - 0.5) * 1.5, rand() * 0.5, (rand() - 0.5) * 1.5)).normalize();
            grow(to, next, size * 0.74, level - 1);
        }
    };
    for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + rand();
        grow(new THREE.Vector3(), new THREE.Vector3(Math.cos(a) * 0.7, 0.9, Math.sin(a) * 0.7).normalize(), 0.36, 2);
    }
    return painted(mergeGeometries(parts), '#8a8a8a', '#ffffff');
}

/** Мозговик: купол в извилинах. */
function brain(seed, lite) {
    let g = new THREE.IcosahedronGeometry(0.62, lite ? 3 : 6);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g, 1e-4);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const maze = ridged(x * 4.6 + seed + y * 2, z * 4.6 + y * 2, 1, 5) ** 3;
        const k = 1 + maze * 0.07 + fbm(x * 2 + seed, z * 2, 2, 3) * 0.12;
        pos.setXYZ(i, x * k, Math.max(-0.1, y * k * 0.72), z * k);
        col.fill(0.45 + maze * 0.55, i * 3, i * 3 + 3);
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g.toNonIndexed();
}

/** Столовый коралл: тарелки на ножке. */
function table(seed) {
    const rand = seededRandom(seed * 577);
    const plates = [[0.85, 0.42], [0.55, 0.66]].map(([r, y]) => {
        const g = new THREE.CylinderGeometry(r, r * 0.5, 0.09, 16, 1);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i += 1) {
            const a = Math.atan2(p.getZ(i), p.getX(i));
            const k = 1 + Math.sin(a * 3 + seed) * 0.12 + Math.sin(a * 7) * 0.05;
            p.setXYZ(i, p.getX(i) * k, p.getY(i) + y + Math.hypot(p.getX(i), p.getZ(i)) * 0.1, p.getZ(i) * k);
        }
        return g.translate((rand() - 0.5) * 0.35, 0, (rand() - 0.5) * 0.35);
    });
    const g = mergeGeometries([...plates, new THREE.CylinderGeometry(0.16, 0.26, 0.6, 7, 1).translate(0, 0.3, 0)]);
    g.computeVertexNormals();
    return painted(g, '#777777', '#ffffff');
}

/** Трубчатые губки. */
function tubes(seed) {
    const rand = seededRandom(seed * 353);
    const parts = Array.from({ length: 6 }, () => {
        const h = 0.4 + rand() * 0.6;
        return new THREE.CylinderGeometry(0.11, 0.07, h, 8, 1, true)
            .translate(0, h / 2, 0).rotateX((rand() - 0.5) * 0.7).rotateZ((rand() - 0.5) * 0.7).translate((rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4);
    });
    return painted(mergeGeometries(parts), '#6a6a6a', '#ffffff');
}

/** lite — те же кораллы проще: для дальнего края рифа. */
export const coralGeometries = (lite = false) => [branching(1, lite), branching(4, lite), brain(2, lite), table(3), tubes(5)];

/** Рыба: тело, хвост и спинной плавник. Плывёт вдоль +x. */
export function fishGeometry() {
    const body = new THREE.SphereGeometry(0.5, 12, 8);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i);
        const k = 0.62 + x * 0.5;
        p.setXYZ(i, x, p.getY(i) * 0.62 * k, p.getZ(i) * 0.3 * k);
    }
    body.computeVertexNormals();
    const fin = (pts) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...pts, ...pts.slice(0, 3), ...pts.slice(6, 9), ...pts.slice(3, 6)], 3));
        g.computeVertexNormals();
        return painted(g, '#ffffff');
    };
    return mergeGeometries([
        painted(body, '#ffffff', '#6d7780'),
        fin([-0.42, 0, 0, -0.78, 0.26, 0, -0.66, 0, 0]),
        fin([-0.42, 0, 0, -0.66, 0, 0, -0.78, -0.26, 0]),
        fin([0.12, 0.2, 0, -0.26, 0.3, 0, -0.3, 0.1, 0]),
    ]);
}

/** Парус с пузом от ветра. a — мачта внизу, b — мачта вверху, c — гика-шкотовый угол. */
export function sailGeometry(a, b, c, belly = 0.22, n = 10) {
    const position = [];
    const index = [];
    const row = (i) => (i * (i + 1)) / 2;
    for (let i = 0; i <= n; i += 1) {
        for (let j = 0; j <= i; j += 1) {
            const v = i / n;
            const u = i ? j / i : 0;
            // от вершины b к стороне a–c
            const x = b[0] + ((a[0] + (c[0] - a[0]) * u) - b[0]) * v;
            const y = b[1] + ((a[1] + (c[1] - a[1]) * u) - b[1]) * v;
            position.push(x, y, belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(v, 0.92)) + b[2]);
            if (i < n) {
                index.push(row(i) + j, row(i + 1) + j, row(i + 1) + j + 1);
                if (j < i) index.push(row(i) + j, row(i + 1) + j + 1, row(i) + j + 1);
            }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
}

/** Разбрасывает точки там, где принимает accept, не ближе gap друг к другу. */
export function spreadOver(seed, count, gap, accept) {
    const rand = seededRandom(seed);
    const out = [];
    for (let i = 0; i < count * 40 && out.length < count; i += 1) {
        const x = ATOLL.x + (rand() - 0.5) * 72;
        const z = ATOLL.z + (rand() - 0.5) * 62;
        const y = seabed(x, z);
        if (!accept(x, z, y, rand)) continue;
        if (gap && out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
        out.push({ x, y, z, u: rand(), v: rand() });
    }
    return out;
}

/** Дельфин: веретено с клювом, спинной плавник, ласты и хвост. Плывёт вдоль +x. */
export function dolphinGeometry() {
    const body = new THREE.SphereGeometry(1, 20, 14);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i);
        // Лоб тупой, к хвосту тело сходит в тонкий стебель
        const k = x > 0 ? 1 : mix(0.14, 1, ramp(-1.05, 0.1, x));
        p.setXYZ(i, x * 1.05, p.getY(i) * 0.3 * k, p.getZ(i) * 0.27 * k);
    }
    body.computeVertexNormals();
    const blade = (sx, sy, sz, rot, pos) => new THREE.SphereGeometry(1, 8, 6).scale(sx, sy, sz).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...pos);
    const skin = ['#c9d2d8', '#3f4f5c'];
    return mergeGeometries([
        painted(body, ...skin),
        painted(blade(0.24, 0.07, 0.08, [0, 0, 0], [1.1, -0.06, 0]), ...skin),
        painted(blade(0.2, 0.2, 0.025, [0, 0, 0.7], [-0.12, 0.32, 0]), '#3f4f5c'),
        painted(blade(0.28, 0.025, 0.11, [0, 0.9, 0.2], [0.38, -0.2, 0.3]), '#3f4f5c'),
        painted(blade(0.28, 0.025, 0.11, [0, -0.9, 0.2], [0.38, -0.2, -0.3]), '#3f4f5c'),
        painted(blade(0.16, 0.025, 0.3, [0, 0.35, 0], [-1.1, 0, 0.2]), '#3f4f5c'),
        painted(blade(0.16, 0.025, 0.3, [0, -0.35, 0], [-1.1, 0, -0.2]), '#3f4f5c'),
    ]);
}

/** Путь дельфинов в открытой воде перед рифом. */
export const DOLPHINS = { from: [-44, -10], to: [4, 17], seconds: 34, leaps: 7 };

/** Яхта: x, z, поворот. */
export const YACHT = [3, -9, 0.5];

const FISH_COLORS = ['#ffd23c', '#3f8fe0', '#ff8a3a', '#e8edf2', '#5fd0d8'];

/** Самое мелкое место на круге, по которому плавает рыба. */
function shoalest(x, z, r) {
    let top = -Infinity;
    for (let a = 0; a < 6.28; a += 0.4) top = Math.max(top, seabed(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.7));
    return top;
}

/** Стайки: каждая держится своего места над рифом и одного цвета. */
export function fishSchools(count) {
    const homes = spreadOver(0xf154, 9, 4, (x, z, y) => y > -4 && y < -1.2 && reefness(x, z) > 0.05
        && Math.max(shoalest(x, z, 1.6), shoalest(x, z, 3.2)) < -0.8);
    const rand = seededRandom(0xf15b);
    return Array.from({ length: count }, (_, i) => {
        const school = i % homes.length;
        const home = homes[school];
        const x = home.x + (rand() - 0.5) * 1.6;
        const z = home.z + (rand() - 0.5) * 1.6;
        const lift = 0.3 + rand() * 0.8;
        const r = 0.8 + rand() * 1.5;
        return {
            x,
            z,
            // Рыба идёт над самым мелким местом своего круга
            y: Math.min(-0.45, shoalest(x, z, r) + lift),
            r,
            phase: school + rand() * 1.8,
            speed: (0.28 + rand() * 0.12) * (school % 2 ? -1 : 1),
            size: 0.22 + rand() * 0.16,
            color: FISH_COLORS[school % FISH_COLORS.length],
        };
    });
}
