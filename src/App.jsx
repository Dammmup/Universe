import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html, PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import { useStore } from './store';
import { locationById } from './data/locations';
import { STAGE, STAGE_TITLES, isEarthStage } from './lib/stages';
import { SHOTS, earthWorld } from './lib/journey';
import { BODY_OVERVIEW } from './data/bodyLayers';
import Onboarding from './components/Onboarding';
import FactorModal from './components/FactorModal';
import Echoes from './components/Echoes';
import JourneyRail from './components/JourneyRail';
import FactTicker from './components/FactTicker';
import GuestBanner from './components/GuestBanner';
import FactorList from './components/FactorList';
import AchievementToasts from './components/AchievementToasts';
import SceneBoundary from './components/SceneBoundary';
import { lazyWithRetry } from './lib/lazyRetry';
import { LEVELS, scaleLabel } from './data/levels';
import { EYE } from './data/finalePlan';
import { bindDeepLink } from './lib/deeplink';
import FinaleSummary from './components/FinaleSummary';
import { SoundController } from './components/Sound';
import MesoPanel from './components/MesoPanel';
import { HumanPanel, MindPanel } from './components/HumanPanel';
import { ScenarioJournal, ScenarioModal } from './components/Scenarios';
import SceneVeil from './scenes/effects/SceneVeil';
import PostFX from './scenes/effects/PostFX';
import { veilPreset } from './lib/veilPresets';
import { watchReducedMotion } from './lib/motion';
import { installSoftShadows } from './lib/softShadows';
import { QUALITY_FORCED } from './lib/quality';
import gsap from 'gsap';

installSoftShadows();

const loadBigBang = () => import('./scenes/BigBang');
const loadCosmos = () => import('./scenes/Cosmos');
const loadPlanet = () => import('./scenes/Planet');
const loadMicroCosmos = () => import('./scenes/MicroCosmos');
const loadHumanBody = () => import('./scenes/HumanBody');
const loadMind = () => import('./scenes/Mind');
const loadFinale = () => import('./scenes/Finale');
const loadMillennium = () => import('./scenes/Millennium');
const loadLocation = () => import('./scenes/Location');

const BigBang = lazyWithRetry(loadBigBang);
const Cosmos = lazyWithRetry(loadCosmos);
const Planet = lazyWithRetry(loadPlanet);
const MicroCosmos = lazyWithRetry(loadMicroCosmos);
const HumanBody = lazyWithRetry(loadHumanBody);
const Mind = lazyWithRetry(loadMind);
const Finale = lazyWithRetry(loadFinale);
const Location = lazyWithRetry(loadLocation);
const Millennium = lazyWithRetry(loadMillennium);
// Панель тянет за собой симуляцию — до итога она не нужна
const MillenniumPanel = lazyWithRetry(() => import('./components/MillenniumPanel'));

/**
 * Порядок слоёв — в lib/stages.js. Человек стоит перед клеткой: масштаб
 * убывает монотонно. Заголовки слоёв (STAGE_TITLES) всплывают в момент
 * перехода, пока кадр залит вуалью.
 */
const HUMAN_STAGE = STAGE.HUMAN;
const CELL_STAGE = STAGE.CELL;
const MIND_STAGE = STAGE.MIND;
const FINALE_STAGE = STAGE.FINALE;

/**
 * Ограничивает разрешение рендера на слабых машинах и следит за потерей
 * контекста WebGL: без восстановления сцена оставалась бы чёрным экраном.
 */
function RendererGuard() {
    const { gl, scene, camera, invalidate, get } = useThree();

    useEffect(() => {
        // В разработке отдаём рендерер наружу: так видно draw calls, число
        // треугольников и объём текстур без ручного инструментирования сцены.
        if (import.meta.env.DEV) {
            window.realityRenderer = { gl, scene, camera, get controls() { return get().controls; } };
        }
    }, [gl, scene, camera, get]);

    useEffect(() => {
        const canvas = gl.domElement;

        const onLost = (event) => {
            // Обязательно отменяем событие, иначе браузер не станет восстанавливать контекст
            event.preventDefault();
            console.warn('WebGL-контекст потерян, ожидаем восстановления');
        };
        const onRestored = () => {
            console.warn('WebGL-контекст восстановлен');
            invalidate();
        };

        canvas.addEventListener('webglcontextlost', onLost, false);
        canvas.addEventListener('webglcontextrestored', onRestored, false);
        return () => {
            canvas.removeEventListener('webglcontextlost', onLost);
            canvas.removeEventListener('webglcontextrestored', onRestored);
        };
    }, [gl, invalidate]);

    return null;
}

/**
 * Фон сцены меняется не переключателем, а плавным переходом цвета: иначе
 * чёрный микромир и белый антропо-уровень стыкуются вспышкой на один кадр.
 */
/** Обработчик касаний живёт вне холста, а управление камерой — внутри. */
function ControlsBridge({ target }) {
    const controls = useThree((s) => s.controls);
    useEffect(() => { target.current = controls; }, [controls, target]);
    return null;
}

function SceneBackground() {
    const stage = useStore((s) => s.stage);
    const location = useStore((s) => s.location);
    const { scene } = useThree();
    const target = useRef(new THREE.Color('#000000'));
    const current = useRef(new THREE.Color('#000000'));

    useEffect(() => {
        // В диораме фон совпадает с горизонтом неба: под вуалью стык незаметен
        const horizon = locationById(location)?.horizon;
        target.current.set(horizon ?? (stage === HUMAN_STAGE ? '#e9edf4' : '#000000'));
        // У разума свой фон-сфера, который красит режим сети; здесь — только тьма под ним
    }, [stage, location]);

    useEffect(() => {
        scene.background = current.current;
        return () => { scene.background = null; };
    }, [scene]);

    useFrame((_, delta) => {
        current.current.lerp(target.current, Math.min(1, delta * 1.6));
    });

    return null;
}

/**
 * Настройки камеры по слоям. Фокус и контактные тени — там, где сцена стоит
 * на земле: в диорамах. Подписи у тела, клетки и сети рисуются вместе со
 * сценой, и диафрагма размыла бы их; у тела остаются только тени в складках.
 * exposure — насколько автоэкспозиции можно отойти от задуманной яркости.
 */
