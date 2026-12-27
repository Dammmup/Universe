/**
 * Люди для городов: тела собраны из полей расстояний на общем скелете.
 *
 * Рост — единица, лицом к +x, +y вверх, +z — правая рука. Позу задают суставы
 * (POSES), одежда лежит отдельными телами поверх кожи: у рукава, ворота и
 * подола настоящий край. На вершину пишется:
 *   tint — цвет: rgb множит краску человека (0.5 — как есть), a = 0 — цвет свой;
 *   rig  — чем покрыто (кожа, верх, низ, волосы, своё), нога, рука, голова.
 */
import { ball, clay, noise3, rope, smax, smin } from './sdf.mjs';

export const FIELDS = [['tint', 4], ['rig', 4]];
/** Чем покрыта часть: та же таблица в lib/shaders/people.js. */
export const [SKIN, TOP, LOW, HAIR, OWN] = [0, 0.25, 0.5, 0.75, 1];

const both = (f) => [-1, 1].flatMap(f);
const mix = (a, b, t) => a + (b - a) * t;
const lerp = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const ramp = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const soft = (part, k) => Object.assign(part, { k });
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
const PLAIN = [0.5, 0.5, 0.5, 1];
const own = (c) => [...hex(c), 0];
const mixAll = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

/** Поле по формуле: коробка и функция. */
const field = (lo, hi, d) => ({ lo, hi, d });

// ─── Скелет ─────────────────────────────────────────────────────────────────

const STAND = {
    pelvis: [0, 0.535, 0], waist: [0.002, 0.625, 0], chest: [0, 0.735, 0], neck: [-0.012, 0.832, 0], head: [0.014, 0.931, 0], nod: 0, look: 0,
    shoulder: (s) => [-0.008, 0.797, s * 0.095], elbow: (s) => [-0.022, 0.635, s * 0.129], wrist: (s) => [0.028, 0.488, s * 0.128], palm: (s) => [0.045, 0.43, s * 0.122],
    hip: (s) => [0, 0.512, s * 0.05], knee: (s) => [0.014, 0.285, s * 0.054], ankle: (s) => [-0.012, 0.048, s * 0.056], toe: (s) => [0.092, 0.018, s * 0.068],
};
const pose = (over) => ({ ...STAND, ...over });

