import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { dressed, robeGeometry, walkerGeometry } from '../../lib/cityForms';
import { noiseTexture } from '../../lib/noiseTexture';
import { BOARDS, drawBoards } from '../../lib/posters';
import { lakeVertex } from '../../lib/shaders/lake';
import {
    CLOUDS,
    MUMBAI,
    bayFragment,
    createBeamMaterial,
    createBoardMaterial,
    createCityMaterial,
    createDancerMaterial,
    createLandMaterial,
    createThingMaterial,
    squareFragment,
} from '../../lib/shaders/mumbai';
import { cloudFragment } from '../../lib/shaders/sky';
import {
    AMBULANCES,
    CAR,
    CINEMA,
    CLINIC,
    CLOUD,
    COWS,
    CROSS,
    DANCERS,
    RAIL,
    SEA,
    SET,
    SUN,
    TOWERS,
    ambulanceGeometry,
    banyanGeometry,
    beamsGeometry,
    boardsGeometry,
    bridgeGeometry,
    cinemaGeometry,
    cityGeometry,
    clinicGeometry,
    cowGeometry,
    crewGeometry,
    dancerGeometry,
    glowTextures,
    groundAt,
    hangersGeometry,
    landGeometry,
    makeStreet,
    outlineTexture,
    pipeAt,
    pipesGeometry,
    planCity,
    planForest,
    planGardens,
    railGeometry,
    rideGeometry,
    roofsGeometry,
    squareGeometry,
    toWorld,
    trainGeometry,
    wardGeometry,
} from '../../lib/mumbaiForms';
import { Atmosphere, Flock, GlowLight, InstancedSet, Marker, Rain, seededRandom, useReversed } from './kit';
import { MirrorFloor } from './MirrorFloor';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';
import { Traffic } from './StreetLife';

