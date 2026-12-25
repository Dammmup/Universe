import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { STREAMERS, SUN_RADIUS } from '../../data/skyPlan';
import { plasma, windLines } from '../../lib/skyAssets';
import { coronaFragment, coronaVertex, loopFragment, loopVertex, sunFragment, sunVertex, windFragment, windVertex } from '../../lib/shaders/sun';
import { ADD, glide, off, pick, pointScale, useGeometry, useShader } from './kit';

/** Во сколько радиусов Солнца уходит корона. */
const REACH = 4.6;

/** Солнце: поверхность, петли плазмы над пятнами и корона, как в затмение. */
export function Sun({ map, dimmed, low, onSelect }) {
    const body = useRef();
    const surface = useShader(() => ({ vertexShader: sunVertex, fragmentShader: sunFragment, defines: low ? { LIGHT: 1 } : {}, uniforms: { uMap: { value: map }, uDim: { value: 0 } } }), [map, low]);
    const corona = useShader(() => ({
        ...ADD, vertexShader: coronaVertex, fragmentShader: coronaFragment, defines: { STREAMERS: STREAMERS.length, ...(low ? { LIGHT: 1 } : {}) },
        uniforms: { uRadius: { value: SUN_RADIUS }, uReach: { value: REACH }, uDim: { value: 0 }, uStreamers: { value: STREAMERS.map((s) => new THREE.Vector4(...s)) } },
    }), [low]);
    const loops = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: loopVertex, fragmentShader: loopFragment, uniforms: { uDim: { value: 0 }, uPixel: { value: 0.001 } } }), []);
    const strands = useGeometry(() => plasma(low ? 0.45 : 1), [low]);

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        const dim = glide(surface.uniforms.uDim, dimmed ? 1 : 0, delta, 0.9);
        const size = 1 - 0.28 * dim;
        [surface, corona, loops].forEach((m) => { m.uniforms.uTime.value = t; m.uniforms.uDim.value = dim; });
        loops.uniforms.uPixel.value = 1 / pointScale(state);
        corona.uniforms.uRadius.value = SUN_RADIUS * size;
        if (!body.current) return;
        body.current.rotation.y += Math.min(delta, 0.1) * 0.012;
        body.current.scale.setScalar(size);
        // Корона вращается вместе со звездой
        STREAMERS.forEach(([x, y, z, k], i) => { const a = body.current.rotation.y; corona.uniforms.uStreamers.value[i].set(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a), k); });
    });

    return (
        <group>
            <group ref={body} rotation={[0, 2.2, 0.126]}>
                <mesh material={surface} {...pick(onSelect, 'sun')}>
                    <sphereGeometry args={[SUN_RADIUS, 96, 64]} />
                </mesh>
                <mesh geometry={strands} material={loops} raycast={off} frustumCulled={false} renderOrder={3} />
            </group>
            <Billboard>
                <mesh material={corona} raycast={off} renderOrder={1}>
                    <planeGeometry args={[SUN_RADIUS * REACH * 2, SUN_RADIUS * REACH * 2]} />
                </mesh>
            </Billboard>
        </group>
    );
}

const WARM = new THREE.Color('#ffe9c4');
const COLD = new THREE.Color('#7c93b8');

/** Солнечный ветер. За щитом поток гаснет, не успев дойти до планет. */
export function SolarWind({ shielded, strong, faint, low, onSelect }) {
    const lines = useGeometry(() => windLines(low ? 800 : 2600), [low]);
    const material = useShader(() => ({ ...ADD, vertexShader: windVertex, fragmentShader: windFragment, uniforms: { uInner: { value: SUN_RADIUS * 1.05 }, uLength: { value: 46 }, uColor: { value: WARM.clone() }, uOpacity: { value: 0.3 } } }), []);
    useFrame((_, delta) => {
        const u = material.uniforms;
        u.uTime.value += Math.min(delta, 0.1) * (shielded ? 0.4 : 1);
        glide(u.uLength, shielded ? 9 : 46, delta); glide(u.uOpacity, (shielded ? 0.26 : 0.05) * (strong ? 5 : faint ? 0.45 : 1), delta, 2);
        u.uColor.value.lerp(shielded ? COLD : WARM, Math.min(1, delta * 1.5));
    });
    return (
        <group>
            <lineSegments geometry={lines} material={material} raycast={off} frustumCulled={false} renderOrder={2} />
            {/* Попасть по штриху нельзя: зона клика — кольцо вокруг звезды */}
            <Billboard>
                <mesh visible={false} {...pick(onSelect, 'radiation')}>
                    <ringGeometry args={[SUN_RADIUS * 1.25, SUN_RADIUS * 1.75, 32]} />
                    <meshBasicMaterial side={THREE.DoubleSide} />
                </mesh>
            </Billboard>
        </group>
    );
}
