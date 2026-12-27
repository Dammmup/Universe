/**
 * Лепка из полей расстояний для скриптов подготовки данных.
 *
 * Форма — функция «сколько до поверхности»: примитивы плавно сливаются (smin)
 * и вычитаются (smax), как глина. Сетка достаётся методом surface nets:
 * одна вершина на ячейку, четырёхугольники, никаких ступенек.
 */
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);

const boxOf = (points, pad) => ({
    lo: [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])) - pad),
    hi: [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k])) + pad),
});

function rotation(rx = 0, ry = 0, rz = 0) {
    const cx = Math.cos(rx); const sx = Math.sin(rx); const cy = Math.cos(ry); const sy = Math.sin(ry); const cz = Math.cos(rz); const sz = Math.sin(rz);
    return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, -sy, sx * cy, cx * cy];
}

/** Эллипсоид: центр, полуоси, повороты. */
export function ball(c, r, rot) {
    const s = Array.isArray(r) ? r : [r, r, r];
    const m = rotation(...(rot ?? []));
    const least = Math.min(...s);
    return {
        ...boxOf([c], Math.max(...s)),
        d(x, y, z) {
            const qx = x - c[0]; const qy = y - c[1]; const qz = z - c[2];
            const a = m[0] * qx + m[3] * qy + m[6] * qz; const b = m[1] * qx + m[4] * qy + m[7] * qz; const e = m[2] * qx + m[5] * qy + m[8] * qz;
            const k0 = Math.hypot(a / s[0], b / s[1], e / s[2]);
            const k1 = Math.hypot(a / (s[0] * s[0]), b / (s[1] * s[1]), e / (s[2] * s[2]));
            return k1 < 1e-9 ? -least : (k0 * (k0 - 1)) / k1;
        },
    };
}

/**
 * Жгут вдоль ломаной с овальным сечением. radii — [поперёк, вдоль flat] в
 * каждой точке; flat — куда смотрит вторая ось сечения (вектор или по точкам).
 */
export function rope(points, radii, flat = [0, 0, 1], smooth = 0) {
    let P = points; let R = points.map((_, i) => { const r = Array.isArray(radii) ? radii[Math.min(i, radii.length - 1)] : radii; return Array.isArray(r) ? r : [r, r]; });
    let F = points.map((_, i) => (Array.isArray(flat[0]) ? flat[i] : flat));
    if (smooth) {
        const n = points.length - 1;
        const at = (list, t) => {
            const s = Math.min(t * n, n - 1e-6); const i = Math.floor(s); const f = s - i;
            const a = list[Math.max(0, i - 1)]; const b = list[i]; const c = list[i + 1]; const d = list[Math.min(n, i + 2)];
            return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
        };
        const T = Array.from({ length: smooth }, (_, i) => i / (smooth - 1));
        [P, R, F] = [T.map((t) => at(P, t)), T.map((t) => at(R, t).map((v) => Math.max(0.004, v))), T.map((t) => at(F, t))];
    }
    const segs = [];
    for (let i = 0; i < P.length - 1; i += 1) {
        const a = P[i]; const b = P[i + 1];
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
        const f = F[i]; const k = (f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) / l2;
        let v = [f[0] - d[0] * k, f[1] - d[1] * k, f[2] - d[2] * k];
        const l = Math.hypot(...v) || 1; v = v.map((c) => c / l);
        segs.push({ a, d, l2, v, ra: R[i], rb: R[i + 1] });
    }
    const big = Math.max(...R.flat());
    return {
        ...boxOf(P, big),
        d(x, y, z) {
            let best = 1e9;
            for (const s of segs) {
                const px = x - s.a[0]; const py = y - s.a[1]; const pz = z - s.a[2];
                const t = Math.min(1, Math.max(0, (px * s.d[0] + py * s.d[1] + pz * s.d[2]) / s.l2));
                const qx = px - s.d[0] * t; const qy = py - s.d[1] * t; const qz = pz - s.d[2] * t;
                const w = s.ra[0] + (s.rb[0] - s.ra[0]) * t; const h = s.ra[1] + (s.rb[1] - s.ra[1]) * t;
                const v = qx * s.v[0] + qy * s.v[1] + qz * s.v[2];
                const u = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - v * v));
                const k0 = Math.hypot(u / w, v / h);
                const k1 = Math.hypot(u / (w * w), v / (h * h));
                const d = k1 < 1e-9 ? -Math.min(w, h) : (k0 * (k0 - 1)) / k1;
                if (d < best) best = d;
            }
            return best;
        },
    };
}

