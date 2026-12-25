import { BODIES, MOON, SUN_RADIUS, bodyById } from '../data/skyPlan.js';

/** Подписи: имя тела и фактор под ним — прямой и перевёрнутый. near — видна только вблизи Земли. */
export const LABELS = [
    { id: 'sun', name: 'Солнце', factor: 'sun', says: ['термоядерный свет', 'угасание'], r: SUN_RADIUS * 1.06, prefer: ['up', 'down'] },
    { id: 'earth', name: 'Земля', factor: 'gravity', says: ['гравитация', 'распад'], more: ' · приливы · Луна' },
    { id: 'jupiter', name: 'Юпитер', factor: 'jupiterStorm', says: ['великое пятно', 'затишье'] },
    { id: 'saturn', name: 'Сатурн', factor: 'saturnRings', says: ['кольца', 'распад колец'], wide: 1.25 },
    { id: 'mars', name: 'Марс', factor: 'freezing', says: ['замерзание', 'оттепель'] },
    { id: 'venus', name: 'Венера', factor: 'venusHeat', says: ['парниковый эффект', 'остывание'] },
    { id: 'mercury', name: 'Меркурий', factor: 'heating', says: ['нагревание', 'остывание'] },
    { id: 'comet', name: 'Комета', factor: 'acceleration', says: ['ускорение', 'замедление'], r: 0.7, prefer: ['up', 'down', 'right', 'left'] },
    { id: 'moon', name: 'Луна', factor: 'moonlight', says: ['отражение', 'поглощение'], r: MOON.radius, near: true },
    { id: 'tide', at: 'earth', name: 'Океан', factor: 'tides', says: ['приливы', 'отливы'], r: 1.75, near: true, prefer: ['up', 'right', 'left', 'down'] },
    { id: 'wind', at: 'sun', name: 'Солнечный ветер', factor: 'radiation', says: ['излучение', 'экранирование'], r: SUN_RADIUS * 1.4, prefer: ['down', 'right', 'left'], reach: [1, 1.7, 2.5, 3.3] },
    { id: 'symbiosis', name: 'Двойная звезда', factor: 'symbiosis', says: ['симбиоз', 'паразитизм'], r: 9 },
    { id: 'void', name: 'Тёмная туманность', factor: 'void', says: ['пустота', 'избыток'], r: 13 },
    { id: 'infinity', name: 'Глубокое поле', factor: 'infinity', says: ['бесконечность', 'ограниченность'], r: 17 },
    { id: 'galaxy', name: 'Млечный Путь', factor: 'galaxy', says: ['галактика', 'рассеяние'], r: 0.01, prefer: ['right', 'left', 'up', 'down'] },
    { id: 'uranus', name: 'Уран' },
    { id: 'neptune', name: 'Нептун' },
].map((l, rank) => ({ ...l, rank, r: l.r ?? bodyById(l.id).radius * (l.wide ?? 1.05) }));

/**
 * Раскладка подписей космоса. Планеты движутся, и подписи, приклеенные к ним
 * намертво, раз за разом налезали друг на друга. Здесь каждая выбирает
 * сторону сама: важные — первыми, остальные — где свободно; негде — ждёт.
 *
 * Всё в пикселях экрана, без отрисовки — проверяется тестом.
 */
const SIDES = {
    down: (r, w, h) => [0, r + h / 2],
    up: (r, w, h) => [0, -r - h / 2],
    right: (r, w) => [r + w / 2, 0],
    left: (r, w) => [-r - w / 2, 0],
};
/** Место под стрелку у подписи ушедшего тела. */
export const ARROW = 13;
const hit = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const box = (x, y, w, h) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });

/**
 * Точка после project(camera) → пиксели экрана. out — тело за кадром; за спиной
 * проекция перевёрнута и может лечь внутрь экрана, поэтому её относит наружу:
 * стрелка у края должна звать туда, куда повернуться.
 */
export function onScreen(v, width, height) {
    let { x, y } = v; const behind = v.z > 1;
    if (behind) { const far = 4 / Math.max(Math.abs(x), Math.abs(y), 1e-4); x *= -far; y *= -far; }
    return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height, out: behind || Math.abs(x) > 1.05 || Math.abs(y) > 1.05 };
}

/** Кому положено место у края: телам с фактором, что ходят по орбитам. */
export const pinned = (l) => !!l.factor && !l.at && !l.near && (l.id === 'comet' || BODIES.some((b) => b.id === l.id));

/** Ширина строки: прописные Roboto с разрядкой — около 0,76 кегля на букву. */
export const lineWidth = (text, size, spread = 0.76) => text.length * size * spread;

/**
 * items: { id, x, y, r, w, h, rank, prefer } — точка, радиус тела и размер
 * подписи, bright — на теле светлый текст пропал бы; keep — прошлые стороны; walls — занятые интерфейсом места.
 * reach — на каких удалениях подпись ещё своя: солнечный ветер всюду вокруг Солнца.
 * Возвращает { id: { x, y, side } } или ничего, если места нет.
 *
 * pin — тело с фактором, out — оно за кадром. Его имя встаёт у края, со стрелкой:
 * Сатурн уходит на минуты, и без этого до его колец было бы не добраться.
 * Тогда x и y — место на экране, а не сдвиг, turn — куда смотрит стрелка.
 */
