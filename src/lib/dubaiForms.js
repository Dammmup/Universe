import * as THREE from 'three';
import { mix, packer, ramp, ring } from './cityForms';
import { seededRandom } from './geo';
import { fbm } from './noise';

/**
 * Дубай с крыши: терраса с бассейном на нуле, город — на GROUND ниже неё.
 * Единица — метр, даль сжата. Каждое здание — «тело»: стопка сечений. По
 * одним и тем же телам строятся стены, тени на земле и контур города,
 * который отражают стёкла и вода.
 */
export const GROUND = -34;
/** Откуда смотрим: x, высота, z. */
export const EYE = [2, 7.5, 27];
/** Солнце за левым плечом: у фонтана тогда видна радуга. */
export const SUN = [-0.541, 0.588, 0.601];
export const POOL = { x0: -17, x1: 8, z0: -1, z1: 17, deep: 1.45 };
export const DECK = { x0: -34, x1: 34, z0: -1, z1: 48 };
export const LAKE = { x: -20, z: -235, a: 104, b: 68, deep: 3.4 };
/** Небоскрёб-рекордсмен: место, высота, сколько останется при равенстве. */
export const TOWER = { x: 14, z: -470, h: 296, low: 24 };
/** Шоссе вдоль z: две стороны по четыре полосы, рядом эстакада метро. */
export const ROAD = { left: [122, 137], right: [143, 158], from: 60, to: -1040 };
export const METRO = { x: 106, y: GROUND + 9.5, stop: -330, half: 44 };
export const SAIL = { x: -322, z: -470, h: 132 };
/** Что покрывает карта земли: угол и размер. */
export const LAND = { x: -350, z: -1010, size: 1070 };

/** Виды стен: стекло, балконы, камень с рёбрами, золото, песчаный дом, сталь рекордсмена, стройка, глухая. */
export const [GLASS, BALCONY, FINS, GOLD, SAND, STEEL, BARE, PLAIN] = [0, 1, 2, 3, 4, 5, 6, 9];

/** Берег моря: западнее — вода. */
export const coast = (z) => -232 + 26 * Math.sin(z * 0.0115 + 0.6) + 9 * Math.sin(z * 0.031);
/** Озеро: меньше нуля — вода, дальше примерно метры до берега. */
export const lakeEdge = (t) => 1 + 0.1 * Math.sin(2 * t + 0.6) + 0.06 * Math.sin(3 * t + 1.9);
export function lakeAt(x, z) {
    const [u, v] = [(x - LAKE.x) / LAKE.a, (z - LAKE.z) / LAKE.b];
    return (Math.hypot(u, v) - lakeEdge(Math.atan2(v, u))) * LAKE.b;
}
/** Барханы за городом; в самом городе ровно. */
export function sandHeight(x, z) {
    const out = Math.max(ramp(300, 520, x), ramp(-880, -1120, z) * ramp(-260, -60, x));
    if (out <= 0) return 0;
    const wave = fbm(x * 0.006 + 3, z * 0.009, 4, 5) * 0.5 + 0.5;
    const crest = 1 - Math.abs(Math.sin(x * 0.011 + z * 0.006 + wave * 3));
    return out * (6 + 30 * wave + 26 * crest ** 1.6);
}

// ─── План города ────────────────────────────────────────────────────────────

const circle = (n, a, b = a, turn = 0) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 + turn; return [Math.cos(t) * a, Math.sin(t) * b]; });
const block = (a, b) => [[a, -b], [a, b], [-a, b], [-a, -b]];
/** Прямоугольник со скруглёнными углами. */
const soft = (a, b, r) => [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].flatMap(([sx, sz, from]) => [0, 45, 90].map((d) => { const t = ((from + d) * Math.PI) / 180; return [sx * (a - r) + Math.cos(t) * r, sz * (b - r) + Math.sin(t) * r]; }));
const spin = (pts, t, k = 1) => pts.map(([x, z]) => [(x * Math.cos(t) - z * Math.sin(t)) * k, (x * Math.sin(t) + z * Math.cos(t)) * k]);

const GLASSES = ['#6f8fa6', '#5d7f96', '#7fa0ae', '#4f7288', '#86a7b8'];
const STONES = ['#e8dfcd', '#d9c9ac', '#efe9dc', '#cdb692', '#e2d3b8'];

/**
 * Тело: { x, z, rings: [{ y, pts }], style, seed, tone, shift, smooth }.
 * shift — на сколько метров оно сдвинется по высоте при равенстве: башни
 * уходят в землю, на пустырях поднимаются новые дома.
 */
