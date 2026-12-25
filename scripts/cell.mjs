/**
 * Лепка клетки: поля расстояний по плану из src/data/cellPlan.js.
 *
 * Каждое тело знает две вещи о своей поверхности: paint — где вершина в
 * толще стенки (0 — снаружи, 1 — изнутри; на срезе видно мембрану слоями) и
 * run — когда сюда приходит нервный импульс.
 */
import { ball, noise3, rope, smax, smin } from './sdf.mjs';
import { AXON, BOUTON, CLEFT, DENDRITES, GOLGI, MITO, NEIGHBOUR, NUCLEOLUS, NUCLEUS, OPEN_SHEATH, SHEATHS, SHEATH_R, SOMA, SPINE, curve, dice, network, tubules } from '../src/data/cellPlan.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** До коробки: если она дальше лучшего ответа, точный расчёт не нужен. */
const boxGap = ({ lo, hi }, x, y, z) => {
    const a = x < lo[0] ? lo[0] - x : (x > hi[0] ? x - hi[0] : 0); const b = y < lo[1] ? lo[1] - y : (y > hi[1] ? y - hi[1] : 0); const c = z < lo[2] ? lo[2] - z : (z > hi[2] ? z - hi[2] : 0);
    return Math.sqrt(a * a + b * b + c * c);
};

/** Отросток: круглое сечение переменной толщины и время импульса вдоль него. */
export function limb(points, radii, [run0, run1] = [0, 0], n = 40) {
    const P = curve(points, n);
    const R = P.map((_, i) => { const s = (i / (n - 1)) * (radii.length - 1); const k = Math.min(radii.length - 2, Math.floor(s)); const f = s - k; return radii[k] + (radii[k + 1] - radii[k]) * f * f * (3 - 2 * f); });
    const big = Math.max(...radii);
    const lo = [0, 1, 2].map((k) => Math.min(...P.map((p) => p[k])) - big); const hi = [0, 1, 2].map((k) => Math.max(...P.map((p) => p[k])) + big);
    // Звенья — пачками по шесть со своей коробкой: далёкие пачки пропускаются
    const packs = [];
    for (let i = 0; i < n - 1; i += 6) { const to = Math.min(n - 1, i + 6); const own = P.slice(i, to + 1); const r = Math.max(...R.slice(i, to + 1)); packs.push({ i, to, lo: [0, 1, 2].map((k) => Math.min(...own.map((p) => p[k])) - r), hi: [0, 1, 2].map((k) => Math.max(...own.map((p) => p[k])) + r) }); }
    const near = (x, y, z) => {
        let best = 1e9; let at = 0;
        for (const pack of packs) if (best > 1e8 || boxGap(pack, x, y, z) < best) for (let i = pack.i; i < pack.to; i += 1) {
            const a = P[i]; const b = P[i + 1]; const dx = b[0] - a[0]; const dy = b[1] - a[1]; const dz = b[2] - a[2];
            const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz));
            const ox = x - a[0] - dx * t; const oy = y - a[1] - dy * t; const oz = z - a[2] - dz * t;
            const d = Math.sqrt(ox * ox + oy * oy + oz * oz) - R[i] - (R[i + 1] - R[i]) * t;
            if (d < best) { best = d; at = i + t; }
        }
        return [best, at / (n - 1)];
    };
    return { lo, hi, P, R, near, d: (x, y, z) => near(x, y, z)[0], run: (x, y, z) => { const [d, t] = near(x, y, z); return [d, run0 + (run1 - run0) * t]; } };
}

/**
 * Слияние многих частей с отсечкой по коробкам. crowd — сотни мелочей:
 * разложены по ячейкам, и точка спрашивает только своих соседей.
 */
export function blend(parts, crowd = []) {
    const S = 0.6; const grid = new Map(); const key = (i, j, k) => (i + 512) * 1048576 + (j + 512) * 1024 + k + 512;
    crowd.forEach((p) => {
        const from = p.lo.map((v) => Math.floor((v - 0.45) / S)); const to = p.hi.map((v) => Math.floor((v + 0.45) / S));
        for (let i = from[0]; i <= to[0]; i += 1) for (let j = from[1]; j <= to[1]; j += 1) for (let k = from[2]; k <= to[2]; k += 1) { const id = key(i, j, k); if (!grid.has(id)) grid.set(id, []); grid.get(id).push(p); }
    });
    return (x, y, z) => {
        let d = 1e3;
        for (const p of parts) { if (boxGap(p, x, y, z) < d + p.k) d = smin(d, p.d(x, y, z), p.k); }
        const own = crowd.length ? grid.get(key(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S))) : null;
        if (own) for (const p of own) { if (boxGap(p, x, y, z) < d + p.k) d = smin(d, p.d(x, y, z), p.k); }
        return d;
    };
}

