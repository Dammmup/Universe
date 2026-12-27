import * as THREE from 'three';
import { mix } from './cityForms';

/**
 * Город из «тел»: каждое здание — { x, z, rings: [{ y, pts, cut }], style, seed,
 * tone, shift, smooth, round }. По одним и тем же телам строятся стены, тени на
 * земле и контур, который отражает вода. shift — число для вершинного шейдера:
 * у каждого города свой смысл. round — нормали купола, smooth — цилиндра.
 * Сечение с пометкой lip — изнанка парапета: полка и стенка к крыше.
 */
export const PLAIN = 9;

export const circle = (n, a, b = a, turn = 0) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 + turn; return [Math.cos(t) * a, Math.sin(t) * b]; });
export const block = (a, b) => [[a, -b], [a, b], [-a, b], [-a, -b]];
/** Прямоугольник со скруглёнными углами. */
export const soft = (a, b, r) => [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].flatMap(([sx, sz, from]) => [0, 45, 90].map((d) => { const t = ((from + d) * Math.PI) / 180; return [sx * (a - r) + Math.cos(t) * r, sz * (b - r) + Math.sin(t) * r]; }));
export const spin = (pts, t, k = 1) => pts.map(([x, z]) => [(x * Math.cos(t) - z * Math.sin(t)) * k, (x * Math.sin(t) + z * Math.cos(t)) * k]);

/** Наклон нормали купола у сечения j: насколько быстро он сужается. */
function rise(b, j) {
    const wide = (r) => r.pts.reduce((s, p) => s + Math.hypot(p[0], p[1]), 0) / r.pts.length;
    const [a, c] = [b.rings[Math.max(0, j - 1)], b.rings[Math.min(b.rings.length - 1, j + 1)]];
    return Math.min(30, Math.max(-30, (wide(a) - wide(c)) / Math.max(0.01, c.y - a.y)));
}
const topAt = (b, i, [x]) => b.rings[i].y + (b.slant && i === b.rings.length - 1 ? x * b.slant : 0);

/** Стены. aWall: метры вдоль стены и вверх, ширина грани, высота дома; aStyle: вид, зерно, сдвиг. */
export function wallsGeometry(plan) {
    const data = { position: [], normal: [], color: [], aWall: [], aStyle: [] };
    const c = new THREE.Color();
    plan.forEach((b) => {
        if (!b.rings.length) return;
        c.set(b.tone);
        const n = b.rings[0].pts.length;
        const base = b.rings[0].y;
        const tall = b.rings[b.rings.length - 1].y - base;
        const vert = (p, m, wall, kind) => {
            data.position.push(p[0], p[1], p[2]);
            data.normal.push(...m);
            data.color.push(c.r, c.g, c.b);
            data.aWall.push(...wall);
            data.aStyle.push(kind, b.seed, b.shift);
        };
        const at = (j, i) => { const p = b.rings[j].pts[(i + n) % n]; return [b.x + p[0], topAt(b, j, p), b.z + p[1]]; };
        const edge = (j, i) => { const [p, q] = [at(j, i), at(j, i + 1)]; const [ex, ez] = [q[0] - p[0], q[2] - p[2]]; const l = Math.hypot(ex, ez) || 1; return [ez / l, -ex / l]; };
        const cap = (j, up) => {
            const { pts } = b.rings[j];
            const mid = [b.x + pts.reduce((s, p) => s + p[0], 0) / n, 0, b.z + pts.reduce((s, p) => s + p[1], 0) / n];
            mid[1] = b.rings[j].y + (b.slant && j === b.rings.length - 1 ? (mid[0] - b.x) * b.slant : 0);
            for (let i = 0; i < n; i += 1) (up ? [at(j, i + 1), at(j, i), mid] : [at(j, i), at(j, i + 1), mid]).forEach((p) => vert(p, [0, up ? 1 : -1, 0], [p[0], p[2], 1, 1], PLAIN));
        };
        let run = 0;
        const along = Array.from({ length: n + 1 }, (_, i) => { const v = run; const [p, q] = [at(0, i), at(0, i + 1)]; run += Math.hypot(q[0] - p[0], q[2] - p[2]); return v; });
        for (let j = 0; j < b.rings.length - 1; j += 1) {
            if (b.rings[j + 1].cut) { cap(j, true); continue; }
            const lip = b.rings[j + 1].lip;
            for (let i = 0; i < n; i += 1) {
                const [p, q, r, s] = [at(j, i + 1), at(j, i), at(j + 1, i), at(j + 1, i + 1)];
                const m = edge(j, i);
                if (lip) { const nor = b.rings[j + 1].y < b.rings[j].y ? [-m[0], 0, -m[1]] : [0, 1, 0]; [p, q, r, p, r, s].forEach((v) => vert(v, nor, [v[0], v[2], 1, 1], PLAIN)); continue; }
                const [before, after] = [edge(j, i - 1), edge(j, i + 1)];
                const [low, high] = b.round ? [rise(b, j), rise(b, j + 1)] : [0, 0];
                const blend = (a, up) => { const l = Math.hypot(m[0] + a[0], m[1] + a[1]) || 1; const k = Math.hypot(1, up); return b.smooth ? [(m[0] + a[0]) / l / k, up / k, (m[1] + a[1]) / l / k] : [m[0], 0, m[1]]; };
                const wide = along[i + 1] - along[i];
                // У гладких башен рисунок идёт по кругу, у гранёных — с каждой грани заново
                const [u0, u1, w] = b.smooth ? [along[i], along[i + 1], run] : [0, wide, wide];
                const kind = b.style;
                const list = [[p, u1, blend(after, low)], [q, u0, blend(before, low)], [r, u0, blend(before, high)], [s, u1, blend(after, high)]];
                [0, 1, 2, 0, 2, 3].forEach((k) => { const [pos, u, nor] = list[k]; vert(pos, nor, [u, pos[1] - base, w, tall], kind); });
            }
        }
        cap(b.rings.length - 1, true);
    });
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['color', 3], ['aWall', 4], ['aStyle', 3]].forEach(([name, k]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data[name], k)));
    return geo;
}

