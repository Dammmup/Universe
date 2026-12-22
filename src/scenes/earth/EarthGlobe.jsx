import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { atmosphereFragment, atmosphereVertex } from '../../lib/shaders/earth';
import { EARTH_TODAY } from '../../lib/earthState';
import PhotoEarth from './PhotoEarth';

/** Поверхность и атмосфера не должны перехватывать клики по факторам. */
const skipRaycast = () => {};

/**
 * Атмосфера. Френель по краю диска планеты плюс покраснение у терминатора —
 * это даёт закатный ободок без единого дополнительного прохода рендера.
 */
export function PlanetAtmosphere({
    radius,
    sunDir,
    color = '#4a9eff',
    sunsetColor = '#ff7a3c',
    intensity = 1.0,
    power = 2.6,
    scale = 1.055,
}) {
    const materialRef = useRef();

    const uniforms = useMemo(() => ({
        uColor: { value: new THREE.Color(color) },
        uSunsetColor: { value: new THREE.Color(sunsetColor) },
        uSunDir: { value: new THREE.Vector3(1, 0.3, 0).normalize() },
        uIntensity: { value: intensity },
        uPower: { value: power },
        // Косинус у лимба планеты: зависит от того, насколько оболочка больше
        uEdge: { value: Math.sqrt(1 - 1 / (scale * scale)) },
    }), [color, sunsetColor, intensity, power, scale]);

    useEffect(() => {
        const u = materialRef.current?.uniforms;
        if (!u) return;
        u.uColor.value.set(color);
        u.uIntensity.value = intensity;
    }, [color, intensity]);

    useFrame(() => {
        const u = materialRef.current?.uniforms;
        if (!u || !sunDir) return;
        u.uSunDir.value.copy(sunDir.current);
    });

    return (
        <mesh scale={scale} raycast={skipRaycast}>
            <sphereGeometry args={[radius, 48, 24]} />
            <shaderMaterial
                ref={materialRef}
                vertexShader={atmosphereVertex}
                fragmentShader={atmosphereFragment}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                side={THREE.BackSide}
                blending={THREE.AdditiveBlending}
            />
        </mesh>
    );
}

/**
 * Земля целиком для слоёв «Планета» и «Космос». Факторы задают, к какому
 * состоянию планета идёт, а кадр за кадром она подтягивается сама.
 */
export default function EarthGlobe({ radius = 10, segments = 160, sunDir, state, cloudDrift }) {
    const target = useMemo(() => ({ ...EARTH_TODAY, ...state }), [state]);
    const now = useRef(null);

    const read = useCallback((_, delta) => {
        now.current ??= { ...target };
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.4);
        Object.keys(target).forEach((key) => { now.current[key] += (target[key] - now.current[key]) * k; });
        return now.current;
    }, [target]);

    return <PhotoEarth radius={radius} segments={segments} sunDir={sunDir} read={read} cloudDrift={cloudDrift} />;
}
