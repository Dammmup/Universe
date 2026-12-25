/**
 * Что из прожитой истории видно в кадре машины времени. Чистые функции от
 * списка состояний (lib/simulation.js): один мир — всегда одна картина.
 */
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Постройки людей по годам: ring — сколько кольца собрано, moon — огни на
 * Луне, live — есть ли кому их зажигать, ruin — сколько кольца осыпалось.
 * Построенное не исчезает с упадком: оно темнеет и рушится веками.
 */
export function buildings(states) {
    const n = states.length;
    const out = { ring: new Float32Array(n), moon: new Float32Array(n), live: new Float32Array(n), ruin: new Float32Array(n) };
    let ring = 0; let ruin = 0;
    states.forEach((s, y) => {
        const hands = ease(s.pop, 0.3, 3) * ease(s.order, 0.12, 0.35);
        ring = Math.max(ring, ease(s.tech, 2.15, 2.95) * hands);
        const live = ease(s.pop, 0.02, 1.2) * ease(s.tech, 0.5, 1.2);
        // Без ремонта кольцо держится лет триста
        ruin = live < 0.5 && ring > 0 ? Math.min(1, ruin + (1 - live * 2) / 320) : Math.max(0, ruin - 0.01);
        out.ring[y] = ring; out.ruin[y] = ruin; out.live[y] = live;
        out.moon[y] = ease(s.tech, 1.75, 2.9) * hands;
    });
    return out;
}

/** Значение ряда в дробном году. */
export function along(list, year) {
    const i = Math.min(list.length - 2, Math.max(0, Math.floor(year)));
    return list[i] + (list[i + 1] - list[i]) * clamp01(year - i);
}

/** Сколько спутников сгорает в этот год: техника падает — падают и они. */
export function fallen(states, year) {
    const y = Math.min(states.length - 1, Math.max(8, Math.round(year)));
    const drop = states[y - 8].tech - states[y].tech;
    return clamp01(drop * 9) * clamp01((states[y - 8].tech - 0.12) * 4);
}

// ─── Полосы тысячелетия ─────────────────────────────────────────────────────
/** Сегодняшняя температура — середина шкалы: с неё история начинается. */
export const STRIPE_ZERO = 1.3;
/** Отклонение, дальше которого цвет уже не меняется, °C. */
const STRIPE_REACH = 6;
/** Середина — серая, края светлее: на чёрном яркое читается как сильное. */
const COLD = [[56, 56, 58], [44, 92, 150], [51, 140, 237], [150, 200, 255]];
const WARM = [[56, 56, 58], [142, 62, 62], [235, 98, 99], [255, 188, 170]];

/** Цвет года по температуре: синий — холоднее, чем сегодня, красный — теплее. */
export function stripeColor(temp) {
    const d = temp - STRIPE_ZERO; const arm = d < 0 ? COLD : WARM;
    const at = Math.min(1, Math.abs(d) / STRIPE_REACH) ** 0.75 * (arm.length - 1);
    const i = Math.min(arm.length - 2, Math.floor(at)); const f = at - i;
    return arm[i].map((c, k) => Math.round(c + (arm[i + 1][k] - c) * f));
}
