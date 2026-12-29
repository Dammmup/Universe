import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { farCarGeometry, farPalmGeometry } from '../../lib/cityForms';
import { datePalmGeometry } from '../../lib/duneForms';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics, DRY } from '../../lib/optics';
import { DUBAI, createCityMaterial, createDeckMaterial, createJetMaterial, createLandMaterial, createRailMaterial, createRainbowMaterial, createThingMaterial, poolFragment, seaFragment } from '../../lib/shaders/dubai';
import { createPalmMaterial } from '../../lib/shaders/dunes';
import { lakeVertex } from '../../lib/shaders/lake';
import { createShadeMaterial } from '../../lib/shaders/street';
import {
    BOATS,
    GROUND,
    LAKE,
    LANTERNS,
    LOUNGERS,
    METRO,
    PALMS_NEAR,
    POOL,
    SAIL,
    SUN,
    boatGeometry,
    cityGeometry,
    cranesOf,
    deckGeometry,
    drawLand,
    jibGeometry,
    lakeGeometry,
    landGeometry,
    landParts,
    makeRoad,
    mastGeometry,
    metroGeometry,
    outlineTexture,
    passerGeometry,
    planCity,
    planJets,
    planPalms,
    planStrollers,
    railGlassGeometry,
    sailGeometry,
    seaGeometry,
    strollAt,
    terraceGeometry,
    worksGeometry,
} from '../../lib/dubaiForms';
import { Atmosphere, Flock, GlowLight, InstancedSet, Marker, ORDER, seededRandom, useReversed } from './kit';
import { MirrorFloor } from './MirrorFloor';
import { Crowd } from './People';
import { Puffs } from './Puffs';
import { Traffic } from './StreetLife';

