import React from 'react';
import { useStore } from '../store';
import { STAGE, MAX_STAGE, STAGE_TITLES } from '../lib/stages';
import { LEVELS, scaleLabel } from '../data/levels';
import { SCALES, reversedInScale } from '../data/scales';

/**
 * Карта пути: все уровни сразу, где ты сейчас и сколько уже изменено.
 *
 * Без неё путь из девяти слоёв читался только в титрах перехода — зритель не
 * знал, сколько ещё впереди и можно ли вернуться к планете, не пролистывая
 * всё назад. Узел — прыжок на уровень под той же вуалью, что и шаг колесом.
 * Подпись у текущего узла — реальный масштаб того, что в кадре.
 *
 * На телефоне это строка точек без прыжков: попасть пальцем в узел
 * шириной в восемь пикселей нельзя, а место нужно сцене.
 */

const STAGES = Array.from({ length: MAX_STAGE + 1 }, (_, i) => i);

/** Масштабы итога по слоям: у сингулярности и финала факторов нет. */
const SCALE_OF = {
    [STAGE.COSMOS]: 'cosmos',
    [STAGE.PLANET]: 'planet',
    [STAGE.NATURE]: 'nature',
    [STAGE.SOCIETY]: 'society',
    [STAGE.HUMAN]: 'human',
    [STAGE.MIND]: 'mind',
    [STAGE.CELL]: 'cell',
};

function useCounts() {
    const reversed = useStore((s) => s.reversedFactors);
    return React.useMemo(() => {
        const out = {};
        Object.entries(SCALE_OF).forEach(([stage, id]) => {
            const scale = SCALES.find((s) => s.id === id);
            out[stage] = scale ? { count: reversedInScale(scale, reversed), total: scale.factors.length } : null;
        });
        return out;
    }, [reversed]);
}

export default function JourneyRail({ light = false, hidden = false }) {
    const stage = useStore((s) => s.stage);
    const busy = useStore((s) => !!s.shift || s.approachingEarth);
    const jumpTo = useStore((s) => s.jumpTo);
    const location = useStore((s) => s.location);
    const counts = useCounts();
    // Где уже был — узел ярче; непосещённые слои приглушены
    const visited = useStore((s) => s.visited.stages);

    if (hidden) return null;
    const level = LEVELS[stage];
    // Телефон боком: на картах это место занимают окна, а имя слоя есть внизу
    const crowded = (stage === STAGE.NATURE || stage === STAGE.SOCIETY) && !location;
    const ink = light ? 'text-slate-700' : 'text-white/80';
    const muted = light ? 'text-slate-500' : 'text-white/45';

    return (
        <>
            {/* Десктоп: колонка узлов в левом верхнем углу. Ниже, слева внизу,
                живёт подсказка управления — по центру высоты они сталкивались.
                На низком экране узлы плотнее, а карта слоем выше подсказки:
                клик по узлу не должен упираться в её панель */}
            <nav
                aria-label="Карта пути"
                className="hidden sm:flex absolute left-5 top-5 z-[65] flex-col gap-0 pointer-events-auto animate-fade-in"
            >
                {STAGES.map((i) => {
                    const lv = LEVELS[i];
                    const current = i === stage;
                    const c = counts[i];
                    return (
                        <button
                            key={i}
                            onClick={() => jumpTo(i)}
                            disabled={busy || current}
                            aria-current={current ? 'step' : undefined}
                            aria-label={`${STAGE_TITLES[i].title}${c ? `, изменено ${c.count} из ${c.total}` : ''}${visited[i] ? '' : ', ещё не был'}`}
                            className="group relative flex items-center gap-3 py-[5px] [@media(max-height:760px)]:py-[2px] text-left disabled:cursor-default"
                        >
                            {/* Нить между узлами */}
                            {i < MAX_STAGE && (
                                <span className={`absolute left-[5px] top-1/2 h-full w-px ${light ? 'bg-slate-400/40' : 'bg-white/15'}`} />
                            )}
                            <span
                                className={`relative z-10 block shrink-0 rounded-full transition-all duration-500 ${current ? 'h-[11px] w-[11px]' : `h-[7px] w-[7px] mx-[2px] ${visited[i] ? 'opacity-70' : 'opacity-30'} group-hover:opacity-100 group-hover:scale-125`}`}
                                style={{
                                    background: c && c.count > 0 ? lv.tone : (current ? lv.tone : 'transparent'),
                                    border: `1px solid ${lv.tone}`,
                                    boxShadow: current ? `0 0 12px ${lv.tone}` : 'none',
                                }}
                            />
                            {current ? (
                                <span className={`flex flex-col leading-tight ${crowded ? '[@media(max-height:520px)]:hidden' : ''}`}>
                                    <span className={`text-[11px] uppercase tracking-[0.25em] ${ink}`}>{lv.short}</span>
                                    {lv.power !== null && (
                                        <span className={`text-[10px] tracking-wider ${muted}`}>{scaleLabel(lv.power)}</span>
                                    )}
                                </span>
                            ) : (
                                <span className={`pointer-events-none whitespace-nowrap text-[10px] uppercase tracking-[0.2em] opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 ${muted}`}>
                                    {lv.short}
                                    {lv.power !== null && <span className="normal-case tracking-normal"> · {scaleLabel(lv.power)}</span>}
                                    {c && c.count > 0 && <span className="normal-case tracking-normal"> · {c.count}/{c.total}</span>}
                                </span>
                            )}
                        </button>
                    );
                })}
                {level && (
                    <p className={`mt-2 max-w-[10rem] text-[10px] leading-snug [@media(max-height:760px)]:hidden ${muted}`}>{level.what}</p>
                )}
            </nav>

            {/* Телефон: строка точек под верхними кнопками */}
            <div className="sm:hidden absolute top-[3.6rem] inset-x-0 z-[55] flex flex-col items-center gap-1 pointer-events-none" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                    {STAGES.map((i) => (
                        <span
                            key={i}
                            className={`block rounded-full transition-all duration-500 ${i === stage ? 'h-2 w-2' : 'h-1.5 w-1.5 opacity-50'}`}
                            style={{ background: visited[i] || i === stage ? LEVELS[i].tone : 'transparent', border: `1px solid ${LEVELS[i].tone}` }}
                        />
                    ))}
                </div>
                {level?.power !== null && level && (
                    <span className={`text-[10px] tracking-wider ${muted}`}>{scaleLabel(level.power)} · {level.what}</span>
                )}
            </div>
        </>
    );
}
