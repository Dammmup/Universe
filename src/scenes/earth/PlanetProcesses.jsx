import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { latLonToVec3, seededRandom } from '../../lib/geo';
import { focusStep, isFocused } from '../../lib/focus';
import { frameRatio } from '../../lib/frame';
import { circleSprite } from '../../lib/sprites';
import SurfaceRibbons from './SurfaceRibbons';

/**
 * Процессы масштаба всей планеты — слой «Мезо-уровень 1: Планета».
 * Всё, что здесь нарисовано, живёт на реальных координатах: стыки плит идут
 * по Срединно-Атлантическому хребту и Андам, течения — по Гольфстриму и
 * Бенгельскому течению, дымы поднимаются над промышленными регионами.
 */

const damp = THREE.MathUtils.damp;

/**
 * Поднимающиеся частицы — пар над океаном и дым над городами. Позиция и
 * размер считаются в вершинном шейдере: клуб растёт и бледнеет с высотой,
 * а процессору не нужно каждый кадр переписывать буфер.
 */
const riseVertex = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uRise;
uniform float uScale;
uniform vec2 uSize;
uniform vec3 uSunDir;
attribute vec3 aNormal;
attribute vec3 aDrift;
attribute vec3 aSeed;   // фаза, скорость, разброс
varying float vAlpha;
varying float vH;
varying float vDay;
void main() {
    float h = fract(aSeed.x + uTime * aSeed.y);
    vec3 side = normalize(cross(aNormal, aDrift + vec3(0.0001)));
    // Снос идёт вдоль поверхности: по прямой шлейф улетал бы в космос
    vec3 p = normalize(aNormal * uRadius + aDrift * h + side * aSeed.z * (0.3 + h)) * (uRadius + 0.05 + h * uRise);
    vDay = 0.05 + 0.95 * smoothstep(-0.08, 0.3, dot(normalize(mat3(modelMatrix) * p), uSunDir));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vH = h;
    vAlpha = smoothstep(0.0, 0.12, h) * pow(max(0.0, 1.0 - h), 1.4);
    float px = mix(uSize.x, uSize.y, h) * uScale / max(0.001, -mv.z);
    vAlpha *= clamp(px / 1.5, 0.0, 1.0);
    gl_PointSize = max(px, 1.5);
}
`;

const riseFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uTop;
uniform float uOpacity;
varying float vAlpha;
varying float vH;
varying float vDay;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = exp(-d * d * 2.6) * (1.0 - d) * vAlpha * uOpacity;
    gl_FragColor = vec4(mix(uColor, uTop, vH) * vDay, a);
}
`;

function pointScale(state) {
    const fov = THREE.MathUtils.degToRad(state.camera.fov ?? 50);
    return (state.size.height * frameRatio(state.gl)) / (2 * Math.tan(fov / 2));
}

/** Облако поднимающихся частиц над списком точек поверхности. */
function Rising({ sites, perSite, radius, rise, size, color, top, opacity, speed, spread, on, factorId, quiet, sunDir, seed, blending = THREE.NormalBlending }) {
    const level = useRef(on ? quiet : 0);
    const { normals, drifts, seeds, positions } = useMemo(() => {
        const rand = seededRandom(seed);
        const count = sites.length * perSite;
        const n = new Float32Array(count * 3);
        const d = new Float32Array(count * 3);
        const sd = new Float32Array(count * 3);
        let i = 0;
        sites.forEach((site) => {
            for (let k = 0; k < perSite; k += 1) {
                n.set([site.n.x, site.n.y, site.n.z], i * 3);
                d.set([site.drift.x, site.drift.y, site.drift.z], i * 3);
                sd.set([rand(), speed * (0.75 + rand() * 0.5), (rand() - 0.5) * spread], i * 3);
                i += 1;
            }
        });
        return { normals: n, drifts: d, seeds: sd, positions: new Float32Array(count * 3) };
    }, [sites, perSite, speed, spread, seed]);

    const uniforms = useMemo(() => ({
        uTime: { value: 0 },
        uRadius: { value: radius },
        uRise: { value: rise },
        uScale: { value: 400 },
        uSize: { value: new THREE.Vector2(size[0], size[1]) },
        uColor: { value: new THREE.Color(color) },
        uTop: { value: new THREE.Color(top) },
        uOpacity: { value: opacity },
        uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    }), [radius, rise, size, color, top, opacity]);

    const ref = useRef();
    useFrame((state, delta) => {
        level.current = focusStep(level.current, on ? (isFocused(factorId) ? 1 : quiet) : 0, Math.min(delta, 0.1));
        uniforms.uSunDir.value.copy(sunDir.current);
        if (ref.current) ref.current.visible = level.current > 0.01;
        uniforms.uTime.value = state.clock.elapsedTime;
        uniforms.uScale.value = pointScale(state);
        uniforms.uOpacity.value = opacity * level.current;
    });

    return (
        <points ref={ref} raycast={() => null} frustumCulled={false}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                <bufferAttribute attach="attributes-aNormal" args={[normals, 3]} />
                <bufferAttribute attach="attributes-aDrift" args={[drifts, 3]} />
                <bufferAttribute attach="attributes-aSeed" args={[seeds, 3]} />
            </bufferGeometry>
            <shaderMaterial
                vertexShader={riseVertex}
                fragmentShader={riseFragment}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                blending={blending}
            />
        </points>
    );
}

