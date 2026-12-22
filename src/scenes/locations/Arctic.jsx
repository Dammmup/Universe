import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { useStore } from '../../store';
import { noiseTexture } from '../../lib/noiseTexture';
import { optics } from '../../lib/optics';
import { quadVertex } from '../../lib/shaders/lens';
import {
    BERGS,
    CHURCH,
    HOUSES,
    LAMPS,
    bergGeometry,
    floeGeometry,
    gableGeometry,
    glacierFront,
    glacierGeometry,
    hullGeometry,
    landGeometry,
    landHeight,
    spreadFloes,
} from '../../lib/arcticForms';
import {
    FROST,
    auroraSkyFragment,
    createFrostMaterial,
    curtainFragment,
    seaFragment,
    seaVertex,
    skyDomeVertex,
} from '../../lib/shaders/frost';
import { Atmosphere, InstancedSet, Marker, Particles, mergeParts, seededRandom, useReversed, useVertexMaterial } from './kit';

/**
 * АРКТИКА — фьорд в Гренландии: ледник спускается в море, на берегу рыбацкий
 * посёлок. Геометрия в lib/arcticForms.js, поверхности в lib/shaders/frost.js.
 */

const damp = THREE.MathUtils.damp;
const MELT_SEA = 0.9;
const MELT_BACK = 11;

/** Панорама сияния: её рисует Curtains, а читают небо и вода. */
const AURORA = {
    uAuroraA: { value: null },
    uAuroraB: { value: null },
    uAuroraMix: { value: 0 },
    uPower: { value: 0 },
};

function Frost({ melting, thawing, polarDay }) {
    const night = useMemo(() => new THREE.Color('#2b4a63'), []);
    const day = useMemo(() => new THREE.Color('#9db4cc'), []);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        FROST.uTime.value = state.clock.elapsedTime;
        FROST.uMelt.value = damp(FROST.uMelt.value, melting ? 1 : 0, 0.7, dt);
        FROST.uThaw.value = damp(FROST.uThaw.value, thawing ? 1 : 0, 0.7, dt);
        FROST.uSea.value = FROST.uMelt.value * MELT_SEA;
        FROST.uAmbient.value.lerp(polarDay ? day : night, 1 - Math.exp(-dt));
        const { dir, color } = optics.sun;
        if (dir) {
            const k = 1 - Math.exp(-dt * 1.1);
            FROST.uSunDir.value.lerp(dir, k).normalize();
            const power = polarDay ? 2.2 : 0.55;
            const c = FROST.uSunCol.value;
            c.r += (color.r * power - c.r) * k;
            c.g += (color.g * power - c.g) * k;
            c.b += (color.b * power - c.b) * k;
        }
    });
    // Следующий вход начинается с текущего состояния, а не с хвоста прошлого
    useEffect(() => {
        FROST.uMelt.value = melting ? 1 : 0;
        FROST.uThaw.value = thawing ? 1 : 0;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}

/** Море. В полном качестве — настоящее зеркало сцены, в лёгком — отражение неба. */
function Sea({ mirror, sky }) {
    const size = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const sea = useMemo(() => {
        const geometry = new THREE.CircleGeometry(470, 64);
        const shader = {
            name: 'ArcticSea',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: seaVertex,
            fragmentShader: seaFragment,
        };
        let mesh;
        if (mirror) {
            mesh = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            mesh.material.defines = { MIRROR: '' };
            // Рябь всё равно размывает отражение: мелкий рельеф там не нужен
            const reflect = mesh.onBeforeRender;
            mesh.onBeforeRender = (...args) => {
                FROST.uDetail.value = 0;
                reflect.apply(mesh, args);
                FROST.uDetail.value = 1;
            };
        } else {
            mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        }
        Object.assign(mesh.material.uniforms, {
            uNoise: { value: noiseTexture() },
            uTime: FROST.uTime,
            uMelt: FROST.uMelt,
            uSunDir: FROST.uSunDir,
            uSunCol: FROST.uSunCol,
            uAmbient: FROST.uAmbient,
            uHorizon: { value: new THREE.Color(sky.horizon) },
            uZenith: { value: new THREE.Color(sky.top) },
            ...AURORA,
            uFog: { value: new THREE.Color() },
            uFogRange: { value: new THREE.Vector2(40, 400) },
        });
        mesh.material.transparent = true;
        mesh.rotation.x = -Math.PI / 2;
        mesh.raycast = () => null;
        // Первой среди прозрачных: снег и дым рисуются поверх воды
        mesh.renderOrder = -1;
        return mesh;
    }, [mirror]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => () => {
        sea.geometry.dispose();
        if (sea.dispose) sea.dispose();
        else sea.material.dispose();
    }, [sea]);

    useEffect(() => {
        if (!mirror) return;
        const k = Math.min(dpr, 2) * 0.5;
        sea.getRenderTarget().setSize(Math.max(64, Math.round(size.width * k)), Math.max(64, Math.round(size.height * k)));
    }, [sea, mirror, size, dpr]);

    const tint = useMemo(() => new THREE.Color(), []);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const k = 1 - Math.exp(-dt * 1.1);
        const u = sea.material.uniforms;
        u.uHorizon.value.lerp(tint.set(sky.horizon), k);
        u.uZenith.value.lerp(tint.set(sky.top), k);
        const { fog } = state.scene;
        if (fog) {
            u.uFog.value.copy(fog.color);
            u.uFogRange.value.set(fog.near, fog.far);
        }
        sea.position.y = FROST.uSea.value;
    });
    return <primitive object={sea} />;
}

