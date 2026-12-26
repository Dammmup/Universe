import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { useEarthTextures } from '../../lib/earthTextures';
import { STORMS } from '../../lib/storms';
import { AIR_TOP, airFragment, airVertex, photoClouds, photoSurface, photoVertex } from '../../lib/shaders/photoEarth';

/** Поверхность и воздух не должны перехватывать клики по факторам. */
const skipRaycast = () => {};

/**
 * Земля как с орбиты: поверхность, облака с тенями и рассеивающий воздух.
 *
 * read(state) зовётся каждый кадр и возвращает состояние планеты — отдельные
 * числа вместо пропсов, чтобы плавные перемены не перерисовывали React.
 */
export default function PhotoEarth({ radius, segments = 160, sunDir, read, cloudDrift = 0.00035 }) {
    const textures = useEarthTextures();
    const low = useStore((s) => s.quality === 'low');
    const dustColor = useMemo(() => new THREE.Color('#d8a064'), []);
    const defines = useMemo(() => (low ? { LIGHT: 1 } : {}), [low]);
    const drift = useRef(0);

    const u = useMemo(() => {
        const shared = {
            uSunDir: { value: new THREE.Vector3(1, 0, 0) },
            uSunlight: { value: 1 },
            uAir: { value: 1 },
            uDust: { value: 0 },
            uClouds: { value: textures.clouds },
            uCloudShift: { value: 0 },
            uCloudAmount: { value: 1 },
            uStormAt: { value: STORMS.map((s) => s.at) },
            uStormForm: { value: STORMS.map((s) => s.form) },
            uStorms: { value: 1 },
            uStormTime: { value: 0 },
            uHeat: { value: 0 },
            uMoon: { value: 1 },
        };
        return {
            shared,
            surface: {
                ...shared,
                uDayMap: { value: textures.day },
                uNightMap: { value: textures.night },
                uWaterMask: { value: textures.water },
                uHeightMap: { value: textures.height },
                uBumpMap: { value: textures.bump },
                // Маска разного размера в разных наборах: размыв берега — тот же
                uLodShift: { value: Math.log2((textures.water.image?.width ?? 2048) / 1024) },
                uTime: { value: 0 },
                uTemp: { value: 1.3 },
                uIce: { value: 1 },
                uSea: { value: 0 },
                uVeg: { value: 1 },
                uDesert: { value: 0 },
                uOcean: { value: 1 },
                uLights: { value: 1 },
                uFire: { value: 0 },
                uWind: { value: 1 },
            },
            air: { ...shared, uDustColor: { value: dustColor }, uSteps: { value: low ? 8 : 18 } },
        };
    }, [textures, dustColor, low]);

    useFrame((state, delta) => {
        const s = read(state, delta);
        drift.current += delta * cloudDrift;
        const { shared, surface } = u;
        shared.uSunDir.value.copy(sunDir.current ?? sunDir);
        shared.uSunlight.value = s.sunlight;
        shared.uAir.value = s.air;
        shared.uDust.value = s.dust;
        shared.uCloudShift.value = drift.current;
        shared.uCloudAmount.value = s.clouds;
        shared.uStorms.value = s.storms;
        shared.uStormTime.value = state.clock.elapsedTime;
        shared.uHeat.value = s.heat;
        shared.uMoon.value = s.moon;
        surface.uTime.value = state.clock.elapsedTime;
        surface.uTemp.value = s.temp;
        surface.uIce.value = s.ice;
        surface.uSea.value = s.sea;
        surface.uVeg.value = s.veg;
        surface.uDesert.value = s.desert;
        surface.uOcean.value = s.ocean;
        surface.uLights.value = s.lights;
        surface.uFire.value = s.fire;
        surface.uWind.value = s.wind;
    });

    return (
        <group>
            <mesh raycast={skipRaycast}>
                <sphereGeometry args={[radius, segments, segments / 2]} />
                <shaderMaterial vertexShader={photoVertex} defines={defines} fragmentShader={photoSurface} uniforms={u.surface} />
            </mesh>
            {/* Облака и воздух — раньше меток и линий: дымка не должна их гасить */}
            <mesh raycast={skipRaycast} renderOrder={-2}>
                <sphereGeometry args={[radius * 1.004, segments, segments / 2]} />
                <shaderMaterial vertexShader={photoVertex} defines={defines} fragmentShader={photoClouds} uniforms={u.shared} transparent depthWrite={false} />
            </mesh>
            <mesh raycast={skipRaycast} renderOrder={-1}>
                <sphereGeometry args={[radius * AIR_TOP, Math.min(128, segments), Math.min(64, segments / 2)]} />
                <shaderMaterial
                    vertexShader={airVertex}
                    fragmentShader={airFragment}
                    uniforms={u.air}
                    transparent
                    depthWrite={false}
                    blending={THREE.CustomBlending}
                    blendSrc={THREE.OneFactor}
                    blendDst={THREE.OneMinusSrcAlphaFactor}
                />
            </mesh>
        </group>
    );
}
