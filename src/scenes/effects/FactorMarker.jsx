import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { useStore } from '../../store';
import { circleSprite } from '../../lib/sprites';
import { focusOn, releaseFocus, toHud } from '../../lib/optics';
import { dropHoveredFactor, setHoveredFactor } from '../../lib/focus';

const AT = new THREE.Vector3();
const SIZE = new THREE.Vector3();
/** Поле у края экрана и самая мелкая подпись в диораме, точки экрана. */
const EDGE = 9; const SMALLEST = 10;

/**
 * Держит подпись в кадре: на узком экране она сдвигается от края внутрь, а
 * слишком мелкая подрастает. Метка ушла за край — подпись уходит вместе с ней.
 */
function fitLabel(text, root, { camera, size }, base, font, grow) {
    const box = text?.textRenderInfo?.blockBounds;
    if (!box || !root) return;
    const k = SIZE.setFromMatrixScale(root.matrixWorld).x;
    AT.setFromMatrixPosition(root.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const high = -AT.z * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2); const wide = high * camera.aspect;
    let big = 1; let slide = 0;
    if (high > 0.01 && k > 0 && Math.abs(AT.x) < wide) {
        if (grow) big = THREE.MathUtils.clamp(SMALLEST / ((font * k * size.height) / (2 * high)), 1, 1.6);
        const limit = wide * (1 - (2 * EDGE) / size.width);
        const left = AT.x + (base + box[0] * big) * k; const right = AT.x + (base + box[2] * big) * k;
        if (right > limit) slide = limit - right;
        if (left + slide < -limit) slide = -limit - left;
        slide /= k;
    }
    text.position.x = base + slide; text.scale.setScalar(big);
}

/**
 * Метка фактора.
 *
 * Раньше это был проволочный октаэдр в полупрозрачном шаре — форма из отладки
 * сцены, которая в кадре читается как служебный гизмо. Здесь метка сделана как
 * оптическое явление: точечное ядро, гало и тонкое кольце-визир. Ядро и гало
 * не тонмапятся, поэтому их подхватывает свечение и они выглядят источником
 * света, а не куском геометрии.
 */