/** Узлы пути на сфере; плавную кривую через них проводит лента. */
function sphericalPath(nodes, radius) {
    return nodes.map(([lat, lon]) => latLonToVec3(lat, lon, radius));
}

// ─── Тектоника ──────────────────────────────────────────────────────────────

const PLATE_BOUNDARIES = [
    // Срединно-Атлантический хребет: Атлантика раздвигается на 2,5 см в год
    [[72, -8], [64, -20], [55, -30], [45, -28], [35, -35], [25, -45], [15, -46], [5, -32], [0, -18], [-10, -13], [-22, -13], [-35, -16], [-47, -14], [-54, 0]],
    // Анды: океаническая плита Наска ныряет под Южную Америку
    [[10, -80], [0, -82], [-10, -80], [-20, -72], [-30, -73], [-40, -75], [-52, -76]],
    // Карибская плита
    [[19, -88], [17, -78], [19, -66], [15, -61], [11, -62]],
    // Альпийско-Гималайский пояс
    [[36, -10], [37, 5], [38, 15], [36, 26], [38, 40], [35, 55], [31, 70], [28, 85]],
    // Восточно-Африканский разлом: континент медленно рвётся надвое
    [[13, 42], [5, 38], [-5, 35], [-15, 34]],
    // Западное побережье Северной Америки — Тихоокеанское кольцо
    [[60, -148], [52, -132], [42, -126], [32, -117], [22, -107], [14, -95]],
];

export function PlateBoundaries({ radius, quaking, sunDir }) {
    const paths = useMemo(() => PLATE_BOUNDARIES.map((b) => sphericalPath(b, radius + 0.02)), [radius]);
    // Толчки случаются по всей длине разлома, а не только в его узлах
    const all = useMemo(() => paths.flatMap((p) => new THREE.CatmullRomCurve3(p, false, 'centripetal').getPoints(p.length * 6)), [paths]);
    const pointsRef = useRef();
    const tex = useMemo(() => circleSprite(), []);
    const flash = useMemo(() => new Float32Array(36 * 3), []);
    const rand = useMemo(() => seededRandom(0x7ec7), []);
    const st = useRef({ level: quaking ? 1 : 0, next: 0 });

    useFrame((state, delta) => {
        const k = st.current;
        k.level = damp(k.level, quaking ? 1 : 0, 1.4, Math.min(delta, 0.1));
        const t = state.clock.elapsedTime;
        const pts = pointsRef.current;
        if (!pts) return;
        pts.visible = k.level > 0.02;
        if (!pts.visible) return;
        // Толчки перескакивают по разломам: эпицентры меняются каждые 0,35 с
        if (t > k.next) {
            k.next = t + 0.35;
            for (let i = 0; i < 36; i += 1) {
                const p = all[Math.floor(rand() * all.length)];
                const lift = (radius * 1.004) / p.length();
                flash[i * 3] = p.x * lift;
                flash[i * 3 + 1] = p.y * lift;
                flash[i * 3 + 2] = p.z * lift;
            }
            pts.geometry.attributes.position.needsUpdate = true;
        }
        pts.material.opacity = k.level * (0.5 + 0.5 * Math.abs(Math.sin(t * 14)));
    });

    return (
        <group>
            <SurfaceRibbons
                paths={paths}
                kind="fault"
                color={quaking ? '#ff3a1a' : '#ff9a4a'}
                width={0.7}
                factorId="tectonics"
                sunDir={sunDir}
                speed={quaking ? 1.6 : 0.12}
                quiet={quaking ? 0.9 : 0}
            />
            <points ref={pointsRef} raycast={() => null}>
                <bufferGeometry>
                    <bufferAttribute attach="attributes-position" args={[flash, 3]} />
                </bufferGeometry>
                <pointsMaterial color="#ffb070" size={0.7} map={tex} alphaMap={tex} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
            </points>
        </group>
    );
}

