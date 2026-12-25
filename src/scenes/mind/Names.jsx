import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { FACTORS_DATA } from '../../data/factors';
import { toHud } from '../../lib/optics';
import { dyeOf } from './dye';

const AT = new THREE.Vector3();
const off = () => null;

/** Подпись нейрона: фактор, под ним — область мозга. Клик включает режим. */
function Name({ factor, index, mind, reversed, active, onPick, fit, brief }) {
    const hit = useRef(); const label = useRef();
    const data = FACTORS_DATA[factor.id];
    // Цвет системы, как у самого нейрона, но светлее — чтобы читался
    const tone = useMemo(() => `#${dyeOf({ factor: factor.id }).lerp(new THREE.Color('#ffffff'), 0.55).getHexString()}`, [factor]);
    useLayoutEffect(() => { toHud(label.current); });
    useFrame(({ camera }) => {
        const { sim } = mind; const p = sim.pos[index];
        hit.current?.position.copy(p);
        const g = label.current; if (!g) return;
        // Вблизи подпись не растёт: на экране она всегда одного размера
        const away = camera.position.distanceTo(g.parent.localToWorld(AT.copy(p)));
        g.position.set(p.x, p.y - 0.34, p.z);
        g.scale.setScalar(Math.min(1.25, away / fit) * Math.min(1, sim.health[index] * 1.6));
    });
    return (
        <>
            {/* Зона клика: из отрисовки убрана, лучи её по-прежнему находят */}
            <mesh
                ref={hit}
                visible={false}
                onClick={(e) => { e.stopPropagation(); onPick(factor.id); }}
                onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { document.body.style.cursor = 'auto'; }}
            >
                <sphereGeometry args={[0.62, 10, 8]} />
            </mesh>
            <Billboard ref={label}>
                {/* Глубина — раньше контура: с контуром материалов два, и свойство ушло бы в массив */}
                <Text material-depthTest={false} font="/Roboto-Regular.ttf" fontSize={active ? 0.31 : 0.25} letterSpacing={0.12} color={active ? '#ffffff' : tone} anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={0.034} outlineBlur={0.09} outlineOpacity={1} renderOrder={19} raycast={off}>
                    {(reversed ? data.reverseName : data.name).toUpperCase()}
                </Text>
                {(!brief || active) && <Text material-depthTest={false} font="/Roboto-Regular.ttf" position={[0, active ? -0.38 : -0.31, 0]} fontSize={0.17} letterSpacing={0.03} color="#c3d3f2" anchorX="center" anchorY="top" outlineColor="#02040a" outlineWidth={0.024} outlineBlur={0.06} outlineOpacity={1} renderOrder={19} raycast={off}>
                    {factor.area}
                </Text>}
            </Billboard>
        </>
    );
}

export function Names({ list, net, mind, reversed, focusId, onPick, fit, brief }) {
    return list.map((f) => <Name key={f.id} factor={f} index={net.nodes.findIndex((n) => n.factor === f.id)} mind={mind} reversed={!!reversed[f.id]} active={focusId === f.id} onPick={onPick} fit={fit} brief={brief} />);
}
