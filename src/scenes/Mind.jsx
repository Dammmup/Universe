import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { useStore } from '../store';
import { withEchoes } from '../data/consequences';
import { visibleNeurons } from '../data/mind';
import { MODES, modeFor } from '../data/mindModes';
import { useMindModel } from '../lib/mindAssets';
import { buildNetwork } from '../lib/mindNet';
import { createMind } from '../lib/mindSim';
import { makeMindUniforms } from '../lib/shaders/mind';
import { useDispose } from './cell/kit';
import { Brain, Space } from './mind/Brain';
import { Axons, Neurons } from './mind/Cells';
import { Glow } from './mind/Glow';
import { Names } from './mind/Names';

/**
 * «Разум» — мозг как стеклянный препарат: сквозь кору видно проводящие пути и
 * нейроны. Каждый подписанный нейрон — фактор психики, стоит в той области,
 * с которой его чаще связывают; клик переводит всю сеть в его режим.
 *
 * Режимы не повторяют друг друга (data/mindModes.js): у каждого свой рисунок
 * запуска импульсов и свой характер движения. Например:
 *
 *   покой      — импульсы хаотично и медленно дотекают до соседей;
 *   внимание   — много импульсов от А до Б по параллельным маршрутам:
 *                выходят разом и приходят разом, за одно и то же время;
 *   гнев       — импульсы разного радиуса колеблются, тормозят у цели и
 *                срываются назад, прежде чем дойти;
 *   стресс     — нейроны по одному темнеют, отрываются и падают из сети;
 *                восстановление возвращает их на места.
 *
 * Масштаб условный: настоящий нейрон в тысячи раз мельче, и их 86 миллиардов.
 */
export default function Mind() {
    const model = useMindModel();
    const setActiveFactor = useStore((s) => s.setActiveFactor);
    const setMindFocus = useStore((s) => s.setMindFocus);
    const rawReversed = useStore((s) => s.reversedFactors);
    const reversed = useMemo(() => withEchoes(rawReversed), [rawReversed]);
    // «Меньше движения»: кадр не трясётся ни в гневе, ни в стрессе
    const calm = useStore((s) => s.calm);
    const low = useStore((s) => s.quality) === 'low';
    const gl = useThree((s) => s.gl);
    const tall = useThree((s) => s.size.height > s.size.width);

    // Режим живёт дольше карточки: закрыли окно — сеть остаётся в состоянии
    // выбранного нейрона, пока не выбран другой
    const focusId = useStore((s) => s.mindFocus);
    // Подписаны нейроны одной системы: семнадцать разом не читались и ставили
    // рядом разные уровни — «Эмоцию» с её же гневом. Фильтр — в MindPanel.
    const system = useStore((s) => s.mindSystem);
    const labelled = useMemo(() => visibleNeurons(system, focusId), [system, focusId]);
    const named = useMemo(() => new Set(labelled.map((f) => f.id)), [labelled]);

    const net = useMemo(() => buildNetwork(), []);
    const mind = useMemo(() => createMind(net), [net]);
    const uniforms = useMemo(() => makeMindUniforms(net.nodes.length), [net]);
    useDispose(uniforms.uActs.value, uniforms.uGrain.value);
    const focus = focusId ? net.nodes.findIndex((n) => n.factor === focusId) : -1;
    const mode = focusId ? modeFor(focusId, !!reversed[focusId]) : MODES.idle;
    useMemo(() => mind.begin(MODES.idle, -1), [mind]);
    useEffect(() => { mind.begin(mode, focus); }, [mind, mode, focus]);

    const root = useRef();
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime; const { sim } = mind; const u = uniforms; const P = sim.params;
        mind.step(delta, t, calm);
        const acts = u.uActs.value.image.data;
        for (let i = 0; i < net.nodes.length; i += 1) { acts[i * 4] = sim.glow[i]; acts[i * 4 + 1] = sim.health[i]; acts[i * 4 + 2] = i === focus ? 1 : 0; }
        u.uActs.value.needsUpdate = true;
        u.uTime.value = t; u.uHeight.value = gl.domElement.height;
        u.uTint.value.copy(sim.color); u.uDeep.value.copy(sim.bg);
        u.uSplit.value = P.split; u.uSqueeze.value = sim.pulse; u.uSag.value = P.sag; u.uDim.value = P.dim; u.uBreathe.value = sim.breathe;
        u.uFlow.value = 1 - P.still * 0.8;
        u.uMood.value += ((mode === MODES.idle ? 0 : 1) - u.uMood.value) * Math.min(1, delta * 1.5);
        const g = root.current; if (!g) return;
        const sh = sim.shake;
        g.position.set(Math.sin(t * 43) * sh, Math.sin(t * 37 + 1) * sh, Math.cos(t * 31) * sh * 0.5);
        // Мозг чуть поворачивается, а не вращается: подписи слева не уходят за него
        // При расщеплении поворачивается лицом: щель между полушариями видна
        g.rotation.y = (calm ? 0 : Math.sin(t * 0.07) * 0.2) + P.split * 0.72;
    });

    if (!model) return <Html center><p className="whitespace-nowrap tracking-[0.2em] uppercase text-xs text-white/70 animate-pulse">Загрузка материи...</p></Html>;
    const pick = (id) => { setActiveFactor(id); setMindFocus(id); };
    return (
        <>
            <Space uniforms={uniforms} />
            <group ref={root}>
                <Brain model={model} uniforms={uniforms} low={low} />
                <Neurons model={model} net={net} mind={mind} uniforms={uniforms} named={named} focus={focus} low={low} />
                <Axons net={net} mind={mind} uniforms={uniforms} low={low} />
                <Glow net={net} mind={mind} uniforms={uniforms} named={named} />
                <Names list={labelled} net={net} mind={mind} reversed={reversed} focusId={focusId} onPick={pick} fit={tall ? 15.5 : 14} brief={tall} />
            </group>
        </>
    );
}