/** Шипики: грибки на тонкой ножке, ими дендрит слушает соседей. */
function spines(limbs, every, seed) {
    const rnd = dice(seed); const out = [];
    limbs.forEach(({ P, R }) => {
        let left = every;
        for (let i = 3; i < P.length - 1; i += 1) {
            const seg = Math.hypot(...sub(P[i + 1], P[i])); left -= seg;
            if (left > 0 || R[i] > 0.52 || Math.abs(P[i][0]) > 14 || P[i][1] > 8) continue;
            left = every * (0.55 + rnd() * 0.9);
            const dir = norm(sub(P[i + 1], P[i]));
            const a = rnd() * Math.PI * 2; const u = norm(cross(dir, [0.3, 0.2, 1])); const v = cross(dir, u);
            const o = u.map((c, k) => c * Math.cos(a) + v[k] * Math.sin(a) + dir[k] * (rnd() - 0.5) * 0.5);
            const len = R[i] + 0.12 + rnd() * 0.2; const tip = P[i].map((c, k) => c + o[k] * len);
            out.push({ ...rope([P[i].map((c, k) => c + o[k] * R[i] * 0.7), tip], [0.04, 0.034]), k: 0.07 }, { ...ball(tip, 0.06 + rnd() * 0.055), k: 0.05 });
        }
    });
    return out;
}

// ─── Тело клетки ────────────────────────────────────────────────────────────

const inBox = (c, r, pad = 0) => ({ lo: c.map((v, k) => v - r[k] - pad), hi: c.map((v, k) => v + r[k] + pad) });
const NC = NUCLEUS.c;

/** Полость цитоплазмы: в неё укладываются все органеллы. */
const hollow = (() => {
    const inner = SOMA.r.map((v) => v - SOMA.wall);
    const funnels = [...DENDRITES.filter((d) => d.r[0] > 0.5), { p: AXON.p.slice(0, 3), r: [0.72, 0.3, 0.2] }].map((d) => ({ ...limb(d.p.slice(0, 2), [d.r[0] * 0.8, d.r[1] * 0.45], [0, 0], 12), k: 0.4 }));
    return blend([{ ...ball(SOMA.c, inner), k: 0.4 }, ...funnels]);
})();
/** Плоскость разреза тела: рваный край, а не срез по линейке. */
const slice = (x, y, z) => z - SOMA.cut - 0.1 * noise3(x * 1.1, y * 1.1, 3.1) - 0.03 * noise3(x * 4, y * 4, 7.7);

function soma() {
    const roots = DENDRITES.map((d, i) => ({ ...limb(d.p, d.r, [[1, 3, 5].includes(i) ? 0.13 : 0.24, 0]), k: d.r[0] > 0.5 ? 0.42 : 0.16 }));
    const hill = { ...limb(AXON.p.slice(0, 4), [0.8, 0.27, 0.15, 0.1], [0.28, 0.4]), k: 0.42 };
    const body = { ...ball(SOMA.c, SOMA.r), k: 0.42 };
    const outer = blend([body, ...roots, hill], spines(roots, 0.2, 5));
    const skin = (x, y, z) => outer(x, y, z) + 0.028 * noise3(x * 1.9, y * 1.9, z * 1.9);
    return {
        name: 'soma', kind: 'membrane', h: 0.05, error: 0.006, relax: 2,
        shape: {
            lo: [-13.6, -5.6, -9], hi: [5.6, 8.6, 0.9],
            d(x, y, z) {
                const d = skin(x, y, z);
                if (d > 0.4) return d;
                // Концы отростков уходят за край кадра: там форма обрывается
                return smax(smax(d, -hollow(x, y, z), 0.03), slice(x, y, z), 0.025);
            },
        },
        paint: (x, y, z) => clamp(-skin(x, y, z) / SOMA.wall),
        run(x, y, z) {
            let best = body.d(x, y, z) + 0.1; let run = 0.24 + 0.06 * clamp((x + 4) / 5);
            for (const p of [...roots, hill]) { if (boxGap(p, x, y, z) > best) continue; const [d, r] = p.run(x, y, z); if (d < best) { best = d; run = r; } }
            return run;
        },
    };
}

