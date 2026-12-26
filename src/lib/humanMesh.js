import { readHuman } from './humanFile.js';
import { smoothNormals, subdivide, subdivideFlat, toTriangles, weld } from './subdivide.js';

/**
 * Готовые массивы части фигуры: форма уплотнена, нормали сглажены, швы
 * развёртки разведены. Без three — работает и в воркере, и в тестах.
 * Поля вершин (sky, thin и любые из extra) уплотняются вместе с формой.
 */
export function densePart(part, levels = 1, extra = {}) {
    let { position: pos, faces, uv, uvFaces } = part;
    const names = [...(part.sky ? ['sky', 'thin'] : []), ...Object.keys(extra)];
    let fields = names.map((n) => extra[n] ?? part[n]);
    for (let k = 0; k < levels; k += 1) {
        const s = subdivide(pos, faces, fields.map((f) => [f, 1]));
        const t = subdivideFlat(uv, uvFaces);
        ({ pos, faces } = s);
        ({ uv, faces: uvFaces } = t);
        fields = s.extra;
    }
    const normal = smoothNormals(pos, toTriangles(pos, faces));
    const w = weld(faces, uvFaces, uv, [[pos, 3], [normal, 3], ...fields.map((f) => [f, 1])]);
    const [position, normals, ...rest] = w.fields;
    return { position, normal: normals, uv: w.uv, index: toTriangles(position, w.faces), ...Object.fromEntries(names.map((n, i) => [n, rest[i]])) };
}

export function buildHuman(buffer, levels = 1) {
    const { parts, eye } = readHuman(buffer);
    return { body: densePart(parts.body, levels), shorts: densePart(parts.shorts, Math.min(1, levels)), lashes: densePart(parts.lashes, Math.min(1, levels)), eye };
}

const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Самая высокая мышца набора; вершина с такой высотой лежит прямо под кожей. */
const TALLEST = 0.12;
/**
 * Глубина борозды между мышцами. На туловище и бёдрах под кожей много жира и
 * промежутков; на голове, предплечьях и голенях кость почти под кожей.
 */
const groove = (x, y) => 0.075 * (1 - 0.68 * step(2.55, 3, y)) * (1 - 0.5 * step(0.8, 0.95, Math.abs(x)) * step(1.5, 1.1, y)) * (1 - 0.5 * step(-1.2, -1.8, y));

/**
 * Мышечный слой: та же фигура без кожи. heights — высота мышцы в вершинах
 * редкой сетки (public/models/muscles.bin). У тонких мест — ушей, носа,
 * пальцев — убирать почти нечего, и слой там не проваливается сквозь себя.
 */
export function buildMuscles(buffer, heights, levels = 1) {
    const { parts } = readHuman(buffer);
    const lift = Float32Array.from(heights, (v) => (v / 255) * 0.15);
    const body = densePart(parts.body, levels, { lift });
    for (let i = 0; i < body.lift.length; i += 1) {
        const d = -0.008 - groove(body.position[i * 3], body.position[i * 3 + 1]) * Math.max(0, 1 - body.lift[i] / TALLEST) * (1 - body.thin[i]) ** 1.5;
        for (let c = 0; c < 3; c += 1) body.position[i * 3 + c] += body.normal[i * 3 + c] * d;
    }
    delete body.lift; delete body.thin;
    return body;
}
