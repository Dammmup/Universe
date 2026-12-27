import * as THREE from 'three';
import { frame } from './frame';

/**
 * Зеркало воды. Оно рисует сцену второй раз, поэтому рисует в обрез: только ту
 * полосу кадра, где видна вода, только то, чьё отражение в неё попадает
 * (lib/inView.js), и через кадр.
 */

/** y — высота глади, null — зеркала нет; band — полоса кадра с водой [x0, y0, x1, y1] от −1 до 1. */
export const mirror = { y: null, band: [-1, -1, 1, 1] };

/** Запас полосы: настолько рябь может утащить отражение вбок и вверх. */
const SWAY = [0.14, 0.24];
const VIEW = new THREE.Matrix4();
const CORNERS = Array.from({ length: 4 }, () => new THREE.Vector4());
const CUT = new THREE.Vector4();

/**
 * Где на экране прямоугольник воды box = [x0, x1, z0, z1] на высоте y. Часть
 * его обычно за спиной, так что многоугольник сперва режется по камере.
 */
export function bandOf(camera, box, y, out = []) {
    VIEW.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    [[0, 2], [1, 2], [1, 3], [0, 3]].forEach(([a, b], i) => CORNERS[i].set(box[a], y, box[b], 1).applyMatrix4(VIEW));
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const add = (p) => { const [x, v] = [p.x / p.w, p.y / p.w]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, v); y1 = Math.max(y1, v); };
    const near = 0.05;
    CORNERS.forEach((p, i) => {
        const q = CORNERS[(i + 1) % 4];
        if (p.w > near) add(p);
        if (p.w > near !== q.w > near) add(CUT.lerpVectors(p, q, (near - p.w) / (q.w - p.w)));
    });
    const fit = (v) => Math.min(1, Math.max(-1, v));
    out[0] = fit(x0 - SWAY[0]); out[1] = fit(y0 - SWAY[1]); out[2] = fit(x1 + SWAY[0]); out[3] = fit(y1 + SWAY[1]);
    return out;
}

/**
 * Первые кадры слоя рисуются целиком, дальше тени и зеркало — по очереди.
 * В городе и на природе (outdoors) тени и без воды идут через кадр.
 */
const settled = () => frame.drawn > 4 && mirror.y !== null;
export const shadowTurn = (outdoors = false) => !(settled() || (outdoors && frame.drawn > 4)) || frame.drawn % 2 === 0;
const mirrorTurn = () => !settled() || frame.drawn % 2 === 1;

/**
 * Приучает зеркало к порядку. Пропуск кадра незаметен: отражение хранится
 * вместе со своим ракурсом и привязано к точкам воды. crop — красить только
 * полосу воды; там, где отражение размывают уменьшенные копии, нельзя.
 * Помеченное DRY (lib/optics.js) зеркало не рисует вовсе.
 */
export function easeMirror(mesh, { crop = true } = {}) {
    const paint = mesh.onBeforeRender;
    const target = mesh.getRenderTarget();
    mesh.camera.userData.mirror = true;
    mesh.onBeforeRender = (...args) => {
        if (!mirrorTurn()) return;
        const [x0, y0, x1, y1] = mirror.band;
        if (x1 <= x0 || y1 <= y0) return;
        const { width: w, height: h } = target;
        target.scissorTest = crop;
        if (crop) {
            const left = Math.floor((x0 * 0.5 + 0.5) * w); const low = Math.floor((y0 * 0.5 + 0.5) * h);
            target.scissor.set(left, low, Math.ceil((x1 * 0.5 + 0.5) * w) - left, Math.ceil((y1 * 0.5 + 0.5) * h) - low);
        }
        const hidden = [];
        args[1].traverseVisible((o) => { if (o.userData.dry) hidden.push(o); });
        hidden.forEach((o) => { o.visible = false; });
        try {
            paint.apply(mesh, args);
        } finally {
            hidden.forEach((o) => { o.visible = true; });
        }
    };
    return mesh;
}
