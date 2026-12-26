import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MODES, modeFor } from '../../data/mindModes';
import { FACTOR_NEURONS } from '../../data/mind';
import { useMindModel } from '../../lib/mindAssets';
import { Brain } from '../mind/Brain';
import { Axons, Neurons } from '../mind/Cells';
import { Glow } from '../mind/Glow';
import { useNetwork } from '../mind/useNetwork';
import { useClose } from './useClose';
import { useMini } from './useMini';

const SCALE = 0.172;
const NOBODY = new Set();

/** Разум под стеклом: тот же мозг-препарат, сеть живёт в выбранном режиме. */
export default function MindWorld({ rev, rig, index, low, calm }) {
    const small = useMindModel('mini'); const whole = useMindModel('lo', { spare: true }); const close = useClose(rig, index);
    const model = (close && whole) || small; const root = useRef();
    // Сеть ведёт первый перевёрнутый фактор: гнев, ставший кротостью, виден и здесь
    const lead = useMemo(() => FACTOR_NEURONS.find((f) => rev[f.id])?.id ?? null, [rev]);
    const { net, mind, uniforms, focus } = useNetwork(lead ? modeFor(lead, true) : MODES.idle, lead, calm);
    useMini(root, rig, index, SCALE, model);
    useFrame(({ clock }) => { if (root.current) root.current.rotation.y = -0.95 + (calm ? 0 : Math.sin(clock.elapsedTime * 0.11) * 0.45); });
    if (!model) return null;
    return (
        <group ref={root} scale={SCALE} position={[0, 0.12, 0]}>
            <Brain model={model} uniforms={uniforms} low={low} mini={!close} />
            {!low && <Neurons model={model} net={net} mind={mind} uniforms={uniforms} named={NOBODY} focus={focus} low />}
            <Axons net={net} mind={mind} uniforms={uniforms} low />
            <Glow net={net} mind={mind} uniforms={uniforms} named={NOBODY} />
        </group>
    );
}
