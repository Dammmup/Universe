/**
 * Итог пути: семь миров кольцом вокруг сингулярности. Здесь — только числа:
 * где что стоит на экране любого размера и что с чем связано.
 */
import { SCALES } from './scales';

/** Порядок по кольцу — от большого к малому; за клеткой нить уходит в центр. */
export const WORLDS = SCALES.filter((s) => s.id !== 'origin');
const TURN = Math.PI * 2;
/** Камера итога: отсюда считается размер всего в кадре. */
export const EYE = { distance: 13, fov: 40 };

/** Карточка сбоку — на широком экране, снизу — на вертикальном. */
export const besideCard = (w, h) => w >= 640 && w / h > 1.15;
export const cardWidth = (w) => Math.min(416, Math.round(w * 0.42));

/**
 * Раскладка кадра w×h (в точках экрана). free — место, свободное от карточки
 * и кнопок; unit — радиус шара; ring — радиус кольца в радиусах шара; tilt —
 * наклон кольца к зрителю; shift — сдвиг кадра, чтобы кольцо встало в середину
 * свободного места, middle — то же для одного шара; held — его радиус.
 */
export function layoutFor(w, h) {
    const beside = besideCard(w, h);
    const left = beside ? (w >= 1024 ? 96 : 60) : 8; const right = beside ? cardWidth(w) + 28 : 8;
    const top = beside ? Math.min(40, h * 0.06) : 112; const bottom = beside ? 20 : h * 0.5 + 6;
    const free = { x: left, y: top, w: w - left - right, h: Math.max(120, h - top - bottom) };
    // Ближние шары перспектива увеличивает, дальние уменьшает: берём самый
    // крупный размер, при котором кольцо с подписями ещё помещается целиком
    const fit = (unit) => {
        const depth = (z) => 1 / (1 - (z * unit) / (pixelsAt(h, EYE.distance) * EYE.distance));
        // Шире всего кольцо чуть ближе своей середины: там шары уже крупнее
        const wide = (ring) => Math.max(...[0, 0.15, 0.3, 0.45, 0.6].map((a) => (ring * Math.cos(a) + 1.17) * depth(ring * Math.sin(a) * 0.8)));
        let ring = Math.min(4.4, free.w / (2 * unit) - 1.2); while (ring > 1.5 && wide(ring) * 2 * unit > free.w) ring -= 0.04;
        let rise = Math.min(0.84 * ring, 3.1); let span;
        for (;;) {
            const z = Math.sqrt(ring * ring - rise * rise); const label = 34 / unit;
            span = [(rise + 1.14) * depth(-z) + label, (rise + 1.14) * depth(z) + label];
            if ((span[0] + span[1]) * unit <= free.h || rise <= 1.6) break;
            rise -= 0.05;
        }
        return { unit, ring, rise, span, ok: ring >= 2.75 && (span[0] + span[1]) * unit <= free.h && rise >= Math.min(1.95, ring * 0.7) };
    };
    let best = fit(24); for (let unit = 26; unit < 220; unit += 2) { const next = fit(unit); if (next.ok) best = next; }
    const { unit, ring, rise, span } = best;
    return {
        beside, free, unit, ring, tilt: Math.asin(rise / ring),
        shift: [w / 2 - (free.x + free.w / 2), h / 2 - (free.y + free.h / 2) + ((span[1] - span[0]) * unit) / 2],
        middle: [w / 2 - (free.x + free.w / 2), h / 2 - (free.y + free.h / 2)],
        held: Math.min(free.w * 0.40, free.h * 0.39),
    };
}

/** Точек экрана в единице мира на расстоянии d от камеры. */
export const pixelsAt = (h, d) => h / (2 * d * Math.tan((EYE.fov * Math.PI) / 360));

/** Угол мира на кольце. Ноль — ближе всего к зрителю, дальше — по часовой. */
export const angleOf = (i) => (i / WORLDS.length) * TURN;

/** Место мира: кольцо радиуса r наклонено на tilt и повёрнуто на spin. */
export function placeOf(i, { ring, tilt }, spin, out = [0, 0, 0]) {
    const a = angleOf(i) + spin; const near = Math.cos(a) * ring;
    out[0] = -Math.sin(a) * ring; out[1] = -Math.sin(tilt) * near; out[2] = Math.cos(tilt) * near;
    return out;
}

/** Время импульса: из центра через все миры и обратно, потом вспышка. */
export const LOOP = { run: 17, rest: 3.2 };
/** Где импульс: 0 — центр, 1…7 — миры, 8 — снова центр. flash — после возврата. */
export function pulseOf(t) {
    const long = LOOP.run + LOOP.rest; const at = ((t % long) + long) % long;
    return at < LOOP.run ? { s: (at / LOOP.run) * (WORLDS.length + 1), flash: -1 } : { s: -1, flash: at - LOOP.run };
}

/**
 * Связи найденных миров: какие масштабы сошлись в сюжете. Сюжет внутри одного
 * масштаба даёт петлю у своего шара.
 */
export function linksOf(scenarios) {
    const home = {}; WORLDS.forEach((w, i) => w.factors.forEach((f) => { home[f] ??= i; }));
    return scenarios.flatMap((s) => {
        const at = [...new Set(s.factors.map((f) => home[f]).filter((i) => i !== undefined))].sort((a, b) => a - b);
        if (!at.length) return [];
        if (at.length === 1) return [{ id: s.id, kind: s.kind, from: at[0], to: at[0] }];
        return at.slice(1).map((to, k) => ({ id: `${s.id}:${k}`, kind: s.kind, from: at[k], to }));
    });
}

/**
 * Солнечная система внутри шара. Настоящие пропорции в ладонь не помещаются:
 * расстояния сжаты, планеты увеличены. Порядок, наклоны и законы — прежние.
 */
export const MODEL = {
    mercury: { a: 0.195, r: 0.0165, tone: '#9a948c' },
    venus: { a: 0.255, r: 0.026, tone: '#d9b777' },
    earth: { a: 0.325, r: 0.029, tone: '#5a9cff' },
    mars: { a: 0.395, r: 0.02, tone: '#d9694a' },
    jupiter: { a: 0.565, r: 0.058, tone: '#c9a274' },
    saturn: { a: 0.72, r: 0.036, tone: '#d8c48e' },
    uranus: { a: 0.855, r: 0.032, tone: '#7fc4cc' },
    neptune: { a: 0.935, r: 0.028, tone: '#5c86e0' },
};
/** Пояс астероидов: середина и полуширина. */
export const BELT = { a: 0.452, half: 0.034 };
/** Угол планеты: чем дальше орбита, тем медленнее, как у Кеплера. */
export const modelAngle = (id, t) => Object.keys(MODEL).indexOf(id) * 2.399 + 0.6 + t * 0.33 * (MODEL.earth.a / MODEL[id].a) ** 1.5;
