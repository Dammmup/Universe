/**
 * Запекает карту мышц на развёртку фигуры: цвет, рельеф и высоту.
 *
 *   node scripts/build-muscles.mjs [сторона карты, по умолчанию 2048]
 *
 * Мышцы описаны линиями волокон в scripts/muscles.mjs. Скрипт раскладывает
 * каждую по поверхности, для каждой точки карты находит верхнюю мышцу и её
 * волокно, а затем рисует: красное брюшко, белые сухожилия у концов, тёмную
 * щель на границе. Рельеф пишется картой нормалей в осях фигуры, крупная
 * форма — высотой вершин (public/models/muscles.bin).
 */
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import sharp from 'sharp';
import { buildHuman } from '../src/lib/humanMesh.js';
import { readHuman } from '../src/lib/humanFile.js';
import { smoothNormals, toTriangles } from '../src/lib/subdivide.js';
import { JOINTS } from '../src/data/humanJoints.js';
import { makeRaycaster } from './raycast.mjs';
import { muscleList } from './muscles.mjs';

const SIZE = workerData?.size ?? (Number(process.argv[2]) || 2048);
const file = fs.readFileSync('public/models/human.bin');
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const { body } = buildHuman(buffer, 1);
const P = body.position; const N = body.normal; const T = body.index; const UV = body.uv;

// ─── Инструменты разметки ───────────────────────────────────────────────────

