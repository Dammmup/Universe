import React from 'react';
import { useStore } from '../store';

/**
 * Плашка чужого мира: путь открыт по ссылке «Поделиться миром». Свой прогресс
 * в это время не трогается и возвращается одной кнопкой.
 */
export default function GuestBanner() {
    const guest = useStore((s) => s.guestWorld);
    const count = useStore((s) => Object.values(s.reversedFactors).filter(Boolean).length);
    const leave = useStore((s) => s.leaveGuestWorld);
    if (!guest) return null;
    return (
        <div className="absolute top-[5.2rem] sm:top-16 right-4 z-[90] pointer-events-auto animate-fade-in">
            <div className="flex items-center gap-3 whitespace-nowrap rounded-full border border-cyan-300/30 bg-black/75 px-4 py-1.5 text-[11px] text-cyan-100/85 backdrop-blur-md">
                <span>Чужой мир по ссылке · перевёрнуто: {count}</span>
                <button onClick={leave} className="uppercase tracking-wider text-white/60 hover:text-white">К своему →</button>
            </div>
        </div>
    );
}
