import * as THREE from 'three';
import { mirror } from './mirror';

const FRUSTUM = new THREE.Frustum();
const VIEW = new THREE.Matrix4();
const BALL = new THREE.Sphere();
const TURN = new THREE.Quaternion();
const AT = new THREE.Vector3();

const REFLECT = new THREE.Matrix4();
const WATER = new THREE.Frustum();
const BAND = new THREE.Matrix4();

/** Запас: на столько камера может сдвинуться и повернуться до пересчёта. */
const SHIFT = 0.7;
const ANGLE = 0.035;

/**
 * Отбор того, что в кадре. Набор одинаковых предметов — один вызов, и three
 * проверяет его целиком: на вертикальном экране две трети леса стояли за
 * краями, но вершины считались у всех. Буфер складывается по очереди: сперва
 * то, что видно в зеркале воды, за ним остальное в кадре и, если нужно теням,
 * всё прочее. Каждый проход берёт столько первых, сколько касается его.
 *
 * Всё хранится плотно: matrices по 16 чисел, colors по 3, balls — центр и
 * радиус. Порядок сохраняется, поэтому ближние остаются первыми.
 */
export function createSieve(count) {
    const s = {
        matrices: new Float32Array(count * 16),
        colors: new Float32Array(count * 3),
        balls: new Float32Array(count * 4),
        dirty: true,
        at: new THREE.Vector3(Infinity, 0, 0),
        turn: new THREE.Quaternion(),
        world: new THREE.Matrix4(),
        lens: 0,
        aspect: 0,
        water: null,
        // Сколько первых берут зеркало, кадр и тени
        wet: 0, seen: 0, all: 0,
    };
    const group = new Uint8Array(count);

    /** Зеркало появилось, пропало или ушло с водой дальше запаса. */
    const waterMoved = () => (mirror.y === null || s.water === null ? mirror.y !== s.water : Math.abs(mirror.y - s.water) > SHIFT * 0.4);

    /** Пора ли пересчитать: камера ушла дальше запаса, сменился объектив или сдвинут сам набор. */
    s.stale = (camera, world) => {
        camera.getWorldPosition(AT); camera.getWorldQuaternion(TURN);
        return s.dirty || AT.distanceTo(s.at) > SHIFT || TURN.angleTo(s.turn) > ANGLE || Math.abs(camera.fov - s.lens) > 0.4 || camera.aspect !== s.aspect
            || waterMoved() || !world.equals(s.world);
    };

    /** Переписывает буферы набора. world — место самого набора; rest — хранить и невидимое, оно бросает тень. */
    s.sift = (camera, world, matrices, colors, rest = false) => {
        s.at.copy(AT); s.turn.copy(TURN); s.lens = camera.fov; s.aspect = camera.aspect; s.water = mirror.y; s.world.copy(world); s.dirty = false;
        VIEW.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
        const wet = mirror.y !== null;
        if (wet) {
            // Видно в зеркале то, чьё отражение попадает в полосу воды
            const [x0, y0, x1, y1] = mirror.band; const w = Math.max(1e-3, x1 - x0); const h = Math.max(1e-3, y1 - y0);
            BAND.set(2 / w, 0, 0, -(x1 + x0) / w, 0, 2 / h, 0, -(y1 + y0) / h, 0, 0, 1, 0, 0, 0, 0, 1);
            REFLECT.makeScale(1, -1, 1).setPosition(0, 2 * mirror.y, 0).premultiply(VIEW).premultiply(BAND).multiply(world);
            WATER.setFromProjectionMatrix(REFLECT);
        }
        FRUSTUM.setFromProjectionMatrix(VIEW.multiply(world));
        // Шары — в координатах набора: туда же переводим глаз и запас
        const eye = AT.applyMatrix4(REFLECT.copy(world).invert());
        const shift = SHIFT / Math.max(1e-4, world.getMaxScaleOnAxis());
        for (let i = 0; i < count; i += 1) {
            const b = i * 4;
            group[i] = 3;
            if (s.balls[b + 3] <= 0.001) continue;
            BALL.center.set(s.balls[b], s.balls[b + 1], s.balls[b + 2]);
            BALL.radius = s.balls[b + 3] + shift + BALL.center.distanceTo(eye) * ANGLE * 1.4;
            if (wet && WATER.intersectsSphere(BALL)) group[i] = 0;
            else if (FRUSTUM.intersectsSphere(BALL)) group[i] = 1;
            else if (rest) group[i] = 2;
        }
        let n = 0; const ends = [0, 0, 0];
        for (let g = 0; g < 3; g += 1) {
            for (let i = 0; i < count; i += 1) {
                if (group[i] !== g) continue;
                matrices.set(s.matrices.subarray(i * 16, i * 16 + 16), n * 16);
                colors.set(s.colors.subarray(i * 3, i * 3 + 3), n * 3);
                n += 1;
            }
            ends[g] = n;
        }
        [s.wet, s.seen, s.all] = ends;
    };
    return s;
}