const cast = makeRaycaster(P, T);
const { sub, len, norm, cross, dot } = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    len: (a) => Math.hypot(...a),
    norm: (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); },
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
};
const shoot = (o, d, name) => {
    const t = cast(o[0], o[1], o[2], d[0], d[1], d[2]);
    if (!Number.isFinite(t)) throw new Error(`Луч мимо фигуры: ${name}`);
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
};
const rad = Math.PI / 180;
/** Ближайшая вершина и точка на её касательной плоскости. */
const cell = 0.08;
const grid = new Map();
const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
for (let i = 0; i < P.length; i += 3) {
    const k = key(P[i], P[i + 1], P[i + 2]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
}
const snap = (p, like) => {
    let best = -1; let bd = Infinity;
    for (let r = 1; r < 5 && best < 0; r += 1) for (let a = -r; a <= r; a += 1) for (let b = -r; b <= r; b += 1) for (let c = -r; c <= r; c += 1) {
        (grid.get(key(p[0] + a * cell, p[1] + b * cell, p[2] + c * cell)) ?? []).forEach((i) => {
            if (like && N[i] * like[0] + N[i + 1] * like[1] + N[i + 2] * like[2] < 0.1) return;
            const d = (P[i] - p[0]) ** 2 + (P[i + 1] - p[1]) ** 2 + (P[i + 2] - p[2]) ** 2;
            if (d < bd) { bd = d; best = i; }
        });
    }
    if (best < 0) return { p, n: like ?? [0, 0, 1] };
    const n = [N[best], N[best + 1], N[best + 2]];
    const h = (p[0] - P[best]) * n[0] + (p[1] - P[best + 1]) * n[1] + (p[2] - P[best + 2]) * n[2];
    return { p: [p[0] - n[0] * h, p[1] - n[1] * h, p[2] - n[2] * h], n };
};
const bone = (from, to) => (t, deg) => {
    const axis = norm(sub(to, from));
    const ahead = norm(sub([0, 0, 1], axis.map((v) => v * axis[2])));
    let out = cross(ahead, axis);
    if (out[0] < 0) out = out.map((v) => -v);
    const d = ahead.map((v, i) => v * Math.cos(deg * rad) + out[i] * Math.sin(deg * rad));
    const o = from.map((v, i) => v + (to[i] - v) * t);
    return shoot(o, d, `кость ${t} ${deg}`);
};
const J = (n) => JOINTS[n][0];
// Ниже паха луч проходит между ног: ищем ближайшую точку сбоку
const flat = (x, y, s) => {
    for (let k = 0; k < 20; k += 1) if (Number.isFinite(cast(x + 1e-4 + k * 0.01, y, 3 * s, 0, 0, -s))) return shoot([x + 1e-4 + k * 0.01, y, 3 * s], [0, 0, -s]);
    throw new Error(`Луч мимо фигуры: ${x} ${y}`);
};
const tools = {
    front: (x, y) => flat(x, y, 1),
    rear: (x, y) => flat(x, y, -1),
    top: (x, z) => shoot([x, 5, z], [0, -1, 0], `top ${x} ${z}`),
    side: (y, z) => shoot([3, y, z], [-1, 0, 0], `side ${y} ${z}`),
    trunk: (y, deg) => shoot([1e-4, y, y > 2.5 ? 0.0 : -0.02], [Math.sin(deg * rad), 0, Math.cos(deg * rad)], `trunk ${y} ${deg}`),
    arm: bone(J('upperarm01'), J('lowerarm01')),
    fore: bone(J('lowerarm01'), J('wrist')),
    thigh: bone(J('upperleg01'), J('lowerleg01')),
    shank: bone(J('lowerleg01'), J('foot')),
    joint: (n) => {
        const at = J(n);
        // Тыл пальца: у кисти — наружу, у стопы — вверх
        const d = n.startsWith('toe') ? [0, 1, 0] : (n.startsWith('finger1') ? norm([0.55, 0.1, 0.85]) : norm([0.95, 0, 0.3]));
        return { at, dorsal: shoot(at, d, n) };
    },
};

// ─── Раскладка мышц ─────────────────────────────────────────────────────────

const spline = (pts, t) => {
    const n = pts.length - 1;
    const s = Math.min(t * n, n - 1e-6); const i = Math.floor(s); const f = s - i;
    const a = pts[Math.max(0, i - 1)]; const b = pts[i]; const c = pts[i + 1]; const d = pts[Math.min(n, i + 2)];
    return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f));
};
const NT = 48;
const muscles = muscleList(tools).map((m, id) => {
    let { guides } = m;
    if (m.width) {
        // Лента вокруг одной линии: края отходят поперёк хода по поверхности
        const path = guides[0];
        const line = Array.from({ length: NT }, (_, j) => snap(spline(path, j / (NT - 1))));
        guides = [-0.5, 0, 0.5].map((k) => line.map((q, j) => {
            const along = norm(sub(line[Math.min(NT - 1, j + 1)].p, line[Math.max(0, j - 1)].p));
            const across = cross(q.n, along);
            const w = m.width * (m.kind === 'muscle' ? 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, j / (NT - 1) + 0.12)) : 1);
            return snap(q.p.map((v, c) => v + across[c] * k * w), q.n).p;
        }));
    }
    const rows = guides.map((g) => Array.from({ length: NT }, (_, j) => spline(g, j / (NT - 1))));
    const NU = Math.max(9, (guides.length - 1) * 6 + 1);
    const pos = []; const nor = [];
    for (let j = 0; j < NT; j += 1) for (let i = 0; i < NU; i += 1) {
        const q = snap(spline(rows.map((r) => r[j]), i / (NU - 1)));
        pos.push(q.p); nor.push(q.n);
    }
    const at = (i, j) => pos[j * NU + i];
    const width = Array.from({ length: NT }, (_, j) => { let w = 0; for (let i = 1; i < NU; i += 1) w += len(sub(at(i, j), at(i - 1, j))); return w; });
    const length = Array.from({ length: NU }, (_, i) => { let w = 0; for (let j = 1; j < NT; j += 1) w += len(sub(at(i, j), at(i, j - 1))); return w; });
    const lo = [0, 1, 2].map((k) => Math.min(...pos.map((p) => p[k])) - 0.05);
    const hi = [0, 1, 2].map((k) => Math.max(...pos.map((p) => p[k])) + 0.05);
    return { ...m, id, pos, nor, NU, at, width, length, lo, hi, wide: Math.max(...width), long: Math.max(...length) };
});
if (isMainThread) console.log(`мышц: ${muscles.length}`);

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
    const i = Math.floor(x); const j = Math.floor(y); const f = x - i; const g = y - j;
    const u = f * f * (3 - 2 * f); const v = g * g * (3 - 2 * g);
    return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
const noise3 = (x, y, z) => mix(noise(x + z * 17.3, y - z * 9.1), noise(y + x * 0.7 + 40, z + x * 0.4), 0.5);

