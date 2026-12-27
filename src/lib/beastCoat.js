/**
 * Узор шкуры как объём: поле расстояний до края чёрного пятна, разложенное по
 * кубикам вокруг зверя. Шейдер читает его по месту на коже, поэтому узору не
 * нужны развёртка и швы, а край пятна остаётся чётким и вблизи.
 *
 * spots — строки по 12 чисел из scripts/beasts.mjs (jaguarCoat): место × 1000,
 * нормаль × 100, куда вытянуто × 100, радиус × 10000, вид, жребий × 1000.
 */
export const SPOT_ROW = 12;
/** Столько метров поля умещается в байт по обе стороны от края. */
export const REACH = 0.024;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Расстояние вглубь пятна (плюс — чёрное) и доля «внутри розетки». x, y — на коже. */
export function spotShape(kind, r, seed, x, y) {
    const rho = Math.hypot(x, y); const a = Math.atan2(y, x); const q = seed * 6.2832;
    if (kind === 1) return [r * (1 + 0.16 * Math.sin(2 * a + q) + 0.13 * Math.sin(3 * a + q * 3)) - rho, 0];
    // Розетка: неровный круг, кайма которого порвана на 3–6 мазков
    const R = r * (1 + 0.13 * Math.sin(2 * a + q) + 0.1 * Math.sin(3 * a + q * 2.3) + 0.05 * Math.sin(5 * a + q * 4.1));
    const tears = 3 + Math.floor(seed * 3.99);
    const w = r * (0.165 + 0.13 * Math.sin(tears * a + q * 5.7) + 0.07 * Math.sin((tears + 2) * a + q * 1.9));
    let d = w - Math.abs(rho - R * 0.84);
    // Внутри — одно-два зёрнышка, но не у всех
    for (let i = 0; i < Math.floor(((seed * 7.3) % 1) * 3); i += 1) {
        const b = q * 3 + i * 2.6;
        d = Math.max(d, r * 0.13 - Math.hypot(x - Math.cos(b) * r * 0.27 * (i + 0.6), y - Math.sin(b) * r * 0.24 * (i + 0.6)));
    }
    return [d, clamp((R * 0.9 - rho) / (r * 0.25), 0, 1)];
}

/** Поле узора: { data (по два байта: край пятна, нутро розетки), size, lo, step }. */
export function coatField(spots, { lo, hi }, step) {
    const size = hi.map((v, k) => Math.ceil((v - lo[k]) / step) + 1);
    const [nx, ny, nz] = size; const data = new Uint8Array(nx * ny * nz * 2);
    for (let s = 0; s < spots.length; s += SPOT_ROW) {
        const c = [0, 1, 2].map((k) => spots[s + k] / 1000); const n = [3, 4, 5].map((k) => spots[s + k] / 100); const u = [6, 7, 8].map((k) => spots[s + k] / 100);
        const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
        const r = spots[s + 9] / 10000; const kind = spots[s + 10]; const seed = spots[s + 11] / 1000;
        // Кольцо хвоста — слой поперёк него; пятно действует только у своей кожи
        const wide = kind === 2 ? Math.max(0.07, r + REACH) : r * 1.4 + REACH; const deep = kind === 2 ? r + REACH : r * 0.7 + step * 1.5;
        const from = c.map((q, k) => Math.max(0, Math.floor((q - wide - lo[k]) / step))); const to = c.map((q, k) => Math.min(size[k] - 1, Math.ceil((q + wide - lo[k]) / step)));
        for (let z = from[2]; z <= to[2]; z += 1) for (let y = from[1]; y <= to[1]; y += 1) for (let x = from[0]; x <= to[0]; x += 1) {
            const p = [lo[0] + x * step - c[0], lo[1] + y * step - c[1], lo[2] + z * step - c[2]];
            const h = p[0] * n[0] + p[1] * n[1] + p[2] * n[2];
            if (Math.abs(h) > deep) continue;
            let d; let inside = 0;
            if (kind === 2) { if (Math.hypot(...p) > wide) continue; d = r - Math.abs(h); } else [d, inside] = spotShape(kind, r, seed, (p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) * (kind === 1 ? 0.72 : 0.92), p[0] * v[0] + p[1] * v[1] + p[2] * v[2]);
            const i = (x + nx * (y + ny * z)) * 2;
            data[i] = Math.max(data[i], Math.round(clamp(0.5 + d / (2 * REACH), 0, 1) * 255));
            data[i + 1] = Math.max(data[i + 1], Math.round(inside * 255));
        }
    }
    return { data, size, lo, step };
}
