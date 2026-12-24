import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { dressed, farCarGeometry, toWorld, walkerGeometry } from '../../lib/cityForms';
import { noiseTexture } from '../../lib/noiseTexture';
import { SIGNS, drawSigns } from '../../lib/portSigns';
import {
    HULL_COAT,
    SZ,
    bayFragment,
    createBoxMaterial,
    createCityMaterial,
    createDawnMaterial,
    createLandMaterial,
    createPulseMaterial,
    createQuayMaterial,
    createRobotMaterial,
    createShowMaterial,
    createSignMaterial,
    createSparkMaterial,
    createThingMaterial,
    createTvMaterial,
    sparkGeometry,
} from '../../lib/shaders/shenzhen';
import {
    AGV,
    BELT,
    BLOCKS,
    BOATS,
    BOOTH,
    BUNS,
    CHIMNEYS,
    CRANE,
    CRANES,
    HALL,
    LINES,
    MAST,
    NOTICE,
    PAINTS,
    PARKED,
    QUAY,
    ROADSTEAD,
    ROBOTS,
    SEA,
    SHIP,
    STAYS,
    SUN,
    TUG,
    TURBINES,
    agvGeometry,
    amrGeometry,
    bankGeometry,
    bladesGeometry,
    boomGeometry,
    cartGeometry,
    cityGeometry,
    containerGeometry,
    craneGeometry,
    droneGeometry,
    farShipGeometry,
    gantryGeometry,
    glowTexture,
    hallGeometry,
    landGeometry,
    loopAt,
    loopLength,
    mangroveGeometry,
    noticeBoardGeometry,
    noticeGeometry,
    outlineTexture,
    pathAt,
    planCity,
    planDeck,
    planMangroves,
    planYard,
    powerGeometry,
    propsGeometry,
    quayGeometry,
    robotGeometry,
    sampanGeometry,
    shipGeometry,
    showFigures,
    signsGeometry,
    solarGeometry,
    spreaderGeometry,
    trolleyGeometry,
    truckGeometry,
    tugGeometry,
    turbineGeometry,
    tvGeometry,
} from '../../lib/shenzhenForms';
import { Atmosphere, Flock, Flow, GlowLight, InstancedSet, Marker, seededRandom, useReversed } from './kit';
import { MirrorFloor } from './MirrorFloor';
import { Puffs } from './Puffs';

/**
 * ШЭНЬЧЖЭНЬ — рассвет в порту: в открытом цехе работают роботы, под кранами
 * кружат беспилотные платформы, за бухтой в смоге светятся башни и летает рой
 * дронов. Формы — в lib/shenzhenForms.js, материалы — в
 * lib/shaders/shenzhen.js, надписи — в lib/portSigns.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const V2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const NONE = 0.0001;
/** Матрица экземпляра: место, поворот вокруг вертикали, масштаб. */
const place = (mesh, i, x, y, z, turn = 0, k = 1) => mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), V1.setScalar(Math.max(k, NONE))));

