import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../../store';
import { fbm, noise2 } from '../../lib/noise';
import {
    Atmosphere,
    Flock,
    GlowLight,
    InstancedSet,
    Marker,
    Particles,
    Rain,
    Terrain,
    Water,
    lumpyBlob,
    mergeParts,
    lerp,
    scatter,
    seededRandom,
    smoothstep,
    useReversed,
    useVertexMaterial,
} from './kit';

/**
 * Природные локации мезо-уровня 1. Каждая — отдельная местность в своём
 * масштабе: десятки километров джунглей, пустыни или ледника, а не пятно на
 * глобусе. Все объекты стоят на рельефе, который строится той же функцией
 * высоты, что и расстановка — деревья не висят в воздухе и не тонут в склоне.
 */

// ═══════════════════════════════════════════════════════════════════════════
// ДЖУНГЛИ
// ═══════════════════════════════════════════════════════════════════════════

const riverZ = (x) => 7 + Math.sin(x * 0.07) * 7 + Math.sin(x * 0.19 + 1) * 1.6;

function jungleHeight(x, z) {
    let y = 1.6 + fbm(x * 0.035, z * 0.035, 4, 11) * 4.5 + Math.max(0, -z - 25) * 0.14;
    const d = Math.abs(z - riverZ(x));
    y = lerp(y, -2.4, smoothstep(6.5, 1.8, d));
    return y;
}

/** Вырубка «рыбьей костью»: дорога и поперечные просеки — так выглядит Амазония со спутника. */
function clearingMask(x, z) {
    if (x < 4 || x > 46 || z < -46 || z > -1) return 0;
    const road = Math.abs(x - 15) < 1.6 ? 1 : 0;
    const strip = ((z + 46) / 7) % 1 < 0.5 && x > 15 ? 1 : 0;
    return Math.max(road, strip);
}

