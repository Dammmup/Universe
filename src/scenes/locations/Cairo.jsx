import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { dressed, farCarGeometry, farPalmGeometry, robeGeometry, walkerGeometry } from '../../lib/cityForms';
import { noiseTexture } from '../../lib/noiseTexture';
import { drawStele, STELE_ART } from '../../lib/scripts';
import { CAIRO, createCityMaterial, createDeckMaterial, createLandMaterial, createSteleMaterial, createStoneMaterial, createThingMaterial, nileFragment } from '../../lib/shaders/cairo';
import { createPalmMaterial } from '../../lib/shaders/dunes';
import { lakeVertex } from '../../lib/shaders/lake';
import { createShadeMaterial } from '../../lib/shaders/street';
import {
    BOATS,
    DANCER,
    DROP,
    GROUND,
    LOFT,
    PLATEAU,
    SPHINX,
    STELE,
    SUN,
    TOWER,
    WATER,
    boatAt,
    cityGeometry,
    dancerGeometry,
    deckGeometry,
    drawLand,
    feluccaGeometry,
    groundAt,
    landGeometry,
    latticeGeometry,
    loreGeometry,
    makeRoad,
    outlineTexture,
    planCity,
    planPalms,
    pyramidsGeometry,
    pyreGeometry,
    roofsGeometry,
    sitterGeometry,
    skirtGeometry,
    sphinxGeometry,
    steleGeometry,
    terraceGeometry,
} from '../../lib/cairoForms';
import { Atmosphere, Flock, GlowLight, InstancedSet, Marker, ORDER, Particles, seededRandom, useReversed } from './kit';
import { Puffs } from './Puffs';
import { Traffic } from './StreetLife';

/**
 * КАИР — закат на крыше старого города: танцор танура, стела с тремя
 * письменностями, внизу мечети и Нил, за полями — пирамиды. Формы — в
 * lib/cairoForms.js, материалы — в lib/shaders/cairo.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Закат, дым над руинами и пыльная буря. */
const MOOD = {
    dusk: { sun: [1.15, 0.66, 0.34], ambient: [0.40, 0.38, 0.46], horizon: '#efb27e', zenith: '#4b6a9c' },
    smoke: { sun: [0.92, 0.42, 0.18], ambient: [0.30, 0.27, 0.29], horizon: '#a8704f', zenith: '#4a4650' },
    storm: { sun: [0.80, 0.50, 0.25], ambient: [0.44, 0.35, 0.26], horizon: '#c79860', zenith: '#94754f' },
};
Object.values(MOOD).forEach((m) => Object.keys(m).forEach((k) => { m[k] = Array.isArray(m[k]) ? new THREE.Color(...m[k]) : new THREE.Color(m[k]); }));
const setMood = (m, k) => {
    CAIRO.uSunCol.value.lerp(m.sun, k);
    CAIRO.uAmbient.value.lerp(m.ambient, k);
    CAIRO.uHorizon.value.lerp(m.horizon, k);
    CAIRO.uZenith.value.lerp(m.zenith, k);
};

function Climate({ fall, babel, dry, sand }) {
    const goal = { uFall: fall ? 1 : 0, uBabel: babel ? 1 : 0, uDry: dry ? 1 : 0, uSand: sand ? 1 : 0, uStorm: sand ? 0.35 : 0 };
    const mood = sand ? MOOD.storm : fall ? MOOD.smoke : MOOD.dusk;
    useEffect(() => {
        setMood(mood, 1);
        Object.entries(goal).forEach(([k, v]) => { CAIRO[k].value = v; });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        CAIRO.uTime.value = state.clock.elapsedTime;
        Object.entries(goal).forEach(([k, v]) => { CAIRO[k].value = damp(CAIRO[k].value, v, k === 'uBabel' ? 1.2 : 0.5, dt); });
        setMood(mood, 1 - Math.exp(-0.8 * dt));
    });
    return null;
}

