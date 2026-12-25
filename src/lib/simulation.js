import { EFFECTS, BEYOND } from '../data/effects';
import { co2Of, seaLevel } from './climate';
import { CHRONICLE, DAWN, endingOf } from '../data/chronicle';

/**
 * Тысяча лет собранного мира.
 *
 * Игровая модель, а не прогноз — но климат в ней стоит на настоящих числах:
 *   · парниковое воздействие CO₂ — 5,35·ln(C/280) Вт/м²;
 *   · отклик — 0,8 °C на Вт/м², то есть около 3 °C на удвоение CO₂;
 *   · Солнце — поглощённые 238 Вт/м², поэтому −1% света ≈ −1,5 °C;
 *   · растаявший лёд планеты поднимает океан на 66 м, но тает веками;
 *   · половину выбросов забирают океан и лес, а пятая часть остаётся в
 *     воздухе на тысячелетия.
 * Общество — население, порядок, техника — условная часть: связи взяты по
 * смыслу, коэффициенты подобраны так, чтобы мир без изменений держался.
 *
 * Чистая функция без случайности: один и тот же мир всегда проживает одну и
 * ту же историю, и ссылкой можно поделиться.
 */

export const YEARS = 1000;
const LAMBDA = 0.8;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const approach = (x, target, years) => x + (target - x) / years;

export const LEVERS = ['sun', 'force', 'co2e', 'carbon', 'melt', 'forest', 'sea', 'water', 'health', 'birth', 'order', 'mind', 'econ'];

export function leversOf(ids) {
    const sum = Object.fromEntries(LEVERS.map((k) => [k, 0]));
    ids.forEach((id) => {
        Object.entries(EFFECTS[id] ?? {}).forEach(([k, v]) => { sum[k] += v; });
    });
    // Погасить Солнце сильнее уже нечем: дальше шкала ничего не различает
    sum.sun = Math.max(-0.3, sum.sun);
    return sum;
}

const START = {
    year: 0,
    temp: 1.3,      // °C к доиндустриальному уровню
    fast: 110,      // избыток CO₂, который океан и лес ещё заберут, ppm
    slow: 30,       // избыток, который останется на тысячелетия, ppm
    ice: 1,         // льды суши: 1 — сегодня, больше — оледенение
    veg: 1,
    ocean: 1,       // жизнь океана
    pop: 8.1,       // млрд
    tech: 1,
    order: 0.6,
    clean: 0.15,    // доля чистой энергии
    fossil: 1400,   // запас, Гт углерода
};

/** Насколько климат пригоден: 1 — как сегодня. */
const comfort = (temp, warm, cold) => {
    const d = temp - 1.3;
    return Math.exp(-((d / (d > 0 ? warm : cold)) ** 2));
};

function step(s, L) {
    // Перемены входят в силу не за ночь: мир перестраивается около 20 лет
    const k = 1 - Math.exp(-(s.year + 1) / 12);
    const light = clamp(1 + 1.5 * L.sun * k, 0, 1.2);
    const health = clamp(0.8 + L.health * k + 0.05 * (s.tech - 1), 0, 1.15);
    const econ = clamp((1 + L.econ * k) * (0.5 + 0.5 * (s.order / 0.6)), 0.05, 1.5);
    const mind = clamp(1 + L.mind * k, 0.02, 1.4);
    const water = clamp(1 + L.water * k, 0.05, 1.2);
    const co2 = co2Of(s);

    // ─── Климат ──────────────────────────────────────────────────────────
    const albedo = -3.2 * Math.max(0, s.ice - 1);
    const forcing = 5.35 * Math.log(co2 / 280) + 238 * L.sun * k + L.force * k + albedo - 0.35;
    const temp = approach(s.temp, LAMBDA * forcing, 30);
    // От −1 до +1 °C ледники в равновесии: таким был климат последних тысячелетий
    let iceEq = 1;
    if (temp > 1) iceEq = clamp(1 - (temp - 1) / 7, 0, 1);
    else if (temp < -1) iceEq = clamp(1 + (-1 - temp) / 5, 1, 2.9);
    const ice = clamp(approach(s.ice, iceEq, (iceEq < s.ice ? 700 : 500) / (1 + L.melt * k)) - (s.ice > 0 ? L.melt * k * 0.0002 : 0), 0, 2.9);

    // ─── Живое ───────────────────────────────────────────────────────────
    const underIce = clamp(1 - Math.max(0, ice - 1) * 0.28, 0, 1);
    const vegEq = clamp((1 + L.forest * k) * comfort(temp, 8, 9) * (0.4 + 0.6 * water) * light * underIce, 0, 1.4);
    const veg = approach(s.veg, vegEq, vegEq < s.veg ? 35 : 90);
    const acid = clamp(1 - Math.max(0, co2 - 420) / 1500, 0.1, 1);
    const oceanEq = clamp((1 + L.sea * k) * comfort(temp, 9, 13) * acid * light, 0, 1.2);
    const ocean = approach(s.ocean, oceanEq, oceanEq < s.ocean ? 30 : 110);

    // ─── Люди ────────────────────────────────────────────────────────────
    const food = (0.6 * veg + 0.2 * ocean + 0.2 * water) * (0.2 + 0.8 * Math.min(s.tech, 1) + 0.2 * clamp(s.tech - 1, 0, 1.2));
    const feeds = Math.max(0.0001, 14 * food ** 1.6 * comfort(temp, 7, 11) * (health / 0.8) ** 2.2 * (0.55 + 0.45 * Math.min(econ, 1.2)));
    // Сытые общества сами перестают расти: по прогнозам ООН — около 10 млрд.
    // Ёмкость — меньшее из «сколько прокормит» и «сколько захотят», без излома
    const wanted = 10.6 * (1 + 0.6 * L.birth * k);
    const capacity = (feeds ** -4 + wanted ** -4) ** -0.25;
    const growth = clamp(0.014 * (1 - s.pop / capacity), -0.05, 0.02)
        - Math.max(0, 0.3 - health) * 0.08
        - Math.max(0, 0.3 - s.order) * 0.03;
    let pop = s.pop > 0 ? s.pop * (1 + growth) : 0;
    if (pop < 0.0005) pop = 0;

    const hunger = clamp(s.pop / capacity - 1, 0, 1.5);
    const orderEq = clamp(0.6 + L.order * k - 0.3 * hunger - 0.012 * Math.abs(temp - 1.3), 0.05, 1);
    const order = approach(s.order, orderEq, 20);
    const scale = Math.min(1, pop / 8);
    const tech = pop === 0 ? approach(s.tech, 0, 60) : clamp(
        s.tech + 0.006 * mind * econ * scale * (order / 0.6) * (1 - s.tech / 3.2)
            - 0.012 * s.tech * (clamp(0.35 - order, 0, 0.35) / 0.35 + clamp(1 - pop, 0, 1)),
        0,
        3.2,
    );
    const clean = pop === 0 ? 1 : clamp(s.clean + 0.006 * s.tech * mind * (order / 0.6) * (1 - s.clean), 0, 1);

    // ─── Углерод ─────────────────────────────────────────────────────────
    const burned = Math.min(s.fossil, 11.8 * (pop / 8.1) * Math.max(0, 1 + L.co2e * k) * Math.min(s.tech, 1.8)
        * (1 - s.clean) * Math.sqrt(econ) * Math.min(1, s.fossil / 300));
    const natural = L.carbon * k * Math.exp(-s.year / 250);
    const added = burned * 0.47 + natural + Math.max(-1.5, (s.veg - veg) * 130);
    const capture = tech > 2 && pop > 1 ? 0.25 * (tech - 2) : 0;
    const fast = Math.max(-60, s.fast + added * 0.8 - 0.02 * s.fast - (s.fast > 0 ? capture : 0));
    const slow = Math.max(0, s.slow + Math.max(0, added) * 0.2 - (s.slow > 0 ? capture * 0.4 : 0));

    return {
        year: s.year + 1,
        temp, fast, slow, ice, veg, ocean, pop, tech, order, clean,
        fossil: s.fossil - burned,
    };
}

