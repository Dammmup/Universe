import * as THREE from 'three';

/**
 * Раскладка места от ближнего к дальнему. Город слит в одну сетку, и дома в ней
 * лежат в том порядке, в каком их строили: дальние красились раньше ближних, и
 * половина самого дорогого шейдера пропадала под соседней стеной. Камера в
 * месте почти не ходит, поэтому порядок годится весь визит. Картинка та же.
 */

/** Поясов на удвоение расстояния: мельче — чаще рвутся соседние грани, и вершины считаются заново. */
const RINGS = 10;
const LAST = 160;

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const LOCAL = new THREE.Vector3();
const INVERSE = new THREE.Matrix4();

/** Отрезки, которые рисуются порознь (withLite, boldFirst в lib/detail.js), перемешивать нельзя. */
function cuts(geometry, count) {
    const { spans } = geometry.userData;
    const edges = new Set([0, count]);
    if (spans) Object.values(spans).forEach(([from, n]) => { edges.add(from); edges.add(from + n); });
    return [...edges].sort((a, b) => a - b);
}

/**
 * Ставит грани формы от ближних к eye (в её координатах) к дальним и отдаёт
 * среднее расстояние до того, что в ней видно крупнее всего. null — не тронута.
 */
export function frontFirst(geometry, eye) {
    const { position } = geometry.attributes;
    const whole = geometry.drawRange.start === 0 && geometry.drawRange.count === Infinity;
    if (!position || position.isInterleavedBufferAttribute || geometry.groups.length || !(whole || geometry.userData.spans)) return null;
    const index = geometry.index?.array; const p = position.array;
    const count = index ? index.length : position.count;
    const faces = Math.floor(count / 3);
    const ring = new Uint8Array(faces);
    let [far, weight] = [0, 0];
    for (let f = 0; f < faces; f += 1) {
        const [i, j, k] = index ? [index[f * 3] * 3, index[f * 3 + 1] * 3, index[f * 3 + 2] * 3] : [f * 9, f * 9 + 3, f * 9 + 6];
        A.fromArray(p, i); B.fromArray(p, j).sub(A); C.fromArray(p, k).sub(A);
        const away = Math.max(1, Math.hypot(A.x + (B.x + C.x) / 3 - eye.x, A.y + (B.y + C.y) / 3 - eye.y, A.z + (B.z + C.z) / 3 - eye.z));
        ring[f] = Math.min(LAST - 1, Math.floor(Math.log2(away) * RINGS));
        const size = B.cross(C).length() / (away * away);
        far += away * size; weight += size;
    }
    if (faces > 1) {
        const order = new (index?.constructor ?? (position.count > 65535 ? Uint32Array : Uint16Array))(count);
        const edges = cuts(geometry, count).map((v) => v / 3);
        for (let e = 1; e < edges.length; e += 1) {
            const at = new Uint32Array(LAST + 1);
            for (let f = edges[e - 1]; f < edges[e]; f += 1) at[ring[f] + 1] += 1;
            for (let r = 1; r <= LAST; r += 1) at[r] += at[r - 1];
            for (let f = edges[e - 1]; f < edges[e]; f += 1) {
                const to = (edges[e - 1] + at[ring[f]]) * 3; at[ring[f]] += 1;
                for (let k = 0; k < 3; k += 1) order[to + k] = index ? index[f * 3 + k] : f * 3 + k;
            }
        }
        geometry.setIndex(new THREE.BufferAttribute(order, 1));
    }
    return weight ? far / weight : null;
}

/** Форма → на каком она расстоянии: одну форму могут рисовать две сетки (Breakable). */
const laid = new WeakMap();
const done = new WeakSet();

/**
 * Раскладывает сцену для глаза eye. Наборы (InstancedSet) уже стоят в очереди по
 * расстоянию, долями единицы, — сетки встают в ту же очередь. У кого своя, того
 * не трогаем; прозрачное three и так ведёт от дальнего к ближнему.
 */
export function layScene(scene, eye) {
    scene.updateMatrixWorld();
    scene.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || done.has(o) || !o.geometry || Array.isArray(o.material)) return;
        done.add(o);
        const { transparent, depthWrite, depthTest } = o.material;
        if (transparent || !depthWrite || !depthTest) return;
        if (!laid.has(o.geometry)) laid.set(o.geometry, frontFirst(o.geometry, LOCAL.copy(eye).applyMatrix4(INVERSE.copy(o.matrixWorld).invert())));
        const away = laid.get(o.geometry);
        if (away !== null && o.renderOrder === 0) o.renderOrder = Math.min(1, (away * o.matrixWorld.getMaxScaleOnAxis()) / 1000);
    });
}
