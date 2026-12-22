import React, { useCallback, useEffect, useMemo, useRef } from 'react';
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
                    size={0.045}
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

/**
 * Машина времени: одна планета, проживающая тысячу лет собранного мира.
 * Каждый кадр состояние года из симуляции раскладывается по планете.
 */
export default function Millennium() {
    const calm = useStore((s) => s.calm);
    const spin = useRef();
    const planet = useRef({ ...EARTH_TODAY });
    const sunDir = useMemo(() => new THREE.Vector3(-0.84, 0.28, 0.46).normalize(), []);

    const read = useCallback((_, delta) => {
        if (spin.current) spin.current.rotation.y += delta * (calm ? 0.01 : 0.028);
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

    return (
        <group>
            <StarField />
            <group rotation={[0.3, 0, 0.12]}>
                <group ref={spin} rotation={[0, 3.6, 0]}>
                    <PhotoEarth radius={R} sunDir={sunDir} read={read} />
                </group>
                <Orbiters />
            </group>
        </group>
    );
}
