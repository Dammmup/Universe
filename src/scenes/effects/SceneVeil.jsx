import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { useStore } from '../../store';
import { veilFragment, veilVertex } from '../../lib/shaders/veil';
import { veilPreset } from '../../lib/veilPresets';
import { HUD_LAYER } from '../../lib/optics';
import { GATE_LIMIT, closeGate, frame } from '../../lib/frame';

// Кадр длиннее полсекунды gsap засчитывает за 33 мс, и там, где все кадры
// такие, вуаль висела бы полминуты. 120 мс: рывок не проглотит анимацию, а
// медленная машина откроет слой за десяток кадров
gsap.ticker.lagSmoothing(500, 120);

/**
 * Полноэкранная вуаль. Плоскость не висит в сцене: шейдер кладёт её сразу на
 * экран, и кадр накрыт при любом броске камеры, а depthTest = false держит её
 * поверх всей геометрии.
 *
 * Снимается она не по часам, а когда новый слой готов: модели приехали и
 * шейдеры собраны (lib/frame.js). Пока ждём, стоят все анимации сразу — вуаль
 * и въезд камеры идут по одним часам, и въезд не проходит вслепую.
 */
export default function SceneVeil() {
    const shift = useStore((s) => s.shift);
    const commitShift = useStore((s) => s.commitShift);
    const endShift = useStore((s) => s.endShift);
    const calm = useStore((s) => s.calm);
    const meshRef = useRef();
    const held = useRef(0);
    const { camera, invalidate } = useThree();

    const uniforms = useMemo(() => ({
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: 1.6 },
        uStreaks: { value: 0.8 },
        uGrain: { value: 0.025 },
        uCoreColor: { value: new THREE.Color('#ffffff') },
        uEdgeColor: { value: new THREE.Color('#101820') },
    }), []);

    useEffect(() => {
        if (!shift) return undefined;

        const preset = veilPreset(shift.kind, calm);
        uniforms.uCoreColor.value.set(preset.core);
        uniforms.uEdgeColor.value.set(preset.edge);
        uniforms.uStreaks.value = preset.streaks;
        uniforms.uGrain.value = preset.grain;

        const tl = gsap.timeline();
        tl.to(uniforms.uProgress, {
            value: 1,
            duration: preset.cover,
            ease: preset.coverEase,
            onUpdate: invalidate,
        });
        // Кадр со сплошной заливкой должен дойти до экрана: пока ждём, виден он
        tl.to({}, { duration: 0.06 });
        // Подмена содержимого кадра происходит под непрозрачной заливкой
        tl.call(() => {
            closeGate();
            commitShift();
            held.current = performance.now();
            gsap.globalTimeline.pause();
        });
        tl.to(uniforms.uProgress, {
            value: 0,
            duration: preset.reveal,
            ease: preset.revealEase,
            delay: preset.hold,
            onUpdate: invalidate,
        });
        tl.call(() => endShift());

        return () => {
            tl.kill();
            held.current = 0;
            gsap.globalTimeline.resume();
        };
    }, [shift, calm, uniforms, commitShift, endShift, invalidate]);

    useFrame((state) => {
        // Первый кадр слоя грузит на видеокарту текстуры — пропускаем и его
        if (held.current && ((!frame.gate && frame.drawn > 1) || performance.now() - held.current > GATE_LIMIT + 1500)) {
            held.current = 0;
            gsap.globalTimeline.resume();
        }
        const mesh = meshRef.current;
        if (!mesh) return;

        const visible = uniforms.uProgress.value > 0.001;
        mesh.visible = visible;
        if (!visible) return;

        uniforms.uTime.value = state.clock.elapsedTime;
        uniforms.uAspect.value = camera.aspect || 1.6;
    });

    return (
        // Вуаль — на слое подписей: контактные тени и фокус её не касаются
        <mesh ref={meshRef} layers={HUD_LAYER} renderOrder={9999} frustumCulled={false} visible={false} raycast={() => null}>
            <planeGeometry args={[1, 1]} />
            <shaderMaterial
                vertexShader={veilVertex}
                fragmentShader={veilFragment}
                uniforms={uniforms}
                transparent
                depthTest={false}
                depthWrite={false}
                toneMapped={false}
            />
        </mesh>
    );
}
