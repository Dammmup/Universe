/**
 * Анатомия зверей джунглей: тела из полей расстояний (sdf.mjs) и кожа на них.
 *
 * Оси у всех одни: +x — куда смотрит зверь, +y — вверх, +z — правый бок.
 * Единица — метр. Кожа (skin) даёт каждой вершине:
 *   tint — цвет (sRGB) и «голость»: 0 — шерсть, 1 — мокрый нос или глаз;
 *   rig  — кому она послушна: голове, хвосту, вдоху, уху или веку;
 *   comb — куда лежит шерсть (xyz, 0.5 — ноль) и её длина (доля от FUR).
 * Поворачивает кости шейдер (src/lib/shaders/beasts.js), опоры — в rigs.
 */
import { ball, clay, noise3, rope } from './sdf.mjs';

/** Самая длинная шерсть, м: длина в comb хранится долей от неё. */
export const FUR = 0.06;
const FIELDS = [['tint', 4], ['rig', 4], ['comb', 4]];

const clamp = (v) => Math.min(1, Math.max(0, v));
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const add = (a, b) => a.map((v, k) => v + b[k]);
const sub = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
const len = (a) => Math.hypot(...a);
const unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const soft = (part, k) => Object.assign(part, { k });
const both = (fn) => [1, -1].flatMap(fn);
/** 1 внутри эллипсоида, 0 снаружи, край мягкий. */
const within = (p, c, r, edge = 0.35) => 1 - ramp(1 - edge, 1 + edge, Math.hypot((p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]));

/** Ближайшее место на ломаной: доля пути и направление там. */
function along(points, p) {
    const steps = points.slice(1).map((b, i) => len(sub(b, points[i]))); const all = steps.reduce((s, v) => s + v, 0);
    let best = [9e9, 0, [1, 0, 0]]; let run = 0;
    steps.forEach((l, i) => {
        const d = sub(points[i + 1], points[i]); const t = clamp(dot(sub(p, points[i]), d) / (l * l));
        const far = len(sub(p, points[i].map((v, k) => v + d[k] * t)));
        if (far < best[0]) best = [far, (run + t * l) / all, d.map((v) => v / l)];
        run += l;
    });
    return { far: best[0], t: best[1], dir: best[2] };
}

/** Шерсть ложится по коже: направление теряет составляющую вдоль нормали. */
const lay = (way, n) => unit(sub(way, n.map((v) => v * dot(way, n))));
const packed = (way, n, long) => [...lay(way, n).map((v) => v * 0.5 + 0.5), long / FUR];

/**
 * Местные оси головы: f — к носу, u — к темени, s — вправо. put переводит
 * точку в оси зверя, back — обратно, box — эллипсоид с поворотом оси головы.
 */
function headFrame(at, pitch, k) {
    const c = Math.cos(pitch); const s = Math.sin(pitch);
    return {
        put: ([f, u, z]) => [at[0] + (f * c - u * s) * k, at[1] + (f * s + u * c) * k, at[2] + z * k],
        back: (p) => { const x = (p[0] - at[0]) / k; const y = (p[1] - at[1]) / k; return [x * c + y * s, -x * s + y * c, (p[2] - at[2]) / k]; },
        way: ([f, u, z]) => [f * c - u * s, f * s + u * c, z],
        blob(o, r, [roll = 0, yaw = 0, tip = 0] = []) { return ball(this.put(o), r.map((v) => v * k), [roll, yaw, tip + pitch]); },
        cord(list, r, smooth = 0) { return rope(list.map((o) => this.put(o)), r.map((v) => (Array.isArray(v) ? v.map((w) => w * k) : v * k)), [0, 0, 1], smooth); },
    };
}

/**
 * Глаз: шар, у которого полюс смотрит туда же, куда зверь, и кольца сетки
 * ложатся по краю зрачка и радужки. rings — [угол от полюса, цвет, блеск].
 */
function eye(name, at, gaze, r, rings, rig) {
    const w = unit(gaze); const u = unit(cross(Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], w)); const v = cross(w, u);
    const position = []; const normal = []; const index = []; const tint = []; const N = 14;
    rings.forEach(([angle, color, wet]) => {
        for (let j = 0; j < N; j += 1) {
            const a = (j / N) * Math.PI * 2; const s = Math.sin(angle);
            const n = [0, 1, 2].map((k) => w[k] * Math.cos(angle) + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * s);
            position.push(...n.map((c, k) => at[k] + c * r)); normal.push(...n); tint.push(...hex(color).map((c) => Math.round(c * 255)), Math.round(wet * 255));
        }
    });
    for (let i = 0; i < rings.length - 1; i += 1) for (let j = 0; j < N; j += 1) { const a = i * N + j; const b = i * N + ((j + 1) % N); index.push(a, a + N, b, b, a + N, b + N); }
    const count = position.length / 3;
    return {
        name, position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index), tint: Uint8Array.from(tint),
        rig: Uint8Array.from({ length: count * 4 }, (_, i) => rig[i % 4] * 255), comb: Uint8Array.from({ length: count * 4 }, (_, i) => (i % 4 < 3 ? 128 : 0)),
    };
}

// ─── Ягуар ──────────────────────────────────────────────────────────────────

// Ствол под ягуаром — цилиндр радиуса 0.34, верх его на y = 0
const JAG_HEAD = headFrame([0.8, 0.6, 0], -0.12, 1.26);
const JAG_TAIL = [[-0.6, 0.24, 0], [-0.74, 0.22, 0.08], [-0.84, 0.11, 0.22], [-0.88, -0.05, 0.34], [-0.87, -0.23, 0.4], [-0.82, -0.36, 0.41], [-0.73, -0.42, 0.42], [-0.65, -0.38, 0.43]];
const JAG_EYE = [0.092, 0.03, 0.051];

