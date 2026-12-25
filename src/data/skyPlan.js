/**
 * План «Космоса»: одни и те же числа читают сцена, скрипт, который печёт карту
 * Солнца, и тесты.
 *
 * Правда здесь — форма: вытянутость орбит, их наклон, наклон осей, порядок
 * планет и то, что ближние бегут быстрее (третий закон Кеплера). Условны
 * размеры и расстояния: в настоящем масштабе Земля была бы песчинкой в сотне
 * метров от Солнца-апельсина, и кадр был бы пуст.
 */
import { curve, dice } from '../lib/paths.js';

export const SUN_RADIUS = 5.6;
/** Год Земли в секундах сцены; у остальных — по третьему закону Кеплера. */
export const YEAR = 170;

const deg = Math.PI / 180;

/**
 * a — большая полуось, e — вытянутость, tip — где перигелий, lean — наклон
 * орбиты, node — где она пересекает плоскость Земли, start — место на орбите
 * при входе, tilt — наклон оси, head — куда она наклонена, day — секунд на оборот (минус — вспять).
 */
export const BODIES = [
    { id: 'mercury', name: 'Меркурий', factor: 'heating', radius: 0.62, a: 10.5, e: 0.206, tip: 1.35, lean: 7 * deg, node: 0.84, start: 2.73, tilt: 0.0006, day: 160 },
    { id: 'venus', name: 'Венера', factor: 'venusHeat', radius: 1.08, a: 14.6, e: 0.007, tip: 2.3, lean: 3.4 * deg, node: 1.34, start: 0.53, tilt: 2.6 * deg, day: -220 },
    { id: 'earth', name: 'Земля', factor: 'gravity', radius: 1.45, a: 20, e: 0.017, tip: 1.8, lean: 0, node: 0, start: 3.36, tilt: 23.4 * deg, day: 26 },
    { id: 'mars', name: 'Марс', factor: 'freezing', radius: 0.92, a: 26, e: 0.093, tip: 5.86, lean: 1.85 * deg, node: 0.86, start: 0.2, tilt: 25.2 * deg, day: 27 },
    { id: 'jupiter', name: 'Юпитер', factor: 'jupiterStorm', radius: 3.7, a: 44, e: 0.048, tip: 0.26, lean: 1.3 * deg, node: 1.75, start: 0.75, tilt: 3.1 * deg, day: 40 },
    { id: 'saturn', name: 'Сатурн', factor: 'saturnRings', radius: 3.1, a: 60, e: 0.054, tip: 1.61, lean: 2.49 * deg, node: 1.98, start: 2.12, tilt: 26.7 * deg, head: 2.35, day: 44 },
    { id: 'uranus', name: 'Уран', factor: null, radius: 1.95, a: 75, e: 0.047, tip: 2.98, lean: 0.77 * deg, node: 1.29, start: 1.25, tilt: 97.8 * deg, day: -60 },
    { id: 'neptune', name: 'Нептун', factor: null, radius: 1.88, a: 88, e: 0.009, tip: 0.78, lean: 1.77 * deg, node: 2.3, start: 1.74, tilt: 28.3 * deg, day: 56 },
];

export const bodyById = (id) => BODIES.find((b) => b.id === id);
const EARTH = bodyById('earth');

export const MOON = { radius: 0.39, orbit: 3.6, period: 21, lean: 5.1 * deg };

/** Комета: вытянутая наклонная орбита, у Солнца она проносится. */
export const COMET = { id: 'comet', radius: 0.12, a: 46, e: 0.79, tip: 2.5, lean: 24 * deg, node: 0.6, start: 1.6, factor: 'acceleration', period: 118 };

/** Главный пояс астероидов: между Марсом и Юпитером. */
export const BELT = { from: 30.5, to: 37, thick: 1.5, gaps: [32.3, 34.4] };

/**
 * Кольца Сатурна в радиусах планеты — где начинается и кончается карта профиля.
 * Выверено по двум щелям: Кассини на 1,95 и Энке на 2,22 радиуса.
 */
export const RINGS = { from: 1.148, to: 2.342 };

export const period = (body) => body.period ?? YEAR * (body.a / EARTH.a) ** 1.5;

