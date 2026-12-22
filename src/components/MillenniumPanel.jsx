import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useEpoch } from '../lib/epoch';
import { YEARS } from '../lib/simulation';
import { sound } from '../lib/audio';
import { worldLink } from '../lib/deeplink';
import { FACTORS_DATA } from '../data/factors';
import { BEYOND } from '../data/effects';
import { ENDING_COUNT } from '../data/chronicle';
import { CHALLENGES, challengeById } from '../data/challenges';
import MillenniumCharts, { MillenniumTable } from './MillenniumCharts';

/** Лет в секунду при обычной скорости: тысячелетие — чуть больше полуминуты. */
const PACE = 34;
/** На событии время почти замирает, чтобы его успели прочитать. */
const READING = 2.2;

const KINDS = {
    good: { mark: '▲', color: '#5fd87a', name: 'к лучшему' },
    bad: { mark: '▼', color: '#ff8a80', name: 'к худшему' },
    turn: { mark: '◆', color: '#fbc65a', name: 'перелом' },
    end: { mark: '✕', color: '#ffffff', name: 'конец' },
};

/** Часы: двигают год и замедляются на событиях. */
function useClock(shifting) {
    const playing = useEpoch((s) => s.playing);
    useEffect(() => {
        if (!playing || shifting) return undefined;
        let frame = 0;
        let last = performance.now();
        let reading = 0;
        const tick = (now) => {
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            const { speed, advance } = useEpoch.getState();
            reading = Math.max(0, reading - dt * speed);
            const event = advance(dt * speed * (reading > 0 ? 4 : PACE));
            if (event) {
                reading = READING;
                if (event.kind === 'good') sound.toggle(false);
                else sound.toggle(true);
            }
            if (useEpoch.getState().playing) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [playing, shifting]);
}

/** Шкала тысячелетия с засечками событий. */
function Timeline({ run, year, finished }) {
    const seek = useEpoch((s) => s.seek);
    return (
        <div className="relative h-6">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/15">
                <div className="h-full rounded-full bg-white/80" style={{ width: `${(year / YEARS) * 100}%` }} />
            </div>
            {run.events.filter((e) => finished || e.year <= year).map((e) => (
                <span
                    key={`${e.year}${e.title}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 h-3 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{ left: `${(e.year / YEARS) * 100}%`, background: KINDS[e.kind].color }}
                />
            ))}
            <span
                className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-white shadow-[0_0_14px_rgba(200,220,255,0.7)]"
                style={{ left: `${(year / YEARS) * 100}%` }}
            />
            <input
                type="range"
                min="0"
                max={YEARS}
                step="1"
                value={Math.round(year)}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Год собранного мира"
                aria-valuetext={`Год ${Math.round(year)}`}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
        </div>
    );
}

function Chronicle({ run, year, finished }) {
    const seek = useEpoch((s) => s.seek);
    const past = useMemo(() => run.events.filter((e) => finished || e.year <= year).reverse(), [run, year, finished]);
    return (
        <ol className="flex flex-col gap-1">
            {past.length === 0 && <li className="text-xs text-white/40">История только начинается.</li>}
            {past.map((e) => (
                <li key={`${e.year}${e.title}`}>
                    <button onClick={() => seek(e.year)} className="flex w-full gap-2 !rounded-lg px-1.5 py-1.5 text-left hover:bg-white/5">
                        <span className="w-7 shrink-0 text-[11px] leading-4 text-white/45 tabular-nums">{e.year}</span>
                        <span className="min-w-0">
                            <span className="flex items-baseline gap-1.5 text-xs leading-4 text-white/90">
                                <span aria-hidden="true" className="text-[8px]" style={{ color: KINDS[e.kind].color }}>{KINDS[e.kind].mark}</span>
                                {e.title}
                                <span className="sr-only">, {KINDS[e.kind].name}</span>
                            </span>
                            <span className="block text-[11px] leading-snug text-white/50">{e.text}</span>
                        </span>
                    </button>
                </li>
            ))}
        </ol>
    );
}

/** Что решило судьбу: вклад каждого фактора — разница с миром без него. */
function Causes({ run }) {
    const goToFactor = useStore((s) => s.goToFactor);
    const top = run.influences.filter((x) => Math.abs(x.delta) >= 0.5).slice(0, 6);
    const max = Math.max(1, ...top.map((x) => Math.abs(x.delta)));
    const weak = run.influences.length - top.length;

    if (!run.ids.length) {
        return <p className="text-[11px] leading-snug text-white/55">Вы ничего не перевернули: так, по условной модели, живёт мир, каков он есть. Измените его — и история станет другой.</p>;
    }
    return (
        <div>
            <p className="mb-1.5 text-[11px] text-white/60">Что решило судьбу</p>
            <ul className="flex flex-col gap-0.5">
                {top.map(({ id, delta }) => (
                    <li key={id}>
                        <button
                            onClick={() => goToFactor(id)}
                            title="Перейти к фактору"
                            className="grid w-full grid-cols-[1fr_4.5rem_2rem] items-center gap-2 !rounded-md px-1.5 py-1 text-left text-[11px] text-white/80 hover:bg-white/5"
                        >
                            <span className="truncate">{FACTORS_DATA[id]?.reverseName ?? id}</span>
                            <span aria-hidden="true" className="relative h-2">
                                <span className="absolute inset-y-[-3px] left-1/2 w-px bg-white/25" />
                                <span
                                    className="absolute inset-y-0"
                                    style={{
                                        width: `${(Math.abs(delta) / max) * 48}%`,
                                        background: delta > 0 ? '#338ced' : '#eb6263',
                                        ...(delta > 0
                                            ? { left: 'calc(50% + 1px)', borderRadius: '0 4px 4px 0' }
                                            : { right: 'calc(50% + 1px)', borderRadius: '4px 0 0 4px' }),
                                    }}
                                />
                            </span>
                            <span className="text-right tabular-nums text-white/60">{delta > 0 ? '+' : '−'}{Math.abs(delta).toFixed(0)}</span>
                        </button>
                    </li>
                ))}
            </ul>
            <p className="mt-1.5 text-[10px] leading-snug text-white/40">
                Мир прожит заново без каждого фактора; число — насколько он стал лучше или хуже по стобалльной оценке.
                {weak > 0 && ` Ещё ${weak} почти ничего не изменили.`}
            </p>
            {run.beyond.slice(0, 2).map((id) => (
                <p key={id} className="mt-1.5 text-[10px] leading-snug text-white/50">
                    «{FACTORS_DATA[id].reverseName}» — вне счёта. {BEYOND[id]}.
                </p>
            ))}
        </div>
    );
}

/** Итог испытания: вышло или нет, что получилось и что дальше. */
function Verdict({ run, challenge }) {
    const solved = useStore((s) => s.solved);
    const close = useStore((s) => s.closeMillennium);
    const start = useStore((s) => s.startChallenge);
    const won = challenge.check(run.states);
    const next = CHALLENGES.find((c) => !solved[c.id] && c.id !== challenge.id);
    return (
        <div className={`rounded-xl border p-3 ${won ? 'border-emerald-300/40' : 'border-amber-200/40'}`} role="status">
            <p className="text-sm text-white">{won ? '✓ Испытание пройдено' : 'Пока не вышло'}</p>
            <p className="mt-1 text-[11px] leading-snug text-white/70">{challenge.result(run.states)}.</p>
            {!won && <p className="mt-1 text-[11px] leading-snug text-white/50">Нужно: {challenge.goal}.</p>}
            <div className="mt-2.5 flex flex-wrap gap-2">
                {!won && <button onClick={close} className="rounded-full bg-white px-3 py-1 text-[11px] text-black hover:bg-cyan-200">Изменить ходы</button>}
                {won && next && <button onClick={() => start(next.id)} className="rounded-full bg-white px-3 py-1 text-[11px] text-black hover:bg-cyan-200">Дальше: {next.title}</button>}
            </div>
        </div>
    );
}

function Finish({ run }) {
    const reversed = useStore((s) => s.reversedFactors);
    const seen = useStore((s) => Object.keys(s.endings).length);
    const guest = useStore((s) => s.guestWorld);
    const challenge = challengeById(useStore((s) => s.challenge));
    const [copied, setCopied] = useState(false);
    const share = async () => {
        const url = worldLink(reversed, true);
        const text = `Мой мир через тысячу лет: «${run.ending.title}». ${run.ending.text}`;
        try {
            if (navigator.share) {
                await navigator.share({ title: 'Конструктор реальности', text, url });
                return;
            }
            await navigator.clipboard.writeText(`${text}\n${url}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };
    return (
        <div className="flex flex-col gap-3 border-b border-white/10 pb-3">
            {challenge && <Verdict run={run} challenge={challenge} />}
            <p className="text-[13px] leading-snug text-white/85">{run.ending.text}</p>
            <Causes run={run} />
            <div className="flex items-center justify-between gap-2">
                <button onClick={share} className="rounded-full bg-white px-3.5 py-1.5 text-[11px] text-black hover:bg-cyan-200 transition-colors">
                    {copied ? 'Ссылка скопирована' : 'Поделиться судьбой'}
                </button>
                {!guest && <span className="text-[10px] text-white/45">Концовок: {seen} из {ENDING_COUNT}</span>}
            </div>
        </div>
    );
}

export default function MillenniumPanel({ shifting }) {
    const reversed = useStore((s) => s.reversedFactors);
    const close = useStore((s) => s.closeMillennium);
    const sawEnding = useStore((s) => s.sawEnding);
    const run = useEpoch((s) => s.run);
    const year = useEpoch((s) => s.year);
    const guest = useStore((s) => s.guestWorld);
    const playing = useEpoch((s) => s.playing);
    const speed = useEpoch((s) => s.speed);
    const finished = useEpoch((s) => s.finished);
    const { start, stop, toggle, setSpeed } = useEpoch.getState();

    // Мир проживается заново, если его изменили: сюда могли вернуться из фактора
    useEffect(() => {
        start(Object.keys(reversed).filter((id) => reversed[id]).sort());
        return stop;
    }, [reversed, start, stop]);

    useClock(shifting);

    useEffect(() => {
        if (!finished || !run) return;
        sawEnding(run.ending.id);
        const state = useStore.getState();
        const challenge = challengeById(state.challenge);
        if (challenge?.check(run.states)) state.solveChallenge(challenge.id);
    }, [finished, run, sawEnding]);

    // Пробел — пауза, стрелки вбок — листать годы. Перехватываем раньше
    // общего обработчика: там пробел — это «следующий слой»
    useEffect(() => {
        const onKey = (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const tag = e.target?.tagName;
            if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'SUMMARY') toggle();
            else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tag !== 'INPUT') {
                useEpoch.getState().seek(Math.round(useEpoch.getState().year) + (e.key === 'ArrowRight' ? 10 : -10));
            } else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [toggle]);

    if (!run) return null;
    const atEnd = finished && year >= YEARS;
    const now = run.events.filter((e) => e.year <= year).pop();
    const tone = KINDS[run.ending.tone];

    return (
        <section
            aria-label="Тысяча лет собранного мира"
            className={`pointer-events-none absolute inset-0 z-50 transition-opacity duration-500 ${shifting ? 'opacity-0' : 'opacity-100'}`}
        >
            {/* Звёзды просвечивали сквозь мелкий текст: колонки стоят на тени */}
            <div className="absolute inset-y-0 left-0 hidden w-80 bg-gradient-to-r from-black/85 via-black/60 to-transparent lg:block" />
            <div className="absolute inset-y-0 right-0 hidden w-80 bg-gradient-to-l from-black/85 via-black/60 to-transparent lg:block" />
            <div className="absolute inset-x-0 bottom-0 hidden h-36 bg-gradient-to-t from-black/90 to-transparent lg:block" />

            {/* Концовка — титром над планетой */}
            {atEnd && (
                <div className={`absolute inset-x-4 text-center animate-rise-in lg:inset-x-80 lg:top-12 ${guest ? 'top-[8rem]' : 'top-[5rem]'}`} aria-live="polite">
                    <p className="text-[11px] text-white/60"><span aria-hidden="true" style={{ color: tone.color }}>{tone.mark}</span> Через тысячу лет</p>
                    <h2 className="mt-1 text-2xl font-light text-white lg:text-4xl" style={{ textShadow: '0 0 30px #000, 0 2px 8px #000', textWrap: 'balance' }}>{run.ending.title}</h2>
                </div>
            )}

            {/* Десктоп: летопись слева, графики справа */}
            <div className="pointer-events-auto absolute bottom-32 left-5 top-[19.5rem] hidden w-64 flex-col gap-3 overflow-y-auto pr-1 lg:flex [@media(max-height:760px)]:top-56">
                {finished && <Finish run={run} />}
                <Chronicle run={run} year={year} finished={finished} />
                {finished && <MillenniumTable states={run.states} />}
            </div>
            <div className={`pointer-events-auto absolute right-5 hidden w-60 lg:block ${guest ? 'top-28' : 'top-20'}`}>
                <MillenniumCharts states={run.states} year={year} />
            </div>

            <div className="pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-[52dvh] flex-col gap-2 border-t border-white/10 bg-black/75 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md lg:border-0 lg:bg-transparent lg:px-5 lg:pb-5 lg:backdrop-blur-none">
                <div className="flex items-center gap-3 lg:gap-5">
                    <button
                        onClick={toggle}
                        aria-label={playing ? 'Пауза' : 'Продолжить'}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-cyan-200 transition-colors"
                    >
                        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                            {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}
                        </svg>
                    </button>
                    <p className="w-[4.6rem] shrink-0 leading-none">
                        <span className="block text-[10px] text-white/50">год</span>
                        <span className="text-3xl font-light tabular-nums text-white">{Math.round(year)}</span>
                    </p>
                    <p key={now ? now.year + now.title : 'dawn'} className="min-w-0 flex-1 animate-fade-in text-xs leading-snug text-white/65 lg:text-center lg:text-sm">
                        {now ? (
                            <>
                                <span aria-hidden="true" className="mr-1.5 text-[9px]" style={{ color: KINDS[now.kind].color }}>{KINDS[now.kind].mark}</span>
                                <span className="text-white/95">{now.title}.</span> <span className="hidden sm:inline">{now.text}</span>
                            </>
                        ) : 'Мир отпущен. Время пошло.'}
                    </p>
                    <button
                        onClick={() => setSpeed(speed === 1 ? 3 : 1)}
                        aria-pressed={speed === 3}
                        aria-label="Ускорить втрое"
                        className={`h-8 shrink-0 rounded-full border px-3 text-[11px] transition-colors ${speed === 3 ? 'border-white bg-white text-black' : 'border-white/25 text-white/70 hover:text-white'}`}
                    >
                        ×3
                    </button>
                    <button onClick={close} className="h-8 shrink-0 rounded-full border border-white/25 px-3 text-[11px] text-white/70 transition-colors hover:bg-white hover:text-black">
                        К итогу
                    </button>
                </div>
                <Timeline run={run} year={year} finished={finished} />
                <p className="hidden text-center text-[10px] text-white/35 lg:block">Игровая модель, не прогноз: климат считается по реальным зависимостям, общество — условно</p>

                {/* Телефон: графики и летопись под шкалой, с прокруткой */}
                <div className="flex min-h-0 flex-col gap-3 overflow-y-auto lg:hidden">
                    {finished && <Finish run={run} />}
                    <MillenniumCharts states={run.states} year={year} />
                    <Chronicle run={run} year={year} finished={finished} />
                    {finished && <MillenniumTable states={run.states} />}
                    <p className="text-[10px] text-white/40">Игровая модель, не прогноз: климат считается по реальным зависимостям, общество — условно.</p>
                </div>
            </div>
        </section>
    );
}
