import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fbm } from '../../lib/noise';
import {
    Atmosphere,
    Flow,
    InstancedSet,
    Marker,
    Particles,
    Terrain,
    Tweened,
    Water,
    lerp,
    mergeParts,
    seededRandom,
    smoothstep,
    useReversed,
    useVertexMaterial,
    useWindowMaterial,
} from './kit';

/**
 * Города мезо-уровня 2. Каждый отличается не цветом, а устройством:
 * Токио, Нью-Йорк, Дубай, Каир, Мумбаи и Шэньчжэнь живут отдельно, в своих
 * файлах. Амстердам — кольца каналов и узкие дома.
 */

const damp = THREE.MathUtils.damp;


// ═══════════════════════════════════════════════════════════════════════════
// АМСТЕРДАМ — кольца каналов, узкие дома, дамба ниже уровня моря
// ═══════════════════════════════════════════════════════════════════════════

const AMS = { x: 0, z: 18 };
const CANAL_R = [10, 16, 22, 28];
const amsterdamSdf = (x, z) => {
    if (z > 21) return 21 - z;
    const r = Math.hypot(x - AMS.x, (z - AMS.z) * 1.15);
    let d = Infinity;
    CANAL_R.forEach((cr) => { d = Math.min(d, Math.abs(r - cr)); });
    const radial = Math.abs(x) < 1.1 && z < 8 ? 1.1 - Math.abs(x) : -Infinity;
    return Math.min(d - 1.1, radial > 0 ? -radial : Infinity);
};
const amsHeight = (x, z) => lerp(-1.4, 0.4, smoothstep(-0.4, 0.4, amsterdamSdf(x, z)));