/** Сосед вдали: та же фигура без разреза и мелочей — её видно только размытой. */
function distant() {
    const limbs = DENDRITES.map((d) => ({ ...limb(d.p, d.r, [0, 0], 24), k: d.r[0] > 0.5 ? 0.42 : 0.16 }));
    const d = blend([{ ...ball(SOMA.c, SOMA.r), k: 0.42 }, ...limbs, { ...limb(AXON.p, [0.8, 0.27, 0.17, 0.16, 0.16], [0, 0], 30), k: 0.42 }]);
    return { name: 'distant', kind: 'distant', h: 0.13, error: 0.03, relax: 2, shape: { lo: [-13.6, -5.6, -9], hi: [6, 8.6, 2.4], d } };
}

// ─── Ядро ───────────────────────────────────────────────────────────────────

const window3 = ball(NUCLEUS.cut.c, NUCLEUS.cut.r);
const PORES = Array.from({ length: 96 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 96; const r = Math.sqrt(1 - y * y); const a = i * 2.39996 + 0.6; return [r * Math.cos(a), y, r * Math.sin(a)]; });
function nucleus() {
    const R = NUCLEUS.r; const T = NUCLEUS.wall;
    const outer = (x, y, z) => Math.hypot(x - NC[0], (y - NC[1]) * 1.03, z - NC[2]) - R - 0.045 * noise3(x * 1.7, y * 1.7, z * 1.7);
    return {
        name: 'nucleus', kind: 'envelope', h: 0.021, error: 0.0032,
        shape: {
            ...inBox(NC, [R, R, R], 0.12),
            d(x, y, z) {
                const o = outer(x, y, z);
                if (o > 0.25 || o < -0.35) return Math.abs(o) - 0.1;
                let d = smax(o, -(o + T), 0.02);
                const q = norm([x - NC[0], y - NC[1], z - NC[2]]);
                let near = -1; for (const p of PORES) { const c = dot(p, q); if (c > near) near = c; }
                // Ядерная пора: отверстие и приподнятое кольцо вокруг
                const side = Math.acos(clamp(near, -1, 1)) * R;
                d = smin(d, Math.hypot(side - 0.075, o + T * 0.1) - 0.026, 0.02);
                d = smax(d, 0.043 - side, 0.015);
                return smax(d, -window3.d(x, y, z), 0.02);
            },
        },
        paint: (x, y, z) => clamp(-outer(x, y, z) / T),
    };
}
const nucleolus = () => ({
    name: 'nucleolus', kind: 'nucleolus', h: 0.022, error: 0.0022,
    shape: { ...inBox(NUCLEOLUS.c, [NUCLEOLUS.r, NUCLEOLUS.r, NUCLEOLUS.r], 0.1), d: (x, y, z) => Math.hypot(x - NUCLEOLUS.c[0], y - NUCLEOLUS.c[1], z - NUCLEOLUS.c[2]) - NUCLEOLUS.r - 0.05 * noise3(x * 6, y * 6, z * 6) - 0.02 * noise3(x * 15, y * 15, z * 15) },
});

// ─── Эндоплазматическая сеть ────────────────────────────────────────────────

/**
 * Листы сети — один непрерывный винт вокруг ядра, как пандус парковки: так
 * они и соединены в живой клетке (Terasaki и др., 2013).
 */
const ER_GAP = 0.165;
function reticulum() {
    const base = NUCLEUS.r + 0.17;
    const sheet = (x, y, z) => {
        const q = [x - NC[0], (y - NC[1]) * 1.03, z - NC[2]]; const r = Math.hypot(...q);
        if (r < base - 0.3 || r > base + 1.1) return 0.3;
        const turn = Math.atan2(q[1], q[0]) / (Math.PI * 2);
        const wave = 0.1 * noise3(x * 1.3, y * 1.3, z * 1.3) + 0.022 * noise3(x * 5, y * 5, z * 5);
        const u = (r - base - wave) / ER_GAP + turn;
        const c = (u - Math.floor(u) - 0.5) * ER_GAP;
        // Край листа вздут, середина тоньше
        const ways = norm(q);
        const far = 1.5 + 3.4 * step(-0.35, 0.75, -0.75 * ways[0] - 0.55 * ways[1] - 0.12) + 1.5 * noise3(x * 1.4 + 5, y * 1.4, z * 1.4);
        const mask = Math.max((u - far) * ER_GAP, (0.35 - u) * ER_GAP);
        const holes = 0.34 * noise3(x * 2.1 + 9, y * 2.1, z * 2.1 + Math.floor(u) * 3.7) - 0.115;
        const edge = smax(mask, holes, 0.06);
        return smax(Math.abs(c) - 0.03 - 0.014 * step(-0.12, -0.02, edge), edge, 0.05);
    };
    return {
        name: 'er', kind: 'er', h: 0.026, error: 0.006, relax: 2,
        shape: {
            ...inBox(NC, [2.25, 2.2, 1.6], 0),
            d(x, y, z) {
                const d = sheet(x, y, z);
                if (d > 0.2) return d;
                return smax(smax(d, hollow(x, y, z) + 0.12, 0.04), z - 0.52 - 0.12 * noise3(x * 1.3, y * 1.3, 1.7), 0.03);
            },
        },
        paint: (x, y, z) => { const u = (Math.hypot(x - NC[0], (y - NC[1]) * 1.03, z - NC[2]) - base) / ER_GAP; return clamp(u / 6); },
    };
}

