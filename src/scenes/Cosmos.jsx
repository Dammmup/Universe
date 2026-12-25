import React, { useCallback, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { BODIES } from '../data/skyPlan';
import { SHOTS, earthWorld } from '../lib/journey';
import { STAGE } from '../lib/stages';
import { createOrrery } from '../lib/orrery';
import { CORE, farPlaces, galaxyTurn, skyward, useSkyTextures } from '../lib/skyAssets';
import { DeepField, Binary, Globule, Heavens } from './cosmos/DeepSky';
import { EarthSystem, Shield } from './cosmos/EarthSystem';
import { Labels } from './cosmos/Labels';
import { Pilot } from './cosmos/Pilot';
import { Jupiter, Mars, Mercury, Neptune, Orbit, Saturn, Uranus, Venus } from './cosmos/Planets';
import { Belt, Comet } from './cosmos/Small';
import { SolarWind, Sun } from './cosmos/Sun';
import { SHARED } from './cosmos/kit';

/** Цвет света: живое Солнце и угасающее. */
const LIT = [1.0, 0.97, 0.92];
const DIM = [0.34, 0.12, 0.05];
const TRACE = { mercury: '#9a948c', venus: '#d9b777', earth: '#5a9cff', mars: '#d9694a', jupiter: '#c9a274', saturn: '#d8c48e', uranus: '#7fc4cc', neptune: '#5c86e0' };

/** Часы идут первыми в кадре: остальные читают уже новые места тел. */
function Clock({ sky, reversed, active, held }) {
    const mark = useRef();
    useFrame((_, delta) => {
        // На слабой машине слой сменился, а сцена ещё не снята: камера уже чужая
        const now = useStore.getState();
        if (mark.current?.parent) mark.current.parent.visible = now.stage === STAGE.COSMOS || now.approachingEarth;
        // Открыт фактор — время почти стоит: планету разглядывают, а не догоняют
        sky.step(delta, { pace: active ? 0.1 : 1, cometPace: reversed.acceleration ? 0.22 : 1, loose: !!reversed.gravity, held });
        earthWorld.copy(sky.pos.earth);
        const to = reversed.sun ? DIM : LIT; const k = 1 - Math.exp(-Math.min(delta, 0.1) * 0.9); const c = SHARED.uLight.value;
        c.setRGB(c.r + (to[0] - c.r) * k, c.g + (to[1] - c.g) * k, c.b + (to[2] - c.b) * k);
    });
    return <group ref={mark} />;
}

/**
 * Космос: Солнечная система на фоне Млечного Пути.
 *
 * Каждый фактор — свойство настоящего небесного тела: пятно Юпитера, кольца
 * Сатурна, приливный горб Земли. Открыл фактор — камера летит к нему.
 */
export default function Cosmos() {
    const reversed = useStore((s) => s.reversedFactors);
    const active = useStore((s) => s.activeFactorId);
    const setActiveFactor = useStore((s) => s.setActiveFactor);
    const held = useStore((s) => s.approachingEarth);
    const calm = useStore((s) => s.calm);
    const low = useStore((s) => s.quality === 'low');
    const size = useThree((s) => s.size);
    const maps = useSkyTextures();
    const sky = useMemo(() => createOrrery(), []);

    const aspect = size.width / size.height; const tall = aspect < 0.8;
    const place = useMemo(() => {
        const shot = tall ? SHOTS.cosmosTall : SHOTS.cosmos; const turn = galaxyTurn(shot, aspect, tall);
        return { turn, far: farPlaces(shot, aspect, tall), core: skyward(shot, aspect, tall ? CORE.tall : CORE.wide), lane: skyward(shot, aspect, tall ? [0.35, 0.40] : [-0.12, 0.52]) };
    }, [tall, aspect]);

    const select = useCallback((id) => setActiveFactor(id), [setActiveFactor]);
    const body = (id) => ({ sky, flipped: !!reversed[id], active, low, onSelect: select });

    return (
        <group>
            <Clock sky={sky} reversed={reversed} active={active} held={held} />
            <Heavens map={maps.galaxy} turn={place.turn} scattered={!!reversed.galaxy} low={low} />
            <Globule at={place.far.void} {...body('void')} />
            <DeepField at={place.far.infinity} {...body('infinity')} />
            <Binary at={place.far.symbiosis} {...body('symbiosis')} />

            <Sun map={maps.sun} dimmed={!!reversed.sun} low={low} onSelect={select} />
            <SolarWind shielded={!!reversed.radiation} strong={active === 'radiation'} faint={!!active} low={low} onSelect={select} />

            {BODIES.map((b) => <Orbit key={b.id} body={b} sky={sky} color={TRACE[b.id]} power={active && active !== 'gravity' && active !== 'radiation' ? 0.45 : 1} />)}
            <Mercury map={maps.mercury} {...body('heating')} />
            <Venus map={maps.venus} ground={maps.venusGround} {...body('venusHeat')} />
            <EarthSystem sky={sky} moonMap={maps.moon} reversed={reversed} active={active} held={held} dimmed={!!reversed.sun} low={low} onSelect={select} />
            <Mars map={maps.mars} {...body('freezing')} />
            <Belt sky={sky} low={low} />
            <Jupiter map={maps.jupiter} {...body('jupiterStorm')} />
            <Saturn map={maps.saturn} ring={maps.ring} {...body('saturnRings')} />
            <Uranus sky={sky} />
            <Neptune sky={sky} map={maps.neptune} />
            <Comet sky={sky} slowed={!!reversed.acceleration} onSelect={select} />
            {[['earth', 2.6], ['jupiter', 6.6], ['saturn', 7.6]].map(([id, s]) => <Shield key={id} id={id} sky={sky} size={s} on={!!reversed.radiation} />)}

            <Pilot sky={sky} far={place.far} core={place.core} active={active} held={held} calm={calm} />
            <Labels sky={sky} far={place.far} lane={place.lane} reversed={reversed} active={active} narrow={size.width < 640} onSelect={select} />
        </group>
    );
}
