import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seededRandom } from '../../lib/geo';
import { starSprite } from '../../lib/sprites';

/** Небо итога и машины времени: звёзды вокруг, едва заметно поворачиваются. */
export default function StarField() {
    const ref = useRef();
    const tex = useMemo(() => starSprite(), []);

    const positions = useMemo(() => {
        const rand = seededRandom(0x5f1a);
        const count = 1400;
        const arr = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
            const radius = 26 + rand() * 55;
            const theta = rand() * Math.PI * 2;
            const phi = Math.acos(2 * rand() - 1);
            arr[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
            arr[i * 3 + 1] = radius * Math.cos(phi);
            arr[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
        }
        return arr;
    }, []);

    useFrame((_, delta) => {
        if (ref.current) ref.current.rotation.y += delta * 0.006;
    });

    return (
        <points ref={ref} raycast={() => null}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
            </bufferGeometry>
            <pointsMaterial
                size={0.9}
                color="#cfe0ff"
                transparent
                opacity={0.7}
                depthWrite={false}
                sizeAttenuation
                blending={THREE.AdditiveBlending}
                map={tex}
                alphaMap={tex}
                alphaTest={0.01}
            />
        </points>
    );
}
