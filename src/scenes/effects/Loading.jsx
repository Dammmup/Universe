import React, { useEffect } from 'react';
import { Html } from '@react-three/drei';
import { frame } from '../../lib/frame';
import { useStore } from '../../store';

/** Часть слоя ещё едет: вуаль подождёт, а надписи не будет. */
export function Waiting() {
    useEffect(() => { frame.waiting += 1; return () => { frame.waiting -= 1; }; }, []);
    return null;
}

/**
 * Слой ещё едет по сети. Пока эта надпись в сцене, вуаль не снимается
 * (lib/frame.js), а под вуалью самой надписи не видно: там титр слоя.
 */
export default function Loading({ light = false, spinner = false }) {
    const shifting = useStore((s) => !!s.shift);
    return (
        <>
        <Waiting />
        <Html center>
            <div className={`flex flex-col items-center justify-center whitespace-nowrap ${shifting ? 'invisible' : ''} ${light ? 'text-slate-600' : 'text-white/70'}`}>
                {/* Та же точка, что на заставке: ожидание — часть той же картины */}
                {spinner && <div className={`w-2 h-2 rounded-full animate-pulse mb-7 ${light ? 'bg-slate-500 shadow-[0_0_14px_5px_rgba(100,116,139,0.3)]' : 'bg-white shadow-[0_0_14px_5px_rgba(255,255,255,0.32)]'}`} />}
                <p className="tracking-[0.2em] uppercase text-xs animate-pulse">Загрузка материи...</p>
            </div>
        </Html>
        </>
    );
}
