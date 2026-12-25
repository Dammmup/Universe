/**
 * Готовит фигуру человека для слоя «Тело».
 *
 * Исходник — базовая сетка и морфы MakeHuman. Эти данные их авторы отдали в
 * общественное достояние (CC0 1.0), см. assets-src/CREDITS.md. Скрипт читает
 * только данные: сетку, морфы, суставы и веса.
 *
 *   node scripts/build-human.mjs <папка makehuman/makehuman/data>
 *
 * Что делается:
 *  1. Смешиваются морфы: взрослый, подтянутый, усреднённые черты лица.
 *  2. Поза «буквой А» переводится в спокойную стойку: руки вдоль тела.
 *  3. Фигура ставится в координаты сцены: подошвы y = -3.72, рост 7.56.
 *  4. Для каждой вершины считается, сколько неба она видит (затенение складок)
 *     и сколько под ней толщины (где свет просвечивает: уши, нос, пальцы).
 *  5. Всё пакуется в public/models/human.bin; суставы — в src/data/humanJoints.js.
 *
 * Сетка хранится редкой (13 тысяч граней) и уплотняется уже в браузере:
 * так файл весит сотни килобайт, а не десятки мегабайт.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { makeRaycaster } from './raycast.mjs';

const DATA = process.argv[2];
if (!DATA || !fs.existsSync(path.join(DATA, '3dobjs/base.obj'))) {
    console.error('Укажите папку data из набора MakeHuman');
    process.exit(1);
}
const read = (f) => fs.readFileSync(path.join(DATA, f), 'utf8');

// ─── Сетка ──────────────────────────────────────────────────────────────────

const V = [];
const UV = [];
const groups = {};
{
    let g = '';
    read('3dobjs/base.obj').split('\n').forEach((line) => {
        const p = line.trim().split(/\s+/);
        if (p[0] === 'v') V.push(p.slice(1, 4).map(Number));
        else if (p[0] === 'vt') UV.push(p.slice(1, 3).map(Number));
        else if (p[0] === 'g') { g = p[1]; groups[g] ??= []; } else if (p[0] === 'f') {
            const quad = p.slice(1).map((c) => c.split('/').map((n) => parseInt(n, 10) - 1));
            const face = quad.map((c) => c[0]);
            face.uv = quad.map((c) => c[1]);
            groups[g].push(face);
        }
    });
}

function morph(file, k) {
    read(`targets/${file}.target`).split('\n').forEach((line) => {
        if (!line || line[0] === '#') return;
        const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
        V[i][0] += x * k; V[i][1] += y * k; V[i][2] += z * k;
    });
}

// Лицо — поровну из трёх групп человечества: ничьё и потому общее
['african', 'asian', 'caucasian'].forEach((e) => morph(`macrodetails/${e}-male-young`, 1 / 3));
// Подтянутый, но не атлет с обложки: доли складываются в единицу
[['maxmuscle-averageweight', 0.46], ['maxmuscle-minweight', 0.32], ['averagemuscle-averageweight', 0.22]].forEach(([kind, k]) => {
    morph(`macrodetails/universal-male-young-${kind}`, k);
    morph(`macrodetails/proportions/male-young-${kind}-idealproportions`, k * 0.7);
});

// ─── Поза ───────────────────────────────────────────────────────────────────

const rig = JSON.parse(read('rigs/default.mhskel'));
const weights = JSON.parse(read('rigs/default_weights.mhw')).weights;
const jointAt = (name) => {
    const ids = rig.joints[name];
    return ids.reduce((s, i) => s.add(new THREE.Vector3(...V[i])), new THREE.Vector3()).divideScalar(ids.length);
};
const bones = {};
const order = [];
(function visit(parent) {
    Object.entries(rig.bones).forEach(([name, b]) => {
        if ((b.parent ?? null) !== parent) return;
        bones[name] = { parent, head: jointAt(b.head), tail: jointAt(b.tail), local: new THREE.Quaternion() };
        order.push(name);
        visit(name);
    });
}(null));

const dirOf = (from, to) => to.clone().sub(from).normalize();
const world = {};
/** Куда должна смотреть кость (в пространстве фигуры) и доворот вокруг неё. */
const aim = {};
[['L', 1], ['R', -1]].forEach(([side, s]) => {
    const v = (x, y, z) => new THREE.Vector3(x * s, y, z).normalize();
    aim[`clavicle.${side}`] = { dir: v(0.95, 0.23, -0.2) };
    aim[`upperarm01.${side}`] = { dir: v(0.16, -1, -0.04), to: `lowerarm01.${side}`, twist: s * 0.55 };
    aim[`lowerarm01.${side}`] = { dir: v(0.07, -1, 0.2), to: `wrist.${side}`, twist: s * 0.45 };
    aim[`wrist.${side}`] = { dir: v(-0.04, -1, 0.12), to: `finger3-1.${side}`, twist: s * 0.4 };
    aim[`upperleg01.${side}`] = { dir: v(-0.012, -1, 0.0), to: `lowerleg01.${side}` };
    aim[`lowerleg01.${side}`] = { dir: v(0.012, -1, -0.045), to: `foot.${side}` };
    aim[`foot.${side}`] = { keep: 0.75, yaw: s * 0.14 };
});
// Пальцы чуть согнуты, как у расслабленной руки
const CURL = { 1: 0.05, 2: 0.2, 3: 0.26, 4: 0.32, 5: 0.36 };

