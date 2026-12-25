import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MODES } from '../../data/mindModes';
import { frameHeight } from '../../lib/frame';
import { buildNetwork } from '../../lib/mindNet';
import { createMind } from '../../lib/mindSim';
import { makeMindUniforms } from '../../lib/shaders/mind';
import { useDispose } from '../cell/kit';

/**
 * Живая сеть: нейроны, импульсы и общие величины шейдеров. mode — режим
 * сети, focusId — фактор, чей нейрон её ведёт.
 */
export function useNetwork(mode, focusId, calm) {
    const gl = useThree((s) => s.gl);
    const net = useMemo(() => buildNetwork(), []);
    const mind = useMemo(() => createMind(net), [net]);
    const uniforms = useMemo(() => makeMindUniforms(net.nodes.length), [net]);
    useDispose(uniforms.uActs.value, uniforms.uGrain.value);
    const focus = focusId ? net.nodes.findIndex((n) => n.factor === focusId) : -1;
    useMemo(() => mind.begin(MODES.idle, -1), [mind]);
    useEffect(() => { mind.begin(mode, focus); }, [mind, mode, focus]);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const { sim } = mind; const u = uniforms; const P = sim.params;
        mind.step(delta, t, calm);
        const acts = u.uActs.value.image.data;
        for (let i = 0; i < net.nodes.length; i += 1) { acts[i * 4] = sim.glow[i]; acts[i * 4 + 1] = sim.health[i]; acts[i * 4 + 2] = i === focus ? 1 : 0; }
        u.uActs.value.needsUpdate = true;
        u.uTime.value = t; u.uHeight.value = frameHeight(gl);
        u.uTint.value.copy(sim.color); u.uDeep.value.copy(sim.bg);
        u.uSplit.value = P.split; u.uSqueeze.value = sim.pulse; u.uSag.value = P.sag; u.uDim.value = P.dim; u.uBreathe.value = sim.breathe;
        u.uFlow.value = 1 - P.still * 0.8;
        u.uMood.value += ((mode === MODES.idle ? 0 : 1) - u.uMood.value) * Math.min(1, delta * 1.5);
    });
    return { net, mind, uniforms, focus };
}
