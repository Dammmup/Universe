import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { useStore } from '../../store';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics } from '../../lib/optics';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { ALPINE, createRangeMaterial, lakeFragment, lakeVertex, puffFragment, puffVertex } from '../../lib/shaders/alpine';
import {
    CORRAL,
    HUTS,
    SUN,
    VOLCANO,
    boulderGeometry,
    buildRange,
    descend,
    flowerGeometry,
    heightOf,
    lake,
    llamaGeometry,
    paintLava,
    rangeGeometry,
    rangeTexture,
    scatterOn,
    tuftGeometry,
} from '../../lib/alpineForms';
import { gableGeometry } from '../../lib/arcticForms';
import { Atmosphere, Flock, InstancedSet, Marker, Particles, mergeParts, seededRandom, useReversed, useVertexMaterial } from './kit';
import { SkyPanorama } from './SkyPanorama';

/**
 * ГОРЫ — Анды: вулкан над ледниковым озером. Рельеф вырезан водой
 * (lib/erosion.js), формы в lib/alpineForms.js, поверхности и клубы в
 * lib/shaders/alpine.js.
 */

const damp = THREE.MathUtils.damp;
const LOW_WATER = -1.05;

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_INPUT = {
    uNoise: ALPINE.uNoise,
    uSunDir: ALPINE.uSunDir,
    uCloudSun: { value: new THREE.Color(1.5, 1.44, 1.34) },
    uCloudShade: { value: new THREE.Color(0.42, 0.5, 0.64) },
    uCloudHaze: { value: new THREE.Color('#cbd9e6') },
    uCover: { value: 0.52 },
};
const CLOUD_LOOK = {
    clear: { sun: new THREE.Color(1.5, 1.44, 1.34), shade: new THREE.Color(0.42, 0.5, 0.64), haze: new THREE.Color('#cbd9e6'), cover: 0.52 },
    ash: { sun: new THREE.Color(0.75, 0.46, 0.3), shade: new THREE.Color(0.16, 0.12, 0.11), haze: new THREE.Color('#a87a5e'), cover: 0.62 },
};

/** Плавно ведёт общие величины к тому, что выбрал зритель. */
function Epoch({ bare, scree, erupting }) {
    const tint = useMemo(() => new THREE.Color(), []);
    const ambient = useMemo(() => ({ clear: new THREE.Color('#9dbbe0'), ash: new THREE.Color('#5d4a44') }), []);
    useEffect(() => {
        // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
        ALPINE.uBare.value = bare ? 1 : 0;
        ALPINE.uScree.value = scree ? 1 : 0;
        ALPINE.uFire.value = erupting ? 1 : 0;
        ALPINE.uFront.value = erupting ? 1.2 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-dt * 0.9);
        ALPINE.uTime.value = state.clock.elapsedTime;
        ALPINE.uBare.value = damp(ALPINE.uBare.value, bare ? 1 : 0, 0.6, dt);
        ALPINE.uScree.value = damp(ALPINE.uScree.value, scree ? 1 : 0, 0.8, dt);
        ALPINE.uFire.value = damp(ALPINE.uFire.value, erupting ? 1 : 0, 0.8, dt);
        // Лава ползёт, а не появляется; остывшая уходит вместе с жаром
        ALPINE.uFront.value = erupting ? Math.min(1.2, ALPINE.uFront.value + dt * 0.075) : ALPINE.uFront.value * (ALPINE.uFire.value > 0.02 ? 1 : 0);
        ALPINE.uSea.value = ALPINE.uBare.value * LOW_WATER;
        ALPINE.uAmbient.value.lerp(erupting ? ambient.ash : ambient.clear, k);
        const look = erupting ? CLOUD_LOOK.ash : CLOUD_LOOK.clear;
        CLOUD_INPUT.uCloudSun.value.lerp(look.sun, k);
        CLOUD_INPUT.uCloudShade.value.lerp(look.shade, k);
        CLOUD_INPUT.uCloudHaze.value.lerp(look.haze, k);
        CLOUD_INPUT.uCover.value = damp(CLOUD_INPUT.uCover.value, look.cover, 0.6, dt);
        const { dir, color } = optics.sun;
        if (dir) {
            ALPINE.uSunDir.value.lerp(dir, k).normalize();
            ALPINE.uSunCol.value.lerp(tint.copy(color).multiplyScalar(erupting ? 1.2 : 2.6), k);
        }
    });
    return null;
}

