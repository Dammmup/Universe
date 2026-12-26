import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics } from '../../lib/optics';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { flameFragment, flameVertex } from '../../lib/shaders/boreal';
import { DUNES, createCamelMaterial, createPalmMaterial, createSandMaterial, createSandstone, oasisLake } from '../../lib/shaders/dunes';
import {
    ARCH,
    EVENING,
    FENNEC,
    FIRE,
    SNAG,
    TENT,
    TOWERS,
    archGeometry,
    camelGeometry,
    caravanTrail,
    datePalmGeometry,
    desertFlowerGeometry,
    duneGeometry,
    duneHeight,
    duneTexture,
    fennecGeometry,
    hearthGeometry,
    nomadGeometry,
    seedsAt,
    snagGeometry,
    strewSand,
    tentGeometry,
    towerGeometry,
} from '../../lib/duneForms';
import { boulderGeometry, tuftGeometry } from '../../lib/alpineForms';
import { Atmosphere, DetailedSet, Flock, GlowLight, Ground, InstancedSet, Marker, Particles, useReversed, useVertexMaterial } from './kit';
import { Lake } from './Lake';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';

/**
 * ПУСТЫНЯ — оазис среди дюн Сахары. Рельеф и формы в lib/duneForms.js,
 * песок, скалы и вода в lib/shaders/dunes.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const POOL_SIZE = [30, 22];
const POOL_CENTER = [-8, 7];
/** Когда стена пыли дошла до зрителя и мир вокруг пропал. */
const ENGULFED = 0.62;

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const look = (lit, shade, haze, cover, ambient, power) => ({ lit: new THREE.Color(...lit), shade: new THREE.Color(...shade), haze: new THREE.Color(haze), cover, ambient: new THREE.Color(ambient), power });
const MOODS = {
    day: look([0.95, 0.80, 0.62], [0.42, 0.42, 0.48], '#c6ced2', 0.24, '#b3b8c4', 2.9),
    bloom: look([0.95, 0.84, 0.70], [0.36, 0.38, 0.45], '#c6ced2', 0.42, '#b3bccb', 2.9),
    night: look([0.030, 0.038, 0.062], [0.008, 0.010, 0.018], '#0c1220', 0.2, '#33456a', 0.55),
    storm: look([0.55, 0.33, 0.17], [0.24, 0.14, 0.075], '#a06a3c', 0.55, '#a87850', 1.0),
    nightStorm: look([0.020, 0.018, 0.018], [0.008, 0.007, 0.007], '#17110d', 0.5, '#2b2420', 0.1),
};
const CLOUD_INPUT = {
    uNoise: DUNES.uNoise,
    uSunDir: DUNES.uSunDir,
    uCloudSun: { value: MOODS.day.lit.clone() },
    uCloudShade: { value: MOODS.day.shade.clone() },
    uCloudHaze: { value: MOODS.day.haze.clone() },
    uCover: { value: 0.27 },
};

/** Плавно ведёт общие величины к тому, что выбрал зритель. */
function Climate({ mood, night, storm, dried, bloom, onEngulf }) {
    const tint = useMemo(() => new THREE.Color(), []);
    const inside = useRef(storm);
    useEffect(() => {
        // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
        DUNES.uNight.value = night ? 1 : 0;
        DUNES.uStorm.value = storm ? 1 : 0;
        DUNES.uDry.value = dried ? 1 : 0;
        DUNES.uBloom.value = bloom ? 1 : 0;
        DUNES.uSea.value = dried ? -2.6 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-dt * 0.9);
        DUNES.uTime.value = state.clock.elapsedTime;
        DUNES.uNight.value = damp(DUNES.uNight.value, night ? 1 : 0, 0.9, dt);
        DUNES.uDry.value = damp(DUNES.uDry.value, dried ? 1 : 0, 0.5, dt);
        DUNES.uBloom.value = damp(DUNES.uBloom.value, bloom ? 1 : 0, 0.4, dt);
        DUNES.uSea.value = damp(DUNES.uSea.value, dried ? -2.6 : 0, 0.4, dt);
        // Стена пыли идёт от горизонта секунд двенадцать
        DUNES.uStorm.value = storm ? Math.min(1, DUNES.uStorm.value + dt / 12) : Math.max(0, DUNES.uStorm.value - dt / 5);
        DUNES.uBlow.value += dt * smooth(DUNES.uStorm.value, 0.4, 0.9) * 0.9;
        const now = storm && DUNES.uStorm.value > ENGULFED;
        if (now !== inside.current) { inside.current = now; onEngulf(now); }
        const m = MOODS[mood];
        DUNES.uAmbient.value.lerp(m.ambient, k);
        CLOUD_INPUT.uCloudSun.value.lerp(m.lit, k);
        CLOUD_INPUT.uCloudShade.value.lerp(m.shade, k);
        CLOUD_INPUT.uCloudHaze.value.lerp(m.haze, k);
        CLOUD_INPUT.uCover.value = damp(CLOUD_INPUT.uCover.value, m.cover, 0.6, dt);
        const { dir, color } = optics.sun;
        if (dir) {
            DUNES.uSunDir.value.lerp(dir, k).normalize();
            DUNES.uSunCol.value.lerp(tint.copy(color).multiplyScalar(m.power), k);
        }
    });
    return null;
}

