/**
 * Чтение public/models/human.bin (пишет scripts/build-human.mjs).
 * В начале — длина и JSON-описание частей, дальше числа подряд.
 */
export function readHuman(buffer) {
    const length = new DataView(buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
    const base = 4 + length;
    const parts = {};
    Object.entries(header.parts).forEach(([name, p]) => {
        const raw = new Int16Array(buffer, base + p.position, p.vertices * 3);
        const position = new Float32Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) position[i] = raw[i] * header.scale;
        const bytes = (at) => Float32Array.from(new Uint8Array(buffer, base + at, p.vertices), (v) => v / 255);
        parts[name] = {
            position,
            faces: new Uint16Array(buffer, base + p.index, p.faces * 4),
            uv: Float32Array.from(new Uint16Array(buffer, base + p.uv, p.uvs * 2), (v, i) => p.uvAt[i % 2] + (v / 65535) * p.uvSize[i % 2]),
            uvFaces: new Uint16Array(buffer, base + p.uvIndex, p.faces * 4),
            ...(p.sky === undefined ? {} : { sky: bytes(p.sky), thin: bytes(p.thin) }),
        };
    });
    return { parts, eye: header.eye };
}
