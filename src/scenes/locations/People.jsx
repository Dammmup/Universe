import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { dressed } from '../../lib/cityForms';
import { usePeople } from '../../lib/peopleAssets';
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

const NEAR = [9, 19];
/** Шаг в долях роста: столько проходит человек, пока одна нога сменяет другую. */
const STEP = 0.43;

/**
 * people — [{ who, skin, coat, seed, size }], place(человек, i, время, at)
 * кладёт в at: x, y, z, turn, gait — сколько метров пройдено (меньше нуля —
 * стоит), here — доля роста (ноль прячет), stoop — наклон вперёд, coat — если
 * одежда сейчас другого цвета, tall — какой доли роста тень (сидящий ниже). city — свет города (см. createPeople), dull —
 * доля чёрных зонтов. near — до каких метров подробность полная и
 * средняя; [0, …] — полной нет вовсе, её и не грузим.
 * cast — тень-пластинка для лёгкого режима: { away, long, wide } в долях роста.
 */
export function Crowd({ env, city, low, people, place, near = NEAR, dull, cast }) {
    const names = useMemo(() => [...new Set(people.map((p) => p.who))].sort().join(' '), [people]);
    // В лёгком режиме подробных нет: вместо них средние
    const fine = !low && near[0] > 0;
    const models = usePeople(names, !fine);
    const rig = useMemo(() => {
        const kinds = names.split(' ');
        if (!models || kinds.some((who) => !models[who])) return null;
        const sets = kinds.map((who) => {
            const count = people.filter((p) => p.who === who).length;
            return { who, count, ...createPeople(env, { neck: models[who].neck, city, dull, ...HOW[who] }), levels: (fine ? ['full', 'lo', 'mini'] : ['lo', 'mini']).map((level) => dressed(models[who][level], count, ['aLook', 'aCoat'])) };
        });
        return { sets, of: people.map((p) => kinds.indexOf(p.who)), steps: people.map((p) => STEP * (HOW[p.who]?.stride ?? 1) * p.size) };
    }, [city, dull, env, fine, models, names, people]);
    const plate = useMemo(() => (low && cast ? { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() } : null), [cast, low]);
    useEffect(() => () => rig?.sets.forEach(({ material, shadow, levels }) => { material.dispose(); shadow.dispose(); levels.forEach((g) => g.dispose()); }), [rig]);
    useEffect(() => () => { if (plate) { plate.geometry.dispose(); plate.material.dispose(); } }, [plate]);
    const refs = useRef([]);
    const plates = useRef();
    const at = useRef({});
    useFrame(({ clock, camera }) => {
        if (!rig) return;
        const meshes = refs.current;
        meshes.forEach((mesh) => { if (mesh) mesh.count = 0; });
        let shown = 0;
        people.forEach((p, i) => {
            const o = Object.assign(at.current, { x: 0, y: 0, z: 0, turn: 0, gait: -1, here: 1, stoop: 0, tall: 1, coat: p.coat });
            place(p, i, clock.elapsedTime, o);
            if (o.here < 0.02) return;
            P.set(o.x, o.y, o.z);
            const far = camera.position.distanceTo(P);
            const level = fine ? (far > near[0]) + (far > near[1]) : +(far > (low ? 9 : near[1]));
            const mesh = meshes[rig.of[i] * 3 + level];
            const slot = mesh.count;
            mesh.count += 1;
            mesh.setMatrixAt(slot, M.compose(P, Q.setFromEuler(E.set(0, o.turn, -o.stoop, 'YXZ')), S.setScalar(p.size * o.here)));
            const { aLook, aCoat } = mesh.geometry.attributes;
            aLook.setXYZW(slot, p.skin.r, p.skin.g, p.skin.b, o.gait < 0 ? -1 : ((o.gait / rig.steps[i]) * Math.PI) % (Math.PI * 2));
            aCoat.setXYZW(slot, o.coat.r, o.coat.g, o.coat.b, p.seed);
            if (!plate) return;
            P.y += 0.025;
            plates.current.setMatrixAt(shown, M.compose(P, Q.setFromAxisAngle(UP, cast.away), S.set(p.size * o.here * o.tall * cast.long, 1, p.size * o.here * cast.wide)));
            shown += 1;
        });
        meshes.forEach((mesh) => {
            if (!mesh) return;
            mesh.visible = mesh.count > 0;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.geometry.attributes.aLook.needsUpdate = true;
            mesh.geometry.attributes.aCoat.needsUpdate = true;
        });
        if (plate) { plates.current.count = shown; plates.current.instanceMatrix.needsUpdate = true; }
    });
    if (!rig) return <Waiting />;
    return (
        <>
            {rig.sets.flatMap(({ who, count, material, shadow, levels }, k) => levels.map((geometry, level) => (
                <instancedMesh key={`${who}${level}`} ref={(m) => { refs.current[k * 3 + level] = m; }} args={[geometry, material, count]} customDepthMaterial={shadow} castShadow={!low} receiveShadow={!low} frustumCulled={false} raycast={() => null} />
            )))}
            {plate && <instancedMesh ref={plates} args={[plate.geometry, plate.material, people.length]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}
