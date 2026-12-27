/**
 * Общая кухня для вылепленных тел (скелет, органы): сетка → сглаживание →
 * прореживание → затенение впадин → упаковка в один двоичный файл.
 * Читает его src/lib/solids.js.
 */
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { MeshoptSimplifier } from 'meshoptimizer';
import { meshOf } from './sdf.mjs';
import { makeRaycaster } from './raycast.mjs';
import { smoothNormals, toTriangles } from '../src/lib/subdivide.js';

/** Оставляет от массива только уцелевшие вершины. size — чисел на вершину. */
export function pick(list, size, remap, count) {
    const out = new list.constructor(count * size);
    remap.forEach((to, from) => { if (to < count) for (let c = 0; c < size; c += 1) out[to * size + c] = list[from * size + c]; });
    return out;
}

/** Сглаживание Таубина: мелкая рябь сетки уходит, а объём не усыхает. */
function relax(pos, faces, passes) {
    const n = pos.length / 3;
    const next = Array.from({ length: n }, () => new Set());
    faces.forEach((f) => f.forEach((a, k) => { const b = f[(k + 1) % 4]; next[a].add(b); next[b].add(a); }));
    const lists = next.map((s) => [...s]);
    for (let p = 0; p < passes * 2; p += 1) {
        const k = p % 2 ? -0.53 : 0.5;
        const was = pos.slice();
        for (let i = 0; i < n; i += 1) {
            const l = lists[i]; if (!l.length) continue;
            for (let c = 0; c < 3; c += 1) { let s = 0; for (const j of l) s += was[j * 3 + c]; pos[i * 3 + c] = was[i * 3 + c] + (s / l.length - was[i * 3 + c]) * k; }
        }
    }
}

/** Байты на вершину по рецепту skin.at: цвет, кости, ход шерсти. */
function dye(skin, position, normal) {
    const layers = Object.fromEntries((skin?.fields ?? []).map(([k, size]) => [k, new Uint8Array((position.length / 3) * size)]));
    if (!skin) return layers;
    for (let i = 0; i < position.length; i += 3) {
        const made = skin.at([position[i], position[i + 1], position[i + 2]], [normal[i], normal[i + 1], normal[i + 2]]);
        skin.fields.forEach(([k, size]) => { for (let c = 0; c < size; c += 1) layers[k][(i / 3) * size + c] = Math.round(Math.min(1, Math.max(0, made[k][c])) * 255); });
    }
    return layers;
}

async function cook(solid) {
    // Тонкому листу (купол зонта) поле ни к чему: его сетка приходит готовой
    if (solid.mesh) { const { position, normal, index } = solid.mesh; return { position, normal, index, ...dye(solid.skin, position, normal) }; }
    const { pos, faces } = meshOf(solid.shape, solid.h);
    if (!pos.length) return null;
    const flat = new Float32Array(pos.flat());
    relax(flat, faces, solid.relax ?? 3);
    const tri = Uint32Array.from(toTriangles(flat, faces.flat()));
    let normal = smoothNormals(flat, tri);
    // finish двигает готовые вершины: так на гладкой коре прорастают извилины
    if (solid.finish) { solid.finish(flat, faces, normal); normal = smoothNormals(flat, tri); }
    await MeshoptSimplifier.ready;
    // Прореживание бережёт границы цвета наравне с формой, look — их вес
    const layers = dye(solid.skin, flat, normal);
    // Допуск — в единицах фигуры: 0.001 ≈ четверть миллиметра в человеке
    const [lod] = solid.skin
        ? MeshoptSimplifier.simplifyWithAttributes(tri, flat, 3, Float32Array.from(layers.tint, (v) => v / 255), 4, solid.skin.look, null, 36, solid.error ?? 0.0011, ['ErrorAbsolute'])
        : MeshoptSimplifier.simplify(tri, flat, 3, 36, solid.error ?? 0.0011, ['ErrorAbsolute']);
    const [remap, count] = MeshoptSimplifier.compactMesh(lod);
    return {
        position: pick(flat, 3, remap, count), normal: pick(Float32Array.from(normal), 3, remap, count), index: lod,
        ...Object.fromEntries(Object.entries(layers).map(([k, list]) => [k, pick(list, list.length / (flat.length / 3), remap, count)])),
    };
}

