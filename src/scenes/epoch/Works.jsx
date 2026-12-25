import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { useEpoch } from '../../lib/epoch';
import { along, buildings, fallen } from '../../lib/epochPlan';
import { frameRatio } from '../../lib/frame';
import { latLonToVec3, seededRandom } from '../../lib/geo';
import { SKY_TEXTURE_PATHS } from '../../lib/quality';
import { moonVertex } from '../../lib/shaders/planets';
import { colonyFragment, echoFragment, echoVertex, fallFragment, fallVertex, liftFragment, ringFragment, ringVertex } from '../../lib/shaders/epoch';
import { ADD, off, useGeometry, useShader } from '../cosmos/kit';

/** Что построено к этому году. История одна на всех — считаем её один раз. */
let known = { run: null, works: null };
function worksOf(run) {
    if (known.run !== run) known = { run, works: buildings(run.states) };
    return known.works;
}
const LIFTS = [-78, 37, 104];

/** Кольцо вокруг экватора и лифты к нему: растёт с техникой, гаснет без людей. */
export function Ring({ radius, sunDir }) {
    const root = useRef();
    const far = radius * 1.21;
    const hoop = useGeometry(() => {
        // Сечение — плоский короб: широкой стороной к планете
        const [w, h] = [0.013, 0.021];
        const outline = [[far - w, -h], [far + w, -h], [far + w, h], [far - w, h], [far - w, -h]].map(([x, y]) => new THREE.Vector2(x, y));
        const g = new THREE.LatheGeometry(outline, 540).toNonIndexed(); g.computeVertexNormals();
        return g;
    }, [far]);
    const rope = useGeometry(() => new THREE.CylinderGeometry(0.0035, 0.0035, 1, 5, 24), []);
    const now = useMemo(() => ({ uGrown: { value: 0 }, uRuin: { value: 0 }, uLive: { value: 0 }, uSunDir: { value: new THREE.Vector3(1, 0, 0) }, uPlanet: { value: radius }, uSunlight: { value: 1 } }), [radius]);
    const steel = useShader(() => ({ side: THREE.DoubleSide, vertexShader: ringVertex, fragmentShader: ringFragment, uniforms: { ...now } }), [now]);
    const cable = useShader(() => ({ vertexShader: ringVertex, fragmentShader: liftFragment, uniforms: { ...now } }), [now]);
    const lifts = useMemo(() => LIFTS.map((lon) => {
        const way = latLonToVec3(0, lon, 1);
        return { id: lon, at: way.clone().multiplyScalar((radius + far) / 2), turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way) };
    }), [radius, far]);

    useFrame(({ clock }) => {
        const { run, year } = useEpoch.getState(); if (!run || !root.current) return;
        const works = worksOf(run);
        now.uGrown.value = along(works.ring, year); now.uRuin.value = along(works.ruin, year); now.uLive.value = along(works.live, year);
        now.uSunlight.value = run.light(year); now.uSunDir.value.copy(sunDir);
        steel.uniforms.uTime.value = clock.elapsedTime; cable.uniforms.uTime.value = clock.elapsedTime;
        root.current.visible = now.uGrown.value > 0.004;
    });
    return (
        <group ref={root} visible={false}>
            <mesh geometry={hoop} material={steel} raycast={off} />
            {lifts.map((l) => <mesh key={l.id} geometry={rope} material={cable} position={l.at} quaternion={l.turn} scale={[1, far - radius, 1]} raycast={off} />)}
        </group>
    );
}

/** Луна за плечом Земли: на ночной стороне разгораются поселения. */
export function Colony({ sunDir }) {
    const root = useRef(); const map = useTexture(SKY_TEXTURE_PATHS.moon);
    const material = useShader(() => ({
        vertexShader: moonVertex, fragmentShader: colonyFragment,
        uniforms: { uMap: { value: map }, uPlanetAt: { value: new THREE.Vector3() }, uTown: { value: 0 }, uSunAt: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color(1, 0.97, 0.92) } },
    }), [map]);
    useFrame(({ clock, size }) => {
        const { run, year } = useEpoch.getState(); if (!run || !root.current) return;
        const tall = size.width / size.height < 0.9; const t = clock.elapsedTime * 0.012;
        root.current.position.set((tall ? 1.75 : 4.35) - Math.sin(t) * 0.5, 2.75 + Math.sin(t * 0.7) * 0.25, -5);
        root.current.rotation.y = -1.2 + t * 0.2;
        const u = material.uniforms; u.uTown.value = along(worksOf(run).moon, year); u.uSunAt.value.copy(sunDir).multiplyScalar(400);
        u.uLight.value.setRGB(1, 0.97, 0.92).multiplyScalar(run.light(year));
    });
    return <mesh ref={root} material={material} scale={0.5} raycast={off}><sphereGeometry args={[1, 64, 48]} /></mesh>;
}

