import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { factsFor } from '../data/levels';
import { isMapStage } from '../lib/stages';

/**
 * «Знаешь ли ты»: научный факт о том, что сейчас в кадре.
 *
 * Сцена показывает, факт — объясняет, почему это важно и насколько оно
 * большое или маленькое на самом деле. На десктопе карточка стоит в правом
 * нижнем углу, свободном почти во всех кадрах, и факты сменяют друг друга
 * сами; на телефоне это фишка рядом с подсказкой: экран слишком мал, чтобы
 * текст висел поверх сцены постоянно.
 */

const PERIOD = 14000;

export default function FactTicker({ light = false, hidden = false, touch = false }) {
    const stage = useStore((s) => s.stage);
    const location = useStore((s) => s.location);
    const calm = useStore((s) => s.calm);
    const facts = useMemo(() => factsFor(stage, location), [stage, location]);
    const [index, setIndex] = useState(0);
    const [open, setOpen] = useState(!touch);

    // Новый кадр — с первого факта о нём
    useEffect(() => { setIndex(0); }, [facts]);
    useEffect(() => { setOpen(!touch); }, [touch]);

    // Смена по таймеру только на десктопе и не в спокойном режиме:
    // текст, который меняется сам, тоже движение
    useEffect(() => {
        if (touch || calm || facts.length < 2 || hidden) return undefined;
        const timer = setInterval(() => setIndex((i) => (i + 1) % facts.length), PERIOD);
        return () => clearInterval(timer);
    }, [facts, touch, calm, hidden]);

    if (hidden || facts.length === 0) return null;
    const fact = facts[index % facts.length];
    const next = () => setIndex((i) => (i + 1) % facts.length);

    const panel = light
        ? 'border-slate-300/80 bg-white/75 text-slate-700'
        : 'border-white/10 bg-black/45 text-white/75';
    const kicker = light ? 'text-slate-500' : 'text-white/40';

    if (touch && !open) {
        return (
            <button
                onClick={() => setOpen(true)}
                className={`absolute top-4 left-14 z-[60] h-8 rounded-full border px-3 text-[10px] uppercase tracking-[0.2em] backdrop-blur-md pointer-events-auto ${light
                    ? 'border-slate-300 bg-white/70 text-slate-500'
                    : 'border-white/20 bg-black/50 text-white/55'}`}
            >
                Факт
            </button>
        );
    }

    return (
        <div
            className={`absolute z-[60] pointer-events-auto animate-fade-in ${touch
                ? 'top-[5.4rem] inset-x-4'
                // Ниже 1280 пикселей нижняя панель доходит до правого края —
                // карточка встаёт над ней. На карте там стоят окна мест: уступаем
                : `${isMapStage(stage) && !location ? 'hidden [@media(min-width:1400px)_and_(min-aspect-ratio:8/5)]:block' : ''} bottom-[8.5rem] xl:bottom-6 right-5 w-64 xl:w-80`}`}
        >
            <div className={`rounded-2xl border px-4 py-3 backdrop-blur-md ${panel}`}>
                <div className="flex items-center justify-between gap-3 mb-1">
                    <span className={`text-[10px] uppercase tracking-[0.35em] ${kicker}`}>Знаешь ли ты</span>
                    <span className="flex items-center gap-2">
                        {facts.length > 1 && (
                            <button onClick={next} className={`text-[10px] uppercase tracking-wider ${kicker} hover:opacity-100`} aria-label="Следующий факт">
                                {index % facts.length + 1}/{facts.length} →
                            </button>
                        )}
                        {touch && (
                            <button onClick={() => setOpen(false)} aria-label="Скрыть факт" className={`text-sm leading-none ${kicker}`}>×</button>
                        )}
                    </span>
                </div>
                <p key={fact} className="text-[12px] sm:text-[13px] leading-snug animate-fade-in">{fact}</p>
            </div>
        </div>
    );
}