/**
 * МУМБАИ — муссонный вечер: на мокрой площади снимают танец, за стеной идёт
 * электричка с людьми в дверях, выше — жестяные крыши, над ними башни в
 * тучах. Формы — в lib/mumbaiForms.js, материалы — в lib/shaders/mumbai.js,
 * афиши — в lib/posters.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_INPUT = {
    uNoise: MUMBAI.uNoise,
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uCloudSun: { value: new THREE.Color(0.30, 0.30, 0.30) },
    uCloudShade: { value: new THREE.Color(0.085, 0.105, 0.130) },
    uCloudHaze: { value: new THREE.Color('#7f929f') },
    uCover: { value: 0.9 },
};

/** Ливень; просвет после дождя над опустевшим городом; белёсый воздух эпидемии. */
const MOOD = {
    rain: { sun: [0.62, 0.50, 0.36], ambient: [0.20, 0.25, 0.31], horizon: '#7f929f', zenith: '#333f4c', cloud: [0.30, 0.30, 0.30], shade: [0.085, 0.105, 0.130] },
    calm: { sun: [0.78, 0.70, 0.52], ambient: [0.27, 0.31, 0.33], horizon: '#a3b0b0', zenith: '#5a6a74', cloud: [0.52, 0.50, 0.46], shade: [0.17, 0.195, 0.215] },
    sick: { sun: [0.46, 0.44, 0.34], ambient: [0.22, 0.25, 0.25], horizon: '#87918c', zenith: '#404a4b', cloud: [0.27, 0.28, 0.26], shade: [0.095, 0.110, 0.112] },
    fair: { sun: [0.95, 0.72, 0.44], ambient: [0.25, 0.28, 0.33], horizon: '#a69f96', zenith: '#43536a', cloud: [0.58, 0.46, 0.36], shade: [0.12, 0.135, 0.17] },
};
Object.values(MOOD).forEach((m) => Object.keys(m).forEach((k) => { m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    MUMBAI.uSunCol.value.lerp(m.sun, k);
    MUMBAI.uAmbient.value.lerp(m.ambient, k);
    MUMBAI.uHorizon.value.lerp(m.horizon, k);
    MUMBAI.uZenith.value.lerp(m.zenith, k);
    CLOUD_INPUT.uCloudSun.value.lerp(m.cloud, k);
    CLOUD_INPUT.uCloudShade.value.lerp(m.shade, k);
    CLOUD_INPUT.uCloudHaze.value.lerp(m.horizon, k);
};

function Climate({ mood, lost, plague, dark, equal }) {
    const goal = { uLost: lost ? 1 : 0, uPlague: plague ? 1 : 0, uDark: dark ? 1 : 0, uEqual: equal ? 1 : 0 };
    useEffect(() => {
        setMood(mood, 1);
        Object.entries(goal).forEach(([k, v]) => { MUMBAI[k].value = v; });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        MUMBAI.uTime.value = state.clock.elapsedTime;
        Object.entries(goal).forEach(([k, v]) => { MUMBAI[k].value = damp(MUMBAI[k].value, v, k === 'uDark' ? 1.4 : 0.55, dt); });
        setMood(mood, 1 - Math.exp(-0.8 * dt));
    });
    return null;
}

/** Бухта за трущобами. */
function Bay() {
    const rig = useMemo(() => ({
        geometry: new THREE.PlaneGeometry(1500, 700).rotateX(-Math.PI / 2).translate(-60, SEA, -480),
        material: new THREE.ShaderMaterial({ vertexShader: lakeVertex, fragmentShader: bayFragment, uniforms: { ...MUMBAI, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } } }),
    }), []);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    useFrame(({ scene }) => {
        if (!scene.fog) return;
        rig.material.uniforms.uFog.value.copy(scene.fog.color);
        rig.material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    return <mesh geometry={rig.geometry} material={rig.material} raycast={() => null} />;
}

/**
 * Электричка. Люди висят в дверях — своя сетка на каждый вагон. В пустом
 * городе состав останавливается на виду и зарастает.
 */
function Train({ track, dir, speed, every, shift, shapes, material, people, stopped, empty }) {
    const cars = 9;
    const refs = useRef([]);
    const st = useRef({ v: stopped ? 0 : speed, s: stopped ? 150 + cars * CAR.long * 0.45 : shift });
    const crowd = useRef(empty ? 0 : 1);
    useFrame((_, delta) => {
        const dt = Math.min(delta, 0.1);
        const r = st.current;
        const at = r.s % every;
        const head = at - 150;
        const halt = stopped && head > cars * CAR.long * 0.42 && head < cars * CAR.long * 0.62;
        r.v = damp(r.v, halt ? 0 : speed, halt ? 1.8 : 0.6, dt);
        r.s += r.v * dt;
        crowd.current = damp(crowd.current, empty ? 0 : 1, 1.2, dt);
        const [mid, ends, folk] = refs.current;
        for (let i = 0; i < cars; i += 1) {
            const x = (head - i * CAR.long) * dir;
            const seen = Math.abs(x) < 165 ? 1 : 0.0001;
            const end = i === 0 || i === cars - 1;
            Q.setFromAxisAngle(UP, end && (dir > 0) === (i !== 0) ? Math.PI : 0);
            (end ? ends : mid).setMatrixAt(end ? (i ? 1 : 0) : i - 1, M.compose(P.set(x, RAIL.y, track), Q, V1.setScalar(seen)));
            const k = seen * (crowd.current > 0.04 ? 1 : 0.0001);
            folk.setMatrixAt(i, M.compose(P, Q.identity(), V1.set(k, k, k * Math.max(crowd.current, 0.01))));
        }
        refs.current.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    });
    return [[shapes.car, cars - 2, material], [shapes.head, 2, material], [shapes.hangers, cars, people]].map(([g, n, mat], k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, mat, n]} frustumCulled={false} raycast={() => null} />);
}

const SKINS = ['#8a5a3a', '#6f452c', '#9c6a44', '#7d5033', '#5f3a26'];
const SHIRTS = ['#d8d4c8', '#3f6fa8', '#7a2f2a', '#c9a03a', '#4a6f58', '#8f9aa6', '#2a3040', '#b0b8c0', '#5a4a6a', '#22262c'];
const SARIS = ['#c8264a', '#e07a1c', '#2f8f6a', '#d8a81c', '#7a2f8f', '#1f6fa8', '#d84f8a', '#b01f1f'];
const pick = (rand, list) => new THREE.Color(list[Math.floor(rand() * list.length)]);

/** Кто где: очередь за билетом, зеваки у съёмки, прохожие, очередь к врачу, люди на трубе и на мосту. */
function planFolk(rand, low) {
    const out = [];
    const add = (role, more) => out.push({ role, ...more });
    const line = low ? 15 : 24;
    for (let i = 0; i < line; i += 1) {
        const [x, , z] = toWorld(CINEMA, [6.4 - i * 0.62 + (rand() - 0.5) * 0.3, 0, 4 + (i % 2) * 0.55 + (rand() - 0.5) * 0.4]);
        add('ticket', { x, z, face: Math.PI / 2 + CINEMA.turn + (rand() - 0.5) * 0.9 });
    }
    const gawk = low ? 14 : 26;
    for (let i = 0; i < gawk; i += 1) {
        const a = -0.5 + (i / (gawk - 1)) * 2.9 + (rand() - 0.5) * 0.06;
        const r = 7.4 + (i % 2) * 0.9 + rand() * 0.6;
        const [x, z] = [SET.x + Math.cos(a) * r * 1.12, SET.z - 0.4 + Math.sin(a) * r * 0.86];
        if (z > 9.2 || (x < 3.6 && z > 6.6)) continue;
        add('gawk', { x, z, face: Math.atan2(z - SET.z, SET.x - x) });
    }
    // Очередь к врачу: 8 обычных больных, остальные приходят с эпидемией
    for (let i = 0; i < 20; i += 1) add('sick', { x: -8.6 - i * 1.3, z: 7.2, face: Math.PI, late: i >= 0 && i % 2 === 1 });
    for (let i = 0; i < 7; i += 1) { const [x, , z] = toWorld(CLINIC, [-3.6 + i * 1.1, 0, 2.3]); add('stay', { x, z, face: Math.PI / 2 + CLINIC.turn + (rand() - 0.5) }); }
    [[-9.4, 2.5], [-10.6, 2.6], [-8.6, 2.2], [-11.8, 1.4], [-13.7, 6.1], [-15.6, 5.8]].forEach(([x, z]) => add('stay', { x, z, face: Math.PI / 2 + (rand() - 0.5) * 1.6 }));
    const walk = low ? 46 : 96;
    for (let i = 0; i < walk; i += 1) {
        const u = rand();
        const lane = u < 0.36 ? [8.6, 0.8, 34] : u < 0.52 ? [-3.4, 1, 24] : u < 0.86 ? [19.6, 2.4, 34] : null;
        if (lane) add('walk', { z: lane[0] + (rand() - 0.5) * 2 * lane[1], span: lane[2], dir: rand() > 0.5 ? 1 : -1, pace: 1 + rand() * 0.5 });
        else add('cross', { x: 2 + rand() * 2.8, dir: rand() > 0.5 ? 1 : -1, pace: 1.1 + rand() * 0.4 });
    }
    for (let i = 0; i < (low ? 14 : 26); i += 1) add('pipe', { off: rand() > 0.5 ? 1.25 : -1.25, dir: rand() > 0.5 ? 1 : -1, pace: 0.9 + rand() * 0.4 });
    for (let i = 0; i < (low ? 8 : 16); i += 1) add('bridge', { x: -38 + (rand() - 0.5) * 2.6, dir: rand() > 0.5 ? 1 : -1, pace: 1 + rand() * 0.4 });
    return out.map((p) => ({ ...p, seed: rand(), size: 1.52 + rand() * 0.24, woman: rand() < 0.45 }));
}

/** Толпа: город редеет от упадка и болезни, а у погасшего кинотеатра никого. */
function Crowd({ low, lost, plague, dark }) {
    const rig = useMemo(() => {
        const rand = seededRandom(0x3e1);
        const people = planFolk(rand, low);
        // 0 под зонтом, 1 без зонта, 2 в сари или курте
        // Ближе сорока метров камера не подходит: простых фигур хватает
        const shapes = [walkerGeometry(true, false), walkerGeometry(false, false), robeGeometry(false)];
        const count = [0, 0, 0];
        people.forEach((p) => {
            const wet = rand() < (p.role === 'pipe' ? 0.35 : p.role === 'stay' ? 0.1 : 0.62);
            p.kind = wet ? 0 : p.woman ? 2 : 1;
            p.slot = count[p.kind];
            count[p.kind] += 1;
            p.skin = pick(rand, SKINS);
            p.coat = pick(rand, p.woman ? SARIS : SHIRTS);
            p.hair = p.kind === 2 ? 0.88 + rand() * 0.1 : rand() * 0.14 + Math.floor(rand() * 5) * 0.1429;
        });
        const geos = shapes.map((g, k) => dressed(g, Math.max(1, count[k]), ['aLook', 'aCoat']));
        people.forEach((p) => { geos[p.kind].attributes.aLook.setXYZW(p.slot, p.skin.r, p.skin.g, p.skin.b, -1); geos[p.kind].attributes.aCoat.setXYZW(p.slot, p.coat.r, p.coat.g, p.coat.b, p.hair); });
        return { people, shapes, geos, count, material: createThingMaterial({ form: 'people', side: THREE.DoubleSide, rough: 0.75 }) };
    }, [low]);
    useEffect(() => () => { rig.geos.forEach((g) => g.dispose()); rig.shapes.forEach((g) => g.dispose()); rig.material.dispose(); }, [rig]);
    const refs = useRef([]);
    const st = useRef({ lost: lost ? 1 : 0, plague: plague ? 1 : 0, dark: dark ? 1 : 0 });
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime;
        const dt = Math.min(delta, 0.1);
        const s = st.current;
        s.lost = damp(s.lost, lost ? 1 : 0, 0.8, dt);
        s.plague = damp(s.plague, plague ? 1 : 0, 0.8, dt);
        s.dark = damp(s.dark, dark ? 1 : 0, 1, dt);
        rig.people.forEach((p) => {
            const fade = (k) => 1 - smooth(k, p.seed * 0.6, p.seed * 0.6 + 0.35);
            let [x, y, z, face, gait] = [p.x, 0, p.z, p.face, -1];
            let here = fade(s.lost);
            const go = t * p.pace + p.seed * 400;
            if (p.role === 'ticket' || p.role === 'gawk') { here *= fade(s.dark) * fade(s.plague); face += Math.sin(t * 0.6 + p.seed * 40) * 0.18; }
            else if (p.role === 'sick') { here *= p.late ? 1 - fade(s.plague) : p.seed < 0.45 ? 1 : 1 - fade(s.plague); face += Math.sin(t * 0.4 + p.seed * 30) * 0.12; }
            else if (p.role === 'stay') { here *= p.seed < 0.5 ? 1 : fade(s.plague); face += Math.sin(t * 0.5 + p.seed * 40) * 0.25; }
            else {
                here *= p.seed < 0.12 ? 1 : fade(s.plague);
                gait = go;
                const turn = (span) => { const u = (((go * p.dir) % span) + span) % span; here *= smooth(u, 0, 1.2) * (1 - smooth(u, span - 1.2, span)); return u; };
                if (p.role === 'walk') { x = turn(p.span * 2) - p.span; face = p.dir > 0 ? 0 : Math.PI; }
                else if (p.role === 'cross') { z = 7.6 + turn(12); face = p.dir > 0 ? -Math.PI / 2 : Math.PI / 2; }
                else if (p.role === 'bridge') { y = 7.05; z = RAIL.z0 + 0.8 - turn(19); face = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
                else { const q = pipeAt(turn(150) / 165 + 0.02, p.off); [x, y, z] = q; face = q[3] + (p.dir > 0 ? 0 : Math.PI); }
            }
            E.set(0, face, 0);
            refs.current[p.kind].setMatrixAt(p.slot, M.compose(P.set(x, y, z), Q.setFromEuler(E), V1.setScalar(Math.max(p.size * here, 0.0001))));
            rig.geos[p.kind].attributes.aLook.setW(p.slot, gait < 0 ? -1 : (gait / (p.size * 0.42)) * Math.PI);
        });
        refs.current.forEach((mesh, k) => { mesh.instanceMatrix.needsUpdate = true; rig.geos[k].attributes.aLook.needsUpdate = true; });
    });
    return rig.geos.map((g, k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, rig.material, Math.max(1, rig.count[k])]} castShadow={!low} frustumCulled={false} raycast={() => null} />);
}

