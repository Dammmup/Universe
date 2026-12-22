import React, { useId, useMemo, useState } from 'react';
import { baselineStates, co2Of, seaLevel, YEARS } from '../lib/simulation';
import { METRICS, people, signed } from '../lib/metrics';

/**
 * Четыре показателя мира малыми графиками с общей осью лет.
 *
 * Линия пишется вместе с историей: правее текущего года пусто, пока туда не
 * дошли часы. Пунктир — тот же мир, если бы в нём ничего не перевернули.
 * Наведение показывает значения года сразу на всех графиках.
 */

const W = 240;
const H = 56;
const SERIES = '#338ced';
const REFERENCE = 'rgba(255,255,255,0.45)';

function useGeometry(metric, states) {
    return useMemo(() => {
        const base = baselineStates();
        const pick = [];
        for (let y = 0; y <= YEARS; y += 5) pick.push(y);
        const own = pick.map((y) => metric.of(states[y]));
        const ref = pick.map((y) => metric.of(base[y]));
        let lo = Math.min(...own, ...ref) - metric.pad;
        const hi = Math.ceil(Math.max(...own, ...ref) + metric.pad);
        lo = Math.floor(metric.floor !== undefined ? Math.max(metric.floor, lo) : lo);
        const y = (v) => H - ((v - lo) / (hi - lo)) * H;
        const path = (values) => values.map((v, i) => `${i ? 'L' : 'M'}${((pick[i] / YEARS) * W).toFixed(1)} ${y(v).toFixed(1)}`).join('');
        return { own: path(own), ref: path(ref), lo, hi };
    }, [metric, states]);
}

function Chart({ metric, states, year, hover, onHover, lastRow }) {
    const { own, ref, lo, hi } = useGeometry(metric, states);
    const clip = useId();
    const at = Math.min(YEARS, Math.round(hover ?? year));
    const value = metric.of(states[at]);
    const reference = metric.of(baselineStates()[at]);
    const x = (at / YEARS) * W;

    const move = (e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const y = ((e.clientX - box.left) / box.width) * YEARS;
        // Будущее ещё не прожито — заглянуть в него графиком нельзя
        onHover(Math.max(0, Math.min(year, y)));
    };

    return (
        <figure className="m-0" aria-label={`${metric.title}: ${metric.show(value)} в году ${at}`}>
            <figcaption className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-white/60">{metric.title}</span>
                <span className="text-sm font-semibold text-white">{metric.show(value)}</span>
            </figcaption>
            <div className="mt-1 flex gap-1.5">
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    preserveAspectRatio="none"
                    className="h-9 lg:h-12 min-w-0 flex-1 touch-none overflow-visible"
                    onPointerMove={move}
                    onPointerLeave={() => onHover(null)}
                    aria-hidden="true"
                >
                    <clipPath id={clip}><rect x="-2" y="-6" width={(year / YEARS) * W + 2} height={H + 12} /></clipPath>
                    {[0, H].map((y) => <line key={y} x1="0" x2={W} y1={y} y2={y} stroke="rgba(255,255,255,0.12)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
                    <path d={ref} fill="none" stroke={REFERENCE} strokeWidth="1.5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    <path d={own} fill="none" stroke={SERIES} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" clipPath={`url(#${clip})`} />
                    <line x1={x} x2={x} y1="0" y2={H} stroke="rgba(255,255,255,0.55)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    <rect width={W} height={H} fill="transparent" />
                </svg>
                <span className="flex w-6 flex-col justify-between text-[9px] leading-none text-white/40 tabular-nums">
                    <span>{metric.tick(hi)}</span>
                    <span>{metric.tick(lo)}</span>
                </span>
            </div>
            {hover !== null && (
                <p className="mt-0.5 text-[10px] text-white/45">год {at} · без изменений {metric.show(reference)}</p>
            )}
            {lastRow && hover === null && (
                <p className="mt-0.5 mr-7 hidden justify-between text-[9px] text-white/40 tabular-nums lg:flex"><span>0</span><span>500</span><span>1000</span></p>
            )}
        </figure>
    );
}

export default function MillenniumCharts({ states, year }) {
    const [hover, setHover] = useState(null);
    return (
        <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 lg:grid-cols-1 lg:gap-y-4">
                {METRICS.map((m, i) => (
                    <Chart key={m.id} metric={m} states={states} year={year} hover={hover} onHover={setHover} lastRow={i === METRICS.length - 1} />
                ))}
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-white/55">
                <span className="flex items-center gap-1.5"><svg width="16" height="4" aria-hidden="true"><line x1="0" x2="16" y1="2" y2="2" stroke={SERIES} strokeWidth="2" /></svg>ваш мир</span>
                <span className="flex items-center gap-1.5"><svg width="16" height="4" aria-hidden="true"><line x1="0" x2="16" y1="2" y2="2" stroke={REFERENCE} strokeWidth="1.5" strokeDasharray="5 3" /></svg>без изменений</span>
            </p>
        </div>
    );
}

/** Те же данные таблицей: для диктора и для тех, кому числа ближе линий. */
export function MillenniumTable({ states }) {
    const rows = [];
    for (let y = 0; y <= YEARS; y += 100) rows.push(states[y]);
    return (
        <details className="text-[10px] text-white/60">
            <summary className="cursor-pointer py-1 text-[11px] text-white/50 hover:text-white">Числа по векам</summary>
            <div className="overflow-x-auto">
                <table className="w-full text-right tabular-nums">
                    <thead>
                        <tr className="text-white/40">
                            <th className="py-1 text-left font-normal">Год</th>
                            <th className="px-1 font-normal">°C</th>
                            <th className="px-1 font-normal">CO₂</th>
                            <th className="px-1 font-normal">Море, м</th>
                            <th className="px-1 font-normal">Жизнь</th>
                            <th className="font-normal">Люди</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((s) => (
                            <tr key={s.year} className="border-t border-white/5">
                                <th scope="row" className="py-1 text-left font-normal text-white/80">{s.year}</th>
                                <td className="px-1">{signed(s.temp)}</td>
                                <td className="px-1">{Math.round(co2Of(s))}</td>
                                <td className="px-1">{signed(seaLevel(s), 0)}</td>
                                <td className="px-1">{METRICS[2].show(METRICS[2].of(s))}</td>
                                <td className="whitespace-nowrap">{people(s.pop)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}
