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

/**
 * Наводит обе рамки: frame — что видит камера, water — что отразится в полосе
 * воды. world — место набора, если его точки не мировые. Есть зеркало — true.
 */
function sights(camera, frame, water, world) {
    VIEW.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    const wet = mirror.y !== null;
    if (wet) {
        // Видно в зеркале то, чьё отражение попадает в полосу воды
        const [x0, y0, x1, y1] = mirror.band; const w = Math.max(1e-3, x1 - x0); const h = Math.max(1e-3, y1 - y0);
        BAND.set(2 / w, 0, 0, -(x1 + x0) / w, 0, 2 / h, 0, -(y1 + y0) / h, 0, 0, 1, 0, 0, 0, 0, 1);
        REFLECT.makeScale(1, -1, 1).setPosition(0, 2 * mirror.y, 0).premultiply(VIEW).premultiply(BAND);
        if (world) REFLECT.multiply(world);
        water.setFromProjectionMatrix(REFLECT);
    }
    frame.setFromProjectionMatrix(world ? VIEW.multiply(world) : VIEW);
    return wet;
}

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
        const wet = sights(camera, FRUSTUM, WATER, world);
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

/** Проходы, в которых участвует движущийся предмет: кадр, отражение, тени. */
export const PASS = { frame: 1, water: 2, shade: 4 };

/** Камера за кадр уходит не дальше, метров. */
const DRIFT = 0.4;

/**
 * Отбор для тех, кто ходит и ездит: их проверяем каждый кадр. aim наводит
 * рамки, light — светильник с тенями (null — теней нет); passes(x, y, z, r, tall)
 * — маска PASS для шара радиуса r с серединой в точке и высотой предмета tall:
 * тень вытянута от него прочь от света и кончается у края карты теней.
 */
export function createWatch() {
    const [frame, water] = [new THREE.Frustum(), new THREE.Frustum()];
    const away = new THREE.Vector3(); const ball = new THREE.Sphere();
    let wet = false; let light = null;
    return {
        aim(camera, sun) {
            light = sun;
            wet = sights(camera, frame, water);
            if (!light) return;
            away.copy(light.target.position).sub(light.position).normalize();
            away.divideScalar(Math.max(0.12, -away.y)).setY(0);
        },
        passes(x, y, z, r, tall = r * 2) {
            ball.center.set(x, y, z); ball.radius = r + DRIFT;
            const mask = (frame.intersectsSphere(ball) ? PASS.frame : 0) + (wet && water.intersectsSphere(ball) ? PASS.water : 0);
            if (!light || !light.shadow.getFrustum().intersectsSphere(ball)) return mask;
            if (mask & PASS.frame) return mask + PASS.shade;
            ball.center.addScaledVector(away, tall / 2); ball.radius += (away.length() * tall) / 2;
            return mask + (frame.intersectsSphere(ball) ? PASS.shade : 0);
        },
    };
}

/**
 * Набор для кадра и набор-эхо для отражения и теней: three хранит одно число
 * копий на все проходы, поэтому перед каждым ставим своё. Числа в userData:
 * seen — видно в кадре; wet — отразится, all — отразится или бросит тень.
 */
export const SHOWN = { onBeforeRender(_gl, _scene, camera) { this.count = camera.userData.mirror ? 0 : this.userData.seen; } };
export const ECHOED = {
    onBeforeRender(_gl, _scene, camera) { this.count = camera.userData.mirror ? this.userData.wet : 0; },
    onBeforeShadow() { this.count = this.userData.all; },
};

/** Раздаёт предметы проходам: show(i) и echo(i) отдают набор предмета, put(набор, место, i) кладёт его туда. */
export function sortOut(meshes, mask, { show, echo, put }) {
    meshes.forEach((mesh) => { if (mesh) Object.assign(mesh.userData, { seen: 0, wet: 0, all: 0 }); });
    for (let i = 0; i < mask.length; i += 1) {
        if (mask[i] & PASS.frame) { const mesh = show(i); put(mesh, mesh.userData.seen, i); mesh.userData.seen += 1; }
        if (mask[i] & PASS.water) { const mesh = echo(i); put(mesh, mesh.userData.all, i); mesh.userData.all += 1; mesh.userData.wet += 1; }
    }
    // За отражёнными — те, от кого нужна только тень
    for (let i = 0; i < mask.length; i += 1) {
        if ((mask[i] & (PASS.water | PASS.shade)) !== PASS.shade) continue;
        const mesh = echo(i); put(mesh, mesh.userData.all, i); mesh.userData.all += 1;
    }
    meshes.forEach((mesh) => {
        if (!mesh) return;
        mesh.visible = mesh.userData.seen + mesh.userData.all > 0;
        if (!mesh.visible) return;
        mesh.instanceMatrix.needsUpdate = true;
        Object.values(mesh.geometry.attributes).forEach((a) => { if (a.isInstancedBufferAttribute) a.needsUpdate = true; });
    });
}

/** Светильник, который бросает тени, или null. */
export function shadowLight(scene) {
    let found = null;
    scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow && o.visible) found ??= o; });
    return found;
}