/** Танец под дождём: строй и пара впереди движутся на один счёт. */
function Dancers({ low, off }) {
    const rig = useMemo(() => {
        const rand = seededRandom(0xda9ce);
        const shapes = [dancerGeometry(false, !low), dancerGeometry(true, !low)];
        const sets = shapes.map((g, k) => { const list = DANCERS.filter((d) => d.woman === k); return { list, geo: dressed(g, list.length, ['aLook', 'aCoat']) }; });
        const rows = [['#e8e2d2', '#1f4f9a'], ['#d8263f', '#e8a51c']];
        sets.forEach(({ list, geo }, k) => list.forEach((d, i) => {
            const skin = pick(rand, SKINS);
            const cloth = new THREE.Color(d.lead ? (k ? '#e01f4a' : '#f4efe2') : rows[k][i % 2]);
            geo.attributes.aLook.setXYZW(i, skin.r, skin.g, skin.b, (rand() - 0.5) * 0.25);
            geo.attributes.aCoat.setXYZW(i, cloth.r, cloth.g, cloth.b, d.lead ? 0 : 1);
        }));
        return { shapes, sets, material: createDancerMaterial() };
    }, [low]);
    useEffect(() => () => { rig.shapes.forEach((g) => g.dispose()); rig.sets.forEach((s) => s.geo.dispose()); rig.material.dispose(); }, [rig]);
    const refs = useRef([]);
    const k = useRef(off ? 0 : 1);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, off ? 0 : 1, 1.2, Math.min(delta, 0.1));
        const beat = clock.elapsedTime * 6.6;
        const bar = beat / 25.13;
        const move = Math.floor(bar) % 4;
        const u = bar % 1;
        rig.sets.forEach(({ list }, n) => {
            refs.current[n].visible = k.current > 0.02;
            list.forEach((d, i) => {
                // На четвёртой фразе все кружатся, на второй строй идёт в сторону и назад
                const spin = move === 3 ? smooth(u, 0.1, 0.9) * Math.PI * 4 : 0;
                const slide = move === 1 ? Math.sin(u * Math.PI * 2) * 0.8 : 0;
                const near = d.lead ? Math.sin(beat * 0.125) * 0.35 * (d.woman ? 1 : -1) : 0;
                const hop = d.lead ? 0 : Math.max(0, Math.sin(beat * 0.5)) * 0.05;
                Q.setFromAxisAngle(UP, -Math.PI / 2 + spin + (d.lead ? near * 1.6 : 0) + Math.sin(beat * 0.25) * 0.2);
                refs.current[n].setMatrixAt(i, M.compose(P.set(d.x + slide + near, hop, d.z), Q, V1.setScalar(Math.max(0.0001, (d.woman ? 1.72 : 1.86) * smooth(k.current, 0, 0.5)))));
            });
            refs.current[n].instanceMatrix.needsUpdate = true;
        });
    });
    return rig.sets.map(({ list, geo }, n) => <instancedMesh key={geo.uuid} ref={(m) => { if (m) refs.current[n] = m; }} args={[geo, rig.material, list.length]} frustumCulled={false} raycast={() => null} />);
}