/** Пластина по сетке точек (строки × столбцы) заданной толщины. */
export function sheet(rows, thick) {
    const tris = [];
    const T = (i, j) => (Array.isArray(thick) ? thick[i][j] : thick);
    for (let i = 0; i < rows.length - 1; i += 1) for (let j = 0; j < rows[i].length - 1; j += 1) {
        const a = [rows[i][j], T(i, j)]; const b = [rows[i][j + 1], T(i, j + 1)]; const c = [rows[i + 1][j + 1], T(i + 1, j + 1)]; const d = [rows[i + 1][j], T(i + 1, j)];
        tris.push([a, b, c], [a, c, d]);
    }
    const flat = tris.map(([a, b, c]) => ({ a: a[0], ab: b[0].map((v, k) => v - a[0][k]), ac: c[0].map((v, k) => v - a[0][k]), t: [a[1], b[1], c[1]] }));
    return {
        ...boxOf(rows.flat(), Math.max(...(Array.isArray(thick) ? thick.flat() : [thick]))),
        d(x, y, z) {
            let best = 1e9;
            for (const f of flat) {
                // Ближайшая точка треугольника (Эриксон)
                const ap = [x - f.a[0], y - f.a[1], z - f.a[2]];
                const { ab, ac } = f;
                const d1 = ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]; const d2 = ac[0] * ap[0] + ac[1] * ap[1] + ac[2] * ap[2];
                const aa = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2; const bb = ab[0] * ac[0] + ab[1] * ac[1] + ab[2] * ac[2]; const cc = ac[0] ** 2 + ac[1] ** 2 + ac[2] ** 2;
                const d3 = d1 - aa; const d4 = d2 - bb; const d5 = d1 - bb; const d6 = d2 - cc;
                let v; let w;
                const vc = d1 * d4 - d3 * d2; const vb = d5 * d2 - d1 * d6; const va = d3 * d6 - d5 * d4;
                if (d1 <= 0 && d2 <= 0) { v = 0; w = 0; } else if (d3 >= 0 && d4 <= d3) { v = 1; w = 0; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); w = 0; } else if (d6 >= 0 && d5 <= d6) { v = 0; w = 1; } else if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6); } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6)); v = 1 - w; } else { const s = 1 / (va + vb + vc); v = vb * s; w = vc * s; }
                const q = Math.hypot(ap[0] - ab[0] * v - ac[0] * w, ap[1] - ab[1] * v - ac[1] * w, ap[2] - ab[2] * v - ac[2] * w);
                const d = q - (f.t[0] * (1 - v - w) + f.t[1] * v + f.t[2] * w);
                if (d < best) best = d;
            }
            return best;
        },
    };
}

/** Насколько точка вне коробки части: дальнюю часть считать незачем, она уже ничего не меняет. */
const apart = ({ lo, hi }, x, y, z) => Math.hypot(Math.max(lo[0] - x, 0, x - hi[0]), Math.max(lo[1] - y, 0, y - hi[1]), Math.max(lo[2] - z, 0, z - hi[2]));

