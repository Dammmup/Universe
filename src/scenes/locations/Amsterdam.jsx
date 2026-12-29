import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import {
    BARGES,
    BARRELS,
    BRIDGE,
    CAFE,
    COURT,
    EYE,
    FIRE,
    FRONT,
    GALLEON,
    GLOBE,
    HALF,
    JUSTICE,
    LANES,
    MILL,
    MILLS,
    MOORED,
    PATROL,
    QUACK,
    SAILS,
    STALLS,
    SUN,
    UNI,
    WATER,
    at,
    bannerGeometry,
    bargeGeometry,
    bikeGeometry,
    blockGeometry,
    breachGeometry,
    bridgeGeometry,
    copterGeometry,
    cowGeometry,
    cruiserGeometry,
    cyclistGeometry,
    farCyclistGeometry,
    deckAt,
    dikeGeometry,
    dinghyGeometry,
    drawbridgeGeometry,
    elmGeometry,
    fillGeometry,
    flotsamGeometry,
    galleonGeometry,
    globeGeometry,
    groundGeometry,
    houseboatGeometry,
    housesGeometry,
    justiceGeometry,
    laneAt,
    millGeometry,
    patrolGeometry,
    planCars,
    planElms,
    planHerd,
    planHouses,
    planParked,
    porchGeometry,
    propsGeometry,
    pyreGeometry,
    quackGeometry,
    quackSignGeometry,
    rotorGeometry,
    rowsTexture,
    sailboatGeometry,
    sailsGeometry,
    scalesGeometry,
    seaGeometry,
    signsGeometry,
    sloopGeometry,
    stallGeometry,
    stoneGeometry,
    swanGeometry,
    towerGeometry,
    turtleGeometry,
    wallsGeometry,
    waterGeometry,
} from '../../lib/amsterdamForms';
import { SIGNS, drawSigns } from '../../lib/canalSigns';
import { carGeometry, dressed, farCarGeometry, toWorld } from '../../lib/cityForms';
import { createFleet } from '../../lib/fleet';
import { createWatch, shadowLight } from '../../lib/inView';
import { noiseTexture } from '../../lib/noiseTexture';
import { lotOf, pickWho } from '../../lib/peopleAssets';
import { DRY } from '../../lib/optics';
import {
    AMS,
    CLOUDS,
    createBeamMaterial,
    createBreachMaterial,
    createGroundMaterial,
    createHouseMaterial,
    createQuayMaterial,
    createRiderMaterial,
    createSeaMaterial,
    createSignMaterial,
    createSkyMaterial,
    AMS_FOLK,
    createThingMaterial,
    waterFragment,
} from '../../lib/shaders/amsterdam';
import { flameFragment, flameVertex } from '../../lib/shaders/boreal';
import { cloudFragment } from '../../lib/shaders/sky';
import { Atmosphere, Comes, Flock, GlowLight, InstancedSet, Marker, Rain, seededRandom, useReversed } from './kit';
import { MirrorFloor } from './MirrorFloor';
import { Crowd as People } from './People';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';
import { FleetSets } from './StreetLife';

/**
 * АМСТЕРДАМ — майский полдень над каналом: узкие фасады, горбатый мост, поток
 * велосипедов, баржа с тюльпанами, а за крышами — польдер, мельницы и дамба,
 * за которой море стоит выше улиц. Формы — в lib/amsterdamForms.js, материалы —
 * в lib/shaders/amsterdam.js, надписи — в lib/canalSigns.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const NONE = 0.0001;
/** Матрица экземпляра: место, поворот вокруг вертикали, масштаб. */
const place = (mesh, i, x, y, z, turn = 0, k = 1) => mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), V1.setScalar(Math.max(k, NONE))));
const still = { frustumCulled: false, raycast: () => null };

/** Ближе этого люди и велосипеды подробные, дальше — простые: там они в десяток точек. */
const NEAR = 80;
/** Близко ли к исходному кадру: для того, что стоит на месте. */
const close = ({ p }) => Math.hypot(p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]) < NEAR;
/**
 * Толпа из двух форм, shapes — [вблизи, вдали]. Каждый кадр каждый садится в
 * свою, а кого сейчас нет — не рисуется вовсе.
 */
function createCast(shapes, n, names) {
    const geos = shapes.map((shape) => dressed(shape, n, names));
    const used = [0, 0];
    const watch = createWatch();
    return {
        geos,
        n,
        begin: (camera, sun) => { used.fill(0); watch.aim(camera, sun); },
        /** Место тому, кто едет здесь; кого не видно ни самого, ни по тени, тому null. */
        seat: (camera, x, y, z) => {
            if (!watch.passes(x, y + 0.9, z, 1.2, 1.9)) return null;
            const k = P.set(x, y, z).distanceTo(camera.position) < NEAR ? 0 : 1; used[k] += 1; return [k, used[k] - 1];
        },
        end: (meshes) => meshes.forEach((mesh, k) => {
            mesh.count = used[k];
            mesh.visible = used[k] > 0;
            mesh.instanceMatrix.needsUpdate = true;
            names.forEach((name) => { geos[k].attributes[name].needsUpdate = true; });
        }),
        dispose: () => geos.forEach((g) => g.dispose()),
    };
}

