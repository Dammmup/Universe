import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CLEFT, MITO, NUCLEUS, SOMA, dice } from '../../data/cellPlan';
import { createSparkMaterial, createSwarmMaterial } from '../../lib/shaders/cell';
import { orb, put, stand, still, useDispose } from './kit';

const TONE = new THREE.Color();
const tint = (mesh, i, hex, k) => mesh.setColorAt(i, TONE.set(hex).multiplyScalar(k));

/** Белки цитоплазмы: в живой клетке между органеллами нет пустоты. */
function crowd(count) {
    const rnd = dice(23); const out = [];
    while (out.length < count) {
        const q = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; if (q[0] ** 2 + q[1] ** 2 + q[2] ** 2 > 0.8) continue;
        const p = q.map((v, k) => SOMA.c[k] + v * SOMA.r[k]);
        if (p[2] > SOMA.cut + 0.05 || p[2] < -1.7 || Math.hypot(...p.map((v, k) => v - NUCLEUS.c[k])) < NUCLEUS.r + 0.1) continue;
        out.push([...p, 0.011 + 0.026 * rnd() ** 2.4, Math.floor(rnd() * 5)]);
    }
    return out;
}
const PROTEINS = ['#c98fa0', '#86a9c4', '#d0b083', '#9a8cc4', '#8fc0a8'];

const DRIFT = `
    float seed = fract(sin(dot(at, vec3(12.99, 78.23, 37.72))) * 43758.55);
    at += 0.045 * vec3(sin(uTime * (0.5 + seed) + seed * 40.0), cos(uTime * (0.4 + seed * 0.7) + seed * 90.0), sin(uTime * 0.6 + seed * 70.0));
    // Протечка: содержимое клетки вымывает наружу
    float gone = fract(seed * 7.0 + uTime * (0.05 + 0.05 * seed));
    float lost = uLeak * step(0.42, seed);
    at += normalize(at - vec3(-1.5, 0.85, -0.6)) * lost * gone * 3.4;
    grow = 1.0 - lost * smoothstep(0.55, 1.0, gone);`;

/** Сотни мелких тел: рибосомы на листах сети, каналы, рецепторы, белки. */
export function Swarm({ cell, uniforms, low }) {
    const ribo = useRef(); const chan = useRef(); const gate = useRef(); const recep = useRef(); const crowdRef = useRef();
    const n = low ? { ribo: 600, chan: 50, crowd: 420 } : { ribo: 1400, chan: 90, crowd: 1400 };
    // Издали это точки: грани не видны, а гладкие нормали дают округлость
    const grit = useMemo(() => orb(0), []);
    const mats = useMemo(() => ({
        ribo: createSwarmMaterial('ribo', uniforms, { roughness: 0.6, clearcoat: 0.15, grain: 7 }),
        chan: createSwarmMaterial('chan', uniforms, { grain: 14 }),
        recep: createSwarmMaterial('recep', uniforms, {
            grain: 14, follow: false, head: 'uniform float uRelease;',
            // Медиатор сел — канал открылся и вспыхнул
            motion: 'vLit = smoothstep(0.35, 0.5, uRelease) * smoothstep(1.5, 0.7, uRelease) * (1.0 - uRift);',
            glow: 'totalEmissiveRadiance += vec3(0.5, 0.95, 1.3) * vLit * 0.8;',
        }),
        crowd: createSwarmMaterial('crowd', uniforms, { roughness: 0.55, clearcoat: 0.1, grain: 5, head: 'uniform float uLeak;', motion: DRIFT }),
    }), [uniforms]);
    useDispose(grit, ...Object.values(mats));
    const proteins = useMemo(() => crowd(n.crowd), [n.crowd]);
    const seats = useMemo(() => {
        const rnd = dice(31); const out = [];
        for (let i = 0; i < 900 && out.length < 34; i += 1) {
            const a = rnd() * Math.PI * 2; const r = CLEFT.r * Math.sqrt(rnd()); const y = Math.cos(a) * r; const z = Math.sin(a) * r;
            if (CLEFT.z + z > 0.56 || out.some((s) => Math.hypot(s[0] - y, s[1] - z) < 0.13)) continue;
            out.push([y, z]);
        }
        return out;
    }, []);

    useLayoutEffect(() => {
        const rnd = dice(6);
        cell.ribosomes.slice(0, n.ribo).forEach(({ p, n: up, sky }, i) => {
            const s = 0.026 + rnd() * 0.011;
            stand(ribo.current, i, p.map((v, k) => v + up[k] * s * 0.7), up, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], s, 0.86);
            tint(ribo.current, i, rnd() > 0.5 ? '#d9a58c' : '#c98a86', 0.35 + 0.75 * sky);
        });
        cell.channels.slice(0, n.chan).forEach(({ p, n: up }, i) => { stand(chan.current, i, p.map((v, k) => v - up[k] * 0.03), up, [1, 0.2, 0], 0.42); tint(chan.current, i, i % 3 ? '#c98a5c' : '#6f9f98', 1); });
        cell.gates.forEach(({ p, n: up }, i) => { stand(gate.current, i, p, up, [1, 0, 0], 0.4); tint(gate.current, i, '#a98cf0', 1); });
        seats.forEach(([y, z], i) => { stand(recep.current, i, [CLEFT.post + 0.14 * (y * y + z * z) + 0.02, CLEFT.y + y, CLEFT.z + z], [1, 0.12 * y, 0.12 * z], [0, 1, 0], 0.5); tint(recep.current, i, i % 4 ? '#6fc3e8' : '#f0a0c0', 1); });
        proteins.forEach(([x, y, z, s, c], i) => { put(crowdRef.current, i, x, y, z, s, s * 0.8, s * 1.1); tint(crowdRef.current, i, PROTEINS[c], 0.85); });
        [ribo, chan, gate, recep, crowdRef].forEach(({ current: m }) => { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.castShadow = false; m.receiveShadow = !low; });
    }, [cell, proteins, seats, n.ribo, n.chan, low]);

    const many = { frustumCulled: false, raycast: still };
    return (
        <group>
            <instancedMesh key={`r${low}`} ref={ribo} args={[grit, mats.ribo, n.ribo]} {...many} />
            <instancedMesh key={`c${low}`} ref={chan} args={[cell.tools.channel, mats.chan, n.chan]} {...many} />
            <instancedMesh ref={gate} args={[cell.tools.channel, mats.chan, cell.gates.length]} {...many} />
            <instancedMesh ref={recep} args={[cell.tools.receptor, mats.recep, seats.length]} {...many} />
            <instancedMesh key={`p${low}`} ref={crowdRef} args={[grit, mats.crowd, n.crowd]} {...many} />
        </group>
    );
}