/** Контур города из точки from: rgb — тон, a — тангенс высоты. Его отражают стекло и вода. */
function outline(plan, from, n = 2048) {
    const data = new Float32Array(n * 4);
    const c = new THREE.Color();
    plan.forEach((b) => {
        if (!b.rings.length || b.hidden) return;
        c.set(b.tone);
        b.rings.forEach((r) => r.pts.forEach((p, i) => {
            const q = r.pts[(i + 1) % r.pts.length];
            for (let k = 0; k < 24; k += 1) {
                const [x, z] = [b.x + mix(p[0], q[0], k / 24) - from.x, b.z + mix(p[1], q[1], k / 24) - from.z];
                const at = Math.floor(((Math.atan2(x, -z) / (Math.PI * 2)) + 0.5) * n) % n * 4;
                const tall = (r.y - from.y) / Math.max(12, Math.hypot(x, z));
                if (tall > data[at + 3]) data.set([c.r, c.g, c.b, tall], at);
            }
        }));
    });
    return data;
}
export function skylineOf(plan, from) {
    const data = outline(plan, from);
    const half = new Uint16Array(data.length);
    data.forEach((v, i) => { half[i] = THREE.DataUtils.toHalfFloat(v); });
    const tex = new THREE.DataTexture(half, data.length / 4, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/** Тени на холсте: каждое сечение уносит от солнца тем дальше, чем оно выше. */
export function castShadows(ctx, plan, { X, Z, sun, ground, shifted = false, style }) {
    const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); ctx.fill(); };
    ctx.fillStyle = style;
    plan.forEach((b) => {
        const move = shifted ? b.shift : 0;
        const rings = b.rings.map((r) => {
            const y = Math.max(0, r.y + move - ground);
            return r.pts.map(([x, z]) => [b.x + x - (sun[0] / sun[1]) * y, b.z + z - (sun[2] / sun[1]) * y]);
        });
        rings.forEach((r, j) => {
            poly(r);
            if (j) r.forEach((p, i) => { const i2 = (i + 1) % r.length; poly([p, r[i2], rings[j - 1][i2], rings[j - 1][i]]); });
        });
    });
}

/** Карта света улицы: каждый источник [x, z, высота, цвет, сила] ложится пятном. area: cx, cz, x, z. */
export function glowMap(sources, area, w, h) {
    const data = new Float32Array(w * h * 3);
    const c = new THREE.Color();
    sources.forEach(([x, z, y, tone, power]) => {
        c.set(tone);
        const reach = 26;
        const px = (v) => ((v - area.cx) / area.x + 0.5) * w;
        const pz = (v) => ((v - area.cz) / area.z + 0.5) * h;
        for (let j = Math.max(0, Math.floor(pz(z - reach))); j < Math.min(h, pz(z + reach)); j += 1) {
            for (let i = Math.max(0, Math.floor(px(x - reach))); i < Math.min(w, px(x + reach)); i += 1) {
                const dx = ((i + 0.5) / w - 0.5) * area.x + area.cx - x;
                const dz = ((j + 0.5) / h - 0.5) * area.z + area.cz - z;
                const r2 = dx * dx + dz * dz;
                if (r2 > reach * reach) continue;
                const k = (power / (r2 + y * y * 0.8 + 5)) * (1 - r2 / (reach * reach));
                const at = (j * w + i) * 3;
                data[at] += c.r * k;
                data[at + 1] += c.g * k;
                data[at + 2] += c.b * k;
            }
        }
    });
    const out = new Uint16Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
        for (let k = 0; k < 3; k += 1) out[i * 4 + k] = THREE.DataUtils.toHalfFloat(data[i * 3 + k]);
        out[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}
