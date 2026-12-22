import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { seededRandom } from '../../lib/geo';

/**
 * Звёздное небо, каким его видит камера в космосе.
 *
 * Звезда — точка размером с пиксель, а не диск: ярче — значит плотнее, а не
 * шире. Яркости распределены как настоящие (на каждую яркую — сотни едва
 * видных), цвета — по температуре, мерцания нет: мерцает воздух, а не звёзды.
 * Половина звёзд собрана в полосу Млечного Пути с тёмной пылью посередине.
 */
const vertex = /* glsl */ `
attribute float aFlux;
attribute vec3 aColor;
uniform float uPixel;
uniform float uBright;
varying vec3 vColor;
void main() {
    vColor = aColor * min(aFlux, 1.0) * uBright * 1.7;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPixel * (1.7 + 1.5 * clamp(log(max(aFlux, 1.0)) * 0.45, 0.0, 1.0));
}
`;
const fragment = /* glsl */ `
varying vec3 vColor;
void main() {
    vec2 p = gl_PointCoord - 0.5;
    gl_FragColor = vec4(vColor * exp(-dot(p, p) * 13.0), 1.0);
    #include <colorspace_fragment>
}
`;

/** Цвета звёзд от красных карликов до голубых гигантов, линейные. */
const CLASSES = [
    [0.10, [1.0, 0.62, 0.36]], [0.32, [1.0, 0.80, 0.60]], [0.55, [1.0, 0.94, 0.86]],
    [0.82, [0.94, 0.96, 1.0]], [1.0, [0.66, 0.78, 1.0]],
];
const GALAXY = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.05, 0.2, 0.35));

export default function StarField({ radius = 60, count = 9000, brightness = 1, spin = 0.0015 }) {
    const ref = useRef();
    const pixel = useThree((s) => s.viewport.dpr);

    const geometry = useMemo(() => {
        const rand = seededRandom(0x5f1a);
        const pos = new Float32Array(count * 3);
        const col = new Float32Array(count * 3);
        const flux = new Float32Array(count);
        const v = new THREE.Vector3();
        for (let i = 0; i < count; i += 1) {
            const band = i % 2 === 0;
            if (band) {
                const lon = rand() * Math.PI * 2;
                // К центру Галактики полоса шире и гуще
                const core = 0.5 + 0.5 * Math.cos(lon);
                const lat = (rand() + rand() + rand() - 1.5) * (0.16 + core * 0.16);
                const rift = Math.abs(lat + 0.03 * Math.sin(lon * 3)) < 0.022 + core * 0.02;
                flux[i] = (0.05 + rand() ** 5 * 0.45) * (0.55 + core * 0.6) * (rift ? 0.25 : 1);
                v.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).applyQuaternion(GALAXY);
            } else {
                const z = rand() * 2 - 1;
                const a = rand() * Math.PI * 2;
                const r = Math.sqrt(1 - z * z);
                v.set(r * Math.cos(a), z, r * Math.sin(a));
                // Число звёзд растёт вчетверо на каждую величину слабее
                flux[i] = Math.min(9, 0.07 * (1 - rand()) ** (-1 / 1.35));
            }
            v.multiplyScalar(radius).toArray(pos, i * 3);
            const roll = rand();
            const [, c] = CLASSES.find(([edge]) => roll <= edge);
            col.set(c, i * 3);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
        g.setAttribute('aFlux', new THREE.BufferAttribute(flux, 1));
        return g;
    }, [count, radius]);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const uniforms = useMemo(() => ({ uPixel: { value: 1 }, uBright: { value: brightness } }), []); // eslint-disable-line react-hooks/exhaustive-deps

    useFrame((_, delta) => {
        uniforms.uPixel.value = pixel;
        uniforms.uBright.value += (brightness - uniforms.uBright.value) * Math.min(1, delta * 1.5);
        if (ref.current) ref.current.rotation.y += delta * spin;
    });

    return (
        <points ref={ref} geometry={geometry} raycast={() => null} frustumCulled={false} renderOrder={-10}>
            <shaderMaterial
                vertexShader={vertex}
                fragmentShader={fragment}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
            />
        </points>
    );
}
