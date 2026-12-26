import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { noiseTexture } from '../../lib/noiseTexture';
import { withLite } from '../../lib/detail';
import { optics } from '../../lib/optics';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { BOREAL, borealLake, createGroundMaterial, createStoneMaterial, createTreeMaterial, createTreeShadow, flameFragment, flameVertex } from '../../lib/shaders/boreal';
import {
    CABIN,
    DAWN,
    DOCK,
    FIRE,
    LOG,
    MOOSE,
    aspenGeometry,
    logGeometry,
    mooseGeometry,
    mushroomGeometry,
    myceliumTexture,
    plantWoods,
    pond,
    shrubGeometry,
    spruceGeometry,
    strew,
    woodsGeometry,
    woodsHeight,
    woodsTexture,
} from '../../lib/borealForms';
import { boulderGeometry, tuftGeometry } from '../../lib/alpineForms';
import { gableGeometry, hullGeometry } from '../../lib/arcticForms';
import { Atmosphere, DetailedSet, Flock, GlowLight, Ground, InstancedSet, Marker, Particles, mergeParts, seededRandom, useReversed, useVertexMaterial } from './kit';
import { Lake } from './Lake';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';

/**
 * ТАЙГА — лесное озеро на рассвете. Формы и расстановка леса в
 * lib/borealForms.js, земля, хвоя, вода и пламя в lib/shaders/boreal.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const LAKE_SIZE = [80, 76];
const LAKE_CENTER = [-6, -10];

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_LOOK = {
    dawn: { sun: new THREE.Color(1.7, 1.22, 0.86), shade: new THREE.Color(0.40, 0.43, 0.55), haze: new THREE.Color('#e3cdb4'), cover: 0.5 },
    winter: { sun: new THREE.Color(1.0, 1.02, 1.08), shade: new THREE.Color(0.50, 0.55, 0.63), haze: new THREE.Color('#d3dae3'), cover: 0.72 },
    smoke: { sun: new THREE.Color(1.0, 0.56, 0.32), shade: new THREE.Color(0.24, 0.17, 0.14), haze: new THREE.Color('#b98a64'), cover: 0.58 },
};
const CLOUD_INPUT = {
    uNoise: BOREAL.uNoise,
    uSunDir: BOREAL.uSunDir,
    uCloudSun: { value: CLOUD_LOOK.dawn.sun.clone() },
    uCloudShade: { value: CLOUD_LOOK.dawn.shade.clone() },
    uCloudHaze: { value: CLOUD_LOOK.dawn.haze.clone() },
    uCover: { value: 0.5 },
};
const AMBIENT = { dawn: new THREE.Color('#9fb3c8'), winter: new THREE.Color('#b9c8dc'), smoke: new THREE.Color('#7a6457') };

/** Плавно ведёт общие величины к тому, что выбрал зритель. */
function Season({ winter, severed, burning }) {
    const tint = useMemo(() => new THREE.Color(), []);
    const mood = burning ? 'smoke' : (winter ? 'winter' : 'dawn');
    useEffect(() => {
        // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
        BOREAL.uWinter.value = winter ? 1 : 0;
        BOREAL.uLink.value = severed ? 0 : 1;
        BOREAL.uBurn.value = burning ? 1 : 0;
        BOREAL.uFlame.value = burning ? 1 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-dt * 0.9);
        BOREAL.uTime.value = state.clock.elapsedTime;
        BOREAL.uWinter.value = damp(BOREAL.uWinter.value, winter ? 1 : 0, 0.55, dt);
        BOREAL.uLink.value = damp(BOREAL.uLink.value, severed ? 0 : 1, 1.4, dt);
        BOREAL.uFlame.value = damp(BOREAL.uFlame.value, burning ? 1 : 0, 1.4, dt);
        // Огонь идёт фронтом секунд пятнадцать; лес поднимается заново быстрее
        BOREAL.uBurn.value = burning ? Math.min(1, BOREAL.uBurn.value + dt / 15) : Math.max(0, BOREAL.uBurn.value - (BOREAL.uFlame.value < 0.3 ? dt / 4 : 0));
        BOREAL.uAmbient.value.lerp(AMBIENT[mood], k);
        const look = CLOUD_LOOK[mood];
        CLOUD_INPUT.uCloudSun.value.lerp(look.sun, k);
        CLOUD_INPUT.uCloudShade.value.lerp(look.shade, k);
        CLOUD_INPUT.uCloudHaze.value.lerp(look.haze, k);
        CLOUD_INPUT.uCover.value = damp(CLOUD_INPUT.uCover.value, look.cover, 0.6, dt);
        const { dir, color } = optics.sun;
        if (dir) {
            BOREAL.uSunDir.value.lerp(dir, k).normalize();
            BOREAL.uSunCol.value.lerp(tint.copy(color).multiplyScalar(mood === 'dawn' ? 2.5 : 1.3), k);
        }
    });
    return null;
}