const POSES = {
    stand: STAND,
    /** Локти на перилах, таз отведён назад, взгляд вниз на воду. */
    lean: pose({
        pelvis: [-0.13, 0.52, 0], waist: [-0.095, 0.605, 0], chest: [-0.02, 0.695, 0], neck: [0.05, 0.775, 0], head: [0.1, 0.868, 0], nod: -0.1, look: 0.25,
        shoulder: (s) => [0.045, 0.745, s * 0.1], elbow: (s) => [0.1, 0.632, s * 0.135], wrist: (s) => [0.225, 0.645, s * 0.045], palm: (s) => [0.27, 0.632, s * -0.012],
        hip: (s) => [-0.13, 0.5, s * 0.05], knee: (s) => (s > 0 ? [-0.055, 0.285, 0.058] : [-0.12, 0.28, -0.056]), ankle: (s) => (s > 0 ? [-0.1, 0.052, 0.05] : [-0.17, 0.05, -0.06]), toe: (s) => (s > 0 ? [0.0, 0.02, 0.062] : [-0.068, 0.018, -0.078]),
    }),
    /** Одна рука на перилах, другая на бедре, вес на одной ноге. */
    rest: pose({
        pelvis: [0, 0.53, 0.012], chest: [0.004, 0.733, -0.004], head: [0.022, 0.929, -0.006], look: -0.4,
        elbow: (s) => (s > 0 ? [0.075, 0.668, 0.142] : [-0.05, 0.65, -0.155]), wrist: (s) => (s > 0 ? [0.2, 0.665, 0.125] : [0.004, 0.55, -0.112]), palm: (s) => (s > 0 ? [0.255, 0.658, 0.115] : [0.03, 0.535, -0.078]),
        knee: (s) => (s > 0 ? [0.012, 0.285, 0.062] : [0.05, 0.288, -0.056]), ankle: (s) => (s > 0 ? [-0.012, 0.048, 0.056] : [-0.02, 0.05, -0.07]), toe: (s) => (s > 0 ? [0.092, 0.018, 0.07] : [0.075, 0.018, -0.1]),
    }),
    /** Полулёжа на лежаке: таз на нуле, спинка поднята под 45°, одно колено согнуто. */
    recline: pose({
        pelvis: [0, 0.062, 0], waist: [-0.055, 0.105, 0], chest: [-0.135, 0.175, 0], neck: [-0.215, 0.232, 0], head: [-0.262, 0.318, 0], nod: -0.42, look: 0.2,
        shoulder: (s) => [-0.19, 0.205, s * 0.1], elbow: (s) => (s > 0 ? [-0.085, 0.09, 0.15] : [-0.235, 0.33, -0.165]), wrist: (s) => (s > 0 ? [0.02, 0.105, 0.085] : [-0.315, 0.375, -0.06]), palm: (s) => (s > 0 ? [0.05, 0.122, 0.035] : [-0.33, 0.35, -0.02]),
        hip: (s) => [0.015, 0.055, s * 0.05], knee: (s) => (s > 0 ? [0.185, 0.19, 0.062] : [0.245, 0.062, -0.066]), ankle: (s) => (s > 0 ? [0.255, 0.03, 0.055] : [0.475, 0.038, -0.076]), toe: (s) => (s > 0 ? [0.35, 0.012, 0.066] : [0.505, 0.13, -0.092]),
    }),
    /** То же, но с книгой: руки согнуты перед грудью, ноги вытянуты и скрещены. */
    read: pose({
        pelvis: [0, 0.062, 0], waist: [-0.055, 0.105, 0], chest: [-0.135, 0.175, 0], neck: [-0.215, 0.232, 0], head: [-0.25, 0.325, 0], nod: -0.6, look: 0,
        shoulder: (s) => [-0.19, 0.205, s * 0.097], elbow: (s) => [-0.06, 0.135, s * 0.145], wrist: (s) => [0.02, 0.245, s * 0.075], palm: (s) => [0.035, 0.285, s * 0.05],
        hip: (s) => [0.015, 0.055, s * 0.05], knee: (s) => [0.245, s > 0 ? 0.085 : 0.06, s * 0.045], ankle: (s) => [0.475, s > 0 ? 0.095 : 0.035, s > 0 ? -0.02 : 0.02], toe: (s) => [0.52, s > 0 ? 0.185 : 0.125, s > 0 ? -0.03 : 0.035],
    }),
    /** Сидит на бортике: ладони позади, голени свешены в воду. */
    edge: pose({
        pelvis: [0, 0.062, 0], waist: [-0.028, 0.15, 0], chest: [-0.05, 0.262, 0], neck: [-0.055, 0.36, 0], head: [-0.022, 0.458, 0], nod: -0.05, look: 0.5,
        shoulder: (s) => [-0.055, 0.328, s * 0.1], elbow: (s) => [-0.13, 0.17, s * 0.142], wrist: (s) => [-0.135, 0.03, s * 0.15], palm: (s) => [-0.12, 0.008, s * 0.16],
        hip: (s) => [0.01, 0.05, s * 0.052], knee: (s) => [0.235, 0.052, s * 0.068], ankle: (s) => [0.245 + s * 0.03, -0.185, s * 0.07], toe: (s) => [0.34 + s * 0.03, -0.22, s * 0.08],
    }),
    /** Пловец: стоит по грудь в воде, руки разведены по глади. */
    swim: pose({
        nod: 0.12, neck: [-0.012, 0.832, 0], head: [0.03, 0.925, 0],
        elbow: (s) => [0.055, 0.765, s * 0.235], wrist: (s) => [0.165, 0.768, s * 0.285], palm: (s) => [0.225, 0.77, s * 0.27],
    }),
};

// ─── Тело ───────────────────────────────────────────────────────────────────

/** Оси головы: f вперёд, u вверх, z вправо; единица — от подбородка до темени. */
function headAxes(J, size = 0.131) {
    const [c, s] = [Math.cos(J.nod), Math.sin(J.nod)]; const [cy, sy] = [Math.cos(J.look), Math.sin(J.look)];
    const f = [c * cy, s, c * sy]; const u = [-s * cy, c, -s * sy]; const w = [-sy, 0, cy];
    return {
        size,
        put: ([a, b, d]) => [0, 1, 2].map((k) => J.head[k] + (f[k] * a + u[k] * b + w[k] * d) * size),
        back: (p) => { const q = p.map((v, k) => (v - J.head[k]) / size); return [f, u, w].map((e) => e[0] * q[0] + e[1] * q[1] + e[2] * q[2]); },
        /** Поле в осях головы: d(f, u, z) в её единицах. */
        wrap(reach, d) { const r = reach * size; return field(J.head.map((v) => v - r), J.head.map((v) => v + r), (x, y, z) => { const q = this.back([x, y, z]); return d(q[0], q[1], q[2]) * size; }); },
    };
}

