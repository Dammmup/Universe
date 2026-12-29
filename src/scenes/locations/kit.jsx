/* eslint-disable react-refresh/only-export-components -- набор деталей диорам: компоненты и хуки живут вместе намеренно */
import React, { forwardRef, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useStore } from '../../store';
import { FACTORS_DATA } from '../../data/factors';
import { isEffectivelyReversed } from '../../data/consequences';
import { locationById } from '../../data/locations';
import { DETAIL, byDetail, tilesOf } from '../../lib/detail';
import { useGlLife } from '../../lib/glLife';
import { createSieve } from '../../lib/inView';
import { bandOf, mirror } from '../../lib/mirror';
import { circleSprite } from '../../lib/sprites';
import { seededRandom } from '../../lib/geo';
import { setSun } from '../../lib/optics';
import { sunRadius } from '../../lib/softShadows';
import { TERRAIN, thinGrid } from '../../lib/terrain';
import FactorMarker from '../effects/FactorMarker';

/**
 * Общие детали диорам: небо, рельеф, вода, инстансы, частицы.
 *
 * Все переходы здесь плавные. Реверс фактора не переключает картинку, а
 * перетекает в неё: цвета, масштабы и прозрачности демпфируются к цели. Резкая
 * подмена читалась бы как баг, а не как следствие решения зрителя.
 */

const damp = THREE.MathUtils.damp;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
    const t = clamp01((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};

// ─── Хуки ───────────────────────────────────────────────────────────────────

/**
 * Действующее состояние фактора для картинки: перевёрнут сам или пришло эхо
 * с другого слоя (data/consequences.js).
 */
export const useReversed = (id) => useStore((s) => isEffectivelyReversed(s.reversedFactors, id));

/** Сообщает, где зеркало и какую полосу кадра занимает вода box = [x0, x1, z0, z1]. */
export function useMirror(mesh, on, box) {
    useFrame(({ camera }) => {
        mirror.y = on && mesh.visible ? mesh.position.y : null;
        if (mirror.y !== null) bandOf(camera, box, mirror.y, mirror.band);
    });
    useEffect(() => () => { mirror.y = null; }, []);
}

/**
 * Туман сцены. Ставится прямо на scene: fog внутри группы R3F повесил бы на
 * группу, где его никто не читает. Цвет и плотность меняются в кадре —
 * песчаная буря и пожар гасят дальний план.
 */
export function useSceneFog(color, near, far) {
    const scene = useThree((s) => s.scene);
    const fog = useMemo(() => new THREE.Fog(color, near, far), []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const before = scene.fog;
        scene.fog = fog;
        return () => { scene.fog = before; };
    }, [scene, fog]);
    return fog;
}

// ─── Небо ───────────────────────────────────────────────────────────────────

/**
 * Порядок рисования: сначала предметы от ближних к дальним, за ними земля и
 * последним небо. Так видеокарта не считает то, что всё равно закроют: раньше
 * небо и земля рисовались первыми и пропадали под листвой.
 */
export const ORDER = { ground: 8, sky: 20 };

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    // Небо дальше всего на свете, как бы далеко ни стояли горы
    gl_Position.z = gl_Position.w * 0.999999;
}
`;

const skyFragment = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uSunSize;
uniform float uStars;
uniform float uHaze;
uniform float uTime;
uniform float uMoon;
uniform float uClouds;
varying vec3 vDir;

float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
}

/**
 * Слой звёзд: круглые точки размером с пиксель, а не квадраты сетки. Ярких
 * мало, тусклых много, цвет — от голубого до янтарного.
 */
vec3 starLayer(vec3 d, float scale, float rare) {
    vec3 p = d * scale;
    vec3 id = floor(p);
    float pick = hash(id);
    if (pick < rare) return vec3(0.0);
    float r1 = hash(id + 17.3);
    float r2 = hash(id + 41.7);
    vec3 c = normalize(id + 0.3 + 0.4 * vec3(r1, r2, hash(id + 5.1)));
    float px = max(length(fwidth(d)), 1e-5) * 0.5;
    vec3 off = d - c;
    float glow = exp(-dot(off, off) / (px * px));
    float power = 0.12 + 2.6 * pow(r1, 9.0);
    power *= 0.8 + 0.2 * sin(uTime * (1.5 + r2 * 3.0) + r1 * 90.0);
    return mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), r2 * r2) * glow * power;
}

void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h > 0.0
        ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5))
        : mix(uHorizon, uBottom, pow(clamp(-h * 4.0, 0.0, 1.0), 0.7));

    // Солнце: диск, ореол и широкая дымка вокруг
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(s, 1400.0 / uSunSize) * 5.0 * (1.0 - uMoon) + pow(s, 24.0) * 0.4 + pow(s, 3.0) * 0.18 * uHaze);

    // Перистые гряды: лежат на плоской высоте, поэтому к горизонту сжимаются.
    // Низкое солнце подсвечивает их снизу, тень уходит в цвет зенита
    if (uClouds > 0.01 && h > 0.015) {
        vec2 q = d.xz / (h + 0.10) + vec2(uTime * 0.004, 0.0);
        q = vec2(q.x * 0.86 - q.y * 0.5, q.x * 0.5 + q.y * 0.86);
        float bend = vnoise(vec3(q * 0.6, 3.0));
        vec2 w = q * vec2(0.55, 2.1) + bend * 1.6;
        float veil = vnoise(vec3(w, 0.0)) * 0.50 + vnoise(vec3(w * 2.3, 5.0)) * 0.27 + vnoise(vec3(w * vec2(4.6, 6.0), 9.0)) * 0.15 + vnoise(vec3(w * vec2(9.0, 15.0), 2.0)) * 0.08;
        float body = smoothstep(0.47, 0.78, veil) * smoothstep(0.015, 0.09, h) * uClouds;
        float thick = smoothstep(0.55, 0.85, veil);
        vec3 lit = mix(uHorizon, uSunColor, 0.45 + 0.4 * s) * (0.92 + 0.35 * pow(s, 3.0));
        vec3 dim = mix(uTop, uHorizon, 0.50) * 0.86;
        col = mix(col, mix(lit, dim, thick * 0.75), body * 0.85);
    }

    // Звёзды гаснут к горизонту, где их съедает дымка
    if (uStars > 0.01 && h > 0.0) {
        vec3 sky = starLayer(d, 80.0, 0.975) + starLayer(d, 190.0, 0.975) * 0.4;
        // Млечный Путь: полоса далёких звёзд с тёмными прожилками пыли
        float across = dot(d, vec3(0.62, 0.35, 0.70));
        float band = exp(-across * across * 26.0);
        if (band > 0.02) {
            float cloud = vnoise(d * 5.0) * 0.5 + vnoise(d * 11.0) * 0.3 + vnoise(d * 26.0) * 0.2;
            float dust = smoothstep(0.42, 0.62, vnoise(d * 7.0 + 9.0) * 0.6 + vnoise(d * 17.0) * 0.4)
                * exp(-across * across * 110.0);
            sky += vec3(0.075, 0.080, 0.105) * band * smoothstep(0.2, 0.75, cloud) * (1.0 - dust * 0.8);
            sky += starLayer(d, 330.0, 0.90) * band * 0.45;
        }
        col += sky * smoothstep(0.0, 0.22, h) * uStars;
    }

    // Луна: диск с морями вместо размытого пятна
    if (uMoon > 0.01) {
        float ang = acos(min(s, 1.0));
        float disk = smoothstep(0.0206, 0.0196, ang) * uMoon;
        float seas = vnoise(d * 95.0) * 0.65 + vnoise(d * 210.0) * 0.35;
        col = mix(col, vec3(0.95, 0.93, 0.88) * mix(0.75, 2.1, smoothstep(0.25, 0.7, seas)), disk);
        col += vec3(0.42, 0.5, 0.66) * (exp(-ang * 26.0) * 0.30 + exp(-ang * 6.0) * 0.05) * uMoon * (1.0 - disk);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
}
`;

