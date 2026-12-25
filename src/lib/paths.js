/** Кривые и повторяемый случай: общие для планов сцен и скриптов лепки. */
const dist = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));

/** Повторяемый случай: модель и сцена получают одни и те же числа. */
export function dice(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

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
