import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, noise2, ridged } from './noise';
import { seededRandom } from './geo';
import { blurGrid, erode, refine, sampleGrid } from './erosion';

/** Формы Анд: хребет, вулкан, озеро, травы, ламы. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Участок местности: сторона и центр. */
export const PLOT = { size: 300, x: 0, z: -62 };
export const VOLCANO = { x: 40, z: -84, h: 62, r: 66 };
/** Солнце низко сбоку: косой свет лепит гребни. Тени рельефа посчитаны под него. */
export const SUN = [-0.8, 0.46, -0.16];

/** Хижины пастухов (x, z, поворот) и загон для лам. */
export const HUTS = [[8.6, 23.4, 0.35], [12.2, 22.4, -0.3]];
export const CORRAL = { x: 16.6, z: 22.8, r: 2.4 };

const river = (x) => 11 + Math.sin(x * 0.045) * 6 + Math.sin(x * 0.11 + 1) * 2;

/** Вода: больше нуля — глубже, меньше — суша. */
export function lake(x, z) {
    const shore = 1 - Math.hypot((x + 3) / 24, (z - 10) / 9.5) + fbm(x * 0.07, z * 0.07, 3, 12) * 0.3;
    return Math.max(shore, (1 - Math.abs(z - river(x)) / 1.7) * 0.3);
}

function uplift(x, z) {
    const back = ramp(4, -40, z);
    const side = ramp(38, 92, Math.abs(x)) * ramp(60, 10, z) * 0.75;
    const lumps = 0.62 + fbm(x * 0.021, z * 0.021, 3, 71) * 0.95;
    const cone = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    return 0.012 + 1.3 * Math.max(back, side) * Math.max(0.42, lumps) * mix(0.22, 1, ramp(24, 66, cone));
}

function cone(x, z) {
    const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    const t = Math.max(0, 1 - d / VOLCANO.r);
    return VOLCANO.h * t ** 1.55;
}

/** Собирает рельеф. n — узлов по стороне. */
export function buildRange(n = 320) {
    const half = n >> 1;
    const at = (size) => (i) => [
        PLOT.x + ((i % size) / (size - 1) - 0.5) * PLOT.size,
        PLOT.z + (Math.floor(i / size) / (size - 1) - 0.5) * PLOT.size,
    ];
    const setup = (size) => {
        const place = at(size);
        const up = new Float32Array(size * size);
        const fixed = new Uint8Array(size * size);
        for (let i = 0; i < up.length; i += 1) {
            const [x, z] = place(i);
            const cx = i % size;
            const cy = Math.floor(i / size);
            fixed[i] = lake(x, z) > 0 || cx === 0 || cy === 0 || cx === size - 1 || cy === size - 1 ? 1 : 0;
            up[i] = uplift(x, z);
        }
        return { place, up, fixed };
    };

    // Сначала грубо и долго, потом подробно и недолго: выходит вчетверо быстрее
    const rough = setup(half);
    let h = new Float32Array(half * half);
    for (let i = 0; i < h.length; i += 1) {
        const [x, z] = rough.place(i);
        h[i] = rough.fixed[i] ? 0 : 0.4 + rough.up[i] * 6 + noise2(x * 0.3, z * 0.3, 5) * 0.5;
    }
    erode(h, { n: half, cell: PLOT.size / (half - 1), uplift: rough.up, fixed: rough.fixed, steps: 46, k: 0.17, talus: 1.3 });

    const { place, up, fixed } = setup(n);
    const cell = PLOT.size / (n - 1);
    h = refine(h, half, n);
    for (let i = 0; i < h.length; i += 1) {
        const [x, z] = place(i);
        if (fixed[i]) { h[i] = 0; continue; }
        // Вулкан моложе хребта: он вырос поверх него
        const c = cone(x, z);
        if (c > 0) h[i] = Math.max(h[i], c + noise2(x * 0.25, z * 0.25, 73) * 0.9);
        h[i] += noise2(x * 0.7, z * 0.7, 9) * 0.25;
    }
    const { area } = erode(h, { n, cell, uplift: up.map((v) => v * 0.55), fixed, steps: 9, k: 0.1, talus: 1.35 });
    for (let i = 0; i < h.length; i += 1) {
        const [x, z] = place(i);
        const w = lake(x, z);
        // Берег всегда выше воды, даже там, где размыв сровнял землю
        if (w <= 0) h[i] = Math.max(h[i], 0.2 + Math.min(1, -w) * 0.9);
        if (w > 0) h[i] = -0.12 - ramp(0, 0.55, w) * 3.6;
        const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
        if (d < 5) h[i] = Math.min(h[i], VOLCANO.h * 0.9 - (1 - d / 5) * 4);
    }
    return { n, h, area, cell };
}

