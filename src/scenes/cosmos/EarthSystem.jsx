import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MOON, bodyById } from '../../data/skyPlan';
import { moonFragment, moonVertex } from '../../lib/shaders/planets';
import EarthGlobe from '../earth/EarthGlobe';
import { ADD, glide, off, pick, useGeometry, useShader } from './kit';

const EARTH = bodyById('earth');
const FROM = new THREE.Vector3();

/** Приливной горб: оболочка вытянута к Луне и от неё, по бокам уходит под сушу. */
const tideVertex = /* glsl */ `
uniform vec3 uMoonWay;
uniform float uSwell;
varying float vRise;
varying vec3 vN;
varying vec3 vEye;
varying vec3 vSunWay;
uniform vec3 uSunAt;
void main() {
    vec3 n = normalize(position);
    float c = dot(n, uMoonWay);
    vRise = uSwell * (1.5 * c * c - 0.5);
    vec4 world = modelMatrix * vec4(n * (1.0 + vRise), 1.0);
    vN = normalize(mat3(modelMatrix) * normalize(n - 3.0 * uSwell * c * (uMoonWay - n * c)));
    vEye = cameraPosition - world.xyz; vSunWay = uSunAt - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const tideFragment = /* glsl */ `
uniform float uTime;
uniform float uNear;
uniform vec3 uLight;
varying float vRise;
varying vec3 vN;
varying vec3 vEye;
varying vec3 vSunWay;
void main() {
    vec3 n = normalize(vN); vec3 v = normalize(vEye); vec3 s = normalize(vSunWay);
    float skim = pow(1.0 - abs(dot(n, v)), 2.2);
    float up = smoothstep(0.004, 0.09, vRise);
    // Ступени подъёма воды — как линии равной высоты
    float level = vRise * 70.0; float line = smoothstep(0.5 - 1.4 * fwidth(level), 0.5, abs(fract(level) - 0.5));
    vec3 col = vec3(0.20, 0.62, 0.95) * (0.015 + skim * 0.85 + line * 0.22) * up;
    col += vec3(0.8, 0.95, 1.0) * pow(max(dot(n, normalize(s + v)), 0.0), 60.0) * 0.5 * up;
    gl_FragColor = vec4(col * (0.35 + 0.65 * smoothstep(-0.3, 0.4, dot(n, s))) * uLight * uNear, 1.0);
    #include <colorspace_fragment>
}
`;

/** Ямка в пространстве: масса прогибает сетку, Луна тянет за собой свою. */
const wellVertex = /* glsl */ `
uniform vec3 uMoonAt;
uniform float uDeep;
uniform float uTime;
varying vec2 vAt;
varying float vLow;
void main() {
    vec2 q = position.xz; float r = length(q);
    float y = -2.35 / pow(1.0 + r * r / 4.4, 0.75);
    vec2 m = q - uMoonAt.xz; y -= 0.62 * exp(-dot(m, m) / 0.42);
    vAt = q; vLow = -y;
    // Без массы сетке нечего прогибать: она расправляется волной
    y = y * uDeep + (1.0 - uDeep) * 0.22 * sin(r * 2.4 - uTime * 2.2) * exp(-r * 0.25);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q.x, y, q.y, 1.0);
}
`;
const wellFragment = /* glsl */ `
uniform float uNear;
uniform float uDeep;
varying vec2 vAt;
varying float vLow;
float grid(float x) { float w = fwidth(x); return (1.0 - smoothstep(0.0, w * 1.3, abs(fract(x - 0.5) - 0.5))) * smoothstep(0.7, 0.2, w); }
void main() {
    float r = length(vAt);
    float ring = grid(r * 1.6); float ray = grid(atan(vAt.y, vAt.x) * 36.0 / 6.2831853) * smoothstep(0.35, 1.2, r);
    float fade = smoothstep(9.0, 2.5, r);
    vec3 col = mix(vec3(0.16, 0.34, 0.80), vec3(0.55, 0.80, 1.0), smoothstep(0.3, 2.2, vLow));
    col = mix(vec3(0.85, 0.24, 0.14), col, uDeep);
    gl_FragColor = vec4(col * (max(ring, ray) * 0.62 + 0.035) * fade * uNear, 1.0);
    #include <colorspace_fragment>
}
`;

/** Щит: магнитосфера, вытянутая ветром прочь от Солнца. */
const shieldVertex = /* glsl */ `
varying vec3 vN;
varying vec3 vEye;
varying float vWay;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal); vEye = cameraPosition - world.xyz; vWay = position.z;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const shieldFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
varying vec3 vN;
varying vec3 vEye;
varying float vWay;
void main() {
    float skim = pow(1.0 - abs(dot(normalize(vN), normalize(vEye))), 2.6);
    float nose = smoothstep(1.4, -1.0, vWay); float tail = smoothstep(5.0, -0.6, vWay);
    float run = 0.86 + 0.14 * sin(vWay * 9.0 - uTime * 2.0);
    gl_FragColor = vec4(mix(vec3(0.26, 0.52, 0.95), vec3(0.45, 0.85, 0.90), nose) * (skim * run * 0.62 + 0.018 * nose) * tail * uFlip * 0.55, 1.0);
    #include <colorspace_fragment>
}
`;
const shieldShape = () => {
    const line = Array.from({ length: 28 }, (_, i) => { const t = i / 27; const z = -1 + 6.5 * t ** 1.5; return new THREE.Vector2(1.35 * Math.sqrt(t) * (1 + 0.25 * t), z); });
    const g = new THREE.LatheGeometry(line, 40); g.rotateX(Math.PI / 2);
    return g;
};

export function Shield({ id, sky, size, on }) {
    const root = useRef(); const shape = useGeometry(shieldShape, []);
    const material = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: shieldVertex, fragmentShader: shieldFragment }), []);
    useFrame((state, delta) => {
        const flip = glide(material.uniforms.uFlip, on ? 1 : 0, delta, 1.2); material.uniforms.uTime.value = state.clock.elapsedTime;
        const g = root.current; if (!g) return;
        g.visible = flip > 0.002; g.position.copy(sky.pos[id]); g.lookAt(FROM.copy(sky.pos[id]).multiplyScalar(2)); g.scale.setScalar(size * (0.6 + 0.4 * flip));
    });
    return <group ref={root}><mesh geometry={shape} material={material} raycast={off} frustumCulled={false} renderOrder={4} /></group>;
}

/** Земля с Луной: живая планета, приливной горб и ямка тяготения под ней. */
export function EarthSystem({ sky, moonMap, reversed, active, held, dimmed, low, onSelect }) {
    const root = useRef(); const spin = useRef(); const moon = useRef(); const moonBall = useRef();
    const sunDir = useRef(new THREE.Vector3(1, 0, 0));
    const drained = !!reversed.tides;
    const state = useMemo(() => ({ sunlight: dimmed ? 0.3 : 1, sea: drained ? -90 : 0 }), [dimmed, drained]);

    const lunar = useShader(() => ({ vertexShader: moonVertex, fragmentShader: moonFragment, uniforms: { uMap: { value: moonMap }, uPlanetAt: { value: new THREE.Vector3() } } }), [moonMap]);
    const tide = useShader(() => ({ ...ADD, vertexShader: tideVertex, fragmentShader: tideFragment, uniforms: { uMoonWay: { value: new THREE.Vector3(1, 0, 0) }, uSwell: { value: 0 }, uNear: { value: 0 } } }), []);
    const well = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: wellVertex, fragmentShader: wellFragment, uniforms: { uMoonAt: { value: new THREE.Vector3() }, uDeep: { value: 1 }, uNear: { value: 0 } } }), []);

    const sheet = useGeometry(() => new THREE.RingGeometry(0.05, 9, 128, 72).rotateX(-Math.PI / 2), []);

    useFrame((frame, delta) => {
        const earth = sky.pos.earth; const dt = Math.min(delta, 0.1);
        root.current?.position.copy(earth); sunDir.current.copy(earth).negate().normalize();
        if (spin.current) spin.current.rotation.y += (dt * Math.PI * 2 * (0.25 + 0.75 * sky.pace)) / EARTH.day;
        FROM.subVectors(sky.pos.moon, earth);
        moon.current?.position.copy(FROM);
        // Приливный захват: Луна всегда повёрнута к Земле одной стороной
        if (moonBall.current) moonBall.current.rotation.y = Math.atan2(-FROM.z, FROM.x) + Math.PI;
        lunar.uniforms.uPlanetAt.value.copy(earth); well.uniforms.uMoonAt.value.copy(FROM); tide.uniforms.uMoonWay.value.copy(FROM).normalize();
        glide(lunar.uniforms.uFlip, reversed.moonlight ? 1 : 0, delta);
        glide(tide.uniforms.uSwell, drained ? -0.02 : 0.115, delta, 1.1);
        glide(well.uniforms.uDeep, reversed.gravity ? 0 : 1, delta, 0.9);
        // Поле и горб — разговор вблизи: издали они закрыли бы саму Землю
        const close = held ? 0 : 1 - THREE.MathUtils.smoothstep(frame.camera.position.distanceTo(earth), 16, 34);
        glide(tide.uniforms.uNear, close * (active === 'tides' ? 1 : active ? 0 : 0.4), delta, 3);
        glide(well.uniforms.uNear, close * (active === 'gravity' ? 1 : active ? 0 : 0.4), delta, 3);
        [tide, well].forEach((m) => { m.uniforms.uTime.value = frame.clock.elapsedTime; });
    });

    return (
        <group ref={root}>
            <group rotation={[0, 0, EARTH.tilt]}>
                <group ref={spin} rotation={[0, 4.4, 0]}>
                    <EarthGlobe radius={EARTH.radius} segments={low ? 64 : 128} sunDir={sunDir} cloudDrift={0.001} state={state} />
                </group>
            </group>
            <mesh material={tide} scale={EARTH.radius * 1.006} raycast={off} renderOrder={5}><sphereGeometry args={[1, 96, 64]} /></mesh>
            <mesh geometry={sheet} material={well} raycast={off} renderOrder={1} />
            <mesh visible={false} {...pick(onSelect, active === 'gravity' ? 'tides' : 'gravity')}><sphereGeometry args={[EARTH.radius * 1.1, 16, 12]} /></mesh>
            <group ref={moon}>
                <mesh ref={moonBall} material={lunar} scale={MOON.radius} raycast={off}><sphereGeometry args={[1, 64, 48]} /></mesh>
                <mesh visible={false} {...pick(onSelect, 'moonlight')}><sphereGeometry args={[MOON.radius * 1.7, 12, 8]} /></mesh>
            </group>
        </group>
    );
}