/**
 * Небесный купол с градиентом, солнцем и звёздами. Цели задаются пропсами,
 * uniform-ы тянутся к ним сами — смена дня на ночь занимает пару секунд.
 */
export function SkyDome({
    top = '#3f7fc4',
    horizon = '#bcd6ea',
    bottom = '#6a7a88',
    sunColor = '#ffe2b0',
    sunDir = [0.4, 0.35, -0.8],
    sunSize = 1,
    stars = 0,
    haze = 1,
    moon = 0,
    clouds = 0,
    speed = 1.1,
}) {
    const matRef = useRef();
    const uniforms = useMemo(() => ({
        uTop: { value: new THREE.Color(top) },
        uHorizon: { value: new THREE.Color(horizon) },
        uBottom: { value: new THREE.Color(bottom) },
        uSunColor: { value: new THREE.Color(sunColor) },
        uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
        uSunSize: { value: sunSize },
        uStars: { value: stars },
        uHaze: { value: haze },
        uTime: { value: 0 },
        uMoon: { value: moon },
        uClouds: { value: clouds },
    }), []); // eslint-disable-line react-hooks/exhaustive-deps

    const targets = useMemo(() => ({
        top: new THREE.Color(), horizon: new THREE.Color(), bottom: new THREE.Color(),
        sun: new THREE.Color(), dir: new THREE.Vector3(),
    }), []);

    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-speed * dt);
        targets.top.set(top);
        targets.horizon.set(horizon);
        targets.bottom.set(bottom);
        targets.sun.set(sunColor);
        targets.dir.set(...sunDir).normalize();
        uniforms.uTop.value.lerp(targets.top, k);
        uniforms.uHorizon.value.lerp(targets.horizon, k);
        uniforms.uBottom.value.lerp(targets.bottom, k);
        uniforms.uSunColor.value.lerp(targets.sun, k);
        uniforms.uSunDir.value.lerp(targets.dir, k).normalize();
        uniforms.uSunSize.value = damp(uniforms.uSunSize.value, sunSize, speed, dt);
        uniforms.uStars.value = damp(uniforms.uStars.value, stars, speed, dt);
        uniforms.uHaze.value = damp(uniforms.uHaze.value, haze, speed, dt);
        uniforms.uMoon.value = damp(uniforms.uMoon.value, moon, speed, dt);
        uniforms.uClouds.value = damp(uniforms.uClouds.value, clouds, speed, dt);
        uniforms.uTime.value = state.clock.elapsedTime;
    });

    return (
        <group renderOrder={ORDER.sky}>
        <mesh frustumCulled={false} raycast={() => null}>
            <sphereGeometry args={[520, 48, 24]} />
            <shaderMaterial
                ref={matRef}
                vertexShader={skyVertex}
                fragmentShader={skyFragment}
                uniforms={uniforms}
                side={THREE.BackSide}
                depthWrite={false}
                fog={false}
            />
        </mesh>
        </group>
    );
}

/**
 * Небо как карта окружения: вода, стекло башен и мокрые листья отражают то
 * же небо, что видно в кадре. Без неё гладкая вода отражала пустоту и
 * выглядела пластиком. Карта пересобирается, когда небо меняет цвета
 * (ночь, буря, смог) — с задержкой, пока идёт перетекание.
 */
function SkyEnvironment({ top = '#3f7fc4', horizon = '#bcd6ea', bottom = '#6a7a88', sunColor = '#ffe2b0', sunDir = [0.4, 0.35, -0.8] }) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const key = `${top}|${horizon}|${bottom}|${sunColor}|${sunDir.join(',')}`;
    const kept = useRef(null);
    const life = useGlLife();
    const painted = useRef(life);
    useEffect(() => {
        const paint = () => {
            const envScene = new THREE.Scene();
            const material = new THREE.ShaderMaterial({
                vertexShader: skyVertex,
                fragmentShader: skyFragment,
                side: THREE.BackSide,
                uniforms: {
                    uTop: { value: new THREE.Color(top) },
                    uHorizon: { value: new THREE.Color(horizon) },
                    uBottom: { value: new THREE.Color(bottom) },
                    uSunColor: { value: new THREE.Color(sunColor) },
                    uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
                    uSunSize: { value: 3 },
                    uStars: { value: 0 },
                    uHaze: { value: 1 },
                    uTime: { value: 0 },
                    uMoon: { value: 0 },
                },
            });
            const dome = new THREE.SphereGeometry(10, 32, 16);
            envScene.add(new THREE.Mesh(dome, material));
            const pmrem = new THREE.PMREMGenerator(gl);
            const target = pmrem.fromScene(envScene, 0.02);
            scene.environment = target.texture;
            scene.environmentIntensity = 0.55;
            // Прежняя карта служит, пока не готова новая: без карты вовсе three
            // собрал бы всем материалам сцены вторые шейдеры
            kept.current?.dispose();
            kept.current = target;
            pmrem.dispose();
            dome.dispose();
            material.dispose();
        };
        // Первая карта нужна сразу, до сборки шейдеров; после потери контекста — тоже
        if (!kept.current || painted.current !== life) { painted.current = life; paint(); return undefined; }
        const timer = setTimeout(paint, 900);
        return () => clearTimeout(timer);
        // Пересобираем только когда меняются цвета неба
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, gl, scene, life]);
    useEffect(() => () => {
        if (!kept.current) return;
        if (scene.environment === kept.current.texture) scene.environment = null;
        kept.current.dispose();
        kept.current = null;
    }, [scene]);
    return null;
}

