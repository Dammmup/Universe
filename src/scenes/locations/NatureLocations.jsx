import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fbm, noise2 } from '../../lib/noise';
import {
    Atmosphere,
    GlowLight,
    InstancedSet,
    Marker,
    Particles,
    Terrain,
    Water,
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