function lensFor(stage, location, optics) {
    if (location) return { shade: optics ? 0.85 : 0, shadeRadius: 1.8, aperture: optics ? locationById(location)?.shot.aperture ?? 0.0022 : 0, exposure: [0.74, 1.5] };
    if (stage === HUMAN_STAGE) return { shade: optics ? 0.7 : 0, shadeRadius: 0.32, exposure: [1, 1] };
    // Клетка под микроскопом: резкость тонкая, ткань за ней — мягкие пятна
    if (stage === CELL_STAGE) return { shade: optics ? 0.6 : 0, shadeRadius: 0.3, aperture: optics ? 0.0032 : 0, exposure: [1, 1] };
    if (isEarthStage(stage)) return { exposure: [0.8, 1.35] };
    if (stage === STAGE.COSMOS || stage === FINALE_STAGE) return { exposure: [0.8, 1.15] };
    return { exposure: [1, 1] };
}

/** Точка, к которой камера летит на каждом слое — центр композиции кадра. */
const STAGE_SHOTS = {
    [STAGE.SINGULARITY]: { pos: [0, 0, 5], look: [0, 0, 0], fov: 60 },
    [STAGE.COSMOS]: SHOTS.cosmos,
    [HUMAN_STAGE]: BODY_OVERVIEW,
    // Разум: мозг слева и чуть спереди — подписанные нейроны ближе к зрителю
    [MIND_STAGE]: { pos: [12.8, 1.9, 8.5], look: [0, -0.9, 0], fov: 50 },
    // Точка взгляда опущена ниже центра клетки: так она сидит выше в кадре,
    // и нижние подписи не наезжают на строку интерфейса
    [CELL_STAGE]: { pos: [0, 0.6, 12.4], look: [0, -1.45, 0], fov: 58 },
    // Финал: кольцо миров само раскладывается под размер экрана (data/finalePlan.js)
    [FINALE_STAGE]: { pos: [0, 0, EYE.distance], look: [0, 0, 0], fov: EYE.fov, fixedFov: true },
};

/**
 * Вертикальный экран. Широкие кадры на телефоне компенсируются расширением
 * угла (fovForAspect), и вертикальным объектам это вредит: фигура и клетка
 * съёживались до половины высоты, а над ними висела пустая треть экрана.
 * Здесь кадры для узкого экрана с углом «как есть» (fixedFov): объект
 * крупнее и стоит выше нижней панели. Космос снят сверху — эллипс орбит
 * становится круглее и помещается по ширине, Земля не уходит за край.
 */
const TALL_ASPECT = 0.9;
const TALL_QUERY = `(max-aspect-ratio: ${TALL_ASPECT * 10}/10)`;
/** Панель машины времени уходит вниз не только на вертикальном экране */
const isStacked = () => window.innerWidth < 1024;

const TALL_SHOTS = {
    [STAGE.COSMOS]: SHOTS.cosmosTall,
    [HUMAN_STAGE]: { pos: [0, -1.2, 14.6], look: [0, -1.3, 0], fov: 50, fixedFov: true },
    [CELL_STAGE]: { pos: [0.3, -0.8, 14.8], look: [0.3, -2.2, 0], fov: 78, fixedFov: true },
    [MIND_STAGE]: { pos: [15.2, 0.4, 14.2], look: [0, -2.5, 0], fov: 57, fixedFov: true },
};

/** Машина времени: планета целиком, на телефоне — над панелью. */
const MILLENNIUM_SHOTS = {
    wide: { pos: [0, 0.3, 8.6], look: [0, -0.22, 0], fov: 41 },
    tall: { pos: [0, -1.6, 9.6], look: [0, -2.35, 0], fov: 53, fixedFov: true },
};
const millenniumShot = (tall) => (tall || isStacked() ? MILLENNIUM_SHOTS.tall : MILLENNIUM_SHOTS.wide);

/** Кадр слоя с учётом ориентации экрана. */
const shotFor = (stage, tall) => (tall && TALL_SHOTS[stage]) || STAGE_SHOTS[stage];

/**
 * Откуда начинается въезд в слой. Кадр открывается уже в движении: камера
 * подъезжает к финальной точке, пока вуаль сходит, — из-за этого переход
 * читается как продолжение полёта, а не как появление новой картинки.
 */
const STAGE_ENTRIES = {
    [STAGE.SINGULARITY]: [0, 0, 16],
    [STAGE.COSMOS]: [0, 46, 165],
    [HUMAN_STAGE]: [0, 1.4, 24],
    [CELL_STAGE]: [0, 3.4, 30],
    [MIND_STAGE]: [2.4, 1.2, 2.2],
    [FINALE_STAGE]: [0, 2.4, 21],
};

/**
 * Кадры сняты под широкий экран. На вертикальном телефоне тот же угол по
 * вертикали даёт втрое меньший охват по горизонтали: планета, подписи слоёв и
 * фигура целиком уходили за края. Поле зрения расширяется так, чтобы
 * горизонтальный охват остался прежним, с потолком против рыбьего глаза.
 */
const DESIGN_ASPECT = 1.6;
const MAX_FOV = 84;

/** Угол кадра на этом экране: широкие кадры расширяются, вертикальные — нет. */
function fovForShot(shot, aspect) {
    return shot.fixedFov ? shot.fov : fovForAspect(shot.fov, aspect);
}

function fovForAspect(fov, aspect) {
    if (!aspect || aspect >= DESIGN_ASPECT) return fov;
    const half = THREE.MathUtils.degToRad(fov * 0.5);
    // Компенсируем не всю разницу, а её корень. Полная компенсация сохраняет
    // горизонтальный охват буквально — и раздувает угол так, что фигура
    // съёживается в точку посреди пустого вертикального кадра.
    const widened = Math.atan(Math.tan(half) * Math.sqrt(DESIGN_ASPECT / aspect));
    return Math.min(MAX_FOV, THREE.MathUtils.radToDeg(widened) * 2);
}

/**
 * Киношный путь камеры.
 * 1→2: пролёт к Земле в Солнечной системе, затем наезд до портрета планеты.
 * 2→3: камера стоит, Земля поворачивается к городам.
 * Остальные стыки накрыты вуалью, и камера продолжает движение сквозь неё.
 */
/**
 * Стоит ли указатель над тем, что само прокручивается: журнал, летопись,
 * карточка. Там колесо и свайп листают текст, а не слои пути.
 */
function inScrollable(target) {
    for (let el = target; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return true;
    }
    return false;
}

