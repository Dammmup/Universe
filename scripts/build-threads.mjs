/**
 * Нервы, артерии и вены как деревья: пути с толщиной, без сетки — трубки из
 * них собирает браузер (src/lib/threads.js).
 *
 *   node scripts/build-threads.mjs
 *
 * Стволы идут там, где они идут у человека: плечевое сплетение, лучевой,
 * срединный и локтевой нервы, седалищный, бедренный; сонная, подключичная,
 * плечевая, бедренная артерии. Мелкие ветви отрастают от стволов сами: шаг за
 * шагом, не выходя из-под кожи, — как и настоящие, у каждого человека свои.
 */
import fs from 'node:fs';
import { loadSkin } from './surface.mjs';
import { boneList } from './bones.mjs';

const S = loadSkin();
const { spine, marks } = boneList(S);
const { front, rear, side, trunk, arm, fore, thigh, shank, J, inside } = S;
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const spineAt = (y) => { const i = Math.max(1, spine.findIndex((v) => v.y >= y)); const a = spine[i - 1]; const b = spine[i]; return a.z + ((b.z - a.z) * (y - a.y)) / (b.y - a.y); };
const cordZ = (y) => spineAt(y) - (y > 2.6 ? 0.075 : 0.105);

function curve(pts, n) {
    const m = pts.length - 1;
    return Array.from({ length: n }, (_, k) => {
        const s = Math.min((k / (n - 1)) * m, m - 1e-6); const i = Math.floor(s); const f = s - i;
        const a = pts[Math.max(0, i - 1)]; const b = pts[i]; const c = pts[i + 1]; const d = pts[Math.min(m, i + 2)];
        return b.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f ** 3));
    });
}
const lengthOf = (p) => { let s = 0; for (let i = 1; i < p.length; i += 1) s += Math.hypot(...sub(p[i], p[i - 1])); return s; };

const trees = { nerve: [], artery: [], vein: [] };
/** Ствол: точки сплайна, толщина от и до, начальное расстояние от корня. */
function trunkOf(kind, pts, r0, r1, o = {}) {
    const L = lengthOf(pts); const n = Math.max(4, Math.round(L / 0.055) + 2);
    const path = { pts: curve(pts, n), r0, r1, run: o.run ?? 0, tag: o.tag, solo: !!o.solo };
    trees[kind].push(path);
    path.length = lengthOf(path.pts);
    return path;
}
/** Веточки: отрастают от ствола под острым углом, блуждают и делятся. */
function sprout(kind, path, { every = 0.22, size = 0.4, depth = 2, r = 0.5, from = 0.08, to = 1, bias }) {
    const count = Math.max(1, Math.round((path.length * (to - from)) / every));
    for (let i = 0; i < count; i += 1) {
        const t = from + (to - from) * ((i + 0.3 + rnd() * 0.5) / count);
        const s = t * (path.pts.length - 1); const k = Math.min(path.pts.length - 2, Math.floor(s));
        const p = mix(path.pts[k], path.pts[k + 1], s - k);
        const d = norm(sub(path.pts[k + 1], path.pts[k]));
        let out = norm([rnd() - 0.5, (rnd() - 0.5) * 0.4, rnd() - 0.5]); const along = out.reduce((a, v, c) => a + v * d[c], 0); out = norm(add(out, d, -along));
        if (bias) out = norm(add(out, bias, 1.1));
        const len = size * (0.6 + rnd() * 0.8);
        const steps = Math.max(3, Math.round(len / 0.055));
        let dir = norm(add(d.map((v) => v * 1.15), out)); const pts = [p]; let q = p; let bent = 0;
        for (let j = 0; j < steps; j += 1) {
            let next = null;
            for (let a = 0; a < 7; a += 1) {
                const w = norm(add(add(dir, [(rnd() - 0.5) * 0.55, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.55]), d, 0.12));
                // Под кожей должно оставаться место: пробуем шаг с запасом
                if (inside(add(q, w, 0.055 + 0.035)) && inside(add(add(q, w, 0.055), out, 0.03))) { next = w; break; }
                dir = norm(add(dir, d, 0.7)); bent += 1;
            }
            if (!next || bent > 14) break;
            dir = next; q = add(q, dir, 0.055); pts.push(q);
        }
        if (pts.length < 4) continue;
        const thick = (path.r0 + (path.r1 - path.r0) * t) * r;
        const twig = { pts, r0: thick, r1: Math.max(0.0016, thick * 0.3), run: path.run + path.length * t, tag: path.tag, length: lengthOf(pts) };
        trees[kind].push(twig);
        if (depth > 1) sprout(kind, twig, { every: every * 0.75, size: size * 0.55, depth: depth - 1, r: 0.6, from: 0.25, to: 0.9, bias });
    }
}

