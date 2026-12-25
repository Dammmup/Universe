import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MARKS } from '../../data/skeletonMarks';
import { createBoneMaterial } from '../../lib/shaders/anatomy';
import { SOLE, damp, dampAll, tick, useOwned, useShown } from './peel';

const still = () => null;
const makeUniforms = () => ({ ...Object.fromEntries(['uScoliosis', 'uBrittle', 'uArthritis', 'uAnemia', 'uFall', 'uFallTime', 'uTime'].map((k) => [k, { value: 0 }])) });

/**
 * Скелет (scripts/bones.mjs) и его факторы. Отдельных костей 178: череп здесь
 * цельный, а слуховых косточек, подъязычной кости и копчика нет — у живого
 * человека вместе с ними 206. Перелом — на левой голени, рядом с меткой.
 */
export function SkeletonLayer({ bones, rev, clip, stature }) {
    const uniforms = useMemo(() => makeUniforms(), []);
    const planes = useMemo(() => [clip.plane], [clip.plane]);
    const bone = useOwned(useMemo(() => createBoneMaterial(uniforms, { joints: MARKS.joints, clippingPlanes: planes }), [uniforms, planes]));
    const gristle = useOwned(useMemo(() => createBoneMaterial(uniforms, { kind: 'cartilage', clippingPlanes: planes }), [uniforms, planes]));
    const tooth = useOwned(useMemo(() => createBoneMaterial(uniforms, { kind: 'tooth', clippingPlanes: planes }), [uniforms, planes]));
    const ref = useRef();
    const shin = useRef();
    const leg = useRef();
    const stump = useRef();
    const shard = useRef();
    const crack = useRef();
    const broken = useRef(0);
    useShown(ref, clip);

    useFrame((state, delta) => {
        const dt = tick(delta);
        const t = state.clock.elapsedTime;
        uniforms.uTime.value = t;
        dampAll(uniforms, { uScoliosis: rev.posture ? 1 : 0, uBrittle: rev.skeleton ? 1 : 0, uArthritis: rev.joints ? 1 : 0, uAnemia: rev.marrow ? 1 : 0 }, 1, dt);
        // Выпавшие зубы возвращаются на место плавно, а не по воздуху обратно
        if (rev.teeth) { uniforms.uFall.value = 1; uniforms.uFallTime.value += dt; } else {
            uniforms.uFall.value = damp(uniforms.uFall.value, 0, 3, dt);
            if (uniforms.uFall.value < 0.01) uniforms.uFallTime.value = 0;
        }
        // Гигантизм тянет скелет вверх от подошв; оболочка кожи растёт вместе с ним
        const g = stature;
        g.k = damp(g.k, rev.gigantism ? 1.12 : 1, 0.8, dt);
        ref.current?.scale.set(1 + (g.k - 1) * 0.35, g.k, 1 + (g.k - 1) * 0.35);
        if (ref.current) ref.current.position.y = SOLE * (1 - g.k);

        broken.current = damp(broken.current, rev.fracture ? 1 : 0, 2.2, dt);
        const f = broken.current;
        // Целая кость на миг подменяется обломками, пока они ещё стоят вплотную
        if (leg.current) { leg.current.visible = f <= 0.015; stump.current.visible = f > 0.015; shard.current.visible = f > 0.015; }
        if (shin.current) {
            // Отломок поворачивается вокруг линии излома и заходит за верхнюю часть
            shin.current.rotation.set(0.05 * f, 0, 0.13 * f);
            shin.current.position.set(MARKS.knee[0] + 0.07 * f, MARKS.cutY + 0.045 * f, MARKS.knee[2] - 0.02 * f);
        }
        if (crack.current) {
            crack.current.visible = f > 0.02;
            crack.current.material.opacity = f * (0.34 + 0.16 * Math.sin(t * 4));
        }
    });

    return (
        <group ref={ref}>
            <mesh geometry={bones.trunk} material={bone} castShadow receiveShadow raycast={still} />
            <mesh geometry={bones.limbs} material={bone} castShadow receiveShadow raycast={still} />
            <group ref={shin} position={[MARKS.knee[0], MARKS.cutY, MARKS.knee[2]]}>
                <group position={[-MARKS.knee[0], -MARKS.cutY, -MARKS.knee[2]]}>
                    <mesh geometry={bones.foot} material={bone} castShadow receiveShadow raycast={still} />
                    <mesh ref={shard} geometry={bones.shard} material={bone} visible={false} castShadow receiveShadow raycast={still} />
                </group>
            </group>
            <mesh ref={leg} geometry={bones.leg} material={bone} castShadow receiveShadow raycast={still} />
            <mesh ref={stump} geometry={bones.stump} material={bone} visible={false} castShadow receiveShadow raycast={still} />
            <mesh geometry={bones.cartilage} material={gristle} castShadow receiveShadow raycast={still} />
            <mesh geometry={bones.teeth} material={tooth} castShadow raycast={still} />
            <sprite ref={crack} position={[MARKS.knee[0], MARKS.cutY - 0.05, MARKS.knee[2] + 0.12]} scale={0.62} visible={false} raycast={still}>
                <spriteMaterial map={glow()} color="#e8371c" transparent opacity={0} depthWrite={false} toneMapped={false} />
            </sprite>
        </group>
    );
}

let spot = null;
/** Мягкое пятно отёка вокруг перелома. */
function glow() {
    if (spot) return spot;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    spot = new THREE.CanvasTexture(c);
    return spot;
}

/**
 * Ложе органов: задняя половина черепа, грудной клетки и таза. Как на учебной
 * модели со снятой передней стенкой — органы лежат в теле, а не висят в воздухе.
 */
export function Cradle({ bones, clip }) {
    const uniforms = useMemo(() => makeUniforms(), []);
    const planes = useMemo(() => [clip.plane, new THREE.Plane(new THREE.Vector3(0, 0, -1), -0.02)], [clip.plane]);
    const material = useOwned(useMemo(() => {
        const m = createBoneMaterial(uniforms, { clippingPlanes: planes });
        m.side = THREE.DoubleSide;
        return m;
    }, [uniforms, planes]));
    const ref = useRef();
    useShown(ref, clip);
    return <mesh ref={ref} geometry={bones.trunk} material={material} receiveShadow raycast={still} />;
}