/** Место точки на мышце: поперёк (u), вдоль (t), расстояние до края. */
function locate(m, x, y, z, nx, ny, nz) {
    if (x < m.lo[0] || x > m.hi[0] || y < m.lo[1] || y > m.hi[1] || z < m.lo[2] || z > m.hi[2]) return null;
    let best = -1; let bd = 0.035;
    for (let i = 0; i < m.pos.length; i += 1) {
        const p = m.pos[i];
        const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
        if (d < bd && m.nor[i][0] * nx + m.nor[i][1] * ny + m.nor[i][2] * nz > 0.25) { bd = d; best = i; }
    }
    if (best < 0) return null;
    const j = Math.floor(best / m.NU); const i = best - j * m.NU;
    // Оценки соседних узлов сетки сливаются: иначе край мышцы идёт зубчиками
    let u = 0; let t = 0; let sum = 0;
    for (let jj = Math.max(0, j - 1); jj <= Math.min(NT - 1, j + 1); jj += 1) for (let ii = Math.max(0, i - 1); ii <= Math.min(m.NU - 1, i + 1); ii += 1) {
        const i0 = Math.max(0, ii - 1); const i1 = Math.min(m.NU - 1, ii + 1);
        const j0 = Math.max(0, jj - 1); const j1 = Math.min(NT - 1, jj + 1);
        const A = m.at(i1, jj); const B = m.at(i0, jj); const C = m.at(ii, j1); const D = m.at(ii, j0); const o = m.at(ii, jj);
        const a0 = (A[0] - B[0]) / (i1 - i0); const a1 = (A[1] - B[1]) / (i1 - i0); const a2 = (A[2] - B[2]) / (i1 - i0);
        const b0 = (C[0] - D[0]) / (j1 - j0); const b1 = (C[1] - D[1]) / (j1 - j0); const b2 = (C[2] - D[2]) / (j1 - j0);
        const q0 = x - o[0]; const q1 = y - o[1]; const q2 = z - o[2];
        const uu = a0 * a0 + a1 * a1 + a2 * a2; const tt = b0 * b0 + b1 * b1 + b2 * b2; const ut = a0 * b0 + a1 * b1 + a2 * b2;
        const qu = q0 * a0 + q1 * a1 + q2 * a2; const qt = q0 * b0 + q1 * b1 + q2 * b2;
        const det = uu * tt - ut * ut;
        if (det < 1e-14) continue;
        // Шаг ограничен: у сходящихся концов ячейки вырождаются
        const a = clamp((qu * tt - qt * ut) / det, -4, 4); const b = clamp((qt * uu - qu * ut) / det, -4, 4);
        const k = Math.exp(-(q0 * q0 + q1 * q1 + q2 * q2) / (0.55 * (uu + tt) + bd * 0.6)) + 1e-9;
        u += (ii + a) * k; t += (jj + b) * k; sum += k;
    }
    if (!sum) return null;
    u /= sum * (m.NU - 1); t /= sum * (NT - 1);
    const w = m.width[clamp(Math.round(t * (NT - 1)), 0, NT - 1)];
    const l = m.length[clamp(Math.round(u * (m.NU - 1)), 0, m.NU - 1)];
    return { u, t, w, l, side: Math.min(u, 1 - u) * w, end: Math.min(t, 1 - t) * l };
}

