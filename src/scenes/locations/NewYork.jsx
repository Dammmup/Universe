import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { carGeometry, dressed, walkerGeometry } from '../../lib/cityForms';
import { PRESS, drawPress } from '../../lib/latin';
import { noiseTexture } from '../../lib/noiseTexture';
import { createPanorama } from '../../lib/panorama';
import { NYC, createGroundMaterial, createScreenMaterial, createSignMaterial, createThingMaterial, createTickerMaterial, createTownMaterial, riverFragment } from '../../lib/shaders/newyork';
import { createShadeMaterial } from '../../lib/shaders/street';
import { cloudFragment } from '../../lib/shaders/sky';
import {
    BARRIERS,
    BUOYS,
    CROSSWALK,
    CURB,
    CYCLE,
    CYCLE_LONG,
    LAMPS,
    PARKED,
    QUAY,
    SIGNAL,
    STACK,
    SUN,
    TREES,
    VOYAGES,
    WATER,
    YARDS,
    barrierGeometry,
    bridgeGeometry,
    buoyGeometry,
    cabGeometry,
    cartGeometry,
    escapeGeometry,
    framesGeometry,
    garlandGeometry,
    makeLanes,
    planEscapes,
    planScreens,
    planShops,
    planTanks,
    planTown,
    planeTreeGeometry,
    quayGeometry,
    shipGeometry,
    shopSignsGeometry,
    signalAt,
    skylineTexture,
    tankGeometry,
    tickerGeometry,
    townGeometry,
    trimGeometry,
    wireGeometry,
} from '../../lib/newyorkForms';
import { Atmosphere, Flock, InstancedSet, Marker, ORDER, seededRandom, useReversed } from './kit';
import { MirrorFloor } from './MirrorFloor';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';
import { Traffic } from './StreetLife';