/** Группа, которая приходит и уходит с фактором: вырастает из земли. */
function Comes({ on, children }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame((_, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 1.1, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.02;
        ref.current.scale.set(1, Math.max(0.001, k.current), 1);
    });
    return <group ref={ref}>{children}</group>;
}

/** Мелочь на жести уходит вместе с лачугами. */
function Roofs({ geometry, material }) {
    const ref = useRef();
    useFrame(() => {
        const k = MUMBAI.uEqual.value;
        ref.current.visible = k < 0.55;
        ref.current.position.y = -smooth(k, 0.05, 0.6) * 9;
    });
    return <mesh ref={ref} geometry={geometry} material={material} raycast={() => null} />;
}

const PLASTIC = ['#c8263a', '#2f6fc0', '#e0a01c', '#2f8f5a', '#d8d4c8', '#5a3a7a'];
const paintOf = (kind, u) => new THREE.Color(PLASTIC[Math.floor(u * PLASTIC.length)]);
const always = () => true;
function Street({ low, shapes, material, quiet }) {
    const usual = low ? 6 : 8;
    const lanes = useMemo(() => {
        const list = makeStreet(usual);
        // Вошли в уже опустевший город — машин на улице нет
        if (quiet) list.forEach((lane) => { lane.usual = 0; lane.idle.push(...lane.cars.splice(0)); });
        return list;
    }, [usual]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { lanes.forEach((lane) => { lane.usual = quiet ? 0 : usual; }); }, [lanes, quiet, usual]);
    return <group position={[0, 0.02, 0]}><Traffic shapes={shapes} material={material} lanes={() => lanes} green={always} paintOf={paintOf} shadows={!low} /></group>;
}

