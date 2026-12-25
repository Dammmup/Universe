import { create } from 'zustand';
import { YEARS, runWorld, stateAt } from './simulation';

/**
 * Часы машины времени: какая история проживается и какой сейчас год.
 *
 * Отдельно от главного стора: год меняется каждый кадр, и подписчики пути —
 * звук, адрес, сохранение — не должны просыпаться шестьдесят раз в секунду.
 */
export const useEpoch = create((set, get) => ({
    run: null,
    year: 0,
    playing: false,
    speed: 1,
    // Дошла ли история до конца хотя бы раз: концовку не раскрываем заранее
    finished: false,

    start: (ids) => set({ run: runWorld(ids), year: 0, playing: true, finished: false }),
    stop: () => set({ playing: false }),
    toggle: () => {
        const { playing, year } = get();
        if (!playing && year >= YEARS) set({ year: 0, playing: true });
        else set({ playing: !playing });
    },
    seek: (year) => {
        const y = Math.min(YEARS, Math.max(0, year));
        set((s) => ({ year: y, playing: false, finished: s.finished || y >= YEARS }));
    },
    setSpeed: (speed) => set({ speed }),
    /** Шаг часов. Возвращает событие, наступившее за этот шаг, если есть. */
    advance: (years) => {
        const { year, run } = get();
        if (!run) return null;
        // Время идёт только вперёд: года «−1» в истории нет
        const next = Math.min(YEARS, year + Math.max(0, years));
        const hit = run.events.filter((e) => e.year > year && e.year <= next).pop() ?? null;
        set(next >= YEARS ? { year: YEARS, playing: false, finished: true } : { year: next });
        return hit;
    },
}));

export const currentState = () => {
    const { run, year } = useEpoch.getState();
    return run ? stateAt(run.states, year) : null;
};
