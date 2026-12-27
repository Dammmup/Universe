/** Поля, где на каждую вершину записаны байты 0…255: в модели клетки — по одному, у зверей — по четыре. */
const BYTES = { paint: 1, run: 1, tint: 4, rig: 4, comb: 4 };

/**
 * Чтение вылепленных тел (public/models/skeleton.bin, organs.bin), которые
 * пишет scripts/pack.mjs. Возвращает части с готовыми массивами; геометрию
 * three собирает вызывающий.
 */
export function readSolids(buffer) {
    const length = new DataView(buffer).getUint32(0, true);
    const { scale, parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
    const base = 4 + length;
    return parts.map((p) => {
        const packed = new Int16Array(buffer, base + p.position, p.vertices * 3);
        const position = new Float32Array(packed.length);
        for (let i = 0; i < packed.length; i += 1) position[i] = packed[i] * scale;
        const four = new Int8Array(buffer, base + p.normal, p.vertices * 4);
        const open = new Uint8Array(buffer, base + p.normal, p.vertices * 4);
        const normal = new Float32Array(p.vertices * 3);
        const sky = new Float32Array(p.vertices);
        for (let i = 0; i < p.vertices; i += 1) {
            for (let c = 0; c < 3; c += 1) normal[i * 3 + c] = four[i * 4 + c] / 127;
            sky[i] = open[i * 4 + 3] / 255;
        }
        const bytes = Object.fromEntries(Object.entries(BYTES).filter(([k]) => typeof p[k] === 'number').map(([k, size]) => [k, Float32Array.from(new Uint8Array(buffer, base + p[k], p.vertices * size), (v) => v / 255)]));
        const Index = p.vertices > 65535 ? Uint32Array : Uint16Array;
        return { ...p, ...bytes, position, normal, sky, index: new Index(buffer, base + p.index, p.indices).slice() };
    });
}
