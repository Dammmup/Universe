import * as THREE from 'three';
import { seededRandom } from './geo';

/**
 * Живые ветки, вайи и листья джунглей — настоящей геометрией, лист за листом:
 * изгиб, желобок по жилке, волна по краю. В сцену они в таком виде не идут:
 * lib/leafAtlas.js один раз снимает их сверху в общий атлас, а кроны
 * (lib/jungleForms.js) собираются из карточек с этими снимками.
 */

const mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };

/**
 * Клетки атласа: [колонка, ряд, ширина, высота]; колонок 8, рядов 4. В клетке
 * единица длины — ширина колонки, низ ветки — у нижнего края.
 */
export const ATLAS = { cols: 8, rows: 4 };
export const CELLS = {
    paddle: [0, 0, 1, 2],
    fern: [1, 0, 1, 2],
    palm: [2, 0, 2, 2],
    vine: [4, 0, 1, 2],
    creeper: [5, 0, 1, 2],
    heart: [6, 0, 2, 1],
    monstera: [6, 1, 2, 1],
    laurel: [0, 2, 2, 1],
    feather: [2, 2, 2, 1],
    fig: [4, 2, 2, 1],
    hand: [6, 2, 2, 1],
    mass: [0, 3, 2, 1],
    spray: [2, 3, 2, 1],
    dense: [4, 3, 2, 1],
    umbrella: [6, 3, 2, 1],
};

/** Место точки клетки в атласе: s и t от 0 до 1, t — от черешка к концу. */
export function leafUv(name, s, t) {
    const [col, row, w, h] = CELLS[name];
    return [(col + w * mix(0.006, 0.994, s)) / ATLAS.cols, (row + h * mix(0.003, 0.997, t)) / ATLAS.rows];
}

/** Рисунок листа для шейдера: стебель, кожистый с жилками, ремень, весло, сердце, резной. */
export const KIND = { stem: 0, net: 1, strap: 2, paddle: 3, heart: 4, split: 5 };

// Половина ширины листа вдоль его длины, наибольшая — 1
const OUTLINE = {
    // Кончик оттянут в «капельницу»: по нему с листа сбегает дождь
    laurel: (t) => Math.sin(Math.PI * t ** 0.86) ** 0.85 * (1 - 0.72 * ramp(0.72, 0.98, t)) + 0.012,
    oval: (t) => Math.sin(Math.PI * (t * 0.97 + 0.015)) ** 0.7,
    strap: (t) => Math.sin(Math.PI * (t * 0.9 + 0.09) ** 0.75) ** 0.8 * (1 - 0.35 * t),
    paddle: (t) => Math.sin(Math.PI * (t * 0.994 + 0.004)) ** 0.46 * (1 - 0.18 * t),
    heart: (t) => (0.4 + 0.6 * Math.min(1, t * 5.5) ** 0.5) * (1 - t) ** 0.72 * (1 + 0.55 * t) + 0.004,
    rod: () => 1,
};

/** Половина ширины весла геликонии в долях клетки: по ней режется сама форма, и край не зубчатый. */
export const paddleEdge = (t) => 0.9 * OUTLINE.paddle(Math.min(1, Math.max(0, (t * 4 - 0.14) / 3.8)));

