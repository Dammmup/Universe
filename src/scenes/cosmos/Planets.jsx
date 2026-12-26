import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RINGS, bodyById } from '../../data/skyPlan';
import { marsLows, orbitGeometry, seeds } from '../../lib/skyAssets';
import * as S from '../../lib/shaders/planets';
import { ADD, glide, off, pick, pointScale, useGeometry, useShader } from './kit';

const RING = { RING_FROM: RINGS.from.toFixed(4), RING_TO: RINGS.to.toFixed(4) };

const orbitVertex = /* glsl */ `
attribute vec2 aAt;
uniform float uLoose;
varying float vAt;
varying float vLot;
void main() {
    vAt = aAt.x; vLot = aAt.y;
    float go = smoothstep(aAt.y * 0.6, aAt.y * 0.6 + 0.4, uLoose);
    vec3 p = position * (1.0 + go * (0.10 + aAt.y * 0.5));
    p.y += go * (fract(aAt.y * 7.31) - 0.5) * length(position) * 0.45;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;
const orbitFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTurn;
uniform float uLoose;
uniform float uPower;
varying float vAt;
varying float vLot;
void main() {
    // За планетой тянется след, впереди линия едва видна
    float behind = fract(uTurn - vAt);
    float glow = 0.10 + 0.62 * pow(1.0 - behind, 3.5);
    vec3 col = mix(uColor * glow, vec3(1.0, 0.30, 0.16) * 0.30 * (1.0 - vLot * 0.6), smoothstep(0.05, 0.5, uLoose));
    gl_FragColor = vec4(col * uPower * (1.0 - smoothstep(0.6, 1.0, uLoose) * 0.75), 1.0);
    #include <colorspace_fragment>
}
`;

export function Orbit({ body, sky, color, power = 1 }) {
    const line = useGeometry(() => orbitGeometry(body), [body]);
    const material = useShader(() => ({ ...ADD, vertexShader: orbitVertex, fragmentShader: orbitFragment, uniforms: { uColor: { value: new THREE.Color(color) }, uTurn: { value: 0 }, uLoose: { value: 0 }, uPower: { value: power } } }), [color, power]);
    useFrame(() => { material.uniforms.uTurn.value = sky.turn[body.id]; material.uniforms.uLoose.value = sky.loose; });
    return <lineSegments geometry={line} material={material} raycast={off} frustumCulled={false} />;
}

/** Тело на орбите: место берёт у часов системы, вращается вокруг наклонной оси. fine — подробность шара. */
export function Body({ id, sky, material, air, flipped, factor, active, face, onSelect, children, turn = 0, fine = 1 }) {
    const { radius, tilt, head = 0, day } = useMemo(() => bodyById(id), [id]);
    const root = useRef(); const ball = useRef(); const open = useRef(0);
    useFrame((state, delta) => {
        root.current?.position.copy(sky.pos[id]);
        const dt = Math.min(delta, 0.1);
        if (ball.current) ball.current.rotation.y += (dt * Math.PI * 2 * (0.25 + 0.75 * sky.pace)) / day;
        // Пока камера летит, планета поворачивается к ней тем, о чём фактор
        open.current = active && active === factor ? open.current + dt : 0;
        if (ball.current && face != null && open.current > 0 && open.current < 3.4) {
            const { x, z } = state.camera.position; const a = face * Math.PI * 2;
            const want = Math.atan2(x - sky.pos[id].x, z - sky.pos[id].z) - Math.atan2(-Math.cos(a), Math.sin(a)) - head;
            const gap = want - ball.current.rotation.y;
            ball.current.rotation.y += (gap - Math.round(gap / (Math.PI * 2)) * Math.PI * 2) * (1 - Math.exp(-dt * 2.2));
        }
        material.uniforms.uTime.value = state.clock.elapsedTime;
        glide(material.uniforms.uFlip, flipped ? 1 : 0, delta, 0.9);
    });
    return (
        <group ref={root}>
            <group rotation={[0, head, tilt]} scale={radius}>
                <mesh ref={ball} material={material} rotation={[0, turn, 0]} {...pick(onSelect, factor)}>
                    <sphereGeometry args={[1, 96 * fine, 64 * fine]} />
                </mesh>
                {air && <Air {...air} fine={fine} />}
                {children}
            </group>
            {/* Издали планета в десяток пикселей: зона клика шире неё */}
            {factor && <mesh visible={false} {...pick(onSelect, factor)}><sphereGeometry args={[Math.max(radius * 1.25, 1.5), 12, 8]} /></mesh>}
        </group>
    );
}

