import React, { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DYING, FALLING, MAX_IMPULSES, MAX_SPARKS, TRAIL } from '../../lib/mindSim';
import { createGlowMaterial } from '../../lib/shaders/mind';
import { dice } from '../../lib/paths';
import { still, useDispose } from '../cell/kit';

const DUST = 160;
/** Пепельно-серый: потемневший нейрон виден на тёмном фоне. */
const ASH = new THREE.Color(0.46, 0.46, 0.5);
const C = new THREE.Color();

/** Всё, что светится точками: ореолы, импульсы с хвостами, искры, взвесь. */
export function Glow({ net, mind, uniforms, named }) {
    const material = useMemo(() => createGlowMaterial(uniforms), [uniforms]);
    const { geometry, dust } = useMemo(() => {
        const most = net.nodes.length + MAX_IMPULSES * (TRAIL + 1) + MAX_SPARKS + DUST;
        const g = new THREE.BufferGeometry();
        [['position', 3], ['aColor', 3], ['aSize', 1]].forEach(([k, size]) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage)));
        const rnd = dice(77); const near = () => (rnd() + rnd() - 1) * 9;
        return { geometry: g, dust: Array.from({ length: DUST }, () => ({ p: new THREE.Vector3(near(), near() * 0.8, near()), s: 0.02 + rnd() * 0.05, f: rnd() * 20 })) };
    }, [net]);
    useDispose(material, geometry);
    useFrame(({ clock }) => {
        const { sim } = mind; const P = sim.params; const t = clock.elapsedTime; let n = 0;
        const [at, color, size] = ['position', 'aColor', 'aSize'].map((k) => geometry.getAttribute(k));
        const dot = (x, y, z, c, s) => { at.setXYZ(n, x, y, z); color.setXYZ(n, c.r, c.g, c.b); size.setX(n, s); n += 1; };
        dust.forEach(({ p, s, f }) => dot(p.x + Math.sin(t * 0.11 + f) * 0.5, p.y + Math.sin(t * 0.07 + f * 2) * 0.5, p.z, C.copy(sim.color).multiplyScalar(0.1 + 0.08 * Math.sin(t * 0.5 + f)), s));
        net.nodes.forEach((node, i) => {
            const p = sim.pos[i]; const mark = named.has(node.factor);
            const lum = (mark ? 0.2 : 0.06) + (sim.glow[i] / (1 + sim.glow[i])) * 0.62 + sim.breathe * 0.2 - P.dim * 0.1;
            C.copy(sim.color).multiplyScalar(Math.max(0.02, lum) * sim.health[i]);
            if (sim.state[i] === DYING || sim.state[i] === FALLING) C.copy(ASH).multiplyScalar(0.25 * Math.min(1, Math.max(0, 1.3 + sim.fall[i] / 8)));
            dot(p.x, p.y, p.z, C, (mark ? 0.95 : 0.6) * (0.85 + sim.glow[i] * 0.5));
        });
        // Сотни импульсов разом слились бы в белое пятно: в толпе каждый тише
        const crowd = 1 / (1 + sim.impulses.reduce((k, imp) => k + imp.live, 0) / 90);
        sim.impulses.forEach((imp) => {
            if (!imp.live) return;
            const head = 0.44 * imp.r;
            dot(imp.p.x, imp.p.y, imp.p.z, C.copy(imp.color).multiplyScalar(imp.alpha * 2.3 * crowd), head);
            imp.trail.forEach((v, k) => { const fall = 1 - (k + 1) / (TRAIL + 1); dot(v.x, v.y, v.z, C.copy(imp.color).multiplyScalar(imp.alpha * fall * 0.7 * crowd), head * (0.35 + 0.55 * fall)); });
        });
        sim.sparks.forEach((k) => { if (k.life > 0) dot(k.p.x, k.p.y, k.p.z, C.copy(k.color).multiplyScalar(k.life * 1.3), k.size * (0.5 + 0.5 * k.life)); });
        geometry.setDrawRange(0, n);
        [at, color, size].forEach((x) => { x.needsUpdate = true; });
    });
    return <points geometry={geometry} material={material} renderOrder={3} frustumCulled={false} raycast={still} />;
}
