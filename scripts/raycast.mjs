/**
 * Луч против треугольников через дерево ограничивающих коробок.
 * Нужен только скриптам подготовки данных: в браузере не участвует.
 */
export function makeRaycaster(pos, tri) {
    const n = tri.length / 3;
    const order = Uint32Array.from({ length: n }, (_, i) => i);
    const mid = new Float32Array(n * 3);
    for (let f = 0; f < n; f += 1) for (let k = 0; k < 3; k += 1) mid[f * 3 + k] = (pos[tri[f * 3] * 3 + k] + pos[tri[f * 3 + 1] * 3 + k] + pos[tri[f * 3 + 2] * 3 + k]) / 3;
    const nodes = [];
    const build = (from, to) => {
        const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
        for (let i = from; i < to; i += 1) for (let v = 0; v < 3; v += 1) for (let k = 0; k < 3; k += 1) {
            const c = pos[tri[order[i] * 3 + v] * 3 + k];
            if (c < lo[k]) lo[k] = c;
            if (c > hi[k]) hi[k] = c;
        }
        const id = nodes.push({ lo, hi, from, to, a: -1, b: -1 }) - 1;
        if (to - from > 6) {
            const size = hi.map((h, k) => h - lo[k]);
            const k = size.indexOf(Math.max(...size));
            const part = order.slice(from, to).sort((a, b) => mid[a * 3 + k] - mid[b * 3 + k]);
            order.set(part, from);
            const m = (from + to) >> 1;
            nodes[id].a = build(from, m);
            nodes[id].b = build(m, to);
        }
        return id;
    };
    build(0, n);
    const stack = new Int32Array(64);
    /** Расстояние до ближайшей грани (любой стороной) или Infinity. */
    return (ox, oy, oz, dx, dy, dz, far = Infinity) => {
        let best = far;
        let hit = false;
        const ix = 1 / dx; const iy = 1 / dy; const iz = 1 / dz;
        let top = 1; stack[0] = 0;
        while (top) {
            const node = nodes[stack[top -= 1]];
            const x1 = (node.lo[0] - ox) * ix; const x2 = (node.hi[0] - ox) * ix;
            const y1 = (node.lo[1] - oy) * iy; const y2 = (node.hi[1] - oy) * iy;
            const z1 = (node.lo[2] - oz) * iz; const z2 = (node.hi[2] - oz) * iz;
            const near = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), 0);
            const out = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
            if (near > out || near > best) continue;
            if (node.a >= 0) { stack[top] = node.a; stack[top + 1] = node.b; top += 2; continue; }
            for (let i = node.from; i < node.to; i += 1) {
                const f = order[i] * 3; const a = tri[f] * 3; const b = tri[f + 1] * 3; const c = tri[f + 2] * 3;
                const e1x = pos[b] - pos[a]; const e1y = pos[b + 1] - pos[a + 1]; const e1z = pos[b + 2] - pos[a + 2];
                const e2x = pos[c] - pos[a]; const e2y = pos[c + 1] - pos[a + 1]; const e2z = pos[c + 2] - pos[a + 2];
                const px = dy * e2z - dz * e2y; const py = dz * e2x - dx * e2z; const pz = dx * e2y - dy * e2x;
                const det = e1x * px + e1y * py + e1z * pz;
                if (Math.abs(det) < 1e-12) continue;
                const inv = 1 / det;
                const tx = ox - pos[a]; const ty = oy - pos[a + 1]; const tz = oz - pos[a + 2];
                const u = (tx * px + ty * py + tz * pz) * inv;
                if (u < 0 || u > 1) continue;
                const qx = ty * e1z - tz * e1y; const qy = tz * e1x - tx * e1z; const qz = tx * e1y - ty * e1x;
                const v = (dx * qx + dy * qy + dz * qz) * inv;
                if (v < 0 || u + v > 1) continue;
                const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
                if (t > 1e-6 && t < best) { best = t; hit = true; }
            }
        }
        return hit ? best : Infinity;
    };
}