const lin = (hex) => [1, 3, 5].map((k) => { const c = parseInt(hex.slice(k, k + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const TONE = {
    deep: lin('#4c1613'), flesh: lin('#8b3129'), light: lin('#b7614d'),
    tendon: lin('#e4d9c6'), tendonShade: lin('#b9a78e'), bone: lin('#dccfb4'),
    fat: lin('#d8b98a'), fascia: lin('#cdb8a2'), gap: lin('#3a100f'),
};
const blend = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Что видно в точке поверхности: [цвет, высота]. */
function paint(px, y, z, nxs, ny, nz) {
    const x = Math.abs(px); const nx = px < 0 ? -nxs : nxs;
    // Подложка: фасция с прожилками жира
    const lump = noise3(x * 16, y * 16, z * 16);
    let color = blend(TONE.fascia, TONE.fat, ease(0.45, 0.75, lump) * 0.7);
    // На туловище и конечностях под фасцией просвечивают глубокие мышцы;
    // кисти, стопы, темя и колени — бледные, там одни связки
    const pale = Math.max(ease(0.25, 0.0, y) * ease(0.9, 1.0, x), ease(-3.1, -3.4, y), ease(3.45, 3.62, y), ease(0.22, 0.12, Math.abs(y + 1.5)), ease(0.6, 0.35, x) * ease(0.3, 0.15, y - 0.6) * ease(0.2, 0.35, y));
    const deep = blend(TONE.flesh, TONE.deep, 0.35 + 0.4 * noise3(x * 7, y * 3, z * 7 + 3));
    color = blend(color, deep, mix(0.72, 0.2, clamp(pale)) - lump * 0.18);
    let h = 0.004 * lump;
    for (const m of muscles) {
        const s = locate(m, x, y, z, nx, ny, nz);
        if (!s) continue;
        const { u, t, w, l } = s;
        const across = u * w; const along = t * l;
        // Край мышцы не чертёжный: чуть волнится
        const wave = (noise(along * 9 + m.id * 7, u > 0.5 ? 3 : 9) - 0.5) * 0.022;
        const end = m.open || m.head === 0 ? s.end + 0.02 : s.end + (noise(across * 26 + m.id, 4) - 0.5) * 0.05 * (m.ragged ?? 0.2) * 4;
        const inside = Math.min(s.side + wave, end);
        if (inside < -0.02) continue;
        const cover = ease(-0.004, 0.008, inside) * (m.veil ?? 1);
        if (cover <= 0) {
            // Тень под краем соседа
            const near = ease(-0.02, -0.002, inside) * (m.kind === 'muscle' ? 0.55 : 0.2);
            color = blend(color, TONE.gap, near);
            continue;
        }
        const edge = m.edge ?? Math.min(0.06, w * 0.3);
        const dome = Math.sqrt(clamp(1 - (1 - clamp(s.side / edge)) ** 2)) * mix(0.35, 1, Math.sin(Math.PI * clamp(t, 0.02, 0.98)) ** 0.6);
        let own; let tone;
        const grain = noise(across * 150 + m.id * 13, along * 5) * 0.55 + noise(across * 330 + m.id * 5, along * 9) * 0.45;
        if (m.kind === 'muscle') {
            // Пучки волокон: крупные доли и тонкие нити
            const slant = m.pennate ? Math.abs(u - 0.5) * m.pennate * w * 2.6 : 0;
            const f = m.pennate ? (along - slant) : across;
            const g = m.pennate ? across : along;
            const bundles = noise(f * 34 + m.id * 3, g * 2.2);
            const thread = noise(f * 120 + m.id * 13, g * 4) * 0.55 + noise(f * 260, g * 7) * 0.45;
            tone = blend(TONE.flesh, TONE.light, ease(0.4, 0.85, thread) * 0.62);
            tone = blend(tone, TONE.deep, ease(0.55, 0.15, bundles) * 0.6);
            const strand = m.bundles ? Math.abs(Math.sin(u * Math.PI * m.bundles + noise(along * 3, m.id) * 0.8)) : 1;
            tone = blend(tone, TONE.deep, ease(0.3, 0.0, strand) * 0.55);
            // Сухожилия входят в мышцу языками, а не ровной чертой
            const tongue = (noise(across * 42 + m.id * 2, 1.5) - 0.5) * 0.16 + (noise(across * 120, 7) - 0.5) * 0.06;
            const head = m.head ? ease(m.head * 0.5, -m.head * 0.15, t - m.head * 0.5 + tongue * m.head * 2) : 0;
            const tail = m.tail ? ease(m.tail * 0.42, -m.tail * 0.2, 1 - t - m.tail * 0.55 + tongue * m.tail * 1.6) : 0;
            let cord = Math.max(head, tail);
            let dip = 0;
            (m.bands ?? []).forEach((b) => {
                const d = Math.abs(t - b - (noise(u * 7 + b * 30, 2) - 0.5) * 0.03) * l;
                cord = Math.max(cord, ease(0.034, 0.012, d) * 0.9);
                dip = Math.max(dip, ease(0.075, 0.0, d));
            });
            tone = blend(tone, blend(TONE.tendonShade, TONE.tendon, grain), cord);
            own = m.bulge * dome * (1 - dip * 0.75) + thread * 0.0035 + bundles * 0.006 - ease(0.3, 0, strand) * 0.01;
            own *= 1 - Math.max(head, tail) * 0.35;
        } else if (m.kind === 'tendon') {
            tone = blend(TONE.tendonShade, TONE.tendon, ease(0.2, 0.7, grain));
            own = m.bulge * dome + grain * 0.0025;
        } else if (m.kind === 'bone') {
            tone = blend(TONE.bone, TONE.fascia, lump * 0.5);
            own = m.bulge * dome;
        } else {
            const web = Math.abs(noise((across + along) * 60, (across - along) * 9) - 0.5) + Math.abs(noise((across - along) * 60, (across + along) * 9 + 5) - 0.5);
            tone = blend(TONE.tendon, TONE.tendonShade, ease(0.1, 0.5, web));
            own = m.bulge * dome + 0.003 * web;
        }
        const rim = ease(0.016, 0.0, inside) * (m.kind === 'muscle' ? 0.75 : 0.35);
        tone = blend(tone, TONE.gap, rim);
        color = blend(color, tone, cover);
        h = mix(h, own, cover);
    }
    return { color, h };
}

// ─── Развёртка ──────────────────────────────────────────────────────────────

const px = SIZE * SIZE;
const pos = new Float32Array(px * 3); const nrm = new Float32Array(px * 3);
const has = new Uint8Array(px);
for (let f = 0; f < T.length; f += 3) {
    const v = [T[f], T[f + 1], T[f + 2]];
    const q = v.map((i) => [UV[i * 2] * SIZE - 0.5, (1 - UV[i * 2 + 1]) * SIZE - 0.5]);
    const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(q[0][0], q[1][0], q[2][0]))); const x1 = Math.min(SIZE - 1, Math.ceil(Math.max(q[0][0], q[1][0], q[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(q[0][1], q[1][1], q[2][1]))); const y1 = Math.min(SIZE - 1, Math.ceil(Math.max(q[0][1], q[1][1], q[2][1])));
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
        const b = ((x - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (y - q[0][1])) / area;
        const c = ((q[1][0] - q[0][0]) * (y - q[0][1]) - (x - q[0][0]) * (q[1][1] - q[0][1])) / area;
        const a = 1 - b - c;
        if (a < -0.001 || b < -0.001 || c < -0.001) continue;
        const o = y * SIZE + x;
        has[o] = 1;
        for (let k = 0; k < 3; k += 1) {
            pos[o * 3 + k] = a * P[v[0] * 3 + k] + b * P[v[1] * 3 + k] + c * P[v[2] * 3 + k];
            nrm[o * 3 + k] = a * N[v[0] * 3 + k] + b * N[v[1] * 3 + k] + c * N[v[2] * 3 + k];
        }
    }
}
// Точки раздаются потокам через одну: мышцы лежат неравномерно, а работа — поровну
const share = () => new Float32Array(new SharedArrayBuffer(px * 16));
const out = workerData?.out ?? share();
const paintShare = (from, by) => {
    let k = 0;
    for (let o = 0; o < px; o += 1) {
        if (!has[o]) continue;
        k += 1;
        if (k % by !== from) continue;
        const r = paint(pos[o * 3], pos[o * 3 + 1], pos[o * 3 + 2], nrm[o * 3], nrm[o * 3 + 1], nrm[o * 3 + 2]);
        out[o * 4] = r.color[0]; out[o * 4 + 1] = r.color[1]; out[o * 4 + 2] = r.color[2]; out[o * 4 + 3] = r.h;
    }
};
if (!isMainThread) {
    paintShare(workerData.from, workerData.by);
    parentPort.postMessage('готово');
    process.exit(0);
}
const started = Date.now();
const by = Math.max(1, os.cpus().length - 1);
await Promise.all(Array.from({ length: by - 1 }, (_, i) => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { size: SIZE, from: i + 1, by, out } });
    w.on('message', done); w.on('error', fail);
})).concat(new Promise((done) => { setTimeout(() => { paintShare(0, by); done(); }, 0); })));
const color = new Float32Array(px * 3); const height = new Float32Array(px);
for (let o = 0; o < px; o += 1) { color.set(out.subarray(o * 4, o * 4 + 3), o * 3); height[o] = out[o * 4 + 3]; }
console.log(`карта ${SIZE}: ${((Date.now() - started) / 1000).toFixed(1)} с, потоков ${by}`);