// ─── Нервы (левая сторона; правую отражает браузер) ─────────────────────────
const { shoulder, elb, wrist, hip, knee, ankle } = marks;
const tipOf = (n) => { const a = J(`finger${n}-3`); return mix(a, S.tail(`finger${n}-3`), 0.7); };
const cord = [3.2, 3.05, 2.85, 2.6, 2.3, 2.0, 1.7, 1.4, 1.2].map((y) => [0, y, y > 3.12 ? 0.0 : cordZ(y)]);
trunkOf('nerve', cord, 0.03, 0.022, { tag: 'cord', solo: true });
// Конский хвост
for (let i = 0; i < 4; i += 1) trunkOf('nerve', [[0.004, 1.22, cordZ(1.2)], [0.008 + i * 0.004, 0.95, cordZ(0.95) + i * 0.004], [0.012 + i * 0.012, 0.6, cordZ(0.74) - 0.02 - i * 0.008]], 0.005, 0.004, { tag: 'root', run: 0.0 });
const plexus = [0.33, 2.44, -0.09]; const armpit = [0.68, 2.2, -0.13];
spine.filter((v) => v.y > 2.35 && v.y < 2.95).forEach((v) => trunkOf('nerve', [[0.01, v.y, cordZ(v.y)], [0.09, v.y - 0.02, cordZ(v.y) + 0.03], mix([0.2, v.y - 0.08, -0.03], plexus, 0.5), plexus], 0.0085, 0.0095, { tag: 'arm' }));
[-0.02, 0.012, 0.035].forEach((k) => trunkOf('nerve', [plexus, [0.5, 2.38 + k, -0.1 + k], armpit.map((v, i) => v + [0, k, k][i])], 0.012, 0.011, { tag: 'arm', run: 0.35 }));
const run = 0.8;
/**
 * Начало ветви у развилки: она идёт внутри ствола его последние сантиметры.
 * Начатая ровно в его конце ветвь торчала бы обрезком трубки.
 */
