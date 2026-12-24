import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { useStore } from '../store';
import { ANOMALY_MARK, BODY_LAYERS } from '../data/bodyLayers';
import { withEchoes } from '../data/consequences';
import { useHuman } from '../lib/humanAssets';
import FactorMarker from './effects/FactorMarker';
import { GhostSkin, SOLE, ScanRing, useClipPlane } from './body/peel';
import { SkinLayer } from './body/SkinLayer';
import { MuscleLayer, useFlex } from './body/MuscleLayer';
import { BrainPortal, OrganLayer } from './body/OrganLayer';
import { Cradle, SkeletonLayer } from './body/SkeletonLayer';
import { NerveLayer } from './body/NerveLayer';
import { Studio } from './body/Studio';

/**
 * Антропо-уровень: человек и его подуровни.
 *
 * Фигура — открытая анатомическая сетка MakeHuman (CC0) под нашей кожей, а
 * мышцы, скелет, органы и нервы вылеплены скриптами из scripts/ по ней же:
 * всё стоит на своих местах относительно одних суставов и одной поверхности.
 *
 * Подуровень выбирает стор (bodyLayer): колесо снимает слои по одному —
 * кожа, мышцы, органы, кости, нервы. Мозг на подуровнях органов и нервов —
 * вход в «Разум».
 */
export default function HumanBody() {
    const rawReversed = useStore((s) => s.reversedFactors);
    const rev = useMemo(() => withEchoes(rawReversed), [rawReversed]);
    const bodyLayer = useStore((s) => s.bodyLayer);
    const enterMind = useStore((s) => s.enterMind);
    const low = useStore((s) => s.quality) === 'low';
    const layer = BODY_LAYERS[bodyLayer];
    // На узком экране подписям сбоку нет места — встают под метку
    const wide = useThree((s) => s.size.width > s.size.height * 0.95);
    const human = useHuman('skin');
    const deep = useHuman('deep');
    const flex = useFlex(rev);

    const skinClip = useClipPlane(bodyLayer === 0);
    const muscleClip = useClipPlane(bodyLayer <= 1);
    const organClip = useClipPlane(bodyLayer >= 1 && bodyLayer <= 2);
    const boneClip = useClipPlane(bodyLayer === 3);
    const nerveClip = useClipPlane(bodyLayer === 4);
    const rings = useMemo(() => [skinClip, muscleClip, boneClip, nerveClip], [skinClip, muscleClip, boneClip, nerveClip]);

    const sway = useRef();
    const shell = useRef();
    const [stature] = React.useState(() => ({ k: 1 }));
    useFrame((state) => {
        const t = state.clock.elapsedTime;
        // Фигура не вращается сама: по меткам надо прицеливаться. Стоящий
        // человек чуть покачивается от стоп; без равновесия — заметно кренится
        if (sway.current) {
            sway.current.rotation.z = rev.balance ? Math.sin(t * 1.3) * 0.05 + Math.sin(t * 3.1) * 0.016 : Math.sin(t * 0.55) * 0.0028;
            sway.current.rotation.x = rev.balance ? Math.sin(t * 0.9 + 1) * 0.02 : Math.sin(t * 0.43 + 1) * 0.0022;
        }
        const k = bodyLayer === 3 ? stature.k : 1;
        shell.current?.scale.set(1 + (k - 1) * 0.35, k, 1 + (k - 1) * 0.35);
    });

    return (
        <group>
            <Studio low={low} />
            {!human && (
                <Html center position={[0, 0.4, 0]}>
                    <p className="whitespace-nowrap text-xs uppercase tracking-[0.2em] text-slate-500 animate-pulse">Тело собирается…</p>
                </Html>
            )}
            {/* Качается вокруг подошв, а не вокруг живота */}
            <group ref={sway} position={[0, SOLE, 0]}>
                <group position={[0, -SOLE, 0]}>
                    {human && <SkinLayer human={human} present={bodyLayer === 0} rev={rev} clip={skinClip} flex={flex} low={low} />}
                    {human && (
                        <group ref={shell} position={[0, SOLE, 0]}>
                            <group position={[0, -SOLE, 0]}><GhostSkin geometry={human.body} present={bodyLayer >= 2} /></group>
                        </group>
                    )}
                    {human && deep && (
                        <>
                            <MuscleLayer deep={deep} human={human} rev={rev} clip={muscleClip} cover={skinClip} flex={flex} />
                            <OrganLayer deep={deep} rev={rev} clip={organClip} cover={muscleClip} present={bodyLayer === 2} />
                            <Cradle bones={deep.bones} clip={organClip} />
                            <BrainPortal geometry={deep.brain} clip={organClip} cover={muscleClip} active={bodyLayer === 2} onEnter={enterMind} />
                            <SkeletonLayer bones={deep.bones} rev={rev} clip={boneClip} stature={stature} />
                            <NerveLayer deep={deep} human={human} present={bodyLayer === 4} rev={rev} clip={nerveClip} />
                            <BrainPortal geometry={deep.brain} clip={nerveClip} active={bodyLayer === 4} onEnter={enterMind} />
                        </>
                    )}
                    <ScanRing sources={rings} color={layer.accent} />
                </group>
            </group>

            {layer.factors.map((factor) => (
                <FactorMarker
                    key={factor.id}
                    position={factor.pos}
                    factorId={factor.id}
                    label={factor.anomaly ? `${ANOMALY_MARK} ${factor.label}` : factor.label}
                    reverseLabel={factor.anomaly ? `${ANOMALY_MARK} ${factor.reverse}` : factor.reverse}
                    color={factor.color}
                    reverseColor="#8b93a3"
                    scale={0.42}
                    labelOffset={-0.62}
                    hitRadius={0.4}
                    theme="light"
                    side={wide ? Math.sign(factor.pos[0]) : 0}
                    fit={14.6}
                    onTop
                />
            ))}
        </group>
    );
}
