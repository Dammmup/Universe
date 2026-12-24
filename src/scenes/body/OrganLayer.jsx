import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { PARTS } from '../../data/tissues';
import { toHud } from '../../lib/optics';
import { createOrganMaterial, createThreadMaterial, makeOrganUniforms, makeThreadUniforms } from '../../lib/shaders/anatomy';
import { damp, dampAll, tick, useOwned, useShown } from './peel';

const still = () => null;

/** Сжатие сердца за удар: резкий толчок и более долгое расслабление, 0…1. */
const squeeze = (f) => (f < 0.16 ? Math.sin((f / 0.16) * Math.PI * 0.5) : (f < 0.5 ? Math.cos(((f - 0.16) / 0.34) * Math.PI * 0.5) ** 1.5 : 0));

/**
 * Подписи органов. На общем плане молчат: там кадр принадлежит меткам
 * факторов. Когда камера подходит ближе — проявляются, всегда поверх сцены
 * и одного размера на экране.
 */
const LABELS = [
    ['ГОЛОВНОЙ МОЗГ', [0, 3.6, 0.32], [0.62, 3.72, 0.3]], ['ЩИТОВИДНАЯ ЖЕЛЕЗА', [0.06, 2.72, 0.2], [0.72, 2.84, 0.3]], ['ТРАХЕЯ', [0, 2.55, 0.17], [-0.5, 2.72, 0.3]],
    ['ЛЁГКИЕ', [-0.36, 2.0, 0.28], [-0.92, 2.2, 0.4]], ['СЕРДЦЕ', [0.18, 1.82, 0.28], [0.86, 1.98, 0.4]], ['ПЕЧЕНЬ', [-0.32, 1.45, 0.3], [-0.9, 1.56, 0.4]],
    ['ЖЕЛУДОК', [0.26, 1.42, 0.26], [0.86, 1.52, 0.4]], ['СЕЛЕЗЁНКА', [0.45, 1.4, -0.06], [0.92, 1.26, 0.1]], ['ПОЧКИ', [-0.32, 1.04, -0.1], [-0.88, 1.12, 0.1]],
    ['ТОЛСТАЯ КИШКА', [0.44, 0.85, 0.1], [0.98, 0.9, 0.3]], ['ТОНКАЯ КИШКА', [-0.2, 0.68, 0.28], [-0.9, 0.6, 0.4]], ['МОЧЕВОЙ ПУЗЫРЬ', [0, 0.32, 0.2], [0.68, 0.18, 0.4]],
];
function OrganLabels({ present, flip }) {
    const ref = useRef();
    const level = useRef(0);
    // Органы отразились — подписи переходят на другую сторону вместе с ними
    const labels = useMemo(() => LABELS.map(([name, ...ends]) => [name, ...ends.map(([x, y, z]) => [flip ? -x : x, y, z])]), [flip]);
    const lines = useMemo(() => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(labels.flatMap(([, a, b]) => [...a, ...b]), 3));
        return g;
    }, [labels]);
    useLayoutEffect(() => { toHud(ref.current); return () => lines.dispose(); }, [lines]);
    useFrame(({ camera }, delta) => {
        const g = ref.current;
        if (!g) return;
        const far = camera.position.distanceTo(g.position.set(0, 1.6, 0));
        g.position.set(0, 0, 0);
        level.current = damp(level.current, present && far < 9.5 ? 1 : 0, 5, tick(delta));
        g.visible = level.current > 0.02;
        if (!g.visible) return;
        const size = THREE.MathUtils.clamp(far * 0.135, 0.3, 1);
        g.children.forEach((c) => {
            if (c.isLineSegments) { c.material.opacity = level.current * 0.5; return; }
            c.scale.setScalar(size);
            const text = c.children[0];
            text.fillOpacity = level.current; text.outlineOpacity = level.current * 0.9;
        });
    });
    return (
        <group ref={ref} visible={false}>
            <lineSegments geometry={lines} raycast={still} renderOrder={18}>
                <lineBasicMaterial color="#243043" transparent opacity={0} depthTest={false} depthWrite={false} />
            </lineSegments>
            {labels.map(([name, , at]) => (
                <Billboard key={name} position={at}>
                    <Text material-depthTest={false} font="/Roboto-Regular.ttf" fontSize={0.1} letterSpacing={0.08} color="#1c2738" anchorX={at[0] > 0 ? 'left' : 'right'} anchorY="middle" outlineColor="#ffffff" outlineWidth={0.012} renderOrder={19}>
                        {at[0] > 0 ? ` ${name}` : `${name} `}
                    </Text>
                </Billboard>
            ))}
        </group>
    );
}

