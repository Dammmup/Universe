import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { useStore } from '../../store';
import { ATLAS, drawSigns } from '../../lib/kana';
import { noiseTexture } from '../../lib/noiseTexture';
import { createPanorama } from '../../lib/panorama';
import { cloudFragment } from '../../lib/shaders/sky';
import { lakeVertex } from '../../lib/shaders/lake';
import { TOKYO, createBeamMaterial, createFacadeMaterial, createGlowMaterial, createScreenMaterial, createSignMaterial, streetFragment } from '../../lib/shaders/tokyo';
import {
    BEACON,
    BIG_SCREEN,
    CAR_LONG,
    CORNERS,
    CROSS,
    CYCLE,
    CYCLE_LONG,
    PARKED,
    RAIL,
    SAKURA,
    SIDE_SCREEN,
    SIGNALS,
    TEMPLE,
    beaconGeometry,
    carGeometry,
    carpGeometry,
    cityGeometry,
    driveLane,
    glowTexture,
    lightSources,
    makeLanes,
    parkingGeometry,
    planCity,
    planSigns,
    roofLightsGeometry,
    sakuraGeometry,
    signalAt,
    signsGeometry,
    streetGeometry,
    templeGeometry,
    trainGeometry,
    waitAt,
    walkerGeometry,
} from '../../lib/tokyoForms';
import { Atmosphere, GlowLight, InstancedSet, Marker, Particles, Rain, seededRandom, useReversed } from './kit';
import { SkyPanorama } from './SkyPanorama';

/**
 * ТОКИО — перекрёсток под вечерним дождём. Дома, храм, машины и люди собраны
 * в lib/tokyoForms.js, свет и материалы — в lib/shaders/tokyo.js.
 */

const damp = THREE.MathUtils.damp;
const smooth = THREE.MathUtils.smoothstep;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V1 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const CLOUDS = createPanorama();
const CLOUD_LOW = [768, 192];
const CLOUD_HIGH = [1536, 384];
const CLOUD_INPUT = {
    uNoise: TOKYO.uNoise,
    uSunDir: { value: new THREE.Vector3(0.3, 0.2, -0.9).normalize() },
    uCloudSun: { value: new THREE.Color(0.20, 0.10, 0.16) },
    uCloudShade: { value: new THREE.Color(0.055, 0.035, 0.070) },
    uCloudHaze: { value: new THREE.Color('#3a2438') },
    uCover: { value: 0.72 },
};
/** Облака над городом подсвечены снизу его же огнями. */
const CLOUD_MOOD = {
    bright: [new THREE.Color(0.20, 0.10, 0.16), new THREE.Color(0.055, 0.035, 0.070), new THREE.Color('#3f2840')],
    dark: [new THREE.Color(0.030, 0.034, 0.042), new THREE.Color(0.010, 0.012, 0.016), new THREE.Color('#15171c')],
};

function Climate({ stagnant, boom, forgotten }) {
    useEffect(() => {
        TOKYO.uNeon.value = stagnant ? 0 : 1;
        TOKYO.uRuin.value = stagnant ? 1 : 0;
        TOKYO.uLit.value = boom ? 0.86 : 0.5;
        TOKYO.uGone.value = forgotten ? 1 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        TOKYO.uTime.value = state.clock.elapsedTime;
        TOKYO.uNeon.value = damp(TOKYO.uNeon.value, stagnant ? 0 : 1, 1.1, dt);
        TOKYO.uRuin.value = damp(TOKYO.uRuin.value, stagnant ? 1 : 0, 0.35, dt);
        TOKYO.uLit.value = damp(TOKYO.uLit.value, boom ? 0.86 : stagnant ? 0.16 : 0.5, 0.6, dt);
        const gone = TOKYO.uGone;
        gone.value = forgotten ? Math.min(1, gone.value + dt / 7) : Math.max(0, gone.value - dt / 7);
        const k = 1 - Math.exp(-dt);
        const [lit, shade, haze] = stagnant ? CLOUD_MOOD.dark : CLOUD_MOOD.bright;
        CLOUD_INPUT.uCloudSun.value.lerp(lit, k);
        CLOUD_INPUT.uCloudShade.value.lerp(shade, k);
        CLOUD_INPUT.uCloudHaze.value.lerp(haze, k);
    });
    return null;
}

