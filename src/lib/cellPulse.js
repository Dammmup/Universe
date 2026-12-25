/**
 * Нервный импульс, который проходит через всю сцену клетки.
 *
 * run — где он сейчас: 0 — концы дендритов, 0.24 — тело, 0.32–0.58 — аксон,
 * 0.6 — пуговка, 0.67 — шипик соседа, 1 — дальний конец соседнего дендрита.
 * Те же числа записаны в вершинах модели (scripts/cell.mjs).
 */
export const PERIOD = 7.2;
/** [секунда, место]: в щели импульса нет — там работает химия, и это задержка. */
const WAY = [[0, -0.08], [1.5, 0.32], [2.3, 0.58], [2.45, 0.64], [2.95, 0.65], [3.1, 0.68], [4.9, 1.1]];
/** Без миелина импульс ползёт по аксону и гаснет, не дойдя. */
const SLOW = [[0, -0.08], [1.5, 0.32], [5.4, 0.52], [5.6, 0.53]];
/** Секунда, на которой пуговка выбрасывает медиатор. */
export const RELEASE = 2.4;

const along = (way, t) => {
    if (t >= way[way.length - 1][0]) return null;
    let i = 0; while (t >= way[i + 1][0]) i += 1;
    const [t0, a] = way[i]; const [t1, b] = way[i + 1];
    return a + ((b - a) * (t - t0)) / (t1 - t0);
};

/**
 * Состояние импульса в момент time. bare — аксон без миелина, torn — разрыв
 * синапса. release — секунд с выброса медиатора (−1, если его не было).
 */
export function pulseAt(time, { bare = false, torn = false } = {}) {
    const t = ((time % PERIOD) + PERIOD) % PERIOD;
    const run = along(bare ? SLOW : WAY, t);
    if (run === null) return { run: -1, power: 0, release: bare ? -1 : t - RELEASE };
    let power = 1;
    if (bare && run > 0.32) power = Math.exp(-(run - 0.32) * 13);
    if (torn && run > 0.645) power = 0;
    return { run, power, release: bare ? -1 : t - RELEASE };
}
