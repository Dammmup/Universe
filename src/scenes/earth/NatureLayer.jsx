import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ICE_REGIONS, MIGRATION_PATHS } from '../../data/geography';
import { greatCircleArc, latLonToVec3 } from '../../lib/geo';
import SurfaceRibbons from './SurfaceRibbons';

const skipRaycast = () => {};

/** Птичьи стаи летят по реальным пролётным путям; при рассеивании теряют строй. */
function Migration({ radius, scattered, sunDir }) {
    const meshRef = useRef();
    const dummy = useMemo(() => new THREE.Object3D(), []);
    const scratch = useMemo(() => new THREE.Vector3(), []);

    const flocks = useMemo(
        () => MIGRATION_PATHS.map((path, index) => ({
            points: greatCircleArc(path.from, path.to, radius + 0.55, radius * 0.045, 48),
            offset: index * 0.33,
        })),
        [radius],
    );

    const birdsPerFlock = 9;
    const total = flocks.length * birdsPerFlock;

    const routes = useMemo(() => flocks.map((f) => f.points), [flocks]);

    useFrame((state) => {
        const mesh = meshRef.current;
        if (!mesh) return;
        const t = state.clock.elapsedTime;

        let index = 0;
        for (let f = 0; f < flocks.length; f += 1) {
            const { points, offset } = flocks[f];
            const head = (t * 0.045 + offset) % 1;

            for (let b = 0; b < birdsPerFlock; b += 1) {
                const spacing = scattered ? 0.09 : 0.022;
                const progress = (head - b * spacing + 1) % 1;
                const pointIndex = Math.min(points.length - 1, Math.floor(progress * (points.length - 1)));
                const p = points[pointIndex];

                const spreadAmount = scattered ? 0.55 : 0.14;
                scratch.set(
                    Math.sin(t * 1.4 + index) * spreadAmount,
                    Math.cos(t * 1.1 + index * 1.7) * spreadAmount * 0.6,
                    Math.sin(t * 0.9 + index * 2.3) * spreadAmount,
                );

                dummy.position.copy(p).add(scratch);
                dummy.scale.setScalar(0.04 + Math.sin(t * 9 + index) * 0.009);
                dummy.updateMatrix();
                mesh.setMatrixAt(index, dummy.matrix);
                index += 1;
            }
        }
        mesh.instanceMatrix.needsUpdate = true;
    });

    return (
        <group>
            <SurfaceRibbons paths={routes} kind="route" color="#bfe8ff" width={0.07} factorId="migration" sunDir={sunDir} speed={0.045} quiet={scattered ? 0.1 : 0.5} above />
            <instancedMesh ref={meshRef} args={[undefined, undefined, total]} frustumCulled={false} raycast={skipRaycast}>
                <sphereGeometry args={[1, 6, 4]} />
                <meshBasicMaterial color="#eef7ff" />
            </instancedMesh>
        </group>
    );
}

/**
 * Клик по ледяным щитам Гренландии и Антарктиды. Сам лёд — на снимке и в
 * шейдере Земли; здесь только невидимые области попадания.
 */
function Glaciers({ radius, onSelect }) {
    return ICE_REGIONS.map((region) => (
        <mesh
            key={region.name}
            visible={false}
            position={latLonToVec3(region.lat, region.lon, radius + 0.12)}
            onClick={(e) => { e.stopPropagation(); onSelect('glaciers'); }}
            onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = 'auto'; }}
        >
            <sphereGeometry args={[0.45, 8, 6]} />
        </mesh>
    ));
}

/**
 * Живое поверх природной карты. Лесов, гор и городов здесь больше нет: на
 * снимке они настоящие, а фигурки поверх снимка выдавали модель.
 */
export default function NatureLayer({ radius, reversedFactors, setActiveFactor, active, sunDir }) {
    if (!active) return null;
    return (
        <group>
            <Migration radius={radius} scattered={!!reversedFactors.migration} sunDir={sunDir} />
            <Glaciers radius={radius} onSelect={setActiveFactor} />
        </group>
    );
}
