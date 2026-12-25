/**
 * Сборка тела в фоновом потоке: файлы моделей → готовые массивы вершин.
 *
 * «skin» — живая кожа, шорты, ресницы, корни волос: видны первыми. «deep» —
 * всё, что под кожей: мышцы, кости, органы, нервы и сосуды; приходит вторым.
 */
import { buildHuman, buildMuscles } from './humanMesh';
import { flexAt } from './flex';
import { scalpAt } from './scalp';
import { readSolids } from './solids';
import { mergeParts } from './mergeParts';
import { readThreads, tubes } from './threads';
import { PARTS, TISSUE_NAMES } from '../data/tissues';

const load = async (file, kind = 'arrayBuffer') => {
    const answer = await fetch(`/models/${file}`);
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    return answer[kind]();
};
/** Какой мышцей движется каждая вершина. */
function flexOf(position) {
    const out = new Float32Array((position.length / 3) * 4); const one = [0, 0, 0, 0];
    for (let i = 0; i < position.length / 3; i += 1) out.set(flexAt(position[i * 3], position[i * 3 + 1], position[i * 3 + 2], one), i * 4);
    return out;
}

let human = null;
const file = () => { human ??= load('human.bin'); return human; };

/** Кожа с шортами и волосами; levels = 0 — миниатюра для шара «Итога». */
function dressed(buffer, levels) {
    const h = buildHuman(buffer, levels);
    h.body.flex = flexOf(h.body.position);
    // Треугольники, из которых растут волосы
    const p = h.body.position; const idx = h.body.index; const hair = [];
    const grows = new Uint8Array(p.length / 3);
    for (let i = 0; i < grows.length; i += 1) if (p[i * 3 + 1] > 2.9) grows[i] = scalpAt(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) > 0.02 ? 1 : 0;
    for (let i = 0; i < idx.length; i += 3) if (grows[idx[i]] || grows[idx[i + 1]] || grows[idx[i + 2]]) hair.push(idx[i], idx[i + 1], idx[i + 2]);
    return { body: h.body, shorts: h.shorts, lashes: h.lashes, eye: h.eye, hair: Uint32Array.from(hair) };
}

async function skin() {
    const buffer = await file();
    return { ...dressed(buffer, 1), mini: dressed(buffer, 0) };
}

async function deep() {
    const [body, heights, bones, organs, threads] = await Promise.all([file(), load('muscles.bin'), load('skeleton.bin'), load('organs.bin'), load('threads.json', 'json')]);
    const [muscle, muscleMini] = [1, 0].map((levels) => { const m = buildMuscles(body, new Uint8Array(heights), levels); m.flex = flexOf(m.position); return m; });
    const B = readSolids(bones);
    const trunk = /^(skull|vertebra|rib|sternum|pelvis|sacrum|scapula|clavicle)/;
    const leg = /^(tibia|fibula)$/; const broken = /^(tibia|fibula) /;
    const of = (kind) => B.filter((p) => p.kind === kind);
    const O = readSolids(organs).map((p) => ({ ...p, tissue: TISSUE_NAMES.indexOf(p.tissue), part: PARTS.indexOf(p.part) }));
    const inner = ['tissue', 'part'];
    return {
        muscle, muscleMini,
        bones: {
            trunk: mergeParts(of('bone').filter((p) => trunk.test(p.name))),
            limbs: mergeParts(of('bone').filter((p) => !trunk.test(p.name) && !broken.test(p.name)), { skip: (p, side) => side > 0 && (p.shin || leg.test(p.name)) }),
            // Левая голень: целая, а на время «Перелома» — обломки. Стопа ходит за нижним
            leg: mergeParts(of('bone').filter((p) => leg.test(p.name)), { skip: (p, side) => side < 0 }),
            stump: mergeParts(of('bone').filter((p) => / upper$/.test(p.name))),
            shard: mergeParts(of('bone').filter((p) => / lower$/.test(p.name))),
            foot: mergeParts(of('bone').filter((p) => p.shin && !broken.test(p.name)), { skip: (p, side) => side < 0 }),
            cartilage: mergeParts(of('cartilage')),
            teeth: mergeParts(of('tooth').map((p, i) => ({ ...p, tooth: i + 1 })), { keys: ['tooth'], mark: (v, side) => (side < 0 ? v + 14 : v) }),
        },
        organs: mergeParts(O.filter((p) => p.part !== PARTS.indexOf('brain')), { keys: inner }),
        brain: mergeParts(O.filter((p) => p.part === PARTS.indexOf('brain')), { keys: inner }),
        nerves: tubes(readThreads(threads.nerve)), arteries: tubes(readThreads(threads.artery)), veins: tubes(readThreads(threads.vein)),
    };
}

const buffers = (o, out = new Set()) => { Object.values(o).forEach((v) => { if (ArrayBuffer.isView(v)) out.add(v.buffer); else if (v && typeof v === 'object') buffers(v, out); }); return out; };

self.onmessage = async ({ data: { what } }) => {
    try {
        const result = await (what === 'skin' ? skin() : deep());
        self.postMessage({ what, result }, [...buffers(result)]);
    } catch (error) {
        self.postMessage({ what, error: String(error?.message ?? error) });
    }
};