/** Искры АТФ от митохондрий и ионы, проходящие через каналы. */
export function Sparks({ cell, uniforms, low }) {
    const { atp, ions } = useMemo(() => {
        const rnd = dice(52); const ball = () => { const y = rnd() * 2 - 1; const a = rnd() * Math.PI * 2; const r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };
        const make = (rows) => {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flatMap((r) => r.p), 3));
            g.setAttribute('aDir', new THREE.Float32BufferAttribute(rows.flatMap((r) => r.d), 3));
            g.setAttribute('aSeed', new THREE.Float32BufferAttribute(rows.flatMap((r) => r.s), 3));
            return g;
        };
        const open = MITO.filter((m) => m.open);
        const count = low ? 90 : 240;
        const atpRows = Array.from({ length: count }, (_, i) => {
            const m = open[i % open.length]; const n = Math.hypot(...m.a); const t = (rnd() - 0.5) * (m.l - m.r); const d = ball(); d[2] = Math.abs(d[2]) * 0.8 + 0.1;
            return { p: m.c.map((v, k) => v + (m.a[k] / n) * t + (k === 2 ? 0.06 : 0)), d: d.map((v) => v * (m.r / 0.36)), s: [rnd(), rnd(), rnd()] };
        });
        const gates = [...cell.channels, ...cell.gates];
        // Последняя треть — струи протечки: видны, только когда мембрана порвана
        const ionRows = Array.from({ length: low ? 160 : 420 }, (_, i) => { const g = gates[i % gates.length]; const leak = i % 3 === 0 ? 1 : 0; return { p: g.p.map((v) => v + leak * (rnd() - 0.5) * 0.3), d: g.n, s: [rnd(), rnd(), leak] }; });
        return { atp: make(atpRows), ions: make(ionRows) };
    }, [cell, low]);
    const mats = useMemo(() => {
        const attributes = 'attribute vec3 aDir; attribute vec3 aSeed;';
        return {
            atp: createSparkMaterial('atp', uniforms, {
                attributes, color: 'vec3(1.7, 0.86, 0.26)',
                path: `float age = fract(aSeed.x + uTime * (0.07 + 0.06 * aSeed.y));
                    at += aDir * (0.12 + 0.85 * age) + 0.07 * vec3(sin(uTime + aSeed.z * 30.0), cos(uTime * 1.2 + aSeed.y * 50.0), 0.0) * age;
                    size = 0.05 + 0.05 * aSeed.z; alpha = smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.3) * (1.0 - uTired);`,
            }),
            ions: createSparkMaterial('ions', uniforms, {
                attributes, color: 'vec3(1.0)',
                path: `float age = fract(aSeed.x + uTime * (0.10 + 0.08 * aSeed.y));
                    float calm = mix(0.55, -0.35, age); float burst = mix(-0.2, 2.1, age);
                    at += aDir * mix(calm, burst, uLeak) + 0.05 * vec3(sin(uTime * 2.0 + aSeed.y * 40.0), cos(uTime * 1.7 + aSeed.x * 60.0), 0.0) * (1.0 + 4.0 * uLeak * age);
                    tint = mix(vec3(0.35, 0.95, 1.4), vec3(1.2, 0.5, 1.3), step(0.5, aSeed.y));
                    size = 0.045 + 0.03 * uLeak; alpha = sin(3.14159 * age) * mix(0.75 * (1.0 - aSeed.z), 1.0, uLeak);`,
            }),
        };
    }, [uniforms]);
    useDispose(atp, ions, mats.atp, mats.ions);
    return (
        <group>
            <points geometry={atp} material={mats.atp} frustumCulled={false} raycast={still} />
            <points geometry={ions} material={mats.ions} frustumCulled={false} raycast={still} />
        </group>
    );
}
