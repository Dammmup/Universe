import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { frame } from '../../lib/frame';
import { toHud } from '../../lib/optics';
import { Waiting } from '../effects/Loading';
import { TICKS, ballVertex, bezelFragment, bezelVertex, glassFragment, wallFragment } from '../../lib/shaders/finale';
import { ADD, off, useGeometry, useShader } from '../cosmos/kit';
import { useClose } from './useClose';

/** Воздух внутри шара: верх, низ, дымка у горизонта, звёзды. */
const AIR = {
    cosmos: ['#05070f', '#010206', '#0a1024', 1],
    planet: ['#040814', '#010207', '#04102a', 0.8],
    nature: ['#2b66a8', '#0c2036', '#54707f', 0],
    society: ['#141a3c', '#070810', '#5a3550', 0.35],
    human: ['#4a5160', '#14161c', '#565b66', 0],
    mind: ['#0c0a22', '#04030c', '#1a1240', 0],
    cell: ['#0c2a3e', '#061019', '#123c4c', 0],
};
/** Клик, а не конец облёта: палец почти не сдвинулся. */
const tapped = (e) => e.delta < 8;

/**
 * Мир под стеклом: стенка, содержимое, стекло, насечки факторов и имя.
 * Где шар стоит и какого он размера, решает Conductor — общий для кадра.
 */
export function Globe({ index, world, on, rig, low, onPick, children }) {
    const root = useRef(); const inner = useRef(); const bezel = useRef(); const label = useRef(); const count = useRef(0);
    // Миры собираются по одному: иначе вход в «Итог» замирал бы на лепке всех сразу.
    // Вуаль ждёт последнего (frame.waiting) — под ней они встают чаще
    const [here, arrive] = useState(false); const wait = useRef(0.15 + index * 0.34); const hud = useRef();
    useEffect(() => { if (here) return undefined; frame.waiting += 1; return () => { frame.waiting -= 1; }; }, [here]);
    const tone = useMemo(() => new THREE.Color(world.tone), [world]);
    const [high, deep, mist, stars] = AIR[world.id];
    const balls = useGeometry(() => [[40, 26], low ? [64, 42] : [96, 64]].map(([w, h]) => new THREE.SphereGeometry(1, w, h)), [low]);
    const ball = balls[useClose(rig, index) ? 1 : 0];
    const rim = useGeometry(() => new THREE.RingGeometry(1.03, 1.26, 128, 1), []);
    const beat = useMemo(() => ({ uTone: { value: tone }, uHit: { value: 0 }, uShown: { value: 0 }, uHeld: { value: 0 } }), [tone]);
    const wall = useShader(() => ({ side: THREE.BackSide, vertexShader: ballVertex, fragmentShader: wallFragment, uniforms: { ...beat, uHigh: { value: new THREE.Color(high) }, uLow: { value: new THREE.Color(deep) }, uMist: { value: new THREE.Color(mist) }, uStars: { value: stars } } }), [beat]);
    const glass = useShader(() => ({
        transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: ballVertex, fragmentShader: glassFragment, uniforms: { ...beat, uCoreWay: { value: new THREE.Vector3(0, 0, 1) }, uCore: { value: 1 } },
    }), [beat]);
    const ticks = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: bezelVertex, fragmentShader: bezelFragment, uniforms: { ...beat, uOn: { value: new Float32Array(TICKS) }, uCount: { value: world.factors.length } } }), [beat, world]);
    useLayoutEffect(() => { toHud(hud.current); });

    useFrame(({ camera }, delta) => {
        const g = root.current; const dt = Math.min(delta, 0.1); if (!g) return;
        if (!here) { wait.current -= frame.gate ? 0.2 : delta; if (wait.current < 0) arrive(true); }
        const size = rig.size[index]; g.visible = size > 0.004; g.position.copy(rig.at[index]); g.scale.setScalar(Math.max(size, 1e-4));
        const pull = rig.pull[index];
        beat.uHit.value = rig.hit[index]; beat.uShown.value = Math.min(1, rig.born[index] * 1.6); beat.uHeld.value = pull;
        glass.uniforms.uCoreWay.value.copy(rig.at[index]).negate().normalize(); glass.uniforms.uCore.value = (0.5 + rig.blaze) * (1 - pull);
        // Насечки загораются по одной
        const list = ticks.uniforms.uOn.value; world.factors.forEach((id, i) => { list[i] += ((on[id] ? 1 : 0) - list[i]) * (1 - Math.exp(-dt * 3)); });
        bezel.current.lookAt(camera.position);
        // Имя стоит снаружи кольца: у дальних миров сверху, у ближних снизу
        const t = label.current; const side = THREE.MathUtils.lerp(rig.near[index], 1, pull); const lay = rig.lay;
        const away = THREE.MathUtils.smoothstep(Math.abs(side), 0.02, 0.16) * beat.uShown.value * (pull > 0.5 ? 0 : 1 - rig.hush);
        t.visible = away > 0.02; if (!t.visible) return;
        t.quaternion.copy(camera.quaternion); t.position.set(0, 0, 0);
        const font = THREE.MathUtils.clamp(lay.unit * 0.17, 10.5, 17) / lay.unit; t.scale.setScalar(font);
        t.position.set(0, (side > 0 ? -1.19 : 1.17 + font * (count.current ? 2.15 : 1.15)), 0).applyQuaternion(camera.quaternion);
        t.children.forEach((c) => { c.fillOpacity = away; c.outlineOpacity = away * 0.9; });
    });
    const changed = world.factors.filter((id) => on[id]).length;
    useLayoutEffect(() => { count.current = changed; });

    return (
        <group ref={root}>
            <mesh geometry={ball} material={wall} raycast={off} />
            <group ref={inner}><Suspense fallback={<Waiting />}>{here && children}</Suspense></group>
            <mesh
                geometry={ball}
                material={glass}
                renderOrder={30}
                onClick={(e) => { if (!tapped(e)) return; e.stopPropagation(); onPick(world.id); }}
                onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { document.body.style.cursor = 'auto'; }}
            />
            <mesh ref={bezel} geometry={rim} material={ticks} raycast={off} renderOrder={31} />
            <group ref={hud}>
                <group ref={label}>
                    <Suspense fallback={null}>
                        <Text renderOrder={40} material-depthTest={false} font="/Roboto-Regular.ttf" fontSize={1} letterSpacing={0.14} color="#f2f5fb" anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={0.09}>{world.title.toUpperCase()}</Text>
                        <Text renderOrder={40} material-depthTest={false} font="/Roboto-Regular.ttf" position={[0, -1.25, 0]} fontSize={0.82} letterSpacing={0.03} color={world.tone} anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={0.08}>{changed ? `изменено ${changed} из ${world.factors.length}` : ' '}</Text>
                    </Suspense>
                </group>
            </group>
        </group>
    );
}
