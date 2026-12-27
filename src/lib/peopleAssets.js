import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { modelStore } from './modelStore';
import { readSolids } from './solids';

/**
 * Люди из public/models/crowd (scripts/build-people.mjs): каждый — одна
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

/** Копии человека: для середины сцены, для полусотни пикселей и для дали, теней и отражений. */
export const LEVELS = ['lo', 'mini', 'dot'];

const stores = new Map();
const storeOf = (who) => {
    if (!stores.has(who)) {
        stores.set(who, modelStore(`crowd/${who}`, 'Люди города не загрузились', (buffer) => {
            const parts = readSolids(buffer);
            return { ...Object.fromEntries(LEVELS.map((k) => [k, gather(parts.filter((p) => p.level === k))])), neck: parts.find((p) => p.neck)?.neck };
        })[0]);
    }
    return stores.get(who);
};

/** Все названные люди: { кто: { lo, mini, dot, neck } }. */
export const requestPeople = (list) => Promise.all(list.map(async (who) => [who, await storeOf(who)()])).then(Object.fromEntries);

/** Люди города или null, пока едут; ошибку ловит SceneBoundary. names — имена через пробел. */
export function usePeople(names) {
    const [state, setState] = useState({ names: null, value: null, error: null });
    useEffect(() => {
        let alive = true;
        requestPeople(names.split(' ')).then((value) => { if (alive) setState({ names, value, error: null }); }, (error) => { if (alive) setState({ names, value: null, error }); });
        return () => { alive = false; };
    }, [names]);
    if (state.error) throw state.error;
    return state.names === names ? state.value : null;
}

/** Жребий человека: от него брюки, зонт и волосы. old — волосы седые. */
export const lotOf = (rand, old = false) => (old ? (Math.floor(rand() * 7) + 0.91 + rand() * 0.08) / 7 : rand());

/** Кто попадётся: { suit: 3, hood: 1 } — костюмов втрое больше. */
export function pickWho(shares, u) {
    const list = Object.entries(shares);
    let left = u * list.reduce((s, [, n]) => s + n, 0);
    return list.find(([, n]) => { left -= n; return left < 0; })?.[0] ?? list[0][0];
}
