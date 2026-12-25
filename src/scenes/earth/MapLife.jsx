import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MIGRATION_PATHS } from '../../data/geography';
import { greatCircleArc, latLonToVec3, seededRandom } from '../../lib/geo';
import { birdFragment, birdVertex, dustFragment, dustVertex, warFragment, warVertex } from '../../lib/shaders/mapLife';
import { ADD, glide, off, pointScale, useGeometry, useShader } from '../cosmos/kit';
import SurfaceRibbons from './SurfaceRibbons';

const FLOCKS = 2; const BIRDS = 11;

/** Крылья: корень у тела, концы отведены назад. */
function birdGeometry() {
    const g = new THREE.BufferGeometry();
    const v = [];
    [-1, 1].forEach((s) => {
        v.push(0, 0, 0.34, s * 0.55, 0.02, 0.16, 0, 0, -0.26);
        v.push(s * 0.55, 0.02, 0.16, s * 1.15, 0, -0.34, 0, 0, -0.26);
    });
    v.push(-0.09, 0.03, 0.3, 0.09, 0.03, 0.3, 0, 0.03, 0.62, -0.10, 0.02, -0.2, 0.10, 0.02, -0.2, 0, 0.02, -0.62);
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    return g;
}

/** Стаи идут клином по настоящим пролётным путям; без ориентиров строй рассыпается. */
export function Flocks({ radius, scattered, sunDir }) {
    const mesh = useRef(); const loose = useRef(scattered ? 1 : 0);
    const routes = useMemo(() => MIGRATION_PATHS.map((p) => greatCircleArc(p.from, p.to, radius + 0.30, radius * 0.03, 64)), [radius]);
    const curves = useMemo(() => routes.map((r) => new THREE.CatmullRomCurve3(r)), [routes]);
    const geometry = useGeometry(birdGeometry, []);
    const material = useShader(() => ({ side: THREE.DoubleSide, vertexShader: birdVertex, fragmentShader: birdFragment, uniforms: { uSunDir: { value: new THREE.Vector3(1, 0, 0) } } }), []);
    const lots = useMemo(() => { const rand = seededRandom(0xb12d); return Array.from({ length: routes.length * FLOCKS * BIRDS }, () => [rand() - 0.5, rand() - 0.5, rand() - 0.5, rand()]); }, [routes]);
    const kit = useMemo(() => ({ at: new THREE.Vector3(), ahead: new THREE.Vector3(), up: new THREE.Vector3(), side: new THREE.Vector3(), m: new THREE.Matrix4(), s: new THREE.Vector3() }), []);

    useFrame(({ clock }, delta) => {
        if (!mesh.current) return;
        const t = clock.elapsedTime; const { at, ahead, up, side, m, s } = kit;
        material.uniforms.uTime.value = t; material.uniforms.uSunDir.value.copy(sunDir.current);
        loose.current = THREE.MathUtils.damp(loose.current, scattered ? 1 : 0, 0.8, Math.min(delta, 0.1)); const wild = loose.current;
        let n = 0;
        curves.forEach((curve, c) => {
            for (let f = 0; f < FLOCKS; f += 1) {
                const head = (t * 0.011 + c * 0.31 + f / FLOCKS) % 1;
                // В начале и в конце пути стая поднимается и садится
                const born = Math.min(1, Math.min(head, 1 - head) * 14);
                curve.getPointAt(head, at); curve.getTangentAt(head, ahead); up.copy(at).normalize(); side.crossVectors(ahead, up).normalize(); up.crossVectors(side, ahead).normalize();
                for (let b = 0; b < BIRDS; b += 1, n += 1) {
                    const lot = lots[n]; const row = Math.ceil(b / 2); const wing = b % 2 ? 1 : -1;
                    const sway = Math.sin(t * 0.8 + lot[3] * 6.28) * 0.02;
                    const x = wing * row * 0.17 + sway + lot[0] * wild * 2.2 + Math.sin(t * (0.3 + lot[3]) + n) * wild * 0.35;
                    const z = -row * 0.185 + lot[1] * 0.03 + lot[2] * wild * 2.4 + Math.cos(t * (0.4 + lot[3] * 0.7) + n) * wild * 0.3;
                    const y = lot[2] * 0.03 + lot[1] * wild * 0.4;
                    const turn = wild * (lot[3] - 0.5) * 5 + Math.sin(t * 0.7 + n) * wild * 0.8;
                    const size = 0.128 * born * (0.9 + lot[3] * 0.25);
                    // Разбредшиеся птицы смотрят каждая в свою сторону
                    const cs = Math.cos(turn) * size; const sn = Math.sin(turn) * size;
                    m.makeBasis(s.copy(side).multiplyScalar(cs).addScaledVector(ahead, -sn), up.clone().multiplyScalar(size), ahead.clone().multiplyScalar(cs).addScaledVector(side, sn));
                    m.setPosition(at.x + side.x * x + ahead.x * z + up.x * y, at.y + side.y * x + ahead.y * z + up.y * y, at.z + side.z * x + ahead.z * z + up.z * y);
                    mesh.current.setMatrixAt(n, m);
                }
            }
        });
        mesh.current.instanceMatrix.needsUpdate = true;
    });

    return (
        <group>
            <SurfaceRibbons paths={routes} kind="route" color="#bfe8ff" width={0.06} factorId="migration" sunDir={sunDir} speed={0.045} quiet={scattered ? 0.04 : 0.22} above />
            <instancedMesh ref={mesh} args={[geometry, material, lots.length]} frustumCulled={false} raycast={off} />
        </group>
    );
}

