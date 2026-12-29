import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { driveLane } from '../../lib/cityForms';
import { createFleet } from '../../lib/fleet';
import { ECHOED, shadowLight, SHOWN } from '../../lib/inView';

/** Жизнь улицы, общая для городов. */

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

/** Наборы парка машин (lib/fleet.js): refs складывает их меши по порядку. */
export function FleetSets({ fleet, refs, material, shadows, receiveShadow = false }) {
    return fleet.sets.map(({ geometry, count, echo }, j) => (
        <instancedMesh key={geometry.uuid} ref={(m) => { refs.current[j] = m; }} args={[geometry, material, count]} castShadow={shadows && echo} receiveShadow={receiveShadow} frustumCulled={false} raycast={() => null} {...(echo ? ECHOED : SHOWN)} />
    ));
}

/**
 * Поток машин. lanes(jam) — полосы, green(lane, время) — открыт ли ей путь,
 * paintOf(kind, u) — цвет, beamMaterial — пятно света от
 * фар (или тени), если оно нужно: лежит на земле от носа машины вперёд.
 * plain — простые копии тех же форм: для дали, отражения и теней.
 */
export function Traffic({ shapes, plain = shapes, material, jam = false, lanes: layout, green, paintOf, beamMaterial, beamGeometry, shadows = false }) {
    const root = useRef();
    const refs = useRef([]);
    const beams = useRef();
    const sun = useRef(null);
    const beam = useMemo(() => beamMaterial && { geometry: beamGeometry?.() ?? new THREE.PlaneGeometry(10, 5).rotateX(-Math.PI / 2).translate(5, 0.03, 0), material: beamMaterial() }, [beamMaterial, beamGeometry]);
    useEffect(() => () => { beam?.geometry.dispose(); beam?.material.dispose(); }, [beam]);
    const rig = useMemo(() => {
        const lanes = layout(jam);
        const cars = lanes.flatMap((lane) => [...lane.cars, ...lane.idle]);
        cars.forEach((car, i) => { car.slot = i; car.paint = paintOf(car.kind, car.tint); });
        return { lanes, all: cars.length, fleet: createFleet(shapes, plain, cars.map((car) => car.kind)) };
    }, [shapes]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => rig.fleet.dispose(), [rig]);
    useFrame(({ clock, camera, scene }, delta) => {
        if (shadows && !sun.current?.parent) sun.current = shadowLight(scene);
        rig.fleet.aim(camera, shadows ? sun.current : null, root.current.matrixWorld.elements[13]);
        let lit = 0;
        // Долгий кадр делим, иначе машины проскакивают друг в друга
        // и не отстаём от светофора на слабой машине
        const span = Math.min(delta, 1);
        const steps = Math.ceil(span / 0.06);
        rig.lanes.forEach((lane) => {
            const open = green(lane, clock.elapsedTime);
            for (let i = 0; i < steps; i += 1) driveLane(lane, span / steps, open, jam);
            Q.setFromAxisAngle(UP, lane.turn);
            lane.cars.forEach((car) => {
                const [x, z] = lane.at(car.s);
                rig.fleet.park(car.slot, x, 0, z, lane.turn, car.long, car.paint, car.brake ? 1 : 0);
                if (!beam) return;
                P.set(x, 0, z).addScaledVector(V1.set(Math.cos(lane.turn), 0, -Math.sin(lane.turn)), car.long / 2);
                beams.current.setMatrixAt(lit, M.compose(P, Q, ONE));
                lit += 1;
            });
        });
        rig.fleet.show(refs.current);
        if (beam) { beams.current.count = lit; beams.current.instanceMatrix.needsUpdate = true; }
    });
    return (
        <group ref={root}>
<FleetSets fleet={rig.fleet} refs={refs} material={material} shadows={shadows} />
            {beam && <instancedMesh ref={beams} args={[beam.geometry, beam.material, rig.all]} frustumCulled={false} raycast={() => null} />}
        </group>
    );
}
