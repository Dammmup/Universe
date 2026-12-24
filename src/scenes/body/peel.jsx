/* eslint-disable react-refresh/only-export-components -- снятие слоя: плоскость, её кольцо и прозрачная оболочка живут вместе */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createGhostMaterial } from '../../lib/shaders/anatomy';

/**
 * Переход между подуровнями тела — «снятие»: плоскость отсечения идёт сверху
 * вниз, уходящий слой исчезает над ней, появляющийся — проявляется. Так
 * выглядит анатомический атлас, когда переворачиваешь прозрачную плёнку.
 */
export const BODY_TOP = 4.1;
export const BODY_BOTTOM = -3.9;
/** Подошвы: от них растёт фигура и на них стоит пол студии. */
export const SOLE = -3.72;
export const damp = THREE.MathUtils.damp;
/** Кадр может прийти через секунду (вкладка спала) — шаг анимации ограничен. */
export const tick = (delta) => Math.min(delta, 0.1);

/** Плавно ведёт uniform-ы к целям. */
export function dampAll(uniforms, targets, speed, dt) {
    Object.entries(targets).forEach(([k, v]) => { uniforms[k].value = damp(uniforms[k].value, v, speed, dt); });
}

/**
 * Плоскость отсечения слоя. present — должен ли слой быть виден.
 * Появление и исчезновение идут одинаково сверху вниз.
 */
export function useClipPlane(present, speed = 1.3) {
    const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), BODY_TOP), []);
    const state = useRef({ p: present ? 1 : 0 });
    useFrame((_, delta) => {
        const k = state.current;
        const goal = present ? 1 : 0;
        k.p = damp(k.p, goal, speed, tick(delta));
        if (Math.abs(k.p - goal) < 0.002) k.p = goal;
        if (present) {
            // Проявление: видно всё выше линии, а линия идёт сверху вниз
            plane.normal.set(0, 1, 0);
            plane.constant = -THREE.MathUtils.lerp(BODY_TOP, BODY_BOTTOM, k.p);
        } else {
            // Снятие: видно всё ниже линии, и она тоже идёт сверху вниз
            plane.normal.set(0, -1, 0);
            plane.constant = THREE.MathUtils.lerp(BODY_BOTTOM, BODY_TOP, k.p);
        }
    });
    return { plane, state };
}

/** Прячет группу, пока слой снят целиком: невидимое не рисуется. */
export function useShown(ref, clip, cover) {
    useFrame(() => {
        if (ref.current) ref.current.visible = clip.state.current.p > 0.001 && (!cover || cover.state.current.p < 0.999);
    });
}

/** Материал живёт, пока жив компонент. */
export function useOwned(material) {
    useEffect(() => () => material.dispose(), [material]);
    return material;
}

/** Светящееся кольцо на линии снятия — видно, где сейчас проходит граница слоёв. */
export function ScanRing({ sources, color = '#7fe0ff' }) {
    const ref = useRef();
    useFrame((state) => {
        const ring = ref.current;
        if (!ring) return;
        // Берём любой слой в движении — они всегда идут одной линией
        const moving = sources.find((s) => s.state.current.p > 0.01 && s.state.current.p < 0.99);
        ring.visible = !!moving;
        if (!moving) return;
        const y = moving.plane.normal.y > 0 ? -moving.plane.constant : moving.plane.constant;
        ring.position.y = y;
        ring.material.color.set(color);
        ring.material.opacity = 0.55 + Math.sin(state.clock.elapsedTime * 20) * 0.1;
        const width = y > 2.6 ? 0.55 : (y > -0.1 ? 1.45 : 0.95);
        ring.scale.set(width, 1, 0.6);
    });
    return (
        <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} visible={false} raycast={() => null}>
            <ringGeometry args={[0.92, 1, 64]} />
            <meshBasicMaterial transparent opacity={0.6} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
    );
}

/** Прозрачная кожа внутренних подуровней: силуэт остаётся, всё внутри видно. */
export function GhostSkin({ geometry, present }) {
    const uniforms = useMemo(() => ({ uVeil: { value: 0 } }), []);
    const material = useOwned(useMemo(() => createGhostMaterial(uniforms), [uniforms]));
    const ref = useRef();
    useFrame((_, delta) => {
        dampAll(uniforms, { uVeil: present ? 1 : 0 }, 2, tick(delta));
        if (ref.current) ref.current.visible = uniforms.uVeil.value > 0.01;
    });
    return <mesh ref={ref} geometry={geometry} material={material} renderOrder={5} raycast={() => null} />;
}