/** Озеро: в HD — зеркало всей сцены, в лёгком — горы по карте высот. */
function Lake({ low, sky }) {
    const size = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const { mesh, uniforms } = useMemo(() => {
        const geometry = new THREE.PlaneGeometry(300, 60);
        const shader = {
            name: 'AlpineLake',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: lakeVertex,
            fragmentShader: lakeFragment,
        };
        let water;
        if (low) {
            water = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        } else {
            water = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            water.material.defines = { MIRROR: '' };
        }
        Object.assign(water.material.uniforms, ALPINE, CLOUDS, {
            uHorizon: { value: new THREE.Color(sky.horizon) },
            uZenith: { value: new THREE.Color(sky.top) },
            uFog: { value: new THREE.Color() },
            uFogRange: { value: new THREE.Vector2(60, 460) },
        });
        Object.assign(water.material, {
            transparent: true,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        water.rotation.x = -Math.PI / 2;
        water.position.z = 10;
        water.raycast = () => null;
        water.renderOrder = -1;
        return { mesh: water, uniforms: water.material.uniforms };
    }, [low]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => {
        mesh.geometry.dispose();
        if (mesh.dispose) mesh.dispose();
        else mesh.material.dispose();
    }, [mesh]);
    useEffect(() => {
        if (low) return;
        const k = Math.min(dpr, 2) * 0.6;
        mesh.getRenderTarget().setSize(Math.max(64, Math.round(size.width * k)), Math.max(64, Math.round(size.height * k)));
    }, [mesh, low, size, dpr]);
    const tint = useMemo(() => new THREE.Color(), []);
    useFrame((state, delta) => {
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.1);
        uniforms.uHorizon.value.lerp(tint.set(sky.horizon), k);
        uniforms.uZenith.value.lerp(tint.set(sky.top), k);
        const { fog } = state.scene;
        if (fog) {
            uniforms.uFog.value.copy(fog.color);
            uniforms.uFogRange.value.set(fog.near, fog.far);
        }
        mesh.position.y = ALPINE.uSea.value;
    });
    return <primitive object={mesh} />;
}

/**
 * Клубы пепла или снежной пыли. place(i, t, out) кладёт в out положение,
 * размер, плотность, жар и возраст клуба; плотность 0 — клуба сейчас нет.
 */
function Puffs({ count, tint, place, on }) {
    const ref = useRef();
    const power = useRef(on ? 1 : 0);
    const { geometry, material, list } = useMemo(() => {
        const quad = new THREE.PlaneGeometry(1, 1);
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = quad.index;
        geo.setAttribute('position', quad.attributes.position);
        geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
        geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
        geo.instanceCount = 0;
        const mat = new THREE.ShaderMaterial({
            vertexShader: puffVertex,
            fragmentShader: puffFragment,
            uniforms: { ...ALPINE, uTint: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2() } },
            transparent: true,
            depthWrite: false,
        });
        const rand = seededRandom(0x9ff + count);
        return { geometry: geo, material: mat, list: Array.from({ length: count }, () => ({ seed: rand(), x: 0, y: 0, z: 0, size: 1, density: 0, heat: 0, age: 0, far: 0 })) };
    }, [count]);
    useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        power.current = damp(power.current, on ? 1 : 0, 1, dt);
        const mesh = ref.current;
        mesh.visible = power.current > 0.01;
        if (!mesh.visible) return;
        const { uTint, uFog, uFogRange } = material.uniforms;
        uTint.value.set(tint);
        if (state.scene.fog) {
            uFog.value.copy(state.scene.fog.color);
            uFogRange.value.set(state.scene.fog.near, state.scene.fog.far);
        }
        const eye = state.camera.position;
        list.forEach((p, i) => {
            place(p, i, state.clock.elapsedTime);
            p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
        });
        // Дальние рисуются первыми
        const seen = list.filter((p) => p.density > 0.004).sort((a, b) => b.far - a.far);
        const { aPuff, aLook } = geometry.attributes;
        seen.forEach((p, i) => {
            aPuff.setXYZW(i, p.x, p.y, p.z, p.size);
            aLook.setXYZW(i, p.seed, p.density * power.current, p.heat, p.age);
        });
        aPuff.needsUpdate = true;
        aLook.needsUpdate = true;
        geometry.instanceCount = seen.length;
    });
    return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} renderOrder={3} raycast={() => null} />;
}

