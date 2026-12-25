/**
 * Лестница качества. Кадров мало — спускаемся на ступень: сначала уходит
 * оптика, потом понемногу разрешение, и только в самом конце — лёгкий режим,
 * который пересоздаёт холст. Кадров с запасом — пробуем подняться обратно.
 *
 * Здесь только решения; меряет кадры и исполняет их scenes/effects/Governor.
 */
export const LADDER = {
    high: [
        { optics: true, scale: 1 },
        { optics: false, scale: 1 },
        { optics: false, scale: 0.82 },
        { optics: false, scale: 0.68 },
    ],
    low: [
        { optics: false, scale: 1 },
        { optics: false, scale: 0.86 },
        { optics: false, scale: 0.72 },
        { optics: false, scale: 0.6 },
    ],
};

/** Медианный кадр дольше — тесно (40 к/с), дольше второго — совсем тесно. */
const SLOW = 25;
const AWFUL = 48;
/** Быстрее — есть запас: 54 к/с и выше. */
const FAST = 18.5;
const WINDOW = 1200;
/** Кадр длиннее — не медленная машина, а пауза: загрузка, уснувшая вкладка. */
export const PAUSE = 260;
/** Но если такие кадры идут подряд, машина и правда не тянет. */
const STUCK = 4;

const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];

/**
 * pinned — зритель сам выбрал полное качество: в лёгкий режим не уходим.
 */
export function createPace({ quality = 'high', rung = 0, pinned = false } = {}) {
    const last = LADDER[quality].length - 1;
    const s = { rung, before: 0, useless: 0, slow: 0, fast: 0, sinceUp: 99, burnt: new Set(), capped: false, settled: false };
    let frames = [];
    let spent = 0;
    let long = 0;

    const move = (to, before = 0) => {
        s.rung = to; s.before = before; s.slow = 0; s.fast = 0;
        return { rung: to };
    };

    function judge(median, spread) {
        s.sinceUp += 1;
        // Энергосбережение держит экран ровно на 30: тут ступени не помогут
        const locked = median > 31.5 && median < 35 && spread < 4;
        const slow = s.capped ? median > 42 : median > SLOW;
        const fast = s.capped ? median < 35 : median < FAST;
        s.slow = slow ? s.slow + 1 : 0;
        s.fast = fast ? s.fast + 1 : 0;

        if (slow && (s.slow >= 2 || median > AWFUL)) {
            s.slow = 0;
            if (s.settled) return null;
            // Подъём не удался: до смены слоя туда больше не ходим
            if (s.sinceUp <= 3) { s.burnt.add(s.rung); s.sinceUp = 99; return move(Math.min(last, s.rung + 1)); }
            // Спустились, а быстрее не стало — дело не в пикселях
            s.useless = s.before && median > s.before * 0.93 ? s.useless + 1 : 0;
            if (locked && s.useless >= 1) { s.capped = true; s.useless = 0; return move(rung); }
            if (s.useless >= 2 || s.rung >= last) {
                if (quality === 'high' && !pinned) return { quality: 'low' };
                s.settled = true;
                // Мутный кадр без выигрыша не нужен: возвращаем резкость
                return s.useless >= 2 ? move(Math.max(0, s.rung - 2)) : null;
            }
            return move(Math.min(last, s.rung + (median > AWFUL ? 2 : 1)), median);
        }
        if (s.fast >= 6 && s.rung > 0 && !s.burnt.has(s.rung - 1)) {
            s.sinceUp = 0;
            return move(s.rung - 1);
        }
        return null;
    }

    return {
        state: s,
        /** Новый слой: старые выводы о нём ничего не говорят. */
        enter() { frames = []; spent = 0; s.slow = 0; s.fast = 0; s.before = 0; s.useless = 0; s.settled = false; s.burnt.clear(); },
        /** Кадр длиной ms. Возвращает решение {rung} или {quality}, либо null. */
        feed(ms) {
            long = ms > PAUSE ? long + 1 : 0;
            if (long && (long < STUCK || ms > 5000)) { frames = []; spent = 0; return null; }
            frames.push(ms); spent += ms;
            if (spent < WINDOW || frames.length < (long ? STUCK : 8)) return null;
            const sorted = frames.sort((a, b) => a - b);
            const verdict = judge(at(sorted, 0.5), at(sorted, 0.9) - at(sorted, 0.1));
            frames = []; spent = 0;
            return verdict;
        },
    };
}
