import { useEffect } from 'react';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Общие мелочи сцены клетки: расстановка экземпляров и рамка вдоль кривой. */
export const still = () => null;
/** Кадр может прийти через секунду (вкладка спала) — шаг ограничен. */
export const tick = (delta) => Math.min(delta, 0.1);
export const damp = THREE.MathUtils.damp;

const X = new THREE.Vector3(); const Y = new THREE.Vector3(); const Z = new THREE.Vector3(); const M = new THREE.Matrix4();

/**
 * Гладкий шарик с общими вершинами: у готового икосаэдра каждый треугольник
 * держит свои три, и сотни шариков обходятся впятеро дороже.
 */
export function orb(detail) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const ball = mergeVertices(g, 1e-4); g.dispose();
    ball.setAttribute('normal', ball.getAttribute('position').clone());
    return ball;
}

/** Матрица: ось Y тела смотрит вдоль up, ось X — по возможности вдоль ahead. */
export function stand(mesh, i, at, up, ahead, size, squash = 1) {
    Y.set(...up).normalize(); X.set(...ahead); X.addScaledVector(Y, -X.dot(Y));
    if (X.lengthSq() < 1e-6) X.set(Y.y, -Y.x, 0.01);
    X.normalize(); Z.crossVectors(X, Y);
    M.makeBasis(X.multiplyScalar(size), Y.multiplyScalar(size * squash), Z.multiplyScalar(size)).setPosition(at[0], at[1], at[2]);
    mesh.setMatrixAt(i, M);
}

/** Матрица без поворота. */
export function put(mesh, i, x, y, z, sx, sy = sx, sz = sx) {
    M.makeScale(sx, sy, sz).setPosition(x, y, z);
    mesh.setMatrixAt(i, M);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/** Рамка в каждой точке ломаной: t — вперёд, u и v — поперёк, без закрутки. */
export function frames(points, up = [0, 0, 1]) {
    let u = null;
    return points.map((p, i) => {
        const t = unit(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
        const from = u ?? up; u = unit(from.map((c, k) => c - t[k] * dot(from, t)));
        return { p, t, u, v: cross(t, u) };
    });
}

/** Точка и направление на ломаной в доле пути s (0…1). */
export function rideAt(list, s, out) {
    const f = Math.min(0.99999, Math.max(0, s)) * (list.length - 1); const i = Math.floor(f); const k = f - i;
    for (let c = 0; c < 3; c += 1) { out.p[c] = list[i].p[c] + (list[i + 1].p[c] - list[i].p[c]) * k; out.t[c] = list[i].t[c]; out.u[c] = list[i].u[c]; }
    return out;
}

/** Освобождает то, что создал компонент: материалы и геометрии. */
export function useDispose(...things) {
    // eslint-disable-next-line react-hooks/exhaustive-deps -- список и есть зависимости
    useEffect(() => () => things.forEach((t) => t.dispose()), things);
}