/** Хабуб: стена клубов катится от горизонта, потом пыль летит вокруг. */
function wallAt(p, i, t) {
    const s = DUNES.uStorm.value;
    if (i % 4 === 3) {
        // Рваная пыль внутри бури
        const u = (t * (0.10 + p.seed * 0.05) + i * 0.618034) % 1;
        p.x = 48 - u * 96;
        p.z = -30 + ((p.seed * 7.7) % 1) * 52 + u * 14;
        p.y = 1.5 + ((p.seed * 3.1) % 1) * 9;
        p.size = 5 + p.seed * 7;
        p.density = smooth(s, 0.62, 0.85) * Math.sin(Math.PI * u) * 0.24;
        p.heat = 0;
        p.age = t * 0.12 + i;
        return;
    }
    const front = -150 + s * 190;
    const row = i % 3;
    const u = (i * 0.618034) % 1;
    p.x = -95 + u * 190 + Math.sin(t * 0.3 + i) * 2.5;
    p.y = 4 + row * 11 + Math.sin(t * 0.45 + i * 2.1) * 2.2 + p.seed * 4;
    // Верх стены нависает и валится вперёд
    p.z = front - 10 + row * 5 + Math.sin(u * 17) * 9 + Math.sin(t * 0.38 + i * 1.3) * 3;
    p.size = 14 + p.seed * 8;
    p.density = smooth(s, 0.02, 0.12) * (1 - smooth(p.z, -14, 16)) * 0.96;
    p.heat = 0;
    p.age = t * 0.1 + i * 0.7;
}

/** Дым и пламя костра. */
function smokeAt(p, i, t) {
    const age = (t * 0.09 + i / 10) % 1;
    p.x = FIRE.x + age * age * 2.2 + Math.sin(age * 8 + p.seed * 3) * 0.1;
    p.z = FIRE.z + age * 0.5;
    p.y = duneHeight(FIRE.x, FIRE.z) + 0.6 + age * 4.4;
    p.size = 0.16 + age * 0.95;
    p.density = smooth(age, 0, 0.1) * (1 - smooth(age, 0.35, 1)) * 0.3;
    p.heat = Math.exp(-age * 12) * 0.5;
    p.age = age;
}