const fork = (p) => {
    const end = p.pts[p.pts.length - 1]; let i = p.pts.length - 1;
    while (i > 0 && Math.hypot(...p.pts[i].map((c, k) => c - end[k])) < 0.09) i -= 1;
    return [p.pts[i], end];
};
const inElbow = elb.map((v, i) => v + [-0.02, 0.01, 0.1][i]);
const median = trunkOf('nerve', [armpit, arm(0.3, -80, 0.15), arm(0.65, -70, 0.12), inElbow, fore(0.35, -15, 0.12), fore(0.75, -20, 0.07), wrist.map((v, i) => v + [-0.02, 0, 0.035][i]), mix(J('metacarpal3'), J('finger3-1'), 0.35)], 0.014, 0.009, { tag: 'arm', run });
const ulnar = trunkOf('nerve', [armpit, arm(0.35, -110, 0.12), arm(0.8, -150, 0.07), elb.map((v, i) => v + [-0.1, 0.03, -0.05][i]), fore(0.3, -120, 0.1), fore(0.8, -140, 0.06), mix(J('metacarpal4'), J('finger5-1'), 0.3)], 0.012, 0.008, { tag: 'arm', run });
const radial = trunkOf('nerve', [armpit, arm(0.25, -170, 0.13), arm(0.5, 150, 0.1), arm(0.78, 80, 0.08), elb.map((v, i) => v + [0.07, 0, 0.05][i]), fore(0.4, 30, 0.09), fore(0.85, 40, 0.045), mix(J('metacarpal2'), J('finger1-1'), 0.4)], 0.013, 0.007, { tag: 'arm', run });
[median, ulnar, radial].forEach((p) => sprout('nerve', p, { every: 0.15, size: 0.36, depth: 2, from: 0.1, to: 0.9 }));
[[1, radial], [2, median], [3, median], [4, ulnar], [5, ulnar]].forEach(([n, from]) => {
    const end = from.pts[from.pts.length - 1];
    [-0.012, 0.012].forEach((k) => { const o = (p) => add(p, [k * 0.4, 0, k * 1.0]); trunkOf('nerve', [end, o(J(`finger${n}-1`)), o(J(`finger${n}-2`)), n === 1 ? o(mix(J('finger1-2'), S.tail('finger1-3'), 0.8)) : o(J(`finger${n}-3`)), ...(n === 1 ? [] : [o(tipOf(n))])], 0.006, 0.0028, { tag: 'arm', run: from.run + from.length }); });
});
// Межрёберные
spine.filter((v) => v.y > 1.1 && v.y < 2.3).forEach((v) => {
    const pts = [[0.01, v.y, cordZ(v.y)], [0.12, v.y + 0.01, cordZ(v.y) - 0.03]];
    [150, 125, 100, 75, 52, 30].forEach((deg, i) => pts.push(trunk(Math.min(v.y, 1.74) , deg, 0.1).map((c, k) => (k === 1 ? v.y - 0.05 - i * 0.045 : c * (v.y > 1.74 ? 1 - (v.y - 1.74) * 0.55 : 1)))));
    const p = trunkOf('nerve', pts, 0.0065, 0.003, { tag: 'trunk' });
    sprout('nerve', p, { every: 0.2, size: 0.2, depth: 1, from: 0.3 });
});
// Пояснично-крестцовое сплетение, бедренный и седалищный
const lumbar = [0.24, 0.62, -0.03]; const sacral = [0.17, 0.36, -0.24];
spine.filter((v) => v.y < 1.25).forEach((v) => { trunkOf('nerve', [[0.01, v.y, cordZ(v.y)], [0.12, v.y - 0.06, cordZ(v.y) + 0.05], v.y > 0.95 ? lumbar : sacral], 0.0085, 0.01, { tag: 'leg' }); });
const femoral = trunkOf('nerve', [lumbar, [0.36, 0.42, 0.1], thigh(0.08, -5, 0.09), thigh(0.35, -25, 0.12), thigh(0.65, -50, 0.12), knee.map((v, i) => v + [-0.11, 0.05, 0.0][i]), shank(0.25, -50, 0.045), shank(0.6, -60, 0.04), ankle.map((v, i) => v + [-0.07, 0, 0.06][i])], 0.015, 0.006, { tag: 'leg', run: 0.6 });
const sciatic = trunkOf('nerve', [sacral, [0.33, 0.2, -0.27], thigh(0.12, 175, 0.2), thigh(0.4, 178, 0.17), thigh(0.72, 180, 0.13), knee.map((v, i) => v + [0.01, 0.12, -0.15][i])], 0.024, 0.017, { tag: 'leg', run: 0.6 });
const end = fork(sciatic); const far = sciatic.run + sciatic.length;
const tibial = trunkOf('nerve', [...end, shank(0.12, 180, 0.13), shank(0.45, 175, 0.15), shank(0.8, -165, 0.08), ankle.map((v, i) => v + [-0.06, -0.06, -0.06][i]), [ankle[0] - 0.02, -3.63, ankle[2] + 0.1], mix(J('toe3-1'), [ankle[0], -3.63, ankle[2]], 0.35)], 0.013, 0.007, { tag: 'leg', run: far });
const fibular = trunkOf('nerve', [...end, shank(0.05, 130, 0.05), shank(0.18, 80, 0.06), shank(0.5, 30, 0.09), shank(0.85, 5, 0.05), [ankle[0] + 0.02, -3.47, ankle[2] + 0.17], mix(J('toe2-1'), J('toe3-1'), 0.5).map((v, i) => v + [0, 0.02, -0.12][i])], 0.011, 0.006, { tag: 'leg', run: far });
[femoral, sciatic, tibial, fibular].forEach((p, i) => sprout('nerve', p, { every: i === 1 ? 0.2 : 0.17, size: 0.44, depth: 2, from: 0.08, to: 0.9 }));
[1, 2, 3, 4, 5].forEach((n) => { const from = n < 4 ? fibular : tibial; const e = from.pts[from.pts.length - 1]; trunkOf('nerve', [e, add(J(`toe${n}-1`), [0, 0.012, 0]), mix(J(`toe${n}-2`), S.tail(`toe${n}-${n === 1 ? 2 : 3}`), 0.6)], 0.0045, 0.0025, { tag: 'leg', run: from.run + from.length }); });
// Голова: лицевой и тройничный нервы веером от уха, зрительный, слуховой, блуждающий
const ear = [0.215, 3.24, 0.05];
const face = (x, y, deep = 0.028) => front(x, y, deep);
[[[0.24, 3.42, 0.12], face(0.2, 3.52), face(0.13, 3.62)], [[0.23, 3.34, 0.18], face(0.215, 3.4), face(0.2, 3.47)], [[0.225, 3.27, 0.2], face(0.16, 3.25), face(0.085, 3.27)], [[0.215, 3.18, 0.2], face(0.14, 3.13), face(0.07, 3.15)], [[0.2, 3.08, 0.18], face(0.13, 3.0), face(0.06, 3.0)], [[0.17, 2.96, 0.12], [0.15, 2.85, 0.13], [0.12, 2.72, 0.14]]].forEach((pts) => { const p = trunkOf('nerve', [[0.05, 3.3, 0.0], ear, ...pts], 0.0075, 0.003, { tag: 'face' }); sprout('nerve', p, { every: 0.09, size: 0.15, depth: 2, from: 0.4, to: 0.98, r: 0.6 }); });
[[0.2, 3.6, -0.14], [0.22, 3.55, 0.02], [0.13, 3.68, -0.12]].forEach((q) => { const p = trunkOf('nerve', [[0.03, 3.12, -0.05], [0.12, 3.18, -0.17], mix([0.16, 3.3, -0.2], q, 0.4).map((v, i) => (i === 2 ? v - 0.03 : v)), q].map((v) => v), 0.0065, 0.0028, { tag: 'face' }); sprout('nerve', p, { every: 0.1, size: 0.16, depth: 1, from: 0.45 }); });
const eye = J('eye');
trunkOf('nerve', [add(eye, [0, 0, -0.07]), [0.075, 3.37, 0.24], [0.01, 3.385, 0.15]], 0.013, 0.013, { tag: 'eye' });
trunkOf('nerve', [[0.23, 3.285, 0.045], [0.14, 3.3, 0.03], [0.05, 3.31, 0.02]], 0.0085, 0.0085, { tag: 'ear' });
const vagus = trunkOf('nerve', [[0.035, 3.24, 0.0], [0.13, 3.05, 0.09], [0.135, 2.75, 0.09], [0.1, 2.45, 0.03], [0.075, 2.15, 0.03], [0.07, 1.85, 0.0], [0.06, 1.6, 0.1], [0.1, 1.3, 0.16]], 0.0085, 0.005, { tag: 'trunk' });
sprout('nerve', vagus, { every: 0.13, size: 0.34, depth: 2, from: 0.45, to: 1, r: 0.6 });