// Нормаль наклоняется по градиенту высоты вдоль поверхности
const bent = new Float32Array(px * 3);
const step = (o, d) => {
    const a = has[o + d] ? o + d : o; const b = has[o - d] ? o - d : o;
    if (a === b) return null;
    const v = [0, 1, 2].map((k) => pos[a * 3 + k] - pos[b * 3 + k]);
    // На шве соседний пиксель — уже другое место тела
    return len(v) > 0.09 ? null : { v, h: height[a] - height[b] };
};
for (let o = 0; o < px; o += 1) {
    if (!has[o]) continue;
    const n = norm([nrm[o * 3], nrm[o * 3 + 1], nrm[o * 3 + 2]]);
    const u = step(o, 1); const v = step(o, SIZE);
    let g = [0, 0, 0];
    if (u && v) {
        const uu = dot(u.v, u.v); const vv = dot(v.v, v.v); const uv = dot(u.v, v.v); const det = uu * vv - uv * uv;
        if (det > 1e-14) {
            const a = (u.h * vv - v.h * uv) / det; const b = (v.h * uu - u.h * uv) / det;
            g = u.v.map((c, k) => clamp(a * c + b * v.v[k], -1, 1));
        }
    }
    bent.set(norm(n.map((c, k) => c - g[k])), o * 3);
}