/** Мостовая: в HD — зеркало всей сцены с размытием, в лёгком — по карте света. */
function Street({ low, horizon }) {
    const view = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const mesh = useMemo(() => {
        const geometry = new THREE.PlaneGeometry(320, 300);
        const shader = {
            name: 'TokyoStreet',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: lakeVertex,
            fragmentShader: streetFragment,
        };
        let out;
        if (low) out = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        else {
            out = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            out.material.defines = { MIRROR: '' };
            // Размытие берём из уменьшенных копий отражения
            const { texture } = out.getRenderTarget();
            texture.generateMipmaps = true;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
        }
        Object.assign(out.material.uniforms, TOKYO, {
            uHorizon: { value: new THREE.Color(horizon) },
            uFog: { value: new THREE.Color() },
            uFogRange: { value: new THREE.Vector2(60, 400) },
        });
        out.rotation.x = -Math.PI / 2;
        out.position.set(0, 0, -90);
        out.raycast = () => null;
        return out;
    }, [low]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => {
        mesh.geometry.dispose();
        if (mesh.dispose) mesh.dispose();
        else mesh.material.dispose();
    }, [mesh]);
    useEffect(() => {
        if (low) return;
        const k = Math.min(dpr, 2) * 0.6;
        mesh.getRenderTarget().setSize(Math.max(64, Math.round(view.width * k)), Math.max(64, Math.round(view.height * k)));
    }, [mesh, low, view, dpr]);
    const tint = useMemo(() => new THREE.Color(), []);
    useFrame(({ scene }, delta) => {
        const u = mesh.material.uniforms;
        u.uHorizon.value.lerp(tint.set(horizon), 1 - Math.exp(-Math.min(delta, 0.1)));
        if (scene.fog) {
            u.uFog.value.copy(scene.fog.color);
            u.uFogRange.value.set(scene.fog.near, scene.fog.far);
        }
    });
    return <primitive object={mesh} />;
}