/**
 * Сияние. Считать его лучом в каждой точке экрана стоило половины кадра, а
 * в зеркале моря — ещё раз. Но течёт оно медленно, поэтому рисуется в
 * небольшую панораму неба, по полоске за кадр; небо и вода берут готовое и
 * плавно переходят от прошлой панорамы к новой.
 */
function Curtains({ power, low }) {
    const gl = useThree((s) => s.gl);
    const ref = useRef();
    const rig = useMemo(() => {
        const [w, h] = low ? [768, 192] : [1536, 320];
        // Три панорамы: две показываются, третья в это время дорисовывается
        const maps = [0, 1, 2].map(() => {
            const map = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
            map.texture.wrapS = THREE.RepeatWrapping;
            map.scissorTest = true;
            return map;
        });
        const painter = new THREE.ShaderMaterial({
            vertexShader: quadVertex,
            fragmentShader: curtainFragment,
            defines: { STEPS: low ? 32 : 64 },
            uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 } },
            depthTest: false,
            depthWrite: false,
        });
        const sky = new THREE.ShaderMaterial({
            vertexShader: skyDomeVertex,
            fragmentShader: auroraSkyFragment,
            uniforms: AURORA,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        return { maps, painter, sky, quad: new FullScreenQuad(painter), w, h, strip: 0, ready: 0 };
    }, [low]);
    useEffect(() => () => {
        rig.maps.forEach((m) => m.dispose());
        rig.painter.dispose();
        rig.sky.dispose();
        rig.quad.dispose();
    }, [rig]);

    const strips = low ? 12 : 8;
    const paint = (map, from, count) => {
        const width = Math.ceil(rig.w / strips);
        map.scissor.set(from * width, 0, width * count, rig.h);
        const before = gl.getRenderTarget();
        gl.setRenderTarget(map);
        rig.quad.render(gl);
        gl.setRenderTarget(before);
    };

    useFrame((_, delta) => {
        const u = AURORA.uPower;
        u.value = damp(u.value, power, 0.9, Math.min(delta, 0.1));
        ref.current.visible = u.value > 0.004;
        if (!ref.current.visible && power === 0) return;
        const { maps, painter } = rig;
        if (!rig.ready) {
            // Первый кадр — сразу целиком, иначе небо собиралось бы полосами
            painter.uniforms.uTime.value = FROST.uTime.value;
            maps.forEach((m) => paint(m, 0, strips));
            rig.ready = 1;
        }
        if (rig.strip === 0) painter.uniforms.uTime.value = FROST.uTime.value;
        paint(maps[2], rig.strip, 1);
        rig.strip += 1;
        AURORA.uAuroraMix.value = rig.strip / strips;
        AURORA.uAuroraA.value = maps[0].texture;
        AURORA.uAuroraB.value = maps[1].texture;
        if (rig.strip === strips) {
            rig.strip = 0;
            maps.push(maps.shift());
            // Новая пара начинается ровно с той картинки, что сейчас на экране
            AURORA.uAuroraMix.value = 0;
            AURORA.uAuroraA.value = maps[0].texture;
            AURORA.uAuroraB.value = maps[1].texture;
        }
    });
    return (
        <mesh ref={ref} material={rig.sky} frustumCulled={false} renderOrder={-9} raycast={() => null}>
            <sphereGeometry args={[510, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
    );
}

/** Ледник отступает: фронт уходит назад и оседает. */
function Glacier({ material, low }) {
    const ref = useRef();
    const geometry = useMemo(() => (low ? glacierGeometry(210, 64) : glacierGeometry(380, 104)), [low]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    useFrame(() => {
        const m = FROST.uMelt.value;
        ref.current.position.z = -MELT_BACK * m;
        ref.current.scale.y = 1 - 0.36 * m;
    });
    return <mesh ref={ref} geometry={geometry} material={material} receiveShadow raycast={() => null} />;
}

/** Отёл: от тающего фронта раз в несколько секунд откалывается глыба. */
function Calving({ on, geometry, material }) {
    const ref = useRef();
    const splash = useRef();
    const drops = useMemo(() => {
        const rand = seededRandom(0xca1f);
        return Array.from({ length: 160 }, () => {
            const a = rand() * Math.PI * 2;
            const out = 1 + rand() * 4;
            return [Math.cos(a) * out, 3.5 + rand() * 6.5, Math.sin(a) * out];
        });
    }, []);
    const positions = useMemo(() => new Float32Array(drops.length * 3), [drops]);
    const run = useRef({ t: 0, x: 4 });
    useFrame((_, delta) => {
        const berg = ref.current;
        const pts = splash.current;
        const r = run.current;
        if (!on) {
            berg.visible = false;
            pts.visible = false;
            r.t = 0;
            return;
        }
        r.t += Math.min(delta, 0.1);
        if (r.t > 9) {
            r.t = 0;
            r.x = -8 + ((r.x + 8 + 17.3) % 46);
        }
        const z = glacierFront(r.x) - MELT_BACK + 1.4;
        const fall = Math.max(0, r.t - 1.5);
        const y = 3.4 - 4.9 * fall * fall;
        const hit = Math.sqrt((3.4 - FROST.uSea.value) / 4.9);
        const after = fall - hit;
        berg.visible = r.t > 0.4;
        berg.rotation.set(Math.min(fall, 1.6) * 0.9, r.x, Math.min(fall, 1.6) * 0.35);
        // После падения глыба ныряет, всплывает и качается
        berg.position.set(r.x, after < 0 ? y : FROST.uSea.value - Math.exp(-after * 0.8) * Math.cos(after * 2.2) * 1.5, z + Math.min(Math.max(after, 0), 5) * 0.7);
        berg.scale.setScalar(1.7 * Math.min(1, (r.t - 0.4) * 2) * Math.min(1, (9 - r.t) * 0.8));
        pts.visible = after > 0 && after < 2.4;
        if (pts.visible) {
            drops.forEach(([vx, vy, vz], i) => {
                positions[i * 3] = r.x + vx * after;
                positions[i * 3 + 1] = Math.max(FROST.uSea.value - 0.3, FROST.uSea.value + vy * after - 4.9 * after * after);
                positions[i * 3 + 2] = z + 1 + vz * after;
            });
            pts.geometry.attributes.position.needsUpdate = true;
            pts.material.opacity = 0.75 * (1 - after / 2.4);
        }
    });
    return (
        <>
            <mesh ref={ref} geometry={geometry} material={material} visible={false} castShadow raycast={() => null} />
            <points ref={splash} visible={false} frustumCulled={false} raycast={() => null}>
                <bufferGeometry>
                    <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                </bufferGeometry>
                <pointsMaterial color="#dcecf6" size={0.28} transparent depthWrite={false} />
            </points>
        </>
    );
}

/** Посёлок: дома на каменных цоколях, церковь, фонари, сушилки для рыбы, лодки. */
function Village({ thawing, polarDay, low }) {
    const paint = useVertexMaterial({ roughness: 0.7 });
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0b1016', roughness: 0.08, emissive: '#ffa648', emissiveIntensity: 0 }), []);
    const geo = useMemo(() => {
        const slope = Math.atan2(0.62, 0.72);
        const roofLen = Math.hypot(0.62, 0.72) + 0.16;
        const slab = (side, thick, color, lift, grow) => ({
            geo: new THREE.BoxGeometry(2.2 + grow, thick, roofLen + grow),
            color,
            rot: [side * slope, 0, 0],
            pos: [0, 0.35 + 1.0 + 0.31 + lift, side * 0.38],
        });
        const frame = (x, y, z, turn = 0) => ({ geo: new THREE.BoxGeometry(0.4, 0.44, 0.05), color: '#e9ecee', pos: [x, y, z], rot: [0, turn, 0] });
        const pane = (x, y, z, turn = 0) => ({ geo: new THREE.BoxGeometry(0.29, 0.33, 0.06), pos: [x, y, z], rot: [0, turn, 0] });
        const walls = gableGeometry(2, 1.44, 1.0, 1.62).translate(0, 0.35, 0);
        const details = mergeParts([
            slab(1, 0.05, '#23262b', 0.02, 0), slab(-1, 0.05, '#23262b', 0.02, 0),
            slab(1, 0.09, '#e6edf5', 0.085, -0.07), slab(-1, 0.09, '#e6edf5', 0.085, -0.07),
            frame(-0.55, 0.92, 0.73), frame(0.15, 0.92, 0.73), frame(1.01, 0.95, 0, Math.PI / 2), frame(-0.5, 0.92, -0.73),
            { geo: new THREE.BoxGeometry(0.36, 0.74, 0.05), color: '#e3e0d8', pos: [0.72, 0.74, 0.73] },
            { geo: new THREE.BoxGeometry(0.7, 0.07, 0.5), color: '#5b4a3b', pos: [0.72, 0.33, 0.95] },
            { geo: new THREE.BoxGeometry(0.7, 0.07, 0.28), color: '#5b4a3b', pos: [0.72, 0.14, 1.3] },
            { geo: new THREE.BoxGeometry(0.2, 0.62, 0.2), color: '#4b3a34', pos: [-0.5, 1.95, -0.15] },
            // Каменный цоколь уходит в склон: на мерзлоте дом стоит на скале
            { geo: new THREE.BoxGeometry(1.9, 1.5, 1.34), color: '#4a4744', pos: [0, -0.4, 0], shade: [0.5, 1] },
        ]);
        const panes = mergeParts([pane(-0.55, 0.92, 0.735), pane(0.15, 0.92, 0.735), pane(1.015, 0.95, 0, Math.PI / 2), pane(-0.5, 0.92, -0.735)]);
        const church = mergeParts([
            { geo: gableGeometry(3.4, 1.8, 1.5, 2.6), color: '#9b2318' },
            { geo: new THREE.BoxGeometry(3.6, 0.08, 1.5), color: '#e6edf5', rot: [0.88, 0, 0], pos: [0, 2.1, 0.52] },
            { geo: new THREE.BoxGeometry(3.6, 0.08, 1.5), color: '#e6edf5', rot: [-0.88, 0, 0], pos: [0, 2.1, -0.52] },
            { geo: new THREE.BoxGeometry(1.1, 3.4, 1.1), color: '#9b2318', pos: [1.9, 1.7, 0] },
            { geo: new THREE.ConeGeometry(0.86, 1.9, 4), color: '#20242a', rot: [0, Math.PI / 4, 0], pos: [1.9, 4.35, 0] },
            { geo: new THREE.BoxGeometry(0.05, 0.7, 0.05), color: '#d9c27a', pos: [1.9, 5.6, 0] },
            { geo: new THREE.BoxGeometry(0.05, 0.05, 0.34), color: '#d9c27a', pos: [1.9, 5.7, 0] },
            ...[-1, -0.2, 0.6].map((x) => ({ geo: new THREE.BoxGeometry(0.36, 0.8, 0.05), color: '#e9ecee', pos: [x, 0.95, 0.91] })),
            { geo: new THREE.BoxGeometry(4.2, 1.6, 2), color: '#34302d', pos: [0.3, -0.8, 0] },
        ]);
        const churchPanes = mergeParts([-1, -0.2, 0.6].map((x) => ({ geo: new THREE.BoxGeometry(0.24, 0.66, 0.06), pos: [x, 0.95, 0.915] })));
        const pole = mergeParts([
            { geo: new THREE.CylinderGeometry(0.035, 0.05, 2.6, 6), color: '#4a4038', pos: [0, 1.1, 0] },
            { geo: new THREE.BoxGeometry(0.42, 0.04, 0.04), color: '#4a4038', pos: [0.18, 2.36, 0] },
        ]);
        const rack = mergeParts([
            ...[-1.2, 0, 1.2].flatMap((x) => [-1, 1].map((s) => ({ geo: new THREE.CylinderGeometry(0.03, 0.04, 1.8, 5), color: '#6a5a4a', rot: [s * 0.42, 0, 0], pos: [x, 0.7, -s * 0.34] }))),
            ...[0.95, 1.4].map((y) => ({ geo: new THREE.CylinderGeometry(0.025, 0.025, 2.7, 5), color: '#6a5a4a', rot: [0, 0, Math.PI / 2], pos: [0, y, 0] })),
            ...Array.from({ length: 12 }, (_, i) => ({ geo: new THREE.BoxGeometry(0.09, 0.42, 0.03), color: '#a08468', pos: [-1.15 + i * 0.21, 0.72 + (i % 2) * 0.45, 0] })),
        ]);
        const hull = hullGeometry();
        const boat = mergeParts([
            { geo: hull, color: '#dfe5ea', shade: [0.35, 1.05] },
            { geo: new THREE.BoxGeometry(2.3, 0.04, 0.72), color: '#7a5f45', pos: [-0.1, 0.24, 0] },
            { geo: new THREE.BoxGeometry(0.85, 0.75, 0.62), color: '#c23b22', pos: [-0.35, 0.68, 0] },
            { geo: new THREE.BoxGeometry(0.95, 0.06, 0.72), color: '#eef1f4', pos: [-0.35, 1.08, 0] },
            { geo: new THREE.CylinderGeometry(0.02, 0.03, 1.5, 5), color: '#565b60', pos: [-0.35, 1.8, 0] },
        ]);
        return { walls, details, panes, church, churchPanes, pole, rack, boat };
    }, []);
    const plain = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.62 }), []);

    const items = useMemo(() => {
        const rand = seededRandom(0xbeef);
        const at = (x, z, r, extra = {}) => ({
            p: [x, landHeight(x, z), z], r, tilt: [0, 0], tilt2: [(rand() - 0.5) * 0.4, (rand() - 0.5) * 0.36], d: rand(), c: '#ffffff', ...extra,
        });
        const small = { s: [0.72, 0.72, 0.72] };
        const houses = HOUSES.map(([x, z, r, c]) => at(x, z, r, { c }));
        return {
            houses,
            white: houses.map((h) => ({ ...h, c: '#ffffff' })),
            church: [at(...CHURCH, { tilt2: [0.07, -0.09] })],
            lamps: LAMPS.map(([x, z]) => at(x, z, 0.4)),
            racks: [at(-16.6, 4.6, 1.0, small), at(-18.8, 7.6, 1.2, small)],
        };
    }, []);

    const bulbs = useMemo(() => new THREE.MeshBasicMaterial({ color: '#000000' }), []);
    const lights = useRef([]);
    const boats = useRef([]);
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        const on = polarDay ? 0 : 1;
        glass.emissiveIntensity = damp(glass.emissiveIntensity, on * 2.6, 1.2, dt);
        const b = glass.emissiveIntensity * 1.6;
        bulbs.color.setRGB(b, b * 0.66, b * 0.32);
        lights.current.forEach((l) => { if (l) l.intensity = glass.emissiveIntensity * 5.2; });
        const t = state.clock.elapsedTime;
        boats.current.forEach((g, i) => {
            if (!g) return;
            g.position.y = FROST.uSea.value + 0.12 + Math.sin(t * 0.9 + i * 2) * 0.035;
            g.rotation.x = Math.sin(t * 0.7 + i) * 0.035;
            g.rotation.z = Math.sin(t * 0.55 + i * 1.7) * 0.02;
        });
    });

    const blend = thawing ? 1 : 0;
    const set = { blend, speed: 0.6 };
    return (
        <group>
            <InstancedSet geometry={geo.walls} material={plain} items={items.houses} {...set} />
            <InstancedSet geometry={geo.details} material={paint} items={items.white} {...set} />
            <InstancedSet geometry={geo.panes} material={glass} items={items.white} {...set} castShadow={false} />
            <InstancedSet geometry={geo.church} material={paint} items={items.church} {...set} />
            <InstancedSet geometry={geo.churchPanes} material={glass} items={items.church} {...set} castShadow={false} />
            <InstancedSet geometry={geo.pole} material={paint} items={items.lamps} {...set} />
            <InstancedSet geometry={geo.rack} material={paint} items={items.racks} {...set} />
            {LAMPS.map(([x, z], i) => (
                <group key={x} position={[x + 0.33, landHeight(x, z) + 2.28, z - 0.14]}>
                    <mesh material={bulbs} raycast={() => null}><sphereGeometry args={[0.075, 10, 8]} /></mesh>
                    {/* Каждый источник считается на всей сцене: в лёгком режиме хватит одного */}
                    {(!low || i === 0) && <pointLight ref={(l) => { lights.current[i] = l; }} color="#ffb066" intensity={0} distance={low ? 18 : 11} decay={1.7} />}
                </group>
            ))}
            {[[-9.4, 3.2, 0.5], [-10.6, -3.4, -0.25]].map(([x, z, r], i) => (
                <group key={x} ref={(g) => { boats.current[i] = g; }} position={[x, 0.1, z]} rotation={[0, r, 0]}>
                    <mesh geometry={geo.boat} material={paint} castShadow receiveShadow raycast={() => null} />
                    <mesh material={bulbs} position={[-0.35, 2.58, 0]} raycast={() => null}><sphereGeometry args={[0.05, 8, 6]} /></mesh>
                </group>
            ))}
            {[0, 4, 6].map((i) => {
                const [x, z] = HOUSES[i];
                return (
                    <Particles
                        key={i}
                        mode="rise"
                        count={46}
                        area={[0.3, 6, 0.3]}
                        center={[x - 0.5, landHeight(x, z) + 5.3, z]}
                        size={1.1}
                        speed={0.7}
                        wind={0.55}
                        color={polarDay ? '#d8d4d0' : '#5d6f80'}
                        opacity={0.09}
                        additive={false}
                        seed={30 + i}
                    />
                );
            })}
        </group>
    );
}

