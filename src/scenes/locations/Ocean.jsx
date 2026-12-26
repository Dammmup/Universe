import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { useStore } from '../../store';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics } from '../../lib/optics';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { OCEAN, createSeaMaterial, oceanFragment, oceanVertex } from '../../lib/shaders/ocean';
import {
    DOLPHINS,
    YACHT,
    coralGeometries,
    depthTexture,
    dolphinGeometry,
    fishGeometry,
    fishSchools,
    openness,
    palmGeometry,
    reefness,
    sailGeometry,
    seabed,
    seabedGeometry,
    spreadOver,
    waterGeometry,
    waveHeight,
} from '../../lib/oceanForms';
import { hullGeometry } from '../../lib/arcticForms';
import { easeMirror } from '../../lib/mirror';
import { Atmosphere, DetailedSet, Flock, Ground, InstancedSet, Marker, mergeParts, seededRandom, useMirror, useReversed, useVertexMaterial } from './kit';
import { SkyPanorama } from './SkyPanorama';

/**
 * ОКЕАН — коралловый атолл в открытом океане. Геометрия в lib/oceanForms.js,
 * вода и дно в lib/shaders/ocean.js, облака в lib/shaders/sky.js.
 */

const damp = THREE.MathUtils.damp;
const DRY_SEA = -10.5;

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_INPUT = {
    uNoise: OCEAN.uNoise,
    uSunDir: OCEAN.uSunDir,
    uCloudSun: { value: new THREE.Color(1.5, 1.44, 1.34) },
    uCloudShade: { value: new THREE.Color(0.46, 0.56, 0.7) },
    uCloudHaze: { value: new THREE.Color('#cfe4ee') },
    uCover: { value: 0.5 },
};

/** Плавно ведёт общие величины воды к тому, что выбрал зритель. */
function Tide({ calm, dry, murky, haze }) {
    const target = useMemo(() => new THREE.Color(), []);
    useEffect(() => {
        // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
        OCEAN.uSwell.value = calm ? 0 : 1;
        OCEAN.uDry.value = dry ? 1 : 0;
        OCEAN.uMurk.value = murky ? 1 : 0;
        OCEAN.uSea.value = dry ? DRY_SEA : 0;
        CLOUD_INPUT.uCover.value = dry ? 0.36 : 0.5;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        OCEAN.uTime.value = state.clock.elapsedTime;
        OCEAN.uSwell.value = damp(OCEAN.uSwell.value, calm ? 0 : 1, 0.8, dt);
        OCEAN.uDry.value = damp(OCEAN.uDry.value, dry ? 1 : 0, 0.7, dt);
        OCEAN.uMurk.value = damp(OCEAN.uMurk.value, murky ? 1 : 0, 0.8, dt);
        OCEAN.uSea.value = OCEAN.uDry.value * DRY_SEA;
        CLOUD_INPUT.uCover.value = damp(CLOUD_INPUT.uCover.value, dry ? 0.36 : 0.5, 0.6, dt);
        CLOUD_INPUT.uCloudHaze.value.lerp(target.set(haze), 1 - Math.exp(-dt));
        const { dir, color } = optics.sun;
        if (dir) {
            const k = 1 - Math.exp(-dt * 1.1);
            OCEAN.uSunDir.value.lerp(dir, k).normalize();
            OCEAN.uSunCol.value.lerp(target.copy(color).multiplyScalar(2.6), k);
        }
    });
    return null;
}