/** Собирает тело: части сливаются с мягкостью k, вычитания режут с мягкостью c. */
export function clay(parts, { k = 0.03, cut = [], c = 0.015, warp } = {}) {
    const lo = [0, 1, 2].map((i) => Math.min(...parts.map((p) => p.lo[i])) - k);
    const hi = [0, 1, 2].map((i) => Math.max(...parts.map((p) => p.hi[i])) + k);
    return {
        lo, hi,
        d(x, y, z) {
            let d = 1e3;
            for (const p of parts) { const r = p.k ?? k; if (d > 900 || apart(p, x, y, z) < (Math.max(d, 0) + r) * 1.6) d = smin(d, p.d(x, y, z), r); }
            for (const p of cut) { const r = p.k ?? c; if (apart(p, x, y, z) < (Math.max(-d, 0) + r) * 1.6) d = smax(d, -p.d(x, y, z), r); }
            return warp ? d + warp(x, y, z) : d;
        },
    };
}

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
/** Сетка поверхности с шагом h. */
export function meshOf(shape, h) {
    const lo = shape.lo.map((v) => v - h * 2);
    const n = shape.hi.map((v, k) => Math.ceil((v + h * 2 - lo[k]) / h) + 1);
    const at = (i, j, k) => i + n[0] * (j + n[1] * k);
    const val = new Float32Array(n[0] * n[1] * n[2]);
    // Грубый проход: далеко от поверхности поле не считаем
    const B = 4;
    for (let k = 0; k < n[2]; k += B) for (let j = 0; j < n[1]; j += B) for (let i = 0; i < n[0]; i += B) {
        const c = shape.d(lo[0] + (i + B / 2 - 0.5) * h, lo[1] + (j + B / 2 - 0.5) * h, lo[2] + (k + B / 2 - 0.5) * h);
        const skip = Math.abs(c) > h * B * 1.7;
        for (let kk = k; kk < Math.min(n[2], k + B); kk += 1) for (let jj = j; jj < Math.min(n[1], j + B); jj += 1) for (let ii = i; ii < Math.min(n[0], i + B); ii += 1) {
            val[at(ii, jj, kk)] = skip ? c : shape.d(lo[0] + ii * h, lo[1] + jj * h, lo[2] + kk * h);
        }
    }
    const cell = new Int32Array(val.length).fill(-1);
    const pos = [];
    const corner = new Float32Array(8);
    for (let k = 0; k < n[2] - 1; k += 1) for (let j = 0; j < n[1] - 1; j += 1) for (let i = 0; i < n[0] - 1; i += 1) {
        let mask = 0;
        for (let c = 0; c < 8; c += 1) { corner[c] = val[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; if (corner[c] < 0) mask |= 1 << c; }
        if (mask === 0 || mask === 255) continue;
        let x = 0; let y = 0; let z = 0; let m = 0;
        for (const [a, b] of EDGES) {
            if ((corner[a] < 0) === (corner[b] < 0)) continue;
            const t = corner[a] / (corner[a] - corner[b]);
            x += (a & 1) + ((b & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
            m += 1;
        }
        cell[at(i, j, k)] = pos.length;
        pos.push([lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h]);
    }
    const faces = [];
    const quad = (a, b, c, d, flip) => { if (a >= 0 && b >= 0 && c >= 0 && d >= 0) faces.push(flip ? [a, d, c, b] : [a, b, c, d]); };
    for (let k = 1; k < n[2] - 1; k += 1) for (let j = 1; j < n[1] - 1; j += 1) for (let i = 1; i < n[0] - 1; i += 1) {
        const inside = val[at(i, j, k)] < 0;
        if (inside !== (val[at(i + 1, j, k)] < 0)) quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], !inside);
        if (inside !== (val[at(i, j + 1, k)] < 0)) quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], !inside);
        if (inside !== (val[at(i, j, k + 1)] < 0)) quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], !inside);
    }
    // Вершины дотягиваются до самой поверхности по градиенту
    const e = h * 0.4;
    pos.forEach((p) => {
        for (let s = 0; s < 2; s += 1) {
            const d = shape.d(...p);
            const g = [shape.d(p[0] + e, p[1], p[2]) - shape.d(p[0] - e, p[1], p[2]), shape.d(p[0], p[1] + e, p[2]) - shape.d(p[0], p[1] - e, p[2]), shape.d(p[0], p[1], p[2] + e) - shape.d(p[0], p[1], p[2] - e)].map((v) => v / (2 * e));
            const l = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
            if (l > 0.05) for (let c = 0; c < 3; c += 1) p[c] -= Math.max(-h, Math.min(h, (d / l) * g[c])) * 0.7;
        }
    });
    return { pos, faces };
}

/** Гладкий шум по решётке, −1…1: им ведутся борозды и неровности. */
export function noise3(x, y, z) {
    const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
    const fx = x - xi; const fy = y - yi; const fz = z - zi;
    const q = (v) => v * v * v * (v * (v * 6 - 15) + 10); const u = q(fx); const v = q(fy); const w = q(fz);
    const g = (i, j, k) => {
        let h = Math.imul(xi + i, 374761393) ^ Math.imul(yi + j, 668265263) ^ Math.imul(zi + k, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
        const a = fx - i; const b = fy - j; const c = fz - k;
        // Двенадцать направлений к рёбрам куба
        switch ((h >>> 0) % 12) { case 0: return a + b; case 1: return a - b; case 2: return -a + b; case 3: return -a - b; case 4: return a + c; case 5: return a - c; case 6: return -a + c; case 7: return -a - c; case 8: return b + c; case 9: return b - c; case 10: return -b + c; default: return -b - c; }
    };
    const L = (a, b, t) => a + (b - a) * t;
    return L(L(L(g(0, 0, 0), g(1, 0, 0), u), L(g(0, 1, 0), g(1, 1, 0), u), v), L(L(g(0, 0, 1), g(1, 0, 1), u), L(g(0, 1, 1), g(1, 1, 1), u), v), w);
}