/** Рваные тучи вокруг башен: верхних этажей не видно. */
const wrap = (p, i, t) => {
    const [x, z, a] = TOWERS[i % TOWERS.length];
    const round = (i * 0.618) % 1;
    const life = (t * 0.012 + p.seed) % 1;
    p.x = x + (life - 0.5) * 130 + (round - 0.5) * 30;
    p.z = z + a + 14 + round * 26;
    p.y = CLOUD + 2 + ((i * 0.37) % 1) * 42;
    p.size = 34 + round * 34;
    p.density = 0.34 * smooth(life, 0, 0.25) * smooth(1 - life, 0, 0.25);
    p.age = life * 2;
};
/** Пар над крышами: дождь прибил дым очагов. */
const steam = (p, i, t) => {
    const life = (t * 0.05 + p.seed) % 1;
    const [u, v] = [(i * 0.618) % 1, (i * 0.381) % 1];
    p.x = -40 + u * 110 + life * 7;
    p.z = -38 - v * 92;
    p.y = groundAt(p.x, p.z) + 5 + life * 8;
    p.size = 3 + life * 9;
    p.density = 0.20 * smooth(life, 0, 0.12) * (1 - life) ** 1.3;
    p.age = life;
};
/** Туман дезинфекции: белые клубы ползут по проулкам и площади. */
const fumes = (p, i, t) => {
    const life = (t * 0.07 + p.seed) % 1;
    const u = (i * 0.618) % 1;
    const road = i % 3 === 0;
    p.x = (road ? -26 + u * 34 : -60 + u * 120) + life * 9;
    p.z = road ? 4 + ((i * 0.27) % 1) * 5 : -34 - ((i * 0.27) % 1) * 90;
    p.y = (road ? 0.6 : groundAt(p.x, p.z) + 3) + life * 2.4;
    p.size = (road ? 1.6 : 4) + life * (road ? 3.4 : 9);
    p.density = 0.5 * smooth(life, 0, 0.1) * (1 - life) ** 1.2;
    p.age = life;
};