export { co2Of, seaLevel };

/** Общая оценка мира 0…100 — нужна, чтобы сравнивать истории. */
export function wellbeing(s) {
    return 100 * (
        0.35 * clamp(s.pop / 9, 0, 1)
        + 0.25 * clamp(s.veg, 0, 1)
        + 0.15 * clamp(s.ocean, 0, 1)
        + 0.25 * (s.pop > 0 ? clamp(s.order, 0, 1) : 0)
    );
}

/** Прогон без летописи: год за годом. */
export function simulate(ids) {
    const L = leversOf(ids);
    const states = [START];
    for (let y = 0; y < YEARS; y += 1) states.push(step(states[y], L));
    return states;
}

const averageWellbeing = (states) => {
    let sum = 0;
    for (let y = 100; y <= YEARS; y += 25) sum += wellbeing(states[y]);
    return sum / 37;
};

/**
 * Что решило судьбу: мир проживается заново без каждого из перевёрнутых
 * факторов, и разница — его вклад. Плюс — фактор помогал, минус — вредил.
 */
export function influences(ids, states = simulate(ids)) {
    const actual = averageWellbeing(states);
    return ids
        .filter((id) => EFFECTS[id])
        .map((id) => ({ id, delta: actual - averageWellbeing(simulate(ids.filter((x) => x !== id))) }))
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

/** Летопись: события, случившиеся в этой истории, по годам. */
function chronicleOf(ids, states) {
    const events = [];
    DAWN.filter((d) => ids.includes(d.id)).forEach((d) => {
        events.push({ year: d.year, kind: d.kind, title: d.title, text: d.text, factor: d.id, at: d.at });
    });
    CHRONICLE.forEach((rule) => {
        for (let y = 1; y <= YEARS; y += 1) {
            if (rule.when(states[y], states, y)) {
                events.push({ year: y, kind: rule.kind, title: rule.title, text: rule.text, at: rule.at });
                return;
            }
        }
    });
    return events.sort((a, b) => a.year - b.year);
}

let baseline = null;
/** Мир, в котором ничего не перевернули: с ним сравнивается собранный. */
export function baselineStates() {
    baseline ??= simulate([]);
    return baseline;
}

/** Полная история мира. ids — перевёрнутые факторы. */
export function runWorld(ids) {
    const states = simulate(ids);
    const { sun } = leversOf(ids);
    return {
        ids,
        states,
        // Яркость Солнца в кадре: 1 — как сегодня. Глаз привыкает к полумраку,
        // поэтому картинка темнеет заметнее, чем падает сам свет
        light: (year) => clamp(1 + 2.4 * sun * (1 - Math.exp(-(year + 1) / 12)), 0.25, 1.1),
        events: chronicleOf(ids, states),
        ending: endingOf(states[YEARS], states),
        influences: influences(ids, states),
        beyond: ids.filter((id) => BEYOND[id]),
    };
}

/** Состояние в дробном году: ползунок и анимация едут без ступенек. */
export function stateAt(states, year) {
    const y = clamp(year, 0, YEARS);
    const i = Math.min(YEARS - 1, Math.floor(y));
    const f = y - i;
    const a = states[i];
    const b = states[i + 1];
    const out = {};
    Object.keys(a).forEach((key) => { out[key] = a[key] + (b[key] - a[key]) * f; });
    return out;
}
