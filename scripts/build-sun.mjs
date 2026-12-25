/**
 * Карта Солнца в линии водорода: assets не нужны, рисунок считается.
 *
 * На настоящих снимках хромосфера «волосатая»: горячий газ тянется вдоль
 * магнитных силовых линий, и вокруг пятен они расходятся, как железные опилки
 * у магнита. Здесь то же самое: поле складывается из полюсов активных областей
 * (data/skyPlan.js), шум размазывается вдоль его линий, а поверх ложатся пятна
 * с полутенью, яркие поля вокруг них и тёмные волокна холодных протуберанцев.
 *
 * Запуск: node scripts/build-sun.mjs — около минуты на четырёх ядрах.
 * Выход: public/textures/planets/sun.webp и lo/sun.webp, один канал.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { PROMINENCES, SPOTS } from '../src/data/skyPlan.js';

const W = Number(process.env.SIZE ?? 4096);
const H = W / 2;
const OUT = process.env.OUT ?? 'public/textures/planets';

const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
function noise(x, y, z) {
    const i = Math.floor(x); const j = Math.floor(y); const k = Math.floor(z);
    const u = smooth(x - i); const v = smooth(y - j); const w = smooth(z - k);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
        l(l(hash(i, j, k), hash(i + 1, j, k), u), l(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
        l(l(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), l(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w,
    );
}
const fbm = (x, y, z, n = 4) => { let s = 0; let a = 0.5; let f = 1; for (let i = 0; i < n; i += 1) { s += a * noise(x * f + i * 17, y * f, z * f); a *= 0.5; f *= 2.03; } return s / (1 - 0.5 ** n); };
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return smooth(t); };

/** Магнитное поле: полюса пятен чуть под поверхностью и слабый фон супергрануляции. */
const POLES = SPOTS.flatMap((s) => [[s.plus, s.size], [s.minus, -s.size * 0.92]]).map(([p, q]) => ({ p, q, at: p.map((v) => v * 0.965) }));
function field(p) {
    const b = [0, 0, 0]; let near = 9;
    POLES.forEach(({ at, q }) => {
        const dx = p[0] - at[0]; const dy = p[1] - at[1]; const dz = p[2] - at[2];
        const r2 = dx * dx + dy * dy + dz * dz; const k = q / (r2 * Math.sqrt(r2));
        b[0] += dx * k; b[1] += dy * k; b[2] += dz * k; near = Math.min(near, r2);
    });
    // Вдали от пятен поле — сеть супергранул: направление гуляет от места к месту
    const f = 5.2; const quiet = 9;
    b[0] += (fbm(p[0] * f + 3, p[1] * f, p[2] * f, 3) - 0.5) * quiet;
    b[1] += (fbm(p[0] * f, p[1] * f + 41, p[2] * f, 3) - 0.5) * quiet;
    b[2] += (fbm(p[0] * f, p[1] * f, p[2] * f + 87, 3) - 0.5) * quiet;
    return [b, Math.sqrt(near)];
}
/** Касательная к поверхности часть поля, единичная. */
function flow(p) {
    const [b] = field(p); const n = b[0] * p[0] + b[1] * p[1] + b[2] * p[2];
    const t = [b[0] - p[0] * n, b[1] - p[1] * n, b[2] - p[2] * n]; const l = Math.hypot(...t) || 1;
    return [t[0] / l, t[1] / l, t[2] / l];
}
const gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

