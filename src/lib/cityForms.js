import * as THREE from 'three';

/**
 * Общее для городов: сборщик форм, машины, пешеходы, движение полос.
 * Единица — метр. Чем город отличается, лежит в его собственном файле форм.
 */
export const mix = (a, b, t) => a + (b - a) * t;
export const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Точка дома, повёрнутого на turn: a — вдоль фасада, b — к улице. */
export const toWorld = ({ x, z, turn }, [a, y, b]) => [x + a * Math.cos(turn) + b * Math.sin(turn), y, z - a * Math.sin(turn) + b * Math.cos(turn)];

// ─── Сборщик: положение, нормаль, цвет и свечение вершин ────────────────────

/** Тоньше миллиметра грани не видно: полюс диска, четырёхугольник со сложенным углом. */
const THIN = 0.0012;
/** Номера граней, у которых есть площадь. */
function solidFaces(p) {
    const out = [];
    for (let i = 0; i < p.length; i += 9) {
        const [ux, uy, uz, vx, vy, vz] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2], p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
        const long = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
        if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > THIN * long) out.push(i / 9);
    }
    return out;
}

/** glow — во сколько раз вершина ярче своего цвета; меньше нуля — мигает. */
export function packer() {
    const [position, normal, color, glow] = [[], [], [], []];
    const c = new THREE.Color();
    const tone = (v) => (v?.isColor ? v : c.set(v).clone());
    const vert = (p, n, k, g) => { position.push(...p); normal.push(...n); color.push(k.r, k.g, k.b); glow.push(g); };
    const quad = (a, b, d, e, col, g = 0) => {
        const k = tone(col);
        // По диагоналям: нормаль верна и там, где две вершины совпали
        const [u, v] = [[d[0] - a[0], d[1] - a[1], d[2] - a[2]], [e[0] - b[0], e[1] - b[1], e[2] - b[2]]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n) || 1;
        const m = n.map((q) => q / l);
        [a, b, d, a, d, e].forEach((p) => vert(p, m, k, g));
    };
    const box = (x, y, z, w, h, d, col, g = 0) => {
        const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
        quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, g);
        quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, g);
        quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, g);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, g);
        quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, g);
        quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, g);
    };
    /** Балка между двумя точками. */
    const beam = (a, b, r, col, g = 0) => {
        const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
        const side = new THREE.Vector3(-dir.z, 0, dir.x);
        if (side.length() < 0.01) side.set(1, 0, 0);
        side.normalize();
        const up = side.clone().cross(dir);
        const at = (p, i, s, t) => p[i] + (side.getComponent(i) * s + up.getComponent(i) * t) * r;
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        ring.forEach(([s, t], i) => {
            const [s2, t2] = ring[(i + 1) % 4];
            const P = (p, u, v) => [0, 1, 2].map((q) => at(p, q, u, v));
            quad(P(a, s2, t2), P(a, s, t), P(b, s, t), P(b, s2, t2), col, g);
        });
        // У толстой балки виден торец
        if (r > 0.12) [[a, [0, 1, 2, 3]], [b, [3, 2, 1, 0]]].forEach(([p, order]) => quad(...order.map((i) => [0, 1, 2].map((q) => at(p, q, ...ring[i]))), col, g));
    };
    /**
     * Обшивка по кольцам: rings[j] — точки сечения. Нормали гладкие.
     * paint(j, i) → [цвет, свечение].
     */
    const skin = (rings, paint, closed = true) => {
        const n = rings[0].length;
        const nor = rings.map((ring, j) => ring.map((p, i) => {
            const before = rings[Math.max(0, j - 1)][i];
            const after = rings[Math.min(rings.length - 1, j + 1)][i];
            const left = closed ? ring[(i + n - 1) % n] : ring[Math.max(0, i - 1)];
            const right = closed ? ring[(i + 1) % n] : ring[Math.min(n - 1, i + 1)];
            const [u, v] = [[0, 1, 2].map((k) => right[k] - left[k]), [0, 1, 2].map((k) => after[k] - before[k])];
            const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const l = Math.hypot(...m);
            return l > 1e-9 ? m.map((q) => q / l) : [0, 1, 0];
        }));
        for (let j = 0; j < rings.length - 1; j += 1) {
            for (let i = 0; i < (closed ? n : n - 1); i += 1) {
                const i2 = (i + 1) % n;
                const [col, g = 0] = paint(j, i);
                const k = tone(col);
                [[j, i], [j, i2], [j + 1, i2], [j, i], [j + 1, i2], [j + 1, i]].forEach(([a, b]) => vert(rings[a][b], nor[a][b], k, g));
            }
        }
    };
    /** Вращение профиля [радиус, высота] вокруг оси y в точке x, z. */
    const turn = (x, y, z, profile, sides, paint) => skin(profile.map(([r, h]) => Array.from({ length: sides }, (_, i) => {
        const a = -(i / sides) * Math.PI * 2;
        return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
    })), paint);
    const done = () => {
        const kept = solidFaces(position);
        const geo = new THREE.BufferGeometry();
        [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['aGlow', glow, 1]].forEach(([name, list, size]) => {
            const array = new Float32Array(kept.length * 3 * size);
            kept.forEach((face, i) => { for (let k = 0; k < 3 * size; k += 1) array[i * 3 * size + k] = list[face * 3 * size + k]; });
            geo.setAttribute(name, new THREE.BufferAttribute(array, size));
        });
        return geo;
    };
    return { vert, quad, box, beam, skin, turn, done };
}