/** Вывески: туман им нужен свой, материал не стандартный. */
function Signs({ geometry, material }) {
    useFrame(({ scene }) => {
        if (!scene.fog) return;
        material.uniforms.uFog.value.copy(scene.fog.color);
        material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    return <mesh geometry={geometry} material={material} raycast={() => null} />;
}

function Screens() {
    const [big, side, plane] = useMemo(() => {
        const a = createScreenMaterial();
        const b = createScreenMaterial();
        a.uniforms.uAspect.value = (BIG_SCREEN.x1 - BIG_SCREEN.x0) / (BIG_SCREEN.y1 - BIG_SCREEN.y0);
        b.uniforms.uAspect.value = (SIDE_SCREEN.z1 - SIDE_SCREEN.z0) / (SIDE_SCREEN.y1 - SIDE_SCREEN.y0);
        b.uniforms.uShift.value = 19;
        return [a, b, new THREE.PlaneGeometry(1, 1)];
    }, []);
    useEffect(() => () => { big.dispose(); side.dispose(); plane.dispose(); }, [big, side, plane]);
    const [bw, bh] = [BIG_SCREEN.x1 - BIG_SCREEN.x0, BIG_SCREEN.y1 - BIG_SCREEN.y0];
    const [sw, sh] = [SIDE_SCREEN.z1 - SIDE_SCREEN.z0, SIDE_SCREEN.y1 - SIDE_SCREEN.y0];
    return (
        <>
            <mesh geometry={plane} material={big} position={[(BIG_SCREEN.x0 + BIG_SCREEN.x1) / 2, (BIG_SCREEN.y0 + BIG_SCREEN.y1) / 2, BIG_SCREEN.z]} scale={[bw, bh, 1]} raycast={() => null} />
            <mesh geometry={plane} material={side} position={[SIDE_SCREEN.x, (SIDE_SCREEN.y0 + SIDE_SCREEN.y1) / 2, (SIDE_SCREEN.z0 + SIDE_SCREEN.z1) / 2]} rotation-y={-Math.PI / 2} scale={[sw, sh, 1]} raycast={() => null} />
        </>
    );
}

/** Огни светофоров: по три на коробку. */
function SignalLights({ off }) {
    const ref = useRef();
    const geometry = useMemo(() => new THREE.SphereGeometry(0.15, 10, 8), []);
    const material = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
    const tones = useMemo(() => ['#18ffc0', '#ffb020', '#ff2a14'].map((c) => new THREE.Color(c)), []);
    const tone = useMemo(() => new THREE.Color(), []);
    useEffect(() => {
        SIGNALS.forEach(({ at: [x, z, face] }, i) => [0, 1, 2].forEach((k) => {
            const along = (k - 1) * 0.42;
            M.makeTranslation(face ? x + along * face : x + (i % 2 ? -0.15 : 0.15) * -1, 5.56, face ? z + face * 0.13 : z + along);
            ref.current.setMatrixAt(i * 3 + k, M);
        }));
        ref.current.instanceMatrix.needsUpdate = true;
    }, []);
    useFrame(({ clock }) => {
        const { who, t, next } = signalAt(clock.elapsedTime);
        SIGNALS.forEach(({ phase }, i) => {
            const green = who === phase;
            const yellow = who === -1 && next === (phase ? 5 : 3) && t < 2;
            // Брошенный светофор мигает жёлтым
            const on = off ? (Math.sin(clock.elapsedTime * 3) > 0 ? 1 : -1) : green ? 0 : yellow ? 1 : 2;
            [0, 1, 2].forEach((k) => ref.current.setColorAt(i * 3 + k, tone.copy(tones[k]).multiplyScalar(on === k ? 2.6 : 0.03)));
        });
        ref.current.instanceColor.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[geometry, material, SIGNALS.length * 3]} frustumCulled={false} raycast={() => null} />;
}

const PAINTS = ['#dfe3e6', '#101214', '#8f969c', '#e8e6df', '#26303c', '#5b0f14', '#16324f', '#b9bcc0'];
const TAXI = ['#0d1a2b', '#0f3a2a', '#d9a21a', '#101214'];
const paintOf = (kind, u) => new THREE.Color(kind === 1 ? TAXI[Math.floor(u * TAXI.length)] : kind === 3 ? '#c9d6d2' : PAINTS[Math.floor(u * PAINTS.length)]);

/** Форма с красками инстансов: своя копия атрибутов, вершины общие. */
function dressed(geometry, count, names) {
    const geo = new THREE.InstancedBufferGeometry();
    Object.entries(geometry.attributes).forEach(([name, a]) => geo.setAttribute(name, a));
    names.forEach((name) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage)));
    return geo;
}

function Traffic({ shapes, material, jam }) {
    const refs = useRef([]);
    const beams = useRef();
    const beam = useMemo(() => ({ geometry: new THREE.PlaneGeometry(10, 5).rotateX(-Math.PI / 2).translate(5, 0.03, 0), material: createBeamMaterial() }), []);
    useEffect(() => () => { beam.geometry.dispose(); beam.material.dispose(); }, [beam]);
    const rig = useMemo(() => {
        const lanes = makeLanes(0xca5, jam);
        const count = [0, 0, 0, 0];
        let all = 0;
        lanes.forEach((lane) => [...lane.cars, ...lane.idle].forEach((car) => {
            car.beam = all;
            all += 1;
            car.slot = count[car.kind];
            count[car.kind] += 1;
            car.paint = paintOf(car.kind, car.tint);
        }));
        const geos = shapes.map((g, k) => dressed(g, Math.max(1, count[k]), ['aPaint']));
        return { lanes, count, geos, all };
    }, [shapes]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => rig.geos.forEach((g) => g.dispose()), [rig]);
    useFrame(({ clock }, delta) => {
        const { who } = signalAt(clock.elapsedTime);
        // Долгий кадр делим, иначе машины проскакивают друг в друга
        // и не отстаём от светофора на слабой машине
        const span = Math.min(delta, 1);
        const steps = Math.ceil(span / 0.06);
        rig.lanes.forEach((lane) => {
            for (let i = 0; i < steps; i += 1) driveLane(lane, span / steps, who === lane.phase, jam);
            Q.setFromAxisAngle(UP, lane.turn);
            const put = (car, k) => {
                const mesh = refs.current[car.kind];
                const [x, z] = lane.at(car.s);
                P.set(x, 0, z);
                mesh.setMatrixAt(car.slot, M.compose(P, Q, V1.setScalar(k)));
                mesh.geometry.attributes.aPaint.setXYZW(car.slot, car.paint.r, car.paint.g, car.paint.b, car.brake ? 1 : 0);
                P.addScaledVector(V1.set(Math.cos(lane.turn), 0, -Math.sin(lane.turn)), car.long / 2);
                beams.current.setMatrixAt(car.beam, M.compose(P, Q, V1.setScalar(k)));
            };
            lane.cars.forEach((car) => put(car, 1));
            lane.idle.forEach((car) => put(car, 0.0001));
        });
        beams.current.instanceMatrix.needsUpdate = true;
        refs.current.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; mesh.geometry.attributes.aPaint.needsUpdate = true; });
    });
    return (
        <>
            {rig.geos.map((g, k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, material, Math.max(1, rig.count[k])]} frustumCulled={false} raycast={() => null} />)}
            <instancedMesh ref={beams} args={[beam.geometry, beam.material, rig.all]} frustumCulled={false} raycast={() => null} />
        </>
    );
}

