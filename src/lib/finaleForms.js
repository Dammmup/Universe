import * as THREE from 'three';
import { SCALES } from '../data/scales';
import { WORLDS, angleOf } from '../data/finalePlan';

/** Ленты итога: нить через все миры и дуги найденных сюжетов. */

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const TONES = [SCALES[0].tone, ...WORLDS.map((w) => w.tone), SCALES[0].tone].map((c) => new THREE.Color(c));
const onRing = (a, r, y = 0) => V(-Math.sin(a) * r, y, Math.cos(a) * r);

/** Точка пути: s — от 0 (центр) через миры 1…7 к 8 (снова центр). */
export function pathAt(s, ring) {
    const n = WORLDS.length; const j = Math.min(n, Math.floor(s)); const t = s - j; const lift = Math.sin(Math.PI * t);
    if (j === 0) return onRing(angleOf(0) + (t - 1) * 1.95, ring * t ** 0.85, lift * 0.34);
    if (j === n) return onRing(angleOf(n - 1) + t * 1.95, ring * (1 - t) ** 0.85, -lift * 0.34);
    return onRing(angleOf(j - 1) + ((angleOf(1) - angleOf(0)) * t), ring, lift * (j % 2 ? 0.2 : -0.2));
}

/** Складывает ломаные в ленту: у каждой точки две вершины по разные стороны. */
function ribbon(lines) {
    const pos = []; const ahead = []; const way = []; const how = []; const color = []; const index = [];
    lines.forEach(({ points, ways, seed, colors, strand = 0 }) => {
        points.forEach((p, i) => {
            const a = points[Math.max(0, i - 1)]; const b = points[Math.min(points.length - 1, i + 1)]; const at = pos.length / 3; const c = colors(i / (points.length - 1));
            [-1, 1].forEach((side) => { pos.push(p.x, p.y, p.z); ahead.push(b.x - a.x, b.y - a.y, b.z - a.z); way.push(...ways(i)); how.push(side, strand, seed); color.push(c.r, c.g, c.b); });
            if (i < points.length - 1) index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
        });
    });
    const g = new THREE.BufferGeometry();
    [['position', pos, 3], ['aAhead', ahead, 3], ['aWay', way, 2], ['aHow', how, 3], ['aColor', color, 3]].forEach(([k, data, size]) => g.setAttribute(k, new THREE.Float32BufferAttribute(data, size)));
    g.setIndex(index);
    return g;
}

/** Просвет между нитью и стеклом. */
const CLEAR = 1.07;
/** Нить — пучок волокон: расходятся между мирами и сходятся у стекла. */
export function threadGeometry(ring, low = false) {
    const strands = low ? 4 : 9; const steps = low ? 30 : 56; const n = WORLDS.length; const lines = [];
    const centers = WORLDS.map((_, i) => onRing(angleOf(i), ring));
    for (let j = 0; j <= n; j += 1) {
        const ends = [centers[j - 1], centers[j]].filter(Boolean);
        const fit = Array.from({ length: 401 }, (_, i) => j + i / 400).filter((s) => s < n + 0.9999 && ends.every((c) => pathAt(s, ring).distanceTo(c) > CLEAR));
        const [from, to] = [fit[0], fit[fit.length - 1]];
        for (let k = 0; k < strands; k += 1) {
            const ss = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
            const points = ss.map((s, i) => {
                const p = pathAt(s, ring); const q = i / steps; const ahead = pathAt(Math.min(to, s + 0.002), ring).sub(pathAt(Math.max(from, s - 0.002), ring)).normalize();
                const side = V().crossVectors(ahead, UP).normalize(); const up = V().crossVectors(side, ahead);
                const open = 0.012 + 0.115 * Math.sin(Math.PI * q) ** 0.8 * (0.45 + 0.55 * ((k * 0.618) % 1)); const turn = (k / strands) * Math.PI * 2 + q * 5.2 * (k % 2 ? 1 : -1);
                return p.addScaledVector(side, Math.cos(turn) * open).addScaledVector(up, Math.sin(turn) * open);
            });
            const a = TONES[j]; const b = TONES[j + 1];
            lines.push({ points, strand: k, seed: ((k + 1) * 0.618 + j * 0.27) % 1, ways: (i) => [ss[i], i / steps], colors: (q) => a.clone().lerp(b, q) });
        }
    }
    return ribbon(lines);
}

/** Дуги сюжетов над кольцом; tone(kind) — цвет вида. */
export function arcsGeometry(links, ring, tone) {
    const steps = 96;
    const lines = links.map(({ kind, from, to }, i) => {
        const a = onRing(angleOf(from), ring); const b = onRing(angleOf(to), ring); const c = new THREE.Color(tone(kind)); const seed = (i * 0.618) % 1;
        let curve;
        if (from === to) {
            // Сюжет одного масштаба: спутник на орбите вокруг своего шара
            const tip = new THREE.Quaternion().setFromAxisAngle(V().set(Math.cos(seed * 6.3), 0, Math.sin(seed * 6.3)), 0.34 + seed * 0.3);
            const lap = Array.from({ length: 24 }, (_, k) => { const t = ((k / 24) + seed) * Math.PI * 2; return V().set(Math.cos(t) * 1.33, 0, Math.sin(t) * 1.33).applyQuaternion(tip).add(a); });
            curve = new THREE.CatmullRomCurve3(lap, true);
        } else {
            const far = a.distanceTo(b); const lean = (p, q) => p.clone().add(q.clone().sub(p).normalize().multiplyScalar(0.55)).addScaledVector(UP, 0.9);
            const p = lean(a, b); const q = lean(b, a); const top = 0.5 + far * 0.24 + seed * 0.35;
            const pull = (u) => u.clone().multiplyScalar(0.72).setY(top + 0.6);
            curve = new THREE.CubicBezierCurve3(p, pull(p), pull(q), q);
        }
        const dashes = Math.max(3, Math.round(curve.getLength() * 1.5));
        return { points: curve.getPoints(steps), seed, ways: (k) => [dashes, k / steps], colors: () => c };
    });
    return ribbon(lines);
}
