import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { createLeafAtlas, printLeaves } from '../../lib/leafAtlas';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics } from '../../lib/optics';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { JUNGLE, createFoliage, createFoliageShadow, createJaguarCoat, createLilypad, createWildsGround, hangLeaves, jungleRiver } from '../../lib/shaders/jungle';
import {
    BRIDGE,
    CUT,
    DOZER,
    DROUGHT,
    KAPOK,
    NOON,
    CUT_EDGE,
    acaiGeometry,
    bloomGeometry,
    broadleafGeometry,
    caimanGeometry,
    canopyGeometry,
    capybaraGeometry,
    curtainGeometry,
    cutAt,
    fernGeometry,
    inBark,
    jaguarGeometry,
    kapokGeometry,
    lianaGeometry,
    lilypadGeometry,
    macawGeometry,
    nearThicket,
    nearTree,
    plantWilds,
    river,
    strewWilds,
    swingAt,
    thicketGeometry,
    wildsGeometry,
    wildsHeight,
    wildsTexture,
} from '../../lib/jungleForms';
import { logGeometry } from '../../lib/borealForms';
import { dolphinGeometry } from '../../lib/oceanForms';
import { Atmosphere, DetailedSet, Flock, GlowLight, Ground, InstancedSet, Marker, Particles, Rain, mergeParts, seededRandom, useReversed, useVertexMaterial } from './kit';
import { Lake } from './Lake';
import { Puffs } from './Puffs';
import { SkyPanorama } from './SkyPanorama';

/**
 * ДЖУНГЛИ — излучина мутной реки в Амазонии. Формы и расстановка в
 * lib/jungleForms.js, земля, листва и вода в lib/shaders/jungle.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const RIVER_SIZE = [90, 190];
const RIVER_CENTER = [10, -40];

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const tone = (sun, shade, haze, cover) => ({ lit: new THREE.Color(...sun), shade: new THREE.Color(...shade), haze: new THREE.Color(haze), cover });
const MOODS = {
    rain: { ...tone([0.80, 0.76, 0.67], [0.17, 0.205, 0.235], '#9fb0ad', 0.6), ambient: new THREE.Color('#a9bfc0'), power: 2.3 },
    dry: { ...tone([0.92, 0.78, 0.58], [0.34, 0.30, 0.26], '#c9b48c', 0.24), ambient: new THREE.Color('#b8a98c'), power: 2.2 },
    wither: { ...tone([0.72, 0.62, 0.50], [0.22, 0.205, 0.20], '#a3967a', 0.68), ambient: new THREE.Color('#988c7c'), power: 1.5 },
    cut: { ...tone([0.92, 0.77, 0.60], [0.24, 0.21, 0.195], '#b8a183', 0.46), ambient: new THREE.Color('#b0a08c'), power: 2.4 },
};
const CLOUD_INPUT = {
    uNoise: JUNGLE.uNoise,
    uSunDir: JUNGLE.uSunDir,
    uCloudSun: { value: MOODS.rain.lit.clone() },
    uCloudShade: { value: MOODS.rain.shade.clone() },
    uCloudHaze: { value: MOODS.rain.haze.clone() },
    uCover: { value: 0.66 },
};

/** Плавно ведёт общие величины к тому, что выбрал зритель. */
function Climate({ mood, withered, drought, logged }) {
    const tint = useMemo(() => new THREE.Color(), []);
    useEffect(() => {
        // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
        JUNGLE.uWither.value = withered ? 1 : 0;
        JUNGLE.uDry.value = drought ? 1 : 0;
        JUNGLE.uRain.value = drought ? 0 : 1;
        JUNGLE.uSea.value = drought ? DROUGHT : 0;
        JUNGLE.uFell.value = logged ? 1 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-dt * 0.9);
        JUNGLE.uTime.value = state.clock.elapsedTime;
        JUNGLE.uWither.value = damp(JUNGLE.uWither.value, withered ? 1 : 0, 0.55, dt);
        JUNGLE.uDry.value = damp(JUNGLE.uDry.value, drought ? 1 : 0, 0.6, dt);
        JUNGLE.uRain.value = damp(JUNGLE.uRain.value, drought ? 0 : 1, 1.2, dt);
        JUNGLE.uSea.value = damp(JUNGLE.uSea.value, drought ? DROUGHT : 0, 0.5, dt);
        // Пила идёт секунд четырнадцать; лес поднимается быстрее
        JUNGLE.uFell.value = logged ? Math.min(1, JUNGLE.uFell.value + dt / 14) : Math.max(0, JUNGLE.uFell.value - dt / 4);
        const look = MOODS[mood];
        JUNGLE.uAmbient.value.lerp(look.ambient, k);
        CLOUD_INPUT.uCloudSun.value.lerp(look.lit, k);
        CLOUD_INPUT.uCloudShade.value.lerp(look.shade, k);
        CLOUD_INPUT.uCloudHaze.value.lerp(look.haze, k);
        CLOUD_INPUT.uCover.value = damp(CLOUD_INPUT.uCover.value, look.cover, 0.6, dt);
        const { dir, color } = optics.sun;
        if (dir) {
            JUNGLE.uSunDir.value.lerp(dir, k).normalize();
            JUNGLE.uSunCol.value.lerp(tint.copy(color).multiplyScalar(look.power), k);
        }
    });
    return null;
}

