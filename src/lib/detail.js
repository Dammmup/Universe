import * as THREE from 'three';

/**
 * Подробность по месту: что мелко на экране, лепится проще, а что за краем
 * кадра, не рисуется вовсе. Второе three умеет сам, если сетка нарезана.
 */

const P = new THREE.Vector3();

/** Границы n равных по населённости полос: сетки земли гуще у зрителя. */
function bands(values, n) {
    const sorted = Float32Array.from(values).sort();
    return Array.from({ length: n - 1 }, (_, i) => sorted[Math.floor(((i + 1) * sorted.length) / n)]);
}
const bandOf = (edges, v) => { let k = 0; while (k < edges.length && v >= edges[k]) k += 1; return k; };

/**
 * Режет землю на n × n плиток. Вершины у плиток общие, свой только список
 * треугольников, поэтому швов нет и память почти не растёт. pad — запас шара;
 * lift — атрибут с высотой, на которую шейдер может поднять вершину.
 */
export function tilesOf(geometry, { n = 4, pad = 0.5, lift } = {}) {
    const pos = geometry.attributes.position; const rise = geometry.attributes[lift];
    const index = geometry.index?.array ?? Uint32Array.from({ length: pos.count }, (_, i) => i);
    const count = index.length / 3;
    const mid = (f, c) => (pos.array[index[f * 3] * 3 + c] + pos.array[index[f * 3 + 1] * 3 + c] + pos.array[index[f * 3 + 2] * 3 + c]) / 3;
    const step = Math.max(1, Math.floor(count / 4000));
    const sample = (c) => bands(Array.from({ length: Math.floor(count / step) }, (_, i) => mid(i * step, c)), n);
    const [ex, ez] = [sample(0), sample(2)];
    const home = new Uint8Array(count);
    const sizes = new Uint32Array(n * n);
    for (let f = 0; f < count; f += 1) { home[f] = bandOf(ex, mid(f, 0)) * n + bandOf(ez, mid(f, 2)); sizes[home[f]] += 1; }
    const own = Array.from(sizes, (size) => new (pos.count > 65535 ? Uint32Array : Uint16Array)(size * 3));
    const at = new Uint32Array(n * n);
    for (let f = 0; f < count; f += 1) {
        const t = home[f];
        for (let k = 0; k < 3; k += 1) { own[t][at[t]] = index[f * 3 + k]; at[t] += 1; }
    }
    return own.filter((list) => list.length).map((list) => {
        const tile = new THREE.BufferGeometry();
        Object.entries(geometry.attributes).forEach(([name, a]) => tile.setAttribute(name, a));
        tile.setIndex(new THREE.BufferAttribute(list, 1));
        const box = new THREE.Box3();
        list.forEach((v) => { box.expandByPoint(P.fromBufferAttribute(pos, v)); if (rise) { P.y += rise.getX(v); box.expandByPoint(P); } });
        tile.boundingBox = box;
        tile.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        tile.boundingSphere.radius += pad;
        return tile;
    });
}

/** Доля высоты кадра, с которой предмету нужна полная форма. */
export const DETAIL = { high: 0.05, low: 0.09 };

/**
 * Делит набор на близких и далёких: [полная форма, простая]. eye — откуда
 * смотрят, radius — радиус формы, tan — тангенс половины угла объектива.
 */
export function byDetail(items, eye, radius, share, tan = 0.42) {
    const close = []; const far = [];
    items.forEach((it) => {
        const size = Math.max(...(it.s ?? [1, 1, 1]), ...(it.s2 ?? [0])) * radius;
        const away = Math.max(0.5, Math.hypot(it.p[0] - eye[0], it.p[1] - eye[1], it.p[2] - eye[2]));
        (size / (away * tan) > share ? close : far).push(it);
    });
    return [close, far];
}
