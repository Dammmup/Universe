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

/** Насколько заметна пропажа каждой вершины: больше единицы — нужна. steep — у листа есть отвесы. */
function lossOf(geometry, [n, m], block, eye, { gap, bend, fine }, steep) {
    const w = n + 1;
    const pos = geometry.attributes.position.array;
    // Излом нормали и разница прочих меток меряются одной мерой
    const marks = Object.entries(geometry.attributes).filter(([k]) => k !== 'position').map(([, a]) => [a.array, a.itemSize]);
    const loss = new Float32Array(w * (m + 1));
    const own = (v, a, b) => {
        const [ax, ay, az] = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]];
        const [bx, by, bz] = [pos[b * 3] - ax, steep ? pos[b * 3 + 1] - ay : 0, pos[b * 3 + 2] - az];
        const [vx, vy, vz] = [pos[v * 3] - ax, steep ? pos[v * 3 + 1] - ay : 0, pos[v * 3 + 2] - az];
        const long = Math.hypot(bx, by, bz) || 1e-6;
        const t = Math.min(1, Math.max(0, (vx * bx + vy * by + vz * bz) / (long * long)));
        // У земли сдвиг виден по высоте, у отвеса — в любую сторону
        const shift = steep ? Math.hypot(vx - bx * t, vy - by * t, vz - bz * t) : Math.abs(pos[v * 3 + 1] - ay * (1 - t) - pos[b * 3 + 1] * t);
        const away = Math.max(2, Math.hypot(pos[v * 3] - eye[0], pos[v * 3 + 1] - eye[1], pos[v * 3 + 2] - eye[2]));
        let turn = 0;
        marks.forEach(([list, size]) => {
            let sum = 0;
            for (let k = 0; k < size; k += 1) sum += (list[v * size + k] - list[a * size + k] * (1 - t) - list[b * size + k] * t) ** 2;
            turn = Math.max(turn, sum);
        });
        return Math.max(
            shift / (away * gap),
            (Math.sqrt(turn) / bend) * Math.min(1, long / (away * fine)),
        );
    };
    const pass = (v, x, y) => { if (x >= 0 && y >= 0 && x <= n && y <= m) loss[y * w + x] = Math.max(loss[y * w + x], loss[v]); };
    for (let s = 2; s <= block; s *= 2) {
        const h = s / 2;
        // Середины сторон клетки: зависят от центров двух соседних клеток
        for (let y = 0; y <= m; y += s) {
            for (let x = h; x < n; x += s) {
                const v = y * w + x;
                loss[v] = Math.max(loss[v], own(v, v - h, v + h)); pass(v, x, y - h); pass(v, x, y + h);
            }
        }
        for (let y = h; y < m; y += s) {
            for (let x = 0; x <= n; x += s) {
                const v = y * w + x;
                loss[v] = Math.max(loss[v], own(v, v - h * w, v + h * w)); pass(v, x - h, y); pass(v, x + h, y);
            }
        }
        // Центры: делят диагональ, а она чередуется, как клетки доски
        for (let y = h; y < m; y += s) {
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
 * делится на крупные клетки — ту же. eye — откуда смотрят. Лист с отвесами
 * (фронт ледника) говорит свою сетку сам: geometry.userData.sheet = [вдоль, поперёк].
 */
export function thinGrid(geometry, eye, measure = TERRAIN.high) {
    // У городов земля вылеплена иначе, не из PlaneGeometry, — её не трогаем
    const { sheet } = geometry.userData;
    const { widthSegments = 0, heightSegments = 0 } = geometry.parameters ?? {};
    const [n, m] = sheet ?? [widthSegments, heightSegments];
    let block = 1;
    while (block < BLOCK && n % (block * 2) === 0 && m % (block * 2) === 0) block *= 2;
    if (!n || block < 4 || (!sheet && n !== m) || geometry.attributes.position.count !== (n + 1) * (m + 1)) return geometry;
    const w = n + 1;
    const loss = lossOf(geometry, [n, m], block, eye, measure, Boolean(sheet));
    // Лицом туда же, куда смотрел первый треугольник сетки
    const [[ax0, ay0], [bx0, by0], [cx0, cy0]] = [0, 1, 2].map((k) => { const v = geometry.index.getX(k); return [v % w, Math.floor(v / w)]; });
    const face = (bx0 - ax0) * (cy0 - ay0) - (by0 - ay0) * (cx0 - ax0) < 0;
    const index = [];
    /** Треугольник с длинной стороной a–b и прямым углом в c. */
    const cut = (ax, ay, bx, by, cx, cy) => {
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        if (Number.isInteger(mx) && Number.isInteger(my) && loss[my * w + mx] > 1) {
            cut(cx, cy, ax, ay, mx, my);
            cut(bx, by, cx, cy, mx, my);
            return;
        }
        const up = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0 === face;
        index.push(ay * w + ax, up ? by * w + bx : cy * w + cx, up ? cy * w + cx : by * w + bx);
    };
    for (let y = 0; y < m; y += block) {
        for (let x = 0; x < n; x += block) {
            const [l, r] = ((x + y) / block) % 2 ? [x + block, x] : [x, x + block];
            cut(l, y, r, y + block, r, y);
            cut(r, y + block, l, y, l, y + block);
        }
    }
    // Оставшиеся вершины — подряд
    const place = new Int32Array(w * (m + 1)).fill(-1);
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
