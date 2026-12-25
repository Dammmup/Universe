import React, { Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import gsap from 'gsap';
import { useStore } from '../store';
import { latLonToArray } from '../lib/geo';
import { mapAnchors } from '../lib/mapAnchors';
import { locationsForStage } from '../data/locations';
import { STAGE } from '../lib/stages';
import { withEchoes } from '../data/consequences';
import { SKY_TEXTURE_PATHS } from '../lib/quality';
import { circleSprite } from '../lib/sprites';
import { auroraFragment, auroraVertex } from '../lib/shaders/aurora';
import { moonFragment, moonVertex } from '../lib/shaders/planets';
import { glide, useShader } from './cosmos/kit';
import FactorMarker from './effects/FactorMarker';
import EarthGlobe from './earth/EarthGlobe';
import { earthOf } from '../lib/earthState';
import NatureLayer from './earth/NatureLayer';
import StarField from './effects/StarField';
import TradeRoutes from './earth/TradeRoutes';
import MapPins from './earth/MapPins';
import { WarFires } from './earth/MapLife';
import {
    Emissions,
    Evaporation,
    OceanCurrents,
    OzoneShell,
    PlateBoundaries,
} from './earth/PlanetProcesses';

const R = 10;

/** Доворот планеты к городскому полушарию: центр диска приходится на ~65° в.д. */
const CITY_SPIN = THREE.MathUtils.degToRad(205);

/**
 * Природная карта смотрит серединой на ~35° з.д.: в диске одновременно
 * Амазония, Анды, Сахара, Гренландия, Атлантика и канадская тайга — все шесть
 * локаций без облёта.
 */
// Центр диска = −90° − поворот: 305° (то же, что −55°) выводит в центр 35° з.д.
// и оставляет до городского доворота короткие 100°, а не полный круг.
const NATURE_SPIN = THREE.MathUtils.degToRad(305);

/**
 * Слой «Планета» смотрит чуть восточнее — на 20° з.д.: в диске Атлантика со
 * стыками плит и течениями, промышленные Европа и восток США и циклоны.
 */
const PLANET_SPIN = THREE.MathUtils.degToRad(290);

/** Поворот к месту под курсором: выдержка, пауза перед возвратом и запас до края диска. */
const HOLD_WAIT = 0.28;
const HOLD_REST = 0.9;
const HOLD_EDGE = THREE.MathUtils.degToRad(42);

const SPIN = {
    [STAGE.PLANET]: PLANET_SPIN,
    [STAGE.NATURE]: NATURE_SPIN,
    [STAGE.SOCIETY]: CITY_SPIN,
};

/**
 * Где Солнце над каждым слоем. «Планета» живёт полными сутками; карта природы
 * держит день — по ней выбирают место; карта общества стоит в сумерках: города
 * с орбиты узнают по огням. Солнце там не замерло, а качается, и граница ночи
 * ходит по материкам. Угол — вокруг оси планеты: 90° — за спиной у зрителя.
 */
const SUN_WAY = {
    [STAGE.PLANET]: (t) => t * 0.055,
    [STAGE.NATURE]: (t) => 0.92 + 0.34 * Math.sin(t * 0.05),
    [STAGE.SOCIETY]: (t) => -0.3 + 0.26 * Math.sin(t * 0.045),
};

/**
 * Солнце и его свет. Направление считается единой функцией времени, тот же
 * вектор уходит в шейдеры Земли, облаков и атмосферы — поэтому терминатор,
 * блики на воде и тени зданий всегда согласованы.
 */
const SUN_DISTANCE = 320;
const TURN = Math.PI * 2;

function SunSystem({ stage, sunDir, nightMode, dimmed, onSelect }) {
    const lightRef = useRef();
    const sunRef = useRef();
    const angle = useRef(null);
    const glowTex = useMemo(() => circleSprite(), []);

    useFrame((state, delta) => {
        const want = (SUN_WAY[stage] ?? SUN_WAY[STAGE.PLANET])(state.clock.elapsedTime) + (nightMode ? Math.PI : 0);
        angle.current ??= want;
        // К новому месту — короткой дорогой
        const way = THREE.MathUtils.euclideanModulo(want - angle.current + Math.PI, TURN) - Math.PI;
        angle.current += way * Math.min(1, delta * 1.1);
        sunDir.current.set(Math.cos(angle.current), 0.32, Math.sin(angle.current)).normalize();

        if (lightRef.current) {
            lightRef.current.position.copy(sunDir.current).multiplyScalar(70);
            lightRef.current.intensity = dimmed ? 0.35 : 2.6;
        }
        if (sunRef.current) {
            // Солнце стоит дальше любой камеры слоя: на 105 оно оказывалось
            // между камерой карты и глобусом и висело над океаном размытым
            // белым квадратом. Масштаб растёт вместе с дальностью — видимый
            // размер диска тот же.
            sunRef.current.position.copy(sunDir.current).multiplyScalar(SUN_DISTANCE);
            const pulse = (1 + Math.sin(state.clock.elapsedTime * 1.5) * 0.02) * (SUN_DISTANCE / 105);
            sunRef.current.scale.setScalar(dimmed ? pulse * 0.55 : pulse);
        }
    });

    return (
        <group>
            <directionalLight ref={lightRef} color="#fff6e8" intensity={2.6} />
            <group
                ref={sunRef}
                onClick={(e) => { e.stopPropagation(); onSelect('sunEnergy'); }}
                onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { document.body.style.cursor = 'auto'; }}
            >
                {/* Шары с постоянной прозрачностью давали угловатые круги с
                    резкой кромкой. Свечение — спрайты с радиальным спадом,
                    ядро не тонмапится, и его подхватывает bloom. */}
                <mesh>
                    <sphereGeometry args={[3.4, 48, 32]} />
                    <meshBasicMaterial color={dimmed ? '#c25a2a' : '#fff6dc'} toneMapped={false} />
                </mesh>
                <sprite scale={[16, 16, 1]} raycast={() => null}>
                    <spriteMaterial
                        map={glowTex}
                        color={dimmed ? '#8a2f10' : '#ffc46a'}
                        transparent
                        opacity={0.55}
                        blending={THREE.AdditiveBlending}
                        depthWrite={false}
                        toneMapped={false}
                    />
                </sprite>
                <sprite scale={[40, 40, 1]} raycast={() => null}>
                    <spriteMaterial
                        map={glowTex}
                        color={dimmed ? '#5c1c08' : '#ff8c2a'}
                        transparent
                        opacity={0.12}
                        blending={THREE.AdditiveBlending}
                        depthWrite={false}
                        toneMapped={false}
                    />
                </sprite>
            </group>
        </group>
    );
}