function pixel(p) {
    // Волокна: шум, собранный вдоль силовой линии в обе стороны
    const HAIR = 210; const REACH = 0.0042; const N = 13;
    let sum = 0; let mass = 0; let wide = 0;
    for (const dir of [1, -1]) {
        let q = p; let d = flow(p);
        for (let i = 0; i < N; i += 1) {
            const w = 1 - i / N;
            sum += w * noise(q[0] * HAIR, q[1] * HAIR, q[2] * HAIR); wide += w * noise(q[0] * 74, q[1] * 74, q[2] * 74); mass += w;
            const n = [q[0] + d[0] * dir * REACH, q[1] + d[1] * dir * REACH, q[2] + d[2] * dir * REACH]; const l = Math.hypot(...n);
            q = [n[0] / l, n[1] / l, n[2] / l];
            if (i % 3 === 2) { const e = flow(q); d = e[0] * d[0] + e[1] * d[1] + e[2] * d[2] < 0 ? [-e[0], -e[1], -e[2]] : e; }
        }
    }
    const hair = (sum / mass - 0.5) * 3.4; const lock = (wide / mass - 0.5) * 2.6;
    const cell = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4) - 0.5;
    let heat = 0.52 + hair * 0.15 + lock * 0.13 + cell * 0.32;

    // Пятна и яркие поля вокруг них
    SPOTS.forEach((s) => {
        [[s.plus, 1], [s.minus, 0.78]].forEach(([at, k]) => {
            const d = gap(p, at); const r = 0.027 * s.size * k;
            if (d > r * 9) return;
            const ragged = d * (1 + (fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3) - 0.5) * 1.1);
            const shade = 1 - step(r * 0.86, r * 1.04, ragged); const half = 1 - step(r * 1.75, r * 2.2, ragged);
            heat += Math.exp(-((d / (r * 4.2)) ** 2)) * Math.max(0, fbm(p[0] * 34, p[1] * 34, p[2] * 34, 4) - 0.3) * 0.95 * (1 - half);
            heat = heat * (1 - half * 0.42) + half * hair * 0.12; heat *= 1 - shade * 0.86;
        });
        const mid = s.plus.map((v, i) => (v + s.minus[i]) / 2); const d = gap(p, mid);
        heat += Math.exp(-((d / (0.13 * s.size)) ** 2)) * Math.max(0, fbm(p[0] * 24 + 9, p[1] * 24, p[2] * 24, 4) - 0.42) * 1.25;
    });
    // Тёмные волокна — протуберанцы, на которые смотрят сверху
    PROMINENCES.forEach(({ path }) => {
        let best = 9; let where = 0;
        path.forEach((q, i) => { const d = gap(p, q); if (d < best) { best = d; where = i / (path.length - 1); } });
        if (best > 0.09) return;
        const barb = (fbm(p[0] * 60, p[1] * 60, p[2] * 60, 3) - 0.5) * 0.026;
        const w = 0.017 * Math.sin(Math.PI * Math.min(1, 0.06 + where * 0.94)) ** 0.5;
        heat *= 1 - 0.66 * (1 - step(w * 0.4, w * 1.5, best + barb));
    });
    return Math.max(0, Math.min(1, heat));
}

if (!isMainThread) {
    const { from, to } = workerData; const out = new Uint8Array((to - from) * W);
    for (let j = from; j < to; j += 1) {
        const v = Math.PI * (0.5 - (j + 0.5) / H); const c = Math.cos(v); const y = Math.sin(v);
        for (let i = 0; i < W; i += 1) {
            // Развёртка та же, что у SphereGeometry: u = 0 — на −x, дальше к +z
            const u = ((i + 0.5) / W) * Math.PI * 2;
            out[(j - from) * W + i] = Math.round(255 * pixel([-c * Math.cos(u), y, c * Math.sin(u)]));
        }
    }
    parentPort.postMessage({ from, out }, [out.buffer]);
} else {
    const { default: sharp } = await import('sharp');
    const began = Date.now(); const cores = Math.min(4, availableParallelism()); const rows = 32;
    const map = new Uint8Array(W * H); const jobs = [];
    for (let j = 0; j < H; j += rows) jobs.push([j, Math.min(H, j + rows)]);
    await Promise.all(Array.from({ length: cores }, async () => {
        while (jobs.length) {
            const [from, to] = jobs.shift();
            await new Promise((done, fail) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to } }); w.on('message', (m) => { map.set(m.out, m.from * W); done(); }); w.on('error', fail); });
        }
    }));
    const image = () => sharp(Buffer.from(map.buffer), { raw: { width: W, height: H, channels: 1 } });
    const full = await image().webp({ quality: 58, effort: 6 }).toFile(`${OUT}/sun.webp`);
    const lo = await image().resize(W / 2, H / 2).webp({ quality: 58, effort: 6 }).toFile(`${OUT}/lo/sun.webp`);
    console.log(`Солнце ${W}×${H}: ${(full.size / 1024).toFixed(0)} КБ | lo ${(lo.size / 1024).toFixed(0)} КБ, ${((Date.now() - began) / 1000).toFixed(0)} с`);
}
