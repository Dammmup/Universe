import * as THREE from 'three';
import { FAR_LONG as LONG, mix, packer, ramp, ring } from './cityForms';
import { block, castShadows, circle, skylineOf, soft, spin, wallsGeometry } from './massing';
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
        if (!slant) {
            // Парапет, за ним надстройка с машинами лифтов
            const { pts: roof, y } = rings[rings.length - 1];
            rings.push(...lipped(roof, y, 1.7, 0.93));
            if (!rest.spire) put({ ...body, style: FINS, tone: '#b9b4a8', rings: [0.1, 5.2].map((up) => ({ y: y + up, pts: spin(roof, 0, 0.52) })) });
        }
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
    // У подножия — стилобаты с витринами: башня не растёт прямо из песка
    named.filter((b) => !b.crane).forEach(({ x, z, pts, turn = 0 }, i) => {
        // Рядом с эстакадой стилобат уже: под путями пусто
        const reach = Math.max(...spin(pts, turn, 1.36).map(([px]) => px));
        const foot = spin(pts, turn, x < METRO.x && x + reach > METRO.x - 8 ? 1.08 : 1.36); const y = GROUND + 7.5 + (i % 3) * 1.6;
        put({ x, z, rings: [{ y: GROUND, pts: foot }, { y, pts: foot }, ...lipped(foot, y, 1.1, 0.95)], style: i % 2 ? BALCONY : GLASS, tone: i % 2 ? '#e9e2d4' : GLASSES[i % 5], podium: true });
    });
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

    // ── Старый рынок на берегу озера: песчаные дома, ветроловы, мечеть ──
    const house = ({ x, z, a, b, h, turn = 0, style = SAND, tone, ...rest }) => { const pts = spin(block(a, b), turn); put({ x, z, rings: [{ y: GROUND, pts }, { y: GROUND + h, pts }, ...lipped(pts, GROUND + h, 0.9, 1 - 0.8 / Math.max(a, b))], style, tone, ...rest }); };
    /** Мелочь на крыше: будка лестницы, баки, кондиционеры. */
    const clutter = ({ x, z, a, b, h, turn = 0 }, many) => {
        for (let i = 0; i < many; i += 1) {
            const [[dx, dz]] = spin([[(rand() - 0.5) * a * 1.3, (rand() - 0.5) * b * 1.3]], turn); const kind = i ? Math.floor(rand() * 3) : 0;
            const [pts, up, tone] = [[spin(block(1.5, 1.2), turn), 2.5, '#d8c8aa'], [circle(8, 0.65), 1.5, '#f1efe8'], [spin(block(0.7, 0.45), turn), 0.9, '#c9ccce']][kind];
            put({ x: x + dx, z: z + dz, rings: [0.1, up].map((y) => ({ y: GROUND + h + y, pts })), style: PLAIN, tone, smooth: kind === 1, roof: true });
        }
    };
    const windTower = (x, z, h, turn, tone) => { const pts = spin(block(1.7, 1.7), turn); put({ x, z, rings: [{ y: GROUND, pts }, { y: GROUND + h, pts }, { y: GROUND + h, pts: spin(pts, 0, 1.14) }, { y: GROUND + h + 0.7, pts: spin(pts, 0, 1.14) }], style: FINS, tone, souk: true, roof: true }); };
    const [mx, mz] = [-104, -152];
    house({ x: mx, z: mz, a: 9, b: 8, h: 8.5, turn: 0.2, tone: '#efe6d2', souk: true });
    put({ x: mx, z: mz, rings: [8.6, 11.4].map((y) => ({ y: GROUND + y, pts: circle(16, 5) })), style: FINS, tone: '#e9dcc0', smooth: true, souk: true, roof: true });
    put({ x: mx, z: mz, rings: Array.from({ length: 7 }, (_, i) => { const t = (i / 6) * 1.5; return { y: GROUND + 11.4 + Math.sin(t) * 5.4, pts: circle(16, Math.cos(t) * 5.1) }; }), style: PLAIN, tone: '#c9a24e', smooth: true, round: true, souk: true, roof: true });
    [[-1, 1], [1, 1]].forEach(([u, v]) => { const [[dx, dz]] = spin([[u * 9.8, v * 8.8]], 0.2); [[0, 17, 1.35, '#efe6d2'], [17, 18.2, 2.0, '#e4d5b4'], [18.2, 23, 1.0, '#efe6d2']].forEach(([y0, y1, r, tone]) => put({ x: mx + dx, z: mz + dz, rings: [y0, y1].map((y) => ({ y: GROUND + y, pts: circle(10, r) })), style: r > 1.2 && r < 1.5 ? SAND : PLAIN, tone, smooth: true, souk: true, roof: y0 > 0 })); put({ x: mx + dx, z: mz + dz, rings: [[23, 1.05], [24.2, 0.8], [26.4, 0.04]].map(([y, r]) => ({ y: GROUND + y, pts: circle(10, r) })), style: PLAIN, tone: '#c9a24e', smooth: true, round: true, souk: true, roof: true }); });
    for (let i = 0; i < 300; i += 1) {
        const [x, z] = [-184 + rand() * 104, -262 + rand() * 142];
        const [a, b, h, turn] = [4 + rand() * 4.5, 3.5 + rand() * 3, 5.5 + rand() * 6.5, 0.25 - (z + 200) * 0.002 + (rand() - 0.5) * 0.12];
        if (lakeAt(x, z) < 21 || x < coast(z) + 26 || clash(out, x, z, Math.max(a, b) + 1.6) || Math.hypot(x - mx, z - mz) < 21) continue;
        const it = { x, z, a, b, h, turn, tone: STONES[Math.floor(rand() * 5)] };
        house({ ...it, souk: true });
        clutter(it, 1 + Math.floor(rand() * 2));
        if (rand() < 0.42) { const [[dx, dz]] = spin([[(a - 2.1) * (rand() > 0.5 ? 1 : -1), (b - 2.1) * (rand() > 0.5 ? 1 : -1)]], turn); windTower(x + dx, z + dz, h + 4 + rand() * 2.5, turn, it.tone); }
    }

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
            const it = { x, z, a: 6 + rand() * 3.5, b: 5 + rand() * 2.8, h, turn: (rand() - 0.5) * 0.12, style: rand() > 0.35 ? SAND : BALCONY, tone: pick(STONES), shift: Math.min(0, 17 - h) };
            house(it);
            if (!far && !it.shift) clutter(it, 1 + Math.floor(rand() * 3));
            // Крыло пониже: дом не кубик
            if (!far && rand() < 0.6) { const w = rand() > 0.5 ? 1 : -1; house({ ...it, x: x + w * it.a * 0.8, z: z + (rand() - 0.5) * 5, a: it.a * 0.55, b: it.b * 0.7, h: h * (0.45 + rand() * 0.3), shift: 0 }); }
        } else if (u < 0.86) {
            const h = 16 + rand() * 5;
            put({ x, z, rings: [-h - 1, -1].map((y) => ({ y: GROUND + y, pts: block(11, 8.5) })), style: rand() > 0.5 ? BALCONY : SAND, tone: pick(STONES), shift: h + 1, hidden: true });
        } else put({ x, z, rings: [], style: PLAIN, tone: '#ffffff', park: true });
    }
    return out;
}

