import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise2 } from './noise';

/**
 * Лепка животных из комков (blob) и вытянутых капсул (limb). Цвет лежит в
 * вершинах, с неровностью шерсти. done() склеивает всё в одну форму.
 */
export function sculptor(fine = 1) {
    const parts = [];
    const add = (geo, color) => {
        const g = geo.index ? geo.toNonIndexed() : geo;
        g.deleteAttribute('uv');
        const c = new THREE.Color(color);
        const pos = g.attributes.position;
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i += 1) {
            // Шерсть: неровный тон и тёмный низ
            const tone = 0.86 + noise2(pos.getX(i) * 9, pos.getY(i) * 9 + pos.getZ(i) * 7, 3) * 0.16;
            col.set([c.r * tone, c.g * tone, c.b * tone], i * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        parts.push(g);
    };
    const blob = (rx, ry, rz, x, y, z, color, lump = 0.05) => {
        // Глазу и чешуйке хватает восьмигранника: иначе спина каймана тяжелее леса
        const k = fine * Math.min(1, Math.max(0.45, Math.sqrt(Math.max(rx, ry, rz) / 0.16)));
        const g = new THREE.SphereGeometry(1, Math.round(18 * k), Math.round(14 * k));
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
            const [a, b, d] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
            const swell = 1 + noise2(a * 4 + x * 3, b * 4 + d * 4, 6) * lump;
            pos.setXYZ(i, a * rx * swell + x, b * ry * swell + y, d * rz * swell + z);
        }
        g.computeVertexNormals();
        add(g, color);
    };
    const limb = (from, to, r0, r1, color) => {
        const a = new THREE.Vector3(...from);
        const b = new THREE.Vector3(...to);
        const dir = b.clone().sub(a);
        const g = new THREE.CapsuleGeometry(1, 1, Math.max(2, Math.round(4 * fine)), Math.max(6, Math.round(9 * fine)));
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
            const t = Math.min(1, Math.max(0, pos.getY(i) + 0.5));
            const r = r0 + (r1 - r0) * t;
            const over = pos.getY(i) - Math.min(0.5, Math.max(-0.5, pos.getY(i)));
            pos.setXYZ(i, pos.getX(i) * r, (t - 0.5) * dir.length() + over * r, pos.getZ(i) * r);
        }
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
        g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        g.computeVertexNormals();
        add(g, color);
    };
    return { add, blob, limb, done: () => mergeGeometries(parts) };
}