order.forEach((name) => {
    const b = bones[name];
    const parentQ = b.parent ? world[b.parent].q : new THREE.Quaternion();
    const parentP = b.parent ? world[b.parent] : null;
    const pos = parentP
        ? b.head.clone().sub(bones[b.parent].head).applyQuaternion(parentQ).add(parentP.p)
        : b.head.clone();
    const q = parentQ.clone();
    const a = aim[name];
    if (a?.dir) {
        const now = dirOf(b.head, a.to ? bones[a.to].head : b.tail).applyQuaternion(parentQ);
        q.premultiply(new THREE.Quaternion().setFromUnitVectors(now, a.dir));
        if (a.twist) q.premultiply(new THREE.Quaternion().setFromAxisAngle(a.dir, a.twist));
    } else if (a?.keep) {
        // Стопа остаётся на полу: наклон голени в неё не передаётся
        q.identity().premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw));
    }
    const finger = /^finger(\d)-(\d)\.([LR])$/.exec(name);
    if (finger) {
        // Пальцы сводятся к среднему и сгибаются к ладони. Оси берём у самой
        // кисти: вдоль неё — к среднему пальцу, поперёк — от мизинца к указательному
        const s = finger[3];
        const at = (n) => bones[`finger${n}-1.${s}`].head;
        const hand = world[`wrist.${s}`].q;
        const down = dirOf(bones[`wrist.${s}`].head, at(3)).applyQuaternion(hand);
        const side = dirOf(at(5), at(2)).applyQuaternion(hand);
        const palm = new THREE.Vector3().crossVectors(down, side).multiplyScalar(s === 'L' ? 1 : -1).normalize();
        const along = dirOf(b.head, b.tail).applyQuaternion(q);
        const goal = along.clone();
        if (finger[1] !== '1') {
            if (finger[2] === '1') goal.lerp(down, 0.72);
            goal.normalize().addScaledVector(palm, CURL[finger[1]] * (finger[2] === '1' ? 0.7 : 1.25));
        } else goal.addScaledVector(down, finger[2] === '1' ? 0.75 : 0.35).addScaledVector(palm, 0.12);
        q.premultiply(new THREE.Quaternion().setFromUnitVectors(along, goal.normalize()));
    }
    world[name] = { p: pos, q, head: b.head };
});

const posed = V.map(() => new THREE.Vector3());
const total = new Float64Array(V.length);
const tmp = new THREE.Vector3();
Object.entries(weights).forEach(([name, list]) => {
    const w = world[name];
    list.forEach(([i, k]) => {
        tmp.set(...V[i]).sub(w.head).applyQuaternion(w.q).add(w.p);
        posed[i].addScaledVector(tmp, k);
        total[i] += k;
    });
});
posed.forEach((p, i) => { if (total[i] > 0) p.divideScalar(total[i]); else p.set(...V[i]); });

// ─── Координаты сцены ───────────────────────────────────────────────────────

const used = new Set(groups.body.flat());
let lo = Infinity; let hi = -Infinity; let zSum = 0;
used.forEach((i) => { lo = Math.min(lo, posed[i].y); hi = Math.max(hi, posed[i].y); });
const SCALE = 7.56 / (hi - lo);
const ankleZ = (world['foot.L'].p.z + world['foot.R'].p.z) / 2;
zSum = ankleZ;
const place = (p) => p.clone().sub(new THREE.Vector3(0, lo, zSum)).multiplyScalar(SCALE).add(new THREE.Vector3(0, -3.72, -0.24));
const P = posed.map(place);