function jaguar() {
    const H = JAG_HEAD;
    const arms = {
        // Обе вытянуты по стволу, ближняя чуть сползла вбок
        far: [[0.34, 0.26, -0.17], [0.27, 0.06, -0.25], [0.52, 0.06, -0.15], [0.66, 0.05, -0.11]],
        near: [[0.36, 0.26, 0.17], [0.25, 0.035, 0.28], [0.51, 0.02, 0.22], [0.66, 0.005, 0.2]],
    };
    const legs = {
        far: [[-0.44, 0.24, -0.14], [-0.17, 0.1, -0.25], [-0.43, -0.01, -0.27], [-0.25, -0.05, -0.28]],
        near: [[-0.44, 0.24, 0.14], [-0.2, 0.08, 0.32], [-0.4, -0.17, 0.4], [-0.33, -0.28, 0.41]],
    };
    const paw = ([x, y, z], way, up) => {
        const w = unit(way); const n = unit(up); const side = cross(w, n);
        const at = (a, b, c) => [x, y, z].map((v, k) => v + w[k] * a + side[k] * b + n[k] * c);
        const turn = [0, -Math.atan2(w[2], w[0]), 0];
        return [
            soft(rope([at(-0.035, 0, 0.004), at(0.055, 0, 0.004)], [[0.062, 0.044], [0.069, 0.039]], n), 0.035),
            // Четыре пальца с подушечками
            ...[-0.05, -0.0175, 0.0175, 0.05].map((b, i) => soft(rope([at(0.055, b * 0.9, 0.006), at(0.106 - Math.abs(b) * 0.4, b * 1.06, -0.004)], [[0.02, 0.027], [0.0195, 0.022]], n), i % 3 ? 0.007 : 0.01)),
        ].map((p) => Object.assign(p, { turn }));
    };
    const parts = [
        // Туловище: грудная клетка, поясница, крестец. Живот расплющен о ствол
        soft(ball([0.15, 0.245, 0], [0.36, 0.215, 0.215], [0, 0, 0.1]), 0.09),
        soft(ball([0.1, 0.15, 0], [0.34, 0.13, 0.24]), 0.08),
        soft(ball([-0.16, 0.2, 0], [0.34, 0.18, 0.215]), 0.1),
        soft(ball([-0.44, 0.235, 0], [0.24, 0.195, 0.185], [0, 0, -0.12]), 0.1),
        soft(ball([0.4, 0.26, 0], [0.18, 0.2, 0.175]), 0.09),
        // Хребет: у лежащей кошки он виден от холки до крестца
        soft(rope([[0.36, 0.45, 0], [0.1, 0.425, 0], [-0.18, 0.37, 0], [-0.44, 0.405, 0], [-0.6, 0.31, 0]], [0.05, 0.044, 0.042, 0.046, 0.038], [0, 1, 0], 14), 0.09),
        // Шея: толстая, с загривком и гортанью
        soft(rope([[0.36, 0.36, 0], [0.54, 0.46, 0], [0.72, 0.56, 0]], [[0.175, 0.18], [0.152, 0.162], [0.13, 0.13]], [0, 1, 0], 8), 0.07),
        soft(rope([[0.5, 0.22, 0], [0.65, 0.38, 0], [0.78, 0.51, 0]], [0.1, 0.09, 0.065], [0, 1, 0], 7), 0.08),
        ...both((s) => [
            // Лопатка торчит выше хребта, под ней плечо
            soft(ball([0.31, 0.37, s * 0.125], [0.12, 0.13, 0.055], [s * 0.42, 0, -0.35]), 0.06),
            soft(ball([0.37, 0.23, s * 0.175], [0.135, 0.14, 0.09], [s * 0.2, 0, 0.3]), 0.055),
            // Ягодица и бедро
            soft(ball([-0.45, 0.25, s * 0.135], [0.19, 0.175, 0.1], [s * 0.25, 0, 0.15]), 0.05),
        ]),
        // Лапы: короткие и толстые, предплечье не тоньше плеча
        soft(rope([[0.34, 0.24, -0.18], arms.far[1]], [[0.095, 0.105], [0.07, 0.076]]), 0.055),
        soft(rope([arms.far[1], [0.39, 0.068, -0.2], arms.far[2], arms.far[3]], [[0.07, 0.072], [0.069, 0.07], [0.053, 0.053], [0.056, 0.045]], [0, 1, 0], 9), 0.04),
        soft(rope([[0.36, 0.24, 0.18], arms.near[1]], [[0.095, 0.105], [0.07, 0.076]]), 0.055),
        soft(rope([arms.near[1], [0.38, 0.032, 0.255], arms.near[2], arms.near[3]], [[0.07, 0.074], [0.069, 0.07], [0.053, 0.053], [0.056, 0.046]], [0, 1, 0], 9), 0.04),
        soft(ball([-0.32, 0.18, -0.2], [0.21, 0.13, 0.09], [0, 0.25, -0.5]), 0.055),
        soft(rope([legs.far[1], [-0.29, 0.045, -0.275], legs.far[2]], [[0.076, 0.082], [0.064, 0.07], [0.042, 0.05]], [0, 0, 1], 7), 0.04),
        soft(rope([legs.far[2], [-0.34, -0.04, -0.275], legs.far[3]], [[0.042, 0.044], [0.042, 0.037], [0.052, 0.04]], [0, 1, 0], 6), 0.035),
        soft(ball([-0.32, 0.18, 0.215], [0.21, 0.135, 0.092], [0, -0.3, -0.55]), 0.055),
        soft(rope([legs.near[1], [-0.31, -0.04, 0.36], legs.near[2]], [[0.078, 0.084], [0.066, 0.07], [0.042, 0.05]], [0, 0, 1], 7), 0.04),
        soft(rope([legs.near[2], [-0.38, -0.23, 0.41], legs.near[3]], [[0.042, 0.047], [0.041, 0.044], [0.052, 0.045]], [0, 0, 1], 6), 0.035),
        ...paw([0.7, 0.045, -0.1], [1, -0.05, 0.12], [0, 1, 0]),
        ...paw([0.72, -0.012, 0.195], [1, -0.1, -0.1], [0, 0.92, 0.4]),
        ...paw([-0.2, -0.052, -0.285], [1, -0.02, -0.05], [0, 0.85, -0.5]),
        ...paw([-0.3, -0.325, 0.418], [0.45, -1, 0], [0.2, 0.08, 1]),
        // Хвост: толстый, к концу почти не тоньше
        soft(rope(JAG_TAIL, [0.064, 0.052, 0.044, 0.041, 0.039, 0.038, 0.037, 0.03], [0, 1, 0], 26), 0.05),
        // Череп: широкие скулы и тяжёлая челюсть — этим ягуар и отличается от леопарда
        soft(H.blob([-0.025, 0.014, 0], [0.115, 0.088, 0.098]), 0.035),
        soft(H.blob([0.045, 0.044, 0], [0.072, 0.036, 0.07]), 0.035),
        soft(H.blob([0.02, -0.075, 0], [0.09, 0.04, 0.06]), 0.04),
        ...both((s) => [
            soft(H.blob([0.028, -0.014, s * 0.067], [0.074, 0.046, 0.043], [0, s * 0.12, 0]), 0.03),
            soft(H.blob([-0.012, -0.053, s * 0.063], [0.078, 0.062, 0.05]), 0.03),
            soft(H.blob([0.082, 0.058, s * 0.043], [0.032, 0.0165, 0.026], [0, 0, -0.3]), 0.018),
        ]),
        // Морда: спинка носа, подушки усов, подбородок
        soft(H.blob([0.112, -0.028, 0], [0.064, 0.044, 0.054]), 0.028),
        soft(H.cord([[0.05, 0.047, 0], [0.11, 0.032, 0], [0.168, 0.008, 0]], [[0.04, 0.024], [0.032, 0.021], [0.0265, 0.018]], 7), 0.022),
        ...both((s) => [soft(H.blob([0.137, -0.033, s * 0.029], [0.041, 0.0295, 0.032], [0, s * -0.15, 0]), 0.012)]),
        soft(H.blob([0.121, -0.0705, 0], [0.041, 0.021, 0.034]), 0.014),
        soft(H.blob([0.182, 0.001, 0], [0.0125, 0.0145, 0.026], [0, 0, 0.35]), 0.008),
        // Веки
        ...both((s) => [
            soft(H.cord([[0.079, 0.034, s * 0.075], [0.094, 0.045, s * 0.064], [0.106, 0.0445, s * 0.048], [0.114, 0.033, s * 0.033], [0.115, 0.021, s * 0.029]], [0.0062, 0.0076, 0.0076, 0.006, 0.005], 10), 0.006),
            soft(H.cord([[0.079, 0.031, s * 0.074], [0.092, 0.0165, s * 0.0665], [0.104, 0.0115, s * 0.05], [0.114, 0.022, s * 0.029]], [0.005, 0.0056, 0.0056, 0.005], 9), 0.006),
        ]),
    ];
    // Уши: короткие и круглые, раковиной вперёд и чуть вбок
    const ears = clay(both((s) => [soft(H.blob([-0.045, 0.079, s * 0.087], [0.0185, 0.034, 0.032], [s * 0.6, s * -0.6, 0.18]), 0.012)]), {
        cut: both((s) => [soft(H.blob([-0.027, 0.085, s * 0.1], [0.018, 0.0275, 0.0245], [s * 0.6, s * -0.6, 0.18]), 0.006)]),
    });
    const body = clay(parts, {
        k: 0.04,
        cut: [
            ...both((s) => [
                soft(H.blob([0.1, 0.03, s * 0.053], [0.016, 0.0115, 0.0165], [0, s * -0.5, 0]), 0.005),
                // Щель рта: от носа вниз и назад вдоль подушек
                soft(H.cord([[0.19, -0.016, 0], [0.186, -0.044, s * 0.004], [0.172, -0.062, s * 0.024], [0.13, -0.066, s * 0.045], [0.085, -0.06, s * 0.057]], [0.0025, 0.003, 0.0032, 0.0034, 0.0025], 12), 0.005),
                soft(H.blob([0.194, 0.002, s * 0.0115], [0.007, 0.0045, 0.0055]), 0.003),
            ]),
        ],
        // Складки кожи и рельеф мышц: без них тело — надувная игрушка
        warp: (x, y, z) => noise3(x * 5.2, y * 6, z * 6) * 0.007 + noise3(x * 13 + 4, y * 13, z * 13) * 0.0022 * (x < 0.74 ? 1 : 0.35),
    });

    const C = { gold: hex('#c9965a'), deep: hex('#b57d42'), pale: hex('#e9dcc2'), white: hex('#efe8da'), nose: hex('#9a5f54'), lip: hex('#2b1c17'), dark: hex('#1d1510'), sole: hex('#4a332a'), pink: hex('#8a5a4c') };
    const skin = {
        fields: FIELDS, look: [0.05, 0.05, 0.05, 0.03],
        at(p, n) {
            const h = H.back(p); const [f, u, sRaw] = h; const s = Math.abs(sRaw);
            const head = ramp(0.46, 0.76, p[0] * 0.8 + (p[1] - 0.3) * 0.6) * ramp(0.12, 0.22, p[1]);
            const tail = along(JAG_TAIL, p); const isTail = tail.far < 0.075 && p[0] < -0.55 && (tail.t > 0.1);
            // Живот, грудь и внутренняя сторона лап — почти белые
            let color = mix(C.gold, C.deep, ramp(0.28, 0.44, p[1]) * 0.55 + noise3(p[0] * 7, p[1] * 7, p[2] * 7) * 0.2 + 0.1);
            const under = ramp(0.1, -0.75, n[1]);
            color = mix(color, C.pale, clamp(under * 0.95 + ramp(0.16, 0.02, p[1]) * 0.35 * (p[0] < 0.7 ? 1 : 0)));
            if (p[0] > 0.45 && p[1] > 0.1) color = mix(color, C.white, ramp(-0.02, -0.075, u) * ramp(0.5, 0.62, p[0]) * ramp(0.75, 0.1, n[1]) * 0.9);
            let bare = 0; let long; let way;
            if (head > 0.9) {
                // Морда: светлые подушки, щёки и надглазья, тёмные губы
                color = mix(color, C.white, within(h, [0.15, -0.045, 0], [0.055, 0.045, 0.07], 0.3) * 0.95);
                color = mix(color, C.white, within([f, u, s], [0.1, 0.06, 0.047], [0.024, 0.0095, 0.018], 0.6) * 0.6 + within([f, u, s], [0.1, 0.004, 0.056], [0.03, 0.013, 0.02], 0.5) * 0.7);
                color = mix(color, C.white, within(h, [0.12, -0.085, 0], [0.06, 0.03, 0.05], 0.4));
                const mouth = within([f, u, s], [0.183, -0.047, 0.004], [0.01, 0.016, 0.01], 0.4) * 0.55 + (Math.abs(u + 0.0605 - (0.13 - f) * 0.06) < 0.0042 && f > 0.075 && f < 0.18 && s > 0.02 ? 0.85 : 0);
                color = mix(color, C.lip, clamp(mouth)); bare = Math.max(bare, clamp(mouth) * 0.6);
                const nose = within(h, [0.185, 0.0, 0], [0.016, 0.0165, 0.0285], 0.18) * (n[1] < 0.8 ? 1 : 0.4);
                color = mix(color, C.nose, nose); bare = Math.max(bare, nose);
                // Обводка глаз и «слёзная» дорожка к носу
                const rim = Math.hypot((f - JAG_EYE[0] - 0.008) / 1.25, (u - JAG_EYE[1]) / 0.8, (s - JAG_EYE[2]) / 1.2);
                const line = 1 - ramp(0.0165, 0.0215, rim);
                color = mix(color, C.dark, line * 0.95); bare = Math.max(bare, line * 0.5);
                way = [-1, 0.12, (sRaw < 0 ? -1 : 1) * (0.2 + s * 5)]; long = 0.006 + ramp(0.06, -0.1, f) * 0.012 + ramp(-0.03, -0.09, u) * 0.008;
            } else if (isTail) {
                way = tail.dir; long = 0.014 + tail.t * 0.012;
                color = mix(color, C.pale, ramp(0.35, 0.8, tail.t) * 0.55);
            } else {
                // На лапах шерсть бежит к пальцам
                const down = ramp(0.16, 0.02, p[1]) * (Math.abs(p[2]) > 0.12 ? 1 : 0);
                way = mix([-1, -0.35, 0], p[2] > 0 ? [p[0] > 0 ? 0.3 : 0.1, -1, 0.1] : [1, -0.2, 0], down);
                long = 0.014 + under * 0.014 - down * 0.006;
            }
            const breath = within(p, [0.05, 0.22, 0], [0.42, 0.24, 0.3], 0.5) * ramp(0.03, 0.14, p[1]);
            const tailRig = isTail || (p[0] < -0.56 && tail.far < 0.1) ? ramp(0.08, 1, tail.t) : 0;
            return { tint: [...color, bare], rig: [head, tailRig, breath, 0], comb: packed(way, n, long * (1 - bare)) };
        },
    };
    const earSkin = {
        fields: FIELDS, look: [0.05, 0.05, 0.05, 0.03],
        at(p, n) {
            const [f, u, sRaw] = H.back(p); const s = Math.abs(sRaw);
            const front = ramp(-0.1, 0.4, dot(n, H.way([0.82, 0.1, (sRaw < 0 ? -1 : 1) * 0.55])));
            const back = mix(C.dark, C.pale, within([f, u, s], [-0.06, 0.087, 0.088], [0.03, 0.013, 0.013], 0.3) * 0.9);
            const inner = mix(C.pale, C.pink, within([f, u, s], [-0.037, 0.086, 0.09], [0.04, 0.018, 0.017], 0.5) * 0.8);
            const edge = ramp(0.105, 0.12, u) * front;
            return { tint: [...mix(mix(back, inner, front), C.dark, edge * 0.6), 0], rig: [1, 0, 0, ramp(0.055, 0.1, u)], comb: packed(H.way([-0.3, 1, 0]), n, 0.006 + front * 0.01) };
        },
    };
    const gaze = both((s) => [eye('jaguar-eye', H.put([JAG_EYE[0], JAG_EYE[1], s * JAG_EYE[2]]), H.way([1, 0.0, s * 0.3]), 0.0194 * 1.26, [
        [0, '#050403', 1], [0.17, '#050403', 1], [0.21, '#8d6a1e', 1], [0.36, '#d6a83c', 1], [0.52, '#b98a2c', 1], [0.64, '#3a2a14', 1], [0.7, '#2a1c12', 1], [1.0, '#6d5a4c', 0.9], [1.7, '#5a4438', 0.8],
    ], [1, 0, 0, 0])]);
    return {
        solids: [
            { name: 'jaguar', shape: body, h: 0.0068, relax: 1, error: 0.0015, skin },
            { name: 'jaguar-ear', shape: ears, h: 0.0042, relax: 1, error: 0.0011, skin: earSkin },
        ],
        ready: gaze,
        coat: jaguarCoat,
        rig: { neck: [0.5, 0.43, 0], tail: [-0.6, 0.24, 0], chest: [0.05, 0.2, 0], ears: [H.put([-0.045, 0.06, 0.08])] },
    };
}