/** Пар над рекой: тянется между стенами леса и к полудню станет облаком. */
function mistAt(p, i, t) {
    const u = (t * 0.005 + i * 0.618034) % 1;
    const far = (p.seed * 7.7) % 1;
    p.z = 8 - far * 100;
    p.x = -26 + u * 74 + Math.sin(t * 0.04 + i) * 2;
    const over = i % 2;
    p.y = over ? 8.5 + far * 5 + p.seed * 3 : 1.6 + p.seed * 1.6;
    p.size = (over ? 6 : 4) + ((p.seed * 13.1) % 1) * 5 + far * 3;
    p.density = Math.sin(Math.PI * u) * (over ? 0.15 : 0.10) * smooth(far, 0.12, 0.45);
    p.heat = 0;
    p.age = t * 0.015 + i;
}

/** Костры из веток на просеке. */
function slashAt(p, i, t) {
    const age = (t * 0.05 + i * 0.618034) % 1;
    const at = i % 3;
    const x = CUT.x + [2, 13, 5][at];
    const z = CUT.z + [9, -4, -20][at];
    p.x = x + age * 9 + (p.seed - 0.5) * 1.5;
    p.y = wildsHeight(x, z) + 0.6 + 17 * age ** 0.8;
    p.z = z - age * 3;
    p.size = 0.9 + age * 5.5;
    p.density = smooth(JUNGLE.uFell.value * 1.3 - cutAt(x, z), 0.2, 0.4) * smooth(age, 0, 0.08) * (1 - smooth(age, 0.4, 1)) * 0.5;
    p.heat = Math.exp(-age * 16) * 0.7;
    p.age = t * 0.02 + age;
}

/** Розовый речной дельфин: раз в полминуты показывает спину. */
function Boto({ gone, material }) {
    const ref = useRef();
    const geometry = useMemo(() => dolphinGeometry(), []);
    useFrame((state) => {
        const t = (state.clock.elapsedTime + 4) % 21;
        const u = (t % 2.6) / 2.6;
        const mesh = ref.current;
        mesh.visible = !gone && t < 7.8;
        if (!mesh.visible) return;
        mesh.position.set(9.5 - t * 0.75, JUNGLE.uSea.value - 0.62 + Math.sin(Math.PI * u) * 0.62, 8 + t * 0.35);
        mesh.rotation.set(0, Math.PI + 0.43, Math.cos(Math.PI * u) * 0.55, 'YXZ');
    });
    return <mesh ref={ref} geometry={geometry} material={material} scale={0.95} visible={false} castShadow raycast={() => null} />;
}