const FACE = (() => {
    const parts = [
        soft(ball([-0.06, 0.15, 0], [0.42, 0.35, 0.335]), 0.1),
        soft(ball([0.11, -0.08, 0], [0.265, 0.37, 0.255]), 0.12),
        soft(rope([[-0.03, -0.2, -0.215], [0.13, -0.35, -0.13], [0.255, -0.41, 0], [0.13, -0.35, 0.13], [-0.03, -0.2, 0.215]], 0.082), 0.08),
        soft(ball([0.275, -0.405, 0], [0.075, 0.066, 0.085]), 0.06),
        ...both((s) => [soft(ball([0.215, -0.07, s * 0.175], [0.1, 0.075, 0.085]), 0.08), soft(ball([0.445, -0.135, s * 0.047], [0.04, 0.032, 0.03]), 0.025), soft(ball([-0.03, -0.005, s * 0.335], [0.062, 0.105, 0.022], [0, s * 0.35, -0.12]), 0.02)]),
        soft(rope([[0.315, 0.1, -0.175], [0.36, 0.115, 0], [0.315, 0.1, 0.175]], [0.036, 0.045, 0.036]), 0.06),
        soft(rope([[0.365, 0.075, 0], [0.425, -0.03, 0], [0.478, -0.118, 0]], [[0.034, 0.034], [0.036, 0.036], [0.044, 0.042]]), 0.035),
        soft(rope([[0.345, -0.243, -0.088], [0.395, -0.232, 0], [0.345, -0.243, 0.088]], [0.013, 0.027, 0.013]), 0.03),
        soft(rope([[0.34, -0.268, -0.075], [0.385, -0.283, 0], [0.34, -0.268, 0.075]], [0.012, 0.031, 0.012]), 0.03),
    ];
    const cut = both((s) => [soft(ball([0.415, 0.035, s * 0.14], [0.085, 0.05, 0.082]), 0.045)]);
    cut.push(soft(rope([[0.375, -0.257, -0.085], [0.425, -0.256, 0], [0.375, -0.257, 0.085]], 0.008), 0.014));
    const skull = clay(parts, { k: 0.05, cut, c: 0.03 });
    // Глазные яблоки сидят в глазницах
    const eyes = both((s) => [ball([0.285, 0.036, s * 0.14], 0.07)]);
    return (x, y, z) => Math.min(smin(skull.d(x, y, z), 1e3, 0.01), ...eyes.map((e) => e.d(x, y, z)));
})();

/** Брови, глаза, губы: краски лица. */
function faceTint([f, u, z], { beard = 0, lips = 0.36 } = {}) {
    const a = Math.abs(z); let t = PLAIN;
    if (f < 0.08) return a > 0.31 ? [0.52, 0.44, 0.43, 1] : t;
    t = mixAll(t, [0.52, 0.45, 0.43, 1], ramp(0.12, 0.05, Math.hypot(a - 0.19, u + 0.1)) * 0.6 + ramp(0.07, 0.03, Math.hypot(a, u + 0.13)) * 0.5);
    if (beard) t = mixAll(t, [0.075, 0.055, 0.045, 0], beard * ramp(-0.15, -0.26, u + a * 0.12) * (1 - ramp(0.05, 0.03, Math.hypot(a * 0.45, u + 0.262))));
    t = mixAll(t, [0.5, lips * 0.92, lips, 1], ramp(0.03, 0.016, Math.abs(u + 0.258)) * ramp(0.1, 0.075, a) * ramp(0.32, 0.36, f));
    t = mixAll(t, [0.07, 0.05, 0.04, 0], 0.85 * ramp(0.026, 0.012, Math.abs(u - 0.108 + (a - 0.14) ** 2 * 2.2)) * ramp(0.255, 0.225, a) * ramp(0.035, 0.06, a));
    const e = Math.hypot((a - 0.142) / 0.068, (u - 0.036) / 0.028);
    if (e < 1.25) t = mixAll(t, [0.05, 0.035, 0.03, 0], ramp(1.25, 1.05, e));
    if (e < 1) t = mixAll([0.05, 0.035, 0.03, 0], Math.hypot(a - 0.138, u - 0.036) < 0.027 ? [0.09, 0.055, 0.035, 0] : [0.8, 0.77, 0.73, 0], ramp(1, 0.75, e));
    return t;
}

/** Кисть: ладонь, четыре пальца вместе, большой отдельно. */
function hand(J, s, curl = 0.35) {
    const [w, p] = [J.wrist(s), J.palm(s)]; const d = p.map((v, k) => v - w[k]); const l = Math.hypot(...d); const f = d.map((v) => v / l);
    // Плоскость ладони: боком к телу, если рука висит, вниз — если лежит
    const flat = Math.abs(f[1]) > 0.75 ? [0, 0, 1] : [0, 1, 0]; const across = [f[1] * flat[2] - f[2] * flat[1], f[2] * flat[0] - f[0] * flat[2], f[0] * flat[1] - f[1] * flat[0]];
    const at = (a, b, c) => [0, 1, 2].map((k) => w[k] + f[k] * a + across[k] * b + flat[k] * c); const sign = Math.abs(f[1]) > 0.75 ? 1 : s;
    const parts = [soft(rope([w, at(0.02, 0, 0), at(0.042, 0, 0)], [[0.0145, 0.0125], [0.019, 0.011], [0.021, 0.0105]], flat), 0.012)];
    [-0.0145, -0.005, 0.0045, 0.0135].forEach((b, i) => { const long = [0.034, 0.04, 0.038, 0.03][i]; parts.push(soft(rope([at(0.044, b, 0), at(0.044 + long * 0.55, b * 1.05, -s * curl * 0.008), at(0.044 + long, b, -s * curl * 0.024)], [0.0058, 0.0055, 0.0045]), 0.003)); });
    parts.push(soft(rope([at(0.012, sign * 0.014, 0), at(0.034, sign * 0.029, -s * 0.004), at(0.054, sign * 0.029, -s * 0.009)], [0.0078, 0.0066, 0.005]), 0.008));
    return parts;
}