export function planCity() {
    const rand = seededRandom(0xd0ba);
    const out = [];
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const put = (b) => out.push({ seed: Math.floor(rand() * 900) + 1, shift: 0, smooth: false, turn: 0, ...b });
    /** Башня: сечение, высота, как она сужается и закручивается. */
    const rise = ({ x, z, h, pts, turn = 0, twist = 0, taper = 1, steps, slant = 0, low = 14 + rand() * 9, base = GROUND, ...rest }) => {
        const n = twist ? 16 : taper !== 1 ? 5 : 1;
        const rings = [];
        if (steps) steps.forEach(([from, to, k]) => rings.push({ y: base + h * from, pts: spin(pts, turn, k), cut: from > 0 }, { y: base + h * to, pts: spin(pts, turn, k) }));
        else for (let i = 0; i <= n; i += 1) { const t = i / n; rings.push({ y: base + h * t, pts: spin(pts, turn + twist * t, mix(1, taper, t ** 1.6)) }); }
        const seed = Math.floor(rand() * 900) + 1;
        const body = { x, z, seed, shift: Math.min(0, low - h) };
        put({ ...body, rings, slant, high: h, ...rest });
        // Шпиль уходит в тот же черёд и глубже, чтобы скрыться под крышей
        if (rest.spire) put({ ...body, shift: body.shift - rest.spire - 2, style: PLAIN, tone: '#d9dee0', smooth: true, rings: [[-1, 1.6], [0.4, 0.9], [0.7, 0.35], [1, 0.05]].map(([t, r]) => ({ y: base + h + rest.spire * t, pts: circle(8, r) })) });
    };

    // ── Рекордсмен: три крыла, уступы поднимаются по спирали ──
    const { x: tx, z: tz, h: top, low } = TOWER;
    const steel = { style: STEEL, tone: '#aebfca', shift: low - top, tower: true };
    const last = 8;
    for (let k = 0; k < last; k += 1) for (let w = 0; w < 3; w += 1) {
        const order = (last - 1 - k) * 3 + (2 - w);
        const reach = 7 + (k + 1) * 2.65;
        const wide = 4.6 - k * 0.16;
        const nose = Array.from({ length: 7 }, (_, i) => { const t = -Math.PI / 2 + (i / 6) * Math.PI; return [reach - wide + Math.cos(t) * wide, Math.sin(t) * wide]; });
        const pts = spin([[0, -wide], ...nose, [0, wide]], 0.52 + (w * Math.PI * 2) / 3);
        const h = mix(0.72, 0.13, 1 - order / (last * 3 - 1)) * top;
        put({ x: tx, z: tz, ...steel, seed: 11, rings: [{ y: GROUND, pts }, { y: GROUND + h, pts }] });
    }
    [[6.4, 0, 0.79], [4.6, 0.79, 0.85], [3, 0.85, 0.9], [1.5, 0.9, 0.95]].forEach(([r, a, b]) => put({ x: tx, z: tz, ...steel, seed: 11, smooth: true, rings: [a, b].map((t) => ({ y: GROUND + top * t, pts: circle(12, r) })) }));
    put({ x: tx, z: tz, ...steel, seed: 11, style: PLAIN, tone: '#d5dde2', smooth: true, rings: [[0.95, 0.8], [1, 0.12]].map(([t, r]) => ({ y: GROUND + top * t, pts: circle(8, r) })) });

    // ── Башни вокруг: каждая со своим силуэтом ──
    const named = [
        { x: -92, z: -404, h: 118, pts: soft(13, 13, 4), twist: 1.55, style: BALCONY, tone: '#eee9df', smooth: true },
        { x: -44, z: -388, h: 84, pts: circle(18, 16, 9), turn: 0.5, style: GLASS, tone: GLASSES[0], smooth: true, slant: 0.5 },
        { x: 70, z: -396, h: 108, pts: block(11, 11), turn: 0.3, steps: [[0, 0.72, 1], [0.72, 0.88, 0.78], [0.88, 1, 0.5]], style: FINS, tone: '#dccaa6', spire: 26 },
        { x: -138, z: -372, h: 74, pts: soft(17, 10, 3), turn: -0.35, style: BALCONY, tone: '#f0ebe0' },
        { x: -62, z: -490, h: 150, pts: circle(20, 13), taper: 0.62, style: GLASS, tone: GLASSES[2], smooth: true, spire: 20 },
        { x: 84, z: -505, h: 138, pts: block(12, 10), turn: -0.2, style: GOLD, tone: '#c69a4c', slant: 0.9 },
        { x: -128, z: -520, h: 132, pts: block(11, 11), turn: 0.78, steps: [[0, 0.8, 1], [0.8, 0.92, 0.7], [0.92, 1, 0.4]], style: FINS, tone: '#e3d6bd', spire: 30 },
        { x: 40, z: -590, h: 164, pts: soft(12, 12, 5), twist: -0.7, taper: 0.8, style: GLASS, tone: GLASSES[1], smooth: true },
        { x: -20, z: -640, h: 142, pts: block(14, 9), style: GLASS, tone: GLASSES[3], slant: -0.8 },
        // Две башни-близнеца с острыми крышами у шоссе
        { x: 186, z: -330, h: 158, pts: spin([[13, 0], [-7, 12], [-7, -12]], 0.4), style: GLASS, tone: GLASSES[4], taper: 0.55, spire: 34 },
        { x: 190, z: -392, h: 126, pts: spin([[13, 0], [-7, 12], [-7, -12]], -0.5), style: GLASS, tone: GLASSES[4], taper: 0.55, spire: 28 },
        { x: 182, z: -250, h: 96, pts: block(10, 14), style: FINS, tone: '#d8c39c' },
        { x: 188, z: -184, h: 72, pts: soft(11, 13, 4), style: BALCONY, tone: '#ece6da', smooth: true },
        { x: 224, z: -286, h: 88, pts: circle(18, 13), style: GLASS, tone: GLASSES[2], smooth: true },
        { x: 196, z: -470, h: 144, pts: block(11, 11), steps: [[0, 0.62, 1], [0.62, 0.85, 0.8], [0.85, 1, 0.56]], style: GLASS, tone: GLASSES[0], spire: 18 },
        { x: 178, z: -560, h: 118, pts: block(9, 13), style: GOLD, tone: '#b98f52' },
        { x: 236, z: -420, h: 78, pts: block(12, 9), style: BARE, tone: '#b3aca0', crane: true },
        { x: -168, z: -450, h: 92, pts: block(11, 9), turn: 0.2, style: BARE, tone: '#b8b0a2', crane: true },
    ];
    named.forEach((b) => rise(b));
    // Вдоль шоссе вдаль и марина у моря
    for (let i = 0; i < 15; i += 1) [[180 + rand() * 12, 1], [72 + rand() * 12, -1]].forEach(([x, s]) => {
        const z = -620 - i * 27;
        if (s < 0 && z > -660) return;
        rise({ x, z, h: 60 + rand() * 110, pts: rand() > 0.3 ? block(8 + rand() * 4, 8 + rand() * 3) : circle(14, 9 + rand() * 3), smooth: false, turn: rand() * 0.5, style: pick([GLASS, GLASS, FINS, BALCONY]), tone: pick(rand() > 0.5 ? GLASSES : STONES), spire: rand() > 0.7 ? 18 : 0 });
    });
    for (let i = 0; i < 26; i += 1) {
        const [x, z] = [-205 + rand() * 130, -690 - rand() * 210];
        if (x < coast(z) + 26 || clash(out, x, z, 15)) continue;
        rise({ x, z, h: 80 + rand() * 120, pts: rand() > 0.4 ? soft(10, 9, 3) : block(10, 9), turn: rand(), style: pick([BALCONY, GLASS, FINS]), tone: pick(rand() > 0.5 ? STONES : GLASSES), twist: i === 3 ? 1.5 : 0 });
    }

    // ── Старый рынок на берегу озера: песчаные дома с башнями-ветроловами ──
    [[-138, -176, 26, 13, 9], [-150, -205, 15, 22, 11], [-112, -160, 22, 11, 8], [-154, -240, 12, 26, 8], [-86, -148, 24, 10, 7]].forEach(([x, z, a, b, h], i) => {
        const turn = [0.35, -0.12, 0.25, 0.06, 0.1][i];
        put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(a / 2, b / 2), turn) })), style: SAND, tone: STONES[(i + 1) % 5], souk: true });
        [[0.3, 0.25], [-0.32, -0.2]].forEach(([u, v]) => { const [[dx, dz]] = spin([[u * a, v * b]], turn); put({ x: x + dx, z: z + dz, rings: [h, h + 6].map((y) => ({ y: GROUND + y, pts: spin(block(1.9, 1.9), turn) })), style: SAND, tone: '#d3b98f', souk: true }); });
    });

    // ── Кварталы по сетке: дома, виллы; на пустырях — будущие ровные дома ──
    for (let gx = -210; gx < 330; gx += 30) for (let gz = -108; gz > -1000; gz -= 30) {
        const [x, z] = [gx + (rand() - 0.5) * 7, gz + (rand() - 0.5) * 7];
        const r = 13;
        if (x > METRO.x - 12 - r && x < ROAD.right[1] + 8 + r) continue;
        // Между террасой и озером ничего высокого: вид на фонтан открыт
        if (z > -172 && x > -108 && x < 92) { put({ x, z, rings: [], style: PLAIN, tone: '#ffffff', park: true }); continue; }
        if (x < coast(z) + 34 || lakeAt(x, z) < 26 || Math.hypot(x - TOWER.x, z - TOWER.z) < 56 || clash(out, x, z, r)) continue;
        const u = rand();
        const far = z < -640;
        if (u < (far ? 0.62 : 0.4)) {
            const h = 9 + rand() * (far ? 26 : 12);
            put({ x, z, rings: [0, h].map((y) => ({ y: GROUND + y, pts: spin(block(8 + rand() * 0.01, 7), 0) })), style: rand() > 0.35 ? SAND : BALCONY, tone: pick(STONES), shift: Math.min(0, 17 - h) });
        } else if (u < 0.86) {
            const h = 16 + rand() * 5;
            put({ x, z, rings: [-h - 1, -1].map((y) => ({ y: GROUND + y, pts: block(11, 8.5) })), style: rand() > 0.5 ? BALCONY : SAND, tone: pick(STONES), shift: h + 1, hidden: true });
        } else put({ x, z, rings: [], style: PLAIN, tone: '#ffffff', park: true });
    }
    return out;
}

