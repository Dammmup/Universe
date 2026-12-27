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
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
        geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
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

/** Рука или нога: кольца вокруг оси из точек [x, y, z, радиус]. */
export function turnLimb(skin, joints, sides, tone, part) {
    skin(joints.map(([x, y, z, r]) => Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2;
        return [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    })), () => [tone, part]);
}

/** Машина вдоль x, нос к +x. kind: 0 седан, 1 такси, 2 кей-кар, 3 автобус. aGlow > 20 — стоп-сигнал. */
export function carGeometry(kind) {
    const { box, skin, turn, quad, done } = packer();
    const [long, a, roof] = [[4.5, 0.86, 1.42], [4.4, 0.85, 1.72], [3.4, 0.74, 1.76], [10.4, 1.24, 3.1]][kind];
    const h = long / 2;
    const paint = new THREE.Color(1, 1, 1);
    const glass = '#0f1519';
    const N = 16;
    const bus = kind === 3;
    const hood = bus ? 1.2 : 0.86;
    // Кузов: низ, крылья, капот и багажник
    const body = [[-h, 0.72], [-h + 0.12, 0.93], [-h + 0.8, 1], [0, 1], [h - 0.9, 0.98], [h - 0.18, 0.9], [h, 0.66]].map(([x, k]) => ring(x, a * mix(0.86, 1, k), 0.26, 0.26 + (hood - 0.2) * k + 0.06, N, 0.42));
    skin(body, () => [paint]);
    [body[0], body[6]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], 0.55, 0], ...(j ? [q, p, p] : [p, q, q]), paint); }));
    // Кабина: стёкла тёмные, крыша в цвет
    const cab = bus ? [[-h + 0.05, 1], [-h + 0.25, 1], [h - 0.4, 1], [h - 0.05, 0.94]] : [[[-1.75, 0.02], [-1.2, 0.96], [-0.2, 1], [0.35, 0.97], [1.3, 0.02]], [[-2.0, 0.02], [-1.85, 0.94], [-0.3, 1], [0.65, 0.97], [1.45, 0.02]], [[-1.62, 0.02], [-1.55, 0.95], [-0.2, 1], [0.85, 0.97], [1.3, 0.02]]][kind];
    const cabin = cab.map(([x, k]) => ring(x, a * mix(0.94, 0.84, bus ? 0.2 : k), hood - 0.12, mix(hood + 0.04, roof, k), N, 0.36));
    skin(cabin, (j, i) => { const side = Math.sin(((i + 0.5) / N) * Math.PI * 2); return side > 0.93 && (bus || (j > 0 && j < cab.length - 2)) ? [paint] : [glass, bus && side < 0.9 ? 0 : 0]; });
    if (bus) for (let x = -h + 0.6; x < h - 1; x += 1.35) [-1, 1].forEach((s) => quad([x, 1.55, s * a * 0.985], ...(s > 0 ? [[x + 1.15, 1.55, a * 0.985], [x + 1.15, 2.55, a * 0.95], [x, 2.55, a * 0.95]] : [[x, 2.55, -a * 0.95], [x + 1.15, 2.55, -a * 0.95], [x + 1.15, 1.55, -a * 0.985]]), '#ffeccb', 0.6));
    // Лобовое и заднее стёкла автобуса: кабина у него — открытая труба
    if (bus) [cabin[0], cabin[cabin.length - 1]].forEach((r, j) => r.forEach((p, i) => { const q = r[(i + 1) % N]; quad([p[0], (hood + roof) / 2, 0], ...(j ? [q, p, p] : [p, q, q]), glass); }));
    // Стойка между дверями
    if (!bus) [-1, 1].forEach((s) => box(-0.35, hood - 0.02, s * a * 0.9, 0.09, roof - hood - 0.08, 0.05, '#0a0c0e'));
    // Колёса
    const axle = bus ? 3.1 : h - 0.85;
    const wheel = bus ? 0.48 : 0.32;
    [-axle, axle].forEach((x) => [-1, 1].forEach((s) => {
        const rim = [[0.001, 0.13], [wheel * 0.55, 0.13], [wheel * 0.62, 0.1], [wheel, 0.09], [wheel, -0.1]];
        const pts = rim.map(([r, d]) => Array.from({ length: 14 }, (_, i) => { const t = (i / 14) * Math.PI * 2 * s; return [x + Math.cos(t) * r, wheel + Math.sin(t) * r, s * (a - 0.1 + d)]; }));
        skin(pts, (j) => [j < 2 ? '#8b9094' : '#101214']);
    }));
    // Фары, стоп-сигналы, номер
    [-1, 1].forEach((s) => {
        // Огни светят только в свою сторону: коробки сияли бы и сверху
        const [zf, zr, tall] = [s * a * 0.66, s * a * 0.7, bus ? 0.4 : 0.17];
        box(h - 0.12, 0.54, zf, 0.16, 0.19, 0.4, '#23282c');
        quad([h - 0.03, 0.56, zf + 0.17], [h - 0.03, 0.56, zf - 0.17], [h - 0.03, 0.71, zf - 0.17], [h - 0.03, 0.71, zf + 0.17], '#fff3dc', 3.6);
        box(-h + 0.12, 0.6, zr, 0.16, tall + 0.04, 0.32, '#23282c');
        quad([-h + 0.03, 0.62, zr - 0.14], [-h + 0.03, 0.62, zr + 0.14], [-h + 0.03, 0.62 + tall, zr + 0.14], [-h + 0.03, 0.62 + tall, zr - 0.14], '#ff1a0c', 24);
    });
    box(-h - 0.02, 0.5, 0, 0.03, 0.17, 0.36, '#e8e8e0', 0.5);
    if (kind === 1) { box(-0.3, roof - 0.02, 0, 0.2, 0.17, 0.5, '#ffdf8a', 1.3); box(0.95, hood + 0.12, 0.35, 0.02, 0.1, 0.24, '#ff3a1a', 3); }
    if (bus) box(h - 0.03, 2.62, 0, 0.05, 0.3, 1.7, '#ffa63a', 2.4);
    turn(0, 0.12, 0, [[0.001, 0], [a * 0.9, 0], [a * 0.9, 0.16]], 8, () => ['#08090a']);
    return done();
}

