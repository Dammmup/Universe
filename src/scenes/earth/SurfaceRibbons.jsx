import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { focusStep, isFocused } from '../../lib/focus';

/**
 * Ленты по поверхности планеты: течения, разломы, морские пути.
 *
 * Однопиксельная ломаная поверх снимка выдаёт схему. Здесь путь сглажен, у
 * ленты мягкие края, а рисунок внутри течёт. Течения и разломы ложатся под
 * облака и дымку, поэтому выглядят частью планеты, а не надписью на стекле.
 *
 * В покое лента видна на quiet; при наведении на фактор или открытой
 * карточке проявляется целиком.
 */
const vertex = /* glsl */ `
attribute vec4 aRibbon; // путь вдоль, поперёк −1…1, доля длины, номер
uniform vec3 uSunDir;
varying vec4 vRibbon;
varying float vDay;
void main() {
    vRibbon = aRibbon;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vDay = smoothstep(-0.10, 0.25, dot(normalize(mat3(modelMatrix) * position), uSunDir));
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTravel;
uniform float uLevel;
varying vec4 vRibbon;
varying float vDay;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
    float s = vRibbon.x;
    float seed = vRibbon.w * 17.0;
    float ends = smoothstep(0.0, 0.10, vRibbon.z) * smoothstep(1.0, 0.86, vRibbon.z);
    float a;
#if KIND == 0
    // Течение: струи тянутся вдоль и петляют, как на картах температуры моря
    float bend = (noise(vec2(s * 0.8 - uTravel * 0.25, seed)) - 0.5) * 0.9
               + (noise(vec2(s * 2.6 - uTravel * 0.6, seed + 9.0)) - 0.5) * 0.35;
    // К концу струя расходится и слабеет, как настоящее течение
    float t = (vRibbon.y + bend) * mix(1.7, 1.0, smoothstep(0.0, 0.6, vRibbon.z));
    ends = smoothstep(0.0, 0.22, vRibbon.z) * smoothstep(1.0, 0.55, vRibbon.z);
    float strands = noise(vec2(s * 0.75 - uTravel, t * 5.0 + seed)) * 0.6
                  + noise(vec2(s * 1.9 - uTravel * 1.6, t * 11.0 + seed)) * 0.4;
    a = pow(max(1.0 - t * t, 0.0), 1.6) * (1.0 - smoothstep(0.7, 1.0, abs(vRibbon.y)));
    a *= 0.05 + smoothstep(0.40, 0.80, strands) * 0.9;
    a *= 0.30 + 0.70 * vDay;
#elif KIND == 1
    // Разлом: рваная трещина с тёплым отсветом
    float t = vRibbon.y + (noise(vec2(s * 3.2, seed)) - 0.5) * 0.55 + (noise(vec2(s * 9.0, seed + 5.0)) - 0.5) * 0.22;
    float heat = 0.45 + 0.55 * noise(vec2(s * 1.4 - uTravel, seed));
    a = (exp(-t * t * 90.0) + exp(-t * t * 9.0) * 0.22) * heat * (1.0 - smoothstep(0.75, 1.0, abs(vRibbon.y)));
#else
    // Путь: тонкий след и бегущие по нему огни
    float t = vRibbon.y;
    float run = fract(s * 0.32 - uTravel + seed * 0.37);
    a = exp(-t * t * 9.0) * (0.16 + pow(run, 14.0) * 1.3) * (1.0 - smoothstep(0.8, 1.0, abs(t)));
#endif
    gl_FragColor = vec4(uColor, a * ends * uLevel);
    #include <colorspace_fragment>
}
`;

const KINDS = { current: 0, fault: 1, route: 2 };

/** Все пути группы — одной геометрией, одним вызовом отрисовки. */
function buildRibbons(paths, width) {
    const position = [];
    const ribbon = [];
    const index = [];
    const p = new THREE.Vector3();
    const side = new THREE.Vector3();
    paths.forEach((path, n) => {
        const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
        const length = curve.getLength();
        const steps = Math.max(8, Math.ceil(length / 0.18));
        const start = position.length / 3;
        for (let i = 0; i <= steps; i += 1) {
            const k = i / steps;
            curve.getPoint(k, p);
            // Хорда между узлами ныряет под поверхность: высоту берём от узлов
            const at = k * (path.length - 1);
            const a = Math.min(path.length - 2, Math.floor(at));
            p.setLength(THREE.MathUtils.lerp(path[a].length(), path[a + 1].length(), at - a));
            side.crossVectors(curve.getTangent(k), p).normalize().multiplyScalar(width / 2);
            for (const e of [-1, 1]) {
                position.push(p.x + side.x * e, p.y + side.y * e, p.z + side.z * e);
                ribbon.push(k * length, e, k, n);
            }
            if (i < steps) {
                const q = start + i * 2;
                index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
            }
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('aRibbon', new THREE.Float32BufferAttribute(ribbon, 4));
    g.setIndex(index);
    return g;
}

export default function SurfaceRibbons({
    paths,
    kind,
    color,
    width,
    factorId,
    sunDir,
    speed = 0.3,
    quiet = 0,
    strength = 1,
    // Поверх облаков — для путей над поверхностью
    above = false,
}) {
    const ref = useRef();
    const level = useRef(quiet);
    const geometry = useMemo(() => buildRibbons(paths, width), [paths, width]);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const defines = useMemo(() => ({ KIND: KINDS[kind] }), [kind]);
    const tint = useMemo(() => new THREE.Color(color), [color]);
    const pace = useRef(speed);
    const uniforms = useMemo(() => ({
        uColor: { value: new THREE.Color(color) },
        uTravel: { value: 0 },
        uLevel: { value: 0 },
        uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    }), []); // eslint-disable-line react-hooks/exhaustive-deps

    useFrame((_, delta) => {
        const dt = Math.min(delta, 0.1);
        level.current = focusStep(level.current, isFocused(factorId) ? 1 : quiet, dt);
        pace.current = THREE.MathUtils.damp(pace.current, speed, 1.2, dt);
        uniforms.uTravel.value += pace.current * dt;
        uniforms.uLevel.value = level.current * strength;
        uniforms.uColor.value.lerp(tint, 1 - Math.exp(-dt * 1.5));
        uniforms.uSunDir.value.copy(sunDir.current);
        if (ref.current) ref.current.visible = level.current > 0.01;
    });

    return (
        <mesh ref={ref} geometry={geometry} raycast={() => null} renderOrder={above ? 0 : -3}>
            <shaderMaterial
                vertexShader={vertex}
                fragmentShader={fragment}
                defines={defines}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
            />
        </mesh>
    );
}
