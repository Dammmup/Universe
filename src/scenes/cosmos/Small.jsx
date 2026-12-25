import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { BELT, COMET, YEAR, bodyById } from '../../data/skyPlan';
import { beltMeshes } from '../../lib/skyAssets';
import { beltFragment, beltVertex, comaFragment, plateVertex, tailFragment, tailVertex } from '../../lib/shaders/deepSky';
import { ADD, glide, off, pick, pointScale, useGeometry, useShader } from './kit';

/** Угловая скорость камня на единичном радиусе — тот же закон, что у планет. */
const RATE = ((Math.PI * 2 * bodyById('earth').a ** 1.5) / YEAR).toFixed(4);

/** Пояс астероидов: каждый камень идёт по своей орбите, считает её видеокарта. */
export function Belt({ sky, low }) {
    const rocks = useGeometry(() => beltMeshes(low ? 1500 : 7800), [low]);
    const material = useShader(() => ({ transparent: true, vertexShader: beltVertex, fragmentShader: beltFragment, defines: { RATE }, uniforms: { uLoose: { value: 0 }, uPixel: { value: 0.001 } } }), []);
    useFrame((state) => {
        material.uniforms.uTime.value = sky.time; material.uniforms.uLoose.value = sky.loose * sky.loose; material.uniforms.uPixel.value = 1 / pointScale(state);
    });
    return <group name="belt" userData={BELT}>{rocks.map((g, i) => <mesh key={i} geometry={g} material={material} raycast={off} frustumCulled={false} />)}</group>;
}

const PERIHELION = COMET.a * (1 - COMET.e);

/** Лента хвоста: x — поперёк, y — вдоль. */
const ribbon = () => { const g = new THREE.PlaneGeometry(2, 1, 12, 60); g.translate(0, 0.5, 0); return g; };

/** Комета: чем ближе к Солнцу, тем быстрее бежит и тем длиннее хвосты. */
export function Comet({ sky, slowed, onSelect }) {
    const root = useRef(); const ice = useMemo(() => new THREE.Color('#d8d2c6'), []);
    const shared = useMemo(() => ({ uHead: { value: new THREE.Vector3() }, uAnti: { value: new THREE.Vector3(1, 0, 0) }, uBack: { value: new THREE.Vector3(0, 0, 1) }, uGlow: { value: 1 } }), []);
    const tail = (ion, bend, wide) => () => ({ ...ADD, side: THREE.DoubleSide, vertexShader: tailVertex, fragmentShader: tailFragment, uniforms: { ...shared, uIon: { value: ion }, uBend: { value: bend }, uWide: { value: new THREE.Vector2(...wide) }, uLength: { value: 10 } } });
    const gas = useShader(tail(1, 0.05, [0.12, 1.5]), []);
    const dust = useShader(tail(0, 0.55, [0.16, 4.6]), []);
    const coma = useShader(() => ({ ...ADD, vertexShader: plateVertex, fragmentShader: comaFragment, uniforms: { uGlow: shared.uGlow } }), []);
    const strip = useGeometry(ribbon, []);
    useFrame((state, delta) => {
        const p = sky.pos.comet; const near = PERIHELION / p.length();
        root.current?.position.copy(p);
        shared.uHead.value.copy(p); shared.uAnti.value.copy(p).normalize(); shared.uBack.value.copy(sky.cometWay).negate();
        // У Солнца лёд испаряется сильнее: хвост вырастает и ярчает
        const grown = Math.min(1, near ** 0.9);
        gas.uniforms.uLength.value = 4 + 30 * grown; dust.uniforms.uLength.value = 2.5 + 19 * grown;
        glide(shared.uGlow, (0.25 + 1.15 * grown) * (slowed ? 0.45 : 1), delta, 2);
        [gas, dust].forEach((m) => { m.uniforms.uTime.value += Math.min(delta, 0.1) * (slowed ? 0.35 : 1); });
    });
    return (
        <>
            <mesh geometry={strip} material={dust} raycast={off} frustumCulled={false} renderOrder={4} />
            <mesh geometry={strip} material={gas} raycast={off} frustumCulled={false} renderOrder={5} />
            <group ref={root}>
                <mesh raycast={off}><icosahedronGeometry args={[COMET.radius, 3]} /><meshBasicMaterial color={ice} /></mesh>
                <Billboard><mesh material={coma} scale={2.3} raycast={off} renderOrder={6}><planeGeometry args={[2, 2]} /></mesh></Billboard>
                <mesh visible={false} {...pick(onSelect, 'acceleration')}><sphereGeometry args={[1.8, 12, 8]} /></mesh>
            </group>
        </>
    );
}
