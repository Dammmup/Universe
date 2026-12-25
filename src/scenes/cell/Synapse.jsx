import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CLEFT, RIFT, dice, vesicles } from '../../data/cellPlan';
import { createSwarmMaterial } from '../../lib/shaders/cell';
import { orb, put, still, useDispose } from './kit';

const C = new THREE.Color();

/**
 * Синапс: импульс пришёл — причаленные пузырьки сливаются с мембраной, и
 * медиатор переходит щель к рецепторам. На это уходит настоящая задержка.
 */
export function Synapse({ uniforms, low }) {
    const sacs = useRef(); const drops = useRef();
    const { docked, pool } = useMemo(() => vesicles(), []);
    const count = low ? 130 : 340;
    const ball = useMemo(() => orb(low ? 1 : 2), [low]);
    const grain = useMemo(() => orb(0), []);
    const drop = useMemo(() => {
        const g = grain.clone(); const rnd = dice(71); const from = []; const seed = [];
        for (let i = 0; i < count; i += 1) { const d = docked[i % docked.length]; from.push(CLEFT.pre + 0.16 * ((d[1] - CLEFT.y) ** 2 + (d[2] - CLEFT.z) ** 2), d[1], d[2]); seed.push(rnd(), rnd(), rnd(), rnd()); }
        g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(from), 3));
        g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 4));
        return g;
    }, [grain, docked, count]);
    const mats = useMemo(() => ({
        sac: createSwarmMaterial('sac', uniforms, { roughness: 0.28, clearcoat: 0.7, grain: 22, follow: false }),
        drop: createSwarmMaterial('drop', uniforms, {
            roughness: 0.4, clearcoat: 0.2, grain: 1, follow: false,
            attributes: 'attribute vec3 aFrom; attribute vec4 aSeed; uniform float uRelease; uniform float uNoisy;',
            motion: `
                float age = uRelease - aSeed.x * 0.4;
                float far = mix(1.0, 0.5, uRift);
                float go = clamp(age / mix(0.5, 1.3, uRift), 0.0, 1.0);
                float side = sqrt(go) * mix(0.34, 1.5, uRift);
                vec3 way = aFrom + uRift * ${`vec3(${RIFT.map((v) => v.toFixed(3)).join(', ')})`};
                way.x = mix(way.x, ${(CLEFT.post + 0.12).toFixed(3)}, go * far * (0.75 + 0.35 * aSeed.w));
                way.yz += (aSeed.yz - 0.5) * side;
                way += 0.02 * vec3(sin(uTime * 9.0 + aSeed.y * 60.0), cos(uTime * 8.0 + aSeed.z * 60.0), sin(uTime * 7.0 + aSeed.w * 60.0)) * go;
                float seen = step(0.0, age) * (1.0 - smoothstep(0.75, 1.6, age));
                // Шум: медиатор стоит туманом вокруг щели и никуда не уходит
                vec3 fog = vec3(${((CLEFT.pre + CLEFT.post) / 2).toFixed(3)}, ${CLEFT.y}, ${CLEFT.z + 0.25}) + (aSeed.xyz - 0.5) * vec3(2.3, 2.5, 1.7) * (0.35 + 0.75 * aSeed.w);
                fog += 0.12 * vec3(sin(uTime * (1.0 + aSeed.y) + aSeed.x * 50.0), cos(uTime * (0.8 + aSeed.x) + aSeed.z * 50.0), sin(uTime * 1.3 + aSeed.w * 50.0));
                at = mix(way, fog, uNoisy); grow = max(seen, uNoisy); vLit = mix(1.0, 0.45, uNoisy);`,
            glow: 'totalEmissiveRadiance += diffuseColor.rgb * vLit * 0.55;',
        }),
    }), [uniforms]);
    useDispose(ball, grain, drop, mats.sac, mats.drop);

    useLayoutEffect(() => {
        const rnd = dice(3);
        [...docked, ...pool].forEach((_, i) => { sacs.current.setColorAt(i, C.set(i < docked.length ? '#f4dca0' : (i % 5 ? '#c9d4ee' : '#e6c0dc')).multiplyScalar(0.85 + rnd() * 0.15)); });
        for (let i = 0; i < count; i += 1) { put(drops.current, i, 0, 0, 0, 0.019 + rnd() * 0.009); drops.current.setColorAt(i, C.set(['#ffe45e', '#fff0a0', '#ffc94a', '#ffe45e', '#b8ff7a'][i % 5])); }
        drops.current.instanceMatrix.needsUpdate = true;
    }, [docked, pool, count]);

    useFrame(({ clock }) => {
        const mesh = sacs.current; if (!mesh) return;
        const t = clock.elapsedTime; const age = uniforms.uRelease.value; const rift = uniforms.uRift.value; const noisy = uniforms.uNoisy.value;
        const [dx, dy, dz] = RIFT.map((v) => v * rift);
        docked.forEach((p, i) => {
            let step = 0; let size = 1; let flat = 1;
            // Через раз: за один импульс опустошается не весь причал
            const own = noisy > 0.5 ? ((t * 0.7 + i * 0.61) % 2.6) : (i % 5 < 3 ? age - (i % 4) * 0.06 : -1);
            if (own >= 0) {
                const open = Math.min(1, own / 0.22);
                if (own < 0.9) { flat = 1 - open * 0.96; step = -0.085 * open; size = own < 0.5 ? 1 : Math.max(0.0001, 1 - (own - 0.5) / 0.4); } else { const back = Math.min(1, (own - 0.9) / 1.3); size = back; step = 0.3 * (1 - back) ** 2; }
            }
            put(mesh, i, p[0] + step + dx, p[1] + dy + Math.sin(t * 1.3 + i) * 0.004, p[2] + dz, 0.082 * size * flat, 0.082 * size, 0.082 * size);
        });
        pool.forEach((p, i) => {
            const w = 0.014; put(mesh, docked.length + i, p[0] + dx + Math.sin(t * 0.9 + i * 1.7) * w, p[1] + dy + Math.cos(t * 0.8 + i * 2.3) * w, p[2] + dz + Math.sin(t * 0.7 + i) * w, 0.07 + (i % 4) * 0.004);
        });
        mesh.instanceMatrix.needsUpdate = true;
        drops.current.visible = noisy > 0.01 || (age >= 0 && age < 2.2);
    });

    const many = { frustumCulled: false, raycast: still };
    return (
        <group>
            <instancedMesh key={`s${low}`} ref={sacs} args={[ball, mats.sac, docked.length + pool.length]} receiveShadow={!low} castShadow={!low} {...many} />
            <instancedMesh key={`d${low}`} ref={drops} args={[drop, mats.drop, count]} {...many} />
        </group>
    );
}
