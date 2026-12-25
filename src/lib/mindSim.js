/**
 * Движок «Разума»: живёт без React и без видеокарты, поэтому его можно
 * прогнать в тесте. Импульсы бегут по рёбрам графа между живыми позициями
 * нейронов; при приёме нейрон вспыхивает и толкается. Импульс несёт с собой
 * режим, в котором родился, — смена режима не ломает тех, кто уже в пути.
 *
 * Режимы и их поля — в data/mindModes.js, граф — в lib/mindNet.js.
 */
import * as THREE from 'three';
import { NET_PARAMS } from '../data/mindModes.js';
import { axonPoint, bezier, bfsParents, bfsPath, farthest, parallelRoutes, smallCycle } from './mindNet.js';

export const MAX_IMPULSES = 640;
/** Сколько светящихся «хвостов» тянется за головой импульса. */
export const TRAIL = 4;
export const MAX_SPARKS = 320;
export const MAX_BEAMS = 48;
/** На сколько расходятся полушария при расщеплении и где рвётся путь слова. */
export const SPLIT = 1.35;
export const WALL = 0.3;

/** Нейрон жив, темнеет, падает или уже выпал из сети (стресс). */
export const ALIVE = 0;
export const DYING = 1;
export const FALLING = 2;
export const GONE = 3;

const damp = THREE.MathUtils.damp;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const UP = new THREE.Vector3(0, 1, 0);
/** Куда уходит одинокий нейрон: вперёд и наружу, мимо височной доли. */
const LEAVE = new THREE.Vector3(0.62, -0.34, 0.71).normalize();
const V1 = new THREE.Vector3();
const V2 = new THREE.Vector3();