/**
 * Узор шкуры: каждое пятно — своё место на коже. Крупные розетки на боках,
 * сплошные пятна на хребте, плечах и лапах, мелкие на морде, кольца на хвосте.
 * Строка: место и нормаль, куда вытянуто, радиус, вид (SPOT), жребий.
 */
export const SPOT = { rosette: 0, blot: 1, ring: 2 };
function jaguarCoat(mesh) {
    const H = JAG_HEAD; const spots = [];
    const put = (p, n, way, r, kind) => { spots.push({ p, n, way: lay(way, n), r, kind, seed: (Math.sin(spots.length * 78.233 + 1.7) * 43758.5453) % 1 }); };
    // Как густо и какие: [шаг, радиус, вид, куда вытянуто]
    const plan = (p, n) => {
        const h = H.back(p); const [f, u, sRaw] = h; const s = Math.abs(sRaw); const tail = along(JAG_TAIL, p);
        const head = ramp(0.46, 0.76, p[0] * 0.8 + (p[1] - 0.3) * 0.6) * ramp(0.12, 0.22, p[1]);
        if (head > 0.88) {
            if (Math.hypot(f - 0.1, u - 0.03, s - 0.052) < 0.034 || f > 0.158) return null;
            // Подушки усов: ряды крошечных точек
            if (f > 0.105 && u < 0) return [0.0165, 0.0042, 1, H.way([1, 0, 0])];
            if (f > 0.06 && s < 0.03) return null;
            return [0.031 + ramp(0.05, -0.1, f) * 0.016, 0.0082 + ramp(0.05, -0.1, f) * 0.007, 1, H.way([1, 0.2, 0])];
        }
        if (p[0] < -0.56 && tail.far < 0.09 && tail.t > 0.02) return tail.t < 0.5 ? [0.056, 0.02, 1, tail.dir] : null;
        // У ног и живота пятна сплошные, к пальцам мельчают
        const out = Math.abs(p[2]); const limb = ramp(0.13, 0.03, p[1]) * ramp(0.17, 0.24, out) + (p[1] < -0.03 ? 1 : 0) + (p[0] > 0.45 && p[1] < 0.12 ? 1 : 0);
        if (limb > 0.5) { const toe = Math.max(ramp(-0.1, -0.3, p[1]), ramp(0.5, 0.72, p[0]) * (p[2] < 0 ? 1 : 0)); return [0.066 - toe * 0.032, 0.021 - toe * 0.011, 1, [0.2, 0.3, 1]]; }
        if (n[1] < -0.35) return [0.105, 0.032, 1, [0, 0, 1]];
        if (Math.abs(p[2]) < 0.035 && n[1] > 0.6 && p[0] < 0.4) return [0.07, 0.0195, 1, [1, 0, 0]];
        const neck = ramp(0.34, 0.55, p[0]); const rump = ramp(-0.32, -0.55, p[0]);
        const size = 0.064 - neck * 0.03 - rump * 0.012 - ramp(0.22, 0.12, p[1]) * 0.01;
        return [size * 2.42, size, neck > 0.62 ? 1 : 0, mix([1, 0.1, 0], [0.7, 0.7, 0], neck)];
    };
    // Много бросков по площади, лишние отсеивает теснота: крупные — первыми
    const { position: P, index: I } = mesh; const sum = []; let all = 0;
    const V = (i) => [P[I[i] * 3], P[I[i] * 3 + 1], P[I[i] * 3 + 2]];
    for (let i = 0; i < I.length; i += 3) { all += len(cross(sub(V(i + 1), V(i)), sub(V(i + 2), V(i)))); sum.push(all); }
    let state = 20261; const rnd = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    const throws = [];
    for (let k = 0; k < 26000; k += 1) {
        // Голове — отдельная доля бросков: она мала, а пятна там мелкие
        const goal = rnd() * all; let lo = 0; let hi = sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < goal) lo = m + 1; else hi = m; }
        const a = V(lo * 3); const e = sub(V(lo * 3 + 1), a); const g = sub(V(lo * 3 + 2), a); const w = Math.sqrt(rnd()); const t = rnd() * w;
        const p = a.map((v, c) => v + e[c] * (w - t) + g[c] * t); const n = unit(cross(e, g)); const how = plan(p, n);
        if (how) throws.push({ p, n, how, order: -how[1] + rnd() * 0.012 });
    }
    throws.sort((a, b) => a.order - b.order).forEach(({ p, n, how: [gap, r, kind, way] }) => {
        const near = spots.some((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) < gap * 0.5 + q.gap * 0.5 && dot(q.n, n) > -0.2);
        if (!near) { put(p, n, way, r * (0.84 + rnd() * 0.3), kind); spots.at(-1).gap = gap; }
    });
    // Хвост: у конца пятна срастаются в кольца, кончик чёрный
    const at = (t) => { const steps = JAG_TAIL.slice(1).map((b, i) => len(sub(b, JAG_TAIL[i]))); let run = t * steps.reduce((s, v) => s + v, 0); let i = 0; while (i < steps.length - 1 && run > steps[i]) { run -= steps[i]; i += 1; } return [mix(JAG_TAIL[i], JAG_TAIL[i + 1], run / steps[i]), unit(sub(JAG_TAIL[i + 1], JAG_TAIL[i]))]; };
    [[0.55, 0.013], [0.64, 0.015], [0.73, 0.017], [0.83, 0.021], [0.965, 0.045]].forEach(([t, r]) => { const [p, dir] = at(t); spots.push({ p, n: dir, way: dir, r, kind: SPOT.ring, seed: rnd() }); });
    return spots.flatMap(({ p, n, way, r, kind, seed }) => [...p.map((v) => Math.round(v * 1000)), ...n.map((v) => Math.round(v * 100)), ...way.map((v) => Math.round(v * 100)), Math.round(r * 10000), kind, Math.round(Math.abs(seed) * 1000)]);
}