// ─── Аппарат Гольджи ────────────────────────────────────────────────────────

function golgi() {
    const w = norm(GOLGI.axis); const u = norm(cross([0, 1, 0], w)); const v = cross(w, u);
    const rnd = dice(17); const drops = [];
    for (let i = 0; i < 26; i += 1) {
        const a = rnd() * Math.PI * 2; const h = -0.3 + rnd() * 0.75; const r = 0.62 + rnd() * 0.2;
        drops.push({ ...ball([0, 1, 2].map((k) => GOLGI.c[k] + u[k] * r * Math.cos(a) + v[k] * r * Math.sin(a) + w[k] * (h + 0.3 * r * r)), 0.045 + rnd() * 0.03), k: 0.01 });
    }
    const bits = blend(drops);
    const plate = (x, y, z, i) => {
        const q = [x - GOLGI.c[0], y - GOLGI.c[1], z - GOLGI.c[2]];
        const a = dot(q, u); const b = dot(q, v); const c = dot(q, w); const rho = Math.hypot(a, b); const t = Math.atan2(b, a);
        const R = 0.66 - 0.05 * Math.abs(i - 2) + 0.07 * noise3(Math.cos(t) * 1.6 + i * 3.1, Math.sin(t) * 1.6, i * 1.9);
        const mid = -0.24 + i * 0.105 + 0.42 * rho * rho + 0.02 * noise3(a * 5, b * 5, i * 2);
        const thick = 0.022 + 0.03 * step(R - 0.2, R - 0.03, rho);
        // Дырочки по краю: оттуда отшнуровываются пузырьки
        const pits = 0.1 * noise3(a * 7, b * 7, i * 5.3) - 0.028 - 0.09 * step(R - 0.12, R - 0.34, rho);
        return smax(smax(Math.abs(c - mid) - thick, rho - R, 0.04), pits, 0.03);
    };
    return {
        name: 'golgi', kind: 'golgi', h: 0.018, error: 0.004, relax: 2,
        shape: {
            ...inBox(GOLGI.c, [0.95, 0.95, 0.85], 0),
            d(x, y, z) {
                let d = bits(x, y, z);
                for (let i = 0; i < 5; i += 1) d = Math.min(d, plate(x, y, z, i));
                return d;
            },
        },
        paint: (x, y, z) => clamp(dot([x - GOLGI.c[0], y - GOLGI.c[1], z - GOLGI.c[2]], w) + 0.4),
    };
}

// ─── Митохондрии ────────────────────────────────────────────────────────────

