import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { dressed, driveLane } from '../../lib/cityForms';

/** Жизнь улицы, общая для городов. */

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Поток машин. lanes(jam) — полосы, green(lane, время) — открыт ли ей путь,
 * paintOf(kind, u) — цвет, beamMaterial — пятно света от
 * фар (или тени), если оно нужно: лежит на земле от носа машины вперёд.
 */
export function Traffic({ shapes, material, jam = false, lanes: layout, green, paintOf, beamMaterial, beamGeometry, shadows = false }) {
    const refs = useRef([]);
    const beams = useRef();
    const beam = useMemo(() => beamMaterial && { geometry: beamGeometry?.() ?? new THREE.PlaneGeometry(10, 5).rotateX(-Math.PI / 2).translate(5, 0.03, 0), material: beamMaterial() }, [beamMaterial, beamGeometry]);
    useEffect(() => () => { beam?.geometry.dispose(); beam?.material.dispose(); }, [beam]);
    const rig = useMemo(() => {
        const lanes = layout(jam);
        const count = shapes.map(() => 0);
        let all = 0;
        lanes.forEach((lane) => [...lane.cars, ...lane.idle].forEach((car) => {
            car.beam = all;
            all += 1;
            car.slot = count[car.kind];
            count[car.kind] += 1;
            car.paint = paintOf(car.kind, car.tint);
        }));
        const geos = shapes.map((g, k) => dressed(g, Math.max(1, count[k]), ['aPaint']));
        return { lanes, count, geos, all };
    }, [shapes]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => rig.geos.forEach((g) => g.dispose()), [rig]);
    useFrame(({ clock }, delta) => {
        // Долгий кадр делим, иначе машины проскакивают друг в друга
        // и не отстаём от светофора на слабой машине
        const span = Math.min(delta, 1);
        const steps = Math.ceil(span / 0.06);
        rig.lanes.forEach((lane) => {
            const open = green(lane, clock.elapsedTime);
            for (let i = 0; i < steps; i += 1) driveLane(lane, span / steps, open, jam);
            Q.setFromAxisAngle(UP, lane.turn);
            const put = (car, k) => {
                const mesh = refs.current[car.kind];
                const [x, z] = lane.at(car.s);
                P.set(x, 0, z);
                mesh.setMatrixAt(car.slot, M.compose(P, Q, V1.setScalar(k)));
                mesh.geometry.attributes.aPaint.setXYZW(car.slot, car.paint.r, car.paint.g, car.paint.b, car.brake ? 1 : 0);
                if (!beam) return;
                P.addScaledVector(V1.set(Math.cos(lane.turn), 0, -Math.sin(lane.turn)), car.long / 2);
                beams.current.setMatrixAt(car.beam, M.compose(P, Q, V1.setScalar(k)));
            };
            lane.cars.forEach((car) => put(car, 1));
            lane.idle.forEach((car) => put(car, 0.0001));
        });
        if (beam) beams.current.instanceMatrix.needsUpdate = true;
        refs.current.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; mesh.geometry.attributes.aPaint.needsUpdate = true; });
    });
    return (
        <>
            {rig.geos.map((g, k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, material, Math.max(1, rig.count[k])]} castShadow={shadows} frustumCulled={false} raycast={() => null} />)}
            {beam && <instancedMesh ref={beams} args={[beam.geometry, beam.material, rig.all]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}
