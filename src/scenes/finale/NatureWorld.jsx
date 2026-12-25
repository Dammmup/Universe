import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GROUND, OASIS, VOLCANO, buildIsland, islandGeometry, plantIsland } from '../../lib/dioramaForms';
import { FATES, bowlFragment, bowlVertex, landFragment, landVertex, plantFragment, plantVertex, seaFragment, seaVertex } from '../../lib/shaders/diorama';
import { glide, off, useGeometry, useShader } from '../cosmos/kit';
import { Puff } from './Puff';
import { lean } from './lean';
import { isClose } from './useClose';

const FORM = ['spruce', 'crown', 'palm', 'berg', 'bush'];
const num = (v) => v.toFixed(4);
const PLACES = { VOLCANO_X: num(VOLCANO.at[0]), VOLCANO_Z: num(VOLCANO.at[1]), VOLCANO_R: num(VOLCANO.r), OASIS_X: num(OASIS.at[0]), OASIS_Z: num(OASIS.at[1]) };
/** Облака: угол, радиус, высота над землёй, ширина, жребий. */
const CLOUDS = [[4.5, 0.46, 0.30, 0.24, 0.1], [5.3, 0.62, 0.24, 0.19, 0.4], [3.9, 0.66, 0.22, 0.16, 0.7], [0.9, 0.58, 0.27, 0.20, 0.25], [1.9, 0.30, 0.47, 0.20, 0.85], [6.0, 0.40, 0.33, 0.17, 0.55]];

/** Чем отзывается природа на перевёрнутые факторы. */
const fatesOf = (r) => ({
    uMelt: r.glaciers || r.permafrost, uWinter: r.seasons, uBurn: r.fireCycle, uBare: r.snowcap, uLava: r.volcano, uWither: r.photosynthesis || r.tropicalRain, uCut: r.canopy,
    uStorm: r.sandstorm, uBloom: r.desertBloom, uDry: r.ocean || r.waterCycle || r.oasis ? 1 : 0, uBleach: r.coral || r.plankton,
});

function Grove({ bed, fates, close }) {
    const ref = useRef();
    const material = useShader(() => ({ side: bed.form === 'palm' ? THREE.DoubleSide : THREE.FrontSide, defines: { FORM: FORM.indexOf(bed.form) }, vertexShader: plantVertex, fragmentShader: plantFragment, uniforms: fates }), [bed, fates]);
    useLayoutEffect(() => { ref.current.instanceMatrix.array.set(bed.matrices); ref.current.instanceMatrix.needsUpdate = true; }, [bed]);
    useFrame(({ clock }) => { material.uniforms.uTime.value = clock.elapsedTime; ref.current.geometry = close.current ? bed.geometry : bed.far; });
    return <instancedMesh ref={ref} args={[bed.geometry, material, bed.count]} raycast={off} frustumCulled={false} />;
}

/** Природа под стеклом: шесть краёв Земли на одном круге. */
export default function NatureWorld({ rev, rig, index, low, calm }) {
    const stand = useRef(); const root = useRef();
    const island = useMemo(() => buildIsland(low ? 120 : 176), [low]);
    const crust = useGeometry(() => [...islandGeometry(island, low), ...(low ? [] : islandGeometry(island, true))], [island, low]);
    const close = useRef(false); const parts = useRef([]);
    const beds = useMemo(() => plantIsland(island, low), [island, low]);
    useGeometry(() => beds.flatMap((b) => [b.geometry, b.far]), [beds]);
    const fates = useMemo(() => ({ ...Object.fromEntries(FATES.map((k) => [k, { value: 0 }])), uSpin: { value: new THREE.Matrix3() } }), []);
    const ground = useShader(() => ({ vertexShader: landVertex, fragmentShader: landFragment, defines: PLACES, uniforms: fates }), [fates]);
    const water = useShader(() => ({ transparent: true, depthWrite: false, vertexShader: seaVertex, fragmentShader: seaFragment, uniforms: fates }), [fates]);
    const strata = useShader(() => ({ side: THREE.DoubleSide, vertexShader: bowlVertex, fragmentShader: bowlFragment, defines: PLACES, uniforms: fates }), [fates]);
    useFrame(({ clock, camera }, delta) => {
        const t = clock.elapsedTime; close.current = isClose(rig, index); parts.current.forEach((m, i) => { m.geometry = crust[close.current || low ? i : i + 3]; });
        Object.entries(fatesOf(rev)).forEach(([k, v]) => glide(fates[k], v ? 1 : 0, delta, 0.9));
        [ground, water, strata].forEach((m) => { m.uniforms.uTime.value = t; });
        if (!calm) root.current.rotation.y -= Math.min(delta, 0.1) * 0.055;
        lean(stand.current, camera, 0.22); root.current.updateWorldMatrix(true, false); fates.uSpin.value.setFromMatrix4(root.current.matrixWorld).multiplyScalar(1 / Math.max(1e-5, root.current.matrixWorld.getMaxScaleOnAxis()));
    });
    const spout = Math.atan2(VOLCANO.at[1], VOLCANO.at[0]); const waste = Math.atan2(OASIS.at[1], OASIS.at[0]);
    return (
        <group ref={stand}>
            <group ref={root} position={[0, GROUND, 0]} rotation={[0, 2.5, 0]}>
                <mesh ref={(m) => { if (m) parts.current[0] = m; }} geometry={crust[0]} material={ground} raycast={off} />
                <mesh ref={(m) => { if (m) parts.current[2] = m; }} geometry={crust[2]} material={strata} raycast={off} />
                <mesh ref={(m) => { if (m) parts.current[1] = m; }} geometry={crust[1]} material={water} raycast={off} renderOrder={4} />
                {beds.map((bed) => <Grove key={bed.form} bed={bed} fates={fates} close={close} />)}
                {CLOUDS.slice(0, low ? 3 : 6).map(([a, r, y, w, seed]) => <Puff key={seed} kind={0} at={[a, r, y]} size={[w, w * 0.5, 1]} seed={seed} drift={calm ? 0 : 0.012} />)}
                <Puff kind={1} at={[spout, Math.hypot(...VOLCANO.at), VOLCANO.h + 0.13]} size={[0.24, 0.26, 1]} seed={0.3} power={fates.uLava} upright />
                <Puff kind={2} at={[waste - 0.25, 0.66, 0.10]} size={[0.34, 0.15, 1]} seed={0.6} power={fates.uStorm} upright />
                <Puff kind={2} at={[waste + 0.3, 0.52, 0.13]} size={[0.30, 0.17, 1]} seed={0.9} power={fates.uStorm} upright />
            </group>
        </group>
    );
}
