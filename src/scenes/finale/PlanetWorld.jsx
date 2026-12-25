import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { earthOf } from '../../lib/earthState';
import { moonFragment, moonVertex } from '../../lib/shaders/planets';
import { useSkyTextures } from '../../lib/skyAssets';
import { glide, off, useShader } from '../cosmos/kit';
import EarthGlobe from '../earth/EarthGlobe';
import { useClose } from './useClose';

const RADIUS = 0.72;
const SUN = new THREE.Vector3(-0.72, 0.42, 0.62).normalize();

function Moon({ dark, rig, index, calm }) {
    const { moon } = useSkyTextures(); const at = useRef();
    const far = useMemo(() => ({ value: new THREE.Vector3() }), []);
    const material = useShader(() => ({ vertexShader: moonVertex, fragmentShader: moonFragment, uniforms: { uMap: { value: moon }, uPlanetAt: { value: new THREE.Vector3() }, uSunAt: far } }), [moon]);
    useFrame(({ clock }, delta) => {
        const a = calm ? 0.7 : clock.elapsedTime * 0.09 + 0.7;
        at.current.position.set(Math.cos(a) * 0.89, Math.sin(a) * 0.12, Math.sin(a) * 0.89); at.current.rotation.y = -a + Math.PI;
        far.value.copy(rig.at[index]).addScaledVector(SUN, 500); material.uniforms.uPlanetAt.value.copy(rig.at[index]);
        glide(material.uniforms.uFlip, dark ? 1 : 0, delta);
    });
    return <mesh ref={at} material={material} scale={0.062} raycast={off}><sphereGeometry args={[1, 24, 16]} /></mesh>;
}

/** Планета под стеклом: та же живая Земля, со всеми переменами слоя. */
export default function PlanetWorld({ rev, rig, index, low, calm }) {
    const close = useClose(rig, index); const spin = useRef(); const sun = useRef(SUN);
    const state = useMemo(() => earthOf(rev, { smoke: true }), [rev]);
    useFrame((_, delta) => { if (!calm) spin.current.rotation.y += Math.min(delta, 0.1) * 0.07; });
    return (
        <>
            <group rotation={[0.18, 0, -0.3]}><group ref={spin} rotation={[0, 3.9, 0]}><EarthGlobe radius={RADIUS} segments={(low ? 48 : 64) * (close ? 2 : 1)} sunDir={sun} cloudDrift={0.0012} state={state} /></group></group>
            <Moon dark={!!rev.moonPhase} rig={rig} index={index} calm={calm} />
        </>
    );
}
