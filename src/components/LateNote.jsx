import React, { useEffect, useState } from 'react';
import { frame } from '../lib/frame';

/** Приписка под титром слоя: появляется, только если слой собирается долго. */
export default function LateNote({ light }) {
    const [late, setLate] = useState(false);
    useEffect(() => {
        let waited = 0;
        const timer = setInterval(() => { waited = frame.gate ? waited + 1 : 0; setLate(waited > 4); }, 250);
        return () => clearInterval(timer);
    }, []);
    return (
        <p role="status" className={`mt-6 h-4 text-[10px] tracking-[0.3em] uppercase transition-opacity duration-500 ${late ? 'opacity-100' : 'opacity-0'} ${light ? 'text-slate-900/60' : 'text-white/60'}`}>
            {late ? 'Загрузка материи...' : ''}
        </p>
    );
}
