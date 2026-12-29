import React, { Suspense, useRef, useMemo, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { useStore } from '../store';
import { DRAG, GROW, LIMIT, PARTICLES, REACH, SIZE, buildParticles, wideFor } from '../lib/bang';
import { frameRatio } from '../lib/frame';
import { circleSprite } from '../lib/sprites';
import { lazyWithRetry } from '../lib/lazyRetry';

// Карты космоса едут на видеокарту, пока зритель смотрит на точку
const SkyWarmth = lazyWithRetry(() => import('./cosmos/SkyWarmth'));

/**
 * Движение целиком в вершинном шейдере: раньше процессор каждый кадр
 * переписывал 20 000 позиций и отправлял буфер на видеокарту заново. Здесь
 * позиция — функция времени, и кадр стоит одну запись uniform.
 *
 * Цвет — температура: в первые доли секунды вещество белое, затем
 * желтеет, краснеет и остывает до холодного сине-фиолетового фона.
 * Горячие частицы крупнее, поэтому вспышку подхватывает свечение.
 */
const particleVertex = /* glsl */ `
    uniform float uTime;
    uniform float uScale;
    uniform float uSize;
    uniform float uWide;
    uniform float uLimit;
    attribute vec3 aDir;
    attribute vec4 aRnd;   // скорость, яркость, фаза, жар
    attribute vec3 aCold;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
        float t = uTime;
        float travel = aRnd.x * ${REACH.toFixed(3)} * (1.0 - exp(-${DRAG.toFixed(2)} * t));
        vec3 p = aDir * travel;
        // Неоднородность: вещество чуть закручивается, а не летит по лучам
        float swirl = 1.0 - exp(-t * 0.9);
        p += sin(p.yzx * 0.21 + aRnd.z * 6.283) * 0.9 * swirl;

        float heat = exp(-t * 1.25 * aRnd.w);
        vec3 hot = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.96, 0.88), smoothstep(0.35, 0.95, heat));
        vColor = mix(aCold, hot, smoothstep(0.04, 0.55, heat)) * (0.8 + heat * 2.6) * mix(0.3, 1.0, smoothstep(0.05, 0.75, t));
        vAlpha = 0.35 + 0.65 * aRnd.y;

        // На широком экране облако шире: иначе края кадра остаются пустыми
        p.x *= uWide;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // Пока всё вещество в одной точке, крупные спрайты ложились друг на
        // друга и закрашивали экран 169 раз за кадр — под сплошной вспышкой,
        // где их не видно. Растут они вместе с разлётом, а свет даёт шар
        float grown = mix(${GROW.from.toFixed(2)}, 1.0, smoothstep(${GROW.start.toFixed(2)}, ${GROW.end.toFixed(2)}, t));
        float size = uSize * (0.55 + aRnd.y * 0.9) * (1.0 + heat * 1.8) * grown;
        float px = min(size * uScale / max(0.001, -mv.z), uLimit);
        // Мельче полутора пикселей точка мерцает при движении — вместо
        // уменьшения гасим её яркость
        vAlpha *= clamp(px / 1.5, 0.0, 1.0);
        gl_PointSize = max(px, 1.5);
    }
`;

const particleFragment = /* glsl */ `
    uniform float uFade;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 3.5) * (1.0 - d);
        gl_FragColor = vec4(vColor * a * vAlpha * uFade, 1.0);
    }
`;

// Огненный шар и ударная волна одним листом: экран закрашивается один раз
const blastVertex = /* glsl */ `
    varying vec2 vPos;
    void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const blastFragment = /* glsl */ `
    uniform float uTime;
    uniform float uRadius;
    uniform float uWidth;
    uniform float uAlpha;
    varying vec2 vPos;

    float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    float cloud(vec3 p) {
        return noise(p) * 0.52 + noise(p * 2.1 + 3.1) * 0.28 + noise(p * 4.3 + 7.7) * 0.2;
    }

    void main() {
        float d = length(vPos);
        vec3 col = vec3(0.0);

        // Плазма: шар раздувается и остывает, жар виден в прорехах облаков
        float grow = 1.0 - exp(-uTime * 2.1);
        float size = 0.4 + grow * 36.0;
        float r = d / size;
        float life = exp(-uTime * 1.75);
        if (r < 1.6 && life > 0.004) {
            // Клубы, вытянутые от центра: одни лучи складывались в цветок, одни
            // клубы стояли на месте
            vec2 way = vPos / max(d, 1e-3);
            float bend = noise(vec3(vPos / size * 2.3, 4.0)) * 2.4;
            float rays = cloud(vec3(way * 2.6 + bend, log(r + 0.08) * 1.5 - uTime * 0.5) + 11.0);
            float puff = mix(cloud(vec3(vPos / size * 3.1 + bend, uTime * 0.7) + 5.0), rays, 0.45);
            float body = exp(-pow(r * (1.45 - puff * 0.75), 2.0) * 2.6);
            float heat = clamp(life * 1.5 * (0.35 + body) * (0.5 + puff), 0.0, 1.0);
            vec3 tint = mix(vec3(0.55, 0.08, 0.10), vec3(1.0, 0.40, 0.10), smoothstep(0.05, 0.35, heat));
            tint = mix(tint, vec3(1.0, 0.92, 0.80), smoothstep(0.3, 0.85, heat));
            col += tint * body * (0.12 + puff * puff * 2.0) * life * 2.7;
            // Само зерно: слепит в первые мгновения
            col += vec3(1.0, 0.96, 0.9) * exp(-r * r * 9.0) * exp(-uTime * 5.5) * 12.0;
        }

        // Резкий передний фронт и длинный остывающий шлейф внутрь
        float x = (d - uRadius) / uWidth;
        float ring = x > 0.0 ? exp(-x * x * 6.0) : exp(x * 1.3);
        col += mix(vec3(0.55, 0.7, 1.0), vec3(1.0, 0.93, 0.85), exp(-x * x * 4.0)) * ring * uAlpha;
        gl_FragColor = vec4(col, 1.0);
    }
`;

export default function BigBang() {
    const isExploded = useStore((s) => s.isExploded);
    const triggerBang = useStore((s) => s.triggerBang);
    const beginShift = useStore((s) => s.beginShift);
    const camera = useThree((s) => s.camera);

    const pointsRef = useRef();
    const seedRef = useRef();
    const haloRef = useRef();
    const flash = useRef(0);
    const bangAt = useRef(null);
    const halo = useMemo(() => circleSprite(), []);

    const { dir, rnd, cold } = useMemo(() => buildParticles(), []);
    // Позиции не используются шейдером, но нужны three для границ и drawRange
    const positions = useMemo(() => new Float32Array(PARTICLES * 3), []);

    const particleUniforms = useMemo(() => ({
        uTime: { value: 0 },
        uScale: { value: 400 },
        uSize: { value: SIZE },
        uFade: { value: 0 },
        uWide: { value: 1 },
        uLimit: { value: 90 },
    }), []);
    const blastUniforms = useMemo(() => ({
        uTime: { value: 0 },
        uRadius: { value: 0 },
        uWidth: { value: 1 },
        uAlpha: { value: 0 },
    }), []);

    // До взрыва облака частиц нет вовсе: сингулярность — одна маленькая
    // белая точка (seedRef)
    useEffect(() => {
        const geometry = pointsRef.current?.geometry;
        if (!geometry) return;
        // Одна погашенная точка: видеокарта готовит всё для частиц заранее, а
        // не в кадре взрыва
        geometry.setDrawRange(0, isExploded ? PARTICLES : 1);
        // Шейдер уносит точки далеко от нуля: без широкой сферы границ
        // three отсекал бы облако целиком, пока камера смотрит в центр
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 80);
    }, [isExploded]);

    const hasExploded = useRef(false);
    const bangTween = useRef(null);

    useEffect(() => {
        if (isExploded && !hasExploded.current) {
            hasExploded.current = true;
            // Камера отлетает назад вместе с фронтом вещества
            bangTween.current = gsap.to(camera.position, {
                z: 50,
                duration: 3.4,
                ease: 'power3.out',
                onComplete: () => {
                    // Ударная волна выбеливает кадр, и уже под вспышкой сцена
                    // сменяется на макро-уровень
                    if (useStore.getState().stage === 0) {
                        beginShift('bang', { type: 'stage', to: 1 });
                    }
                },
            });
        }
        // Гасим только свой твин. killTweensOf(camera.position) при размонтаже
        // убивал бы и въезд в следующий слой: сцены снимаются с задержкой
        // Suspense, уже после того, как камера получила новую траекторию.
        return () => { bangTween.current?.kill(); };
    }, [isExploded, camera, beginShift]);

    // Клик по точке — на случай, если пользователь кликнул вместо скролла
    const handlePointerDown = () => {
        if (!isExploded) triggerBang();
    };

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        if (isExploded && bangAt.current === null) bangAt.current = t;
        const since = bangAt.current === null ? 0 : t - bangAt.current;

        // Точка едва заметно дышит: живая, но не мигает и не зовёт к себе
        // громче подсказки внизу. В момент взрыва её ореол вспыхивает и тает.
        if (isExploded) flash.current = Math.min(1, flash.current + delta * 4);
        const f = flash.current;
        const breathe = Math.sin(t * 1.6);
        if (seedRef.current) seedRef.current.scale.setScalar((1 + 0.08 * breathe) * (1 - f));
        if (haloRef.current) {
            haloRef.current.scale.setScalar(0.15 + 0.02 * breathe + f * f * 6);
            haloRef.current.material.opacity = (0.55 + 0.1 * breathe) * (f > 0 ? Math.max(0, 1 - f) * 1.6 : 1);
        }

        if (!isExploded) return;

        const fov = THREE.MathUtils.degToRad(camera.fov ?? 50);
        particleUniforms.uTime.value = since;
        particleUniforms.uScale.value = (state.size.height * frameRatio(state.gl)) / (2 * Math.tan(fov / 2));
        particleUniforms.uWide.value = wideFor(camera.aspect || 1.6);
        particleUniforms.uLimit.value = state.size.height * frameRatio(state.gl) * LIMIT;
        // Ближе к концу облако тускнеет, чтобы вспышка перехода не была
        // наложением двух ярких кадров
        particleUniforms.uFade.value = 1 - THREE.MathUtils.smoothstep(since, 2.6, 3.8) * 0.4;

        // Фронт уходит за край кадра: кольцо, застывшее по рамке, читалось
        // как виньетка объектива, а не как волна
        const rk = 1 - Math.exp(-since * 1.1);
        blastUniforms.uTime.value = since;
        blastUniforms.uRadius.value = rk * 95;
        blastUniforms.uWidth.value = 0.6 + rk * 4;
        blastUniforms.uAlpha.value = Math.exp(-since * 1.7) * Math.min(1, since * 8) * 0.9;
    });

    return (
        <group>
            {!isExploded && <Suspense fallback={null}><SkyWarmth /></Suspense>}

            {/* Сингулярность: крошечное белое ядро и мягкий ореол вокруг */}
            <mesh ref={seedRef} raycast={() => null}>
                <sphereGeometry args={[0.014, 16, 12]} />
                <meshBasicMaterial color="#ffffff" toneMapped={false} />
            </mesh>
            <sprite ref={haloRef} scale={0.15} raycast={() => null}>
                <spriteMaterial map={halo} color="#ffffff" transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
            </sprite>

            {/* Попасть по точке в два пикселя нельзя — зона клика шире её */}
            {!isExploded && (
                <mesh
                    visible={false}
                    onClick={handlePointerDown}
                    onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
                    onPointerOut={() => { document.body.style.cursor = 'auto'; }}
                >
                    <sphereGeometry args={[0.45, 12, 8]} />
                    <meshBasicMaterial />
                </mesh>
            )}

            {/* Лист взрыва в сцене с самого начала: его шейдер собирается, пока
                зритель смотрит на точку */}
            <mesh visible={isExploded} raycast={() => null} renderOrder={-1}>
                <planeGeometry args={[260, 220]} />
                <shaderMaterial
                    vertexShader={blastVertex}
                    fragmentShader={blastFragment}
                    uniforms={blastUniforms}
                    transparent
                    depthWrite={false}
                    blending={THREE.AdditiveBlending}
                    toneMapped={false}
                />
            </mesh>

            <points ref={pointsRef} raycast={() => null} frustumCulled={false}>
                <bufferGeometry>
                    <bufferAttribute attach="attributes-position" count={PARTICLES} array={positions} itemSize={3} />
                    <bufferAttribute attach="attributes-aDir" count={PARTICLES} array={dir} itemSize={3} />
                    <bufferAttribute attach="attributes-aRnd" count={PARTICLES} array={rnd} itemSize={4} />
                    <bufferAttribute attach="attributes-aCold" count={PARTICLES} array={cold} itemSize={3} />
                </bufferGeometry>
                <shaderMaterial
                    vertexShader={particleVertex}
                    fragmentShader={particleFragment}
                    uniforms={particleUniforms}
                    transparent
                    depthWrite={false}
                    blending={THREE.AdditiveBlending}
                    toneMapped={false}
                />
            </points>
        </group>
    );
}