const CLOUD_INPUT = {
    uNoise: AMS.uNoise,
    uSunDir: AMS.uSunDir,
    uCloudSun: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uCloudHaze: { value: new THREE.Color() },
    uCover: { value: 0.5 },
};
/** Ясный май; бурая гарь пробок; буря; тусклый вечер без ламп; синие сумерки под прожекторами. */
const MOOD = {
    may: { sun: [1.0, 0.86, 0.64], ambient: [0.29, 0.36, 0.48], horizon: '#bcd2e4', zenith: '#2766b4', cloud: [1.05, 0.97, 0.86], shade: [0.40, 0.46, 0.56], veil: '#c6d6e2', cover: 0.50, thick: 0, lit: 0.05 },
    cars: { sun: [0.62, 0.48, 0.30], ambient: [0.30, 0.28, 0.26], horizon: '#b3a284', zenith: '#75797a', cloud: [0.62, 0.53, 0.40], shade: [0.34, 0.31, 0.27], veil: '#a99a7e', cover: 0.56, thick: 1, lit: 0.18 },
    storm: { sun: [0.16, 0.18, 0.20], ambient: [0.25, 0.29, 0.33], horizon: '#7e8b93', zenith: '#3b4650', cloud: [0.34, 0.38, 0.41], shade: [0.13, 0.155, 0.18], veil: '#7b878f', cover: 0.78, thick: 0.62, lit: 0.5 },
    dim: { sun: [0.62, 0.36, 0.20], ambient: [0.21, 0.21, 0.27], horizon: '#a98672', zenith: '#4a5468', cloud: [0.66, 0.42, 0.28], shade: [0.20, 0.19, 0.23], veil: '#9a7d70', cover: 0.62, thick: 0.34, lit: 0.42 },
    force: { sun: [0.15, 0.19, 0.30], ambient: [0.18, 0.22, 0.32], horizon: '#4f6480', zenith: '#17233c', cloud: [0.20, 0.25, 0.36], shade: [0.07, 0.09, 0.14], veil: '#465a74', cover: 0.60, thick: 0.40, lit: 0.95 },
};
const TONES = ['sun', 'ambient', 'horizon', 'zenith', 'cloud', 'shade', 'veil'];
Object.values(MOOD).forEach((m) => TONES.forEach((k) => { m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    [[AMS.uSunCol, 'sun'], [AMS.uAmbient, 'ambient'], [AMS.uHorizon, 'horizon'], [AMS.uZenith, 'zenith'], [CLOUD_INPUT.uCloudSun, 'cloud'], [CLOUD_INPUT.uCloudShade, 'shade'], [CLOUD_INPUT.uCloudHaze, 'veil']].forEach(([u, name]) => u.value.lerp(m[name], k));
    [[CLOUD_INPUT.uCover, 'cover'], [AMS.uThick, 'thick'], [AMS.uLit, 'lit']].forEach(([u, name]) => { u.value += (m[name] - u.value) * k; });
};

/** Погода, вода и время. */
function Climate({ mood, cars, flood, dim, force, low }) {
    const goal = { uCars: cars ? 1 : 0, uFlood: flood ? 1 : 0, uDim: dim ? 1 : 0, uForce: force ? 1 : 0 };
    const level = flood ? WATER.flood : WATER.usual;
    useEffect(() => {
        setMood(mood, 1);
        AMS.uShade.value = low ? 1 : 0;
        AMS.uLevel.value = level;
        Object.entries(goal).forEach(([k, v]) => { AMS[k].value = v; });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        AMS.uTime.value = state.clock.elapsedTime;
        Object.entries(goal).forEach(([k, v]) => { AMS[k].value = damp(AMS[k].value, v, k === 'uForce' ? 1 : 0.6, dt); });
        AMS.uLevel.value = damp(AMS.uLevel.value, level, 0.42, dt);
        setMood(mood, 1 - Math.exp(-0.7 * dt));
    });
    return null;
}
/** Середина водяного зеркала. */
const BASIN = [-150, WATER.usual, -130];
const waterShapes = (detail) => { const [banks, spill] = waterGeometry(BASIN, detail); return { banks, spill }; };
/** Воды нет, когда канал засыпан доверху. */
const waterLevel = () => (AMS.uCars.value > 0.9 && AMS.uLevel.value < -0.4 ? null : AMS.uLevel.value);

function Dome() {
    const rig = useMemo(() => ({ geometry: new THREE.SphereGeometry(512, 48, 24), material: createSkyMaterial() }), []);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    return <mesh geometry={rig.geometry} material={rig.material} {...still} />;
}

/** Асфальт поднимается со дна канала. */
function Fill({ geometry, material }) {
    const ref = useRef();
    useFrame(() => {
        const k = AMS.uCars.value;
        ref.current.visible = k > 0.02;
        ref.current.position.y = -3.4 * (1 - smooth(k, 0, 0.94));
    });
    return <mesh ref={ref} geometry={geometry} material={material} receiveShadow {...still} />;
}

/** Дамба: проём держится, пока держится всё остальное. */
function Gap({ geometry, material, torrent, torrentMaterial }) {
    const dam = useRef();
    const flow = useRef();
    useFrame(() => {
        const k = AMS.uFlood.value;
        dam.current.visible = k < 0.6;
        dam.current.position.y = -11 * smooth(k, 0.04, 0.5);
        flow.current.visible = k > 0.1;
    });
    return (
        <>
            <mesh ref={dam} geometry={geometry} material={material} {...still} />
            <mesh ref={flow} geometry={torrent} material={torrentMaterial} {...still} />
        </>
    );
}

const moored = (b) => { const p = at(b.s, b.off); return [p.x, p.z, p.turn + Math.PI / 2, 1]; };
const FLEET_PACE = 2.3;
const FLEET_LONG = 236;
/** Место лодки в общем потоке: под мостом все идут посередине арки. */
const sail = (u, dir) => {
    const way = ((u % FLEET_LONG) + FLEET_LONG) % FLEET_LONG;
    const s = dir > 0 ? -44 + way : -44 + FLEET_LONG - way;
    const near = Math.abs(s + BRIDGE.z);
    const p = at(s, dir * 2.7 * smooth(near, 7, 26));
    return [p.x, p.z, p.turn + (dir * Math.PI) / 2, smooth(way, 0, 8) * (1 - smooth(way, FLEET_LONG - 8, FLEET_LONG))];
};
/**
 * Лодки одного вида. spots: стоящие — { s, off }, идущие — { dir, at }.
 * Все держатся на воде и уходят, когда канал засыпают.
 */
function Fleet({ geometry, material, spots, on = true, low, size = 1 }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 0.8, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.02;
        if (!ref.current.visible) return;
        const t = clock.elapsedTime;
        const storm = AMS.uFlood.value;
        const y = AMS.uLevel.value;
        spots.forEach((b, i) => {
            const [x, z, turn, here] = b.dir ? sail(t * FLEET_PACE + b.at * FLEET_LONG, b.dir) : moored(b);
            const seed = i * 2.7 + (b.s ?? 0) * 0.3;
            const rock = 0.006 + 0.05 * storm;
            E.set(Math.sin(t * 0.9 + seed) * rock * 1.4, turn + Math.sin(t * 0.21 + seed) * 0.05 * storm, Math.sin(t * 0.7 + seed * 1.3) * rock);
            ref.current.setMatrixAt(i, M.compose(P.set(x, y + 0.02 + Math.sin(t * 0.8 + seed) * (0.015 + 0.16 * storm), z), Q.setFromEuler(E), V1.setScalar(Math.max(NONE, size * here * smooth(k.current, 0, 0.9)))));
        });
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, spots.length]} castShadow={!low} receiveShadow {...still} />;
}
const CRUISERS = [{ dir: 1, at: 0.17 }, { dir: -1, at: 0.42 }];
const SLOOPS = [{ dir: 1, at: 0.5 }, { dir: 1, at: 0.84 }, { dir: -1, at: 0.75 }, { dir: -1, at: 0.08 }];

/** Лебеди плавают кругами, спасательные лодки обходят дома. */
function Paddlers({ geometry, material, list, on, low }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 0.8, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.02;
        if (!ref.current.visible) return;
        const t = clock.elapsedTime;
        list.forEach((b, i) => {
            const u = t * b.pace + b.seed * 6.28;
            const here = (v) => at(b.s + Math.sin(v) * b.long, b.off + Math.cos(v * 0.7 + b.seed * 9) * b.wide);
            const [p, q] = [here(u), here(u + 0.02 * Math.sign(b.pace))];
            place(ref.current, i, p.x, AMS.uLevel.value + 0.02 + Math.sin(t * 1.1 + i) * 0.14 * AMS.uFlood.value, p.z, Math.atan2(-(q.z - p.z), q.x - p.x), smooth(k.current, 0, 0.8));
        });
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, list.length]} castShadow={!low} {...still} />;
}
const SWANS = [[14, 4.5, 5, 0.05], [16.5, 5, 5, 0.05], [30, -3, 6, 0.04], [31, -1.8, 6, 0.04], [6, 5.5, 3, 0.07], [52, 4, 8, 0.03], [53, 5.4, 8, 0.03]].map(([s, off, long, pace], i) => ({ s, off, long, pace, wide: 1.1, seed: i * 0.13 }));
/** Обломки несёт по улицам. */
const FLOTSAM = [0, 1, 2].map((kind) => Array.from({ length: 14 }, (_, i) => { const u = (i * 0.618 + kind * 0.37) % 1; const v = (i * 0.381 + kind * 0.21) % 1; return { s: 2 + u * 70, off: (v - 0.5) * 34, long: 3 + v * 7, wide: 1 + u * 1.4, pace: (i % 2 ? 1 : -1) * (0.05 + u * 0.05), seed: (u * 7) % 1 }; }));
const RESCUE = [[14, -14, 13, 0.07], [30, 15.5, 12, -0.06], [58, 2, 20, 0.05], [4, 4, 9, 0.08]].map(([s, off, long, pace], i) => ({ s, off, long, pace, wide: 1.6, seed: i * 0.27 }));

