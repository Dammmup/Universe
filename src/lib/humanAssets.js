import { useEffect, useState } from 'react';
import * as THREE from 'three';

/**
 * Геометрия тела на всю жизнь страницы: собирается один раз в воркере
 * (lib/human.worker.js), повторные приходы на слой мгновенны. Освобождать её
 * при уходе со слоя не надо — сцена освобождает только свои материалы.
 */
let worker = null;
const waiting = {};
const pending = {};
const ready = {};

const NAMES = { sky: 'aSky', thin: 'aThin', flex: 'aFlex', tissue: 'aTissue', part: 'aPart', tooth: 'aTooth', run: 'aRun', tag: 'aTag' };
function geometryOf(data) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
    if (data.uv) g.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2));
    Object.entries(NAMES).forEach(([k, name]) => { if (data[k]) g.setAttribute(name, new THREE.BufferAttribute(data[k], k === 'flex' ? 4 : 1)); });
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    g.computeBoundingSphere();
    return g;
}

const DRESS = {
    skin(raw) {
        const body = geometryOf(raw.body);
        const hair = new THREE.BufferGeometry();
        ['position', 'normal', 'uv'].forEach((k) => hair.setAttribute(k, body.getAttribute(k)));
        hair.setIndex(new THREE.BufferAttribute(raw.hair, 1));
        hair.boundingSphere = body.boundingSphere;
        return { body, hair, shorts: geometryOf(raw.shorts), lashes: geometryOf(raw.lashes), eye: raw.eye, mini: raw.mini && DRESS.skin(raw.mini) };
    },
    async deep(raw) {
        const loader = new THREE.TextureLoader();
        const [map, normalMap] = await Promise.all(['muscle', 'muscle-normal'].map((n) => loader.loadAsync(`/textures/body/${n}.webp`)));
        map.colorSpace = THREE.SRGBColorSpace;
        [map, normalMap].forEach((t) => { t.anisotropy = 8; });
        const { bones, muscle, ...rest } = raw;
        return {
            map, normalMap, muscle: geometryOf(muscle),
            bones: Object.fromEntries(Object.entries(bones).map(([k, v]) => [k, geometryOf(v)])),
            ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, geometryOf(v)])),
        };
    },
};

function ask(what) {
    pending[what] ??= new Promise((resolve, reject) => {
        if (!worker) {
            worker = new Worker(new URL('./human.worker.js', import.meta.url), { type: 'module' });
            worker.onmessage = ({ data }) => waiting[data.what]?.(data);
            worker.onerror = () => Object.keys(waiting).forEach((k) => waiting[k]({ what: k, error: 'поток сборки тела остановился' }));
        }
        waiting[what] = ({ result, error }) => {
            delete waiting[what];
            if (error) reject(new Error(`Тело не загрузилось — ${error}`));
            else Promise.resolve(DRESS[what](result)).then(resolve, reject);
        };
        worker.postMessage({ what });
    }).then((value) => { ready[what] = value; return value; }, (error) => {
        // Сеть могла оборваться: следующий приход попробует снова
        delete pending[what];
        throw error;
    });
    return pending[what];
}

/** Запускает сборку заранее — пока зритель ещё на планете. */
export function requestHuman() {
    return ask('skin').then(() => ask('deep')).catch(() => {});
}

/**
 * Часть тела или null, пока она собирается. Если собрать не вышло, ошибка
 * выбрасывается при отрисовке: её ловит SceneBoundary и предлагает повторить.
 */
export function useHuman(what) {
    const [state, setState] = useState(() => ({ value: ready[what] ?? null, error: null }));
    useEffect(() => {
        let alive = true;
        ask(what).then((value) => { if (alive) setState({ value, error: null }); }, (error) => { if (alive) setState({ value: null, error }); });
        return () => { alive = false; };
    }, [what]);
    if (state.error) throw state.error;
    return state.value;
}