/** Мешает ли новому дому уже стоящий. */
function clash(list, x, z, r) {
    return list.some((b) => b.rings.length && !b.hidden && b.rings[0].pts.some(([px, pz]) => Math.hypot(b.x + px - x, b.z + pz - z) < r) || Math.hypot(b.x - x, b.z - z) < r * 0.9);
}

/** Стоит ли точка внутри тела на уровне земли. */
export const insideCity = (plan, x, z) => plan.some((b) => {
    if (!b.rings.length || b.rings[0].y > GROUND + 1) return false;
    let inside = false;
    const { pts } = b.rings[0];
    pts.forEach(([x1, z1], i) => {
        const [x0, z0] = pts[(i + pts.length - 1) % pts.length];
        const [px, pz] = [x - b.x, z - b.z];
        if ((z1 > pz) !== (z0 > pz) && px < ((x0 - x1) * (pz - z1)) / (z0 - z1) + x1) inside = !inside;
    });
    return inside;
});

const topAt = (b, i, [x]) => b.rings[i].y + (b.slant && i === b.rings.length - 1 ? x * b.slant : 0);

/** Стены. aWall: метры вдоль стены и вверх, ширина грани, высота дома; aStyle: вид, зерно, сдвиг. */
export function cityGeometry(plan) {
    const data = { position: [], normal: [], color: [], aWall: [], aStyle: [] };
    const c = new THREE.Color();
    plan.forEach((b) => {
        if (!b.rings.length) return;
        c.set(b.tone);
        const n = b.rings[0].pts.length;
        const base = b.rings[0].y;
        const tall = b.rings[b.rings.length - 1].y - base;
        const vert = (p, m, wall, kind) => {
            data.position.push(p[0], p[1], p[2]);
            data.normal.push(...m);
            data.color.push(c.r, c.g, c.b);
            data.aWall.push(...wall);
            data.aStyle.push(kind, b.seed, b.shift);
        };
        const at = (j, i) => { const p = b.rings[j].pts[(i + n) % n]; return [b.x + p[0], topAt(b, j, p), b.z + p[1]]; };
        const edge = (j, i) => { const [p, q] = [at(j, i), at(j, i + 1)]; const [ex, ez] = [q[0] - p[0], q[2] - p[2]]; const l = Math.hypot(ex, ez) || 1; return [ez / l, -ex / l]; };
        const cap = (j, up) => {
            const { pts } = b.rings[j];
            const mid = [b.x + pts.reduce((s, p) => s + p[0], 0) / n, 0, b.z + pts.reduce((s, p) => s + p[1], 0) / n];
            mid[1] = b.rings[j].y + (b.slant && j === b.rings.length - 1 ? (mid[0] - b.x) * b.slant : 0);
            for (let i = 0; i < n; i += 1) (up ? [at(j, i + 1), at(j, i), mid] : [at(j, i), at(j, i + 1), mid]).forEach((p) => vert(p, [0, up ? 1 : -1, 0], [p[0], p[2], 1, 1], PLAIN));
        };
        let run = 0;
        const along = Array.from({ length: n + 1 }, (_, i) => { const v = run; const [p, q] = [at(0, i), at(0, i + 1)]; run += Math.hypot(q[0] - p[0], q[2] - p[2]); return v; });
        for (let j = 0; j < b.rings.length - 1; j += 1) {
            if (b.rings[j + 1].cut) { cap(j, true); continue; }
            for (let i = 0; i < n; i += 1) {
                const [p, q, r, s] = [at(j, i + 1), at(j, i), at(j + 1, i), at(j + 1, i + 1)];
                const m = edge(j, i);
                const [before, after] = [edge(j, i - 1), edge(j, i + 1)];
                const blend = (a) => { const l = Math.hypot(m[0] + a[0], m[1] + a[1]) || 1; return b.smooth ? [(m[0] + a[0]) / l, 0, (m[1] + a[1]) / l] : [m[0], 0, m[1]]; };
                const wide = along[i + 1] - along[i];
                // У гладких башен рисунок идёт по кругу, у гранёных — с каждой грани заново
                const [u0, u1, w] = b.smooth ? [along[i], along[i + 1], run] : [0, wide, wide];
                const kind = b.style;
                const list = [[p, u1, blend(after)], [q, u0, blend(before)], [r, u0, blend(before)], [s, u1, blend(after)]];
                [0, 1, 2, 0, 2, 3].forEach((k) => { const [pos, u, nor] = list[k]; vert(pos, nor, [u, pos[1] - base, w, tall], kind); });
            }
        }
        cap(b.rings.length - 1, true);
    });
    const geo = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['color', 3], ['aWall', 4], ['aStyle', 3]].forEach(([name, k]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data[name], k)));
    return geo;
}