/** Сила огня в дереве: разгорается, ревёт, оставляет чёрный ствол. */
const blaze = (queue) => {
    const age = BOREAL.uBurn.value * 1.25 - queue - 0.02;
    return smooth(age, 0, 0.04) * (1 - smooth(age, 0.12, 0.3)) * BOREAL.uFlame.value;
};

/** Языки пламени на кронах, до которых дошёл фронт. */
function Flames({ trees, on }) {
    const ref = useRef();
    const { geometry, material } = useMemo(() => {
        const quad = new THREE.PlaneGeometry(1, 1);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        geo.setAttribute('aFlame', new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 4), 4));
        geo.setAttribute('aHeat', new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 2), 2));
        geo.instanceCount = 0;
        const mat = new THREE.ShaderMaterial({
            vertexShader: flameVertex,
            fragmentShader: flameFragment,
            uniforms: { uNoise: BOREAL.uNoise, uTime: BOREAL.uTime },
            transparent: true,
            depthWrite: false,
            // В зеркале озера язык повёрнут изнанкой
            side: THREE.DoubleSide,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        return { geometry: geo, material: mat };
    }, [trees]);
    useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
    useFrame(() => {
        const mesh = ref.current;
        mesh.visible = on || BOREAL.uFlame.value > 0.02;
        if (!mesh.visible) return;
        const { aFlame, aHeat } = geometry.attributes;
        let n = 0;
        trees.forEach((t) => {
            const power = blaze(t.fire);
            if (power < 0.02) return;
            const w = (2.6 + t.v * 2.6) * (0.55 + power * 0.6);
            aFlame.setXYZW(n, t.x, t.y + (t.u - 0.2) * 1.6, t.z, w);
            aHeat.setXY(n, t.u, power);
            n += 1;
        });
        aFlame.needsUpdate = true;
        aHeat.needsUpdate = true;
        geometry.instanceCount = n;
    });
    return <mesh ref={ref} geometry={geometry} material={material} visible={false} frustumCulled={false} renderOrder={2} raycast={() => null} />;
}

/** Туман встаёт с тёплой воды и тянется к берегу. */
function mistAt(p, i, t) {
    const u = (t * 0.006 + i * 0.618034) % 1;
    p.x = -34 + u * 60;
    p.z = -15 + ((p.seed * 7.7) % 1) * 25 + Math.sin(t * 0.05 + i) * 1.5;
    p.y = 0.75 + p.seed * 0.8;
    p.size = 3.6 + ((p.seed * 13.1) % 1) * 3.4;
    p.density = Math.sin(Math.PI * u) * 0.17 * (pond(p.x, p.z) > -0.15 ? 1 : 0.35);
    p.heat = 0;
    p.age = t * 0.02 + i;
}

const CHIMNEY = [-0.95, 3.25, -0.35];