/** Кайма атмосферы: depth — толщина в радиусах планеты. */
function Air({ color, depth, power, fine }) {
    const material = useShader(() => ({ ...ADD, vertexShader: S.airVertex, fragmentShader: S.airFragment, uniforms: { uColor: { value: new THREE.Color(color) }, uDepth: { value: depth }, uPower: { value: power } } }), [color, depth, power]);
    return <mesh material={material} raycast={off} renderOrder={2}><sphereGeometry args={[1 + depth * 5, 64 * fine, 48 * fine]} /></mesh>;
}

export function Mercury({ map, ...rest }) {
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.mercuryFragment, uniforms: { uMap: { value: map } } }), [map]);
    return <Body id="mercury" factor="heating" material={material} {...rest} />;
}

export function Venus({ map, ground, ...rest }) {
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.venusFragment, uniforms: { uMap: { value: map }, uGround: { value: ground } } }), [map, ground]);
    return <Body id="venus" factor="venusHeat" material={material} air={{ color: '#ffd9a0', depth: 0.014, power: rest.flipped ? 0.25 : 0.75 }} {...rest} />;
}

export function Mars({ map, ...rest }) {
    const lows = useGeometry(() => marsLows(), []);
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.marsFragment, uniforms: { uMap: { value: map }, uLows: { value: lows } } }), [map, lows]);
    return <Body id="mars" factor="freezing" material={material} face={0.31} turn={3.6} air={{ color: rest.flipped ? '#7fb2ee' : '#c98a5c', depth: rest.flipped ? 0.014 : 0.007, power: rest.flipped ? 0.7 : 0.32 }} {...rest} />;
}

export function Jupiter({ map, ...rest }) {
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.jupiterFragment, uniforms: { uMap: { value: map } } }), [map]);
    return <Body id="jupiter" factor="jupiterStorm" material={material} face={0.385} turn={1.2} air={{ color: '#d9b48c', depth: 0.006, power: 0.35 }} {...rest} />;
}

export function Uranus(props) {
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.uranusFragment }), []);
    return (
        <Body id="uranus" material={material} air={{ color: '#9fe4ea', depth: 0.010, power: 0.4 }} {...props}>
            <mesh rotation={[Math.PI / 2, 0, 0]} raycast={off}>
                <ringGeometry args={[1.995, 2.010, 128]} />
                <meshBasicMaterial color="#5f6a72" transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
        </Body>
    );
}

export function Neptune({ map, ...rest }) {
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.neptuneFragment, uniforms: { uMap: { value: map } } }), [map]);
    return <Body id="neptune" material={material} air={{ color: '#7fb6ff', depth: 0.010, power: 0.45 }} {...rest} />;
}

/** Диск колец: плоская сетка, всё остальное — в шейдере. */
function ringDisc() {
    const g = new THREE.RingGeometry(RINGS.from, RINGS.to, 160, 1);
    g.rotateX(-Math.PI / 2);
    return g;
}

export function Saturn({ map, ring, low, zoom = 1, ...rest }) {
    const ringMap = { uRing: { value: ring } };
    const material = useShader(() => ({ vertexShader: S.planetVertex, fragmentShader: S.saturnFragment, defines: RING, uniforms: { uMap: { value: map }, ...ringMap } }), [map, ring]);
    const ice = useShader(() => ({ transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: S.ringVertex, fragmentShader: S.ringFragment, defines: RING, uniforms: ringMap }), [ring]);
    const drops = useShader(() => ({ ...ADD, vertexShader: S.rainVertex, fragmentShader: S.rainFragment, uniforms: { uScale: { value: 800 } } }), []);
    const disc = useGeometry(ringDisc, []);
    const n = low ? 1200 : 5200;
    const rain = useMemo(() => seeds(n, (rnd) => [rnd() * Math.PI * 2, 1.24 + rnd() * 0.95, rnd(), rnd() > 0.5 ? 1 : -1]), [n]);
    const blank = useMemo(() => new Float32Array(n * 3), [n]);
    useFrame((state) => {
        const flip = material.uniforms.uFlip.value; const t = state.clock.elapsedTime;
        ice.uniforms.uTime.value = t; ice.uniforms.uFlip.value = flip;
        drops.uniforms.uTime.value = t; drops.uniforms.uFlip.value = flip; drops.uniforms.uScale.value = pointScale(state) * bodyById('saturn').radius * zoom;
    });
    return (
        <Body id="saturn" factor="saturnRings" material={material} air={{ color: '#e8cf9c', depth: 0.006, power: 0.3 }} {...rest}>
            <mesh geometry={disc} material={ice} renderOrder={3} {...pick(rest.onSelect, 'saturnRings')} />
            <points material={drops} raycast={off} frustumCulled={false} renderOrder={4} visible={!!rest.flipped}>
                <bufferGeometry>
                    <bufferAttribute attach="attributes-position" args={[blank, 3]} />
                    <bufferAttribute attach="attributes-aDrop" args={[rain, 4]} />
                </bufferGeometry>
            </points>
        </Body>
    );
}
