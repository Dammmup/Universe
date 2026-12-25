/**
 * Склейка частей (lib/solids.js) в одну сетку: сотня костей — один вызов
 * отрисовки. Парные части (mirror) отражаются здесь же.
 *
 * keys — поля части, которые становятся атрибутами вершин; carry — поля, где
 * у каждой вершины уже есть своё число (нет поля — нули); skip(part, side)
 * пропускает сторону; mark(value, side) различает стороны.
 */
export function mergeParts(parts, { keys = [], carry = [], skip = () => false, mark = (v) => v } = {}) {
    const use = parts.flatMap((p) => (p.mirror ? [1, -1] : [1]).filter((s) => !skip(p, s)).map((side) => ({ p, side })));
    const n = use.reduce((s, { p }) => s + p.vertices, 0);
    const out = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), sky: new Float32Array(n), index: new Uint32Array(use.reduce((s, { p }) => s + p.indices, 0)) };
    [...keys, ...carry].forEach((k) => { out[k] = new Float32Array(n); });
    let v = 0; let t = 0;
    use.forEach(({ p, side }) => {
        for (let i = 0; i < p.vertices * 3; i += 1) {
            const s = i % 3 === 0 ? side : 1;
            out.position[v * 3 + i] = p.position[i] * s; out.normal[v * 3 + i] = p.normal[i] * s;
        }
        out.sky.set(p.sky, v);
        carry.forEach((k) => { if (p[k]) out[k].set(p[k], v); });
        keys.forEach((k) => out[k].fill(mark(p[k], side), v, v + p.vertices));
        for (let i = 0; i < p.indices; i += 3) {
            out.index[t + i] = v + p.index[i];
            // Отражение выворачивает треугольник — порядок вершин меняется
            out.index[t + i + 1] = v + p.index[i + (side > 0 ? 1 : 2)]; out.index[t + i + 2] = v + p.index[i + (side > 0 ? 2 : 1)];
        }
        v += p.vertices; t += p.indices;
    });
    return out;
}