/** Солнечный свет с мягкими тенями на всю диораму. */
export const SunLight = forwardRef(function SunLight(
    { position = [30, 40, 20], color = '#fff1dc', intensity = 2.4, size = 44, disk },
    ref,
) {
    return (
        <directionalLight
            ref={ref}
            position={position}
            color={color}
            intensity={intensity}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-size}
            shadow-camera-right={size}
            shadow-camera-top={size}
            shadow-camera-bottom={-size}
            shadow-camera-near={1}
            shadow-camera-far={160}
            shadow-bias={-0.0004}
            shadow-normalBias={0.05}
            shadow-radius={sunRadius(size, 1, 160, disk)}
        />
    );
});

/**
 * Плавная подстройка света к цели: цвет и интенсивность. Свет в диорамах —
 * главный носитель настроения, и его смена (ночь, буря, пожар) должна
 * перетекать, а не щёлкать.
 */
export function useLightTween(ref, { color, intensity }, speed = 1.2) {
    const target = useMemo(() => new THREE.Color(), []);
    useFrame((_, delta) => {
        const light = ref.current;
        if (!light) return;
        const dt = Math.min(delta, 0.1);
        if (color) {
            target.set(color);
            light.color.lerp(target, 1 - Math.exp(-speed * dt));
        }
        if (intensity !== undefined) light.intensity = damp(light.intensity, intensity, speed, dt);
    });
}

// ─── Инстансы ───────────────────────────────────────────────────────────────

const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();

function toColor(value, fallback) {
    if (value instanceof THREE.Color) return value.clone();
    if (value === undefined || value === null) return fallback ? fallback.clone() : new THREE.Color('#ffffff');
    return new THREE.Color(value);
}

const away = (p, eye) => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
/** Ближние — первыми: они закрывают дальних, и те не считаются зря. */
function nearFirst(list, eye) {
    return eye ? list.sort((a, b) => away(a.p, eye) - away(b.p, eye)) : list;
}
/** Очередь набора — по среднему расстоянию; прозрачные стоят в своей. */
function turnOf(list, eye, material) {
    if (!eye || !list.length || material.transparent) return 0;
    return Math.min(1, list.reduce((s, it) => s + away(it.p, eye), 0) / list.length / 1000);
}

/**
 * Набор одинаковых объектов одним draw call.
 *
 * item: { p: [x,y,z], s: [sx,sy,sz], s2?, r?: yaw, tilt?: [x,z], c, c2?, d?: 0..1 }
 * blend — переход от s/c к s2/c2, hidden + hideFilter — исчезновение части
 * набора. d — задержка элемента: переходы идут волной, а не все разом.
 */