const SKINS = ['#d9a582', '#e0b592', '#c99572', '#8d5a3c', '#e6bf9f', '#6b442e'];
const COATS = ['#9a3a32', '#3a5876', '#c4bba6', '#b48c34', '#2a3040', '#46624c', '#b0707e', '#7a94ac', '#d0ccc2', '#7a5640', '#1c2026', '#2c5a62', '#6a6f76', '#3a3f4a'];
const DARK = ['#101318', '#161a20', '#1c2027'];
const DRAB = ['#5a5f66', '#6b5a48', '#3a4048', '#7a7468'];
const FRAMES = ['#1d2226', '#15181a', '#7a1f1c', '#1f4a6a', '#e8e2d0', '#2f6b4a', '#d8a41c'];
const pick = (rand, list) => new THREE.Color(list[Math.floor(rand() * list.length)]);

/** Поток велосипедистов: по берегам и через мост. rare — их почти не осталось. */
function Riders({ low, shapes, material, on, rare }) {
    const rig = useMemo(() => {
        const rand = seededRandom(0xf1e7);
        const list = [];
        LANES.forEach((lane, l) => {
            const gap = (lane.bridge ? 7.4 : 6.2) * (low ? 1.9 : 1);
            const n = Math.floor(lane.long / gap);
            const pace = 4.1 + l * 0.17;
            for (let i = 0; i < n; i += 1) if (rand() < 0.86) list.push({ lane, u0: (i + rand() * 0.55) * gap, pace, d: rand(), turn: rand() * 6 });
        });
        list.forEach((r) => {
            const [skin, coat, frame, hair, load] = [pick(rand, SKINS), pick(rand, COATS), pick(rand, FRAMES), rand(), rand()];
            Object.assign(r, { look: [skin.r, skin.g, skin.b], coat: [coat.r, coat.g, coat.b, hair], bike: [frame.r, frame.g, frame.b, load < 0.17 ? 2 : load < 0.4 ? 1 : 0] });
        });
        return { list, cast: createCast(shapes, list.length, ['aLook', 'aCoat', 'aBike']) };
    }, [low, shapes]);
    useEffect(() => () => rig.cast.dispose(), [rig]);
    const refs = useRef([]);
    const k = useRef(on ? (rare ? 0.12 : 1) : 0);
    const sun = useRef(null);
    useFrame(({ clock, camera, scene }, delta) => {
        k.current = damp(k.current, on ? (rare ? 0.12 : 1) : 0, 0.9, Math.min(delta, 0.1));
        const t = clock.elapsedTime;
        if (!low && !sun.current?.parent) sun.current = shadowLight(scene);
        rig.cast.begin(camera, low ? null : sun.current);
        if (k.current > 0.005) rig.list.forEach((r) => {
            const u = (r.u0 + t * r.pace) % r.lane.long;
            const seen = smooth(k.current, r.d * 0.9, r.d * 0.9 + 0.1) * smooth(u, 0, 2) * (1 - smooth(u, r.lane.long - 2, r.lane.long));
            if (seen < 0.01) return;
            const [x, y, z, turn] = laneAt(r.lane, u);
            const spot = rig.cast.seat(camera, x, y, z);
            if (!spot) return;
            const [tier, i] = spot;
            const { aLook, aCoat, aBike } = rig.cast.geos[tier].attributes;
            E.set(Math.sin(t * 1.7 + r.turn) * 0.035, turn, 0);
            // На горбу моста велосипед задирает нос
            if (r.lane.bridge) E.z = Math.atan2(laneAt(r.lane, u + 0.3)[1] - y, 0.3);
            E.order = 'YZX';
            refs.current[tier].setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E), V1.setScalar(seen)));
            aLook.setXYZW(i, ...r.look, r.turn + (t * r.pace) / 0.9);
            aCoat.setXYZW(i, ...r.coat);
            aBike.setXYZW(i, ...r.bike);
        });
        E.order = 'XYZ';
        rig.cast.end(refs.current);
    });
    return rig.cast.geos.map((geo, tier) => <instancedMesh key={tier} ref={(m) => { if (m) refs.current[tier] = m; }} args={[geo, material, rig.cast.n]} castShadow={!low && !tier} receiveShadow {...still} />);
}

const DARKNESS = 'max(clamp(1.0 - uLit * 1.4, 0.0, 1.0), uFlood)';
const PAINTS = ['#c9ccd0', '#1b1e22', '#7d8287', '#8f2420', '#22406a', '#e8e6e0', '#4a4f54', '#b0a48c', '#2f5a48'].map((c) => new THREE.Color(c));
/** Длиннее машин в этом потоке нет, метров. */
const CAR_LONG = 5;
/** Город машин: стоянка на месте канала и пробка, которая едва ползёт. plain — простые копии тех же форм. */
function Cars({ low, shapes, plain, material, on, bridge }) {
    const rig = useMemo(() => {
        const plan = planCars(low);
        const all = [...plan.parked.map((c) => ({ ...c, still: true })), ...plan.lanes.flatMap((lane) => lane.cars.map((c, i) => ({ ...c, lane, u0: ((i + c.gap * 0.16) * lane.long) / lane.cars.length, d: c.gap })))];
        return { all, fleet: createFleet(shapes, plain, all.map((c) => c.kind)) };
    }, [low, shapes, plain]);
    useEffect(() => () => rig.fleet.dispose(), [rig]);
    const refs = useRef([]);
    const sun = useRef(null);
    const st = useRef({ k: on ? 1 : 0, s: 0 });
    const bridged = useRef(bridge ? 1 : 0);
    useFrame(({ clock, camera, scene }, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.k = damp(s.k, on ? 1 : 0, 0.7, dt);
        bridged.current = damp(bridged.current, bridge ? 1 : 0, 1.4, dt);
        // Рывок на корпус и снова стоп-сигналы
        const go = smooth(Math.sin(clock.elapsedTime * 0.42), 0.35, 0.8);
        s.s += dt * go * 2.1;
        if (!low && !sun.current?.parent) sun.current = shadowLight(scene);
        rig.fleet.aim(camera, low ? null : sun.current);
        if (s.k > 0.02) rig.all.forEach((c, i) => {
            const here = smooth(s.k, 0.35 + c.d * 0.4, 0.55 + c.d * 0.42);
            if (c.still) { rig.fleet.park(i, c.x, 0, c.z, c.turn, CAR_LONG, PAINTS[c.tone], 0, here); return; }
            const u = (c.u0 + s.s) % c.lane.long;
            const p = at(c.lane.dir > 0 ? c.lane.from + u : c.lane.from + c.lane.long - u, c.lane.off);
            // Если мост стоит, под ним не проехать
            const gap = Math.abs(c.lane.off) < 5 ? 1 - bridged.current * (1 - smooth(Math.abs(-p.z - 4), 6, 8)) : 1;
            rig.fleet.park(i, p.x, 0, p.z, p.turn + (c.lane.dir * Math.PI) / 2, CAR_LONG, PAINTS[c.tone], go < 0.4 ? 1 : 0, here * gap * smooth(u, 0, 3) * (1 - smooth(u, c.lane.long - 3, c.lane.long)));
        });
        rig.fleet.show(refs.current);
    });
    return <FleetSets fleet={rig.fleet} refs={refs} material={material} shadows={!low} receiveShadow />;
}

