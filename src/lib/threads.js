/**
 * Нервы и сосуды: пути из public/models/threads.json (scripts/build-threads.mjs)
 * превращаются в одну сетку трубок на вид. У каждой вершины — aRun: сколько
 * пути от корня дерева. По нему в шейдере бегут импульсы и пульсовая волна.
 */
const TAGS = { cord: 0, root: 1, arm: 2, leg: 3, trunk: 4, face: 5, eye: 6, ear: 7, head: 8 };

/** Пути вида: [{ tag, r0, r1, run, points }], правая половина уже отражена. */
export function readThreads(list) {
    const out = [];
    list.forEach(([tag, r0, r1, run, solo, diff]) => {
        const points = new Float32Array(diff.length);
        for (let i = 0; i < diff.length; i += 1) points[i] = diff[i] / 1000 + (i > 2 ? points[i - 3] : 0);
        out.push({ tag, r0, r1, run, side: 1, points });
        if (!solo) { const mirror = points.slice(); for (let i = 0; i < mirror.length; i += 3) mirror[i] *= -1; out.push({ tag, r0, r1, run, side: -1, points: mirror }); }
    });
    return out;
}

/** Одна сетка на все пути. aRun = расстояние, aTag = ветвь (знак — сторона тела). */
export function tubes(paths, { radial = 6, skip = 0 } = {}) {
    const use = paths.filter((p) => p.r0 >= skip);
    const rings = use.reduce((s, p) => s + p.points.length / 3, 0);
    const position = new Float32Array(rings * radial * 3); const normal = new Float32Array(rings * radial * 3);
    const run = new Float32Array(rings * radial); const tag = new Float32Array(rings * radial);
    const index = new Uint32Array((rings - use.length) * radial * 6);
    let v = 0; let t = 0;
    use.forEach((p) => {
        const P = p.points; const n = P.length / 3; const sides = p.r0 < 0.004 ? 4 : radial;
        // Рамка переносится вдоль пути без закручивания
        let ux = 0; let uy = 0; let uz = 1; let far = p.run;
        for (let i = 0; i < n; i += 1) {
            const a = Math.max(0, i - 1) * 3; const b = Math.min(n - 1, i + 1) * 3; const o = i * 3;
            let dx = P[b] - P[a]; let dy = P[b + 1] - P[a + 1]; let dz = P[b + 2] - P[a + 2]; const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
            const k = ux * dx + uy * dy + uz * dz; ux -= dx * k; uy -= dy * k; uz -= dz * k; let ul = Math.hypot(ux, uy, uz);
            if (ul < 1e-3) { ux = 1 - dx * dx; uy = -dx * dy; uz = -dx * dz; ul = Math.hypot(ux, uy, uz); } ux /= ul; uy /= ul; uz /= ul;
            const wx = dy * uz - dz * uy; const wy = dz * ux - dx * uz; const wz = dx * uy - dy * ux;
            if (i) far += Math.hypot(P[o] - P[o - 3], P[o + 1] - P[o - 2], P[o + 2] - P[o - 1]);
            const f = i / (n - 1); const r = (p.r0 + (p.r1 - p.r0) * f) * (i === n - 1 ? 0.25 : 1);
            for (let j = 0; j < sides; j += 1) {
                const ang = (j / sides) * Math.PI * 2; const c = Math.cos(ang); const s = Math.sin(ang);
                const nx = ux * c + wx * s; const ny = uy * c + wy * s; const nz = uz * c + wz * s; const q = (v + j) * 3;
                position[q] = P[o] + nx * r; position[q + 1] = P[o + 1] + ny * r; position[q + 2] = P[o + 2] + nz * r;
                normal[q] = nx; normal[q + 1] = ny; normal[q + 2] = nz;
                run[v + j] = far; tag[v + j] = (TAGS[p.tag] + 0.25) * p.side;
                if (i) { const x = v + j; const y = v + ((j + 1) % sides); index[t] = x - sides; index[t + 1] = y - sides; index[t + 2] = x; index[t + 3] = y - sides; index[t + 4] = y; index[t + 5] = x; t += 6; }
            }
            v += sides;
        }
    });
    return { position: position.subarray(0, v * 3), normal: normal.subarray(0, v * 3), run: run.subarray(0, v), tag: tag.subarray(0, v), index: index.subarray(0, t) };
}
