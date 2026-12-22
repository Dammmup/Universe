import React, { useCallback, useMemo, useRef } from 'react';
import { EARTH_TODAY } from '../../lib/earthState';
import PhotoEarth from './PhotoEarth';

/**
 * Земля целиком для слоёв «Планета» и «Космос». Факторы задают, к какому
 * состоянию планета идёт, а кадр за кадром она подтягивается сама.
 */
export default function EarthGlobe({ radius = 10, segments = 160, sunDir, state, cloudDrift }) {
    const target = useMemo(() => ({ ...EARTH_TODAY, ...state }), [state]);
    const now = useRef(null);

    const read = useCallback((_, delta) => {
        now.current ??= { ...target };
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.4);
        Object.keys(target).forEach((key) => { now.current[key] += (target[key] - now.current[key]) * k; });
        return now.current;
    }, [target]);

    return <PhotoEarth radius={radius} segments={segments} sunDir={sunDir} read={read} cloudDrift={cloudDrift} />;
}
