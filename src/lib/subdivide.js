/**
 * Уплотнение сетки по Катмуллу — Кларку.
 *
 * Фигура хранится редкой сеткой из четырёхугольников; один проход делит
 * каждую грань на четыре и скругляет форму так, как её задумал скульптор.
 *
 * @param {Float32Array} pos  координаты вершин
 * @param {Uint16Array|Uint32Array} faces четвёрки вершин (треугольник — с повтором последней)
 * @param {Array<[Float32Array, number]>} extra попутные данные вершин: [массив, размер]
 */
export function subdivide(pos, faces, extra = []) {
    const nv = pos.length / 3;
    const nf = faces.length / 4;
    const edges = new Map();
    const edgeOf = new Int32Array(nf * 4).fill(-1);
    const ends = [];
    const sides = [];
    const facePt = new Float32Array(nf * 3);
    const corners = new Uint8Array(nf);

    for (let f = 0; f < nf; f += 1) {
        const n = faces[f * 4 + 3] === faces[f * 4 + 2] ? 3 : 4;
        corners[f] = n;
        for (let k = 0; k < n; k += 1) {
            const a = faces[f * 4 + k];
            const b = faces[f * 4 + ((k + 1) % n)];
            const key = a < b ? a * 65536 + b : b * 65536 + a;
            let e = edges.get(key);
            if (e === undefined) {
                e = ends.length / 2;
                edges.set(key, e);
                ends.push(a, b);
                sides.push(f, -1);
            } else sides[e * 2 + 1] = f;
            edgeOf[f * 4 + k] = e;
            for (let c = 0; c < 3; c += 1) facePt[f * 3 + c] += pos[a * 3 + c] / n;
        }
    }
    const ne = ends.length / 2;
    const out = new Float32Array((nv + ne + nf) * 3);

    // Точки рёбер: на открытом крае — середина, внутри — среднее с соседями
    const rim = new Uint8Array(nv);
    for (let e = 0; e < ne; e += 1) {
        const a = ends[e * 2]; const b = ends[e * 2 + 1];
        const f = sides[e * 2]; const g = sides[e * 2 + 1];
        const open = g < 0;
        if (open) { rim[a] = 1; rim[b] = 1; }
        for (let c = 0; c < 3; c += 1) {
            const mid = pos[a * 3 + c] + pos[b * 3 + c];
            out[(nv + e) * 3 + c] = open ? mid / 2 : (mid + facePt[f * 3 + c] + facePt[g * 3 + c]) / 4;
        }
    }
    out.set(facePt, (nv + ne) * 3);

    // Старые вершины подтягиваются к соседям
    const F = new Float32Array(nv * 3); const R = new Float32Array(nv * 3);
    const nF = new Uint8Array(nv); const nR = new Uint8Array(nv);
    for (let f = 0; f < nf; f += 1) for (let k = 0; k < corners[f]; k += 1) {
        const v = faces[f * 4 + k];
        nF[v] += 1;
        for (let c = 0; c < 3; c += 1) F[v * 3 + c] += facePt[f * 3 + c];
    }
    for (let e = 0; e < ne; e += 1) {
        const open = sides[e * 2 + 1] < 0;
        for (let s = 0; s < 2; s += 1) {
            const v = ends[e * 2 + s];
            if (rim[v] && !open) continue;
            nR[v] += 1;
            for (let c = 0; c < 3; c += 1) R[v * 3 + c] += (pos[ends[e * 2] * 3 + c] + pos[ends[e * 2 + 1] * 3 + c]) / 2;
        }
    }
    for (let v = 0; v < nv; v += 1) for (let c = 0; c < 3; c += 1) {
        const p = pos[v * 3 + c];
        if (!nR[v]) out[v * 3 + c] = p;
        else if (rim[v]) out[v * 3 + c] = (R[v * 3 + c] / nR[v] + p) / 2;
        else {
            const n = nF[v];
            out[v * 3 + c] = (F[v * 3 + c] / n + (2 * R[v * 3 + c]) / nR[v] + (n - 3) * p) / n;
        }
    }

    const quads = [];
    for (let f = 0; f < nf; f += 1) {
        const n = corners[f];
        const m = nv + ne + f;
        for (let k = 0; k < n; k += 1) quads.push(faces[f * 4 + k], nv + edgeOf[f * 4 + k], m, nv + edgeOf[f * 4 + ((k + n - 1) % n)]);
    }

    const more = extra.map(([data, size]) => {
        const d = new Float32Array((nv + ne + nf) * size);
        for (let i = 0; i < nv * size; i += 1) d[i] = data[i];
        for (let e = 0; e < ne; e += 1) for (let c = 0; c < size; c += 1) d[(nv + e) * size + c] = (data[ends[e * 2] * size + c] + data[ends[e * 2 + 1] * size + c]) / 2;
        for (let f = 0; f < nf; f += 1) for (let k = 0; k < corners[f]; k += 1) for (let c = 0; c < size; c += 1) d[(nv + ne + f) * size + c] += data[faces[f * 4 + k] * size + c] / corners[f];
        return d;
    });
    return { pos: out, faces: Uint32Array.from(quads), extra: more };
}

