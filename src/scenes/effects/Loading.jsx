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
                {spinner && <div className="w-8 h-8 border-4 border-fuchsia-500 border-t-transparent rounded-full animate-spin mb-4" />}
                <p className="tracking-[0.2em] uppercase text-xs animate-pulse">Загрузка материи...</p>
            </div>
        </Html>
        </>
    );
}