/** Контур города с озера: rgb — тон, a — тангенс высоты. Его отражают стекло и вода. */
export function cityOutline(plan, n = 2048) {
    const data = new Float32Array(n * 4);
    const c = new THREE.Color();
    const eye = GROUND + 1;
    plan.forEach((b) => {
        if (!b.rings.length || b.hidden) return;
        c.set(b.tone);
        b.rings.forEach((r) => r.pts.forEach((p, i) => {
            const q = r.pts[(i + 1) % r.pts.length];
            for (let k = 0; k < 24; k += 1) {
                const [x, z] = [b.x + mix(p[0], q[0], k / 24) - LAKE.x, b.z + mix(p[1], q[1], k / 24) - LAKE.z];
                const at = Math.floor(((Math.atan2(x, -z) / (Math.PI * 2)) + 0.5) * n) % n * 4;
                const tall = (r.y - eye) / Math.max(12, Math.hypot(x, z));
                if (tall > data[at + 3]) data.set([c.r, c.g, c.b, tall], at);
            }
        }));
    });
    return data;
}
export function outlineTexture(plan) {
    const data = cityOutline(plan);
    const half = new Uint16Array(data.length);
    data.forEach((v, i) => { half[i] = THREE.DataUtils.toHalfFloat(v); });
    const tex = new THREE.DataTexture(half, data.length / 4, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/**
 * Карта земли: R — тени сейчас, G — тени ровного города, B — чем покрыто:
 * 0 песок, половина — камень, 1 — газон. Рисуется на холсте один раз.
 */
export function drawLand(ctx, size, plan) {
    const k = size / LAND.size;
    const X = (x) => (x - LAND.x) * k;
    const Z = (z) => (z - LAND.z) * k;
    const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); ctx.fill(); };
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighten';
    // Покрытие: вокруг домов мостовая, в парках и у озера трава
    plan.forEach((b) => {
        if (!b.rings.length) { ctx.fillStyle = '#0000ff'; poly(block(13, 12).map(([x, z]) => [b.x + x, b.z + z])); return; }
        if (b.rings[0].y > GROUND + 1) return;
        ctx.fillStyle = '#000084';
        poly(b.rings[0].pts.map(([x, z]) => { const l = Math.hypot(x, z) || 1; return [b.x + x * (1 + 6 / l), b.z + z * (1 + 6 / l)]; }));
    });
    ctx.fillStyle = '#0000ff';
    const ringAt = (grow) => Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * Math.PI * 2; const r = lakeEdge(t) + grow; return [LAKE.x + Math.cos(t) * r * LAKE.a, LAKE.z + Math.sin(t) * r * LAKE.b]; });
    poly(ringAt(0.3));
    ctx.fillStyle = '#0000ff';
    poly(circle(40, 54, 50).map(([x, z]) => [TOWER.x + x, TOWER.z + z]));
    // Тени: каждое сечение уносит от солнца тем дальше, чем оно выше
    const cast = (shift, style) => {
        ctx.fillStyle = style;
        plan.forEach((b) => {
            const move = shift ? b.shift : 0;
            const rings = b.rings.map((r) => {
                const y = Math.max(0, r.y + move - GROUND);
                return r.pts.map(([x, z]) => [b.x + x - (SUN[0] / SUN[1]) * y, b.z + z - (SUN[2] / SUN[1]) * y]);
            });
            rings.forEach((r, j) => {
                poly(r);
                if (j) r.forEach((p, i) => { const i2 = (i + 1) % r.length; poly([p, r[i2], rings[j - 1][i2], rings[j - 1][i]]); });
            });
        });
    };
    cast(false, '#ff0000');
    cast(true, '#00ff00');
}

// ─── Озеро, берега, фонтан ──────────────────────────────────────────────────

/** Гладь озера по его берегу. */
export function lakeGeometry(grow = 0) {
    const position = [];
    const n = 96;
    const at = (i) => { const t = (i / n) * Math.PI * 2; const r = lakeEdge(t) + grow; return [LAKE.x + Math.cos(t) * r * LAKE.a, LAKE.z + Math.sin(t) * r * LAKE.b]; };
    const rings = 5;
    for (let i = 0; i < n; i += 1) for (let j = 0; j < rings; j += 1) {
        const P = (k, r) => { const [x, z] = at(k); return [mix(LAKE.x, x, r / rings), 0, mix(LAKE.z, z, r / rings)]; };
        const [a, b, c, d] = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
        [a, b, c, a, c, d].forEach((p) => position.push(...p));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    return geo;
}

/** Земля сеткой: в городе ровная, дальше барханы. */
export function landGeometry(detail) {
    const [nx, nz] = detail ? [120, 110] : [80, 70];
    const geo = new THREE.PlaneGeometry(1, 1, nx, nz).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
        const x = mix(-330, 1250, (p.getX(i) + 0.5) ** 1.15);
        const z = mix(90, -1290, 0.5 - p.getZ(i));
        p.setXYZ(i, x, sandHeight(x, z), z);
    }
    geo.computeVertexNormals();
    return geo;
}

/** Струи: x, z, фаза, вид (0 — дуга, 1 — малый круг, 2 — главная в середине). */
export function planJets(count) {
    const jets = [];
    const arc = Math.round(count * 0.62);
    for (let i = 0; i < arc; i += 1) { const u = (i / (arc - 1)) * 2 - 1; jets.push([LAKE.x + u * 74, LAKE.z + 16 - 30 * Math.cos(u * 2.3), u * 0.5 + 0.5, 0]); }
    [[-36, 18, 7], [34, 16, 7]].forEach(([dx, dz, r]) => { const n = Math.round(count * 0.15); for (let i = 0; i < n; i += 1) { const t = (i / n) * Math.PI * 2; jets.push([LAKE.x + dx + Math.cos(t) * r * 1.5, LAKE.z + dz + Math.sin(t) * r, i / n, 1]); } });
    const rest = count - jets.length;
    for (let i = 0; i < rest; i += 1) { const t = (i / rest) * Math.PI * 2; jets.push([LAKE.x + Math.cos(t) * 7, LAKE.z + 4 + Math.sin(t) * 5, i / rest, 2]); }
    return jets;
}

/** Эстакада, станция, стены озера. */
export function worksGeometry() {
    const { box, quad, skin, turn, done } = packer();
    const concrete = '#cfc6b6';
    // Набережная: стена озера и парапет
    const n = 96;
    const at = (i, grow) => { const t = (i / n) * Math.PI * 2; const r = lakeEdge(t) + grow; return [LAKE.x + Math.cos(t) * r * LAKE.a, LAKE.z + Math.sin(t) * r * LAKE.b]; };
    for (let i = 0; i < n; i += 1) {
        const [p, q, p2, q2] = [at(i, 0), at(i + 1, 0), at(i, 0.012), at(i + 1, 0.012)];
        quad([p[0], GROUND - LAKE.deep, p[1]], [q[0], GROUND - LAKE.deep, q[1]], [q[0], GROUND + 0.5, q[1]], [p[0], GROUND + 0.5, p[1]], '#d8ccb6');
        quad([p[0], GROUND + 0.5, p[1]], [q[0], GROUND + 0.5, q[1]], [q2[0], GROUND + 0.5, q2[1]], [p2[0], GROUND + 0.5, p2[1]], '#efe6d6');
    }
    // Эстакада метро
    const { x, y, stop, half } = METRO;
    box(x, y - 1.2, -480, 8.4, 1.1, 1100, concrete);
    [-4.1, 4.1].forEach((d) => box(x + d, y - 0.1, -480, 0.3, 1.2, 1100, '#ddd5c6'));
    for (let z = 40; z > -1000; z -= 26) turn(x, GROUND, z, [[1.3, 0], [1.1, y - GROUND - 3.6], [3.4, y - GROUND - 1.2]], 10, () => [concrete]);
    // Станция-раковина: золотые дольки
    const ribs = 26;
    const shell = Array.from({ length: ribs + 1 }, (_, j) => {
        const t = (j / ribs) * 2 - 1;
        const r = Math.max(0.02, (1 - Math.abs(t) ** 2.4) ** 0.5);
        return Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * Math.PI; return [x + Math.cos(a) * (9 + 5 * r), y - 4 + Math.sin(a) * (4 + 13 * r) * r, stop - t * half]; });
    });
    skin(shell, (j, i) => [j % 4 === 3 ? '#8f6a2c' : i % 3 ? '#c39544' : '#d6ad58'], false);
    return done();
}

