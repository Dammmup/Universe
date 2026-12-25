/**
 * План клетки: где что лежит. Один на всех — по нему скрипт лепит модель
 * (scripts/build-cell.mjs), а сцена ведёт по тем же линиям везикулы, импульс
 * и нить ДНК. Разойтись форме и движению негде.
 *
 * Это нейрон в разрезе: тело с ядром слева, аксон в миелине уходит вправо и
 * приходит к синапсу на шипике соседа. Единица — около двух микрометров;
 * мелкие детали (липиды, рибосомы, синаптическая щель) увеличены, иначе в
 * одном кадре с ядром их не увидеть.
 *
 * Время импульса (run) идёт от 0 на концах дендритов до 1 на дальнем конце
 * соседнего дендрита.
 */
export const SOMA = { c: [-1.5, 0.85, -0.3], r: [3.0, 2.55, 2.2], wall: 0.1, cut: 0.66 };
export const NUCLEUS = { c: [-2.0, 1.05, -0.1], r: 1.2, wall: 0.075, cut: { c: [-1.75, 1.2, 1.72], r: 1.4 } };
export const NUCLEOLUS = { c: [-2.36, 0.74, -0.12], r: 0.36 };
export const GOLGI = { c: [0.12, -0.36, -0.02], axis: [0.5, 0.42, 0.76] };

/** Дендриты: точки, радиусы, время импульса на каждом конце. */
export const DENDRITES = [
    { p: [[-2.5, 2.4, -0.6], [-3.2, 3.9, -1.1], [-3.7, 5.6, -1.8], [-4.8, 9.6, -3.4]], r: [0.95, 0.48, 0.36, 0.26] },
    { p: [[-3.3, 4.2, -1.2], [-2.3, 5.4, -2.0], [-1.2, 9.0, -4.0]], r: [0.34, 0.25, 0.2] },
    { p: [[-3.6, 1.5, -0.6], [-5.3, 2.4, -1.1], [-7.4, 2.9, -2.6], [-13.5, 4.6, -9.0]], r: [0.95, 0.46, 0.33, 0.24] },
    { p: [[-6.0, 2.6, -1.5], [-7.4, 1.6, -2.2], [-9.0, 1.1, -3.6], [-14.0, 0.8, -8.5]], r: [0.3, 0.24, 0.2, 0.17] },
    { p: [[-3.4, 0.0, -0.4], [-4.9, -1.0, -0.5], [-6.6, -1.5, -1.4], [-14.0, -1.8, -7.5]], r: [0.95, 0.45, 0.32, 0.23] },
    { p: [[-5.6, -1.25, -0.8], [-6.7, -2.4, -1.0], [-8.4, -3.0, -2.2], [-14.0, -3.6, -7.0]], r: [0.3, 0.23, 0.2, 0.17] },
    { p: [[-1.8, -0.9, -1.0], [-2.5, -2.4, -2.1], [-4.0, -4.0, -3.6], [-6.5, -6.6, -5.2]], r: [0.9, 0.4, 0.3, 0.22] },
    { p: [[-0.2, 2.4, -1.2], [1.0, 3.7, -2.4], [2.6, 5.2, -3.8], [6.6, 9.0, -7.0]], r: [0.9, 0.42, 0.31, 0.23] },
];

/** Аксон: холмик, четыре муфты миелина с перехватами между ними, пуговка. */
export const AXON = { p: [[0.6, 0.75, -0.1], [1.7, 1.15, 0.05], [2.7, 1.75, 0.2], [3.95, 1.95, 0.25], [5.0, 1.35, 0.15], [5.45, 0.1, 0.1], [5.3, -1.2, 0.2], [4.65, -2.2, 0.3], [3.85, -2.65, 0.35], [3.2, -2.75, 0.35]], r: 0.165 };
/** Доли пути по аксону: где начинается и кончается каждая муфта. */
export const SHEATHS = [[0.17, 0.335], [0.36, 0.53], [0.555, 0.715], [0.74, 0.885]];
/** Какая муфта вскрыта, чтобы были видны витки. */
export const OPEN_SHEATH = 1;
export const SHEATH_R = 0.4;