const smooth = THREE.MathUtils.smoothstep;
const CRATER_Y = VOLCANO.h * 0.9 - 2;

/** Столб пепла: узкий и горячий у кратера, выше расползается по ветру. */
function ashAt(p, i, t) {
    const age = (t * 0.055 + i * 0.618034) % 1;
    const swirl = p.seed * 6.283 + t * 0.12;
    const wide = 1.2 + age * 11;
    p.x = VOLCANO.x + Math.cos(swirl) * wide * 0.6 + age ** 1.8 * 46;
    p.y = CRATER_Y + 44 * age ** 0.62;
    p.z = VOLCANO.z + Math.sin(swirl) * wide * 0.6 + age ** 1.8 * 8;
    p.size = 3.6 + age * 19 + p.seed * 2;
    p.density = smooth(age, 0, 0.03) * (1 - smooth(age, 0.7, 1));
    p.heat = Math.exp(-age * 11) * (0.85 + 0.3 * Math.sin(t * 5 + i));
    p.age = t * 0.02 + age;
}

/** Спящий вулкан чуть парит. */
function steamAt(p, i, t) {
    const age = (t * 0.045 + i * 0.618034) % 1;
    p.x = VOLCANO.x + 1.5 + (p.seed - 0.5) * 2 + age * 9;
    p.y = CRATER_Y + 1.5 + age * 6;
    p.z = VOLCANO.z + (p.seed - 0.5) * 3;
    p.size = 1 + age * 3.6;
    p.density = smooth(age, 0, 0.15) * (1 - smooth(age, 0.35, 1)) * 0.3;
    p.heat = 0;
    p.age = age;
}

const SLIDE = 17;

/** Лавина: фронт несётся вниз по кулуару, за ним стоит стена снежной пыли. */
function createSlide(path) {
    return (p, i, t) => {
        const clock = t % SLIDE;
        const lag = (i / 90) * 4.2;
        const run = clock - 0.8 - lag;
        // Разгон по склону и торможение внизу
        const s = smooth(Math.max(0, run) / 5.5, 0, 1) ** 1.25;
        const stop = 1 - (i / 90) * 0.45 + p.seed * 0.08;
        const at = Math.min(s, stop) * (path.length - 1);
        const j = Math.min(path.length - 2, Math.floor(at));
        const u = at - j;
        const [a, b] = [path[j], path[j + 1]];
        const settle = Math.max(0, run - 4);
        const grow = Math.min(1, Math.max(0, run) / 5);
        const side = (p.seed - 0.5) * (2 + grow * 9);
        p.size = 0.9 + grow * 4.6 + settle * 0.35;
        p.x = a[0] + (b[0] - a[0]) * u + side + settle * 0.5;
        p.y = a[1] + (b[1] - a[1]) * u + p.size * 0.32 + ((p.seed * 7.3) % 1) * grow * 3;
        p.z = a[2] + (b[2] - a[2]) * u + ((p.seed * 13.7) % 1 - 0.5) * (1 + grow * 6) + settle * 0.4;
        p.density = run <= 0 ? 0 : smooth(run, 0, 0.4) * (1 - smooth(run, 5, 9.5)) * 0.8;
        p.heat = 0;
        p.age = run * 0.12;
    };
}

/** Фонтан: раскалённые комья летят по дуге из кратера. */
function Fountain({ on }) {
    const ref = useRef();
    const power = useRef(0);
    const shots = useMemo(() => {
        const rand = seededRandom(0xf0e);
        return Array.from({ length: 260 }, () => {
            const a = rand() * Math.PI * 2;
            const out = rand() ** 1.5 * 5.5;
            return { vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: 8 + rand() * 11, life: 2.4 + rand() * 1.6, phase: rand() * 4 };
        });
    }, []);
    const positions = useMemo(() => new Float32Array(shots.length * 3), [shots]);
    useFrame((state, delta) => {
        power.current = damp(power.current, on ? 1 : 0, 1.2, Math.min(delta, 0.1));
        const pts = ref.current;
        pts.visible = power.current > 0.02;
        if (!pts.visible) return;
        const t = state.clock.elapsedTime;
        shots.forEach((s, i) => {
            const age = (t + s.phase) % s.life;
            positions[i * 3] = VOLCANO.x + s.vx * age;
            positions[i * 3 + 1] = CRATER_Y + s.vy * power.current * age - 4.9 * age * age;
            positions[i * 3 + 2] = VOLCANO.z + s.vz * age;
        });
        pts.geometry.attributes.position.needsUpdate = true;
        pts.material.opacity = power.current;
    });
    return (
        <points ref={ref} visible={false} frustumCulled={false} raycast={() => null}>
            <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
            <pointsMaterial color={[6, 1.7, 0.25]} size={0.55} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </points>
    );
}