export function InstancedSet({
    geometry,
    material,
    items,
    blend = 0,
    hidden = false,
    hideFilter = null,
    speed = 0.9,
    castShadow = true,
    receiveShadow = true,
    /** Чем рисовать тень, если у формы вырезные края. */
    depthMaterial,
    onClick,
}) {
    const ref = useRef();
    // Листва рисуется дважды: сперва вырез в глубину, потом цвет видимого (lib/leafCut.js)
    const { cut } = material.userData;
    const cutRef = useRef();
    const eye = useStore((s) => locationById(s.location)?.shot.pos);
    const prepared = useMemo(() => nearFirst(items.map((it) => {
        const c = toColor(it.c);
        return {
            p: it.p,
            s: it.s ?? [1, 1, 1],
            s2: it.s2 ?? it.s ?? [1, 1, 1],
            r: it.r ?? 0,
            tilt: it.tilt ?? [0, 0],
            tilt2: it.tilt2 ?? it.tilt ?? [0, 0],
            c,
            c2: toColor(it.c2, c),
            d: it.d ?? 0,
            hideable: hideFilter ? hideFilter(it) : true,
        };
    }), eye), [items]); // eslint-disable-line react-hooks/exhaustive-deps

    const progress = useRef({ b: blend, h: hidden ? 1 : 0, dirty: true });
    // Кадру нужно то, что в кадре, зеркалу — что в нём отразится, теням — всё (lib/inView.js)
    const shadows = useStore((s) => s.quality !== 'low') && castShadow;
    const sieve = useMemo(() => (onClick ? null : createSieve(prepared.length)), [prepared]); // eslint-disable-line react-hooks/exhaustive-deps
    const passes = useMemo(() => {
        // У формы может быть простой двойник для тени и отражения (withLite в lib/detail.js)
        const { spans } = geometry.userData;
        const span = (lite) => { if (spans) geometry.setDrawRange(...(lite ? spans.lite : spans.full)); };
        return sieve ? {
            onBeforeRender(_gl, _scene, camera) { const { mirror } = camera.userData; this.count = mirror ? sieve.wet : sieve.seen; span(mirror); },
            onBeforeShadow() { this.count = sieve.all; span(true); },
        } : {};
    }, [sieve, geometry]);
    useEffect(() => { if (sieve) sieve.dirty = true; }, [sieve, shadows]);

    const write = () => {
        const mesh = ref.current;
        if (!mesh) return;
        // Краски заводим сразу и спрятанному набору: появись они потом, three
        // собрал бы материалу второй шейдер посреди показа
        mesh.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(prepared.length * 3).fill(1), 3);
        if (cut) Object.assign(cutRef.current, { instanceMatrix: mesh.instanceMatrix, instanceColor: mesh.instanceColor });
        const { b, h } = progress.current;
        // Спрятанный целиком набор не рисуем: вершины нулевого размера тоже стоят времени
        mesh.visible = h < 1 || prepared.some((it) => !it.hideable);
        if (!mesh.visible) return;
        if (sieve && !geometry.boundingSphere) geometry.computeBoundingSphere();
        for (let i = 0; i < prepared.length; i += 1) {
            const it = prepared[i];
            const bi = smooth(it.d * 0.55, it.d * 0.55 + 0.45, b);
            const vis = it.hideable ? 1 - smooth(it.d * 0.6, it.d * 0.6 + 0.4, h) : 1;
            E.set(
                it.tilt[0] + (it.tilt2[0] - it.tilt[0]) * bi,
                it.r,
                it.tilt[1] + (it.tilt2[1] - it.tilt[1]) * bi,
            );
            Q.setFromEuler(E);
            P.set(it.p[0], it.p[1], it.p[2]);
            S.set(
                (it.s[0] + (it.s2[0] - it.s[0]) * bi) * Math.max(vis, 0.0001),
                (it.s[1] + (it.s2[1] - it.s[1]) * bi) * Math.max(vis, 0.0001),
                (it.s[2] + (it.s2[2] - it.s[2]) * bi) * Math.max(vis, 0.0001),
            );
            M4.compose(P, Q, S);
            C.copy(it.c).lerp(it.c2, bi);
            if (sieve) {
                M4.toArray(sieve.matrices, i * 16);
                C.toArray(sieve.colors, i * 3);
                const { center, radius } = geometry.boundingSphere;
                const size = Math.max(S.x, S.y, S.z);
                // Листву качает ветер: шар берём с запасом
                P.copy(center).applyMatrix4(M4).toArray(sieve.balls, i * 4);
                sieve.balls[i * 4 + 3] = size * radius * 1.15;
                continue;
            }
            mesh.setMatrixAt(i, M4);
            mesh.setColorAt(i, C);
        }
        if (sieve) { sieve.dirty = true; return; }
        mesh.count = prepared.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
    };

    useLayoutEffect(() => {
        progress.current.dirty = true;
        write();
    }, [prepared, sieve]); // eslint-disable-line react-hooks/exhaustive-deps

    useFrame(({ camera }, delta) => {
        const dt = Math.min(delta, 0.1);
        const pr = progress.current;
        const gone = hidden ? 1 : 0;
        // Сверяемся с целью, а не с шагом: при 144 кадрах шаг мал задолго до конца
        if (pr.b !== blend || pr.h !== gone || pr.dirty) {
            const nb = damp(pr.b, blend, speed, dt);
            const nh = damp(pr.h, gone, speed, dt);
            pr.b = Math.abs(nb - blend) < 1e-3 ? blend : nb;
            pr.h = Math.abs(nh - gone) < 1e-3 ? gone : nh;
            pr.dirty = false;
            write();
        }
        const mesh = ref.current;
        if (!sieve || !mesh?.visible || !sieve.stale(camera, mesh.matrixWorld)) return;
        sieve.sift(camera, mesh.matrixWorld, mesh.instanceMatrix.array, mesh.instanceColor.array, shadows);
        mesh.count = Math.max(1, sieve.all);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
    });

    const turn = turnOf(prepared, eye, material);
    return (
        <instancedMesh
            ref={ref}
            args={[geometry, material, prepared.length]}
            renderOrder={turn}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
            customDepthMaterial={depthMaterial}
            raycast={onClick ? undefined : () => null}
            onClick={onClick}
            frustumCulled={false}
            {...passes}
        >
            {cut && <instancedMesh ref={cutRef} args={[geometry, cut, prepared.length]} renderOrder={turn - 1} receiveShadow={receiveShadow} raycast={() => null} frustumCulled={false} {...passes} />}
        </instancedMesh>
    );
}

/** Одна сетка листвы: как InstancedSet, сперва вырез, потом цвет. */
export function Leafy({ geometry, material, ...rest }) {
    return (
        <mesh geometry={geometry} material={material} raycast={() => null} {...rest}>
            {material.userData.cut && <mesh geometry={geometry} material={material.userData.cut} renderOrder={-1} receiveShadow={rest.receiveShadow} raycast={() => null} />}
        </mesh>
    );
}

/**
 * Набор, где мелкое на экране рисуется простой формой lite: у камешка в пять
 * точек семьсот треугольников никто не увидит. share — с какой доли высоты кадра
 * нужна полная форма, если общая мерка не подходит. Остальное — как у InstancedSet.
 */
export function DetailedSet({ geometry, lite, items, share, ...rest }) {
    const eye = useStore((s) => locationById(s.location)?.shot.pos);
    const low = useStore((s) => s.quality === 'low');
    const [close, far] = useMemo(() => {
        geometry.computeBoundingSphere();
        return eye ? byDetail(items, eye, geometry.boundingSphere.radius, share ?? (low ? DETAIL.low : DETAIL.high)) : [items, []];
    }, [items, geometry, low, share]); // eslint-disable-line react-hooks/exhaustive-deps -- место при жизни набора не меняется
    return (
        <>
            {close.length > 0 && <InstancedSet geometry={geometry} items={close} {...rest} />}
            {far.length > 0 && <InstancedSet geometry={lite} items={far} {...rest} />}
        </>
    );
}

/**
 * То, что может рушиться. Цело — рисуется материалом whole, в нём нет discard,
 * и видеокарта отбрасывает закрытое соседями до закраски; рухнуло (when) — broken.
 * Обе сетки стоят в сцене с начала, поэтому оба шейдера собраны ещё за вуалью.
 */
export function Breakable({ geometry, whole, broken, when, ...rest }) {
    const pair = [useRef(), useRef()];
    useFrame(() => {
        const down = when();
        pair[0].current.visible = !down;
        pair[1].current.visible = down;
    });
    return [whole, broken].map((material, i) => <mesh key={material.uuid} ref={pair[i]} geometry={geometry} material={material} visible={!i} raycast={() => null} {...rest} />);
}

/** Земля места плитками: что за спиной и за краем кадра, не рисуется — и в зеркале тоже. lift — атрибут, на который шейдер умеет её поднять. */
export function Ground({ geometry, material, tiles = 4, lift, ...rest }) {
    const eye = useStore((s) => locationById(s.location)?.shot.pos);
    const low = useStore((s) => s.quality === 'low');
    const parts = useMemo(() => {
        const land = eye ? thinGrid(geometry, eye, low ? TERRAIN.low : TERRAIN.high) : geometry;
        return tilesOf(land, { n: tiles, lift });
    }, [geometry, tiles, lift, low]); // eslint-disable-line react-hooks/exhaustive-deps -- место при жизни земли не меняется
    useEffect(() => () => parts.forEach((g) => g.dispose()), [parts]);
    return parts.map((g) => <mesh key={g.uuid} geometry={g} material={material} renderOrder={ORDER.ground} raycast={() => null} {...rest} />);
}

