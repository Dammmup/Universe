import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useCell } from '../../lib/cellAssets';
import { pulseAt } from '../../lib/cellPulse';
import { CELL_FAULTS } from '../../data/cellPlan';
import { frameHeight } from '../../lib/frame';
import { makeCellUniforms } from '../../lib/shaders/cell';
import { CellBody } from '../cell/CellBody';
import { Sparks, Swarm } from '../cell/Swarm';
import { Strand } from '../cell/Strand';
import { Synapse } from '../cell/Synapse';
import { damp, tick } from '../cell/kit';
import { useClose } from './useClose';
import { useMini } from './useMini';

const SCALE = 0.19;

/** Клетка под стеклом: тело нейрона в разрезе, аксон уходит за край шара. */
export default function CellWorld({ rev, rig, index, low, calm }) {
    const small = useCell('mini'); const whole = useCell('lo', { spare: true }); const close = useClose(rig, index);
    const cell = (close && whole) || small; const root = useRef(); const fine = useRef();
    const gl = useThree((s) => s.gl);
    const uniforms = useMemo(() => makeCellUniforms(), []);
    useEffect(() => () => uniforms.uGrain.value.dispose(), [uniforms]);
    useMini(root, rig, index, SCALE, cell);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const dt = tick(delta); const u = uniforms;
        u.uTime.value = t; u.uHeight.value = frameHeight(gl);
        Object.entries(CELL_FAULTS).forEach(([k, id]) => { u[k].value = damp(u[k].value, rev[id] ? 1 : 0, 1.4, dt); });
        const beat = pulseAt(t, { bare: !!rev.myelin, torn: !!rev.synapse });
        u.uPulse.value = beat.run; u.uPower.value = beat.power; u.uRelease.value = beat.release;
        if (root.current && !calm) { root.current.rotation.y = Math.sin(t * 0.13) * 0.22; root.current.rotation.x = Math.sin(t * 0.1 + 1) * 0.06; }
        // Рибосомы и медиатор мельче точки, пока шар стоит в кольце
        if (fine.current) fine.current.visible = rig.pull[index] > 0.05 || rig.size[index] * rig.lay.unit > 260;
    });
    if (!cell) return null;
    return (
        <group ref={root} scale={SCALE}>
            <group position={[0.55, -0.35, -0.2]}>
                <CellBody cell={cell} uniforms={uniforms} low={low} />
                <Synapse uniforms={uniforms} low={low} />
                <group ref={fine} visible={false}>
                    <Swarm cell={whole ?? cell} uniforms={uniforms} low={low} />
                    <Strand cell={whole ?? cell} uniforms={uniforms} rev={rev} low={low} />
                </group>
                <Sparks cell={small} uniforms={uniforms} low={low} />
            </group>
        </group>
    );
}