function JourneyCamera({ tall }) {
    const stage = useStore((s) => s.stage);
    const approaching = useStore((s) => s.approachingEarth);
    const shift = useStore((s) => s.shift);
    const location = useStore((s) => s.location);
    const calm = useStore((s) => s.calm);
    const finishEarthApproach = useStore((s) => s.finishEarthApproach);
    const setFreeLook = useStore((s) => s.setFreeLook);
    const { camera } = useThree();
    // Отсчёт — от начала пути, а не от текущего слоя: путь, открытый по
    // ссылке (#finale), монтирует холст уже на нужном слое, и камера, решив,
    // что ничего не менялось, оставалась в стартовой точке сингулярности
    const prevStage = useRef(STAGE.SINGULARITY);
    const prevApproach = useRef(approaching);
    const prevLocation = useRef(null);
    const look = useRef(new THREE.Vector3(0, 0, 0));
    const aimLookAt = useRef(true);
    const unlockTimer = useRef(null);

    // Текущий кадр: при повороте экрана угол пересчитывается по нему
    const currentShot = useRef({ fov: 60 });

    const tweenTo = useCallback((shot, duration, ease = 'power2.inOut', keepAim = true) => {
        currentShot.current = shot;
        gsap.killTweensOf(camera.position);
        gsap.killTweensOf(camera);
        gsap.killTweensOf(look.current);
        if (unlockTimer.current) unlockTimer.current.kill();
        aimLookAt.current = true;
        setFreeLook(false);
        camera.fov = camera.fov || 60;

        const release = () => {
            if (!keepAim) {
                aimLookAt.current = false;
                setFreeLook(true);
            }
        };

        gsap.to(camera.position, {
            x: shot.pos[0],
            y: shot.pos[1],
            z: shot.pos[2],
            duration,
            ease,
            onComplete: release,
        });
        gsap.to(look.current, { x: shot.look[0], y: shot.look[1], z: shot.look[2], duration, ease });
        gsap.to(camera, {
            fov: fovForShot(shot, camera.aspect),
            duration,
            ease,
            onUpdate: () => camera.updateProjectionMatrix(),
        });
        // Если позицию камеры перебьёт другой твин, onComplete мог не прийти —
        // таймер всё равно отдаёт мышь.
        unlockTimer.current = gsap.delayedCall(duration + 0.12, release);
    }, [camera, setFreeLook]);

    // Разгон в момент заливки кадра: вниз по масштабу камера ускоряется
    // «внутрь», вверх — отрывается назад. Вспышка перестаёт быть статичной.
    useEffect(() => {
        if (!shift) return undefined;
        // В спокойном режиме разгона нет вовсе: именно бросок камеры внутрь
        // кадра под вспышкой и укачивает сильнее всего
        if (calm) return undefined;
        const preset = veilPreset(shift.kind);
        // Вниз по масштабу камера падает внутрь кадра, наверх — отрывается
        // назад. Направление берём из самого перехода, а не из типа вуали:
        // одна и та же вуаль обслуживает оба направления между телом и
        // клеткой. Взрыв — исключение, он сам расталкивает камеру от центра.
        const commit = shift.commit;
        const target = commit?.type === 'stage' ? commit.to : null;
        let inward;
        if (shift.kind === 'bang') inward = false;
        // Нырок в локацию — вниз к земле, выход на карту — отрыв назад
        else if (commit?.type === 'location') inward = !!commit.id;
        else if (commit?.type === 'millennium') inward = commit.open;
        else inward = target === null || target > prevStage.current;

        const dir = new THREE.Vector3().subVectors(look.current, camera.position);
        const dist = dir.length();
        if (dist < 0.001) return undefined;
        dir.normalize();

        const travel = inward ? dist * 0.55 : -dist * 0.5;
        const end = camera.position.clone().addScaledVector(dir, travel);

        gsap.killTweensOf(camera.position);
        gsap.to(camera.position, {
            x: end.x,
            y: end.y,
            z: end.z,
            duration: preset.cover,
            ease: inward ? 'power3.in' : 'power2.in',
        });
        return undefined;
        // Реагируем только на запуск нового перехода
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shift?.token]);

    useEffect(() => {
        const from = prevStage.current;
        const wasApproaching = prevApproach.current;
        prevStage.current = stage;
        prevApproach.current = approaching;

        // Длительность въезда: пока вуаль сходит, камера должна ещё ехать
        const veil = shift ? veilPreset(shift.kind, calm) : null;
        const arrival = veil ? veil.hold + veil.reveal + 0.35 : 1.4;

        // Пролёт к живой Земле, пока ещё видна Солнечная система
        if (approaching && !wasApproaching) {
            const earth = earthWorld.clone();
            // Подлёт сбоку от Солнца: точно «из-за Земли» зритель упирался в
            // ночную сторону, а так видит рассвет. Из двух боков — ближний.
            const up = new THREE.Vector3(0, 1, 0);
            const end = [1.75, -1.75]
                .map((turn) => earth.clone().normalize().applyAxisAngle(up, turn).multiplyScalar(2.9).add(earth).addScaledVector(up, 0.8))
                .sort((a, b) => a.distanceTo(camera.position) - b.distanceTo(camera.position))[0];
            gsap.killTweensOf(camera.position);
            gsap.killTweensOf(look.current);
            gsap.killTweensOf(camera);
            if (unlockTimer.current) unlockTimer.current.kill();
            aimLookAt.current = true;
            setFreeLook(false);
            gsap.to(camera.position, {
                x: end.x,
                y: end.y,
                z: end.z,
                duration: 2.6,
                ease: 'power3.in',
            });
            gsap.to(look.current, {
                x: earth.x,
                y: earth.y,
                z: earth.z,
                duration: 1.6,
                ease: 'power2.inOut',
            });
            gsap.to(camera, {
                fov: fovForAspect(40, camera.aspect),
                duration: 2.6,
                ease: 'power2.in',
                onUpdate: () => camera.updateProjectionMatrix(),
                onComplete: () => finishEarthApproach(),
            });
            return undefined;
        }

        // Космос → детальная Земля. Подмена сцены уже накрыта вуалью, поэтому
        // камеру можно поставить в стартовую точку и продолжить наезд.
        if (wasApproaching && !approaching && stage === STAGE.PLANET) {
            camera.position.set(...SHOTS.fromSpace.pos);
            look.current.set(...SHOTS.fromSpace.look);
            camera.fov = fovForAspect(SHOTS.fromSpace.fov, camera.aspect);
            camera.updateProjectionMatrix();
            tweenTo(SHOTS.earth, Math.max(arrival, 2.0), 'power2.out', false);
            return undefined;
        }

        if (stage === from && approaching === wasApproaching) return undefined;

        // Между слоями планеты камера стоит, крутится сам глобус
        if (isEarthStage(stage) && isEarthStage(from)) {
            return undefined;
        }

        if (isEarthStage(stage) && !approaching) {
            camera.position.set(...SHOTS.fromSpace.pos);
            look.current.set(...SHOTS.fromSpace.look);
            camera.fov = fovForAspect(SHOTS.fromSpace.fov, camera.aspect);
            camera.updateProjectionMatrix();
            tweenTo(SHOTS.earth, Math.max(arrival, 2.0), 'power2.out', false);
            return undefined;
        }

        const shot = shotFor(stage, tall);
        if (!shot) return undefined;

        // В спокойном режиме въезда нет: камера появляется почти на месте.
        // Сокращать время пролёта тут нельзя — от этого он стал бы резче, а не
        // спокойнее; убираем саму дистанцию.
        const entry = calm ? null : STAGE_ENTRIES[stage];
        if (entry && shift) {
            // Под вуалью ставим камеру в точку въезда — зритель этого не видит
            camera.position.set(...entry);
            look.current.set(...shot.look);
            camera.fov = fovForShot({ ...shot, fov: Math.min(shot.fov + 12, 85) }, camera.aspect);
            camera.updateProjectionMatrix();
        } else if (shift) {
            camera.position.set(...shot.pos);
            look.current.set(...shot.look);
            camera.fov = fovForShot(shot, camera.aspect);
            camera.updateProjectionMatrix();
        }

        tweenTo(shot, arrival, 'power2.out', false);
        return undefined;
        // shift читаем как «есть ли активная вуаль», перезапуск от него не нужен
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stage, approaching, camera, finishEarthApproach, setFreeLook, tweenTo]);
    // tall читается в момент въезда; смену ориентации ведёт эффект ниже

    // Локации мезо-уровней: под вуалью камера ставится высоко над местностью
    // и опускается к кадру диорамы; при выходе — снова портрет планеты.
    useEffect(() => {
        const before = prevLocation.current;
        prevLocation.current = location;
        if (before === location) return undefined;

        const veil = shift ? veilPreset(shift.kind, calm) : null;
        const arrival = veil ? veil.hold + veil.reveal + 0.35 : 1.4;
        const place = locationById(location);

        if (place) {
            const { shot } = place;
            camera.position.set(shot.pos[0] * 1.2, shot.pos[1] + 22, shot.pos[2] + 26);
            look.current.set(...shot.look);
            camera.fov = fovForAspect(Math.min(shot.fov + 12, 80), camera.aspect);
            camera.updateProjectionMatrix();
            tweenTo(shot, Math.max(arrival, 2.3), 'power2.out', false);
            return undefined;
        }

        if (isEarthStage(stage)) {
            camera.position.set(...SHOTS.fromSpace.pos);
            look.current.set(...SHOTS.fromSpace.look);
            camera.fov = fovForAspect(SHOTS.fromSpace.fov, camera.aspect);
            camera.updateProjectionMatrix();
            tweenTo(SHOTS.earth, Math.max(arrival, 2.0), 'power2.out', false);
        }
        return undefined;
        // shift читаем как «есть ли активная вуаль», перезапуск от него не нужен
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location, stage, camera, tweenTo]);

    // Машина времени и возврат из неё — подмена кадра внутри итога
    const millennium = useStore((s) => s.millennium);
    const prevMillennium = useRef(false);
    useEffect(() => {
        const before = prevMillennium.current;
        prevMillennium.current = millennium;
        if (before === millennium || stage !== STAGE.FINALE) return;
        const shot = millennium ? millenniumShot(tall) : shotFor(stage, tall);
        camera.position.set(shot.pos[0], shot.pos[1] + 1.2, calm ? shot.pos[2] : shot.pos[2] * 2.2);
        look.current.set(...shot.look);
        camera.fov = fovForShot(shot, camera.aspect);
        camera.updateProjectionMatrix();
        tweenTo(shot, 2.2, 'power2.out', false);
    }, [millennium, stage, camera, tall, calm, tweenTo]);

    // Поворот телефона меняет соотношение сторон, а значит и нужный угол
    const viewport = useThree((s) => s.size);
    useEffect(() => {
        camera.fov = fovForShot(currentShot.current, camera.aspect);
        camera.updateProjectionMatrix();
    }, [viewport, camera]);

    // Экран перевернули из вертикали в горизонталь или обратно — у слоя
    // другой кадр, камера переезжает в него. Во время переходов и в
    // диорамах кадр ведёт кто-то другой.
    const prevTall = useRef(tall);
    useEffect(() => {
        if (prevTall.current === tall) return;
        prevTall.current = tall;
        const state = useStore.getState();
        if (state.shift || state.location || state.approachingEarth) return;
        if (state.millennium) {
            tweenTo(millenniumShot(tall), 0.9, 'power2.inOut', false);
            return;
        }
        if (!TALL_SHOTS[state.stage]) return;
        tweenTo(shotFor(state.stage, tall), 0.9, 'power2.inOut', false);
    }, [tall, tweenTo]);

    useFrame(() => {
        if (aimLookAt.current) camera.lookAt(look.current);
    });

    return null;
}