/** Луна на своей орбите: та же карта кратеров, что и в «Космосе». */
function MoonInSky({ darkened, dimmed, sunDir, onSelect }) {
    const root = useRef(); const ball = useRef(); const map = useTexture(SKY_TEXTURE_PATHS.moon);
    const material = useShader(() => ({
        vertexShader: moonVertex, fragmentShader: moonFragment,
        uniforms: { uMap: { value: map }, uPlanetAt: { value: new THREE.Vector3() }, uSunAt: { value: new THREE.Vector3(1, 0, 0) }, uLight: { value: new THREE.Color(1, 0.97, 0.92) } },
    }), [map]);

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime * 0.05 + 2.2;
        root.current?.position.set(Math.cos(t) * 46, Math.sin(t * 0.6) * 12 + 6, Math.sin(t) * 46);
        // Приливный захват: к Земле всегда одна сторона
        if (ball.current) ball.current.rotation.y = Math.PI - t;
        const u = material.uniforms;
        u.uSunAt.value.copy(sunDir.current).multiplyScalar(2000);
        glide(u.uFlip, darkened ? 1 : 0, delta);
        u.uLight.value.setRGB(1, 0.97, 0.92).multiplyScalar(dimmed ? 0.3 : 1);
    });

    return (
        <group
            ref={root}
            onClick={(e) => { e.stopPropagation(); onSelect('moonPhase'); }}
            onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = 'auto'; }}
        >
            <mesh ref={ball} material={material} scale={1.8} raycast={() => null}><sphereGeometry args={[1, 64, 48]} /></mesh>
            {/* Зона клика шире самого диска */}
            <mesh visible={false}><sphereGeometry args={[3, 12, 8]} /></mesh>
            <pointLight intensity={darkened ? 0 : 0.35} distance={90} color="#bcd4ff" />
        </group>
    );
}

// ─── Полярное сияние ─────────────────────────────────────────────────────────

function AuroraCurtain({ pole, faded }) {
    const materialRef = useRef();

    const uniforms = useMemo(() => ({
        uColorLow: { value: new THREE.Color('#38ffb0') },
        uColorHigh: { value: new THREE.Color('#7b5cff') },
        uTime: { value: 0 },
        uIntensity: { value: 0.5 },
        uWave: { value: 0.5 },
    }), []);

    useFrame((state, delta) => {
        const u = materialRef.current?.uniforms;
        if (!u) return;
        u.uTime.value = state.clock.elapsedTime;
        const target = faded ? 0.05 : 0.55;
        u.uIntensity.value += (target - u.uIntensity.value) * Math.min(1, delta * 1.5);
    });

    const y = pole === 'north' ? R * 0.9 : -R * 0.9;

    return (
        <mesh position={[0, y, 0]} rotation={[pole === 'north' ? 0 : Math.PI, 0, 0]} raycast={() => {}}>
            <cylinderGeometry args={[R * 0.4, R * 0.47, 2.2, 72, 1, true]} />
            <shaderMaterial
                ref={materialRef}
                vertexShader={auroraVertex}
                fragmentShader={auroraFragment}
                uniforms={uniforms}
                transparent
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
            />
        </mesh>
    );
}