/** Нил: гладь опускается, когда верховья перекрыты. */
function Nile() {
    const ref = useRef();
    const rig = useMemo(() => ({
        geometry: new THREE.PlaneGeometry(1700, 190).rotateX(-Math.PI / 2).translate(20, 0, -166),
        material: new THREE.ShaderMaterial({ vertexShader: lakeVertex, fragmentShader: nileFragment, uniforms: { ...CAIRO, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } } }),
    }), []);
    useEffect(() => () => { rig.geometry.dispose(); rig.material.dispose(); }, [rig]);
    useFrame(({ scene }) => {
        ref.current.position.y = WATER - DROP * CAIRO.uDry.value;
        if (!scene.fog) return;
        rig.material.uniforms.uFog.value.copy(scene.fog.color);
        rig.material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    return <mesh ref={ref} geometry={rig.geometry} material={rig.material} raycast={() => null} />;
}

/** Фелюги ходят галсами; на мели ложатся на борт. */
function Boats({ geometry, material }) {
    const refs = useRef([]);
    const st = useRef({ t: 20 });
    useFrame((_, delta) => {
        const dry = CAIRO.uDry.value;
        const s = st.current;
        s.t += Math.min(delta, 0.1) * (1 - smooth(dry, 0.1, 0.5));
        BOATS.forEach((b, i) => {
            const [x, z, dir] = boatAt(b, s.t + i * 31);
            const m = refs.current[i];
            const bed = GROUND + groundAt(x, z) + 0.5;
            const y = Math.max(WATER - DROP * dry, bed);
            // Разворот через нос занимает пару секунд
            m.rotation.y = damp(m.rotation.y, dir > 0 ? 0.12 : Math.PI + 0.12, 0.9, Math.min(delta, 0.1));
            m.rotation.x = 0.07 + Math.sin(s.t * 0.8 + i) * 0.03 + smooth(dry, 0.5, 0.9) * 0.42;
            m.position.set(x, y, z);
        });
    });
    return BOATS.map((b, i) => <mesh key={b[0]} ref={(m) => { refs.current[i] = m; }} geometry={geometry} material={material} scale={b[4] * 1.15} raycast={() => null} />);
}

const PAINTS = ['#e8e6e0', '#b9bcbd', '#2a2c30', '#7d1f1a', '#e8e6e0', '#3f5570', '#8a8371'];
const paintOf = (kind, u) => new THREE.Color(kind === 1 ? '#f0efe9' : kind === 3 ? '#b5432f' : PAINTS[Math.floor(u * PAINTS.length)]);
const always = () => true;
function Corniche({ low, shapes, material, quiet }) {
    const usual = low ? 13 : 20;
    const lanes = useMemo(() => makeRoad(usual), [usual]);
    useEffect(() => { lanes.forEach((lane) => { lane.usual = quiet ? 0 : usual; }); }, [lanes, quiet, usual]);
    return <group position={[0, GROUND + 0.05, 0]}><Traffic shapes={shapes} material={material} lanes={() => lanes} green={always} paintOf={paintOf} /></group>;
}

/** Танура: танцор кружится без остановки, юбка расходится диском. */
function Tanoura({ low, material, cloth, gone }) {
    const root = useRef();
    const body = useRef();
    const skirts = useRef([]);
    const st = useRef({ a: 0, k: gone ? 0 : 1 });
    const shapes = useMemo(() => ({ body: dancerGeometry(), skirt: skirtGeometry(low) }), [low]);
    useFrame(({ clock }, delta) => {
        const s = st.current;
        const dt = Math.min(delta, 0.1);
        const t = clock.elapsedTime;
        s.k = damp(s.k, gone ? 0 : 1, 1.1, dt);
        root.current.visible = s.k > 0.02;
        s.a += dt * 4.4 * s.k;
        body.current.rotation.y = -s.a;
        // Верхняя юбка поднимается и опускается, нижняя отстаёт
        const lift = 0.5 + 0.5 * Math.sin(t * 0.5);
        const open = 0.35 + 0.65 * s.k;
        [[1.02 + lift * 0.42, 0.9, 0.13], [0.94, 1.06, -0.07]].forEach(([y, wide, lean], i) => {
            const m = skirts.current[i];
            m.position.y = y;
            m.scale.set(wide * open, 1 + (1 - s.k) * 5, wide * open);
            m.rotation.set(Math.sin(t * 1.1 + i) * 0.05 + lean, -s.a * (i ? 0.94 : 1), Math.cos(t * 1.1 + i) * 0.05, 'ZXY');
        });
        root.current.scale.setScalar(1.12 * Math.max(0.001, smooth(s.k, 0, 0.4)));
    });
    return (
        <group ref={root} position={[DANCER.x, 0.02, DANCER.z]}>
            <mesh ref={body} geometry={shapes.body} material={material} castShadow raycast={() => null} />
            {[0, 1].map((i) => <mesh key={i} ref={(m) => { skirts.current[i] = m; }} geometry={shapes.skirt} material={cloth} castShadow raycast={() => null} />)}
        </group>
    );
}

const SKINS = ['#b97f56', '#a56f49', '#8a5a3c', '#cf9a70', '#74492f'];
const GALABIYAS = ['#d9d2c2', '#8fa3ad', '#b9a27e', '#5d6b74', '#cfc0a2', '#7a6a58', '#e4ddcf', '#3f5a5f'];
const DRESSES = ['#a5432f', '#2f6a74', '#c79a3a', '#7a3a5f', '#1c1a20', '#4f6f4a'];
const away = Math.atan2(SUN[2], -SUN[0]);

/** [место, роль, лицом куда]: круг слушателей, музыканты, беседа под навесом, читатели у стелы. */
function planGuests(rand) {
    const out = [];
    const add = (x, z, role, at, extra = {}) => out.push({ x, z, role, at, ...extra });
    for (let i = 0; i < 13; i += 1) { const a = 0.18 + (i / 12) * 2.55 + (rand() - 0.5) * 0.08; const r = 4.3 + (i % 2) * 0.95; add(DANCER.x + Math.cos(a) * r, DANCER.z + Math.sin(a) * r, 'sit', [DANCER.x, DANCER.z]); }
    [[-8.4, 0.3], [-7.4, -0.9], [-9.7, 1.9]].forEach(([x, z]) => add(x, z, 'sit', [DANCER.x, DANCER.z], { band: true }));
    [[13.6, 8.6], [15.2, 8.7], [16.9, 8.6], [12.6, 7.4], [12.5, 5.8]].forEach(([x, z]) => add(x, z, 'sit', [15.4, 6.4], { high: 0.42 }));
    [[4.3, 3], [5.3, 3.9], [3.2, 2.9]].forEach(([x, z]) => add(x, z, 'stand', [STELE.x, STELE.z]));
    [[10.4, 4.4], [11.3, 3.6], [10.2, 3.2]].forEach(([x, z]) => add(x, z, 'stand', [10.6, 3.8]));
    [[-12.6, -2], [-3.2, -2.1], [1.8, -2.1], [2.6, -2.15], [16.4, -2.1], [17.2, -2.15], [21.2, -2.1]].forEach(([x, z]) => add(x, z, 'stand', [x + 1, -40]));
    [[-13.6, 2.6], [19.8, 5.4]].forEach(([x, z]) => add(x, z, 'stand', [x - 2, z]));
    return out.map((p) => ({ ...p, seed: rand(), size: 1.6 + rand() * 0.2, woman: rand() < 0.42 && !p.band }));
}

/**
 * Люди на крыше. При «Варварстве» расходятся, в «Немоте» отворачиваются
 * друг от друга и замирают, от песка уходят вниз.
 */
function Guests({ low, fall, babel, sand }) {
    const rig = useMemo(() => {
        const rand = seededRandom(0x91);
        const people = planGuests(rand);
        // 0 сидит, 1 в галабее, 2 в обычной одежде
        const shapes = [sitterGeometry(!low), robeGeometry(!low), walkerGeometry(false, !low)];
        const count = [0, 0, 0];
        people.forEach((p) => {
            p.kind = p.role === 'sit' ? 0 : p.woman || p.seed < 0.45 ? 1 : 2;
            p.slot = count[p.kind];
            count[p.kind] += 1;
            p.face = Math.atan2(-(p.at[1] - p.z), p.at[0] - p.x);
            p.skin = new THREE.Color(SKINS[Math.floor(rand() * SKINS.length)]);
            const list = p.woman ? DRESSES : GALABIYAS;
            p.coat = new THREE.Color(p.band ? '#e4ddcf' : list[Math.floor(rand() * list.length)]);
            p.hair = p.woman ? 0.05 + rand() * 0.5 : p.kind === 1 || rand() < 0.4 ? 0.95 : rand() * 0.4;
        });
        const geos = shapes.map((g, k) => dressed(g, count[k], ['aLook', 'aCoat']));
        people.forEach((p) => { geos[p.kind].attributes.aLook.setXYZW(p.slot, p.skin.r, p.skin.g, p.skin.b, -1); geos[p.kind].attributes.aCoat.setXYZW(p.slot, p.coat.r, p.coat.g, p.coat.b, p.hair); });
        return { people, geos, shapes, count, material: createThingMaterial({ form: 'people', side: THREE.DoubleSide, rough: 0.9 }) };
    }, [low]);
    const shade = useMemo(() => low && { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material: createShadeMaterial() }, [low]);
    useEffect(() => () => { rig.geos.forEach((g) => g.dispose()); rig.shapes.forEach((g) => g.dispose()); rig.material.dispose(); }, [rig]);
    useEffect(() => () => { if (shade) { shade.geometry.dispose(); shade.material.dispose(); } }, [shade]);
    const refs = useRef([]);
    const shades = useRef();
    const st = useRef({ gone: fall || sand ? 1 : 0, mute: babel ? 1 : 0 });
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime;
        const dt = Math.min(delta, 0.1);
        const s = st.current;
        s.gone = damp(s.gone, fall || sand ? 1 : 0, 0.8, dt);
        s.mute = damp(s.mute, babel ? 1 : 0, 0.9, dt);
        rig.people.forEach((p, i) => {
            const here = 1 - smooth(s.gone, p.seed * 0.6, p.seed * 0.6 + 0.35);
            const size = Math.max(0.0001, p.size * here);
            // Разговор — живые повороты; в немоте каждый сам по себе
            const talk = Math.sin(t * (0.5 + p.seed) + p.seed * 40) * 0.22 * (1 - s.mute);
            const turn = p.face + talk + s.mute * (p.band ? 0.4 : (p.seed > 0.5 ? 1 : -1) * (1.9 + p.seed));
            const bob = p.role === 'sit' ? Math.max(0, Math.sin(t * 4.4 + i)) * 0.012 * (1 - s.mute) : 0;
            M.compose(P.set(p.x, (p.high ?? 0) + bob, p.z), Q.setFromAxisAngle(UP, turn), V1.setScalar(size));
            refs.current[p.kind].setMatrixAt(p.slot, M);
            const long = here * (p.role === 'sit' ? 2.6 : 5);
            if (shades.current) shades.current.setMatrixAt(i, M.compose(P.set(p.x, 0.03, p.z), Q.setFromAxisAngle(UP, away), V1.set(Math.max(long, 0.0001), 1, p.role === 'sit' ? 0.9 : 0.62)));
        });
        refs.current.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; });
        if (shades.current) shades.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            {rig.geos.map((g, k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, rig.material, rig.count[k]]} castShadow={!low} receiveShadow={!low} frustumCulled={false} raycast={() => null} />)}
            {shade && <instancedMesh ref={shades} args={[shade.geometry, shade.material, rig.people.length]} frustumCulled={false} raycast={() => null} />}
        </>
    );
}