const joints = {};
Object.entries(world).forEach(([name, w]) => {
    const tail = bones[name].tail.clone().sub(w.head).applyQuaternion(w.q).add(w.p);
    joints[name] = { head: place(w.p), tail: place(tail) };
});

// ─── Части ──────────────────────────────────────────────────────────────────

function part(quads) {
    const collect = (list, get) => {
        const map = new Map();
        const out = [];
        const faces = list.map((f) => (f.length === 3 ? [f[0], f[1], f[2], f[2]] : f).map((i) => {
            if (!map.has(i)) { map.set(i, out.length); out.push(get(i)); }
            return map.get(i);
        }));
        return [out, faces];
    };
    const [pos, faces] = collect(quads, (i) => P[i]);
    // У развёртки своя связность: на швах одна точка тела — две точки карты
    const [uv, uvFaces] = collect(quads.map((f) => f.uv), (i) => UV[i]);
    return { pos, faces, uv, uvFaces };
}

const body = part(groups.body);
// Шорты: облегающая оболочка бёдер и таза, выше — пояс, ниже — середина бедра
const hipY = joints['upperleg01.L'].head.y;
const kneeY = joints['lowerleg01.L'].head.y;
const armWeight = new Float64Array(V.length);
Object.entries(weights).forEach(([name, list]) => { if (/arm|wrist|finger|metacarpal/.test(name)) list.forEach(([i, k]) => { armWeight[i] += k; }); });
// Граней берём с запасом: ровный край режет шейдер (см. createShortsMaterial)
const shorts = part(groups['helper-tights'].filter((f) => {
    const y = f.reduce((s, i) => s + P[i].y, 0) / f.length;
    return y > hipY + (kneeY - hipY) * 0.62 && y < hipY + 0.85 && f.every((i) => armWeight[i] < 0.1);
}));
{
    // Ткань не повторяет каждую складку: сглаживаем и чуть отводим от тела
    const near = shorts.pos.map(() => new Set());
    shorts.faces.forEach((f) => f.forEach((a, k) => { const b = f[(k + 1) % 4]; if (a !== b) { near[a].add(b); near[b].add(a); } }));
    const skin = body.pos.map((p) => p);
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(new Float32Array(skin.flatMap((p) => p.toArray())), 3));
    g0.setIndex(body.faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]));
    g0.computeVertexNormals();
    const out = new THREE.Vector3();
    for (let pass = 0; pass < 14; pass += 1) {
        const mix = pass < 11 ? 0.5 : 0.8;
        shorts.pos = shorts.pos.map((p, i) => [...near[i]].reduce((s, j) => s.add(shorts.pos[j]), new THREE.Vector3()).divideScalar(near[i].size).lerp(p, near[i].size < 4 ? 0.95 : mix));
        // Ткань нигде не проходит сквозь тело: слишком близко — отодвигаем
        shorts.pos.forEach((p) => {
            let best = 0; let far = Infinity;
            skin.forEach((q, j) => { const l = q.distanceToSquared(p); if (l < far) { far = l; best = j; } });
            out.fromBufferAttribute(g0.attributes.normal, best);
            const gap = p.clone().sub(skin[best]).dot(out);
            // У пояса ткань прилегает плотнее
            const keep = 0.045 - 0.022 * THREE.MathUtils.smoothstep(p.y, hipY + 0.05, hipY + 0.3);
            if (gap < keep) p.addScaledVector(out, keep - gap);
        });
    }
}
const lashes = part([...groups['helper-l-eyelashes-1'], ...groups['helper-l-eyelashes-2'], ...groups['helper-r-eyelashes-1'], ...groups['helper-r-eyelashes-2']]);

// ─── Запекание: небо и толщина ──────────────────────────────────────────────

