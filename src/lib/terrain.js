import * as THREE from 'three';

/**
 * Земля по делу: из ровной сетки остаются только те вершины, без которых
 * рельеф с места зрителя выглядел бы иначе. На плоском — крупные треугольники,
 * на гребнях, берегах и вблизи — вся сетка. Вдали клетка сетки мельче пикселя,
 * и видеокарта красила бы один пиксель по нескольку раз.
 *
 * Разбиение — прямоугольными треугольниками, каждый делится пополам по длинной
 * стороне. Вершина тянет за собой всех, от кого зависит, поэтому щелей нет.
 */

/** Крупнейшая клетка, в узлах исходной сетки. */
const BLOCK = 32;

/** Чего не видно: gap — сдвиг по высоте и fine — мелочь, в долях расстояния; bend — излом света. */
export const TERRAIN = {
    high: { gap: 0.0011, bend: 0.07, fine: 0.022 },
    low: { gap: 0.0024, bend: 0.13, fine: 0.045 },
};

/** Насколько заметна пропажа каждой вершины: больше единицы — нужна. */
function lossOf(geometry, w, block, eye, { gap, bend, fine }) {
    const pos = geometry.attributes.position.array;
    // Излом нормали и разница прочих меток меряются одной мерой
    const marks = Object.entries(geometry.attributes).filter(([k]) => k !== 'position').map(([, a]) => [a.array, a.itemSize]);
    const loss = new Float32Array(w * w);
    const own = (v, a, b) => {
        const [ax, az] = [pos[a * 3], pos[a * 3 + 2]];
        const [bx, bz] = [pos[b * 3] - ax, pos[b * 3 + 2] - az];
        const long = Math.hypot(bx, bz) || 1e-6;
        const t = Math.min(1, Math.max(0, ((pos[v * 3] - ax) * bx + (pos[v * 3 + 2] - az) * bz) / (long * long)));
        const away = Math.max(2, Math.hypot(pos[v * 3] - eye[0], pos[v * 3 + 1] - eye[1], pos[v * 3 + 2] - eye[2]));
        let turn = 0;
        marks.forEach(([list, size]) => {
            let sum = 0;
            for (let k = 0; k < size; k += 1) sum += (list[v * size + k] - list[a * size + k] * (1 - t) - list[b * size + k] * t) ** 2;
            turn = Math.max(turn, sum);
        });
        return Math.max(
            Math.abs(pos[v * 3 + 1] - pos[a * 3 + 1] * (1 - t) - pos[b * 3 + 1] * t) / (away * gap),
            (Math.sqrt(turn) / bend) * Math.min(1, long / (away * fine)),
        );
    };
    const n = w - 1;
    const pass = (v, x, y) => { if (x >= 0 && y >= 0 && x <= n && y <= n) loss[y * w + x] = Math.max(loss[y * w + x], loss[v]); };
    for (let s = 2; s <= block; s *= 2) {
        const h = s / 2;
        // Середины сторон клетки: зависят от центров двух соседних клеток
        for (let y = 0; y <= n; y += s) {
            for (let x = h; x < n; x += s) {
                const v = y * w + x;
                loss[v] = Math.max(loss[v], own(v, v - h, v + h)); pass(v, x, y - h); pass(v, x, y + h);
                const u = x * w + y;
                loss[u] = Math.max(loss[u], own(u, u - h * w, u + h * w)); pass(u, y - h, x); pass(u, y + h, x);
            }
        }
        // Центры: делят диагональ, а она чередуется, как клетки доски
        for (let y = h; y < n; y += s) {
            for (let x = h; x < n; x += s) {
                const v = y * w + x;
                const k = ((x - h) / s + (y - h) / s) % 2 ? -1 : 1;
                loss[v] = Math.max(loss[v], own(v, v - h * w - h * k, v + h * w + h * k));
                if (s < block) { pass(v, x + h * k, y - h); pass(v, x - h * k, y + h); }
            }
        }
    }
    return loss;
}

/**
 * Прореживает землю, вылепленную из PlaneGeometry с квадратной сеткой: порядок
 * вершин прежний, строка за строкой. Возвращает новую форму; если сетка не
 * делится на крупные клетки — ту же. eye — откуда смотрят.
 */
export function thinGrid(geometry, eye, measure = TERRAIN.high) {
    // У городов земля вылеплена иначе, не из PlaneGeometry, — её не трогаем
    const { widthSegments: n = 0, heightSegments } = geometry.parameters ?? {};
    let block = 1;
    while (block < BLOCK && n % (block * 2) === 0) block *= 2;
    if (!n || block < 4 || n !== heightSegments || geometry.attributes.position.count !== (n + 1) ** 2) return geometry;
    const w = n + 1;
    const loss = lossOf(geometry, w, block, eye, measure);
    const index = [];
    /** Треугольник с длинной стороной a–b и прямым углом в c. */
    const cut = (ax, ay, bx, by, cx, cy) => {
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        if (Number.isInteger(mx) && Number.isInteger(my) && loss[my * w + mx] > 1) {
            cut(cx, cy, ax, ay, mx, my);
            cut(bx, by, cx, cy, mx, my);
            return;
        }
        const up = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0;
        index.push(ay * w + ax, up ? by * w + bx : cy * w + cx, up ? cy * w + cx : by * w + bx);
    };
    for (let y = 0; y < n; y += block) {
        for (let x = 0; x < n; x += block) {
            const [l, r] = ((x + y) / block) % 2 ? [x + block, x] : [x, x + block];
            cut(l, y, r, y + block, r, y);
            cut(r, y + block, l, y, l, y + block);
        }
    }
    // Оставшиеся вершины — подряд
    const place = new Int32Array(w * w).fill(-1);
    const kept = [];
    const list = index.map((v) => { if (place[v] < 0) { place[v] = kept.length; kept.push(v); } return place[v]; });
    const out = new THREE.BufferGeometry();
    Object.entries(geometry.attributes).forEach(([name, a]) => {
        const array = new a.array.constructor(kept.length * a.itemSize);
        kept.forEach((v, i) => { for (let k = 0; k < a.itemSize; k += 1) array[i * a.itemSize + k] = a.array[v * a.itemSize + k]; });
        out.setAttribute(name, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
    });
    out.setIndex(list);
    return out;
}