const TRAILS = 22; const LONG = 14;
/** Падающие спутники: в упадок их некому поднимать, и они сгорают один за другим. */
export function Falling({ radius }) {
    const root = useRef();
    const geometry = useGeometry(() => {
        const rand = seededRandom(0xfa11); const side = []; const ahead = []; const lot = []; const index = [];
        for (let i = 0; i < TRAILS; i += 1) {
            const z = rand() * 2 - 1; const a = rand() * 6.283; const r = Math.sqrt(1 - z * z); const mine = [rand(), rand(), rand()];
            for (let k = 0; k <= LONG; k += 1) {
                [-1, 1].forEach((s) => { side.push(s, 0, 0); ahead.push(Math.cos(a) * r, z, Math.sin(a) * r); lot.push(...mine, k / LONG); });
                if (k < LONG) { const q = (i * (LONG + 1) + k) * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
            }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); g.setAttribute('aAhead', new THREE.Float32BufferAttribute(ahead, 3)); g.setAttribute('aLot', new THREE.Float32BufferAttribute(lot, 4)); g.setIndex(index);
        return g;
    }, []);
    const material = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: fallVertex, fragmentShader: fallFragment, uniforms: { uPower: { value: 0 }, uPixel: { value: 0.002 } } }), []);
    useFrame(({ clock, camera, size, gl }) => {
        const { run, year } = useEpoch.getState(); if (!run || !root.current) return;
        const u = material.uniforms; u.uTime.value = clock.elapsedTime; u.uPower.value = fallen(run.states, year);
        u.uPixel.value = (0.7 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / (size.height * frameRatio(gl)) * 2;
        root.current.visible = u.uPower.value > 0.01;
    });
    return <mesh ref={root} visible={false} geometry={geometry} material={material} scale={radius} frustumCulled={false} raycast={off} renderOrder={4} />;
}

const TONES = { good: '#a8f0c8', bad: '#ff8a6e', turn: '#ffd58a', end: '#ffffff' };
/** Волна от места события. Перемотка волн не поднимает — только ход истории. */
export function Echo({ radius, onEvent }) {
    const root = useRef(); const seen = useRef(0); const age = useRef(99); const here = useMemo(() => new THREE.Vector3(), []);
    const material = useShader(() => ({ ...ADD, vertexShader: echoVertex, fragmentShader: echoFragment, uniforms: { uAt: { value: new THREE.Vector3(0, 0, 1) }, uTone: { value: new THREE.Color() }, uAge: { value: 99 } } }), []);
    useEffect(() => { seen.current = 0; }, []);
    useFrame(({ camera }, delta) => {
        const { run, year, playing } = useEpoch.getState(); if (!run || !root.current) return;
        const past = run.events.filter((e) => e.year <= year);
        if (past.length > seen.current && (playing || year >= run.states.length - 1)) {
            const event = past[past.length - 1]; age.current = 0; material.uniforms.uTone.value.set(TONES[event.kind]);
            // Без своего места волна идёт отовсюду, куда смотрит зритель
            if (event.at) { latLonToVec3(event.at[0], event.at[1], 1, material.uniforms.uAt.value); onEvent?.(event.at); }
            else material.uniforms.uAt.value.copy(root.current.worldToLocal(here.copy(camera.position))).normalize();
        }
        seen.current = past.length; age.current += Math.min(delta, 0.1);
        material.uniforms.uAge.value = age.current; root.current.visible = age.current < 5;
    });
    return <mesh ref={root} visible={false} material={material} scale={radius * 1.012} raycast={off} renderOrder={3}><sphereGeometry args={[1, 96, 64]} /></mesh>;
}
