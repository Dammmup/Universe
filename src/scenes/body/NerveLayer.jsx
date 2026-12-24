import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createThreadMaterial, makeThreadUniforms } from '../../lib/shaders/anatomy';
import { dampAll, tick, useOwned, useShown } from './peel';
import { Eyes } from './SkinLayer';

const still = () => null;

/** Звуковые волны у ушей — слух работает. */
function SoundRings({ on }) {
    const refs = useRef([]);
    useFrame((state) => {
        const t = state.clock.elapsedTime;
        refs.current.forEach((r, i) => {
            if (!r) return;
            const ph = (t * 0.5 + (i % 3) / 3) % 1;
            r.scale.setScalar(1.5 - ph * 1.25);
            r.position.x = Math.sign(r.position.x) * (0.78 - ph * 0.42);
            r.material.opacity = on ? Math.sin(ph * Math.PI) * 0.55 : 0;
            r.visible = on;
        });
    });
    return (
        <group>
            {[-1, 1].flatMap((s) => [0, 1, 2].map((k) => (
                <mesh key={`${s}${k}`} ref={(el) => { refs.current[(s + 1) * 1.5 + k] = el; }} position={[s * 0.6, 3.29, 0.03]} rotation={[0, Math.PI / 2, 0]} raycast={still}>
                    <ringGeometry args={[0.1, 0.106, 48]} />
                    <meshBasicMaterial color="#6a4bc4" transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
                </mesh>
            )))}
        </group>
    );
}

/** Внутреннее ухо: три полукружных канала под прямым углом и улитка. */
function InnerEar({ side, lost, clip }) {
    const planes = useMemo(() => [clip.plane], [clip.plane]);
    return (
        <group position={[side * 0.2, 3.3, 0.045]} scale={[side, 1, 1]}>
            {[[0, 0, 0], [Math.PI / 2, 0, 0], [0, Math.PI / 2, 0]].map((r, i) => (
                <mesh key={i} rotation={r} raycast={still}>
                    <torusGeometry args={[0.03, 0.006, 10, 32]} />
                    <meshPhysicalMaterial color={lost ? '#b8452e' : '#2f9c84'} emissive={lost ? '#7a1406' : '#0d5c4a'} emissiveIntensity={0.7} roughness={0.3} clearcoat={1} clippingPlanes={planes} />
                </mesh>
            ))}
        </group>
    );
}

/** Нервное дерево: от спинного мозга до кончиков пальцев. */
export function NerveLayer({ deep, human, present, rev, clip }) {
    const uniforms = useMemo(() => makeThreadUniforms(), []);
    const material = useOwned(useMemo(() => createThreadMaterial('nerve', uniforms, { clippingPlanes: [clip.plane] }), [uniforms, clip.plane]));
    const ref = useRef();
    useShown(ref, clip);
    useFrame((state, delta) => {
        uniforms.uTime.value = state.clock.elapsedTime;
        dampAll(uniforms, {
            uBlock: rev.nerve ? 1 : 0, uSlow: rev.reflex ? 1 : 0, uPain: rev.pain ? 1 : 0,
            uBlind: rev.vision ? 1 : 0, uDeaf: rev.hearing ? 1 : 0, uRainbow: rev.synesthesia ? 1 : 0,
        }, 1.6, tick(delta));
    });
    return (
        <group ref={ref}>
            <mesh geometry={deep.nerves} material={material} castShadow raycast={still} />
            <Eyes eye={human.eye} clip={clip} blind={!!rev.vision} />
            <SoundRings on={!rev.hearing && present} />
            {[-1, 1].map((s) => <InnerEar key={s} side={s} lost={!!rev.balance} clip={clip} />)}
        </group>
    );
}
