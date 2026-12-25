import React, { useEffect, useRef, useState } from 'react';
import { useEpoch } from '../lib/epoch';
import { stripeColor } from '../lib/epochPlan';
import { signed } from '../lib/metrics';
import { YEARS } from '../lib/simulation';

const css = (temp) => `rgb(${stripeColor(temp).join(' ')})`;
/** Все годы одной строкой точек: растягивает её уже браузер. */
function paint(canvas, states) {
    const pen = canvas.getContext('2d'); const row = pen.createImageData(YEARS, 1);
    for (let y = 0; y < YEARS; y += 1) { const [r, g, b] = stripeColor(states[y].temp); row.data.set([r, g, b, 255], y * 4); }
    pen.putImageData(row, 0, 0);
}

/**
 * Шкала тысячелетия: по полосе на год, цвет — температура этого года. Мир
 * оставляет след, по которому видно всю его историю разом. Непрожитое пусто:
 * заглянуть вперёд нельзя. Над полосами — события, наведение показывает год.
 */
export default function EpochStripes({ run, year, finished, kinds }) {
    const seek = useEpoch((s) => s.seek);
    const canvas = useRef(); const [over, setOver] = useState(null);
    useEffect(() => { paint(canvas.current, run.states); }, [run]);
    const share = (y) => `${(y / YEARS) * 100}%`;
    const lived = finished ? YEARS : year;
    const peek = (e) => {
        const box = e.currentTarget.getBoundingClientRect(); const y = Math.round(((e.clientX - box.left) / box.width) * YEARS);
        setOver(e.pointerType === 'mouse' && y >= 0 && y <= lived ? y : null);
    };
    return (
        <div>
            <div className="relative h-10 select-none" onPointerMove={peek} onPointerLeave={() => setOver(null)}>
                {run.events.filter((e) => finished || e.year <= year).map((e) => (
                    <span
                        key={`${e.year}${e.title}`}
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 -translate-x-1/2 text-[8px] leading-[10px] transition-opacity"
                        style={{ left: share(e.year), color: kinds[e.kind].color, opacity: e.year <= year ? 1 : 0.45 }}
                    >
                        {kinds[e.kind].mark}
                    </span>
                ))}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 top-3 overflow-hidden rounded-[4px] bg-white/[0.07] ring-1 ring-inset ring-white/10">
                    {/* Тот же след дважды: прожитое до текущего года — в полную силу, дальше — бледнее */}
                    <canvas ref={canvas} width={YEARS} height={1} className="absolute inset-0 h-full w-full [image-rendering:pixelated]" style={{ clipPath: `inset(0 ${100 - (lived / YEARS) * 100}% 0 0)` }} />
                    {finished && year < YEARS && <span className="absolute inset-y-0 right-0 bg-black/60" style={{ left: share(year) }} />}
                </div>
                <span className="pointer-events-none absolute bottom-[-4px] top-[7px] w-[2px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(220,235,255,0.9),0_0_0_1.5px_rgba(0,0,0,0.75)]" style={{ left: share(year) }}>
                    <span className="absolute left-1/2 top-[-3px] h-[9px] w-[9px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.75)]" />
                </span>
                {over !== null && (
                    <span className="pointer-events-none absolute bottom-[calc(100%+4px)] z-10 whitespace-nowrap rounded-md border border-white/15 bg-black/85 px-2 py-1 text-[11px] text-white/70" style={{ left: share(over), transform: `translateX(-${(over / YEARS) * 100}%)` }}>
                        <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-[2px]" style={{ background: css(run.states[over].temp) }} />
                        год {over} · <span className="text-white">{signed(run.states[over].temp)} °C</span>
                    </span>
                )}
                <input
                    type="range"
                    min="0"
                    max={YEARS}
                    step="1"
                    value={Math.round(year)}
                    onChange={(e) => seek(Number(e.target.value))}
                    aria-label="Год собранного мира"
                    aria-valuetext={`Год ${Math.round(year)}, ${signed(run.states[Math.round(year)].temp)} °C`}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
            </div>
            <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10px] text-white/45">
                <span className="hidden sm:inline">Полоса — один год</span>
                {[['холоднее', -2.7], ['как сегодня', 1.3], ['теплее', 5.3]].map(([name, t]) => (
                    <span key={name} className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-2 w-3 rounded-[2px] ring-1 ring-inset ring-white/15" style={{ background: css(t) }} />{name}</span>
                ))}
            </p>
        </div>
    );
}