// ─── Машины и люди ──────────────────────────────────────────────────────────

/** Скруглённое сечение: точки по кругу, полуширина a, от y0 до y1. */
export const ring = (x, a, y0, y1, n, power = 0.32) => Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const e = (v) => Math.sign(v) * Math.abs(v) ** power;
    // Обход такой, чтобы при шаге вдоль +x обшивка смотрела наружу
    return [x, (y0 + y1) / 2 + e(s) * ((y1 - y0) / 2), -e(c) * a];
});

/** Колесо у борта s: диск и шина. plain — семь граней вместо четырнадцати. */
export const wheelRings = (x, s, wheel, a, plain) => (plain ? [[0.001, 0.12], [wheel * 0.6, 0.11], [wheel, 0.09], [wheel, -0.1]] : [[0.001, 0.13], [wheel * 0.55, 0.13], [wheel * 0.62, 0.1], [wheel, 0.09], [wheel, -0.1]])
    .map(([r, d]) => { const n = plain ? 7 : 14; return Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 * s; return [x + Math.cos(t) * r, wheel + Math.sin(t) * r, s * (a - 0.1 + d)]; }); });

/** Рука или нога: кольца вокруг оси из точек [x, y, z, радиус]. */
export function turnLimb(skin, joints, sides, tone, part) {
    skin(joints.map(([x, y, z, r]) => Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2;
        return [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    })), () => [tone, part]);
}

/**
 * Машина вдоль x, нос к +x. kind: 0 седан, 1 такси, 2 кей-кар, 3 автобус. aGlow > 20 — стоп-сигнал.
 * plain — та же машина втрое проще: для дали, теней и отражений.
 */