/**
 * Лепит список тел в нескольких потоках. url — файл скрипта: поток заходит в
 * него же, доходит до этого вызова с тем же списком и берёт из него номера.
 */
export async function cookAll(url, solids) {
    if (!isMainThread) {
        parentPort.on('message', async (i) => { if (i < 0) process.exit(0); const from = Date.now(); const mesh = await cook(solids[i]); parentPort.postMessage({ i, mesh, spent: Date.now() - from }); });
        parentPort.postMessage(null);
        await new Promise(() => {});
    }
    const made = new Array(solids.length);
    const cost = ({ mesh, shape, h }) => (mesh ? 0 : shape.hi.reduce((s, v, c) => s * (v - shape.lo[c]), 1) / h ** 3);
    const queue = solids.map((_, i) => i).sort((a, b) => cost(solids[b]) - cost(solids[a]));
    await Promise.all(Array.from({ length: Math.max(1, os.cpus().length - 1) }, () => new Promise((done, fail) => {
        const w = new Worker(new URL(url));
        w.on('error', fail); w.on('exit', done);
        w.on('message', (m) => { if (m) { made[m.i] = m.mesh; if (m.spent > 8000) console.log(`  ${solids[m.i].name}: ${Math.round(m.spent / 1000)} с`); } w.postMessage(queue.length ? queue.shift() : -1); });
    })));
    const empty = solids.filter((_, i) => !made[i]).map((s) => s.name);
    if (empty.length) throw new Error(`Пустые тела: ${empty}`);
    return solids.map((s, i) => ({ ...s, ...made[i] }));
}

/** Доля открытого неба в каждой вершине; тела одной группы (occlude) заслоняют друг друга. */
export function shade(parts, { rays = 28, reach = 0.7 } = {}) {
    const golden = Math.PI * (3 - Math.sqrt(5));
    const groups = [...new Set(parts.map((p) => p.occlude ?? ''))];
    groups.forEach((group) => {
        const P = []; const T = []; const mine = parts.filter((p) => (p.occlude ?? '') === group);
        const put = (m, s) => { const at = P.length / 3; for (let i = 0; i < m.position.length; i += 3) P.push(m.position[i] * s, m.position[i + 1], m.position[i + 2]); for (const v of m.index) T.push(at + v); };
        mine.forEach((m) => { put(m, 1); if (m.mirror) put(m, -1); });
        const cast = makeRaycaster(new Float32Array(P), new Uint32Array(T));
        mine.forEach((m) => {
            const count = m.position.length / 3;
            m.sky = new Uint8Array(count);
            for (let v = 0; v < count; v += 1) {
                const [px, py, pz] = m.position.subarray(v * 3, v * 3 + 3); const [nx, ny, nz] = m.normal.subarray(v * 3, v * 3 + 3);
                const h = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
                let ax = h[1] * nz - h[2] * ny; let ay = h[2] * nx - h[0] * nz; let az = h[0] * ny - h[1] * nx; const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
                const bx = ny * az - nz * ay; const by = nz * ax - nx * az; const bz = nx * ay - ny * ax;
                let open = 0;
                for (let k = 0; k < rays; k += 1) {
                    const r = Math.sqrt((k + 0.5) / rays); const t = k * golden; const up = Math.sqrt(1 - r * r); const ca = r * Math.cos(t); const sa = r * Math.sin(t);
                    open += Math.min(1, cast(px + nx * 0.006, py + ny * 0.006, pz + nz * 0.006, nx * up + ax * ca + bx * sa, ny * up + ay * ca + by * sa, nz * up + az * ca + bz * sa, reach) / reach);
                }
                m.sky[v] = Math.round((open / rays) * 255);
            }
        });
    });
}

