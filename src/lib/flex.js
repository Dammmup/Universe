import { JOINTS } from '../data/humanJoints.js';

/**
 * Какая точка фигуры какой мышцей движется: [бицепс, бедро, икра, грудь].
 * Вес плавно сходит к нулю у суставов и на краях мышцы, поэтому кожа и мышцы
 * под ней вздуваются вместе и нигде не рвутся.
 */
const ease = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Доля вдоль кости и поворот вокруг неё (0 — вперёд, π/2 — наружу). */
export function onBone(x, y, z, from, to) {
    const ax = to[0] - from[0]; const ay = to[1] - from[1]; const az = to[2] - from[2];
    const l2 = ax * ax + ay * ay + az * az;
    const px = x - from[0]; const py = y - from[1]; const pz = z - from[2];
    const t = (px * ax + py * ay + pz * az) / l2;
    const rx = px - ax * t; const rz = pz - az * t; const ry = py - ay * t;
    return { t, angle: Math.atan2(rx, rz), r: Math.hypot(rx, ry, rz) };
}

export function flexAt(px, y, z, out = [0, 0, 0, 0]) {
    const x = Math.abs(px);
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
    if (y > 1 && x > 0.75) {
        const b = onBone(x, y, z, JOINTS.upperarm01[0], JOINTS.lowerarm01[0]);
        out[0] = ease(0.12, 0.5, b.t) * ease(1.02, 0.68, b.t) * ease(1.7, 0.5, Math.abs(b.angle + 0.2)) * ease(0.32, 0.24, b.r);
    } else if (y > -1.6 && y < 0.3 && x < 0.9) {
        const b = onBone(x, y, z, JOINTS.upperleg01[0], JOINTS.lowerleg01[0]);
        out[1] = ease(0.08, 0.42, b.t) * ease(1.0, 0.7, b.t) * ease(2.0, 0.9, Math.abs(b.angle - 0.2)) * ease(0.02, 0.12, x);
    } else if (y <= -1.45 && y > -3) {
        const b = onBone(x, y, z, JOINTS.lowerleg01[0], JOINTS.foot[0]);
        out[2] = ease(0.0, 0.2, b.t) * ease(0.6, 0.3, b.t) * ease(1.5, 2.5, Math.abs(b.angle));
    }
    if (y > 0.7 && y < 2.5 && x < 0.7) out[3] = ease(0.7, 1.6, y) * ease(2.5, 2.1, y) * ease(-0.05, 0.3, z) * ease(0.72, 0.4, x);
    return out;
}
