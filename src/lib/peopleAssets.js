import * as THREE from 'three';
import { modelStore } from './modelStore';
import { readSolids } from './solids';

/**
 * Люди из public/models/people.bin (scripts/build-people.mjs): каждый — одна
 * форма ростом в единицу, лицом к +x. Красит и двигает lib/shaders/people.js.
 */
export const gather = (parts) => {
    const count = parts.reduce((n, p) => n + p.vertices, 0); const length = parts.reduce((n, p) => n + p.indices, 0);
    const [position, normal] = [new Float32Array(count * 3), new Float32Array(count * 3)];
    const [tint, rig, sky] = [new Uint8Array(count * 4), new Uint8Array(count * 4), new Uint8Array(count)];
    const index = new (count > 65535 ? Uint32Array : Uint16Array)(length);
    let [v, f] = [0, 0]; const bytes = (list) => Uint8Array.from(list, (x) => Math.round(x * 255));
    parts.forEach((p) => {
        position.set(p.position, v * 3); normal.set(p.normal, v * 3);
        tint.set(bytes(p.tint), v * 4); rig.set(bytes(p.rig), v * 4); sky.set(bytes(p.sky), v);
        for (let i = 0; i < p.indices; i += 1) index[f + i] = p.index[i] + v;
        v += p.vertices; f += p.indices;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4, true)); g.setAttribute('aRig', new THREE.BufferAttribute(rig, 4, true)); g.setAttribute('aSky', new THREE.BufferAttribute(sky, 1, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
};

export const [requestPeople, usePeople] = modelStore('people', 'Люди города не загрузились', (buffer) => {
    const parts = readSolids(buffer);
    return Object.fromEntries([...new Set(parts.map((p) => p.who))].map((who) => {
        const mine = parts.filter((p) => p.who === who);
        return [who, { geometry: gather(mine), neck: mine.find((p) => p.neck)?.neck }];
    }));
});
