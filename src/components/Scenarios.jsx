import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { placeOfFactor } from '../data/locations';
import { SCENARIOS, SCENARIO_KINDS, scenarioById } from '../data/scenarios';
import { QualityToggle, SoundToggle } from './Sound';

const placeOf = (factorId) => placeOfFactor(factorId)?.title ?? null;

/**
 * Окно сложившегося мира. Появляется поверх всего, когда перевёрнутые факторы
 * совпали с одним из сценариев (data/scenarios.js). Несколько сценариев за
 * одно переключение показываются по очереди.
 */
export function ScenarioModal() {
    const queue = useStore((s) => s.scenarioQueue);
    const dismiss = useStore((s) => s.dismissScenario);
    const total = SCENARIOS.length;
    const found = useStore((s) => Object.keys(s.discoveredScenarios).length);
    const scenario = scenarioById(queue[0]);
    const continueRef = useRef(null);
    useEffect(() => {
        if (scenario) continueRef.current?.focus({ preventScroll: true });
    }, [scenario]);

    useEffect(() => {
        if (!scenario) return undefined;
        const onKey = (e) => {
            // Enter на кнопке нажмёт её сама — второй dismiss пропустил бы
            // следующий мир в очереди
            if (e.key === 'Enter' && e.target?.tagName === 'BUTTON') return;
            if (e.key === 'Escape' || e.key === 'Enter') dismiss();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [scenario, dismiss]);

    if (!scenario) return null;
    const kind = SCENARIO_KINDS[scenario.kind];

    return (
        <div className="absolute inset-0 z-[120] flex items-center justify-center p-4 pointer-events-auto">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in" onClick={dismiss} />
            <div
                key={scenario.id}
                className="relative w-full max-w-xl overflow-hidden rounded-3xl border bg-[#06070b]/95 px-6 py-8 sm:px-10 sm:py-10 text-center animate-rise-in"
                style={{ borderColor: `${kind.accent}55`, boxShadow: `0 0 90px ${kind.glow}` }}
                role="dialog"
                aria-modal="true"
                aria-label={scenario.title}
            >
                <div
                    className="pointer-events-none absolute left-1/2 -top-40 h-72 w-72 -translate-x-1/2 rounded-full blur-3xl opacity-50"
                    style={{ background: kind.accent }}
                />
                <p className="relative text-[10px] sm:text-[11px] uppercase tracking-[0.4em] mb-4" style={{ color: kind.accent }}>
                    {kind.kicker}
                </p>
                <h2 className="relative text-3xl sm:text-4xl font-light tracking-wide text-white mb-5">
                    {scenario.title}
                </h2>
                <p className="relative text-[15px] leading-relaxed text-white/80 mb-7">
                    {scenario.text}
                </p>

                <div className="relative flex flex-wrap justify-center gap-2 mb-8">
                    {scenario.factors.map((id) => (
                        <span key={id} className="rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-[11px] uppercase tracking-wider text-white/70">
                            {FACTORS_DATA[id]?.reverseName ?? id}
                            {placeOf(id) && <span className="text-white/35 normal-case tracking-normal"> · {placeOf(id)}</span>}
                        </span>
                    ))}
                </div>

                <div className="relative flex flex-col sm:flex-row items-center justify-center gap-4">
                    <button
                        ref={continueRef}
                        onClick={dismiss}
                        className="rounded-full px-7 py-2.5 text-xs uppercase tracking-[0.25em] text-black font-semibold transition-transform hover:scale-105"
                        style={{ background: kind.accent }}
                    >
                        {queue.length > 1 ? 'Дальше' : 'Продолжить'}
                    </button>
                    <span className="text-[11px] text-white/40 tracking-wider">
                        Открыто миров: {found} из {total}
                    </span>
                </div>
            </div>
        </div>
    );
}

/**
 * Журнал миров: сколько комбинаций уже сложилось и сколько ещё скрыто.
 * Неоткрытые показывают только число нужных факторов — цель, но не ответ.
 */
export function ScenarioJournal({ light = false, hidden = false }) {
    const discovered = useStore((s) => s.discoveredScenarios);
    const hints = useStore((s) => s.hints);
    const reversed = useStore((s) => s.reversedFactors);
    const revealHint = useStore((s) => s.revealHint);
    const goToFactor = useStore((s) => s.goToFactor);
    const [open, setOpen] = useState(false);
    const found = Object.keys(discovered).length;
    const used = Object.values(hints).reduce((n, list) => n + list.length, 0);
    const spare = Math.max(0, 1 + found - used);

    if (hidden) return null;

    const chip = light
        ? 'border-slate-300 bg-white/75 text-slate-600 hover:text-slate-950'
        : 'border-white/20 bg-black/50 text-white/60 hover:text-white';

    return (
        <div className="absolute top-4 right-4 z-[70] flex flex-col items-end gap-2 pointer-events-none">
            <div className="flex items-center gap-2">
            <QualityToggle light={light} />
            <SoundToggle light={light} />
            <button
                onClick={() => setOpen((v) => !v)}
                className={`pointer-events-auto rounded-full border px-3.5 py-1.5 text-[10px] sm:text-[11px] uppercase tracking-[0.25em] backdrop-blur-md transition-colors ${chip}`}
            >
                Миры {found}/{SCENARIOS.length}
            </button>
            </div>
            {open && (
                <div className="pointer-events-auto w-72 max-w-[calc(100vw-2rem)] max-h-[60vh] overflow-y-auto rounded-2xl border border-white/15 bg-black/85 p-4 backdrop-blur-xl animate-fade-in">
                    <p className="text-[10px] uppercase tracking-[0.35em] text-white/40 mb-1">
                        Комбинации факторов
                    </p>
                    {/* Подсказка раскрывает один фактор скрытого мира; новые
                        даются за каждый открытый мир */}
                    <p className="text-[11px] text-white/45 mb-3 leading-snug">
                        Подсказок: <span className="text-amber-200/80">{spare}</span> · каждый открытый мир даёт ещё одну
                    </p>
                    <ul className="flex flex-col gap-2">
                        {SCENARIOS.map((s) => {
                            const kind = SCENARIO_KINDS[s.kind];
                            const isFound = !!discovered[s.id];
                            return (
                                <li key={s.id} className="flex items-start gap-2.5 text-xs leading-snug">
                                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: isFound ? kind.accent : 'rgba(255,255,255,0.2)' }} />
                                    {isFound ? (
                                        <span className="text-white/85">{s.title}</span>
                                    ) : (
                                        <span className="flex flex-col gap-1">
                                            <span className="text-white/35">??? · нужно факторов: {s.factors.length}</span>
                                            {(hints[s.id] ?? []).length > 0 && (
                                                <span className="flex flex-wrap gap-1">
                                                    {hints[s.id].map((id) => (
                                                        <button
                                                            key={id}
                                                            onClick={() => { setOpen(false); goToFactor(id); }}
                                                            className={`rounded-full border px-2 py-0.5 text-[10px] ${reversed[id]
                                                                ? 'border-cyan-300/40 text-cyan-200/80'
                                                                : 'border-amber-200/30 text-amber-100/80 hover:border-amber-200/70'}`}
                                                            title="Перейти к фактору"
                                                        >
                                                            {FACTORS_DATA[id]?.reverseName ?? id}{placeOf(id) ? ` · ${placeOf(id)}` : ''} →
                                                        </button>
                                                    ))}
                                                </span>
                                            )}
                                            {spare > 0 && (hints[s.id] ?? []).length < s.factors.length - 1 && (
                                                <button onClick={() => revealHint(s.id)} className="self-start text-[10px] uppercase tracking-wider text-amber-200/60 hover:text-amber-100">
                                                    Подсказка
                                                </button>
                                            )}
                                        </span>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}