// ─── Интерактивные факторы ───────────────────────────────────────────────────

function FactorTrigger({ position, factorId, label, color = '#ffffaa', warn = false }) {
    const [primary, secondary] = label.split(' / ');

    return (
        <FactorMarker
            position={position}
            factorId={factorId}
            label={primary}
            reverseLabel={secondary || primary}
            color={warn ? '#ff5a3c' : color}
            reverseColor={warn ? '#9dffb4' : '#7fd4ff'}
            scale={1.25}
            labelOffset={-0.85}
        />
    );
}

// На карте остаются только факторы масштаба планеты. Всё местное живёт в
// локациях (data/locations.js) — с орбиты лес и пустыня одинаково выглядят
// цветным пятном, и факторы там были бы привязаны к пятну, а не к месту.
const PLANET_FACTORS = [
    { id: 'atmosphere', label: 'АТМОСФЕРА / ОПУСТЫНИВАНИЕ', color: '#dcdcff', lat: 47, lon: -42, lift: 2.4 },
    { id: 'aurora', label: 'ПОЛЯРНОЕ СИЯНИЕ / ЗАТУХАНИЕ', color: '#3fffcc', lat: 75, lon: -40, lift: 2.3 },
    { id: 'tectonics', label: 'ДРЕЙФ ПЛИТ / ЗЕМЛЕТРЯСЕНИЯ', color: '#ffb070', lat: -14, lon: -13, lift: 1.5 },
    { id: 'currents', label: 'ТЕЧЕНИЯ / ЗАСТОЙ', color: '#7fd4ff', lat: 37, lon: -64, lift: 1.4 },
    { id: 'waterCycle', label: 'КРУГОВОРОТ ВОДЫ / ИССУШЕНИЕ', color: '#9fe0ff', lat: 6, lon: -32, lift: 1.5 },
    { id: 'pressure', label: 'ЦИКЛОНЫ / БЛОКАДА', color: '#e8f0ff', lat: 21, lon: -58, lift: 2.2 },
    { id: 'emissions', label: 'ВЫБРОСЫ / ЧИСТОЕ НЕБО', warn: true, lat: 52, lon: 12, lift: 1.8 },
    { id: 'ozone', label: 'ОЗОНОВЫЙ СЛОЙ / ДЫРА', color: '#9a8cff', lat: -36, lon: 2, lift: 2.2 },
];

const CIVILISATION_FACTORS = [
    { id: 'war', label: 'ВОЙНА / МИР', warn: true, lat: 46, lon: 46, lift: 1.5 },
];

function FactorField({ factors }) {
    return (
        <group>
            {factors.map((factor) => (
                <FactorTrigger
                    key={factor.id}
                    factorId={factor.id}
                    label={factor.label}
                    color={factor.color}
                    warn={factor.warn}
                    position={latLonToArray(factor.lat, factor.lon, R + factor.lift)}
                />
            ))}
        </group>
    );
}

// ─── Главная сцена ───────────────────────────────────────────────────────────

