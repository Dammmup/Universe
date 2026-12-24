import * as THREE from 'three';
import { seededRandom } from './geo';

const N = 256;
let texture = null;

/** Бесшовная решётка случайных чисел с плавной интерполяцией. */
function layer(rand, period, out, amp) {
    const lattice = Float32Array.from({ length: period * period }, rand);
    const step = period / N;
    for (let y = 0; y < N; y += 1) {
        const fy = y * step;
        const y0 = Math.floor(fy);
        const ty = fy - y0;
        const v = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
        const row0 = (y0 % period) * period;
        const row1 = ((y0 + 1) % period) * period;
        for (let x = 0; x < N; x += 1) {
            const fx = x * step;
            const x0 = Math.floor(fx);
            const tx = fx - x0;
            const u = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
            const a = x0 % period;
            const b = (x0 + 1) % period;
            const top = lattice[row0 + a] + (lattice[row0 + b] - lattice[row0 + a]) * u;
            const low = lattice[row1 + a] + (lattice[row1 + b] - lattice[row1 + a]) * u;
            out[y * N + x] += (top + (low - top) * v) * amp;
        }
    }
}

/**
 * Бесшовный шум для шейдеров: R — высота, G и B — её наклон (чтобы получить
 * рельеф одной выборкой вместо трёх), A — независимое зерно для искр.
 * Строится один раз на всё приложение, около десятка миллисекунд.
 */
export function noiseTexture() {
    if (texture) return texture;
    const rand = seededRandom(0x5e11);
    const h = new Float32Array(N * N);
    [[6, 0.42], [13, 0.26], [27, 0.15], [54, 0.09], [110, 0.05]].forEach(([p, a]) => layer(rand, p, h, a));
    let min = Infinity;
    let max = -Infinity;
    h.forEach((v) => { min = Math.min(min, v); max = Math.max(max, v); });
    const data = new Uint8Array(N * N * 4);
    const at = (x, y) => (h[((y + N) % N) * N + ((x + N) % N)] - min) / (max - min);
    for (let y = 0; y < N; y += 1) {
        for (let x = 0; x < N; x += 1) {
            const i = (y * N + x) * 4;
            data[i] = at(x, y) * 255;
            data[i + 1] = Math.min(255, Math.max(0, (0.5 + (at(x + 1, y) - at(x - 1, y)) * 4) * 255));
            data[i + 2] = Math.min(255, Math.max(0, (0.5 + (at(x, y + 1) - at(x, y - 1)) * 4) * 255));
            data[i + 3] = rand() * 255;
        }
    }
    texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
}

/** Наклон в единицах высоты на единицу координаты текстуры: (G − 0.5) × это. */
export const SLOPE = N / 8;
