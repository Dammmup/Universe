import * as THREE from 'three';
import { FIBER, neurons, tracts } from '../data/mindPlan';
import { grainTexture } from './grain';
import { mergeParts } from './mergeParts';
import { modelStore } from './modelStore';
import { readSolids } from './solids';

const SHELL = ['cortex', 'bell', 'stem'];
/** Насколько далеко по коре расходится свет одного нейрона. */
const REACH = 1.15;

function geometry(attributes, index) {
    const g = new THREE.BufferGeometry();
    Object.entries(attributes).forEach(([name, [data, size]]) => g.setAttribute(name, new THREE.BufferAttribute(data, size)));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
}

/** Каждой вершине — три ближайших нейрона и сила их света: ими вспыхивает кора. */
export function nearest(position, cells) {
    const n = position.length / 3; const who = new Float32Array(n * 3); const how = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) {
        const best = [[9e9, 0], [9e9, 0], [9e9, 0]];
        cells.forEach(({ pos }, id) => {
            const d = (position[i * 3] - pos[0]) ** 2 + (position[i * 3 + 1] - pos[1]) ** 2 + (position[i * 3 + 2] - pos[2]) ** 2;
            if (d < best[2][0]) { best[2] = [d, id]; best.sort((a, b) => a[0] - b[0]); }
        });
        best.forEach(([d, id], k) => { who[i * 3 + k] = id; how[i * 3 + k] = Math.exp(-d / (REACH * REACH)); });
    }
    return { who, how };
}

/** Волокна одной сеткой: лента в две вершины на точку, ширину даёт шейдер. */
export function fiberData(fibers, cells) {
    const n = fibers.length * FIBER * 2;
    const position = new Float32Array(n * 3); const ahead = new Float32Array(n * 3); const strand = new Float32Array(n * 4); const ends = new Float32Array(n * 2);
    const index = new Uint32Array(fibers.length * (FIBER - 1) * 6); let v = 0; let t = 0;
    const close = (p, at) => cells.reduce((best, { pos }, id) => { const d = Math.hypot(pos[0] - p[at], pos[1] - p[at + 1], pos[2] - p[at + 2]); return d < best[0] ? [d, id] : best; }, [9e9, 0])[1];
    fibers.forEach(({ points: p }, f) => {
        const tips = [close(p, 0), close(p, (FIBER - 1) * 3)]; const seed = (f * 0.6180339) % 1;
        for (let i = 0; i < FIBER; i += 1) {
            const a = Math.max(0, i - 1) * 3; const b = Math.min(FIBER - 1, i + 1) * 3; const l = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]) || 1;
            for (let side = -1; side <= 1; side += 2) {
                for (let k = 0; k < 3; k += 1) { position[v * 3 + k] = p[i * 3 + k]; ahead[v * 3 + k] = (p[b + k] - p[a + k]) / l; }
                strand.set([i / (FIBER - 1), side, seed, 0], v * 4); ends.set(tips, v * 2);
                v += 1;
            }
            if (i) { const q = v - 4; index.set([q, q + 1, q + 2, q + 2, q + 1, q + 3], t); t += 6; }
        }
    });
    return { position, ahead, strand, ends, index };
}

const strands = new Map();

/** Те же волокна, но звеном через step точек: index на вершины fiberData. */
export function longLinks(fibers, step) {
    const stops = [...Array(Math.ceil((FIBER - 1) / step)).keys()].map((i) => i * step).concat(FIBER - 1); const index = new Uint32Array(fibers * (stops.length - 1) * 6);
    for (let f = 0, t = 0; f < fibers; f += 1) {
        for (let i = 1; i < stops.length; i += 1, t += 6) { const [q, r] = [stops[i - 1], stops[i]].map((s) => (f * FIBER + s) * 2); index.set([q, q + 1, r, r, q + 1, r + 1], t); }
    }
    return index;
}

/**
 * Проводящие пути: share — доля волокон, слабому устройству хватает части;
 * step — длина звена: у мозга величиной с ладонь изгибы мельче точки.
 */
export function fiberGeometry(share, step = 1) {
    const key = `${share}/${step}`;
    if (!strands.has(key)) {
        if (step > 1) {
            const { attributes } = fiberGeometry(share); const g = new THREE.BufferGeometry();
            Object.entries(attributes).forEach(([name, a]) => g.setAttribute(name, a));
            strands.set(key, g.setIndex(new THREE.BufferAttribute(longLinks(attributes.position.count / (FIBER * 2), step), 1)));
        } else {
            const d = fiberData(tracts(share), neurons());
            strands.set(key, geometry({ position: [d.position, 3], aAhead: [d.ahead, 3], aStrand: [d.strand, 4], aEnds: [d.ends, 2] }, d.index));
        }
    }
    return strands.get(key);
}

function dress(buffer) {
    const parts = readSolids(buffer); const cells = neurons();
    // Знак — сторона мозга, число — ткань: 1 — кора, 2 — мозжечок, 0 — ствол
    const shell = mergeParts(parts.filter((p) => SHELL.includes(p.kind)).map((p) => ({ ...p, sort: SHELL.indexOf(p.kind) })), { keys: ['sort'], mark: (v, side) => (v === 2 ? 0 : side * (v + 1)) });
    const { who, how } = nearest(shell.position, cells);
    return {
        shell: geometry({ position: [shell.position, 3], normal: [shell.normal, 3], aSky: [shell.sky, 1], aSort: [shell.sort, 1], aWho: [who, 3], aHow: [how, 3] }, shell.index),
        cells: Object.fromEntries(parts.filter((p) => !SHELL.includes(p.kind)).map((p) => [p.name, geometry({ position: [p.position, 3], normal: [p.normal, 3], aSky: [p.sky, 1] }, p.index)])),
    };
}

/** Мозг в трёх подробностях. Зерно считается заодно: к приходу зрителя готово и оно. */
export const [requestMind, useMindModel] = modelStore('mind', 'Мозг не загрузился', (buffer) => { grainTexture(); return dress(buffer); });
