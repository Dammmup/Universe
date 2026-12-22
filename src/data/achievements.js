import { SCENARIOS } from './scenarios';
import { SCALES } from './scales';
import { NATURE_LOCATIONS, CITY_LOCATIONS } from './locations';
import { CHALLENGES } from './challenges';
import { LINKS } from './consequences';
import { MAX_STAGE } from '../lib/stages';

/**
 * Цели пути. Миры-комбинации — главная игра, а цели отмечают то, что иначе
 * осталось бы незамеченным: обошёл все локации, тронул каждый масштаб,
 * запустил цепочку эха. Проверка — чистая функция от состояния стора, цель
 * даётся один раз и переживает «Пройти путь снова»: это история зрителя,
 * а не свойство текущего мира.
 */

const count = (obj) => Object.values(obj ?? {}).filter(Boolean).length;
const worldsOfKind = (s, kind) => SCENARIOS.filter((w) => w.kind === kind && s.discoveredScenarios[w.id]).length;
const ECHO_SOURCES = [...new Set(LINKS.map((l) => l.from))];

export const ACHIEVEMENTS = [
    { id: 'firstFlip', title: 'Первый сдвиг', text: 'Перевернуть первый фактор реальности', check: (s) => count(s.reversedFactors) >= 1 },
    { id: 'firstWorld', title: 'Мир сложился', text: 'Собрать первый мир-комбинацию', check: (s) => count(s.discoveredScenarios) >= 1 },
    { id: 'tenFlips', title: 'Десять рычагов', text: 'Перевернуть десять факторов', check: (s) => count(s.reversedFactors) >= 10 },
    { id: 'explorer', title: 'Сквозь все масштабы', text: 'Побывать на всех девяти уровнях пути', check: (s) => Array.from({ length: MAX_STAGE + 1 }, (_, i) => i).every((i) => s.visited?.stages?.[i]) },
    { id: 'naturalist', title: 'Натуралист', text: 'Побывать во всех шести природных локациях', check: (s) => NATURE_LOCATIONS.every((l) => s.visited?.locations?.[l.id]) },
    { id: 'urbanist', title: 'Горожанин мира', text: 'Побывать во всех семи городах', check: (s) => CITY_LOCATIONS.every((l) => s.visited?.locations?.[l.id]) },
    { id: 'everyScale', title: 'Рука на каждом уровне', text: 'Перевернуть хотя бы один фактор на каждом масштабе', check: (s) => SCALES.filter((x) => x.factors.length).every((x) => x.factors.some((f) => s.reversedFactors[f])) },
    { id: 'echoChain', title: 'Эффект бабочки', text: 'Запустить эхо из пяти разных источников', check: (s) => ECHO_SOURCES.filter((f) => s.reversedFactors[f]).length >= 5 },
    { id: 'doom', title: 'Точка невозврата', text: 'Собрать мир-катастрофу', check: (s) => worldsOfKind(s, 'doom') >= 1 },
    { id: 'utopia', title: 'Утопист', text: 'Собрать мир-утопию', check: (s) => worldsOfKind(s, 'utopia') >= 1 },
    { id: 'cinephile', title: 'Киноман', text: 'Собрать пять миров по фильмам', check: (s) => worldsOfKind(s, 'film') >= 5 },
    { id: 'millennium', title: 'Тысяча лет', text: 'Прожить тысячелетие собранного мира до конца', check: (s) => count(s.endings) >= 1 },
    { id: 'fiveFates', title: 'Пять судеб', text: 'Увидеть пять разных концовок тысячелетия', check: (s) => count(s.endings) >= 5 },
    { id: 'starAge', title: 'Звёздный век', text: 'Собрать мир, который доживёт до звёзд', check: (s) => !!s.endings?.starAge },
    { id: 'firstSolved', title: 'Спаситель', text: 'Решить первое испытание', check: (s) => count(s.solved) >= 1 },
    { id: 'allSolved', title: 'Архитектор судеб', text: `Решить все испытания: ${CHALLENGES.length}`, check: (s) => count(s.solved) >= CHALLENGES.length },
    { id: 'halfWorlds', title: 'Половина вселенных', text: `Собрать ${Math.ceil(SCENARIOS.length / 2)} миров`, check: (s) => count(s.discoveredScenarios) >= Math.ceil(SCENARIOS.length / 2) },
    { id: 'allWorlds', title: 'Конструктор реальности', text: `Собрать все ${SCENARIOS.length} миров`, check: (s) => count(s.discoveredScenarios) >= SCENARIOS.length },
];

/** Какие цели состояние уже выполняет, но ещё не получены. */
export function newlyEarned(state) {
    if (state.guestWorld) return [];
    const have = state.achievements ?? {};
    return ACHIEVEMENTS.filter((a) => !have[a.id] && a.check(state)).map((a) => a.id);
}

export const achievementById = (id) => ACHIEVEMENTS.find((a) => a.id === id) ?? null;