/**
 * НЬЮ-ЙОРК — набережная Бруклина на закате. Город, мост, корабли и люди
 * собраны в lib/newyorkForms.js, материалы — в lib/shaders/newyork.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const C = new THREE.Color();

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_INPUT = {
    uNoise: NYC.uNoise,
    uSunDir: NYC.uSunDir,
    uCloudSun: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uCloudHaze: { value: new THREE.Color() },
    uCover: { value: 0.5 },
};
/** Закат и бурый сумрак над руинами: облака, свет, небо в стёклах и воде. */
const MOOD = {
    gold: { sun: [0.80, 0.46, 0.26], shade: [0.24, 0.20, 0.27], haze: '#dc9a70', light: [1.0, 0.56, 0.26], ambient: [0.30, 0.30, 0.40], horizon: '#e8b088', zenith: '#3a68a8' },
    ash: { sun: [0.34, 0.27, 0.20], shade: [0.13, 0.12, 0.12], haze: '#8a7a68', light: [0.42, 0.30, 0.20], ambient: [0.22, 0.22, 0.24], horizon: '#97836c', zenith: '#4c5560' },
};
Object.values(MOOD).forEach((m) => ['sun', 'shade', 'haze', 'light', 'ambient', 'horizon', 'zenith'].forEach((k) => { m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    CLOUD_INPUT.uCloudSun.value.lerp(m.sun, k);
    CLOUD_INPUT.uCloudShade.value.lerp(m.shade, k);
    CLOUD_INPUT.uCloudHaze.value.lerp(m.haze, k);
    NYC.uSunCol.value.lerp(m.light, k);
    NYC.uAmbient.value.lerp(m.ambient, k);
    NYC.uHorizon.value.lerp(m.horizon, k);
    NYC.uZenith.value.lerp(m.zenith, k);
};

function Climate({ ruined, closed, split, truth }) {
    useEffect(() => {
        setMood(ruined ? MOOD.ash : MOOD.gold, 1);
        NYC.uRuin.value = ruined ? 1 : 0;
        NYC.uShut.value = closed ? 1 : 0;
        NYC.uSplit.value = split ? 1 : 0;
        NYC.uTruth.value = truth ? 1 : 0;
        NYC.uLit.value = ruined ? 0 : 0.34;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        NYC.uTime.value = state.clock.elapsedTime;
        NYC.uRuin.value = damp(NYC.uRuin.value, ruined ? 1 : 0, 0.45, dt);
        NYC.uShut.value = damp(NYC.uShut.value, closed ? 1 : 0, 0.9, dt);
        NYC.uSplit.value = damp(NYC.uSplit.value, split ? 1 : 0, 0.55, dt);
        NYC.uTruth.value = damp(NYC.uTruth.value, truth ? 1 : 0, 1.1, dt);
        NYC.uLit.value = damp(NYC.uLit.value, ruined ? 0 : 0.34, 1, dt);
        setMood(ruined ? MOOD.ash : MOOD.gold, 1 - Math.exp(-0.7 * dt));
    });
    return null;
}

/** Вывески: туман им нужен свой, материал не стандартный. */
function ShopSigns({ geometry, material }) {
    useFrame(({ scene }) => {
        if (!scene.fog) return;
        material.uniforms.uFog.value.copy(scene.fog.color);
        material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    return <mesh geometry={geometry} material={material} raycast={() => null} />;
}

function Screens({ screens }) {
    const rig = useMemo(() => ({ plane: new THREE.PlaneGeometry(1, 1), sets: screens.map((s) => createScreenMaterial(s.kind, s.w / s.h)) }), [screens]);
    useEffect(() => () => { rig.plane.dispose(); rig.sets.forEach((m) => m.dispose()); }, [rig]);
    return screens.map((s, i) => <mesh key={s.kind} geometry={rig.plane} material={rig.sets[i]} position={s.at} rotation-y={s.turn} scale={[s.w, s.h, 1]} raycast={() => null} />);
}

function SignalLights({ off }) {
    const ref = useRef();
    const geometry = useMemo(() => new THREE.CircleGeometry(0.12, 14), []);
    const material = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
    const tones = useMemo(() => ['#21e08a', '#ffb020', '#ff2a14'].map((c) => new THREE.Color(c)), []);
    useEffect(() => {
        [0, 3.4].forEach((d, i) => [0, 1, 2].forEach((k) => ref.current.setMatrixAt(i * 3 + k, M.makeTranslation(SIGNAL.at[0] + d, 5.13 + k * 0.36, SIGNAL.at[1] + 0.17))));
        ref.current.instanceMatrix.needsUpdate = true;
    }, []);
    useFrame(({ clock }) => {
        const { who, yellow } = signalAt(clock.elapsedTime);
        const on = off ? -1 : who === 0 ? 0 : yellow ? 1 : 2;
        for (let i = 0; i < 6; i += 1) ref.current.setColorAt(i, C.copy(tones[i % 3]).multiplyScalar(on === i % 3 ? 2.2 : 0.05));
        ref.current.instanceColor.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, 6]} frustumCulled={false} raycast={() => null} />;
}

const PAINTS = ['#a2a6a9', '#17191b', '#6f767b', '#b8b2a4', '#2a3440', '#6a1a1a', '#23405c', '#8d8674', '#3d4a3c'];
const paintOf = (kind, u) => new THREE.Color(kind === 1 ? '#f2a200' : kind === 3 ? '#8398a8' : kind === 4 ? ['#b0a996', '#8c4a22', '#3a5a4a'][Math.floor(u * 3)] : PAINTS[Math.floor(u * PAINTS.length)]);
const lanesFor = () => makeLanes(0x2f1);
const greenFor = (lane, time) => signalAt(time).who === 0;
const underCar = () => new THREE.PlaneGeometry(6.4, 3.4).rotateX(-Math.PI / 2).translate(-2.2, 0.03, 0.2);

function ParkedCars({ shapes, material, hidden }) {
    const refs = useRef([]);
    const kinds = useMemo(() => [...new Set(PARKED.map((p) => p[1]))], []);
    const sets = useMemo(() => kinds.map((kind) => {
        const list = PARKED.filter((p) => p[1] === kind);
        const geo = dressed(shapes[kind], list.length, ['aPaint']);
        list.forEach(([, , u], i) => { const c = paintOf(kind, u); geo.attributes.aPaint.setXYZW(i, c.r, c.g, c.b, 0); });
        return { geo, list };
    }), [shapes, kinds]);
    useEffect(() => {
        sets.forEach(({ list }, k) => {
            list.forEach(([z], i) => refs.current[k].setMatrixAt(i, M.compose(P.set(CURB[1] - 1.2, 0, z), Q.setFromAxisAngle(UP, Math.PI / 2), V1.setScalar(1))));
            refs.current[k].instanceMatrix.needsUpdate = true;
        });
        return () => sets.forEach(({ geo }) => geo.dispose());
    }, [sets]);
    return sets.map(({ geo, list }, k) => <instancedMesh key={geo.uuid} ref={(m) => { if (m) refs.current[k] = m; }} visible={!hidden} args={[geo, material, list.length]} castShadow receiveShadow frustumCulled={false} raycast={() => null} />);
}

/** Корабль на своём курсе. Граница закрылась — он уходит и не возвращается. */
function Ship({ voyage, geometry, material, closed }) {
    const ref = useRef();
    const { a, b, v, shift } = voyage;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const st = useRef({ s: closed ? 1.01 : shift, k: 1 });
    useFrame(({ clock }, delta) => {
        const dt = Math.min(delta, 0.1);
        const r = st.current;
        r.k = damp(r.k, closed ? 6 : 1, 0.8, dt);
        r.s += (v * r.k * dt) / long;
        if (r.s > 1 && !closed) r.s = 0;
        const s = Math.min(r.s, 1.01);
        ref.current.visible = s < 1;
        const t = clock.elapsedTime + shift * 40;
        ref.current.position.set(a[0] + (b[0] - a[0]) * s, WATER + Math.sin(t * 0.7) * 0.06, a[1] + (b[1] - a[1]) * s);
        ref.current.rotation.set(Math.sin(t * 0.6) * (voyage.kind === 3 ? 0.05 : 0.012), Math.atan2(-(b[1] - a[1]), b[0] - a[0]), Math.sin(t * 0.45) * 0.008);
        // У краёв пути корабль вырастает из дымки, а не выскакивает
        ref.current.scale.setScalar(Math.max(0.001, smooth(Math.min(s, 1 - s), 0, 0.04)));
    });
    return <mesh ref={ref} geometry={geometry} material={material} raycast={() => null} />;
}

const COATS = ['#8f2f2a', '#24303f', '#c59a3a', '#3a5a48', '#7a5a3c', '#b8b0a2', '#5a3558', '#2f5f86', '#c4622a', '#1c1d20', '#d8cbb0', '#456a6e'];
const SKINS = ['#f0c4a2', '#d9a582', '#b57b56', '#8a5a3c', '#5f3c28', '#e6b48c'];
/** Цвета дворов: в расколотом городе по пальто видно, чей ты. */
const CLANS = ['#a02c24', '#2a5596', '#c08a1e', '#33714a'];

/**
 * Прохожие: по бульвару, по тротуару, через переход на зелёный, у перил и
 * у киоска. При сегрегации каждый уходит в свой двор и остаётся там.
 */
function Crowd({ low }) {
    const total = low ? 110 : 230;
    const rig = useMemo(() => {
        const rand = seededRandom(0x9e0);
        const geometry = walkerGeometry(false, !low);
        const geo = dressed(geometry, total, ['aLook', 'aCoat']);
        const people = Array.from({ length: total }, (_, i) => {
            const u = rand();
            const role = u < 0.42 ? 'stroll' : u < 0.62 ? 'pave' : u < 0.86 ? 'cross' : u < 0.95 ? 'rail' : 'stand';
            const clan = i % 4;
            const [x0, x1, z0, z1] = YARDS[clan];
            const lane = Math.floor(rand() * 3);
            return {
                role, clan, seed: rand(), dir: rand() > 0.5 ? 1 : -1,
                x: role === 'pave' ? 12.5 + rand() * 1.3 : role === 'rail' ? QUAY + 0.75 + rand() * 0.2 : role === 'stand' ? -5.7 + rand() * 0.7 : [-4.6 + rand() * 1.1, -1.5 + rand() * 0.8, -10 + rand() * 0.9][lane],
                z: role === 'rail' ? 34 - rand() * 80 : 5.4 + rand() * 3.4,
                u: [rand(), rand()], home: [x0 + rand() * (x1 - x0), z0 + rand() * (z1 - z0)],
                pace: 1.15 + rand() * 0.5, lag: rand() * 2.6, bow: (rand() - 0.5) * 1.6,
                size: rand() < 0.1 ? 1.1 + rand() * 0.25 : 1.58 + rand() * 0.27,
                coat: new THREE.Color(COATS[Math.floor(rand() * COATS.length)]).multiplyScalar(0.8 + rand() * 0.3),
                skin: new THREE.Color(SKINS[Math.floor(rand() * SKINS.length)]), hair: rand(),
            };
        });
        const clans = CLANS.map((c) => new THREE.Color(c));
        people.forEach((p, i) => geo.attributes.aLook.setXYZW(i, p.skin.r, p.skin.g, p.skin.b, -1));
        return { people, geo, geometry, clans, material: createThingMaterial({ form: 'people', side: THREE.DoubleSide, rough: 0.9 }) };
    }, [low, total]);
    const shade = useMemo(() => low && { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() }, [low]);
    useEffect(() => () => { rig.geo.dispose(); rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    useEffect(() => () => { if (shade) { shade.geometry.dispose(); shade.material.dispose(); } }, [shade]);
    const ref = useRef();
    const shades = useRef();
    const away = Math.atan2(SUN[2], -SUN[0]);
    useFrame(({ clock }) => {
        const time = clock.elapsedTime;
        const { n } = signalAt(time);
        const inCycle = time - n * CYCLE_LONG;
        const level = NYC.uSplit.value;
        const { aLook, aCoat } = rig.geo.attributes;
        rig.people.forEach((p, i) => {
            let { x, z } = p;
            let face;
            let gait = -1;
            if (p.role === 'stroll' || p.role === 'pave') {
                const span = 150;
                const run = (((p.seed * span + time * p.pace * p.dir) % span) + span) % span;
                z = 48 - run;
                face = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
                gait = p.seed * 50 + time * p.pace;
            } else if (p.role === 'cross') {
                // Каждый зелёный — на другую сторону
                const back = (n + (p.dir > 0 ? 1 : 0)) % 2;
                const [ax, bx] = back ? [12 + p.u[0] * 1.6, -0.3 - p.u[1] * 1.7] : [-0.3 - p.u[1] * 1.7, 12 + p.u[0] * 1.6];
                const long = Math.abs(bx - ax);
                const s = Math.min(1, Math.max(0, ((inCycle - p.lag) * Math.max(p.pace, long / (CYCLE.walk - p.lag - 0.5))) / long));
                x = ax + (bx - ax) * s;
                z = CROSSWALK.z0 + 0.3 + p.seed * (CROSSWALK.z1 - CROSSWALK.z0 - 0.6) + Math.sin(Math.PI * s) * p.bow * 0.4;
                face = bx > ax ? 0 : Math.PI;
                if (s > 0 && s < 1) gait = s * long;
                else face = (s < 1 ? face : x > 5 ? Math.PI : 0) + Math.sin(time * 0.3 + p.seed * 40) * 0.6;
            } else face = Math.PI + Math.sin(time * 0.2 + p.seed * 30) * 0.5;
            const moved = smooth(level, p.seed * 0.6, p.seed * 0.6 + 0.4);
            if (moved > 0) {
                x += (p.home[0] - x) * moved;
                z += (p.home[1] - z) * moved;
                if (moved > 0.95) { gait = -1; face = p.seed * 6.28 + Math.sin(time * 0.15 + p.seed * 30) * 0.7; }
            }
            E.set(0, face, 0, 'YXZ');
            ref.current.setMatrixAt(i, M.compose(P.set(x, 0, z), Q.setFromEuler(E), V1.setScalar(p.size)));
            aLook.setW(i, gait < 0 ? -1 : (gait / (p.size * 0.42)) * Math.PI);
            C.copy(p.coat).lerp(rig.clans[p.clan], moved * 0.92);
            aCoat.setXYZW(i, C.r, C.g, C.b, p.hair);
            if (shades.current) shades.current.setMatrixAt(i, M.compose(P.set(x, 0.025, z), Q.setFromAxisAngle(UP, away), V1.set(p.size * 2.4, 1, 0.62)));
        });
        ref.current.instanceMatrix.needsUpdate = true;
        aLook.needsUpdate = true;
        aCoat.needsUpdate = true;
        if (shades.current) shades.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            <instancedMesh ref={ref} args={[rig.geo, rig.material, total]} castShadow={!low} receiveShadow={!low} frustumCulled={false} raycast={() => null} />
            {shade && <instancedMesh ref={shades} args={[shade.geometry, shade.material, total]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}

/** Тени деревьев, фонарей и припаркованных машин в лёгком режиме. */
function StillShades() {
    const ref = useRef();
    const set = useMemo(() => ({ geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() }), []);
    const list = useMemo(() => [
        ...TREES.flatMap(([x, z, k]) => [[x, z, 13 * k, 0.5], [x + 4.6 * k, z + 5.8 * k, 15 * k, 7.5 * k], [x + 5.5 * k, z + 7 * k, 11 * k, 5 * k]]),
        ...LAMPS.map(([x, z]) => [x, z, 13, 0.3]),
        ...PARKED.map(([z]) => [CURB[1] - 1.9, z - 1.4, 6, 4.6]),
    ], []);
    useEffect(() => {
        Q.setFromAxisAngle(UP, Math.atan2(SUN[2], -SUN[0]));
        list.forEach(([x, z, long, wide], i) => ref.current.setMatrixAt(i, M.compose(P.set(x, 0.02, z), Q, V1.set(long, 1, wide))));
        ref.current.instanceMatrix.needsUpdate = true;
        return () => { set.geometry.dispose(); set.material.dispose(); };
    }, [list, set]);
    return <instancedMesh ref={ref} args={[set.geometry, set.material, list.length]} frustumCulled={false} raycast={() => null} />;
}

/** Пар: из полосатой трубы, люка и трубы на крыше. */
const VENTS = [[STACK[0], 2.6, STACK[1], 0.42, 1], [8.6, 0.1, -21, 0.5, 0.7], [23, 25, -48, 0.7, 0.8], [2.2, 0.1, -36, 0.5, 0.6]];
const steam = (p, i, t) => {
    const [x, y, z, size, power] = VENTS[i % VENTS.length];
    const life = (t * 0.17 + p.seed + (Math.floor(i / VENTS.length) * VENTS.length) / 30) % 1;
    const drift = life ** 1.4;
    p.x = x + drift * 4.2 + Math.sin(t * 0.7 + p.seed * 20) * 0.25 * life;
    p.y = y + 0.2 + life * 6.4;
    p.z = z + drift * 3.4 + Math.cos(t * 0.6 + p.seed * 30) * 0.25 * life;
    p.size = size + drift * 2.6;
    p.density = 0.62 * power * smooth(life, 0, 0.08) * (1 - life) ** 1.3;
    p.age = life;
};

export function NewYork() {
    const ruined = useReversed('skyline');
    const closed = useReversed('trade');
    const split = useReversed('diversity');
    const truth = useReversed('media');
    const low = useStore.getState().quality === 'low';

    const town = useMemo(() => {
        NYC.uNoise.value = noiseTexture();
        const plan = planTown();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = PRESS;
        drawPress(canvas.getContext('2d'));
        const press = new THREE.CanvasTexture(canvas);
        press.anisotropy = low ? 2 : 8;
        const skyline = skylineTexture(plan);
        NYC.uPress.value = press;
        NYC.uSkyline.value = skyline;
        const screens = planScreens(plan);
        return {
            press, skyline, screens,
            houses: townGeometry(plan), trim: trimGeometry(plan), frames: framesGeometry(screens), signs: shopSignsGeometry(planShops(plan)),
            escapes: planEscapes(plan), tanks: planTanks(plan),
        };
    }, [low]);
    useEffect(() => () => { town.press.dispose(); town.skyline.dispose(); }, [town]);

    const shapes = useMemo(() => ({
        bridge: bridgeGeometry(!low),
        quay: quayGeometry(),
        ground: new THREE.PlaneGeometry(400, 330).rotateX(-Math.PI / 2).translate(200 + QUAY, 0, -90),
        escape: escapeGeometry(),
        tank: tankGeometry(),
        ticker: tickerGeometry(),
        garland: garlandGeometry(),
        cart: cartGeometry(),
        barrier: barrierGeometry(),
        wire: wireGeometry(),
        buoy: buoyGeometry(),
        trees: [1, 2].map((s) => planeTreeGeometry(s, !low)),
        ships: [0, 1, 2, 3].map(shipGeometry),
        cars: [carGeometry(0), cabGeometry(1), cabGeometry(2), carGeometry(3), cabGeometry(4)],
    }), [low]);
    const materials = useMemo(() => ({
        town: createTownMaterial(!low),
        ground: createGroundMaterial(),
        thing: createThingMaterial(),
        cloth: createThingMaterial({ side: THREE.DoubleSide, rough: 0.85 }),
        trim: createThingMaterial({ form: 'trim', side: THREE.DoubleSide, rough: 0.85 }),
        bridge: createThingMaterial({ form: 'bridge', side: THREE.DoubleSide, rough: 0.9 }),
        car: createThingMaterial({ form: 'car', rough: 0.35, metal: 0.1 }),
        sign: createSignMaterial(),
        ticker: createTickerMaterial(),
    }), [low]);
    const trees = useMemo(() => [0, 1].map((k) => TREES.filter((_, i) => i % 2 === k).map(([x, z, s], i) => ({ p: [x, 0, z], s: [s, s, s], r: i * 1.9 + k }))), []);

    return (
        <group>
            <Atmosphere
                sky={{ top: ruined ? '#4c5560' : '#0e55b4', horizon: ruined ? '#8f7c68' : '#e8bf98', bottom: '#4a4038', sunColor: ruined ? '#8a6a48' : '#ff9448', sunDir: SUN, sunSize: ruined ? 0.6 : 1.6, haze: ruined ? 1 : 0.7 }}
                fog={{ color: ruined ? '#8a7a69' : '#cf9a78', near: ruined ? 30 : 70, far: ruined ? 560 : 820 }}
                sun={{ position: [-46, 25, -58], color: ruined ? '#c9a27c' : '#ffa050', intensity: ruined ? 2.4 : 6.2 }}
                hemi={{ sky: ruined ? '#8a8f98' : '#8fa4d0', ground: '#6e5442', intensity: ruined ? 1.7 : 0.62 }}
            />
            <Climate ruined={ruined} closed={closed} split={split} truth={truth} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={NYC.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                strips={low ? 16 : 12}
                steps={low ? 16 : 32}
            />

            <MirrorFloor low={low} fragment={riverFragment} uniforms={NYC} size={[700, 900]} position={[QUAY - 350, WATER, -250]} />
            <mesh geometry={shapes.ground} material={materials.ground} renderOrder={ORDER.ground} receiveShadow raycast={() => null} />
            <mesh geometry={town.houses} material={materials.town} receiveShadow raycast={() => null} />
            <mesh geometry={town.trim} material={materials.trim} castShadow receiveShadow raycast={() => null} />
            <mesh geometry={shapes.bridge} material={materials.bridge} raycast={() => null} />
            <mesh geometry={shapes.quay} material={materials.thing} castShadow receiveShadow raycast={() => null} />
            <InstancedSet geometry={shapes.escape} material={materials.thing} items={town.escapes} />
            <InstancedSet geometry={shapes.tank} material={materials.thing} items={town.tanks} hidden={ruined} />
            {shapes.trees.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.cloth} items={trees[i]} />)}

            <mesh geometry={town.frames} material={materials.cloth} castShadow raycast={() => null} />
            <Screens screens={town.screens} />
            <mesh geometry={shapes.ticker} material={materials.ticker} raycast={() => null} />
            <ShopSigns geometry={town.signs} material={materials.sign} />
            <SignalLights off={ruined} />

            <InstancedSet geometry={shapes.garland} material={materials.cloth} items={ONE} hidden={split || ruined} receiveShadow={false} />
            <InstancedSet geometry={shapes.cart} material={materials.cloth} items={CARTS} hidden={closed || ruined} />
            {!ruined && <Traffic shapes={shapes.cars} material={materials.car} lanes={lanesFor} green={greenFor} paintOf={paintOf} beamMaterial={low ? createShadeMaterial : undefined} beamGeometry={underCar} shadows={!low} />}
            <ParkedCars shapes={shapes.cars} material={materials.car} hidden={false} />
            {!ruined && <Crowd low={low} />}
            {low && !ruined && <StillShades />}
            {VOYAGES.map((voyage) => <Ship key={voyage.shift} voyage={voyage} geometry={shapes.ships[voyage.kind]} material={materials.cloth} closed={closed || ruined} />)}

            <InstancedSet geometry={shapes.barrier} material={materials.thing} items={BARRIERS} hidden={!split} />
            <InstancedSet geometry={shapes.wire} material={materials.thing} items={ONE} hidden={!closed} receiveShadow={false} />
            <InstancedSet geometry={shapes.buoy} material={materials.thing} items={BUOYS} hidden={!closed} castShadow={false} receiveShadow={false} />

            <Puffs env={NYC} count={low ? 36 : 72} tint={ruined ? '#8a8278' : '#fff4e6'} place={steam} on={!ruined} floor={-1.5} />
            <Flock count={9} center={[-34, 13, -26]} radius={[24, 16]} speed={0.12} formation="swarm" color="#e8e2d8" size={0.55} seed={12} />

            <Marker id="skyline" position={[-34, 21, -34]} color="#cfe4ff" reverseColor="#c9b89a" />
            <Marker id="trade" position={[-20, 1.6, -8]} color="#ffcf55" reverseColor="#c9d2da" />
            <Marker id="diversity" position={[-3.4, 3.6, 10]} color="#ffb0e0" reverseColor="#ff6a55" />
            <Marker id="media" position={[14.4, 16.8, -15]} color="#9fe8ff" reverseColor="#ff4a3a" />
        </group>
    );
}

const ONE = [{ p: [0, 0, 0], s: [1, 1, 1], r: 0 }];
const CARTS = [{ p: [12.7, 0, 14.5], s: [1, 1, 1], r: 0 }, { p: [12.7, 0, -22], s: [1, 1, 1], r: 0 }];
