import React from 'react';
import { useStore } from '../store';
import { locationById, locationsForStage } from '../data/locations';
import { STAGE } from '../lib/stages';

/**
 * Нижняя панель мезо-уровней: где зритель находится и куда можно нырнуть.
 * На карте — список локаций слоя, внутри диорамы — её название, возврат к
 * карте и быстрый переход в соседние локации без подъёма на орбиту.
 */
export default function MesoPanel({ stage, touch }) {
    const location = useStore((s) => s.location);
    const reversed = useStore((s) => s.reversedFactors);
    const enterLocation = useStore((s) => s.enterLocation);
    const leaveLocation = useStore((s) => s.leaveLocation);

    const current = locationById(location);
    const list = locationsForStage(stage);
    const LAYER = {
        [STAGE.PLANET]: { kicker: 'Мезо-уровень 1 · Планета', color: 'text-sky-300/80' },
        [STAGE.NATURE]: { kicker: 'Мезо-уровень 2 · Природа и стихии', color: 'text-emerald-300/80' },
        [STAGE.SOCIETY]: { kicker: 'Мезо-уровень 3 · Общество и города', color: 'text-amber-300/80' },
    };
    const { kicker, color: kickerColor } = LAYER[stage] ?? LAYER[STAGE.NATURE];
    const isPlanet = stage === STAGE.PLANET;

    const hint = isPlanet
        ? (touch
            ? 'Процессы всей Земли: плиты, течения, круговорот воды, давление, озон. Палец вбок — вращать Землю, касание — фактор. Свайп вверх — к природе.'
            : 'Процессы всей Земли: плиты, течения, круговорот воды, давление, озон. Кликай на факторы. Скролль дальше — к природе.')
        : current
        ? (touch ? 'Касание метки — фактор. Палец вбок — облёт. Свайп вниз — к карте.' : 'Кликай на метки факторов, вращай камеру. Колесо назад — к карте.')
        : (touch ? 'Коснись окна — и окажешься там. Свайп вверх — следующий слой.' : 'Нажми на окно — и окажешься там. Скролль дальше — следующий слой.');

    return (
        <div className="text-white/70 animate-fade-in relative z-50 pointer-events-auto">
            <p className={`tracking-[0.3em] uppercase text-[10px] sm:text-[11px] mb-1.5 ${current ? '[text-shadow:0_1px_5px_rgba(0,0,0,0.95)]' : ''} ${kickerColor}`}>
                {kicker}
            </p>
            {current && (
                <p className="text-lg sm:text-2xl font-light tracking-[0.2em] uppercase text-white mb-1">
                    {current.title}
                    <span className="text-white/60 text-xs sm:text-sm tracking-[0.1em] normal-case"> · {current.place}</span>
                </p>
            )}
            {/* Шире нельзя: справа внизу стоит карточка «Знаешь ли ты» */}
            <p className={`text-[11px] sm:text-xs mb-3 max-w-[37rem] mx-auto text-balance ${current ? 'text-white/65 [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]' : 'text-white/45'}`}>{hint}</p>

            {/* На карте места выбирают окнами вокруг глобуса (MapLenses) */}
            {current && (
                <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5">
                    <button
                        onClick={leaveLocation}
                        className="px-3 py-1 rounded-full border border-white/25 bg-white/10 text-[10px] sm:text-[11px] uppercase tracking-wider text-white/80 hover:bg-white hover:text-black transition-colors"
                    >
                        ← Карта
                    </button>
                    {list.map((l) => {
                        const count = l.factors.filter((f) => reversed[f]).length;
                        const active = l.id === location;
                        return (
                            <button
                                key={l.id}
                                onClick={() => enterLocation(l.id)}
                                disabled={active}
                                className={`group px-3 py-1 rounded-full border text-[10px] sm:text-[11px] uppercase tracking-wider transition-colors ${active
                                    ? 'border-transparent text-black'
                                    : 'border-white/15 bg-black/40 text-white/60 hover:text-white hover:border-white/40'}`}
                                style={active ? { background: l.accent } : undefined}
                            >
                                {l.title}
                                {count > 0 && (
                                    <span className={`ml-1.5 ${active ? 'text-black/60' : 'text-white/35'}`}>{count}/{l.factors.length}</span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