/**
 * Пешеход лицом к +x, рост 1. Цвет вершины с синим > 1 — метка: куртку
 * и зонт красит шейдер. aGlow здесь — часть тела: 1 левая нога, 2 правая,
 * 3 куртка, 4 зонт, 5 волосы или кепка.
 */
export function walkerGeometry(umbrella, detail) {
    const { skin, turn, beam, done } = packer();
    const sides = detail ? 9 : 6;
    const trousers = '#1d2026';
    [-1, 1].forEach((s) => {
        const leg = [[0.5, 0.055, 0], [0.27, 0.042, 0.008], [0.05, 0.034, -0.005]];
        turnLimb(skin, leg.map(([y, r, x]) => [x, y, s * 0.052, r]), sides, trousers, s < 0 ? 1 : 2);
        turnLimb(skin, [[-0.02, 0.045, s * 0.052, 0.03], [0.075, 0.03, s * 0.054, 0.026], [0.1, 0.02, s * 0.054, 0.004]], sides, '#0d0e10', s < 0 ? 1 : 2);
    });
    // Пальто: полы, талия, плечи
    const coat = [[0.4, 0.1, 0.125], [0.52, 0.088, 0.11], [0.63, 0.075, 0.1], [0.75, 0.078, 0.118], [0.82, 0.06, 0.1], [0.855, 0.03, 0.04]];
    skin(coat.map(([y, rx, rz]) => Array.from({ length: sides + 2 }, (_, i) => { const t = -(i / (sides + 2)) * Math.PI * 2; return [Math.cos(t) * rx, y, Math.sin(t) * rz]; })), () => ['#ffffff', 3]);
    const hand = umbrella ? [0.13, 0.72, 0.06] : [0.05, 0.46, 0.13];
    [[1, hand], [-1, [0.03, 0.45, -0.14]]].forEach(([s, h]) => {
        turnLimb(skin, [[0, 0.8, s * 0.1, 0.034], [umbrella && s > 0 ? 0.05 : 0, 0.64, s * 0.135, 0.03], [...h, 0.022]], 6, '#ffffff', 3);
    });
    turn(0.012, 0.855, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.056, 0.08], [0.046, 0.12], [0.001, 0.142]], sides, () => ['#d9a582', 0]);
    turn(-0.004, 0.905, 0, [[0.058, 0], [0.066, 0.045], [0.05, 0.088], [0.001, 0.104]], sides, () => ['#ffffff', 5]);
    if (umbrella) {
        beam([0.12, 0.7, 0.05], [0.05, 1.22, 0.02], 0.005, '#c9ccd0', 0);
        // Купол из восьми клиньев: спицы оттягивают край
        const dome = [[0.31, 1.06], [0.24, 1.145], [0.13, 1.195], [0.001, 1.215]].map(([r, y]) => Array.from({ length: 16 }, (_, i) => {
            const t = -(i / 16) * Math.PI * 2;
            const k = i % 2 ? 0.93 : 1;
            return [0.06 + Math.cos(t) * r * k, y + (i % 2 ? r * 0.05 : 0), 0.02 + Math.sin(t) * r * k];
        }));
        skin(dome, () => ['#ffffff', 4]);
    }
    return done();
}