/** Рассвет в смоге; ясное утро; серое безработное; синие сумерки без огней. */
const MOOD = {
    smog: { sun: [0.80, 0.38, 0.25], ambient: [0.20, 0.205, 0.26], horizon: '#8c7b82', zenith: '#3c4962', smog: 1 },
    clear: { sun: [0.95, 0.66, 0.38], ambient: [0.27, 0.33, 0.42], horizon: '#a9bfcc', zenith: '#3f74ab', smog: 0.06 },
    idle: { sun: [0.42, 0.33, 0.27], ambient: [0.23, 0.24, 0.26], horizon: '#8b8d90', zenith: '#525b66', smog: 0.62 },
    mute: { sun: [0.50, 0.24, 0.20], ambient: [0.155, 0.18, 0.25], horizon: '#645f72', zenith: '#27344e', smog: 0.95 },
};
Object.values(MOOD).forEach((m) => Object.keys(m).forEach((k) => { if (k !== 'smog') m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    SZ.uSunCol.value.lerp(m.sun, k);
    SZ.uAmbient.value.lerp(m.ambient, k);
    SZ.uHorizon.value.lerp(m.horizon, k);
    SZ.uZenith.value.lerp(m.zenith, k);
    SZ.uSmog.value += (m.smog - SZ.uSmog.value) * k;
};

/** Погода и время станков. */
function Climate({ mood, eco, idle, manual, offline }) {
    const goal = { uEco: eco ? 1 : 0, uIdle: idle ? 1 : 0, uManual: manual ? 1 : 0, uOffline: offline ? 1 : 0, uPark: idle || manual ? 1 : 0, uDown: idle || manual || offline ? 1 : 0 };
    const pace = useRef(1);
    useEffect(() => {
        setMood(mood, 1);
        Object.entries(goal).forEach(([k, v]) => { SZ[k].value = v; });
        pace.current = 1 - goal.uPark;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        SZ.uTime.value = state.clock.elapsedTime;
        Object.entries(goal).forEach(([k, v]) => { SZ[k].value = damp(SZ[k].value, v, k === 'uPark' ? 1.1 : k === 'uOffline' ? 1.6 : 0.6, dt); });
        pace.current = damp(pace.current, 1 - goal.uPark, 1.2, dt);
        SZ.uRun.value += dt * pace.current;
        setMood(mood, 1 - Math.exp(-0.7 * dt));
    });
    return null;
}

function Dawn() {
    const rig = useMemo(() => ({ geometry: new THREE.SphereGeometry(512, 48, 24), material: createDawnMaterial() }), []);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    return <mesh geometry={rig.geometry} material={rig.material} frustumCulled={false} raycast={() => null} />;
}

/** Краны: стрела, каретка, захват, канаты и контейнер в пути между судном и причалом. */
function Cranes({ low, shapes, material, boxMaterial, idle, stopped, slow }) {
    const n = CRANES.length;
    const refs = useRef({});
    const st = useRef({ t: CRANES.map((_, i) => i * 0.31 + 0.12), pace: idle || stopped ? 0 : 1, lift: idle ? 1 : 0 });
    const rope = useMemo(() => new THREE.CylinderGeometry(0.075, 0.075, 1, 4, 1, true).translate(0, 0.5, 0), []);
    const ropeMaterial = useMemo(() => createThingMaterial({ lit: 0.1 }), []);
    useMemo(() => { const c = rope.attributes.position.count; rope.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c * 3).fill(0.08), 3)); rope.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(c), 1)); }, [rope]);
    useEffect(() => () => { rope.dispose(); ropeMaterial.dispose(); }, [rope, ropeMaterial]);
    useEffect(() => {
        CRANES.forEach((z, i) => { place(refs.current.body, i, 0, 0, z); refs.current.box.setColorAt(i, new THREE.Color(PAINTS[(i * 3 + 1) % PAINTS.length])); });
        refs.current.body.instanceMatrix.needsUpdate = true;
        refs.current.box.instanceColor.needsUpdate = true;
    }, []);
    useFrame((_, delta) => {
        const dt = Math.min(delta, 0.1);
        const s = st.current;
        const r = refs.current;
        s.pace = damp(s.pace, idle || stopped ? 0 : slow ? 0.45 : 1, 0.9, dt);
        s.lift = damp(s.lift, idle ? 1 : 0, 0.35, dt);
        const { y, hinge, top, drop } = CRANE;
        let line = 0;
        const cable = (ax, ay, az, bx, by, bz) => {
            V1.set(ax - bx, ay - by, az - bz);
            const long = V1.length();
            Q.setFromUnitVectors(UP, V1.normalize());
            r.rope.setMatrixAt(line, M.compose(P.set(bx, by, bz), Q, V2.set(1, long, 1)));
            line += 1;
        };
        CRANES.forEach((z, i) => {
            const lift = i === n - 1 ? 1 : s.lift;
            const angle = lift * 1.22;
            s.t[i] = (s.t[i] + (dt * s.pace) / 30) % 1;
            const u = s.t[i];
            const step = (a, b) => smooth(u, a, b);
            // Над судном → вниз → с грузом вверх → к причалу → вниз → пустым обратно
            const far = SHIP.x - 5 + ((i * 3) % 4) * 3.2;
            const across = step(0.3, 0.5) * (1 - step(0.8, 1));
            const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(far, drop, across), 6, smooth(lift, 0, 0.4));
            const deck = SHIP.deck + 9;
            const down = Math.max(step(0, 0.14) * (1 - step(0.17, 0.3)) * ((y - 4 - deck) / (y - 4 - 3.95)), step(0.5, 0.64) * (1 - step(0.67, 0.79)));
            const h = THREE.MathUtils.lerp(y - 4, 3.95, down * (1 - lift));
            const held = u > 0.155 && u < 0.655 && lift < 0.5;
            place(r.trolley, i, x, y, z);
            place(r.spreader, i, x, h, z);
            place(r.box, i, x, h - 2.59, z, 0, held ? 1 : 0);
            [[-1, -5], [-1, 5], [1, -5], [1, 5]].forEach(([a, b]) => cable(x + a * 0.9, y - 0.8, z + b * 0.36, x + a * 0.7, h + 0.3, z + b));
            M.compose(P.set(hinge, y, z), Q.setFromEuler(E.set(0, 0, angle)), V1.setScalar(1));
            r.boom.setMatrixAt(i, M);
            STAYS.forEach((d) => [-1, 1].forEach((k) => cable(top[0], top[1], z + k * 1.6, hinge + d * Math.cos(angle), y + 0.5 + d * Math.sin(angle), z + k * 2.1)));
        });
        ['trolley', 'spreader', 'box', 'boom', 'rope'].forEach((k) => { r[k].instanceMatrix.needsUpdate = true; });
    });
    const common = { frustumCulled: false, raycast: () => null };
    return (
        <>
            <instancedMesh ref={(m) => { if (m) refs.current.body = m; }} args={[shapes.crane, material, n]} castShadow={!low} receiveShadow {...common} />
            <instancedMesh ref={(m) => { if (m) refs.current.boom = m; }} args={[shapes.boom, material, n]} {...common} />
            <instancedMesh ref={(m) => { if (m) refs.current.trolley = m; }} args={[shapes.trolley, material, n]} {...common} />
            <instancedMesh ref={(m) => { if (m) refs.current.spreader = m; }} args={[shapes.spreader, material, n]} {...common} />
            <instancedMesh ref={(m) => { if (m) refs.current.box = m; }} args={[shapes.box, boxMaterial, n]} {...common} />
            <instancedMesh ref={(m) => { if (m) refs.current.rope = m; }} args={[rope, ropeMaterial, n * 8]} {...common} />
        </>
    );
}

/** Козловые краны медленно ходят над складом. */
const GANTRIES = [[BLOCKS[0].x, -62, 13], [BLOCKS[3].x, -118, 17], [BLOCKS[6].x, -70, 21]];
function Gantries({ geometry, material, stopped }) {
    const ref = useRef();
    const st = useRef({ t: 0, pace: stopped ? 0 : 1 });
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.pace = damp(s.pace, stopped ? 0 : 1, 0.8, dt);
        s.t += dt * s.pace;
        GANTRIES.forEach(([x, z, k], i) => place(ref.current, i, x, 0, z + Math.sin(s.t / k + i) * 22));
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, GANTRIES.length]} frustumCulled={false} raycast={() => null} />;
}

