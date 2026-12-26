import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, ridged } from './noise';
import { seededRandom } from './geo';

/** Формы Арктики: берег с горами, фронт ледника, айсберги, льдины, лодка. */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Береговая линия: тундра лежит левее. */
const shoreX = (z) => -13 + fbm(z * 0.07, 2.3, 3, 71) * 5 - ramp(6, 40, z) * 16;

export function landHeight(x, z) {
    const inland = shoreX(z) - x;
    const n = fbm(x * 0.06, z * 0.06, 4, 51);
    // Берег поднимается от воды пологой террасой с валунными буграми
    let y = -6 + ramp(-5, 1.2, inland) * 6.5
        + ramp(0, 9, inland) * (1.5 + n * 1.1)
        + Math.max(0, inland - 6) * 0.1;
    // Горы: слева за посёлком, в глубине фьорда и дальний мыс справа
    const massif = Math.max(
        ramp(-38, -92, x) * ramp(70, 10, z),
        ramp(-62, -135, z),
        ramp(66, 122, x) * ramp(34, -30, z),
    );
    if (massif > 0) {
        const peaks = ridged(x * 0.0125 + 3.1, z * 0.0125, 5, 77);
        y = Math.max(y, -6 + massif * 6) + massif * (peaks ** 1.7 * 47 + n * 3 - 9);
    }
    return y;
}