export function Amsterdam() {
    const cars = useReversed('cycling');
    const flood = useReversed('dikes');
    const ignorance = useReversed('education');
    const lawless = useReversed('law');

    const houseGeo = useMemo(() => {
        const tri = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.55)]);
        const roof = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false }).translate(0, 1, -0.5);
        return mergeParts([
            { geo: new THREE.BoxGeometry(1, 1, 1), color: '#ffffff', pos: [0, 0.5, 0] },
            { geo: roof, color: '#5a4a44' },
        ]);
    }, []);
    const facade = useWindowMaterial({ windowColor: '#ffe0a8', lights: 0.8, lit: 0.45, cell: [0.3, 0.5] });
    const houseMat = useMemo(() => {
        const m = facade.clone();
        m.vertexColors = true;
        m.onBeforeCompile = facade.onBeforeCompile;
        m.customProgramCacheKey = () => 'facade-windows-vc';
        return m;
    }, [facade]);
    const uniMat = useWindowMaterial({ windowColor: '#ffd070', lights: ignorance ? 0.05 : 2.2, lit: ignorance ? 0.1 : 0.9, cell: [0.4, 0.6] });
    const vmat = useVertexMaterial({ roughness: 0.8 });

    const { houses, bikeLanes } = useMemo(() => {
        const rand = seededRandom(0xa35);
        const houses = [];
        const brick = ['#6a2e24', '#3a2a24', '#8a4a34', '#e8dcc8', '#2a3a3a', '#7a5a3a', '#4a2a2a'];
        [13, 19, 25, 31].forEach((r) => {
            [r - 0.95, r + 0.95].forEach((rr) => {
                if (rr < 8) return;
                const step = 1.15 / rr;
                for (let a = Math.PI * 1.02; a < Math.PI * 1.98; a += step) {
                    if (rand() < 0.06) continue;
                    const x = AMS.x + Math.cos(a) * rr;
                    const z = AMS.z + (Math.sin(a) * rr) / 1.15;
                    if (amsterdamSdf(x, z) < 0.6) continue;
                    const h = 2.4 + rand() * 1.8;
                    houses.push({ p: [x, 0.4, z], s: [1.05, h, 1.8], r: -a + Math.PI / 2, c: brick[Math.floor(rand() * brick.length)], d: rand() });
                }
            });
        });
        const bikeLanes = [11.6, 17.6, 23.6, 29.6].map((r) => Array.from({ length: 50 }, (_, i) => {
            const a = Math.PI * 1.02 + (i / 49) * Math.PI * 0.96;
            return [AMS.x + Math.cos(a) * r, 0.6, AMS.z + (Math.sin(a) * r) / 1.15];
        }));
        return { houses, bikeLanes };
    }, []);

    const universityGeo = useMemo(() => new THREE.BoxGeometry(8, 5, 5).translate(0, 2.5, 0), []);
    const courtGeo = useMemo(() => {
        const parts = [{ geo: new THREE.BoxGeometry(8, 1, 5), color: '#d8d0c0', pos: [0, 0.5, 0] }];
        for (let i = 0; i < 6; i += 1) parts.push({ geo: new THREE.CylinderGeometry(0.25, 0.25, 3.5, 8), color: '#eee8dc', pos: [-3 + i * 1.2, 2.75, 2.2] });
        parts.push({ geo: new THREE.BoxGeometry(8.4, 0.6, 5.4), color: '#d8d0c0', pos: [0, 4.8, 0] });
        parts.push({ geo: new THREE.ConeGeometry(4.3, 1.6, 4), color: '#6a5a4a', pos: [0, 5.9, 0], rot: [0, Math.PI / 4, 0], scale: [1, 1, 0.65] });
        return mergeParts(parts);
    }, []);
    const millGeo = useMemo(() => mergeParts([
        { geo: new THREE.CylinderGeometry(0.8, 1.4, 5, 8), color: '#3a3a3a', pos: [0, 2.5, 0] },
        { geo: new THREE.ConeGeometry(1, 1.4, 8), color: '#2a2a2a', pos: [0, 5.7, 0] },
    ]), []);
    const bladesRef = useRef([]);
    useFrame((_, delta) => {
        bladesRef.current.forEach((b) => { if (b) b.rotation.z += delta * 0.8; });
    });

    const paint = (x, z, y, slope, c) => {
        const n = fbm(x * 0.3, z * 0.3, 2, 13);
        c.base.setHSL(0.08, 0.12, 0.34 + n * 0.04);
        if (Math.hypot(x, z * 1.15) > 36) c.base.setHSL(0.26, 0.4, 0.3 + n * 0.05);
        if (y < 0) c.base.setHSL(0.5, 0.15, 0.2);
        return 0;
    };

    const lawPoints = [[-6, 1, -8], [8, 1, -2], [-18, 1, 4], [16, 1, -12], [0, 1, -18]];

    return (
        <group>
            <Atmosphere
                sky={{ top: '#6a7a8e', horizon: cars ? '#a8a090' : '#c8d0d6', bottom: '#4a5058', sunColor: '#fff0dc', sunDir: [0.3, 0.4, -0.8], haze: cars ? 1.8 : 1.2 }}
                fog={{ color: cars ? '#a09a8a' : '#bcc6cc', near: cars ? 24 : 40, far: cars ? 120 : 170 }}
                sun={{ position: [24, 36, -40], color: '#fff2e0', intensity: 1.9 }}
                hemi={{ sky: '#dfe8f0', ground: '#4a4a40', intensity: 0.9 }}
            />
            <Terrain height={amsHeight} paint={paint} segments={230} />
            <Water level={flood ? 1.6 : 0} color="#3a5a64" amp={flood ? 0.12 : 0.03} choppy={flood ? 0.6 : 0.2} opacity={0.9} roughness={0.08} speed={0.35} />

            <InstancedSet geometry={houseGeo} material={houseMat} items={houses} />
            <mesh geometry={universityGeo} material={uniMat} position={[-15, 0.4, -20]} castShadow receiveShadow raycast={() => null} />
            <mesh geometry={courtGeo} material={vmat} position={[15, 0.4, -24]} castShadow receiveShadow raycast={() => null} />
            <Particles mode="float" count={80} area={[12, 6, 8]} center={[-15, 7, -20]} size={0.35} speed={0.5} color="#ffd070" opacity={1} amount={ignorance ? 0 : 1} seed={101} />

            {/* Дамба на берегу IJ: прорыв — вода поднимается по фасадам */}
            <Tweened position={[0, flood ? -1.6 : 0, 0]} speed={0.4}>
                <mesh position={[0, 0.4, 21.6]} castShadow raycast={() => null}>
                    <boxGeometry args={[110, 1.8, 1.2]} />
                    <meshStandardMaterial color="#5a5a52" roughness={0.9} />
                </mesh>
            </Tweened>

            {[[-40, -30], [40, -24], [-44, 6]].map(([x, z], i) => (
                <group key={i} position={[x, 0.4, z]}>
                    <mesh geometry={millGeo} material={vmat} castShadow raycast={() => null} />
                    <group position={[0, 4.6, 1.3]} ref={(el) => { bladesRef.current[i] = el; }}>
                        {[0, 1, 2, 3].map((k) => (
                            <mesh key={k} rotation={[0, 0, (k * Math.PI) / 2]} position={[0, 0, 0]} raycast={() => null}>
                                <boxGeometry args={[0.5, 7, 0.05]} />
                                <meshStandardMaterial color="#e8e0d0" />
                            </mesh>
                        ))}
                    </group>
                </group>
            ))}

            <Flow paths={bikeLanes} count={cars ? 90 : 360} speed={cars ? 0.01 : 0.05} color={cars ? '#ff3a2a' : '#ffffff'} size={cars ? 0.55 : 0.22} spread={0.4} seed={102} />
            <Particles mode="float" count={50} area={[90, 6, 60]} center={[0, 4, -10]} size={12} speed={0.3} color="#8a8070" additive={false} opacity={0.1} amount={cars ? 1 : 0} seed={103} />

            {/* Произвол: пожары и мигалки на улицах */}
            {lawPoints.map((p, i) => (
                <Particles key={i} mode="rise" count={40} area={[1.2, 3, 1.2]} center={[p[0], 2, p[2]]} size={0.5} speed={2.5} color="#ff7a2a" amount={lawless ? 1 : 0} seed={110 + i} />
            ))}
            <PoliceLights on={lawless} />

            <Marker id="cycling" position={[4, 5, 6]} color="#9fe8ff" reverseColor="#ff6a4a" />
            <Marker id="dikes" position={[-22, 5, 21]} color="#7fd8ff" reverseColor="#3a8aff" />
            <Marker id="education" position={[-15, 11, -20]} color="#ffe38a" reverseColor="#7a7a8a" />
            <Marker id="law" position={[15, 12, -24]} color="#9ad7ff" reverseColor="#ff4a3a" />
        </group>
    );
}

function PoliceLights({ on }) {
    const red = useRef();
    const blue = useRef();
    const level = useRef(0);
    useFrame((state, delta) => {
        level.current = damp(level.current, on ? 1 : 0, 1.2, Math.min(delta, 0.1));
        const t = state.clock.elapsedTime * 6;
        const phase = Math.sin(t) > 0;
        if (red.current) red.current.intensity = phase ? 60 * level.current : 0;
        if (blue.current) blue.current.intensity = phase ? 0 : 60 * level.current;
    });
    return (
        <>
            <pointLight ref={red} position={[4, 2, -8]} color="#ff2020" distance={24} intensity={0} />
            <pointLight ref={blue} position={[-8, 2, -4]} color="#2040ff" distance={24} intensity={0} />
        </>
    );
}