/** Всё, что держится на воде, поднимается и опускается вместе с рекой. */
function Afloat({ children }) {
    const ref = useRef();
    useFrame(() => { ref.current.position.y = JUNGLE.uSea.value; });
    return <group ref={ref}>{children}</group>;
}

/** Бульдозер и штабель брёвен. */
function dozerGeometry() {
    const yellow = '#d99a1c';
    const steel = '#4b4a48';
    const track = '#1d1b1a';
    const parts = [
        { geo: new THREE.BoxGeometry(2.5, 0.85, 1.25), color: yellow, pos: [0.1, 1.1, 0] },
        { geo: new THREE.BoxGeometry(1.1, 1.05, 1.15), color: '#c78a16', pos: [-0.65, 1.95, 0] },
        { geo: new THREE.BoxGeometry(1.14, 0.55, 1.19), color: '#1c2224', pos: [-0.65, 2.05, 0] },
        { geo: new THREE.BoxGeometry(1.35, 0.1, 1.4), color: yellow, pos: [-0.65, 2.52, 0] },
        { geo: new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), color: track, pos: [0.75, 1.85, 0.3] },
        { geo: new THREE.CylinderGeometry(1.1, 1.1, 2.7, 14, 1, true, -0.45, 0.9), color: steel, pos: [0.98, 0.85, 0], rot: [Math.PI / 2, Math.PI / 2, 0] },
    ];
    [-1, 1].forEach((s) => {
        parts.push({ geo: new THREE.CapsuleGeometry(0.42, 1.9, 6, 14).scale(1, 1, 0.55), color: track, pos: [0, 0.44, s * 0.85], rot: [0, 0, Math.PI / 2] });
        parts.push({ geo: new THREE.BoxGeometry(1.3, 0.12, 0.12), color: steel, pos: [1.35, 0.6, s * 0.75] });
        for (let i = 0; i < 5; i += 1) parts.push({ geo: new THREE.CylinderGeometry(0.2, 0.2, 0.1, 12), color: steel, pos: [-0.85 + i * 0.42, 0.36, s * 1.08], rot: [Math.PI / 2, 0, 0] });
    });
    const rand = seededRandom(0xd02);
    [[0, 0], [1, 0], [2, 0], [3, 0], [0.5, 1], [1.5, 1], [2.5, 1], [1, 2], [2, 2]].forEach(([i, row]) => {
        const shade = 0.75 + rand() * 0.4;
        const r = 0.36 + rand() * 0.05;
        parts.push({ geo: new THREE.CylinderGeometry(r, r, 5.2, 12, 1, true), color: new THREE.Color(0.20 * shade, 0.135 * shade, 0.085 * shade), pos: [-3.6 - i * 0.78, 0.38 + row * 0.66, -1 + rand() * 0.3], rot: [Math.PI / 2, 0, 0] });
        parts.push({ geo: new THREE.CylinderGeometry(r * 0.98, r * 0.98, 5.16, 12), color: new THREE.Color(0.52 * shade, 0.30 * shade, 0.15 * shade), pos: [-3.6 - i * 0.78, 0.38 + row * 0.66, -1 + rand() * 0.3], rot: [Math.PI / 2, 0, 0] });
    });
    return mergeParts(parts);
}

const at = (x, z, size, r, lift = 0) => ({ p: [x, wildsHeight(x, z) + lift, z], s: [size, size, size], r });

/** Печатает лист-атлас при входе и заново, если видеокарта потеряла картинки. */
function useLeafAtlas(size) {
    const gl = useThree((s) => s.gl);
    const atlas = useMemo(() => createLeafAtlas(size, size > 1024 ? 6 : 2), [size]);
    useLayoutEffect(() => {
        const print = () => printLeaves(gl, atlas);
        hangLeaves(atlas);
        print();
        gl.domElement.addEventListener('webglcontextrestored', print);
        return () => { gl.domElement.removeEventListener('webglcontextrestored', print); atlas.dispose(); };
    }, [gl, atlas]);
}

/** Ара сидят на провисшей лиане. */
const PERCH = [0.3, 0.38, 0.47].map((t) => { const [x, y, z] = swingAt(t); return [x, y + 0.04, z]; });
const LOG_TOP = 0.36;