/** Парапет: стена поднимается на up над крышей, внутри — полка и стенка вниз. */
const lipped = (pts, y, up, k) => { const inner = spin(pts, 0, k); return [{ y: y + up, pts }, { y: y + up, pts: inner, lip: true }, { y: y + 0.1, pts: inner, lip: true }]; };

/** Мешает ли новому дому уже стоящий. */
function clash(list, x, z, r) {
    return list.some((b) => b.rings.length && !b.hidden && !b.roof && b.rings[0].pts.some(([px, pz]) => Math.hypot(b.x + px - x, b.z + pz - z) < r) || (!b.roof && Math.hypot(b.x - x, b.z - z) < r * 0.9));
}

/** Стены города, контур с озера. */
export const cityGeometry = wallsGeometry;
export const outlineTexture = (plan) => skylineOf(plan, { x: LAKE.x, y: GROUND + 1, z: LAKE.z });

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

/**
 * Карта земли: R — тени сейчас, G — тени ровного города, B — чем покрыто:
 * 0 песок, половина — камень, 1 — газон. Рисуется на холсте один раз.
 */
export function drawLand(ctx, size, plan, palms) {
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
    const cast = (shifted, style) => castShadows(ctx, plan, { X, Z, sun: SUN, ground: GROUND, shifted, style });
    cast(false, '#ff0000');
    cast(true, '#00ff00');
    // Тени пальм: ствол и звезда листьев; лежат и при ровном городе
    ctx.strokeStyle = '#c0c000';
    ctx.lineCap = 'round';
    palms.forEach(({ p: [x, , z], s: [s], r }) => {
        const tall = 7.2 * s; const [cx, cz] = [x - (SUN[0] / SUN[1]) * tall, z - (SUN[2] / SUN[1]) * tall];
        const line = (x0, z0, x1, z1, wide) => { ctx.lineWidth = wide * k; ctx.beginPath(); ctx.moveTo(X(x0), Z(z0)); ctx.lineTo(X(x1), Z(z1)); ctx.stroke(); };
        line(x, z, cx, cz, 0.5);
        for (let i = 0; i < 9; i += 1) { const a = r + (i / 9) * Math.PI * 2; line(cx, cz, cx + Math.cos(a) * 3 * s, cz + Math.sin(a) * 3 * s, 0.9); }
    });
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

/** Море: до самого берега, под кромку земли заходит на полтора метра. */
export function seaGeometry() {
    const geo = new THREE.PlaneGeometry(1, 1420, 1, 142).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i += 1) { const z = p.getZ(i) - 600; p.setXYZ(i, p.getX(i) < 0 ? -1360 : coast(z) + 1.5, 0, z); }
    return geo;
}