const mill = MILLS.map((m) => ({ ...m, turn: Math.atan2(-m.x - 8, 44 - m.z) }));
function Mills({ tower, sails, material, storm }) {
    const refs = useRef([]);
    const st = useRef({ t: 0, v: storm ? 2.6 : 0.62 });
    useEffect(() => {
        mill.forEach((m, i) => place(refs.current[0], i, m.x, WATER.usual - 0.6, m.z, m.turn));
        refs.current[0].instanceMatrix.needsUpdate = true;
    }, []);
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.v = damp(s.v, storm ? 2.6 : 0.62, 0.5, dt);
        s.t += s.v * dt;
        mill.forEach((m, i) => {
            const [x, , z] = toWorld(m, [0, 0, MILL.out]);
            E.set(0, m.turn, s.t * (0.86 + m.seed * 0.3) + m.seed * 9, 'YXZ');
            refs.current[1].setMatrixAt(i, M.compose(P.set(x, WATER.usual - 0.6 + MILL.hub, z), Q.setFromEuler(E), V1.setScalar(1)));
        });
        E.order = 'XYZ';
        refs.current[1].instanceMatrix.needsUpdate = true;
    });
    return [tower, sails].map((g, i) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[i] = m; }} args={[g, material, mill.length]} {...still} />);
}

/** Глобус над университетом. Невежество сплющивает его в диск на черепахе. */
function Globe({ globe, turtle, material, flat }) {
    const [ball, beast] = [useRef(), useRef()];
    const k = useRef(flat ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, flat ? 1 : 0, 1.1, Math.min(delta, 0.1));
        const u = k.current;
        ball.current.rotation.set(0, clock.elapsedTime * 0.22, 0.41 * (1 - u));
        ball.current.scale.set(1 + 0.25 * u, 1 - 0.93 * u, 1 + 0.25 * u);
        ball.current.position.y = GLOBE.y - 0.1 * u;
        beast.current.visible = u > 0.03;
        beast.current.scale.setScalar(Math.max(NONE, u * 1.15));
    });
    return (
        <group position={[GLOBE.x, 0, GLOBE.z]}>
            <mesh ref={ball} geometry={globe} material={material} {...still} />
            <mesh ref={beast} geometry={turtle} material={material} position={[0, UNI.h + 3.85, 0]} rotation={[0, GLOBE.turn - 0.7, 0]} {...still} />
        </group>
    );
}

/** Правосудие: чаши весов качаются около равновесия, а при произволе одна перевешивает. */
function Justice({ body, scales, material, tilted }) {
    const ref = useRef();
    const k = useRef(tilted ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, tilted ? 1 : 0, 1.3, Math.min(delta, 0.1));
        ref.current.rotation.z = 0.62 * k.current + Math.sin(clock.elapsedTime * 0.7) * 0.05 * (1 - k.current);
    });
    return (
        <group position={[JUSTICE.x, JUSTICE.y, JUSTICE.z]} rotation={[0, JUSTICE.turn, 0]}>
            <mesh geometry={body} material={material} {...still} />
            <mesh ref={ref} geometry={scales} material={material} position={[0.9, 4.2, 0.2]} {...still} />
        </group>
    );
}

const court = { ...at(COURT.s, FRONT) };
court.turn -= Math.PI / 2;
const uni = { ...at(UNI.s, FRONT) };
uni.turn -= Math.PI / 2;

/** Кто где: гуляют, стоят у перил, роются в книгах, сидят на ступенях — и кого приводит каждый фактор. */
function planFolk(rand, low, plan) {
    const out = [];
    const add = (role, more) => out.push({ role, ...more });
    const n = (v) => Math.round(v * (low ? 0.55 : 1));
    for (let i = 0; i < n(64); i += 1) { const k = i % 2 ? 1 : -1; add('walk', { off: k * (17.2 + rand() * 0.7), dir: rand() < 0.5 ? 1 : -1, pace: 1 + rand() * 0.4, s: rand() * 170 }); }
    for (let i = 0; i < n(12); i += 1) { const [x, side] = [-9 + rand() * 18, i % 3 ? 1 : -1]; add('rail', { x, y: deckAt(x), z: BRIDGE.z + side * (BRIDGE.half - 1.15), face: (side * -Math.PI) / 2 }); }
    STALLS.forEach((b) => { for (let i = 0; i < n(5); i += 1) { const [x, , z] = toWorld(b, [-1.7 + i * 0.8 + rand() * 0.3, 0, 1.15 + rand() * 0.5]); add('stall', { x, z, face: b.turn + Math.PI / 2 }); } });
    for (let i = 0; i < n(14); i += 1) { const [x, , z] = toWorld(uni, [-6.5 + rand() * 13, 0, 1.9 + rand() * 1.6]); add('stall', { x, z, face: rand() * 6.28 }); }
    for (let i = 0; i < n(10); i += 1) { const [k, p] = [i % 2 ? 1 : -1, at(CAFE.s + ((i >> 1) - 2.5) * 2.5, CAFE.off)]; add('cafe', { x: p.x + k * 0.82, y: 0.03, z: p.z, face: k > 0 ? Math.PI : 0 }); }
    // Произвол: цепь у дворца, очередь на мосту к шлагбауму
    for (let i = 0; i < n(18); i += 1) { const [x, , z] = toWorld(court, [-9 + (i * 18) / (n(18) - 1), 0, 4.3 + (i % 2) * 0.1]); add('guard', { x, z, face: court.turn - Math.PI / 2 }); }
    [[2.6, 1.9], [2.7, -1.6], [6.2, 0.6]].forEach(([x, d]) => add('guard', { x, y: deckAt(x), z: BRIDGE.z + d, face: Math.PI }));
    for (let i = 0; i < n(26); i += 1) { const x = 0.4 - i * (low ? 1.0 : 0.62); add('queue', { x, y: deckAt(x), z: BRIDGE.z + 0.6 + Math.sin(i * 1.3) * 0.35, face: 0 }); }
    // Невежество: толпа у подмостков, круг у костра
    for (let i = 0; i < n(46); i += 1) { const [r, a] = [2.1 + rand() * 3.4, (rand() - 0.5) * 2.2]; const [x, , z] = toWorld(QUACK, [Math.sin(a) * r, 0, 1.4 + Math.cos(a) * r * 0.62]); add('mob', { x, z, face: Math.atan2(-(QUACK.z - z), QUACK.x - x) }); }
    { const [x, y, z] = toWorld(QUACK, [0.4, 0.9, -0.4]); add('quack', { x, y, z, face: QUACK.turn - Math.PI / 2 }); }
    for (let i = 0; i < n(12); i += 1) { const a = (i / n(12)) * 6.283; const [x, z] = [FIRE.x + Math.cos(a) * 2.9, FIRE.z + Math.sin(a) * 2.7]; add('mob', { x, z, face: Math.atan2(-(FIRE.z - z), FIRE.x - x) }); }
    // Наводнение: люди у карнизов ждут лодку
    plan.filter((h) => h.near && !h.kind && h.gable === 'flat').slice(0, 9).forEach((h) => { for (let i = 0; i < 2; i += 1) { const [x, y, z] = toWorld(h, [(i - 0.5) * 1.6, h.eaves + 0.42, -0.35]); add('roof', { x, y, z, face: h.turn - Math.PI / 2 }); } });
    return out;
}

