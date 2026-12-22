import { seaLevel } from '../lib/climate';

/**
 * Испытания: мир в беде и несколько ходов, чтобы изменить его судьбу.
 *
 * given — что уже перевёрнуто и чего не вернуть; moves — сколько факторов
 * можно перевернуть самому. check и result читают готовую историю
 * (lib/simulation.js). Решаемость и то, что ходов ровно столько, сколько
 * нужно, проверяет npm run test:logic: поменял коэффициенты — узнаешь сразу.
 */
const last = (states) => states[states.length - 1];
const peak = (states, of) => states.reduce((m, s) => Math.max(m, of(s)), -Infinity);
const num = (x) => x.toLocaleString('ru-RU', { maximumFractionDigits: 1 }).replace('-', '−');

export const CHALLENGES = [
    {
        id: 'tide', title: 'Удержать берег', given: ['glaciers'], moves: 1,
        text: 'Ледники уже тают. Остановить их нельзя, но можно не подливать тепла.',
        goal: 'Море ни разу не поднимется на 6 метров, и на Земле останется больше 10 млрд человек',
        check: (st) => peak(st, seaLevel) < 6 && last(st).pop > 10,
        result: (st) => `Море поднималось на ${num(peak(st, seaLevel))} м, людей — ${num(last(st).pop)} млрд`,
    },
    {
        id: 'forest', title: 'Последний лес', given: ['canopy', 'tropicalRain', 'fireCycle'], moves: 1,
        text: 'Дождей нет, полог вырублен, остальное горит. Один ход, чтобы лес вернулся.',
        goal: 'Через тысячу лет на суше не меньше 64% нынешней зелени',
        check: (st) => last(st).veg > 0.64,
        result: (st) => `Зелени осталось ${Math.round(last(st).veg * 100)}%`,
    },
    {
        id: 'mammoth', title: 'Вернуть мамонтов', given: [], moves: 2,
        text: 'Обычно ледниковый период — катастрофа. Устройте его нарочно и уберегите людей.',
        goal: 'Через тысячу лет холоднее −5 °C, а людей больше 5 млрд',
        check: (st) => last(st).temp < -5 && last(st).pop > 5,
        result: (st) => `Температура ${num(last(st).temp)} °C, людей — ${num(last(st).pop)} млрд`,
    },
    {
        id: 'bigBrother', title: 'После Большого Брата', given: ['media', 'law', 'language'], moves: 3,
        text: 'Правды нет, закона нет, и слов, чтобы это назвать, тоже нет. Соберите общество заново.',
        goal: 'Через тысячу лет порядок выше 55%, а техника вдвое лучше нынешней',
        check: (st) => last(st).order > 0.55 && last(st).tech > 2,
        result: (st) => `Порядок ${Math.round(last(st).order * 100)}%, техника ×${num(last(st).tech)}`,
    },
    {
        id: 'cells', title: 'Клетка сдаётся', given: ['proteinSynthesis', 'mitochondria', 'myelin'], moves: 3,
        text: 'Белок собирается с ошибкой, энергии нет, нервы молчат. Тело не починить — помогите миру вокруг него.',
        goal: 'Через тысячу лет живы хотя бы 2,5 млрд человек',
        check: (st) => last(st).pop > 2.5,
        result: (st) => (last(st).pop === 0 ? 'Людей не осталось' : `Людей — ${num(last(st).pop)} млрд`),
    },
    {
        id: 'stars', title: 'К звёздам без школы', given: ['education', 'curiosity', 'empathy'], moves: 3,
        text: 'Никто не учит, никто не спрашивает, никому никого не жаль. А до звёзд всё ещё далеко.',
        goal: 'Мир доживёт до «Звёздного века»: техника ×2,4, порядок 70%, природа цела',
        check: (st) => last(st).tech > 2.4 && last(st).order > 0.7 && last(st).veg > 0.85,
        result: (st) => `Техника ×${num(last(st).tech)}, порядок ${Math.round(last(st).order * 100)}%, зелень ${Math.round(last(st).veg * 100)}%`,
    },
    {
        id: 'winter', title: 'Дети вечной зимы', given: ['seasons'], moves: 3,
        text: 'Весна не пришла и не придёт. То, что в другом мире было бедой, здесь может согреть.',
        goal: 'Через тысячу лет не холоднее −2,2 °C',
        check: (st) => last(st).temp > -2.2,
        result: (st) => `Температура ${num(last(st).temp)} °C`,
    },
];

export const challengeById = (id) => CHALLENGES.find((c) => c.id === id) ?? null;

/** Свои ходы — всё перевёрнутое сверх условия. */
export const movesOf = (challenge, reversed) => Object.keys(reversed).filter((id) => reversed[id] && !challenge.given.includes(id));

/** Почему этот фактор сейчас нельзя переключить. null — можно. */
export function lockOf(challenge, reversed, id) {
    if (!challenge) return null;
    if (challenge.given.includes(id)) return 'Дано условием испытания: вернуть нельзя';
    if (!reversed[id] && movesOf(challenge, reversed).length >= challenge.moves) return 'Ходы кончились: сначала верните один из своих факторов';
    return null;
}