export function Jungle() {
    const withered = useReversed('photosynthesis');
    const drought = useReversed('tropicalRain');
    const logged = useReversed('canopy');
    const extinct = useReversed('wildlife');
    const low = useStore.getState().quality === 'low';
    const mood = withered ? 'wither' : (drought ? 'dry' : (logged ? 'cut' : 'rain'));

    const materials = useMemo(() => {
        noiseTexture().anisotropy = low ? 4 : 8;
        return { ground: createWildsGround(), leaf: createFoliage(!low), shadow: createFoliageShadow(), jaguar: createJaguarCoat(), pad: createLilypad() };
    }, [low]);
    useEffect(() => () => materials.shadow.dispose(), [materials]);
    useLeafAtlas(low ? 1024 : 2048);
    const ground = useMemo(() => wildsGeometry(low ? 192 : 320), [low]);
    const shapes = useMemo(() => ({
        near: [1, 2, 3].map((s) => (low ? canopyGeometry(s, 0.5) : nearTree(s))),
        across: [4, 5, 6, 7].map((s) => canopyGeometry(s, 0.5)),
        far: [6, 7, 8].map((s) => canopyGeometry(s, 0)),
        crest: [8, 9, 10].map((s) => canopyGeometry(s, -1)),
        kapok: [kapokGeometry(low ? 0 : 1)],
        giants: [kapokGeometry(0)],
        palms: [1, 2].map((s) => acaiGeometry(s, 1)),
        farPalms: [acaiGeometry(3, 0)],
        thickets: [1, 2, 4].map((s) => (low ? thicketGeometry(s, 0) : nearThicket(s))),
        plainThickets: [1, 2, 4].map((s) => thicketGeometry(s, low ? 0 : 0.5)),
        curtains: [1, 2].map(curtainGeometry),
        ferns: [1, 2].map((s) => fernGeometry(s)),
        tall: [1, 2].map((s) => broadleafGeometry(s, true)),
        wide: [3, 4].map((s) => broadleafGeometry(s, false)),
        lianas: lianaGeometry(),
        pads: lilypadGeometry(),
        lotus: bloomGeometry([[9, 0.34, 0.45, '#f4dfe2'], [8, 0.3, 0.85, '#f7ecea'], [6, 0.22, 1.2, '#e9a9bb']]),
        torch: bloomGeometry([[6, 0.42, 0.55, '#c0200f'], [5, 0.36, 0.95, '#d8341a'], [4, 0.28, 1.25, '#e8641f']]),
        log: inBark(logGeometry()),
        jaguar: jaguarGeometry(),
        capybara: capybaraGeometry(),
        caiman: caimanGeometry(),
        macaws: [macawGeometry(false), macawGeometry(true)],
        dozer: dozerGeometry(),
        stump: new THREE.CylinderGeometry(0.3, 0.42, 0.62, 9).translate(0, 0.25, 0),
    }), [low]);

    const wilds = useMemo(() => {
        const trees = plantWilds({ step: low ? 3.9 : 3.3 });
        const map = wildsTexture(trees);
        JUNGLE.uWilds.value = map;
        const inView = (t) => t.z > -26 && t.x > -34 && t.x < 46;
        const behind = (t) => !inView(t) && Math.hypot(t.x, t.z - 37) > 105;
        const close = (t) => t.z > 5 && t.x > -26 && t.x < 34 && !t.young;
        const paint = (t) => {
            // Изредка в пологе цветёт дерево — жёлтым или розовым
            if (t.kind === 'tree' && t.v > 0.972) return new THREE.Color().setHSL(t.u > 0.5 ? 0.125 : 0.92, 0.72, 0.5);
            return new THREE.Color().setHSL(0.205 + t.v * 0.085, 0.4 + t.u * 0.16, 0.13 + ((t.u * 7.3) % 1) * 0.1);
        };
        const split = (list, sets, scale = 1) => {
            const out = sets.map(() => []);
            list.forEach((t) => {
                const w = t.k * scale * (0.92 + ((t.v * 5.1) % 1) * 0.3);
                out[Math.floor(t.v * 97) % sets.length].push({ p: [t.x, t.y, t.z], s: [w, t.k * scale, w], r: t.r, c: paint(t).multiplyScalar(map.userData.light(t.x, t.y + 9.6 * t.k * scale, t.z)), d: t.u });
            });
            return out;
        };
        const plain = trees.filter((t) => t.kind === 'tree' && !t.giant);
        const palms = trees.filter((t) => t.kind === 'palm');
        const spread = (points, sets, size, color) => sets.map((_, i) => points.filter((_p, j) => j % sets.length === i).map((p) => {
            const s = size(p);
            return { p: [p.x, p.y - 0.04, p.z], s: [s, s, s], r: p.r, d: p.v, c: color(p).multiplyScalar(map.userData.light(p.x, p.y + s, p.z)) };
        }));
        const leafy = (p) => new THREE.Color().setHSL(0.21 + p.v * 0.08, 0.43, 0.12 + p.u * 0.09);
        // Без теней лёгкий режим не знает, что у зрителя над головой сейба
        const roof = (color) => (p) => color(p).multiplyScalar(low ? 0.5 : 1);
        const glade = (x, z) => z > 17 && Math.abs(x + 2) < 9;
        const edge = strewWilds(0x7b1, low ? 300 : 620, [-40, 50, -80, 38], 1.25, (w, x, z) => w < -0.045 && w > -0.34 && !glade(x, z));
        // Подлесок в глубине: за стволами темно, а не светится дымка
        const depth = strewWilds(0x3d9, low ? 90 : 190, [-46, 52, -62, 40], 2.6, (w, x, z) => w < -0.5 && w > -1.9 && !glade(x, z) && Math.hypot(x - KAPOK.x, z - KAPOK.z) > 4);
        const hung = trees.filter((t) => t.kind === 'tree' && !t.giant && !t.young && t.z > -60 && river(t.x, t.z) > -0.5);
        const floor = (seed, count, gap) => strewWilds(seed, count, [-15, 3, 19, 34], gap, (w, x, z) => w < -0.05 && Math.hypot(x - KAPOK.x, z - KAPOK.z) > 1.6 && Math.hypot(x + 3, z - 37) > 3.6);
        const heliconia = [...floor(0x4e1, 9, 2.4).filter((p) => Math.abs(p.x + 3) > 2.6), { x: -8.2, z: 31.4, u: 0.9, v: 0.3, r: 1 }, { x: -6.9, z: 33.4, u: 0.95, v: 0.8, r: 3 }].map((p) => ({ ...p, y: wildsHeight(p.x, p.z) }));
        const pads = strewWilds(0x9ad, low ? 26 : 44, [-9, 5.5, 4, 19], 0.95, (w, x, z) => w > 0.06 && Math.hypot(x - BRIDGE.x, (z - BRIDGE.z) * 1.4) > 3.4);
        const herd = strewWilds(0xca9, 6, [18, 30, 5, 17], 1.3, (w) => w < -0.02 && w > -0.13);
        const felled = trees.filter((t) => t.cut < CUT_EDGE);
        return {
            map,
            near: split(plain.filter(close), shapes.near),
            across: split(plain.filter((t) => inView(t) && !close(t)), shapes.across),
            far: split(plain.filter((t) => !inView(t) && !behind(t)), shapes.far),
            crest: split(plain.filter(behind), shapes.crest),
            giants: split(trees.filter((t) => t.giant), shapes.giants, 0.55),
            palms: split(palms.filter(inView), shapes.palms),
            farPalms: split(palms.filter((t) => !inView(t)), shapes.farPalms),
            thickets: spread(edge, shapes.thickets, (p) => 0.75 + p.u * 0.75, leafy),
            depth: spread(depth, shapes.plainThickets, (p) => 1.7 + p.u * 1.2, (p) => leafy(p).multiplyScalar(0.62)),
            curtains: shapes.curtains.map((_, i) => hung.filter((_t, j) => j % 2 === i).map((t) => {
                // Лианы висят с той стороны кроны, что ближе к воде
                const side = river(t.x + 2, t.z) > river(t.x - 2, t.z) ? 1 : -1;
                const s = 0.8 + t.v * 0.5;
                return { p: [t.x + side * 1.7 * t.k, t.y + 7.6 * t.k, t.z + 0.6], s: [s, s, s], r: Math.PI / 2 + (t.u - 0.5), c: new THREE.Color().setHSL(0.21 + t.v * 0.07, 0.42, 0.13 + t.u * 0.07), d: t.u };
            })),
            ferns: spread(floor(0xfe2, low ? 60 : 130, 0.55), shapes.ferns, (p) => 0.7 + p.u * 0.75, roof(leafy)),
            tall: spread(heliconia, shapes.tall, (p) => 0.95 + p.u * 0.7, roof((p) => new THREE.Color().setHSL(0.235 + p.v * 0.045, 0.48, 0.16))),
            wide: spread(floor(0x61d, low ? 34 : 62, 0.8), shapes.wide, (p) => 0.75 + p.u * 0.6, roof((p) => new THREE.Color().setHSL(0.245 + p.v * 0.06, 0.48, 0.115 + p.u * 0.05))),
            torches: heliconia.map((p) => ({ p: [p.x + 0.12, p.y + 1.15 + p.u * 0.4, p.z + 0.1], s: [0.55, 0.9, 0.55], r: p.r, d: p.v })),
            pads: pads.map((p) => { const s = 0.38 + p.u * 0.55; return { p: [p.x, 0.05 + p.v * 0.01, p.z], s: [s, s, s], r: p.r, d: p.v, c: new THREE.Color().setHSL(0.18 + p.v * 0.09, 0.32, 0.56 + p.u * 0.2) }; }),
            lotus: pads.filter((_, i) => i % 6 === 0).map((p) => ({ p: [p.x + 0.75, 0.05, p.z + 0.35], s: [0.75, 0.75, 0.75], r: p.r, d: p.v })),
            herd: herd.map((p) => at(p.x, p.z, 0.75 + p.u * 0.35, p.r)),
            stumps: felled.map((t) => ({ p: [t.x, t.y + 0.08, t.z], s: [t.k * (t.giant ? 1.5 : 1.1), t.k, t.k * (t.giant ? 1.5 : 1.1)], r: t.r, d: Math.min(1, t.cut), c: new THREE.Color(0.26, 0.17, 0.10).multiplyScalar(0.7 + t.v * 0.5) })),
        };
    }, [low, shapes]);
    useEffect(() => () => wilds.map.dispose(), [wilds]);

    const plain = useVertexMaterial({ roughness: 0.55 });
    const fur = useVertexMaterial({ roughness: 0.95 });
    const scales = useVertexMaterial({ roughness: 0.35 });
    const petals = useVertexMaterial({ roughness: 0.6, side: THREE.DoubleSide });
    const pink = useVertexMaterial({ roughness: 0.25, color: '#ff9fa8' });
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.95 }), []);

    const sky = {
        top: withered ? '#75808a' : (drought ? '#6f9cc0' : (logged ? '#6d94b2' : '#3f76a6')),
        horizon: withered ? '#c0b190' : (drought ? '#e2cfa6' : (logged ? '#dcc6a4' : '#9db3b0')),
        bottom: '#4a4a38',
        sunColor: withered ? '#e8bd84' : (drought || logged ? '#ffe0aa' : '#fff0d0'),
        sunDir: NOON,
        haze: drought ? 0.35 : (withered ? 0.35 : 0.07),
    };
    const shadow = { depthMaterial: materials.shadow };
    const leaves = (sets, items, extra) => sets.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.leaf} items={items[i]} {...extra} />);
    const quiet = { castShadow: false, receiveShadow: false };

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: withered ? '#aa9c80' : (drought ? '#d3c19b' : (logged ? '#c4b397' : '#8aa39c')), near: 34, far: drought ? 210 : (logged ? 230 : 200) }}
                sun={{ position: [-38, 44, -44], color: withered ? '#e8c28a' : (drought || logged ? '#ffe2b0' : '#fff0d2'), intensity: withered ? 1.9 : 3.3 }}
                hemi={{ sky: withered ? '#b8ad9c' : '#cfe2ee', ground: withered ? '#5a4a30' : (logged ? '#7a5236' : '#2c3f1e'), intensity: withered ? 0.75 : 0.85 }}
            />
            <Climate mood={mood} withered={withered} drought={drought} logged={logged} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={JUNGLE.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                steps={low ? 16 : 32}
            />

            <Ground geometry={ground} material={materials.ground} receiveShadow />
            <Lake low={low} sky={sky} env={JUNGLE} clouds={CLOUDS} fragment={jungleRiver} size={RIVER_SIZE} center={RIVER_CENTER} />

            {leaves(shapes.near, wilds.near, shadow)}
            {leaves(shapes.across, wilds.across, { castShadow: false })}
            {leaves(shapes.far, wilds.far, quiet)}
            {leaves(shapes.crest, wilds.crest, quiet)}
            {leaves(shapes.giants, wilds.giants, quiet)}
            {leaves(shapes.palms, wilds.palms, { castShadow: false })}
            {leaves(shapes.farPalms, wilds.farPalms, quiet)}
            {leaves(shapes.kapok, KAPOK_ITEMS, shadow)}
            {shapes.thickets.map((g, i) => <DetailedSet key={g.uuid} geometry={g} lite={shapes.plainThickets[i]} share={0.2} material={materials.leaf} items={wilds.thickets[i]} castShadow={false} />)}
            {leaves(shapes.plainThickets, wilds.depth, quiet)}
            {leaves(shapes.curtains, wilds.curtains, { castShadow: false })}
            {leaves(shapes.ferns, wilds.ferns, { castShadow: false })}
            {leaves(shapes.tall, wilds.tall, shadow)}
            {leaves(shapes.wide, wilds.wide, shadow)}
            <mesh geometry={shapes.lianas} material={materials.leaf} castShadow customDepthMaterial={materials.shadow} raycast={() => null} />
            <InstancedSet geometry={shapes.torch} material={petals} items={wilds.torches} hidden={withered} castShadow={false} />
            <InstancedSet geometry={shapes.log} material={materials.leaf} items={LOG_ITEM} />
            <InstancedSet geometry={shapes.ferns[1]} material={materials.leaf} items={LOG_FERNS} castShadow={false} />
            <Afloat>
                <InstancedSet geometry={shapes.pads} material={materials.pad} items={wilds.pads} hidden={drought || withered} castShadow={false} />
                <InstancedSet geometry={shapes.lotus} material={petals} items={wilds.lotus} hidden={drought || withered} castShadow={false} />
                <InstancedSet geometry={shapes.caiman} material={scales} items={CAIMANS} hidden={extinct} castShadow={false} />
            </Afloat>

            <InstancedSet geometry={shapes.jaguar} material={materials.jaguar} items={JAGUAR_ITEM} hidden={extinct || logged} />
            <InstancedSet geometry={shapes.capybara} material={fur} items={wilds.herd} hidden={extinct || logged} />
            {shapes.macaws.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={plain} items={MACAWS[i]} hidden={extinct} />)}
            <Boto gone={extinct || drought} material={pink} />

            <InstancedSet geometry={shapes.stump} material={wood} items={wilds.stumps} hidden={!logged} castShadow={false} />
            <InstancedSet geometry={shapes.dozer} material={plain} items={DOZER_ITEM} hidden={!logged} />
            <Puffs env={JUNGLE} count={36} tint="#8d8176" place={slashAt} on={logged} />
            <GlowLight position={[CUT.x + 2, 2, CUT.z + 9]} color="#ff7a2a" intensity={26} distance={18} on={logged} flicker={1} />

            <Puffs env={JUNGLE} count={low ? 20 : 38} tint="#f2f7f4" place={mistAt} on={!drought && !withered} floor={-0.1} />
            <Rain amount={drought ? 0 : 0.55} count={low ? 600 : 1300} area={[60, 24, 56]} center={[4, 11, 8]} length={0.55} speed={21} wind={1.2} color="#e6f0f2" />
            <Particles mode="fall" count={low ? 90 : 190} area={[50, 14, 40]} center={[0, 7, 14]} size={0.17} speed={0.9} wind={0.7} color="#a8743a" amount={withered ? 1 : 0} additive={false} opacity={0.95} />
            <Particles mode="float" count={70} area={[22, 4, 16]} center={[-4, 2.6, 24]} size={0.07} color="#e9ff9a" opacity={0.8} amount={extinct ? 0 : 1} speed={0.6} seed={4} />

            <Flock count={9} formation="swarm" center={[4, 11.5, -4]} radius={[13, 6]} color="#d3200f" size={0.5} gone={extinct} seed={3} />
            <Flock count={7} formation="swarm" center={[10, 13, -22]} radius={[15, 8]} color="#1f6ad8" size={0.5} gone={extinct} seed={8} speed={0.12} />
            <Flock count={6} formation="swarm" center={[-2.5, 3.1, 26]} radius={[3.6, 2.4]} color="#2f8dff" size={0.13} gone={extinct} seed={6} speed={0.16} />

            <Marker id="photosynthesis" position={[-9.5, 6, 11]} color="#6dff7a" reverseColor="#e0a060" />
            <Marker id="tropicalRain" position={[5, 14, -24]} color="#9fd4ff" reverseColor="#ffcc70" />
            <Marker id="canopy" position={[21, 9.5, -14]} color="#8dffa0" reverseColor="#ff8a5a" />
            <Marker id="wildlife" position={[BRIDGE.x + 6.6, 2.7, BRIDGE.z - 3]} color="#ffd36b" reverseColor="#9aa0aa" />
        </group>
    );
}