// ─── Капибара ───────────────────────────────────────────────────────────────

const CAPY = {
    // Стоит на берегу; лежит, подобрав ноги, как буханка
    stand: { lift: 0, head: [0.6, 0.73, 0], pitch: -0.1, k: 1.12 },
    rest: { lift: -0.255, head: [0.6, 0.5, 0], pitch: 0.02, k: 1.12 },
};
const CAPY_EYE = [-0.005, 0.066, 0.068];

function capybara(name, { lift, head, pitch, k }) {
    const H = headFrame(head, pitch, k); const up = (p) => [p[0], p[1] + lift, p[2]]; const lies = lift < 0;
    const foot = (x, z, turn, long) => [
        soft(ball([x + 0.02, 0.035, z], [long, 0.032, 0.04], [0, turn, 0]), 0.02),
        ...[-0.024, 0, 0.024].map((b) => soft(rope([[x + long * 0.6, 0.032, z + b], [x + long * 1.2, 0.016, z + b * 1.5]], [0.0165, 0.012]), 0.006)),
    ];
    const parts = [
        soft(ball(up([-0.02, 0.5, 0]), [0.47, 0.25, 0.225], [0, 0, 0.04]), 0.1),
        soft(ball(up([-0.27, 0.51, 0]), [0.29, 0.255, 0.225], [0, 0, -0.15]), 0.1),
        soft(ball(up([0.28, 0.51, 0]), [0.24, 0.235, 0.19]), 0.1),
        soft(ball(up([0.02, 0.385, 0]), [0.4, 0.17, 0.215]), 0.1),
        // Шея почти не видна: голова растёт прямо из плеч
        soft(rope([up([0.3, 0.55, 0]), [(0.42 + head[0] * 0.5) - 0.09, (0.6 + lift) * 0.5 + head[1] * 0.5 - 0.02, 0], [head[0] - 0.03, head[1] - 0.01, 0]], [[0.185, 0.2], [0.15, 0.165], [0.115, 0.125]], [0, 1, 0], 8), 0.09),
        ...both((s) => [
            soft(ball(up([0.3, 0.45, s * 0.135]), [0.12, 0.17, 0.075], [0, 0, 0.2]), 0.07),
            soft(ball(up([-0.33, 0.45, s * 0.145]), [0.19, 0.2, 0.09], [0, 0, 0.25]), 0.07),
        ]),
        ...(lies ? both((s) => [
            soft(rope([[0.27, 0.13, s * 0.2], [0.42, 0.045, s * 0.17]], [0.06, 0.042]), 0.05), ...foot(0.45, s * 0.165, s * -0.1, 0.062),
            soft(ball([-0.3, 0.14, s * 0.2], [0.2, 0.13, 0.08], [0, s * 0.1, -0.15]), 0.06), ...foot(-0.12, s * 0.23, s * -0.15, 0.085),
        ]) : both((s) => {
            // Ноги чуть вразнобой: стоит, а не позирует
            const a = s > 0 ? 0.035 : -0.03;
            return [
                soft(rope([[0.31, 0.4, s * 0.15], [0.29 + a, 0.24, s * 0.155], [0.325 + a, 0.12, s * 0.145], [0.31 + a, 0.05, s * 0.145]], [[0.075, 0.085], [0.052, 0.06], [0.036, 0.04], [0.036, 0.038]], [0, 0, 1], 9), 0.05), ...foot(0.325 + a, s * 0.145, s * -0.12, 0.055),
                soft(rope([[-0.34, 0.42, s * 0.16], [-0.27 - a, 0.28, s * 0.17], [-0.41 - a, 0.15, s * 0.155], [-0.37 - a, 0.05, s * 0.155]], [[0.1, 0.12], [0.064, 0.08], [0.037, 0.044], [0.036, 0.04]], [0, 0, 1], 9), 0.05), ...foot(-0.33 - a, s * 0.155, s * -0.1, 0.075),
            ];
        })),
        // Голова — кирпич: глаза, уши и ноздри на одной линии, поверх воды
        soft(H.blob([-0.02, 0.0, 0], [0.12, 0.095, 0.085]), 0.04),
        soft(H.blob([0.1, -0.012, 0], [0.115, 0.082, 0.066]), 0.04),
        soft(H.blob([0.185, -0.012, 0], [0.056, 0.074, 0.062]), 0.035),
        soft(H.blob([0.0, -0.062, 0], [0.11, 0.055, 0.066]), 0.045),
        soft(H.cord([[-0.04, 0.078, 0], [0.08, 0.07, 0], [0.2, 0.04, 0]], [[0.045, 0.02], [0.036, 0.018], [0.036, 0.018]], 6), 0.03),
        soft(H.blob([0.222, 0.038, 0], [0.018, 0.02, 0.034]), 0.016),
        soft(H.blob([0.178, -0.088, 0], [0.036, 0.018, 0.034]), 0.012),
        ...both((s) => [
            soft(H.blob([-0.02, -0.035, s * 0.055], [0.075, 0.062, 0.042]), 0.035),
            soft(H.blob([0.205, -0.032, s * 0.03], [0.036, 0.04, 0.032]), 0.014),
            // Надбровье и веки
            soft(H.cord([[-0.028, 0.072, s * 0.07], [-0.006, 0.086, s * 0.072], [0.018, 0.074, s * 0.068]], [0.009, 0.0105, 0.008], 6), 0.01),
            soft(H.cord([[-0.024, 0.062, s * 0.078], [-0.002, 0.053, s * 0.08], [0.019, 0.062, s * 0.073]], [0.006, 0.007, 0.006], 6), 0.008),
        ]),
    ];
    const ears = clay(both((s) => [soft(H.blob([-0.088, 0.098, s * 0.07], [0.012, 0.031, 0.026], [s * 0.35, s * -0.95, 0.25]), 0.01)]), {
        cut: both((s) => [soft(H.blob([-0.079, 0.102, s * 0.082], [0.01, 0.023, 0.018], [s * 0.35, s * -0.95, 0.25]), 0.005)]),
    });
    const body = clay(parts, {
        k: 0.05,
        cut: both((s) => [
            soft(H.blob([0.0, 0.066, s * 0.081], [0.0125, 0.0095, 0.012]), 0.005),
            soft(H.blob([0.238, 0.042, s * 0.019], [0.012, 0.0065, 0.008], [0, s * -0.4, 0.5]), 0.004),
            soft(H.cord([[0.243, -0.04, 0], [0.238, -0.072, s * 0.006], [0.215, -0.082, s * 0.03], [0.17, -0.076, s * 0.05]], [0.003, 0.0035, 0.0035, 0.003], 9), 0.006),
        ]),
        // Складки толстой кожи и клочья: шерсть редкая и ложится прядями
        warp: (x, y, z) => noise3(x * 4.5, y * 5, z * 5) * 0.011 + noise3(x * 9, y * 21, z * 21) * 0.0045 * (x < head[0] - 0.08 ? 1 : 0.4),
    });
    const C = { back: hex('#775a3c'), side: hex('#94734c'), belly: hex('#ad9268'), face: hex('#664a32'), nose: hex('#33251d'), foot: hex('#3b2d24'), lid: hex('#2a1e18') };
    const skin = {
        fields: FIELDS, look: [0.05, 0.05, 0.05, 0.03],
        at(p, n) {
            const h = H.back(p); const [f, u, sRaw] = h; const s = Math.abs(sRaw);
            const hd = ramp(head[0] - 0.24, head[0] - 0.03, p[0] + (p[1] - head[1]) * 0.25) * ramp(head[1] - 0.3, head[1] - 0.17, p[1]);
            let color = mix(C.side, C.back, ramp(-0.1, 0.75, n[1]) * 0.8 + noise3(p[0] * 6, p[1] * 6, p[2] * 6) * 0.25);
            color = mix(color, C.belly, ramp(-0.2, -0.8, n[1]) * 0.8 + ramp(0.2, 0.05, Math.abs(p[0] + 0.02)) * ramp(0.05, -0.2, n[1]) * 0.25);
            let long = 0.042 - ramp(0.24, 0.08, p[1]) * 0.03 * (lies ? 0.4 : 1); let way = [-1, -0.45, 0];
            const leg = lies ? ramp(0.09, 0.05, p[1]) * ramp(0.1, 0.16, Math.abs(p[2])) : ramp(0.3, 0.12, p[1]);
            way = mix(way, [-0.25, -1, 0], leg);
            const sole = ramp(0.075, 0.045, p[1]) * leg; color = mix(color, C.foot, sole); let bare = sole * 0.55;
            if (hd > 0.6) {
                color = mix(color, C.face, ramp(0.02, 0.16, f) * 0.75);
                color = mix(color, C.belly, within([f, u, s], [-0.005, 0.03, 0.09], [0.035, 0.022, 0.03], 0.6) * 0.45);
                long = 0.02 - ramp(0.0, 0.2, f) * 0.013; way = H.way([-1, 0.05, 0]);
                const tip = within(h, [0.24, 0.02, 0], [0.026, 0.05, 0.05], 0.35);
                const nostril = within([f, u, s], [0.242, 0.043, 0.019], [0.012, 0.009, 0.011], 0.4);
                color = mix(mix(color, C.nose, tip * 0.75), [0.05, 0.035, 0.03], nostril * 0.9); bare = Math.max(bare, tip * 0.5);
                const line = 1 - ramp(0.017, 0.023, Math.hypot((f + 0.002) / 1.1, (u - CAPY_EYE[1]) / 0.85, (s - 0.078) / 1.6)); color = mix(color, C.lid, line * 0.9); bare = Math.max(bare, line * 0.5);
                const lip = within(h, [0.232, -0.074, 0], [0.02, 0.008, 0.035], 0.5); color = mix(color, C.nose, lip);
            }
            return { tint: [...color, bare], rig: [hd, 0, within(p, up([0, 0.48, 0]), [0.45, 0.28, 0.3], 0.5), 0], comb: packed(way, n, long * (1 - bare * 0.9)) };
        },
    };
    const earSkin = {
        fields: FIELDS, look: [0.05, 0.05, 0.05, 0.03],
        at: (p, n) => { const [f, u, s] = H.back(p); const inner = within([f, u, Math.abs(s)], [-0.076, 0.1, 0.084], [0.02, 0.018, 0.016], 0.5); return { tint: [...mix(C.face, C.nose, inner * 0.7), inner * 0.4], rig: [1, 0, 0, ramp(0.07, 0.1, u)], comb: packed(H.way([-0.4, 1, 0]), n, 0.007) }; },
    };
    const gaze = both((s) => [eye(`${name}-eye`, H.put([CAPY_EYE[0] + 0.004, CAPY_EYE[1], s * CAPY_EYE[2]]), H.way([0.25, 0.12, s]), 0.0165 * k, [[0, '#060403', 1], [0.42, '#070504', 1], [0.55, '#2c1a10', 1], [0.8, '#23150d', 1], [1.05, '#1a110c', 0.9], [1.7, '#1a110c', 0.8]], [1, 0, 0, 0])]);
    return {
        solids: [{ name, shape: body, h: 0.0088, relax: 1, error: 0.0034, skin }, { name: `${name}-ear`, shape: ears, h: 0.0042, relax: 1, error: 0.0018, skin: earSkin }],
        ready: gaze,
        rig: { neck: [head[0] - 0.2, head[1] - 0.09, 0], tail: [-0.55, 0.5 + lift, 0], chest: up([0, 0.45, 0]), ears: [H.put([-0.088, 0.075, 0.07])] },
    };
}

