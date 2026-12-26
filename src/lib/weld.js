import * as THREE from 'three';

/**
 * Сшивка: формы собраны из отдельных треугольников, и у каждого свои три
 * вершины, хотя соседние совпадают до последнего бита. Видеокарта считает
 * каждую заново — а у листвы и толпы дорог именно счёт вершин. После сшивки
 * совпавшие хранятся один раз, картинка та же.
 */

/** Мельче — не стоит хлопот. */
const LEAST = 48;

/** Числа атрибута так, чтобы сравнивать их побитно. */
const bits = ({ array }) => (array.BYTES_PER_ELEMENT === 4 ? new Uint32Array(array.buffer, array.byteOffset, array.length) : array);

/** Чья это вершина: [номер первой такой же для каждой, сколько разных]. */
function twins(attributes, count) {
    const lists = attributes.map((a) => [bits(a), a.itemSize]);
    let size = 1024;
    while (size < count * 2) size *= 2;
    const table = new Int32Array(size).fill(-1);
    // Первые появления каждой вершины, по порядку
    const firsts = new Uint32Array(count);
    const own = new Uint32Array(count);
    let n = 0;
    for (let v = 0; v < count; v += 1) {
        let h = 0x811c9dc5;
        for (let l = 0; l < lists.length; l += 1) {
            const [list, step] = lists[l];
            for (let k = v * step; k < (v + 1) * step; k += 1) { h = Math.imul(h ^ list[k], 0x01000193); h ^= h >>> 15; }
        }
        let slot = h & (size - 1);
        for (;;) {
            const id = table[slot];
            if (id < 0) { table[slot] = n; firsts[n] = v; own[v] = n; n += 1; break; }
            const u = firsts[id];
            let same = true;
            for (let l = 0; same && l < lists.length; l += 1) {
                const [list, step] = lists[l];
                for (let k = 0; k < step; k += 1) if (list[u * step + k] !== list[v * step + k]) { same = false; break; }
            }
            if (same) { own[v] = id; break; }
            slot = (slot + 1) & (size - 1);
        }
    }
    return { own, firsts: firsts.subarray(0, n) };
}

/** Сшивает форму на месте. true — если стало меньше вершин. */
export function weld(geometry) {
    const { position } = geometry.attributes;
    if (geometry.index || !position || position.count < LEAST || Object.keys(geometry.morphAttributes).length) return false;
    // Свои у каждого экземпляра (краска машин, кожа прохожих) вершин не касаются
    const names = Object.keys(geometry.attributes).filter((k) => !geometry.attributes[k].isInstancedBufferAttribute);
    const list = names.map((k) => geometry.attributes[k]);
    if (list.some((a) => a.isInterleavedBufferAttribute || a.usage !== THREE.StaticDrawUsage || a.count !== position.count)) return false;
    const { own, firsts } = twins(list, position.count);
    if (firsts.length > position.count * 0.9) return false;
    // Если форму уже рисовали, прежние буферы надо вернуть видеокарте
    geometry.dispose();
    names.forEach((name, i) => {
        const { array, itemSize, normalized, gpuType } = list[i];
        const packed = new array.constructor(firsts.length * itemSize);
        for (let v = 0; v < firsts.length; v += 1) for (let k = 0; k < itemSize; k += 1) packed[v * itemSize + k] = array[firsts[v] * itemSize + k];
        const attribute = new list[i].constructor(packed, itemSize, normalized);
        attribute.gpuType = gpuType;
        geometry.setAttribute(name, attribute);
    });
    geometry.setIndex(new THREE.BufferAttribute(firsts.length > 65535 ? own : Uint16Array.from(own), 1));
    return true;
}

const seen = new WeakSet();

/** Сшивает всё, что стоит в сцене. Точкам и линиям это ни к чему. */
export function weldScene(scene) {
    scene.traverse((o) => {
        if (!o.isMesh || !o.geometry || seen.has(o.geometry)) return;
        seen.add(o.geometry);
        weld(o.geometry);
    });
}
