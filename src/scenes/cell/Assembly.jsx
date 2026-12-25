import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GOLGI, LINES, MESSAGE, NUCLEUS, curve, dice, tubules } from '../../data/cellPlan';
import { createSwarmMaterial } from '../../lib/shaders/cell';
import { frames, orb, put, rideAt, stand, still, tick, useDispose } from './kit';

const C = new THREE.Color();
const CHAIN = 30;
const SIZE = 0.19;
/** Аминокислоты разные — и бусины разных цветов. */
const AMINO = ['#ffb0dc', '#ffd27a', '#9fe0c0', '#a9c0ff', '#ff9a8a'].map((c) => new THREE.Color(c));
const RUST = new THREE.Color('#8a5a30');

/** Две формы одной цепочки: растянутая у выхода из рибосомы и свёрнутая. */
function shapes() {
    const rnd = dice(14); const loose = []; const tight = []; const messy = [];
    let p = [0, 0, 0]; let q = [0, 0, 0];
    for (let i = 0; i < CHAIN; i += 1) {
        const a = i * 0.9;
        loose.push([Math.cos(a) * 0.055 + Math.sin(i * 0.31) * 0.06, i * 0.021, Math.sin(a) * 0.055]);
        // Клубок: соседние бусины рядом, но цепь всё время возвращается к центру
        const step = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]; p = p.map((v, k) => v * 0.72 + step[k] * 0.13); tight.push([p[0], p[1] + 0.2, p[2]]);
        const wild = [rnd() - 0.5, rnd() - 0.42, rnd() - 0.5]; q = q.map((v, k) => v * 0.93 + wild[k] * 0.17); messy.push(q);
    }
    return { loose, tight, messy };
}

/**
 * Полисома: по одной матричной РНК идут пять рибосом, из каждой растёт
 * цепочка и на ходу сворачивается в белок. При сбое — слипается комками.
 */
export function Assembly({ cell, uniforms, low }) {
    const big = useRef(); const small = useRef(); const chain = useRef(); const clumps = useRef();
    const line = useMemo(() => curve(MESSAGE.p, 90), []);
    const path = useMemo(() => frames(line, [0, 0.35, 1]), [line]);
    const forms = useMemo(() => shapes(), []);
    const cord = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(...p))), 160, 0.013, 6), [line]);
    const ball = useMemo(() => orb(low ? 0 : 1), [low]);
    const mats = useMemo(() => ({
        half: createSwarmMaterial('subunit', uniforms, { roughness: 0.5, clearcoat: 0.25, grain: 12, follow: false }),
        bead: createSwarmMaterial('amino', uniforms, { roughness: 0.35, clearcoat: 0.5, grain: 2, follow: false }),
        clump: createSwarmMaterial('clump', uniforms, {
            roughness: 0.62, clearcoat: 0.25, grain: 14, follow: false, head: 'uniform float uClump;',
            motion: 'float seed = fract(sin(dot(at, vec3(12.99, 78.23, 37.72))) * 43758.55); grow = smoothstep(seed * 0.6, seed * 0.6 + 0.4, uClump) * (1.0 + 0.05 * sin(uTime * 0.8 + seed * 30.0)); transformed *= 1.0 + 0.22 * sin(position.x * 5.0 + seed * 40.0) * sin(position.y * 6.0) * sin(position.z * 5.0 + seed * 9.0);',
        }),
        cord: new THREE.MeshStandardMaterial({ color: '#ff9fd0', emissive: '#5a1840', roughness: 0.4 }),
    }), [uniforms]);
    useDispose(cord, ball, ...Object.values(mats));
    // Комки ложатся между листами сети и у аппарата Гольджи
    const heaps = useMemo(() => {
        const rnd = dice(61);
        return Array.from({ length: 64 }, (_, i) => {
            const home = i % 3 === 0 ? GOLGI.c : [NUCLEUS.c[0] + Math.cos(i * 1.7) * 1.75, NUCLEUS.c[1] + Math.sin(i * 1.7) * 1.7, 0.45];
            return [home[0] + (rnd() - 0.5) * 0.8, home[1] + (rnd() - 0.5) * 0.7, home[2] + rnd() * 0.4 + (i % 3 ? 0 : 0.3), 0.045 + rnd() * 0.085];
        });
    }, []);
    useLayoutEffect(() => {
        heaps.forEach(([x, y, z, s], i) => { put(clumps.current, i, x, y, z, s, s * 0.8, s); clumps.current.setColorAt(i, C.set(i % 2 ? '#a8742f' : '#8b5a34')); });
        for (let i = 0; i < MESSAGE.ribosomes; i += 1) { big.current.setColorAt(i, C.set('#cfa08a')); small.current.setColorAt(i, C.set('#8fa5d6')); }
        clumps.current.instanceMatrix.needsUpdate = true;
    }, [heaps]);
    const ride = useRef({ go: 0, spot: { p: [0, 0, 0], t: [0, 0, 0], u: [0, 0, 0] } });

    useFrame((_, delta) => {
        if (!big.current) return;
        const r = ride.current; const bad = uniforms.uClump.value; const { spot } = r;
        r.go += tick(delta) * 0.02 * (1 - 0.6 * bad) * (1 - 0.85 * uniforms.uTired.value);
        for (let i = 0; i < MESSAGE.ribosomes; i += 1) {
            const s = (r.go + i / MESSAGE.ribosomes) % 1; rideAt(path, 0.03 + s * 0.94, spot);
            // У концов РНК рибосома собирается и распадается: растёт и тает
            const size = SIZE * Math.min(1, s * 14, (1 - s) * 14);
            stand(big.current, i, spot.p, spot.u, spot.t, size); stand(small.current, i, spot.p, spot.u, spot.t, size);
            const side = [spot.u[1] * spot.t[2] - spot.u[2] * spot.t[1], spot.u[2] * spot.t[0] - spot.u[0] * spot.t[2], spot.u[0] * spot.t[1] - spot.u[1] * spot.t[0]];
            const made = s * CHAIN; const fold = THREE.MathUtils.smoothstep(s, 0.35, 0.85);
            for (let k = 0; k < CHAIN; k += 1) {
                // Последняя добавленная бусина сидит в рибосоме, первая — дальше всех
                const place = Math.max(0, made - k); const grown = Math.min(1, place) * Math.min(1, (1 - s) * 10);
                const L = forms.loose[Math.min(CHAIN - 1, Math.floor(place))]; const T = forms.tight[k]; const W = forms.messy[k];
                const m = [0, 1, 2].map((c) => { const good = L[c] + (T[c] - L[c]) * fold; return good + (W[c] * 0.9 + (c === 1 ? 0.12 : 0) - good) * bad; });
                const q = [0, 1, 2].map((c) => spot.p[c] + spot.t[c] * m[0] + spot.u[c] * (m[1] + SIZE * 0.82) + side[c] * m[2]);
                put(chain.current, i * CHAIN + k, q[0], q[1], q[2], 0.026 * grown * (1 + 0.25 * bad));
                chain.current.setColorAt(i * CHAIN + k, C.copy(AMINO[(k * 7 + i) % 5]).lerp(RUST, bad * 0.85));
            }
        }
        [big, small, chain].forEach(({ current: m }) => { m.instanceMatrix.needsUpdate = true; });
        chain.current.instanceColor.needsUpdate = true;
        clumps.current.visible = bad > 0.01;
    });

    const many = { frustumCulled: false, raycast: still };
    return (
        <group>
            <mesh geometry={cord} material={mats.cord} raycast={still} />
            <instancedMesh ref={big} args={[cell.tools.big, mats.half, MESSAGE.ribosomes]} castShadow={!low} {...many} />
            <instancedMesh ref={small} args={[cell.tools.small, mats.half, MESSAGE.ribosomes]} castShadow={!low} {...many} />
            <instancedMesh key={`c${low}`} ref={chain} args={[ball, mats.bead, MESSAGE.ribosomes * CHAIN]} {...many} />
            <instancedMesh key={`h${low}`} ref={clumps} args={[ball, mats.clump, heaps.length]} {...many} />
        </group>
    );
}