/** Высота земли в точке — для сетки и для расстановки. */
export function heightOf(range) {
    const { h, n } = range;
    return (x, z) => {
        const gx = ((x - PLOT.x) / PLOT.size + 0.5) * (n - 1);
        const gz = ((z - PLOT.z) / PLOT.size + 0.5) * (n - 1);
        const y = sampleGrid(h, n, gx, gz);
        // Мелкие скалы: только там, где уже высоко
        // Молодой конус гладкий: скалы на нём ещё не прорезались
        const crag = ramp(3, 13, y) * mix(0.15, 1, ramp(30, 60, Math.hypot(x - VOLCANO.x, z - VOLCANO.z)));
        return y + crag * ((ridged(x * 0.083, z * 0.083, 4, 44) - 0.45) * 3.4 + (ridged(x * 0.23, z * 0.23, 3, 51) - 0.45) * 1.1) + ramp(0.1, 1.2, y) * fbm(x * 0.16, z * 0.16, 2, 8) * 0.35;
    };
}

export function rangeGeometry(range, segments) {
    const height = heightOf(range);
    const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const half = PLOT.size / 2;
    const cz = 0;
    // Гуще перед зрителем, реже к дальнему краю
    const spread = (t, lo, hi) => (t < 0 ? -lo : hi) * (0.42 * Math.abs(t) + 0.58 * t * t);
    for (let i = 0; i < pos.count; i += 1) {
        const x = spread(pos.getX(i), half, half);
        const z = cz + spread(pos.getZ(i), half - PLOT.z, half + PLOT.z);
        pos.setXYZ(i, x, height(x, z), z);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

/**
 * Карта рельефа для шейдера: R — высота, G — свет Солнца с учётом тени от
 * гор, B — открытость небу, A — водосбор. Карта теней до дальних хребтов не
 * достаёт, поэтому их тени считаются один раз здесь.
 */
export function rangeTexture({ n, h, area, cell }) {
    const data = new Uint16Array(n * n * 4);
    const half = THREE.DataUtils.toHalfFloat;
    const [sx, sy, sz] = SUN;
    const flat = Math.hypot(sx, sz);
    const dx = sx / flat;
    const dz = sz / flat;
    const rise = (sy / flat) * cell * 1.5;
    const top = h.reduce((a, b) => Math.max(a, b), 0);
    let light = new Float32Array(n * n);
    for (let j = 0; j < n; j += 1) {
        for (let i = 0; i < n; i += 1) {
            const from = h[j * n + i] + 0.15;
            let open = 1;
            for (let s = 1; s < 90; s += 1) {
                const ray = from + rise * s;
                if (ray > top) break;
                const x = Math.round(i + dx * s * 1.5);
                const z = Math.round(j + dz * s * 1.5);
                if (x < 0 || z < 0 || x >= n || z >= n) break;
                // Чем дальше гребень, тем мягче край тени
                open = Math.min(open, 0.5 + (ray - h[z * n + x]) / (0.06 * s * cell + 0.5));
                if (open <= 0) { open = 0; break; }
            }
            light[j * n + i] = open;
        }
    }
    light = blurGrid(light, n, 1);
    const near = blurGrid(h, n, 3);
    const wide = blurGrid(h, n, 11);
    for (let i = 0; i < n * n; i += 1) {
        const sky = 1 - Math.max(0, near[i] - h[i]) * 0.16 - Math.max(0, wide[i] - h[i]) * 0.035;
        data[i * 4] = half(h[i]);
        data[i * 4 + 1] = half(light[i]);
        data[i * 4 + 2] = half(Math.min(1, Math.max(0.25, sky)));
        data[i * 4 + 3] = half(Math.min(1, Math.log2(area[i] / (cell * cell)) / 12));
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/** Путь вниз по самому крутому склону: по нему сходят лава и лавина. */
export function descend(height, x, z, { step = 0.9, limit = 90, stop = 0.6 } = {}) {
    const path = [];
    let dirX = 0;
    let dirZ = 0;
    for (let i = 0; i < limit; i += 1) {
        const y = height(x, z);
        path.push([x, y, z]);
        if (y < stop) break;
        const gx = height(x + 1.2, z) - height(x - 1.2, z);
        const gz = height(x, z + 1.2) - height(x, z - 1.2);
        const g = Math.hypot(gx, gz) || 1;
        // Разогнавшийся поток держит направление и не застревает в ямках
        dirX = dirX * 0.65 - (gx / g) * 0.35;
        dirZ = dirZ * 0.65 - (gz / g) * 0.35;
        const d = Math.hypot(dirX, dirZ) || 1;
        x += (dirX / d) * step;
        z += (dirZ / d) * step;
    }
    return path;
}

/** Русла лавы: x — близость к руслу, y — путь от кратера 0…1. */
export function paintLava(geo, paths) {
    const pos = geo.attributes.position;
    const lava = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        if (Math.hypot(x - VOLCANO.x, z - VOLCANO.z) > VOLCANO.r) continue;
        paths.forEach((path) => path.forEach(([px, , pz], j) => {
            const t = j / path.length;
            const near = 1 - Math.hypot(x - px, z - pz) / (2.1 - t * 0.7);
            if (near > lava[i * 2]) { lava[i * 2] = near; lava[i * 2 + 1] = j / 60; }
        }));
    }
    geo.setAttribute('aLava', new THREE.BufferAttribute(lava, 2));
}

/** Пучок ичу — жёсткой горной травы. */
export function tuftGeometry(seed, blades = 22) {
    const rand = seededRandom(seed * 4211);
    const position = [];
    const color = [];
    const normal = [];
    const root = new THREE.Color('#4d5428');
    const tips = [new THREE.Color('#c9b468'), new THREE.Color('#9aa04a')];
    const c = new THREE.Color();
    for (let b = 0; b < blades; b += 1) {
        const a = rand() * Math.PI * 2;
        const lean = 0.12 + rand() * 0.42;
        const tall = 0.42 + rand() * 0.42;
        const wide = 0.013 + rand() * 0.009;
        const tip = tips[rand() > 0.4 ? 0 : 1];
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        const at = (t, side) => {
            const w = wide * (1 - t * 0.95) * side;
            const out = 0.05 + lean * t * t;
            return [dx * out - dz * w, tall * t * (1 - lean * 0.35 * t), dz * out + dx * w];
        };
        const rows = 3;
        for (let r = 0; r < rows; r += 1) {
            const [t0, t1] = [r / rows, (r + 1) / rows];
            [[t0, -1], [t0, 1], [t1, 1], [t0, -1], [t1, 1], [t1, -1]].forEach(([t, side]) => {
                position.push(...at(t, side));
                c.lerpColors(root, tip, t);
                color.push(c.r, c.g, c.b);
                normal.push(dx * 0.35, 0.94, dz * 0.35);
            });
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    return geo;
}

/** Люпин: свеча мелких цветков над розеткой листьев. */
export function flowerGeometry() {
    const parts = [];
    const add = (geo, color, x, y, z) => {
        const g = geo.toNonIndexed().translate(x, y, z);
        g.deleteAttribute('uv');
        const c = new THREE.Color(color);
        const col = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        parts.push(g);
    };
    add(new THREE.CylinderGeometry(0.012, 0.016, 0.4, 4), '#55702f', 0, 0.2, 0);
    for (let i = 0; i < 16; i += 1) {
        const t = i / 16;
        const a = i * 2.4;
        const r = 0.052 * (1 - t * 0.75);
        add(new THREE.OctahedronGeometry(0.036 * (1 - t * 0.5)), t > 0.7 ? '#e6dcf4' : '#ffffff', Math.cos(a) * r, 0.24 + t * 0.32, Math.sin(a) * r);
    }
    for (let i = 0; i < 5; i += 1) {
        const a = i * 1.257;
        add(new THREE.ConeGeometry(0.035, 0.2, 3).rotateX(1.2).rotateY(-a + Math.PI / 2), '#5f7d38', Math.cos(a) * 0.09, 0.08, Math.sin(a) * 0.09);
    }
    return mergeGeometries(parts);
}

/** Валун: сколотая глыба, а не шар. */
export function boulderGeometry(seed) {
    const geo = new THREE.IcosahedronGeometry(0.6, 5);
    const rand = seededRandom(seed * 919);
    const cuts = Array.from({ length: 9 }, () => {
        const v = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
        return [v, 0.36 + rand() * 0.18];
    });
    const pos = geo.attributes.position;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 1) {
        p.fromBufferAttribute(pos, i);
        cuts.forEach(([v, d]) => { const over = p.dot(v) - d; if (over > 0) p.addScaledVector(v, -over); });
        p.multiplyScalar(1 + noise2(p.x * 5 + seed, p.z * 5 + p.y * 4, seed) * 0.05);
        pos.setXYZ(i, p.x, p.y * 0.8, p.z);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

/** Лама: пушистое тело, длинная шея, острые уши. Смотрит вдоль +x. */
export function llamaGeometry(grazing = false) {
    const parts = [];
    const add = (geo, color) => {
        const g = geo.index ? geo.toNonIndexed() : geo;
        g.deleteAttribute('uv');
        const c = new THREE.Color(color);
        const pos = g.attributes.position;
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i += 1) {
            // Шерсть: неровный тон и тёмный низ
            const tone = 0.86 + noise2(pos.getX(i) * 9, pos.getY(i) * 9 + pos.getZ(i) * 7, 3) * 0.16;
            col.set([c.r * tone, c.g * tone, c.b * tone], i * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        parts.push(g);
    };
    const blob = (rx, ry, rz, x, y, z, color, lump = 0.05) => {
        const g = new THREE.SphereGeometry(1, 18, 14);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
            const [a, b, d] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
            const k = 1 + noise2(a * 4 + x * 3, b * 4 + d * 4, 6) * lump;
            pos.setXYZ(i, a * rx * k + x, b * ry * k + y, d * rz * k + z);
        }
        g.computeVertexNormals();
        add(g, color);
    };
    const limb = (from, to, r0, r1, color) => {
        const a = new THREE.Vector3(...from);
        const b = new THREE.Vector3(...to);
        const dir = b.clone().sub(a);
        const g = new THREE.CapsuleGeometry(1, 1, 4, 9);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
            const t = Math.min(1, Math.max(0, pos.getY(i) + 0.5));
            const r = mix(r0, r1, t);
            const over = pos.getY(i) - Math.min(0.5, Math.max(-0.5, pos.getY(i)));
            pos.setXYZ(i, pos.getX(i) * r, (t - 0.5) * dir.length() + over * r, pos.getZ(i) * r);
        }
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
        g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        g.computeVertexNormals();
        add(g, color);
    };
    const wool = '#efe6d4';
    blob(0.56, 0.31, 0.27, 0, 0.98, 0, wool, 0.09);
    blob(0.27, 0.29, 0.25, 0.32, 1.02, 0, wool, 0.09);
    blob(0.27, 0.28, 0.25, -0.34, 0.98, 0, wool, 0.09);
    const head = grazing ? [0.98, 0.34, 0.02] : [0.66, 1.78, 0];
    limb([0.42, 1.08, 0], [head[0] - 0.06, head[1] - (grazing ? -0.08 : 0.06), 0], 0.17, 0.095, wool);
    blob(0.12, 0.1, 0.09, head[0], head[1], 0, wool);
    limb([head[0] + 0.03, head[1] - 0.01, 0], [head[0] + 0.19, head[1] - (grazing ? 0.12 : 0.045), 0], 0.065, 0.042, '#cdbd9f');
    [-1, 1].forEach((side) => {
        limb([head[0] - 0.05, head[1] + 0.07, side * 0.045], [head[0] - 0.05, head[1] + 0.22, side * 0.06], 0.025, 0.01, '#d8c8a8');
        limb([0.33, 0.86, side * 0.14], [0.34, 0.42, side * 0.13], 0.1, 0.05, wool);
        limb([0.34, 0.42, side * 0.13], [0.33, 0.03, side * 0.13], 0.045, 0.034, '#cdbd9f');
        limb([-0.36, 0.86, side * 0.14], [-0.4, 0.44, side * 0.13], 0.12, 0.052, wool);
        limb([-0.4, 0.44, side * 0.13], [-0.35, 0.03, side * 0.13], 0.045, 0.034, '#cdbd9f');
    });
    limb([-0.56, 1.1, 0], [-0.68, 0.86, 0], 0.07, 0.045, wool);
    return mergeGeometries(parts);
}

/** Точки на земле, где accept согласен; gap — не ближе друг к другу. */
export function scatterOn(height, seed, count, box, gap, accept) {
    const rand = seededRandom(seed);
    const [x0, x1, z0, z1] = box;
    const out = [];
    for (let i = 0; i < count * 12 && out.length < count; i += 1) {
        const x = mix(x0, x1, rand());
        const z = mix(z0, z1, rand());
        const y = height(x, z);
        const slope = Math.hypot(height(x + 0.5, z) - y, height(x, z + 0.5) - y) * 2;
        const u = rand();
        if (!accept({ x, y, z, slope, u })) continue;
        if (gap && out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
        out.push({ x, y, z, u, v: rand(), r: rand() * Math.PI * 2 });
    }
    return out;
}