function stoveAt(p, i, t) {
    const age = (t * 0.07 + i / 12) % 1;
    const c = Math.cos(CABIN.turn);
    const s = Math.sin(CABIN.turn);
    p.x = CABIN.x + CHIMNEY[0] * c + CHIMNEY[2] * s + age * age * 3.4 + Math.sin(age * 7 + p.seed * 2) * 0.12;
    p.z = CABIN.z - CHIMNEY[0] * s + CHIMNEY[2] * c + age * 0.6;
    p.y = woodsHeight(CABIN.x, CABIN.z) + CHIMNEY[1] + age * 4.6;
    p.size = 0.22 + age * 1.25;
    p.density = smooth(age, 0, 0.08) * (1 - smooth(age, 0.35, 1)) * 0.42;
    p.heat = 0;
    p.age = age;
}

/** Сруб из брёвен с каменной трубой, мостки и каноэ. */
function Homestead({ winter }) {
    const paint = useVertexMaterial({ roughness: 0.9 });
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#140d08', roughness: 0.15, emissive: '#ffad52', emissiveIntensity: 2.6 }), []);
    const drift = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e6ecf4', roughness: 0.85 }), []);
    const red = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8c1f14', roughness: 0.32 }), []);
    const geo = useMemo(() => {
        const rand = seededRandom(0xcab1);
        const logs = [];
        const log = (long, pos, turned) => {
            const tone = 0.75 + rand() * 0.4;
            logs.push({ geo: new THREE.CylinderGeometry(0.115, 0.115, long, 9), color: new THREE.Color(0.30 * tone, 0.185 * tone, 0.105 * tone), pos, rot: turned ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2] });
        };
        for (let i = 0; i < 9; i += 1) {
            const y = 0.2 + i * 0.205;
            log(3.7, [0, y, 1.15]);
            log(3.7, [0, y, -1.15]);
            log(2.8, [1.62, y + 0.1, 0], true);
            log(2.8, [-1.62, y + 0.1, 0], true);
        }
        const attic = gableGeometry(3.3, 2.3, 0.02, 1.15).translate(0, 2.05, 0);
        attic.deleteAttribute('uv');
        logs.push({ geo: attic, color: '#6a4a30', pos: [0, 0, 0] });
        const slope = Math.atan2(1.15, 1.2);
        const roof = [];
        const snow = [];
        [-1, 1].forEach((side) => {
            for (let k = 0; k < 6; k += 1) {
                const out = 0.13 + k * 0.265;
                const tone = 0.05 + rand() * 0.03;
                roof.push({ geo: new THREE.BoxGeometry(4.1, 0.06, 0.4), color: new THREE.Color(tone * 1.15, tone, tone * 0.85), pos: [0, 3.3 - out * 0.96, side * out], rot: [side * (slope - 0.05), 0, 0] });
            }
            snow.push({ geo: new THREE.BoxGeometry(4.12, 0.2, 2.2, 10, 1, 6), color: '#ffffff', pos: [0, 3.38 - 0.78 * 0.96, side * 0.8], rot: [side * slope, 0, 0] });
        });
        for (let i = 0; i < 46; i += 1) {
            const a = (i % 6) * 1.047 + Math.floor(i / 6) * 0.5;
            const tone = 0.09 + rand() * 0.1;
            logs.push({ geo: new THREE.IcosahedronGeometry(0.14 + rand() * 0.03, 1), color: new THREE.Color(tone * 1.06, tone, tone * 0.93), pos: [CHIMNEY[0] + Math.cos(a) * 0.16, 2.35 + Math.floor(i / 6) * 0.13, CHIMNEY[2] + Math.sin(a) * 0.16] });
        }
        logs.push({ geo: new THREE.BoxGeometry(0.72, 1.45, 0.1), color: '#2c1a0f', pos: [0.72, 0.85, 1.26] });
        logs.push({ geo: new THREE.BoxGeometry(0.98, 0.78, 0.07), color: '#4a2f1b', pos: [-0.72, 1.18, 1.26] });
        // Поленница у стены
        for (let i = 0; i < 42; i += 1) {
            const tone = 0.7 + rand() * 0.6;
            logs.push({ geo: new THREE.CylinderGeometry(0.075, 0.075, 0.42, 6), color: new THREE.Color(0.30 * tone, 0.19 * tone, 0.10 * tone), pos: [2.02, 0.12 + Math.floor(i / 7) * 0.14, -0.55 + (i % 7) * 0.16 + (Math.floor(i / 7) % 2) * 0.07], rot: [0, 0, Math.PI / 2] });
        }
        const planks = [];
        for (let i = 0; i < 19; i += 1) {
            const tone = 0.10 + rand() * 0.07;
            planks.push({ geo: new THREE.BoxGeometry(0.25, 0.05, 1.15), color: new THREE.Color(tone * 1.08, tone, tone * 0.88), pos: [i * 0.285, 0.42 + rand() * 0.012, (rand() - 0.5) * 0.05], rot: [0, (rand() - 0.5) * 0.03, 0] });
        }
        [0.3, 2.6, 5].forEach((x) => [-0.48, 0.48].forEach((z) => planks.push({ geo: new THREE.CylinderGeometry(0.06, 0.07, 2.4, 6), color: '#2f2218', pos: [x, -0.55, z] })));
        return { cabin: mergeParts([...logs, ...roof]), snow: mergeParts(snow), dock: mergeParts(planks), canoe: hullGeometry().scale(0.85, 0.5, 0.62) };
    }, []);
    const cap = useRef();
    const boat = useRef();
    useFrame((state) => {
        const w = BOREAL.uWinter.value;
        cap.current.visible = w > 0.03;
        cap.current.position.y = -0.24 * (1 - w);
        const t = state.clock.elapsedTime;
        boat.current.position.y = 0.06 + Math.sin(t * 0.8) * 0.012 * (1 - w);
        boat.current.rotation.x = Math.sin(t * 0.6) * 0.025 * (1 - w);
    });
    const y = woodsHeight(CABIN.x, CABIN.z) - 0.05;
    return (
        <>
            <group position={[CABIN.x, y, CABIN.z]} rotation={[0, CABIN.turn, 0]}>
                <mesh geometry={geo.cabin} material={paint} castShadow receiveShadow raycast={() => null} />
                <mesh material={glass} position={[-0.72, 1.18, 1.31]} raycast={() => null}><boxGeometry args={[0.8, 0.6, 0.02]} /></mesh>
                <mesh ref={cap} geometry={geo.snow} material={drift} visible={winter} receiveShadow raycast={() => null} />
            </group>
            <group position={[DOCK.x, 0, DOCK.z]} rotation={[0, DOCK.turn, 0]}>
                <mesh geometry={geo.dock} material={paint} castShadow receiveShadow raycast={() => null} />
                <group ref={boat} position={[3.4, 0, 1.15]} rotation={[0, 0.12, 0]}>
                    <mesh geometry={geo.canoe} material={red} castShadow raycast={() => null} />
                </group>
            </group>
        </>
    );
}