/** Копит листья одного атласа. */
function press() {
    const data = { position: [], along: [], leaf: [], cell: [], wide: [], shade: [] };
    const index = [];
    const blades = [];
    let home = [0, 0, 1, 1];
    let layer = 0;

    /**
     * Один лист: at — черешок, dir — куда растёт, up — куда смотрит лицом.
     * bend — насколько поник (радианы), fold — желобок, wave — волна по краю.
     */
    const blade = ({ at, dir, up = [0, 0, 1], long, wide, outline = OUTLINE.laurel, bend = 0.4, fold = 0.3, wave = 0, nu = 7, nv = 2, kind = KIND.net, dice = 0.5, sinus = 0, seen = true }) => {
        const d = unit(dir);
        const n = unit(sub(up, d.map((q) => q * dot(up, d))));
        const side = cross(d, n);
        const first = data.position.length / 3;
        const a = Math.abs(bend) < 1e-3 ? 1e-3 : bend;
        const [open, rise] = [Math.cos(fold), Math.sin(fold)];
        for (let i = 0; i <= nu; i += 1) {
            const t = i / nu;
            const [c, q] = [Math.cos(a * t), Math.sin(a * t)];
            const run = (q / a) * long;
            const drop = ((1 - c) / a) * long;
            const w = outline(t) * wide;
            const [ax, ay, az] = [d[0] * c - n[0] * q, d[1] * c - n[1] * q, d[2] * c - n[2] * q];
            for (let j = -nv; j <= nv; j += 1) {
                const s = j / nv;
                const lift = Math.abs(s) * w * rise + (wave ? wave * w * s * s * Math.sin(t * 17 + dice * 40 + s) : 0);
                // У сердцевидного листа доли заходят за черешок
                const back = sinus ? sinus * Math.sin(Math.abs(s) * 1.5708) ** 1.3 * (1 - t) ** 4 * long : 0;
                const out = s * w * open;
                data.position.push(
                    home[0] + at[0] + d[0] * run - n[0] * drop + side[0] * out + (n[0] * c + d[0] * q) * lift - ax * back,
                    home[1] + at[1] + d[1] * run - n[1] * drop + side[1] * out + (n[1] * c + d[1] * q) * lift - ay * back,
                    at[2] + d[2] * run - n[2] * drop + side[2] * out + (n[2] * c + d[2] * q) * lift - az * back,
                );
                data.along.push(ax, ay, az);
                data.leaf.push(t, s, dice, kind);
                data.cell.push(home[0], home[1], home[2], home[3]);
                data.wide.push(w);
                data.shade.push(1);
            }
        }
        const row = nv * 2 + 1;
        for (let i = 0; i < nu; i += 1) {
            for (let j = 0; j < nv * 2; j += 1) {
                const q = first + i * row + j;
                index.push(q, q + 1, q + row, q + 1, q + row + 1, q + row);
            }
        }
        blades.push({ first, count: (nu + 1) * row, x: at[0] + d[0] * long * 0.5, y: at[1] + d[1] * long * 0.5, z: at[2] + d[2] * long * 0.4, r: Math.max(wide, long * 0.42), layer, seen });
    };

    /** Стебель по точкам: узкая выпуклая лента. */
    const stem = (points, thick) => points.slice(1).forEach((b, i) => {
        const a = points[i];
        const t = i / (points.length - 1);
        const dir = sub(b, a);
        blade({ at: a, dir, long: Math.hypot(...dir) * 1.04, wide: thick * (1 - t * 0.65), outline: OUTLINE.rod, bend: 0, fold: -0.8, nu: 1, nv: 1, kind: KIND.stem, seen: false });
    });

    return {
        blade,
        stem,
        /** Начать клетку. Возвращает половину её ширины и высоты. */
        open(name) {
            const [col, row, w, h] = CELLS[name];
            home = [col + w / 2, row * 2 + h, w / 2, h];
            layer += 1;
            return [w / 2, h];
        },
        done() {
            // Лист под листом темнее: тень от всех, кто выше и рядом
            const { position, shade, cell } = data;
            const rooms = new Map();
            blades.forEach((b) => { if (!rooms.has(b.layer)) rooms.set(b.layer, []); if (b.seen) rooms.get(b.layer).push(b); });
            blades.forEach((b) => {
                const others = rooms.get(b.layer).filter((o) => o !== b && o.z > b.z - 0.2 && Math.hypot(o.x - b.x, o.y - b.y) < o.r + b.r * 1.5);
                if (!others.length) return;
                for (let i = b.first; i < b.first + b.count; i += 1) {
                    const x = position[i * 3] - cell[i * 4];
                    const y = position[i * 3 + 1] - cell[i * 4 + 1];
                    const z = position[i * 3 + 2];
                    let dark = 0;
                    for (let k = 0; k < others.length; k += 1) {
                        const o = others[k];
                        const over = o.z - z;
                        if (over < 0.012) continue;
                        const far = ((o.x - x) ** 2 + (o.y - y) ** 2) / (o.r * o.r);
                        if (far < 1) dark += (1 - far) * Math.min(1, over * 9);
                    }
                    shade[i] = 0.2 + 0.8 * Math.exp(-dark * 0.5);
                }
            });
            const geo = new THREE.BufferGeometry();
            Object.entries({ position: 3, along: 3, leaf: 4, cell: 4, wide: 1, shade: 1 }).forEach(([name, size]) => {
                geo.setAttribute(name === 'position' ? name : `a${name[0].toUpperCase()}${name.slice(1)}`, new THREE.Float32BufferAttribute(data[name], size));
            });
            geo.setIndex(index);
            geo.computeVertexNormals();
            return geo;
        },
    };
}