/** Петля под кранами: беспилотные платформы или тягачи с водителями. on — кто сейчас на смене. */
function Haul({ geometry, material, boxGeometry, boxMaterial, count, speed, on, stopped, lift, shift = 0, low }) {
    const body = useRef();
    const load = useRef();
    const st = useRef({ s: shift, v: stopped ? 0 : speed, k: on ? 1 : 0 });
    useEffect(() => {
        for (let i = 0; i < count; i += 1) load.current.setColorAt(i, new THREE.Color(PAINTS[(i * 7 + 2) % PAINTS.length]));
        load.current.instanceColor.needsUpdate = true;
    }, [count]);
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.v = damp(s.v, stopped ? 0 : speed, 1, dt);
        s.k = damp(s.k, on ? 1 : 0, 0.9, dt);
        s.s += s.v * dt;
        const seen = s.k > 0.01;
        body.current.visible = seen;
        load.current.visible = seen;
        if (!seen) return;
        for (let i = 0; i < count; i += 1) {
            const [x, z, turn] = loopAt(s.s + (i / count) * loopLength);
            // Смена приходит и уходит по одному
            const k = smooth(s.k, (i / count) * 0.7, (i / count) * 0.7 + 0.3);
            place(body.current, i, x, 0, z, turn, k);
            place(load.current, i, x, lift, z, turn, i % 4 === 3 ? 0 : k);
        }
        body.current.instanceMatrix.needsUpdate = true;
        load.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            <instancedMesh ref={body} args={[geometry, material, count]} castShadow={!low} frustumCulled={false} raycast={() => null} />
            <instancedMesh ref={load} args={[boxGeometry, boxMaterial, count]} castShadow={!low} frustumCulled={false} raycast={() => null} />
        </>
    );
}

/** Коробки от ворот к причалу: робот-тележка, а при ручном труде — тачка. */
const CARTS = 6;
function Carts({ geometry, material, on, stopped, speed }) {
    const ref = useRef();
    const st = useRef({ u: 0, v: stopped ? 0 : 1, k: on ? 1 : 0 });
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.v = damp(s.v, stopped ? 0 : 1, 1.4, dt);
        s.k = damp(s.k, on ? 1 : 0, 1.2, dt);
        s.u += s.v * dt * speed;
        ref.current.visible = s.k > 0.01;
        for (let i = 0; i < CARTS; i += 1) { const [x, z, turn] = pathAt(s.u + i / CARTS); place(ref.current, i, x, 0, z, turn, s.k); }
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, CARTS]} castShadow frustumCulled={false} raycast={() => null} />;
}
const CART_PACE = 0.034;

/** Роботы, телевизоры и кузова на трёх линиях. */
function Factory({ low, shapes, materials, idle, manual }) {
    const rig = useMemo(() => {
        const robots = low ? ROBOTS.filter((r, i) => i % 7 !== 6) : ROBOTS;
        const geo = dressed(shapes.robot, robots.length, ['aLook']);
        robots.forEach((r, i) => geo.attributes.aLook.setXYZW(i, r.seed, (r.seed * 7.3) % 1, 1.0 + r.seed * 0.5, 0));
        const cars = dressed(shapes.car, 5, ['aPaint']);
        [[0.75, 0.76, 0.78], [0.04, 0.16, 0.42], [0.55, 0.05, 0.05], [0.10, 0.11, 0.12], [0.10, 0.36, 0.34]].forEach((c, i) => cars.attributes.aPaint.setXYZW(i, ...c, 0));
        return { robots, geo, cars };
    }, [low, shapes]);
    useEffect(() => () => { rig.geo.dispose(); rig.cars.dispose(); }, [rig]);
    const arms = useRef();
    const tvs = useRef();
    const cars = useRef();
    const st = useRef({ s: 0, k: idle ? 0 : 1 });
    useEffect(() => {
        rig.robots.forEach((r, i) => { const [x, , z] = toWorld(HALL, [r.a, 0, r.b]); place(arms.current, i, x, 0.04, z, HALL.turn + r.face, 1.32); });
        arms.current.instanceMatrix.needsUpdate = true;
    }, [rig]);
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        // Руками собирают медленнее, но линия идёт
        s.k = damp(s.k, idle ? 0 : 1, 0.8, dt);
        s.s += dt * s.k * (manual ? 0.4 : 1);
        const run = HALL.half * 2 - 2;
        const put = (mesh, i, n, line, y, k, turn) => {
            const u = (((i / n) * run + s.s * LINES[line].speed) % run) / run;
            const edge = Math.min(smooth(u, 0, 0.03), 1 - smooth(u, 0.97, 1));
            const [x, , z] = toWorld(HALL, [(u - 0.5) * run, 0, LINES[line].b]);
            place(mesh, i, x, y, z, HALL.turn + turn, k * edge * smooth(s.k, 0, 0.2));
        };
        for (let i = 0; i < 24; i += 1) put(tvs.current, i, 12, i < 12 ? 0 : 2, BELT, 1, 0);
        for (let i = 0; i < 5; i += 1) put(cars.current, i, 5, 1, 0.36, 0.86, 0);
        tvs.current.instanceMatrix.needsUpdate = true;
        cars.current.instanceMatrix.needsUpdate = true;
    });
    const common = { frustumCulled: false, raycast: () => null };
    return (
        <>
            <instancedMesh ref={arms} args={[rig.geo, materials.robot, rig.robots.length]} {...common} />
            <instancedMesh ref={tvs} args={[shapes.tv, materials.tv, 24]} {...common} />
            <instancedMesh ref={cars} args={[rig.cars, materials.car, 5]} {...common} />
        </>
    );
}

