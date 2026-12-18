import React, { useMemo } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { placeOf } from '../lib/factorPlace';
import { STAGE } from '../lib/stages';

/**
 * Факторы в кадре — списком кнопок для клавиатуры и экранного диктора.
 *
 * Метки факторов живут в 3D-сцене: мышью и пальцем до них дотянуться можно,
 * а клавишей Tab — нет, и диктор их не видит. Здесь тот же набор, что в
 * кадре, обычными кнопками. Список скрыт, пока фокус не придёт в него, —
 * тогда он появляется панелью в углу, и по нему можно ходить Tab.
 */
export default function FactorList({ hidden = false }) {
    const stage = useStore((s) => s.stage);
    const location = useStore((s) => s.location);
    const bodyLayer = useStore((s) => s.bodyLayer);
    const reversed = useStore((s) => s.reversedFactors);
    const setActiveFactor = useStore((s) => s.setActiveFactor);
    const setMindFocus = useStore((s) => s.setMindFocus);

    const ids = useMemo(() => Object.keys(FACTORS_DATA).filter((id) => {
        const place = placeOf(id);
        if (!place || place.stage !== stage) return false;
        if ((place.location ?? null) !== (location ?? null)) return false;
        if (stage === STAGE.HUMAN && place.bodyLayer !== bodyLayer) return false;
        return true;
    }), [stage, location, bodyLayer]);

    if (hidden || ids.length === 0) return null;

    const open = (id) => {
        if (stage === STAGE.MIND) setMindFocus(id);
        setActiveFactor(id);
    };

    return (
        <nav
            aria-label="Факторы в кадре"
            className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:left-4 focus-within:top-4 focus-within:z-[130] focus-within:max-h-[80vh] focus-within:w-72 focus-within:overflow-y-auto focus-within:rounded-2xl focus-within:border focus-within:border-white/20 focus-within:bg-black/85 focus-within:p-4 focus-within:backdrop-blur-xl"
        >
            <p className="mb-2 text-[10px] uppercase tracking-[0.35em] text-white/45">Факторы в кадре</p>
            <ul className="flex flex-col gap-1">
                {ids.map((id) => {
                    const f = FACTORS_DATA[id];
                    const on = !!reversed[id];
                    return (
                        <li key={id}>
                            <button
                                onClick={() => open(id)}
                                className="w-full rounded-lg px-2 py-1 text-left text-xs text-white/80 hover:bg-white/10"
                            >
                                {on ? f.reverseName : f.name}
                                <span className="sr-only">{on ? ' — перевёрнут' : ''}</span>
                                {on && <span aria-hidden="true" className="ml-1.5 text-cyan-300/70">●</span>}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
