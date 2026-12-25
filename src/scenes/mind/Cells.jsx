import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LIFT } from '../../lib/mindNet';
import { DYING, FALLING, GONE, MAX_BEAMS } from '../../lib/mindSim';
import { createAxonMaterial, createNeuronMaterial } from '../../lib/shaders/mind';
import { still, useDispose } from '../cell/kit';
import { dyeOf } from './dye';

const FORMS = 4;
const M = new THREE.Matrix4(); const S = new THREE.Vector3(); const C = new THREE.Color();

/** Поворот нейрона: верхушечный дендрит вдоль up, остальное — как повезёт. */
function poseOf(node) {
    const up = new THREE.Vector3(...node.up);
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), node.spin));
}

/** Одна форма нейрона: все клетки этого вида — один вызов отрисовки. */
function Kind({ geometry, material, nodes, mind, uniforms, named, focus }) {
    const ref = useRef();
    // У каждой формы свой массив света, поэтому геометрия — обёртка над общей
    const own = useMemo(() => {
        const g = new THREE.BufferGeometry();
        ['position', 'normal', 'aSky'].forEach((k) => g.setAttribute(k, geometry.getAttribute(k)));
        g.setIndex(geometry.getIndex());
        g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(nodes.length * 4), 4).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('aDye', new THREE.InstancedBufferAttribute(new Float32Array(nodes.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
        return g;
    }, [geometry, nodes]);
    const dyes = useMemo(() => nodes.map(dyeOf), [nodes]);
    const poses = useMemo(() => nodes.map(poseOf), [nodes]);
    useDispose(own);
    useFrame(() => {
        const mesh = ref.current; if (!mesh) return;
        const { sim } = mind; const P = sim.params; const light = own.getAttribute('aLight'); const dye = own.getAttribute('aDye');
        // Режим перекрашивает сеть в свой цвет, но метки ещё угадываются
        const mood = uniforms.uMood.value * 0.78;
        nodes.forEach((n, k) => {
            const i = n.index; const life = sim.health[i]; const state = sim.state[i];
            const mark = named.has(n.factor); const faded = P.fade * (i % 3 === 0 ? 1 : 0);
            // Умирающий нейрон не сжимается в точку: сереет в полный размер
            const whole = state === DYING || state === FALLING ? 1 : 0.4 + 0.6 * Math.min(1, life * 1.4);
            const size = state === GONE ? 0 : n.size * (mark ? 0.74 : 0.56) * (1 + sim.bump[i] * 0.09) * (1 - faded * 0.5) * whole;
            mesh.setMatrixAt(k, M.compose(sim.pos[i], poses[k], S.setScalar(size)));
            light.setXYZW(k, sim.glow[i] * (1 - faded * 0.8), life, i === focus ? 1 : (mark ? 0.45 : 0), n.hue);
            C.copy(dyes[k]).lerp(sim.color, mood); dye.setXYZ(k, C.r, C.g, C.b);
        });
        mesh.instanceMatrix.needsUpdate = true; light.needsUpdate = true; dye.needsUpdate = true;
    });
    return <instancedMesh ref={ref} args={[own, material, nodes.length]} frustumCulled={false} raycast={still} />;
}

/** Нейроны: факторы — с шипиками на дендритах, остальные проще. */
export function Neurons({ model, net, mind, uniforms, named, focus, low }) {
    const material = useMemo(() => createNeuronMaterial(uniforms, { low }), [uniforms, low]);
    useDispose(material);
    const groups = useMemo(() => {
        const list = [];
        for (let form = 0; form < FORMS; form += 1) {
            const own = net.nodes.filter((n) => n.form === form);
            const fine = low ? [] : own.filter((n) => n.factor); const plain = low ? own : own.filter((n) => !n.factor);
            if (fine.length) list.push({ key: `neuron${form}`, nodes: fine });
            if (plain.length) list.push({ key: `lite${form}`, nodes: plain });
        }
        return list;
    }, [net, low]);
    return groups.map(({ key, nodes }) => <Kind key={key} geometry={model.cells[key]} material={material} nodes={nodes} mind={mind} uniforms={uniforms} named={named} focus={focus} />);
}

/** Аксоны и нити между нейронами: одна трубка, согнутая в шейдере. */
export function Axons({ net, mind, uniforms, low }) {
    const ref = useRef();
    const material = useMemo(() => createAxonMaterial(uniforms), [uniforms]);
    const geometry = useMemo(() => {
        const total = net.edges.length + MAX_BEAMS;
        const tube = new THREE.CylinderGeometry(1, 1, 1, low ? 4 : 6, low ? 12 : 26, true).translate(0, 0.5, 0);
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', tube.getAttribute('position')); g.setIndex(tube.getIndex());
        [['iFrom', 3], ['iTo', 3], ['iMid', 3], ['iLight', 4]].forEach(([k, size]) => g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(total * size), size).setUsage(THREE.DynamicDrawUsage)));
        g.instanceCount = net.edges.length;
        return g;
    }, [net, low]);
    const dyes = useMemo(() => net.edges.map(([a]) => dyeOf(net.nodes[a])), [net]);
    useDispose(material, geometry);
    useFrame(() => {
        const mood = 0.35 + uniforms.uMood.value * 0.55;
        const { sim } = mind; const [from, to, mid, light] = ['iFrom', 'iTo', 'iMid', 'iLight'].map((k) => geometry.getAttribute(k));
        const set = (i, a, b, bend, lift, color, width) => {
            from.setXYZ(i, a.x, a.y, a.z); to.setXYZ(i, b.x, b.y, b.z);
            mid.setXYZ(i, (a.x + b.x) / 2 + bend.x * lift, (a.y + b.y) / 2 + bend.y * lift, (a.z + b.z) / 2 + bend.z * lift);
            light.setXYZW(i, color.r, color.g, color.b, width);
        };
        net.edges.forEach(([a, b], e) => set(e, sim.pos[a], sim.pos[b], net.bends[e], LIFT * sim.pos[a].distanceTo(sim.pos[b]), C.copy(dyes[e]).lerp(sim.color, mood).multiplyScalar(sim.light[e]), 0.0105));
        for (let k = 0; k < sim.beamCount; k += 1) { const b = sim.beams[k]; set(net.edges.length + k, b.a, b.b, b.bend, 1, C.copy(b.color).multiplyScalar(b.k), 0.008); }
        geometry.instanceCount = net.edges.length + sim.beamCount;
        [from, to, mid, light].forEach((x) => { x.needsUpdate = true; });
    });
    return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} raycast={still} />;
}
