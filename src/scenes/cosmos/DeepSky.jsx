import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { FAR } from '../../data/skyPlan';
import { frameRatio } from '../../lib/frame';
import { deepField, seeds, starPoints } from '../../lib/skyAssets';
import * as S from '../../lib/shaders/deepSky';
import { planetVertex } from '../../lib/shaders/planets';
import { ADD, glide, off, pick, pointScale, useGeometry, useShader } from './kit';

export function Heavens({ map, turn, scattered, low }) {
    const root = useRef();
    const stars = useGeometry(() => starPoints(low ? 9000 : 32000, turn), [low, turn]);
    const milk = useShader(() => ({ side: THREE.BackSide, depthWrite: false, vertexShader: S.galaxyVertex, fragmentShader: S.galaxyFragment, uniforms: { uMap: { value: map }, uPower: { value: 1.25 } } }), [map]);
    const dots = useShader(() => ({ ...ADD, vertexShader: S.starVertex, fragmentShader: S.starFragment, uniforms: { uPixel: { value: 1 } } }), []);
    useFrame(({ camera, gl }, delta) => {
        // Небо бесконечно далеко: едет вместе с камерой
        root.current?.position.copy(camera.position);
        dots.uniforms.uPixel.value = frameRatio(gl);
        dots.uniforms.uFlip.value = glide(milk.uniforms.uFlip, scattered ? 1 : 0, delta, 0.6);
    });
    return (
        <group ref={root}>
            <mesh quaternion={turn} material={milk} raycast={off} frustumCulled={false} renderOrder={-20}><sphereGeometry args={[500, 48, 32]} /></mesh>
            <points geometry={stars} material={dots} raycast={off} frustumCulled={false} renderOrder={-19} />
        </group>
    );
}

const sizeOf = (id) => FAR.find((f) => f.id === id).size;
const Plate = ({ material, order, scale = 1, children }) => <mesh material={material} scale={scale} raycast={off} renderOrder={order}>{children ?? <planeGeometry args={[2, 2]} />}</mesh>;

/** Пустота — тёмная глобула; избыток — она же, ставшая звёздными яслями. */
export function Globule({ at, flipped, low, onSelect }) {
    const size = sizeOf('void');
    const dust = useShader(() => ({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: S.plateVertex, fragmentShader: S.globuleFragment }), []);
    const born = useShader(() => ({ ...ADD, vertexShader: BORN, fragmentShader: S.starFragment, uniforms: { uScale: { value: 800 } } }), []);
    const n = low ? 160 : 420;
    const lots = useMemo(() => seeds(n, (rnd) => { const r = rnd() ** 1.7 * 0.66; const a = rnd() * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, (rnd() - 0.5) * 0.7, rnd()]; }, 21), [n]);
    const blank = useMemo(() => new Float32Array(n * 3), [n]);
    useFrame((state, delta) => {
        dust.uniforms.uTime.value = state.clock.elapsedTime; born.uniforms.uFlip.value = glide(dust.uniforms.uFlip, flipped ? 1 : 0, delta, 0.8); born.uniforms.uScale.value = pointScale(state) * size;
    });
    return (
        <group position={at} scale={size}>
            <Billboard>
                <Plate material={dust} order={-10} />
                <points material={born} raycast={off} frustumCulled={false} renderOrder={-9}>
                    <bufferGeometry><bufferAttribute attach="attributes-position" args={[blank, 3]} /><bufferAttribute attach="attributes-aLot" args={[lots, 4]} /></bufferGeometry>
                </points>
                <mesh visible={false} {...pick(onSelect, 'void')}><circleGeometry args={[0.85, 20]} /></mesh>
            </Billboard>
        </group>
    );
}
const BORN = /* glsl */ `
attribute vec4 aLot;
uniform float uFlip;
uniform float uScale;
varying vec3 vColor;
void main() {
    float on = smoothstep(aLot.w * 0.7, aLot.w * 0.7 + 0.3, uFlip);
    vColor = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.82, 0.62), step(0.72, fract(aLot.w * 9.7))) * on * (0.45 + 1.0 * pow(fract(aLot.w * 5.3), 7.0));
    vec4 mv = modelViewMatrix * vec4(aLot.xyz, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((0.0035 + 0.017 * pow(fract(aLot.w * 5.3), 8.0)) * uScale / -mv.z, 1.6, 18.0);
}
`;

