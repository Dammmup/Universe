import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { locationById } from '../../data/locations';
import { CHIMNEYS, GROUND, MILL, RINGS, TOWNS, discGeometry, landmarkGeometry, lanternGeometry, planTexture, plotHouses, sailsGeometry, townAt, trafficGeometry } from '../../lib/metropolisForms';
import { carVertex, dotFragment, houseFragment, houseVertex, lanternVertex, markFragment, markVertex, streetFragment, streetVertex, trainFragment, trainVertex, underFragment } from '../../lib/shaders/metropolis';
import { useDispose } from '../cell/kit';
import { ADD, glide, off, pointScale, useGeometry, useShader } from '../cosmos/kit';
import { Puff } from './Puff';
import { lean } from './lean';

/** Обороты, после которых городу лучше: свет они не гасят. */
const KIND = new Set(['aging', 'inequality', 'ecology', 'war']);
/** Факторы, от которых район темнеет сразу весь. */
const BLACKOUT = new Set(['energy', 'progress', 'urbanization', 'connectivity']);
const factorsOf = (id) => locationById(id)?.factors ?? [];
const darkOf = (id, rev) => factorsOf(id).reduce((v, f) => v + (!rev[f] || KIND.has(f) ? 0 : BLACKOUT.has(f) ? 0.75 : 0.22), 0);
const CARS = 5; const polar = (k, u, v) => { const [x, z] = townAt(k, u, v); return [Math.atan2(z, x), Math.hypot(x, z)]; };

function Homes({ bed, shared }) {
    const ref = useRef();
    const material = useShader(() => ({ vertexShader: houseVertex, fragmentShader: houseFragment, defines: bed.form === 'tree' ? { TREE: 1 } : {}, uniforms: shared }), [bed, shared]);
    useLayoutEffect(() => { ref.current.instanceMatrix.array.set(bed.matrices); ref.current.instanceMatrix.needsUpdate = true; }, [bed]);
    useFrame(({ clock }) => { material.uniforms.uTime.value = clock.elapsedTime; });
    return <instancedMesh ref={ref} args={[bed.geometry, material, bed.count]} raycast={off} frustumCulled={false} />;
}