// ─── Кайман ─────────────────────────────────────────────────────────────────

/** Кайман висит у поверхности: вода проходит по y = 0, над ней глаза, ноздри и гребни. */
const CAI_SPINE = [[0.55, -0.045], [0.2, -0.055], [-0.2, -0.06], [-0.55, -0.055], [-0.95, -0.045], [-1.4, -0.05], [-1.85, -0.075]];
const CAI_WIDE = [[0.135, 0.095], [0.185, 0.115], [0.2, 0.12], [0.175, 0.115], [0.115, 0.095], [0.062, 0.075], [0.022, 0.05]];
const caiman = () => {
    const wide = (x) => { let i = 0; while (i < CAI_SPINE.length - 2 && x < CAI_SPINE[i + 1][0]) i += 1; const t = clamp((CAI_SPINE[i][0] - x) / (CAI_SPINE[i][0] - CAI_SPINE[i + 1][0])); return [mix(CAI_WIDE[i], CAI_WIDE[i + 1], t), CAI_SPINE[i][1] + (CAI_SPINE[i + 1][1] - CAI_SPINE[i][1]) * t]; };
    const parts = [
        soft(rope(CAI_SPINE.map(([x, y]) => [x, y, 0]), CAI_WIDE.map(([w, h]) => [w, h]), [0, 1, 0], 24), 0.05),
        // Голова: плоская, широкая у щёк, лопатой к носу
        soft(ball([0.72, -0.025, 0], [0.16, 0.075, 0.125]), 0.05),
        soft(rope([[0.72, -0.02, 0], [0.92, -0.028, 0], [1.1, -0.026, 0], [1.2, -0.024, 0]], [[0.122, 0.05], [0.102, 0.036], [0.088, 0.029], [0.072, 0.026]], [0, 1, 0], 9), 0.03),
        soft(rope([[0.66, -0.07, 0], [0.92, -0.068, 0], [1.17, -0.056, 0]], [[0.112, 0.032], [0.09, 0.024], [0.062, 0.018]], [0, 1, 0], 7), 0.014),
        soft(ball([1.2, 0.0, 0], [0.032, 0.02, 0.036]), 0.02),
        // «Очки»: валик между глазами
        soft(rope([[0.86, 0.022, -0.035], [0.875, 0.028, 0], [0.86, 0.022, 0.035]], 0.011, [0, 1, 0], 5), 0.012),
        ...both((s) => [
            soft(ball([0.8, 0.028, s * 0.06], [0.05, 0.032, 0.033]), 0.03),
            soft(rope([[0.762, 0.049, s * 0.065], [0.8, 0.0615, s * 0.066], [0.838, 0.047, s * 0.06]], 0.0095, [0, 1, 0], 5), 0.01),
            soft(ball([1.205, 0.014, s * 0.016], [0.015, 0.0105, 0.0105]), 0.008),
            soft(ball([0.66, -0.045, s * 0.085], [0.075, 0.055, 0.045]), 0.035),
            // Лапы растопырены и держат равновесие
            soft(rope([[0.38, -0.09, s * 0.14], [0.33, -0.13, s * 0.25], [0.42, -0.17, s * 0.31]], [0.045, 0.034, 0.024], [0, 1, 0], 6), 0.03),
            soft(rope([[-0.5, -0.09, s * 0.14], [-0.44, -0.13, s * 0.28], [-0.58, -0.17, s * 0.36]], [0.055, 0.042, 0.028], [0, 1, 0], 6), 0.03),
        ]),
    ];
    /** Щитки спины: ряды поперёк тела, в ряду 6–8 килей; на хвосте два ряда сходятся в один. */
    const scutes = (x, y, z) => {
        if (x > 0.56 || x < -1.84) return 0;
        const [[w], cy] = wide(x); const top = ramp(-0.01, 0.05, y - cy); if (!top) return 0;
        const long = 0.056; const i = Math.floor(x / long); const fx = x / long - i;
        const ridge = Math.max(0, 1 - Math.abs(fx - 0.42) / 0.5) ** 0.8;
        const tail = ramp(-0.5, -0.9, x);
        const rows = 7; const a = clamp((z / (w * 0.92) + 1) / 2) * rows; const fa = Math.abs(a - Math.floor(a) - 0.5) * 2;
        const keel = Math.max(0, 1 - fa * 1.25) * (Math.abs(z) < w * 0.92 ? 1 : 0);
        const off = Math.abs(Math.abs(z) - w * (0.42 - 0.42 * ramp(-1.15, -1.35, x))); const fin = Math.max(0, 1 - off / 0.02);
        return -(keel * ridge * 0.0085 * (1 - tail) + fin * ridge * 0.036 * tail) * top;
    };
    const body = clay(parts, {
        k: 0.04,
        cut: both((s) => [
            soft(ball([0.803, 0.034, s * 0.086], [0.018, 0.0125, 0.013]), 0.005), soft(ball([1.209, 0.0235, s * 0.017], [0.007, 0.005, 0.004]), 0.003),
            // Рот волной: у каймана он «улыбается»
            soft(rope([[1.245, -0.046, 0], [1.21, -0.045, s * 0.045], [1.1, -0.05, s * 0.07], [0.98, -0.043, s * 0.083], [0.85, -0.052, s * 0.102], [0.7, -0.034, s * 0.128]], 0.004, [0, 1, 0], 16), 0.006),
        ]),
        warp: (x, y, z) => scutes(x, y, z) + noise3(x * 26, y * 30, z * 30) * 0.0022 + noise3(x * 6, y * 7, z * 7) * 0.004,
    });
    const C = { back: hex('#4b4a33'), dark: hex('#25251b'), side: hex('#6d6a45'), belly: hex('#b9ad82'), lip: hex('#8f8558') };
    const skin = {
        fields: FIELDS, look: [0.05, 0.05, 0.05, 0.02],
        at(p, n) {
            const [x, y, z] = p; const cross1 = Math.sin(x * 21 + noise3(x * 4, 3, z * 9) * 2.6);
            let color = mix(C.side, C.back, ramp(-0.1, 0.5, n[1]));
            color = mix(color, C.dark, ramp(0.15, 0.75, cross1) * ramp(0.7, 0.4, x) * 0.75 + ramp(0.1, 0.5, noise3(x * 9, y * 9, z * 9)) * 0.35);
            color = mix(color, C.belly, ramp(-0.35, -0.8, n[1])); color = mix(color, C.lip, x > 0.6 && y < -0.045 ? ramp(-0.045, -0.06, y) * 0.8 : 0);
            // comb.w здесь — размер чешуи: на морде мелкая
            return { tint: [...color, 0], rig: [0, ramp(0.35, -1.85, x) ** 1.4, 0, 0], comb: packed([-1, 0, 0], n, x > 0.6 ? 0.012 : 0.03) };
        },
    };
    const gaze = both((s) => [eye('caiman-eye', [0.803, 0.034, s * 0.071], [0.25, 0.25, s], 0.0175, [[0, '#060504', 1], [0.16, '#060504', 1], [0.24, '#7d6a1c', 1], [0.75, '#a38f33', 1], [0.9, '#2b2616', 1], [1.6, '#2b2616', 0.8]], [0, 0, 0, 0])]);
    return { solids: [{ name: 'caiman', shape: body, h: 0.0072, relax: 0, error: 0.0023, skin }], ready: gaze, rig: { neck: [0.6, 0, 0], tail: [0.35, -0.05, 0], chest: [0, 0, 0], ears: [[0, 0, 9]] } };
};

