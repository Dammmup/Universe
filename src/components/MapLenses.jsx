import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { withEchoes } from '../data/consequences';
import { lensFrame, lensImage, lensLayout } from '../data/lensPlan';
import { locationsForStage } from '../data/locations';
import { mapAnchors } from '../lib/mapAnchors';
import { STAGE } from '../lib/stages';

/** Сколько держится один снимок, если в месте изменено несколько факторов. */
const BEAT = 3600;
/** Дуга насечки: четверть круга с просветом. */
const NOTCH = (i, r) => {
    const from = (i * Math.PI) / 2 - Math.PI / 2 + 0.11; const to = from + Math.PI / 2 - 0.22;
    const at = (a) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
    return `M${at(from)}A${r} ${r} 0 0 1 ${at(to)}`;
};

function useScreen() {
    const [size, setSize] = useState(() => [window.innerWidth, window.innerHeight]);
    useEffect(() => {
        const onResize = () => setSize([window.innerWidth, window.innerHeight]);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return size;
}

/**
 * Окно места: снимок самой диорамы под стеклом, четыре насечки факторов и имя.
 * Что в месте изменено — видно прямо в окне, ещё до того, как туда нырнёшь.
 */
function Lens({ place, slot, size, room, brief, order, on, own, beat, held, dive, hidden, center, onHold, onEnter }) {
    const count = place.factors.filter((id) => own[id]).length;
    const frame = lensFrame(place.factors, on, beat);
    const caption = (
        <span
            className={`pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-col items-center text-center leading-tight ${slot.out > 0 ? 'top-full pt-2' : 'bottom-full pb-2'}`}
            style={{ width: room, textShadow: '0 0 8px #000, 0 0 3px #000, 0 1px 2px #000' }}
        >
            <span className={`whitespace-nowrap uppercase text-white ${brief ? 'text-[10px] tracking-[0.1em]' : room < 110 ? 'text-[11px] tracking-[0.08em]' : 'text-[12px] tracking-[0.18em]'}`}>{place.title}</span>
            {!brief && (
                <span className="mt-0.5 text-balance text-[10px] text-white/60" style={count ? { color: place.accent } : undefined}>
                    {count ? `изменено ${count} из ${place.factors.length}` : place.place}
                </span>
            )}
        </span>
    );
    // Нырок: окно растёт на весь кадр и тает, а за ним уже горит вуаль
    const away = dive ? `translate(${center[0] - slot.x}px, ${center[1] - slot.y}px) scale(${(Math.max(...center) * 2.6) / size})` : 'none';

    return (
        <div
            className="absolute animate-lens-in"
            style={{ left: slot.x - size / 2, top: slot.y - size / 2, width: size, height: size, zIndex: dive ? 5 : held ? 2 : 1, animationDelay: `${120 + order * 70}ms` }}
        >
            <button
                type="button"
                data-swipe
                onClick={() => onEnter(place.id)}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHold(place.id); }}
                onPointerLeave={() => onHold(null)}
                onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) onHold(place.id); }}
                onBlur={() => onHold(null)}
                tabIndex={hidden ? -1 : 0}
                aria-label={`${place.title}, ${place.place}${count ? `, изменено ${count} из ${place.factors.length}` : ''}`}
                className={`group relative block h-full w-full touch-none !rounded-full ${hidden && !dive ? 'pointer-events-none opacity-0' : 'pointer-events-auto'} ${dive ? 'pointer-events-none opacity-0 [transition:transform_800ms_cubic-bezier(0.55,0,0.9,0.5),opacity_260ms_linear_560ms]' : '[transition:transform_350ms_cubic-bezier(0.2,0.8,0.2,1),opacity_300ms]'} ${held && !dive ? 'scale-[1.09]' : ''}`}
                style={dive ? { transform: away } : undefined}
            >
                <span className="absolute inset-0 overflow-hidden rounded-full bg-black" style={{ boxShadow: `0 10px 34px rgba(0,0,0,0.65), 0 0 ${held ? 34 : 18}px ${place.accent}${held ? '66' : '26'}` }}>
                    {[0, 1, 2, 3, 4].map((i) => (
                        <span
                            key={i}
                            aria-hidden="true"
                            className={`absolute inset-[-5%] transition-[opacity,transform] duration-[900ms] ease-out ${held ? 'scale-110' : 'scale-100'} ${i === 0 || i === frame ? 'opacity-100' : 'opacity-0'}`}
                            style={{ backgroundImage: i === 0 || on[place.factors[i - 1]] ? `url(${lensImage(place.id)})` : undefined, backgroundSize: '500% 100%', backgroundPosition: `${i * 25}% 0` }}
                        />
                    ))}
                    {/* Стекло: тёмный толстый край, блик софтбокса и рефлекс снизу */}
                    <span aria-hidden="true" className="lens-glass absolute inset-0 rounded-full" />
                </span>
                <svg aria-hidden="true" viewBox="-60 -60 120 120" className="absolute inset-[-10%] h-[120%] w-[120%] overflow-visible">
                    {place.factors.map((id, i) => (
                        <path
                            key={id}
                            d={NOTCH(i, 55.5)}
                            fill="none"
                            strokeLinecap="round"
                            className="transition-all duration-500"
                            stroke={own[id] || on[id] ? place.accent : '#ffffff'}
                            // Тусклая цветная насечка — эхо: место изменилось из-за другого
                            strokeOpacity={own[id] ? 1 : on[id] ? 0.55 : held ? 0.6 : 0.34}
                            strokeWidth={own[id] ? 3.4 : 1.3}
                            style={own[id] ? { filter: `drop-shadow(0 0 4px ${place.accent})` } : undefined}
                        />
                    ))}
                </svg>
                {!dive && caption}
            </button>
        </div>
    );
}

