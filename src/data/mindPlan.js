/**
 * План разума: форма мозга, места нейронов и пучки проводящих путей. Один на
 * всех — по нему скрипт лепит кору (scripts/build-mind.mjs), а сцена
 * расставляет нейроны и ведёт волокна.
 *
 * Оси — как у тела на слое «Человек»: x > 0 — левое полушарие, y — вверх,
 * z > 0 — лоб. Единица — около полутора сантиметров.
 */
import { curve, dice } from '../lib/paths.js';
import { FACTOR_NEURONS } from './mind.js';

/** Доли левого полушария: гладкая оболочка, на которой потом растут извилины. */
export const LOBES = [
    { c: [0, 0.8, 0.1], r: [4.0, 3.45, 5.0] },
    { c: [0, 0.05, 2.9], r: [3.2, 2.55, 2.65] },
    { c: [0, -0.35, -2.9], r: [2.95, 2.3, 2.45] },
];
/** Височная доля: жгут под боковой бороздой. */
export const TEMPORAL = { p: [[2.75, -1.75, 2.75], [3.05, -1.8, 0.9], [2.7, -1.55, -1.5]], r: [[0.92, 1.02], [1.08, 1.12], [0.95, 1.0]] };
export const CEREBELLUM = { c: [1.35, -2.95, -3.0], r: [1.75, 1.3, 1.65] };
export const STEM = [[0, -0.9, -0.7], [0, -2.3, -0.85], [0, -3.5, -1.15], [0, -4.6, -1.6], [0, -5.6, -1.8]];