// ─── Перья ──────────────────────────────────────────────────────────────────

/** Собирает пластины перьев: tint, rig и comb — на вершину. rig[3] — место поперёк пера: 0…1, 0.5 — стержень. */
function plumes() {
    const out = { position: [], normal: [], index: [], tint: [], rig: [], comb: [] };
    const bytes = (list) => list.map((v) => Math.round(clamp(v) * 255));
    const put = (p, n, color, rig, comb, across) => { out.position.push(...p); out.normal.push(...n); out.tint.push(...bytes([...color, 0])); out.rig.push(...bytes([rig[0], rig[1], rig[2], across])); out.comb.push(...bytes(comb)); return out.position.length / 3 - 1; };
    /**
     * Перо: from → way длиной long, шириной wide, up — лицом куда. droop гнёт
     * его к концу, cup выгибает поперёк. color(t, a) — цвет вдоль и поперёк.
     */
    const feather = ({ from, way, up, long, wide, droop = 0, cup = 0.16, color, rig = () => [0, 0, 0], blunt = 0.5, steps = 5, vane = 1 }) => {
        const w = unit(way); const n0 = lay(up, w); const side = cross(w, n0); const rows = [];
        for (let i = 0; i <= steps; i += 1) {
            const t = i / steps; const width = wide * (0.5 + 0.5 * ramp(0, 0.25, t)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - blunt) / (1 - blunt)) ** 2.4)) * 0.5;
            const mid = [0, 1, 2].map((k) => from[k] + w[k] * long * t - n0[k] * droop * t * t); const tilt = unit(sub(n0.map((v) => v), w.map((v) => v * (-2 * droop * t) / long)));
            rows.push([-1, 0, 1].map((a) => {
                const n = unit([0, 1, 2].map((k) => tilt[k] + side[k] * a * cup * 2)); const p = mid.map((v, k) => v + side[k] * a * width - tilt[k] * a * a * cup * width);
                return put(p, n, color(t, a), rig(p, t), packed(w, n, FUR * vane), 0.5 + a * 0.5);
            }));
        }
        for (let i = 0; i < steps; i += 1) for (let a = 0; a < 2; a += 1) { const [p, q] = [rows[i], rows[i + 1]]; out.index.push(p[a], p[a + 1], q[a], p[a + 1], q[a + 1], q[a]); }
    };
    /** Плоское крыло: outline — сетка точек строка за строкой, одна сторона. */
    const web = (rows, flip = false) => {
        const ids = rows.map((row) => row.map(({ p, n, color, rig, comb, across = 0.25 }) => put(p, n, color, rig, comb, across)));
        for (let i = 0; i < ids.length - 1; i += 1) for (let j = 0; j < ids[i].length - 1; j += 1) { const [a, b, c, d] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]]; out.index.push(...(flip ? [a, d, b, b, d, c] : [a, b, d, b, c, d])); }
    };
    const done = (name) => ({ name, position: Float32Array.from(out.position), normal: Float32Array.from(out.normal), index: Uint32Array.from(out.index), tint: Uint8Array.from(out.tint), rig: Uint8Array.from(out.rig), comb: Uint8Array.from(out.comb) });
    return { feather, web, put, done };
}

// ─── Ара ────────────────────────────────────────────────────────────────────

const R = { red: hex('#c81a14'), deep: hex('#8f0f10'), yellow: hex('#efb61e'), green: hex('#3c8a3a'), blue: hex('#1c4fae'), navy: hex('#142a6e'), sky: hex('#2f7fd0'), gold: hex('#f0a818'), white: hex('#efe9e0'), ivory: hex('#e6dcc6'), black: hex('#1b1816'), grey: hex('#4a4540') };
/** Красный ара и сине-жёлтый: какого цвета каждая часть. */
const DRESS = {
    macaw: {
        body: () => R.red, crown: R.red, face: R.white, upper: R.ivory, lower: R.black,
        lesser: () => R.red, median: (t) => mix(R.yellow, R.green, ramp(0.72, 0.95, t)), greater: (t) => mix(R.blue, R.sky, t * 0.4), flight: (t) => mix(R.blue, R.navy, t),
        tail: (t, i) => (i < 4 ? mix(R.red, R.deep, t * 0.4) : mix(R.red, R.blue, ramp(0.1, 0.5, t))), rump: R.sky,
    },
    ararauna: {
        body: (p) => mix(R.sky, R.gold, ramp(-0.015, 0.03, p[0] - 0.12 * (p[1] - 0.2) - Math.abs(p[2]) * 0.1)), crown: hex('#4f9a4a'), face: R.white, upper: R.black, lower: R.black,
        lesser: () => R.sky, median: (t) => mix(R.sky, hex('#2a8fc4'), t), greater: (t) => mix(R.sky, R.blue, t), flight: (t) => mix(R.blue, R.navy, t * 0.8),
        tail: (t) => mix(R.sky, R.blue, t), rump: R.sky,
    },
};
const MACAW_EYE = [0.066, 0.443, 0.049];