export function Jungle() {
    const withered = useReversed('photosynthesis');
    const drought = useReversed('tropicalRain');
    const logged = useReversed('canopy');
    const extinct = useReversed('wildlife');
    // Джунгли — самая тяжёлая диорама: около полумиллиона треугольников в
    // полном качестве. В лёгком режиме деревьев и кустов меньше, крона грубее —
    // лес остаётся лесом, а кадр не проседает. Режим читается при монтаже:
    // его смена всё равно пересоздаёт холст.
    const low = useStore.getState().quality === 'low';

    const treeGeo = useMemo(() => mergeParts([
        { geo: new THREE.CylinderGeometry(0.16, 0.3, 5, low ? 6 : 8), color: '#5a4630', pos: [0, 2.5, 0], shade: [0.6, 1] },
        { geo: lumpyBlob(1.9, low ? 1 : 2, 0.2, 1.3), color: '#ffffff', pos: [0, 5.3, 0], scale: [1, 0.55, 1], shade: [0.45, 1.15] },
        { geo: lumpyBlob(1.2, 1, 0.18, 4.1), color: '#e8ffe8', pos: [0.95, 5.85, 0.4], scale: [1, 0.62, 1], shade: [0.5, 1.2] },
        { geo: lumpyBlob(1.0, 1, 0.18, 7.7), color: '#f0fff0', pos: [-0.8, 5.7, -0.6], scale: [1, 0.6, 1], shade: [0.5, 1.15] },
    ]), [low]);
    const bushGeo = useMemo(() => lumpyBlob(1, 1, 0.22, 2.2), []);
    const stumpGeo = useMemo(() => new THREE.CylinderGeometry(0.3, 0.36, 0.5, 6).translate(0, 0.25, 0), []);
    const mat = useVertexMaterial({}, { sway: 1 });
    const plainMat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), []);

    const { trees, bushes, stumps } = useMemo(() => {
        const rand = seededRandom(0x1a6e);
        const trees = [];
        const stumps = [];
        scatter(rand, low ? 560 : 950, [-68, 68], [-68, 26], (x, z) => Math.abs(z - riverZ(x)) > 5.2).forEach(([x, z]) => {
            const emergent = rand() < 0.06;
            const k = emergent ? 1.7 + rand() * 0.5 : 0.75 + rand() * 0.55;
            const color = new THREE.Color().setHSL(0.27 + rand() * 0.1, 0.55 + rand() * 0.2, 0.2 + rand() * 0.12);
            const dead = new THREE.Color().setHSL(0.07 + rand() * 0.05, 0.45, 0.28 + rand() * 0.1);
            const clearing = clearingMask(x, z) > 0.5;
            const y = jungleHeight(x, z) - 0.2;
            const d = rand();
            trees.push({
                p: [x, y, z], s: [k, k, k], s2: [k * 0.92, k * 0.9, k * 0.92], r: rand() * 6.28,
                c: color, c2: dead, d, clearing,
            });
            if (clearing) stumps.push({ p: [x, y, z], s: [k, k, k], r: rand() * 6.28, c: '#6b5234', d });
        });
        const bushes = scatter(rand, low ? 380 : 700, [-66, 66], [-66, 28], (x, z) => Math.abs(z - riverZ(x)) > 4.4).map(([x, z]) => {
            const k = 0.5 + rand() * 0.8;
            return {
                p: [x, jungleHeight(x, z), z], s: [k * 1.4, k, k * 1.4], r: rand() * 6.28,
                c: new THREE.Color().setHSL(0.29 + rand() * 0.08, 0.6, 0.17 + rand() * 0.1),
                c2: new THREE.Color().setHSL(0.08, 0.4, 0.3 + rand() * 0.08),
                d: rand(), clearing: clearingMask(x, z) > 0.5,
            };
        });
        return { trees, bushes, stumps };
    }, [low]);

    const paint = (x, z, y, slope, c) => {
        const n = fbm(x * 0.18, z * 0.18, 2, 5);
        const d = Math.abs(z - riverZ(x));
        if (d < 3.4 || y < -0.4) {
            c.base.set('#5d4c34');
            c.alt.set('#8d7a5a');
        } else {
            c.base.setHSL(0.3 + n * 0.03, 0.5, 0.13 + n * 0.04);
            c.alt.setHSL(0.09 + n * 0.02, 0.42, 0.24 + n * 0.04);
        }
        c.region.setHSL(0.04, 0.5, 0.3 + n * 0.05);
        return clearingMask(x, z);
    };

    const dim = withered ? 0.6 : 1;

    return (
        <group>
            <Atmosphere
                sky={{
                    top: withered ? '#7c8790' : '#4f86bd',
                    horizon: withered ? '#b8a98c' : (drought ? '#d7cfb6' : '#bdd3c6'),
                    bottom: '#3d4b3a',
                    sunColor: withered ? '#e0b070' : '#fff0cc',
                    sunDir: [0.45, 0.5, -0.75],
                    haze: drought ? 1.6 : 1,
                }}
                fog={{
                    color: withered ? '#a89a7e' : (drought ? '#cfc5a8' : '#b4c9bd'),
                    near: drought ? 55 : 32,
                    far: drought ? 190 : 140,
                }}
                sun={{ position: [30, 42, -36], color: withered ? '#e8c28a' : '#fff1d6', intensity: 2.5 * dim }}
                hemi={{ sky: '#cfe6ff', ground: withered ? '#5a4a30' : '#24401e', intensity: 0.75 * dim }}
            />

            <Terrain height={jungleHeight} paint={paint} blend={withered ? 1 : 0} blend2={logged ? 1 : 0} />
            <Water level={drought ? -1.9 : 0.05} color={drought ? '#7a6848' : '#4e5c38'} amp={0.06} choppy={0.3} opacity={0.92} roughness={0.08} />

            <InstancedSet
                geometry={treeGeo}
                material={mat}
                items={trees}
                blend={withered ? 1 : 0}
                hidden={logged}
                hideFilter={(t) => t.clearing}
                speed={0.7}
            />
            <InstancedSet
                geometry={bushGeo}
                material={plainMat}
                items={bushes}
                blend={withered ? 1 : 0}
                hidden={logged}
                hideFilter={(t) => t.clearing}
                castShadow={false}
            />
            <InstancedSet geometry={stumpGeo} material={plainMat} items={stumps} hidden={!logged} castShadow={false} />

            {/* Влажность: ливень и туман над кронами — лес сам делает свой дождь */}
            <Rain amount={drought ? 0 : 0.75} count={low ? 700 : 1300} />
            <Particles
                mode="float" count={70} area={[110, 5, 80]} center={[0, 9, -20]} size={9}
                color="#e8f2ea" opacity={0.09} additive={false} amount={drought ? 0 : 1} speed={0.25} seed={2}
            />
            {/* Жизнь: светлячки под пологом, бабочки и стая ара над кронами */}
            <Particles
                mode="float" count={160} area={[80, 5, 60]} center={[0, 4.5, -8]} size={0.28}
                color="#d8ff7a" opacity={0.9} amount={extinct ? 0 : 1} speed={0.7} seed={4}
            />
            <Particles
                mode="float" count={50} area={[60, 4, 40]} center={[-10, 7.5, 0]} size={0.45}
                color="#4fb6ff" opacity={0.85} amount={extinct ? 0 : 1} speed={0.9} seed={6}
            />
            <Flock count={14} formation="swarm" center={[-6, 13, -14]} radius={[20, 10]} color="#e0322a" size={0.55} gone={extinct} seed={3} />
            <Flock count={9} formation="swarm" center={[14, 11, -24]} radius={[14, 9]} color="#2a7de0" size={0.5} gone={extinct} seed={8} speed={0.12} />

            <Marker id="photosynthesis" position={[-12, 16, -8]} color="#6dff7a" reverseColor="#e0a060" />
            <Marker id="tropicalRain" position={[4, 21, -22]} color="#9fd4ff" reverseColor="#ffcc70" />
            <Marker id="canopy" position={[18, 14, -16]} color="#8dffa0" reverseColor="#ff8a5a" />
            <Marker id="wildlife" position={[-18, 13, 8]} color="#ffd36b" reverseColor="#9aa0aa" />
        </group>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// ПУСТЫНЯ
// ═══════════════════════════════════════════════════════════════════════════

const OASIS = { x: -8, z: 3, r: 8 };

function desertHeight(x, z) {
    const warp = fbm(x * 0.02, z * 0.02, 3, 31) * 3;
    const dune = Math.pow(Math.sin(x * 0.11 + z * 0.045 + warp) * 0.5 + 0.5, 2.2);
    let y = 0.8 + dune * 4.2 * (0.6 + fbm(x * 0.03, z * 0.03, 2, 8) * 0.7) + Math.max(0, -z - 35) * 0.2;
    // Столовые горы на горизонте
    const mesa = smoothstep(0.35, 0.42, noise2(x * 0.03, z * 0.03, 44)) * (z < -45 ? 9 : 0);
    y += mesa;
    const d = Math.hypot(x - OASIS.x, (z - OASIS.z) * 1.3);
    y = lerp(y, -1.2, smoothstep(OASIS.r, OASIS.r * 0.4, d));
    return y;
}

const CARAVAN = [[-50, 0, 18], [-30, 0, 16], [-14, 0, 13], [0, 0, 16], [16, 0, 20], [40, 0, 22]]
    .map(([x, , z]) => [x, desertHeight(x, z) + 0.9, z]);

export function Desert() {
    const night = useReversed('dayNight');
    const storm = useReversed('sandstorm');
    const dried = useReversed('oasis');
    const bloom = useReversed('desertBloom');

    const palmGeo = useMemo(() => {
        const parts = [
            { geo: new THREE.CylinderGeometry(0.14, 0.24, 5.5, 6), color: '#9a7650', pos: [0, 2.75, 0], rot: [0, 0, 0.12] },
        ];
        for (let i = 0; i < 8; i += 1) {
            const a = (i / 8) * Math.PI * 2;
            parts.push({
                geo: new THREE.ConeGeometry(0.35, 3.2, 4),
                color: '#5f9a3c',
                scale: [1, 1, 0.25],
                rot: [Math.PI / 2 + 0.55, a, 0],
                pos: [Math.sin(a) * 1.2 - 0.66, 5.4, Math.cos(a) * 1.2],
            });
        }
        return mergeParts(parts);
    }, []);
    const flowerGeo = useMemo(() => new THREE.IcosahedronGeometry(0.22, 0), []);
    const camelGeo = useMemo(() => mergeParts([
        { geo: new THREE.BoxGeometry(1.3, 0.55, 0.45), color: '#c49a6a', pos: [0, 1.3, 0] },
        { geo: new THREE.SphereGeometry(0.3, 6, 5), color: '#b88a5a', pos: [0, 1.7, 0] },
        { geo: new THREE.BoxGeometry(0.2, 0.8, 0.2), color: '#c49a6a', pos: [0.75, 1.75, 0], rot: [0, 0, -0.4] },
        { geo: new THREE.BoxGeometry(0.12, 1.1, 0.12), color: '#a07a50', pos: [0.45, 0.55, 0.15] },
        { geo: new THREE.BoxGeometry(0.12, 1.1, 0.12), color: '#a07a50', pos: [-0.45, 0.55, -0.15] },
    ]), []);
    const mat = useVertexMaterial({ roughness: 0.8 }, { sway: 1.2 });
    const camelMat = useVertexMaterial({ roughness: 0.8 });
    const flowerMat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6, flatShading: true, emissive: '#221111' }), []);

    const { palms, flowers, camels } = useMemo(() => {
        const rand = seededRandom(0xde5e);
        const palms = [];
        for (let i = 0; i < 26; i += 1) {
            const a = rand() * Math.PI * 2;
            const r = OASIS.r * (0.7 + rand() * 0.55);
            const x = OASIS.x + Math.cos(a) * r;
            const z = OASIS.z + Math.sin(a) * r / 1.3;
            const k = 0.7 + rand() * 0.45;
            palms.push({
                p: [x, desertHeight(x, z) - 0.2, z], s: [k, k, k], s2: [k, k * 0.85, k], r: rand() * 6.28,
                tilt: [0, 0], tilt2: [(rand() - 0.5) * 0.5, (rand() - 0.5) * 0.5],
                c: new THREE.Color().setHSL(0.15 + rand() * 0.08, 0.25, 0.85), c2: '#d8a060', d: rand(),
            });
        }
        const palette = ['#ff5fa8', '#ffd84a', '#b36bff', '#ff8a3a', '#ffffff'];
        const flowers = scatter(rand, 1400, [-60, 60], [-55, 26], (x, z) => noise2(x * 0.08, z * 0.08, 3) > -0.1 && desertHeight(x, z) > 0.2)
            .map(([x, z]) => {
                const k = 0.6 + rand() * 0.9;
                return { p: [x, desertHeight(x, z) + 0.1, z], s: [k, k * 0.6, k], c: palette[Math.floor(rand() * palette.length)], d: rand() };
            });
        const camels = Array.from({ length: 6 }, (_, i) => ({ offset: i * 0.02 }));
        return { palms, flowers, camels };
    }, []);

    const paint = (x, z, y, slope, c) => {
        const n = fbm(x * 0.25, z * 0.25, 2, 9);
        const crest = smoothstep(2, 5, y);
        c.base.setHSL(0.085 + n * 0.01, 0.55, 0.52 + crest * 0.1 + n * 0.04 - slope * 0.05);
        const d = Math.hypot(x - OASIS.x, (z - OASIS.z) * 1.3);
        const grass = smoothstep(OASIS.r * 1.5, OASIS.r * 0.9, d);
        if (grass > 0) c.base.lerp(new THREE.Color().setHSL(0.24, 0.45, 0.28), grass);
        c.alt.copy(c.base).lerp(new THREE.Color().setHSL(0.22, 0.4, 0.4), 0.35 * smoothstep(-0.1, 0.4, noise2(x * 0.08, z * 0.08, 3)));
        c.region.setHSL(0.1, 0.18, 0.78 + n * 0.05);
        return grass;
    };

    const caravanRef = useRef();
    const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) }), []);
    const caravanPath = useMemo(() => {
        const pts = CARAVAN.map((p) => new THREE.Vector3(...p));
        return new THREE.CatmullRomCurve3(pts);
    }, []);
    useFrame((state) => {
        const mesh = caravanRef.current;
        if (!mesh) return;
        const t = state.clock.elapsedTime * 0.006;
        camels.forEach((c, i) => {
            const u = ((t - c.offset) % 1 + 1) % 1;
            caravanPath.getPointAt(u, tmp.p);
            const ahead = caravanPath.getPointAt(Math.min(0.999, u + 0.002));
            tmp.e.set(0, Math.atan2(-(ahead.z - tmp.p.z), ahead.x - tmp.p.x), Math.sin(state.clock.elapsedTime * 3 + i) * 0.04);
            tmp.q.setFromEuler(tmp.e);
            tmp.p.y = desertHeight(tmp.p.x, tmp.p.z) - 0.1;
            tmp.m.compose(tmp.p, tmp.q, tmp.s);
            mesh.setMatrixAt(i, tmp.m);
        });
        mesh.instanceMatrix.needsUpdate = true;
    });

    return (
        <group>
            <Atmosphere
                sky={night
                    ? { top: '#040917', horizon: storm ? '#3a2a1c' : '#1b2640', bottom: '#0a0c12', sunColor: '#8aa6ff', sunDir: [0.3, 0.45, -0.8], sunSize: 0.8, stars: storm ? 0.1 : 1, haze: 0.4 }
                    : { top: storm ? '#b0875a' : '#2f7fcf', horizon: storm ? '#d9a468' : '#f1d7aa', bottom: '#b08a5a', sunColor: storm ? '#ffb070' : '#fff2d4', sunDir: [0.3, 0.6, -0.75], sunSize: storm ? 2.5 : 1.2, haze: storm ? 2.5 : 1.3 }}
                fog={{
                    color: storm ? (night ? '#3a2a1c' : '#c99258') : (night ? '#1b2640' : '#ecd2a6'),
                    near: storm ? 4 : 50,
                    far: storm ? 60 : 200,
                }}
                sun={{
                    position: night ? [20, 30, -50] : [24, 46, -40],
                    color: night ? '#9ab4ff' : (storm ? '#ffc080' : '#fff2dc'),
                    intensity: night ? 0.55 : (storm ? 1.4 : 3.1),
                }}
                hemi={{ sky: night ? '#34466e' : '#ffe9c8', ground: night ? '#1a1a22' : '#b88a5a', intensity: night ? 0.35 : 0.8 }}
            />

            <Terrain height={desertHeight} paint={paint} blend={bloom ? 1 : 0} blend2={dried ? 1 : 0} roughness={1} />
            <Water level={dried ? -2.6 : 0.1} position={[OASIS.x, 0, OASIS.z]} size={24} segments={40} color="#2f8f9a" amp={0.03} choppy={0.2} opacity={dried ? 0 : 0.92} roughness={0.05} />

            <InstancedSet geometry={palmGeo} material={mat} items={palms} blend={dried ? 1 : 0} />
            <InstancedSet geometry={flowerGeo} material={flowerMat} items={flowers} hidden={!bloom} castShadow={false} speed={0.8} />

            <instancedMesh ref={caravanRef} args={[camelGeo, camelMat, camels.length]} castShadow frustumCulled={false} raycast={() => null} />
            {/* Ночной костёр каравана и горячее марево днём */}
            <GlowLight position={[-14, desertHeight(-14, 11) + 1, 11]} color="#ff9a4a" intensity={40} distance={22} on={night && !storm} flicker={1} />
            <Particles mode="rise" count={40} area={[0.8, 2, 0.8]} center={[-14, desertHeight(-14, 11) + 1.4, 11]} size={0.3} speed={1.5} color="#ffb060" amount={night && !storm ? 1 : 0} seed={12} />

            <Particles mode="drift" count={2600} area={[120, 18, 90]} center={[0, 7, -10]} size={0.42} speed={18} color={night ? '#6a5540' : '#d9a066'} amount={storm ? 1 : 0} additive={false} opacity={0.7} seed={13} />
            <Particles mode="drift" count={200} area={[120, 20, 90]} center={[0, 8, -10]} size={9} speed={10} color={night ? '#3a2a1c' : '#c48a50'} amount={storm ? 1 : 0} additive={false} opacity={0.12} seed={14} />

            <Marker id="dayNight" position={[12, 15, -18]} color="#ffd36b" reverseColor="#8fb0ff" />
            <Marker id="sandstorm" position={[-18, 11, -14]} color="#bfe4ff" reverseColor="#ffb060" />
            <Marker id="oasis" position={[-8, 6, 2]} color="#6fe0ff" reverseColor="#d9b98a" />
            <Marker id="desertBloom" position={[12, 5, 4]} color="#e0d0a0" reverseColor="#ff7ac0" />
        </group>
    );
}