const limb = (a, b, c, r, flat = [0, 0, 1]) => rope([a, lerp(a, b, 0.5), b, lerp(b, c, 0.35), c], r, flat, 9);
const arm = (J, s, k = 1) => limb(J.shoulder(s), J.elbow(s), J.wrist(s), [0.031, 0.027, 0.0215, 0.0225, 0.0145].map((r) => r * k));
const leg = (J, s, k = 1) => rope([J.hip(s), lerp(J.hip(s), J.knee(s), 0.5), J.knee(s), lerp(J.knee(s), J.ankle(s), 0.35), J.ankle(s)], [0.054, 0.046, 0.0325, 0.034, 0.0195].map((r) => r * k), [0, 0, 1], 10);

/** Туловище: таз, живот, грудная клетка, плечи. fem — уже плечи, шире таз. */
function trunk(J, { fem = false, k = 0 } = {}) {
    const [w, h] = fem ? [0.94, 1.06] : [1, 1];
    return [
        soft(rope([J.pelvis, J.waist, J.chest, lerp(J.chest, J.neck, 0.62)], [[0.09 * h + k, 0.064 + k], [(fem ? 0.071 : 0.08) + k, 0.055 + k], [0.095 * w + k, 0.064 + k], [0.074 * w + k, 0.05 + k]], [1, 0.3, 0], 9), 0.03),
        ...both((s) => [soft(rope([lerp(J.chest, J.neck, 0.86), J.shoulder(s)], [0.03 + k * 0.6, 0.032 + k]), 0.035)]),
        ...(fem ? [soft(ball(J.chest.map((v, i) => v + [0.032, 0.004, 0][i]), [0.038 + k, 0.042 + k, 0.078 + k]), 0.04)] : []),
    ];
}

const foot = (J, s, { shoe = true } = {}) => {
    const [a, t] = [J.ankle(s), J.toe(s)]; const d = t.map((v, k) => v - a[k]); const heel = a.map((v, k) => v - d[k] * 0.28 - (k === 1 ? 0.016 : 0));
    return shoe
        ? [soft(rope([heel, lerp(heel, t, 0.5), t], [[0.023, 0.026], [0.0265, 0.023], [0.0235, 0.0145]], [0, 1, 0], 7), 0.02), soft(rope([a, a.map((v, k) => v - (k === 1 ? 0.014 : 0) + d[k] * 0.12)], [0.0215, 0.025]), 0.02)]
        : [soft(rope([heel, lerp(heel, t, 0.5), t], [[0.0165, 0.019], [0.02, 0.0165], [0.0215, 0.0085]], [0, 1, 0], 7), 0.02), soft(rope([a, a.map((v, k) => v - (k === 1 ? 0.012 : 0) + d[k] * 0.1)], [0.0175, 0.019]), 0.02)];
};

/** Складки ткани: шире на торсе, сборками у сгибов. */
const folds = (force, at = [], scale = 1) => (x, y, z) => {
    let k = 0.35; at.forEach(([p, r]) => { k = Math.max(k, ramp(r, r * 0.3, Math.hypot(x - p[0], y - p[1], z - p[2]))); });
    return (Math.abs(noise3(x * 17 * scale + 3, y * 29 * scale, z * 17 * scale)) - 0.22) * force * k;
};

// ─── Одежда и волосы ────────────────────────────────────────────────────────

const side = (z, w = 0.02) => 0.5 + 0.5 * Math.max(-1, Math.min(1, z / w));
/** Насколько точка принадлежит руке: сравниваем расстояние до руки и до торса. */
function armShare(J, fem) {
    const down = J.pelvis.map((v, k) => v - (J.waist[k] - v) * 0.8);
    const body = clay([...trunk(J, { fem, k: 0.014 }), rope([J.pelvis, down], [[0.108, 0.08], [0.112, 0.082]], [1, 0.3, 0])], { k: 0.03 }); const arms = [-1, 1].map((s) => rope([J.shoulder(s), J.elbow(s), J.wrist(s), J.palm(s)], [0.03, 0.022, 0.015, 0.02]));
    return ([x, y, z]) => { const s = z < 0 ? 0 : 1; const w = ramp(-0.004, 0.02, body.d(x, y, z) - arms[s].d(x, y, z)); return 0.5 + (s ? 0.5 : -0.5) * w; };
}
const wrapSkin = (kind, at) => ({ fields: FIELDS, look: [0.02, 0.02, 0.02, 0.02], at: (p, n) => { const { tint = PLAIN, leg: l = 0.5, arm: a = 0.5, head = 0 } = at(p, n); return { tint, rig: [kind, l, a, head] }; } });