export function Arctic() {
    const melting = useReversed('glaciers');
    // Полярный день: солнце кружит над горизонтом, сияние тонет в свете
    const polarDay = useReversed('polarNight');
    const thawing = useReversed('permafrost');
    const hazed = useReversed('starField');
    const low = useStore.getState().quality === 'low';

    const materials = useMemo(() => {
        noiseTexture().anisotropy = low ? 1 : 4;
        FROST.uDetail.value = low ? 0 : 1;
        return {
        land: createFrostMaterial('land', { fine: !low }),
        glacier: createFrostMaterial('glacier', { fine: !low }),
        ice: createFrostMaterial('ice', { fine: !low, bob: 0.018 }),
        berg: createFrostMaterial('ice', { fine: !low, bob: 0.01 }),
        };
    }, [low]);
    useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

    const land = useMemo(() => landGeometry(low ? 130 : 220), [low]);
    const floeGeos = useMemo(() => [1, 2, 3, 4, 5].map(floeGeometry), []);
    const bergGeos = useMemo(() => {
        const detail = low ? 8 : 20;
        return [
            bergGeometry(1, { tall: 1.25, detail }),
            bergGeometry(2, { flat: true, tall: 0.95, detail }),
            bergGeometry(5, { tall: 0.9, detail }),
        ];
    }, [low]);
    useEffect(() => () => [land, ...floeGeos, ...bergGeos].forEach((g) => g.dispose()), [land, floeGeos, bergGeos]);

    const floes = useMemo(() => {
        const rand = seededRandom(0xf10e);
        const sets = floeGeos.map(() => []);
        spreadFloes(low ? 230 : 420).forEach(({ x, z, k }, i) => {
            const t = 0.14 + Math.min(k, 2.4) * 0.4;
            sets[i % sets.length].push({
                p: [x, 0, z], s: [k, t, k], s2: [k * 0.22, t * 0.5, k * 0.18], r: rand() * 6.28, d: rand(),
            });
        });
        return sets;
    }, [floeGeos, low]);
    const bergs = useMemo(() => bergGeos.map((_, shape) => BERGS.filter((b) => b[3] === shape).map(([x, z, k, , r], i) => ({
        p: [x, 0, z], s: [k, k, k], s2: [k * 0.5, k * 0.34, k * 0.5], r, d: (i * 0.37) % 1,
    }))), [bergGeos]);

    const fill = useRef();
    const fillTint = useMemo(() => new THREE.Color(), []);
    useFrame((state, delta) => {
        const light = fill.current;
        const k = 1 - Math.exp(-Math.min(delta, 0.1));
        light.color.lerp(fillTint.set(polarDay ? '#a9c4ea' : (hazed ? '#a08a80' : '#7fe0c4')), k);
        // Сияние дышит, и свет от него тоже
        const breath = 1 + Math.sin(state.clock.elapsedTime * 0.31) * 0.14 + Math.sin(state.clock.elapsedTime * 0.83) * 0.06;
        light.intensity += ((polarDay ? 0.9 : 0.42 * breath) - light.intensity) * k;
    });

    // Море при таянии поднимается, и лёд поднимается вместе с ним
    const afloat = useRef();
    useFrame(() => { if (afloat.current) afloat.current.position.y = FROST.uSea.value; });

    const sky = polarDay
        ? { top: '#4d78b4', horizon: hazed ? '#cda184' : '#f0cfae', bottom: '#8aa0b8', sunColor: '#ffc890', sunDir: [0.42, 0.1, -0.85], sunSize: 1.3, stars: 0, haze: 1.3, moon: 0 }
        : {
            top: '#02040c',
            horizon: hazed ? '#6a4a3a' : '#12233a',
            bottom: '#070a12',
            sunColor: '#5a6a90',
            sunDir: [-0.3, 0.235, -0.9],
            sunSize: 0.5,
            stars: hazed ? 0.08 : 1,
            haze: hazed ? 2.5 : 0.3,
            moon: hazed ? 0.55 : 1,
        };

    return (
        <group>
            <Atmosphere
                sky={sky}
                fog={{ color: polarDay ? (hazed ? '#c09a80' : '#dcc9b8') : (hazed ? '#4a3a34' : '#12233a'), near: 34, far: hazed ? 170 : 430 }}
                sun={{ position: polarDay ? [40, 17, -50] : [-28, 26, -40], color: polarDay ? '#ffcfa0' : '#b8ccff', intensity: polarDay ? 3 : 1.15 }}
                hemi={{ sky: polarDay ? '#b4cdf0' : (hazed ? '#54607a' : '#4a8a94'), ground: polarDay ? '#8a9aaa' : '#16202c', intensity: polarDay ? 1 : 0.5 }}
            />
            {/* Заполняющий свет: ночью — от сияния над головой, днём — от неба за
                спиной. Без него фронт ледника, стоящий против солнца, — плоское пятно */}
            <directionalLight ref={fill} position={[-26, 34, 40]} intensity={0} />
            <Frost melting={melting} thawing={thawing} polarDay={polarDay} />
            <Curtains power={polarDay ? 0 : (hazed ? 0.3 : 1)} low={low} />

            <mesh geometry={land} material={materials.land} receiveShadow raycast={() => null} />
            <Glacier material={materials.glacier} low={low} />
            <Sea mirror={!low} sky={sky} />
            <group ref={afloat}>
                {floeGeos.map((g, i) => (
                    <InstancedSet key={g.uuid} geometry={g} material={materials.ice} items={floes[i]} blend={melting ? 1 : 0} speed={0.5} />
                ))}
                {bergGeos.map((g, i) => (
                    <InstancedSet key={g.uuid} geometry={g} material={materials.berg} items={bergs[i]} blend={melting ? 1 : 0} speed={0.4} />
                ))}
            </group>
            <Calving on={melting} geometry={bergGeos[2]} material={materials.berg} />
            <Village thawing={thawing} polarDay={polarDay} low={low} />

            {/* Метан из оттаявшей мерзлоты */}
            <Particles mode="rise" count={180} area={[18, 6, 20]} center={[-24, 5, -1]} size={0.22} speed={1.2} color="#bfe6c8" amount={thawing ? 1 : 0} opacity={0.5} seed={21} />
            {/* Редкий снег только у камеры: вдали снежинка меньше пикселя и читается шумом */}
            <Particles mode="fall" count={low ? 90 : 160} area={[34, 16, 22]} center={[1, 8, 20]} size={0.075} speed={0.8} wind={1.2} color={polarDay ? '#ffffff' : '#a8c4d8'} amount={melting ? 0.1 : 0.7} opacity={0.4} seed={23} />

            <Marker id="glaciers" position={[13, 10.5, -17]} color="#dff2ff" reverseColor="#6fb6e0" />
            <Marker id="polarNight" position={[-6, 17, -34]} color="#5cffc0" reverseColor="#ffd08a" />
            <Marker id="permafrost" position={[-20.5, 6.6, -1]} color="#c9e6ff" reverseColor="#c08a5a" />
            <Marker id="starField" position={[19, 18, -30]} color="#ffffff" reverseColor="#ffaa66" />
        </group>
    );
}