// ─── Сосуды рук и ног: начала — у концов больших сосудов из organs.mjs ──────
const limb = (kind, shift, r) => {
    const o = (p) => p.map((v, i) => v + shift[i]);
    const a = trunkOf(kind, [kind === 'artery' ? [0.42, 2.44, -0.04] : [0.42, 2.41, -0.01], o([0.6, 2.3, -0.08]), o([0.72, 2.12, -0.1]), o(arm(0.35, -75, 0.13)), o(arm(0.7, -65, 0.11)), o(inElbow)], r, r * 0.75, { tag: 'arm' });
    const e = fork(a);
    const rad = trunkOf(kind, [...e, o(fore(0.35, 25, 0.1)), o(fore(0.75, 15, 0.055)), o(fore(0.97, 10, 0.045)), mix(J('metacarpal2'), J('finger2-1'), 0.5)], r * 0.55, r * 0.32, { tag: 'arm', run: a.length });
    const uln = trunkOf(kind, [...e, o(fore(0.35, -60, 0.11)), o(fore(0.75, -80, 0.06)), o(fore(0.97, -90, 0.05)), mix(J('metacarpal4'), J('finger4-1'), 0.5)], r * 0.55, r * 0.32, { tag: 'arm', run: a.length });
    [a, rad, uln].forEach((p) => sprout(kind, p, { every: 0.17, size: 0.34, depth: 2, r: 0.45, from: 0.12, to: 0.92 }));
    [2, 3, 4, 5].forEach((n) => { const from = n < 4 ? rad : uln; trunkOf(kind, [from.pts[from.pts.length - 1], o(J(`finger${n}-1`)), o(J(`finger${n}-2`)), tipOf(n)], r * 0.22, r * 0.1, { tag: 'arm', run: a.length + from.length }); });
    const g = trunkOf(kind, [kind === 'artery' ? [0.385, 0.14, 0.16] : [0.345, 0.14, 0.14], o(thigh(0.25, -20, 0.13)), o(thigh(0.55, -60, 0.15)), o(thigh(0.8, -120, 0.14)), o(knee.map((v, i) => v + [-0.01, 0.05, -0.12][i])), o(shank(0.14, 180, 0.15))], r * 1.1, r * 0.8, { tag: 'leg' });
    const h = fork(g);
    const fr = trunkOf(kind, [...h, o(shank(0.25, 60, 0.11)), o(shank(0.6, 20, 0.09)), o(shank(0.92, 0, 0.045)), [ankle[0] + 0.01, -3.5, ankle[2] + 0.2], mix(J('toe1-1'), J('toe2-1'), 0.5).map((v, i) => v + [0, 0.02, -0.05][i])], r * 0.55, r * 0.25, { tag: 'leg', run: g.length });
    const bk = trunkOf(kind, [...h, o(shank(0.45, -170, 0.15)), o(shank(0.8, -150, 0.08)), ankle.map((v, i) => v + [-0.055, -0.05, -0.05][i]), [ankle[0] - 0.01, -3.63, ankle[2] + 0.12], mix(J('toe3-1'), J('toe4-1'), 0.5).map((v, i) => v + [0, -0.02, -0.06][i])], r * 0.6, r * 0.25, { tag: 'leg', run: g.length });
    [g, fr, bk].forEach((p) => sprout(kind, p, { every: 0.2, size: 0.42, depth: 2, r: 0.42, from: 0.1, to: 0.92 }));
    // Голова: наружная сонная с височной и лицевой ветвями
    const top = kind === 'artery' ? [0.12, 3.02, 0.13] : [0.165, 3.05, 0.09];
    [[[0.21, 3.15, 0.08], [0.262, 3.35, 0.1], [0.24, 3.55, 0.12]], [[0.17, 3.08, 0.25], face(0.12, 3.12, 0.02), face(0.07, 3.28, 0.02)], [[0.19, 3.18, -0.05], [0.21, 3.35, -0.16], [0.16, 3.55, -0.2]]].forEach((pts) => { const p = trunkOf(kind, [top, ...pts.map(o)], r * 0.5, r * 0.2, { tag: 'head' }); sprout(kind, p, { every: 0.09, size: 0.17, depth: 2, r: 0.55, from: 0.35, to: 1 }); });
};
limb('artery', [0, 0, 0], 0.02);
limb('vein', [-0.028, 0, -0.012], 0.0225);
void rear; void side; void shoulder; void hip;

// Точки пишем в тысячных, цепочкой разностей — так файл вдвое меньше
const pack = (list) => list.map((p) => { let last = [0, 0, 0]; const q = []; p.pts.forEach((v) => { const n = v.map((c) => Math.round(c * 1000)); q.push(n[0] - last[0], n[1] - last[1], n[2] - last[2]); last = n; }); return [p.tag, +p.r0.toFixed(4), +p.r1.toFixed(4), +p.run.toFixed(2), p.solo ? 1 : 0, q]; });
fs.writeFileSync('public/models/threads.json', JSON.stringify(Object.fromEntries(Object.entries(trees).map(([k, v]) => [k, pack(v)]))));
Object.entries(trees).forEach(([k, v]) => console.log(k, 'путей', v.length, 'точек', v.reduce((s, p) => s + p.pts.length, 0)));
console.log(`${Math.round(fs.statSync('public/models/threads.json').size / 1024)} КБ`);
