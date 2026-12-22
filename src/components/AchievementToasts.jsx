import React, { useEffect } from 'react';
import { useStore } from '../store';
import { achievementById } from '../data/achievements';

/** Одно уведомление о цели: живёт пять секунд. */
function Toast({ id, onDone }) {
    const a = achievementById(id);
    useEffect(() => {
        const timer = setTimeout(() => onDone(id), 5000);
        return () => clearTimeout(timer);
    }, [id, onDone]);
    if (!a) return null;
    return (
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-emerald-200/25 bg-black/80 py-2 pl-3 pr-4 backdrop-blur-md shadow-lg animate-rise-in">
            <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-300/90 text-[12px] text-black">✓</span>
            <span className="flex flex-col leading-tight">
                <span className="text-[10px] uppercase tracking-[0.3em] text-emerald-200/70">Цель достигнута</span>
                <span className="text-xs text-white/90">{a.title}</span>
            </span>
        </div>
    );
}

/**
 * Уведомления о целях — внизу по центру над панелью слоя, чтобы не спорить
 * с эхом (справа вверху) и карточкой фактора (справа внизу).
 */
export default function AchievementToasts() {
    const toasts = useStore((s) => s.toasts);
    const dismiss = useStore((s) => s.dismissToast);
    // В машине времени вверху титр концовки: уведомления встают под планету
    const below = useStore((s) => s.millennium);
    return (
        <div aria-live="polite" className={`pointer-events-none absolute left-1/2 z-[115] flex -translate-x-1/2 flex-col items-center gap-2 ${below ? 'top-[34dvh] lg:top-auto lg:bottom-40' : 'top-[6.2rem] sm:top-20'}`}>
            {toasts.map((id) => <Toast key={id} id={id} onDone={dismiss} />)}
        </div>
    );
}