const PIECE = (x, list) => { let i = 0; while (i < list.length - 2 && x > list[i + 1][0]) i += 1; const [a, b] = [list[i], list[i + 1]]; const t = ramp(a[0], b[0], x); return a[1] + (b[1] - a[1]) * t; };
/** Линия роста волос: от затылка к виску и ко лбу. */
const hairline = (f) => PIECE(f, [[-0.3, -0.3], [-0.12, -0.24], [0.0, 0.03], [0.12, 0.08], [0.2, 0.14], [0.3, 0.36]]);
const dome = (r) => ball([-0.06, 0.155, 0], [0.42 + r, 0.35 + r, 0.335 + r]);
const strand = (x, y, z, k) => noise3(x * 5, y * 5, z * 11) * k + noise3(x * 12, y * 7, z * 24) * k * 0.4;

/** Причёски и головные уборы — поля в осях головы (вперёд, вверх, вбок). */
const HAIRDO = {
    short: () => { const cap = dome(0.045); return (f, u, z) => smax(cap.d(f, u, z), hairline(f) - u, 0.035) + strand(f, u, z, 0.016); },
    long: () => {
        const cap = dome(0.05); const fall = rope([[-0.14, 0.2, 0], [-0.3, -0.18, 0], [-0.33, -0.6, 0], [-0.3, -1.05, 0]], [[0.33, 0.2], [0.35, 0.15], [0.32, 0.1], [0.2, 0.05]], [1, 0, 0], 8);
        return (f, u, z) => smin(smax(cap.d(f, u, z), hairline(f) - 0.02 - u, 0.035), fall.d(f, u, z), 0.08) + strand(f, u * 0.4, z, 0.026);
    },
    bun: () => { const cap = dome(0.035); const knot = ball([-0.45, 0.3, 0], [0.15, 0.14, 0.16]); return (f, u, z) => smin(smax(cap.d(f, u, z), hairline(f) - u, 0.03), knot.d(f, u, z), 0.05) + strand(f, u, z, 0.014); },
};

/** Платок: облегает голову, ложится на плечи. gap — раскрытие у лица, long — насколько спускается. */
function scarf({ gap = 0.27, long = 1, close = false }) {
    const cap = dome(0.085);
    return (f, u, z) => {
        const t = Math.max(0, 0.16 - u); const wide = 0.42 + 0.44 * ramp(0.15, 1.05, t) + (close ? 0 : 0.05); const deep = 0.5 + 0.1 * ramp(0.4, 1.1, t);
        const turn = Math.atan2(z, f + 0.08); const fold = Math.sin(turn * 11 + Math.sin(t * 4) * 1.4) * 0.022 * ramp(0.2, 0.9, t);
        const tube = (Math.hypot((f + 0.075) / deep, z / wide) - 1) * Math.min(deep, wide) * 0.9 + fold;
        // Сверху купол, ниже — раструб до плеч; оболочка в палец толщиной
        const outer = u > 0.16 ? cap.d(f, u, z) : smin(tube, cap.d(f, u, z), 0.05);
        const shell = smax(outer, -(outer + 0.06), 0.02);
        const back = ramp(0.1, -0.35, f);
        const hem = -(long * (0.92 + 0.42 * back)) - u;
        // Проём у лица: овал, книзу полы сходятся или висят врозь
        const open = u > -0.42 || !close ? Math.hypot(z / (gap + (close ? 0 : 0.1 * ramp(-0.35, -0.9, u))), Math.max(0, Math.max(u - 0.33, close ? -0.44 - u : 0)) / 0.09) - 1 : 1;
        const hole = smax(open * gap, -(f - 0.0), 0.03);
        return smax(smax(shell, hem, 0.02), -hole, 0.025);
    };
}

// ─── Человек ────────────────────────────────────────────────────────────────