/** Точки плавно изогнутой ветки. */
function sweep(from, angle, long, curl, n, dip = 0) {
    const out = [from];
    let [x, y, z] = from;
    for (let i = 0; i < n; i += 1) {
        const a = angle + curl * (i / n);
        x += (Math.sin(a) * long) / n;
        y += (Math.cos(a) * long) / n;
        z -= (dip * long) / n;
        out.push([x, y, z]);
    }
    return out;
}
const pointOn = (points, t) => {
    const f = Math.min(0.9999, Math.max(0, t)) * (points.length - 1);
    const i = Math.floor(f);
    return points[i].map((q, k) => mix(q, points[i + 1][k], f - i));
};
const headOn = (points, t) => {
    const i = Math.min(points.length - 2, Math.floor(t * (points.length - 1)));
    return Math.atan2(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
};

/** Листья по очереди с двух сторон ветки и один на конце. */
function dress(p, rand, points, { count, long, wide, from = 0.18, open = 0.95, outline, kind, tilt = 0.55, bend = 0.45, nu, nv, wave = 0.12 }) {
    for (let i = 0; i <= count; i += 1) {
        const last = i === count;
        const t = last ? 1 : mix(from, 0.98, i / count);
        const side = i % 2 ? 1 : -1;
        const a = headOn(points, t) + (last ? 0 : side * (open + (rand() - 0.5) * 0.5) * mix(1.1, 0.7, t));
        const s = (0.78 + rand() * 0.4) * mix(1, 0.82, t);
        const at = pointOn(points, t);
        at[2] += 0.02 + rand() * 0.1;
        p.blade({
            at, dir: [Math.sin(a), Math.cos(a), (rand() - 0.62) * 0.55], up: [(rand() - 0.5) * tilt * 2, (rand() - 0.5) * tilt * 2, 1],
            long: long * s, wide: wide * s, outline, kind, bend: bend * (0.5 + rand()), fold: 0.18 + rand() * 0.3, wave, dice: rand(), nu, nv,
        });
    }
}

/** Ветка с боковыми побегами. */
function branch(p, rand, { sides, reach, count, leaf, tall = 1.5 }) {
    const main = sweep([(rand() - 0.5) * 0.1, -1, 0], (rand() - 0.5) * 0.24, tall, (rand() - 0.5) * 0.4, 7);
    p.stem(main, 0.026);
    for (let i = 0; i < sides; i += 1) {
        const t = mix(0.14, 0.86, i / Math.max(1, sides - 1));
        const side = i % 2 ? 1 : -1;
        const twig = sweep(pointOn(main, t), headOn(main, t) + side * (0.85 + rand() * 0.3), reach * mix(1.05, 0.62, Math.abs(t - 0.35) * 1.5), -side * 0.45, 5, (rand() - 0.5) * 0.3);
        p.stem(twig, 0.014);
        dress(p, rand, twig, { count, ...leaf });
    }
    dress(p, rand, main, { count: Math.round(count * 0.9), ...leaf, from: 0.45 });
}

/** Лист из дольками от одной точки — «ладонь». */
function palmate(p, rand, at, { fingers, long, wide, turn, spread = 2.2, up = [0, 0, 1], outline = OUTLINE.oval, bend = 0.5, dice = rand(), nu = 6 }) {
    for (let i = 0; i < fingers; i += 1) {
        const f = i / (fingers - 1) - 0.5;
        const a = turn + f * spread * 2;
        const s = 1 - Math.abs(f) * 0.62;
        p.blade({
            at: [at[0], at[1], at[2] + rand() * 0.012], dir: [Math.sin(a), Math.cos(a), 0.12], up: [up[0] + Math.sin(a) * 0.2, up[1] + Math.cos(a) * 0.2, 1],
            long: long * s * (0.92 + rand() * 0.16), wide: wide * s, outline, bend: bend * (0.7 + rand() * 0.6), fold: 0.22, wave: 0.08, dice: Math.min(1, dice + (rand() - 0.5) * 0.12), nu,
        });
    }
}

/** Гроздь листвы целиком: купол, край рваный, в просветах — листья нижнего слоя. full — без просветов во всю клетку. */
function thick(p, rand, { count, long, wide, full = false, outline }) {
    const edge = Array.from({ length: 11 }, () => 0.6 + rand() * 0.33);
    const deep = Math.round(count * 0.42);
    for (let i = -deep; i < count; i += 1) {
        const low = i < 0;
        // Золотая спираль кладёт листья ровно, без проплешин
        const a = i * 2.399963 + rand() * 0.5;
        const q = Math.sqrt((low ? i + deep + 0.5 : i + 0.5) / (low ? deep : count));
        const lobe = (a / (Math.PI * 2)) * 11;
        const k = ((Math.floor(lobe) % 11) + 11) % 11;
        const r = full ? q * 1.45 : q * mix(edge[k], edge[(k + 1) % 11], lobe - Math.floor(lobe)) * (low ? 0.9 : 1);
        const at = [Math.cos(a) * r, Math.sin(a) * r];
        const dome = (full ? 0.1 * rand() : Math.sqrt(Math.max(0, 1 - q * q)) * 0.5) - (low ? 0.4 : 0);
        // Листья свисают и смотрят от середины грозди наружу
        const out = full || low ? rand() * 6.283 : Math.atan2(at[0], at[1] - 0.6) + (rand() - 0.5) * 1.5;
        const lean = full ? 0 : 0.7;
        const s = (0.7 + rand() * 0.6) * (low ? 1.35 : 1);
        const [sx, sy] = [Math.sin(out) * long * s, Math.cos(out) * long * s];
        p.blade({
            at: [at[0] - sx * 0.4, at[1] - sy * 0.4, dome + rand() * 0.14 - 0.1], dir: [Math.sin(out), Math.cos(out), (rand() - 0.6) * 0.6],
            up: [at[0] * lean + (rand() - 0.5) * 0.9, at[1] * lean + 0.12 + (rand() - 0.5) * 0.9, 0.9],
            long: long * s, wide: wide * s, outline, bend: 0.3 + rand() * 0.6, fold: 0.15 + rand() * 0.3, wave: 0.1, dice: rand(), nu: low ? 3 : 4, nv: 1,
        });
    }
}

/** Плеть лианы сверху вниз. */
function strand(p, rand, x0, { count, long, wide, thin, outline, kind }) {
    const pts = Array.from({ length: 15 }, (_, i) => [x0 + Math.sin(i * 0.8 + x0 * 9) * 0.05, 1.98 - i * 0.262, 0]);
    p.stem(pts, thin);
    for (let i = 0; i < count; i += 1) {
        const t = (i + 0.3 + rand() * 0.4) / count;
        const side = i % 2 ? 1 : -1;
        const at = pointOn(pts, t);
        const a = Math.PI + side * -(0.45 + rand() * 0.75);
        const s = (0.75 + rand() * 0.45) * mix(1, 0.6, t * t);
        at[2] += rand() * 0.12;
        p.blade({ at, dir: [Math.sin(a), Math.cos(a), 0.15 - rand() * 0.2], up: [side * 0.3 + (rand() - 0.5) * 0.8, 0.35 * rand(), 1], long: long * s, wide: wide * s, outline, kind, bend: 0.5 * rand() + 0.2, fold: 0.25, wave: 0.08, dice: rand(), nu: 7, nv: 2, sinus: kind === KIND.heart ? 0.2 : 0 });
    }
}

/** Все клетки атласа одной сеткой. fine = false — для маленького атласа: мелочи меньше, а рисунок тот же. */
export function leafSheet(fine = true) {
    const few = fine ? 1 : 0.6;
    const grow = fine ? 1 : 1.25;
    const p = press();
    const rand = seededRandom(0x1eaf5);

    p.open('paddle');
    p.stem(sweep([0, -2, 0], 0, 0.2, 0, 1), 0.035);
    p.blade({ at: [0, -1.86, 0], dir: [0, 1, 0], long: 3.8, wide: 0.45, outline: OUTLINE.paddle, bend: 0.001, fold: 0.16, wave: 0.07, nu: 64, nv: 10, kind: KIND.paddle, dice: 0.5, seen: false });

    p.open('fern');
    const spine = sweep([0, -1.99, 0], 0, 3.94, 0, 16);
    p.stem(spine, 0.016);
    for (let i = 0; i < 31; i += 1) {
        const t = 0.05 + 0.94 * (i / 31) ** 0.94;
        const reach = 0.485 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)) ** 0.62;
        [-1, 1].forEach((side) => {
            const a = side * mix(1.42, 0.85, t);
            const twig = sweep(pointOn(spine, t), a, reach, -side * 0.28, 5);
            p.stem(twig, 0.0045);
            const n = Math.max(3, Math.round(reach * 38 * few));
            const dice = rand();
            for (let k = 0; k < n; k += 1) {
                const u = (k + 0.4) / n;
                [-1, 1].forEach((s) => {
                    const b = headOn(twig, u) + s * 1.12;
                    const size = 0.052 * grow * (1 - u * 0.75) * (0.7 + reach);
                    p.blade({ at: pointOn(twig, u), dir: [Math.sin(b), Math.cos(b), 0.05], up: [(rand() - 0.5) * 0.4, (rand() - 0.5) * 0.4, 1], long: size, wide: size * 0.27, outline: OUTLINE.oval, bend: 0.5, fold: 0.1, nu: 2, nv: 1, dice: Math.min(1, dice * 0.8 + rand() * 0.2), seen: false });
                });
            }
        });
    }

    p.open('palm');
    const rachis = sweep([0, -1.99, 0], 0, 3.5, 0, 10);
    p.stem(rachis, 0.034);
    for (let i = 0; i < 46; i += 1) {
        const t = 0.07 + 0.93 * (i / 45);
        [-1, 1].forEach((side) => {
            const a = side * mix(1.25, 0.16, t ** 1.7) + (rand() - 0.5) * 0.1;
            const long = Math.min(1.0 / Math.max(0.35, Math.abs(Math.sin(a))), 1.18) * Math.sin(Math.PI * Math.min(1, t * 0.7 + 0.2)) ** 0.7 * mix(1, 0.62, t * t) * (0.9 + rand() * 0.1);
            const at = pointOn(rachis, t);
            p.blade({ at: [at[0], at[1], 0.02 + rand() * 0.05], dir: [Math.sin(a), Math.cos(a), 0.1], up: [-side * 0.35 + (rand() - 0.5) * 0.3, 0.15, 1], long, wide: 0.05, outline: OUTLINE.strap, bend: 0.35 + rand() * 0.4, fold: 0.32, nu: 7, nv: 1, kind: KIND.strap, dice: rand() });
        });
    }

    p.open('vine');
    strand(p, rand, -0.12, { count: 24, long: 0.36, wide: 0.15, thin: 0.014, outline: OUTLINE.heart, kind: KIND.heart });
    strand(p, rand, 0.16, { count: 20, long: 0.32, wide: 0.13, thin: 0.012, outline: OUTLINE.heart, kind: KIND.heart });

    p.open('creeper');
    [-0.27, 0.02, 0.28].forEach((x) => strand(p, rand, x, { count: 34, long: 0.2, wide: 0.062, thin: 0.008, outline: OUTLINE.laurel, kind: KIND.net }));

    p.open('heart');
    p.stem(sweep([0, -1, -0.02], 0, 0.36, 0, 2), 0.026);
    p.blade({ at: [0, -0.66, 0], dir: [0, 1, 0], long: 1.6, wide: 0.7, outline: OUTLINE.heart, bend: 0.001, fold: 0.14, wave: 0.05, nu: 36, nv: 14, kind: KIND.heart, dice: 0.45, sinus: 0.2, seen: false });

    p.open('monstera');
    p.stem(sweep([0, -1, -0.02], 0, 0.4, 0, 2), 0.028);
    p.blade({ at: [0, -0.62, 0], dir: [0, 1, 0], long: 1.56, wide: 0.86, outline: OUTLINE.heart, bend: 0.001, fold: 0.12, wave: 0.06, nu: 40, nv: 18, kind: KIND.split, dice: 0.55, sinus: 0.22, seen: false });

    p.open('laurel');
    branch(p, rand, { sides: 8, reach: 0.84, count: 8, leaf: { long: 0.37, wide: 0.066, nu: 6, nv: 2 } });

    p.open('feather');
    const mast = sweep([0, -1, 0], 0.05, 1.42, -0.2, 7);
    p.stem(mast, 0.022);
    for (let i = 0; i < 9; i += 1) {
        const t = i === 8 ? 1 : mix(0.1, 0.95, i / 8);
        const side = i % 2 ? 1 : -1;
        const twig = sweep(pointOn(mast, t), i === 8 ? headOn(mast, 0.99) : headOn(mast, t) + side * (0.95 + rand() * 0.25), i === 8 ? 0.42 : 0.94 * mix(1, 0.72, t), -side * 0.5, 6, (rand() - 0.5) * 0.3);
        p.stem(twig, 0.009);
        for (let k = 0; k < 13; k += 1) {
            const u = mix(0.1, 1, k / 12);
            [-1, 1].forEach((s) => {
                const a = headOn(twig, u) + s * mix(1.15, 0.6, u);
                const size = 0.19 * Math.sin(Math.PI * mix(0.3, 0.9, u)) ** 0.5 * (0.9 + rand() * 0.2);
                const at = pointOn(twig, u);
                p.blade({ at: [at[0], at[1], at[2] + 0.02 + rand() * 0.03], dir: [Math.sin(a), Math.cos(a), 0.05 - rand() * 0.25], up: [(rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7, 1], long: size, wide: size * 0.19, outline: OUTLINE.oval, bend: 0.4, fold: 0.2, nu: 4, nv: 1, dice: rand() });
            });
        }
    }

    p.open('fig');
    branch(p, rand, { sides: 5, reach: 0.6, count: 4, tall: 1.28, leaf: { long: 0.6, wide: 0.155, outline: OUTLINE.oval, nu: 9, nv: 3, bend: 0.6 } });

    p.open('hand');
    const pole = sweep([0, -1, 0], -0.05, 1.3, 0.2, 7);
    p.stem(pole, 0.028);
    [[0.2, 1.05], [0.32, -1.15], [0.48, 0.95], [0.6, -0.95], [0.76, 0.7], [0.84, -0.75], [1, 0]].forEach(([t, turn]) => {
        const a = headOn(pole, Math.min(0.99, t)) + turn;
        const arm = sweep(pointOn(pole, t), a, t === 1 ? 0.14 : 0.42 + rand() * 0.12, -turn * 0.2, 4, rand() * 0.2 - 0.05);
        p.stem(arm, 0.01);
        palmate(p, rand, arm.at(-1), { fingers: 7, long: 0.46, wide: 0.07, turn: a, up: [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6, 1] });
    });

    p.open('mass');
    thick(p, rand, { count: 330 * few, long: 0.235 * grow, wide: 0.05 * grow });

    p.open('spray');
    thick(p, rand, { count: 360 * few, long: 0.2 * grow, wide: 0.052 * grow, outline: OUTLINE.oval });

    p.open('dense');
    thick(p, rand, { count: 430 * few, long: 0.32 * grow, wide: 0.075 * grow, full: true });

    p.open('umbrella');
    [[-0.38, -0.32, -2.5, 0.62], [0.42, -0.2, 2.3, 0.6], [-0.05, 0.36, 0.1, 0.72]].forEach(([x, y, turn, size], i) => {
        p.stem([[0, -1, -0.1], [x * 0.5, mix(-1, y, 0.55), -0.05], [x, y, i * 0.12]], 0.024);
        palmate(p, rand, [x, y, 0.02 + i * 0.12], { fingers: 10, long: size, wide: 0.1, turn, spread: 2.75, outline: OUTLINE.oval, bend: 0.55, nu: 8 });
    });

    return p.done();
}
