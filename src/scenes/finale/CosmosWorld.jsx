import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { bodyById } from '../../data/skyPlan';
import { BELT, MODEL, modelAngle } from '../../data/finalePlan';
import { dice } from '../../lib/paths';
import { useSkyTextures } from '../../lib/skyAssets';
import { sunFragment, sunVertex } from '../../lib/shaders/sun';
import { plateVertex } from '../../lib/shaders/deepSky';
import { marbleFragment, marbleVertex, orbitGlow, orbitThread, pebbleFragment, pebbleVertex, sunHaze } from '../../lib/shaders/finale';
import { ADD, SHARED, glide, off, pointScale, useGeometry, useShader } from '../cosmos/kit';
import { Jupiter, Mars, Mercury, Neptune, Saturn, Uranus, Venus } from '../cosmos/Planets';

const LIT = [1.0, 0.97, 0.92]; const DIM = [0.34, 0.12, 0.05];
const SUN = 0.135;
const circle = () => { const n = 200; const at = new Float32Array((n + 1) * 3); for (let i = 0; i <= n; i += 1) { const a = (i / n) * Math.PI * 2; at.set([Math.cos(a), i / n, -Math.sin(a)], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(at, 3)); return g; };

/** Планета из «Космоса» на своём месте модели: размер и расстояние условные. */
function Place({ id, still, children }) {
    const ref = useRef();
    useFrame(() => { ref.current.position.copy(still.at[id]); });
    return <group ref={ref}><group scale={MODEL[id].r / bodyById(id).radius}>{children}</group></group>;
}

function Orbit({ id, still, line }) {
    const { a, tone } = MODEL[id];
    const material = useShader(() => ({ ...ADD, vertexShader: orbitThread, fragmentShader: orbitGlow, uniforms: { uColor: { value: new THREE.Color(tone) }, uTurn: { value: 0 }, uLoose: { value: 0 } } }), [tone]);
    useFrame(() => { material.uniforms.uTurn.value = still.turn[id]; material.uniforms.uLoose.value = still.loose; });
    return <line geometry={line} material={material} scale={[a, 1, a]} raycast={off} frustumCulled={false} renderOrder={1} />;
}

/** Космос под стеклом: модель системы, где планеты можно разглядеть. */
export default function CosmosWorld({ rev, rig, index, low, calm }) {
    const maps = useSkyTextures(); const disc = useRef();
    // Место тела внутри своей группы — всегда ноль: двигает её Place
    const still = useMemo(() => ({
        pos: Object.fromEntries(Object.keys(MODEL).map((id) => [id, new THREE.Vector3()])), at: Object.fromEntries(Object.keys(MODEL).map((id) => [id, new THREE.Vector3()])),
        turn: {}, pace: 1, loose: 0, time: 40,
    }), []);
    const line = useGeometry(circle, []);
    const star = useShader(() => ({ vertexShader: sunVertex, fragmentShader: sunFragment, defines: low ? { LIGHT: 1 } : {}, uniforms: { uMap: { value: maps.sun }, uDim: { value: 0 } } }), [maps, low]);
    const haze = useShader(() => ({ ...ADD, vertexShader: plateVertex, fragmentShader: sunHaze, uniforms: { uDim: { value: 0 } } }), []);
    const earth = useShader(() => ({ vertexShader: marbleVertex, fragmentShader: marbleFragment }), []);
    const pebbles = useShader(() => ({ transparent: true, vertexShader: pebbleVertex, fragmentShader: pebbleFragment, uniforms: { uScale: { value: 1 }, uLoose: { value: 0 } } }), []);
    const belt = useGeometry(() => {
        const n = low ? 260 : 900; const rnd = dice(9); const lot = new Float32Array(n * 4);
        for (let i = 0; i < n; i += 1) lot.set([rnd() * Math.PI * 2, BELT.a + (rnd() + rnd() - 1) * BELT.half, (rnd() + rnd() - 1) * 0.022, rnd()], i * 4);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLot', new THREE.BufferAttribute(lot, 4));
        return g;
    }, [low]);
    // Свет планет общий со сценой «Космос»: уходя, возвращаем Солнце в центр мира
    useEffect(() => () => { SHARED.uSunAt.value.set(0, 0, 0); SHARED.uLight.value.setRGB(...LIT); }, []);

    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1); const s = still; const t = state.clock.elapsedTime;
        SHARED.uSunAt.value.copy(rig.at[index]);
        const to = rev.sun ? DIM : LIT; const k = 1 - Math.exp(-dt * 0.9); const c = SHARED.uLight.value; c.setRGB(c.r + (to[0] - c.r) * k, c.g + (to[1] - c.g) * k, c.b + (to[2] - c.b) * k);
        s.loose += ((rev.gravity ? 1 : 0) - s.loose) * (1 - Math.exp(-dt * 0.8)); if (!calm) s.time += dt * (1 - 0.75 * s.loose);
        Object.entries(MODEL).forEach(([id, m], i) => {
            const a = modelAngle(id, s.time); s.turn[id] = a / (Math.PI * 2); const off = s.loose * (0.35 + 0.65 * ((i * 0.618) % 1));
            const r = m.a + (0.93 - m.a) * off * 0.55; s.at[id].set(Math.cos(a) * r, Math.sin(i * 2.4 + 0.6) * off * 0.42 * (1.05 - r), -Math.sin(a) * r);
        });
        star.uniforms.uTime.value = t; pebbles.uniforms.uTime.value = s.time; pebbles.uniforms.uLoose.value = s.loose; pebbles.uniforms.uScale.value = pointScale(state) * rig.size[index];
        haze.uniforms.uDim.value = glide(star.uniforms.uDim, rev.sun ? 1 : 0, delta, 0.9);
        disc.current.rotation.set(0.5, calm ? 0 : t * 0.02, 0.10);
    });
    const body = (id, factor) => ({ sky: still, flipped: !!rev[factor], active: null, low, fine: 0.5, zoom: MODEL[id].r / bodyById(id).radius * rig.k });

    return (
        <>
            <group ref={disc}>
                <mesh material={star} scale={SUN} raycast={off}><sphereGeometry args={[1, 40, 26]} /></mesh>
                {Object.keys(MODEL).map((id) => <Orbit key={id} id={id} still={still} line={line} />)}
                <Place id="mercury" still={still}><Mercury map={maps.mercury} {...body('mercury', 'heating')} /></Place>
                <Place id="venus" still={still}><Venus map={maps.venus} ground={maps.venusGround} {...body('venus', 'venusHeat')} /></Place>
                <Place id="earth" still={still}><mesh material={earth} scale={bodyById('earth').radius} raycast={off}><sphereGeometry args={[1, 24, 16]} /></mesh></Place>
                <Place id="mars" still={still}><Mars map={maps.mars} {...body('mars', 'freezing')} /></Place>
                <Place id="jupiter" still={still}><Jupiter map={maps.jupiter} {...body('jupiter', 'jupiterStorm')} /></Place>
                <Place id="saturn" still={still}><Saturn map={maps.saturn} ring={maps.ring} {...body('saturn', 'saturnRings')} /></Place>
                <Place id="uranus" still={still}><Uranus {...body('uranus')} /></Place>
                <Place id="neptune" still={still}><Neptune map={maps.neptune} {...body('neptune')} /></Place>
                <points geometry={belt} material={pebbles} raycast={off} frustumCulled={false} />
            </group>
            <Billboard><mesh material={haze} scale={0.72} raycast={off} renderOrder={2}><planeGeometry args={[2, 2]} /></mesh></Billboard>
        </>
    );
}
