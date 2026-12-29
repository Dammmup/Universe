import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seededRandom } from '../../lib/geo';
import { puffFragment, puffVertex } from '../../lib/shaders/puffs';

const damp = THREE.MathUtils.damp;

/**
 * Клубы пепла, дыма, тумана. env — общие величины сцены (шум, время, Солнце);
 * floor — уровень земли, у которой клуб тает. place(i, t, out) кладёт в out положение,
 * размер, плотность, жар и возраст клуба; плотность 0 — клуба сейчас нет.
 */
export function Puffs({ env, count, tint, place, on, floor = -50 }) {
    const ref = useRef();
    const power = useRef(on ? 1 : 0);
    const { geometry, material, list } = useMemo(() => {
        // Восьмиугольник вокруг круга: углы квадрата закрашивались бы впустую
        const quad = new THREE.CircleGeometry(0.5 / Math.cos(Math.PI / 8), 8, Math.PI / 8);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
        geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
        geo.instanceCount = 0;
        const mat = new THREE.ShaderMaterial({
            vertexShader: puffVertex,
            fragmentShader: puffFragment,
            uniforms: { ...env, uFloor: { value: floor }, uTint: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2() } },
            transparent: true,
            depthWrite: false,
        });
        const rand = seededRandom(0x9ff + count);
        return { geometry: geo, material: mat, list: Array.from({ length: count }, () => ({ seed: rand(), x: 0, y: 0, z: 0, size: 1, density: 0, heat: 0, age: 0, far: 0 })) };
    }, [count, env, floor]);
    useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        power.current = damp(power.current, on ? 1 : 0, 1, dt);
        const mesh = ref.current;
        mesh.visible = power.current > 0.01;
        if (!mesh.visible) return;
        const { uTint, uFog, uFogRange } = material.uniforms;
        uTint.value.set(tint);
        if (state.scene.fog) {
            uFog.value.copy(state.scene.fog.color);
            uFogRange.value.set(state.scene.fog.near, state.scene.fog.far);
        }
        const eye = state.camera.position;
        list.forEach((p, i) => {
            place(p, i, state.clock.elapsedTime);
            p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
        });
        // Дальние рисуются первыми
        const seen = list.filter((p) => p.density > 0.004).sort((a, b) => b.far - a.far);
        const { aPuff, aLook } = geometry.attributes;
        seen.forEach((p, i) => {
            aPuff.setXYZW(i, p.x, p.y, p.z, p.size);
            aLook.setXYZW(i, p.seed, p.density * power.current, p.heat, p.age);
        });
        aPuff.needsUpdate = true;
        aLook.needsUpdate = true;
        geometry.instanceCount = seen.length;
    });
    return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} renderOrder={3} raycast={() => null} />;
}