/** Мачта крана: решётка от оси стрелы вниз. */
export function mastGeometry(high = 118) {
    const { box, beam, done } = packer();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, c]) => box(a, -high, c, 0.28, high, 0.28, '#d8a021'));
    for (let k = 0; k < high; k += 4) [[-1, -1, 1, -1], [1, 1, -1, 1], [-1, 1, -1, -1], [1, -1, 1, 1]].forEach(([a, c, d, e]) => beam([a, k - high, c], [d, Math.min(0, k + 4 - high), e], 0.09, '#d8a021'));
    return done();
}

/** Стрела крана с противовесом и крюком, ось — начало координат. */
export function jibGeometry() {
    const { box, beam, done } = packer();
    const steel = '#e0aa2a';
    [[-0.9, 0], [0.9, 0], [0, 1.9]].forEach(([d, h]) => beam([-15, h, d], [44, h, d], 0.13, steel));
    for (let x = -15; x < 43; x += 3) { beam([x, 0, -0.9], [x + 1.5, 1.9, 0], 0.07, steel); beam([x + 1.5, 1.9, 0], [x + 3, 0, 0.9], 0.07, steel); beam([x, 0, 0.9], [x + 3, 0, -0.9], 0.06, steel); }
    beam([0, 0, 0], [0, 8, 0], 0.4, steel);
    beam([0, 8, 0], [34, 1.9, 0], 0.07, '#4a4a46');
    beam([0, 8, 0], [-13, 1.9, 0], 0.07, '#4a4a46');
    box(-13, -2.6, 0, 4, 2.6, 1.8, '#8f8a80');
    box(1.6, -2.4, 1.4, 1.8, 2.2, 1.6, '#eceae2');
    beam([30, 0, 0], [30, -26, 0], 0.06, '#33332f');
    box(30, -28.5, 0, 3.4, 2, 1.4, '#a39a8a');
    return done();
}
export const cranesOf = (plan) => plan.filter((b) => b.crane).map((b, i) => ({ at: [b.x + 15, GROUND + b.high + 24, b.z + 6], turn: 0.7 + i * 2.1, pace: i % 2 ? 0.045 : -0.06 }));

/** Отель-парус: сечение — клин с мачтой сзади и выгнутым полотнищем к морю. */
export function sailGeometry() {
    const { skin, box, turn, beam, done } = packer();
    const { h } = SAIL;
    const levels = 34;
    const section = (t) => {
        const bow = 34 * Math.cos(t * Math.PI * 0.5) ** 0.72 + 1.2;
        const wide = 19 * (1 - t ** 2.2) ** 0.8 + 0.6;
        const front = Array.from({ length: 11 }, (_, i) => { const u = (i / 10) * 2 - 1; return [-bow * (1 - 0.32 * Math.abs(u) ** 2), t * h, u * wide]; });
        return [...front, [2, t * h, 1.1], [2, t * h, -1.1]];
    };
    skin(Array.from({ length: levels + 1 }, (_, j) => section(j / levels)), (j, i) => {
        // Спереди полотнище, с боков этажи с синими окнами
        if (i < 10) return [j % 6 === 5 ? '#b9c4c8' : '#f3f3ee'];
        return [j % 2 ? '#4a7f9c' : '#eef0ec'];
    });
    // Мачта, распорки, вертолётная площадка
    turn(3, 0, 0, [[2.1, 0], [1.7, h * 0.7], [1, h], [0.3, h + 14], [0.04, h + 26]], 10, () => ['#eef1f0']);
    [0.22, 0.45, 0.66].forEach((t) => { const bow = 34 * Math.cos(t * Math.PI * 0.5) ** 0.72; [-1, 1].forEach((s) => beam([3, t * h + 12, s], [-bow * 0.66, t * h, s * 19 * (1 - t ** 2.2) ** 0.8], 0.7, '#f1f3f1')); });
    turn(-12, h * 0.86, 0, [[0.6, -4], [8.5, 0], [8.5, 0.8], [0.02, 0.8]], 20, () => ['#dfe4e2']);
    // Свой остров и мост к берегу
    turn(-8, -3, 0, [[46, 0], [42, 3.4], [0.02, 3.6]], 28, () => ['#dccdb0']);
    box(70, 1.6, 0, 84, 0.7, 6, '#d8cfbe');
    [-14, 12, -30].forEach((z, i) => box(16 + i * 5, 0.5, z, 15, 5 + i * 2, 10, '#ece5d6'));
    return done();
}

// ─── Лодки, поезд, машины ───────────────────────────────────────────────────

/** 0 яхта, 1 доу под парусом. Нос к +x, вода на нуле. */
export function boatGeometry(kind) {
    const { skin, box, quad, beam, done } = packer();
    const long = kind ? 17 : 27;
    const wide = kind ? 2.5 : 3.3;
    const wood = '#7a4b28';
    const hull = [[-1, 0.8, 0.1], [-0.6, 1, 0], [0.1, 1, 0.05], [0.6, 0.72, 0.35], [0.88, 0.3, 0.8], [1, 0.03, 1.1]].map(([t, k, up]) => [[-1, 1], [-0.72, -0.12], [0, -0.7], [0.72, -0.12], [1, 1]].map(([s, h]) => [t * long * 0.5, (h > 0 ? 1.7 + up * (kind ? 1.7 : 1.1) : h), s * wide * k]));
    hull.unshift(hull[0].map(([x]) => [x, 1.2, 0]));
    skin(hull.map((r) => [...r].reverse()), () => [kind ? wood : '#f6f7f5'], false);
    for (let j = 1; j < hull.length - 1; j += 1) { const [a, b, c, d] = [hull[j][0], hull[j][4], hull[j + 1][4], hull[j + 1][0]]; quad([a[0], a[1] - 0.25, a[2]], [b[0], b[1] - 0.25, b[2]], [c[0], c[1] - 0.25, c[2]], [d[0], d[1] - 0.25, d[2]], kind ? '#a9764a' : '#d6b88c'); }
    if (kind) {
        beam([1, 1.4, 0], [1.6, 13, 0], 0.16, wood);
        beam([-6.5, 5, 0.3], [8, 15, 0.3], 0.13, wood);
        const sail = [[-6.4, 5, 0.3], [7.8, 14.8, 0.3], [4.8, 4, 1.3], [-5.8, 2.4, 1.1]];
        quad(...sail, '#f4ead2', 41);
        box(-6, 1.5, 0, 3.4, 1.7, 3, '#8c5a34');
    } else {
        [[-2.5, 1.5, 15, 2.2, 5.2], [-3.5, 3.7, 11, 2, 4.6], [-4.4, 5.7, 6, 1.5, 3.6]].forEach(([x, y, l, h, w]) => { box(x, y, 0, l, h, w, '#fbfbf9'); box(x + 0.2, y + h * 0.42, 0, l + 0.16, h * 0.34, w + 0.12, '#16242e'); });
        beam([-5, 7.2, 0], [-6.4, 10.4, 0], 0.12, '#e8eaea');
    }
    return done();
}
/** Море: [вид, x, z, поворот, скорость]. */
export const BOATS = [[0, -292, -330, 0.5, 2.6], [1, -276, -262, 2.4, 1.5], [0, -350, -590, 1.2, 3.1], [1, -390, -400, 0.2, 1.4], [0, -300, -205, 2.9, 2.2], [1, -420, -640, 1.9, 1.2]];