/** rnd подменяют тесты, чтобы прогон повторялся. */
export function createMind(net, rnd = Math.random) {
    const COUNT = net.nodes.length;
    const sim = {
        pos: net.nodes.map((n) => n.base.clone()),
        bump: new Float32Array(COUNT),
        glow: new Float32Array(COUNT),
        health: new Float32Array(COUNT).fill(1),
        fall: new Float32Array(COUNT),
        fallV: new Float32Array(COUNT),
        state: new Uint8Array(COUNT),
        delay: new Float32Array(COUNT),
        heat: new Float32Array(net.edges.length),
        /** Яркость каждого аксона в этом кадре. */
        light: new Float32Array(net.edges.length),
        impulses: Array.from({ length: MAX_IMPULSES }, () => ({
            live: false,
            p: new THREE.Vector3(),
            n: new THREE.Vector3(),
            trail: Array.from({ length: TRAIL }, () => new THREE.Vector3()),
            color: new THREE.Color(),
        })),
        cursor: 0,
        queue: [],
        timer: 0,
        decayTimer: 0,
        wave: 0,
        visited: new Map(),
        replay: null,
        route: null,
        routes: null,
        parents: null,
        cycle: null,
        partner: -1,
        goal: -1,
        grown: [],
        /** Нити этого кадра: [откуда, куда, изгиб, цвет, яркость]. */
        beams: Array.from({ length: MAX_BEAMS }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), bend: new THREE.Vector3(), color: new THREE.Color(), k: 0 })),
        beamCount: 0,
        color: new THREE.Color('#9fb8ff'),
        bg: new THREE.Color('#05060d'),
        target: new THREE.Color(),
        tmpColor: new THREE.Color(),
        shake: 0,
        breathe: 0,
        /** Во сколько раз сеть сжата страхом или расширена безрассудством. */
        pulse: 1,
        sparks: Array.from({ length: MAX_SPARKS }, () => ({ life: 0, decay: 1, grav: 0, size: 0.1, p: new THREE.Vector3(), v: new THREE.Vector3(), color: new THREE.Color() })),
        params: Object.fromEntries(NET_PARAMS.map((k) => [k, 0])),
    };
    const P = sim.params;
    let m = null; let focusIndex = -1; let src = 0; let dt = 0; let t = 0;

    /**
     * Смена режима начинает всё с чистого листа: новые маршруты, новая волна.
     * Импульсы в пути доживают своё, но цепочки дальше не продолжают.
     */
    function begin(mode, focus) {
        m = mode; focusIndex = focus; src = focusIndex >= 0 ? focusIndex : 0;
        sim.visited.clear();
        sim.queue.length = 0;
        sim.timer = 0;
        sim.replay = null;
        sim.grown = [];
        sim.impulses.forEach((imp) => { imp.last = true; });
        sim.goal = m.pattern === 'goal' || m.pattern === 'route' ? farthest(net, src) : -1;
        sim.route = sim.goal >= 0 ? bfsPath(net, src, sim.goal) : null;
        sim.routes = m.pattern === 'route' && sim.goal >= 0 ? parallelRoutes(net, src, sim.goal, 10) : null;
        sim.parents = m.pattern === 'converge' ? bfsParents(net, m.root === 'center' ? 0 : src) : null;
        sim.cycle = m.pattern === 'loop' ? smallCycle(net, src) : null;
        sim.partner = -1;
        if (m.pattern === 'pair') {
            const from = net.nodes[src].base;
            sim.partner = net.neighbors[src].reduce((best, { to }) => (best < 0 || net.nodes[to].base.distanceTo(from) < net.nodes[best].base.distanceTo(from) ? to : best), -1);
        }
        // Стресс отпускает: выпавшие нейроны возвращаются сами
        if (!m.decay) sim.state.fill(ALIVE);
        // Восстановление начинается с разорённой сети: нейроны лежат внизу и
        // поднимаются по очереди — от центра к краям
        if (m.regrow) {
            const order = net.nodes.map((n, i) => i).sort((a, b) => net.nodes[a].base.length() - net.nodes[b].base.length());
            order.forEach((i, rank) => {
                if (i === 0) return;
                if (sim.fall[i] > -1) sim.fall[i] = -(2 + rnd() * 3);
                sim.health[i] = Math.min(sim.health[i], 0.12);
                sim.delay[i] = 0.4 + rank * 0.07;
            });
        } else {
            sim.delay.fill(0);
        }
    }

    /** Стресс выбивает нейроны по одному; остальные выздоравливают. */
    function live() {
        const { health, fall, fallV } = sim;
        if (m.decay) {
            sim.decayTimer += dt;
            // Раз в секунду, а не дважды: каждое падение успевают увидеть
            if (sim.decayTimer > 1.1) {
                sim.decayTimer = 0;
                let gone = 0;
                for (let i = 0; i < COUNT; i += 1) if (sim.state[i] !== ALIVE) gone += 1;
                if (gone < COUNT * 0.42) {
                    // Очаг стресса и «Я» держатся дольше всех
                    const i = 1 + Math.floor(rnd() * (COUNT - 1));
                    if (i !== src && sim.state[i] === ALIVE && health[i] > 0.9) sim.state[i] = DYING;
                } else {
                    // Сеть не пустеет до конца: самый давний выпавший прорастает заново
                    for (let i = 1; i < COUNT; i += 1) {
                        if (sim.state[i] === GONE) { sim.state[i] = ALIVE; fall[i] = -1.5; break; }
                    }
                }
            }
        }
        for (let i = 0; i < COUNT; i += 1) {
            switch (sim.state[i]) {
                case DYING:
                    // Темнеет: сигнал в нём ещё теплится, но всё слабее
                    health[i] = Math.max(0.12, health[i] - dt / 2.4);
                    if (health[i] <= 0.12) { sim.state[i] = FALLING; fallV[i] = 0; spawnAsh(sim, sim.pos[i], rnd); }
                    break;
                case FALLING:
                    // Оторвался и падает, догорая
                    // Падает медленнее и остаётся серым почти до самого низа
                    fallV[i] += dt * 1.8;
                    fall[i] -= fallV[i] * dt;
                    health[i] = 0.12 * clamp01(1 + fall[i] / 8);
                    if (fall[i] < -8) sim.state[i] = GONE;
                    break;
                case GONE:
                    health[i] = 0;
                    break;
                default:
                    if (sim.delay[i] > 0) {
                        sim.delay[i] -= dt;
                    } else {
                        health[i] = damp(health[i], 1, 1.3, dt);
                        fall[i] = damp(fall[i], 0, 1.6, dt);
                    }
            }
        }
    }

    /** Позиции нейронов: живые, с деформацией режима. */
    function place() {
        const { fall } = sim;
        const center = sim.pos[0];
        const wob = (0.06 + P.drift * 0.5) * (1 - P.still * 0.92);
        sim.pulse = 1 - P.contract * (0.12 + 0.06 * Math.sin(t * 7)) + P.expand * 0.12;
        net.nodes.forEach((n, i) => {
            const p = sim.pos[i];
            const b = n.base;
            p.set(
                b.x + Math.sin(t * 0.7 + n.phase) * wob,
                b.y + Math.sin(t * 0.9 + n.phase * 1.3) * wob,
                b.z + Math.cos(t * 0.6 + n.phase) * wob,
            );
            // Грусть тянет сеть вниз, страх сжимает к центру, безрассудство расширяет
            p.y -= P.sag * (0.6 + 0.4 * Math.sin(n.phase)) * 0.7;
            p.multiplyScalar(sim.pulse);
            // Расщепление «я»: полушария расходятся в стороны
            p.x += Math.sign(b.x || 0.01) * P.split * SPLIT;
            // Отчуждение: каждый нейрон уходит от соседей в свою сторону
            p.addScaledVector(n.away, P.scatter * (0.5 + 0.5 * Math.sin(n.phase)) * 0.9);
            // Одиночество: нейрон привязанности выходит из мозга наружу
            if (n.factor === 'attachment' && P.isolate > 0.001) p.addScaledVector(LEAVE, P.isolate * 4.4);
            // Толчок при приёме импульса
            if (sim.bump[i] > 0.01 && i !== 0) p.addScaledVector(V1.copy(p).sub(center).normalize(), sim.bump[i] * 0.12);
            // Выпавший нейрон уходит вниз, чуть сносясь в сторону
            if (fall[i] < -0.001) {
                p.y += fall[i];
                p.x += Math.sin(n.phase * 3) * fall[i] * 0.15;
            }
            sim.bump[i] = damp(sim.bump[i], 0, 6, dt);
            sim.glow[i] = damp(sim.glow[i], 0, 3.2, dt);
            // Бессонница: нейроны вспыхивают невпопад
            if (m.flicker && rnd() < dt * 0.9) sim.glow[i] = 1.3;
        });
        // Привязанность: двое тянутся друг к другу
        if (P.bond > 0.01 && sim.partner >= 0) {
            const pa = sim.pos[src];
            const pb = sim.pos[sim.partner];
            V1.copy(pb).sub(pa).multiplyScalar(0.18 * P.bond * (0.8 + 0.2 * Math.sin(t * 2.4)));
            pa.add(V1);
            pb.sub(V1);
        }
        // Мотивация: цель горит маяком
        if (m.beacon && sim.goal >= 0) sim.glow[sim.goal] = Math.max(sim.glow[sim.goal], 0.6 + 0.4 * Math.sin(t * 4));
        // Поток: все нейроны маршрутов подсвечены — видно, сколько их
        // включено в передачу от А к Б, а не только бегущие точки
        if (m.pattern === 'route' && sim.routes) {
            sim.routes.forEach((path) => path.forEach((v) => { sim.glow[v] = Math.max(sim.glow[v], 0.35); }));
        }
    }

    const alloc = () => {
        for (let k = 0; k < MAX_IMPULSES; k += 1) {
            const i = (sim.cursor + k) % MAX_IMPULSES;
            if (!sim.impulses[i].live) {
                sim.cursor = i + 1;
                return sim.impulses[i];
            }
        }
        return null;
    };
    /** Поставить импульс на перегон a → b: по аксону, если он есть, иначе дугой. */
    const hop = (imp, a, b) => {
        imp.a = a;
        imp.b = b;
        imp.t = 0;
        imp.lin = 0;
        const link = net.edgeIndex.get(`${a}-${b}`);
        imp.e = link ? link.e : -1;
        imp.dir = link ? link.dir : 1;
        const len = sim.pos[a].distanceTo(sim.pos[b]);
        imp.len = len;
        imp.dur = imp.hopDur ?? (imp.m.hop ? imp.m.hop : Math.max(0.15, len / (2.2 * (imp.m.speed ?? 1))));
    };
    /**
     * Новый импульс. opts.path — цепочка нейронов: импульс пройдёт её всю,
     * перегон за перегоном, и его хвост не порвётся на стыках.
     */
    const fire = (a, b, opts = {}) => {
        if (a === b || sim.health[a] < 0.35 || sim.health[b] < 0.35) return null;
        const imp = alloc();
        if (!imp) return null;
        imp.live = true;
        imp.m = m;
        imp.motion = opts.motion ?? m.motion ?? 'steady';
        imp.wave = opts.wave ?? 0;
        imp.path = opts.path ?? null;
        imp.hopDur = opts.hopDur ?? null;
        imp.k = 0;
        imp.hops = opts.hops ?? 0;
        imp.stop = opts.stop ?? 1;
        imp.arc = opts.arc ?? 0.25;
        imp.partner = null;
        imp.beam = !!opts.beam;
        imp.last = false;
        imp.stuck = false;
        imp.hold = 0;
        imp.passed = false;
        imp.age = 0;
        imp.sign = 1;
        imp.bounces = opts.bounces ?? 0;
        imp.turn = 0.35 + rnd() * 0.3;
        imp.stopFrac = 0.3 + rnd() * 0.4;
        imp.seed = rnd() * 100;
        const [s0, s1] = m.size ?? [1, 1];
        imp.size = s0 + (s1 - s0) * rnd();
        imp.n.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        if (opts.lift) imp.n.addScaledVector(UP, opts.lift).normalize();
        imp.color.copy(opts.color ?? sim.color);
        if (m.hue) imp.color.offsetHSL((rnd() - 0.5) * m.hue, 0, 0);
        hop(imp, a, b);
        imp.trail.forEach((v) => v.copy(sim.pos[a]));
        imp.p.copy(sim.pos[a]);
        sim.glow[a] = Math.max(sim.glow[a], 0.8);
        return imp;
    };
    const firePath = (path, opts = {}) => (path.length > 1 ? fire(path[0], path[1], { ...opts, path }) : null);
    const randomEdge = (filter) => {
        for (let k = 0; k < 10; k += 1) {
            const [a, b] = net.edges[Math.floor(rnd() * net.edges.length)];
            const pair = rnd() < 0.5 ? [a, b] : [b, a];
            if (!filter || filter(pair[0], pair[1])) return pair;
        }
        return null;
    };
    const dist = (a, b) => net.nodes[a].base.distanceTo(net.nodes[b].base);

    /** Запуск импульсов по рисунку режима. */
    function launch() {
        const { health } = sim;
        // Отложенные запуски: слоги одного слова идут друг за другом
        for (let k = sim.queue.length - 1; k >= 0; k -= 1) {
            const q = sim.queue[k];
            q.at -= dt;
            if (q.at <= 0) {
                firePath(q.path, q.opts);
                sim.queue.splice(k, 1);
            }
        }

        sim.timer += dt;
        const period = 1 / Math.max(0.05, m.rate ?? 1);
        while (sim.timer > period) {
            sim.timer -= period;
            switch (m.pattern) {
                case 'cascade': {
                    // Новая волна из одного очага: дальше её разнесут соседи
                    sim.wave += 1;
                    sim.visited.set(sim.wave, new Set([src]));
                    const color = m.rainbow ? new THREE.Color().setHSL(rnd(), 0.85, 0.62) : null;
                    net.neighbors[src].forEach(({ to }) => fire(src, to, { color, wave: sim.wave }));
                    sim.glow[src] = 1.5;
                    break;
                }
                case 'route': {
                    // Залп по всем маршрутам сразу. Время в пути у всех одно:
                    // на длинном маршруте перегон короче, на коротком — дольше
                    sim.routes?.forEach((path) => firePath(path, { hopDur: m.transit / (path.length - 1) }));
                    sim.glow[src] = 1.2;
                    break;
                }
                case 'wander': {
                    const e = randomEdge();
                    if (e) fire(e[0], e[1], { hops: 2 + Math.floor(rnd() * 3) });
                    break;
                }
                case 'replay': {
                    if (!sim.replay || m.fresh) {
                        const path = [src];
                        for (let k = 0; k < 7; k += 1) {
                            const nb = net.neighbors[path[path.length - 1]];
                            const pick = m.fresh ? Math.floor(rnd() * nb.length) : (k * 3 + 1) % nb.length;
                            path.push(nb[pick].to);
                        }
                        sim.replay = path;
                    }
                    // Амнезия теряет нить: импульс рассыпается где-то посреди пути
                    firePath(sim.replay, m.fresh ? { hops: 1 + Math.floor(rnd() * 4) } : {});
                    break;
                }
                case 'leap': {
                    // Мысль перепрыгивает через пространство между дальними областями
                    const a = Math.floor(rnd() * COUNT);
                    for (let k = 0; k < 8; k += 1) {
                        const b = Math.floor(rnd() * COUNT);
                        if (dist(a, b) > 4) {
                            const imp = fire(a, b, { arc: 0.55, lift: 1.4, beam: true });
                            if (imp) imp.e = -1;
                            break;
                        }
                    }
                    break;
                }
                case 'short': {
                    const e = randomEdge((a, b) => dist(a, b) < 1.6);
                    if (e) fire(e[0], e[1]);
                    break;
                }
                case 'sequence': {
                    // Слово — несколько слогов подряд, потом пауза
                    const syllables = 2 + Math.floor(rnd() * 3);
                    for (let k = 0; k < syllables; k += 1) sim.queue.push({ at: k * 0.13, path: net.sequence, opts: {} });
                    break;
                }
                case 'down': {
                    const e = randomEdge((a, b) => sim.pos[b].y < sim.pos[a].y - 0.3);
                    if (e) fire(e[0], e[1]);
                    break;
                }
                case 'meet': {
                    // Навстречу друг другу с двух концов — и слияние посередине
                    const e = randomEdge();
                    if (e) {
                        fire(e[0], e[1], { stop: 0.5 });
                        fire(e[1], e[0], { stop: 0.5 });
                    }
                    break;
                }
                case 'mirror': {
                    const e = randomEdge();
                    if (!e) break;
                    const one = fire(e[0], e[1]);
                    // То же движение на зеркальной стороне сети — отражение другого
                    const two = fire(net.mirror[e[0]], net.mirror[e[1]]);
                    if (one && two) { one.partner = two; two.partner = one; }
                    break;
                }
                case 'pair': {
                    if (sim.partner >= 0) fire(src, sim.partner, { bounces: 6 });
                    break;
                }
                case 'radiate': {
                    net.neighbors[src].forEach(({ to }) => fire(src, to));
                    sim.glow[src] = 1;
                    break;
                }
                case 'isolate': {
                    // Сигналы одинокого нейрона гаснут, никого не достигнув
                    const nb = net.neighbors[src];
                    const pick = nb[Math.floor(rnd() * nb.length)];
                    if (pick) fire(src, pick.to, { stop: 0.35 + rnd() * 0.3 });
                    break;
                }
                case 'goal': {
                    if (sim.route) firePath(sim.route);
                    break;
                }
                case 'grow': {
                    // Любопытство прорастает новыми связями к случайным нейронам
                    const to = Math.floor(rnd() * COUNT);
                    if (to !== src && health[to] > 0.5) {
                        sim.grown.push({ a: src, b: to, life: 1 });
                        if (sim.grown.length > 24) sim.grown.shift();
                        const imp = fire(src, to, { arc: 0 });
                        if (imp) imp.e = -1;
                    }
                    break;
                }
                case 'loop': {
                    // Один и тот же маленький круг — ничего нового
                    const c = sim.cycle;
                    if (c && c.length > 1) {
                        const path = [];
                        for (let k = 0; k < 4; k += 1) path.push(...c);
                        path.push(c[0]);
                        firePath(path);
                    }
                    break;
                }
                case 'wave': {
                    // Медленные волны сна прокатываются ото лба к затылку
                    const front = 5 - ((t * 0.18) % 1) * 10;
                    net.edges.forEach(([a, b]) => {
                        if (Math.abs(sim.pos[a].z - front) < 0.9) fire(a, b);
                    });
                    break;
                }
                case 'converge': {
                    // Цепочки с окраин к корню: страх — к своему очагу, «Я» — к центру
                    const parent = sim.parents;
                    if (!parent) break;
                    for (let k = 0; k < 3; k += 1) {
                        let v = Math.floor(rnd() * COUNT);
                        const path = [v];
                        while (parent[v] >= 0 && path.length < 12) { v = parent[v]; path.push(v); }
                        firePath(path);
                    }
                    break;
                }
                case 'pulse': {
                    // Из центра — к нейронам, которые уже вернулись на место
                    for (let k = 0; k < 3; k += 1) {
                        const to = Math.floor(rnd() * COUNT);
                        if (health[to] > 0.8 && to !== 0) firePath(bfsPath(net, 0, to));
                    }
                    break;
                }
                default: {
                    let filter = null;
                    if (P.split > 0.3) filter = (a, b) => Math.sign(net.nodes[a].base.x) === Math.sign(net.nodes[b].base.x);
                    else if (m.long) filter = (a, b) => dist(a, b) > 1.8;
                    const e = randomEdge(filter);
                    if (e) fire(e[0], e[1]);
                }
            }
        }
    }

    const arrive = (imp, node) => {
        const im = imp.m;
        // Ангедония: сигнал дошёл, а нейрону всё равно; угасающий не отвечает
        if (im.dead || sim.health[node] < 0.4) return;
        sim.bump[node] = Math.min(1.5, sim.bump[node] + (im.bump ?? 0.8) * (imp.motion === 'surge' ? imp.size * 0.7 : 1));
        sim.glow[node] = Math.max(sim.glow[node], 1);
        // Радость: принявший нейрон рассыпает искры во все стороны
        if (im.sparkle) {
            for (let k = 0; k < 6; k += 1) {
                V1.set(rnd() - 0.5, rnd() - 0.3, rnd() - 0.5).normalize().multiplyScalar(1.2 + rnd() * 1.6);
                spawnSpark(sim, sim.pos[node], V1, imp.color, 0.16, 0.9, 0.6);
            }
        }
        // Волна каскада идёт дальше — от принявшего к его соседям
        if (im.pattern === 'cascade' && imp.wave) {
            const seen = sim.visited.get(imp.wave);
            if (seen && !seen.has(node)) {
                seen.add(node);
                net.neighbors[node].forEach(({ to }) => {
                    if (!seen.has(to)) {
                        const next = fire(node, to, { color: imp.color, wave: imp.wave });
                        if (next) next.m = im;
                    }
                });
            }
        }
    };
    /** Перегон пройден: цепочка ведёт импульс дальше или он гаснет. */
    const continueOrDie = (imp) => {
        if (imp.last) { imp.live = false; return; }
        if (imp.path && imp.k + 2 < imp.path.length) {
            imp.k += 1;
            const from = imp.path[imp.k];
            const to = imp.path[imp.k + 1];
            if (sim.health[to] < 0.35) { imp.live = false; return; }
            hop(imp, from, to);
            return;
        }
        if (imp.hops > 0 && !imp.path) {
            // Блуждание: дальше к случайному соседу, только не назад
            imp.hops -= 1;
            const nb = net.neighbors[imp.b].filter((x) => x.to !== imp.a);
            const pick = nb[Math.floor(rnd() * nb.length)];
            if (pick && sim.health[pick.to] > 0.35) { hop(imp, imp.b, pick.to); return; }
        }
        imp.live = false;
    };

    /** Движение импульсов и приём. */
    function fly() {
        const heat = sim.heat;
        const [heatGain, heatDecay] = m.heat ?? [0.5, 1.8];
        for (let e = 0; e < heat.length; e += 1) heat[e] *= Math.exp(-dt * heatDecay);
        sim.impulses.forEach((imp) => {
            if (!imp.live) return;
            const im = imp.m;
            imp.age += dt;
            const base = dt / imp.dur;

            // Характер движения по аксону
            if (imp.stuck) {
                imp.hold += dt;
            } else {
                switch (imp.motion) {
                    case 'surge': {
                        // Рывок вперёд, торможение у цели, срыв назад
                        const osc = Math.sin(imp.age * 6.5 + imp.seed);
                        imp.t = Math.max(0, imp.t + base * (0.7 + 1.9 * osc) * (1 - 0.5 * imp.t));
                        break;
                    }
                    case 'stutter':
                        // Замер — рывок — замер: так бегут от опасности
                        imp.t += base * (Math.sin(imp.age * 11 + imp.seed) > 0.15 ? 2.4 : 0.04);
                        break;
                    case 'tick':
                        imp.lin += base;
                        imp.t = Math.floor(imp.lin * 4) / 4;
                        break;
                    case 'accel': {
                        const prog = imp.path ? (imp.k + imp.t) / (imp.path.length - 1) : imp.t;
                        imp.t += base * (0.55 + 1.1 * prog * prog);
                        break;
                    }
                    case 'decel': {
                        const prog = imp.path ? (imp.k + imp.t) / (imp.path.length - 1) : imp.t;
                        const left = Math.max(0, 1 - prog / imp.stopFrac);
                        imp.t += base * 1.6 * left;
                        if (left < 0.03) imp.stuck = true;
                        break;
                    }
                    case 'reflect':
                    case 'pendulum':
                        imp.t += base * imp.sign;
                        if (imp.motion === 'reflect' && imp.sign > 0 && imp.t >= imp.turn) imp.sign = -1;
                        break;
                    default:
                        imp.t += base;
                }
            }

            // Немота: стена поперёк пути слова — разрыв дуги между зонами речи
            if (im.wall && !imp.stuck) {
                const za = sim.pos[imp.a].z - WALL;
                const zb = sim.pos[imp.b].z - WALL;
                if (za < 0 && zb >= 0) {
                    const cross = -za / (zb - za);
                    if (imp.t >= cross) { imp.t = cross; imp.stuck = true; }
                }
            }

            // Остановка на полпути: рассыпаться, слиться со встречным
            if (!imp.stuck && imp.stop < 1 && imp.t >= imp.stop) {
                imp.t = imp.stop;
                impulsePoint(net, sim, imp, imp.p);
                if (imp.motion === 'dissolve' || im.pattern === 'isolate') {
                    for (let k = 0; k < 5; k += 1) {
                        V1.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.5);
                        spawnSpark(sim, imp.p, V1, imp.color, 0.09, 1.3, 0);
                    }
                } else {
                    for (let k = 0; k < 4; k += 1) {
                        V1.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(0.35);
                        spawnSpark(sim, imp.p, V1, imp.color, 0.3, 0.8, 0);
                    }
                }
                imp.live = false;
                return;
            }
            // Амнезия: импульс теряет нить на одном из перегонов
            if (imp.motion === 'dissolve' && imp.path && imp.hops > 0 && imp.k + 1 >= imp.hops && imp.t > 0.5) {
                imp.stop = 0.5;
            }

            if (imp.stuck && imp.hold > 1.4) { imp.live = false; return; }
            if (imp.motion === 'reflect' && imp.t <= 0) { sim.glow[imp.a] = Math.max(sim.glow[imp.a], 0.5); imp.live = false; return; }
            if (imp.motion === 'pendulum') {
                if (imp.t >= 1 || imp.t <= 0) {
                    arrive(imp, imp.t >= 1 ? imp.b : imp.a);
                    imp.t = clamp01(imp.t);
                    imp.sign *= -1;
                    imp.bounces -= 1;
                    if (imp.bounces <= 0 || imp.last) { imp.live = false; return; }
                }
            } else if (imp.motion === 'overshoot') {
                if (imp.t >= 1 && !imp.passed) { imp.passed = true; arrive(imp, imp.b); }
                if (imp.t >= 1.7) { imp.live = false; return; }
            } else if (imp.t >= 1) {
                arrive(imp, imp.b);
                continueOrDie(imp);
                if (!imp.live) return;
            }

            if (imp.e >= 0) heat[imp.e] = Math.min(1.5, heat[imp.e] + dt * heatGain);

            impulsePoint(net, sim, imp, imp.p);

            // Хвост тянется за головой пружиной — его длина не зависит от частоты кадров
            const follow = 1 - Math.exp(-dt * (im.trail ?? 14));
            let prev = imp.p;
            imp.trail.forEach((v) => { v.lerp(prev, follow); prev = v; });

            // Яркость и радиус: у гнева радиус ещё и пульсирует
            const u = clamp01(imp.t);
            let alpha = Math.min(1, imp.age * 8);
            let size = imp.size;
            if (imp.motion === 'absorb') size *= 1 - 0.8 * u;
            if (imp.motion === 'surge') size *= 1 + 0.35 * Math.sin(imp.age * 9 + imp.seed);
            if (imp.motion === 'dissolve' && imp.stop < 1) alpha *= 1 - clamp01((imp.t - imp.stop + 0.25) / 0.25) * 0.8;
            if (imp.motion === 'overshoot' && imp.t > 1) alpha *= 1 - (imp.t - 1) / 0.7;
            if (imp.stuck) alpha *= 1 - imp.hold / 1.4;
            if (im.dead) alpha *= 0.55;
            imp.alpha = alpha;
            imp.r = size;
        });
        // Старые волны не копятся в памяти
        if (sim.visited.size > 12) sim.visited.delete(sim.visited.keys().next().value);
    }

    /** Аксоны светятся у активных нейронов и там, где прошёл сигнал. */
    function shine() {
        const { glow, health, state, heat, light } = sim;
        net.edges.forEach(([a, b], e) => {
            let k = 0.1 + Math.max(glow[a], glow[b]) * 0.35 + sim.breathe * 0.2 + heat[e] * 0.55;
            k *= 1 - P.dim * 0.6;
            if (P.split > 0.3 && Math.sign(net.nodes[a].base.x) !== Math.sign(net.nodes[b].base.x)) k *= 1 - P.split;
            if (P.isolate > 0.3 && (net.nodes[a].factor === 'attachment' || net.nodes[b].factor === 'attachment')) k *= 1 - P.isolate;
            if (P.scatter > 0.3) k *= 1 - P.scatter * 0.5;
            // Связь с выпавшим нейроном рвётся сразу, а не тянется за ним вниз
            light[e] = state[a] >= FALLING || state[b] >= FALLING ? 0 : k * Math.min(health[a], health[b]);
        });
    }

    /** Искры: радость, слёзы грусти, пепел стресса, пыль амнезии. */
    function scatter() {
        if (m.drip && rnd() < dt * 5) {
            const i = Math.floor(rnd() * COUNT);
            if (sim.health[i] > 0.5) spawnSpark(sim, V1.copy(sim.pos[i]).add(V2.set(0, -0.15, 0)), V2.set(0, -0.25, 0), sim.color, 0.14, 0.45, 1.1);
        }
        sim.sparks.forEach((spk) => {
            if (spk.life <= 0) return;
            spk.life = Math.max(0, spk.life - dt * spk.decay);
            spk.p.addScaledVector(spk.v, dt);
            spk.v.multiplyScalar(1 - dt * 1.5);
            spk.v.y -= dt * spk.grav;
        });
    }

    /** Нити: новые связи, прыжки абстракции, отражения, узы. */
    function thread() {
        sim.beamCount = 0;
        const beam = (pa, pb, color, k, bend = null, lift = 0) => {
            if (sim.beamCount >= MAX_BEAMS || k <= 0.002) return;
            const b = sim.beams[sim.beamCount]; sim.beamCount += 1;
            b.a.copy(pa); b.b.copy(pb); b.color.copy(color); b.k = k;
            if (bend) b.bend.copy(bend).multiplyScalar(lift); else b.bend.set(0, 0, 0);
        };
        sim.grown.forEach((g) => {
            g.life = Math.max(0, g.life - dt * 0.2);
            const pa = sim.pos[g.a];
            // Связь прорастает от нейрона наружу
            beam(pa, V1.lerpVectors(pa, sim.pos[g.b], Math.min(1, (1 - g.life) * 3)), sim.color, 0.8 * g.life);
        });
        sim.impulses.forEach((imp) => {
            if (!imp.live) return;
            if (imp.beam) beam(sim.pos[imp.a], sim.pos[imp.b], imp.color, 0.35 * Math.sin(Math.PI * clamp01(imp.t)) * imp.alpha, imp.n, imp.arc * imp.len);
            // Отражение держится за своё движение тонкой нитью через всю голову
            if (imp.partner && imp.partner.live && imp.partner.partner === imp && imp.a < imp.partner.a) beam(imp.p, imp.partner.p, imp.color, 0.3 * imp.alpha);
        });
        if (P.bond > 0.05 && sim.partner >= 0) beam(sim.pos[src], sim.pos[sim.partner], sim.color, P.bond * (0.5 + 0.3 * Math.sin(t * 2.4)));
    }

    /** Один шаг: delta — секунд с прошлого кадра, now — время сцены. */
    function step(delta, now, calm = false) {
        dt = Math.min(delta, 0.05); t = now;
        // Плавный переход параметров режима
        NET_PARAMS.forEach((k) => { P[k] = damp(P[k], m[k] ?? 0, 1.4, dt); });
        sim.color.lerp(sim.target.set(m.color), 1 - Math.exp(-dt * 3));
        sim.bg.lerp(sim.target.set(m.bg), 1 - Math.exp(-dt * 2));
        sim.shake = damp(sim.shake, calm ? 0 : (m.shake ?? 0), 3, dt);
        sim.breathe = P.breathe * (0.5 + 0.5 * Math.sin(t * 0.9));
        live(); place(); launch(); fly(); shine(); scatter(); thread();
    }

    return { sim, begin, step };
}