// ─── Течения ────────────────────────────────────────────────────────────────

const WARM_CURRENTS = [
    // Гольфстрим и Северо-Атлантическое течение — отопление Европы
    [[24, -81], [30, -79], [36, -72], [40, -62], [45, -45], [50, -30], [56, -17], [63, -4], [69, 10]],
    // Бразильское течение
    [[-5, -34], [-15, -37], [-25, -44], [-35, -52], [-40, -52]],
    // Игольное течение у юга Африки
    [[-22, 38], [-30, 32], [-36, 24], [-39, 18]],
];

const COLD_CURRENTS = [
    // Канарское → Северное Пассатное: холодная вода уходит к Карибам
    [[43, -13], [33, -16], [24, -20], [16, -25], [12, -40], [14, -58], [18, -76]],
    // Бенгельское → Южное Пассатное
    [[-35, 16], [-26, 12], [-17, 9], [-6, 4], [-2, -12], [-4, -30]],
    // Лабрадорское
    [[64, -58], [56, -53], [48, -48], [42, -50]],
    // Антарктическое циркумполярное — самое мощное течение планеты
    [[-56, -100], [-57, -70], [-56, -40], [-54, -10], [-52, 20], [-50, 50]],
];

export function OceanCurrents({ radius, stagnant, sunDir }) {
    const warm = useMemo(() => WARM_CURRENTS.map((c) => sphericalPath(c, radius + 0.02)), [radius]);
    const cold = useMemo(() => COLD_CURRENTS.map((c) => sphericalPath(c, radius + 0.02)), [radius]);
    const common = { kind: 'current', width: 1.3, factorId: 'currents', sunDir, speed: stagnant ? 0 : 0.45, quiet: stagnant ? 0.12 : 0.05 };
    return (
        <group>
            <SurfaceRibbons paths={warm} color={stagnant ? '#8a8474' : '#ff7a45'} {...common} />
            <SurfaceRibbons paths={cold} color={stagnant ? '#8a8474' : '#4fc3ff'} {...common} />
        </group>
    );
}

// ─── Круговорот воды ────────────────────────────────────────────────────────

/**
 * Испарение: над Атлантикой поднимаются струйки пара и тают на высоте
 * облаков. Точки — на самой воде: коробка координат лежит между Америками
 * и Африкой, где на этих широтах суши нет.
 */
export function Evaporation({ radius, dry, sunDir }) {
    const sites = useMemo(() => {
        const rand = seededRandom(0xe7a9);
        return Array.from({ length: 140 }, () => {
            const lat = -32 + rand() * 64;
            const lon = -46 + rand() * 20 + (lat < -5 ? 12 : 0);
            return { n: latLonToVec3(lat, lon, 1), drift: new THREE.Vector3() };
        });
    }, []);
    return (
        <Rising
            sites={sites}
            perSite={3}
            radius={radius}
            rise={1.1}
            size={[0.08, 0.32]}
            color="#d8f1ff"
            top="#ffffff"
            opacity={0.35}
            speed={0.15}
            spread={0.15}
            on={!dry}
            factorId="waterCycle"
            quiet={0}
            sunDir={sunDir}
            seed={0xe7aa}
            blending={THREE.AdditiveBlending}
        />
    );
}

// ─── Выбросы ────────────────────────────────────────────────────────────────

