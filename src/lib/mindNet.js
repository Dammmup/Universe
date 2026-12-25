/**
 * Граф «Разума»: нейроны на своих местах в мозге (data/mindPlan.js) и связи
 * между ними. Без отрисовки: по графу ходит движок (lib/mindSim.js), а сцена
 * только показывает, что получилось.
 */
import * as THREE from 'three';
import { neurons } from '../data/mindPlan.js';
import { dice } from './paths.js';

/** Насколько аксон выгибается, в долях расстояния между нейронами. */
export const LIFT = 0.35;

/** Соседи — ближайшие своего полушария; полушария связаны мозолистым телом. */
export function buildNetwork() {
    const rand = dice(0x51de);
    const unit = () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const nodes = neurons().map((n, index) => ({
        ...n, index, base: new THREE.Vector3(...n.pos), phase: rand() * 10,
        // Своё направление ухода: отчуждение разводит нейроны неровно
        away: unit(),
    }));
    const span = (a, b) => nodes[a].base.distanceTo(nodes[b].base);
    const deep = (n) => Math.abs(n.base.x) < 0.75;
    const sameSide = (a, b) => a.base.x * b.base.x > 0 || (deep(a) && deep(b));

    const edgeIndex = new Map();
    const edges = [];
    const bends = [];
    const neighbors = nodes.map(() => []);
    const addEdge = (a, b, bend) => {
        if (a === b || edgeIndex.has(`${a}-${b}`)) return;
        const e = edges.push([a, b]) - 1;
        // Аксоны не прямые: у каждого свой изгиб, как у настоящего отростка
        bends.push(bend ?? new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9));
        edgeIndex.set(`${a}-${b}`, { e, dir: 1 });
        edgeIndex.set(`${b}-${a}`, { e, dir: -1 });
        neighbors[a].push({ to: b, e });
        neighbors[b].push({ to: a, e });
    };
    const others = (i, fits) => nodes.map((m) => m.index).filter((j) => j !== i && fits(nodes[j])).sort((a, b) => span(i, a) - span(i, b));
    nodes.forEach((n, i) => others(i, (m) => sameSide(n, m)).slice(0, n.factor ? 5 : 3).forEach((j) => addEdge(i, j)));

    // Зеркальный двойник каждого нейрона — для эмпатии и мозолистого тела
    const mirror = nodes.map((n) => {
        const twin = new THREE.Vector3(-n.base.x, n.base.y, n.base.z);
        return nodes.reduce((best, m) => (m.base.distanceTo(twin) < nodes[best].base.distanceTo(twin) ? m.index : best), 0);
    });
    // Через мозолистое тело: дуга ныряет к середине и проходит над желудочками
    const bridge = (a, b) => {
        const [p, q] = [nodes[a].base, nodes[b].base]; const z = (p.z + q.z) / 2;
        const top = new THREE.Vector3(0, 0.95 + 0.35 * Math.cos(z * 0.5), z * 0.55);
        return top.multiplyScalar(2).addScaledVector(p, -1).addScaledVector(q, -1).divideScalar(LIFT * p.distanceTo(q));
    };
    nodes.filter((n) => n.base.x > 0.9 && n.base.y > -1 && !n.bell && n.index % 2 === 0).slice(0, 16).forEach((n) => { const b = mirror[n.index]; if (nodes[b].base.x < -0.5) addEdge(n.index, b, bridge(n.index, b)); });
    // Редкие дальние связи внутри полушария
    for (let k = 0; k < 12; k += 1) { const a = Math.floor(rand() * nodes.length); const b = Math.floor(rand() * nodes.length); if (sameSide(nodes[a], nodes[b])) addEdge(a, b); }
    // Острова пришиваются к остальной сети самой короткой связью
    for (;;) {
        const seen = new Set([0]); const queue = [0];
        while (queue.length) neighbors[queue.pop()].forEach(({ to }) => { if (!seen.has(to)) { seen.add(to); queue.push(to); } });
        if (seen.size === nodes.length) break;
        let best = null;
        nodes.forEach((n) => { if (!seen.has(n.index)) seen.forEach((j) => { if (!best || span(n.index, j) < span(best[0], best[1])) best = [n.index, j]; }); });
        addEdge(...best);
    }

    // Путь слова: по левому полушарию от слуховой коры дугой к зоне Брока
    const speech = nodes.findIndex((n) => n.factor === 'speech');
    const goal = nodes[speech].base;
    const sequence = nodes.filter((n) => n.base.x > 0.9 && n.base.y > -2.2 && n.base.z < goal.z - 0.35 && !n.bell).sort((a, b) => a.base.z - b.base.z)
        .reduce((list, n) => { const last = list[list.length - 1]; return !last || (n.base.z - last.base.z > 0.22 && Math.abs(n.base.y - last.base.y) < 2.4) ? [...list, n] : list; }, [])
        .map((n) => n.index).concat(speech);

    return { nodes, edges, neighbors, bends, edgeIndex, mirror, sequence };
}