/** Четырёхугольники в треугольники: режем по короткой диагонали, складки не рвутся. */
export function toTriangles(pos, faces) {
    const out = [];
    const d2 = (a, b) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2;
    for (let f = 0; f < faces.length; f += 4) {
        const a = faces[f]; const b = faces[f + 1]; const c = faces[f + 2]; const d = faces[f + 3];
        if (c === d) out.push(a, b, c);
        else if (d2(a, c) <= d2(b, d)) out.push(a, b, c, a, c, d);
        else out.push(a, b, d, b, c, d);
    }
    return Uint32Array.from(out);
}

/** Сглаженные нормали, взвешенные площадью граней. */
export function smoothNormals(pos, tri) {
    const n = new Float32Array(pos.length);
    for (let f = 0; f < tri.length; f += 3) {
        const a = tri[f] * 3; const b = tri[f + 1] * 3; const c = tri[f + 2] * 3;
        const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
        const x = uy * vz - uz * vy; const y = uz * vx - ux * vz; const z = ux * vy - uy * vx;
        for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
    }
    for (let i = 0; i < n.length; i += 3) {
        const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
        n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    return n;
}

/**
 * Развёртка уплотняется тем же порядком граней, но без скругления: точки карты
 * остаются на прямых между соседями.
 */
export function subdivideFlat(uv, faces) {
    const out = Array.from(uv);
    const quads = [];
    const mids = new Map();
    const add = (list) => {
        let u = 0; let v = 0;
        list.forEach((i) => { u += uv[i * 2]; v += uv[i * 2 + 1]; });
        out.push(u / list.length, v / list.length);
        return out.length / 2 - 1;
    };
    const mid = (a, b) => {
        const key = a < b ? a * 65536 + b : b * 65536 + a;
        if (!mids.has(key)) mids.set(key, add([a, b]));
        return mids.get(key);
    };
    for (let f = 0; f < faces.length; f += 4) {
        const n = faces[f + 3] === faces[f + 2] ? 3 : 4;
        const c = Array.from(faces.slice(f, f + n));
        const e = c.map((a, k) => mid(a, c[(k + 1) % n]));
        const m = add(c);
        c.forEach((a, k) => quads.push(a, e[k], m, e[(k + n - 1) % n]));
    }
    return { uv: new Float32Array(out), faces: Uint32Array.from(quads) };
}

/** Сводит две связности в одну: вершина на шве карты удваивается. */
export function weld(faces, uvFaces, uv, fields) {
    const seen = new Map();
    const from = [];
    const uvOut = [];
    const index = new Uint32Array(faces.length);
    for (let i = 0; i < faces.length; i += 1) {
        const key = faces[i] * 1048576 + uvFaces[i];
        let v = seen.get(key);
        if (v === undefined) {
            v = from.length;
            seen.set(key, v);
            from.push(faces[i]);
            uvOut.push(uv[uvFaces[i] * 2], uv[uvFaces[i] * 2 + 1]);
        }
        index[i] = v;
    }
    const spread = fields.map(([data, size]) => {
        const d = new Float32Array(from.length * size);
        from.forEach((v, i) => { for (let c = 0; c < size; c += 1) d[i * size + c] = data[v * size + c]; });
        return d;
    });
    return { faces: index, uv: new Float32Array(uvOut), fields: spread };
}