function macaw(name) {
    const D = DRESS[name];
    const tailRoot = [-0.075, 0.05, 0]; const tailWay = unit([-0.27, -0.96, 0]);
    const headOf = (p) => ramp(0.325, 0.4, p[1] + p[0] * 0.15); const tailOf = (p) => ramp(0.06, -0.55, p[1]) * (p[0] < 0.02 ? 1 : 0);
    const body = clay([
        soft(ball([0.0, 0.2, 0], [0.074, 0.148, 0.076], [0, 0, -0.26]), 0.05),
        soft(ball([0.036, 0.255, 0], [0.062, 0.095, 0.07], [0, 0, -0.2]), 0.05),
        soft(ball([-0.05, 0.09, 0], [0.045, 0.09, 0.048], [0, 0, -0.28]), 0.05),
        soft(rope([[0.03, 0.3, 0], [0.04, 0.39, 0]], [0.064, 0.058], [1, 0, 0]), 0.04),
        soft(ball([0.042, 0.437, 0], [0.068, 0.058, 0.053]), 0.03),
        soft(ball([0.07, 0.462, 0], [0.042, 0.03, 0.036]), 0.02),
        ...both((s) => [
            soft(ball([0.05, 0.415, s * 0.026], [0.05, 0.04, 0.032]), 0.02),
            soft(ball([0.012, 0.075, s * 0.04], [0.038, 0.062, 0.03], [0, 0, 0.1]), 0.025),
            // Глаз в кольце голой кожи
            soft(ball([MACAW_EYE[0], MACAW_EYE[1], s * 0.042], [0.0175, 0.016, 0.0095]), 0.006),
        ]),
    ], { k: 0.03, cut: both((s) => [soft(ball([MACAW_EYE[0], MACAW_EYE[1], s * 0.055], [0.0092, 0.0088, 0.008]), 0.003)]), warp: (x, y, z) => noise3(x * 24, y * 24, z * 24) * 0.0022 });
    const beak = clay([
        soft(rope([[0.088, 0.45, 0], [0.12, 0.455, 0], [0.148, 0.431, 0], [0.157, 0.396, 0], [0.149, 0.367, 0]], [[0.025, 0.025], [0.022, 0.024], [0.0155, 0.019], [0.0085, 0.0115], [0.003, 0.004]], [0, 1, 0], 14), 0.01),
    ], { k: 0.008 });
    const jaw = clay([
        soft(rope([[0.085, 0.405, 0], [0.115, 0.392, 0], [0.139, 0.398, 0]], [[0.024, 0.021], [0.021, 0.018], [0.013, 0.009]], [0, 1, 0], 8), 0.01),
    ], { k: 0.008 });
    // Два пальца вперёд, два назад: так держатся попугаи
    const feet = clay(both((s) => [
        rope([[0.008, 0.045, s * 0.04], [0.006, 0.018, s * 0.04]], 0.0115),
        ...[-0.013, 0.013].flatMap((b) => [
            rope([[0.006, 0.018, s * 0.04 + b * 0.4], [0.034, 0.012, s * 0.04 + b], [0.046, -0.014, s * 0.04 + b * 1.2]], [0.0095, 0.0085, 0.007], [0, 0, 1], 6),
            rope([[0.046, -0.014, s * 0.04 + b * 1.2], [0.042, -0.034, s * 0.04 + b * 1.2]], [0.006, 0.0015], [0, 0, 1], 4),
            rope([[0.006, 0.018, s * 0.04 + b * 0.4], [-0.026, 0.01, s * 0.04 + b * 1.1], [-0.036, -0.016, s * 0.04 + b * 1.3]], [0.0095, 0.008, 0.005], [0, 0, 1], 6),
        ]),
    ]), { k: 0.008 });
    const plain = (color, gloss, headed) => ({ fields: FIELDS, look: [0.05, 0.05, 0.05, 0.02], at: (p, n) => ({ tint: [...(typeof color === 'function' ? color(p) : color), gloss], rig: [headed ? 1 : 0, 0, 0, 0.5], comb: packed([0, -1, 0], n, 0) }) });
    const skin = {
        fields: FIELDS, look: [0.06, 0.06, 0.06, 0.03],
        at(p, n) {
            const s = Math.abs(p[2]); const hd = headOf(p);
            let color = D.body(p); let bare;
            color = mix(color, D.crown, ramp(0.44, 0.475, p[1]) * ramp(0.0, 0.05, p[0]));
            const cheek = within([p[0], p[1], s], [0.078, 0.423, 0.05], [0.046, 0.037, 0.034], 0.16); color = mix(color, D.face, cheek); bare = cheek * 0.62;
            if (name === 'ararauna') { const bib = within([p[0], p[1], s], [0.066, 0.378, 0.02], [0.05, 0.014, 0.05], 0.35); color = mix(color, R.black, bib); bare *= 1 - bib; }
            color = mix(color, D.rump, ramp(0.1, 0.02, p[1]) * (p[0] < -0.03 ? 0.8 : 0));
            const near = Math.hypot(p[0] - MACAW_EYE[0], p[1] - MACAW_EYE[1]); if (near < 0.014 && s > 0.035) color = mix(color, R.grey, ramp(0.0125, 0.0105, near) * 0.7);
            return { tint: [...color, bare], rig: [hd, tailOf(p) * 0.3, within(p, [0.02, 0.22, 0], [0.09, 0.14, 0.09], 0.5), 0.5], comb: packed([-0.25, -1, 0], n, 0.016 * (1 - bare)) };
        },
    };
    const F = plumes();
    both((s) => {
        // Сложенное крыло лежит вдоль бока; u — к кончику, v — от спины к груди
        const way = unit([-0.37, -0.93, 0]); const over = [0.93, -0.37, 0];
        const at = (u, v, lift = 0) => { const chord = 0.112 * (0.62 + 0.75 * Math.sin(Math.min(1, u * 2.4 + 0.35) * 2.2)) * (1 - u * 0.45); const out = 0.079 - u * 0.075 - (v + 0.02) ** 2 * 0.12 * (1 - u) - ramp(0.0, -0.5, v) * 0.022 - ramp(0.11, -0.05, u) * 0.024; return [0.008 + way[0] * u * 0.46 + over[0] * v * chord, 0.34 + way[1] * u * 0.46 + over[1] * v * chord, s * (out + lift)]; };
        const face = (v) => [over[0] * v * 0.75, over[1] * v * 0.75 + 0.05, s];
        const row = (count, u, long, wide, color, { lift = 0, from = -0.5, to = 0.5, fan = 0.12, blunt = 0.45, sag = 0, steps = 5, step = 0 } = {}) => { for (let i = 0; i < count; i += 1) { const v = from + ((to - from) * (i + 0.5)) / count; F.feather({ from: at(u + step * i, v, lift + (i % 2) * 0.0012 + i * 0.0002), way: add(way, over.map((c) => c * v * -fan)).map((c, k) => (k === 2 ? -s * sag : c)), up: face(v), long: long * (1 - Math.abs(v) * 0.18), wide, color, blunt, cup: 0.1, steps, rig: (p) => [0, tailOf(p) * 0.25, within(p, [0, 0.25, s * 0.07], [0.09, 0.1, 0.05], 0.5) * 0.6] }); } };
        row(6, 0.38, 0.29, 0.03, (t) => D.flight(0.35 + t * 0.65), { lift: 0.001, from: -0.42, to: 0.12, fan: 0.35, blunt: 0.7, sag: 0.1, step: 0.02, steps: 6 });
        row(7, 0.3, 0.2, 0.034, (t) => D.flight(t * 0.5), { lift: 0.004, from: -0.5, to: 0.42, fan: 0.3, blunt: 0.6, sag: 0.1 });
        row(8, 0.225, 0.11, 0.031, D.greater, { lift: 0.0068, sag: 0.05 });
        row(8, 0.155, 0.085, 0.03, D.median, { lift: 0.009, sag: 0.04 });
        row(8, 0.1, 0.066, 0.028, D.lesser, { lift: 0.0108, sag: 0.02, steps: 4 });
        row(7, 0.05, 0.058, 0.028, D.lesser, { lift: 0.0118, sag: 0, steps: 4 });
        row(6, -0.005, 0.056, 0.029, D.lesser, { lift: 0.0112, from: -0.45, to: 0.45, steps: 4 });
        row(5, -0.055, 0.056, 0.03, D.lesser, { lift: 0.01, from: -0.42, to: 0.42, steps: 4 });
        return [];
    });
    // Хвост: длинные перья ступенями, средние длиннее всех
    [[0, 0.6], [0, 0.56], [1, 0.5], [1, 0.44], [2, 0.37], [2, 0.3]].forEach(([, long], i) => both((s) => {
        F.feather({ from: add(tailRoot, [-0.004 * i + 0.016, 0, s * (0.006 + i * 0.0048)]), way: add(tailWay, [0, 0, s * (0.006 + i * 0.012)]), up: [-0.96, 0.27, s * 0.25], long, wide: 0.03, droop: -0.012, cup: 0.12, blunt: 0.55, steps: 8, color: (t) => D.tail(t, i), rig: (p) => [0, tailOf(p), 0] });
        return [];
    }));
    const gaze = both((s) => [eye(`${name}-eye`, [MACAW_EYE[0], MACAW_EYE[1], s * (MACAW_EYE[2] - 0.0035)], [0.3, 0.05, s], 0.0092, [[0, '#050403', 1], [0.42, '#050403', 1], [0.5, '#efe08a', 1], [0.95, '#e8d25a', 1], [1.1, '#3a3028', 1], [1.6, '#3a3028', 0.8]], [1, 0, 0, 0.5])]);
    return {
        solids: [
            { name, shape: body, h: 0.0036, relax: 1, error: 0.0011, skin },
            { name: `${name}-beak`, shape: beak, h: 0.0028, relax: 1, error: 0.0008, skin: plain((p) => mix(D.upper, R.black, name === 'macaw' ? ramp(0.38, 0.367, p[1]) + ramp(0.1, 0.092, p[0]) * 0.3 : 0), 0.8, true) },
            { name: `${name}-jaw`, shape: jaw, h: 0.0028, relax: 1, error: 0.0008, skin: plain(D.lower, 0.8, true) },
            { name: `${name}-feet`, shape: feet, h: 0.0026, relax: 1, error: 0.0013, skin: plain(R.grey, 0.45, false) },
        ],
        ready: [F.done(`${name}-plumes`), ...gaze],
        rig: { neck: [0.028, 0.35, 0], tail: tailRoot, chest: [0, 0.2, 0], ears: [[0, 0, 9]] },
    };
}

// ─── Летящие ────────────────────────────────────────────────────────────────

/**
 * Крыло в полёте: u — от плеча к кончику, v — от передней кромки к задней.
 * Лицо и изнанка — разные листы со своими красками. rig: [0, u, 0, поперёк пера].
 */
function wings(F, { span, chord, sweep, notch, top, under, feathers, cols = 14, rows = 5, thin = 0.002, lift = 0.0 }) {
    both((s) => {
        [[top, 1], [under, -1]].forEach(([color, face]) => {
            const grid = Array.from({ length: rows + 1 }, (_, i) => Array.from({ length: cols + 1 }, (_c, j) => {
                const u = j / cols; const v = i / rows; const deep = chord(u) * (v > 0.99 ? 1 - notch * (0.5 + 0.5 * Math.cos(u * feathers * 2 * Math.PI)) * ramp(0.1, 0.45, u) : 1);
                const p = [sweep(u) - v * deep, lift + Math.sin(u * 2.4) * 0.05 * span - v * v * 0.05 * chord(u) + face * thin, s * (0.03 * span + u * span)];
                return { p, n: unit([0.1 * (0.5 - v), face, 0]), color: color(u, v), rig: [0, u, 0], comb: packed([-1, 0, s * 0.3 * u], [0, face, 0], FUR * 0.6), across: (u * feathers) % 1 };
            }));
            F.web(grid, s * face > 0);
        });
        return [];
    });
}

