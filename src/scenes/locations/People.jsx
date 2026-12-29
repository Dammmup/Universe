import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { dressed } from '../../lib/cityForms';
import { createWatch, ECHOED, shadowLight, SHOWN, sortOut } from '../../lib/inView';
import { LEVELS, usePeople } from '../../lib/peopleAssets';
import { createPeople } from '../../lib/shaders/people';
import { createShadeMaterial } from '../../lib/shaders/street';
import { Waiting } from '../effects/Loading';

/**
 * Люди города. Тела вылеплены заранее (scripts/people.mjs), одежду красит и
 * шагом ведёт lib/shaders/people.js; здесь — кто где стоит и кто близко.
 */

/** Халат не развевается широким шагом и не бывает в полоску. */
const ROBE = { print: false, stride: 0.62 };
const LONG = { print: false, stride: 0.82 };
const PLAIN = { print: false };
const SUIT = { print: false, match: true };
const HOW = {
    kandura: ROBE, abaya: ROBE, galabeya: ROBE, hijab: ROBE, sari: ROBE, saribrolly: ROBE, kurta: LONG, smock: { ...LONG, match: true },
    coat: LONG, ladycoat: LONG, ladybrolly: LONG, suit: SUIT, guard: SUIT, brolly: SUIT, hood: PLAIN, kid: PLAIN, kidbrolly: PLAIN, sit: PLAIN, ladysit: PLAIN, docker: PLAIN, squat: PLAIN, ladysquat: PLAIN, swim: { print: false, stroke: true },
};

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const E = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

/** До скольких метров стоит средняя копия; в лёгком режиме ближе. */
const NEAR = 19;
const NEAR_LOW = 9;
/** Дальше — самая простая: человек ниже сорока пикселей. */
const FAR = 48;
/** Наборов на вид: копии для кадра и за ними — набор отражения и теней. */
const ECHO = LEVELS.length;
const ROW = ECHO + 1;
/** Шаг в долях роста: столько проходит человек, пока одна нога сменяет другую. */
const STEP = 0.43;

/**
 * people — [{ who, skin, coat, seed, size }], place(человек, i, время, at)
 * кладёт в at: x, y, z, turn, gait — сколько метров пройдено (меньше нуля —
 * стоит), here — доля роста (ноль прячет), stoop — наклон вперёд, coat — если
 * одежда сейчас другого цвета, tall — какой доли роста тень (сидящий ниже). city — свет города (см. createPeople), dull —
 * доля чёрных зонтов. near — до скольких метров стоит средняя копия.
 *
 * Человека рисуем только в тех проходах, где он виден (lib/inView.js): кадру —
 * копия по расстоянию, а отражению и теням — отдельный набор из самых простых.
 * cast — тень-пластинка для лёгкого режима: { away, long, wide } в долях роста.
 */
export function Crowd({ env, city, low, people, place, near: reach = NEAR, dull, cast }) {
    const near = low ? NEAR_LOW : reach;
    const names = useMemo(() => [...new Set(people.map((p) => p.who))].sort().join(' '), [people]);
    const models = usePeople(names);
    const rig = useMemo(() => {
        const kinds = names.split(' ');
        if (!models || kinds.some((who) => !models[who])) return null;
        const sets = kinds.map((who) => {
            const count = people.filter((p) => p.who === who).length;
            const wear = (level) => dressed(models[who][level], count, ['aLook', 'aCoat']);
            return { who, count, ...createPeople(env, { neck: models[who].neck, city, dull, ...HOW[who] }), levels: [...LEVELS, ...(low ? [] : ['dot'])].map(wear) };
        });
        const n = people.length;
        return {
            sets, of: people.map((p) => kinds.indexOf(p.who)), steps: people.map((p) => STEP * (HOW[p.who]?.stride ?? 1) * p.size), watch: createWatch(),
            mask: new Uint8Array(n), level: new Uint8Array(n), place: new Float32Array(n * 16), look: new Float32Array(n * 4), coat: new Float32Array(n * 4),
        };
    }, [city, dull, env, low, models, names, people]);
    const plate = useMemo(() => (low && cast ? { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() } : null), [cast, low]);
    useEffect(() => () => rig?.sets.forEach(({ material, shadow, levels }) => { material.dispose(); shadow.dispose(); levels.forEach((g) => g.dispose()); }), [rig]);
    useEffect(() => () => { if (plate) { plate.geometry.dispose(); plate.material.dispose(); } }, [plate]);
    const refs = useRef([]);
    const plates = useRef();
    const at = useRef({});
    const sun = useRef(null);
    useFrame(({ clock, camera, scene }) => {
        if (!rig) return;
        if (!low && !sun.current?.parent) sun.current = shadowLight(scene);
        const meshes = refs.current;
        const { watch, mask, level, of, steps } = rig;
        watch.aim(camera, low ? null : sun.current);
        let shown = 0;
        people.forEach((p, i) => {
            const o = Object.assign(at.current, { x: 0, y: 0, z: 0, turn: 0, gait: -1, here: 1, stoop: 0, tall: 1, coat: p.coat });
            place(p, i, clock.elapsedTime, o);
            const size = p.size * o.here;
            mask[i] = o.here < 0.02 ? 0 : watch.passes(o.x, o.y + size * 0.6, o.z, size * 0.8, size * 1.25);
            if (!mask[i]) return;
            P.set(o.x, o.y, o.z);
            const far = camera.position.distanceTo(P);
            level[i] = (far > near) + (far > FAR);
            M.compose(P, Q.setFromEuler(E.set(0, o.turn, -o.stoop, 'YXZ')), S.setScalar(size)).toArray(rig.place, i * 16);
            p.skin.toArray(rig.look, i * 4); rig.look[i * 4 + 3] = o.gait < 0 ? -1 : ((o.gait / steps[i]) * Math.PI) % (Math.PI * 2);
            o.coat.toArray(rig.coat, i * 4); rig.coat[i * 4 + 3] = p.seed;
            if (!plate) return;
            P.y += 0.025;
            plates.current.setMatrixAt(shown, M.compose(P, Q.setFromAxisAngle(UP, cast.away), S.set(size * o.tall * cast.long, 1, size * cast.wide)));
            shown += 1;
        });
        const put = (mesh, slot, i) => {
            const { aLook, aCoat } = mesh.geometry.attributes;
            for (let k = 0; k < 16; k += 1) mesh.instanceMatrix.array[slot * 16 + k] = rig.place[i * 16 + k];
            for (let k = 0; k < 4; k += 1) { aLook.array[slot * 4 + k] = rig.look[i * 4 + k]; aCoat.array[slot * 4 + k] = rig.coat[i * 4 + k]; }
        };
        sortOut(meshes, mask, { show: (i) => meshes[of[i] * ROW + level[i]], echo: (i) => meshes[of[i] * ROW + ECHO], put });
        if (plate) { plates.current.count = shown; plates.current.instanceMatrix.needsUpdate = true; }
    });
    if (!rig) return <Waiting />;
    return (
        <>
            {rig.sets.flatMap(({ who, count, material, shadow, levels }, k) => levels.map((geometry, j) => (
                <instancedMesh key={`${who}${j}`} ref={(m) => { refs.current[k * ROW + j] = m; }} args={[geometry, material, count]} customDepthMaterial={shadow} castShadow={j === ECHO} receiveShadow={!low} frustumCulled={false} raycast={() => null} {...(j < ECHO ? SHOWN : ECHOED)} />
            )))}
            {plate && <instancedMesh ref={plates} args={[plate.geometry, plate.material, people.length]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}