const EMITTERS = [
    [40.7, -74], [41.9, -87.6], [29.8, -95.4], [51.4, 7], [52.2, 21], [50.1, 14.4],
    [53.5, -2.2], [30, 31.2], [6.5, 3.4], [-26.2, 28], [-23.5, -46.6], [19.4, -99.1],
];

/**
 * Дымовые шлейфы: каждая точка поднимается по нормали и сносится ветром
 * на восток — так выглядят шлейфы на спутниковых снимках.
 */
export function Emissions({ radius, clean, sunDir }) {
    const sites = useMemo(() => EMITTERS.map(([lat, lon]) => {
        const n = latLonToVec3(lat, lon, 1);
        // Ветер сносит шлейф на восток
        const drift = new THREE.Vector3(0, 1, 0).cross(n).normalize().multiplyScalar(1.3);
        return { n, drift };
    }), []);
    return (
        <Rising
            sites={sites}
            perSite={40}
            radius={radius}
            rise={0.16}
            size={[0.12, 0.7]}
            color="#6b5a46"
            top="#a39886"
            opacity={0.5}
            speed={0.12}
            spread={0.35}
            on={!clean}
            factorId="emissions"
            quiet={0.45}
            sunDir={sunDir}
            seed={0xd1e5}
        />
    );
}

// ─── Озоновый слой ──────────────────────────────────────────────────────────

const ozoneVertex = /* glsl */ `
varying vec3 vObj;
varying vec3 vNormalV;
varying vec3 vViewV;
void main() {
    vObj = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
}
`;

const ozoneFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uDamageColor;
uniform float uHoleS;
uniform float uHoleN;
uniform float uDamage;
uniform float uTime;
varying vec3 vObj;
varying vec3 vNormalV;
varying vec3 vViewV;
void main() {
    float lat = vObj.y;
    float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
    // К самому краю оболочка сходит на нет — иначе вокруг Земли стоит кайма
    float fres = pow(max(0.0, 1.0 - facing), 2.4) * smoothstep(0.0, 0.34, facing);
    // Дыры — полярные шапки, где слоя нет; по краю дыры светится ультрафиолет
    float edgeS = -1.0 + uHoleS;
    float edgeN = 1.0 - uHoleN;
    float keep = smoothstep(edgeS, edgeS + 0.12, lat) * (1.0 - smoothstep(edgeN - 0.12, edgeN, lat));
    float rim = exp(-pow((lat - edgeS) * 16.0, 2.0)) + exp(-pow((lat - edgeN) * 16.0, 2.0)) * step(0.02, uHoleN);
    float shimmer = 0.85 + 0.15 * sin(uTime * 1.3 + vObj.x * 9.0 + vObj.z * 7.0);
    vec3 col = mix(uColor, uDamageColor, uDamage);
    // Целый слой почти не виден: заметным его делает только разрыв
    float a = (0.008 + fres * 0.14) * (1.0 + uDamage * 2.2) * keep * shimmer;
    vec3 outCol = col * a + uDamageColor * rim * (0.25 + 0.6 * uDamage);
    gl_FragColor = vec4(outCol, a + rim * 0.3);
    #include <colorspace_fragment>
}
`;

export function OzoneShell({ radius, depleted }) {
    const matRef = useRef();
    const uniforms = useMemo(() => ({
        uColor: { value: new THREE.Color('#6f86ff') },
        uDamageColor: { value: new THREE.Color('#ff4fd8') },
        uHoleS: { value: 0.12 },
        uHoleN: { value: 0 },
        uDamage: { value: 0 },
        uTime: { value: 0 },
    }), []);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        uniforms.uTime.value = state.clock.elapsedTime;
        uniforms.uHoleS.value = damp(uniforms.uHoleS.value, depleted ? 0.62 : 0.12, 0.7, dt);
        uniforms.uHoleN.value = damp(uniforms.uHoleN.value, depleted ? 0.3 : 0, 0.7, dt);
        uniforms.uDamage.value = damp(uniforms.uDamage.value, depleted ? 1 : 0, 0.7, dt);
    });
    return (
        <mesh raycast={() => null} scale={radius * 1.07}>
            <sphereGeometry args={[1, 96, 64]} />
            <shaderMaterial
                ref={matRef}
                vertexShader={ozoneVertex}
                fragmentShader={ozoneFragment}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
                side={THREE.FrontSide}
            />
        </mesh>
    );
}
