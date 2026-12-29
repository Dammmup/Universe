import * as THREE from 'three';
import { dressed } from './cityForms';
import { createWatch, sortOut } from './inView';

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** До скольких метров машина стоит полностью; дальше — простая копия. */
export const NEAR = 42;
/** Наборов на вид: полный, простой и эхо для отражения и теней. */
const ROW = 3;

/**
 * Машины города одним парком. shapes — формы видов, plain — их простые копии:
 * для дали, отражения и теней; kinds[i] — вид машины i. sets — что повесить на
 * сцену (FleetSets в StreetLife.jsx). Каждый кадр: aim, park на каждую, show.
 * Кого не видно ни в кадре, ни в воде, ни по тени, тот не рисуется.
 */
export function createFleet(shapes, plain, kinds) {
    const count = shapes.map((_, k) => Math.max(1, kinds.filter((v) => v === k).length));
    const sets = shapes.flatMap((shape, k) => [shape, plain[k], plain[k]].map((form, j) => ({ geometry: dressed(form, count[k], ['aPaint']), count: count[k], echo: j === ROW - 1 })));
    const watch = createWatch();
    const [mask, far] = [new Uint8Array(kinds.length), new Uint8Array(kinds.length)];
    const [place, paint] = [new Float32Array(kinds.length * 16), new Float32Array(kinds.length * 4)];
    let eye = null; let lift = 0;
    return {
        sets,
        /** light — светильник с тенями или null; up — высота, на которую поднята группа парка. */
        aim(camera, light, up = 0) { watch.aim(camera, light); eye = camera.position; lift = up; mask.fill(0); },
        /** Ставит машину i длиной long носом по turn; size — рост от нуля до единицы, glow — четвёртое число краски. */
        park(i, x, y, z, turn, long, color, glow, size = 1) {
            if (size < 0.002) return;
            mask[i] = watch.passes(x, y + lift + 1.2, z, long / 2 + 1.2, 3);
            if (!mask[i]) return;
            far[i] = eye.distanceTo(P.set(x, y + lift, z)) > NEAR ? 1 : 0;
            M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), S.setScalar(size)).toArray(place, i * 16);
            color.toArray(paint, i * 4); paint[i * 4 + 3] = glow;
        },
        show(meshes) {
            sortOut(meshes, mask, {
                show: (i) => meshes[kinds[i] * ROW + far[i]],
                echo: (i) => meshes[kinds[i] * ROW + ROW - 1],
                put: (mesh, slot, i) => {
                    const [to, tone] = [mesh.instanceMatrix.array, mesh.geometry.attributes.aPaint.array];
                    for (let k = 0; k < 16; k += 1) to[slot * 16 + k] = place[i * 16 + k];
                    for (let k = 0; k < 4; k += 1) tone[slot * 4 + k] = paint[i * 4 + k];
                },
            });
        },
        dispose: () => sets.forEach(({ geometry }) => geometry.dispose()),
    };
}