/** До скольких метров стоят средние копии людей. */
const AFAR = 32;
const WEAR = { hood: 4, coat: 3, ladycoat: 4, woman: 3, man: 2, kid: 1 };
/** Одежда по роли: цепь — в форме, за столиками сидят, остальные — кто в чём. */
function dress(rand, p) {
    const who = p.role === 'guard' ? 'guard' : p.role === 'quack' ? 'coat' : p.role === 'cafe' ? (rand() < 0.5 ? 'sit' : 'ladysit') : pickWho(WEAR, rand());
    const list = p.role === 'guard' ? DARK : p.role === 'quack' ? ['#6a2a7a'] : p.role === 'queue' ? DRAB : COATS;
    return { who, skin: pick(rand, SKINS), coat: pick(rand, list), at: rand(), seed: lotOf(rand, who !== 'guard' && who !== 'kid' && rand() < 0.2), size: who === 'kid' ? 1.1 + rand() * 0.25 : (/lady|woman/.test(who) ? 1.62 : 1.72) + rand() * 0.16 };
}

function Crowd({ low, plan, cars, flood, dim, force }) {
    const people = useMemo(() => { const rand = seededRandom(0xa35); return planFolk(rand, low, plan).map((p) => ({ ...p, ...dress(rand, p) })); }, [low, plan]);
    const st = useRef({ cars: cars ? 1 : 0, flood: flood ? 1 : 0, dim: dim ? 1 : 0, force: force ? 1 : 0 });
    useFrame((_, delta) => {
        const s = st.current;
        Object.entries({ cars, flood, dim, force }).forEach(([k, on]) => { s[k] = damp(s[k], on ? 1 : 0, 0.85, Math.min(delta, 0.1)); });
    });
    const stand = useCallback((p, i, t, o) => {
        const s = st.current;
        const come = (k) => smooth(k, p.at * 0.6, p.at * 0.6 + 0.35);
        const sway = (pace, wide) => { o.turn += Math.sin(t * pace + p.at * 40) * wide; };
        [o.x, o.y, o.z, o.turn, o.here] = [p.x, (p.y ?? 0) + 0.02, p.z, p.face, p.role === 'roof' ? come(s.flood) : 1 - come(s.flood)];
        if (p.role === 'walk') {
            o.here *= (1 - (p.at < 0.75 ? come(s.force) : 0)) * (1 - (p.at < 0.7 ? come(s.cars) : 0));
            o.gait = t * p.pace + p.s;
            const u = (((o.gait * p.dir) % 170) + 170) % 170;
            const w = at(-26 + u, p.off);
            o.here *= smooth(u, 0, 2) * (1 - smooth(u, 168, 170));
            [o.x, o.z, o.turn] = [w.x, w.z, w.turn + (p.dir * Math.PI) / 2];
        } else if (p.role === 'rail' || p.role === 'cafe') { o.here *= (1 - come(s.force)) * (1 - come(s.cars)); sway(0.4, p.role === 'cafe' ? 0.12 : 0.35); }
        else if (p.role === 'stall') { o.here *= (1 - come(s.dim)) * (1 - come(s.force)) * (1 - come(s.cars)); sway(0.3, 0.4); }
        else if (p.role === 'guard') { o.here *= come(s.force); sway(0.5, 0.12); }
        else if (p.role === 'queue') { o.here *= come(s.force); sway(0.5, 0.3); }
        else if (p.role === 'mob') { o.here *= come(s.dim) * (1 - come(s.force)); o.y += Math.abs(Math.sin(t * 2.6 + p.at * 30)) * 0.05 * (p.at > 0.5 ? 1 : 0); }
        else if (p.role === 'quack') { o.here *= come(s.dim) * (1 - come(s.force)); o.turn += Math.sin(t * 1.3) * 0.7; }
        else if (p.role === 'roof') sway(0.8, 0.5);
    }, []);
    return <People env={AMS} city={AMS_FOLK} low={low} people={people} place={stand} near={AFAR} />;
}

