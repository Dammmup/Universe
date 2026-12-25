/**
 * Лепка мозга и нейронов по плану из src/data/mindPlan.js.
 *
 * Извилины не нарисованы вручную: на гладкой оболочке запускается та же
 * борьба «возбуждение вблизи — торможение вокруг», что рисует полосы зебры.
 * Она сама складывается в извилистые валики одной ширины. Главные борозды —
 * центральная, боковая, височные — заданы линиями, узор растёт вокруг них.
 */
import { ball, clay, noise3, rope, smax } from './sdf.mjs';
import { blend, limb } from './cell.mjs';
import { CEREBELLUM, LOBES, STEM, TEMPORAL } from '../src/data/mindPlan.js';
import { curve, dice } from '../src/lib/paths.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Борозды боковой поверхности: [z, y], ширина, глубина. */
const SULCI = [
    { p: [[3.35, -1.15], [2.2, -0.95], [0.9, -0.55], [-0.6, -0.05], [-1.7, 0.75]], w: 0.22, deep: 1.15 },
    { p: [[-0.75, 4.2], [-0.45, 3.2], [0.15, 2.3], [0.1, 1.3], [0.75, 0.35]], w: 0.13, deep: 0.8 },
    { p: [[0.6, 4.0], [0.95, 2.9], [1.45, 1.9], [1.35, 0.9], [1.9, 0.1]], w: 0.11, deep: 0.55 },
    { p: [[-1.9, 3.9], [-1.4, 2.9], [-0.95, 2.0], [-1.0, 1.1], [-0.4, 0.5]], w: 0.11, deep: 0.55 },
    { p: [[1.6, 3.3], [2.8, 2.75], [3.9, 1.8], [4.6, 0.7]], w: 0.1, deep: 0.5 },
    { p: [[2.0, 1.45], [2.9, 1.2], [3.8, 0.35]], w: 0.1, deep: 0.5 },
    { p: [[-1.1, 1.7], [-2.1, 2.2], [-3.1, 1.8], [-4.0, 1.0]], w: 0.11, deep: 0.6 },
    { p: [[3.1, -1.95], [1.7, -1.6], [0.2, -1.25], [-1.3, -0.75], [-2.4, 0.15]], w: 0.14, deep: 0.75 },
    { p: [[2.5, -2.5], [1.0, -2.3], [-0.8, -1.95], [-2.4, -1.35], [-3.4, -1.1]], w: 0.1, deep: 0.5 },
    { p: [[-2.5, -0.2], [-3.4, -0.1], [-4.6, -0.5]], w: 0.1, deep: 0.5 },
].map((s) => ({ ...s, line: curve(s.p, 60) }));

/** Полушарие без извилин. */
function hemisphere() {
    const lobes = clay([...LOBES.map((l) => ball(l.c, l.r)), { ...rope(TEMPORAL.p, TEMPORAL.r, [0, 1, 0], 12), k: 0.5 }], { k: 1.3, cut: [{ ...ball([0, -3.2, -0.6], [2.0, 1.75, 4.3]), k: 0.8 }] });
    return { lo: [-0.1, lobes.lo[1], lobes.lo[2]], hi: lobes.hi, d: (x, y, z) => smax(lobes.d(x, y, z), 0.07 - x, 0.5) };
}

/** Соседи вершин по четырёхугольникам сетки, плоским списком. */
function links(count, faces) {
    const next = Array.from({ length: count }, () => new Set());
    faces.forEach((f) => f.forEach((a, k) => { const b = f[(k + 1) % 4]; next[a].add(b); next[b].add(a); }));
    const start = new Uint32Array(count + 1); next.forEach((s, i) => { start[i + 1] = start[i] + s.size; });
    const list = new Uint32Array(start[count]); next.forEach((s, i) => list.set([...s], start[i]));
    return { start, list };
}