/** Поезд метро вдоль x: пять вагонов, белый с синей волной. */
export function metroGeometry() {
    const { skin, box, done } = packer();
    for (let k = -2; k <= 2; k += 1) {
        const [head, tail] = [k === 2, k === -2];
        const ends = [[-7.4, tail ? 0.5 : 0.97], [-6, 1], [6, 1], [7.4, head ? 0.5 : 0.97]];
        const rings = ends.map(([x, s]) => ring(k * 15 + x, 1.45 * s, 0.35, 0.35 + 3.1 * s, 16, 0.3));
        skin(rings, (j, i) => { const up = Math.sin(((i + 0.5) / 16) * Math.PI * 2); return [up > 0.7 ? '#eef2f4' : up > -0.1 && up < 0.62 ? '#1b2a35' : up <= -0.1 ? '#2f86b8' : '#f3f6f7']; });
        [rings[0], rings[3]].forEach((r, j) => { const [x] = r[0]; box(x + (j ? -0.05 : 0.05), 0.5, 0, 0.1, 2.4, 1.3, j ? '#16232c' : '#16232c'); });
    }
    return done();
}

/** Машина издалека: полсотни треугольников. kind: 0 седан, 1 такси, 2 внедорожник, 3 автобус. */
export function farCarGeometry(kind) {
    const { box, quad, turn, done } = packer();
    const [l, w, h, roof] = [[4.6, 1.8, 0.95, 1.45], [4.7, 1.8, 0.95, 1.5], [4.9, 2, 1.1, 1.95], [11.6, 2.5, 1.1, 3.2]][kind];
    const paint = new THREE.Color(1, 1, 1);
    box(0, 0.28, 0, l, h - 0.28, w, paint);
    const bus = kind === 3;
    const [a, b, a2, b2] = bus ? [-l / 2 + 0.1, l / 2 - 0.1, -l / 2 + 0.2, l / 2 - 0.4] : [-l * 0.4, l * 0.26, -l * 0.3, l * 0.08];
    const [z, z2] = [w * 0.46, w * 0.38];
    const glass = '#141c22';
    quad([a, h, z], [b, h, z], [b2, roof, z2], [a2, roof, z2], glass);
    quad([b, h, -z], [a, h, -z], [a2, roof, -z2], [b2, roof, -z2], glass);
    quad([b, h, z], [b, h, -z], [b2, roof, -z2], [b2, roof, z2], glass);
    quad([a, h, -z], [a, h, z], [a2, roof, z2], [a2, roof, -z2], glass);
    quad([a2, roof, z2], [b2, roof, z2], [b2, roof, -z2], [a2, roof, -z2], kind === 1 ? '#b5231c' : paint);
    if (kind === 1) box(-0.2, roof, 0, 0.3, 0.16, 0.7, '#f0d79a');
    [-1, 1].forEach((s) => { [-l * 0.31, l * 0.31].forEach((x) => box(x, 0, s * w * 0.44, 0.66, 0.62, 0.2, '#101214')); quad([-l / 2 - 0.02, 0.6, s * w * 0.36 - 0.2], [-l / 2 - 0.02, 0.6, s * w * 0.36 + 0.2], [-l / 2 - 0.02, 0.82, s * w * 0.36 + 0.2], [-l / 2 - 0.02, 0.82, s * w * 0.36 - 0.2], '#ff1a0c', 24); });
    turn(0, 0.05, 0, [[0.001, 0], [w * 0.5, 0]].reverse(), 6, () => ['#0a0b0c']);
    return done();
}
const LONG = [4.6, 4.7, 4.9, 11.6];
/** Восемь полос: ближние к нам едут навстречу, дальние — вдаль. */
export function makeRoad(usual) {
    const rand = seededRandom(0x5e1c);
    const long = ROAD.from - ROAD.to;
    const lanes = [];
    [[ROAD.left, 1], [ROAD.right, -1]].forEach(([[x0], dir]) => {
        for (let i = 0; i < 4; i += 1) {
            const x = x0 + 1.9 + i * 3.7;
            const cars = Array.from({ length: usual + 2 }, () => { const u = rand(); const kind = u < 0.42 ? 0 : u < 0.6 ? 1 : u < 0.94 ? 2 : 3; return { kind, long: LONG[kind], s: 0, v: 0, seed: rand(), brake: false, tint: rand() }; });
            const lane = { at: dir > 0 ? (s) => [x, ROAD.to + s] : (s) => [x, ROAD.from - s], turn: dir > 0 ? -Math.PI / 2 : Math.PI / 2, stop: 1e6, end: long, usual, full: usual, speed: 22 + rand() * 7, block: 1e6, phase: 0, cars: [], idle: [], wait: 0 };
            let s = long - rand() * 60;
            cars.forEach((car, k) => { if (k < usual && s > 20) { car.s = s; car.v = lane.speed * 0.9; lane.cars.push(car); } else lane.idle.push(car); s -= (long / usual) * (0.55 + rand() * 0.8); });
            lanes.push(lane);
        }
    });
    return lanes;
}

// ─── Терраса ────────────────────────────────────────────────────────────────

/** Пол террасы и чаша бассейна: рисунок накладывает шейдер. */
export function deckGeometry() {
    const { quad, box, done } = packer();
    const { x0, x1, z0, z1, deep } = POOL;
    const w = '#ffffff';
    const floor = (a, b, c, d) => quad([a, 0, d], [b, 0, d], [b, 0, c], [a, 0, c], w);
    floor(DECK.x0, x0, DECK.z0, DECK.z1);
    floor(x1, DECK.x1, DECK.z0, DECK.z1);
    floor(x0, x1, z1, DECK.z1);
    // Чаша изнутри
    quad([x0, -deep, z1], [x1, -deep, z1], [x1, -deep, z0], [x0, -deep, z0], w);
    quad([x0, -deep, z0], [x1, -deep, z0], [x1, -0.1, z0], [x0, -0.1, z0], w);
    quad([x1, -deep, z1], [x0, -deep, z1], [x0, 0, z1], [x1, 0, z1], w);
    quad([x0, -deep, z1], [x0, -deep, z0], [x0, 0, z0], [x0, 0, z1], w);
    quad([x1, -deep, z0], [x1, -deep, z1], [x1, 0, z1], [x1, 0, z0], w);
    // Перелив: тонкая кромка, за которой только город
    box((x0 + x1) / 2, -2.4, z0 - 0.16, x1 - x0, 2.29, 0.32, w);
    [[DECK.x0, x0], [x1, DECK.x1]].forEach(([a, b]) => box((a + b) / 2, -2.4, z0 - 0.16, b - a, 2.4, 0.32, w));
    return done();
}

