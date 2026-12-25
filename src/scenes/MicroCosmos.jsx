import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { useStore } from '../store';
import { CELL_FACTORS } from '../data/cellPlan';
import { useCell } from '../lib/cellAssets';
import { pulseAt } from '../lib/cellPulse';
import { makeCellUniforms } from '../lib/shaders/cell';
import FactorMarker from './effects/FactorMarker';
import PartLabels from './effects/PartLabels';
import { Assembly, Cargo } from './cell/Assembly';
import { CellBody, Medium } from './cell/CellBody';
import { Strand } from './cell/Strand';
import { Sparks, Swarm } from './cell/Swarm';
import { Synapse } from './cell/Synapse';
import { damp, tick } from './cell/kit';

/** Расстояние общего плана: ближе него метки на экране не растут. */
const FIT = 12.6;
const FIT_TALL = 14.8;

/** Подписи частей: проступают вблизи. [название, точка, место подписи]. */
const LABELS = {
    soma: [
        ['ХРОМАТИН', [-1.75, 1.75, 0.2], [-2.75, 3.7, 0.7]], ['ЯДЕРНАЯ ПОРА', [-3.05, 1.55, 0.3], [-4.95, 1.75, 0.7]], ['ЯДРЫШКО', [-2.4, 0.75, 0.2], [-4.95, 0.95, 0.7]],
        ['ШЕРОХОВАТАЯ СЕТЬ', [-3.6, 0.2, 0.45], [-4.95, 0.15, 0.7]], ['ПОЛИСОМА', [-2.7, -0.4, 1.2], [-4.3, -1.75, 1]], ['АППАРАТ ГОЛЬДЖИ', [0.2, -0.4, 0.55], [1.55, -0.9, 0.8]],
        ['МИКРОТРУБОЧКИ', [0.1, 0.62, 0.4], [1.95, 0.05, 0.8]], ['КРИСТЫ', [0.42, 1.5, 0.45], [1.85, 1.95, 0.8]],
    ],
    axon: [['ПЕРЕХВАТ РАНВЬЕ', [2.72, 1.9, 0.35], [2.2, 2.95, 0.7]], ['ВИТКИ МИЕЛИНА', [4.35, 2.0, 0.55], [4.9, 3.0, 0.7]], ['АКСОН', [4.15, 1.85, 0.42], [3.7, 0.95, 0.7]]],
    synapse: [
        ['ПУЗЫРЬКИ', [3.0, -2.5, 0.7], [3.35, -1.45, 1]], ['РЕЦЕПТОРЫ', [2.14, -2.95, 0.6], [1.85, -4.1, 1]], ['ЩЕЛЬ', [2.24, -2.3, 0.6], [1.75, -1.65, 1]], ['ШИПИК СОСЕДА', [1.3, -2.8, 0.7], [0.45, -2.2, 1]],
    ],
};
const LABEL_LOOK = { color: '#e6f2ff', line: '#a9c4dc', outline: '#06101c' };

/** Какая поломка какой uniform ведёт. */
const FAULTS = { uLeak: 'cellMembrane', uTired: 'mitochondria', uFrost: 'mutation', uBroken: 'dnaRepair', uClump: 'proteinSynthesis', uBare: 'myelin', uRift: 'synapse', uNoisy: 'neurotransmitter' };

/**
 * Клетка — нейрон в разрезе. По нему идёт импульс: дендриты → тело → аксон →
 * синапс → сосед. Каждый фактор ломает своё звено, и путь обрывается там.
 */
export default function MicroCosmos() {
    const cell = useCell();
    const rev = useStore((s) => s.reversedFactors);
    const low = useStore((s) => s.quality) === 'low';
    const calm = useStore((s) => s.calm);
    const uniforms = useMemo(() => makeCellUniforms(), []);
    useEffect(() => () => uniforms.uGrain.value.dispose(), [uniforms]);
    const root = useRef();
    const gl = useThree((s) => s.gl);
    const tall = useThree((s) => s.size.height > s.size.width);

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const dt = tick(delta); const u = uniforms;
        u.uTime.value = t;
        u.uHeight.value = gl.domElement.height;
        Object.entries(FAULTS).forEach(([k, id]) => { u[k].value = damp(u[k].value, rev[id] ? 1 : 0, 1.4, dt); });
        const beat = pulseAt(t, { bare: !!rev.myelin, torn: !!rev.synapse });
        u.uPulse.value = beat.run; u.uPower.value = beat.power; u.uRelease.value = beat.release;
        // Клетка чуть покачивается в жидкости: видно, что она объёмная
        if (root.current && !calm) { root.current.rotation.y = Math.sin(t * 0.13) * 0.09; root.current.rotation.x = Math.sin(t * 0.1 + 1) * 0.025; }
    });

    if (!cell) return <Html center><p className="whitespace-nowrap tracking-[0.2em] uppercase text-xs text-white/70 animate-pulse">Загрузка материи...</p></Html>;
    return (
        <>
            <Medium uniforms={uniforms} far={low ? null : cell.far} />
            <group ref={root}>
                <CellBody cell={cell} uniforms={uniforms} low={low} />
                <Swarm cell={cell} uniforms={uniforms} low={low} />
                <Sparks cell={cell} uniforms={uniforms} low={low} />
                <Strand cell={cell} uniforms={uniforms} rev={rev} low={low} />
                <Assembly cell={cell} uniforms={uniforms} low={low} />
                <Cargo cell={cell} uniforms={uniforms} low={low} />
                <Synapse uniforms={uniforms} low={low} />
                <PartLabels labels={LABELS.soma} center={[-1.5, 0.9, 0.5]} near={8} {...LABEL_LOOK} />
                <PartLabels labels={LABELS.axon} center={[4, 1.6, 0.3]} near={6.5} {...LABEL_LOOK} />
                <PartLabels labels={LABELS.synapse} center={[2.4, -2.8, 0.4]} near={6.5} {...LABEL_LOOK} />
                {CELL_FACTORS.map((f) => (
                    <FactorMarker key={f.id} position={(tall && f.tall) || f.pos} factorId={f.id} label={f.label} reverseLabel={f.reverse} color={f.color} reverseColor={f.reverseColor} side={tall && f.tall ? 0 : f.side} scale={tall ? 0.86 : 0.62} hitRadius={tall ? 0.8 : 0.5} fit={tall ? FIT_TALL : FIT} onTop />
                ))}
            </group>
        </>
    );
}