/** То, что держится на преемственности: книги, лютня, барабаны. Груда пепла — наоборот. */
function Lore({ geometry, material, gone }) {
    const ref = useRef();
    const k = useRef(gone ? 0 : 1);
    useFrame((_, delta) => {
        k.current = damp(k.current, gone ? 0 : 1, 0.9, Math.min(delta, 0.1));
        ref.current.visible = k.current > 0.02;
        ref.current.scale.set(1, k.current, 1);
    });
    return <mesh ref={ref} geometry={geometry} material={material} castShadow receiveShadow raycast={() => null} />;
}

/** Дым: костёр из книг на крыше и три пожара в городе. */
const PYRES = [[DANCER.x, 0.2, DANCER.z, 0.55, 1], [-62, GROUND + 9, -52, 3.2, 0.7], [30, GROUND + 9, -80, 3.6, 0.6], [92, GROUND + 8, -58, 3, 0.7]];
const smoke = (p, i, t) => {
    const [x, y, z, r, hot] = PYRES[i % 4];
    const life = (t * (i % 4 ? 0.045 : 0.13) + p.seed) % 1;
    const tall = i % 4 ? 52 : 7;
    p.x = x + (p.seed - 0.5) * r + life ** 1.3 * tall * 0.75;
    p.y = y + life * tall;
    p.z = z + ((p.seed * 7.3) % 1 - 0.5) * r + life * tall * 0.12;
    p.size = r * (0.7 + life * (i % 4 ? 4.4 : 3.2));
    p.density = 0.62 * smooth(life, 0, 0.08) * (1 - life) ** 1.4;
    p.heat = hot * Math.max(0, 1 - life * (i % 4 ? 9 : 4));
    p.age = life;
};
/** Пыльная буря: низкие валы через плато и реку. */
const dust = (p, i, t) => {
    const life = (t * 0.03 + p.seed) % 1;
    const far = (i * 0.618) % 1;
    p.x = -260 + life * 560;
    p.z = -20 - far * 470;
    p.y = GROUND + 6 + ((i * 0.37) % 1) * 26 + far * 12;
    p.size = 20 + far * 46;
    p.density = 0.15 * smooth(life, 0, 0.15) * smooth(1 - life, 0, 0.2);
    p.age = life * 3;
};

