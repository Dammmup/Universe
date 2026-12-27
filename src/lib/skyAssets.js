import { useEffect, useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FAR, PROMINENCES, SPOTS, SUN_RADIUS, beltRocks, marsDepth, orbitLine } from '../data/skyPlan';
import { dice } from './paths';
import { SKY_TEXTURE_PATHS, TEXTURE_ANISOTROPY } from './quality';

/** Карты с одним каналом: вчетверо меньше видеопамяти, цвет даёт шейдер. */
const GRAY = ['sun', 'mercury', 'venus', 'venusGround'];

// Уже одетые карты второй раз на видеокарту не отправляем
const dressed = new WeakSet();

/** Карты неба, готовые к отправке на видеокарту. */
export function useSkyMaps() {
    const maps = useTexture(SKY_TEXTURE_PATHS);
    useMemo(() => {
        Object.entries(maps).forEach(([name, tex]) => {
            if (dressed.has(tex)) return;
            dressed.add(tex);
            const gray = GRAY.includes(name);
            if (gray) tex.format = THREE.RedFormat;
            tex.colorSpace = gray ? THREE.NoColorSpace : THREE.SRGBColorSpace;
            tex.wrapS = name === 'ring' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.anisotropy = TEXTURE_ANISOTROPY;
            tex.needsUpdate = true;
        });
    }, [maps]);
    return maps;
}

/** Они же для самого космоса. Уходя со слоя, освобождаем их место на видеокарте. */
export function useSkyTextures() {
    const maps = useSkyMaps();
    useEffect(() => () => Object.values(maps).forEach((tex) => tex.dispose()), [maps]);
    return maps;
}
useTexture.preload(Object.values(SKY_TEXTURE_PATHS));

function geometry(attributes, index) {
    const g = new THREE.BufferGeometry();
    Object.entries(attributes).forEach(([name, [data, size]]) => g.setAttribute(name, new THREE.BufferAttribute(data, size)));
    if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
}

/** Низины Марса маленькой картой: берег дорисует шум в шейдере. */
export function marsLows(w = 256, h = 128) {
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) data[y * w + x] = Math.min(255, marsDepth(((y + 0.5) / h) * 180 - 90, ((x + 0.5) / w) * 360 - 180) * 180);
    const tex = new THREE.DataTexture(data, w, h, THREE.RedFormat);
    tex.wrapS = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    return tex;
}

const STEPS = 26;
const add = (a, b, k) => a.map((v, i) => v + b[i] * k);
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Нити плазмы над Солнцем. Петли — между двумя пятнами пары, протуберанцы —
 * ряд арок вдоль тёмного волокна на карте.
 */
export function plasma(share = 1) {
    const rnd = dice(0x50fa); const strands = [];
    const jitter = (k) => [(rnd() - 0.5) * k, (rnd() - 0.5) * k, (rnd() - 0.5) * k];
    SPOTS.forEach(({ plus, minus, size }) => {
        const mid = unit(add(plus, minus, 1)); const lay = unit(cross(mid, add(plus, minus, -1)));
        for (let i = 0; i < Math.round(34 * size * share); i += 1) {
            const big = rnd(); const from = unit(add(plus, jitter(0.075 * size), 1)); const to = unit(add(minus, jitter(0.075 * size), 1));
            const high = size * (0.035 + 0.17 * big * big); const lean = (rnd() - 0.5) * 0.26 * (0.4 + big) * size;
            strands.push({ kind: 0, seed: rnd(), at: (t) => { const arch = Math.sin(Math.PI * t) ** 0.8; return add([0, 0, 0], unit(add(from.map((v, k) => v + (to[k] - v) * t), lay, lean * arch)), 1 + high * arch); } });
        }
    });
    PROMINENCES.forEach(({ path, high }) => {
        for (let i = 0; i < Math.round(46 * share); i += 1) {
            const a = rnd() * 0.86; const b = Math.min(1, a + 0.08 + rnd() * 0.24); const top = high * (0.35 + 0.65 * rnd()) * Math.sin(Math.PI * (0.12 + 0.76 * ((a + b) / 2)));
            const off = jitter(0.016); const sag = (rnd() - 0.5) * 0.05;
            strands.push({ kind: 1, seed: rnd(), at: (t) => {
                const s = (a + (b - a) * t) * (path.length - 1); const k = Math.min(path.length - 2, Math.floor(s));
                const p = path[k].map((v, j) => v + (path[k + 1][j] - v) * (s - k) + off[j]);
                const rise = Math.min(1, Math.sin(Math.PI * t) * 1.5) ** 0.7;
                return add([0, 0, 0], unit(p), 1 + top * rise + sag * Math.sin(t * 9 + off[0] * 300) * rise * 0.4);
            } });
        }
    });
    const n = strands.length * STEPS * 2;
    const position = new Float32Array(n * 3); const ahead = new Float32Array(n * 3); const strand = new Float32Array(n * 4);
    const index = new Uint32Array(strands.length * (STEPS - 1) * 6); let v = 0; let i = 0;
    strands.forEach(({ at, seed, kind }) => {
        for (let s = 0; s < STEPS; s += 1) {
            const t = s / (STEPS - 1); const p = at(t); const q = add(p, add(at(Math.min(1, t + 0.01)), at(Math.max(0, t - 0.01)), -1), 1);
            [-1, 1].forEach((side) => {
                position.set(p.map((c) => c * SUN_RADIUS), v * 3); ahead.set(q.map((c) => c * SUN_RADIUS), v * 3); strand.set([side, t, seed, kind], v * 4); v += 1;
            });
            if (s) { const o = v - 4; index.set([o, o + 1, o + 2, o + 2, o + 1, o + 3], i); i += 6; }
        }
    });
    return geometry({ position: [position, 3], aAhead: [ahead, 3], aStrand: [strand, 4] }, index);
}

