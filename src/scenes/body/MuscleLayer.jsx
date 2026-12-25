/* eslint-disable react-refresh/only-export-components -- мышечный слой и движение, общее с кожей, живут вместе */
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createMuscleMaterial } from '../../lib/shaders/anatomy';
import { damp, dampAll, tick, useOwned, useShown } from './peel';
import { Eyes } from './SkinLayer';

/**
 * Движение мышц — одно на кожу и мышечный слой: бицепс растёт и под кожей.
 * uFlex: насколько вздуты бицепс, бедро, икра и грудь на вдохе (в единицах
 * фигуры), uShake — дрожь икры при судороге.
 */
export function useFlex(rev) {
    const uniforms = useMemo(() => ({ uFlex: { value: new THREE.Vector4() }, uShake: { value: 0 }, uTime: { value: 0 } }), []);
    const a = useRef({ size: 0, work: 1, tight: 0 });
    useFrame((state, delta) => {
        const dt = tick(delta);
        const t = state.clock.elapsedTime;
        const k = a.current;
        k.size = damp(k.size, rev.hypertrophy ? -0.075 : 0.014, 1.2, dt);
        // Окостеневшая или парализованная мышца не сокращается
        k.work = damp(k.work, rev.movement || rev.ossification ? 0 : 1, 1.4, dt);
        k.tight = damp(k.tight, rev.stretch ? 1 : 0, 1.1, dt);
        const lift = Math.max(0, Math.sin(t * 1.5)) ** 1.5 * k.work;
        uniforms.uTime.value = t;
        uniforms.uShake.value = damp(uniforms.uShake.value, rev.cramp ? 1 : 0, 2, dt);
        uniforms.uFlex.value.set(
            k.size + lift * 0.034,
            k.size * 0.8 + k.tight * 0.04 + Math.max(0, Math.sin(t * 0.8 + 2)) * 0.008 * k.work,
            k.size * 0.7 + uniforms.uShake.value * 0.062,
            k.size * 0.5 + (0.5 + 0.5 * Math.sin(t * 1.25)) * 0.016,
        );
    });
    return uniforms;
}

export function MuscleLayer({ deep, human, rev, clip, cover, flex, mini = false }) {
    const uniforms = useMemo(() => ({ ...Object.fromEntries(['uOssify', 'uCramp', 'uFatigue', 'uWaste', 'uTight', 'uLimp'].map((k) => [k, { value: 0 }])), uPower: { value: 1 }, ...flex }), [flex]);
    const material = useOwned(useMemo(() => createMuscleMaterial(uniforms, { map: deep.map, normalMap: deep.normalMap, clippingPlanes: [clip.plane] }), [uniforms, deep, clip.plane]));
    const ref = useRef();
    // Под целой кожей мышцы не видны — и не рисуются
    useShown(ref, clip, cover);
    useFrame((_, delta) => {
        dampAll(uniforms, {
            uOssify: rev.ossification ? 1 : 0,
            uCramp: rev.cramp ? 1 : 0,
            uFatigue: rev.endurance ? 1 : 0,
            uPower: rev.endurance || rev.movement ? 0 : 1,
            uWaste: rev.hypertrophy ? 1 : 0,
            uTight: rev.stretch ? 1 : 0,
            uLimp: rev.movement ? 1 : 0,
        }, 0.9, tick(delta));
    });
    return (
        <>
            <mesh ref={ref} geometry={mini ? deep.muscleMini : deep.muscle} material={material} castShadow receiveShadow raycast={() => null} />
            <Eyes eye={human.eye} clip={clip} cover={cover} />
        </>
    );
}