/** Кольцевая дорога на опорах и поезд на ней. */
function Loop({ stop, calm }) {
    const train = useRef(); const at = useRef(0);
    const material = useShader(() => ({ vertexShader: trainVertex, fragmentShader: trainFragment }), []);
    useFrame((_, delta) => { if (!calm) at.current += Math.min(delta, 0.1) * 0.10 * (1 - stop.value); train.current.rotation.y = at.current; });
    return (
        <group position={[0, 0.030, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} raycast={off}><torusGeometry args={[RINGS[1], 0.0022, 6, 180]} /><meshStandardMaterial color="#4a5058" roughness={0.6} /></mesh>
            <group ref={train}>{Array.from({ length: CARS }, (_, i) => <group key={i} rotation={[0, i * 0.047, 0]}><mesh material={material} position={[RINGS[1], 0.002, 0]} scale={[0.008, 0.009, 0.029]} raycast={off}><boxGeometry args={[1, 1, 1]} /></mesh></group>)}</group>
        </group>
    );
}

/** Общество под стеклом: ночь над городом, где сошлись семь столиц. */
export default function SocietyWorld({ rev, rig, index, low, calm }) {
    const stand = useRef(); const root = useRef(); const sails = useRef();
    const beds = useMemo(() => plotHouses(low), [low]); useGeometry(() => beds.map((b) => b.geometry), [beds]);
    const [disc, bowl] = useGeometry(() => discGeometry(low), [low]);
    const [marks, blades, cars, lights] = useGeometry(() => [landmarkGeometry(), sailsGeometry(), trafficGeometry(low), lanternGeometry()], [low]);
    const plan = useMemo(() => planTexture(low ? 384 : 640), [low]); useDispose(plan);
    const shared = useMemo(() => ({ uDark: { value: new Float32Array(7) }, uGreen: { value: new Float32Array(7) }, uRuin: { value: 0 }, uFlood: { value: 0 }, uDry: { value: 0 }, uNeon: { value: 1 }, uStill: { value: 0 }, uJam: { value: 0 }, uPeace: { value: 0 }, uWar: { value: 1 }, uSmoke: { value: 1 }, uScale: { value: 1 }, uPlan: { value: plan }, uSpin: { value: new THREE.Matrix3() } }), [plan]);
    const street = useShader(() => ({ vertexShader: streetVertex, fragmentShader: streetFragment, uniforms: shared }), [shared]);
    const under = useShader(() => ({ side: THREE.DoubleSide, vertexShader: streetVertex, fragmentShader: underFragment, uniforms: shared }), [shared]);
    const mark = useShader(() => ({ side: THREE.DoubleSide, vertexShader: markVertex, fragmentShader: markFragment, uniforms: shared }), [shared]);
    const traffic = useShader(() => ({ ...ADD, vertexShader: carVertex, fragmentShader: dotFragment, uniforms: shared }), [shared]);
    const lanterns = useShader(() => ({ ...ADD, vertexShader: lanternVertex, fragmentShader: dotFragment, uniforms: shared }), [shared]);

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const u = shared; const dt = Math.min(delta, 0.1); const k = 1 - Math.exp(-dt * 1.1);
        TOWNS.forEach((id, i) => { u.uDark.value[i] += (Math.min(1, darkOf(id, rev)) - u.uDark.value[i]) * k; const green = (id === 'mumbai' && rev.urbanization) || (id === 'shenzhen' && rev.ecology) || (id === 'newyork' && rev.skyline) ? 1 : 0; u.uGreen.value[i] += (green - u.uGreen.value[i]) * k; });
        Object.entries({ uRuin: rev.skyline, uFlood: rev.dikes, uDry: rev.nile, uNeon: !rev.progress, uStill: rev.transit, uJam: rev.cycling, uPeace: rev.war, uWar: !rev.war, uSmoke: !(rev.ecology || rev.manufacturing) }).forEach(([key, on]) => glide(u[key], on ? 1 : 0, delta, 0.9));
        u.uScale.value = pointScale(state) * rig.size[index]; [street, under, mark, traffic, lanterns].forEach((m) => { m.uniforms.uTime.value = t; });
        if (!calm) { root.current.rotation.y -= dt * 0.05; sails.current.rotation.x = t * 0.5; }
        lean(stand.current, state.camera, 0.28); root.current.updateWorldMatrix(true, false); u.uSpin.value.setFromMatrix4(root.current.matrixWorld).multiplyScalar(1 / Math.max(1e-5, root.current.matrixWorld.getMaxScaleOnAxis()));
    });
    const [mx, mz] = townAt(...MILL); const turnTo = (k) => -k * ((Math.PI * 2) / 7);
    return (
        <group ref={stand}>
            <group ref={root} position={[0, GROUND, 0]} rotation={[0, 1.0, 0]}>
                <mesh geometry={disc} material={street} raycast={off} />
                <mesh geometry={bowl} material={under} raycast={off} />
                {beds.map((bed) => <Homes key={bed.form} bed={bed} shared={shared} />)}
                <mesh geometry={marks} material={mark} raycast={off} />
                <group position={[mx, 0.041, mz]} rotation={[0, turnTo(6), 0]}><mesh ref={sails} geometry={blades} material={mark} position={[0.012, 0, 0]} raycast={off} /></group>
                <Loop stop={shared.uStill} calm={calm} />
                <points geometry={cars} material={traffic} raycast={off} frustumCulled={false} renderOrder={5} />
                <points geometry={lights} material={lanterns} raycast={off} frustumCulled={false} renderOrder={9} />
                {CHIMNEYS.map(([a, b], i) => <Puff key={b + a} kind={1} at={[...polar(2, 0.80 + a, 0.02 + b), 0.235]} size={[0.06, 0.105, 1]} seed={0.2 + i * 0.27} power={shared.uSmoke} fire={0.06} upright />)}
                {/* Война: горит окраина на стыке районов; мир гасит пожар и зажигает фонари */}
                {[[5.83, 0.84, 0.15, 0.16], [5.92, 0.77, 0.11, 0.12]].map(([a, r, h, w]) => <Puff key={a} kind={1} at={[a, r, h]} size={[w, h, 1]} seed={a} power={shared.uWar} upright />)}
            </group>
        </group>
    );
}