/** Каменные хижины пастухов под соломой и загон для лам. */
function Settlement({ height, stone }) {
    const paint = useVertexMaterial({ roughness: 0.95 });
    const hut = useMemo(() => {
        const rand = seededRandom(0x4c7);
        const parts = [];
        // Кладка: неровные камни по стенам
        for (let row = 0; row < 5; row += 1) {
            for (let i = 0; i < 26; i += 1) {
                const u = (i + (row % 2) * 0.5) / 26;
                const run = u * 7.2;
                const [x, z, turn] = run < 2.2 ? [run - 1.1, 0.7, 0] : run < 3.6 ? [1.1, 0.7 - (run - 2.2), 1] : run < 5.8 ? [1.1 - (run - 3.6), -0.7, 0] : [-1.1, -0.7 + (run - 5.8), 1];
                if (row < 4 && Math.abs(x - 0.25) < 0.24 && z > 0.6) continue;
                const tone = 0.06 + rand() * 0.09;
                parts.push({ geo: new THREE.BoxGeometry(0.31, 0.19 + rand() * 0.03, 0.2), color: new THREE.Color(tone * 1.08, tone, tone * 0.9), pos: [x, 0.1 + row * 0.19, z + (rand() - 0.5) * 0.04], rot: [0, turn ? Math.PI / 2 : 0, (rand() - 0.5) * 0.08] });
            }
        }
        parts.push({ geo: new THREE.BoxGeometry(2.05, 0.95, 1.25), color: '#17120d', pos: [0, 0.47, 0] });
        const slope = Math.atan2(0.75, 0.85);
        [-1, 1].forEach((side) => [0, 1, 2, 3].forEach((k) => parts.push({
            geo: new THREE.BoxGeometry(2.55 - k * 0.03, 0.15, 0.42), color: ['#5f5236', '#6b5d3e', '#574b32', '#706243'][k],
            pos: [0, 1.72 - (k + 0.35) * 0.225, side * (0.1 + (k + 0.35) * 0.255)], rot: [side * slope, 0, 0],
        })));
        const core = gableGeometry(2.1, 1.35, 0.02, 0.72).translate(0, 0.92, 0);
        core.deleteAttribute('uv');
        parts.push({ geo: core, color: '#3a3022', pos: [0, 0, 0] });
        return mergeParts(parts);
    }, []);
    const wall = useMemo(() => {
        const rand = seededRandom(0x77a);
        return Array.from({ length: 96 }, (_, i) => {
            const a = ((i % 48) / 48) * 5.7 + 0.5;
            const x = CORRAL.x + Math.cos(a) * CORRAL.r * (1 + rand() * 0.03);
            const z = CORRAL.z + Math.sin(a) * CORRAL.r * 0.8;
            const k = 0.3 + rand() * 0.1;
            const tone = 0.07 + rand() * 0.09;
            return { p: [x, height(x, z) + 0.08 + (i >= 48 ? 0.2 : 0), z], s: [k, k * 0.8, k], r: rand() * 6.28, c: new THREE.Color(tone * 1.06, tone, tone * 0.92) };
        });
    }, [height]);
    return (
        <>
            {HUTS.map(([x, z, r]) => (
                <mesh key={x} geometry={hut} material={paint} position={[x, height(x, z) - 0.08, z]} rotation={[0, r, 0]} scale={0.85} castShadow receiveShadow raycast={() => null} />
            ))}
            <InstancedSet geometry={stone} material={paint} items={wall} />
        </>
    );
}

const FLOWERS = ['#7d6bd0', '#a86fd0', '#5f7fdc', '#d9c65a'];