export default function Planet() {
    const stage = useStore((s) => s.stage);
    const rawReversed = useStore((s) => s.reversedFactors);
    // Картинка учитывает эхо с других слоёв: вырубленные джунгли вянут и на глобусе
    const reversedFactors = useMemo(() => withEchoes(rawReversed), [rawReversed]);
    const setActiveFactor = useStore((s) => s.setActiveFactor);
    const enterLocation = useStore((s) => s.enterLocation);
    // Ледники на карте — вход в Арктику: сам фактор живёт в локации
    const openArctic = useCallback(() => enterLocation('arctic'), [enterLocation]);

    const planetGroup = useRef();
    const sunDir = useRef(new THREE.Vector3(1, 0.32, 0).normalize());

    const isPlanet = stage === STAGE.PLANET;
    const isNature = stage === STAGE.NATURE;
    const isSociety = stage === STAGE.SOCIETY;

    // Камера не облетает шар: природа — Америки к объективу, цивилизация — Азия.
    const firstSpin = useRef(true);
    const spin = useRef({ y: SPIN[stage] ?? NATURE_SPIN });
    useEffect(() => {
        if (!planetGroup.current) return;
        // Поворот на ровные 180° выводил в центр кадра 90° в.д., и вся Европа
        // с Ближним Востоком оказывалась у самого лимба, где проекция сжимает
        // точки в кучу. Доворот до 205° ставит в центр ~65° в.д. — материки
        // от Рима до Токио умещаются в диске без давки.
        const targetY = SPIN[stage] ?? NATURE_SPIN;

        if (firstSpin.current) {
            firstSpin.current = false;
            spin.current.y = targetY;
            return undefined;
        }

        const tween = gsap.to(spin.current, {
            y: targetY,
            duration: 2.4,
            ease: 'power2.inOut',
        });
        return () => tween.kill();
    }, [stage]);

    // Навели на окно места, которое за краем диска, — планета поворачивается к нему
    const calm = useStore((s) => s.calm);
    const lean = useRef({ id: null, since: 0, to: 0, now: 0 });
    useFrame(({ camera, clock }, delta) => {
        const group = planetGroup.current; if (!group) return;
        const l = lean.current; const t = clock.elapsedTime;
        const held = calm ? null : mapAnchors.held;
        if (held !== l.id) { l.id = held; l.since = t; l.asked = false; }
        if (!l.asked && t - l.since > (held ? HOLD_WAIT : HOLD_REST)) {
            l.asked = true;
            const place = held && locationsForStage(stage).find((p) => p.id === held);
            if (place) {
                // Долгота, на которую смотрит камера сейчас, — и сколько до места
                const eye = Math.atan2(camera.position.z, camera.position.x);
                const at = -THREE.MathUtils.degToRad(place.lon) - spin.current.y - l.now;
                const off = THREE.MathUtils.euclideanModulo(at - eye + Math.PI, TURN) - Math.PI;
                l.to = Math.abs(off) > HOLD_EDGE ? l.now + off - Math.sign(off) * HOLD_EDGE : l.now;
            } else l.to = 0;
        }
        l.now = THREE.MathUtils.damp(l.now, l.to, 1.7, Math.min(delta, 0.1));
        group.rotation.y = spin.current.y + l.now;
    });

    const globeState = useMemo(() => earthOf(reversedFactors, { smoke: isPlanet, smog: isSociety }), [reversedFactors, isPlanet, isSociety]);

    return (
        <group>
            <ambientLight intensity={0.32} />

            <group>
                {/* Световой туман городов гасит небо */}
                <StarField radius={180} brightness={reversedFactors.starField ? 0.12 : 1} />
                <SunSystem
                    stage={stage}
                    sunDir={sunDir}
                    nightMode={!!reversedFactors.dayNight}
                    dimmed={!!reversedFactors.sunEnergy}
                    onSelect={setActiveFactor}
                />
                <Suspense fallback={null}>
                    <MoonInSky darkened={!!reversedFactors.moonPhase} dimmed={!!reversedFactors.sunEnergy} sunDir={sunDir} onSelect={setActiveFactor} />
                </Suspense>

                <group ref={planetGroup}>
                    <EarthGlobe radius={R} sunDir={sunDir} state={globeState} />

                    <NatureLayer
                        radius={R}
                        reversedFactors={reversedFactors}
                        setActiveFactor={openArctic}
                        active={isNature}
                        sunDir={sunDir}
                    />

                    {isSociety && <TradeRoutes radius={R} isolated={!!reversedFactors.trade} sunDir={sunDir} />}

                    {isPlanet && (
                        <>
                            <AuroraCurtain pole="north" faded={!!reversedFactors.aurora} />
                            <AuroraCurtain pole="south" faded={!!reversedFactors.aurora} />
                            <PlateBoundaries radius={R} quaking={!!reversedFactors.tectonics} sunDir={sunDir} />
                            <OceanCurrents radius={R} stagnant={!!reversedFactors.currents} sunDir={sunDir} />
                            <Evaporation radius={R} dry={!!reversedFactors.waterCycle} sunDir={sunDir} />
                            <Emissions radius={R} clean={!!reversedFactors.emissions} sunDir={sunDir} />
                            <OzoneShell radius={R} depleted={!!reversedFactors.ozone} />
                        </>
                    )}

                    {isSociety && <WarFires radius={R} peace={!!reversedFactors.war} sunDir={sunDir} />}

                    <FactorField factors={isPlanet ? PLANET_FACTORS : (isSociety ? CIVILISATION_FACTORS : [])} />
                    <MapPins places={locationsForStage(stage)} radius={R} />
                </group>
            </group>
        </group>
    );
}
