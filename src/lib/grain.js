import * as THREE from 'three';
import { dice } from '../data/cellPlan.js';

const SIZE = 64;
const CELLS = 8;

/**
 * Зерно ткани в объёмной текстуре: повторяется без швов по всем осям.
 * R — расстояние до ближайшего зёрнышка, G — его номер, B — плавный шум,
 * A — шум вдвое мельче. На кубик текстуры приходится восемь зёрен.
 *
 * Те же рисунки можно считать в шейдере, но это перебор 27 соседей на каждый
 * пиксель по нескольку раз; одна выборка обходится в десятки раз дешевле.
 */
export function grainData() {
    const rnd = dice(2); const n = CELLS;
    const seeds = Float32Array.from({ length: n ** 3 * 4 }, (_, i) => (i % 4 === 3 ? rnd() : 0.15 + 0.7 * rnd()));
    const lattice = (m) => { const v = Float32Array.from({ length: m ** 3 }, rnd); return (x, y, z) => v[((z + m) % m) * m * m + ((y + m) % m) * m + ((x + m) % m)]; };
    const value = (at, m) => {
        const k = m / SIZE;
        return (x, y, z) => {
            const [X, Y, Z] = [x * k, y * k, z * k]; const i = Math.floor(X); const j = Math.floor(Y); const l = Math.floor(Z);
            const s = (f) => f * f * (3 - 2 * f); const u = s(X - i); const v = s(Y - j); const w = s(Z - l); const L = (a, b, t) => a + (b - a) * t;
            return L(L(L(at(i, j, l), at(i + 1, j, l), u), L(at(i, j + 1, l), at(i + 1, j + 1, l), u), v), L(L(at(i, j, l + 1), at(i + 1, j, l + 1), u), L(at(i, j + 1, l + 1), at(i + 1, j + 1, l + 1), u), v), w);
        };
    };
    const big = value(lattice(CELLS), CELLS); const small = value(lattice(CELLS * 2), CELLS * 2);
    const data = new Uint8Array(SIZE ** 3 * 4); let o = 0;
    for (let z = 0; z < SIZE; z += 1) for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
        const [X, Y, Z] = [(x * n) / SIZE, (y * n) / SIZE, (z * n) / SIZE]; const ci = Math.floor(X); const cj = Math.floor(Y); const ck = Math.floor(Z);
        let best = 9; let id = 0;
        for (let k = ck - 1; k <= ck + 1; k += 1) for (let j = cj - 1; j <= cj + 1; j += 1) for (let i = ci - 1; i <= ci + 1; i += 1) {
            const s = (((k + n) % n) * n * n + ((j + n) % n) * n + ((i + n) % n)) * 4;
            const dx = i + seeds[s] - X; const dy = j + seeds[s + 1] - Y; const dz = k + seeds[s + 2] - Z; const d = dx * dx + dy * dy + dz * dz;
            if (d < best) { best = d; id = seeds[s + 3]; }
        }
        data[o] = Math.min(255, Math.sqrt(best) * 204); data[o + 1] = id * 255; data[o + 2] = big(x, y, z) * 255; data[o + 3] = small(x, y, z) * 255; o += 4;
    }
    return data;
}

let texture = null;
/** Одна текстура на всё приложение; сцена освобождает её место на видеокарте. */
export function grainTexture() {
    if (texture) return texture;
    texture = new THREE.Data3DTexture(grainData(), SIZE, SIZE, SIZE);
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping; texture.wrapR = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Чтение зерна. noiseF и beadsF знают частоту рисунка и на удалении берут
 * мелкие уровни текстуры — рисунок гаснет, а не рябит. grainPx (размер
 * пикселя в осях модели) обязан посчитать вызывающий до ветвлений.
 */
export const GRAIN = /* glsl */ `
uniform highp sampler3D uGrain;
float grainPx = 0.0;
float grainLod(float f) { return log2(max(grainPx * f * ${(SIZE / CELLS).toFixed(1)}, 1.0)); }
float noise3(vec3 p) { return textureLod(uGrain, p / ${CELLS}.0, 0.0).b; }
float noiseF(vec3 p, float f) { return textureLod(uGrain, p * f / ${CELLS}.0, grainLod(f)).b; }
float fbm3(vec3 p) { vec4 t = textureLod(uGrain, p / ${CELLS}.0, 0.0); return t.b * 0.64 + t.a * 0.36; }
/** x — до центра зёрнышка (0…1.2), y — его номер. */
vec2 beadsF(vec3 p, float f) { return textureLod(uGrain, p * f / ${CELLS}.0, grainLod(f)).rg * vec2(1.25, 1.0); }
`;
