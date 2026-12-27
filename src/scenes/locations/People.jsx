import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { dressed } from '../../lib/cityForms';
import { usePeople } from '../../lib/peopleAssets';
import { createPeople } from '../../lib/shaders/people';
import { Waiting } from '../effects/Loading';

/**
 * Люди города. Тела вылеплены заранее (scripts/people.mjs), одежду красит и
 * шагом ведёт lib/shaders/people.js; здесь — кто где стоит и кто близко.
 */

/** Халат не развевается широким шагом и не бывает в полоску. */
const HOW = { kandura: { print: false, stride: 0.62 }, abaya: { print: false, stride: 0.62 }, swim: { print: false, stroke: true } };

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * people — [{ who, skin, coat, seed, size }], place(человек, i, время, at)
 * кладёт в at: x, y, z, turn, gait (фаза шага, меньше нуля — стоит) и here —
 * доля роста: ноль прячет. near — до каких метров подробность полная и средняя.
 */
export function Crowd({ env, low, people, place, near = [9, 19] }) {
    const mini = usePeople('mini');
    const lite = usePeople('lo');
    // В лёгком режиме полных нет: вместо них средние
    const full = usePeople(low ? 'lo' : 'full');
    const rig = useMemo(() => {
        if (!mini || !lite || !full) return null;
        const kinds = [...new Set(people.map((p) => p.who))];
        const sets = kinds.map((who) => {
            const count = people.filter((p) => p.who === who).length;
            return { who, count, ...createPeople(env, { neck: lite[who].neck, ...HOW[who] }), levels: (low ? [lite, mini] : [full, lite, mini]).map((model) => dressed(model[who].geometry, count, ['aLook', 'aCoat'])) };
        });
        return { sets, of: people.map((p) => kinds.indexOf(p.who)) };
    }, [env, full, lite, low, mini, people]);
    useEffect(() => () => rig?.sets.forEach(({ material, shadow, levels }) => { material.dispose(); shadow.dispose(); levels.forEach((g) => g.dispose()); }), [rig]);
    const refs = useRef([]);
    const at = useRef({ x: 0, y: 0, z: 0, turn: 0, gait: -1, here: 1 });
    useFrame(({ clock, camera }) => {
        if (!rig) return;
        const meshes = refs.current;
        meshes.forEach((mesh) => { if (mesh) mesh.count = 0; });
        people.forEach((p, i) => {
            const o = Object.assign(at.current, { y: 0, turn: 0, gait: -1, here: 1 });
            place(p, i, clock.elapsedTime, o);
            if (o.here < 0.02) return;
            P.set(o.x, o.y, o.z);
            const far = camera.position.distanceTo(P);
            const level = low ? +(far > near[0]) : (far > near[0]) + (far > near[1]);
            const mesh = meshes[rig.of[i] * 3 + level];
            const slot = mesh.count;
            mesh.count += 1;
            mesh.setMatrixAt(slot, M.compose(P, Q.setFromAxisAngle(UP, o.turn), S.setScalar(p.size * o.here)));
            const { aLook, aCoat } = mesh.geometry.attributes;
            aLook.setXYZW(slot, p.skin.r, p.skin.g, p.skin.b, o.gait);
            aCoat.setXYZW(slot, p.coat.r, p.coat.g, p.coat.b, p.seed);
        });
        meshes.forEach((mesh) => {
            if (!mesh) return;
            mesh.visible = mesh.count > 0;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.geometry.attributes.aLook.needsUpdate = true;
            mesh.geometry.attributes.aCoat.needsUpdate = true;
        });
    });
    if (!rig) return <Waiting />;
    return rig.sets.flatMap(({ who, count, material, shadow, levels }, k) => levels.map((geometry, level) => (
        <instancedMesh key={`${who}${level}`} ref={(m) => { refs.current[k * 3 + level] = m; }} args={[geometry, material, count]} customDepthMaterial={shadow} castShadow={!low} receiveShadow={!low} frustumCulled={false} raycast={() => null} />
    )));
}