export const LOUNGERS = [[11, 1.8], [13.6, 1.8], [17, 1.8], [19.6, 1.8], [11, 7], [13.6, 7], [17, 7], [19.6, 7], [23, 1.8], [23, 7]].map(([x, z], i) => ({ x, z, tone: i % 3 }));
export const PALMS_NEAR = [[-20, 3, 0], [-23.6, 9.5, 1], [25.8, 3.4, 1], [-28, 0.8, 0], [30.5, 9, 0], [-20.4, 15.5, 1]];
export const LANTERNS = [[9.2, 0.4], [9.2, 4.6], [9.2, 9.4], [-18.2, 0.2], [-18.2, 6.6], [21.4, 0.2], [15.3, 0.2], [15.3, 5]];

/** Мебель террасы: лежаки, зонты, кадки, беседка, перила. aGlow 45 — ткань, 0.01…: свет фонарей. */
export function terraceGeometry() {
    const { box, quad, turn, beam, skin, done } = packer();
    const [wood, linen, white, brass] = ['#8a5f38', '#d9ccb4', '#e6e0d4', '#b98c46'];
    const { x0, x1, z0, z1 } = POOL;
    // Бортик из светлого камня с трёх сторон
    box(x0 - 0.2, 0, (z0 + z1) / 2, 0.4, 0.05, z1 - z0, '#e9dfcb');
    box(x1 + 0.2, 0, (z0 + z1) / 2, 0.4, 0.05, z1 - z0, '#e9dfcb');
    LOUNGERS.forEach(({ x, z, tone }) => {
        const cloth = ['#f6f1e6', '#f6f1e6', '#e3b04b'][tone];
        box(x, 0.24, z + 0.35, 0.72, 0.07, 1.35, wood);
        [[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.95], [0.3, 0.95]].forEach(([a, b]) => box(x + a, 0, z + b, 0.06, 0.25, 0.06, wood));
        box(x, 0.31, z + 0.35, 0.66, 0.1, 1.32, cloth);
        // Спинка поднята: лежат лицом к городу
        quad([x - 0.33, 0.36, z + 0.98], [x + 0.33, 0.36, z + 0.98], [x + 0.33, 0.92, z + 1.55], [x - 0.33, 0.92, z + 1.55], cloth);
        quad([x + 0.33, 0.28, z + 1.05], [x - 0.33, 0.28, z + 1.05], [x - 0.33, 0.84, z + 1.64], [x + 0.33, 0.84, z + 1.64], wood);
        quad([x - 0.33, 0.92, z + 1.55], [x + 0.33, 0.92, z + 1.55], [x + 0.33, 0.84, z + 1.64], [x - 0.33, 0.84, z + 1.64], cloth);
        [-0.33, 0.33].forEach((d) => { const s = Math.sign(d); const p = [[x + d, 0.36, z + 0.98], [x + d, 0.92, z + 1.55], [x + d, 0.84, z + 1.64], [x + d, 0.28, z + 1.05]]; quad(...(s > 0 ? [...p].reverse() : p), cloth); });
        box(x, 0.86, z + 1.44, 0.46, 0.1, 0.2, ['#d98b3a', '#2f8f97', '#f6f1e6'][tone]);
    });
    // Столики между парами и поднос
    [[12.3, 2.4], [18.3, 2.4], [12.3, 7.6], [18.3, 7.6]].forEach(([x, z], i) => {
        turn(x, 0, z, [[0.2, 0], [0.04, 0.03], [0.04, 0.42], [0.3, 0.44], [0.3, 0.48], [0.001, 0.48]], 14, () => [white]);
        turn(x - 0.09, 0.48, z, [[0.035, 0], [0.045, 0.16], [0.001, 0.16]], 8, () => [i % 2 ? '#f08a3c' : '#e4536a']);
        turn(x + 0.11, 0.48, z + 0.05, [[0.1, 0], [0.13, 0.05], [0.001, 0.09]], 10, () => ['#e6b23c']);
        // Квадратный зонт с провисшими краями
        beam([x, 0, z + 0.7], [x, 2.62, z + 0.7], 0.035, wood);
        const [r, y] = [1.75, 2.34];
        const rim = [[-r, -r], [r, -r], [r, r], [-r, r]];
        rim.forEach(([a, b], k) => { const [c, d] = rim[(k + 1) % 4]; const [p, q] = [[x + a, y, z + 0.7 + b], [x + c, y, z + 0.7 + d]]; const tip = [x, 2.78, z + 0.7]; quad(q, p, tip, tip, linen, 41); quad([p[0], y - 0.16, p[2]], p, q, [q[0], y - 0.16, q[2]], linen, 45); });
    });
    // Кадки под пальмами
    PALMS_NEAR.forEach(([x, z]) => { turn(x, 0, z, [[0.62, 0], [0.86, 0.75], [0.92, 0.8], [0.8, 0.8], [0.78, 0.66]], 18, () => ['#e6dccb']); turn(x, 0.64, z, [[0.8, 0], [0.001, 0.05]], 14, () => ['#5b452f']); });
    // Фонари: латунь и матовое стекло
    LANTERNS.forEach(([x, z]) => { box(x, 0, z, 0.3, 0.05, 0.3, brass); box(x, 0.05, z, 0.2, 0.36, 0.2, '#ffe0a6', 0.5); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => box(x + a * 0.13, 0.05, z + b * 0.13, 0.03, 0.4, 0.03, brass)); turn(x, 0.45, z, [[0.2, 0], [0.12, 0.1], [0.02, 0.18]], 4, () => [brass]); });
    // Беседка слева: белые занавеси
    { const [x, z] = [-24.5, 4.4]; [[-1.9, -1.9], [1.9, -1.9], [1.9, 1.9], [-1.9, 1.9]].forEach(([a, b]) => { box(x + a, 0, z + b, 0.14, 2.7, 0.14, white); skin([0, 1, 2, 3, 4].map((k) => Array.from({ length: 8 }, (_, i) => { const t = -(i / 8) * Math.PI * 2; const s = [0.32, 0.26, 0.12, 0.22, 0.3][k]; return [x + a * 0.93 + Math.cos(t) * s, 0.05 + k * 0.64, z + b * 0.93 + Math.sin(t) * s]; })), () => ['#c9bda6', 0]); }); box(x, 2.7, z, 4.2, 0.16, 4.2, white); for (let k = 0; k < 9; k += 1) box(x, 2.86, z - 1.9 + k * 0.475, 4.4, 0.1, 0.12, wood); box(x, 0.02, z, 3.4, 0.42, 3.2, linen); [-1, 0, 1].forEach((k) => box(x + k, 0.44, z + 1.2, 0.8, 0.4, 0.24, ['#2f8f97', '#e3b04b', '#d98b3a'][k + 1])); }
    // Стойки перил
    [[DECK.x0, x0 - 0.6], [x1 + 0.6, DECK.x1]].forEach(([a, b]) => { for (let x = a; x <= b + 0.01; x += (b - a) / Math.round((b - a) / 2.2)) box(x, 0, z0 + 0.12, 0.05, 1.05, 0.05, '#c7ccce'); box((a + b) / 2, 1.05, z0 + 0.12, b - a, 0.05, 0.08, '#d9dcdc'); });
    return done();
}
/** Стекло перил отдельно: оно прозрачное. */
export function railGlassGeometry() {
    const { quad, done } = packer();
    [[DECK.x0, POOL.x0 - 0.6], [POOL.x1 + 0.6, DECK.x1]].forEach(([a, b]) => quad([a, 0.08, POOL.z0 + 0.12], [b, 0.08, POOL.z0 + 0.12], [b, 1.03, POOL.z0 + 0.12], [a, 1.03, POOL.z0 + 0.12], '#cfe6e6'));
    return done();
}

