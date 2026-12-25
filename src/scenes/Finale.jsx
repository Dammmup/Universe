import React, { Suspense, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store';
import { withEchoes } from '../data/consequences';
import { SCENARIOS } from '../data/scenarios';
import { WORLDS, layoutFor } from '../data/finalePlan';
import { useSkyTextures } from '../lib/skyAssets';
import { buildStudio } from '../lib/studio';
import { Heavens } from './cosmos/DeepSky';
import { Conductor } from './finale/Conductor';
import { Globe } from './finale/Globe';
import { Thread } from './finale/Thread';
import { makeRig } from './finale/rig';
import { MINIATURES } from './finale/worlds';

const LEAN = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 2.3, 0.62));

function Sky({ scattered, low }) {
    const maps = useSkyTextures();
    return <Heavens map={maps.galaxy} turn={LEAN} scattered={scattered} low={low} />;
}

/** Свет стола: те же софтбоксы, что отражаются в стекле. */
function Lamps() {
    const gl = useThree((s) => s.gl); const scene = useThree((s) => s.scene);
    useEffect(() => {
        const target = buildStudio(gl); const was = { map: scene.environment, k: scene.environmentIntensity };
        scene.environment = target.texture; scene.environmentIntensity = 0.42;
        return () => { if (scene.environment === target.texture) { scene.environment = was.map; scene.environmentIntensity = was.k; } target.dispose(); };
    }, [gl, scene]);
    return (
        <>
            <hemisphereLight args={['#dfe8ff', '#3a2a30', 0.28]} />
            <directionalLight position={[-6, 7.5, 7]} intensity={2.3} color="#fff2e4" />
            <directionalLight position={[8, 3, -7]} intensity={2.4} color="#9cc4ff" />
        </>
    );
}

/**
 * Итог пути: все масштабы на одном столе. Семь миров под стеклом стоят
 * кольцом вокруг сингулярности, из которой вышли; от самого малого нить
 * возвращается в неё. В каждом шаре — тот мир, который собрал зритель.
 */
export default function Finale() {
    const raw = useStore((s) => s.reversedFactors);
    const rev = useMemo(() => withEchoes(raw), [raw]);
    const discovered = useStore((s) => s.discoveredScenarios);
    const focus = useStore((s) => s.finaleFocus);
    const setFocus = useStore((s) => s.setFinaleFocus);
    const calm = useStore((s) => s.calm);
    const low = useStore((s) => s.quality) === 'low';
    const size = useThree((s) => s.size);
    const found = useMemo(() => SCENARIOS.filter((s) => discovered[s.id]), [discovered]);
    const rig = useMemo(() => makeRig(layoutFor(size.width, size.height)), []); // eslint-disable-line react-hooks/exhaustive-deps -- раскладку дальше ведёт Conductor
    const ring = layoutFor(size.width, size.height).ring;

    return (
        <group>
            <Conductor rig={rig} focus={focus} calm={calm} />
            <Lamps />
            <Suspense fallback={null}><Sky scattered={!!rev.galaxy} low={low} /></Suspense>
            <Thread rig={rig} ring={ring} found={found} low={low} />
            {WORLDS.map((world, i) => {
                const Mini = MINIATURES[world.id];
                return <Globe key={world.id} index={i} world={world} on={raw} rig={rig} low={low} onPick={setFocus}><Mini rev={rev} rig={rig} index={i} low={low} calm={calm} /></Globe>;
            })}
        </group>
    );
}