export default function FactorMarker({
    position,
    factorId,
    label,
    reverseLabel,
    color = '#cfe6ff',
    reverseColor = '#7fd4ff',
    scale = 1,
    labelOffset = -0.72,
    hitRadius = 2.45,
    theme = 'dark',
    // В диорамах метку заслоняют деревья и башни: рисуем её поверх сцены и
    // с плотным контуром, чтобы подпись читалась и на небе, и на фасадах
    onTop = false,
    // Подпись сбоку от метки, наружу от фигуры: -1 — слева, 1 — справа,
    // 0 — под меткой
    side = 0,
    // Расстояние, с которого снят общий план. Ближе него метка не растёт на
    // экране: подойдя к органу вплотную, видишь орган, а не подпись
    fit = 0,
}) {
    const reversed = useStore((s) => !!s.reversedFactors[factorId]);
    const setActiveFactor = useStore((s) => s.setActiveFactor);
    const [hovered, setHovered] = useState(false);

    const haloRef = useRef();
    const ringRef = useRef();
    const outerRingRef = useRef();
    const coreRef = useRef();
    const rootRef = useRef();
    const textRef = useRef();

    const tex = useMemo(() => circleSprite(), []);
    const tone = reversed ? reverseColor : color;
    const seed = useMemo(() => Math.random() * Math.PI * 2, []);
    // На светлом фоне аддитивное смешивание не даёт ничего: прибавка к почти
    // белому остаётся белой, и метка пропадает. Там метка рисуется краской.
    const light = theme === 'light';
    const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    const depthTest = !onTop;
    const order = onTop ? 20 : 0;
    const font = (light ? 0.5 : 0.3) * scale;

    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        const pulse = 0.5 + Math.sin(t * 1.6 + seed) * 0.5;
        const target = hovered ? 1.35 : 1;
        if (fit && rootRef.current) {
            const far = state.camera.position.distanceTo(rootRef.current.getWorldPosition(AT));
            rootRef.current.scale.setScalar(THREE.MathUtils.clamp(far / fit, 0.12, 1));
        }

        fitLabel(textRef.current, rootRef.current, state, side * 0.6 * scale, font, onTop);

        if (haloRef.current) {
            const s = (1.15 + pulse * 0.22) * scale * target;
            haloRef.current.scale.set(s, s, s);
            haloRef.current.material.opacity = (light ? 0.1 + pulse * 0.1 : 0.16 + pulse * 0.14) * (hovered ? 1.8 : 1);
        }
        if (coreRef.current) {
            coreRef.current.material.opacity = 0.75 + pulse * 0.25;
        }
        if (ringRef.current) {
            ringRef.current.rotation.z += delta * 0.35;
            const s = THREE.MathUtils.lerp(ringRef.current.scale.x, target, Math.min(1, delta * 6));
            ringRef.current.scale.setScalar(s);
            ringRef.current.material.opacity = (light ? 0.6 : 0.32) + pulse * 0.16;
        }
        if (outerRingRef.current) {
            outerRingRef.current.rotation.z -= delta * 0.18;
            outerRingRef.current.material.opacity = (hovered ? 0.45 : (light ? 0.28 : 0.12)) + pulse * 0.06;
        }
    });

    useEffect(() => () => dropHoveredFactor(factorId), [factorId]);

    // Метки диорам рисуются после фокуса: подпись всегда резкая
    useLayoutEffect(() => { if (onTop) toHud(rootRef.current); }, [onTop]);

    // Открытый фактор забирает резкость на себя
    const opened = useStore((s) => s.activeFactorId === factorId);
    useEffect(() => {
        if (!opened || !rootRef.current) return undefined;
        focusOn(factorId, rootRef.current.getWorldPosition(new THREE.Vector3()));
        return () => releaseFocus(factorId);
    }, [opened, factorId]);

    const onOver = (e) => {
        e.stopPropagation();
        setHovered(true);
        setHoveredFactor(factorId);
        document.body.style.cursor = 'pointer';
    };
    const onOut = () => {
        setHovered(false);
        dropHoveredFactor(factorId);
        document.body.style.cursor = 'auto';
    };

    return (
        <group
            ref={rootRef}
            position={position}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); setActiveFactor(factorId); }}
            onPointerOver={onOver}
            onPointerOut={onOut}
        >
            {/* Ядро: маленькое и очень яркое — его подхватывает свечение */}
            <mesh ref={coreRef} scale={scale} renderOrder={order}>
                <sphereGeometry args={[0.085, 12, 10]} />
                <meshBasicMaterial color={tone} transparent opacity={0.9} toneMapped={false} depthWrite={false} depthTest={depthTest} />
            </mesh>

            <sprite ref={haloRef} scale={scale} renderOrder={order}>
                <spriteMaterial
                    map={tex}
                    color={tone}
                    transparent
                    opacity={0.35}
                    depthWrite={false}
                    toneMapped={false}
                    blending={blending}
                    depthTest={depthTest}
                />
            </sprite>

            {/* Визир: два тонких кольца, повёрнутых к камере */}
            <Billboard>
                <mesh ref={ringRef} scale={scale} raycast={() => null} renderOrder={order}>
                    <ringGeometry args={[0.38 * scale, 0.405 * scale, 64]} />
                    <meshBasicMaterial
                        color={tone}
                        transparent
                        opacity={0.4}
                        side={THREE.DoubleSide}
                        depthWrite={false}
                        depthTest={depthTest}
                        toneMapped={false}
                        blending={blending}
                    />
                </mesh>
                <mesh ref={outerRingRef} scale={scale} raycast={() => null} renderOrder={order}>
                    <ringGeometry args={[0.62 * scale, 0.632 * scale, 64, 1, 0, Math.PI * 1.35]} />
                    <meshBasicMaterial
                        color={tone}
                        transparent
                        opacity={0.16}
                        side={THREE.DoubleSide}
                        depthWrite={false}
                        depthTest={depthTest}
                        toneMapped={false}
                        blending={blending}
                    />
                </mesh>
            </Billboard>

            {/* Зона клика: с орбиты сама метка занимает единицы пикселей.
                visible={false} убирает её из отрисовки, но не из лучей: три
                проверяет видимость только при сборке списка на отрисовку, а
                Raycaster зовёт raycast независимо от неё. Прозрачный материал
                стоил по вызову отрисовки на каждую метку на каждом слое. */}
            <mesh visible={false}>
                <sphereGeometry args={[hitRadius, 8, 6]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>

            {/* Планета вращается вместе с метками: без Billboard подписи на
                дальнем полушарии читались бы зеркально */}
            <Billboard position={side ? [0, 0, 0] : [0, labelOffset * scale, 0]}>
                <Text
                    ref={textRef}
                    font="/Roboto-Regular.ttf"
                    fontSize={font}
                    letterSpacing={0.14}
                    /* На светлом теле подпись выходила пикселей в восемь и
                       сглаживанием размывалась в серый: крупнее, почти чёрная
                       и без прозрачности */
                    color={theme === 'light' ? '#0b1220' : tone}
                    fillOpacity={hovered || theme === 'light' ? 1 : 0.82}
                    anchorX={side ? (side > 0 ? 'left' : 'right') : 'center'}
                    anchorY={side ? 'middle' : 'top'}
                    /* Раньше контура: с контуром у текста два материала, и
                       свойство попадало в массив, а не в них — на лёгком
                       качестве сцена заслоняла буквы */
                    material-depthTest={depthTest}
                    outlineColor={theme === 'light' ? '#ffffff' : '#000000'}
                    outlineWidth={(onTop ? 0.045 : 0.014) * scale}
                    outlineOpacity={onTop ? 0.85 : 0.6}
                    renderOrder={order + 1}
                    raycast={() => null}
                >
                    {reversed ? (reverseLabel || label) : label}
                </Text>
            </Billboard>
        </group>
    );
}
