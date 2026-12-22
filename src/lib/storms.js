import * as THREE from 'three';
import { latLonToVec3 } from './geo';

/**
 * Циклоны планеты. size — радиус облачного щита в радианах, dir — вращение
 * (в южном полушарии обратное), eye — ураган с глазом или размашистая
 * депрессия умеренных широт с сухим сектором.
 */
export const STORMS = [
    { lat: 19, lon: -56, size: 0.15, dir: 1, eye: 1 },   // ураган у Антильских островов
    { lat: 56, lon: -28, size: 0.21, dir: 1, eye: 0 },   // исландский минимум
    { lat: -46, lon: -22, size: 0.19, dir: -1, eye: 0 }, // южная Атлантика
].map((s, i) => ({
    // Косинус радиуса — чтобы шейдер отсекал далёкие точки без тригонометрии
    at: new THREE.Vector4(...latLonToVec3(s.lat, s.lon, 1), Math.cos(s.size)),
    form: new THREE.Vector4(s.size, s.dir, s.eye, i * 7.3),
}));