/** Машины на парковке, что встала на месте храма. */
function ParkedCars({ shapes, material }) {
    const ref = useRef();
    const geo = useMemo(() => {
        const g = dressed(shapes[2], PARKED.length, ['aPaint']);
        PARKED.forEach((p, i) => { const c = paintOf(2, (i * 0.37) % 1); g.attributes.aPaint.setXYZW(i, c.r, c.g, c.b, 0); });
        return g;
    }, [shapes]);
    useEffect(() => {
        PARKED.forEach((p, i) => { Q.setFromAxisAngle(UP, i % 3 ? Math.PI / 2 : -Math.PI / 2); ref.current.setMatrixAt(i, M.compose(P.set(p.x, 0.06, p.z), Q, V1.setScalar(1))); });
        ref.current.instanceMatrix.needsUpdate = true;
        return () => geo.dispose();
    }, [geo]);
    useFrame(() => { ref.current.visible = TOKYO.uGone.value > 0.35; });
    return <instancedMesh ref={ref} args={[geo, material, PARKED.length]} frustumCulled={false} raycast={() => null} />;
}

/** Состав из восьми вагонов: проходит, пропускает паузу и идёт снова. */
function Train({ kind, track, dir, speed, every, shift, shapes, material, stopped }) {
    const refs = useRef([]);
    const cars = 8;
    const st = useRef({ v: stopped ? 0 : speed, s: stopped ? 150 : shift });
    useFrame((_, delta) => {
        const dt = Math.min(delta, 0.1);
        const span = 260 + cars * CAR_LONG;
        const r = st.current;
        // Вставший поезд замирает над проспектом
        const at = r.s % every;
        const head = at - 130;
        const halt = stopped && head > 20 && head < 130 + cars * CAR_LONG * 0.4;
        r.v = damp(r.v, halt ? 0 : speed, halt ? 1.6 : 0.6, dt);
        r.s += r.v * dt;
        for (let i = 0; i < cars; i += 1) {
            const x = (head - i * CAR_LONG) * dir;
            const end = i === 0 || i === cars - 1;
            const mesh = refs.current[end ? 1 : 0];
            const slot = end ? (i ? 1 : 0) : i - 1;
            Q.setFromAxisAngle(UP, (dir > 0) === (i !== cars - 1) ? 0 : Math.PI);
            mesh.setMatrixAt(slot, M.compose(P.set(x, RAIL.y + 0.02, track), Q, V1.setScalar(at < span && Math.abs(x) < 142 ? 1 : 0.0001)));
        }
        refs.current.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    });
    return [cars - 2, 2].map((n, k) => <instancedMesh key={k} ref={(m) => { if (m) refs.current[k] = m; }} args={[shapes[kind * 2 + k], material, n]} frustumCulled={false} raycast={() => null} />);
}

