/**
 * Рельеф, вырезанный водой. Плиты поднимают землю, дождь собирается в ручьи и
 * реки, и чем больше воды прошло через точку, тем быстрее она режет камень.
 * Так сами собой появляются гребни, ущелья и ветвящиеся долины — то, чего
 * нет в «горах» из одного шума.
 *
 * Неявная схема Брауна — Уиллетта: точки обходятся от устья к истоку, и за
 * один шаг можно пройти целую эпоху.
 *
 * h — высоты сетки n×n (меняются на месте), cell — шаг сетки, uplift — подъём
 * за шаг, fixed — где уровень держит вода, k — сила размыва, talus — круче
 * этого склон осыпается. Возвращает водосбор каждой точки.
 */
export function erode(h, { n, cell, uplift, fixed, steps, k, talus }) {
    const count = n * n;
    const receiver = new Int32Array(count);
    const reach = new Float32Array(count);
    const first = new Int32Array(count + 1);
    const donors = new Int32Array(count);
    const order = new Int32Array(count);
    const area = new Float32Array(count);
    const near = [-n - 1, -n, -n + 1, -1, 1, n - 1, n, n + 1];
    const far = [1.4142, 1, 1.4142, 1, 1, 1.4142, 1, 1.4142].map((d) => d * cell);

    for (let step = 0; step < steps; step += 1) {
        // Куда течёт вода: к самому крутому соседу
        first.fill(0);
        for (let i = 0; i < count; i += 1) {
            let to = i;
            let best = 0;
            const x = i % n;
            if (!fixed[i] && x > 0 && x < n - 1 && i >= n && i < count - n) {
                for (let q = 0; q < 8; q += 1) {
                    const slope = (h[i] - h[i + near[q]]) / far[q];
                    if (slope > best) { best = slope; to = i + near[q]; reach[i] = far[q]; }
                }
            }
            receiver[i] = to;
            if (to !== i) first[to + 1] += 1;
        }
        for (let i = 0; i < count; i += 1) first[i + 1] += first[i];
        const fill = first.slice(0, count);
        for (let i = 0; i < count; i += 1) if (receiver[i] !== i) { donors[fill[receiver[i]]] = i; fill[receiver[i]] += 1; }

        // Порядок от устьев к истокам
        let size = 0;
        for (let i = 0; i < count; i += 1) if (receiver[i] === i) { order[size] = i; size += 1; }
        for (let at = 0; at < size; at += 1) {
            for (let d = first[order[at]]; d < first[order[at] + 1]; d += 1) { order[size] = donors[d]; size += 1; }
        }

        area.fill(cell * cell);
        for (let at = count - 1; at >= 0; at -= 1) {
            const i = order[at];
            if (receiver[i] !== i) area[receiver[i]] += area[i];
        }
        for (let at = 0; at < count; at += 1) {
            const i = order[at];
            const to = receiver[i];
            if (fixed[i]) continue;
            const raised = h[i] + uplift[i];
            if (to === i) { h[i] = raised; continue; }
            const cut = (k * Math.sqrt(area[i])) / reach[i];
            h[i] = Math.min((raised + cut * h[to]) / (1 + cut), h[to] + talus * reach[i]);
        }
    }
    return { area, receiver };
}

/** Вдвое более частая сетка с плавными промежуточными точками. */
export function refine(src, n, m) {
    const out = new Float32Array(m * m);
    const s = (n - 1) / (m - 1);
    for (let j = 0; j < m; j += 1) for (let i = 0; i < m; i += 1) out[j * m + i] = sampleGrid(src, n, i * s, j * s);
    return out;
}

/** Сглаженная высота между узлами: кубический B-сплайн. */
export function sampleGrid(grid, n, x, y) {
    const cx = Math.min(n - 1.001, Math.max(0, x));
    const cy = Math.min(n - 1.001, Math.max(0, y));
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    const u = cx - ix;
    const v = cy - iy;
    let sum = 0;
    for (let q = -1; q <= 2; q += 1) {
        const row = Math.min(n - 1, Math.max(0, iy + q)) * n;
        const wy = weight(q, v);
        for (let p = -1; p <= 2; p += 1) sum += grid[row + Math.min(n - 1, Math.max(0, ix + p))] * weight(p, u) * wy;
    }
    return sum;
}

function weight(k, t) {
    if (k === -1) return ((1 - t) ** 3) / 6;
    if (k === 0) return (3 * t * t * t - 6 * t * t + 4) / 6;
    if (k === 1) return (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6;
    return (t * t * t) / 6;
}

/** Среднее по квадрату со стороной 2r+1. */
export function blurGrid(src, n, r) {
    const pass = (from, stride, line) => {
        const to = new Float32Array(from.length);
        for (let l = 0; l < n; l += 1) {
            let sum = 0;
            const at = (i) => from[l * line + Math.min(n - 1, Math.max(0, i)) * stride];
            for (let i = -r; i <= r; i += 1) sum += at(i);
            for (let i = 0; i < n; i += 1) {
                to[l * line + i * stride] = sum / (2 * r + 1);
                sum += at(i + r + 1) - at(i - r);
            }
        }
        return to;
    };
    return pass(pass(src, 1, n), n, 1);
}