/** Извилины: узор на сетке, по нему вершины уходят внутрь. */
function fold(pos, faces, normal) {
    const n = pos.length / 3; const { start, list } = links(n, faces); const rnd = dice(8);
    const soft = (u, times) => {
        let a = u; let b = new Float32Array(n);
        for (let t = 0; t < times; t += 1) {
            for (let i = 0; i < n; i += 1) { let s = 0; const from = start[i]; const to = start[i + 1]; for (let k = from; k < to; k += 1) s += a[list[k]]; b[i] = a[i] * 0.4 + (s / (to - from)) * 0.6; }
            if (a === u) { a = b; b = new Float32Array(n); } else [a, b] = [b, a];
        }
        return a;
    };
    // Насколько вершина в главной борозде и какой та глубины
    const pull = new Float32Array(n); const deep = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
        const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]; if (x < 0.45) continue;
        // Лёгкое искривление: борозды не чертят по лекалу
        const zz = z + 0.16 * noise3(x * 1.1, y * 1.3, z * 1.3) + 0.05 * noise3(y * 4, z * 4, 3); const yy = y + 0.16 * noise3(z * 1.3 + 7, y * 1.1, x) + 0.05 * noise3(z * 4, 5, y * 4);
        SULCI.forEach((s) => {
            let best = 9; for (let k = 0; k < 60; k += 1) best = Math.min(best, Math.hypot(s.line[k][0] - zz, s.line[k][1] - yy));
            const w = Math.exp(-((best / s.w) ** 2)) * step(0.45, 1.2, x + (y > 2.6 ? 0.8 : 0));
            if (w > pull[i]) { pull[i] = w; deep[i] = s.deep; }
        });
    }
    let u = Float32Array.from({ length: n }, () => rnd() * 2 - 1);
    for (let t = 0; t < 60; t += 1) {
        const a = soft(u, 13); const b = soft(a, 28);
        for (let i = 0; i < n; i += 1) u[i] = Math.tanh(4.6 * (a[i] - b[i]) - 0.03) * (1 - pull[i]) - pull[i];
    }
    const v = soft(u, 6); const bed = soft(pull, 1);
    for (let i = 0; i < n; i += 1) {
        const x = pos[i * 3]; const flat = 0.35 + 0.65 * step(0.15, 0.9, x);
        // Узор ходит волной; фаза волны — путь от гребня (0) до дна щели (1).
        // Валик по этому пути — дуга: широкий гребень, а щель узкая и отвесная
        const off = Math.acos(clamp(v[i] * 1.2 + 0.16, -1, 1)) / Math.PI; const arc = 1 - Math.sqrt(1 - Math.min(1, off * 1.02) ** 2.9);
        const down = 0.62 * arc * (0.8 + 0.45 * noise3(pos[i * 3 + 2] * 0.9, pos[i * 3 + 1] * 0.9, x)) * flat; const main = bed[i] ** 2.2 * deep[i];
        const h = Math.max(down, main) + 0.035 * noise3(x * 2.4, pos[i * 3 + 1] * 2.4, pos[i * 3 + 2] * 2.4);
        for (let c = 0; c < 3; c += 1) pos[i * 3 + c] -= normal[i * 3 + c] * h;
    }
    // Стенки борозд сглаживаются, гребни остаются
    const was = pos.slice();
    for (let p = 0; p < 1; p += 1) for (let i = 0; i < n; i += 1) for (let c = 0; c < 3; c += 1) { let s = 0; for (let k = start[i]; k < start[i + 1]; k += 1) s += was[list[k] * 3 + c]; pos[i * 3 + c] = pos[i * 3 + c] * 0.7 + 0.3 * (s / (start[i + 1] - start[i])); }
}

/** Мозжечок: листки — тонкие параллельные складки, огибающие полушарие. */
function bell() {
    const { c, r } = CEREBELLUM;
    const body = clay([ball(c, r), ball([c[0] * 0.4, c[1] + 0.1, c[2] + 0.15], [1.1, 1.0, 1.35])], { k: 0.5 });
    return { lo: [-0.05, body.lo[1], body.lo[2]], hi: body.hi, d: (x, y, z) => {
        const d = body.d(x, y, z); if (Math.abs(d) > 0.4) return Math.max(d, -x);
        const a = Math.atan2(y - c[1] + 0.25, -(z - c[2]) + 2.4) * 1.0 + 0.05 * x; const f = a * 62 + noise3(x * 0.9, y * 0.9, z * 0.9) * 2.2;
        const big = Math.abs(Math.sin(f * 0.143 + 0.6));
        return Math.max(d + 0.07 * (1 - Math.abs(Math.sin(f * 0.5))) ** 1.4 + 0.2 * Math.max(0, 1 - big / 0.16) - 0.03, -x);
    } };
}

const stem = () => clay([rope(STEM, [[0.95, 0.8], [0.8, 0.78], [0.62, 0.6], [0.42, 0.4], [0.36, 0.34]], [0, 0, 1], 26), ball([0, -2.75, -0.62], [0.98, 0.72, 0.66])], { k: 0.4 });

/**
 * Нейрон: тело, дендриты с развилками, шипики. Верхушечный дендрит смотрит
 * вдоль +y, аксон отходит вниз. lite — для слабых устройств: без шипиков.
 */