function Campfire({ on }) {
    const ref = useRef();
    const { geometry, material } = useMemo(() => {
        const quad = new THREE.PlaneGeometry(1, 1);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        const y = duneHeight(FIRE.x, FIRE.z);
        const tongues = [[0, 0, 0.62], [0.14, 0.05, 0.42], [-0.13, 0.04, 0.46], [0.03, -0.12, 0.5], [-0.04, 0.14, 0.38]];
        geo.setAttribute('aFlame', new THREE.InstancedBufferAttribute(new Float32Array(tongues.flatMap(([x, z, w]) => [FIRE.x + x, y + 0.03, FIRE.z + z, w])), 4));
        geo.setAttribute('aHeat', new THREE.InstancedBufferAttribute(new Float32Array(tongues.flatMap((_, i) => [(i * 0.37) % 1, 0.95])), 2));
        geo.instanceCount = tongues.length;
        const mat = new THREE.ShaderMaterial({
            vertexShader: flameVertex,
            fragmentShader: flameFragment,
            uniforms: { uNoise: DUNES.uNoise, uTime: DUNES.uTime },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        return { geometry: geo, material: mat };
    }, []);
    useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
    return <mesh ref={ref} geometry={geometry} material={material} visible={on} frustumCulled={false} renderOrder={2} raycast={() => null} />;
}

/** Караван идёт по гребню: погонщик впереди, верблюды в поводу. */
function Caravan({ camel, camelMat, nomad, nomadMat, gone }) {
    const beasts = useRef();
    const guide = useRef();
    const count = 8;
    const level = useRef(gone ? 0 : 1);
    const rig = useMemo(() => {
        const curve = new THREE.CatmullRomCurve3(caravanTrail().map((p) => new THREE.Vector3(...p)));
        return { curve, long: curve.getLength(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), a: new THREE.Vector3(), s: new THREE.Vector3() };
    }, []);
    useFrame((state, delta) => {
        const { curve, long, m, q, e, p, a, s } = rig;
        level.current = damp(level.current, gone ? 0 : 1, 1.6, Math.min(delta, 0.1));
        beasts.current.visible = guide.current.visible = level.current > 0.01;
        if (!beasts.current.visible) return;
        const head = state.clock.elapsedTime * 0.75 + long * 0.94;
        const put = (mesh, i, back, size) => {
            const u = (((head - back) / long) % 1 + 1) % 1;
            curve.getPointAt(u, p);
            curve.getPointAt(Math.min(1, u + 0.012), a);
            const pitch = Math.atan2(duneHeight(a.x, a.z) - duneHeight(p.x, p.z), Math.hypot(a.x - p.x, a.z - p.z) || 1);
            e.set(0, Math.atan2(-(a.z - p.z), a.x - p.x), pitch * 0.6, 'YXZ');
            p.y = duneHeight(p.x, p.z) - 0.04;
            const k = size * level.current * smooth(u, 0, 0.03) * (1 - smooth(u, 0.96, 0.99));
            m.compose(p, q.setFromEuler(e), s.setScalar(Math.max(k, 1e-4)));
            mesh.setMatrixAt(i, m);
        };
        put(guide.current, 0, 0, 1.15);
        for (let i = 0; i < count; i += 1) put(beasts.current, i, 3 + i * 3.7, 1.05 + (i % 3) * 0.07);
        beasts.current.instanceMatrix.needsUpdate = true;
        guide.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            <instancedMesh ref={beasts} args={[camel, camelMat, count]} castShadow frustumCulled={false} raycast={() => null} />
            <instancedMesh ref={guide} args={[nomad, nomadMat, 1]} castShadow frustumCulled={false} raycast={() => null} />
        </>
    );
}

const at = (x, z, size, r, lift = 0) => ({ p: [x, duneHeight(x, z) + lift, z], s: [size, size, size], r });

export function Desert() {
    const night = useReversed('dayNight');
    const storm = useReversed('sandstorm');
    const dried = useReversed('oasis');
    const bloom = useReversed('desertBloom');
    const [engulfed, setEngulfed] = useState(storm);
    const low = useStore.getState().quality === 'low';
    const dusty = storm && engulfed;
    const mood = dusty ? (night ? 'nightStorm' : 'storm') : (night ? 'night' : (bloom ? 'bloom' : 'day'));

    const materials = useMemo(() => {
        noiseTexture().anisotropy = low ? 4 : 8;
        return { sand: createSandMaterial(), rock: createSandstone(), palm: createPalmMaterial(), camel: createCamelMaterial() };
    }, [low]);
    const ground = useMemo(() => duneGeometry(low ? 224 : 416), [low]);
    const map = useMemo(() => {
        const tex = duneTexture(low ? 256 : 384);
        DUNES.uSands.value = tex;
        return tex;
    }, [low]);
    useEffect(() => () => map.dispose(), [map]);
    const shapes = useMemo(() => ({
        palms: [1, 2, 3].map((s) => [datePalmGeometry(s, low ? 0 : 1), datePalmGeometry(s, low ? 0 : 0.5)]),
        towers: [1, 2, 3].map(towerGeometry),
        arch: archGeometry(),
        // Караван идёт по дальнему гребню
        camel: camelGeometry('pack', 0.62),
        drinker: camelGeometry('drink'),
        rester: camelGeometry('rest'),
        nomad: nomadGeometry(false),
        seated: nomadGeometry(true),
        tent: tentGeometry(),
        hearth: hearthGeometry(),
        fennec: fennecGeometry(),
        snag: snagGeometry(),
        stones: [11, 12].map((s) => [boulderGeometry(s), boulderGeometry(s, 2)]),
        straw: [21, 22].map((s) => tuftGeometry(s, low ? 12 : 20)),
        reeds: [23, 24].map((s) => tuftGeometry(s, low ? 12 : 20)),
        flowers: [1, 2, 3].map((s) => [desertFlowerGeometry(s), desertFlowerGeometry(s, true)]),
    }), [low]);

    const sown = useMemo(() => {
        const deal = (list, sets, make) => sets.map((_, i) => list.filter((_p, j) => j % sets.length === i).map(make));
        const camp = (x, z) => Math.hypot(x - TENT.x, z - TENT.z) < 4.2 || Math.hypot(x - FIRE.x, z - FIRE.z) < 2.4;
        const palms = strewSand(0x9a1, 30, [-26, 5, -6, 18], 1.6, (w, x, z) => w < -0.05 && w > -0.62 && !camp(x, z) && !(z > 8 && x > -15));
        const straw = strewSand(0x57a, low ? 90 : 190, [-34, 34, -22, 33], 1.1, (w, x, z, u) => w < -0.5 && !camp(x, z) && u < 0.15 + seedsAt(x, z) && Math.hypot(x, z - 34) > 4);
        const reeds = strewSand(0x4ee, low ? 130 : 300, [-22, 5, -2, 16], 0.22, (w) => w < 0.06 && w > -0.10);
        const palette = [[0.86, 0.62, 0.56], [0.80, 0.6, 0.6], [0.135, 0.9, 0.55], [0.11, 0.85, 0.52], [0.95, 0.5, 0.72], [0.12, 0.12, 0.92]];
        const near = strewSand(0xb10, low ? 1500 : 4200, [-26, 26, 2, 34], 0, (w, x, z, u) => w < -0.12 && !camp(x, z) && u < seedsAt(x, z) && Math.hypot(x, z - 34) > 2.2);
        const far = strewSand(0xb11, low ? 700 : 1700, [-44, 44, -34, 6], 0, (w, x, z, u) => w < -0.12 && !camp(x, z) && u < seedsAt(x, z));
        const stones = strewSand(0x570e, low ? 40 : 90, [-34, 34, -14, 33], 0.7, (w, x, z) => w < -0.25 && !camp(x, z) && Math.hypot(x, z - 34) > 3.4);
        return {
            palms: deal(palms, shapes.palms, (p) => ({ p: [p.x, p.y - 0.12, p.z], s: [0.95 + p.u * 0.25, 0.62 + p.v * 0.5, 0.95 + p.u * 0.25], r: p.r, c: new THREE.Color().setHSL(0.13, 0.1, 0.82 + p.u * 0.16), d: p.v })),
            straw: deal(straw, shapes.straw, (p) => { const k = 0.6 + p.u * 0.7; return { p: [p.x, p.y - 0.03, p.z], s: [k, k, k], r: p.r, c: new THREE.Color(2.5, 1.45, 1.7).multiplyScalar(0.75 + p.v * 0.4), c2: new THREE.Color(1.2, 1.1, 0.8), d: p.v }; }),
            reeds: deal(reeds, shapes.reeds, (p) => { const k = 0.8 + p.u * 0.9; return { p: [p.x, p.y - 0.05, p.z], s: [k, k * 1.25, k], r: p.r, c: new THREE.Color(1.15, 1.05, 0.8).multiplyScalar(0.7 + p.v * 0.5), c2: new THREE.Color(1.7, 1.25, 1.2), d: p.v }; }),
            flowers: deal([...near, ...far], shapes.flowers, (p) => {
                // Одного вида цветы растут пятном
                const kind = Math.floor((Math.sin(p.x * 0.21 + 1) + Math.sin(p.z * 0.27) + 2) * 1.5) % palette.length;
                const [h, s, l] = palette[p.v > 0.8 ? Math.floor(p.u * 6) : kind];
                const k = (1.2 + p.u * 0.9) * (p.z < 2 ? 1.9 : 1);
                return { p: [p.x, p.y - 0.01, p.z], s: [k, k, k], r: p.r, c: new THREE.Color().setHSL(h, s, l), d: Math.min(1, Math.hypot(p.x + 8, p.z - 7) / 48) };
            }),
            stones: deal(stones, shapes.stones, (p) => { const k = 0.1 + p.u ** 5 * 0.9; return { p: [p.x, p.y - k * 0.12, p.z], s: [k * 1.2, k * 0.8, k], r: p.r, c: new THREE.Color(0.36, 0.20, 0.115).multiplyScalar(0.6 + p.v * 0.6) }; }),
        };
    }, [low, shapes]);

    const wool = useVertexMaterial({ roughness: 0.95, side: THREE.DoubleSide });
    const fur = useVertexMaterial({ roughness: 0.95 });
    const blade = useVertexMaterial({ roughness: 0.85, side: THREE.DoubleSide }, { sway: 40 });
    const petals = useVertexMaterial({ roughness: 0.7, side: THREE.DoubleSide }, { sway: 20 });
    const stone = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.92 }), []);

    const sky = night
        ? { top: '#050a18', horizon: dusty ? '#1c140e' : '#18233c', bottom: '#0a0c12', sunColor: '#a8bcf0', sunDir: EVENING, sunSize: 0.6, stars: dusty ? 0.05 : 1.25, haze: 0.3, moon: dusty ? 0.1 : 1 }
        : { top: dusty ? '#8f5f38' : '#1d62b8', horizon: dusty ? '#c08650' : '#c9d2d4', bottom: '#a07a50', sunColor: dusty ? '#ff9a50' : '#ffe0ae', sunDir: EVENING, sunSize: dusty ? 2.2 : 1.2, stars: 0, haze: dusty ? 1.2 : 0.16, moon: 0 };
    const props = { castShadow: true };

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: dusty ? (night ? '#1a130d' : '#b27a48') : (night ? '#141d30' : '#d6cab6'), near: dusty ? 3 : 60, far: dusty ? 62 : 420 }}
                sun={{ position: EVENING.map((v) => v * 66), color: night ? '#a9bdf2' : (dusty ? '#ffa860' : '#ffdcae'), intensity: night ? (dusty ? 0.12 : 1.15) : (dusty ? 0.9 : 5) }}
                hemi={{ sky: night ? '#2c3d63' : (dusty ? '#c08a58' : '#b9cbe6'), ground: night ? '#14151c' : '#a8764a', intensity: night ? 0.62 : (dusty ? 1 : 0.8) }}
            />
            <Climate mood={mood} night={night} storm={storm} dried={dried} bloom={bloom} onEngulf={setEngulfed} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={DUNES.uTime}
                power={dusty ? 0 : (night ? 0.35 : 1)}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                strips={low ? 16 : 12}
                steps={low ? 16 : 32}
            />

            <Ground geometry={ground} material={materials.sand} receiveShadow />
            <Lake low={low} sky={sky} env={DUNES} clouds={CLOUDS} fragment={oasisLake} size={POOL_SIZE} center={POOL_CENTER} />

            {shapes.towers.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.rock} items={TOWER_ITEMS[i]} hidden={dusty} castShadow={false} receiveShadow={false} />)}
            <InstancedSet geometry={shapes.arch} material={materials.rock} items={ARCH_ITEM} hidden={dusty} castShadow={false} receiveShadow={false} />
            {shapes.stones.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} material={stone} items={sown.stones[i]} />)}
            <InstancedSet geometry={shapes.snag} material={fur} items={SNAG_ITEM} />

            {shapes.palms.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.42} material={materials.palm} items={sown.palms[i]} />)}
            {shapes.straw.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={blade} items={sown.straw[i]} blend={bloom ? 1 : 0} />)}
            {shapes.reeds.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={blade} items={sown.reeds[i]} blend={dried ? 1 : 0} castShadow={false} />)}
            {shapes.flowers.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} material={petals} items={sown.flowers[i]} hidden={!bloom} castShadow={false} speed={0.6} />)}

            <Caravan camel={shapes.camel} camelMat={materials.camel} nomad={shapes.nomad} nomadMat={fur} gone={dried || dusty} />
            <InstancedSet geometry={shapes.drinker} material={fur} items={DRINKERS} hidden={dried} {...props} />
            <InstancedSet geometry={shapes.rester} material={fur} items={RESTERS} hidden={dried} {...props} />
            <InstancedSet geometry={shapes.tent} material={wool} items={TENT_ITEM} hidden={dried} {...props} />
            <InstancedSet geometry={shapes.seated} material={fur} items={SEATED} hidden={dried} {...props} />
            <InstancedSet geometry={shapes.hearth} material={fur} items={HEARTH} />
            <InstancedSet geometry={shapes.fennec} material={fur} items={FENNEC_ITEM} hidden={!night || storm} />

            <Campfire on={night && !dusty && !dried} />
            <GlowLight position={[FIRE.x, duneHeight(FIRE.x, FIRE.z) + 0.9, FIRE.z]} color="#ff8a3a" intensity={34} distance={19} on={night && !dusty && !dried} flicker={1} />
            <GlowLight position={[TENT.x - 0.2, duneHeight(TENT.x, TENT.z) + 1, TENT.z]} color="#ffb060" intensity={9} distance={7} on={night && !dried} flicker={0.3} />
            <Particles mode="rise" count={36} area={[0.5, 3, 0.5]} center={[FIRE.x, duneHeight(FIRE.x, FIRE.z) + 1.9, FIRE.z]} size={0.05} speed={1.3} color="#ffa040" amount={night && !dusty && !dried ? 1 : 0} seed={12} />
            <Puffs env={DUNES} count={10} tint="#b9b2a8" place={smokeAt} on={!dusty && !dried} />

            <Puffs env={DUNES} count={low ? 96 : 150} tint="#c08650" place={wallAt} on={storm} />
            <Particles mode="drift" count={low ? 700 : 1500} area={[60, 9, 44]} center={[0, 5, 12]} size={0.09} speed={17} color={night ? '#5a4632' : '#e0a868'} amount={dusty ? 1 : 0} additive={false} opacity={0.75} seed={13} />

            <Flock count={8} formation="swarm" center={[-8, 11, -4]} radius={[14, 6]} color="#e9dfcf" size={0.36} gone={dried || storm || night} seed={5} />

            <Marker id="dayNight" position={[9, 15, -26]} color="#ffd36b" reverseColor="#8fb0ff" />
            <Marker id="sandstorm" position={[-24, 10.5, -30]} color="#bfe4ff" reverseColor="#ffb060" />
            <Marker id="oasis" position={[-10.5, 2.3, 9]} color="#6fe0ff" reverseColor="#d9b98a" />
            <Marker id="desertBloom" position={[-0.4, 2.7, 19]} color="#e0d0a0" reverseColor="#ff7ac0" />
        </group>
    );
}

