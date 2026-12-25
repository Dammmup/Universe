import * as THREE from 'three';
import { MIND_SYSTEMS, systemOfFactor } from '../../data/mind';

/**
 * Цвет метки. В лаборатории соседние нейроны красят в случайные цвета, чтобы
 * различить их отростки (метод Brainbow). Здесь так же; у подписанных
 * факторов цвет значащий — цвет их системы.
 */
const DYES = ['#4fd8ff', '#ff9d5c', '#b98cff', '#6dffb0', '#ff6f9f', '#ffe07a', '#6f9bff'].map((c) => new THREE.Color(c));
export function dyeOf(node) {
    const own = node.factor && MIND_SYSTEMS.find((x) => x.id === systemOfFactor(node.factor))?.color;
    return own ? new THREE.Color(own) : node.factor ? new THREE.Color('#ffffff') : DYES[Math.floor(node.hue * DYES.length)].clone().lerp(new THREE.Color('#7f8fb8'), 0.35);
}