const SKINS = ['#d9a582', '#c99572', '#e0b592', '#b98562'];
const SUITS = ['#8fb6d8', '#a9c6de', '#7fa8cc', '#c9d8e2'];
const COATS = ['#2a3040', '#6a7078', '#8f2f2a', '#3f6f58', '#c9b89a', '#22262c', '#41618a', '#7a6a8a', '#d8d4c8'];
const VESTS = ['#ff6a14', '#ff7a1c', '#e8d01c'];
const pick = (rand, list) => new THREE.Color(list[Math.floor(rand() * list.length)]);

/** Кто где: смена в цехе, докеры, очередь за булочками, носильщики, читатели объявлений. */
function planFolk(rand, low) {
    const out = [];
    const add = (role, more) => out.push({ role, ...more });
    LINES.forEach(({ b }, line) => [-1, 1].forEach((s) => { const n = low ? 8 : 12; for (let i = 0; i < n; i += 1) { const [x, , z] = toWorld(HALL, [-12.6 + (i + (s > 0 ? 0.5 : 0)) * (25 / n), 0, b + s * (line === 1 ? 1.65 : 1.05)]); add('line', { x, z, face: HALL.turn + (s > 0 ? Math.PI / 2 : -Math.PI / 2), rare: i % 6 === 2 }); } }));
    for (let i = 0; i < CARTS; i += 1) add('porter', { at: i / CARTS });
    const queue = low ? 7 : 11;
    for (let i = 0; i < queue; i += 1) { const [x, , z] = toWorld(BUNS, [1.6 + i * 0.72 + (rand() - 0.5) * 0.2, 0, 1 + Math.sin(i * 0.7) * 0.35]); add('buns', { x, z, face: Math.PI + BUNS.turn + (rand() - 0.5) * 0.7, first: i }); }
    add('cook', { ...(([x, , z]) => ({ x, z }))(toWorld(BUNS, [0, 0, -0.95])), face: -Math.PI / 2 + BUNS.turn });
    const readers = low ? 14 : 24;
    for (let i = 0; i < readers; i += 1) { const row = Math.floor(i / 8); const [x, , z] = toWorld(NOTICE, [-2.5 + (i % 8) * 0.72 + (rand() - 0.5) * 0.3, 0, 1.3 + row * 0.85 + rand() * 0.3]); add('reader', { x, z, face: Math.PI / 2 + NOTICE.turn + (rand() - 0.5) * 0.5 }); }
    CRANES.slice(0, 3).forEach((z, k) => { for (let i = 0; i < (low ? 2 : 4); i += 1) add('docker', { x: [11.4, -5.6, 11, -6.2][i], z: z + 9 + i * 1.7 + k, face: rand() * 6.28 }); });
    const walk = low ? 14 : 30;
    for (let i = 0; i < walk; i += 1) add('walk', { off: (rand() - 0.5) * 3, dir: rand() < 0.78 ? 1 : -1, pace: 1.1 + rand() * 0.4 });
    // Сигнальщики с флажками у петли
    [[-4.4, -4], [-4.6, -26], [11.6, 6]].forEach(([x, z]) => add('signal', { x, z, face: rand() * 6 }));
    return out.map((p) => ({ ...p, seed: rand(), size: 1.58 + rand() * 0.24 }));
}

