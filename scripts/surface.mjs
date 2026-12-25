/** Разметка фигуры: точки на коже по лучам и точки под кожей на глубине. */
import fs from 'node:fs';
import { buildHuman } from '../src/lib/humanMesh.js';
import { JOINTS } from '../src/data/humanJoints.js';
import { makeRaycaster } from './raycast.mjs';

export function loadSkin() {
    const file = fs.readFileSync('public/models/human.bin');
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const human = buildHuman(buffer, 1);
    const { position: P, normal: N, index: T } = human.body;
    const cast = makeRaycaster(P, T);
    const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
    /** Луч из o вдоль d; точка отступает от кожи на depth к началу луча или вглубь. */
    const shoot = (o, d, depth) => {
        const t = cast(...o, ...d);
        if (!Number.isFinite(t)) throw new Error(`Луч мимо фигуры: ${o} ${d}`);
        return o.map((v, k) => v + d[k] * (t + depth));
    };
    const rad = Math.PI / 180;
    const bone = (from, to) => (t, deg, depth = 0) => {
        const axis = norm(to.map((v, k) => v - from[k]));
        const ahead = norm([-axis[0] * axis[2], -axis[1] * axis[2], 1 - axis[2] * axis[2]]);
        const out = [ahead[1] * axis[2] - ahead[2] * axis[1], ahead[2] * axis[0] - ahead[0] * axis[2], ahead[0] * axis[1] - ahead[1] * axis[0]];
        const s = out[0] < 0 ? -1 : 1;
        const d = ahead.map((v, k) => v * Math.cos(deg * rad) + s * out[k] * Math.sin(deg * rad));
        return shoot(from.map((v, k) => v + (to[k] - v) * t), d, -depth);
    };
    const J = (n) => JOINTS[n][0];
    return {
        P, N, T, cast, J, tail: (n) => JOINTS[n][1],
        front: (x, y, depth = 0) => shoot([x + 1e-4, y, 3], [0, 0, -1], depth),
        rear: (x, y, depth = 0) => shoot([x + 1e-4, y, -3], [0, 0, 1], depth),
        top: (x, z, depth = 0) => shoot([x, 5, z], [0, -1, 0], depth),
        side: (y, z, depth = 0) => shoot([3, y, z], [-1, 0, 0], depth),
        trunk: (y, deg, depth = 0) => shoot([1e-4, y, y > 2.5 ? 0 : -0.02], [Math.sin(deg * rad), 0, Math.cos(deg * rad)], -depth),
        arm: bone(J('upperarm01'), J('lowerarm01')), fore: bone(J('lowerarm01'), J('wrist')),
        thigh: bone(J('upperleg01'), J('lowerleg01')), shank: bone(J('lowerleg01'), J('foot')),
        /** Внутри ли тела точка: луч наружу пересекает кожу. */
        inside: (p) => { let n = 0; let o = [...p]; for (let i = 0; i < 12; i += 1) { const t = cast(...o, 0.13, 0.02, 0.99); if (!Number.isFinite(t)) break; n += 1; o = [o[0] + 0.13 * (t + 1e-4), o[1] + 0.02 * (t + 1e-4), o[2] + 0.99 * (t + 1e-4)]; } return n % 2 === 1; },
    };
}