export function Mountains() {
    // Лавина: слабый слой проседает, склон сходит в долину
    const sliding = useReversed('avalanche');
    const erupting = useReversed('volcano');
    const bare = useReversed('snowcap');
    const scree = useReversed('highlands');
    const low = useStore.getState().quality === 'low';

    const land = useMemo(() => {
        noiseTexture().anisotropy = low ? 1 : 4;
        const range = buildRange(low ? 240 : 320);
        const height = heightOf(range);
        const geometry = rangeGeometry(range, low ? 190 : 320);
        const lava = [1.5, 2.15, 0.85, 3].map((a) => descend(height, VOLCANO.x + Math.cos(a) * 5, VOLCANO.z + Math.sin(a) * 5, { limit: 58 }));
        paintLava(geometry, lava);
        // Лавина начинается с самой высокой точки над озером
        let top = [-24, 0, -50];
        for (let x = -44; x <= -6; x += 2) for (let z = -62; z <= -34; z += 2) { const y = height(x, z); if (y > top[1]) top = [x, y, z]; }
        const slide = descend(height, top[0], top[2] + 1, { limit: 110, stop: 1.2 });
        const map = rangeTexture(range);
        ALPINE.uRange.value = map;
        return { height, geometry, map, slide, top };
    }, [low]);
    const material = useMemo(() => createRangeMaterial(), []);
    useEffect(() => () => { land.map.dispose(); }, [land]);
    const slideAt = useMemo(() => createSlide(land.slide), [land]);

    const plant = useVertexMaterial({ roughness: 0.85, side: THREE.DoubleSide }, { sway: 60 });
    const wool = useVertexMaterial({ roughness: 1 });
    const rock = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.92 }), []);
    const stones = useMemo(() => [1, 2, 3].map(boulderGeometry), []);
    const colouredStone = useMemo(() => mergeParts([{ geo: boulderGeometry(5), color: '#ffffff' }]), []);
    const tufts = useMemo(() => [1, 2, 3].map((s) => tuftGeometry(s, low ? 10 : 18)), [low]);
    const flower = useMemo(() => flowerGeometry(), []);
    const llamas = useMemo(() => [llamaGeometry(false), llamaGeometry(true)], []);

    const life = useMemo(() => {
        const { height } = land;
        const dry = ({ x, z, y, slope }) => lake(x, z) < -0.06 && y > 0.45 && slope < 0.55;
        const free = (p) => dry(p) && HUTS.every(([x, z]) => Math.hypot(p.x - x, p.z - z) > 1.7);
        const spread = (points, sets, make) => {
            const out = sets.map(() => []);
            points.forEach((p) => out[Math.floor(p.v * sets.length)].push(make(p)));
            return out;
        };
        const box = [-36, 34, 17, 46];
        const grass = spread(scatterOn(height, 0x1c4, low ? 2400 : 6500, box, 0, (p) => free(p) && fieldOf(p) > p.u), tufts, ({ x, y, z, u, r, v }) => {
            const k = 0.75 + ((u * 7.1 + v * 3.3) % 1) * 0.65;
            return { p: [x, y - 0.03, z], s: [k, k, k], r, d: v, c: new THREE.Color().setHSL(0.13 + v * 0.05, 0.12, 0.82 + u * 0.12) };
        });
        const blooms = scatterOn(height, 0xf1a, low ? 160 : 520, box, 0, (p) => free(p) && fieldOf({ x: p.x + 40, z: p.z }) > 0.62).map(({ x, y, z, u, v, r }) => {
            const k = 0.6 + u * 0.5;
            return { p: [x, y - 0.02, z], s: [k, k, k], r, d: v, c: FLOWERS[Math.floor(v * 1.24 * FLOWERS.length) % FLOWERS.length] };
        });
        const stone = ({ x, y, z, u, v, r }) => {
            const k = 0.14 + u ** 4 * 1.05;
            const tone = 0.1 + v * 0.11;
            return { p: [x, y + k * 0.12, z], s: [k, k, k], r, d: v, c: new THREE.Color(tone * 1.05, tone * 0.97, tone * 0.88) };
        };
        const always = spread(scatterOn(height, 0x57e, low ? 110 : 260, [-44, 44, -4, 46], 0, (p) => lake(p.x, p.z) < 0.12 && (lake(p.x, p.z) > -0.28 || p.u > 0.9)), stones, stone);
        const fallen = spread(scatterOn(height, 0x5c3, low ? 420 : 1100, [-44, 44, -12, 46], 0, free), stones, stone);
        const herd = spread(scatterOn(height, 0x11a, 11, [-13, 13, 23, 34], 1.9, (p) => free(p) && p.slope < 0.35), llamas, ({ x, y, z, u, r, v }) => {
            const k = 0.62 + u * 0.12;
            return { p: [x, y, z], s: [k, k, k], r, d: v, c: ['#b9b0a2', '#9a7452', '#5f4532', '#a8957a'][Math.floor(u * 4)] };
        });
        return { grass, blooms, always, fallen, herd };
    }, [land, tufts, stones, llamas, low]);

    const shaken = useRef();
    const shake = useRef(0);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        const running = sliding ? smooth(t % SLIDE, 0.8, 2) * (1 - smooth(t % SLIDE, 6, 9)) : 0;
        shake.current = damp(shake.current, Math.max(running, erupting ? 0.35 : 0), 3, Math.min(delta, 0.1));
        const a = useStore.getState().calm ? 0 : shake.current * 0.035;
        shaken.current.position.set(Math.sin(t * 37) * a, Math.sin(t * 29) * a * 0.7, 0);
    });

    const sky = {
        top: erupting ? '#3b3338' : '#1d58a8',
        horizon: erupting ? '#94705c' : '#bcd2e6',
        bottom: '#59636c',
        sunColor: erupting ? '#ffa878' : '#ffeccb',
        sunDir: SUN,
        haze: erupting ? 1.2 : 0.25,
    };
    const { height, top, slide } = land;
    const foot = slide[Math.floor(slide.length * 0.45)];

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: erupting ? '#7f6457' : '#b7cde2', near: erupting ? 34 : 46, far: erupting ? 230 : 400 }}
                sun={{ position: [-52, 30, -10], color: erupting ? '#ffb48c' : '#ffeed4', intensity: erupting ? 1.7 : 3.5 }}
                hemi={{ sky: erupting ? '#7a645e' : '#b4d2ff', ground: erupting ? '#3c2c26' : '#6b5f4a', intensity: 0.75 }}
            />
            <Epoch bare={bare} scree={scree} erupting={erupting} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={ALPINE.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                strips={low ? 16 : 12}
                steps={low ? 16 : 32}
            />

            <group ref={shaken}>
                <mesh geometry={land.geometry} material={material} receiveShadow raycast={() => null} />
                {tufts.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={plant} items={life.grass[i]} hidden={scree} castShadow={false} speed={0.7} />)}
                <InstancedSet geometry={flower} material={plant} items={life.blooms} hidden={scree || bare} castShadow={false} speed={0.7} />
                {stones.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={rock} items={life.always[i]} />)}
                {stones.map((g, i) => <InstancedSet key={`${g.uuid}-fall`} geometry={g} material={rock} items={life.fallen[i]} hidden={!scree} speed={0.8} />)}
                {llamas.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={wool} items={life.herd[i]} hidden={scree || erupting} />)}
                <Settlement height={height} stone={colouredStone} />
            </group>
            <Lake low={low} sky={sky} />

            <Puffs count={low ? 90 : 130} tint="#5a504b" place={ashAt} on={erupting} />
            <Puffs count={9} tint="#f2f5fa" place={steamAt} on={!erupting} />
            <Puffs count={90} tint="#eef3fa" place={slideAt} on={sliding} />
            <Fountain on={erupting} />
            {/* Пепел сыплется хлопьями вокруг зрителя */}
            <Particles mode="fall" count={low ? 160 : 320} area={[40, 18, 26]} center={[-2, 9, 28]} size={0.09} speed={1.1} wind={0.8} color="#3a3230" amount={erupting ? 1 : 0} opacity={0.8} additive={false} seed={44} />
            <Flock count={3} formation="swarm" center={[-8, 20, -8]} radius={[17, 11]} color="#17171a" size={1.1} seed={12} speed={0.045} gone={erupting} />

            <Marker id="avalanche" position={[foot[0], foot[1] + 4, foot[2] + 3]} color="#e8f0ff" reverseColor="#ff8a5a" />
            <Marker id="volcano" position={[VOLCANO.x - 9, VOLCANO.h * 0.72, VOLCANO.z + 24]} color="#ffb070" reverseColor="#ff4a1a" />
            <Marker id="snowcap" position={[top[0], top[1] + 4, top[2]]} color="#ffffff" reverseColor="#c8a080" />
            <Marker id="highlands" position={[3.5, height(3.5, 25) + 2.4, 25]} color="#9dff8a" reverseColor="#b0a090" />
        </group>
    );
}

/** Трава растёт куртинами, а не ровным ковром. */
function fieldOf({ x, z }) {
    return 0.55 + 0.45 * Math.sin(x * 0.31 + Math.sin(z * 0.37) * 1.4) * Math.cos(z * 0.43 + Math.sin(x * 0.19));
}