function Crowd({ low, idle, manual, offline }) {
    const rig = useMemo(() => {
        const rand = seededRandom(0x52e);
        const people = planFolk(rand, low);
        const shape = walkerGeometry(false, false);
        const geo = dressed(shape, people.length, ['aLook', 'aCoat']);
        people.forEach((p, i) => {
            const skin = pick(rand, SKINS);
            const coat = pick(rand, p.role === 'line' ? SUITS : p.role === 'docker' || p.role === 'signal' ? VESTS : p.role === 'cook' ? ['#f2f0ea'] : p.role === 'walk' && rand() < 0.45 ? SUITS : COATS);
            geo.attributes.aLook.setXYZW(i, skin.r, skin.g, skin.b, -1);
            // В цехе у всех белые шапочки
            geo.attributes.aCoat.setXYZW(i, coat.r, coat.g, coat.b, p.role === 'line' || p.role === 'cook' ? 0.92 : Math.floor(rand() * 5) * 0.1429 + rand() * 0.02);
        });
        return { people, shape, geo, material: createThingMaterial({ form: 'people', side: THREE.DoubleSide, rough: 0.8, lit: 0.42 }) };
    }, [low]);
    useEffect(() => () => { rig.geo.dispose(); rig.shape.dispose(); rig.material.dispose(); }, [rig]);
    const ref = useRef();
    const st = useRef({ idle: idle ? 1 : 0, manual: manual ? 1 : 0, offline: offline ? 1 : 0, u: 0 });
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime;
        const dt = Math.min(delta, 0.1);
        const s = st.current;
        s.idle = damp(s.idle, idle ? 1 : 0, 0.8, dt);
        s.manual = damp(s.manual, manual ? 1 : 0, 0.8, dt);
        s.offline = damp(s.offline, offline ? 1 : 0, 0.8, dt);
        s.u += dt * CART_PACE;
        rig.people.forEach((p, i) => {
            const come = (k) => smooth(k, p.seed * 0.6, p.seed * 0.6 + 0.35);
            let [x, z, face, gait] = [p.x, p.z, p.face, -1];
            let here = 1 - come(s.idle);
            if (p.role === 'line') { if (!p.rare) here *= come(s.manual); face += Math.sin(t * 1.4 + p.seed * 40) * 0.22; }
            else if (p.role === 'porter') {
                here *= come(s.manual);
                const [cx, cz, turn] = pathAt(s.u + p.at);
                x = cx - Math.cos(turn) * 1.32;
                z = cz + Math.sin(turn) * 1.32;
                face = turn;
                gait = t * 1.15 + p.seed * 9;
            } else if (p.role === 'buns') { here = p.first < 2 ? 1 : here; face += Math.sin(t * 0.5 + p.seed * 40) * 0.25; }
            else if (p.role === 'cook') { here = 1; face += Math.sin(t * 0.9) * 0.4; }
            else if (p.role === 'reader') { here *= come(s.offline); face += Math.sin(t * 0.4 + p.seed * 40) * 0.2; }
            else if (p.role === 'signal') { here *= come(s.offline); face += Math.sin(t * 1.1 + p.seed * 9) * 0.9; }
            else if (p.role === 'docker') face += Math.sin(t * 0.3 + p.seed * 50) * 0.8;
            else {
                // Смена: от проходной к воротам и обратно, перед воротами
                here = p.seed < 0.14 ? 1 : here;
                const span = 34;
                gait = t * p.pace + p.seed * 300;
                const u = (((gait * p.dir) % span) + span) % span;
                here *= smooth(u, 0, 1.5) * (1 - smooth(u, span - 1.5, span));
                const [wx, , wz] = toWorld(HALL, [-19 + u, 0, 18.6 + p.off - u * 0.08]);
                [x, z, face] = [wx, wz, HALL.turn + (p.dir > 0 ? 0 : Math.PI)];
            }
            place(ref.current, i, x, 0.02, z, face, p.size * here);
            rig.geo.attributes.aLook.setW(i, gait < 0 ? -1 : (gait / (p.size * 0.42)) * Math.PI);
        });
        ref.current.instanceMatrix.needsUpdate = true;
        rig.geo.attributes.aLook.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[rig.geo, rig.material, rig.people.length]} castShadow={!low} frustumCulled={false} raycast={() => null} />;
}

/** Судно с грузом: когда работы нет, оно снимается и тает в бухте. */
function Ship({ gone, children }) {
    const ref = useRef();
    const k = useRef(gone ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, gone ? 1 : 0, 0.28, Math.min(delta, 0.1));
        const u = k.current;
        ref.current.visible = u < 0.96;
        const out = u * u * (3 - 2 * u);
        ref.current.position.set(out * 90, Math.sin(clock.elapsedTime * 0.5) * 0.08, -out * 260);
    });
    return <group ref={ref} renderOrder={1}>{children}</group>;
}

/** Группа, которая приходит и уходит с фактором; drop — на сколько метров она уходит вниз. */
function Comes({ on, drop = 0, speed = 1.1, children }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame((_, delta) => {
        k.current = damp(k.current, on ? 1 : 0, speed, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.015;
        if (drop) ref.current.position.y = -drop * (1 - k.current);
        else ref.current.scale.set(1, Math.max(0.001, k.current), 1);
    });
    return <group ref={ref}>{children}</group>;
}

/** Сампаны: один рыбак здесь всегда, остальные возвращаются, когда порт уходит. */
function Boats({ geometry, material, all }) {
    const ref = useRef();
    const k = useRef(all ? 1 : 0);
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime;
        k.current = damp(k.current, all ? 1 : 0, 0.5, Math.min(delta, 0.1));
        BOATS.forEach((b, i) => {
            E.set(Math.sin(t * 0.8 + b.seed * 9) * 0.045, b.r + Math.sin(t * 0.12 + b.seed * 7) * 0.12, Math.sin(t * 0.63 + b.seed * 5) * 0.03);
            const size = b.late ? smooth(k.current, b.seed * 0.5, b.seed * 0.5 + 0.4) : 1;
            ref.current.setMatrixAt(i, M.compose(P.set(b.x + Math.sin(t * 0.07 + b.seed * 6) * 0.8, SEA + 0.1 + Math.sin(t * 0.9 + b.seed * 8) * 0.06, b.z), Q.setFromEuler(E), V1.setScalar(Math.max(size, NONE))));
        });
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, BOATS.length]} frustumCulled={false} raycast={() => null} />;
}

/** Посылки по воздуху: от крыши цеха к складу и дальше над бухтой. */
const COURIERS = 7;
function Couriers({ geometry, material, on }) {
    const ref = useRef();
    const k = useRef(on ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 0.7, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.02;
        if (!ref.current.visible) return;
        const t = clock.elapsedTime;
        for (let i = 0; i < COURIERS; i += 1) {
            const u = (t * 0.022 + i / COURIERS) % 1;
            const side = (i % 3) - 1;
            const x = -20 + u * (34 + side * 26) + Math.sin(t * 0.7 + i * 2) * 0.6;
            const z = 6 - u * 150;
            const y = (13 + Math.sin(u * Math.PI) * (12 + i * 1.4) + Math.sin(t * 1.3 + i) * 0.3) * k.current + 0.4;
            E.set(-0.16, Math.atan2(150, 34 + side * 26), 0);
            ref.current.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E), V1.setScalar(1.15 * smooth(u, 0, 0.04) * (1 - smooth(u, 0.94, 1)) + NONE)));
        }
        ref.current.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, COURIERS]} frustumCulled={false} raycast={() => null} />;
}