const len = (a) => Math.hypot(a[0], a[1], a[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

/** Глубина точки под поверхностью больших полушарий; снаружи — меньше нуля. */
export function depth(p) {
    let best = -9;
    LOBES.forEach(({ c, r }) => { const q = len(p.map((v, k) => (v - c[k]) / r[k])); best = Math.max(best, (1 - q) * Math.min(...r)); });
    const { p: P, r: R } = TEMPORAL; const x = Math.abs(p[0]);
    for (let i = 0; i < P.length - 1; i += 1) {
        const d = sub(P[i + 1], P[i]); const t = Math.min(1, Math.max(0, ((x - P[i][0]) * d[0] + (p[1] - P[i][1]) * d[1] + (p[2] - P[i][2]) * d[2]) / (len(d) ** 2)));
        best = Math.max(best, R[i][0] + (R[i + 1][0] - R[i][0]) * t - len(sub([x, p[1], p[2]], mix(P[i], P[i + 1], t))));
    }
    return best;
}

/** Точка под корой: луч из середины полушария по направлению dir, глубина under. */
export function underCortex(from, dir, under) {
    let a = 0; let b = 8;
    for (let i = 0; i < 22; i += 1) { const m = (a + b) / 2; if (depth(from.map((v, k) => v + dir[k] * m)) > under) a = m; else b = m; }
    return from.map((v, k) => v + dir[k] * a);
}

export const NEURON_COUNT = 88;

/**
 * Нейроны: сначала факторы, потом остальные. up — куда смотрит верхушечный
 * дендрит: у корковых — наружу, к поверхности. form — вид клетки: 0 и 1 —
 * пирамидные, 2 — звёздчатые, 3 — Пуркинье в мозжечке.
 */
export function neurons() {
    const rnd = dice(0x6e7a);
    const unit = () => { let v; do { v = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; } while (len(v) > 1 || len(v) < 0.1); const l = len(v); return v.map((c) => c / l); };
    const list = FACTOR_NEURONS.map((f) => ({ pos: [...f.pos], factor: f.id }));
    const free = (p, gap) => !list.some((n) => len(sub(n.pos, p)) < gap);
    const cells = [[1.2, 0.25, 0], [-1.3, 0.1, 0.1], [2.1, -0.35, -0.2]].map(([x, y, z]) => [CEREBELLUM.c[0] * Math.sign(x) + (Math.abs(x) - 1.3) * Math.sign(x), CEREBELLUM.c[1] + y, CEREBELLUM.c[2] + z]);
    cells.forEach((pos) => list.push({ pos, factor: null, bell: true }));
    for (let i = 0; i < 20000 && list.length < NEURON_COUNT; i += 1) {
        const p = [(rnd() - 0.5) * 7.6, (rnd() - 0.42) * 6.8, (rnd() - 0.5) * 10];
        const d = depth(p);
        // Две трети сидят в коре, остальные — в глубине
        const cortical = rnd() < 0.7;
        if (cortical ? d < 0.62 || d > 1.0 : d < 1.05) continue;
        if (Math.abs(p[0]) < 0.45 || !free(p, 1.02)) continue;
        list.push({ pos: p, factor: null });
    }
    return list.map((n) => {
        const d = n.bell ? 0 : depth(n.pos); const out = sub(n.pos, [Math.sign(n.pos[0]) * 0.9, -0.2, n.pos[2] * 0.55]); const l = len(out) || 1;
        const cortex = !n.bell && d < 1.05; const wild = unit();
        const up = n.bell ? [0.25 * Math.sign(n.pos[0]), 0.9, -0.35] : out.map((v, k) => (v / l) * (cortex ? 1 : 0.35) + wild[k] * (cortex ? 0.22 : 0.7));
        const m = len(up) || 1;
        return { ...n, up: up.map((v) => v / m), spin: rnd() * Math.PI * 2, size: n.factor ? 1.18 : 0.72 + rnd() * 0.34, form: n.bell ? 3 : (cortex || n.factor ? (rnd() < 0.5 ? 0 : 1) : 2), hue: rnd() };
    });
}

/** Точек на одно волокно. */
export const FIBER = 26;

/**
 * Проводящие пути — как на томограмме: мозолистое тело между полушариями,
 * лучистый венец к стволу, дуги вдоль полушария, короткие U-волокна между
 * соседними извилинами. Каждое волокно — плоский массив FIBER точек.
 */
export function tracts(share = 1) {
    const rnd = dice(0x7ac7); const out = [];
    const near = (v, k) => v + (rnd() + rnd() + rnd() - 1.5) * k;
    const jog = (p, k) => p.map((v) => near(v, k));
    // Соседние волокна изгибаются вместе: волна зависит от места, а не от нити
    const sway = ([x, y, z]) => { const k = Math.min(1, Math.abs(x)); return [x + k * 0.13 * Math.sin(y * 1.9 + z * 1.3), y + 0.13 * Math.sin(z * 1.7 + x * 1.5), z + 0.13 * Math.sin(x * 1.8 - y * 1.6)]; };
    const add = (kind, points) => out.push({ kind, points: curve(points, FIBER).map(sway).flat() });
    const ray = (dir) => { const l = len(dir) || 1; return dir.map((v) => v / l); };
    const times = (n, f) => { for (let i = 0; i < Math.round(n * share); i += 1) f(i); };
    // Мозолистое тело: из коры через середину — к зеркальному месту
    times(420, () => {
        const z = (rnd() * 2 - 1) * 4.1; const lift = rnd() * 1.5 - 0.35;
        const from = [1.3, 0.7, z * 0.72]; const end = underCortex(from, ray([0.9, lift, near(z * 0.22, 0.4)]), 0.62);
        const body = [0, 0.95 + 0.35 * Math.cos(z * 0.5) + near(0, 0.09), z * 0.52 + near(0, 0.1)]; const knee = [0.95, body[1] + 0.28, body[2] * 1.1];
        const twin = ([x, y, w]) => [-x, y, w];
        const other = jog(twin(end), 0.35);
        add('callosum', [end, mix(end, jog(knee, 0.15), 0.62), jog(knee, 0.12), body, jog(twin(knee), 0.12), mix(other, jog(twin(knee), 0.15), 0.62), other]);
    });
    // Лучистый венец: веером из коры — в ножку мозга и вниз по стволу
    times(340, () => {
        const s = rnd() < 0.5 ? 1 : -1; const a = (rnd() * 2 - 1) * 1.25;
        const end = underCortex([s * 1.1, 0.4, a * 1.3], ray([s * (0.25 + rnd() * 0.75), 0.75 + rnd() * 0.5, a]), 0.62);
        const gate = [s * near(1.15, 0.16), near(-0.15, 0.12), near(-0.15 + a * 0.35, 0.14)];
        add('corona', [end, mix(end, gate, 0.55).map((v, k) => near(v, 0.08) + (k === 0 ? s * 0.25 : 0)), gate, [s * near(0.62, 0.07), -1.35, near(-0.55, 0.08)], [s * near(0.36, 0.06), -2.7, near(-0.95, 0.08)], [s * near(0.22, 0.04), -4.1, near(-1.4, 0.05)], [s * near(0.16, 0.04), -5.5, near(-1.8, 0.04)]]);
    });
    const both = (n, kind, make) => times(n, (i) => { const s = i % 2 ? 1 : -1; add(kind, make().map(([x, y, z]) => [x * s, y, z])); });
    // Дугообразный пучок: зона Брока — теменная доля — зона Вернике
    both(190, 'arcuate', () => [jog([2.75, 0.1, near(2.9, 0.9)], 0.24), jog([2.55, 1.15, 1.9], 0.2), jog([2.45, 1.75, 0.2], 0.2), jog([2.5, 1.35, -1.6], 0.22), jog([2.75, 0.1, -2.2], 0.24), jog([3.05, -1.35, near(-0.4, 1.1)], 0.26)]);
    // Нижние продольные: лоб и висок — затылок
    both(210, 'long', () => { const low = rnd() < 0.5; return low ? [jog([2.6, -1.9, 2.9], 0.3), jog([2.55, -1.55, 0.8], 0.22), jog([2.2, -1.05, -1.8], 0.24), jog([1.3, -0.4, -4.4], 0.5)] : [jog([1.6, 0.2, 4.4], 0.6), jog([1.75, -0.25, 2.2], 0.2), jog([2.1, -0.75, 0.4], 0.16), jog([2.0, -0.35, -2.0], 0.24), jog([1.2, 0.2, -4.4], 0.6)]; });
    // Поясной пучок огибает мозолистое тело
    both(110, 'cingulum', () => [jog([0.45, -0.15, 3.2], 0.16), jog([0.5, 1.25, 3.0], 0.16), jog([0.55, 1.95, 1.0], 0.14), jog([0.55, 1.85, -1.2], 0.14), jog([0.7, 0.9, -2.8], 0.16), jog([1.4, -0.7, -2.2], 0.16), jog([2.0, -1.5, 0.2], 0.2)]);
    // Мозжечковые ножки
    both(110, 'bell', () => [jog([1.7, -2.9, -3.6], 0.55), jog([1.2, -2.6, -2.3], 0.18), jog([0.5, -2.35, -1.3], 0.1), jog([0.2, -1.4, -0.7], 0.12), jog([-0.9, 0.0, -0.1], 0.3)]);
    // U-волокна: из извилины в соседнюю, ныряя под борозду
    times(520, () => {
        const s = rnd() < 0.5 ? 1 : -1; const from = [s * 1.2, 0.2, (rnd() * 2 - 1) * 3]; const dir = ray([s * (0.2 + rnd()), rnd() * 1.7 - 0.6, rnd() * 1.6 - 0.8]);
        const a = underCortex(from, dir, 0.5); const b = underCortex(from, ray(jog(dir, 0.42)), 0.5); const m = underCortex(from, ray(mix(dir, dir, 0)), 1.0);
        const mid = mix(mix(a, b, 0.5), m, 0.6);
        add('u', [a, mix(a, mid, 0.72), mid, mix(b, mid, 0.72), b]);
    });
    return out;
}