export function Mumbai() {
    const lost = useReversed('urbanization');
    const plague = useReversed('medicine');
    const dark = useReversed('cinema');
    const equal = useReversed('inequality');
    const low = useStore.getState().quality === 'low';

    const city = useMemo(() => {
        MUMBAI.uNoise.value = noiseTexture();
        const plan = planCity();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = BOARDS;
        drawBoards(canvas.getContext('2d'));
        const boards = new THREE.CanvasTexture(canvas);
        boards.colorSpace = THREE.SRGBColorSpace;
        boards.anisotropy = 8;
        const skyline = outlineTexture(plan);
        const [cinema, town] = glowTextures();
        MUMBAI.uBoards.value = boards;
        MUMBAI.uSkyline.value = skyline;
        MUMBAI.uGlowCinema.value = cinema;
        MUMBAI.uGlowTown.value = town;
        return { textures: [boards, skyline, cinema, town], walls: cityGeometry(plan), roofs: roofsGeometry(plan, low), forest: planForest(), gardens: planGardens(plan) };
    }, [low]);
    useEffect(() => () => city.textures.forEach((t) => t.dispose()), [city]);

    const shapes = useMemo(() => ({
        land: landGeometry(!low),
        rail: railGeometry(),
        pipes: pipesGeometry(),
        boards: boardsGeometry(),
        train: { car: trainGeometry(false), head: trainGeometry(true), hangers: hangersGeometry(false) },
        cinema: cinemaGeometry(),
        clinic: clinicGeometry(),
        square: squareGeometry(),
        crew: crewGeometry(),
        beams: beamsGeometry(),
        cows: [cowGeometry(false), cowGeometry(true)],
        rides: [0, 1, 2, 3].map(rideGeometry),
        ambulance: ambulanceGeometry(),
        ward: wardGeometry(),
        banyan: banyanGeometry(1, !low),
        bridge: bridgeGeometry(low),
    }), [low]);
    const materials = useMemo(() => ({
        city: createCityMaterial(),
        land: createLandMaterial(),
        board: createBoardMaterial(),
        thing: createThingMaterial({ rough: 0.5 }),
        cinema: createThingMaterial({ dark: 'max(uLost, uDark)', rough: 0.6 }),
        cloth: createThingMaterial({ side: THREE.DoubleSide, rough: 0.6 }),
        train: createThingMaterial({ rough: 0.4, moss: 0.5 }),
        people: createThingMaterial({ rough: 0.8, moss: 0, side: THREE.DoubleSide }),
        car: createThingMaterial({ form: 'car', rough: 0.35 }),
        // Маячки скорой не гаснут вместе с городом
        alarm: createThingMaterial({ dark: '0.0', rough: 0.4 }),
        beam: createBeamMaterial(),
    }), []);
    useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

    const mood = lost ? 'calm' : plague ? 'sick' : equal ? 'fair' : 'rain';
    const fog = { rain: '#768793', calm: '#9aa7a6', sick: '#7f8a84', fair: '#9c968e' }[mood];
    const wet = { rain: 1, calm: 0.12, sick: 0.55, fair: 0.3 }[mood];
    const quiet = lost || plague;
    const shut = lost || plague || dark;

    return (
        <group>
            <Atmosphere
                sky={{ top: `#${MOOD[mood].zenith.getHexString()}`, horizon: `#${MOOD[mood].horizon.getHexString()}`, bottom: '#3a3f42', sunColor: '#f0d8b0', sunDir: SUN, sunSize: 0.01, haze: 0.2, stars: 0 }}
                fog={{ color: fog, near: 75, far: { rain: 560, calm: 820, sick: 420, fair: 760 }[mood] }}
                sun={{ position: [-46, 46, -14], color: '#dfe6ee', intensity: { rain: 0.8, calm: 1.5, sick: 0.8, fair: 1.5 }[mood], disk: 0.12 }}
                hemi={{ sky: '#93a6b8', ground: '#3a342e', intensity: { rain: 0.55, calm: 1.25, sick: 0.6, fair: 0.75 }[mood] }}
            />
            <Climate mood={MOOD[mood]} lost={lost} plague={plague} dark={dark} equal={equal} />
            <SkyPanorama pano={CLOUDS} fragment={cloudFragment} uniforms={CLOUD_INPUT} clock={MUMBAI.uTime} power={1} size={low ? CLOUD_LOW : CLOUD_HIGH} strips={low ? 16 : 12} steps={low ? 16 : 32} />

            <MirrorFloor low={low} fragment={squareFragment} uniforms={MUMBAI} size={[170, 64]} position={[0, 0, 26.6]} />
            <mesh geometry={shapes.land} material={materials.land} receiveShadow frustumCulled={false} raycast={() => null} />
            <Bay />
            <mesh geometry={shapes.bridge} material={materials.thing} raycast={() => null} />
            {/* Карта теней кончается у путей: крышам отбрасывать тень некуда */}
            <mesh geometry={city.walls} material={materials.city} receiveShadow raycast={() => null} />
            <Roofs geometry={city.roofs} material={materials.cloth} />
            <mesh geometry={shapes.pipes} material={materials.thing} raycast={() => null} />
            <mesh geometry={shapes.rail} material={materials.cloth} castShadow receiveShadow raycast={() => null} />
            <Train track={RAIL.tracks[0]} dir={1} speed={13} every={620} shift={210} shapes={shapes.train} material={materials.train} people={materials.people} stopped={lost} empty={lost || plague} />
            <Train track={RAIL.tracks[2]} dir={-1} speed={17} every={760} shift={560} shapes={shapes.train} material={materials.train} people={materials.people} stopped={lost} empty={lost || plague} />

            <group position={[CINEMA.x, 0, CINEMA.z]} rotation={[0, CINEMA.turn, 0]}><mesh geometry={shapes.cinema} material={materials.cinema} castShadow receiveShadow raycast={() => null} /></group>
            <group position={[CLINIC.x, 0, CLINIC.z]} rotation={[0, CLINIC.turn, 0]}><mesh geometry={shapes.clinic} material={materials.cloth} castShadow receiveShadow raycast={() => null} /></group>
            <mesh geometry={shapes.boards} material={materials.board} raycast={() => null} />
            <mesh geometry={shapes.square} material={materials.cloth} castShadow receiveShadow raycast={() => null} />
            {COWS.map(([x, z, turn, lying]) => <mesh key={x} geometry={shapes.cows[lying]} material={materials.people} position={[x, 0, z]} rotation={[0, turn, 0]} castShadow raycast={() => null} />)}

            <Comes on={!shut}>
                <mesh geometry={shapes.crew} material={materials.cinema} castShadow raycast={() => null} />
                <mesh geometry={shapes.beams} material={materials.beam} raycast={() => null} />
            </Comes>
            <Dancers low={low} off={shut} />
            <Comes on={plague && !lost}>
                <mesh geometry={shapes.ward} material={materials.cloth} castShadow receiveShadow raycast={() => null} />
                {AMBULANCES.map(([x, z, turn]) => <mesh key={x} geometry={shapes.ambulance} material={materials.alarm} position={[x, 0, z]} rotation={[0, turn, 0]} castShadow raycast={() => null} />)}
            </Comes>
            <Crowd low={low} lost={lost} plague={plague} dark={dark} />
            <Street low={low} shapes={shapes.rides} material={materials.car} quiet={quiet} />
            <InstancedSet geometry={shapes.banyan} material={materials.cloth} items={city.forest} hidden={!lost} castShadow={false} receiveShadow={false} speed={0.6} />
            <InstancedSet geometry={shapes.banyan} material={materials.cloth} items={city.gardens} hidden={!equal || lost} castShadow={false} receiveShadow={false} speed={0.7} />

            <Puffs env={MUMBAI} count={low ? 34 : 64} tint="#8d9ba6" place={wrap} on={!equal} />
            <Puffs env={MUMBAI} count={low ? 22 : 46} tint="#8f9aa2" place={steam} on={!lost && !equal} />
            <Puffs env={MUMBAI} count={low ? 36 : 72} tint="#b9c4c0" place={fumes} on={plague && !lost} floor={-0.4} />
            <Rain count={low ? 700 : 1700} area={[64, 26, 56]} center={[0, 12, 14]} amount={wet * 0.75} color="#c3d0da" length={0.75} speed={19} wind={2.4} />
            <GlowLight position={[SET.x - 2, 4.4, SET.z + 1]} color="#ff7ab0" intensity={18} on={!shut} distance={20} />
            <GlowLight position={toWorld(CINEMA, [1.6, 3.2, 6.5])} color="#ffc27a" intensity={16} on={!dark && !lost} distance={26} />
            <GlowLight position={toWorld(CLINIC, [0, 3.2, 6])} color="#dcf5e6" intensity={5} on={!lost} distance={20} />
            <Flock count={low ? 18 : 34} center={[-20, 34, -70]} radius={[30, 16]} speed={0.35} formation="swarm" scattered={false} gone={false} color="#15171a" size={0.6} seed={21} />
            <Flock count={low ? 16 : 30} center={[2, 13, -14]} radius={[24, 12]} speed={0.6} formation="swarm" scattered={!lost} gone={!lost} color="#7fc23a" size={0.4} seed={33} />

            <Marker id="cinema" position={toWorld(CINEMA, [-7.6, 22.4, 1])} color="#ff8ab0" reverseColor="#9aa4ae" />
            <Marker id="medicine" position={[CROSS[0], CROSS[1] + 1.7, CROSS[2]]} color="#9affc8" reverseColor="#ff7a5a" />
            <Marker id="urbanization" position={[-9, 7.4, RAIL.tracks[0]]} color="#ffd08a" reverseColor="#8fd070" />
            <Marker id="inequality" position={[9, 24, -96]} color="#a8d4ff" reverseColor="#ffd98a" />
        </group>
    );
}