export function Cairo() {
    const fall = useReversed('culture');
    const babel = useReversed('language');
    const dry = useReversed('nile');
    const sand = useReversed('heritage');
    const low = useStore.getState().quality === 'low';

    const city = useMemo(() => {
        CAIRO.uNoise.value = noiseTexture();
        const plan = planCity();
        const paper = (w, h, draw) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; draw(canvas.getContext('2d')); return new THREE.CanvasTexture(canvas); };
        const size = low ? 1024 : 2048;
        const land = paper(size, size, (ctx) => drawLand(ctx, size, plan));
        land.flipY = false;
        const script = paper(...STELE_ART, drawStele);
        script.anisotropy = 8;
        const skyline = outlineTexture(plan);
        CAIRO.uLand.value = land;
        CAIRO.uScript.value = script;
        CAIRO.uSkyline.value = skyline;
        return { textures: [land, script, skyline], walls: cityGeometry(plan), roofs: roofsGeometry(plan, low), palms: planPalms(plan) };
    }, [low]);
    useEffect(() => () => city.textures.forEach((t) => t.dispose()), [city]);

    const shapes = useMemo(() => ({
        land: landGeometry(!low),
        pyramids: pyramidsGeometry(),
        sphinx: sphinxGeometry(),
        tower: latticeGeometry(),
        deck: deckGeometry(),
        terrace: terraceGeometry(),
        lore: loreGeometry(),
        pyre: pyreGeometry(),
        stele: steleGeometry(),
        boat: feluccaGeometry(),
        cars: [0, 1, 2, 3].map(farCarGeometry),
        palm: farPalmGeometry(),
    }), [low]);
    const materials = useMemo(() => ({
        city: createCityMaterial(),
        stone: createStoneMaterial(),
        land: createLandMaterial(),
        deck: createDeckMaterial(),
        stele: createSteleMaterial(),
        thing: createThingMaterial({ rough: 0.8 }),
        // Угли светят именно тогда, когда город гаснет
        ash: createThingMaterial({ dark: '0.0', rough: 1 }),
        cloth: createThingMaterial({ side: THREE.DoubleSide, rough: 0.85 }),
        car: createThingMaterial({ form: 'car', rough: 0.4, metal: 0.1 }),
        palm: createPalmMaterial(CAIRO),
    }), []);

    return (
        <group>
            <Atmosphere
                sky={{
                    top: sand ? '#8a6c48' : fall ? '#3d3a45' : '#2f5fa0',
                    horizon: sand ? '#c39358' : fall ? '#a56a48' : '#eeb07c',
                    bottom: sand ? '#8a6a46' : '#8a6a52',
                    sunColor: sand ? '#e8b878' : fall ? '#ff8a4a' : '#ffbe78',
                    sunDir: SUN,
                    sunSize: sand ? 3 : 2,
                    haze: sand ? 0.6 : 1.1,
                    stars: 0,
                    clouds: sand ? 0 : 1,
                }}
                fog={{ color: sand ? '#b98a54' : fall ? '#94634a' : '#dba57c', near: sand ? 80 : fall ? 80 : 130, far: sand ? 1700 : fall ? 1250 : 1650 }}
                sun={{ position: [-90, 29, -30], color: sand ? '#f0b878' : fall ? '#ff9050' : '#ffb06a', intensity: sand ? 2.1 : fall ? 3.2 : 5.6, disk: 0.014 }}
                hemi={{ sky: sand ? '#c8a478' : fall ? '#8a7a86' : '#a3aed2', ground: '#8a6244', intensity: sand ? 1 : fall ? 0.5 : 0.42 }}
            />
            <Climate fall={fall} babel={babel} dry={dry} sand={sand} />

            <mesh geometry={shapes.land} material={materials.land} renderOrder={ORDER.ground} position={[0, GROUND, 0]} frustumCulled={false} raycast={() => null} />
            <Nile />
            <mesh geometry={shapes.pyramids} material={materials.stone} raycast={() => null} />
            <mesh geometry={shapes.sphinx} material={materials.stone} position={[SPHINX.x, PLATEAU - 1, SPHINX.z]} scale={1.4} rotation={[0, -Math.PI / 2 - 0.12, 0]} raycast={() => null} />
            <mesh geometry={shapes.tower} material={materials.thing} position={[TOWER.x, GROUND, TOWER.z]} raycast={() => null} />
            <mesh geometry={city.walls} material={materials.city} castShadow receiveShadow raycast={() => null} />
            <Roofs geometry={city.roofs} material={materials.cloth} />
            <InstancedSet geometry={shapes.palm} material={materials.palm} items={city.palms} castShadow={false} receiveShadow={false} />
            <Boats geometry={shapes.boat} material={materials.cloth} />
            <Corniche low={low} shapes={shapes.cars} material={materials.car} quiet={fall || sand} />

            <mesh geometry={shapes.deck} material={materials.deck} receiveShadow raycast={() => null} />
            <mesh geometry={shapes.terrace} material={materials.cloth} castShadow receiveShadow raycast={() => null} />
            <Lore geometry={shapes.lore} material={materials.cloth} gone={fall} />
            <group position={[DANCER.x, 0, DANCER.z]}><Lore geometry={shapes.pyre} material={materials.ash} gone={!fall} /></group>
            <mesh geometry={shapes.stele} material={materials.stele} position={[STELE.x, 0, STELE.z]} rotation={[0, STELE.turn, 0]} castShadow receiveShadow raycast={() => null} />
            <Tanoura low={low} material={materials.thing} cloth={materials.cloth} gone={fall || sand} />
            <Guests low={low} fall={fall} babel={babel} sand={sand} />

            <Puffs env={CAIRO} count={low ? 48 : 96} tint="#5a4c44" place={smoke} on={fall} />
            <Puffs env={CAIRO} count={low ? 34 : 70} tint="#d8a468" place={dust} on={sand} floor={GROUND - 4} />
            <Particles mode="drift" count={low ? 260 : 600} area={[34, 7, 22]} center={[0, 4, 4]} size={0.09} speed={9} color="#e0b078" additive={false} opacity={0.7} amount={sand ? 1 : 0} seed={160} />
            <Particles mode="rise" count={70} area={[1.4, 6, 1.4]} center={[DANCER.x, 3, DANCER.z]} size={0.09} speed={2.4} wind={1.4} color="#ff8a3a" opacity={1} amount={fall ? 1 : 0} seed={77} />
            <GlowLight position={[DANCER.x, 1.4, DANCER.z]} color="#ff7a30" intensity={70} on={fall} distance={22} flicker={0.45} />
            <GlowLight position={[-2, 4.4, 2]} color="#ffb060" intensity={26} on={!fall} distance={18} />
            <Flock count={low ? 22 : 40} center={[LOFT.x - 6, 15, LOFT.z - 26]} radius={[17, 12]} speed={0.42} formation="swarm" scattered={fall} gone={sand} color="#ded5c6" size={0.42} seed={9} />

            <Marker id="culture" position={[DANCER.x, 4.6, DANCER.z]} color="#ffb0a0" reverseColor="#ff7a40" />
            <Marker id="language" position={[STELE.x, 6.2, STELE.z]} color="#ffe6b0" reverseColor="#c0b0ff" />
            <Marker id="nile" position={[-11.5, 1.2, -26]} color="#8fe0ff" reverseColor="#e0a860" />
            <Marker id="heritage" position={[0.8, 14.2, -40]} color="#ffd08a" reverseColor="#e8b070" />
        </group>
    );
}

/** Мелочь на крышах: в руинах её нет, крыши под ней обвалились. */
function Roofs({ geometry, material }) {
    const ref = useRef();
    useFrame(() => {
        const k = CAIRO.uFall.value;
        ref.current.visible = k < 0.6;
        ref.current.position.y = -k * 3;
    });
    return <mesh ref={ref} geometry={geometry} material={material} castShadow receiveShadow raycast={() => null} />;
}