/**
 * Человек в кандуре или абайе, рост 1, лицом к +x. Части те же, что у
 * walkerGeometry: 3 — одежда, 5 — платок, 1 и 2 — ступни.
 */
export function robeGeometry(detail) {
    const { skin, turn, done } = packer();
    const n = detail ? 12 : 7;
    const robe = [[0.03, 0.115, 0.13], [0.2, 0.095, 0.112], [0.45, 0.086, 0.108], [0.62, 0.078, 0.106], [0.76, 0.078, 0.12], [0.82, 0.06, 0.1], [0.855, 0.03, 0.04]];
    skin(robe.map(([y, a, b]) => Array.from({ length: n }, (_, i) => { const t = -(i / n) * Math.PI * 2; return [Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff', 3]);
    [-1, 1].forEach((s) => {
        skin([[0.8, s * 0.1, 0.036, 0], [0.62, s * 0.14, 0.038, 0.01], [0.47, s * 0.145, 0.045, 0.03]].map(([y, z, r, x]) => Array.from({ length: 6 }, (_, i) => { const t = -(i / 6) * Math.PI * 2; return [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; })), () => ['#ffffff', 3]);
        skin([[0.04, 0.03], [0.001, 0.034]].reverse().map(([y, r]) => Array.from({ length: 6 }, (_, i) => { const t = -(i / 6) * Math.PI * 2; return [0.05 + Math.cos(t) * r * 1.8, y, s * 0.05 + Math.sin(t) * r]; })), () => ['#6b4a30', s < 0 ? 1 : 2]);
    });
    turn(0.012, 0.855, 0, [[0.026, 0], [0.028, 0.02], [0.05, 0.045], [0.054, 0.08], [0.046, 0.115], [0.001, 0.135]], n, () => ['#c58d63', 0]);
    // Платок: шапочкой сверху и складками на плечи
    skin([[0.79, 0.1, 0.115, -0.045], [0.86, 0.07, 0.092, -0.03], [0.93, 0.062, 0.074, -0.012], [0.98, 0.056, 0.064, -0.002], [1.005, 0.001, 0.001, 0]].map(([y, a, b, x]) => Array.from({ length: n }, (_, i) => { const t = -(0.95 + (i / (n - 1)) * (Math.PI * 2 - 1.9)); return [x + Math.cos(t) * a, y, Math.sin(t) * b]; })), () => ['#ffffff', 5], false);
    return done();
}

/** Пальма издалека: ствол и веер вай, меньше сотни треугольников. aFrond — как у datePalmGeometry. */
export function farPalmGeometry() {
    const [position, normal, color, frond] = [[], [], [], []];
    const c = new THREE.Color();
    const put = (p, n, tone, f) => { c.set(tone); position.push(...p); normal.push(...n); color.push(c.r, c.g, c.b); frond.push(f); };
    for (let i = 0; i < 4; i += 1) {
        const [a, b] = [(i / 4) * Math.PI * 2, ((i + 1) / 4) * Math.PI * 2];
        const P = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r];
        [P(b, 0.24, 0), P(a, 0.24, 0), P(a, 0.17, 7.4), P(b, 0.24, 0), P(a, 0.17, 7.4), P(b, 0.17, 7.4)].forEach((p) => put(p, [p[0] * 4, 0, p[2] * 4], '#8d7354', 0));
    }
    for (let k = 0; k < 15; k += 1) {
        const a = k * 2.39996;
        const rise = mix(1.2, -0.25, k / 14);
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        const S = (s) => [dx * 3.4 * s * (1 - 0.16 * s), 7.4 + 3.2 * (rise * s * 0.72 - 0.72 * s * s), dz * 3.4 * s * (1 - 0.16 * s)];
        for (let j = 0; j < 3; j += 1) {
            const [p, q] = [S(j / 3), S((j + 1) / 3)];
            const w = [0.18, 0.55, 0.42, 0.03];
            const E = (o, r, s) => [o[0] - dz * r * s, o[1] - r * 0.25, o[2] + dx * r * s];
            [-1, 1].forEach((s) => [p, E(p, w[j], s), E(q, w[j + 1], s), p, E(q, w[j + 1], s), q].forEach((v, m) => put(v, [dz * s * 0.4, 0.85, -dx * s * 0.4], k % 3 ? '#5f7d38' : '#7f9450', m === 0 || m === 3 ? j / 3 : (j + 1) / 3)));
        }
    }
    const geo = new THREE.BufferGeometry();
    [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['aFrond', frond, 1]].forEach(([name, d, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(d, n)));
    return geo;
}

/** Пальмы города: вокруг озера, у шоссе, в парках. */
export function planPalms(plan) {
    const rand = seededRandom(0xda7e);
    const out = [];
    const put = (x, z) => { if (lakeAt(x, z) > 2 && x > coast(z) + 6 && !insideCity(plan, x, z)) out.push({ p: [x, GROUND, z], s: Array(3).fill(0.85 + rand() * 0.45), r: rand() * 6 }); };
    for (let i = 0; i < 74; i += 1) { const t = (i / 74) * Math.PI * 2; const r = lakeEdge(t) + 0.1 + (i % 2) * 0.09; put(LAKE.x + Math.cos(t) * r * LAKE.a, LAKE.z + Math.sin(t) * r * LAKE.b); }
    for (let z = 40; z > -640; z -= 15) [116.5, 140, 163].forEach((x) => put(x, z + rand() * 3));
    plan.filter((b) => b.park && b.z > -620).forEach((b) => { for (let i = 0; i < (b.z > -172 ? 1 : 4); i += 1) put(b.x + (rand() - 0.5) * 20, b.z + (rand() - 0.5) * 18); });
    return out;
}

/** Гуляющие внизу: по набережной озера, фигурки в несколько пикселей. */
export function planStrollers(count) {
    const rand = seededRandom(0x77a);
    const tones = ['#f5f2ea', '#1b1b1f', '#c9483a', '#2f6fa8', '#e2b24a', '#f5f2ea', '#5a8f78', '#e8dccb'];
    return Array.from({ length: count }, () => {
        const t = 0.25 + rand() * (Math.PI - 0.5) + (rand() < 0.3 ? Math.PI : 0);
        const r = lakeEdge(t) + 0.025 + rand() * 0.055;
        return { p: [LAKE.x + Math.cos(t) * r * LAKE.a, GROUND, LAKE.z + Math.sin(t) * r * LAKE.b], s: [0.5, 1.7, 0.5], c: tones[Math.floor(rand() * 8)], d: rand() };
    });
}