export function arrange(items, { width, height, walls = [], keep = {} }) {
    const out = {}; const taken = [];
    const discs = items.filter((i) => i.r > 3 && !i.out).map((i) => ({ id: i.id, big: i.bright, ...box(i.x, i.y, i.r * 1.7, i.r * 1.7) }));
    [...items].sort((a, b) => a.rank - b.rank).forEach((it) => {
        if (it.out) return;
        const area = it.w * it.h; let best = null;
        (it.reach ?? [1]).forEach((reach, m) => (it.prefer ?? ['down', 'up', 'right', 'left']).forEach((side, n) => {
            const gap = Math.min(it.r, height) * reach + 7;
            const [dx, dy] = SIDES[side](gap, it.w, it.h); const b = box(it.x + dx, it.y + dy, it.w, it.h);
            if (b.x0 < 6 || b.x1 > width - 6 || b.y0 < 6 || b.y1 > height - 6) return;
            if (taken.some((t) => hit(b, t) > 0) || walls.some((t) => hit(b, t) > area * 0.02)) return;
            let cost = n * 0.12 + m * 0.3 - (keep[it.id] === side ? 0.2 : 0);
            const own = Math.hypot(dx, dy) - gap;
            discs.forEach((d) => {
                if (d.id === it.id) return;
                cost += (hit(b, d) / area) * (d.big ? 8 : 2.2);
                // Рядом с чужим телом подпись прочтут как его имя
                const other = Math.hypot((d.x0 + d.x1) / 2 - it.x - dx, (d.y0 + d.y1) / 2 - it.y - dy) - (d.x1 - d.x0) / 2;
                if (other < own + 12) cost += 0.45;
            });
            if (!best || cost < best.cost) best = { cost, b, dx, dy, side };
        }));
        if (!best || best.cost > 1.6) return;
        // Поля вокруг занятого места: строки не должны слипаться
        taken.push({ x0: best.b.x0 - 5, x1: best.b.x1 + 5, y0: best.b.y0 - 3, y1: best.b.y1 + 3 });
        out[it.id] = { x: best.dx, y: best.dy, side: best.side };
    });

    const across = walls.filter((w) => w.x0 <= 0 && w.x1 >= width);
    const top = Math.max(0, ...across.filter((w) => w.y0 <= 0).map((w) => w.y1)); const bottom = Math.min(height, ...across.filter((w) => w.y1 >= height).map((w) => w.y0));
    items.filter((it) => it.pin && !out[it.id]).forEach((it) => {
        // Тело в кадре, но у самого края или под интерфейсом: его подписи там не поместиться
        const under = walls.some((q) => it.x > q.x0 && it.x < q.x1 && it.y > q.y0 && it.y < q.y1);
        if (!it.out && !under && it.x > it.w / 2 + 12 && it.x < width - it.w / 2 - 12 && it.y > top + it.h && it.y < bottom - it.h) return;
        const w = it.w + ARROW * 2; const h = it.h + ARROW; const cx = width / 2; const cy = (top + bottom) / 2; const dx = it.x - cx || 1e-6; const dy = it.y - cy || 1e-6;
        const tx = (cx - w / 2 - 6) / Math.abs(dx); const ty = ((bottom - top) / 2 - h / 2 - 6) / Math.abs(dy); const t = Math.min(tx, ty);
        for (let n = 0; n < 120; n += 1) {
            // Место занято — сдвигаемся вдоль края: туда, сюда, всё дальше
            const slide = Math.ceil(n / 2) * (n % 2 ? 1 : -1) * 16; const x = cx + dx * t + (tx < ty ? 0 : slide); const y = cy + dy * t + (tx < ty ? slide : 0); const b = box(x, y, w, h);
            if (b.x0 < 5 || b.x1 > width - 5 || b.y0 < top + 5 || b.y1 > bottom - 5) continue;
            if ([...taken, ...walls].some((q) => hit(b, q) > 0) || discs.some((d) => d.id !== it.id && hit(b, d) > w * h * (d.big ? 0.02 : 0.2))) continue;
            taken.push({ x0: b.x0, x1: b.x1, y0: b.y0 - 3, y1: b.y1 + 3 });
            out[it.id] = { x, y, side: 'edge', turn: Math.atan2(it.y - y, it.x - x), upright: tx >= ty };
            break;
        }
    });
    return out;
}

/** Строки подписи и её размер. alone — у Земли открыт её собственный фактор. */
export function wordsOf(l, { flipped = false, narrow = false, alone = false } = {}) {
    const [big, small] = narrow ? [11.5, 9.5] : [13.5, 11];
    const name = l.name.toUpperCase();
    const sub = l.says ? l.says[flipped ? 1 : 0] + (l.more && !narrow && !alone ? l.more : '') : '';
    return { name, sub, big, small, w: Math.max(lineWidth(name, big), lineWidth(sub, small, 0.58)) + 6, h: big * 1.25 + (sub ? small * 1.35 : 0) };
}

/** Что занято интерфейсом: шкала слоёв, кнопки, строка внизу и карточка. */
export const wallsOf = (width, height, narrow, card) => (narrow
    ? [{ x0: 0, x1: width, y0: 0, y1: 92 }, { x0: 0, x1: width, y0: card ? height * 0.5 : height - 110, y1: height }]
    : [
        { x0: 0, x1: 205, y0: 0, y1: 300 }, { x0: width - 320, x1: width, y0: 0, y1: 60 }, { x0: width / 2 - 215, x1: width / 2 + 215, y0: height - 96, y1: height },
        card ? { x0: width - 424, x1: width, y0: height * 0.22, y1: height } : { x0: width - 350, x1: width, y0: height - 132, y1: height },
    ]);
