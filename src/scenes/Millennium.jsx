import React, { Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store';
import { EARTH_TODAY } from '../lib/earthState';
import { currentState, useEpoch } from '../lib/epoch';
import { seaLevel } from '../lib/simulation';
import { seededRandom } from '../lib/geo';
import { circleSprite } from '../lib/sprites';
import PhotoEarth from './earth/PhotoEarth';
import StarField from './effects/StarField';
import { WarFires } from './earth/MapLife';
import { Colony, Echo, Falling, Ring } from './epoch/Works';

const R = 2;
const SHIPS = 420;
const skipRaycast = () => {};
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * Кольцо на орбите: огни станций и кораблей. Их число следует за техникой,
 * а после гибели людей они гаснут — чинить некому.
 */
function Orbiters() {
    const groups = useRef([]);
    const tex = useMemo(() => circleSprite(), []);
    const rings = useMemo(() => {
        const rand = seededRandom(0x0b17);
        return [[0.42, 0.1], [-0.7, 0.9], [1.15, 2.1]].map(([tilt, turn]) => {
            const n = SHIPS / 3;
            const pos = new Float32Array(n * 3);
            for (let i = 0; i < n; i += 1) {
                const a = rand() * Math.PI * 2;
                const r = R * (1.17 + rand() * 0.05);
                pos[i * 3] = Math.cos(a) * r;
                pos[i * 3 + 1] = (rand() - 0.5) * 0.05;
                pos[i * 3 + 2] = Math.sin(a) * r;
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            return { geometry, tilt, turn };
        });
    }, []);
    useEffect(() => () => rings.forEach((r) => r.geometry.dispose()), [rings]);

    useFrame((_, delta) => {
        const s = currentState();
        if (!s) return;
        const share = clamp01((s.tech - 0.8) / 2.1) * clamp01(s.pop / 2);
        rings.forEach((ring, i) => {
            ring.geometry.setDrawRange(0, Math.round((SHIPS / 3) * share * share));
            const g = groups.current[i];
            if (g) g.rotation.y += delta * (0.12 + i * 0.03);
        });
    });

    return rings.map((ring, i) => (
        <group key={ring.tilt} rotation={[ring.tilt, 0, ring.turn]}>
            <points ref={(el) => { groups.current[i] = el; }} geometry={ring.geometry} raycast={skipRaycast}>
                <pointsMaterial
                    map={tex}
                    color="#ffe2ad"
                    size={0.026}
                    sizeAttenuation
                    transparent
                    depthWrite={false}
                    toneMapped={false}
                    blending={THREE.AdditiveBlending}
                />
            </points>
        </group>
    ));
}

/** Сколько секунд взгляд держится на месте события и насколько оно левее середины — к свету. */
const GAZE = 4.5;
const LEAN = 0.35;

/**
 * Машина времени: одна планета, проживающая тысячу лет собранного мира.
 * Каждый кадр состояние года из симуляции раскладывается по планете.
 */
export default function Millennium() {
    const calm = useStore((s) => s.calm);
    const spin = useRef();
    const planet = useRef({ ...EARTH_TODAY });
    const sunDir = useMemo(() => new THREE.Vector3(-0.84, 0.28, 0.46).normalize(), []);

    // Планета поворачивается к месту события: иначе волна уходила бы за горизонт
    const aim = useRef({ to: 0, left: 0, speed: 0 });
    const face = useCallback((at) => {
        // Пока взгляд едет к прошлому событию, новое его не дёргает
        if (calm || aim.current.left > 1.5) return;
        aim.current.to = -Math.PI / 2 - LEAN - THREE.MathUtils.degToRad(at[1]); aim.current.left = GAZE;
    }, [calm]);

    const read = useCallback((_, delta) => {
        if (spin.current) {
            const a = aim.current; const dt = Math.min(delta, 0.1); let want = calm ? 0.01 : 0.028;
            if (a.left > 0) {
                a.left -= dt;
                const way = THREE.MathUtils.euclideanModulo(a.to - spin.current.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
                want = THREE.MathUtils.clamp(way * 1.7, -1.5, 1.5);
            }
            a.speed = THREE.MathUtils.damp(a.speed, want, 3.2, dt);
            spin.current.rotation.y += a.speed * dt;
        }
        const p = planet.current;
        const s = currentState();
        if (!s) return p;
        const { run, year } = useEpoch.getState();
        const drying = clamp01((run.states[Math.max(0, Math.floor(year) - 12)].veg - s.veg) * 9);
        const frozen = clamp01((-4 - s.temp) / 16);
        const dusty = clamp01((0.6 - s.veg) * 1.5) * (1 - frozen);
        p.temp = s.temp;
        p.ice = s.ice;
        p.sea = seaLevel(s);
        p.veg = s.veg;
        p.ocean = s.ocean;
        p.lights = clamp01(s.tech) * clamp01(s.pop / 6) * (0.75 + 0.18 * s.tech);
        p.sunlight = run.light(year);
        p.fire = clamp01(drying + (s.temp - 3) * 0.14) * clamp01(s.veg * 1.5);
        p.clouds = 0.95 * (1 - dusty * 0.55) * (1 - frozen * 0.5);
        p.dust = dusty * 0.05;
        // Циклоны кормятся тёплым морем: в ледниковый век их нет
        p.storms = 1 - frozen;
        return p;
    }, [calm]);

    // Чем слабее порядок и чем больше людей, тем больше огня на карте
    const strife = useCallback(() => { const s = currentState(); return s ? clamp01((0.42 - s.order) * 4) * clamp01(s.pop) : 0; }, []);

    return (
        <group>
            <StarField />
            <Suspense fallback={null}><Colony sunDir={sunDir} /></Suspense>
            <group rotation={[0.3, 0, 0.12]}>
                <group ref={spin} rotation={[0, 3.6, 0]}>
                    <PhotoEarth radius={R} sunDir={sunDir} read={read} />
                    <WarFires radius={R} sunDir={sunDir} read={strife} />
                    <Ring radius={R} sunDir={sunDir} />
                    <Echo radius={R} onEvent={face} />
                    <Falling radius={R} />
                </group>
                <Orbiters />
            </group>
        </group>
    );
}