/** Рой над бухтой: птица Пэн, имя города, земной шар. */
function Show({ low }) {
    const rig = useMemo(() => {
        const n = low ? 420 : 760;
        const [bird, word, globe] = showFigures(n);
        const rand = seededRandom(0xd40);
        const geometry = new THREE.BufferGeometry();
        [['position', bird], ['aWord', word], ['aGlobe', globe]].forEach(([k, pts]) => geometry.setAttribute(k, new THREE.Float32BufferAttribute(pts.flat(), 3)));
        geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => rand()), 1));
        return { geometry, material: createShowMaterial() };
    }, [low]);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    return <points geometry={rig.geometry} material={rig.material} frustumCulled={false} raycast={() => null} />;
}

/** Ветряки: башни растут из холмов, лопасти крутятся. */
function Turbines({ tower, blades, material, on }) {
    const refs = useRef([]);
    const k = useRef(on ? 1 : 0);
    useFrame(({ clock }, delta) => {
        k.current = damp(k.current, on ? 1 : 0, 0.6, Math.min(delta, 0.1));
        const [a, b] = refs.current;
        a.visible = k.current > 0.02;
        b.visible = a.visible;
        if (!a.visible) return;
        TURBINES.forEach(([x, z, h], i) => {
            const y = (k.current - 1) * 78;
            place(a, i, x, y + h - 46, z);
            M.compose(P.set(x, y + h + 0.6, z + 3), Q.setFromEuler(E.set(0, 0, clock.elapsedTime * (0.9 + (i % 3) * 0.12) + i)), V1.setScalar(1));
            b.setMatrixAt(i, M);
        });
        refs.current.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    });
    return [tower, blades].map((g, i) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[i] = m; }} args={[g, material, TURBINES.length]} frustumCulled={false} raycast={() => null} />);
}

/** Волны связи вокруг вышки. */
function Pulses({ on }) {
    const rig = useMemo(() => {
        const geometry = new THREE.SphereGeometry(1, 32, 16);
        const list = [0, 1, 2].map((i) => { const g = geometry.clone(); g.setAttribute('aShift', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(i / 3), 1)); return g; });
        geometry.dispose();
        return { list, material: createPulseMaterial() };
    }, []);
    useEffect(() => () => { rig.list.forEach((g) => g.dispose()); rig.material.dispose(); }, [rig]);
    return <group position={[MAST.x, MAST.h - 1, MAST.z]} visible={on}>{rig.list.map((g) => <mesh key={g.uuid} geometry={g} material={rig.material} frustumCulled={false} raycast={() => null} />)}</group>;
}

/** Дым из труб: наклоняется и расплывается в слой. */
const smoke = (p, i, t) => {
    const [x, z, h] = CHIMNEYS[i % 3];
    const life = (t * 0.022 + p.seed) % 1;
    p.x = x + 3 + life * 95 + Math.sin(life * 6 + i) * 4;
    p.z = z + life * 12;
    p.y = h + 3 + 30 * life ** 0.55;
    p.size = 5 + life * 30;
    p.density = 0.62 * smooth(life, 0, 0.03) * (1 - life) ** 1.4;
    p.age = life * 2;
};
/** Пар над градирнями. */
const steam = (p, i, t) => {
    const life = (t * 0.03 + p.seed) % 1;
    const far = i % 2;
    p.x = (far ? -242 : -206) + life * 34;
    p.z = far ? -286 : -300;
    p.y = 60 + life * 46;
    p.size = 14 + life * 26;
    p.density = 0.42 * smooth(life, 0, 0.08) * (1 - life) ** 1.3;
    p.age = life * 2;
};
/** Мгла над водой и пар над котлами булочника. */
const mist = (p, i, t) => {
    const cook = i % 5 === 0;
    const life = (t * (cook ? 0.35 : 0.018) + p.seed) % 1;
    const [u, v] = [(i * 0.618) % 1, (i * 0.381) % 1];
    if (cook) { p.x = BUNS.x + (u - 0.5) * 1.1 + life * 0.5; p.z = BUNS.z; p.y = 1.8 + life * 2.2; p.size = 0.3 + life * 0.9; } else { p.x = QUAY.x + 8 + u * 90 + life * 14; p.z = 10 - v * 230; p.y = SEA + 1.4 + life * 2; p.size = 9 + u * 9; }
    p.density = (cook ? 0.42 : 0.17) * smooth(life, 0, 0.15) * (1 - life);
    p.age = life;
};

const HUBS = [[4, 46, CRANES[0]], [-26, 12, -6], [10, 46, CRANES[1]], [-46, 21, -118], [58, 138, -436], [112, 126, -452], [-34, 110, -414]];
const LINKS = HUBS.map(([x, y, z]) => { const a = [MAST.x, MAST.h, MAST.z]; return [a, [(a[0] + x) / 2, Math.max(a[1], y) + 9, (a[2] + z) / 2], [x, y, z]]; });