/** Сетка гуще у центра: вблизи нужны бугры, в горах хватает крупного шага. */
export function landGeometry(segments) {
    const reach = 210;
    const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const spread = (t) => reach * Math.sign(t) * (0.34 * Math.abs(t) + 0.66 * Math.abs(t) ** 2.4);
    for (let i = 0; i < pos.count; i += 1) {
        const x = spread(pos.getX(i)) - 12;
        const z = spread(pos.getZ(i)) - 18;
        pos.setXYZ(i, x, landHeight(x, z), z);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

/** Где стоит фронт ледника над координатой x. */
export const glacierFront = (x) => -21 + Math.sin(x * 0.055 + 0.6) * 3 + fbm(x * 0.045, 9.1, 3, 13) * 5 - ramp(28, 80, x) * 14;

/**
 * Ледник: отвесный фронт, расколотый на столбы, и поле трещин за ним.
 * aDeep — насколько точка ушла в трещину: там лёд синий.
 */
export function glacierGeometry(nu, nv) {
    const position = new Float32Array((nu + 1) * (nv + 1) * 3);
    const deep = new Float32Array((nu + 1) * (nv + 1));
    const index = [];
    const cliff = 0.46;
    let k = 0;
    for (let j = 0; j <= nv; j += 1) {
        const v = j / nv;
        for (let i = 0; i <= nu; i += 1) {
            const x = mix(-34, 96, i / nu);
            const front = glacierFront(x);
            const height = 7.4 + fbm(x * 0.075, 4.2, 3, 29) * 2.2 + ridged(x * 0.32, 1.7, 2, 8) * 1.5;
            const t = Math.min(1, v / cliff);
            const wallY = mix(-2.5, height, t);
            const lean = fbm(x * 0.1, 7.7, 2, 91) * 0.35;
            // Столбы уходят вверх с наклоном, как их режут трещины
            const across = x * 0.21 + wallY * lean * 0.3 + fbm(x * 0.12, wallY * 0.16, 2, 37) * 0.8;
            const column = ridged(across, wallY * 0.045, 4, 19);
            const chip = fbm(x * 0.85, wallY * 0.7, 3, 63);
            let px = x;
            let py = wallY;
            let pz = front + (column - 0.62) * 5.2 + chip * 0.7 - t * 0.6;
            let d = ramp(0.60, 0.30, column);
            if (v > cliff) {
                const s = (v - cliff) / (1 - cliff);
                const back = s ** 2 * 105;
                const z = pz - back;
                // Трещины идут поперёк течения, а к верховьям смыкаются
                const near = Math.exp(-back * 0.045);
                const crack = ridged(x * 0.09 + 5, back * 0.21 + fbm(x * 0.06, back * 0.05, 2, 5) * 1.4, 3, 41);
                const gap = ramp(0.74, 0.95, crack);
                py = height + back * 0.115 + fbm(x * 0.05, back * 0.05, 3, 6) * back * 0.06
                    + fbm(x * 0.5, back * 0.45, 3, 88) * 1.5 * near - gap * 3.4 * near;
                pz = z;
                px = x;
                d = mix(d * Math.exp(-back * 1.6), 1, gap * near);
            }
            position[k * 3] = px;
            position[k * 3 + 1] = py;
            position[k * 3 + 2] = pz;
            deep[k] = d;
            if (i < nu && j < nv) {
                const a = k;
                const b = k + 1;
                const c = k + nu + 1;
                index.push(a, b, c, b, c + 1, c);
            }
            k += 1;
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aDeep', new THREE.BufferAttribute(deep, 1));
    geo.setIndex(index);
    geo.computeVertexNormals();
    // По этой сетке лист прореживает lib/terrain.js
    geo.userData.sheet = [nu, nv];
    return geo;
}

/**
 * Айсберг: глыба, обколотая плоскостями, поверх — борозды талой воды.
 * tall — остроконечный, flat — столовый, срезанный сверху.
 */
export function bergGeometry(seed, { tall = 1, flat = false, detail = 16 } = {}) {
    let geo = new THREE.IcosahedronGeometry(1, detail);
    geo.deleteAttribute('normal');
    geo.deleteAttribute('uv');
    geo = mergeVertices(geo, 1e-4);
    const rand = seededRandom(seed * 7919);
    const planes = [];
    const sides = flat ? 7 : 11;
    for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2 + rand() * 0.7;
        const up = flat ? (rand() - 0.5) * 0.16 : rand() * 0.95 - 0.1;
        planes.push([new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), 0.62 + rand() * 0.34]);
    }
    if (flat) planes.push([new THREE.Vector3(0.07, 1, 0.04).normalize(), 0.52]);
    else planes.push([new THREE.Vector3(rand() - 0.5, 1, rand() - 0.5).normalize(), 0.9]);
    const pos = geo.attributes.position;
    const dir = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 1) {
        dir.fromBufferAttribute(pos, i).normalize();
        let r = 1.25;
        planes.forEach(([n, d]) => {
            const c = n.dot(dir);
            if (c > 0.05) r = Math.min(r, d / c);
        });
        const u = Math.atan2(dir.z, dir.x);
        const groove = ridged(Math.cos(u) * 2.3 + seed, Math.sin(u) * 2.3 + dir.y * 0.35, 3, seed + 3);
        const rough = fbm(dir.x * 3.1 + seed, dir.y * 3.1 + dir.z * 2.7, 4, seed + 9);
        r *= 1 + rough * 0.13 + (groove - 0.6) * 0.3 * (1 - Math.abs(dir.y));
        let y = dir.y * r * tall;
        // Под водой глыба шире и ровнее
        if (y < 0) y *= 0.55;
        // У ватерлинии волны выедают нишу
        const notch = Math.exp(-(((y - 0.03) / 0.07) ** 2)) * 0.07;
        pos.setXYZ(i, dir.x * r * (1 - notch), y, dir.z * r * (1 - notch));
    }
    geo.computeVertexNormals();
    return geo;
}

/** Льдина: ломаный контур, снежный верх с валиком по краю и подводный выступ. lite — для дальних. */
export function floeGeometry(seed, lite = false) {
    const rand = seededRandom(seed * 104729);
    const corners = 6 + Math.floor(rand() * 3);
    const points = [];
    for (let i = 0; i < corners; i += 1) {
        const a = ((i + rand() * 0.55) / corners) * Math.PI * 2;
        const r = 0.78 + rand() * 0.3;
        points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const rim = [];
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % corners];
        for (let s = 0; s < 4; s += 1) {
            const t = s / 4;
            const j = 1 + (s ? (rand() - 0.5) * 0.07 : 0);
            if (!lite || s % 2 === 0) rim.push([mix(x0, x1, t) * j, mix(y0, y1, t) * j]);
        }
    });
    // [масштаб контура, высота, разрыв нормалей с предыдущим кольцом]
    const rings = lite ? [[0.8, 0.2, 0], [1, 0.19, 0], [1, 0.19, 1], [1.0, -0.05, 0], [1.13, -0.3, 0]] : [
        [0.35, 0.2, 0], [0.7, 0.19, 0], [0.88, 0.2, 0], [0.96, 0.23, 0], [1, 0.19, 0],
        [1, 0.19, 1], [1.015, 0.02, 0], [1.0, -0.05, 0],
        [1.0, -0.05, 1], [1.1, -0.12, 0], [1.13, -0.3, 0], [0.9, -0.62, 0],
    ];
    const n = rim.length;
    const position = [0, 0.2, 0];
    const index = [];
    rings.forEach(([k, y], r) => {
        rim.forEach(([x, z], i) => {
            const wob = r < 4 ? fbm(x * k * 3 + seed, z * k * 3, 2, 5) * 0.05 : 0;
            position.push(x * k, y + wob, z * k);
            const a = 1 + r * n + i;
            const b = 1 + r * n + ((i + 1) % n);
            if (r === 0) index.push(0, b, a);
            else if (!rings[r][2]) index.push(a - n, b - n, a, b - n, b, a);
        });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return geo;
}

/** Корпус рыбацкой лодки: нос острый и приподнят, корма срезана. */
export function hullGeometry() {
    const geo = new THREE.BoxGeometry(2.8, 0.7, 1, 14, 4, 4);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const t = x / 1.4;
        const up = pos.getY(i) / 0.7 + 0.5;
        const beam = (t > 0 ? 1 - t ** 2.6 * 0.94 : 1 - t ** 2 * 0.16) * mix(0.5, 1, up ** 0.6);
        pos.setXYZ(i, x + (t > 0 ? up * t * 0.28 : 0), pos.getY(i) + t * t * 0.2 * up, pos.getZ(i) * beam);
    }
    geo.computeVertexNormals();
    return geo;
}

