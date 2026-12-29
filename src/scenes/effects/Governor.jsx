import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useStore } from '../../store';
import { frame } from '../../lib/frame';
import { createPace } from '../../lib/pace';
import { START_RUNG } from '../../lib/quality';
import { STAGE } from '../../lib/stages';

/** Столько после входа в слой не судим: едут текстуры, собираются тени. */
const SETTLE = 1.6;

/**
 * Меряет кадры и водит по лестнице качества (lib/pace.js). Загрузку, вуаль и
 * уснувшую вкладку не считает: раньше рывок при входе в слой принимался за
 * слабую машину, и лёгкий режим включался там, где он не нужен.
 */
export default function Governor({ place, onRung }) {
    const quality = useStore((s) => s.quality);
    const pinned = useStore((s) => s.qualityPinned);
    const first = quality === 'high' ? START_RUNG : 0;
    const pace = useMemo(() => createPace({ quality, rung: first, pinned }), [quality, first, pinned]);
    const calmUntil = useRef(0);
    useEffect(() => { onRung(first); }, [pace, first, onRung]);
    useEffect(() => { pace.enter(); calmUntil.current = 0; }, [pace, place]);

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        // Взрыв длится три секунды: смена разрешения посреди него — лишнее мигание
        const { shift, stage, isExploded } = useStore.getState();
        if (frame.gate || frame.waiting > 0 || shift || (stage === STAGE.SINGULARITY && isExploded)) { calmUntil.current = t + SETTLE; return; }
        if (!calmUntil.current) calmUntil.current = t + SETTLE;
        if (t < calmUntil.current) return;
        const verdict = pace.feed(delta * 1000);
        if (!verdict) return;
        if (verdict.quality) useStore.getState().setQuality(verdict.quality);
        else { onRung(verdict.rung); calmUntil.current = t + 0.5; }
    });
    return null;
}