function neuron(form, lite) {
    const rnd = dice(31 + form * 17); const limbs = []; const buds = [];
    const unit = () => { let v; do { v = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; } while (Math.hypot(...v) > 1); const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
    const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
    const grow = (from, dir, long, r0, level, spread, plane = 1) => {
        const pts = [from]; let d = dir; const turn = 4;
        for (let i = 1; i <= turn; i += 1) { const w = unit(); d = norm(d.map((v, k) => v + w[k] * 0.26 * (k === 2 ? plane : 1))); const q = pts[i - 1]; pts.push(q.map((v, k) => v + (d[k] * long) / turn)); }
        const r1 = Math.max(0.0085, r0 * 0.58);
        const l = limb(pts, [r0, r0 * 0.74, r1], [0, 0], lite ? 9 : 18); limbs.push({ ...l, k: Math.min(0.07, r0 * 1.6) });
        if (!lite) for (let i = 2; i < l.P.length; i += 1) if (rnd() < 0.62 && l.R[i] < 0.034) { const p = l.P[i]; const w = unit(); const out = l.R[i] + 0.022; const c = p.map((v, k) => v + w[k] * out); buds.push({ ...ball(c, 0.0125), k: 0.012 }); }
        if (level <= 0) return;
        const forks = level > 1 && rnd() < 0.4 ? 3 : 2;
        for (let f = 0; f < forks; f += 1) { const w = unit(); const dd = norm(d.map((v, k) => v + w[k] * spread * (k === 2 ? plane : 1))); grow(pts[turn], dd, long * (0.62 + rnd() * 0.3), r1 * 1.02, level - 1, spread, plane); }
    };
    const core = [];
    if (form < 2) {
        // Пирамидная: тело-капля, ствол вверх с метёлкой, корзинка дендритов внизу
        core.push({ ...ball([0, 0, 0], [0.135, 0.165, 0.125]), k: 0.08 }, { ...limb([[0, 0.05, 0], [0.01, 0.2, 0.0], [0, 0.34, 0.01]], [0.1, 0.055, 0.042], [0, 0], 8), k: 0.09 });
        grow([0, 0.3, 0.01], [form ? 0.12 : -0.08, 1, 0.05], 0.62, 0.042, 2, 0.75);
        [0.42, 0.62].forEach((y, i) => grow([0, y, 0.01], norm([i ? -1 : 1, 0.55, rnd() - 0.5]), 0.36, 0.022, 1, 0.8));
        const n = form ? 5 : 6; for (let i = 0; i < n; i += 1) { const a = (i / n) * Math.PI * 2 + rnd() * 0.7; grow([Math.cos(a) * 0.1, -0.07, Math.sin(a) * 0.1], norm([Math.cos(a), -0.42 - rnd() * 0.35, Math.sin(a)]), 0.34 + rnd() * 0.14, 0.036, form ? 2 : 1, 0.85); }
    } else if (form === 2) {
        core.push({ ...ball([0, 0, 0], [0.13, 0.12, 0.13]), k: 0.08 });
        for (let i = 0; i < 8; i += 1) { const y = 1 - (2 * (i + 0.5)) / 8; const a = i * 2.4; const r = Math.sqrt(1 - y * y); const d = [Math.cos(a) * r, y, Math.sin(a) * r]; grow(d.map((v) => v * 0.1), d, 0.36 + rnd() * 0.16, 0.034, 2, 0.8); }
    } else {
        // Пуркинье: дерево распластано в одной плоскости, как коралл
        core.push({ ...ball([0, 0, 0], [0.13, 0.16, 0.13]), k: 0.08 });
        grow([0, 0.12, 0], [0.12, 1, 0], 0.26, 0.055, 4, 0.95, 0.12); grow([0, 0.12, 0], [-0.55, 0.9, 0], 0.26, 0.046, 4, 0.95, 0.12);
    }
    core.push({ ...limb([[0, -0.1, 0], [0.02, -0.3, 0.02], [0.0, -0.46, 0.0]], [0.05, 0.026, 0.02], [0, 0], 8), k: 0.05 });
    const all = [...core, ...limbs]; const d = blend(all, buds);
    const lo = [0, 1, 2].map((k) => Math.min(...all.map((p) => p.lo[k])) - 0.05); const hi = [0, 1, 2].map((k) => Math.max(...all.map((p) => p.hi[k])) + 0.05);
    return { lo, hi, d };
}

export function mindSolids() {
    const out = [
        { name: 'cortex', kind: 'cortex', h: 0.056, error: 0.01, relax: 2, mirror: true, occlude: 'brain', shape: hemisphere(), finish: fold },
        { name: 'cerebellum', kind: 'bell', h: 0.046, error: 0.009, relax: 1, mirror: true, occlude: 'brain', shape: bell() },
        { name: 'stem', kind: 'stem', h: 0.075, error: 0.008, relax: 2, occlude: 'brain', shape: stem() },
    ];
    for (let form = 0; form < 4; form += 1) {
        out.push({ name: `neuron${form}`, kind: 'neuron', h: 0.0125, error: 0.0026, relax: 1, occlude: `n${form}`, shape: neuron(form, false) });
        out.push({ name: `lite${form}`, kind: 'lite', h: 0.0135, error: 0.0068, relax: 1, occlude: `l${form}`, shape: neuron(form, true) });
    }
    return out;
}