function mitochondrion({ c, a, l, r, bend, open }, i) {
    const w = norm(a); const f = norm(sub([0, 0, 1], w.map((v) => v * w[2]))); const s = cross(w, f);
    const half = l / 2 - r;
    // В осях митохондрии: t — вдоль, p — поперёк, q — к зрителю
    const local = (x, y, z) => {
        const o = [x - c[0], y - c[1], z - c[2]]; const t = dot(o, w); const k = t / (l / 2);
        return [t, dot(o, s) - bend * (k * k - 0.4), dot(o, f)];
    };
    const hull = (t, p, q) => Math.hypot(Math.max(Math.abs(t) - half, 0), p, q) - r * (1 + 0.1 * noise3(t * 3.2 + i * 7, p * 2, q * 2));
    const pad = l / 2 + Math.abs(bend) + 0.1;
    const shape = { ...inBox(c, [pad, pad, pad], 0) };
    if (!open) return { name: `mito${i}`, kind: 'mito', h: 0.024, error: 0.0026, paint: () => 0, shape: { ...shape, d: (x, y, z) => hull(...local(x, y, z)) } };
    const pitch = 0.092;
    const fold = (t, p, q) => {
        const bow = t + 0.022 * noise3(p * 6, q * 6, t * 2 + i) + 0.05 * q;
        const n = Math.floor(bow / pitch); const m = (bow / pitch - n - 0.5) * pitch;
        // Кристы растут то с одной стенки, то с другой, и не доходят до края
        const sign = n % 2 ? 1 : -1; const reach = r * (0.34 + 0.26 * noise3(n * 5.1 + i, 3.3, 0.5));
        return smax(Math.abs(m) - 0.0125, sign * p - reach, 0.02);
    };
    return {
        name: `mito${i}`, kind: 'mito', h: 0.0125, error: 0.0026, relax: 2,
        shape: {
            ...shape,
            d(x, y, z) {
                const [t, p, q] = local(x, y, z); const o = hull(t, p, q);
                if (o > 0.12) return o;
                const outer = Math.abs(o + 0.013) - 0.013;
                const inner = Math.abs(o + 0.056) - 0.012;
                const core = smin(inner, smax(fold(t, p, q), o + 0.05, 0.01), 0.026);
                return smax(Math.min(outer, core), q - r * 0.12 - 0.03 * noise3(t * 4, p * 4, i), 0.012);
            },
        },
        paint(x, y, z) { const o = hull(...local(x, y, z)); return o > -0.034 ? 0 : 0.5 + 0.5 * clamp((-o - 0.034) / (r * 0.8)); },
    };
}

// ─── Аксон, миелин, синапс ──────────────────────────────────────────────────

const axis = limb(AXON.p, [AXON.r, AXON.r], [0.32, 0.58], 90);
/** Мембрана-мешок с окном спереди: пуговка и головка шипика. */
function bouton() {
    const { c, r, wall, cut } = BOUTON;
    const sac = ball(c, r);
    const outer = (x, y, z) => {
        // Сторона щели плоская: там активная зона
        const face = CLEFT.pre + 0.16 * ((y - CLEFT.y) ** 2 + (z - CLEFT.z) ** 2) - x;
        return smin(smax(sac.d(x, y, z), face, 0.16), axis.d(x, y, z), 0.34) + 0.012 * noise3(x * 3, y * 3, z * 3);
    };
    const near = ball(c, r.map((v) => v - wall));
    return {
        name: 'bouton', kind: 'membrane', h: 0.028, error: 0.003, relax: 2,
        shape: {
            lo: [0.9, -3.8, -0.6], hi: [5.8, 2.3, 1.3],
            d(x, y, z) {
                const o = outer(x, y, z);
                if (o > 0.3) return o;
                const face = CLEFT.pre + wall + 0.16 * ((y - CLEFT.y) ** 2 + (z - CLEFT.z) ** 2) - x;
                const room = smax(near.d(x, y, z), face, 0.12);
                return smax(smax(o, -room, 0.03), x < 4.35 ? z - cut - 0.05 * noise3(x * 2.4, y * 2.4, 1.1) : -1, 0.02);
            },
        },
        paint: (x, y, z) => clamp(-outer(x, y, z) / wall),
        run: (x, y, z) => (sac.d(x, y, z) < 0.12 ? 0.6 + 0.03 * clamp((BOUTON.c[0] + 0.9 - x) / 1.8) : axis.run(x, y, z)[1]),
    };
}

function neighbour() {
    const L = limb(NEIGHBOUR.p, NEIGHBOUR.r, [0, 1], 60);
    const mid = 0.52;
    const neck = { ...limb([[1.2, -3.35, 0.28], [0.72, -3.95, 0.1], [0.45, -4.4, -0.15]], [0.2, 0.17, 0.24], [0, 1], 14), k: 0.24 };
    const round = ball(SPINE.c, SPINE.r);
    // Сторона щели плоская: там рецепторы
    const head = { ...round, k: 0.24, d: (x, y, z) => smax(round.d(x, y, z), x - CLEFT.post - 0.14 * ((y - CLEFT.y) ** 2 + (z - CLEFT.z) ** 2), 0.14) };
    const body = blend([{ ...L, k: 0.24 }, neck, head], spines([L], 0.24, 23));
    const outer = (x, y, z) => body(x, y, z) + 0.016 * noise3(x * 2.4, y * 2.4, z * 2.4);
    const inHead = (x, y) => y > -3.72 && x > 0.6 && x < 2.6;
    return {
        name: 'neighbour', kind: 'neighbour', h: 0.036, error: 0.005, relax: 2,
        shape: {
            lo: [-14.6, -5.9, -8.2], hi: [14.6, -1.9, 1.2],
            d(x, y, z) { const o = outer(x, y, z); return o > 0.3 ? o : smax(o, inHead(x, y) ? z - 0.6 - 0.04 * noise3(x * 2.4, y * 2.4, 4.4) : -1, 0.02); },
        },
        paint: (x, y, z) => clamp(-outer(x, y, z) / 0.3),
        run(x, y, z) {
            if (head.d(x, y, z) < 0.1) return 0.67 + 0.03 * clamp((2.2 - x) / 1.4);
            const [dn, tn] = neck.run(x, y, z); const [dl, t] = L.run(x, y, z);
            return dn < dl ? 0.7 + 0.03 * tn : 0.73 + 0.27 * clamp(Math.abs(t - mid) / 0.5);
        },
    };
}

