import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useBeasts } from '../../lib/beastAssets';
import { KINDS, createBeast } from '../../lib/shaders/beasts';
import { Waiting } from '../effects/Loading';
import { Flock, InstancedSet } from './kit';

/**
 * Звери джунглей. Тела вылеплены заранее (scripts/beasts.mjs), шкуру, перья и
 * движение даёт lib/shaders/beasts.js; здесь — кто где и на что смотрит.
 */

/** Материалы всех зверей модели; при уходе из джунглей видеопамять свободна. */
function useHerd(model, env) {
    const herd = useMemo(() => model && Object.fromEntries(Object.entries(model).map(([name, { geometry, bones, coat }]) => [name, { geometry, coat, ...createBeast(env, { rig: bones, coat, ...KINDS[name] }) }])), [model, env]);
    useEffect(() => () => { if (herd) Object.values(herd).forEach(({ material, shadow, coat }) => { material.dispose(); shadow.dispose(); coat?.texture.dispose(); }); }, [herd]);
    return herd;
}

const EYE = new THREE.Vector3();
const damp = THREE.MathUtils.damp;

/** Ягуар следит за зрителем: поворачивает голову за камерой, но и на реку поглядывает. */
function useWatch(beast, item) {
    const calm = useRef({ until: 6, watch: true });
    useFrame((state, delta) => {
        const gaze = beast?.uniforms.uGaze.value;
        if (!gaze) return;
        const t = state.clock.elapsedTime; const k = calm.current; const dt = Math.min(delta, 0.05);
        if (t > k.until) { k.watch = !k.watch; k.until = t + (k.watch ? 9 + Math.random() * 8 : 3 + Math.random() * 3); }
        EYE.set(state.camera.position.x - item.p[0], state.camera.position.y - item.p[1] - 0.7, state.camera.position.z - item.p[2]);
        const c = Math.cos(item.r); const s = Math.sin(item.r);
        const [ahead, right] = [EYE.x * c - EYE.z * s, EYE.x * s + EYE.z * c];
        const yaw = THREE.MathUtils.clamp(Math.atan2(right, ahead), -0.5, 1.32); const pitch = THREE.MathUtils.clamp(Math.atan2(EYE.y, Math.hypot(ahead, right)), -0.1, 0.4);
        gaze.x = damp(gaze.x, k.watch ? yaw : 0.25, 2.2, dt); gaze.y = damp(gaze.y, k.watch ? pitch * 0.8 : 0.02, 2.2, dt);
    });
}

/** Розовый речной дельфин: раз в полминуты показывает спину. */
function Boto({ gone, beast, env }) {
    const ref = useRef();
    useFrame((state) => {
        const mesh = ref.current; const t = (state.clock.elapsedTime * 0.36 + 2) % 13; const u = t / 3;
        mesh.visible = !gone && u < 1;
        if (!mesh.visible) return;
        mesh.position.set(9.5 - t * 0.75, env.uSea.value - 0.62 + Math.sin(Math.PI * u) * 0.62, 8 + t * 0.35);
        mesh.rotation.set(0, Math.PI + 0.43, Math.cos(Math.PI * u) * 0.55, 'YXZ');
    });
    return <mesh ref={ref} geometry={beast.geometry} material={beast.material} customDepthMaterial={beast.shadow} scale={0.95} visible={false} castShadow raycast={() => null} />;
}

/** Плывут едва заметно и поднимаются с рекой. way — сдвиг, чтобы не строем. */
function Adrift({ env, way, children }) {
    const ref = useRef();
    useFrame((state) => { const t = state.clock.elapsedTime * 0.05 + way; ref.current.position.set(Math.sin(t) * 1.1, env.uSea.value + Math.sin(t * 14) * 0.012, Math.sin(t * 0.74 + 1) * 0.5); });
    return <group ref={ref}>{children}</group>;
}

export function Beasts({ env, low, places, extinct, logged, drought }) {
    const model = useBeasts(low ? 'lo' : 'full');
    const herd = useHerd(model, env);
    useWatch(herd?.jaguar, places.jaguar[0]);
    if (!herd) return <Waiting />;
    const set = (name, items, hidden, extra) => <InstancedSet key={name} geometry={herd[name].geometry} material={herd[name].material} depthMaterial={herd[name].shadow} items={items} hidden={hidden} {...extra} />;
    return (
        <>
            {set('jaguar', places.jaguar, extinct || logged)}
            {set('capybara', places.capybara, extinct || logged)}
            {set('resting', places.resting, extinct || logged)}
            {set('macaw', places.macaw, extinct)}
            {set('ararauna', places.ararauna, extinct)}
            <Adrift env={env} way={0}>{set('caiman', places.caiman, extinct, { castShadow: false })}</Adrift>
            <Adrift env={env} way={2.6}>{set('capybara', places.swimmers, extinct || logged, { castShadow: false })}</Adrift>
            <Boto gone={extinct || drought} beast={herd.boto} env={env} />
            <Flock bird={herd.flying} count={6} formation="swarm" center={[4, 11.5, -4]} radius={[15, 8]} size={1.15} gone={extinct} seed={3} speed={0.3} />
            <Flock bird={herd.flyingBlue} count={5} formation="swarm" center={[10, 13, -18]} radius={[17, 10]} size={1.15} gone={extinct} seed={8} speed={-0.27} />
            <Flock bird={herd.morpho} count={6} formation="swarm" center={[-2.5, 2.6, 26]} radius={[3.6, 2.4]} size={0.085} gone={extinct} seed={6} speed={0.22} flutter={0.45} />
        </>
    );
}
