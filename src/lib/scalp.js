/** Где у фигуры растут волосы: та же формула, что scalp() в shaders/human.js. */
const step01 = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
export function scalpAt(px, y, z) {
    const x = Math.abs(px);
    let h = lerp(3.05, 3.33, step01(-0.36, -0.14, z));
    h = lerp(h, 3.52, step01(0.04, 0.2, z));
    h = lerp(h, 3.665 + 0.03 * step01(0.1, 0.2, x) - 0.05 * step01(0.2, 0.28, x), step01(0.16, 0.4, z));
    const ear = step01(0.318, 0.33, x) * (y <= 3.47 ? 1 : 0) * (z >= -0.12 ? 1 : 0);
    return step01(-0.028, 0.03, y - h) * (1 - ear);
}