export const BOUTON = { c: [3.2, -2.75, 0.35], r: [0.98, 0.88, 0.82], wall: 0.075, cut: 0.62 };
/** Синаптическая щель: две стенки, смотрящие друг на друга вдоль X. */
export const CLEFT = { pre: 2.36, post: 2.12, y: -2.78, z: 0.3, r: 0.6 };
/** Куда отходит пуговка, когда связь разорвана. */
export const RIFT = [0.62, 0.16, -0.1];
export const SPINE = { c: [1.5, -2.85, 0.32], r: [0.72, 0.82, 0.74] };
export const NEIGHBOUR = { p: [[-15.0, -3.9, -8.0], [-7.4, -4.35, -2.0], [-3.0, -4.6, -0.5], [0.3, -4.62, -0.3], [3.4, -4.95, -0.6], [7.4, -4.9, -2.0], [15.0, -3.2, -8.0]], r: [0.3, 0.36, 0.42, 0.46, 0.42, 0.36, 0.3] };

/** Митохондрии: центр, направление, длина, радиус, изгиб; open — вскрыта. */
export const MITO = [
    { c: [0.4, 1.42, 0.3], a: [0.24, 1, 0.05], l: 1.35, r: 0.36, bend: 0.14, open: true },
    { c: [-1.55, 2.82, 0.2], a: [1, -0.12, 0.1], l: 1.3, r: 0.27, bend: -0.18, open: true },
    { c: [-3.55, -0.42, 0.22], a: [0.72, -0.66, 0.1], l: 1.0, r: 0.25, bend: 0.12 },
    { c: [-1.05, -1.18, 0.25], a: [1, 0.12, -0.05], l: 1.15, r: 0.25, bend: 0.14, open: true },
    { c: [-0.15, 2.35, -0.75], a: [0.75, 0.55, -0.35], l: 1.1, r: 0.25, bend: 0.1 },
    { c: [-3.05, 2.5, -0.35], a: [-0.5, 0.85, -0.2], l: 1.05, r: 0.22, bend: 0.12 },
    { c: [0.95, 0.35, -0.75], a: [0.9, 0.3, 0.1], l: 1.0, r: 0.23, bend: -0.1 },
    { c: [-0.35, -0.75, -1.05], a: [0.8, 0.5, 0.3], l: 1.1, r: 0.24, bend: 0.12 },
    { c: [-4.0, 1.35, -0.2], a: [-0.95, 0.4, -0.1], l: 0.95, r: 0.21, bend: 0.08 },
    { c: [3.62, -2.95, 0.3], a: [0.55, 0.8, 0.1], l: 0.66, r: 0.19, bend: 0.06, open: true },
];

/** Нить ДНК: выходит из разреза ядра, расплетается к зрителю и уходит обратно. */
export const DNA = { p: [[-2.75, 1.75, 0.25], [-2.95, 1.45, 0.95], [-2.65, 0.95, 1.45], [-2.0, 0.85, 1.62], [-1.35, 1.15, 1.45], [-1.15, 1.6, 0.9], [-1.4, 1.85, 0.2]], pairs: 74 };

/** Полисома: матричная РНК у края сети, по ней идут рибосомы. */
export const MESSAGE = { p: [[-3.75, 0.55, 0.85], [-3.35, -0.05, 1.05], [-2.7, -0.5, 1.15], [-1.95, -0.72, 1.15], [-1.2, -0.62, 1.05], [-0.6, -0.4, 0.9]], ribosomes: 5 };

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Гладкая кривая через точки (Катмулл — Ром), n отсчётов поровну по длине. */
export function curve(points, n) {
    const m = points.length - 1;
    const at = (t) => {
        const s = Math.min(t * m, m - 1e-6); const i = Math.floor(s); const f = s - i;
        const a = points[Math.max(0, i - 1)]; const b = points[i]; const c = points[i + 1]; const d = points[Math.min(m, i + 2)];
        return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
    };
    const fine = Array.from({ length: m * 40 + 1 }, (_, i) => at(i / (m * 40)));
    const run = [0];
    for (let i = 1; i < fine.length; i += 1) run.push(run[i - 1] + dist(fine[i], fine[i - 1]));
    const all = run[run.length - 1]; let j = 0;
    return Array.from({ length: n }, (_, i) => {
        const goal = (i / (n - 1)) * all;
        while (j < run.length - 2 && run[j + 1] < goal) j += 1;
        const f = Math.min(1, (goal - run[j]) / (run[j + 1] - run[j] || 1));
        return fine[j].map((v, k) => v + (fine[j + 1][k] - v) * f);
    });
}