/**
 * Человек в кандуре или абайе, рост 1, лицом к +x. Части те же, что у
 * walkerGeometry: 3 — одежда, 5 — платок, 1 и 2 — ступни.
 */
export function robeGeometry(detail) {
    const { skin, turn, done } = packer();
    const n = detail ? 12 : 7;
    const robe = [[0.03, 0.115, 0.13], [0.2, 0.095, 0.112], [0.45, 0.086, 0.108], [0.62, 0.078, 0.106], [0.76, 0.078, 0.12], [0.82, 0.06, 0.1], [0.855, 0.03, 0.04]];
    skin(robe.map(([y, a, b]) => Array.from({ length: n }, (_, i) => { const t = -(i / n) * Math.PI * 2; return [Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff', 3]);
    [-1, 1].forEach((s) => {
        skin([[0.8, s * 0.1, 0.036, 0], [0.62, s * 0.14, 0.038, 0.01], [0.47, s * 0.145, 0.045, 0.03]].map(([y, z, r, x]) => Array.from({ length: 6 }, (_, i) => { const t = -(i / 6) * Math.PI * 2; return [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; })), () => ['#ffffff', 3]);
        skin([[0.04, 0.03], [0.001, 0.034]].reverse().map(([y, r]) => Array.from({ length: 6 }, (_, i) => { const t = -(i / 6) * Math.PI * 2; return [0.05 + Math.cos(t) * r * 1.8, y, s * 0.05 + Math.sin(t) * r]; })), () => ['#6b4a30', s < 0 ? 1 : 2]);
    });
    turn(0.012, 0.855, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.054, 0.08], [0.046, 0.115], [0.001, 0.135]], n, () => ['#c58d63', 0]);
    // Платок: шапочкой сверху и складками на плечи
    skin([[0.79, 0.1, 0.115, -0.045], [0.86, 0.07, 0.092, -0.03], [0.93, 0.062, 0.074, -0.012], [0.98, 0.056, 0.064, -0.002], [1.005, 0.001, 0.001, 0]].map(([y, a, b, x]) => Array.from({ length: n }, (_, i) => { const t = -(0.95 + (i / (n - 1)) * (Math.PI * 2 - 1.9)); return [x + Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff', 5], false);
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