/** Муфта миелина: глиальная клетка, намотанная на аксон рулетом. */
function sheath([from, to], i) {
    const P = curve(AXON.p, 200); const total = 199;
    const span = P.slice(Math.floor(from * total), Math.ceil(to * total) + 1);
    const line = limb(span.filter((_, k) => k % 2 === 0 || k === span.length - 1), [0, 0], [0, 1], 34);
    const open = i === OPEN_SHEATH; const inner = AXON.r + 0.012;
    const frame = line.P.map((p, k) => { const w = norm(sub(line.P[Math.min(33, k + 1)], line.P[Math.max(0, k - 1)])); const f = norm(sub([0.1, 0.25, 1], w.map((v) => v * dot(w, [0.1, 0.25, 1])))); return { p, f, s: cross(w, f) }; });
    const at = (x, y, z) => {
        const [rho, t] = line.near(x, y, z); const i0 = Math.min(32, Math.floor(t * 33)); const f = t * 33 - i0;
        const mix = (key) => frame[i0][key].map((v, k) => v + (frame[i0 + 1][key][k] - v) * f); const o = sub([x, y, z], mix('p'));
        return [rho, t, Math.atan2(dot(o, mix('s')), dot(o, mix('f')))];
    };
    // Концы муфты сходят на нет ступеньками-петлями
    const radius = (t) => { const e = Math.min(t, 1 - t); return inner + (SHEATH_R - inner) * (0.4 + 0.6 * step(0, 0.13, e)) + 0.018 * step(0.12, 0.05, Math.abs(e - 0.09)); };
    return {
        name: `sheath${i}`, kind: 'myelin', h: open ? 0.0135 : 0.026, error: open ? 0.0016 : 0.0018, relax: open ? 1 : 3,
        shape: {
            lo: line.lo.map((v) => v - SHEATH_R - 0.05), hi: line.hi.map((v) => v + SHEATH_R + 0.05),
            d(x, y, z) {
                const [rho, t, a] = at(x, y, z);
                if (rho > SHEATH_R + 0.1) return rho - SHEATH_R;
                const R = radius(t) + 0.012 * noise3(x * 3, y * 3, z * 3);
                const e = Math.min(t, 1 - t);
                let d = smax(smax(rho - R, inner - rho, 0.012), (0.004 - e) * 1.5, 0.02);
                if (open) {
                    // Витки сняты террасами: наружные — шире, внутренние — уже
                    const n = 5; const k = clamp(Math.floor(((rho - inner) / (SHEATH_R - inner)) * n), 0, n - 1);
                    for (let j = Math.max(0, k - 1); j <= Math.min(n - 1, k + 1); j += 1) {
                        const lift = inner + ((SHEATH_R - inner) * j) / n;
                        const wide = 1.05 + j * 0.17 + 0.05 * noise3(t * 7, j * 3.1, 2.2); const long = 0.2 + j * 0.045 + 0.012 * noise3(a * 2, j * 5.1, 6.2);
                        const hole = Math.max((Math.abs(a) - wide) * rho, (Math.abs(t - 0.5) - long) * 1.5, lift - rho);
                        d = smax(d, -hole, 0.008);
                    }
                }
                return d;
            },
        },
        paint: (x, y, z) => { const [rho, t] = at(x, y, z); return clamp((rho - inner) / (radius(t) - inner)); },
        run: (x, y, z) => at(x, y, z)[1],
    };
}

// ─── Заготовки: их сцена расставит сотнями ──────────────────────────────────

