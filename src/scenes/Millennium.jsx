import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store';
import { useEarthTextures } from '../lib/earthTextures';
import { currentState, useEpoch } from '../lib/epoch';
import { seaLevel } from '../lib/simulation';
import { seededRandom } from '../lib/geo';
import { circleSprite } from '../lib/sprites';
import { atmosphereVertex, cloudsFragment, cloudsVertex } from '../lib/shaders/earth';
import { haloFragment, millenniumFragment, millenniumVertex } from '../lib/shaders/millennium';
import StarField from './effects/StarField';

const R = 2;
const HALO = 1.13;
const SHIPS = 420;
const skipRaycast = () => {};
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Небо: голубое сегодня, пыльное над мёртвой сушей, белёсое в ледник. */
const SKY = {
    clear: new THREE.Color('#4a9eff'),
    dust: new THREE.Color('#d19a5e'),
    frost: new THREE.Color('#a8c8e8'),
    heat: new THREE.Color('#7fa6d8'),
};

/**
 * Кольцо на орбите: огни станций и кораблей. Их число следует за техникой,
 * а после гибели людей они гаснут — чинить некому.
 */
function Orbiters() {
    const groups = useRef([]);
    const tex = useMemo(() => circleSprite(), []);
    const rings = useMemo(() => {
        const rand = seededRandom(0x0b17);
        return [[0.42, 0.1], [-0.7, 0.9], [1.15, 2.1]].map(([tilt, turn]) => {
            const n = SHIPS / 3;
            const pos = new Float32Array(n * 3);
            for (let i = 0; i < n; i += 1) {
                const a = rand() * Math.PI * 2;
                const r = R * (1.17 + rand() * 0.05);
                pos[i * 3] = Math.cos(a) * r;
                pos[i * 3 + 1] = (rand() - 0.5) * 0.05;
                pos[i * 3 + 2] = Math.sin(a) * r;
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            return { geometry, tilt, turn };
        });
    }, []);
    useEffect(() => () => rings.forEach((r) => r.geometry.dispose()), [rings]);

    useFrame((_, delta) => {
        const s = currentState();
        if (!s) return;
        const share = clamp01((s.tech - 0.8) / 2.1) * clamp01(s.pop / 2);
        rings.forEach((ring, i) => {
            ring.geometry.setDrawRange(0, Math.round((SHIPS / 3) * share * share));
            const g = groups.current[i];
            if (g) g.rotation.y += delta * (0.12 + i * 0.03);
        });
    });

    return rings.map((ring, i) => (
        <group key={ring.tilt} rotation={[ring.tilt, 0, ring.turn]}>
            <points ref={(el) => { groups.current[i] = el; }} geometry={ring.geometry} raycast={skipRaycast}>
                <pointsMaterial
                    map={tex}
                    color="#ffe2ad"
                    size={0.045}
                    sizeAttenuation
                    transparent
                    depthWrite={false}
                    toneMapped={false}
                    blending={THREE.AdditiveBlending}
                />
            </points>
        </group>
    ));
}

/**
 * Машина времени: одна планета, проживающая тысячу лет собранного мира.
 * Каждый кадр состояние года из симуляции раскладывается по шейдеру.
 */
export default function Millennium() {
    const calm = useStore((s) => s.calm);
    const textures = useEarthTextures();
    const spin = useRef();
    const clouds = useRef();
    const sunDir = useMemo(() => new THREE.Vector3(-0.84, 0.28, 0.46).normalize(), []);

    const surface = useMemo(() => ({
        uDayMap: { value: textures.day },
        uNightMap: { value: textures.night },
        uWaterMask: { value: textures.water },
        uBumpMap: { value: textures.bump },
        uSunDir: { value: sunDir },
        uTime: { value: 0 },
        // Половинный набор карт вдвое уже: тот же размыв берега — на мип ниже
        uLodShift: { value: Math.log2((textures.water.image?.width ?? 2048) / 1024) },
        uTemp: { value: 1.3 },
        uIce: { value: 1 },
        uSea: { value: 0 },
        uVeg: { value: 1 },
        uOcean: { value: 1 },
        uLights: { value: 1 },
        uSunlight: { value: 1 },
        uFire: { value: 0 },
    }), [textures, sunDir]);

    const cloud = useMemo(() => ({
        uCloudMap: { value: textures.clouds },
        uSunDir: { value: sunDir },
        uTime: { value: 0 },
        uOpacity: { value: 0.7 },
        uDrift: { value: 0.0025 },
    }), [textures, sunDir]);

    const halo = useMemo(() => ({
        uColor: { value: SKY.clear.clone() },
        uSunsetColor: { value: new THREE.Color('#ff8a4c') },
        uSunDir: { value: sunDir },
        uIntensity: { value: 1.1 },
        uEdge: { value: Math.sqrt(1 - 1 / (HALO * HALO)) },
    }), [sunDir]);

    useFrame((state, delta) => {
        if (spin.current) spin.current.rotation.y += delta * (calm ? 0.015 : 0.045);
        if (clouds.current) clouds.current.rotation.y += delta * 0.012;
        const time = state.clock.elapsedTime;
        surface.uTime.value = time;
        cloud.uTime.value = time;

        const s = currentState();
        if (!s) return;
        const { run, year } = useEpoch.getState();
        const drying = clamp01((run.states[Math.max(0, Math.floor(year) - 12)].veg - s.veg) * 9);
        surface.uTemp.value = s.temp;
        surface.uIce.value = s.ice;
        surface.uSea.value = seaLevel(s);
        surface.uVeg.value = s.veg;
        surface.uOcean.value = s.ocean;
        surface.uLights.value = clamp01(s.tech) * clamp01(s.pop / 6) * (0.75 + 0.18 * s.tech);
        surface.uSunlight.value = run.light(year);
        surface.uFire.value = clamp01(drying + (s.temp - 3) * 0.14) * clamp01(s.veg * 1.5);

        const frozen = clamp01((-4 - s.temp) / 16);
        const dusty = clamp01((0.6 - s.veg) * 1.5) * (1 - frozen);
        cloud.uOpacity.value = 0.72 * (1 - dusty * 0.6) * (1 - frozen * 0.55);
        halo.uColor.value.copy(SKY.clear)
            .lerp(SKY.heat, clamp01((s.temp - 2) / 6))
            .lerp(SKY.dust, dusty * 0.75)
            .lerp(SKY.frost, frozen * 0.7);
        halo.uIntensity.value = 1.1 * (0.45 + 0.55 * surface.uSunlight.value);
    });

    return (
        <group>
            <StarField />
            <group rotation={[0.3, 0, 0.12]}>
                <group ref={spin} rotation={[0, 3.6, 0]}>
                    <mesh raycast={skipRaycast}>
                        <sphereGeometry args={[R, 128, 64]} />
                        <shaderMaterial vertexShader={millenniumVertex} fragmentShader={millenniumFragment} uniforms={surface} />
                    </mesh>
                    <mesh ref={clouds} raycast={skipRaycast}>
                        <sphereGeometry args={[R * 1.012, 96, 48]} />
                        <shaderMaterial vertexShader={cloudsVertex} fragmentShader={cloudsFragment} uniforms={cloud} transparent depthWrite={false} />
                    </mesh>
                </group>
                <Orbiters />
            </group>
            <mesh scale={HALO} raycast={skipRaycast}>
                <sphereGeometry args={[R, 96, 48]} />
                <shaderMaterial
                    vertexShader={atmosphereVertex}
                    fragmentShader={haloFragment}
                    uniforms={halo}
                    transparent
                    depthWrite={false}
                    side={THREE.BackSide}
                    blending={THREE.AdditiveBlending}
                />
            </mesh>
        </group>
    );
}
