import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { toHud } from '../../lib/optics';

const still = () => null;
const AT = new THREE.Vector3();

/**
 * Подписи частей с выносными линиями: [название, точка на части, место
 * подписи]. На общем плане их нет — проступают, когда зритель подошёл ближе,
 * чем near, к точке center. unit — размер буквы на расстоянии в единицу.
 */
export default function PartLabels({ labels, center, near, present = true, unit = 0.0135, most = 0.1, color = '#1c2738', line = '#243043', outline = '#ffffff' }) {
    const ref = useRef();
    const level = useRef(0);
    const lines = useMemo(() => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(labels.flatMap(([, a, b]) => [...a, ...b]), 3));
        return g;
    }, [labels]);
    useLayoutEffect(() => { toHud(ref.current); return () => lines.dispose(); }, [lines]);
    useFrame(({ camera }, delta) => {
        const g = ref.current;
        if (!g) return;
        const far = camera.position.distanceTo(g.parent.localToWorld(AT.set(...center)));
        level.current = THREE.MathUtils.damp(level.current, present && far < near ? 1 : 0, 5, Math.min(delta, 0.1));
        g.visible = level.current > 0.02;
        if (!g.visible) return;
        const size = THREE.MathUtils.clamp((far * unit) / most, 0.3, 1);
        g.children.forEach((c) => {
            if (c.isLineSegments) { c.material.opacity = level.current * 0.5; return; }
            c.scale.setScalar(size);
            const text = c.children[0];
            text.fillOpacity = level.current; text.outlineOpacity = level.current * 0.9;
        });
    });
    return (
        <group ref={ref} visible={false}>
            <lineSegments geometry={lines} raycast={still} renderOrder={18}>
                <lineBasicMaterial color={line} transparent opacity={0} depthTest={false} depthWrite={false} fog={false} />
            </lineSegments>
            {labels.map(([name, from, at]) => {
                const right = at[0] >= from[0];
                return (
                    <Billboard key={name} position={at}>
                        <Text material-depthTest={false} material-fog={false} font="/Roboto-Regular.ttf" fontSize={most} letterSpacing={0.08} color={color} anchorX={right ? 'left' : 'right'} anchorY="middle" outlineColor={outline} outlineWidth={most * 0.12} renderOrder={19}>
                            {right ? ` ${name}` : `${name} `}
                        </Text>
                    </Billboard>
                );
            })}
        </group>
    );
}