/** Уравнение Кеплера: из времени — угол эллипса. */
export function anomaly(mean, e) {
    const m = ((mean % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let E = e > 0.6 ? Math.PI : m;
    for (let i = 0; i < 12; i += 1) {
        const step = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
        E -= step;
        if (Math.abs(step) < 1e-9) break;
    }
    return E;
}

/** Точка орбиты по углу эллипса; Солнце — в фокусе, а не в центре. С севера
 *  видно, что все идут против часовой стрелки. */
export function onOrbit(body, E, out = [0, 0, 0]) {
    const { a, e, tip = 0, lean = 0, node = 0 } = body;
    const x = a * (Math.cos(E) - e); const z = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const c = Math.cos(tip); const s = Math.sin(tip);
    const px = x * c - z * s; const pz = x * s + z * c;
    // Наклон — поворот вокруг линии узлов
    const cn = Math.cos(node); const sn = Math.sin(node);
    const along = px * cn + pz * sn; const across = -px * sn + pz * cn;
    const flat = across * Math.cos(lean);
    out[0] = along * cn - flat * sn; out[1] = across * Math.sin(lean); out[2] = -(along * sn + flat * cn);
    return out;
}

/** Угол эллипса через t секунд. start — средняя долгота при входе. */
export const turnAt = (body, t) => anomaly(body.start - (body.tip ?? 0) + (t / period(body)) * Math.PI * 2, body.e);

/** Где тело через t секунд. */
export const placeAt = (body, t, out) => onOrbit(body, turnAt(body, t), out);

/** Линия орбиты: n точек, у перигелия — гуще. */
export const orbitLine = (body, n) => Array.from({ length: n }, (_, i) => onOrbit(body, (i / n) * Math.PI * 2));

const around = (lat, lon) => [Math.cos(lat * deg) * Math.cos(lon * deg), Math.sin(lat * deg), Math.cos(lat * deg) * Math.sin(lon * deg)];

/**
 * Активные области Солнца. Пятна рождаются парами — там, где магнитный жгут
 * выходит на поверхность и где уходит обратно, — и держатся двух поясов по
 * сторонам от экватора. Между полюсами пары висят корональные петли.
 */
export const SPOTS = [
    { lat: 17, lon: 62, turn: -8, gap: 11, size: 1 },
    { lat: -14, lon: 118, turn: 9, gap: 8, size: 0.72 },
    { lat: 24, lon: 168, turn: -14, gap: 9, size: 0.6 },
    { lat: -21, lon: 214, turn: 12, gap: 12, size: 0.94 },
    { lat: 11, lon: 262, turn: -5, gap: 7, size: 0.55 },
    { lat: 19, lon: 318, turn: -10, gap: 10, size: 0.86 },
    { lat: -12, lon: 356, turn: 7, gap: 8, size: 0.66 },
    { lat: -26, lon: 48, turn: 15, gap: 9, size: 0.58 },
].map((s) => {
    const half = s.gap / 2; const t = s.turn * deg;
    const dx = (half * Math.cos(t)) / Math.cos(s.lat * deg); const dy = half * Math.sin(t) * Math.sign(s.lat);
    return { ...s, plus: around(s.lat + dy, s.lon - dx), minus: around(s.lat - dy, s.lon + dx) };
});

/** Протуберанцы: холодная плазма, повисшая над линией раздела полей. */
export const PROMINENCES = [
    { line: [[34, 20], [37, 32], [35, 46]], high: 0.2 },
    { line: [[-38, 88], [-35, 100], [-37, 116]], high: 0.26 },
    { line: [[8, 196], [14, 206], [12, 220]], high: 0.16 },
    { line: [[41, 236], [38, 250], [42, 268]], high: 0.24 },
    { line: [[-33, 286], [-30, 298], [-34, 312]], high: 0.19 },
    { line: [[-6, 24], [-3, 33], [-7, 42]], high: 0.15 },
].map((p) => ({ ...p, path: curve(p.line.map(([lat, lon]) => around(lat, lon)), 24) }));

/** Лучи короны: куда вытянуты шлемовидные стримеры. */
export const STREAMERS = [[8, 30, 1], [-16, 84, 0.8], [21, 140, 0.9], [-5, 190, 1], [12, 246, 0.75], [-22, 292, 0.85], [4, 338, 0.7]]
    .map(([lat, lon, k]) => [...around(lat, lon), k]);

/**
 * Низины Марса: [широта, долгота, полуоси в градусах, глубина]. Когда шапки
 * тают, вода собирается здесь — в северной равнине, Элладе, Аргире и долине
 * Маринер. Долгота восточная.
 */
export const MARS_LOWS = [
    [74, 0, 26, 400, 1], [55, 110, 26, 62, 0.9], [48, 200, 22, 46, 0.8], [46, 330, 22, 36, 0.85],
    [22, 320, 16, 14, 0.6], [13, 87, 11, 13, 0.7], [-42, 70, 15, 23, 1.15], [-50, 317, 10, 12, 0.8],
    [-9, 290, 3.4, 26, 0.75], [10, 200, 16, 20, 0.4],
];

/** Глубина низины в точке Марса, 0 — плоскогорье. */
export function marsDepth(lat, lon) {
    let deep = 0;
    MARS_LOWS.forEach(([a, o, h, w, k]) => {
        const dl = ((lon - o + 540) % 360) - 180;
        deep = Math.max(deep, k * Math.exp(-(((lat - a) / h) ** 2) - (dl / w) ** 2));
    });
    return deep;
}

/** Камни пояса: место, размер, вращение — по повторяемому жребию. */
export function beltRocks(n) {
    const rnd = dice(0xbe17); const list = [];
    while (list.length < n) {
        const a = BELT.from + (BELT.to - BELT.from) * (rnd() + rnd() + rnd()) / 3 + (rnd() - 0.5) * 2;
        // Щели Кирквуда: резонанс с Юпитером выметает камни
        const near = Math.min(...BELT.gaps.map((g) => Math.abs(a - g)));
        if (near < 0.35 && rnd() > 0.12) continue;
        list.push({ a, turn: rnd() * Math.PI * 2, y: (rnd() + rnd() - 1) * BELT.thick, size: 0.028 + 0.17 * rnd() ** 7 + 0.035 * rnd(), axis: [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], spin: 0.2 + rnd() * 1.4, tone: rnd() });
    }
    return list;
}

/**
 * Дальние объекты — образы трёх факторов. Места заданы направлением из кадра
 * обзора (доли полукадра вправо и вверх), чтобы они сидели над системой, а не
 * за её планетами; dist — от камеры. На вертикальном экране свои места.
 */
export const FAR = [
    { id: 'symbiosis', wide: [-0.46, 0.72], tall: [-0.55, 0.60], dist: 300, size: 15 },
    { id: 'void', wide: [0.20, 0.80], tall: [0.12, 0.72], dist: 320, size: 21 },
    { id: 'infinity', wide: [0.66, 0.66], tall: [0.58, 0.52], dist: 340, size: 24 },
];