export function Shenzhen() {
    const eco = useReversed('ecology');
    const idle = useReversed('manufacturing');
    const manual = useReversed('automation');
    const offline = useReversed('connectivity');
    const low = useStore.getState().quality === 'low';

    const city = useMemo(() => {
        SZ.uNoise.value = noiseTexture();
        const plan = planCity();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = SIGNS;
        drawSigns(canvas.getContext('2d'));
        const signs = new THREE.CanvasTexture(canvas);
        signs.colorSpace = THREE.SRGBColorSpace;
        signs.anisotropy = 8;
        const skyline = outlineTexture(plan);
        const glow = glowTexture();
        SZ.uSigns.value = signs;
        SZ.uSkyline.value = skyline;
        SZ.uGlow.value = glow;
        return { textures: [signs, skyline, glow], walls: cityGeometry(plan), yard: planYard(), deck: planDeck(), mangroves: planMangroves() };
    }, []);
    useEffect(() => () => city.textures.forEach((t) => t.dispose()), [city]);

    const shapes = useMemo(() => ({
        land: landGeometry(!low),
        quay: quayGeometry(),
        power: powerGeometry(),
        crane: craneGeometry(),
        boom: boomGeometry(),
        trolley: trolleyGeometry(),
        spreader: spreaderGeometry(),
        gantry: gantryGeometry(),
        box: containerGeometry(),
        ship: shipGeometry(),
        tug: tugGeometry(),
        farShip: farShipGeometry(),
        hall: hallGeometry(),
        solar: solarGeometry(),
        signs: signsGeometry(),
        notice: noticeGeometry(),
        noticeBoard: noticeBoardGeometry(),
        props: propsGeometry(),
        robot: robotGeometry(),
        tv: tvGeometry(),
        car: farCarGeometry(0),
        agv: agvGeometry(),
        truck: truckGeometry(),
        amr: amrGeometry(),
        cart: cartGeometry(),
        boat: sampanGeometry(),
        drone: droneGeometry(),
        turbine: turbineGeometry(),
        blades: bladesGeometry(),
        bank: bankGeometry(),
        mangrove: mangroveGeometry(1, !low),
        sparks: sparkGeometry(low ? 90 : 200),
    }), [low]);
    useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);
    const materials = useMemo(() => ({
        city: createCityMaterial(),
        land: createLandMaterial(),
        quay: createQuayMaterial(),
        thing: createThingMaterial({ rough: 0.6 }),
        hall: createThingMaterial({ rough: 0.7, rust: 0.8, lit: 0.46 }),
        hull: createThingMaterial({ rough: 0.55, coat: HULL_COAT }),
        // Фонарь рыбака и посылки не зависят от судьбы завода
        free: createThingMaterial({ dark: '0.0', rust: 0, side: THREE.DoubleSide, rough: 0.7 }),
        leaf: createThingMaterial({ dark: '0.0', rust: 0, side: THREE.DoubleSide, rough: 0.8, lit: 0.1 }),
        halted: createThingMaterial({ dark: 'max(uIdle, uOffline * 0.8)', rough: 0.45 }),
        car: createThingMaterial({ form: 'car', rust: 0, rough: 0.3 }),
        box: createBoxMaterial(),
        robot: createRobotMaterial(),
        tv: createTvMaterial(),
        sign: createSignMaterial(),
        spark: createSparkMaterial(),
    }), []);
    useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

    const mood = eco ? 'clear' : idle ? 'idle' : offline ? 'mute' : 'smog';
    const { zenith, horizon } = MOOD[mood];
    const fog = { smog: '#85767c', clear: '#a4b9c6', idle: '#87898c', mute: '#5f5b6c' }[mood];
    const still = idle || offline;

    return (
        <group>
            <Atmosphere
                sky={{ top: `#${zenith.getHexString()}`, horizon: `#${horizon.getHexString()}`, bottom: '#3a3c42', sunColor: { smog: '#ff9468', clear: '#ffdcae', idle: '#d8b49a', mute: '#d87a68' }[mood], sunDir: SUN, sunSize: 0.01, dome: false, haze: { smog: 0.5, clear: 0.35, idle: 0.2, mute: 0.3 }[mood], stars: 0 }}
                fog={{ color: fog, near: eco ? 160 : 40, far: { smog: 420, clear: 1500, idle: 620, mute: 420 }[mood] }}
                sun={{ position: [-10, 26, -46], color: { smog: '#ffb48e', clear: '#fff0d6', idle: '#d8d4d0', mute: '#b8a8c0' }[mood], intensity: { smog: 1.0, clear: 2.7, idle: 0.8, mute: 0.55 }[mood], disk: 0.09 }}
                hemi={{ sky: { smog: '#8f98b4', clear: '#b9d2ea', idle: '#a4abb4', mute: '#76809c' }[mood], ground: '#3a3634', intensity: { smog: 0.6, clear: 1.1, idle: 0.85, mute: 0.5 }[mood] }}
            />
            <Climate mood={MOOD[mood]} eco={eco} idle={idle} manual={manual} offline={offline} />
            {/* Порядок — от ближнего к дальнему: закрытое не считается дважды */}
            <group renderOrder={1}>
                <InstancedSet geometry={shapes.box} material={materials.box} items={city.yard} hidden={idle} hideFilter={(b) => b.d > 0.18} speed={0.5} castShadow={!low} />
                <Cranes low={low} shapes={shapes} material={materials.thing} boxMaterial={materials.box} idle={idle} stopped={offline} slow={manual} />
                <Gantries geometry={shapes.gantry} material={materials.thing} stopped={still} />
            </group>
            <Ship gone={idle}>
                <mesh geometry={shapes.ship} material={materials.hull} raycast={() => null} />
                <mesh geometry={shapes.tug} material={materials.thing} position={[TUG.x, SEA, TUG.z]} rotation={[0, TUG.turn, 0]} raycast={() => null} />
                <InstancedSet geometry={shapes.box} material={materials.box} items={city.deck} castShadow={false} />
            </Ship>
            <group renderOrder={2}>
                <mesh geometry={shapes.quay} material={materials.quay} receiveShadow frustumCulled={false} raycast={() => null} />
            </group>
            <group renderOrder={3}>
                <mesh geometry={city.walls} material={materials.city} raycast={() => null} />
                <mesh geometry={shapes.power} material={materials.thing} raycast={() => null} />
                <InstancedSet geometry={shapes.farShip} material={materials.free} items={ROADSTEAD} hidden={!offline || idle} hideFilter={(s) => s.late || idle} speed={0.5} castShadow={false} receiveShadow={false} />
            </group>
            <group renderOrder={4}>
                <mesh geometry={shapes.land} material={materials.land} frustumCulled={false} raycast={() => null} />
                <MirrorFloor low={low} fragment={bayFragment} uniforms={SZ} size={[1300, 720]} position={[20, SEA, -290]} />
            </group>
            <group renderOrder={5}>
                <Dawn />
            </group>

            <group position={[HALL.x, 0, HALL.z]} rotation={[0, HALL.turn, 0]}>
                <mesh geometry={shapes.hall} material={materials.hall} castShadow receiveShadow raycast={() => null} />
                <Comes on={eco} drop={2.6} speed={0.7}><mesh geometry={shapes.solar} material={materials.leaf} raycast={() => null} /></Comes>
            </group>
            <Factory low={low} shapes={shapes} materials={materials} idle={idle} manual={manual} />
            <points geometry={shapes.sparks} material={materials.spark} frustumCulled={false} raycast={() => null} />
            <mesh geometry={shapes.signs} material={materials.sign} raycast={() => null} />
            <mesh geometry={shapes.props} material={materials.thing} castShadow receiveShadow raycast={() => null} />
            <group position={[NOTICE.x, 0, NOTICE.z]} rotation={[0, NOTICE.turn, 0]}>
                <Comes on={offline && !idle}>
                    <mesh geometry={shapes.notice} material={materials.free} castShadow raycast={() => null} />
                    <mesh geometry={shapes.noticeBoard} material={materials.sign} raycast={() => null} />
                </Comes>
            </group>

            <Haul low={low} geometry={shapes.agv} material={materials.halted} boxGeometry={shapes.box} boxMaterial={materials.box} count={13} speed={5.2} on={!idle && !manual} stopped={offline} lift={AGV} />
            <Haul low={low} geometry={shapes.truck} material={materials.thing} boxGeometry={shapes.box} boxMaterial={materials.box} count={6} speed={3.4} on={manual && !idle} stopped={false} lift={1.32} shift={30} />
            <InstancedSet geometry={shapes.agv} material={materials.halted} items={PARKED} castShadow={!low} />
            <Carts geometry={shapes.amr} material={materials.halted} on={!idle && !manual} stopped={offline} speed={CART_PACE * 1.5} />
            <Carts geometry={shapes.cart} material={materials.free} on={manual && !idle} stopped={false} speed={CART_PACE} />
            <Crowd low={low} idle={idle} manual={manual} offline={offline} />
            <Boats geometry={shapes.boat} material={materials.free} all={idle} />
            <Couriers geometry={shapes.drone} material={materials.free} on={!idle && !manual && !offline} />
            <Show low={low} />
            <Pulses on={!offline} />
            <Flow paths={LINKS} count={low ? 70 : 150} speed={0.5} amount={offline ? 0 : 1} color="#8fe8ff" size={0.42} spread={0} seed={132} />

            <Turbines tower={shapes.turbine} blades={shapes.blades} material={materials.leaf} on={eco} />
            <Comes on={eco} drop={2.6} speed={0.6}><mesh geometry={shapes.bank} material={materials.leaf} raycast={() => null} /></Comes>
            <InstancedSet geometry={shapes.mangrove} material={materials.leaf} items={city.mangroves} hidden={!eco} castShadow={false} receiveShadow={false} speed={0.6} />

            <Puffs env={SZ} count={low ? 42 : 84} tint="#8b8288" place={smoke} on={!eco && !idle} />
            <Puffs env={SZ} count={low ? 14 : 28} tint="#c9c2c4" place={steam} on={!eco && !idle} />
            <Puffs env={SZ} count={low ? 20 : 46} tint="#b4aab0" place={mist} on={!eco} floor={-4} />
            <GlowLight position={toWorld(HALL, [0, 4, 13])} color="#e4f0ff" intensity={14} on={!idle} distance={30} />
            <GlowLight position={[BUNS.x, 2.2, BUNS.z + 1.4]} color="#ffb45e" intensity={9} on distance={13} />
            <GlowLight position={[BOOTH.x + 1, 4, BOOTH.z + 5]} color={offline ? '#6a86ff' : '#4fd0ff'} intensity={7} on={!idle} distance={16} />
            <Flock count={low ? 14 : 26} center={[44, 12, 0]} radius={[26, 14]} speed={0.45} formation="swarm" scattered={!eco && !idle} gone={!eco && !idle} color="#f2f2ee" size={0.6} seed={41} />

            <Marker id="ecology" position={[CHIMNEYS[0][0] + 27, 64, CHIMNEYS[0][1] + 2]} color="#ffb070" reverseColor="#8dffab" />
            <Marker id="manufacturing" position={toWorld(HALL, [2, 17, 6])} color="#ffcf8a" reverseColor="#c87a5a" />
            <Marker id="automation" position={[QUAY.x, 36, CRANES[0]]} color="#ff9a6a" reverseColor="#ffe0b0" />
            <Marker id="connectivity" position={[MAST.x, MAST.h + 3.6, MAST.z]} color="#7fe0ff" reverseColor="#9aa0c0" />
        </group>
    );
}