/** Делит грани по воде: [суша целиком, полоса, которую режет берег]; что под водой целиком — не нужно никому. */
export function landParts(geometry) {
    const p = geometry.attributes.position;
    const [dry, edge] = [[], []];
    const index = geometry.index.array;
    for (let f = 0; f < index.length; f += 3) {
        const at = [index[f], index[f + 1], index[f + 2]];
        const [x, z] = [at.reduce((s, v) => s + p.getX(v), 0) / 3, at.reduce((s, v) => s + p.getZ(v), 0) / 3];
        // До воды отсюда не ближе away, а грань вся внутри reach: поле растёт не круче 1,6 на метр
        const away = Math.min(lakeAt(x, z), x - coast(z));
        const reach = 1.6 * Math.max(...at.map((v) => Math.hypot(p.getX(v) - x, p.getZ(v) - z)));
        if (away > reach) dry.push(...at); else if (away > -reach) edge.push(...at);
    }
    return [dry, edge].map((list) => {
        const part = new THREE.BufferGeometry();
        Object.entries(geometry.attributes).forEach(([name, a]) => part.setAttribute(name, a));
        part.setIndex(list);
        return part;
    });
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
    const { box, turn, beam, skin, done } = packer();
    const [wood, linen, white, brass] = ['#8a5f38', '#d9ccb4', '#e6e0d4', '#b98c46'];
    const { x0, x1, z0, z1 } = POOL;
    /** Свёрнутое полотенце: валик поперёк лежака. */
    const turnX = (x, y, z, r, long, col) => skin([[0, 0.3], [0, 1], [1, 1], [1, 0.3]].map(([t, k]) => Array.from({ length: 12 }, (_, i) => { const q = (i / 12) * Math.PI * 2; return [x + t * long, y + Math.sin(q) * r * k, z + Math.cos(q) * r * k]; })), (j) => [j === 1 ? col : '#e8dfcc']);
    // Бортик из светлого камня с трёх сторон
    box(x0 - 0.2, 0, (z0 + z1) / 2, 0.4, 0.05, z1 - z0, '#e9dfcb');
    box(x1 + 0.2, 0, (z0 + z1) / 2, 0.4, 0.05, z1 - z0, '#e9dfcb');
    /** Мягкое: скруглённое сечение w×t вдоль ломаной way (y, z), подушка прошита поперёк. */
    const padded = (x, way, w, t, paint, tuft = 0) => {
        const rings = [];
        for (let k = 0; k < way.length - 1; k += 1) {
            const [a, b] = [way[k], way[k + 1]]; const long = Math.hypot(b[0] - a[0], b[1] - a[1]); const steps = Math.max(2, Math.round(long / 0.1));
            for (let i = k ? 1 : 0; i <= steps; i += 1) rings.push([mix(a[0], b[0], i / steps), mix(a[1], b[1], i / steps), (b[1] - a[1]) / long, (a[0] - b[0]) / long]);
        }
        const last = rings.length - 1;
        skin(rings.map(([y, z, ny, nz], j) => {
            const end = Math.min(j, last - j); const slim = end === 0 ? 0.05 : end === 1 ? 0.86 : 1; const seam = 1 - tuft * (j % 4 === 2 ? 1 : 0);
            return Array.from({ length: 16 }, (_, i) => { const q = (i / 16) * Math.PI * 2; const [c, s] = [Math.cos(q), Math.sin(q)]; const u = Math.sign(c) * Math.abs(c) ** 0.35 * (w / 2) * (end === 0 ? 0.9 : 1); const v = Math.sign(s) * Math.abs(s) ** 0.6 * (t / 2) * slim * seam; return [x + u, y + ny * v, z + nz * v]; });
        }), (j, i) => paint(j / last, i));
    };
    LOUNGERS.forEach(({ x, z, tone }, k) => {
        const [cloth, towel] = [['#f3ede0', '#efe7d6', '#dfa63f'][tone], ['#2f8f97', '#d8693f', '#f4efe4'][(k * 7) % 3]];
        const [top, back] = [0.355, [[0.355, z + 0.96], [0.895, z + 1.66]]];
        // Рама из тика: рейки поперёк, подъёмная спинка на упоре
        [-0.33, 0.33].forEach((d) => { beam([x + d, 0.27, z - 0.34], [x + d, 0.27, z + 1.72], 0.026, wood); beam([x + d, 0.29, z + 1.0], [x + d, 0.8, z + 1.7], 0.022, wood); [-0.24, 1.6].forEach((e) => beam([x + d, 0, z + e], [x + d, 0.27, z + e], 0.026, wood)); beam([x + d * 0.9, 0.27, z + 1.62], [x + d * 0.9, 0.62, z + 1.46], 0.012, brass); });
        for (let i = 0; i < 9; i += 1) box(x, 0.275, z - 0.32 + i * 0.155, 0.64, 0.02, 0.09, wood);
        for (let i = 0; i < 6; i += 1) { const t = i / 5; const [y, q] = [mix(0.3, 0.8, t), mix(z + 1.04, z + 1.7, t)]; beam([x - 0.32, y, q], [x + 0.32, y, q], 0.02, wood); }
        // Матрас в два колена и валик под голову
        padded(x, [[top, z - 0.34], ...back], 0.66, 0.11, () => [cloth], 0.22);
        padded(x, [[0.845, z + 1.36], [0.935, z + 1.52]], 0.5, 0.12, () => [towel]);
        // Полотенце: на пустом лежаке свёрнуто в ногах, на занятом перекинуто через спинку
        if ([1, 4, 6].includes(k)) [-0.12, 0.04, 0.2].forEach((d) => turnX(x + d, 0.46, z - 0.1, 0.07, 0.15, towel));
        else skin([[0.6, 1.17], [0.78, 1.42], [0.965, 1.66], [0.975, 1.73], [0.9, 1.79], [0.62, 1.8], [0.4, 1.795]].map(([y, q], j) => Array.from({ length: 9 }, (_, i) => { const u = i / 8 - 0.5; return [x + u * 0.46, y + 0.02 + Math.sin(i * 1.9 + k) * 0.006, z + q + Math.sin(i * 2.3 + j + k) * 0.012 * (j > 3 ? 1 : 0.2)]; })), (j) => [j === 0 || j === 5 ? '#f4efe4' : towel], false);
    });
    // Столики между парами и поднос
    [[12.3, 2.4], [18.3, 2.4], [12.3, 7.6], [18.3, 7.6]].forEach(([x, z], i) => {
        turn(x, 0, z, [[0.2, 0], [0.04, 0.03], [0.04, 0.42], [0.3, 0.44], [0.3, 0.48], [0.001, 0.48]], 14, () => [white]);
        turn(x - 0.09, 0.48, z, [[0.035, 0], [0.045, 0.16], [0.001, 0.16]], 8, () => [i % 2 ? '#f08a3c' : '#e4536a']);
        turn(x + 0.11, 0.48, z + 0.05, [[0.1, 0], [0.13, 0.05], [0.001, 0.09]], 10, () => ['#e6b23c']);
        // Квадратный зонт: ткань провисает между спицами, по краю — фестоны
        const [c, r, y] = [z + 0.7, 1.75, 2.34];
        turn(x, 0, c, [[0.3, 0], [0.3, 0.05], [0.24, 0.08], [0.05, 0.09]], 18, () => ['#cfc6b6']);
        turn(x, 0.08, c, [[0.034, 0], [0.03, 2.72], [0.001, 2.74]], 8, () => [wood]);
        turn(x, 1.98, c, [[0.035, 0], [0.06, 0.02], [0.06, 0.09], [0.035, 0.11]], 10, () => [brass]);
        const n = 48; const around = (i) => { const q = (i / n) * 4; const k = Math.floor(q) % 4; const u = q - Math.floor(q); const e = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]; return [mix(e[k][0], e[k + 1][0], u), mix(e[k][1], e[k + 1][1], u), u]; };
        // Две спицы на грань: по углу и посередине
        const canopy = (t, i) => { const [a, b, u] = around(i); const span = Math.abs(Math.sin(u * Math.PI * 2)); return [x - a * r * t * (1 - 0.035 * span * t), mix(2.84, y, t ** 0.9) - span * 0.085 * t * (1.15 - t * 0.5) - Math.sin(t * Math.PI) * 0.035, c + b * r * t * (1 - 0.035 * span * t)]; };
        skin([0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1].map((t) => Array.from({ length: n }, (_, i) => canopy(t, i))), () => [linen, 41]);
        skin([0, 0.4, 1].map((d) => Array.from({ length: n }, (_, i) => { const p = canopy(1, i); const u = around(i)[2]; return [p[0], p[1] - d * (0.12 + 0.07 * Math.abs(Math.sin(u * Math.PI * 6))), p[2]]; })), (j) => [j ? '#e9dfca' : linen, 45]);
        // Верхний клапан, под которым выходит горячий воздух
        skin([0.02, 0.14, 0.2].map((t) => Array.from({ length: n }, (_, i) => { const p = canopy(t, i); return [p[0], p[1] + 0.05 - t * 0.12, p[2]]; })), () => [linen, 41]);
        for (let k = 0; k < 8; k += 1) { const p = canopy(1, k * 6); beam([x, 2.76, c], [p[0], p[1] + 0.005, p[2]], 0.011, wood); const m = canopy(0.55, k * 6); beam([x, 2.03, c], [m[0], m[1] - 0.02, m[2]], 0.009, wood); }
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
        // Идут вдоль берега: t — где, r — как далеко от воды, v — метров в секунду
        return { t, away: r - lakeEdge(t), v: (rand() > 0.5 ? 1 : -1) * (rand() < 0.35 ? 0 : 0.7 + rand() * 0.6), p: strollAt(t, r - lakeEdge(t)), s: 0.92 + rand() * 0.2, c: tones[Math.floor(rand() * 8)] };
    });
}
export const strollAt = (t, away) => { const r = lakeEdge(t) + away; return [LAKE.x + Math.cos(t) * r * LAKE.a, GROUND, LAKE.z + Math.sin(t) * r * LAKE.b]; };

/** Прохожий на семь пикселей: брюки, рубашка, голова и тень на плитах. */
export function passerGeometry() {
    const { turn, quad, done } = packer();
    turn(0, 0, 0, [[0.14, 0], [0.18, 0.86]], 4, () => ['#3a3a40']);
    turn(0, 0.84, 0, [[0.19, 0], [0.27, 0.5], [0.06, 0.64]], 5, () => ['#ffffff']);
    turn(0, 1.47, 0, [[0.05, 0], [0.12, 0.14], [0.01, 0.28]], 5, (j) => [j ? '#20160f' : '#c79a7a']);
    const [dx, dz] = [-SUN[0] / SUN[1], -SUN[2] / SUN[1]]; const l = Math.hypot(dx, dz); const [sx, sz] = [(-dz / l) * 0.2, (dx / l) * 0.2]; const far = 1.7;
    quad([sx, 0.04, sz], [dx * far + sx, 0.04, dz * far + sz], [dx * far - sx, 0.04, dz * far - sz], [-sx, 0.04, -sz], '#4a4238');
    return done();
}