/** Органы, большие сосуды и сосудистые деревья рук, ног и головы. */
export function OrganLayer({ deep, rev, clip, cover, present }) {
    const uniforms = useMemo(() => makeOrganUniforms(), []);
    const flow = useMemo(() => makeThreadUniforms(), []);
    const planes = useMemo(() => [clip.plane], [clip.plane]);
    const organ = useOwned(useMemo(() => createOrganMaterial(uniforms, { clippingPlanes: planes }), [uniforms, planes]));
    const artery = useOwned(useMemo(() => createThreadMaterial('artery', flow, { clippingPlanes: planes }), [flow, planes]));
    const vein = useOwned(useMemo(() => createThreadMaterial('vein', flow, { clippingPlanes: planes }), [flow, planes]));
    const ref = useRef();
    const mirror = useRef();
    const pulse = useRef({ beat: 0, rate: 1.1, count: 0, breath: 0 });
    useShown(ref, clip, cover);

    useFrame((state, delta) => {
        const dt = tick(delta);
        const t = state.clock.elapsedTime;
        const p = pulse.current;
        uniforms.uTime.value = t; flow.uTime.value = t;

        // Пульс. При аритмии каждый удар длится по-своему и некоторые пропадают
        p.beat += dt * p.rate;
        if (Math.floor(p.beat) !== p.count) {
            p.count = Math.floor(p.beat);
            p.rate = rev.heartRhythm ? [2.4, 0.75, 1.9, 0.6, 2.8][Math.floor(Math.random() * 5)] : (rev.bloodPressure ? 1.45 : 1.1);
        }
        const strength = (rev.circulation ? 0.35 : 1) * (rev.heartRhythm && p.count % 4 === 3 ? 0.25 : 1);
        uniforms.uBeat.value = squeeze(p.beat % 1) * strength;
        flow.uBeatTime.value = p.beat;
        // Дыхание: при гипоксии частое и мелкое
        p.breath += dt * (rev.breathing ? 2.7 : 1.25);
        const depth = rev.breathing ? 0.3 : 1;
        uniforms.uBreath.value = damp(uniforms.uBreath.value, (0.5 - 0.5 * Math.cos(p.breath)) * depth, 12, dt);

        const sick = uniforms.uSick.value;
        const ill = { heart: rev.circulation ? 1 : 0, lungs: rev.breathing ? 1 : 0, gut: rev.digestion ? 1 : 0, kidneys: rev.filtration ? 1 : 0, glands: rev.hormones ? 1 : 0, vessels: rev.circulation ? 1 : 0, brain: 0 };
        PARTS.forEach((name, i) => { sick[i] = damp(sick[i], ill[name], 1.2, dt); });
        dampAll(uniforms, { uChurn: rev.digestion ? 0.25 : 1, uPressure: rev.bloodPressure ? 1 : 0, uGoiter: rev.hormones ? 1 : 0, uInflame: rev.immunity ? 1 : 0, uFlutter: rev.heartRhythm ? 1 : 0 }, 1.2, dt);
        dampAll(flow, { uPale: rev.circulation ? 1 : 0, uPressure: rev.bloodPressure ? 1 : 0 }, 1.2, dt);

        // Зеркальные органы: карта тела переворачивается по X, как в situs
        // inversus. Масштаб проходит через ноль — органы будто поворачиваются
        if (mirror.current) {
            const x = damp(mirror.current.scale.x, rev.situs ? -1 : 1, 1.6, dt);
            mirror.current.scale.x = Math.abs(x) < 0.02 ? 0.02 * Math.sign(x || 1) : x;
        }
    });

    return (
        <group ref={ref}>
            <group ref={mirror}>
                <mesh geometry={deep.organs} material={organ} castShadow receiveShadow raycast={still} />
            </group>
            <mesh geometry={deep.arteries} material={artery} castShadow raycast={still} />
            <mesh geometry={deep.veins} material={vein} raycast={still} />
            <OrganLabels present={present} flip={!!rev.situs} />
        </group>
    );
}

/**
 * Мозг — дверь в «Разум»: под курсором светится, клик ведёт внутрь. Есть и у
 * органов, и у нервов: там он вершина нервного дерева.
 */
export function BrainPortal({ geometry, clip, cover, active, onEnter }) {
    const uniforms = useMemo(() => makeOrganUniforms(), []);
    const material = useOwned(useMemo(() => createOrganMaterial(uniforms, { clippingPlanes: [clip.plane] }), [uniforms, clip.plane]));
    const [hover, setHover] = useState(false);
    const ref = useRef();
    const title = useRef();
    useShown(ref, clip, cover);
    useLayoutEffect(() => { if (title.current) toHud(title.current); }, [hover]);
    useFrame((state, delta) => {
        const breathe = 0.16 + 0.1 * Math.sin(state.clock.elapsedTime * 1.4);
        dampAll(uniforms, { uGlow: hover ? 1.6 : breathe }, 5, tick(delta));
    });
    const over = (e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; };
    const out = () => { setHover(false); document.body.style.cursor = 'auto'; };
    return (
        <group ref={ref}>
            <mesh geometry={geometry} material={material} castShadow receiveShadow raycast={still} />
            {active && (
                <mesh position={[0, 3.48, 0.03]} onPointerOver={over} onPointerOut={out} onClick={(e) => { e.stopPropagation(); out(); onEnter(); }}>
                    <sphereGeometry args={[0.33, 16, 12]} />
                    <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                </mesh>
            )}
            {active && hover && (
                <Billboard ref={title} position={[0, 4.02, 0.3]}>
                    <Text font="/Roboto-Regular.ttf" fontSize={0.15} letterSpacing={0.14} color="#243043" outlineColor="#ffffff" outlineWidth={0.014} anchorX="center">
                        ВОЙТИ В РАЗУМ
                    </Text>
                </Billboard>
            )}
        </group>
    );
}