// ─── Частицы ────────────────────────────────────────────────────────────────

/**
 * Облако частиц в объёме: дождь, снег, пыль, искры, светлячки, пузыри.
 * mode: fall | rise | drift | float. amount — видимость 0..1 (плавно).
 */
export function Particles({
    count = 400,
    area = [60, 20, 60],
    center = [0, 10, 0],
    mode = 'fall',
    speed = 4,
    wind = 0,
    color = '#ffffff',
    size = 0.25,
    amount = 1,
    opacity = 0.8,
    additive = true,
    seed = 1,
    fade = 0.9,
}) {
    const ref = useRef();
    const data = useMemo(() => {
        const rand = seededRandom(0x51ab + seed * 977);
        const pos = new Float32Array(count * 3);
        const base = new Float32Array(count * 3);
        const phase = new Float32Array(count);
        for (let i = 0; i < count; i += 1) {
            base[i * 3] = (rand() - 0.5) * area[0];
            base[i * 3 + 1] = (rand() - 0.5) * area[1];
            base[i * 3 + 2] = (rand() - 0.5) * area[2];
            pos[i * 3] = base[i * 3];
            pos[i * 3 + 1] = base[i * 3 + 1];
            pos[i * 3 + 2] = base[i * 3 + 2];
            phase[i] = rand() * Math.PI * 2;
        }
        return { pos, base, phase };
    }, [count, seed]); // eslint-disable-line react-hooks/exhaustive-deps

    const tex = useMemo(() => circleSprite(), []);
    const level = useRef(amount);
    const tint = useMemo(() => new THREE.Color(), []);

    useFrame((state, delta) => {
        const pts = ref.current;
        if (!pts) return;
        const dt = Math.min(delta, 0.05);
        level.current = damp(level.current, amount, fade, dt);
        pts.visible = level.current > 0.01;
        pts.material.opacity = level.current * opacity;
        tint.set(color);
        pts.material.color.lerp(tint, 1 - Math.exp(-dt * 1.5));
        if (!pts.visible) return;

        const t = state.clock.elapsedTime;
        const { pos, base, phase } = data;
        const hx = area[0] / 2;
        const hy = area[1] / 2;
        const hz = area[2] / 2;
        for (let i = 0; i < count; i += 1) {
            const k = i * 3;
            if (mode === 'fall') {
                pos[k + 1] -= speed * dt * (0.7 + (phase[i] % 1) * 0.6);
                pos[k] += wind * dt;
                if (pos[k + 1] < -hy) pos[k + 1] += area[1];
            } else if (mode === 'rise') {
                pos[k + 1] += speed * dt * (0.6 + (phase[i] % 1) * 0.8);
                pos[k] = base[k] + Math.sin(t * 0.8 + phase[i]) * 0.6 + wind * ((pos[k + 1] + hy) / area[1]) * 4;
                if (pos[k + 1] > hy) pos[k + 1] -= area[1];
            } else if (mode === 'drift') {
                pos[k] += speed * dt * (0.6 + (phase[i] % 1) * 0.8);
                pos[k + 1] = base[k + 1] + Math.sin(t * 1.3 + phase[i]) * 0.8;
                if (pos[k] > hx) pos[k] -= area[0];
            } else {
                pos[k] = base[k] + Math.sin(t * 0.5 * speed + phase[i]) * 1.4;
                pos[k + 1] = base[k + 1] + Math.sin(t * 0.7 * speed + phase[i] * 1.7) * 0.8;
                pos[k + 2] = base[k + 2] + Math.cos(t * 0.45 * speed + phase[i]) * 1.4;
            }
            if (pos[k] > hx) pos[k] -= area[0];
            if (pos[k] < -hx) pos[k] += area[0];
            if (pos[k + 2] > hz) pos[k + 2] -= area[2];
        }
        pts.geometry.attributes.position.needsUpdate = true;
    });

    return (
        <points ref={ref} position={center} frustumCulled={false} raycast={() => null}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
            </bufferGeometry>
            <pointsMaterial
                color={color}
                size={size}
                map={tex}
                alphaMap={tex}
                transparent
                opacity={opacity * amount}
                depthWrite={false}
                sizeAttenuation
                blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending}
            />
        </points>
    );
}