export function carGeometry(kind, { plain = false } = {}) {
    const { box, skin, turn, quad, done } = packer();
    const [long, a, roof] = [[4.5, 0.86, 1.42], [4.4, 0.85, 1.72], [3.4, 0.74, 1.76], [10.4, 1.24, 3.1]][kind];
    const h = long / 2;
    const paint = new THREE.Color(1, 1, 1);
    const glass = '#0f1519';
    const N = plain ? 8 : 16;
    const bus = kind === 3;
    const hood = bus ? 1.2 : 0.86;
    // Кузов: низ, крылья, капот и багажник
    const body = [[-h, 0.72], [-h + 0.12, 0.93], [-h + 0.8, 1], [0, 1], [h - 0.9, 0.98], [h - 0.18, 0.9], [h, 0.66]].map(([x, k]) => ring(x, a * mix(0.86, 1, k), 0.26, 0.26 + (hood - 0.2) * k + 0.06, N, 0.42));
    skin(body, () => [paint]);
    [body[0], body[6]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], 0.55, 0], ...(j ? [q, p, p] : [p, q, q]), paint); }));
    // Кабина: стёкла тёмные, крыша в цвет
    const cab = bus ? [[-h + 0.05, 1], [-h + 0.25, 1], [h - 0.4, 1], [h - 0.05, 0.94]] : [[[-1.75, 0.02], [-1.2, 0.96], [-0.2, 1], [0.35, 0.97], [1.3, 0.02]], [[-2.0, 0.02], [-1.85, 0.94], [-0.3, 1], [0.65, 0.97], [1.45, 0.02]], [[-1.62, 0.02], [-1.55, 0.95], [-0.2, 1], [0.85, 0.97], [1.3, 0.02]]][kind];
    const cabin = cab.map(([x, k]) => ring(x, a * mix(0.94, 0.84, bus ? 0.2 : k), hood - 0.12, mix(hood + 0.04, roof, k), N, 0.36));
    skin(cabin, (j, i) => { const side = Math.sin(((i + 0.5) / N) * Math.PI * 2); return side > 0.9 && (bus || (j > 0 && j < cab.length - 2)) ? [paint] : [glass, bus && side < 0.9 ? 0 : 0]; });
    if (bus) for (let x = -h + 0.6; x < h - 1; x += 1.35) [-1, 1].forEach((s) => quad([x, 1.55, s * a * 0.985], ...(s > 0 ? [[x + 1.15, 1.55, a * 0.985], [x + 1.15, 2.55, a * 0.95], [x, 2.55, a * 0.95]] : [[x, 2.55, -a * 0.95], [x + 1.15, 2.55, -a * 0.95], [x + 1.15, 1.55, -a * 0.985]]), '#ffeccb', 0.6));
    // Лобовое и заднее стёкла автобуса: кабина у него — открытая труба
    if (bus) [cabin[0], cabin[cabin.length - 1]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], (hood + roof) / 2, 0], ...(j ? [q, p, p] : [p, q, q]), glass); }));
    // Стойка между дверями
    if (!bus) [-1, 1].forEach((s) => box(-0.35, hood - 0.02, s * a * 0.9, 0.09, roof - hood - 0.08, 0.05, '#0a0c0e'));
    // Колёса
    const axle = bus ? 3.1 : h - 0.85;
    const wheel = bus ? 0.48 : 0.32;
    [-axle, axle].forEach((x) => [-1, 1].forEach((s) => {
        skin(wheelRings(x, s, wheel, a, plain), (j) => [j < (plain ? 1 : 2) ? '#8b9094' : '#101214']);
    }));
    // Фары, стоп-сигналы, номер
    [-1, 1].forEach((s) => {
        // Огни светят только в свою сторону: коробки сияли бы и сверху
        const [zf, zr, tall] = [s * a * 0.66, s * a * 0.7, bus ? 0.4 : 0.17];
        if (!plain) box(h - 0.12, 0.54, zf, 0.16, 0.19, 0.4, '#23282c');
        quad([h - 0.03, 0.56, zf + 0.17], [h - 0.03, 0.56, zf - 0.17], [h - 0.03, 0.71, zf - 0.17], [h - 0.03, 0.71, zf + 0.17], '#fff3dc', 3.6);
        if (!plain) box(-h + 0.12, 0.6, zr, 0.16, tall + 0.04, 0.32, '#23282c');
        quad([-h + 0.03, 0.62, zr - 0.14], [-h + 0.03, 0.62, zr + 0.14], [-h + 0.03, 0.62 + tall, zr + 0.14], [-h + 0.03, 0.62 + tall, zr - 0.14], '#ff1a0c', 24);
    });
    box(-h - 0.02, 0.5, 0, 0.03, 0.17, 0.36, '#e8e8e0', 0.5);
    if (kind === 1) { box(-0.3, roof - 0.02, 0, 0.2, 0.17, 0.5, '#ffdf8a', 1.3); box(0.95, hood + 0.12, 0.35, 0.02, 0.1, 0.24, '#ff3a1a', 3); }
    if (bus) box(h - 0.03, 2.62, 0, 0.05, 0.3, 1.7, '#ffa63a', 2.4);
    turn(0, 0.12, 0, [[0.001, 0], [a * 0.9, 0], [a * 0.9, 0.16]], 8, () => ['#08090a']);
    return done();
}

