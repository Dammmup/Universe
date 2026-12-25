import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { dice } from '../data/cellPlan';
import { grainTexture } from './grain';
import { mergeParts } from './mergeParts';
import { readSolids } from './solids';

/** Из чего сделана клетка. Порядок — номер вида в шейдере (shaders/cell.js). */
export const KINDS = ['membrane', 'neighbour', 'envelope', 'nucleolus', 'chromatin', 'er', 'golgi', 'tubule', 'mito', 'myelin'];

const NAMES = { sky: 'aSky', paint: 'aPaint', run: 'aRun', sort: 'aKind' };
function geometryOf(data) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
    Object.entries(NAMES).forEach(([k, name]) => { if (data[k]) g.setAttribute(name, new THREE.BufferAttribute(data[k], 1)); });
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    g.computeBoundingSphere();
    return g;
}

/**
 * Точки на поверхности части, поровну на единицу площади: так на листах сети
 * сидят рибосомы, а в мембране — каналы. keep(p, n, paint, run) отбирает.
 */
export function scatter(part, count, seed, keep = () => true) {
    const { position: P, normal: N, index: I } = part;
    const sum = new Float32Array(I.length / 3); let all = 0;
    for (let f = 0; f < sum.length; f += 1) {
        const [a, b, c] = [I[f * 3] * 3, I[f * 3 + 1] * 3, I[f * 3 + 2] * 3];
        const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2]; const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
        all += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); sum[f] = all;
    }
    const rnd = dice(seed); const out = [];
    for (let i = 0; i < count * 30 && out.length < count; i += 1) {
        const goal = rnd() * all; let lo = 0; let hi = sum.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < goal) lo = m + 1; else hi = m; }
        const s = Math.sqrt(rnd()); const t = rnd(); const w = [1 - s, s * (1 - t), s * t];
        const at = (list, size) => Array.from({ length: size }, (_, k) => w.reduce((v, q, j) => v + q * list[I[lo * 3 + j] * size + k], 0));
        const p = at(P, 3); const n = at(N, 3); const l = Math.hypot(...n) || 1; const paint = part.paint ? at(part.paint, 1)[0] : 0; const run = part.run ? at(part.run, 1)[0] : 0;
        const unit = n.map((v) => v / l);
        if (keep(p, unit, paint, run)) out.push({ p, n: unit, sky: at(part.sky, 1)[0] });
    }
    return out;
}

function dress(buffer) {
    const parts = readSolids(buffer);
    const join = (list) => geometryOf(mergeParts(list.map((p) => ({ ...p, sort: KINDS.indexOf(p.kind) })), { keys: ['sort'], carry: ['paint', 'run'] }));
    const of = (...kinds) => parts.filter((p) => kinds.includes(p.kind));
    const named = Object.fromEntries(parts.map((p) => [p.name, p]));
    return {
        // Оболочки отдельно: при протечке в них дыры, остальному это не нужно
        shell: join(of('membrane', 'neighbour')),
        core: join(of('envelope', 'nucleolus', 'chromatin', 'er', 'golgi', 'tubule', 'mito')),
        wrap: join(of('myelin')),
        far: geometryOf(named.distant),
        tools: Object.fromEntries(of('tool').map((p) => [p.name, geometryOf(p)])),
        // Рибосомы сидят на шероховатой сети и на ядре, каналы — в мембране
        ribosomes: scatter(named.er, 1400, 3),
        channels: scatter(named.soma, 90, 8, (p, n, paint) => paint < 0.02 && p[2] > -1.2 && p[0] > -7 && p[1] < 4.4 && p[1] > -3.4 && n[2] > -0.3),
        gates: scatter(named.bouton, 44, 12, (p, n, paint, run) => paint < 0.02 && n[2] > -0.4 && [0.347, 0.543, 0.728].some((t) => Math.abs(run - 0.32 - t * 0.26) < 0.0035)),
    };
}

const pending = {}; const ready = {};

/**
 * Загружает клетку. Повторные вызовы получают то же самое. light — облегчённая
 * копия (scripts/lighten.mjs): для лёгкого режима и миров «Итога».
 */
export function requestCell(light = false) {
    const file = light ? 'cell-lo' : 'cell';
    if (!pending[file]) {
        pending[file] = fetch(`/models/${file}.bin`).then((r) => { if (!r.ok) throw new Error(`Клетка не загрузилась — ответ ${r.status}`); return r.arrayBuffer(); })
            // Зерно считается здесь же: к приходу зрителя готово и оно
            .then((buffer) => { grainTexture(); ready[file] = dress(buffer); return ready[file]; })
            // Сеть могла оборваться: следующий приход попробует снова
            .catch((error) => { delete pending[file]; throw error; });
    }
    return pending[file];
}

/** Клетка или null, пока грузится; ошибку ловит SceneBoundary. */
export function useCell(light = false) {
    const [state, setState] = useState(() => ({ value: ready[light ? 'cell-lo' : 'cell'] ?? null, error: null }));
    useEffect(() => {
        let alive = true;
        requestCell(light).then((value) => { if (alive) setState({ value, error: null }); }, (error) => { if (alive) setState({ value: null, error }); });
        return () => { alive = false; };
    }, [light]);
    if (state.error) throw state.error;
    return state.value;
}