/** Все заготовки — вокруг нуля, +Y наружу из мембраны. */
function tools() {
    const lump = (parts, k, wob, f) => { const all = blend(parts.map((p) => ({ k, ...p }))); return { lo: [0, 1, 2].map((i) => Math.min(...parts.map((p) => p.lo[i])) - 0.05), hi: [0, 1, 2].map((i) => Math.max(...parts.map((p) => p.hi[i])) + 0.05), d: (x, y, z) => all(x, y, z) + wob * noise3(x * f, y * f, z * f) }; };
    const ring = (n, r, y, s) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return ball([Math.cos(a) * r, y, Math.sin(a) * r], s); });
    const barrel = lump([...ring(4, 0.075, -0.1, [0.052, 0.15, 0.052]), ...ring(4, 0.082, 0.09, [0.056, 0.07, 0.056])], 0.03, 0.012, 22);
    const pore = rope([[0, -0.5, 0], [0, 0.5, 0]], 0.024);
    const receptor = lump([...ring(5, 0.07, -0.12, [0.034, 0.13, 0.034]), ...ring(5, 0.09, 0.13, [0.06, 0.13, 0.05])], 0.024, 0.012, 20);
    return [
        // Рибосома: большая и малая субчастицы, между ними щель для РНК
        { name: 'big', kind: 'tool', h: 0.03, error: 0.006, shape: lump([ball([0, 0.3, 0], [0.62, 0.5, 0.55]), ball([-0.3, 0.72, 0.05], 0.2), ball([0.34, 0.66, -0.1], 0.2), ball([0.05, 0.78, 0.12], 0.17)], 0.16, 0.11, 5.5), paint: () => 0 },
        { name: 'small', kind: 'tool', h: 0.03, error: 0.006, shape: lump([ball([0.05, -0.34, 0], [0.58, 0.24, 0.42]), ball([-0.42, -0.26, 0.1], 0.2), ball([0.5, -0.2, -0.06], 0.17)], 0.14, 0.09, 6), paint: () => 1 },
        { name: 'channel', kind: 'tool', h: 0.012, error: 0.009, shape: { ...barrel, d: (x, y, z) => smax(barrel.d(x, y, z), -pore.d(x, y, z), 0.02) } },
        { name: 'receptor', kind: 'tool', h: 0.012, error: 0.007, shape: { ...receptor, d: (x, y, z) => smax(receptor.d(x, y, z), -pore.d(x, y, z), 0.02) } },
        // Белок ремонта: скоба, обхватывающая нить (нить идёт вдоль X)
        { name: 'clamp', kind: 'tool', h: 0.022, error: 0.004, shape: lump([...Array.from({ length: 7 }, (_, i) => { const a = -0.55 + (i / 6) * 4.25; return ball([0.06 * Math.sin(i * 2), Math.cos(a) * 0.3, Math.sin(a) * 0.3], [0.2, 0.12 + 0.03 * (i % 2), 0.12]); }), ball([0.12, 0.42, 0.1], 0.17), ball([-0.16, 0.36, -0.14], 0.13)], 0.1, 0.05, 9) },
        // Моторный белок: две «ноги» на трубочке, стебель и хвост к грузу
        { name: 'motor', kind: 'tool', h: 0.011, error: 0.003, shape: lump([ball([-0.055, 0.035, 0], [0.045, 0.04, 0.035]), ball([0.055, 0.035, 0.01], [0.045, 0.04, 0.035]), rope([[-0.05, 0.06, 0], [0, 0.13, 0], [0, 0.26, 0.01]], 0.014, [0, 0, 1], 8), rope([[0.05, 0.06, 0], [0, 0.13, 0]], 0.014), ball([0, 0.27, 0], 0.03)], 0.02, 0.004, 40) },
    ];
}

// ─── Нити: сетки по линиям ──────────────────────────────────────────────────

/** Трубка по точкам: рамка переносится без перекручивания. */
export function tube(points, radius, sides) {
    const n = points.length; const position = new Float32Array(n * sides * 3); const normal = new Float32Array(n * sides * 3); const index = [];
    let u = null;
    for (let i = 0; i < n; i += 1) {
        const t = norm(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]));
        u = norm(u ? sub(u, t.map((v) => v * dot(u, t))) : cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const v = cross(t, u); const r = typeof radius === 'function' ? radius(i / (n - 1)) : radius;
        for (let s = 0; s < sides; s += 1) {
            const a = (s / sides) * Math.PI * 2; const o = u.map((c, k) => c * Math.cos(a) + v[k] * Math.sin(a)); const at = (i * sides + s) * 3;
            for (let k = 0; k < 3; k += 1) { normal[at + k] = o[k]; position[at + k] = points[i][k] + o[k] * r; }
            if (i < n - 1) { const s1 = (s + 1) % sides; const a0 = i * sides + s; const a1 = i * sides + s1; index.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides); }
        }
    }
    return { position, normal, index: Uint32Array.from(index) };
}