const COATS = ['#15171c', '#23262d', '#1b2536', '#3a3a3e', '#4a3b30', '#0f1013', '#5c5f66', '#2c3530', '#6b2f2c', '#7d7363'];
const GAY = ['#d8463a', '#e8b62c', '#2f8fd0', '#e277a4', '#4bb06a', '#f0f0ec', '#7a5bd0', '#ef7d2c'];
const UMBRELLAS = ['#c9d6de', '#c9d6de', '#d6e0e6', '#14161b', '#1a1c22', '#26324a', '#b3202c', '#e6c52e', '#6d2f55', '#2c6a58'];

/**
 * Пешеходы. Одни на зелёный идут с угла на угол, другие — вдоль домов.
 * Всё положение выводится из времени, поэтому толпа не сбивается.
 * После start — те, кого привёл бэби-бум: дети и родители.
 */
function Crowd({ low, boom, aged }) {
    const total = low ? 230 : 460;
    const usual = low ? 90 : 170;
    const shapes = useMemo(() => [walkerGeometry(true, !low), walkerGeometry(false, !low)], [low]);
    const material = useMemo(() => createGlowMaterial({ form: 'people', side: THREE.DoubleSide, rough: 0.8 }), []);
    const rig = useMemo(() => {
        const rand = seededRandom(0x9ee9);
        const count = [0, 0];
        const people = Array.from({ length: total }, (_, i) => {
            const young = i >= usual;
            const child = young && rand() > 0.45;
            const old = !young && rand() < 0.42;
            const umbrella = rand() < (child ? 0.35 : 0.74);
            const kind = umbrella ? 0 : 1;
            const slot = count[kind];
            count[kind] += 1;
            const crosses = rand() < 0.68;
            const from = Math.floor(rand() * 4);
            const turns = rand();
            return {
                kind, slot, young, crosses, from,
                to: (from + (turns < 0.45 ? 2 : turns < 0.72 ? 1 : 3)) % 4,
                a: [rand() ** 0.8, rand()], b: [rand() ** 0.8, rand()],
                pace: (old ? 0.92 : child ? 1.25 : 1.35) + rand() * 0.45,
                size: child ? 1.05 + rand() * 0.3 : old ? 1.5 + rand() * 0.1 : 1.6 + rand() * 0.2,
                stoop: old ? 0.1 + rand() * 0.08 : 0,
                lag: rand() * 3.4, seed: rand(), bow: (rand() - 0.5) * 2.4,
                coat: new THREE.Color((child || (young && rand() > 0.5) ? GAY : COATS)[Math.floor(rand() * 8)]),
                shade: new THREE.Color(child ? '#ffd21a' : UMBRELLAS[Math.floor(rand() * UMBRELLAS.length)]),
                hair: old ? 0.6 + rand() * 0.4 : 0, dir: rand() > 0.5 ? 1 : -1, lane: Math.floor(rand() * 6),
            };
        });
        const geos = shapes.map((g, k) => dressed(g, count[k], ['aLook', 'aCoat']));
        people.forEach((p) => {
            geos[p.kind].attributes.aLook.setXYZW(p.slot, p.shade.r, p.shade.g, p.shade.b, -1);
            geos[p.kind].attributes.aCoat.setXYZW(p.slot, p.coat.r, p.coat.g, p.coat.b, p.hair);
        });
        return { people, geos, count };
    }, [shapes, total, usual]);
    useEffect(() => () => { rig.geos.forEach((g) => g.dispose()); material.dispose(); }, [rig, material]);
    const refs = useRef([]);
    const level = useRef(boom ? 1 : 0);
    useFrame(({ clock }, delta) => {
        const time = clock.elapsedTime;
        level.current = damp(level.current, boom ? 1 : 0, 0.7, Math.min(delta, 0.1));
        const { n } = signalAt(time);
        const inCycle = time - n * CYCLE_LONG;
        rig.people.forEach((p) => {
            let x;
            let z;
            let face;
            let gait = -1;
            if (p.crosses) {
                // На каждом цикле углы меняются ролями
                const back = n % 2;
                const [k0, k1, u0, u1] = back ? [p.to, p.from, p.b, p.a] : [p.from, p.to, p.a, p.b];
                const [ax, az] = waitAt(k0, ...u0);
                const [bx, bz] = waitAt(k1, ...u1);
                const long = Math.hypot(bx - ax, bz - az);
                const pace = Math.max(p.pace * aged, long / (CYCLE.walk - p.lag - 0.4));
                const s = Math.min(1, Math.max(0, ((inCycle - p.lag) * pace) / long));
                const arc = Math.sin(Math.PI * s) * p.bow;
                x = ax + (bx - ax) * s - ((bz - az) / long) * arc;
                z = az + (bz - az) * s + ((bx - ax) / long) * arc;
                face = Math.atan2(-(bz - az), bx - ax);
                if (s > 0 && s < 1) gait = s * long;
                else {
                    // Ждёт лицом к перекрёстку, переминается
                    const [cx, cz] = CORNERS[s < 1 ? k0 : k1];
                    face = Math.atan2(cz ? 1 : -1, -cx) + Math.sin(time * 0.3 + p.seed * 40) * 0.5 + (p.seed - 0.5) * 1.2;
                }
            } else {
                // Тротуары проспекта и поперечной улицы
                const along = p.lane < 3;
                const span = along ? 126 : 176;
                const run = (((p.seed * span + time * p.pace * aged * p.dir) % span) + span) % span;
                if (along) {
                    x = (p.lane % 2 ? 1 : -1) * (10.1 + p.a[1] * 2.1);
                    z = 4 - run;
                    face = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
                } else {
                    x = run - span / 2;
                    z = p.lane === 5 ? CROSS.z1 + 1 + p.a[1] * 2.6 : CROSS.z0 - 0.9 - p.a[1] * 2.4;
                    face = p.dir > 0 ? 0 : Math.PI;
                    // На проезжую часть проспекта сами не выходят
                    if (Math.abs(x) < 11) x = Math.sign(x || 1) * 11 + (x - Math.sign(x || 1) * 11) * 0.02;
                }
                gait = p.seed * 50 + time * p.pace * aged;
            }
            const shown = p.young ? smooth(level.current, p.seed * 0.7, p.seed * 0.7 + 0.3) : 1;
            E.set(0, face, -p.stoop, 'YXZ');
            refs.current[p.kind].setMatrixAt(p.slot, M.compose(P.set(x, 0, z), Q.setFromEuler(E), V1.setScalar(Math.max(p.size * shown, 0.0001))));
            rig.geos[p.kind].attributes.aLook.setW(p.slot, gait < 0 ? -1 : (gait / (p.size * 0.42)) * Math.PI);
        });
        refs.current.forEach((mesh, k) => { mesh.instanceMatrix.needsUpdate = true; rig.geos[k].attributes.aLook.needsUpdate = true; });
    });
    return rig.geos.map((g, k) => <instancedMesh key={g.uuid} ref={(m) => { if (m) refs.current[k] = m; }} args={[g, material, rig.count[k]]} frustumCulled={false} raycast={() => null} />);
}