const triangles = [];
body.faces.forEach(([a, b, c, d]) => { triangles.push(a, b, c); if (d !== c) triangles.push(a, c, d); });
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(body.pos.flatMap((p) => p.toArray())), 3));
geometry.setIndex(triangles);
geometry.computeVertexNormals();
const N = geometry.attributes.normal;
const cast = makeRaycaster(geometry.attributes.position.array, triangles);
const sky = new Uint8Array(body.pos.length);
const thin = new Uint8Array(body.pos.length);
const golden = Math.PI * (3 - Math.sqrt(5));
const RAYS = 160;
const n = new THREE.Vector3(); const t1 = new THREE.Vector3(); const t2 = new THREE.Vector3(); const d = new THREE.Vector3();
body.pos.forEach((p, i) => {
    n.fromBufferAttribute(N, i);
    t1.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize();
    t2.crossVectors(n, t1);
    let open = 0; let thick = 0; let deep = 0;
    for (let k = 0; k < RAYS; k += 1) {
        const r = Math.sqrt((k + 0.5) / RAYS); const a = k * golden;
        d.copy(n).multiplyScalar(Math.sqrt(1 - r * r)).addScaledVector(t1, r * Math.cos(a)).addScaledVector(t2, r * Math.sin(a));
        // Дальние преграды почти не мешают: свет обходит их от стен студии
        open += Math.min(1, cast(p.x + n.x * 0.004, p.y + n.y * 0.004, p.z + n.z * 0.004, d.x, d.y, d.z, 1.4) / 1.4);
        if (k % 8 === 0) {
            thick += Math.min(0.4, cast(p.x - n.x * 0.004, p.y - n.y * 0.004, p.z - n.z * 0.004, -d.x, -d.y, -d.z, 0.4)); deep += 1;
        }
    }
    sky[i] = Math.round((open / RAYS) * 255);
    thin[i] = Math.round((1 - thick / deep / 0.4) * 255);
});

// ─── Запись ─────────────────────────────────────────────────────────────────

const chunks = [];
const header = { scale: 4.2 / 32767, parts: {} };
let offset = 0;
const push = (typed) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const at = offset;
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    offset += bytes.length + pad;
    return at;
};
const span = (list) => {
    const at = [0, 1].map((k) => Math.min(...list.map((v) => v[k])));
    const size = [0, 1].map((k) => Math.max(...list.map((v) => v[k])) - at[k]);
    return { at, size };
};
const write = (name, p, extra = {}) => {
    const { at, size } = span(p.uv);
    const uv = new Uint16Array(p.uv.length * 2);
    p.uv.forEach((v, i) => v.forEach((c, k) => { uv[i * 2 + k] = Math.round(((c - at[k]) / size[k]) * 65535); }));
    const q = new Int16Array(p.pos.length * 3);
    p.pos.forEach((v, i) => v.toArray().forEach((c, k) => { q[i * 3 + k] = Math.round(c / header.scale); }));
    header.parts[name] = {
        vertices: p.pos.length, faces: p.faces.length,
        position: push(q), index: push(new Uint16Array(p.faces.flat())),
        uvs: p.uv.length, uv: push(uv), uvIndex: push(new Uint16Array(p.uvFaces.flat())), uvAt: at, uvSize: size,
        ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, push(v)])),
    };
};
write('body', body, { sky, thin });
write('shorts', shorts);
write('lashes', lashes);
// Глаза в браузере — ровные шары с нарисованной радужкой; здесь только место и размер
const eye = part(groups['helper-l-eye']);
const eyeAt = eye.pos.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(eye.pos.length);
header.eye = { at: eyeAt.toArray(), r: eye.pos.reduce((s, p) => s + p.distanceTo(eyeAt), 0) / eye.pos.length };
const json = Buffer.from(JSON.stringify(header));
const jsonPad = Buffer.alloc((4 - (json.length % 4)) % 4, 32);
const size = Buffer.alloc(4);
size.writeUInt32LE(json.length + jsonPad.length);
fs.mkdirSync('public/models', { recursive: true });
fs.writeFileSync('public/models/human.bin', Buffer.concat([size, json, jsonPad, ...chunks]));

const round = (v) => v.toArray().map((c) => Math.round(c * 1000) / 1000);
const KEEP = /^(pelvis|upperleg01|lowerleg01|foot|toe\d-\d|clavicle|shoulder01|upperarm01|lowerarm01|wrist|metacarpal\d|finger\d-\d|eye)\.L$|^(spine0\d|neck0\d|head|jaw|root)$/;
const lines = Object.entries(joints).filter(([k]) => KEEP.test(k))
    .map(([k, j]) => `    '${k.replace('.L', '')}': [[${round(j.head).join(', ')}], [${round(j.tail).join(', ')}]],`);
fs.writeFileSync('src/data/humanJoints.js', `/**
 * Суставы фигуры: [начало кости, конец кости]. Файл пишет scripts/build-human.mjs —
 * руками не править. Парные кости даны для левой стороны (+X), правая — зеркало.
 */
export const JOINTS = {
${lines.join('\n')}
};
`);
console.log({ body: [body.pos.length, body.faces.length], shorts: [shorts.pos.length, shorts.faces.length], lashes: lashes.pos.length, kb: Math.round(fs.statSync('public/models/human.bin').size / 1024) });
