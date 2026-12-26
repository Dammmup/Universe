import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { circleSprite } from '../../lib/sprites';
import { createEyeMaterial, createHairMaterial, createLashMaterial, createShortsMaterial, createSkinMaterial } from '../../lib/shaders/human';
import { damp, dampAll, tick, useOwned, useShown } from './peel';

const still = () => null;

/** Глаза стоят в глазницах и под кожей, и под снятой кожей — у мышечного слоя свои. */
export function Eyes({ eye, clip, cover, blind = false }) {
    const uniforms = useMemo(() => ({ uCloud: { value: 0 } }), []);
    const material = useOwned(useMemo(() => createEyeMaterial(uniforms, { clippingPlanes: [clip.plane] }), [uniforms, clip.plane]));
    const geometry = useMemo(() => new THREE.SphereGeometry(eye.r * 0.985, 40, 28), [eye.r]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const ref = useRef();
    useShown(ref, clip, cover);
    useFrame((state, delta) => {
        if (!ref.current?.visible) return;
        dampAll(uniforms, { uCloud: blind ? 1 : 0 }, 1.6, tick(delta));
        // Взгляд не застывает: мелкие скачки раз в секунду-две, как у живого
        const t = state.clock.elapsedTime;
        const step = Math.floor(t * 0.7);
        const at = (k) => (((Math.sin((step + k) * 127.1) * 43758.5) % 1) + 1) % 1;
        // Слепой взгляд ни на чём не останавливается — глаза стоят
        const x = blind ? 0 : (at(1) - 0.5) * 0.1; const y = (at(7) - 0.5) * 0.05;
        ref.current.children.forEach((e) => {
            e.rotation.y = damp(e.rotation.y, x, 18, 0.016);
            e.rotation.x = damp(e.rotation.x, y, 18, 0.016);
        });
    });
    return (
        <group ref={ref}>
            {[1, -1].map((s) => <mesh key={s} geometry={geometry} material={material} position={[eye.at[0] * s, eye.at[1], eye.at[2]]} raycast={still} />)}
        </group>
    );
}

/** Стрижка: один и тот же скальп слоями, каждый чуть дальше от черепа. */
function Hair({ geometry, clip, layers, crisp }) {
    const material = useOwned(useMemo(() => createHairMaterial(layers, { clippingPlanes: [clip.plane], crisp }), [layers, clip.plane, crisp]));
    const ref = useRef();
    useEffect(() => {
        const one = new THREE.Matrix4();
        for (let i = 0; i < layers; i += 1) ref.current.setMatrixAt(i, one);
        ref.current.instanceMatrix.needsUpdate = true;
    }, [layers, geometry]);
    return <instancedMesh key={layers} ref={ref} args={[geometry, material, layers]} frustumCulled={false} receiveShadow raycast={still} />;
}

/** Живая кожа: порезы заживают, пот выступает, загар и морщины — по факторам. */
export function SkinLayer({ human, present, rev, clip, flex, low }) {
    const uniforms = useMemo(() => ({
        ...Object.fromEntries(['uBurn', 'uHeat', 'uWrinkle', 'uScales', 'uWound', 'uScar', 'uTouch', 'uNumb'].map((k) => [k, { value: 0 }])),
        ...flex,
    }), [flex]);
    const planes = useMemo(() => [clip.plane], [clip.plane]);
    const skin = useOwned(useMemo(() => createSkinMaterial(uniforms, { clippingPlanes: planes }), [uniforms, planes]));
    const cloth = useOwned(useMemo(() => createShortsMaterial({ clippingPlanes: planes }), [planes]));
    const lash = useOwned(useMemo(() => createLashMaterial({ clippingPlanes: planes }), [planes]));
    const ref = useRef();
    useShown(ref, clip);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        dampAll(uniforms, {
            uBurn: rev.uvShield ? 1 : 0,
            uHeat: rev.thermoregulation ? 1 : 0,
            uWrinkle: rev.elasticity ? 1 : 0,
            uScales: rev.ichthyosis ? 1 : 0,
            uScar: rev.healing ? 1 : 0,
            uTouch: rev.touch ? 0 : 1,
            uNumb: rev.touch ? 1 : 0,
        }, 1.2, tick(delta));
        // Рана открывается и затягивается по кругу; при рубцевании остаётся грубый след
        uniforms.uWound.value = rev.healing ? 0 : Math.max(0, 1 - ((t * 0.07) % 1) * 1.4);
    });
    return (
        <group ref={ref}>
            <mesh geometry={human.body} material={skin} castShadow receiveShadow raycast={still} />
            <mesh geometry={human.shorts} material={cloth} receiveShadow raycast={still} />
            <mesh geometry={human.lashes} material={lash} raycast={still} />
            <Hair geometry={human.hair} clip={clip} layers={low ? 6 : 10} crisp={low} />
            <Eyes eye={human.eye} clip={clip} />
            <SkinSteam on={!!rev.thermoregulation} visible={present} />
        </group>
    );
}

const PUFFS = 90;
/** Жар от перегретого тела: пар поднимается с плеч и головы. */
function SkinSteam({ on, visible }) {
    const ref = useRef();
    const data = useMemo(() => Array.from({ length: PUFFS }, (_, i) => ({ x: (Math.random() - 0.5) * 1.8, z: (Math.random() - 0.5) * 0.6, phase: i / PUFFS })), []);
    const positions = useMemo(() => new Float32Array(PUFFS * 3), []);
    const level = useRef(0);
    useFrame((state, delta) => {
        const pts = ref.current;
        if (!pts) return;
        level.current = damp(level.current, on && visible ? 1 : 0, 1.2, tick(delta));
        pts.visible = level.current > 0.01;
        pts.material.opacity = 0.3 * level.current;
        if (!pts.visible) return;
        const t = state.clock.elapsedTime;
        data.forEach((d, i) => {
            const h = (t * 0.22 + d.phase) % 1;
            positions[i * 3] = d.x * (1 - h * 0.3) + Math.sin(t + i) * 0.05;
            positions[i * 3 + 1] = 2.3 + h * 2.2;
            positions[i * 3 + 2] = d.z;
        });
        pts.geometry.attributes.position.needsUpdate = true;
    });
    return (
        <points ref={ref} raycast={still} frustumCulled={false}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
            </bufferGeometry>
            <pointsMaterial color="#ffffff" size={0.34} map={circleSprite()} transparent depthWrite={false} />
        </points>
    );
}