/** Путь пыли: от песков Сахары через Атлантику к устью Амазонки. */
const DUST = [[21, 14], [20, 0], [18, -16], [14, -31], [9, -44], [4, -55], [0, -64]];
const ACROSS = 14; const ALONG = 72;

export function DustRiver({ radius, storm, sunDir }) {
    const geometry = useGeometry(() => {
        const line = new THREE.CatmullRomCurve3(DUST.map(([lat, lon]) => latLonToVec3(lat, lon, 1)));
        const p = new THREE.Vector3(); const side = new THREE.Vector3(); const position = []; const uv = []; const index = [];
        for (let i = 0; i <= ALONG; i += 1) {
            const k = i / ALONG; line.getPointAt(k, p); side.crossVectors(line.getTangentAt(k), p).normalize();
            const half = 0.10 + 0.16 * k;
            for (let j = 0; j <= ACROSS; j += 1) {
                const t = (j / ACROSS) * 2 - 1; const v = p.clone().addScaledVector(side, -t * half).setLength(radius * 1.0075);
                position.push(v.x, v.y, v.z); uv.push(k, j / ACROSS);
                if (i < ALONG && j < ACROSS) { const a = i * (ACROSS + 1) + j; const b = a + ACROSS + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
            }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
        return g;
    }, [radius]);
    const material = useShader(() => ({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: dustVertex, fragmentShader: dustFragment,
        uniforms: { uSunDir: { value: new THREE.Vector3(1, 0, 0) }, uPower: { value: 0 } },
    }), []);
    useFrame(({ clock }, delta) => {
        const u = material.uniforms; u.uTime.value = clock.elapsedTime; u.uSunDir.value.copy(sunDir.current);
        glide(u.uPower, storm ? 1.5 : 0.72, delta, 0.9);
    });
    return <mesh geometry={geometry} material={material} raycast={off} renderOrder={-1} />;
}

const FRONTS = [[33.3, 44.4], [34.8, 38.9], [48.4, 37.8], [15.3, 44.2], [12.6, 30.2], [34.5, 69.2]];

/**
 * Огни войны. Мир гасит их не разом: последние очаги тлеют ещё несколько
 * секунд. read — для машины времени: там накал задаёт сам год.
 */
export function WarFires({ radius, peace = false, sunDir, read }) {
    const geometry = useGeometry(() => {
        const rand = seededRandom(0xc0ffee); const at = []; const lot = [];
        FRONTS.forEach(([lat, lon]) => { for (let k = 0; k < 9; k += 1) { const r = Math.sqrt(rand()) * 3.4; const a = rand() * 6.28; at.push(...latLonToVec3(lat + Math.sin(a) * r * 0.7, lon + Math.cos(a) * r, radius * 1.006).toArray()); lot.push(rand(), rand()); } });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('aLot', new THREE.Float32BufferAttribute(lot, 2));
        return g;
    }, [radius]);
    const material = useShader(() => ({ ...ADD, vertexShader: warVertex, fragmentShader: warFragment, uniforms: { uSunDir: { value: new THREE.Vector3(1, 0, 0) }, uScale: { value: 900 }, uPower: { value: peace || read ? 0 : 1 } } }), []);
    useFrame((state, delta) => {
        const u = material.uniforms; u.uTime.value = state.clock.elapsedTime; u.uSunDir.value.copy(sunDir.current ?? sunDir); u.uScale.value = pointScale(state) * (radius / 10);
        glide(u.uPower, read ? read() : peace ? 0 : 1, delta, 0.8);
    });
    return <points geometry={geometry} material={material} raycast={off} renderOrder={3} />;
}