/**
 * Перевозки: моторные белки шагают по микротрубочкам и тянут пузырьки. Без
 * АТФ шаг обрывается, груз провисает.
 */
export function Cargo({ cell, uniforms, low }) {
    const motors = useRef(); const loads = useRef();
    const ball = useMemo(() => orb(low ? 1 : 2), [low]);
    const mats = useMemo(() => ({
        motor: createSwarmMaterial('motor', uniforms, { grain: 20, follow: false }),
        load: createSwarmMaterial('load', uniforms, { roughness: 0.3, clearcoat: 0.6, grain: 26, follow: false }),
    }), [uniforms]);
    useDispose(ball, mats.motor, mats.load);
    const rails = useMemo(() => tubules().slice(0, LINES).map((l) => frames(l)), []);
    const live = useRef({ go: 0, spot: { p: [0, 0, 0], t: [0, 0, 0], u: [0, 0, 0] } });
    useLayoutEffect(() => {
        for (let i = 0; i < LINES * 2; i += 1) { motors.current.setColorAt(i, C.set('#f2c0d8')); loads.current.setColorAt(i, C.set(['#8fd0d8', '#e0a8c8', '#e6cf8c'][i % 3])); }
    }, []);
    useFrame((_, delta) => {
        if (!motors.current) return;
        const s = live.current; const tired = uniforms.uTired.value; const { spot } = s;
        s.go += tick(delta) * (1 - tired);
        for (let i = 0; i < LINES * 2; i += 1) {
            const way = i % 3 === 2 ? -1 : 1; const own = 0.032 + (i % 4) * 0.006;
            const f = (((s.go * own * way + i * 0.37) % 1) + 1) % 1; rideAt(rails[i % LINES], f, spot);
            // За краем разреза груза всё равно не видно — там он и меняется
            const seen = Math.min(1, f * 9, (0.86 - f) * 9); const size = Math.max(0.0001, seen);
            const bob = Math.abs(Math.sin(s.go * 7 + i * 2)) * 0.012 * (1 - tired);
            const up = [spot.u[0], spot.u[1] - tired * 1.1, spot.u[2]]; const l = Math.hypot(...up); const r = 0.075 + (i % 3) * 0.014;
            const base = spot.p.map((v, k) => v + (up[k] / l) * (0.018 + bob));
            stand(motors.current, i, base, up, spot.t.map((v) => v * way), 0.62 * size);
            const h = 0.165 + r * 0.9; put(loads.current, i, base[0] + (up[0] / l) * h, base[1] + (up[1] / l) * h, base[2] + (up[2] / l) * h, r * size);
        }
        motors.current.instanceMatrix.needsUpdate = true; loads.current.instanceMatrix.needsUpdate = true;
    });
    const many = { frustumCulled: false, raycast: still, castShadow: !low };
    return (
        <group>
            <instancedMesh ref={motors} args={[cell.tools.motor, mats.motor, LINES * 2]} {...many} />
            <instancedMesh key={`l${low}`} ref={loads} args={[ball, mats.load, LINES * 2]} {...many} />
        </group>
    );
}