/** Карпы-вымпелы на двух тросах через проспект — праздник детей. */
const CARPS = Array.from({ length: 22 }, (_, i) => {
    const row = i % 2;
    const x = -11 + Math.floor(i / 2) * 2.2;
    return { p: [x, 13.4 + row * 2.2 - Math.cos((x / 12) * 1.5) * 1.3, 1 - row * 3], s: [0.9 + (i % 3) * 0.2, 0.9 + (i % 3) * 0.2, 0.9 + (i % 3) * 0.2], r: 0.5, c: ['#e8402c', '#2f6fd0', '#1c1e24', '#ef8fb4', '#46a860'][i % 5], d: (i * 0.37) % 1 };
});
const SAKURA_SETS = [1, 2].map((s) => SAKURA.filter((_, i) => i % 2 === s - 1).map(([x, z, k], i) => ({ p: [x, 0, z], s: [k, k, k], r: i * 2.1 + s })));

export function Tokyo() {
    const stagnant = useReversed('progress');
    const collapsed = useReversed('transit');
    const boom = useReversed('aging');
    const forgotten = useReversed('tradition');
    const low = useStore.getState().quality === 'low';

    const built = useMemo(() => {
        TOKYO.uNoise.value = noiseTexture();
        const plan = planCity();
        const signs = planSigns(plan);
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = ATLAS;
        drawSigns(canvas.getContext('2d'));
        const atlas = new THREE.CanvasTexture(canvas);
        atlas.anisotropy = low ? 2 : 8;
        const glow = glowTexture(lightSources(signs));
        TOKYO.uSigns.value = atlas;
        TOKYO.uGlow.value = glow;
        return { atlas, glow, city: cityGeometry(plan), signs: signsGeometry(signs), roofs: roofLightsGeometry(plan) };
    }, [low]);
    useEffect(() => () => { built.atlas.dispose(); built.glow.dispose(); }, [built]);

    const shapes = useMemo(() => ({
        street: streetGeometry(),
        beacon: beaconGeometry(),
        temple: templeGeometry(!low),
        parking: parkingGeometry(),
        sakura: [1, 2].map((s) => sakuraGeometry(s, !low)),
        trains: [trainGeometry(0, false), trainGeometry(0, true), trainGeometry(1, false), trainGeometry(1, true)],
        cars: [0, 1, 2, 3].map(carGeometry),
        carp: carpGeometry(),
    }), [low]);
    const materials = useMemo(() => ({
        facade: createFacadeMaterial(!low),
        thing: createGlowMaterial(),
        neon: createGlowMaterial({ power: 'neon' }),
        temple: createGlowMaterial({ melt: true, side: THREE.DoubleSide }),
        car: createGlowMaterial({ form: 'car', rough: 0.22, metal: 0.25 }),
        train: createGlowMaterial({ rough: 0.32, metal: 0.3 }),
        carp: createGlowMaterial({ form: 'carp', side: THREE.DoubleSide }),
        sign: createSignMaterial(),
    }), [low]);

    const horizon = stagnant ? '#14161b' : '#4a2c46';
    const beacon = useRef();
    useFrame(() => { beacon.current.visible = TOKYO.uNeon.value > 0.02; });

    return (
        <group>
            <Atmosphere
                sky={{ top: stagnant ? '#07080c' : '#130d1e', horizon, bottom: '#08070a', sunColor: '#8a90b8', sunDir: [0.5, 0.45, 0.6], sunSize: 0.2, stars: stagnant ? 0.35 : 0, haze: 0.5 }}
                fog={{ color: stagnant ? '#101216' : '#2e1d30', near: 45, far: 390 }}
                sun={{ position: [30, 34, 30], color: '#93a0cc', intensity: stagnant ? 0.55 : 0.3 }}
                hemi={{ sky: stagnant ? '#3a4356' : '#6a4a70', ground: '#1c1820', intensity: stagnant ? 0.35 : 0.5 }}
            />
            <Climate stagnant={stagnant} boom={boom} forgotten={forgotten} />
            <SkyPanorama
                pano={CLOUDS}
                fragment={cloudFragment}
                uniforms={CLOUD_INPUT}
                clock={TOKYO.uTime}
                power={1}
                size={low ? CLOUD_LOW : CLOUD_HIGH}
                strips={low ? 16 : 12}
                steps={low ? 16 : 32}
            />
            <Street low={low} horizon={horizon} />

            <mesh geometry={built.city} material={materials.facade} raycast={() => null} />
            <Signs geometry={built.signs} material={materials.sign} />
            <Screens />
            <mesh geometry={built.roofs} material={materials.neon} raycast={() => null} />
            <mesh ref={beacon} geometry={shapes.beacon} material={materials.neon} position={[BEACON[0], 0, BEACON[1]]} raycast={() => null} />
            <mesh geometry={shapes.street} material={materials.thing} raycast={() => null} />

            <mesh geometry={shapes.temple} material={materials.temple} raycast={() => null} />
            {shapes.sakura.map((g, i) => <InstancedSet key={g.uuid} geometry={g} material={materials.temple} items={SAKURA_SETS[i]} castShadow={false} receiveShadow={false} />)}
            <Particles mode="fall" count={low ? 50 : 110} area={[34, 9, 26]} center={[(TEMPLE.x0 + TEMPLE.x1) / 2, 4.5, -5]} size={0.13} speed={0.7} color="#ffc4d4" amount={forgotten ? 0 : 0.9} additive={false} opacity={0.9} seed={53} />
            <Parking geometry={shapes.parking} material={materials.thing} />
            <ParkedCars shapes={shapes.cars} material={materials.car} />
            <GlowLight position={[-24, 3.4, 5.6]} color="#ff7a3a" intensity={26} distance={15} on={!forgotten} />

            <Train kind={0} track={RAIL.tracks[0]} dir={1} speed={16} every={620} shift={90} shapes={shapes.trains} material={materials.train} stopped={collapsed} />
            <Train kind={1} track={RAIL.tracks[1]} dir={-1} speed={34} every={1500} shift={1300} shapes={shapes.trains} material={materials.train} stopped={collapsed} />
            <Traffic shapes={shapes.cars} material={materials.car} jam={collapsed} />
            <SignalLights off={stagnant} />
            <Crowd low={low} boom={boom} aged={boom ? 1.15 : 1} />
            <InstancedSet geometry={shapes.carp} material={materials.carp} items={CARPS} hidden={!boom} castShadow={false} receiveShadow={false} />
            <Rain count={low ? 500 : 1300} area={[60, 24, 60]} center={[0, 12, 12]} amount={0.42} color="#c9b8dc" length={0.5} speed={17} wind={1.2} />

            <Marker id="progress" position={[14.8, 13.2, 7]} color="#8cd0ff" reverseColor="#b0a080" />
            <Marker id="transit" position={[2, 14.5, -28]} color="#6fb8ff" reverseColor="#ff5a3a" />
            <Marker id="aging" position={[-4, 3.6, 17]} color="#c0c0d0" reverseColor="#ffd08a" />
            <Marker id="tradition" position={[-21, 9.6, 3]} color="#ff7a5a" reverseColor="#8a8a9a" />
        </group>
    );
}

/** Парковка проступает, когда храм почти растворился. */
function Parking({ geometry, material }) {
    const ref = useRef();
    useFrame(() => { ref.current.visible = TOKYO.uGone.value > 0.35; });
    return <mesh ref={ref} geometry={geometry} material={material} raycast={() => null} />;
}