// Поля за швом: краска растекается, чтобы уменьшенные копии карты не светлели
const spread = (data, size, passes) => {
    let mask = Uint8Array.from(has);
    for (let p = 0; p < passes; p += 1) {
        const next = Uint8Array.from(mask);
        for (let y = 1; y < SIZE - 1; y += 1) for (let x = 1; x < SIZE - 1; x += 1) {
            const o = y * SIZE + x;
            if (mask[o]) continue;
            let n = 0; const s = new Array(size).fill(0);
            [o - 1, o + 1, o - SIZE, o + SIZE].forEach((q) => { if (mask[q]) { n += 1; for (let k = 0; k < size; k += 1) s[k] += data[q * size + k]; } });
            if (n) { for (let k = 0; k < size; k += 1) data[o * size + k] = s[k] / n; next[o] = 1; }
        }
        mask = next;
    }
};
spread(color, 3, 10); spread(bent, 3, 10);

const srgb = (v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const rgb = Buffer.alloc(px * 3); const nor = Buffer.alloc(px * 3);
for (let i = 0; i < px * 3; i += 1) { rgb[i] = srgb(color[i]); nor[i] = Math.round((bent[i] * 0.5 + 0.5) * 255); }
fs.mkdirSync('public/textures/body', { recursive: true });
const raw = { raw: { width: SIZE, height: SIZE, channels: 3 } };
await sharp(rgb, raw).webp({ quality: 82 }).toFile('public/textures/body/muscle.webp');
await sharp(nor, raw).webp({ quality: 88, smartSubsample: true }).toFile('public/textures/body/muscle-normal.webp');

// Крупная форма — по вершинам редкой сетки
const { parts } = readHuman(buffer);
const base = parts.body.position;
const baseN = smoothNormals(base, toTriangles(base, parts.body.faces));
const heights = new Uint8Array(base.length / 3);
for (let i = 0; i < heights.length; i += 1) {
    const r = paint(base[i * 3], base[i * 3 + 1], base[i * 3 + 2], baseN[i * 3], baseN[i * 3 + 1], baseN[i * 3 + 2]);
    heights[i] = Math.round(clamp(r.h / 0.15) * 255);
}
fs.writeFileSync('public/models/muscles.bin', heights);
console.log(['public/textures/body/muscle.webp', 'public/textures/body/muscle-normal.webp', 'public/models/muscles.bin'].map((f) => `${f} ${Math.round(fs.statSync(f).size / 1024)} КБ`).join('\n'));
