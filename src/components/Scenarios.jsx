import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { placeOfFactor } from '../data/locations';
import { SCENARIOS, SCENARIO_KINDS, scenarioById } from '../data/scenarios';
import { QualityToggle, SoundToggle } from './Sound';
import { placeOf as placeInPath } from '../lib/factorPlace';
import { LEVELS } from '../data/levels';
import { MAX_STAGE } from '../lib/stages';
import { ACHIEVEMENTS } from '../data/achievements';
import { CHALLENGES } from '../data/challenges';

/**
 * Все факторы пути по уровням. Без этого списка 142 фактора были разбросаны
 * по девяти сценам и тринадцати диорамам, и узнать, что ещё не тронуто,
 * можно было только обходом. Строка — переход к фактору.
 */
function FactorIndex({ reversed, onGo }) {
    const stage = useStore((s) => s.stage);
    const location = useStore((s) => s.location);
    const groups = React.useMemo(() => {
        const byStage = Array.from({ length: MAX_STAGE + 1 }, () => []);
        Object.keys(FACTORS_DATA).forEach((id) => {
            const place = placeInPath(id);
            if (place) byStage[place.stage].push({ id, place });
        });
        return byStage
            .map((items, i) => ({ stage: i, items }))
            .filter((g) => g.items.length);
    }, []);

    // «Удиви меня»: случайный нетронутый фактор где-нибудь в другом месте пути
    const surprise = () => {
        const pool = groups.flatMap((g) => g.items)
            .filter(({ id, place }) => !reversed[id] && !(place.stage === stage && (place.location ?? null) === (location ?? null)));
        if (!pool.length) return;
        onGo(pool[Math.floor(Math.random() * pool.length)].id);
    };

    return (
        <div className="flex flex-col gap-1.5">
            <button
                onClick={surprise}
                className="mb-1 rounded-full border border-amber-200/30 px-3 py-1.5 text-[10px] uppercase tracking-wider text-amber-100/85 hover:border-amber-200/70 hover:text-amber-50"
            >
                Удиви меня — случайный нетронутый фактор →
            </button>
            {groups.map((g) => {
                const done = g.items.filter((f) => reversed[f.id]).length;
                const level = LEVELS[g.stage];
                return (
                    <details key={g.stage} open={g.stage === stage} className="group rounded-lg">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-white/5">
                            <span className="flex items-center gap-2">
                                <span className="h-1.5 w-1.5 rounded-full" style={{ background: level.tone }} />
                                <span className="uppercase tracking-wider text-white/75">{level.short}</span>
                            </span>
                            <span className="text-[10px] text-white/40">{done}/{g.items.length}</span>
                        </summary>
                        <ul className="mt-1 flex flex-col gap-0.5 pl-3.5">
                            {g.items.map(({ id, place }) => {
                                const on = !!reversed[id];
                                const f = FACTORS_DATA[id];
                                return (
                                    <li key={id}>
                                        <button
                                            onClick={() => onGo(id)}
                                            className="flex w-full items-baseline justify-between gap-2 rounded px-1.5 py-0.5 text-left text-[11px] hover:bg-white/5"
                                        >
                                            <span className={on ? 'text-cyan-200/90' : 'text-white/65'}>
                                                {on ? f.reverseName : f.name}
                                                <span className="sr-only">{on ? ' — перевёрнут' : ''}</span>
                                            </span>
                                            {place.location && (
                                                <span className="shrink-0 text-[10px] text-white/30">{place.label.split(' · ')[0]}</span>
                                            )}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </details>
                );
            })}
        </div>
    );
}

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
/** Испытания: мир с условием и несколькими ходами. */
function ChallengeList({ onStart }) {
    const solved = useStore((s) => s.solved);
    const active = useStore((s) => s.challenge);
    const start = useStore((s) => s.startChallenge);
    return (
        <div className="flex flex-col gap-1">
            <p className="mb-1.5 text-[11px] leading-snug text-white/45">Мир в беде и несколько ходов. Измените его и проживите тысячу лет. Ваш собственный мир подождёт.</p>
            {CHALLENGES.map((c) => (
                <button
                    key={c.id}
                    onClick={() => { start(c.id); onStart(); }}
                    className={`!rounded-xl border px-3 py-2 text-left hover:border-amber-200/50 ${active === c.id ? 'border-amber-200/60' : 'border-white/10'}`}
                >
                    <span className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-white/90">
                            {solved[c.id] && <span aria-hidden="true" className="mr-1 text-emerald-300">✓</span>}
                            {c.title}
                            <span className="sr-only">{solved[c.id] ? ', решено' : ''}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-white/45">ходов: {c.moves}</span>
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-white/50">{c.text}</span>
                </button>
            ))}
        </div>
    );
}

/** Цели пути: полученные — ярко, с датой, остальные — приглушённо. */
function GoalList() {
    const achievements = useStore((s) => s.achievements);
    const visited = useStore((s) => s.visited);
    const locations = Object.keys(visited.locations).length;
    const stages = Object.keys(visited.stages).length;
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[11px] leading-snug text-white/45">
                Побывал: уровней <span className="text-white/75">{stages}/{MAX_STAGE + 1}</span> · локаций <span className="text-white/75">{locations}/13</span>
            </p>
            <ul className="flex flex-col gap-2">
                {ACHIEVEMENTS.map((a) => {
                    const at = achievements[a.id];
                    return (
                        <li key={a.id} className="flex items-start gap-2.5 text-xs leading-snug">
                            <span
                                aria-hidden="true"
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] ${at ? 'bg-emerald-300/90 text-black' : 'border border-white/20'}`}
                            >
                                {at ? '✓' : ''}
                            </span>
                            <span className="flex flex-col">
                                <span className={at ? 'text-white/90' : 'text-white/45'}>
                                    {a.title}
                                    <span className="sr-only">{at ? ' — получено' : ' — ещё нет'}</span>
                                </span>
                                <span className="text-[10px] text-white/35">{a.text}</span>
                            </span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export function ScenarioJournal({ light = false, hidden = false }) {
    const discovered = useStore((s) => s.discoveredScenarios);
    const hints = useStore((s) => s.hints);
    const reversed = useStore((s) => s.reversedFactors);
    const revealHint = useStore((s) => s.revealHint);
    const goToFactor = useStore((s) => s.goToFactor);
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState('worlds');
    const found = Object.keys(discovered).length;
    // Считаем только факторы, у которых есть место в пути: заготовки без
    // сцены в список не попадают и не должны портить счёт
    const placed = React.useMemo(() => Object.keys(FACTORS_DATA).filter((id) => placeInPath(id)), []);
    const flipped = placed.filter((id) => reversed[id]).length;
    const totalFactors = placed.length;
    const goals = useStore((s) => Object.keys(s.achievements).length);
    const solvedCount = useStore((s) => Object.keys(s.solved).length);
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
                <div className="pointer-events-auto w-80 max-w-[calc(100vw-2rem)] max-h-[60vh] overflow-y-auto rounded-2xl border border-white/15 bg-black/85 p-4 backdrop-blur-xl animate-fade-in">
                    {/* Две вкладки: миры-комбинации и все факторы пути */}
                    <div role="tablist" className="mb-3 grid grid-cols-4 !rounded-2xl border border-white/15 p-0.5 text-[11px]">
                        {[['worlds', 'Миры', `${found}/${SCENARIOS.length}`], ['trials', 'Испытания', `${solvedCount}/${CHALLENGES.length}`], ['factors', 'Факторы', `${flipped}/${totalFactors}`], ['goals', 'Цели', `${goals}/${ACHIEVEMENTS.length}`]].map(([id, label, tally]) => (
                            <button
                                key={id}
                                role="tab"
                                aria-selected={tab === id}
                                onClick={() => setTab(id)}
                                className={`!rounded-xl px-1 py-1 leading-tight transition-colors ${tab === id ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}
                            >
                                {label}
                                <span className="block text-[9px] tabular-nums opacity-60">{tally}</span>
                            </button>
                        ))}
                    </div>
                    {tab === 'factors' && <FactorIndex reversed={reversed} onGo={(id) => { setOpen(false); goToFactor(id); }} />}
                    {tab === 'goals' && <GoalList />}
                    {tab === 'trials' && <ChallengeList onStart={() => setOpen(false)} />}
                    {tab === 'worlds' && (
                    <>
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
                    </>
                    )}
                    {/* На телефоне кнопке качества нет места в верхней строке —
                        она здесь, прилипшей строкой внизу журнала */}
                    <div className="sticky -bottom-4 -mx-4 mt-4 flex items-center justify-between border-t border-white/10 bg-[#060606] px-4 py-3 sm:hidden">
                        <span className="text-[10px] uppercase tracking-wider text-white/40">Качество</span>
                        <QualityToggle compact />
                    </div>
                </div>
            )}
        </div>
    );
}