function flyer(name) {
    const D = DRESS[name]; const F = plumes();
    const spine = [[0.23, 0.0], [0.19, 0.02], [0.1, 0.02], [-0.02, 0.0], [-0.14, 0.0], [-0.2, 0.0]]; const wide = [0.004, 0.028, 0.044, 0.062, 0.05, 0.02];
    F.web(spine.map(([x, y], i) => Array.from({ length: 9 }, (_, j) => { const a = (j / 8) * Math.PI * 2; const n = [0, Math.cos(a), Math.sin(a)]; const p = [x, y + n[1] * wide[i], n[2] * wide[i]]; const c = i < 2 ? (i ? D.face : D.upper) : (i === 2 ? D.crown : D.body([n[1] < 0.1 ? 0.2 : -0.2, 0.2, 0])); return { p, n, color: c, rig: [0, 0, 0], comb: packed([-1, 0, 0], n, 0.016) }; })), true);
    const paint = (u, v) => (v < 0.26 ? D.lesser() : (v < 0.44 ? D.median(v * 1.6) : (v < 0.62 ? D.greater(v) : D.flight(0.2 + u * 0.8))));
    wings(F, {
        span: 0.5, feathers: 9, notch: 0.17, lift: 0.02, cols: 18, rows: 4,
        chord: (u) => 0.2 * Math.sqrt(Math.max(0.02, 1 - ((u - 0.25) / 0.78) ** 2 * (u > 0.25 ? 1 : 0))) * (0.9 + 0.1 * u), sweep: (u) => 0.1 + 0.045 * Math.sin(u * 3) - ramp(0.45, 1, u) * 0.12,
        top: paint, under: (u, v) => (name === 'macaw' ? mix(R.red, R.deep, v * 0.6 + u * 0.3) : mix(R.gold, hex('#c98a1a'), v * 0.5 + u * 0.3)),
    });
    [0, 1, 2, 3].forEach((i) => both((s) => {
        [1, -1].forEach((face) => F.feather({ from: [-0.15, 0.004 * face - i * 0.001, s * (0.006 + i * 0.006)], way: [-1, -0.04, s * (0.01 + i * 0.03)], up: [0, face, 0], long: 0.55 - i * 0.09, wide: 0.034, color: (t) => (face > 0 || name === 'ararauna' ? D.tail(t, i) : R.deep), steps: 5, cup: 0.05 * face }));
        return [];
    }));
    return { solids: [], ready: [{ ...F.done(name === 'macaw' ? 'flying' : 'flyingBlue') }], rig: { neck: [0, 0, 0], tail: [0.05, 0.02, 0], chest: [0, 0, 0], ears: [[0, 0, 9]] } };
}

/** Морфо: сверху синий металл с чёрной каймой, снизу бурый с глазками. */
function morpho() {
    const F = plumes(); const C = { blue: hex('#1f7df2'), light: hex('#7cc6ff'), black: hex('#0d0b10'), brown: hex('#5a4028'), eye: hex('#d8b25a'), white: hex('#e9eef4') };
    const pair = (shape, dot2) => both((s) => {
        [1, -1].forEach((face) => {
            const N = 3; const M = 10;
            const grid = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: M + 1 }, (_c, j) => {
                const r = i / N; const [x, z] = shape(j / M); const p = [x * r + (1 - r) * 0.02, face * 0.004 + 0.01, s * (z * r + 0.012)]; const u = clamp(Math.abs(z * r));
                const rim = ramp(0.8, 0.9, r);
                const spot = face < 0 ? dot2.reduce((m, [cx, cz, cr]) => Math.max(m, 1 - ramp(cr * 0.7, cr, Math.hypot(x * r - cx, z * r - cz))), 0) : 0;
                const color = face > 0 ? mix(mix(C.light, C.blue, ramp(0.1, 0.55, r)), C.black, rim) : mix(mix(C.brown, C.black, rim * 0.5), C.eye, spot);
                return { p, n: [0, face, 0], color, rig: [0, u, 0], comb: packed([-0.4, 0, s], [0, face, 0], 0.03), across: 0.25 };
            }));
            F.web(grid, s * face < 0);
        });
        return [];
    });
    // Контуры крыльев от корня по кругу: x — вперёд, z — вбок
    const outline = (list) => (t) => { const at = t * (list.length - 1); const i = Math.min(list.length - 2, Math.floor(at)); return mix(list[i], list[i + 1], at - i); };
    const fore = outline([[0.06, 0.0], [0.26, 0.24], [0.44, 0.6], [0.5, 0.92], [0.42, 1.0], [0.26, 0.92], [0.12, 0.84], [0.02, 0.72], [-0.02, 0.5], [-0.03, 0.25], [-0.02, 0.0]]);
    const hind = outline([[0.03, 0.0], [0.04, 0.3], [0.02, 0.56], [-0.08, 0.7], [-0.24, 0.72], [-0.4, 0.64], [-0.52, 0.5], [-0.62, 0.36], [-0.6, 0.22], [-0.46, 0.1], [-0.2, 0.0]]);
    pair(fore, [[0.3, 0.7, 0.07], [0.16, 0.62, 0.06]]); pair(hind, [[-0.2, 0.5, 0.075], [-0.34, 0.42, 0.07], [-0.44, 0.3, 0.055]]);
    F.web([[0.3, 0.012], [0.22, 0.03], [0.05, 0.035], [-0.2, 0.022], [-0.34, 0.006]].map(([x, w]) => Array.from({ length: 7 }, (_, j) => { const a = (j / 6) * Math.PI * 2; return { p: [x, Math.cos(a) * w, Math.sin(a) * w], n: [0, Math.cos(a), Math.sin(a)], color: C.black, rig: [0, 0, 0], comb: [0, 0.5, 0.5, 0.2] }; })), true);
    return { solids: [], ready: [F.done('morpho')], rig: { neck: [0, 0, 0], tail: [0, 0.01, 0], chest: [0, 0, 0], ears: [[0, 0, 9]] } };
}

// ─── Речной дельфин ─────────────────────────────────────────────────────────

/** Бото: розовый, с длинным клювом, крутым лбом и низким гребнем вместо плавника. */
function boto() {
    const spine = [[0.72, 0.03, 0], [0.45, 0.02, 0], [0.1, 0.01, 0], [-0.3, 0.0, 0], [-0.7, 0.0, 0], [-1.02, 0.01, 0]];
    const parts = [
        soft(rope(spine, [[0.12, 0.135], [0.18, 0.2], [0.205, 0.225], [0.165, 0.195], [0.07, 0.11], [0.028, 0.055]], [0, 1, 0], 18), 0.06),
        soft(ball([0.74, 0.1, 0], [0.13, 0.115, 0.115]), 0.06),
        soft(rope([[0.8, 0.0, 0], [1.02, -0.028, 0], [1.24, -0.02, 0]], [[0.05, 0.036], [0.028, 0.019], [0.02, 0.013]], [0, 1, 0], 8), 0.05),
        soft(rope([[0.76, -0.045, 0], [1.0, -0.062, 0], [1.22, -0.046, 0]], [[0.05, 0.03], [0.026, 0.016], [0.018, 0.011]], [0, 1, 0], 8), 0.02),
        soft(rope([[0.1, 0.2, 0], [-0.14, 0.255, 0], [-0.42, 0.18, 0]], [[0.018, 0.05], [0.02, 0.06], [0.012, 0.03]], [0, 1, 0], 8), 0.05),
        ...both((s) => [
            soft(ball([0.42, -0.13, s * 0.23], [0.17, 0.02, 0.09], [s * 0.45, s * 0.75, -0.2]), 0.03),
            soft(ball([-1.1, 0.012, s * 0.13], [0.11, 0.016, 0.16], [0, s * 0.45, 0]), 0.025),
            soft(ball([0.75, -0.02, s * 0.085], [0.07, 0.06, 0.04]), 0.03),
        ]),
    ];
    const body = clay(parts, {
        k: 0.05, cut: both((s) => [soft(rope([[1.26, -0.034, 0], [1.1, -0.043, s * 0.024], [0.9, -0.034, s * 0.045], [0.78, -0.016, s * 0.1]], 0.003, [0, 1, 0], 9), 0.006)]),
        // Складки шеи: у бото она гибкая
        warp: (x, y, z) => Math.max(0, 1 - Math.abs(x - 0.56) / 0.09) * Math.sin(x * 210) * 0.002 + noise3(x * 5, y * 5, z * 5) * 0.004,
    });
    const C = { pink: hex('#ea9090'), pale: hex('#f4bdb6'), grey: hex('#9b8489'), eye: hex('#15100f') };
    const skin = {
        fields: FIELDS, look: [0.04, 0.04, 0.04, 0.02],
        at(p, n) {
            const [x, y, z] = p; const patch = noise3(x * 4 + 3, y * 6, z * 6) + noise3(x * 11, y * 13, z * 13) * 0.45;
            let color = mix(C.pink, C.pale, ramp(0.1, -0.7, n[1]) * 0.8); color = mix(color, C.grey, clamp(ramp(0.3, 0.9, n[1]) * 0.55 + ramp(0.15, 0.6, patch) * 0.5));
            const e = Math.hypot(x - 0.77, y - 0.035, Math.abs(z) - 0.105); color = mix(color, C.eye, 1 - ramp(0.009, 0.014, e));
            return { tint: [...color, 0.6], rig: [0, ramp(0.0, -1.15, x) ** 1.3, 0, 0], comb: packed([-1, 0, 0], n, 0) };
        },
    };
    return { solids: [{ name: 'boto', shape: body, h: 0.011, relax: 1, error: 0.003, skin }], ready: [], rig: { neck: [0.55, 0, 0], tail: [0, 0, 0], chest: [0, 0, 0], ears: [[0, 0, 9]] } };
}

/** Кого лепить: тела для сетки, готовые части и опоры костей. */
export const BEASTS = {
    jaguar, capybara: () => capybara('capybara', CAPY.stand), resting: () => capybara('resting', CAPY.rest), caiman,
    macaw: () => macaw('macaw'), ararauna: () => macaw('ararauna'), flying: () => flyer('macaw'), flyingBlue: () => flyer('ararauna'), morpho, boto,
};
export { FIELDS };