/** Подол и рукава халата: овальное сечение по высоте, складки к низу. */
function gown(J, { rows, waves = 9, depth = 0.007 }) {
    const at = (y, k) => PIECE(y, rows.map((r) => [r[0], r[k]])); const [lo, hi] = [rows[0][0], rows[rows.length - 1][0]]; const wide = Math.max(...rows.map((r) => Math.max(r[1], r[2]))) + 0.02;
    return field([-wide - 0.03, lo, -wide], [wide + 0.03, hi, wide], (x, y, z) => {
        const [a, b, c] = [at(y, 1), at(y, 2), at(y, 3)]; const t = Math.atan2(z / b, (x - c) / a);
        const fold = Math.sin(t * waves + noise3(1, y * 5, t) * 1.6) * depth * ramp(0.62, 0.12, y);
        return smax((Math.hypot((x - c) / a, z / b) - 1) * Math.min(a, b) * 0.92 + fold, Math.max(lo - y, y - hi), 0.006);
    });
}

/** Собирает человека: J — поза, wear — во что одет. */
function person(name, J, { fem = false, top = 'tee', low = 'trousers', hair = 'short', beard = 0, shades = false, hat = false, book = false, shoes = 'shoe', walks = false, strokes = false } = {}) {
    const H = headAxes(J, fem ? 0.126 : 0.131); const solids = []; const share = armShare(J, fem);
    const put = (id, kind, shape, at = () => ({}), how = {}) => solids.push({ name: `${name}-${id}`, shape, h: 0.0062, relax: 1, error: 0.0012, ...how, skin: wrapSkin(kind, at) });
    const legSide = (p) => (walks ? side(p[2]) : 0.5); const swing = (p) => (walks || strokes ? share(p) : 0.5);

    // ── Голова: лицо крупнее сеткой, на ней держится портрет ──
    put('head', SKIN, H.wrap(0.62, FACE), (p) => ({ tint: faceTint(H.back(p), { beard, lips: fem ? 0.33 : 0.4 }), head: 1 }), { h: 0.0034, error: 0.0007 });
    if (HAIRDO[hair]) put('hair', HAIR, H.wrap(hair === 'long' ? 1.35 : 0.72, HAIRDO[hair]()), (p) => ({ head: hair === 'long' ? ramp(-0.75, -0.2, H.back(p)[1]) : 1, tint: mixAll([0.36, 0.36, 0.36, 1], [0.62, 0.62, 0.62, 1], 0.5 + 0.5 * noise3(p[0] * 60, p[1] * 25, p[2] * 90)) }), { h: 0.0052, error: 0.0011 });
    if (hair === 'ghutra') {
        put('scarf', OWN, H.wrap(1.5, scarf({ gap: 0.3, long: 1 })), (p) => ({ tint: own('#e6e3da'), head: ramp(-0.8, -0.2, H.back(p)[1]) }), { h: 0.0052, error: 0.0011 });
        const ring = (u, r) => rope(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return H.put([-0.065 + Math.cos(a) * r[0], u + Math.cos(a) * 0.05, Math.sin(a) * r[1]]); }), 0.0052);
        put('agal', OWN, clay([ring(0.315, [0.462, 0.385]), ring(0.375, [0.425, 0.355])], { k: 0.002 }), () => ({ tint: own('#101012'), head: 1 }), { h: 0.0042 });
    }
    if (hair === 'shayla') put('scarf', TOP, H.wrap(1.35, scarf({ gap: 0.265, long: 0.95, close: true })), (p) => ({ head: ramp(-0.8, -0.2, H.back(p)[1]) }), { h: 0.0052, error: 0.0011 });
    if (shades) put('shades', OWN, H.wrap(0.6, (f, u, z) => { const a = Math.abs(z); const lens = smax(Math.hypot((a - 0.145) / 0.115, (u - 0.03) / 0.085) * 0.09 - 0.09, Math.abs(f - 0.4 + a * a * 0.9) - 0.02, 0.01); const arms = smax(Math.max(Math.abs(a - 0.335 + Math.max(0, f - 0.1) * 0.25) - 0.012, Math.abs(u - 0.06) - 0.014), Math.max(-0.05 - f, f - 0.34), 0.004); const nose = Math.max(a - 0.05, Math.abs(u - 0.06) - 0.014, Math.abs(f - 0.41) - 0.014); return Math.min(lens, arms, nose); }), () => ({ tint: own('#0c0d10'), head: 1 }), { h: 0.0026, relax: 0, error: 0.0008 });
    if (hat) put('hat', OWN, H.wrap(1.05, (f, u, z) => { const r = Math.hypot(f + 0.06, z); const tip = 0.27 - f * 0.12 + Math.sin(Math.atan2(z, f) * 2) * 0.03; const brim = smax(r - 0.86, Math.abs(u - tip + r * r * 0.16) * 0.92 - 0.036, 0.02); const crown = smax(Math.hypot((f + 0.06) / 0.46, (u - 0.24) / 0.42, z / 0.4) * 0.4 - 0.4, 0.2 - u, 0.02); return smin(brim, crown, 0.05); }), () => ({ tint: own('#d8bf8c'), head: 1 }), { h: 0.0044 });

    // ── Кожа: шея, руки, ноги — только то, что не под одеждой ──
    const long = top === 'long' || top === 'gown'; const skin = [soft(rope([lerp(J.chest, J.neck, 0.7), J.neck, H.put([-0.06, -0.12, 0])], fem ? [0.04, 0.028, 0.03] : [0.045, 0.034, 0.035], [1, 0, 0], 6), 0.02)];
    both((s) => [s]).forEach((s) => {
        if (long) skin.push(rope([lerp(J.elbow(s), J.wrist(s), 0.7), J.wrist(s)], fem ? [0.0175, 0.0135] : [0.019, 0.0145])); else skin.push(arm(J, s, fem ? 0.86 : 1));
        skin.push(...hand(J, s));
        if (low === 'shorts') skin.push(leg(J, s));
        if (shoes === 'bare') { if (low !== 'shorts') skin.push(rope([lerp(J.knee(s), J.ankle(s), 0.55), J.ankle(s)], [0.029, 0.0185])); skin.push(...foot(J, s, { shoe: false })); }
    });
    put('skin', SKIN, clay(skin, { k: 0.012 }), (p) => ({ arm: swing(p), leg: low === 'shorts' && p[1] < 0.5 ? legSide(p) : 0.5 }), { h: 0.0046, error: 0.0011 });
    if (shoes === 'shoe') put('shoes', OWN, clay([-1, 1].flatMap((s) => foot(J, s)), { k: 0.012 }), (p) => ({ tint: own(p[1] < 0.014 ? '#d9d5cb' : fem ? '#7c5a40' : '#e9e6df'), leg: legSide(p) }), { h: 0.0052 });

    // ── Верх ──
    const axis = J.pelvis.map((v, k) => J.waist[k] - v); const l = Math.hypot(...axis); const up = axis.map((v) => v / l);
    const bends = both((s) => [[J.elbow(s), 0.09], [J.shoulder(s), 0.08]]); bends.push([J.waist, 0.12]);
    const collar = { ...rope([J.neck.map((v, k) => v - [0, 0.012, 0][k]), J.neck.map((v, k) => v + [0.012, 0.08, 0][k])], fem ? [0.039, 0.043] : [0.0375, 0.0385]), k: 0.004 };
    const cloth = (at) => ({ arm: swing(at) });
    if (top === 'gown') {
        const sleeves = both((s) => [soft(limb(J.shoulder(s), J.elbow(s), lerp(J.elbow(s), J.wrist(s), 0.92), fem ? [0.034, 0.034, 0.034, 0.038, 0.042] : [0.036, 0.034, 0.032, 0.032, 0.033]), 0.02)]);
        const rows = fem ? [[0.012, 0.13, 0.145, 0.004], [0.2, 0.105, 0.125, 0.004], [0.42, 0.09, 0.112, 0], [0.56, 0.08, 0.103, 0], [0.7, 0.076, 0.098, 0], [0.83, 0.05, 0.07, -0.006]] : [[0.03, 0.105, 0.128, 0.004], [0.24, 0.094, 0.12, 0.002], [0.5, 0.083, 0.108, 0], [0.62, 0.077, 0.1, 0], [0.75, 0.077, 0.108, 0], [0.838, 0.05, 0.066, -0.008]];
        put('gown', TOP, clay([gown(J, { rows, waves: fem ? 11 : 8, depth: fem ? 0.009 : 0.0065 }), ...trunk(J, { fem, k: 0.012 }), ...sleeves], { k: 0.02, cut: [collar], warp: folds(0.0045, bends) }), (p) => ({ ...cloth(p), leg: walks ? 0.5 + 0.5 * Math.max(-1, Math.min(1, p[2] / 0.06)) * ramp(0.5, 0.05, p[1]) : 0.5 }), { h: 0.0068, error: 0.0013 });
    } else {
        const tight = top === 'rash'; const reach = tight || top === 'long' ? 0.94 : 0.62; const full = tight || top === 'long';
        const sleeve = (s) => (full ? limb(J.shoulder(s), J.elbow(s), lerp(J.elbow(s), J.wrist(s), reach), (tight ? [0.0375, 0.0325, 0.027, 0.0275, 0.0195] : [0.034, 0.033, 0.031, 0.031, 0.026]).map((r) => r * (fem ? 0.93 : 1))) : rope([J.shoulder(s), lerp(J.shoulder(s), J.elbow(s), reach)], fem ? [0.031, 0.034] : [0.0345, 0.0395]));
        const hem = { lo: J.pelvis.map((v) => v - 0.4), hi: J.pelvis.map((v) => v + 0.4), d: (x, y, z) => (x - J.pelvis[0]) * up[0] + (y - J.pelvis[1]) * up[1] + (z - J.pelvis[2]) * up[2] + (tight ? 0.02 : 0.034) };
        const skirt = soft(rope([J.pelvis, J.pelvis.map((v, k) => v - up[k] * 0.07)], [[(fem ? 0.0955 : 0.092) + 0.011, 0.0755], [(fem ? 0.0985 : 0.093) + 0.013, 0.078]], [1, 0.3, 0]), 0.03);
        put('top', TOP, clay([...trunk(J, { fem, k: tight ? 0.0065 : 0.0105 }), ...(tight ? [] : [skirt]), ...both((s) => [soft(sleeve(s), 0.018)])], { k: 0.02, cut: [collar, { ...hem, k: 0.004 }], warp: folds(tight ? 0.0012 : 0.0058, bends) }), cloth, { h: 0.0062, error: 0.0013 });
    }

    // ── Низ ──
    const knees = both((s) => [[J.knee(s), 0.08], [J.hip(s), 0.09]]); const seat = soft(rope([J.pelvis, lerp(J.pelvis, J.waist, 0.55)], [[fem ? 0.098 : 0.093, 0.068], [0.083, 0.06]], [1, 0.3, 0]), 0.03);
    const pants = { trousers: [0.062, 0.056, 0.045, 0.043, 0.034], wide: [0.064, 0.064, 0.062, 0.064, 0.066], shorts: [0.063, 0.061, 0.057] }[low];
    if (pants) put('low', LOW, clay([seat, ...both((s) => [soft(low === 'shorts' ? rope([J.hip(s), lerp(J.hip(s), J.knee(s), 0.45), lerp(J.hip(s), J.knee(s), 0.82)], pants) : rope([J.hip(s), lerp(J.hip(s), J.knee(s), 0.5), J.knee(s), lerp(J.knee(s), J.ankle(s), 0.4), lerp(J.knee(s), J.ankle(s), 0.94)], pants, [0, 0, 1], 10), 0.012)])], { k: 0.02, warp: folds(0.005, knees) }), (p) => ({ leg: legSide(p) }), { h: 0.0064, error: 0.0013 });
    // Длинное платье на лежащей: ткань натянута между ногами
    if (low === 'dress') put('low', TOP, clay([seat, ...both((s) => [soft(rope([J.hip(s), J.knee(s), lerp(J.knee(s), J.ankle(s), 0.62)], [0.06, 0.05, 0.052]), 0.07)])], { k: 0.05, warp: folds(0.009, knees, 0.8) }), () => ({}), { h: 0.0068, error: 0.0013 });
    if (book) { const c = lerp(J.palm(-1), J.palm(1), 0.5); const [f, u] = [[0.5, 0.866, 0], [-0.866, 0.5, 0]]; const leaf = (s, tone, lift, w) => { put(`book${s}${lift ? 'p' : ''}`, OWN, field(c.map((v) => v - 0.12), c.map((v) => v + 0.12), (x, y, z) => { const q = [x - c[0], y - c[1] - 0.012, z - c[2]]; const [a, b] = [q[0] * f[0] + q[1] * f[1], q[0] * u[0] + q[1] * u[1]]; const t = z - c[2]; return Math.max(Math.abs(a - 0.02) - 0.055 * w, Math.abs(b - Math.abs(t) * 0.35 - lift) - 0.0035, s * t < 0 ? 1 : Math.abs(t) - 0.04 * w); }), () => ({ tint: own(tone) }), { h: 0.0036, relax: 0 }); }; [-1, 1].forEach((s) => { leaf(s, '#8c2f2a', 0, 1); leaf(s, '#efe9da', 0.005, 0.93); }); }
    solids[0].neck = J.neck;
    return solids;
}

export const PEOPLE = {
    man: () => person('man', POSES.stand, { walks: true }),
    woman: () => person('woman', POSES.stand, { fem: true, top: 'long', low: 'wide', hair: 'long', walks: true }),
    kandura: () => person('kandura', POSES.stand, { top: 'gown', low: '', hair: 'ghutra', beard: 0.8, shoes: 'bare', walks: true }),
    abaya: () => person('abaya', POSES.stand, { fem: true, top: 'gown', low: '', hair: 'shayla', walks: true }),
    lean: () => person('lean', POSES.lean, { low: 'shorts' }),
    rest: () => person('rest', POSES.rest, { fem: true, top: 'long', low: 'wide', hair: 'bun' }),
    recline: () => person('recline', POSES.recline, { low: 'shorts', shades: true, shoes: 'bare' }),
    read: () => person('read', POSES.read, { fem: true, top: 'long', low: 'dress', hair: 'long', hat: true, book: true, shoes: 'bare' }),
    edge: () => person('edge', POSES.edge, { low: 'shorts', shoes: 'bare' }),
    swim: () => person('swim', POSES.swim, { top: 'rash', low: 'shorts', shoes: 'bare', strokes: true }),
};