const TOWER_ITEMS = [0, 1, 2].map((k) => TOWERS.filter((_, i) => i % 3 === k).map(([x, z, tall, wide], i) => ({ p: [x, duneHeight(x, z) - 2.5, z], s: [wide * 1.5, tall + 2.5, wide * 1.3], r: i * 1.9 + k })));
const ARCH_ITEM = [{ p: [ARCH.x, duneHeight(ARCH.x, ARCH.z) - 1.5, ARCH.z], s: [ARCH.scale, ARCH.scale, ARCH.scale], r: ARCH.turn }];
const SNAG_ITEM = [at(SNAG.x, SNAG.z, 1.15, 2.2, -0.1)];
const DRINKERS = [at(2.4, 4.6, 1.05, 3.0), at(1.6, 1.6, 0.98, 3.5)];
const RESTERS = [at(9.6, 10.2, 1.05, 2.6), at(11.4, 7.4, 1, 3.5)];
const TENT_ITEM = [at(TENT.x, TENT.z, 1.12, TENT.turn, -0.06)];
const SEATED = [at(FIRE.x + 1.15, FIRE.z - 0.5, 1.05, 2.7), at(FIRE.x - 1.0, FIRE.z - 0.75, 1, -0.55), at(FIRE.x + 0.1, FIRE.z - 1.35, 1.02, -1.6)];
const HEARTH = [at(FIRE.x, FIRE.z, 1, 0)];
const FENNEC_ITEM = [at(FENNEC.x, FENNEC.z, 1.7, FENNEC.turn)];