/** Солнечный ветер: штрихи из двух точек. */
export function windLines(n) {
    const rnd = dice(0x3a1d); const position = new Float32Array(n * 6); const dir = new Float32Array(n * 6); const seed = new Float32Array(n * 6);
    for (let i = 0; i < n; i += 1) {
        const a = rnd() * Math.PI * 2; const y = (rnd() * 2 - 1) * (rnd() < 0.65 ? 0.32 : 1); const r = Math.sqrt(1 - y * y); const s = [rnd(), rnd()];
        [0, 1].forEach((end) => { dir.set([r * Math.cos(a), y, r * Math.sin(a)], (i * 2 + end) * 3); seed.set([...s, end], (i * 2 + end) * 3); });
    }
    return geometry({ position: [position, 3], aDir: [dir, 3], aSeed: [seed, 3] });
}

/** Линия орбиты отрезками: у каждого конца — доля пути и жребий разрыва. */
export function orbitGeometry(body, n = 360) {
    const line = orbitLine(body, n); const position = new Float32Array(n * 6); const at = new Float32Array(n * 4); const rnd = dice(Math.round(body.a * 977));
    let lot = rnd();
    for (let i = 0; i < n; i += 1) {
        if (i % 9 === 0) lot = rnd();
        position.set(line[i], i * 6); position.set(line[(i + 1) % n], i * 6 + 3); at.set([i / n, lot, (i + 1) / n, lot], i * 4);
    }
    return geometry({ position: [position, 3], aAt: [at, 2] });
}

/**
 * Камни пояса: три обломка-образца, разложенные по своим орбитам. Подробный
 * образец — только крупным: мелкие в кадре занимают пару пикселей.
 */
export function beltMeshes(n) {
    const rocks = beltRocks(n).sort((a, b) => b.size - a.size); const rnd = dice(77); const big = Math.round(n * 0.04);
    return [0, 1, 2].map((shape) => {
        const mine = shape ? rocks.slice(big).filter((_, i) => i % 2 === shape - 1) : rocks.slice(0, big);
        const base = mergeVertices(new THREE.IcosahedronGeometry(1, shape ? 1 : 3).deleteAttribute('normal').deleteAttribute('uv')); const p = base.attributes.position;
        const waves = Array.from({ length: 5 }, () => ({ d: unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), k: 1.6 + rnd() * 3.4, o: rnd() * 6 }));
        for (let i = 0; i < p.count; i += 1) {
            const d = unit([p.getX(i), p.getY(i), p.getZ(i)]); let r = 0.82;
            waves.forEach((w) => { r += 0.13 * Math.sin((d[0] * w.d[0] + d[1] * w.d[1] + d[2] * w.d[2]) * w.k + w.o); });
            p.setXYZ(i, d[0] * r * 1.22, d[1] * r * 0.78, d[2] * r);
        }
        base.computeVertexNormals();
        const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', p); g.setAttribute('normal', base.attributes.normal); g.instanceCount = mine.length;
        const put = (name, size, fn) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(mine.flatMap(fn)), size));
        put('aPath', 4, (r) => [r.a, r.turn, r.y, r.size]); put('aTurn', 4, (r) => [...r.axis, r.spin]); put('aTone', 1, (r) => [r.tone]);
        return g;
    });
}

const CLASSES = [[0.10, [1.0, 0.62, 0.36]], [0.32, [1.0, 0.80, 0.60]], [0.55, [1.0, 0.94, 0.86]], [0.82, [0.94, 0.96, 1.0]], [1.0, [0.66, 0.78, 1.0]]];