/** Бесконечность — глубокое поле галактик; ограниченность — замкнутая сфера. */
export function DeepField({ at, flipped, low, onSelect }) {
    const size = sizeOf('infinity');
    const cloud = useGeometry(() => deepField(low ? 120 : 340), [low]);
    const material = useShader(() => ({ ...ADD, vertexShader: S.fieldVertex, fragmentShader: S.fieldFragment }), []);
    useFrame((state, delta) => { material.uniforms.uTime.value = state.clock.elapsedTime; glide(material.uniforms.uFlip, flipped ? 1 : 0, delta, 0.8); });
    return (
        <group position={at} scale={size}>
            <Billboard>
                <mesh geometry={cloud} material={material} raycast={off} frustumCulled={false} renderOrder={-8} />
                <mesh visible={false} {...pick(onSelect, 'infinity')}><circleGeometry args={[0.85, 20]} /></mesh>
            </Billboard>
        </group>
    );
}

const GIANT = new THREE.Vector3(-0.20, 0, 0);
const DWARF = new THREE.Vector3(0.36, 0, 0);

/** Симбиоз — двойная звезда в общей туманности; паразит тянет газ из соседки. */
export function Binary({ at, flipped, low, onSelect }) {
    const size = sizeOf('symbiosis'); const pair = useRef(); const giant = useRef(); const dwarf = useRef();
    const red = useShader(() => ({ vertexShader: planetVertex, fragmentShader: S.giantFragment }), []);
    const glass = useShader(() => ({ ...ADD, vertexShader: S.plateVertex, fragmentShader: S.hourglassFragment }), []);
    const disc = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: S.plateVertex, fragmentShader: S.discFragment }), []);
    const flow = useShader(() => ({ ...ADD, vertexShader: S.streamVertex, fragmentShader: S.streamFragment, uniforms: { uScale: { value: 800 }, uFrom: { value: GIANT.clone().multiplyScalar(0.4) }, uTo: { value: DWARF } } }), []);
    const halo = useShader(() => ({ ...ADD, vertexShader: S.plateVertex, fragmentShader: `varying vec2 vAt; void main() { float r = length(vAt); gl_FragColor = vec4(vec3(0.74, 0.86, 1.25) * (exp(-r * 9.0) * 0.32 + exp(-r * r * 220.0) * 1.2) * smoothstep(1.0, 0.6, r), 1.0);\n#include <colorspace_fragment>\n}` }), []);
    const n = low ? 260 : 800;
    const lots = useMemo(() => seeds(n, (rnd) => [rnd(), rnd() * 0.16 + 0.42, rnd() * 0.16 + 0.42, rnd() * 0.16 + 0.42], 31), [n]);
    const blank = useMemo(() => new Float32Array(n * 3), [n]);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const flip = glide(red.uniforms.uFlip, flipped ? 1 : 0, delta, 0.8);
        [red, glass, disc, flow].forEach((m) => { m.uniforms.uTime.value = t; m.uniforms.uFlip.value = flip; }); flow.uniforms.uScale.value = pointScale(state);
        if (pair.current) pair.current.rotation.y = t * 0.16;
        // Донор худеет, карлик разгорается
        giant.current?.scale.set(0.155 * (1 - 0.16 * flip) * (1 + 0.16 * flip), 0.155 * (1 - 0.24 * flip), 0.155 * (1 - 0.24 * flip)); dwarf.current?.scale.setScalar(0.11 * (1 + 0.7 * flip));
    });
    return (
        <group position={at} scale={size}>
            <Billboard><Plate material={glass} order={-8} /><mesh visible={false} {...pick(onSelect, 'symbiosis')}><circleGeometry args={[0.8, 20]} /></mesh></Billboard>
            <group rotation={[0.42, 0, 0.12]}><group ref={pair}>
                <mesh ref={giant} position={GIANT} material={red} raycast={off}><sphereGeometry args={[1, 48, 32]} /></mesh>
                <mesh position={DWARF} raycast={off}><sphereGeometry args={[0.018, 16, 12]} /><meshBasicMaterial color={[2.4, 2.8, 3.6]} /></mesh>
                <group position={DWARF}><Billboard><mesh ref={dwarf} material={halo} raycast={off} renderOrder={-6}><planeGeometry args={[2, 2]} /></mesh></Billboard></group>
                <mesh position={DWARF} rotation={[-Math.PI / 2, 0, 0]} scale={0.19} material={disc} raycast={off} renderOrder={-7}><planeGeometry args={[2, 2]} /></mesh>
                <points material={flow} raycast={off} frustumCulled={false} renderOrder={-6}>
                    <bufferGeometry><bufferAttribute attach="attributes-position" args={[blank, 3]} /><bufferAttribute attach="attributes-aSeed" args={[lots, 4]} /></bufferGeometry>
                </points>
            </group></group>
        </group>
    );
}