/** Повторяемый случай: модель и сцена получают одни и те же числа. */
export function dice(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Отодвигает точку от митохондрий и аппарата Гольджи: сквозь них не ездят. */
function clear(p) {
    let q = p;
    MITO.forEach(({ c, a, l, r, bend }) => {
        const n = Math.hypot(...a); const o = q.map((v, k) => v - c[k]);
        const t = Math.max(r - l / 2, Math.min(l / 2 - r, (o[0] * a[0] + o[1] * a[1] + o[2] * a[2]) / n));
        const side = o.map((v, k) => v - (a[k] / n) * t); const d = Math.hypot(...side); const need = r + Math.abs(bend) * 0.5 + 0.06;
        if (d < need) q = q.map((v, k) => v + (side[k] / (d || 1)) * (need - d));
    });
    const d = dist(q, GOLGI.c);
    return d < 0.8 ? q.map((v, k) => v + ((v - GOLGI.c[k]) / (d || 1)) * (0.8 - d)) : q;
}

/**
 * Микротрубочки: рельсы от ядра к отросткам, по 40 точек. По первым LINES из
 * них ходят моторные белки с грузом.
 */
export const LINES = 9;
export function tubules() {
    const rnd = dice(41);
    const ends = [...DENDRITES.filter((d) => d.r[0] > 0.5).map((d) => [d.p[0], d.p[1]]), [AXON.p[1], AXON.p[2]], [AXON.p[1], AXON.p[2]]];
    const lines = [];
    for (let i = 0; i < 40; i += 1) {
        const [root, out] = ends[i % ends.length];
        const [dx, dy, dz] = [root[0] - NUCLEUS.c[0], root[1] - NUCLEUS.c[1], root[2] - NUCLEUS.c[2]];
        const l = Math.hypot(dx, dy, dz) || 1;
        // Первые линии проходят ближе к разрезу: их груз должен быть виден
        const front = i < LINES ? 0.45 + rnd() * 0.3 : -0.9 + rnd() * 1.1;
        const side = (rnd() - 0.5) * 1.6;
        const start = [NUCLEUS.c[0] + (dx / l) * 1.45 - (dy / l) * side, NUCLEUS.c[1] + (dy / l) * 1.45 + (dx / l) * side, front];
        const jitter = () => (rnd() - 0.5) * 0.36;
        const mid = [(start[0] + root[0]) / 2 + jitter(), (start[1] + root[1]) / 2 + jitter(), (front + root[2]) / 2 + 0.12];
        let line = curve([start, mid, [root[0] + jitter(), root[1] + jitter(), root[2] + jitter() * 0.6], [out[0] + jitter() * 0.4, out[1] + jitter() * 0.4, out[2] + jitter() * 0.4]], 40);
        // Обход и сглаживание по очереди: рельс огибает помеху дугой, а не углом
        for (let pass = 0; pass < 12; pass += 1) {
            line = line.map(clear);
            line = line.map((p, k) => (k === 0 || k === 39 ? p : p.map((v, c) => v * 0.4 + (line[k - 1][c] + line[k + 1][c]) * 0.3)));
        }
        lines.push(line);
    }
    return lines;
}

/**
 * Гладкая сеть: тонкие трубочки с тройными развилками у самой мембраны.
 * inside(p) — глубина точки в цитоплазме (скрипт знает её точно).
 */
export function network(inside, taken) {
    const rnd = dice(77); const knots = [];
    for (let i = 0; i < 9000 && knots.length < 150; i += 1) {
        const p = [0, 1, 2].map((k) => SOMA.c[k] + (rnd() * 2 - 1) * SOMA.r[k]); const deep = inside(p);
        if (deep < 0.1 || deep > 0.42 || p[2] > SOMA.cut - 0.08 || taken(p) || knots.some((q) => dist(p, q) < 0.3)) continue;
        knots.push(p);
    }
    const links = new Map();
    knots.forEach((p, i) => knots.map((q, j) => [dist(p, q), j]).filter(([d, j]) => j !== i && d < 0.85).sort((a, b) => a[0] - b[0]).slice(0, 3).forEach(([, j]) => links.set(`${Math.min(i, j)}-${Math.max(i, j)}`, [p, knots[j]])));
    return [...links.values()].map(([a, b]) => [a, a.map((v, k) => (v + b[k]) / 2 + (rnd() - 0.5) * 0.14), b]);
}

/** Пузырьки пуговки: причаленные к щели и запас позади них. */
export function vesicles() {
    const rnd = dice(19); const docked = []; const pool = [];
    for (let i = 0; i < 2000 && docked.length < 13; i += 1) {
        const a = rnd() * Math.PI * 2; const r = 0.56 * Math.sqrt(rnd()); const y = Math.cos(a) * r; const z = Math.sin(a) * r;
        if (CLEFT.z + z > 0.58 || docked.some((d) => Math.hypot(d[1] - CLEFT.y - y, d[2] - CLEFT.z - z) < 0.19)) continue;
        docked.push([CLEFT.pre + BOUTON.wall + 0.085 + 0.16 * (y * y + z * z), CLEFT.y + y, CLEFT.z + z]);
    }
    for (let i = 0; i < 9000 && pool.length < 74; i += 1) {
        const q = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; if (Math.hypot(...q) > 1) continue;
        const p = q.map((v, k) => BOUTON.c[k] + v * (BOUTON.r[k] - BOUTON.wall - 0.1));
        // Ближе к щели их больше: там пузырьки ждут своей очереди
        if (p[0] < CLEFT.pre + 0.34 || p[2] > BOUTON.cut + 0.02 || rnd() > 1.25 - 0.55 * (p[0] - CLEFT.pre)) continue;
        if (Math.hypot(...p.map((v, k) => v - MITO[MITO.length - 1].c[k])) < 0.42 || [...pool, ...docked].some((o) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < 0.158)) continue;
        pool.push(p);
    }
    return { docked, pool };
}

/**
 * Факторы клетки: метка стоит рядом со своим звеном, подпись — наружу. tall —
 * место на вертикальном экране: по бокам пусто, и подпись встаёт под метку.
 */
export const CELL_FACTORS = [
    { id: 'cellMembrane', label: 'МЕМБРАНА', reverse: 'ПРОТЕЧКА', color: '#8fe6ff', reverseColor: '#ff8f7a', pos: [-4.55, -1.0, 1.2], side: -1, tall: [-4.15, -1.2, 1.2] },
    { id: 'dnaRepair', label: 'РЕМОНТ ДНК', reverse: 'ОШИБКИ', color: '#9dffb0', reverseColor: '#ff7d8c', pos: [-4.1, 2.75, 1.3], side: -1, tall: [-3.95, 3.6, 1.0] },
    { id: 'mutation', label: 'МУТАЦИЯ', reverse: 'СТАГНАЦИЯ', color: '#ffb36b', reverseColor: '#b9c4d6', pos: [-1.1, 3.95, 0.9], side: 1 },
    { id: 'proteinSynthesis', label: 'БЕЛОК', reverse: 'ДЕФЕКТ', color: '#ffb0ea', reverseColor: '#c79a6a', pos: [-2.4, -2.3, 1.2], side: -1, tall: [-1.7, -2.2, 1.2] },
    { id: 'mitochondria', label: 'АТФ', reverse: 'ПРОВАЛ', color: '#ffcf6b', reverseColor: '#9c9488', pos: [1.85, 2.75, 1.0], side: 1 },
    { id: 'myelin', label: 'МИЕЛИН', reverse: 'РАЗОБЩЕНИЕ', color: '#f2fbff', reverseColor: '#b3a58c', pos: [5.35, 2.35, 0.6], side: 1, tall: [4.75, 3.45, 0.6] },
    { id: 'neurotransmitter', label: 'МЕДИАТОР', reverse: 'ШУМ', color: '#fff2a0', reverseColor: '#c9ff6b', pos: [4.75, -3.35, 1.0], side: 1, tall: [4.95, -2.45, 1.0] },
    { id: 'synapse', label: 'СИНАПС', reverse: 'РАЗРЫВ', color: '#a9c4ff', reverseColor: '#ff9a6b', pos: [2.25, -1.45, 1.1], side: -1 },
];