function merge(name, kind, list, values) {
    const n = list.reduce((s, m) => s + m.position.length, 0);
    const out = { name, kind, position: new Float32Array(n), normal: new Float32Array(n), index: [], paint: new Uint8Array(n / 3) };
    let at = 0;
    list.forEach((m, i) => { out.position.set(m.position, at); out.normal.set(m.normal, at); out.paint.fill(Math.round(values[i] * 255), at / 3, (at + m.position.length) / 3); for (const v of m.index) out.index.push(v + at / 3); at += m.position.length; });
    out.index = Uint32Array.from(out.index);
    return out;
}

/** Хроматин: каждая хромосома держит свою область ядра и не путается с чужими. */
function chromatin() {
    const rnd = dice(9); const R = NUCLEUS.r - NUCLEUS.wall - 0.1; const tangles = []; const hues = []; const seeds = [];
    let guard = 0;
    while (seeds.length < 17 && guard < 4000) {
        guard += 1;
        const p = [0, 1, 2].map(() => (rnd() * 2 - 1) * R); if (Math.hypot(...p) > R * 0.86) continue;
        const w = p.map((v, k) => v + NC[k]); if (window3.d(...w) < 0.12 || seeds.some((s) => Math.hypot(...sub(s, w)) < 0.5)) continue;
        seeds.push(w);
    }
    const allowed = (q) => Math.hypot(...sub(q, NC)) < R && window3.d(...q) > 0.02 && !(q[2] > NUCLEOLUS.c[2] && Math.hypot(q[0] - NUCLEOLUS.c[0], q[1] - NUCLEOLUS.c[1]) < NUCLEOLUS.r * 0.8) && Math.hypot(...sub(q, NUCLEOLUS.c)) > NUCLEOLUS.r + 0.09;
    seeds.forEach((home, i) => {
        let p = home.slice(); let dir = norm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]); const walk = [p];
        for (let k = 0; k < 96; k += 1) {
            for (let tries = 0; tries < 14; tries += 1) {
                const pull = sub(home, p).map((v) => v * (0.8 + tries * 0.14));
                const next = norm(dir.map((v, c) => v * 0.75 + pull[c] + (rnd() - 0.5) * 1.7)); const q = p.map((v, c) => v + next[c] * 0.15);
                if (!allowed(q) && tries < 13) continue;
                if (allowed(q)) { p = q; dir = next; walk.push(q); }
                break;
            }
        }
        if (walk.length < 6) return;
        tangles.push(tube(curve(walk, Math.round(walk.length * 1.7)), 0.027, 5)); hues.push((i % 6) / 5);
    });
    return merge('chromatin', 'chromatin', tangles, hues);
}

function rails() {
    const lines = tubules();
    return merge('tubules', 'tubule', lines.map((l) => tube(l.filter((_, i) => i % 2 === 0 || i === 39), 0.021, 5)), lines.map((_, i) => (i % 5) / 5));
}

/** Гладкая сеть и свободные пузырьки: цитоплазма не бывает пустой. */
function smooth() {
    const lumps = MITO.map((m) => ({ c: m.c, r: m.r + 0.12, a: norm(m.a), l: m.l / 2 - m.r }));
    const taken = (p) => Math.hypot(...sub(p, NC)) < NUCLEUS.r + 0.5 || Math.hypot(...sub(p, GOLGI.c)) < 0.95
        || lumps.some(({ c, r, a, l }) => { const o = sub(p, c); const t = Math.max(-l, Math.min(l, dot(o, a))); return Math.hypot(...o.map((v, k) => v - a[k] * t)) < r; });
    const lines = network((p) => -hollow(...p), taken);
    return merge('smooth', 'er', lines.map((l) => tube(curve(l, 7), 0.03, 5)), lines.map(() => 1));
}

export const cellSolids = () => [
    soma(), distant(), nucleus(), nucleolus(), reticulum(), golgi(), ...MITO.map(mitochondrion), bouton(), neighbour(), ...SHEATHS.map(sheath), ...tools(),
];
export const cellThreads = () => [chromatin(), rails(), smooth()];