/** Звёзды: половина в рукаве Галактики, у каждой есть и место «без центра масс». */
export function starPoints(n, galaxy) {
    const rnd = dice(0x5f1a); const position = new Float32Array(n * 3); const loose = new Float32Array(n * 3); const color = new Float32Array(n * 3); const flux = new Float32Array(n); const v = new THREE.Vector3();
    const anywhere = () => { const y = rnd() * 2 - 1; const a = rnd() * Math.PI * 2; const r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };
    for (let i = 0; i < n; i += 1) {
        if (i % 2) { v.set(...anywhere()); flux[i] = Math.min(9, 0.07 * (1 - rnd()) ** (-1 / 1.35)); } else {
            const lon = (rnd() - 0.5) * Math.PI * 2; const core = 0.5 + 0.5 * Math.cos(lon); const lat = (rnd() + rnd() + rnd() - 1.5) * (0.15 + core * 0.12);
            v.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).applyQuaternion(galaxy); flux[i] = 0.05 + rnd() ** 5 * 0.5;
        }
        v.multiplyScalar(500).toArray(position, i * 3); loose.set(i % 2 ? v.clone().normalize().toArray() : anywhere(), i * 3);
        const roll = rnd(); color.set(CLASSES.find(([edge]) => roll <= edge)[1], i * 3);
    }
    return geometry({ position: [position, 3], aLoose: [loose, 3], aColor: [color, 3], aFlux: [flux, 1] });
}

/** Галактики глубокого поля: воронка вглубь — или замкнутая сфера без края. */
export function deepField(n) {
    const rnd = dice(0xdeef); const g = new THREE.InstancedBufferGeometry(); const plane = new THREE.PlaneGeometry(2, 2);
    g.index = plane.index; g.setAttribute('position', plane.attributes.position); g.instanceCount = n;
    const open = []; const closed = []; const form = []; const age = [];
    for (let i = 0; i < n; i += 1) {
        const far = i < 4 ? 0.05 + i * 0.05 : rnd() ** 0.6; const a = rnd() * Math.PI * 2; const r = Math.sqrt(rnd()) * (0.62 + 0.5 * far);
        const spot = [[0.18, 0.10], [-0.42, 0.30], [0.46, -0.34], [-0.20, -0.42]][i] ?? [Math.cos(a) * r, Math.sin(a) * r];
        open.push(spot[0], spot[1], 0.25 - far * 1.7);
        const y = 1 - (2 * (i + 0.5)) / n; const q = Math.sqrt(1 - y * y); const t = i * 2.39996; closed.push(Math.cos(t) * q * 0.66, y * 0.66, Math.sin(t) * q * 0.66);
        form.push(i < 4 ? [0.34, 0.20, 0.17, 0.15][i] : (0.025 + 0.075 * rnd() ** 2) * (1.25 - 0.5 * far), rnd() * Math.PI, 0.28 + rnd() * 0.72, i === 0 || (i !== 2 && rnd() > 0.42) ? 1 : 0); age.push(i < 4 ? 0 : far, rnd());
    }
    [['aOpen', open, 3], ['aClosed', closed, 3], ['aForm', form, 4], ['aAge', age, 2]].forEach(([name, data, size]) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), size)));
    return g;
}

/** Случайные семена точек: по четыре числа. */
export function seeds(n, make, seed = 5) {
    const rnd = dice(seed); const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) data.set(make(rnd, i), i * 4);
    return data;
}

const V = () => new THREE.Vector3();
/** Направление из кадра обзора в мир: доли полукадра вправо и вверх. */
export function skyward(shot, aspect, [x, y], out = V()) {
    const from = V().fromArray(shot.pos); const ahead = V().fromArray(shot.look).sub(from).normalize();
    const right = V().crossVectors(ahead, V().set(0, 1, 0)).normalize(); const up = V().crossVectors(right, ahead);
    const tan = Math.tan(THREE.MathUtils.degToRad(shot.fov / 2)); const wide = shot.fixedFov ? aspect : 1.6;
    return out.copy(ahead).addScaledVector(right, x * tan * wide).addScaledVector(up, y * tan).normalize();
}
export const farPlaces = (shot, aspect, tall) => Object.fromEntries(FAR.map((f) => [f.id, V().fromArray(shot.pos).addScaledVector(skyward(shot, aspect, tall ? f.tall : f.wide), f.dist)]));

/** Где в кадре обзора ядро Галактики и как наклонён её рукав. */
export const CORE = { wide: [-0.02, 0.60], tall: [0.05, 0.62], lean: 0.32 };

/** Поворот неба: ядро Галактики — за системой, рукав — по диагонали. */
export function galaxyTurn(shot, aspect, tall) {
    const x = skyward(shot, aspect, tall ? CORE.tall : CORE.wide); const up = new THREE.Vector3(0, 1, 0);
    const z = new THREE.Vector3().crossVectors(x, up).normalize(); const y = new THREE.Vector3().crossVectors(z, x);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).premultiply(new THREE.Quaternion().setFromAxisAngle(x, CORE.lean));
}