/** Косые штрихи ливня — точками дождь читается как снег. */
export function Rain({ count = 1400, area = [70, 30, 60], center = [0, 14, 0], amount = 1, color = '#cfe3ff', length = 0.9, speed = 26, wind = 3 }) {
    const ref = useRef();
    const data = useMemo(() => {
        const rand = seededRandom(0x7a17);
        const heads = new Float32Array(count * 3);
        const pos = new Float32Array(count * 6);
        for (let i = 0; i < count; i += 1) {
            heads[i * 3] = (rand() - 0.5) * area[0];
            heads[i * 3 + 1] = (rand() - 0.5) * area[1];
            heads[i * 3 + 2] = (rand() - 0.5) * area[2];
        }
        return { heads, pos };
    }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
    const level = useRef(amount);

    useFrame((_, delta) => {
        const seg = ref.current;
        if (!seg) return;
        const dt = Math.min(delta, 0.05);
        level.current = damp(level.current, amount, 0.9, dt);
        seg.visible = level.current > 0.01;
        seg.material.opacity = level.current * 0.45;
        if (!seg.visible) return;
        const { heads, pos } = data;
        const hy = area[1] / 2;
        const hx = area[0] / 2;
        const dx = (wind / speed) * length;
        for (let i = 0; i < count; i += 1) {
            const k = i * 3;
            heads[k + 1] -= speed * dt;
            heads[k] += wind * dt;
            if (heads[k + 1] < -hy) heads[k + 1] += area[1];
            if (heads[k] > hx) heads[k] -= area[0];
            const j = i * 6;
            pos[j] = heads[k]; pos[j + 1] = heads[k + 1]; pos[j + 2] = heads[k + 2];
            pos[j + 3] = heads[k] - dx; pos[j + 4] = heads[k + 1] + length; pos[j + 5] = heads[k + 2];
        }
        seg.geometry.attributes.position.needsUpdate = true;
    });

    return (
        <lineSegments ref={ref} position={center} frustumCulled={false} raycast={() => null}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
            </bufferGeometry>
            <lineBasicMaterial color={color} transparent opacity={0.4} depthWrite={false} />
        </lineSegments>
    );
}

// ─── Потоки по маршрутам ────────────────────────────────────────────────────

function preparePath(points) {
    const pts = points.map((p) => new THREE.Vector3(...p));
    const lengths = [0];
    for (let i = 1; i < pts.length; i += 1) lengths.push(lengths[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return { pts, lengths, total: lengths[lengths.length - 1] };
}

function samplePath(path, t, out) {
    const d = (((t % 1) + 1) % 1) * path.total;
    let i = 1;
    while (i < path.lengths.length - 1 && path.lengths[i] < d) i += 1;
    const a = path.pts[i - 1];
    const b = path.pts[i];
    const seg = path.lengths[i] - path.lengths[i - 1] || 1;
    return out.copy(a).lerp(b, (d - path.lengths[i - 1]) / seg);
}

/**
 * Светящиеся точки, бегущие по маршрутам: машины, велосипеды, корабли,
 * течения. speed — целевая скорость (0 — пробка/застой), amount — видимость.
 */
export function Flow({
    paths,
    count = 200,
    speed = 0.04,
    color = '#ffe0a0',
    size = 0.35,
    amount = 1,
    spread = 0.25,
    seed = 3,
    loop = true,
    opacity = 0.95,
}) {
    const ref = useRef();
    const prepared = useMemo(() => paths.map(preparePath), [paths]);
    const data = useMemo(() => {
        const rand = seededRandom(0xf10e + seed * 131);
        return Array.from({ length: count }, () => ({
            path: Math.floor(rand() * prepared.length),
            t: rand(),
            v: 0.7 + rand() * 0.6,
            dir: loop || rand() > 0.5 ? 1 : -1,
            off: [(rand() - 0.5) * spread, (rand() - 0.5) * spread * 0.4, (rand() - 0.5) * spread],
        }));
    }, [count, prepared, spread, seed, loop]);
    const positions = useMemo(() => new Float32Array(count * 3), [count]);
    const tex = useMemo(() => circleSprite(), []);
    const state = useRef({ speed, amount });
    const tint = useMemo(() => new THREE.Color(), []);
    const tmp = useMemo(() => new THREE.Vector3(), []);

    useFrame((_, delta) => {
        const pts = ref.current;
        if (!pts || !prepared.length) return;
        const dt = Math.min(delta, 0.05);
        const st = state.current;
        st.speed = damp(st.speed, speed, 1.2, dt);
        st.amount = damp(st.amount, amount, 1.0, dt);
        pts.visible = st.amount > 0.01;
        pts.material.opacity = st.amount * opacity;
        tint.set(color);
        pts.material.color.lerp(tint, 1 - Math.exp(-dt * 1.5));
        if (!pts.visible) return;
        data.forEach((p, i) => {
            const path = prepared[p.path];
            p.t += (st.speed * p.v * p.dir * dt * 40) / Math.max(path.total, 1);
            samplePath(path, p.t, tmp);
            positions[i * 3] = tmp.x + p.off[0];
            positions[i * 3 + 1] = tmp.y + p.off[1];
            positions[i * 3 + 2] = tmp.z + p.off[2];
        });
        pts.geometry.attributes.position.needsUpdate = true;
    });

    if (!prepared.length) return null;

    return (
        <points ref={ref} frustumCulled={false} raycast={() => null}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
            </bufferGeometry>
            <pointsMaterial
                color={color}
                size={size}
                map={tex}
                alphaMap={tex}
                transparent
                depthWrite={false}
                sizeAttenuation
                toneMapped={false}
                blending={THREE.AdditiveBlending}
            />
        </points>
    );
}

/** Точечный источник, плавно разгорающийся и гаснущий (огонь, лава, неон). */
export function GlowLight({ position, color = '#ff7a2a', intensity = 30, on = true, distance = 30, flicker = 0 }) {
    const ref = useRef();
    const level = useRef(on ? 1 : 0);
    useFrame((state, delta) => {
        const light = ref.current;
        if (!light) return;
        level.current = damp(level.current, on ? 1 : 0, 1.1, Math.min(delta, 0.1));
        const f = flicker ? 1 + Math.sin(state.clock.elapsedTime * 13) * 0.12 * flicker + Math.sin(state.clock.elapsedTime * 29) * 0.08 * flicker : 1;
        light.intensity = intensity * level.current * f;
        light.visible = level.current > 0.01;
    });
    return <pointLight ref={ref} position={position} color={color} intensity={0} distance={distance} decay={1.6} />;
}

// ─── Метки факторов ─────────────────────────────────────────────────────────

/**
 * Метка фактора в диораме: подпись берётся из текстов фактора. Размер
 * подстраивается под расстояние до камеры — городские кадры сняты втрое
 * дальше лесных, и метка с постоянным размером превращалась в точку.
 */
export function Marker({ id, position, color = '#cfe6ff', reverseColor = '#7fd4ff', scale = 1.5 }) {
    const factor = FACTORS_DATA[id];
    const ref = useRef();
    const world = useMemo(() => new THREE.Vector3(), []);
    useFrame((state) => {
        const g = ref.current;
        if (!g) return;
        g.getWorldPosition(world);
        const k = THREE.MathUtils.clamp(world.distanceTo(state.camera.position) / 34, 0.8, 2.6);
        g.scale.setScalar(k);
    });
    if (!factor) return null;
    return (
        <group ref={ref} position={position}>
            <FactorMarker
                position={[0, 0, 0]}
                factorId={id}
                label={factor.name.toUpperCase()}
                reverseLabel={factor.reverseName.toUpperCase()}
                color={color}
                reverseColor={reverseColor}
                scale={scale}
                labelOffset={-0.8}
                hitRadius={1.6}
                onTop
            />
        </group>
    );
}

// ─── Геометрии ──────────────────────────────────────────────────────────────

/**
 * Склеивает части в одну геометрию с вершинным цветом: ствол и крона, башня
 * и шпиль. Цвет инстанса потом умножается на цвет части — крона перекрашивается
 * целиком, а ствол остаётся тёмным.
 * part: { geo, color, pos?: [x,y,z], rot?: [x,y,z], scale?: [x,y,z], shade?: [низ, верх] }
 *
 * shade — множитель цвета от низа части к верху: крона темнеет к основанию,
 * как настоящая листва, куда свет доходит сквозь верхние ярусы. Без него
 * одноцветная крона под рассеянным светом выглядела пластиковой.
 */
export function mergeParts(parts) {
    const geos = parts.map(({ geo, color = '#ffffff', pos, rot, scale, shade }) => {
        let g = geo.index ? geo.toNonIndexed() : geo.clone();
        if (scale) g.scale(...scale);
        if (rot) {
            g.rotateX(rot[0]);
            g.rotateY(rot[1]);
            g.rotateZ(rot[2]);
        }
        // Числа, а не ссылка на коробку: translate пересчитывает её на месте
        g.computeBoundingBox();
        const minY = g.boundingBox.min.y;
        const span = Math.max(1e-4, g.boundingBox.max.y - minY);
        if (pos) g.translate(...pos);
        const tint = new THREE.Color(color);
        const n = g.attributes.position.count;
        const col = new Float32Array(n * 3);
        const ys = g.attributes.position;
        const base = minY + (pos ? pos[1] : 0);
        for (let i = 0; i < n; i += 1) {
            const k = shade ? shade[0] + (shade[1] - shade[0]) * ((ys.getY(i) - base) / span) : 1;
            col[i * 3] = tint.r * k;
            col[i * 3 + 1] = tint.g * k;
            col[i * 3 + 2] = tint.b * k;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        // Оставляем только общие атрибуты — иначе склейка откажется работать
        Object.keys(g.attributes).forEach((key) => {
            if (!['position', 'normal', 'color'].includes(key)) g.deleteAttribute(key);
        });
        return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    merged.computeBoundingSphere();
    return merged;
}

// ─── Стаи ───────────────────────────────────────────────────────────────────

/**
 * Стая птиц. Вожак идёт по эллипсу, остальные держат строй клином
 * (formation='v') или роем. scattered — строй распадается, каждая птица
 * уходит в свою сторону; gone — стая исчезает.
 */
export function Flock({
    count = 18,
    center = [0, 18, 0],
    radius = [30, 14],
    speed = 0.09,
    formation = 'v',
    scattered = false,
    gone = false,
    color = '#2a2a2a',
    size = 0.7,
    seed = 5,
    emissive = false,
    /** Настоящая птица вместо галочки: { geometry, material } — крыльями машет её шейдер, смотрит она вдоль +x. */
    bird = null,
    /** Порхание: на сколько метров бросает вверх-вниз и вбок. */
    flutter = 0,
}) {
    const ref = useRef();
    const wedge = useMemo(() => {
        // Два крыла, приподнятые галочкой: при взмахе масштаб по Y даёт движение
        const geo = new THREE.BufferGeometry();
        const v = new Float32Array([
            0, 0, 0.35, -1, 0.35, -0.1, 0, 0, -0.35,
            0, 0, 0.35, 0, 0, -0.35, 1, 0.35, -0.1,
        ]);
        geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
        geo.computeVertexNormals();
        return geo;
    }, []);
    const birds = useMemo(() => {
        const rand = seededRandom(0xb1e5 + seed * 71);
        return Array.from({ length: count }, (_, i) => {
            const row = Math.ceil(i / 2);
            const side = i === 0 ? 0 : (i % 2 ? 1 : -1);
            const swarm = [(rand() - 0.5) * 6, (rand() - 0.5) * 2.5, (rand() - 0.5) * 6];
            return {
                form: formation === 'v' ? [side * row * 1.2, 0, -row * 1.1] : swarm,
                wander: rand() * Math.PI * 2,
                wanderSpeed: 0.3 + rand() * 0.5,
                phase: rand() * 10,
                climb: (rand() - 0.5) * 10,
            };
        });
    }, [count, formation, seed]);
    const st = useRef({ t: seed * 1.3, scatter: scattered ? 1 : 0, life: gone ? 0 : 1 });
    const m = useMemo(() => new THREE.Matrix4(), []);
    const q = useMemo(() => new THREE.Quaternion(), []);
    const e = useMemo(() => new THREE.Euler(), []);
    const p = useMemo(() => new THREE.Vector3(), []);
    const s = useMemo(() => new THREE.Vector3(), []);

    useFrame((state, delta) => {
        const mesh = ref.current;
        if (!mesh) return;
        const dt = Math.min(delta, 0.05);
        const k = st.current;
        k.t += speed * dt;
        k.scatter = damp(k.scatter, scattered ? 1 : 0, 0.5, dt);
        k.life = damp(k.life, gone ? 0 : 1, 0.8, dt);
        mesh.visible = k.life > 0.01;
        if (!mesh.visible) return;
        const time = state.clock.elapsedTime;
        const lx = center[0] + Math.cos(k.t) * radius[0];
        const lz = center[2] + Math.sin(k.t) * radius[1];
        const ly = center[1] + Math.sin(k.t * 2) * 1.5;
        const way = Math.sign(speed) || 1;
        const heading = Math.atan2(-Math.sin(k.t) * radius[0] * way, Math.cos(k.t) * radius[1] * way);
        const ch = Math.cos(heading);
        const sh = Math.sin(heading);

        birds.forEach((b, i) => {
            const fx = b.form[0] * ch + b.form[2] * sh;
            const fz = -b.form[0] * sh + b.form[2] * ch;
            const wa = b.wander + time * b.wanderSpeed;
            const spread = k.scatter * 22;
            p.set(
                lx + fx + Math.cos(wa) * spread,
                ly + b.form[1] + k.scatter * b.climb + Math.sin(wa * 1.3) * spread * 0.2,
                lz + fz + Math.sin(wa) * spread,
            );
            const yaw = heading + k.scatter * (wa - heading) * 0.8;
            const toss = time * (flutter ? 2.1 : 0.7) + b.phase;
            if (bird) {
                // Строй живой: каждый чуть плавает и кренится в вираж
                const loose = flutter || 0.5;
                p.x += Math.sin(toss * 0.61) * loose; p.y += (Math.sin(toss) + 0.5 * Math.sin(toss * 2.7)) * loose * 0.6; p.z += Math.cos(toss * 0.47) * loose;
                e.set((formation === 'v' ? 0.1 : 0.22) * way + Math.sin(toss * 0.8) * 0.12, yaw - Math.PI / 2 + (flutter ? Math.sin(toss * 0.9) * 0.7 : 0), Math.cos(toss) * (flutter ? 0.35 : 0.08), 'YZX');
            } else e.set(0, yaw, 0);
            q.setFromEuler(e);
            const flap = bird ? 1 : 0.25 + 0.75 * Math.abs(Math.sin(time * 7 + b.phase));
            s.set(size * k.life, size * flap * k.life, size * k.life);
            m.compose(p, q, s);
            mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
    });

    return (
        <instancedMesh key={bird ? 'bird' : 'wedge'} ref={ref} args={[bird?.geometry ?? wedge, bird?.material, count]} frustumCulled={false} raycast={() => null}>
            {!bird && (emissive
                ? <meshBasicMaterial color={color} side={THREE.DoubleSide} toneMapped={false} />
                : <meshStandardMaterial color={color} side={THREE.DoubleSide} roughness={0.8} />)}
        </instancedMesh>
    );
}

/** Плавная подстройка тумана сцены к цели. */
export function useFogTween(fog, { color, near, far }, speed = 0.9) {
    const target = useMemo(() => new THREE.Color(), []);
    useFrame((_, delta) => {
        if (!fog) return;
        const dt = Math.min(delta, 0.1);
        target.set(color);
        fog.color.lerp(target, 1 - Math.exp(-speed * dt));
        fog.near = damp(fog.near, near, speed, dt);
        fog.far = damp(fog.far, far, speed, dt);
    });
}

/** Детерминированный ГПСЧ для раскладки объектов сцены. */
export { seededRandom };

// ─── Рамка диорамы ──────────────────────────────────────────────────────────

export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Общее время ветра для всех диорам — его ведёт Atmosphere. */
const WIND = { uWind: { value: 0 } };

/**
 * Материал с вершинным цветом. sway — сила ветра: крона качается тем
 * сильнее, чем выше вершина над основанием, у каждого экземпляра — своя фаза.
 * Без ветра лес стоял как макет из пластика.
 */
export function useVertexMaterial(props = {}, { sway = 0 } = {}) {
    return useMemo(() => {
        const material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.85,
            // Гладкие нормали: гранёные кроны и конусы были главной
            // причиной «игрушечного» вида диорам. Кому нужны грани — у тех
            // они в самой геометрии (лёд, камни).
            flatShading: false,
            ...props,
        });
        if (sway > 0) {
            material.onBeforeCompile = (shader) => {
                shader.uniforms.uWind = WIND.uWind;
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', '#include <common>\nuniform float uWind;')
                    .replace('#include <begin_vertex>', `#include <begin_vertex>
                        #ifdef USE_INSTANCING
                            vec2 seed = instanceMatrix[3].xz;
                        #else
                            vec2 seed = vec2(0.0);
                        #endif
                        float bend = max(0.0, transformed.y) * max(0.0, transformed.y) * ${(0.004 * sway).toFixed(4)};
                        float gust = sin(uWind * 1.3 + seed.x * 0.31 + seed.y * 0.17) + 0.4 * sin(uWind * 3.1 + seed.x * 0.9);
                        transformed.x += gust * bend;
                        transformed.z += cos(uWind * 1.1 + seed.y * 0.29) * bend * 0.6;`);
            };
            material.customProgramCacheKey = () => `vertex-sway-${sway}`;
        }
        return material;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Разбрасывает точки по прямоугольнику, отбраковывая неподходящие места. */
export function scatter(rand, count, [x0, x1], [z0, z1], accept, tries = 8) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
        for (let k = 0; k < tries; k += 1) {
            const x = lerp(x0, x1, rand());
            const z = lerp(z0, z1, rand());
            if (!accept || accept(x, z)) {
                out.push([x, z]);
                break;
            }
        }
    }
    return out;
}

export function Hemisphere({ sky, ground, intensity }) {
    const ref = useRef();
    const skyC = useMemo(() => new THREE.Color(), []);
    const groundC = useMemo(() => new THREE.Color(), []);
    useFrame((_, delta) => {
        const light = ref.current;
        if (!light) return;
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.1);
        skyC.set(sky);
        groundC.set(ground);
        light.color.lerp(skyC, k);
        light.groundColor.lerp(groundC, k);
        light.intensity += (intensity - light.intensity) * k;
    });
    return <hemisphereLight ref={ref} args={[sky, ground, intensity]} />;
}

/**
 * Общая рамка диорамы: небо, туман, солнце и заполняющий свет. Сцена
 * описывает только цели — перетекание делают хуки. sun.disk — ширина солнца в
 * радианах: у горизонта полутень растянута, и широкий диск растворяет тени.
 */
export function Atmosphere({ sky, fog, sun, hemi }) {
    const fogObj = useSceneFog(fog.color, fog.near, fog.far);
    useFogTween(fogObj, fog);
    const sunRef = useRef();
    useLightTween(sunRef, { color: sun.color, intensity: sun.intensity });
    useFrame((state) => { WIND.uWind.value = state.clock.elapsedTime; });
    // Солнце видно и камере: дымка вдали горит с его стороны
    useEffect(() => {
        const sunny = (sky.sunDir?.[1] ?? 0) > 0 && !(sky.stars > 0.3);
        setSun({
            dir: new THREE.Vector3(...(sky.sunDir ?? [0.4, 0.35, -0.8])).normalize(),
            color: new THREE.Color(sky.sunColor ?? '#ffe2b0'),
            haze: sunny ? 0.8 * (sky.haze ?? 1) : 0,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sky.sunColor, sky.haze, sky.stars, sky.sunDir?.join()]);
    useEffect(() => () => setSun(null), []);
    // Тени падают ровно от того солнца, что видно на небе. Высоту оставляем
    // задуманной: у самого горизонта свет почти не попадает на землю
    const [px, py, pz] = sun.position;
    const [dx, , dz] = sky.sunDir ?? [px, py, pz];
    const across = Math.hypot(px, pz) / Math.hypot(dx, dz);
    const lightAt = [dx * across, py, dz * across];
    return (
        <>
            <SkyEnvironment top={sky.top} horizon={sky.horizon} bottom={sky.bottom} sunColor={sky.sunColor} sunDir={sky.sunDir} />
            {/* У сцены может быть свой купол: два неба друг под другом — лишний полный экран */}
            {sky.dome !== false && <SkyDome {...sky} />}
            <SunLight ref={sunRef} position={lightAt} color={sun.color} intensity={sun.intensity} disk={sun.disk} />
            <Hemisphere {...hemi} />
        </>
    );
}

/** Группа, которая приходит и уходит с фактором; drop — на сколько метров она уходит вниз, без него — сжимается к земле. */
export function Comes({ on, drop = 0, speed = 1.1, children }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame((_, delta) => {
        k.current = damp(k.current, on ? 1 : 0, speed, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.015;
        if (drop) ref.current.position.y = -drop * (1 - k.current);
        else ref.current.scale.set(1, Math.max(0.001, k.current), 1);
    });
    return <group ref={ref}>{children}</group>;
}
