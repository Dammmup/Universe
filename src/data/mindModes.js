/**
 * Режимы сети.
 *
 * color/bg — цвет сети и фона, shake — тряска кадра.
 * pattern — правило запуска: откуда и куда идут импульсы, rate — запусков в
 * секунду, speed — скорость, hop — фиксированное время на перегон (тогда все
 * импульсы идут шаг в шаг, независимо от длины аксона).
 * motion — как импульс движется по аксону, size — разброс радиусов.
 * Остальные поля деформируют саму сеть (sag, contract, split, decay...).
 */
export const MODES = {
    // Покой: хаотично и медленно, импульсы плывут, чуть отклоняясь от аксона
    idle: { color: '#9fb8ff', bg: '#05060d', rate: 3.2, speed: 0.4, pattern: 'random', motion: 'drift', size: [0.5, 1.1], drift: 0.15 },
    attention: [
        // Поток: много импульсов по нескольким маршрутам от А к Б, выходят
        // разом и приходят разом — путь любой длины занимает одно и то же время
        { color: '#3fb0ff', bg: '#020a1a', rate: 0.75, transit: 3.2, pattern: 'route', motion: 'steady', size: [0.85, 0.85], dim: 0.6, still: 0.85, heat: [1.1, 0.6], bump: 0.35, beacon: 1, trail: 10 },
        // Расфокус: импульсы бродят по случайным соседям и никуда не приходят
        { color: '#a08cc0', bg: '#0a0810', rate: 6, speed: 0.9, pattern: 'wander', motion: 'drift', size: [0.4, 0.9], drift: 0.6 },
    ],
    memory: [
        // Память: один и тот же путь проигрывается снова и оставляет след
        { color: '#ffc870', bg: '#120a02', rate: 0.6, hop: 0.26, pattern: 'replay', motion: 'steady', size: [0.9, 1.2], heat: [2.4, 0.07] },
        // Амнезия: каждый раз новый путь, импульсы рассыпаются на полпути
        { color: '#7a6a5a', bg: '#060504', rate: 0.9, hop: 0.3, pattern: 'replay', fresh: true, motion: 'dissolve', size: [0.8, 1.1], fade: 1 },
    ],
    abstraction: [
        // Абстракция: прыжки через пространство между дальними областями
        { color: '#4ff0ff', bg: '#021216', rate: 2.4, speed: 0.8, pattern: 'leap', motion: 'steady', size: [0.9, 1.5], trail: 5 },
        // Буквальность: сеть застыла, короткие механические шаги к соседу
        { color: '#90a0a0', bg: '#050808', rate: 9, speed: 2.4, pattern: 'short', motion: 'tick', size: [0.35, 0.5], still: 1, trail: 40 },
    ],
    speech: [
        // Речь: слова — пачки слогов по дуге от слуховой коры к зоне Брока
        { color: '#fff06a', bg: '#121002', rate: 0.75, hop: 0.11, pattern: 'sequence', motion: 'steady', size: [0.8, 1.1], bump: 1 },
        // Немота: слова упираются в стену на полпути и копятся у неё
        { color: '#8a8660', bg: '#060604', rate: 0.75, hop: 0.11, pattern: 'sequence', wall: true, motion: 'steady', size: [0.8, 1.1] },
    ],

    anger: [
        // Гнев: разные радиусы, колебания, торможение и срыв назад у цели
        { color: '#ff3a2a', bg: '#2a0404', shake: 0.07, rate: 1, speed: 1.5, pattern: 'cascade', motion: 'surge', size: [0.45, 2], bump: 1.4, trail: 7 },
        // Кротость: тихое кольцо от нейрона, импульсы тают, не толкая соседей
        { color: '#8fffc8', bg: '#04120c', rate: 0.5, speed: 0.45, pattern: 'radiate', motion: 'absorb', size: [1.3, 1.5], bump: 0.1 },
    ],
    fear: [
        // Страх: сеть сжимается, импульсы рывками сбегаются к очагу страха
        { color: '#a060ff', bg: '#0c0418', shake: 0.03, rate: 5, speed: 1.6, pattern: 'converge', motion: 'stutter', size: [0.5, 0.9], contract: 1 },
        // Безрассудство: импульсы пролетают цель насквозь и уходят из сети
        { color: '#ff9a3a', bg: '#1a0c02', rate: 6, speed: 2.4, pattern: 'random', motion: 'overshoot', size: [0.7, 1.2], expand: 1, trail: 6 },
    ],
    joy: [
        // Радость: импульсы скачут дугами по волне и рассыпают искры
        { color: '#ffd84a', bg: '#1a1202', rate: 1.4, speed: 1.2, pattern: 'cascade', motion: 'hop', size: [0.8, 1.3], bump: 1.6, sparkle: 1 },
        // Ангедония: сигнал доходит, но принявший нейрон не отзывается
        { color: '#6a6a70', bg: '#050506', rate: 1.2, speed: 0.5, pattern: 'random', motion: 'steady', size: [0.6, 0.8], dead: true, dim: 0.7 },
    ],
    sadness: [
        // Грусть: тяжёлые импульсы провисают и текут вниз, с нейронов капает
        { color: '#4a78d8', bg: '#030818', rate: 2.5, speed: 0.32, pattern: 'down', motion: 'sink', size: [0.9, 1.3], sag: 1, drip: 1 },
        // Принятие: два импульса с концов аксона встречаются и сливаются
        { color: '#c0a8ff', bg: '#0c0a18', rate: 1.1, speed: 0.45, pattern: 'meet', motion: 'steady', size: [0.9, 1.1] },
    ],
    empathy: [
        // Эмпатия: каждое движение повторяется на зеркальной стороне, их держит нить
        { color: '#ff7ac8', bg: '#16040e', rate: 1.8, speed: 0.8, pattern: 'mirror', motion: 'steady', size: [0.9, 1.1] },
        // Отчуждение: нейроны расходятся, импульсы отскакивают обратно
        { color: '#8898a8', bg: '#05070a', rate: 2.5, speed: 0.9, pattern: 'random', motion: 'reflect', size: [0.7, 1], scatter: 1, dim: 0.4 },
    ],
    attachment: [
        // Привязанность: маятник между двумя нейронами, они тянутся друг к другу
        { color: '#ff5f8a', bg: '#14040a', rate: 0.9, speed: 1, pattern: 'pair', motion: 'pendulum', size: [1, 1.3], bond: 1 },
        // Одиночество: нейрон уходит из мозга, его сигналы гаснут в пустоте
        { color: '#7890aa', bg: '#04060a', rate: 1.6, speed: 0.6, pattern: 'isolate', motion: 'dissolve', size: [0.8, 1], isolate: 1 },
    ],
    emotion: [
        // Эмоция целиком: волны от одного очага, каждая своего оттенка
        { color: '#ff9ad0', bg: '#12040c', rate: 1.2, speed: 1.3, pattern: 'cascade', motion: 'steady', size: [0.8, 1.2], rainbow: 1, bump: 1.2 },
        // Онемение: сеть замёрзла, импульсы едва ползут
        { color: '#707078', bg: '#050506', rate: 0.8, speed: 0.1, pattern: 'random', motion: 'steady', size: [0.3, 0.4], still: 1, dim: 0.8 },
    ],

    motivation: [
        // Мотивация: бегун к дальней цели разгоняется с каждым перегоном
        { color: '#ffb03a', bg: '#140a02', rate: 0.6, hop: 0.85, pattern: 'goal', motion: 'accel', size: [1, 1.3], beacon: 1, trail: 6 },
        // Апатия: тот же путь, но бегун замедляется и встаёт на полдороге
        { color: '#8a8070', bg: '#060504', rate: 0.6, hop: 0.85, pattern: 'goal', motion: 'decel', size: [0.9, 1.1], dim: 0.5 },
    ],
    curiosity: [
        // Любопытство: прорастает новыми связями к незнакомым нейронам
        { color: '#5fff9a', bg: '#02120a', rate: 1.6, speed: 1.1, pattern: 'grow', motion: 'steady', size: [0.9, 1.2] },
        // Равнодушие: импульс ходит по одному маленькому кругу
        { color: '#7f9488', bg: '#040605', rate: 1, hop: 0.36, pattern: 'loop', motion: 'steady', size: [0.9, 1.1], dim: 0.4 },
    ],

    sleep: [
        // Сон: медленные волны катятся ото лба к затылку, сеть дышит
        { color: '#4a5ad8', bg: '#02030c', rate: 0.3, speed: 0.45, pattern: 'wave', motion: 'steady', size: [0.9, 1.2], breathe: 0.7 },
        // Бессонница: мелкий быстрый треск, нейроны мигают невпопад
        { color: '#e8f0ff', bg: '#0c0e14', shake: 0.01, rate: 12, speed: 2.4, pattern: 'random', motion: 'steady', size: [0.3, 0.5], drift: 0.35, flicker: 1 },
    ],
    dreaming: [
        // Сновидение: импульсы отрываются от аксонов и плывут по воздуху
        { color: '#b08cff', bg: '#0a0620', rate: 2.2, speed: 0.4, pattern: 'random', long: true, motion: 'float', size: [0.8, 1.4], drift: 1, trail: 3, hue: 0.12 },
        // Пустой сон: почти ничего, редкий слабый отблеск
        { color: '#40405a', bg: '#020204', rate: 0.25, speed: 0.3, pattern: 'random', motion: 'steady', size: [0.6, 0.8], dim: 0.9 },
    ],
    stress: [
        // Стресс: мелкая дрожь сигналов, нейроны темнеют и отпадают
        { color: '#ff7a2a', bg: '#1a0802', shake: 0.006, rate: 5, speed: 1.6, pattern: 'random', motion: 'jitter', size: [0.4, 0.8], decay: 1 },
        // Восстановление: упавшие нейроны поднимаются на места, сеть дышит
        { color: '#4fe0c8', bg: '#021210', rate: 0.6, speed: 0.6, pattern: 'pulse', motion: 'steady', size: [0.9, 1.2], regrow: 1, breathe: 1 },
    ],
    identity: [
        // Идентичность: всё стекается к центру — к «Я»
        { color: '#ffffff', bg: '#08080c', rate: 2.5, hop: 0.3, pattern: 'converge', root: 'center', motion: 'steady', size: [0.8, 1.1] },
        // Диссоциация: полушария расходятся и живут порознь
        { color: '#b0a0c8', bg: '#08060c', rate: 3, speed: 1, pattern: 'random', motion: 'drift', size: [0.7, 1], split: 1 },
    ],
};

/** Параметры сети, которые плавно перетекают между режимами. */
export const NET_PARAMS = ['drift', 'still', 'sag', 'contract', 'expand', 'split', 'isolate', 'scatter', 'dim', 'breathe', 'fade', 'bond'];

export function modeFor(id, reversed) {
    const m = MODES[id];
    if (!m || !Array.isArray(m)) return MODES.idle;
    return m[reversed ? 1 : 0];
}
