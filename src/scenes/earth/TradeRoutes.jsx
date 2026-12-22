import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TRADE_ROUTES, findCity } from '../../data/geography';
import { greatCircleArc } from '../../lib/geo';

/** Торговые маршруты — дуги большого круга между реальными городами. */
export default function TradeRoutes({ radius, isolated }) {
    const materialRef = useRef();

    const geometry = useMemo(() => {
        const positions = [];
        TRADE_ROUTES.forEach(([fromName, toName]) => {
            const from = findCity(fromName);
            const to = findCity(toName);
            if (!from || !to) return;
            const arc = greatCircleArc(from, to, radius + 0.05, radius * 0.055, 20);
            for (let i = 0; i < arc.length - 1; i += 1) {
                positions.push(arc[i].x, arc[i].y, arc[i].z);
                positions.push(arc[i + 1].x, arc[i + 1].y, arc[i + 1].z);
            }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        return geo;
    }, [radius]);

    useEffect(() => () => geometry.dispose(), [geometry]);

    useFrame((state) => {
        const mat = materialRef.current;
        if (!mat) return;
        const pulse = 0.35 + Math.sin(state.clock.elapsedTime * 1.6) * 0.12;
        mat.opacity = isolated ? 0.06 : pulse;
        mat.color.set(isolated ? '#5d5346' : '#ffcf7d');
    });

    return (
        <lineSegments geometry={geometry}>
            <lineBasicMaterial
                ref={materialRef}
                transparent
                opacity={0.35}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
            />
        </lineSegments>
    );
}