/**
 * Карта «Природы» и «Общества»: вокруг глобуса — окна в места, от каждого
 * тянется линия к его точке на Земле. Точки считает сцена (MapPins).
 */
export default function MapLenses({ stage }) {
    const own = useStore((s) => s.reversedFactors);
    const enterLocation = useStore((s) => s.enterLocation);
    const target = useStore((s) => (s.shift?.commit?.type === 'location' ? s.shift.commit.id : null));
    const covered = useStore((s) => !!s.shift || !!s.activeFactorId || s.scenarioQueue.length > 0);
    const calm = useStore((s) => s.calm);
    const on = useMemo(() => withEchoes(own), [own]);
    const places = locationsForStage(stage);
    const [w, h] = useScreen();
    const kind = stage === STAGE.SOCIETY ? 'society' : 'nature';
    const plan = useMemo(() => lensLayout(kind, w, h), [kind, w, h]);
    const [held, setHeld] = useState(null);
    const [beat, setBeat] = useState(0);
    const lines = useRef({}); const dots = useRef({});

    const hold = useCallback((id) => { mapAnchors.held = id; setHeld(id); }, []);
    // Точку на глобусе тоже можно навести: тогда откликается её окно
    useEffect(() => {
        mapAnchors.notify = setHeld;
        return () => { mapAnchors.notify = null; mapAnchors.held = null; };
    }, []);

    const several = places.some((p) => p.factors.filter((id) => on[id]).length > 1);
    useEffect(() => {
        if (!several) return undefined;
        const timer = setInterval(() => setBeat((b) => b + 1), BEAT);
        return () => clearInterval(timer);
    }, [several]);

    // Линии рисуются вслед за кадром сцены, мимо React
    useLayoutEffect(() => {
        const draw = () => {
            const { at, disc } = mapAnchors;
            places.forEach(({ id }) => {
                const line = lines.current[id]; const dot = dots.current[id]; const slot = plan.slots[id]; const p = at[id];
                if (!line || !dot || !slot) return;
                if (!p) { line.style.opacity = 0; dot.style.opacity = 0; return; }
                let { x, y } = p;
                // Место за горизонтом: линия кончается у края диска
                const over = p.face <= 0;
                if (over) {
                    const d = Math.hypot(x - disc.x, y - disc.y) || 1;
                    x = disc.x + ((x - disc.x) / d) * disc.r * 1.012; y = disc.y + ((y - disc.y) / d) * disc.r * 1.012;
                }
                // Линия выходит из земли отвесно и сворачивает к окну
                const nx = (x - disc.x) / disc.r; const ny = (y - disc.y) / disc.r;
                const long = Math.hypot(slot.x - x, slot.y - y);
                const lift = long * (over ? 0.12 : 0.26);
                const cx = x + nx * lift; const cy = y + ny * lift;
                const a = Math.atan2(cy - slot.y, cx - slot.x); const rim = plan.size * 0.56;
                line.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${(slot.x + Math.cos(a) * rim).toFixed(1)} ${(slot.y + Math.sin(a) * rim).toFixed(1)}`);
                line.setAttribute('stroke-dasharray', over ? '2 5' : 'none');
                line.style.opacity = over ? 0.4 : 1;
                dot.setAttribute('cx', x); dot.setAttribute('cy', y); dot.style.opacity = over ? 0 : 1;
            });
        };
        mapAnchors.draw = draw; draw();
        return () => { if (mapAnchors.draw === draw) mapAnchors.draw = null; };
    }, [places, plan]);

    const quiet = covered;
    return (
        <nav aria-label="Места на карте" className="pointer-events-none absolute inset-0 z-40 overflow-hidden" data-ui>
            <svg aria-hidden="true" className={`absolute inset-0 h-full w-full animate-lens-lines transition-opacity duration-300 ${quiet ? '!opacity-0' : ''}`}>
                {places.map((p) => (
                    <g key={p.id} className="transition-opacity duration-300" opacity={held && held !== p.id ? 0.35 : 1}>
                        <path ref={(el) => { lines.current[p.id] = el; }} fill="none" stroke={p.accent} strokeOpacity={held === p.id ? 1 : 0.62} strokeWidth={held === p.id ? 1.8 : 1.1} />
                        <circle ref={(el) => { dots.current[p.id] = el; }} r={held === p.id ? 3.6 : 2.6} fill={p.accent} />
                    </g>
                ))}
            </svg>
            {places.map((p, i) => plan.slots[p.id] && (
                <Lens
                    key={p.id}
                    place={p}
                    slot={plan.slots[p.id]}
                    size={plan.size}
                    room={plan.room}
                    brief={plan.brief}
                    order={i}
                    on={on}
                    own={own}
                    beat={beat}
                    held={held === p.id}
                    dive={target === p.id && !calm}
                    hidden={quiet}
                    center={[w / 2, h / 2]}
                    onHold={hold}
                    onEnter={enterLocation}
                />
            ))}
        </nav>
    );
}
