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
 * Форма с простым двойником: сама она — для глаз, а тень и отражение рисуются
 * двойником. Оба лежат в одних буферах подряд, рисуется то один отрезок, то
 * другой (InstancedSet в kit.jsx). Обе формы — без index, с теми же атрибутами.
 */
export function withLite(full, lite) {
    const geometry = new THREE.BufferGeometry();
    Object.entries(full.attributes).forEach(([name, a]) => {
        const b = lite.attributes[name];
        const array = new a.array.constructor(a.array.length + b.array.length);
        array.set(a.array);
        array.set(b.array, a.array.length);
        geometry.setAttribute(name, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
    });
    const [n, m] = [full, lite].map((g) => g.attributes.position.count);
    geometry.userData.spans = { full: [0, n], lite: [n, m] };
    geometry.setDrawRange(0, n);
    return geometry;
}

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

/**
 * Делит набор на несколько поясов: в каждом те, кто с места eye виден не дальше
 * очередной границы edges, за последней — все прочие. Мерка — метры на единицу
 * роста: деревце вдвое ниже уходит в следующий пояс вдвое раньше.
 */
export function byAway(items, eye, edges) {
    const belts = [...edges, Infinity].map(() => []);
    items.forEach((it) => {
        const away = Math.hypot(it.p[0] - eye[0], it.p[1] - eye[1], it.p[2] - eye[2]) / Math.max(...(it.s ?? [1]));
        belts[bandOf(edges, away)].push(it);
    });
    return belts;
}

/**
 * Лепка с мелочью: тень рисуется только с граней, которые с места eye не мельче
 * size (доля расстояния), — прочие в карте теней тоньше её точки. Грани
 * переставлены от крупных к мелким, поэтому тени хватает первых. Форма без index.
 */
export function boldFirst(geometry, eye, size) {
    const p = geometry.attributes.position.array;
    const count = p.length / 9;
    const seen = new Float32Array(count);
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let f = 0; f < count; f += 1) {
        const i = f * 9;
        a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6);
        const away = Math.max(1, Math.hypot(a.x - eye[0], a.y - eye[1], a.z - eye[2]));
        seen[f] = Math.sqrt(b.sub(a).cross(c.sub(a)).length() / 2) / away;
    }
    const order = Uint32Array.from({ length: count }, (_, f) => f).sort((f, g) => seen[g] - seen[f]);
    Object.values(geometry.attributes).forEach((attribute) => {
        const from = attribute.array.slice(); const step = attribute.itemSize * 3;
        order.forEach((f, at) => attribute.array.set(from.subarray(f * step, f * step + step), at * step));
    });
    geometry.userData.spans = { full: [0, count * 3], lite: [0, seen.filter((v) => v >= size).length * 3] };
    return geometry;
}

/** Обработчики меша, у формы которого есть короткий отрезок для тени (boldFirst, withLite). */
export const spanned = (geometry) => ({
    onBeforeRender() { geometry.setDrawRange(...geometry.userData.spans.full); },
    onBeforeShadow() { geometry.setDrawRange(...geometry.userData.spans.lite); },
});
