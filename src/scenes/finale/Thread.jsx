import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SCENARIO_KINDS } from '../../data/scenarios';
import { linksOf } from '../../data/finalePlan';
import { arcsGeometry, threadGeometry } from '../../lib/finaleForms';
import { arcFragment, bezelVertex, discFragment, seedFragment, strandFragment, strandVertex } from '../../lib/shaders/finale';
import { ADD, off, pointScale, useGeometry, useShader } from '../cosmos/kit';

const REACH = 1.62;

/** Всё, что лежит в плоскости кольца: нить, дуги сюжетов и ядро. */
export function Thread({ rig, ring, found, low }) {
    const root = useRef(); const seed = useRef();
    const line = useGeometry(() => threadGeometry(ring, low), [ring, low]);
    const links = useMemo(() => linksOf(found), [found]);
    const arcs = useGeometry(() => arcsGeometry(links, ring, (kind) => SCENARIO_KINDS[kind].accent), [links, ring]);
    const shared = useMemo(() => ({ uPixel: { value: 0.001 }, uPulse: { value: -1 }, uGrown: { value: 0 }, uFlash: { value: -1 }, uShown: { value: 0 }, uPower: { value: 1 } }), []);
    const strand = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: strandVertex, fragmentShader: strandFragment, uniforms: { ...shared, uWide: { value: low ? 0.014 : 0.0095 } } }), [low]);
    const arc = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: strandVertex, fragmentShader: arcFragment, uniforms: { ...shared, uWide: { value: 0.012 } } }), []);
    const disc = useShader(() => ({ ...ADD, side: THREE.DoubleSide, vertexShader: bezelVertex, fragmentShader: discFragment, uniforms: { ...shared, uReach: { value: ring + 1 } } }), [ring]);
    const core = useShader(() => ({ ...ADD, vertexShader: bezelVertex, fragmentShader: seedFragment, uniforms: shared }), []);
    useFrame((state) => {
        const g = root.current; if (!g) return;
        g.position.copy(rig.center); g.scale.setScalar(rig.k); g.rotation.set(rig.lay.tilt, -rig.spin, 0);
        shared.uPixel.value = 1 / pointScale(state); shared.uPulse.value = rig.pulse; shared.uGrown.value = rig.grown; shared.uFlash.value = rig.flash; shared.uShown.value = rig.dawn; shared.uPower.value = 1 - 0.65 * rig.hush;
        const t = state.clock.elapsedTime; [strand, arc, disc, core].forEach((m) => { m.uniforms.uTime.value = t; });
        seed.current.lookAt(state.camera.position);
    });
    return (
        <group ref={root}>
            <mesh geometry={line} material={strand} raycast={off} frustumCulled={false} renderOrder={12} />
            {links.length > 0 && <mesh geometry={arcs} material={arc} raycast={off} frustumCulled={false} renderOrder={13} />}
            <mesh material={disc} rotation={[-Math.PI / 2, 0, 0]} raycast={off} renderOrder={10}><circleGeometry args={[ring + 1, 96]} /></mesh>
            <mesh ref={seed} material={core} scale={REACH} raycast={off} renderOrder={14}><planeGeometry args={[2, 2]} /></mesh>
        </group>
    );
}