/** Точка на изогнутом аксоне ребра e при параметре u (0 — начало ребра). */
export function axonPoint(net, pos, e, u, out) {
    const [a, b] = net.edges[e];
    return bezier(pos[a], pos[b], net.bends[e], LIFT * pos[a].distanceTo(pos[b]), u, out);
}

/** Квадратичная дуга от pa к pb, выгнутая вдоль bend на величину lift. */
export function bezier(pa, pb, bend, lift, u, out) {
    const cx = (pa.x + pb.x) / 2 + bend.x * lift;
    const cy = (pa.y + pb.y) / 2 + bend.y * lift;
    const cz = (pa.z + pb.z) / 2 + bend.z * lift;
    const v = 1 - u;
    return out.set(
        v * v * pa.x + 2 * v * u * cx + u * u * pb.x,
        v * v * pa.y + 2 * v * u * cy + u * u * pb.y,
        v * v * pa.z + 2 * v * u * cz + u * u * pb.z,
    );
}

/** Путь в ширину от source к target по графу. */
export function bfsPath(net, source, target) {
    const prev = new Array(net.nodes.length).fill(-1);
    const seen = new Set([source]);
    const queue = [source];
    while (queue.length) {
        const v = queue.shift();
        if (v === target) break;
        net.neighbors[v].forEach(({ to }) => {
            if (!seen.has(to)) {
                seen.add(to);
                prev[to] = v;
                queue.push(to);
            }
        });
    }
    const path = [];
    for (let v = target; v !== -1; v = prev[v]) path.unshift(v);
    return path[0] === source ? path : [source];
}

/** Дерево в ширину от корня: для каждого нейрона — сосед на шаг ближе к корню. */
export function bfsParents(net, root) {
    const parent = new Array(net.nodes.length).fill(-1);
    const seen = new Set([root]);
    const queue = [root];
    while (queue.length) {
        const v = queue.shift();
        net.neighbors[v].forEach(({ to }) => {
            if (!seen.has(to)) {
                seen.add(to);
                parent[to] = v;
                queue.push(to);
            }
        });
    }
    return parent;
}

/** Самый дальний от src нейрон — цель мотивации и конец маршрута внимания. */
export function farthest(net, src) {
    const from = net.nodes[src].base;
    return net.nodes.reduce((best, n, i) => (n.base.distanceTo(from) > net.nodes[best].base.distanceTo(from) ? i : best), src);
}

/**
 * Несколько непересекающихся путей от src к target: каждый следующий ищется
 * в обход внутренних нейронов уже найденных, так маршруты идут параллельно.
 */
export function parallelRoutes(net, src, target, count) {
    // Запрещены уже занятые аксоны, а не нейроны: при запрете нейронов
    // маршрутов находилось два-три (столько соседей у А), и в потоке
    // участвовала горстка клеток. Рёбра разные — путей больше и шире.
    const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    const banned = new Set([key(src, target)]);
    const routes = [];
    for (let k = 0; k < count; k += 1) {
        const prev = new Array(net.nodes.length).fill(-1);
        const seen = new Set([src]);
        const queue = [src];
        while (queue.length) {
            const v = queue.shift();
            if (v === target) break;
            net.neighbors[v].forEach(({ to }) => {
                if (seen.has(to) || banned.has(key(v, to))) return;
                seen.add(to);
                prev[to] = v;
                queue.push(to);
            });
        }
        if (prev[target] < 0) break;
        const path = [];
        for (let v = target; v !== -1; v = prev[v]) path.unshift(v);
        // Аксоны у самих А и Б общие: у нейрона бывает всего три связи, и
        // запрет на них оставлял три маршрута. Так поток веером расходится
        // от А по разным путям и снова сходится в Б.
        for (let i = 1; i < path.length - 2; i += 1) banned.add(key(path[i], path[i + 1]));
        if (path.length <= 3) banned.add(key(path[0], path[1]));
        routes.push(path);
    }
    return routes.length ? routes : [bfsPath(net, src, target)];
}

/** Маленький круг вокруг src: треугольник, если он есть, иначе челнок к соседу. */
export function smallCycle(net, src) {
    for (const { to: a } of net.neighbors[src]) {
        for (const { to: b } of net.neighbors[a]) {
            if (b !== src && net.neighbors[b].some((x) => x.to === src)) return [src, a, b];
        }
    }
    const nb = net.neighbors[src][0];
    return nb ? [src, nb.to] : [src];
}