/**
 * ДУБАЙ — полдень на крыше: бассейн без бортика, внизу озеро с фонтаном,
 * шоссе и метро, за ними небоскрёбы, слева море, справа барханы. Формы — в
 * lib/dubaiForms.js, материалы — в lib/shaders/dubai.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const C = new THREE.Color();

/** Полдень, зной и ночь без единого огня: луна встаёт на место солнца. */
const MOOD = {
    day: { sun: [1.0, 0.94, 0.82], ambient: [0.42, 0.52, 0.66], horizon: '#c4d9e8', zenith: '#2a72c4' },
    heat: { sun: [1.05, 0.90, 0.66], ambient: [0.58, 0.53, 0.44], horizon: '#e6d2aa', zenith: '#a3ab9c' },
    night: { sun: [0.13, 0.17, 0.27], ambient: [0.030, 0.042, 0.078], horizon: '#28314c', zenith: '#070b1a' },
};
Object.values(MOOD).forEach((m) => Object.keys(m).forEach((k) => { m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    DUBAI.uSunCol.value.lerp(m.sun, k);
    DUBAI.uAmbient.value.lerp(m.ambient, k);
    DUBAI.uHorizon.value.lerp(m.horizon, k);
    DUBAI.uZenith.value.lerp(m.zenith, k);
};

const landShapes = (detail) => { const [land, shore] = landParts(landGeometry(detail)); return { land, shore }; };

function Climate({ dark, dry, level, hot }) {
    const goal = { uDark: dark ? 1 : 0, uDry: dry ? 1 : 0, uLevel: level ? 1 : 0, uHeat: hot && !dark ? 1 : 0, uPlay: dark || dry ? 0 : 1 };
    const mood = dark ? MOOD.night : hot ? MOOD.heat : MOOD.day;
    useEffect(() => {
        setMood(mood, 1);
        Object.entries(goal).forEach(([k, v]) => { DUBAI[k].value = v; });
        return () => { optics.heat = 0; };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        DUBAI.uTime.value = state.clock.elapsedTime;
        Object.entries(goal).forEach(([k, v]) => { DUBAI[k].value = damp(DUBAI[k].value, v, k === 'uPlay' ? 1.4 : 0.5, dt); });
        optics.heat = DUBAI.uHeat.value;
        setMood(mood, 1 - Math.exp(-0.8 * dt));
    });
    return null;
}

/** Озеро или море: отражение собирает сам шейдер. drop — на сколько уходит вода. */
function Sheet({ geometry, sea = false, y, drop = 0 }) {
    const ref = useRef();
    const material = useMemo(() => new THREE.ShaderMaterial({
        vertexShader: lakeVertex,
        fragmentShader: seaFragment,
        uniforms: { ...DUBAI, uSea: { value: sea ? 1 : 0 }, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } },
    }), [sea]);
    useEffect(() => () => material.dispose(), [material]);
    useFrame(({ scene }) => {
        const gone = drop * DUBAI.uDry.value;
        ref.current.position.y = y - gone;
        ref.current.visible = !drop || DUBAI.uDry.value < 0.97;
        if (!scene.fog) return;
        material.uniforms.uFog.value.copy(scene.fog.color);
        material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    return <mesh ref={ref} geometry={geometry} material={material} raycast={() => null} />;
}

/** Танцующий фонтан, его отражение в озере и радуга в водяной пыли. */
function Fountain({ low }) {
    const root = useRef();
    const rig = useMemo(() => {
        const jets = planJets(low ? 110 : 190);
        const ribbon = new THREE.PlaneGeometry(2, 1, 1, low ? 8 : 14).translate(0, 0.5, 0);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = ribbon.index;
        geo.setAttribute('position', ribbon.attributes.position);
        geo.setAttribute('aJet', new THREE.InstancedBufferAttribute(new Float32Array(jets.flat()), 4));
        geo.instanceCount = jets.length;
        return { geo, up: createJetMaterial(false), down: createJetMaterial(true), bow: createRainbowMaterial(), sheet: new THREE.PlaneGeometry(260, 90) };
    }, [low]);
    useEffect(() => () => Object.values(rig).forEach((r) => r.dispose()), [rig]);
    useFrame(({ scene }) => {
        root.current.visible = DUBAI.uPlay.value > 0.01;
        if (!scene.fog) return;
        [rig.up, rig.down].forEach((m) => { m.uniforms.uFog.value.copy(scene.fog.color); m.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far); });
    });
    return (
        <group ref={root}>
            <mesh geometry={rig.geo} material={rig.down} frustumCulled={false} renderOrder={1} raycast={() => null} />
            <mesh geometry={rig.geo} material={rig.up} frustumCulled={false} renderOrder={2} raycast={() => null} />
            <mesh geometry={rig.sheet} material={rig.bow} position={[LAKE.x + 40, GROUND + 42, LAKE.z - 4]} renderOrder={4} raycast={() => null} />
        </group>
    );
}
const mist = (p, i, t) => {
    const life = (t * 0.075 + p.seed) % 1;
    const u = ((i * 0.618) % 1) * 2 - 1;
    p.x = LAKE.x + u * 74 + life * 34;
    p.z = LAKE.z + 16 - 30 * Math.cos(u * 2.3) - life * 16;
    p.y = GROUND + 5 + life * 21;
    p.size = 6 + life * 17;
    p.density = 0.17 * smooth(life, 0, 0.2) * (1 - life);
    p.age = life;
};

/** Поезда метро ходят навстречу и стоят на станции; без тока — где застало. */
function Metro({ geometry, material, stopped }) {
    const refs = useRef([]);
    const st = useRef({ t: 6, k: stopped ? 0 : 1 });
    useFrame((_, delta) => {
        const s = st.current;
        s.k = damp(s.k, stopped ? 0 : 1, 0.9, Math.min(delta, 0.1));
        s.t += Math.min(delta, 0.25) * s.k;
        [1, -1].forEach((dir, i) => {
            // Подход, стоянка шесть секунд, отправление
            const t = (s.t + i * 21) % 42;
            const run = t < 18 ? -((18 - t) ** 2) * 1.45 : t < 24 ? 0 : (t - 24) ** 2 * 1.9;
            refs.current[i].position.set(METRO.x + dir * 2, METRO.y, METRO.stop - dir * run);
            refs.current[i].rotation.y = dir * (Math.PI / 2);
        });
    });
    return [0, 1].map((i) => <mesh key={i} ref={(m) => { refs.current[i] = m; }} geometry={geometry} material={material} raycast={() => null} />);
}

/** Стрелы кранов медленно ходят над стройкой. Строить вверх перестали — кранов нет. */
function Cranes({ list, jib, mast, material, stopped }) {
    const refs = useRef([]);
    const root = useRef();
    const st = useRef({ t: 0, k: stopped ? 0 : 1 });
    useFrame((_, delta) => {
        const s = st.current;
        s.k = damp(s.k, stopped ? 0 : 1, 1, Math.min(delta, 0.1));
        s.t += Math.min(delta, 0.1) * s.k;
        root.current.position.y = -150 * DUBAI.uLevel.value;
        root.current.visible = DUBAI.uLevel.value < 0.95;
        list.forEach((c, i) => { refs.current[i].rotation.y = c.turn + Math.sin(s.t * c.pace * 3) * 1.4; });
    });
    return (
        <group ref={root}>
            {list.map((c, i) => (
                <group key={c.turn} position={c.at}>
                    <mesh ref={(m) => { refs.current[i] = m; }} geometry={jib} material={material} raycast={() => null} />
                    <mesh geometry={mast} material={material} raycast={() => null} />
                </group>
            ))}
        </group>
    );
}

/** Яхты и доу: медленные круги у берега. Отель-парус при равенстве уходит в воду. */
function Shore({ boats, sail, material, level }) {
    const refs = useRef([]);
    const hotel = useRef();
    useFrame(({ clock }) => {
        const t = clock.elapsedTime;
        BOATS.forEach(([, x, z, turn, v], i) => {
            const a = turn + (t * v) / 60;
            refs.current[i].position.set(x + Math.cos(a) * 22, GROUND - 1.5 + Math.sin(t * 0.7 + i) * 0.12, z - Math.sin(a) * 46);
            refs.current[i].rotation.set(Math.sin(t * 0.8 + i) * 0.03, Math.atan2(Math.cos(a) * 46, -Math.sin(a) * 22), 0);
        });
        hotel.current.position.y = GROUND - DUBAI.uLevel.value * SAIL.h * 0.86;
        hotel.current.visible = !level || DUBAI.uLevel.value < 0.98;
    });
    return (
        <>
            {BOATS.map(([kind, x], i) => <mesh key={x} ref={(m) => { refs.current[i] = m; }} geometry={boats[kind]} material={material} raycast={() => null} />)}
            <mesh ref={hotel} geometry={sail} material={material} position={[SAIL.x, GROUND, SAIL.z]} raycast={() => null} />
        </>
    );
}

const PAINTS = ['#f4f4f1', '#e9e9e6', '#17181a', '#c9ccce', '#f4f4f1', '#8d9296', '#3a1518', '#1d2f45'];
const paintOf = (kind, u) => new THREE.Color(kind === 1 ? '#e6d9b8' : kind === 3 ? '#c8352c' : PAINTS[Math.floor(u * PAINTS.length)]);
const always = () => true;

function Highway({ low, shapes, material, dark, hot }) {
    const usual = low ? 11 : 17;
    const lanes = useMemo(() => makeRoad(usual), [usual]);
    // Новые машины просто перестают выезжать — дорога пустеет сама
    useEffect(() => { lanes.forEach((lane, i) => { lane.usual = dark ? 0 : hot ? i % 2 : usual; }); }, [lanes, dark, hot, usual]);
    return (
        <group position={[0, GROUND, 0]}>
            <Traffic shapes={shapes} material={material} lanes={() => lanes} green={always} paintOf={paintOf} />
        </group>
    );
}

const SKINS = ['#f0c4a2', '#d9a582', '#b57b56', '#8a5a3c', '#5f3c28', '#e6b48c'];
const SUMMER = ['#e4dfd4', '#e0685a', '#3f8fae', '#e9b84a', '#5f9a7c', '#f3d9c4', '#d98aa6', '#26394d'];
const away = Math.atan2(SUN[2], -SUN[0]);

/** Места у перил: x и поза. Стоят парами и поодиночке, лицом к фонтану. */
const RAIL = [[10.1, 'rest'], [11.0, 'lean'], [12.9, 'kandura'], [17.3, 'lean'], [18.1, 'rest'], [-19.6, 'kandura'], [-20.5, 'abaya'], [23.4, 'lean'], [13.8, 'abaya'], [20.2, 'rest'], [19.4, 'man'], [-18.8, 'lean'], [22.5, 'woman'], [15.0, 'man'], [-21.9, 'rest'], [16.2, 'woman']];
/** Места на бортике бассейна: дальний от города край и правый. */
const EDGE = [[8.16, 5.4], [8.16, 7.2], [-3.4, 17.12], [8.16, 12.6], [-9.6, 17.12], [-2.2, 17.12], [8.16, 2.6], [-14.2, 17.12]];
/** Петли прогулки между рядами лежаков: туда по z, обратно по второму z, на концах — полукруг. */
const WALKS = [[4.15, 5.95], [9.9, 11.7], [12.9, 14.7]];
const WALK_X = [10.3, 22.9];
const WALKERS = ['man', 'woman', 'kandura', 'abaya', 'woman', 'man', 'abaya', 'kandura'];

/** Точка петли на пути s; side — сдвиг вбок для идущих парой. */
function onLoop([z0, z1], s, side, at) {
    const [r, long] = [(z1 - z0) / 2, WALK_X[1] - WALK_X[0]];
    const bend = Math.PI * r;
    const run = s % (2 * (long + bend));
    const back = run >= long + bend;
    const u = back ? run - long - bend : run;
    const a = u < long ? 0 : (u - long) / r;
    const x = Math.min(u, long) + Math.sin(a) * (r + side);
    const z = Math.cos(a) * (r + side);
    at.x = back ? WALK_X[1] - x : WALK_X[0] + x;
    at.z = z0 + r + (back ? z : -z);
    at.turn = -a - (back ? Math.PI : 0);
}

/**
 * Люди на террасе: у перил, на лежаках, в воде и на бортике, на прогулке. Половина —
 * extra: они приходят, когда терраса перестаёт быть только для богатых.
 */
function planGuests(low) {
    const rand = seededRandom(0x60e5);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const out = [];
    const add = (role, who, extra, spot) => {
        const robe = who === 'kandura' ? '#d9d5ca' : who === 'abaya' ? '#15151a' : null;
        const tall = ['woman', 'abaya', 'rest', 'read'].includes(who) ? 1.6 + rand() * 0.12 : who === 'lean' ? 1.73 + rand() * 0.05 : 1.7 + rand() * 0.14;
        out.push({ role, who, extra, seed: rand(), size: tall, skin: new THREE.Color(pick(SKINS)), coat: new THREE.Color(robe ?? (who === 'swim' ? pick(['#26394d', '#e0685a', '#2f8f97', '#1b1d22']) : pick(SUMMER))), ...spot });
    };
    const [rail, edge, walk] = low ? [6, 3, 5] : [8, 3, 9];
    [0, 2, 3, 5, 7, 8, 9].forEach((k, i) => add('lie', i % 3 === 1 ? 'read' : i % 3 === 2 && k > 4 ? 'read' : 'recline', false, { x: LOUNGERS[k].x, z: LOUNGERS[k].z + 0.86 }));
    for (let i = 0; i < 6; i += 1) add('swim', 'swim', false, { x: POOL.x0 + 3 + ((i * 0.618) % 1) * 19, z: 2 + rand() * 10, dir: rand() > 0.5 ? 1 : -1 });
    RAIL.forEach(([x, who], i) => { if (i < rail || !low || i % 2) add('rail', who, i >= rail, { x, z: who === 'lean' ? -0.6 : who === 'rest' ? -0.5 : -0.4 }); });
    EDGE.forEach(([x, z], i) => add('edge', 'edge', i >= edge, { x, z, turn: z > 16 ? Math.PI / 2 : Math.PI }));
    // На каждой петле идут одним шагом, парами и поодиночке
    const walkers = low ? 15 : 24;
    for (let i = 0; i < walkers; i += 1) {
        const [lane, order] = [i % 3, Math.floor(i / 3)];
        const pair = order % 3 !== 2;
        const place = Math.floor(order / 3) * 2 + (pair ? 0 : 1);
        add('stroll', WALKERS[(order + lane * 2) % 8], i >= walk, { lane, side: pair ? (order % 3 ? 0.31 : -0.31) : 0, phase: place * 5.3 + lane * 7 });
    }
    return out;
}

function Guests({ low, open, hot, dry }) {
    const people = useMemo(() => planGuests(low), [low]);
    const st = useRef({ open: open ? 1 : 0, hot: hot ? 1 : 0, dry: dry ? 1 : 0 });
    const shade = useMemo(() => low && { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() }, [low]);
    useEffect(() => () => { if (shade) { shade.geometry.dispose(); shade.material.dispose(); } }, [shade]);
    const shades = useRef();
    useFrame((_, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        s.open = damp(s.open, open ? 1 : 0, 0.8, dt);
        s.hot = damp(s.hot, hot ? 1 : 0, 0.8, dt);
        s.dry = damp(s.dry, dry ? 1 : 0, 1.2, dt);
        if (shades.current) shades.current.instanceMatrix.needsUpdate = true;
    });
    const place = useCallback((p, i, time, at) => {
        const s = st.current;
        at.here = p.extra ? smooth(s.open, p.seed * 0.7, p.seed * 0.7 + 0.3) : 1;
        at.here *= 1 - smooth(s.hot, p.seed * 0.6, p.seed * 0.6 + 0.3);
        at.x = p.x;
        at.z = p.z;
        at.turn = Math.PI / 2;
        if (p.role === 'lie') at.y = 0.4;
        else if (p.role === 'edge') { at.y = 0.04; at.turn = p.turn; at.here *= 1 - smooth(s.dry, 0.05, 0.3); } else if (p.role === 'swim') {
            at.here *= 1 - smooth(s.dry, 0.05, 0.3);
            const a = time * 0.1 * p.dir + p.seed * 6.28;
            at.x += Math.cos(a) * 2;
            at.z += Math.sin(a) * 1.2;
            at.y = -0.05 - 0.775 * p.size + Math.sin(time * 1.3 + p.seed * 9) * 0.02;
            at.turn = -a - (p.dir * Math.PI) / 2;
        } else if (p.role === 'stroll') {
            onLoop(WALKS[p.lane], time * 0.95 + p.phase, p.side, at);
            at.gait = time * 0.95 + p.seed * 50;
        } else if (p.who !== 'lean' && p.who !== 'rest') at.turn += Math.sin(time * 0.2 + p.seed * 30) * 0.35;
        if (!shades.current) return;
        const casts = p.role === 'rail' || p.role === 'stroll' ? p.size * at.here : 0.0001;
        shades.current.setMatrixAt(i, M.compose(P.set(at.x, 0.03, at.z), Q.setFromAxisAngle(UP, away), V1.set(casts * 1.5, 1, 0.6)));
    }, []);
    return (
        <>
            <Crowd env={DUBAI} low={low} people={people} place={place} />
            {shade && <instancedMesh ref={shades} args={[shade.geometry, shade.material, people.length]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}

/** Прохожие у озера: далеко внизу, но идут. В зной и без воды набережная пустеет. */
function Promenade({ geometry, material, people, away: gone }) {
    const ref = useRef();
    const here = useRef(gone ? 0 : 1);
    useEffect(() => { people.forEach((p, i) => ref.current.setColorAt(i, C.set(p.c))); ref.current.instanceColor.needsUpdate = true; }, [people]);
    useFrame(({ clock }, delta) => {
        const mesh = ref.current;
        here.current = damp(here.current, gone ? 0 : 1, 0.9, Math.min(delta, 0.1));
        mesh.visible = here.current > 0.02;
        if (!mesh.visible) return;
        Q.identity();
        people.forEach((p, i) => {
            // Туда и обратно по своему отрезку берега
            const way = p.v ? Math.asin(Math.sin(clock.elapsedTime * p.v * 0.02 + i)) * 0.45 : 0;
            const [x, y, z] = strollAt(p.t + way, p.away);
            mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q, V1.setScalar(Math.max(0.0001, p.s * smooth(here.current, (i % 9) * 0.08, (i % 9) * 0.08 + 0.3)))));
        });
        mesh.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, people.length]} frustumCulled={false} raycast={() => null} />;
}

/** В лёгком режиме теней нет: пятна под зонтами, лежаками и пальмами. */
function StillShades() {
    const ref = useRef();
    const set = useMemo(() => ({ geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material: createShadeMaterial() }), []);
    const list = useMemo(() => {
        const at = (x, z, y, long, wide) => [x + (0.541 / 0.588) * y, z - (0.601 / 0.588) * y, long, wide];
        return [
            ...[[12.3, 3.1], [18.3, 3.1], [12.3, 8.3], [18.3, 8.3]].map(([x, z]) => at(x, z, 2.4, 5.2, 5)),
            ...LOUNGERS.map(({ x, z }) => at(x, z + 0.4, 0.3, 2.4, 1.7)),
            ...PALMS_NEAR.flatMap(([x, z]) => [at(x, z, 6, 7.5, 6), at(x, z, 0.4, 2.8, 2.2)]),
            at(-24.5, 4.4, 2.7, 7, 6),
        ];
    }, []);
    useEffect(() => {
        Q.setFromAxisAngle(UP, away);
        list.forEach(([x, z, long, wide], i) => ref.current.setMatrixAt(i, M.compose(P.set(x, 0.02, z), Q, V1.set(long, 1, wide))));
        ref.current.instanceMatrix.needsUpdate = true;
        return () => { set.geometry.dispose(); set.material.dispose(); };
    }, [list, set]);
    return <instancedMesh ref={ref} args={[set.geometry, set.material, list.length]} frustumCulled={false} raycast={() => null} />;
}

/** Живой огонь вместо электричества: свечи в фонарях и костры внизу. */
function Fires() {
    const ref = useRef();
    const set = useMemo(() => {
        const rand = seededRandom(0xf1e);
        const spots = LANTERNS.map(([x, z]) => [x, 0.24, z, 0.13]);
        for (let i = 0; i < 34; i += 1) spots.push([-130 + rand() * 230, GROUND + 0.8, -128 - rand() * 330, 0.75 + rand() * 0.5]);
        return { spots, geometry: new THREE.SphereGeometry(1, 8, 6), material: new THREE.MeshBasicMaterial({ toneMapped: false }) };
    }, []);
    useEffect(() => {
        set.spots.forEach(([x, y, z, r], i) => ref.current.setMatrixAt(i, M.compose(P.set(x, y, z), Q.identity(), V1.set(r, r * 1.3, r))));
        ref.current.instanceMatrix.needsUpdate = true;
        return () => { set.geometry.dispose(); set.material.dispose(); };
    }, [set]);
    useFrame(({ clock }) => {
        const k = DUBAI.uDark.value;
        ref.current.visible = k > 0.05;
        if (!ref.current.visible) return;
        const t = clock.elapsedTime;
        set.spots.forEach((_, i) => ref.current.setColorAt(i, C.setRGB(1.9, 0.62, 0.10).multiplyScalar(k * (0.75 + 0.25 * Math.sin(t * 7 + i * 5) * Math.sin(t * 4.3 + i)))));
        ref.current.instanceColor.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[set.geometry, set.material, set.spots.length]} frustumCulled={false} raycast={() => null} />;
}

const poolLevel = () => (DUBAI.uDry.value > 0.96 ? null : -0.05 - DUBAI.uDry.value * (POOL.deep - 0.02));

export function Dubai() {
    const dark = useReversed('energy');
    const dry = useReversed('desalination');
    const level = useReversed('luxury');
    const hot = useReversed('aircon');
    const low = useStore.getState().quality === 'low';

    const city = useMemo(() => {
        DUBAI.uNoise.value = noiseTexture();
        const plan = planCity();
        const canvas = document.createElement('canvas');
        const size = low ? 1024 : 2048;
        canvas.width = size;
        canvas.height = size;
        const palms = planPalms(plan);
        drawLand(canvas.getContext('2d'), size, plan, palms);
        const land = new THREE.CanvasTexture(canvas);
        land.flipY = false;
        land.anisotropy = low ? 4 : 8;
        const skyline = outlineTexture(plan);
        DUBAI.uLand.value = land;
        DUBAI.uSkyline.value = skyline;
        return { land, skyline, walls: cityGeometry(plan), works: worksGeometry(), cranes: cranesOf(plan), palms };
    }, [low]);
    useEffect(() => () => { city.land.dispose(); city.skyline.dispose(); }, [city]);

    const shapes = useMemo(() => ({
        ...landShapes(!low),
        lake: lakeGeometry(),
        bed: lakeGeometry(0.01),
        sea: seaGeometry(),
        sail: sailGeometry(),
        jib: jibGeometry(),
        mast: mastGeometry(),
        boats: [0, 1].map(boatGeometry),
        metro: metroGeometry(),
        cars: [0, 1, 2, 3].map(farCarGeometry),
        deck: deckGeometry(),
        terrace: terraceGeometry(),
        rail: railGlassGeometry(),
        palm: farPalmGeometry(),
        palms: [1, 2].map((s) => datePalmGeometry(s, low ? 0 : 1)),
        passer: passerGeometry(),
    }), [low]);
    const materials = useMemo(() => ({
        city: createCityMaterial(),
        land: createLandMaterial(),
        shore: createLandMaterial(true),
        deck: createDeckMaterial(),
        rail: createRailMaterial(),
        thing: createThingMaterial({ rough: 0.6 }),
        cloth: createThingMaterial({ side: THREE.DoubleSide, rough: 0.85 }),
        car: createThingMaterial({ form: 'car', rough: 0.35, metal: 0.1 }),
        palm: createPalmMaterial(DUBAI),
        passer: new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }),
    }), []);
    const palms = useMemo(() => [0, 1].map((k) => PALMS_NEAR.filter((p) => p[2] === k).map(([x, z], i) => ({ p: [x, 0.62, z], s: [1.05, 1.05, 1.05], r: i * 2.1 + k }))), []);
    const strollers = useMemo(() => planStrollers(low ? 130 : 260), [low]);

    return (
        <group>
            <Atmosphere
                sky={{
                    top: dark ? '#050818' : hot ? '#8f9f9c' : '#0d55b4',
                    horizon: dark ? '#262f4a' : hot ? '#e2cda4' : '#b9d4ea',
                    bottom: dark ? '#0c1018' : '#a89272',
                    sunColor: dark ? '#1a2238' : hot ? '#fff0c8' : '#fff4dc',
                    sunDir: SUN,
                    sunSize: hot ? 3 : 1.2,
                    haze: dark ? 0.1 : hot ? 0.9 : 0.35,
                    stars: dark ? 1 : 0,
                    clouds: dark ? 0 : hot ? 0.15 : 0.75,
                }}
                fog={{ color: dark ? '#20283e' : hot ? '#dcc69c' : '#bfd2de', near: hot && !dark ? 60 : 230, far: hot && !dark ? 760 : 1750 }}
                sun={{ position: [-43, 47, 48], color: dark ? '#8fa8e0' : hot ? '#fff0d0' : '#fff1d8', intensity: dark ? 0.5 : hot ? 4 : 4.3, disk: hot ? 0.03 : 0.012 }}
                hemi={{ sky: dark ? '#2c3a62' : hot ? '#e0d4b8' : '#a9c8ee', ground: dark ? '#141318' : '#b59a74', intensity: dark ? 0.55 : hot ? 1.05 : 0.82 }}
            />
            <Climate dark={dark} dry={dry} level={level} hot={hot} />

            <group userData={DRY}>
                <mesh geometry={shapes.land} material={materials.land} renderOrder={ORDER.ground + 2} position={[0, GROUND, 0]} raycast={() => null} />
                <mesh geometry={shapes.shore} material={materials.shore} renderOrder={ORDER.ground + 2} position={[0, GROUND, 0]} raycast={() => null} />
                <mesh geometry={shapes.bed} material={materials.land} renderOrder={ORDER.ground + 2} position={[0, GROUND - LAKE.deep, 0]} raycast={() => null} />
            </group>
            <Sheet geometry={shapes.lake} y={GROUND - 0.5} drop={LAKE.deep - 0.45} />
            <Sheet geometry={shapes.sea} sea y={GROUND - 1.4} />
            <mesh geometry={city.walls} material={materials.city} raycast={() => null} />
            <group userData={DRY}>
                <mesh geometry={city.works} material={materials.cloth} raycast={() => null} />
            </group>
            <Cranes list={city.cranes} jib={shapes.jib} mast={shapes.mast} material={materials.thing} stopped={dark} />
            <Shore boats={shapes.boats} sail={shapes.sail} material={materials.cloth} level={level} />
            <group userData={DRY}>
                <Highway low={low} shapes={shapes.cars} material={materials.car} dark={dark} hot={hot} />
            </group>
            <Metro geometry={shapes.metro} material={materials.cloth} stopped={dark} />
            <InstancedSet geometry={shapes.palm} material={materials.palm} items={city.palms} castShadow={false} receiveShadow={false} />
            <group userData={DRY}>
                <Promenade geometry={shapes.passer} material={materials.passer} people={strollers} away={hot || dry} />
            </group>
            <Fountain low={low} />
            <Puffs env={DUBAI} count={low ? 26 : 54} tint="#ffffff" place={mist} on={!dark && !dry} floor={GROUND - 0.5} />

            {/* Бассейн, под ним плита, и только потом земля далеко внизу: каждый закрывает следующего */}
            <mesh geometry={shapes.deck} material={materials.deck} renderOrder={ORDER.ground + 1} receiveShadow raycast={() => null} />
            <MirrorFloor low={low} fragment={poolFragment} uniforms={DUBAI} size={[POOL.x1 - POOL.x0, POOL.z1 - POOL.z0 + 0.3]} position={[(POOL.x0 + POOL.x1) / 2, -0.05, (POOL.z0 + POOL.z1) / 2 - 0.15]} level={poolLevel} />
            <mesh geometry={shapes.terrace} material={materials.cloth} castShadow receiveShadow raycast={() => null} />
            <mesh geometry={shapes.rail} material={materials.rail} renderOrder={5} raycast={() => null} />
            {shapes.palms.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.palm} items={palms[i]} />)}
            <Guests low={low} open={level} hot={hot && !dark} dry={dry} />
            {low && <StillShades />}
            <Fires />
            <GlowLight position={[9.6, 1.1, 3]} color="#ff9a3c" intensity={22} on={dark} distance={16} flicker={0.35} />
            <GlowLight position={[-18.6, 1.1, 3]} color="#ff9a3c" intensity={18} on={dark} distance={14} flicker={0.35} />
            <Flock count={7} center={[-46, 8, -96]} radius={[34, 18]} speed={0.1} formation="swarm" color={dark ? '#20242c' : '#f2efe8'} size={0.7} seed={21} />

            <Marker id="energy" position={[19.6, 9.2, -33]} color="#ffd27a" reverseColor="#8a95c8" />
            <Marker id="desalination" position={[-5, 1.4, -25]} color="#7fe4ff" reverseColor="#e0a860" />
            <Marker id="luxury" position={level ? [3.6, 7.2, -52] : [3.6, 27, -52]} color="#ffe2a0" reverseColor="#9fe0c8" />
            <Marker id="aircon" position={[-15.5, 8.4, -43]} color="#c4ecff" reverseColor="#ff8a3a" />
        </group>
    );
}