/** Контур стены гренландского дома с фронтоном. */
export function gableGeometry(width, depth, wall, ridge) {
    const shape = new THREE.Shape();
    shape.moveTo(-depth / 2, 0);
    shape.lineTo(depth / 2, 0);
    shape.lineTo(depth / 2, wall);
    shape.lineTo(0, ridge);
    shape.lineTo(-depth / 2, wall);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geo.translate(0, 0, -width / 2);
    geo.rotateY(Math.PI / 2);
    return geo;
}

// ─── Расстановка ────────────────────────────────────────────────────────────

/** Дома: x, z, поворот, цвет стен. Краски — как в гренландских посёлках. */
export const HOUSES = [
    [-18.5, 1.5, 0.5, '#a3251b'], [-21.5, -2.5, 0.35, '#d99a1c'], [-17.6, -5.2, 0.75, '#1d4f86'],
    [-24.6, 2.6, 0.55, '#2c6b45'], [-25.4, -5.4, 0.3, '#a3251b'], [-21.2, -9.2, 0.6, '#1d4f86'],
    [-28.6, -1.2, 0.45, '#d99a1c'], [-29.6, -8.0, 0.25, '#2c6b45'], [-22.2, 6.4, 0.8, '#8c2a3a'],
    [-27.4, 7.0, 0.6, '#a3251b'], [-33.0, 2.6, 0.5, '#1d4f86'], [-25.6, -12.0, 0.4, '#d99a1c'],
];
export const CHURCH = [-31.6, -4.6, 0.55];
export const LAMPS = [[-19.8, -0.6], [-23.4, -7.2], [-26.8, 0.8], [-20, 4.4]];

/** Айсберги: x, z, размер, форма, поворот. */
export const BERGS = [
    [17, -9, 3.1, 0, 0.4], [31, -14, 4.6, 1, 1.1], [7, -13, 1.5, 2, 2.0], [44, 1, 3.4, 2, 0.2],
    [25, 6, 1.5, 0, 2.6], [-4, -12, 1.2, 1, 0.9], [60, 18, 4.8, 1, 2.2], [36, 26, 2.2, 0, 1.4],
    [52, -22, 5.2, 0, 3.0], [12, -4, 0.9, 1, 1.7], [-8, 58, 4.2, 2, 0.7], [18, 62, 5, 1, 0.1],
];

/** Льдины полями, между ними разводья. Ни одна не лежит на берегу или на соседней. */
export function spreadFloes(count) {
    const rand = seededRandom(0xa1c7);
    const placed = BERGS.map(([x, z, k]) => ({ x, z, k: k * 1.25 }));
    const out = [];
    for (let i = 0; i < count * 16 && out.length < count; i += 1) {
        // Ближе к камере сетка гуще, чтобы хватило и мелкой крошки
        const x = -14 + rand() * 92;
        const z = -17 + rand() * 66;
        const k = 0.2 + rand() ** 3 * 3.2;
        // Лёд держится полями, между ними — разводья
        const field = fbm(x * 0.055 + 3, z * 0.055, 3, 17);
        if (field < -0.2 + k * 0.03 || landHeight(x, z) > -1.6 || landHeight(x - k, z) > -1.2 || z < glacierFront(x) + 3.5 + k) continue;
        if (Math.hypot(x - 2, z - 33) < 5 + k) continue;
        if (placed.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < ((p.k + k) * 0.94) ** 2)) continue;
        const it = { x, z, k };
        placed.push(it);
        out.push(it);
    }
    return out;
}