/** Поверхность. Настоящее зеркало нужно только в штиль: зыбь его разбивает. */
function Surface({ low, sky }) {
    const size = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const { mesh, uniforms, depth } = useMemo(() => {
        const geometry = waterGeometry(low ? 150 : 280);
        const map = depthTexture(low ? 128 : 256);
        OCEAN.uDepth.value = map;
        const shader = {
            name: 'TropicSea',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: oceanVertex,
            fragmentShader: oceanFragment,
        };
        let sea;
        if (low) {
            sea = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        } else {
            sea = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            sea.material.defines = { MIRROR: '' };
            const reflect = sea.onBeforeRender;
            sea.onBeforeRender = (...args) => {
                if (sea.material.uniforms.uMirror.value > 0.01) reflect.apply(sea, args);
            };
            easeMirror(sea);
        }
        Object.assign(sea.material.uniforms, OCEAN, CLOUDS, {
            uMirror: { value: 0 },
            uHorizon: { value: new THREE.Color(sky.horizon) },
            uZenith: { value: new THREE.Color(sky.top) },
            uFog: { value: new THREE.Color() },
            uFogRange: { value: new THREE.Vector2(60, 460) },
        });
        Object.assign(sea.material, {
            transparent: true,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        // Сетка уже лежит плашмя, а поворот нужен зеркалу: по нему оно
        // узнаёт, куда смотрит вода. Шейдер положение берёт без него
        sea.rotation.x = -Math.PI / 2;
        sea.frustumCulled = false;
        sea.raycast = () => null;
        sea.renderOrder = -1;
        return { mesh: sea, uniforms: sea.material.uniforms, depth: map };
    }, [low]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => () => {
        mesh.geometry.dispose();
        depth.dispose();
        if (mesh.dispose) mesh.dispose();
        else mesh.material.dispose();
    }, [mesh, depth]);

    useEffect(() => {
        if (low) return;
        const k = Math.min(dpr, 2) * 0.5;
        mesh.getRenderTarget().setSize(Math.max(64, Math.round(size.width * k)), Math.max(64, Math.round(size.height * k)));
    }, [mesh, low, size, dpr]);

    const tint = useMemo(() => new THREE.Color(), []);
    useFrame((state, delta) => {
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.1);
        uniforms.uHorizon.value.lerp(tint.set(sky.horizon), k);
        uniforms.uZenith.value.lerp(tint.set(sky.top), k);
        uniforms.uMirror.value = THREE.MathUtils.smoothstep(1 - OCEAN.uSwell.value, 0.7, 1);
        const { fog } = state.scene;
        if (fog) {
            uniforms.uFog.value.copy(fog.color);
            uniforms.uFogRange.value.set(fog.near, fog.far);
        }
        mesh.position.y = OCEAN.uSea.value;
    });
    useMirror(mesh, !low, [-470, 470, -470, 470]);
    return <primitive object={mesh} />;
}

const dummy = new THREE.Object3D();

/** Стайки рыб кружат над рифом. gone — уплыли или погибли. */
function Fish({ gone, material, low }) {
    const ref = useRef();
    const geometry = useMemo(() => fishGeometry(), []);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const fish = useMemo(() => fishSchools(low ? 90 : 190), [low]);
    const alive = useRef(gone ? 0 : 1);
    useEffect(() => {
        const c = new THREE.Color();
        fish.forEach((f, i) => ref.current.setColorAt(i, c.set(f.color)));
        ref.current.instanceColor.needsUpdate = true;
    }, [fish]);
    useFrame((state, delta) => {
        alive.current = damp(alive.current, gone ? 0 : 1, 1.2, Math.min(delta, 0.1));
        const mesh = ref.current;
        mesh.visible = alive.current > 0.02;
        if (!mesh.visible) return;
        const t = state.clock.elapsedTime;
        fish.forEach((f, i) => {
            const a = f.phase + t * f.speed;
            const x = f.x + Math.cos(a) * f.r + Math.sin(a * 2.3 + f.phase) * 0.3;
            const z = f.z + Math.sin(a) * f.r * 0.7;
            dummy.position.set(x, f.y + Math.sin(t * 0.7 + f.phase * 3) * 0.12, z);
            // Рыба смотрит туда, куда плывёт: нос — вдоль +x
            dummy.rotation.set(0, Math.atan2(-Math.cos(a) * 0.7 * Math.sign(f.speed), -Math.sin(a) * Math.sign(f.speed)), 0);
            dummy.scale.setScalar(f.size * alive.current);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, fish.length]} frustumCulled={false} raycast={() => null} />;
}

/** Дельфины идут дугами вдоль рифа: нырок, прыжок, снова нырок. */
function Dolphins({ gone, material }) {
    const ref = useRef();
    const geometry = useMemo(() => dolphinGeometry(), []);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const here = useRef(gone ? 0 : 1);
    useFrame((state, delta) => {
        here.current = damp(here.current, gone ? 0 : 1, 1, Math.min(delta, 0.1));
        const group = ref.current;
        group.visible = here.current > 0.03;
        if (!group.visible) return;
        const t = state.clock.elapsedTime;
        const { from, to, seconds, leaps } = DOLPHINS;
        const dx = to[0] - from[0];
        const dz = to[1] - from[1];
        const run = Math.hypot(dx, dz);
        group.children.forEach((body, i) => {
            const u = ((t / seconds + i * 0.035) % 1 + 1) % 1;
            const a = u * leaps * Math.PI * 2 + i * 0.9;
            const x = from[0] + dx * u - (dz / run) * i * 1.3;
            const z = from[1] + dz * u + (dx / run) * i * 1.3;
            const climb = (Math.cos(a) * 1.15 * leaps * Math.PI * 2) / run;
            body.position.set(x, OCEAN.uSea.value - 0.55 + Math.sin(a) * 1.15, z);
            body.rotation.set(0, Math.atan2(-dz, dx), Math.atan(climb), 'YXZ');
            // На концах пути они уходят в глубину, а не исчезают
            body.position.y -= 3 * (1 - THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.06));
            body.scale.setScalar(here.current);
        });
    });
    return (
        <group ref={ref}>
            {[0, 1, 2].map((i) => <mesh key={i} geometry={geometry} material={material} castShadow raycast={() => null} />)}
        </group>
    );
}

/** Яхта на якоре в лагуне: качается на зыби, а без воды ложится на борт. */
function Yacht({ calm }) {
    const ref = useRef();
    const sails = useRef();
    const paint = useVertexMaterial({ roughness: 0.4 });
    const cloth = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f4f0e6', roughness: 0.9, side: THREE.DoubleSide }), []);
    const geo = useMemo(() => ({
        hull: hullGeometry(),
        gear: mergeParts([
            { geo: new THREE.CylinderGeometry(0.028, 0.045, 5, 7), color: '#d8d4c8', pos: [0.15, 2.7, 0] },
            { geo: new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), color: '#d8d4c8', pos: [-0.75, 0.92, 0], rot: [0, 0, Math.PI / 2] },
            { geo: new THREE.BoxGeometry(0.95, 0.24, 0.5), color: '#f2efe8', pos: [-0.1, 0.42, 0] },
            { geo: new THREE.BoxGeometry(0.7, 0.09, 0.52), color: '#22303c', pos: [-0.1, 0.44, 0] },
        ]),
        main: sailGeometry([0.1, 0.98, 0], [0.12, 5, 0], [-1.6, 0.98, 0], 0.26),
        jib: sailGeometry([1.55, 0.5, 0], [0.2, 4.4, 0], [0.12, 0.8, 0], 0.2),
    }), []);
    const hullPaint = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f6f4ee', roughness: 0.3 }), []);
    useEffect(() => () => {
        Object.values(geo).forEach((g) => g.dispose());
        [paint, cloth, hullPaint].forEach((m) => m.dispose());
    }, [geo, paint, cloth, hullPaint]);
    const [x, z, turn] = YACHT;
    const ground = useMemo(() => seabed(x, z) + 0.32, [x, z]);
    const calmAmp = useMemo(() => openness(x, z), [x, z]);
    useFrame((state, delta) => {
        const boat = ref.current;
        const t = OCEAN.uTime.value;
        const amp = OCEAN.uSwell.value * calmAmp;
        const at = (dx, dz) => waveHeight(x + dx, z + dz, t, amp);
        const afloat = OCEAN.uSea.value + at(0, 0);
        boat.position.y = Math.max(afloat, ground);
        const beached = THREE.MathUtils.smoothstep(ground - afloat, 0, 0.8);
        const dt = Math.min(delta, 0.1);
        boat.rotation.x = damp(boat.rotation.x, beached * 0.5 + (1 - beached) * ((at(0, 0.8) - at(0, -0.8)) + Math.sin(t * 0.9) * 0.025 * amp), 3, dt);
        boat.rotation.z = damp(boat.rotation.z, (1 - beached) * (at(1.2, 0) - at(-1.2, 0)) * 0.4, 3, dt);
        // В штиль паруса обвисают
        sails.current.scale.z = damp(sails.current.scale.z, calm ? 0.12 : 1, 1, dt);
    });
    return (
        <group ref={ref} position={[x, 0, z]} rotation={[0, turn, 0, 'YXZ']}>
            <mesh geometry={geo.hull} material={hullPaint} castShadow raycast={() => null} />
            <mesh geometry={geo.gear} material={paint} castShadow raycast={() => null} />
            <group ref={sails}>
                <mesh geometry={geo.main} material={cloth} castShadow raycast={() => null} />
                <mesh geometry={geo.jib} material={cloth} castShadow raycast={() => null} />
            </group>
        </group>
    );
}

const CORAL_COLORS = ['#b9765a', '#c79a56', '#8d6a94', '#6f8f72', '#bd6a72', '#a89a58', '#7d8398'];

export function Ocean() {
    const calm = useReversed('waves');
    const drained = useReversed('ocean');
    const bleached = useReversed('coral');
    // Мёртвая зона: рыба ушла, вода мутная и зелёная
    const stagnant = useReversed('plankton');
    const low = useStore.getState().quality === 'low';

    const materials = useMemo(() => {
        noiseTexture().anisotropy = low ? 1 : 4;
        return { bed: createSeaMaterial('bed'), life: createSeaMaterial('life'), fish: createSeaMaterial('life', { swim: true, side: THREE.DoubleSide }) };
    }, [low]);
    const leaf = useVertexMaterial({ roughness: 0.62, side: THREE.DoubleSide }, { sway: 2.2 });
    useEffect(() => () => [...Object.values(materials), leaf].forEach((m) => m.dispose()), [materials, leaf]);

    const bed = useMemo(() => seabedGeometry(low ? 192 : 320), [low]);
    const corals = useMemo(() => coralGeometries(), []);
    const plainCorals = useMemo(() => coralGeometries(true), []);
    const palms = useMemo(() => [1, 2, 3].map((seed) => palmGeometry(seed, low ? 10 : 18)), [low]);
    useEffect(() => () => [bed, ...corals, ...plainCorals, ...palms].forEach((g) => g.dispose()), [bed, corals, plainCorals, palms]);

    const { coralItems, palmItems } = useMemo(() => {
        const rand = seededRandom(0x0cea);
        const coralSets = corals.map(() => []);
        // Гуще со стороны зрителя: на дальнем склоне риф всё равно не разглядеть
        spreadOver(0xc0a1, low ? 520 : 1200, 0, (x, z, y, r) => y > -7 && (z > -12 || r() < 0.25) && reefness(x, z) > 0.3 + r() * 0.3).forEach(({ x, y, z, u, v }) => {
            // Коралл не растёт выше отлива: на мелководье он низкий
            const k = Math.min(0.45 + u * u * 1.15, (-0.28 - y) / 1.05);
            if (k < 0.22) return;
            coralSets[Math.floor(v * corals.length)].push({
                p: [x, y - 0.06, z], s: [k, k * 0.85, k], r: rand() * 6.28,
                c: CORAL_COLORS[Math.floor(rand() * CORAL_COLORS.length)], c2: '#f3efe6', d: rand(),
            });
        });
        const palmSets = palms.map(() => []);
        spreadOver(0x9a13, 64, 1.25, (x, z, y) => y > 0.62).forEach(({ x, y, z, u, v }) => {
            const k = 0.6 + u * 0.5;
            palmSets[Math.floor(v * palms.length)].push({ p: [x, y - 0.12, z], s: [k, k, k], r: rand() * 6.28, d: rand() });
        });
        // Подлесок: молодые пальмы, у которых ствол ещё под землёй
        spreadOver(0xb054, low ? 60 : 120, 0.5, (x, z, y) => y > 0.55).forEach(({ x, y, z, u, v }) => {
            const k = 0.2 + u * 0.16;
            palmSets[Math.floor(v * palms.length)].push({ p: [x, y - 3.7 * k, z], s: [k, k, k], r: rand() * 6.28, d: rand() });
        });
        return { coralItems: coralSets, palmItems: palmSets };
    }, [corals, palms, low]);

    const ambient = useMemo(() => new THREE.Color(), []);
    useFrame((_, delta) => {
        OCEAN.uAmbient.value.lerp(ambient.set(drained ? '#b0a48c' : '#9cc4e0'), 1 - Math.exp(-Math.min(delta, 0.1)));
    });

    const sky = {
        top: drained ? '#7d8a94' : '#1f63b4',
        horizon: drained ? '#d9c6a2' : '#b4d8ea',
        bottom: drained ? '#8a7a5c' : '#2c6c88',
        sunColor: drained ? '#ffe0a8' : '#fff1d6',
        sunDir: [-0.42, 0.5, -0.76],
        haze: drained ? 1.4 : 0.2,
    };

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: drained ? '#d2bf9c' : '#b9d9e8', near: 60, far: drained ? 260 : 460 }}
                sun={{ position: [-22, 34, -40], color: '#fff0d8', intensity: 3.1 }}
                hemi={{ sky: drained ? '#e2d4b4' : '#bfe0f8', ground: drained ? '#8a7450' : '#5f8f90', intensity: 0.95 }}
            />
            <Tide calm={calm} dry={drained} murky={stagnant} haze={drained ? '#d8c6a4' : '#cfe4ee'} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={OCEAN.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                strips={low ? 16 : 12}
                steps={low ? 16 : 32}
            />

            <Ground geometry={bed} material={materials.bed} receiveShadow />
            <Surface low={low} sky={sky} />

            {corals.map((g, i) => (
                <DetailedSet key={g.uuid} geometry={g} lite={plainCorals[i]} material={materials.life} items={coralItems[i]} blend={bleached || drained ? 1 : 0} castShadow={false} speed={0.5} />
            ))}
            {palms.map((g, i) => (
                <InstancedSet key={g.uuid} geometry={g} material={leaf} items={palmItems[i]} />
            ))}
            <Fish gone={bleached || drained || stagnant} material={materials.fish} low={low} />
            <Dolphins gone={drained || stagnant} material={materials.life} />
            <Yacht calm={calm} />

            <Flock count={11} formation="swarm" center={[4, 10, -10]} radius={[14, 9]} color="#f4f4f2" size={0.5} seed={9} speed={0.12} gone={stagnant} />

            <Marker id="waves" position={[-17, 3.2, 6]} color="#8ce0ff" reverseColor="#cfd8e0" />
            <Marker id="ocean" position={[-8, 9, -36]} color="#4ab5ff" reverseColor="#e0c080" />
            <Marker id="coral" position={[11, 2.6, 7]} color="#ff7aa8" reverseColor="#e8e4dc" />
            <Marker id="plankton" position={[-25, 3.4, -14]} color="#7fe8ff" reverseColor="#9a9a70" />
        </group>
    );
}