/** Языки огня. list: [x, y, z, размер]. */
function Fires({ list, on }) {
    const { geometry, material } = useMemo(() => {
        const quad = new THREE.PlaneGeometry(1, 1);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        const tongues = list.flatMap(([x, y, z, k]) => [[0, 0, 1], [0.24, 0.1, 0.7], [-0.22, 0.08, 0.76], [0.04, -0.2, 0.82]].map(([a, b, w]) => [x + a * k, y, z + b * k, w * k]));
        geo.setAttribute('aFlame', new THREE.InstancedBufferAttribute(new Float32Array(tongues.flat()), 4));
        geo.setAttribute('aHeat', new THREE.InstancedBufferAttribute(new Float32Array(tongues.flatMap((_, i) => [(i * 0.37) % 1, 0.95])), 2));
        geo.instanceCount = tongues.length;
        const mat = new THREE.ShaderMaterial({ vertexShader: flameVertex, fragmentShader: flameFragment, uniforms: { uNoise: AMS.uNoise, uTime: AMS.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
        return { geometry: geo, material: mat };
    }, [list]);
    useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
    return <mesh geometry={geometry} material={material} visible={on} renderOrder={6} {...still} />;
}
const DRUMS = BARRELS.map((b) => [b.x, (Math.abs(b.z - BRIDGE.z) < 5 ? deckAt(b.x) : 0) + 0.7, b.z, 0.95]);
const PYRE = [[FIRE.x, 0.5, FIRE.z, 2.3], [FIRE.x + 0.7, 0.3, FIRE.z + 0.4, 1.5], [FIRE.x - 0.7, 0.3, FIRE.z - 0.3, 1.6]];

/** Прожекторы с крыши дворца шарят по городу. */
function Beams({ on }) {
    const refs = useRef([]);
    const rig = useMemo(() => {
        const n = 20;
        const [position, normal, index] = [[], [], []];
        for (let j = 0; j <= 1; j += 1) for (let i = 0; i <= n; i += 1) { const a = (i / n) * Math.PI * 2; const r = j ? 0.085 : 0.004; position.push(Math.cos(a) * r, j, Math.sin(a) * r); normal.push(Math.cos(a), 0, Math.sin(a)); if (!j && i < n) index.push(i, i + n + 1, i + n + 2, i, i + n + 2, i + 1); }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
        geometry.setIndex(index);
        return { geometry, material: createBeamMaterial() };
    }, []);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    useFrame(({ clock }) => {
        const t = clock.elapsedTime;
        refs.current.forEach((m, i) => { m.visible = AMS.uForce.value > 0.02; m.rotation.set(0.5 + Math.sin(t * (0.23 + i * 0.05) + i * 2) * 0.34, 0, 0.35 + Math.sin(t * (0.17 + i * 0.04) + i * 4) * 0.62); });
    });
    return [-10, 0, 10].map((a, i) => { const [x, , z] = toWorld(court, [a, 0, -4]); return <mesh key={a} ref={(m) => { if (m) refs.current[i] = m; }} visible={on} geometry={rig.geometry} material={rig.material} position={[x, COURT.h + 3, z]} scale={[120, 120, 120]} renderOrder={7} {...still} />; });
}
/** Синие маяки заливают фасады вспышками. */
function Flashes({ on }) {
    const refs = useRef([]);
    useFrame(({ clock }) => {
        const beat = clock.elapsedTime * 2.4;
        refs.current.forEach((l, i) => { l.intensity = 90 * AMS.uForce.value * Math.max(0, Math.sin(beat * (1 + i * 0.13) + i * 2.1)) ** 3; });
    });
    if (!on) return null;
    return [PATROL[0], PATROL[2]].map((p, i) => <pointLight key={p.z} ref={(m) => { if (m) refs.current[i] = m; }} position={[p.x, 4, p.z]} color="#2a5cff" intensity={0} distance={46} decay={1.5} />);
}

/** Вертолёт спасателей ходит над крышами. */
function Copter({ body, rotor, material, on }) {
    const [ship, blades] = [useRef(), useRef()];
    const k = useRef(on ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 0.7, Math.min(delta, 0.1));
        ship.current.visible = k.current > 0.03;
        if (!ship.current.visible) return;
        const t = clock.elapsedTime;
        ship.current.position.set(-9 + Math.sin(t * 0.16) * 9, 22 + (1 - k.current) * 40 + Math.sin(t * 0.7) * 0.5, -40 + Math.cos(t * 0.13) * 12);
        ship.current.rotation.set(Math.sin(t * 0.5) * 0.05, 2.5 + Math.sin(t * 0.16) * 0.5, -0.08);
        blades.current.rotation.y = t * 26;
    });
    return (
        <group ref={ship} scale={1.15}>
            <mesh geometry={body} material={material} {...still} />
            <mesh ref={blades} geometry={rotor} material={material} position={[0, 3.2, 0]} {...still} />
        </group>
    );
}

/** Дым костра и бочек. */
const smoke = (p, i, t) => {
    const pyre = AMS.uDim.value > 0.3 && i % 2 === 0;
    const drum = AMS.uForce.value > 0.3;
    const b = pyre ? FIRE : BARRELS[i % BARRELS.length];
    const life = (t * (pyre ? 0.075 : 0.11) + p.seed) % 1;
    p.x = b.x + life * (pyre ? 9 : 4) + Math.sin(life * 7 + i) * 0.5;
    p.z = b.z - life * 3;
    p.y = 1.4 + life * (pyre ? 17 : 8);
    p.size = (pyre ? 0.9 : 0.4) + life * (pyre ? 5 : 2.2);
    p.density = (pyre || drum ? 0.5 : 0) * smooth(life, 0, 0.08) * (1 - life) ** 1.5;
    p.heat = Math.exp(-life * 14) * 0.6;
    p.age = life * 2;
};
/** Выхлоп: сизая мгла стелется по мостовой. */
const exhaust = (p, i, t) => {
    const life = (t * 0.05 + p.seed) % 1;
    const w = at(-26 + ((i * 0.618) % 1) * 150, (((i * 0.381) % 1) - 0.5) * 32);
    p.x = w.x + life * 4;
    p.z = w.z;
    p.y = 0.7 + life * 5;
    p.size = 2.4 + life * 6;
    p.density = 0.2 * smooth(life, 0, 0.2) * (1 - life);
    p.age = life * 2;
};
/** Водяная пыль над проёмом дамбы. */
const breach = at(12 + 0.86 * 160, 168);
const spray = (p, i, t) => {
    const life = (t * 0.22 + p.seed) % 1;
    p.x = breach.x + (((i * 0.618) % 1) - 0.5) * 22 - life * 8;
    p.z = breach.z + (((i * 0.381) % 1) - 0.5) * 22 + life * 8;
    p.y = 0.5 + Math.sin(life * Math.PI) * 9;
    p.size = 3.5 + life * 8;
    p.density = 0.42 * smooth(life, 0, 0.12) * (1 - life);
    p.age = life;
};

/** Метка дамбы висит на луче к мельнице, но ближе: иначе её не разглядеть. */
const toMill = (i, k) => new THREE.Vector3(...EYE).lerp(P.set(MILLS[i].x, 27, MILLS[i].z), k).toArray();
const DAM = toMill(1, 0.42);
/** На узком экране мельница у пролома за краем — метка у другой, между башней и дворцом. */
const DAM_TALL = toMill(4, 0.2);

export function Amsterdam() {
    const tall = useThree((st) => st.size.width < st.size.height);
    const cars = useReversed('cycling');
    const flood = useReversed('dikes');
    const dim = useReversed('education');
    const force = useReversed('law');
    const low = useStore.getState().quality === 'low';

    const town = useMemo(() => {
        AMS.uNoise.value = noiseTexture();
        const plan = planHouses();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = SIGNS;
        drawSigns(canvas.getContext('2d'));
        const signs = new THREE.CanvasTexture(canvas);
        signs.colorSpace = THREE.SRGBColorSpace;
        signs.anisotropy = 8;
        const rows = rowsTexture(plan);
        AMS.uSigns.value = signs;
        AMS.uRows.value = rows;
        const elms = planElms();
        return { plan, textures: [signs, rows], elms: [0, 1, 2].map((k) => elms.filter((e) => !e.far && e.kind === k)), grove: [true, false].map((mid) => elms.filter((e) => e.far && (Math.hypot(e.p[0] - EYE[0], e.p[2] - EYE[2]) < 135) === mid)), herd: planHerd() };
    }, []);
    useEffect(() => () => town.textures.forEach((t) => t.dispose()), [town]);

    const shapes = useMemo(() => ({
        houses: housesGeometry(town.plan, !low),
        porch: porchGeometry(town.plan),
        signs: signsGeometry(town.plan),
        banner: bannerGeometry(),
        ground: groundGeometry(!low),
        ...waterShapes(!low),
        fill: fillGeometry(),
        walls: wallsGeometry(),
        dike: dikeGeometry(0),
        gap: dikeGeometry(1),
        torrent: breachGeometry(),
        sea: seaGeometry(),
        bridge: bridgeGeometry(),
        drawbridge: drawbridgeGeometry(),
        props: propsGeometry(),
        stone: stoneGeometry(),
        tower: towerGeometry(),
        globe: globeGeometry(),
        turtle: turtleGeometry(),
        justice: justiceGeometry(),
        scales: scalesGeometry(),
        stall: stallGeometry(),
        mill: millGeometry(),
        sails: sailsGeometry(),
        cow: cowGeometry(),
        sailboat: sailboatGeometry(),
        galleon: galleonGeometry(),
        homes0: houseboatGeometry(0),
        homes1: houseboatGeometry(1),
        homes2: houseboatGeometry(2),
        cruiser: cruiserGeometry(),
        sloop: sloopGeometry(),
        barge: bargeGeometry(!low),
        swan: swanGeometry(),
        dinghy: dinghyGeometry(),
        copter: copterGeometry(),
        rotor: rotorGeometry(),
        bike: bikeGeometry(!low),
        rider: cyclistGeometry(!low),
        farRider: farCyclistGeometry(),
        farBike: bikeGeometry(false, true),
        tinyElm: elmGeometry(5, false, 110),
        elm0: elmGeometry(1, !low),
        elm1: elmGeometry(2, !low),
        elm2: elmGeometry(3, !low),
        farElm: elmGeometry(4, false),
        sedan: carGeometry(0),
        small: carGeometry(2),
        plainSedan: carGeometry(0, { plain: true }),
        plainSmall: carGeometry(2, { plain: true }),
        farSedan: farCarGeometry(0),
        farJeep: farCarGeometry(2),
        flotsam0: flotsamGeometry(0),
        flotsam1: flotsamGeometry(1),
        flotsam2: flotsamGeometry(2),
        patrol: patrolGeometry(),
        block: blockGeometry(),
        quack: quackGeometry(),
        quackSign: quackSignGeometry(),
        pyre: pyreGeometry(),
    }), [low, town]);
    useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);
    const riderShapes = useMemo(() => [shapes.rider, shapes.farRider], [shapes]);
    const carShapes = useMemo(() => [shapes.sedan, shapes.small, shapes.farSedan, shapes.farJeep], [shapes]);
    const plainCars = useMemo(() => [shapes.plainSedan, shapes.plainSmall, shapes.farSedan, shapes.farJeep], [shapes]);
    const patrol = useMemo(() => {
        const geo = dressed(shapes.patrol, PATROL.length, ['aPaint']);
        PATROL.forEach((_, i) => geo.attributes.aPaint.setXYZW(i, 0.012, 0.014, 0.018, 1));
        return { geo, items: PATROL.map((p) => ({ p: [p.x, Math.abs(p.z - BRIDGE.z) < 2 ? deckAt(p.x) : 0, p.z], r: p.turn })) };
    }, [shapes]);
    useEffect(() => () => patrol.geo.dispose(), [patrol]);
    const materials = useMemo(() => ({
        house: createHouseMaterial(),
        ground: createGroundMaterial(),
        fill: createGroundMaterial(true),
        quay: createQuayMaterial(),
        // Днём фонари не горят, в паводок в городе нет тока
        thing: createThingMaterial({ rough: 0.65, dark: DARKNESS }),
        gold: createThingMaterial({ rough: 0.36, metal: 0.25 }),
        cloth: createThingMaterial({ side: THREE.DoubleSide, rough: 0.8, dark: DARKNESS }),
        car: createThingMaterial({ form: 'car', rough: 0.35 }),
        rider: createRiderMaterial(),
        sign: createSignMaterial(),
        sea: createSeaMaterial(),
        torrent: createBreachMaterial(),
    }), []);
    useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
    const parked = useMemo(() => { const all = planParked(low); return [all.filter(close), all.filter((b) => !close(b))]; }, [low]);

    const mood = flood ? 'storm' : force ? 'force' : dim ? 'dim' : cars ? 'cars' : 'may';
    const { zenith, horizon } = MOOD[mood];
    const afloat = !cars || flood;
    const quiet = !flood && !cars;

    return (
        <group>
            <Atmosphere
                sky={{ top: `#${zenith.getHexString()}`, horizon: `#${horizon.getHexString()}`, bottom: '#4a4c46', sunColor: { may: '#ffe9c4', cars: '#d8b888', storm: '#8f9aa2', dim: '#e8a070', force: '#6a86b8' }[mood], sunDir: SUN, sunSize: 0.01, dome: false, haze: { may: 0.35, cars: 0.4, storm: 0, dim: 0.35, force: 0 }[mood], stars: 0 }}
                fog={{ color: { may: '#b8cedd', cars: '#a8987c', storm: '#7b888f', dim: '#967b6e', force: '#465a74' }[mood], near: mood === 'may' ? 160 : 60, far: { may: 1500, cars: 520, storm: 560, dim: 800, force: 760 }[mood] }}
                sun={{ position: SUN.map((v) => v * 60), color: { may: '#fff0d4', cars: '#e8c898', storm: '#aebac4', dim: '#ffb888', force: '#8aa8e0' }[mood], intensity: { may: 4.3, cars: 2.3, storm: 0.7, dim: 2.1, force: 0.7 }[mood], disk: 0.012 }}
                hemi={{ sky: { may: '#a8c8f0', cars: '#b0a890', storm: '#94a4b0', dim: '#9a9cb4', force: '#6a80ac' }[mood], ground: '#6a5a48', intensity: { may: 1.15, cars: 1.1, storm: 1.05, dim: 0.85, force: 0.72 }[mood] }}
            />
            <Climate mood={MOOD[mood]} cars={cars} flood={flood} dim={dim} force={force} low={low} />
            {/* Порядок — от ближнего к дальнему: закрытое не считается дважды */}
            <group renderOrder={1}>
                <mesh geometry={shapes.houses} material={materials.house} castShadow={!low} receiveShadow {...still} />
                {/* Засыпали канал — разобрали и мост, если на нём не стоит пост */}
                <Comes on={!cars || force} drop={4.6} speed={0.8}><mesh geometry={shapes.bridge} material={materials.thing} castShadow={!low} receiveShadow {...still} /></Comes>
            </group>
            <group renderOrder={2}>
                <mesh geometry={shapes.ground} material={materials.ground} receiveShadow {...still} />
                <mesh geometry={shapes.walls} material={materials.quay} receiveShadow {...still} />
                <Fill geometry={shapes.fill} material={materials.fill} />
            </group>
            <group renderOrder={3}>
                <MirrorFloor low={low} fragment={waterFragment} uniforms={AMS} size={[720, 480]} position={BASIN} level={waterLevel} shape={() => (AMS.uLevel.value < -0.02 ? shapes.banks : shapes.spill)} />
            </group>
            <group renderOrder={4} userData={DRY}>
                <mesh geometry={shapes.dike} material={materials.ground} {...still} />
                <Gap geometry={shapes.gap} material={materials.ground} torrent={shapes.torrent} torrentMaterial={materials.torrent} />
                <mesh geometry={shapes.sea} material={materials.sea} {...still} />
            </group>
            <group renderOrder={5}>
                <Dome />
            </group>
            <SkyPanorama pano={CLOUDS} fragment={cloudFragment} uniforms={CLOUD_INPUT} clock={AMS.uTime} power={1} size={low ? [768, 192] : [1536, 384]} steps={low ? 16 : 32} />

            <mesh geometry={shapes.stone} material={materials.thing} receiveShadow {...still} />
            <mesh geometry={shapes.tower} material={materials.thing} {...still} />
            <mesh geometry={shapes.drawbridge} material={materials.thing} {...still} />
            <mesh geometry={shapes.signs} material={materials.sign} {...still} />
            <mesh geometry={shapes.banner} material={materials.sign} visible={force} {...still} />
            <Globe globe={shapes.globe} turtle={shapes.turtle} material={materials.gold} flat={dim} />
            <Justice body={shapes.justice} scales={shapes.scales} material={materials.gold} tilted={force} />

            {town.elms.map((items, k) => <InstancedSet key={k} geometry={shapes[`elm${k}`]} material={materials.cloth} items={items} hidden={cars} hideFilter={(e) => e.d < 0.72} castShadow={!low} />)}
            {/* Этого из воды не видно: мешает стенка набережной или дома */}
            <group userData={DRY}>
                <mesh geometry={shapes.porch} material={materials.cloth} castShadow={!low} receiveShadow {...still} />
                <mesh geometry={shapes.props} material={materials.cloth} castShadow={!low} receiveShadow {...still} />
                {town.grove.map((items, k) => <InstancedSet key={k} geometry={k ? shapes.tinyElm : shapes.farElm} material={materials.cloth} items={items} hidden={cars} hideFilter={(e) => e.d < 0.5} castShadow={false} receiveShadow={false} />)}
                {parked.map((items, k) => <InstancedSet key={k} geometry={k ? shapes.farBike : shapes.bike} material={materials.thing} items={items} hidden={cars} hideFilter={(b) => b.d > 0.06} castShadow={!low && !k} />)}
                <Riders low={low} shapes={riderShapes} material={materials.rider} on={quiet} rare={force || dim} />
                <Cars low={low} shapes={carShapes} plain={plainCars} material={materials.car} on={cars && !flood} bridge={force} />
                <Crowd low={low} plan={town.plan} cars={cars} flood={flood} dim={dim} force={force} />
                {STALLS.map((b) => <group key={b.s} position={[b.x, 0, b.z]} rotation={[0, b.turn, 0]}><Comes on={!dim}><mesh geometry={shapes.stall} material={materials.cloth} castShadow={!low} receiveShadow {...still} /></Comes></group>)}
                <Mills tower={shapes.mill} sails={shapes.sails} material={materials.cloth} storm={flood} />
                <InstancedSet geometry={shapes.cow} material={materials.thing} items={town.herd} hidden={flood} castShadow={false} receiveShadow={false} />
                <InstancedSet geometry={shapes.sailboat} material={materials.cloth} items={SAILS} hidden={flood} castShadow={false} receiveShadow={false} />
                <group position={[GALLEON.x, WATER.sea, GALLEON.z]} rotation={[0, GALLEON.turn, 0]}><Comes on={!flood} drop={26} speed={0.5}><mesh geometry={shapes.galleon} material={materials.cloth} {...still} /></Comes></group>
            </group>

            {[0, 1, 2].map((k) => <Fleet key={k} low={low} geometry={shapes[`homes${k}`]} material={materials.thing} spots={MOORED.filter((b) => b.kind === k)} on={afloat} />)}
            <Fleet low={low} geometry={shapes.barge} material={materials.cloth} spots={BARGES} on={quiet} />
            <Fleet low={low} geometry={shapes.cruiser} material={materials.thing} spots={CRUISERS} on={quiet} />
            <Fleet low={low} geometry={shapes.sloop} material={materials.thing} spots={SLOOPS} on={quiet && !force} />
            <Paddlers low={low} geometry={shapes.swan} material={materials.thing} list={SWANS} on={quiet} />
            {FLOTSAM.map((list, k) => <Paddlers key={k} low={low} geometry={shapes[`flotsam${k}`]} material={materials.thing} list={list} on={flood} />)}
            <Paddlers low={low} geometry={shapes.dinghy} material={materials.thing} list={RESCUE} on={flood} />


            {/* Произвол: шлагбаум, маяки, прожекторы, бочки с огнём */}
            <Comes on={force && !flood}><mesh geometry={shapes.block} material={materials.thing} castShadow={!low} {...still} /></Comes>
            <InstancedSet geometry={patrol.geo} material={materials.car} items={patrol.items} hidden={!force || flood} castShadow={!low} />
            <Fires list={DRUMS} on={force && !flood} />
            <Beams on={force} />
            <Flashes on={force && !flood} />
            <GlowLight position={[BARRELS[1].x, 3.4, BARRELS[1].z]} color="#ff8a3a" intensity={26} on={force && !flood} distance={18} flicker={1} />
            {/* Невежество: чудо-масло, костёр из книг */}
            <group position={[QUACK.x, 0, QUACK.z]} rotation={[0, QUACK.turn, 0]}><Comes on={dim && !flood}><mesh geometry={shapes.quack} material={materials.cloth} castShadow={!low} {...still} /></Comes></group>
            <Comes on={dim}><mesh geometry={shapes.quackSign} material={materials.sign} {...still} /></Comes>
            <group position={[FIRE.x, 0, FIRE.z]}><Comes on={dim && !flood}><mesh geometry={shapes.pyre} material={materials.thing} {...still} /></Comes></group>
            <Fires list={PYRE} on={dim && !flood} />
            <GlowLight position={[FIRE.x, 3, FIRE.z]} color="#ff7a2a" intensity={60} on={dim && !flood} distance={30} flicker={1} />

            <Copter body={shapes.copter} rotor={shapes.rotor} material={materials.thing} on={flood} />
            <Rain count={low ? 900 : 2200} area={[80, 34, 80]} center={[-6, 15, 8]} amount={flood ? 1 : 0} color="#c9d6de" wind={7} />
            <Puffs env={AMS} count={low ? 26 : 54} tint="#4a4442" place={smoke} on={(dim || force) && !flood} />
            <Puffs env={AMS} count={low ? 24 : 50} tint="#8d8272" place={exhaust} on={cars && !flood} />
            <Puffs env={AMS} count={low ? 16 : 34} tint="#dfe6e8" place={spray} on={flood} />
            <Flock count={low ? 12 : 22} center={[-6, 17, -34]} radius={[24, 22]} speed={0.32} formation="swarm" scattered={flood} gone={cars || force} color="#f4f4f0" size={0.55} seed={61} />

            <Marker id="cycling" position={[HALF + 2.5, 8.4, BRIDGE.z - 3]} color="#ffd27a" reverseColor="#c8a878" />
            <Marker id="dikes" position={tall ? DAM_TALL : DAM} color="#8fd8ff" reverseColor="#6fb8e8" />
            <Marker id="education" position={[GLOBE.x, GLOBE.y + 7.5, GLOBE.z]} color="#ffe0a0" reverseColor="#c890e0" />
            <Marker id="law" position={[JUSTICE.x, JUSTICE.y + 8.5, JUSTICE.z]} color="#fff0c8" reverseColor="#6f9aff" />
        </group>
    );
}