export function Taiga() {
    const winter = useReversed('seasons');
    const severed = useReversed('mycelium');
    const scattered = useReversed('migration');
    const burning = useReversed('fireCycle');
    const low = useStore.getState().quality === 'low';

    const materials = useMemo(() => {
        noiseTexture().anisotropy = low ? 4 : 8;
        return { ground: createGroundMaterial(), tree: createTreeMaterial(!low), shadow: createTreeShadow(), stone: createStoneMaterial(), wood: createStoneMaterial({ wood: true }) };
    }, [low]);
    useEffect(() => () => materials.shadow.dispose(), [materials]);
    const ground = useMemo(() => woodsGeometry(low ? 192 : 320), [low]);
    const shapes = useMemo(() => ({
        near: [1, 2].map((s) => (low ? spruceGeometry(s, 0.5) : withLite(spruceGeometry(s, 1), spruceGeometry(s, 0.5)))),
        // За озером полная подробность уже не видна
        across: [1, 2, 3].map((s) => { const plain = spruceGeometry(s, 0.25); return [low ? spruceGeometry(s, 0.5) : withLite(spruceGeometry(s, 0.5), plain), plain]; }),
        far: [4, 5].map((s) => spruceGeometry(s, 0)),
        gold: [1, 2].map((s) => { const plain = aspenGeometry(s, 0.5); return [low ? aspenGeometry(s, 1) : withLite(aspenGeometry(s, 1), plain), plain]; }),
        farGold: [aspenGeometry(3, 0)],
        shrubs: [1, 2].map((s) => [shrubGeometry(s), shrubGeometry(s, true)]),
        sedge: [1, 2].map((s) => [tuftGeometry(s + 4, low ? 9 : 15), tuftGeometry(s + 4, 6)]),
        stones: [7, 8].map((s) => [boulderGeometry(s), boulderGeometry(s, 2)]),
        caps: [true, false].map((red) => { const plain = mushroomGeometry(red, true); return [withLite(mushroomGeometry(red), plain), plain]; }),
        moose: mooseGeometry(),
        log: logGeometry(),
    }), [low]);

    const woods = useMemo(() => {
        const trees = plantWoods({ step: low ? 2.75 : 2.3 });
        const map = woodsTexture(trees);
        BOREAL.uWoods.value = map;
        const near = (t) => t.z > -34 && Math.abs(t.x) < 46;
        const close = (t) => t.z > 6 && Math.abs(t.x) < 26;
        const split = (list, sets) => {
            const out = sets.map(() => []);
            list.forEach((t) => {
                const c = t.gold
                    ? new THREE.Color().setHSL(0.115 + t.u * 0.035, 0.9, 0.36 + t.u * 0.12)
                    : new THREE.Color().setHSL(0.29 + t.u * 0.09, 0.32, 0.135 + t.u * 0.055);
                out[Math.floor(t.u * sets.length) % sets.length].push({ p: [t.x, t.y, t.z], s: [t.k * (0.9 + t.u * 0.25), t.k, t.k * (0.9 + t.u * 0.25)], r: t.r, c, d: t.v });
            });
            return out;
        };
        const clear = (gap) => (w) => w < -gap;
        const lawn = [-15, 16, 15, 36];
        const rings = strew(0x3a5, 24, lawn, 2.7, clear(0.07));
        const caps = [[], []];
        rings.forEach((ring, i) => {
            const count = 3 + Math.floor(ring.u * 5);
            for (let q = 0; q < count; q += 1) {
                const a = q * 2.4 + ring.r;
                const out = 0.1 + q * 0.07;
                const [x, z] = [ring.x + Math.cos(a) * out, ring.z + Math.sin(a) * out];
                const k = 0.3 + ((ring.v * 9.7 + q * 0.37) % 1) * 0.42;
                caps[i % 5 < 3 ? 0 : 1].push({ p: [x, woodsHeight(x, z) - 0.03, z], s: [k, k, k], r: a, tilt: [Math.cos(a) * 0.12, Math.sin(a) * 0.12] });
            }
        });
        const nodes = [...trees.filter((t) => Math.abs(t.x) < 25 && t.z > -3 && pond(t.x, t.z) < -0.1), ...rings];
        const web = myceliumTexture(nodes, low ? 384 : 640);
        BOREAL.uWeb.value = web;
        const plant = ({ x, y, z, u, v, r }, size, c) => ({ p: [x, y - 0.03, z], s: [size, size, size], r, d: v, c, u });
        const pick = (list, sets) => sets.map((_, i) => list.filter((_t, j) => j % sets.length === i));
        const shrubs = pick(strew(0x5b1, low ? 420 : 1100, [-34, 34, 10, 42], 0, clear(0.1)).map((p) => plant(p, 0.8 + p.u * 0.7, new THREE.Color().setHSL(p.v < 0.24 ? 0.02 + p.v * 0.12 : 0.215 + p.v * 0.06, 0.55, 0.06 + p.u * 0.06))), shapes.shrubs);
        const sedge = pick(strew(0x5ed, low ? 260 : 800, [-34, 26, -18, 22], 0, (w) => w < 0.035 && w > -0.075).map((p) => plant(p, 0.8 + p.u * 0.8, new THREE.Color().setHSL(0.13, 0.25, 0.62 + p.v * 0.2))), shapes.sedge);
        const stones = pick(strew(0x570, low ? 70 : 150, [-36, 28, -20, 34], 0, (w, x, z) => w > -0.2 && w < 0.09 && (z > 6 || Math.abs(x) > 4)).map((p) => {
            const tone = 0.09 + p.v * 0.1;
            return { ...plant(p, 0.25 + p.u ** 4 * 1.6, new THREE.Color(tone * 1.1, tone, tone * 0.95)), s: [0.25 + p.u ** 4 * 1.6, 0.2 + p.u ** 4 * 1.1, 0.25 + p.u ** 4 * 1.5] };
        }), shapes.stones);
        const burnable = trees.filter((t) => t.fire < 1.25);
        const stride = Math.max(1, Math.ceil(burnable.length / (low ? 170 : 380)));
        return {
            map,
            web,
            near: split(trees.filter((t) => !t.gold && close(t)), shapes.near),
            across: split(trees.filter((t) => !t.gold && near(t) && !close(t)), shapes.across),
            far: split(trees.filter((t) => !t.gold && !near(t)), shapes.far),
            gold: split(trees.filter((t) => t.gold && near(t)), shapes.gold),
            farGold: split(trees.filter((t) => t.gold && !near(t)), shapes.farGold),
            caps, shrubs, sedge, stones,
            fuel: burnable.filter((_, i) => i % stride === 0),
        };
    }, [low, shapes]);
    useEffect(() => () => { woods.map.dispose(); woods.web.dispose(); }, [woods]);

    const plain = useVertexMaterial({ roughness: 0.6 });
    const sedgeMat = useVertexMaterial({ roughness: 0.85, side: THREE.DoubleSide }, { sway: 50 });
    const hide = useVertexMaterial({ roughness: 0.95 });

    const smokeAt = useMemo(() => {
        const { fuel } = woods;
        return (p, i, t) => {
            const src = fuel[(i * 37) % fuel.length];
            const age = (t * 0.06 + i * 0.618034) % 1;
            const queue = BOREAL.uBurn.value * 1.25 - src.fire;
            p.x = src.x + age ** 1.4 * 24 + (p.seed - 0.5) * 3;
            p.y = src.y + 5 + 27 * age ** 0.75;
            p.z = src.z - age * 7;
            p.size = 2 + age * 9.5;
            p.density = queue <= 0 ? 0 : smooth(queue, 0, 0.08) * (1 - smooth(queue, 0.45, 1.2)) * smooth(age, 0, 0.08) * (1 - smooth(age, 0.45, 1)) * 0.72;
            p.heat = Math.exp(-age * 13) * 0.8;
            p.age = t * 0.02 + age;
        };
    }, [woods]);

    const sky = {
        top: burning ? '#6a5a55' : (winter ? '#8296b0' : '#3a78b6'),
        horizon: burning ? '#cf8a56' : (winter ? '#d5dce5' : '#e6d8c2'),
        bottom: '#4a5058',
        sunColor: burning ? '#ff8f4a' : (winter ? '#f2f0ec' : '#ffd6a0'),
        sunDir: DAWN,
        haze: burning ? 1.6 : (winter ? 0.5 : 0.3),
    };
    const shadow = { depthMaterial: materials.shadow };

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: burning ? '#a47b5c' : (winter ? '#ccd5df' : '#c9c2b4'), near: winter ? 24 : 30, far: burning ? 170 : (winter ? 150 : 230) }}
                sun={{ position: [-44, 29, -33], color: burning ? '#ffab74' : (winter ? '#eef0ff' : '#ffd9a8'), intensity: burning ? 1.8 : (winter ? 1.7 : 3.4) }}
                hemi={{ sky: winter ? '#dfe8f8' : (burning ? '#a08a7c' : '#b8cce6'), ground: winter ? '#98a4b2' : '#3c3a26', intensity: winter ? 1 : 0.9 }}
            />
            <Season winter={winter} severed={severed} burning={burning} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={BOREAL.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                steps={low ? 16 : 32}
            />

            <Ground geometry={ground} material={materials.ground} receiveShadow />
            <Lake low={low} sky={sky} env={BOREAL} clouds={CLOUDS} fragment={borealLake} size={LAKE_SIZE} center={LAKE_CENTER} />

            {shapes.near.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.tree} items={woods.near[i]} {...shadow} />)}
            {shapes.across.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.2} material={materials.tree} items={woods.across[i]} {...shadow} />)}
            {shapes.gold.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.2} material={materials.tree} items={woods.gold[i]} {...shadow} />)}
            {shapes.far.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.tree} items={woods.far[i]} castShadow={false} receiveShadow={false} />)}
            {shapes.farGold.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.tree} items={woods.farGold[i]} castShadow={false} receiveShadow={false} />)}
            {shapes.shrubs.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.08} material={materials.tree} items={woods.shrubs[i]} hidden={winter} castShadow={false} />)}
            {shapes.sedge.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.08} material={sedgeMat} items={woods.sedge[i]} hidden={winter} castShadow={false} />)}
            {shapes.stones.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} material={materials.stone} items={woods.stones[i]} />)}
            {shapes.caps.map(([g, lite], i) => <DetailedSet key={g.uuid} geometry={g} lite={lite} share={0.03} material={plain} items={woods.caps[i]} hidden={winter || severed} />)}
            <InstancedSet geometry={shapes.log} material={materials.wood} items={LOG_ITEM} />
            <InstancedSet geometry={shapes.moose} material={hide} items={MOOSE_ITEM} hidden={burning || winter} />
            <Homestead winter={winter} />

            <Puffs env={BOREAL} count={low ? 16 : 30} tint="#fff3e2" place={mistAt} on={!winter && !burning} floor={-0.1} />
            <Puffs env={BOREAL} count={12} tint="#d9dde2" place={stoveAt} on={!burning} />
            <Puffs env={BOREAL} count={low ? 70 : 120} tint="#4d423b" place={smokeAt} on={burning} />
            <Flames trees={woods.fuel} on={burning} />
            <Particles mode="rise" count={low ? 160 : 340} area={[44, 20, 30]} center={[FIRE.x, 9, FIRE.z + 8]} size={0.16} speed={3.2} wind={1.5} color="#ff9a3a" amount={burning ? 1 : 0} opacity={1} seed={7} />
            <GlowLight position={[FIRE.x + 3, 7, FIRE.z + 15]} color="#ff7a2a" intensity={150} distance={60} on={burning} flicker={1} />
            <Particles mode="fall" count={low ? 420 : 900} area={[44, 18, 44]} center={[0, 8, 16]} size={0.1} speed={1.3} wind={0.8} color="#ffffff" amount={winter ? 1 : 0} additive={false} opacity={0.9} />

            <Flock count={17} formation="v" center={[-4, 15, -16]} radius={[30, 13]} scattered={scattered} color="#2b2a2a" size={0.62} seed={4} gone={burning} />

            <Marker id="seasons" position={[-15, 10.5, -14]} color="#cfe6ff" reverseColor="#ffffff" />
            <Marker id="mycelium" position={[3.4, 1.5, 24.4]} color="#7dffcf" reverseColor="#ff6a5a" />
            <Marker id="migration" position={[-3, 14, -18]} color="#b8dcff" reverseColor="#ffb870" />
            <Marker id="fireCycle" position={[17, 9.5, -17]} color="#9dffb4" reverseColor="#ff7a3a" />
        </group>
    );
}

const LOG_ITEM = [{ p: [LOG.x, woodsHeight(LOG.x, LOG.z) + 0.16, LOG.z], s: [1, 1, 1], r: LOG.turn }];
const MOOSE_ITEM = [{ p: [MOOSE.x, woodsHeight(MOOSE.x, MOOSE.z) - 0.02, MOOSE.z], s: [0.82, 0.82, 0.82], r: MOOSE.turn }];