/** Пальма издалека: ствол и веер вай, меньше сотни треугольников. aFrond — как у datePalmGeometry. */
export function farPalmGeometry() {
    const [position, normal, color, frond] = [[], [], [], []];
    const c = new THREE.Color();
    const put = (p, n, tone, f) => { c.set(tone); position.push(...p); normal.push(...n); color.push(c.r, c.g, c.b); frond.push(f); };
    for (let i = 0; i < 4; i += 1) {
        const [a, b] = [(i / 4) * Math.PI * 2, ((i + 1) / 4) * Math.PI * 2];
        const P = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r];
        [P(b, 0.24, 0), P(a, 0.24, 0), P(a, 0.17, 7.4), P(b, 0.24, 0), P(a, 0.17, 7.4), P(b, 0.17, 7.4)].forEach((p) => put(p, [p[0] * 4, 0, p[2] * 4], '#8d7354', 0));
    }
    for (let k = 0; k < 15; k += 1) {
        const a = k * 2.39996;
        const rise = mix(1.2, -0.25, k / 14);
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        const S = (s) => [dx * 3.4 * s * (1 - 0.16 * s), 7.4 + 3.2 * (rise * s * 0.72 - 0.72 * s * s), dz * 3.4 * s * (1 - 0.16 * s)];
        for (let j = 0; j < 3; j += 1) {
            const [p, q] = [S(j / 3), S((j + 1) / 3)];
            const w = [0.18, 0.55, 0.42, 0.03];
            const E = (o, r, s) => [o[0] - dz * r * s, o[1] - r * 0.25, o[2] + dx * r * s];
            [-1, 1].forEach((s) => [p, E(p, w[j], s), E(q, w[j + 1], s), p, E(q, w[j + 1], s), q].forEach((v, m) => put(v, [dz * s * 0.4, 0.85, -dx * s * 0.4], k % 3 ? '#5f7d38' : '#7f9450', m === 0 || m === 3 ? j / 3 : (j + 1) / 3)));
        }
    }
    const geo = new THREE.BufferGeometry();
    [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['aFrond', frond, 1]].forEach(([name, d, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(d, n)));
    return geo;
}

