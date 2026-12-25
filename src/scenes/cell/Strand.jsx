import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DNA, curve, dice } from '../../data/cellPlan';
import { createSwarmMaterial } from '../../lib/shaders/cell';
import { damp, frames, orb, stand, still, tick, useDispose } from './kit';

const N = DNA.pairs;
const R = 0.15;
/** Десять с половиной пар на виток; между нитями — малая и большая бороздки. */
const TURN = (Math.PI * 2) / 10.5;
const GROOVE = 2.45;
const LETTERS = ['#3fd07e', '#ff6464', '#ffc23d', '#4aa2ff'].map((c) => new THREE.Color(c));
const PAIR = [1, 0, 3, 2];
const SPINE = [new THREE.Color('#eef0fa'), new THREE.Color('#aebcf0')];
const HURT = new THREE.Color(1.9, 0.14, 0.12); const GREY = new THREE.Color('#8d9bb3'); const C = new THREE.Color();
const A = [0, 0, 0]; const B = [0, 0, 0]; const MID = [0, 0, 0]; const TO = [0, 0, 0];

/**
 * Двойная спираль: бусины остова и ступени из четырёх букв. По ней ходит
 * белок ремонта; буквы изредка меняются — это и есть мутация.
 */
export function Strand({ cell, uniforms, rev, low }) {
    const beads = useRef(); const rungs = useRef(); const clampRef = useRef();
    const ball = useMemo(() => orb(low ? 0 : 1), [low]);
    const rod = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), []);
    const skin = useMemo(() => createSwarmMaterial('strand', uniforms, { roughness: 0.34, clearcoat: 0.5, grain: 3, follow: false }), [uniforms]);
    const body = useMemo(() => createSwarmMaterial('clamp', uniforms, { roughness: 0.42, clearcoat: 0.5, grain: 9, follow: false }), [uniforms]);
    useDispose(ball, rod, skin, body);
    const path = useMemo(() => frames(curve(DNA.p, N)), []);
    const live = useRef(null);
    useLayoutEffect(() => {
        const rnd = dice(4);
        live.current = {
            rnd, letters: Array.from({ length: N }, () => Math.floor(rnd() * 4)),
            // Доля разрыва и свечение свежей правки у каждой пары
            broken: new Float32Array(N), glow: new Float32Array(N), warm: new Float32Array(N),
            turn: 0, spin: 1, at: 0.2, way: 1, hurt: 1, swap: 2, held: 1,
        };
        [20, 47].forEach((i) => { live.current.broken[i] = 1; });
        clampRef.current.setColorAt(0, C.set('#58d6a0'));
    }, []);

    useFrame((_, delta) => {
        const s = live.current; const dt = tick(delta);
        if (!s || !beads.current) return;
        const frozen = uniforms.uFrost.value; const sick = rev.dnaRepair;
        s.spin = damp(s.spin, rev.mutation ? 0 : 1, 1.5, dt); s.turn += dt * 0.42 * s.spin;
        s.held = damp(s.held, sick ? 0 : 1, 2, dt);
        // Белок ремонта ходит по нити туда и обратно; у разрыва задерживается
        const here = 6 + s.at * (N - 13); const near = Math.round(here); const stuck = s.broken[near] > 0.05 && !sick;
        s.at += dt * (stuck ? 0.012 : 0.075) * s.way * s.held;
        if (s.at > 1 || s.at < 0) { s.at = Math.min(1, Math.max(0, s.at)); s.way *= -1; }
        // Новые повреждения. Когда чинить некому, они копятся
        s.hurt -= dt;
        if (s.hurt < 0) {
            const i = 8 + Math.floor(s.rnd() * (N - 16)); const total = s.broken.reduce((a, v) => a + (v > 0.5), 0);
            if (sick ? total < 26 : total < 3 && Math.abs(i - here) > 9) s.broken[i] = Math.max(s.broken[i], 0.51);
            s.hurt = sick ? 0.28 : 2.6;
        }
        // Мутация: буква сменилась — вспышка; при стагнации текст застыл
        s.swap -= dt;
        if (s.swap < 0) { if (!rev.mutation) { const i = 10 + Math.floor(s.rnd() * (N - 20)); s.letters[i] = Math.floor(s.rnd() * 4); s.warm[i] = 1; } s.swap = 1.7; }

        for (let i = 0; i < N; i += 1) {
            if (s.broken[i] > 0.5) s.broken[i] = Math.min(1, s.broken[i] + dt * 2);
            if (!sick && Math.abs(i - here) < 1.2 && s.broken[i] > 0) { s.broken[i] = Math.max(0, Math.min(0.5, s.broken[i]) - dt * 0.8); if (s.broken[i] === 0) s.glow[i] = 1; }
            s.glow[i] = Math.max(0, s.glow[i] - dt * 0.7); s.warm[i] = Math.max(0, s.warm[i] - dt * 0.45);
            const { p, u, v, t } = path[i];
            // Концы нити тоньше: там она уходит в хроматин
            const end = Math.min(1, Math.min(i, N - 1 - i) / 7); const thin = 0.25 + 0.75 * end; const gap = s.broken[i];
            const r = R * thin * (1 + gap * 0.42); const a = i * TURN + s.turn; const slip = gap * 0.05 * Math.sin(i * 7.3);
            const ca = Math.cos(a); const sa = Math.sin(a); const cb = Math.cos(a + GROOVE); const sb = Math.sin(a + GROOVE);
            for (let k = 0; k < 3; k += 1) { A[k] = p[k] + (u[k] * ca + v[k] * sa) * r + t[k] * slip; B[k] = p[k] + (u[k] * cb + v[k] * sb) * r - t[k] * slip; MID[k] = (A[k] + B[k]) / 2; }
            // Две бусины на пару с каждой стороны: фосфат и сахар
            const half = TURN / 2; const cc = Math.cos(a + half); const sc = Math.sin(a + half); const cd = Math.cos(a + half + GROOVE); const sd = Math.sin(a + half + GROOVE);
            const next = path[Math.min(N - 1, i + 1)].p; const big = 0.047 * thin; const small = 0.038 * thin * (1 - gap);
            [[A, big, 0], [B, big, 1]].forEach(([q, size, side], k) => { stand(beads.current, i * 4 + k, q, t, u, size); beads.current.setColorAt(i * 4 + k, C.copy(SPINE[side]).lerp(GREY, frozen * 0.7).lerp(HURT, gap * 0.8)); });
            for (let k = 0; k < 3; k += 1) { const m = (p[k] + next[k]) / 2; A[k] = m + (u[k] * cc + v[k] * sc) * R * 0.94 * thin; TO[k] = m + (u[k] * cd + v[k] * sd) * R * 0.94 * thin; }
            stand(beads.current, i * 4 + 2, A, t, u, small); stand(beads.current, i * 4 + 3, TO, t, u, small);
            beads.current.setColorAt(i * 4 + 2, C.set('#c98a5a').lerp(GREY, frozen * 0.7)); beads.current.setColorAt(i * 4 + 3, C.set('#b07a66').lerp(GREY, frozen * 0.7));
            for (let k = 0; k < 3; k += 1) A[k] = p[k] + (u[k] * ca + v[k] * sa) * r + t[k] * slip;
            // Ступень — две половинки разного цвета; при разрыве не сходятся
            const reach = Math.hypot(A[0] - MID[0], A[1] - MID[1], A[2] - MID[2]) * (1 - gap * 0.55); const letter = s.letters[i];
            [[A, letter], [B, PAIR[letter]]].forEach(([q, l], k) => {
                for (let c = 0; c < 3; c += 1) TO[c] = MID[c] - q[c];
                stand(rungs.current, i * 2 + k, q, TO, t, 0.03 * thin, reach / (0.03 * thin));
                C.copy(LETTERS[l]).lerp(GREY, frozen * 0.92).lerp(HURT, gap);
                if (s.warm[i] > 0) C.lerp(TONES.warm, s.warm[i] * 0.85);
                if (s.glow[i] > 0) C.lerp(TONES.glow, s.glow[i] * 0.85);
                rungs.current.setColorAt(i * 2 + k, C);
            });
        }
        [beads.current, rungs.current].forEach((m) => { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
        const f = path[Math.min(N - 1, Math.max(0, near))]; const g = path[Math.min(N - 1, near + 1)]; const k = here - Math.floor(here);
        for (let c = 0; c < 3; c += 1) A[c] = f.p[c] + (g.p[c] - f.p[c]) * (k > 0.5 ? k - 1 : k) + (1 - s.held) * [0.5, 0.9, 0.6][c];
        // Ось скобы — вдоль нити, она проворачивается вместе с бороздкой
        const w = here * TURN * 0.5 + s.turn; for (let c = 0; c < 3; c += 1) B[c] = f.u[c] * Math.cos(w) + f.v[c] * Math.sin(w);
        stand(clampRef.current, 0, A, B, f.t, 0.78 * (0.02 + 0.98 * s.held));
        clampRef.current.instanceMatrix.needsUpdate = true;
    });

    return (
        <group>
            <instancedMesh key={`b${low}`} ref={beads} args={[ball, skin, N * 4]} frustumCulled={false} raycast={still} castShadow={!low} />
            <instancedMesh ref={rungs} args={[rod, skin, N * 2]} frustumCulled={false} raycast={still} />
            <instancedMesh ref={clampRef} args={[cell.tools.clamp, body, 1]} frustumCulled={false} raycast={still} castShadow={!low} />
        </group>
    );
}
const TONES = { warm: new THREE.Color(3.0, 1.7, 0.35), glow: new THREE.Color(0.5, 2.8, 1.1) };
