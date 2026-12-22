import React, { useState } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { challengeById, movesOf } from '../data/challenges';

const PILL = 'flex items-center gap-3 whitespace-nowrap rounded-full border bg-black/80 px-4 py-1.5 text-[11px] backdrop-blur-md';

/** Плашка испытания: сколько ходов осталось, цель и свои ходы под рукой. */
function ChallengeBanner({ challenge }) {
    const [open, setOpen] = useState(true);
    const reversed = useStore((s) => s.reversedFactors);
    const millennium = useStore((s) => s.millennium);
    const leave = useStore((s) => s.leaveGuestWorld);
    const live = useStore((s) => s.liveMillennium);
    const goToFactor = useStore((s) => s.goToFactor);
    const flip = useStore((s) => s.flipBack);
    const moves = movesOf(challenge, reversed);

    return (
        <div className="flex flex-col items-end gap-1.5">
            <div className={`${PILL} border-amber-200/35 text-amber-50/90`}>
                <button onClick={() => setOpen((v) => !v)} aria-expanded={open && !millennium} className="max-w-[9rem] truncate sm:max-w-none">{challenge.title}</button>
                <span className="tabular-nums text-amber-200/80">ходы {moves.length}/{challenge.moves}</span>
                {!millennium && <button onClick={live} className="rounded-full bg-amber-200 px-2.5 py-0.5 text-black hover:bg-white">Прожить</button>}
                <button onClick={leave} aria-label="Выйти из испытания" className="text-sm leading-none text-white/60 hover:text-white">×</button>
            </div>
            {open && !millennium && (
                <div className="w-72 rounded-2xl border border-white/15 bg-black/80 p-3.5 text-[11px] leading-snug backdrop-blur-md">
                    <p className="text-white/60">{challenge.text}</p>
                    <p className="mt-2 text-white/90"><span className="text-amber-200/90">Цель:</span> {challenge.goal}.</p>
                    {challenge.given.length > 0 && (
                        <p className="mt-2 text-white/45">Дано: {challenge.given.map((id) => FACTORS_DATA[id].reverseName).join(', ')}</p>
                    )}
                    {moves.map((id) => (
                        <p key={id} className="mt-1 flex items-center justify-between gap-2">
                            <button onClick={() => goToFactor(id)} className="truncate text-left text-cyan-200/90 hover:text-white">{FACTORS_DATA[id].reverseName}</button>
                            <button onClick={() => flip(id)} className="shrink-0 text-white/45 hover:text-white">вернуть</button>
                        </p>
                    ))}
                </div>
            )}
        </div>
    );
}

/**
 * Плашка чужого мира: путь открыт по ссылке или начато испытание. Свой
 * прогресс в это время не трогается и возвращается одной кнопкой.
 */
export default function GuestBanner() {
    const guest = useStore((s) => s.guestWorld);
    const challenge = challengeById(useStore((s) => s.challenge));
    const busy = useStore((s) => !!s.activeFactorId || !!s.shift);
    const count = useStore((s) => Object.values(s.reversedFactors).filter(Boolean).length);
    const leave = useStore((s) => s.leaveGuestWorld);
    if (!guest) return null;
    return (
        <div className={`absolute top-[5.2rem] sm:top-16 right-4 z-[68] pointer-events-auto animate-fade-in ${busy && challenge ? 'hidden' : ''}`}>
            {challenge ? <ChallengeBanner challenge={challenge} /> : (
                <div className={`${PILL} border-cyan-300/30 text-cyan-100/85`}>
                    <span>Чужой мир по ссылке · перевёрнуто: {count}</span>
                    <button onClick={leave} className="uppercase tracking-wider text-white/60 hover:text-white">К своему →</button>
                </div>
            )}
        </div>
    );
}