export default function App() {
    // Отдельные селекторы вместо всего стора: клик по фактору больше не
    // перерисовывает дерево сцены целиком.
    const stage = useStore((s) => s.stage);
    const isExploded = useStore((s) => s.isExploded);
    const activeFactorId = useStore((s) => s.activeFactorId);
    const location = useStore((s) => s.location);
    const scenarioOpen = useStore((s) => s.scenarioQueue.length > 0);
    const approachingEarth = useStore((s) => s.approachingEarth);
    const freeLook = useStore((s) => s.freeLook);
    const shift = useStore((s) => s.shift);
    const nextStage = useStore((s) => s.nextStage);
    const millennium = useStore((s) => s.millennium);

    // Сенсорный экран меняет и управление, и формулировки подсказок: «скролль»
    // и «наведи курсор» на телефоне ничего не значат
    // Режим качества: высокий по умолчанию, низкий — если кадры проседают
    // (PerformanceMonitor ниже), выбран кнопкой «Качество» или задан ?quality=low.
    // Живёт в сторе: сцены читают его при монтаже (lib/quality.js помнит выбор)
    const quality = useStore((s) => s.quality);
    const lowQuality = quality === 'low';

    // Следим за сменой, а не читаем один раз: в адаптивном режиме браузера
    // устройство переключают без перезагрузки, и сцена оставалась с
    // настольным управлением на сенсорном экране
    const [isTouch, setIsTouch] = useState(() => (typeof window === 'undefined'
        ? false
        : (window.matchMedia?.('(pointer: coarse)').matches ?? 'ontouchstart' in window)));
    useEffect(() => {
        const mq = window.matchMedia?.('(pointer: coarse)');
        if (!mq) return undefined;
        const onChange = () => setIsTouch(mq.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);
    const controlsRef = useRef(null);
    const [opticsOn, setOpticsOn] = useState(true);

    // Вертикальный экран: у тела, клетки и космоса для него свои кадры
    const [tall, setTall] = useState(() => (typeof window !== 'undefined' && !!window.matchMedia?.(TALL_QUERY).matches));
    useEffect(() => {
        const mq = window.matchMedia?.(TALL_QUERY);
        if (!mq) return undefined;
        const onChange = () => setTall(mq.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);

    const shifting = !!shift;
    const lens = lensFor(stage, location, opticsOn && !lowQuality);
    const activePlace = locationById(location);
    // Облёт крутится вокруг той же точки, куда смотрит кадр: иначе управление,
    // перехватив камеру после наезда, дёргало бы взгляд
    const orbitLook = (millennium ? millenniumShot(tall) : shotFor(stage, tall))?.look ?? [0, 0, 0];

    // Заголовок слоя, в который идёт переход. Нырок в локацию титруется её именем.
    const incomingStage = shift?.commit?.type === 'stage' ? shift.commit.to : stage;
    const incomingPlace = shift?.commit?.type === 'location' ? locationById(shift.commit.id) : null;
    const title = incomingPlace
        ? { kicker: incomingPlace.place, title: incomingPlace.title }
        : shift?.commit?.type === 'millennium' && shift.commit.open
            ? { kicker: 'Что будет дальше', title: 'Тысяча лет' }
        : (shift?.commit?.type === 'location' ? { kicker: STAGE_TITLES[stage].kicker, title: 'Карта планеты' } : STAGE_TITLES[incomingStage]);

    const onCanvasCreated = useCallback(({ gl }) => {
        // Подуровни тела снимаются плоскостью отсечения — её нужно разрешить
        gl.localClippingEnabled = true;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
    }, []);

    const onPointerMissed = useCallback(() => {
        const state = useStore.getState();
        if (state.activeFactorId) state.clearFactor();
        if (state.finaleFocus) state.setFinaleFocus(null);
    }, []);

    // Метка под курсором размонтируется вместе со сценой (клик по локации,
    // смена слоя), а pointerout R3F ей уже не пришлёт: курсор оставался
    // «рукой» над пустым кадром. Любая смена кадра возвращает обычный.
    useEffect(() => {
        document.body.style.cursor = 'auto';
    }, [stage, location, shifting]);

    // Системную настройку «меньше движения» меняют на ходу — путь не должен
    // требовать перезагрузки, чтобы её заметить
    useEffect(() => watchReducedMotion(useStore.getState().setCalm), []);

    // Адрес места: `#society/tokyo` открывает путь сразу там, а каждый шаг
    // переписывает адрес — перезагрузка больше не отбрасывает к взрыву
    useEffect(() => bindDeepLink(), []);

    // Модели тела весят несколько мегабайт: качаем их, когда зритель уже на
    // планете, — к антропо-уровню тело собрано, а первый экран не ждёт
    const nearHuman = stage >= STAGE.PLANET && stage <= HUMAN_STAGE;
    useEffect(() => {
        if (nearHuman) import('./lib/humanAssets').then(({ requestHuman }) => requestHuman());
    }, [nearHuman]);
    // Мозг и клетка — ещё пять мегабайт: их очередь, когда зритель у тела
    const nearCell = stage >= HUMAN_STAGE && stage <= CELL_STAGE;
    useEffect(() => {
        if (!nearCell) return;
        import('./lib/mindAssets').then(({ requestMind }) => requestMind()).catch(() => {});
        import('./lib/cellAssets').then(({ requestCell }) => requestCell()).catch(() => {});
    }, [nearCell]);

    // Сцены подгружаем заранее: иначе чанк грузится в момент перехода и вместо
    // кинематографичной стыковки зритель видит спиннер Suspense.
    useEffect(() => {
        const idle = window.requestIdleCallback ?? ((cb) => setTimeout(cb, 400));
        const handle = idle(() => {
            loadCosmos();
            loadPlanet();
            loadMicroCosmos();
            loadHumanBody();
            loadMind();
            loadFinale();
            loadLocation();
            loadMillennium();
        });
        return () => {
            if (window.cancelIdleCallback) window.cancelIdleCallback(handle);
        };
    }, []);

    useEffect(() => {
        // Один жест колеса/тачпада/свайпа = одна стадия. Инерция тачпада иначе
        // проскакивает слой цивилизации: природа и общество делят одну планету,
        // а через 1.2с лок отпускался, пока пальцы ещё едут.
        let gestureLocked = false;
        let idleTimer = null;
        let holdUntil = 0;

        const relock = () => {
            const remaining = Math.max(0, holdUntil - performance.now());
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
                gestureLocked = false;
            }, Math.max(remaining, 420));
        };

        /** Общий шаг по пути: колесо и свайп делают ровно одно и то же. */
        const step = (forward) => {
            const state = useStore.getState();
            // Пока идёт переход, жесты не копятся в очередь
            if (state.shift) return;

            if (!gestureLocked) {
                gestureLocked = true;
                const from = state.stage;

                if (forward) {
                    if (from === STAGE.SINGULARITY && !state.isExploded) {
                        state.triggerBang();
                    } else {
                        state.nextStage();
                    }
                } else {
                    state.prevStage();
                }

                const after = useStore.getState();
                const to = after.stage;
                let holdMs;
                if (after.approachingEarth) {
                    // Пролёт сквозь систему + вспышка атмосферы
                    holdMs = 5200;
                } else if (after.shift) {
                    const preset = veilPreset(after.shift.kind, after.calm);
                    holdMs = (preset.cover + preset.hold + preset.reveal) * 1000 + 250;
                } else if (!after.location && (isEarthStage(from) || isEarthStage(to))) {
                    // 2↔3 крутят одну планету ~2.4с
                    holdMs = 2600;
                } else {
                    holdMs = 1300;
                }
                holdUntil = performance.now() + holdMs;
            }

            relock();
        };

        const handleWheel = (e) => {
            // Ctrl/Cmd + колесо и pinch оставляем OrbitControls как зум
            if (e.ctrlKey || e.metaKey) return;
            if (inScrollable(e.target)) return;

            // Единый порог на всех слоях. Отдельный порог 320 на микро-уровне
            // отдавал колесо зуму, но реальная мышь шлёт 120 — из клетки нельзя
            // было уйти ни вперёд, ни назад, и микромир «вылезал» второй раз
            // при возврате с антропо-уровня. Зум остался на Ctrl + колесо.
            const threshold = useStore.getState().stage >= STAGE.COSMOS ? 40 : 5;
            if (Math.abs(e.deltaY) < threshold) return;

            e.preventDefault();
            e.stopPropagation();
            step(e.deltaY > 0);
        };

        // ─── Касания ──────────────────────────────────────────────────────
        // Один палец: вбок — вращать сцену (Землю, тело, сеть), вверх-вниз —
        // шаг по пути. Направление решается один раз, на первых 12 пикселях,
        // и до конца жеста не меняется: раньше оно оценивалось только по
        // итогу, и косой жест «вбок» листал слой, а вращать одним пальцем
        // было нельзя вовсе. Два пальца — полный облёт и зум.
        let touch = null;

        /** Вернуть управлению камеры всё, что жест у него забрал. */
        const release = () => {
            const c = controlsRef.current;
            const saved = touch?.saved;
            if (c && saved) {
                c.minPolarAngle = saved.min;
                c.maxPolarAngle = saved.max;
                c.enableRotate = saved.rotate;
            }
        };

        const onTouchStart = (e) => {
            // Второй палец: жест становится облётом, ограничения снимаются
            if (e.touches.length !== 1 || e.target?.closest?.('button, input, summary') || inScrollable(e.target)) {
                release();
                touch = null;
                return;
            }
            const point = e.touches[0];
            touch = { x: point.clientX, y: point.clientY, at: performance.now(), dir: null, saved: null };
            // Одним пальцем камера крутится только вокруг вертикали: наклон
            // достался бы и свайпу по пути, и слой листался бы с рывком кадра
            const c = controlsRef.current;
            if (c) {
                touch.saved = { min: c.minPolarAngle, max: c.maxPolarAngle, rotate: c.enableRotate };
                const polar = c.getPolarAngle();
                c.minPolarAngle = polar;
                c.maxPolarAngle = polar;
            }
        };

        const onTouchMove = (e) => {
            if (!touch || e.touches.length !== 1 || touch.dir) return;
            const point = e.touches[0];
            const dx = point.clientX - touch.x;
            const dy = point.clientY - touch.y;
            if (Math.hypot(dx, dy) < 12) return;
            touch.dir = Math.abs(dy) > Math.abs(dx) * 1.3 ? 'v' : 'h';
            // Свайп по пути сцену не вертит
            if (touch.dir === 'v' && controlsRef.current) controlsRef.current.enableRotate = false;
        };

        const onTouchEnd = (e) => {
            const start = touch;
            release();
            touch = null;
            // Касание без движения — тап по фактору; жест вбок — вращение
            if (!start || start.dir !== 'v') return;

            const point = e.changedTouches[0];
            const dy = point.clientY - start.y;
            const elapsed = performance.now() - start.at;

            // Решительный: медленное ведение пальцем — это разглядывание
            if (Math.abs(dy) < 60 || elapsed > 900) return;

            step(dy < 0);
        };

        const onTouchCancel = () => {
            release();
            touch = null;
        };

        // ─── Клавиатура ───────────────────────────────────────────────────
        // Путь проходился только колесом и свайпом: с клавиатуры добраться
        // дальше первого слоя было нельзя вообще.
        const FORWARD_KEYS = new Set(['ArrowDown', 'ArrowRight', 'PageDown', ' ', 'Spacebar']);
        const BACK_KEYS = new Set(['ArrowUp', 'ArrowLeft', 'PageUp']);

        const onKeyDown = (e) => {
            // Модификаторы отданы браузеру и зуму, автоповтор от зажатой
            // клавиши не должен проматывать путь насквозь
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;

            // Пока фокус в поле или на кнопке, клавиши принадлежат им
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
            if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter')) return;

            // Цифры — прыжок на уровень по карте пути: 1 — начало, 9 — итог.
            // По коду клавиши, а не по символу: на русской раскладке тоже
            const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
            if (digit) {
                e.preventDefault();
                useStore.getState().jumpTo(Number(digit[2]) - 1);
                return;
            }

            // R — перевернуть открытый фактор (на русской раскладке это «К»)
            if (e.code === 'KeyR') {
                const state = useStore.getState();
                if (state.activeFactorId && !state.scenarioQueue.length) {
                    e.preventDefault();
                    state.toggleReverse();
                }
                return;
            }

            const forward = FORWARD_KEYS.has(e.key);
            const back = BACK_KEYS.has(e.key);
            if (!forward && !back) return;

            e.preventDefault();
            step(forward);
        };

        window.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        window.addEventListener('touchstart', onTouchStart, { passive: true });
        window.addEventListener('touchmove', onTouchMove, { passive: true });
        window.addEventListener('touchend', onTouchEnd, { passive: true });
        window.addEventListener('touchcancel', onTouchCancel, { passive: true });
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('wheel', handleWheel, { capture: true });
            window.removeEventListener('touchstart', onTouchStart);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onTouchEnd);
            window.removeEventListener('touchcancel', onTouchCancel);
            window.removeEventListener('keydown', onKeyDown);
            if (idleTimer) clearTimeout(idleTimer);
        };
    }, []);

    return (
        <div className={`relative w-screen h-dvh overflow-hidden touch-none font-sans transition-colors duration-[1200ms] ${stage === HUMAN_STAGE ? 'bg-[#e9edf4] text-slate-950' : 'bg-black text-white'}`}>

            {/* Диктору: где ты сейчас. Объявляется при каждой смене слоя */}
            <p className="sr-only" aria-live="polite">
                {shifting ? '' : `${STAGE_TITLES[stage].kicker}: ${activePlace ? `${activePlace.title}, ${activePlace.place}` : STAGE_TITLES[stage].title}${LEVELS[stage]?.power !== null && LEVELS[stage] ? `. Масштаб ${scaleLabel(LEVELS[stage].power)}` : ''}`}
            </p>
            <FactorList hidden={!isExploded || shifting} />

            {/* 3D Canvas */}
            <div className="absolute inset-0" role="img" aria-label={`Трёхмерная сцена: ${STAGE_TITLES[stage].title}`}>
                <Canvas
                    /* Смена качества пересоздаёт холст целиком. Safari (и на
                       iPhone) после переключения теней, разрешения или свечения
                       на живом контексте продолжал рисовать кадр, но перестал
                       его показывать — экран оставался чёрным. Холст, сразу
                       созданный в низком качестве, работает. */
                    key={quality}
                    /* Режим basic отдаёт шейдеру саму глубину — на ней
                       построены мягкие тени (lib/softShadows.js) */
                    shadows={lowQuality ? false : 'basic'}
                    camera={{ position: [0, 0, 5], fov: 60, near: 0.1, far: 1400 }}
                    /* Ниже одного пикселя на точку экрана картинка
                       мылилась: монитор производительности на телефоне
                       почти всегда уводил в низкое качество, а там было 0.75.
                       Экономим на свечении и тенях, а не на резкости. */
                    dpr={lowQuality ? [1, 1.5] : [1, 2]}
                    /* Сглаживает композер (PostFX, samples): MSAA холста при
                       постобработке достаётся только финальному кваду */
                    gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
                    onCreated={onCanvasCreated}
                    /* Клик мимо всего — выход из области тела обратно к фигуре */
                    onPointerMissed={onPointerMissed}
                >
                    <RendererGuard />
                    <ControlsBridge target={controlsRef} />
                    <SceneBackground />
                    <JourneyCamera tall={tall} />

                    {/* Во время киношного наезда мышь не крутит камеру.
                        На природе и в городе после кадра — тот же облёт, чтобы
                        дотянуться до факторов на краях и обратной стороне. */}
                    {isExploded && stage >= STAGE.COSMOS && !approachingEarth && freeLook && !shifting && activePlace && (
                        /* В диораме облёт вокруг центра местности и не ниже земли */
                        <OrbitControls
                            key={`loc-${activePlace.id}`}
                            enableZoom
                            enablePan={false}
                            zoomSpeed={0.7}
                            minDistance={activePlace.shot.near ?? 10}
                            maxDistance={activePlace.shot.far ?? 110}
                            /* Где за спиной горы, облёт не полный: камера не войдёт в склон */
                            minAzimuthAngle={activePlace.shot.around?.[0] ?? -Infinity}
                            maxAzimuthAngle={activePlace.shot.around?.[1] ?? Infinity}
                            maxPolarAngle={Math.PI * (activePlace.shot.polar ?? 0.46)}
                            touches={isTouch
                                ? { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }
                                : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
                            dampingFactor={0.08}
                            enableDamping
                            target={activePlace.shot.look}
                            makeDefault
                        />
                    )}
                    {isExploded && stage >= STAGE.COSMOS && !approachingEarth && freeLook && !shifting && !activePlace && (
                        <OrbitControls
                            /* На теле облёт должен крутиться вокруг выбранной области.
                               С общей точкой [0,0,0] управление, перехватив камеру
                               после наезда, рывком уводило взгляд с головы в центр фигуры. */
                            key={isEarthStage(stage) ? 'planet' : stage}
                            enableZoom
                            enablePan={false}
                            zoomSpeed={stage === CELL_STAGE ? 1.05 : (isEarthStage(stage) ? 0.75 : 0.6)}
                            minDistance={isEarthStage(stage) ? 18 : stage === CELL_STAGE ? 1.4 : (stage === HUMAN_STAGE ? 1.6 : (stage === MIND_STAGE ? 3 : stage === STAGE.COSMOS ? 9 : stage === FINALE_STAGE && !millennium ? 8.5 : 5))}
                            maxDistance={isEarthStage(stage) ? 90 : stage === CELL_STAGE ? 80 : (stage === HUMAN_STAGE ? 26 : (stage === MIND_STAGE ? 40 : stage === STAGE.COSMOS ? 170 : stage === FINALE_STAGE && !millennium ? 24 : 200))}
                            /* Один палец: вбок — облёт, вверх-вниз — путь
                               (жесты разводит обработчик касаний) */
                            touches={isTouch
                                ? { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }
                                : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
                            dampingFactor={0.08}
                            enableDamping
                            target={isEarthStage(stage) ? [0, 0.4, 0] : (millennium || stage === HUMAN_STAGE || stage === MIND_STAGE || stage === CELL_STAGE || stage === STAGE.COSMOS || (TALL_SHOTS[stage] && tall) ? orbitLook : [0, 0, 0])}
                            makeDefault
                        />
                    )}

                    <SceneBoundary resetKey={`${stage}:${location ?? ''}:${millennium}`}>
                    <Suspense fallback={
                        <Html center>
                            <div className={`flex flex-col items-center justify-center whitespace-nowrap ${shifting ? 'invisible' : ''} ${stage === HUMAN_STAGE ? 'text-slate-600' : 'text-white/70'}`}>
                                <div className="w-8 h-8 border-4 border-fuchsia-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                                <p className="tracking-[0.2em] uppercase text-xs animate-pulse">Загрузка материи...</p>
                            </div>
                        </Html>
                    }>
                        {stage === STAGE.SINGULARITY && <BigBang />}
                        {(stage === STAGE.COSMOS || approachingEarth) && <Cosmos />}
                        {isEarthStage(stage) && !approachingEarth && !location && <Planet />}
                        {isEarthStage(stage) && location && <Location />}
                        {stage === HUMAN_STAGE && <HumanBody />}
                        {stage === MIND_STAGE && <Mind />}
                        {stage === CELL_STAGE && <MicroCosmos />}
                        {stage === FINALE_STAGE && !millennium && <Finale />}
                        {stage === FINALE_STAGE && millennium && <Millennium />}
                    </Suspense>
                    </SceneBoundary>

                    {/* Вуаль рисуется последней и накрывает стык слоёв */}
                    <SceneVeil />

                    {/* На светлом антропо-уровне порог свечения поднят: иначе
                        сам фон проходит порог и размывает тело в молоко */}
                    {/* В дневных диорамах небо само по себе яркое: порог выше,
                        чтобы светились огни и лава, а не весь горизонт */}
                    {/* Слабая машина: сначала отключается оптика (фокус и
                        контактные тени), и только если кадров всё ещё мало —
                        разрешение, тени и свечение. flipflops здесь нельзя:
                        монитор считает «срывом» и каждое удачное окно, и
                        быстрая машина через восемь секунд сама уходила в
                        лёгкий режим. Качество из адреса не трогаем вовсе. */}
                    {!QUALITY_FORCED && (
                        <PerformanceMonitor onDecline={() => (opticsOn ? setOpticsOn(false) : useStore.getState().setQuality('low'))} />
                    )}
                    <PostFX
                        bloomStrength={lowQuality ? 0 : (stage === HUMAN_STAGE ? 0.32 : (location ? 0.42 : 0.5))}
                        bloomThreshold={stage === HUMAN_STAGE ? 1.15 : (location ? 0.95 : 0.85)}
                        vignette={stage === HUMAN_STAGE ? 0.16 : (location ? 0.36 : 0.44)}
                        samples={lowQuality ? 0 : 4}
                        // На белом фоне студии цветная кайма объектива красит подписи
                        film={isTouch || stage === HUMAN_STAGE ? 0.35 : 1}
                        {...lens}
                    />

                </Canvas>
            </div>

            {/* Титр слоя: живёт ровно столько, сколько кадр залит вуалью.
                Белый титр на белой вспышке взрыва пропадал — мягкая тень
                отделяет его от любой заливки, на тёмной её не видно. */}
            <div
                className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center transition-opacity duration-700 ${shifting ? 'opacity-100' : 'opacity-0'}`}
                style={incomingStage === HUMAN_STAGE ? undefined : { textShadow: '0 0 28px rgba(20,12,4,0.55), 0 1px 3px rgba(20,12,4,0.45)' }}
            >
                {title && (
                    <>
                        <p className={`text-[11px] tracking-[0.55em] uppercase mb-3 transition-transform duration-1000 ${shifting ? 'translate-y-0' : 'translate-y-3'} ${incomingStage === HUMAN_STAGE ? 'text-slate-900/70' : 'text-white/60'}`}>
                            {title.kicker}
                        </p>
                        <h2 className={`text-3xl md:text-5xl font-light tracking-[0.22em] uppercase transition-transform duration-1000 ${shifting ? 'translate-y-0 scale-100' : 'translate-y-4 scale-95'} ${incomingStage === HUMAN_STAGE ? 'text-slate-900' : 'text-white'}`}>
                            {title.title}
                        </h2>
                    </>
                )}
            </div>

            <Onboarding stage={stage} hidden={shifting || millennium || !!activeFactorId || scenarioOpen} light={stage === HUMAN_STAGE} touch={isTouch} />
            <ScenarioJournal light={stage === HUMAN_STAGE} hidden={stage === STAGE.SINGULARITY || shifting} />
            <JourneyRail light={stage === HUMAN_STAGE} hidden={!isExploded || shifting} />
            <FactTicker
                light={stage === HUMAN_STAGE}
                touch={isTouch}
                hidden={!isExploded || shifting || !!activeFactorId || scenarioOpen || stage === FINALE_STAGE || approachingEarth}
            />
            <GuestBanner />
            <AchievementToasts />

            {/* Подложка под нижней панелью: на песке, снегу и небе без неё текст теряется */}
            <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-opacity duration-700 ${location && !shifting ? 'opacity-100' : 'opacity-0'}`} />

            {/* UI Overlay */}
            <div className={`absolute bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-10 w-full px-4 text-center pointer-events-none data-ui transition-opacity duration-500 ${shifting ? 'opacity-0' : 'opacity-100'}`}>
                {/* Первое, что видит зритель, — и единственное, что ему надо
                    сделать. Пульсирующая белая/50 на чёрном уходила к четверти
                    яркости и читалась как шум; теперь текст ровный, а движение
                    отдано стрелке — она и показывает, куда крутить. */}
                {!isExploded && (
                    <div className="flex flex-col items-center gap-3 animate-fade-in">
                        <p className="text-white/85 tracking-[0.32em] uppercase text-xs sm:text-sm">
                            {isTouch ? 'Свайп вверх — начать' : 'Прокрути вниз — начать'}
                        </p>
                        {/* Поворот на обёртке: у самой стрелки transform занят анимацией */}
                        <span className={`block ${isTouch ? 'rotate-180' : ''}`}>
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className="h-5 w-5 text-white/70 animate-scroll-cue"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M6 9l6 6 6-6" />
                        </svg>
                        </span>
                    </div>
                )}
                {stage === STAGE.COSMOS && (
                    <div className="text-white/70 animate-fade-in relative z-50">
                        <p className="tracking-widest uppercase text-[11px] sm:text-sm mb-1.5 sm:mb-2">Макрокосмос</p>
                        <p className="text-xs text-white/50">{isTouch ? 'Палец вбок — облёт, касание — объект. Свайп вверх — дальше.' : 'Вращай камеру, кликай на объекты. Скролль дальше.'}</p>
                    </div>
                )}
                {stage === STAGE.PLANET && approachingEarth && (
                    <div className="text-white/70 animate-fade-in relative z-50">
                        <p className="tracking-widest uppercase text-[11px] sm:text-sm mb-1.5 sm:mb-2">Приближение к Земле</p>
                        <p className="text-xs text-white/40">Камера входит в систему. Планета растёт в кадре.</p>
                    </div>
                )}
                {isEarthStage(stage) && !approachingEarth && (
                    <MesoPanel stage={stage} touch={isTouch} />
                )}
                {stage === CELL_STAGE && (
                    <div className="text-white/70 animate-fade-in relative z-50 pointer-events-auto">
                        <p className="tracking-widest uppercase text-[11px] sm:text-sm mb-1.5 sm:mb-2 text-fuchsia-400">
                            Микро-уровень: клетка
                        </p>
                        <p className="text-xs text-white/40 mb-4 font-light max-w-[37rem] mx-auto text-balance">
                            Внутри одной клетки: мембрана, ДНК, энергия, синапс. {isTouch ? 'Свайп дальше — к итогу пути. Двумя пальцами — зум.' : 'Скролль дальше — к итогу пути. Ctrl + колесо приближает.'}
                        </p>
                        <button
                            onClick={nextStage}
                            className="px-5 py-2 border border-fuchsia-300/40 rounded-full text-xs uppercase tracking-wider text-fuchsia-100 hover:bg-fuchsia-300 hover:text-black transition-colors"
                        >
                            К итогу
                        </button>
                    </div>
                )}
                {stage === HUMAN_STAGE && <HumanPanel touch={isTouch} />}
                {stage === MIND_STAGE && <MindPanel touch={isTouch} />}
                {stage === FINALE_STAGE && !millennium && <FinaleSummary />}
            </div>

            {millennium && (
                <Suspense fallback={null}>
                    <MillenniumPanel shifting={shifting} />
                </Suspense>
            )}

            <SoundController />
            <FactorModal />
            <Echoes />
            <ScenarioModal />

        </div>
    );
}
