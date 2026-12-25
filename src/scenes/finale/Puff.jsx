import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { plateVertex } from '../../lib/shaders/deepSky';
import { puffFragment } from '../../lib/shaders/diorama';
import { off, useShader } from '../cosmos/kit';

/** Пластина, повёрнутая к зрителю: облако (0), дым (1), пыль (2). power — uniform силы. */
export function Puff({ kind, at, size, seed, power, fire = 1, drift = 0, upright = false }) {
    const ref = useRef(); const turn = useMemo(() => new THREE.Quaternion(), []);
    const material = useShader(() => ({ transparent: true, depthWrite: false, defines: { KIND: kind }, vertexShader: plateVertex, fragmentShader: puffFragment, uniforms: { uSeed: { value: seed }, uPower: { value: 0 }, uFire: { value: fire } } }), [kind, seed, fire]);
    useFrame((state) => {
        const m = ref.current; const t = state.clock.elapsedTime; material.uniforms.uTime.value = t + seed * 40; material.uniforms.uPower.value = power ? power.value : 1;
        m.visible = material.uniforms.uPower.value > 0.01; if (!m.visible) return;
        const [a, r, y] = at; const b = a + drift * t; m.position.set(Math.cos(b) * r, y, Math.sin(b) * r);
        // Пластина стоит в поворачивающемся мире: гасим его поворот
        m.parent.getWorldQuaternion(turn).invert(); m.quaternion.copy(turn);
        if (upright) m.quaternion.multiply(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(state.camera.position.x, state.camera.position.z))); else m.quaternion.multiply(state.camera.quaternion);
    });
    return <mesh ref={ref} material={material} scale={size} raycast={off} renderOrder={8}><planeGeometry args={[2, 2]} /></mesh>;
}
