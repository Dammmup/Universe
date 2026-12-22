import React, { useMemo } from 'react';
import { TRADE_ROUTES, findCity } from '../../data/geography';
import { greatCircleArc } from '../../lib/geo';
import SurfaceRibbons from './SurfaceRibbons';

/** Торговые маршруты — дуги большого круга между реальными городами. */
export default function TradeRoutes({ radius, isolated, sunDir }) {
    const paths = useMemo(() => TRADE_ROUTES.flatMap(([fromName, toName]) => {
        const from = findCity(fromName);
        const to = findCity(toName);
        return from && to ? [greatCircleArc(from, to, radius + 0.05, radius * 0.04, 20)] : [];
    }), [radius]);

    return (
        <SurfaceRibbons
            paths={paths}
            kind="route"
            color={isolated ? '#5d5346' : '#ffcf7d'}
            width={0.09}
            factorId="trade"
            sunDir={sunDir}
            speed={isolated ? 0 : 0.09}
            quiet={isolated ? 0.15 : 0.7}
            above
        />
    );
}