/**
 * Где сейчас голова импульса: точка на аксоне (или на дуге через воздух)
 * плюс отклонение, которое задаёт характер режима.
 */
function impulsePoint(net, sim, imp, out) {
    const u = clamp01(imp.t);
    const pa = sim.pos[imp.a];
    const pb = sim.pos[imp.b];
    if (imp.e >= 0) axonPoint(net, sim.pos, imp.e, imp.dir > 0 ? u : 1 - u, out);
    else bezier(pa, pb, imp.n, imp.arc * imp.len, u, out);
    // Безрассудство: за целью импульс не останавливается, а летит дальше
    if (imp.t > 1) out.addScaledVector(V2.copy(pb).sub(pa).normalize(), (imp.t - 1) * imp.len);

    const env = Math.sin(Math.PI * u);
    const a = imp.age;
    switch (imp.motion) {
        case 'drift':
            // Покой: плывёт, чуть уходя от аксона и возвращаясь
            out.addScaledVector(imp.n, Math.sin(a * 1.6 + imp.seed) * 0.22 * env);
            break;
        case 'surge':
            out.addScaledVector(imp.n, Math.sin(a * 9 + imp.seed) * 0.07 * imp.size * env);
            break;
        case 'stutter':
            out.addScaledVector(imp.n, Math.sin(a * 47 + imp.seed) * 0.05);
            break;
        case 'jitter':
            out.addScaledVector(imp.n, Math.sin(a * 61 + imp.seed) * 0.035);
            break;
        case 'hop':
            out.y += env * 0.55;
            break;
        case 'sink':
            out.y -= env * 0.45;
            break;
        case 'float':
            // Сновидение: импульс отрывается от аксона и плывёт по воздуху
            out.addScaledVector(imp.n, env * 1.3);
            out.y += Math.sin(a * 0.9 + imp.seed) * 0.25 * env;
            break;
        default:
    }
    if (imp.stuck) out.addScaledVector(imp.n, Math.sin(a * 30) * 0.04);
    return out;
}

function spawnSpark(sim, p, v, color, size, decay, grav) {
    const spk = sim.sparks.find((x) => x.life <= 0);
    if (!spk) return;
    spk.life = 1;
    spk.p.copy(p);
    spk.v.copy(v);
    spk.color.copy(color);
    spk.size = size;
    spk.decay = decay;
    spk.grav = grav;
}

/** Нейрон отрывается: из него сыплется тлеющий пепел. */
function spawnAsh(sim, p, rnd) {
    const ember = sim.tmpColor.set('#ff6a20').multiplyScalar(0.6);
    for (let k = 0; k < 7; k += 1) {
        V2.set(rnd() - 0.5, rnd() * 0.4, rnd() - 0.5).multiplyScalar(0.9);
        spawnSpark(sim, p, V2, ember, 0.1, 0.7, 0.9);
    }
}
