import React, { useEffect, useState } from 'react';
import { useStore } from '../store';

/**
 * Одно уведомление: живёт девять секунд и уходит само. Пока курсор над ним,
 * таймер стоит — в уведомлении есть действие, и оно не должно исчезнуть
 * из-под руки.
 */
function Echo({ echo, onDone }) {
    const goToFactor = useStore((st) => st.goToFactor);
    const [paused, setPaused] = useState(false);
    useEffect(() => {
        if (paused) return undefined;
        const timer = setTimeout(() => onDone(echo.key), 9000);
        return () => clearTimeout(timer);
    }, [echo.key, onDone, paused]);

    return (
        <div
            onPointerEnter={() => setPaused(true)}
            onPointerLeave={() => setPaused(false)}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-amber-200/20 bg-black/75 px-4 py-3 backdrop-blur-md shadow-lg animate-rise-in">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300 animate-pulse" />
            <div>
                <p className="text-[10px] uppercase tracking-[0.3em] text-amber-200/60 mb-1">Эхо на другом слое</p>
                <p className="text-xs text-white/80 leading-snug">{echo.text}</p>
                {/* Связь слоёв — дорога: эхо ведёт туда, где оно случилось */}
                {echo.to && (
                    <button
                        onClick={() => { onDone(echo.key); goToFactor(echo.to); }}
                        className="mt-1.5 text-[10px] uppercase tracking-wider text-amber-200/70 hover:text-amber-100"
                    >
                        Посмотреть там →
                    </button>
                )}
            </div>
            <button onClick={() => onDone(echo.key)} aria-label="Скрыть" className="text-white/40 hover:text-white text-sm leading-none">×</button>
        </div>
    );
}

/**
 * Уведомления об эхе: переворот фактора отозвался там, где его сейчас нет в
 * кадре — в тайге, в теле, в городе. Без уведомления связь слоёв оставалась
 * бы невидимой до случайного визита в нужную локацию.
 */
export default function Echoes() {
    const echoes = useStore((s) => s.echoes);
    const dismiss = useStore((s) => s.dismissEcho);
    // Контейнер есть всегда: диктор объявляет только то, что появилось внутри
    // уже существующей живой области
    return (
        <div aria-live="polite" className="absolute right-4 top-16 z-[110] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 pointer-events-none">
            {echoes.map((e) => <Echo key={e.key} echo={e} onDone={dismiss} />)}
        </div>
    );
}