/** Длина машин farCarGeometry по видам. */
export const FAR_LONG = [4.6, 4.7, 4.9, 11.6];
/** Машина издалека: полсотни треугольников. kind: 0 седан, 1 такси, 2 внедорожник, 3 автобус. */
export function farCarGeometry(kind) {
    const { box, quad, turn, done } = packer();
    const [l, w, h, roof] = [[4.6, 1.8, 0.95, 1.45], [4.7, 1.8, 0.95, 1.5], [4.9, 2, 1.1, 1.95], [11.6, 2.5, 1.1, 3.2]][kind];
    const paint = new THREE.Color(1, 1, 1);
    box(0, 0.28, 0, l, h - 0.28, w, paint);
    const bus = kind === 3;
    const [a, b, a2, b2] = bus ? [-l / 2 + 0.1, l / 2 - 0.1, -l / 2 + 0.2, l / 2 - 0.4] : [-l * 0.4, l * 0.26, -l * 0.3, l * 0.08];
    const [z, z2] = [w * 0.46, w * 0.38];
    const glass = '#141c22';
    quad([a, h, z], [b, h, z], [b2, roof, z2], [a2, roof, z2], glass);
    quad([b, h, -z], [a, h, -z], [a2, roof, -z2], [b2, roof, -z2], glass);
    quad([b, h, z], [b, h, -z], [b2, roof, -z2], [b2, roof, z2], glass);
    quad([a, h, -z], [a, h, z], [a2, roof, z2], [a2, roof, -z2], glass);
    quad([a2, roof, z2], [b2, roof, z2], [b2, roof, -z2], [a2, roof, -z2], kind === 1 ? '#b5231c' : paint);
    if (kind === 1) box(-0.2, roof, 0, 0.3, 0.16, 0.7, '#f0d79a');
    [-1, 1].forEach((s) => { [-l * 0.31, l * 0.31].forEach((x) => box(x, 0, s * w * 0.44, 0.66, 0.62, 0.2, '#101214')); quad([-l / 2 - 0.02, 0.6, s * w * 0.36 - 0.2], [-l / 2 - 0.02, 0.6, s * w * 0.36 + 0.2], [-l / 2 - 0.02, 0.82, s * w * 0.36 + 0.2], [-l / 2 - 0.02, 0.82, s * w * 0.36 - 0.2], '#ff1a0c', 24); });
    turn(0, 0.05, 0, [[0.001, 0], [w * 0.5, 0]].reverse(), 6, () => ['#0a0b0c']);
    return done();
}

/** Форма с красками инстансов: своя копия атрибутов, вершины общие. */
export function dressed(geometry, count, names) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(geometry.index);
    Object.entries(geometry.attributes).forEach(([name, a]) => geo.setAttribute(name, a));
    names.forEach((name) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage)));
    return geo;
}

// ─── Движение ───────────────────────────────────────────────────────────────

/**
 * Полоса движения: машины держат дистанцию и встают у стоп-линии.
 * s — путь вдоль полосы, stop — где линия, end — длина.
 */
export function driveLane(lane, dt, green, jam) {
    const { cars, stop, end } = lane;
    const want = jam ? lane.full : lane.usual;
    cars.sort((a, b) => b.s - a.s);
    cars.forEach((car, i) => {
        const lead = cars[i - 1];
        let room = lead ? lead.s - lead.long / 2 - car.long / 2 - car.s - 1.5 : 1e3;
        if (jam) room = Math.min(room, lane.block - car.long / 2 - car.s);
        else if (!green && car.s + car.long / 2 <= stop + 0.6) room = Math.min(room, stop - car.long / 2 - car.s);
        const safe = Math.min(lane.speed, Math.sqrt(Math.max(0, room) * 2 * 3.2));
        const pull = car.v < safe ? 2.6 : 7;
        car.brake = car.v > safe + 0.15 || car.v < 0.4;
        car.v = Math.max(0, car.v + Math.min(pull * dt, Math.abs(safe - car.v)) * Math.sign(safe - car.v));
        car.s += Math.min(car.v * dt, Math.max(0, room));
    });
    // Уехавшие освобождают место новым у въезда
    lane.cars = cars.filter((car) => { if (car.s > end) lane.idle.push(car); return car.s <= end; });
    lane.wait -= dt;
    const tail = lane.cars.reduce((m, car) => Math.min(m, car.s - car.long / 2), 1e3);
    if (lane.cars.length < want && lane.idle.length && lane.wait < 0 && tail > 8) {
        const car = lane.idle.shift();
        car.s = 0;
        car.v = tail > 25 ? lane.speed * 0.8 : 2;
        lane.cars.push(car);
        lane.wait = jam ? 0.4 : 1.2 + (car.seed * 7) % 2.4;
    }
}
