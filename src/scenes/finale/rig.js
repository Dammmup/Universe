import * as THREE from 'three';
import { WORLDS } from '../../data/finalePlan';

const V = () => new THREE.Vector3();

/** Ни один мир не стоит на переломе «ближний — дальний»: все подписи видны. */
const START = -Math.PI / WORLDS.length;

/** Общее состояние кадра: его пишет Conductor, читают шары, нить и ядро. */
export function makeRig(lay) {
    return {
        lay, k: 1, spin: START, center: V(), at: WORLDS.map(V), size: new Float32Array(WORLDS.length), near: new Float32Array(WORLDS.length),
        pull: new Float32Array(WORLDS.length), hit: new Float32Array(WORLDS.length), born: new Float32Array(WORLDS.length),
        // hush — остальные притихли, пока один на первом плане; grown — докуда выросла нить
        hush: 0, grown: 0, dawn: 0, pulse: -1, flash: -1, blaze: 0, age: 0,
    };
}
