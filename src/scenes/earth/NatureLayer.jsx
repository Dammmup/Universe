import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ICE_REGIONS, MIGRATION_PATHS } from '../../data/geography';
import { greatCircleArc, latLonToVec3 } from '../../lib/geo';

const skipRaycast = () => {};

/** Птичьи стаи летят по реальным пролётным путям; при рассеивании теряют строй. */
function Migration({ radius, scattered }) {
    const meshRef = useRef();
    const lineRef = useRef();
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

    const routeGeometry = useMemo(() => {
        const positions = [];
        flocks.forEach(({ points }) => {
            for (let i = 0; i < points.length - 1; i += 1) {
                positions.push(points[i].x, points[i].y, points[i].z);
                positions.push(points[i + 1].x, points[i + 1].y, points[i + 1].z);
            }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        return geo;
    }, [flocks]);

    useLayoutEffect(() => () => routeGeometry.dispose(), [routeGeometry]);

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

        const lineMat = lineRef.current;
        if (lineMat) lineMat.opacity = scattered ? 0.04 : 0.18;
    });

    return (
        <group>
            <lineSegments geometry={routeGeometry}>
                <lineBasicMaterial
                    ref={lineRef}
                    color="#bfe8ff"
                    transparent
                    opacity={0.18}
                    depthWrite={false}
                    blending={THREE.AdditiveBlending}
                />
            </lineSegments>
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
export default function NatureLayer({ radius, reversedFactors, setActiveFactor, active }) {
    if (!active) return null;
    return (
        <group>
            <Migration radius={radius} scattered={!!reversedFactors.migration} />
            <Glaciers radius={radius} onSelect={setActiveFactor} />
        </group>
    );
}