/**
 * Пишет файл: длина заголовка, заголовок JSON, затем массивы по смещениям.
 * range — до какой координаты достаёт модель; bytes — поля частей, где на
 * каждую вершину по байту (слой мембраны, время импульса) или по четыре (цвет).
 */
export function writeSolids(file, parts, keys = [], { range = 4.2, bytes = [] } = {}) {
    const chunks = []; let offset = 0;
    const push = (typed) => { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const pad = (4 - (b.length % 4)) % 4; const at = offset; chunks.push(b, Buffer.alloc(pad)); offset += b.length + pad; return at; };
    const scale = range / 32767;
    const header = {
        scale,
        parts: parts.map((p) => {
            const count = p.position.length / 3;
            const ns = new Uint8Array(count * 4); const signed = new Int8Array(ns.buffer);
            for (let i = 0; i < count; i += 1) { for (let c = 0; c < 3; c += 1) signed[i * 4 + c] = Math.round(p.normal[i * 3 + c] * 127); ns[i * 4 + 3] = p.sky[i]; }
            const extra = Object.fromEntries(keys.filter((k) => p[k] !== undefined && p[k] !== false).map((k) => [k, p[k]]));
            return { name: p.name, ...extra, vertices: count, indices: p.index.length, position: push(Int16Array.from(p.position, (v) => Math.round(v / scale))), index: push(count > 65535 ? Uint32Array.from(p.index) : Uint16Array.from(p.index)), normal: push(ns), ...Object.fromEntries(bytes.filter((k) => p[k]).map((k) => [k, push(p[k])])) };
        }),
    };
    let json = Buffer.from(JSON.stringify(header)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
    const size = Buffer.alloc(4); size.writeUInt32LE(json.length);
    fs.writeFileSync(file, Buffer.concat([size, json, ...chunks]));
    const tris = parts.reduce((s, p) => s + (p.index.length / 3) * (p.mirror ? 2 : 1), 0);
    console.log(`${file}: частей ${parts.reduce((s, p) => s + (p.mirror ? 2 : 1), 0)}, треугольников на экране ${tris}, ${Math.round(fs.statSync(file).size / 1024)} КБ`);
}

/**
 * Лёгкая копия готовой части (как её отдаёт readSolids): сетка упрощается с
 * оглядкой на нормали и поля вершин (bytes: имя → чисел на вершину), чтобы
 * срезы и границы цвета остались на своих местах.
 */
export function lighten(part, bytes, { keep, error, near = 0.03, dye = 0.12 }) {
    const count = part.position.length / 3;
    const layers = Object.entries(bytes).filter(([k]) => part[k]);
    // Упрощению хватает цвета: кости и ход шерсти и так меняются плавно
    const seen = layers.filter(([k, size]) => size === 1 || k === 'tint').flatMap(([k, size]) => Array.from({ length: size }, (_, c) => [k, size, c]));
    const stride = 3 + seen.length;
    const look = new Float32Array(count * stride);
    for (let i = 0; i < count; i += 1) {
        for (let c = 0; c < 3; c += 1) look[i * stride + c] = part.normal[i * 3 + c];
        seen.forEach(([k, size, c], j) => { look[i * stride + 3 + j] = part[k][i * size + c]; });
    }
    const goal = Math.floor((part.index.length * keep) / 3) * 3;
    const [lod] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(part.index), part.position, 3, look, stride, [near, near, near, ...seen.map(() => dye)], null, goal, error, ['ErrorAbsolute']);
    const [remap, left] = MeshoptSimplifier.compactMesh(lod);
    const byte = (list, size) => Uint8Array.from(pick(list, size, remap, left), (v) => Math.round(v * 255));
    return {
        ...part, index: lod, position: pick(part.position, 3, remap, left), normal: pick(part.normal, 3, remap, left), sky: byte(part.sky, 1),
        ...Object.fromEntries(layers.map(([k, size]) => [k, byte(part[k], size)])),
    };
}