const KAPOK_ITEMS = [[{ p: [KAPOK.x, wildsHeight(KAPOK.x, KAPOK.z) - 0.1, KAPOK.z], s: [1, 1, 1], r: 0.35, c: new THREE.Color().setHSL(0.27, 0.5, 0.17) }]];
const LOG_ITEM = [{ p: [BRIDGE.x, LOG_TOP - 0.1, BRIDGE.z], s: [1.75, 1.45, 1.45], r: BRIDGE.turn }];
/** Папоротники, проросшие на упавшем стволе: [вдоль ствола, вбок, рост]. */
const LOG_FERNS = [[-4.7, 0.12, 0.62], [-3.9, -0.16, 0.42], [-2.6, 0.2, 0.5], [2.1, 0.14, 0.46], [2.9, -0.1, 0.66], [4.4, 0.1, 0.5]].map(([a, b, s], i) => ({
    p: [BRIDGE.x + Math.cos(BRIDGE.turn) * a + Math.sin(BRIDGE.turn) * b, LOG_TOP + 0.24, BRIDGE.z - Math.sin(BRIDGE.turn) * a + Math.cos(BRIDGE.turn) * b],
    s: [s, s, s], r: i * 1.9, c: new THREE.Color().setHSL(0.225 + i * 0.008, 0.46, 0.17),
}));
const JAGUAR_ITEM = [{ p: [BRIDGE.x + 0.1, LOG_TOP + 0.2, BRIDGE.z], s: [1.2, 1.2, 1.2], r: BRIDGE.turn }];
const CAIMANS = [{ p: [6.2, -0.05, 20.5], s: [1.1, 1.1, 1.1], r: 2.7 }, { p: [11.5, -0.07, 11], s: [0.9, 0.9, 0.9], r: 0.4 }];
const MACAWS = [[0, 2], [1]].map((list) => list.map((i) => ({ p: PERCH[i], s: [1.25, 1.25, 1.25], r: [-1.1, -2.2, -0.7][i] })));
const DOZER_ITEM = [at(DOZER.x, DOZER.z, 1.15, DOZER.turn)];
