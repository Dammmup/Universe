import { useEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { Glow } from '../../lib/glow';
import {
    adaptFragment,
    filmFragment,
    focusFragment,
    meterFragment,
    mixFragment,
    occlusionBlur,
    occlusionFragment,
    quadVertex,
} from '../../lib/shaders/lens';
import { HUD_LAYER, optics } from '../../lib/optics';
import { closeGate, frame, passGate } from '../../lib/frame';
import { layScene } from '../../lib/lay';
import { shadowTurn } from '../../lib/mirror';
import { weldScene } from '../../lib/weld';
import { locationById } from '../../data/locations';
import { useStore } from '../../store';

const METER = 64;

/** Полноэкранный проход: шейдер и его uniform-ы. */
function makePass(fragmentShader, uniforms, options = {}) {
    const material = new THREE.ShaderMaterial({
        vertexShader: quadVertex,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.NoBlending,
        ...options,
    });
    const quad = new FullScreenQuad(material);
    return {
        u: uniforms,
        render(gl, target) {
            gl.setRenderTarget(target);
            quad.render(gl);
        },
        dispose() {
            material.dispose();
            quad.dispose();
        },
    };
}

const v = (value) => ({ value });

/**
 * Камера: сцена → контактные тени и дымка → фокус → подписи → свечение →
 * экспозиция и плёнка.
 *
 * Сцена рисуется один раз в сглаженный буфер с глубиной. По глубине считаются
 * тени в стыках и резкость; остальные проходы идут без сглаживания — раньше
 * MSAA было включено на обоих буферах цепочки и тратилось впустую.
 */
function createCamera(gl) {
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false };
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    const scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture });
    const mixed = new THREE.WebGLRenderTarget(1, 1, hdr);
    const sharp = new THREE.WebGLRenderTarget(1, 1, hdr);
    const shadeA = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const shadeB = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const meter = new THREE.WebGLRenderTarget(METER, METER, {
        ...hdr, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    const eye = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { ...hdr, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));

    const depth = { tDepth: v(depthTexture), uNear: v(0.1), uFar: v(1400) };
    const uTan = v(new THREE.Vector2(1, 1));
    const half = v(new THREE.Vector2(1, 1));

    const occlusion = makePass(occlusionFragment, { ...depth, uTan, uTexel: half, uRadius: v(1.5), uReach: v(120) });
    const blur = makePass(occlusionBlur, { ...depth, tMap: v(shadeA.texture), uTexel: half });
    const mix = makePass(mixFragment, {
        ...depth, uTan, tMap: v(scene.texture), tShade: v(shadeB.texture), uShade: v(0),
        uSunView: v(new THREE.Vector3(0, 0, 1)), uSunColor: v(new THREE.Color(0, 0, 0)), uHaze: v(0),
    });
    const focus = makePass(focusFragment, {
        ...depth, tMap: v(mixed.texture), uFocus: v(40), uAperture: v(0), uAspect: v(1.6), uTexelY: v(0.001),
    });
    const meterPass = makePass(meterFragment, { tMap: v(scene.texture), uTexel: v(new THREE.Vector2(1 / METER, 1 / METER)) });
    const adapt = makePass(adaptFragment, { tMeter: v(meter.texture), tBefore: v(null), uRange: v(new THREE.Vector2(1, 1)), uDelta: v(0) });
    const film = makePass(filmFragment, {
        tMap: v(null), tGlow: v(null), uGlow: v(0), tExposure: v(null), uVignette: v(0.44), uAberration: v(0), uGrain: v(0), uTime: v(0),
        uSize: v(new THREE.Vector2(1, 1)), toneMappingExposure: v(1),
        ...depth, uHeat: v(0), uHorizonAt: v(0.5), uSharp: v(0), uSmooth: v(0), uTexel: v(new THREE.Vector2(1, 1)),
    });
    const bloom = new Glow(new THREE.Vector2(1, 1), 0.5, 0.58, 0.85);

    // Глаз начинает с обычной экспозиции, а не с чёрного кадра
    const clear = gl.getClearColor(new THREE.Color());
    const alpha = gl.getClearAlpha();
    gl.setClearColor('#ffffff', 1);
    eye.forEach((t) => { gl.setRenderTarget(t); gl.clear(); });
    gl.setRenderTarget(null);
    gl.setClearColor(clear, alpha);

    const passes = [occlusion, blur, mix, focus, meterPass, adapt, film];
    const targets = [scene, mixed, sharp, shadeA, shadeB, meter, ...eye];

    return {
        scene, mixed, sharp, shadeA, shadeB, meter, eye,
        depth, uTan, occlusion, blur, mix, focus, meterPass, adapt, film, bloom,
        aperture: 0,
        focusAt: 40,
        setSize(w, h) {
            [scene, mixed, sharp].forEach((t) => t.setSize(w, h));
            const hw = Math.max(1, Math.round(w / 2));
            const hh = Math.max(1, Math.round(h / 2));
            shadeA.setSize(hw, hh);
            shadeB.setSize(hw, hh);
            half.value.set(1 / hw, 1 / hh);
            bloom.setSize(w, h);
            film.u.uSize.value.set(w, h);
            film.u.uTexel.value.set(1 / w, 1 / h);
            focus.u.uTexelY.value = 1 / h;
            focus.u.uAspect.value = w / h;
        },
        dispose() {
            passes.forEach((p) => p.dispose());
            targets.forEach((t) => t.dispose());
            depthTexture.dispose();
            bloom.dispose();
        },
    };
}

const POINT = new THREE.Vector3();

function lightsOnBoth(o) {
    if (o.isLight) o.layers.enable(HUD_LAYER);
}

/** Столько раз поднимаем проходы после потери контекста. Дальше машине явно тесно. */
const REVIVALS = 2;

/**
 * Восстановленный контекст с чужими буферами даёт чёрный экран, поэтому при
 * потере цепочка проходов уходит целиком, а на новом контексте собирается с
 * нуля. Убирать её нужно вместе с подпиской на кадр: пока подписка жива, R3F
 * ждёт, что сцену нарисует она, и экран остаётся чёрным.
 */
export default function PostFX(props) {
    const gl = useThree((s) => s.gl);
    const camera = useThree((s) => s.camera);
    const raycaster = useThree((s) => s.raycaster);
    const [enabled, setEnabled] = useState(true);

    useEffect(() => {
        const canvas = gl.domElement;
        let left = REVIVALS;
        const onLost = () => setEnabled(false);
        const onRestored = () => { if (left > 0) { left -= 1; setEnabled(true); } };
        canvas.addEventListener('webglcontextlost', onLost, false);
        canvas.addEventListener('webglcontextrestored', onRestored, false);
        return () => {
            canvas.removeEventListener('webglcontextlost', onLost);
            canvas.removeEventListener('webglcontextrestored', onRestored);
        };
    }, [gl]);

    // Подписи живут на своём слое: камера и лучи должны его видеть всегда,
    // отдельный проход лишь временно убирает его из основного кадра
    useEffect(() => {
        camera.layers.enable(HUD_LAYER);
        raycaster.layers.enable(HUD_LAYER);
    }, [camera, raycaster]);

    return enabled ? <Lens {...props} /> : null;
}

/**
 * @react-three/postprocessing 2.16 здесь не годится: он импортирует
 * WebGLMultipleRenderTargets, которого в three 0.183 уже нет.
 *
 * shade — сила контактных теней, radius — их размер в единицах сцены;
 * aperture — раскрытие диафрагмы (0 — всё резко); exposure — границы, в
 * которых автоэкспозиция может менять кадр.
 */
function Lens({
    bloomStrength = 0.5,
    bloomRadius = 0.58,
    bloomThreshold = 0.85,
    vignette = 0.44,
    samples = 4,
    // Доля «оптики» — зерна и расхождения каналов. На маленьком экране с
    // высокой плотностью пикселей они не читаются как плёнка, а мылят кадр.
    film: filmAmount = 1,
    shade = 0,
    shadeRadius = 1.5,
    aperture = 0,
    exposure = [1, 1],
    // Доля разрешения: её ведёт лестница качества (lib/pace.js)
    scale = 1,
}) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const camera = useThree((s) => s.camera);
    const size = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);

    const rig = useMemo(() => createCamera(gl), [gl]);
    useEffect(() => () => rig.dispose(), [rig]);
    // Холст только что создан: первый слой тоже ждёт свои шейдеры
    useEffect(() => { closeGate(); }, [rig]);

    useEffect(() => {
        rig.bloom.strength = bloomStrength;
        rig.bloom.radius = bloomRadius;
        rig.bloom.threshold = bloomThreshold;
    }, [rig, bloomStrength, bloomRadius, bloomThreshold]);

    // Счётчики рендера сбрасываются перед каждым проходом, и наружу попадала
    // статистика последнего полноэкранного квада — один draw call на всю сцену.
    // Берём сброс на себя: тогда в gl.info копится сумма по всем проходам.
    useEffect(() => {
        gl.info.autoReset = false;
        return () => { gl.info.autoReset = true; };
    }, [rig, gl]);

    useEffect(() => {
        // Меньше точки буфера на точку экрана подписи уже не читаются; на
        // обычном мониторе запас меньше, но и точка там крупнее
        frame.scale = Math.max(scale, Math.min(1, (dpr >= 1.5 ? 1 : 0.72) / dpr));
        const k = Math.min(dpr, 2) * frame.scale;
        rig.setSize(Math.max(1, Math.floor(size.width * k)), Math.max(1, Math.floor(size.height * k)));
        [[rig.scene, samples], [rig.sharp, samples]].forEach(([target, count]) => {
            if (target.samples === count) return;
            target.samples = count;
            target.dispose();
        });
    }, [rig, size, dpr, samples, scale]);

    // priority > 0 отключает собственный рендер R3F — кадр идёт через камеру
    useFrame((state, delta) => {
        const dt = Math.min(delta, 0.1);
        gl.info.reset();

        const lens = aperture > 0 || shade > 0;
        // Свет виден на обоих слоях: иначе набор источников менялся бы дважды
        // за кадр, и three заново подбирал шейдер каждому материалу
        if (lens) scene.traverse(lightsOnBoth);

        // Слой ещё собирается: на экране остаётся прошлый кадр (вуаль), а
        // шейдеры тем временем строит драйвер, не останавливая страницу
        const open = passGate({
            compile: () => {
                // Пока слой за вуалью и ни разу не нарисован, сшиваем его формы
                weldScene(scene);
                const place = locationById(useStore.getState().location);
                if (place) layScene(scene, POINT.fromArray(place.shot.pos));
                gl.setRenderTarget(rig.scene);
                const materials = gl.compile(scene, camera);
                gl.setRenderTarget(null);
                return materials;
            },
            ready: (m) => gl.properties.get(m).currentProgram?.isReady() ?? true,
        });
        if (!open) return;

        // ─── Сцена ──────────────────────────────────────────────────────
        if (lens) camera.layers.disable(HUD_LAYER);
        gl.setRenderTarget(rig.scene);
        // На улице тени через кадр, а у воды — по очереди с зеркалом
        gl.shadowMap.autoUpdate = shadowTurn(Boolean(useStore.getState().location));
        gl.render(scene, camera);
        gl.shadowMap.autoUpdate = true;
        camera.layers.enable(HUD_LAYER);

        rig.depth.uNear.value = camera.near;
        rig.depth.uFar.value = camera.far;
        const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        rig.uTan.value.set(tan * camera.aspect, tan);

        // Экспонометр смотрит на сцену до подписей
        rig.meterPass.render(gl, rig.meter);

        let current = rig.scene;
        if (lens) {
            // ─── Контактные тени и дымка ────────────────────────────────
            if (shade > 0) {
                rig.occlusion.u.uRadius.value = shadeRadius;
                rig.occlusion.render(gl, rig.shadeA);
                rig.blur.render(gl, rig.shadeB);
            }
            rig.mix.u.uShade.value = shade;
            const { dir, color, haze } = optics.sun;
            rig.mix.u.uHaze.value = dir ? haze : 0;
            if (dir) {
                rig.mix.u.uSunView.value.copy(dir).transformDirection(camera.matrixWorldInverse);
                rig.mix.u.uSunColor.value.copy(color);
            }
            rig.mix.render(gl, rig.mixed);

            // ─── Фокус ──────────────────────────────────────────────────
            // Открыт фактор — резкость уходит на него, а диафрагма раскрывается
            const subject = optics.focus;
            const at = subject ?? state.controls?.target ?? POINT.set(0, 0, 0);
            const distance = Math.max(2, at.distanceTo(camera.position));
            rig.focusAt = THREE.MathUtils.damp(rig.focusAt, distance, 3.2, dt);
            // Чем ближе снято, тем меньше глубина резкости, как у объектива
            const near = THREE.MathUtils.clamp(34 / rig.focusAt, 0.6, 2.6);
            rig.aperture = THREE.MathUtils.damp(rig.aperture, aperture * near * (subject ? 3 : 1), 2.4, dt);
            rig.focus.u.uFocus.value = rig.focusAt;
            rig.focus.u.uAperture.value = rig.aperture;
            rig.focus.render(gl, rig.sharp);
            current = rig.sharp;

            // ─── Подписи и вуаль: поверх резкости ───────────────────────
            const { background } = scene;
            const { autoClear } = gl;
            const shadows = gl.shadowMap.autoUpdate;
            scene.background = null;
            gl.autoClear = false;
            gl.shadowMap.autoUpdate = false;
            camera.layers.set(HUD_LAYER);
            gl.render(scene, camera);
            camera.layers.set(0);
            camera.layers.enable(HUD_LAYER);
            scene.background = background;
            gl.autoClear = autoClear;
            gl.shadowMap.autoUpdate = shadows;
        }

        // ─── Свечение ───────────────────────────────────────────────────
        // Нулевая сила выключает проход целиком: пять размытий считались бы
        // вхолостую как раз на слабой машине
        rig.film.u.uGlow.value = bloomStrength > 0 ? 1 : 0;
        if (bloomStrength > 0) rig.film.u.tGlow.value = rig.bloom.of(gl, current.texture);

        // ─── Экспозиция ─────────────────────────────────────────────────
        const [before, after] = rig.eye;
        rig.adapt.u.tBefore.value = before.texture;
        rig.adapt.u.uRange.value.set(...exposure);
        rig.adapt.u.uDelta.value = dt;
        rig.adapt.render(gl, after);
        rig.eye.reverse();

        // ─── Плёнка ─────────────────────────────────────────────────────
        const { u } = rig.film;
        u.tMap.value = current.texture;
        u.tExposure.value = after.texture;
        u.toneMappingExposure.value = gl.toneMappingExposure;
        u.uHeat.value = optics.heat;
        if (optics.heat > 0) {
            camera.getWorldDirection(POINT);
            u.uHorizonAt.value = 0.5 - (POINT.y / Math.max(0.05, Math.hypot(POINT.x, POINT.z))) / (2 * tan);
        }
        u.uTime.value = state.clock.elapsedTime;
        // Без MSAA края ведёт сам проход, и чёткость им только повредит
        u.uSmooth.value = samples > 0 ? 0 : 1;
        u.uSharp.value = samples > 0 && frame.scale < 0.99 ? 0.55 : 0;
        u.uGrain.value = 0.016 * filmAmount;
        u.uAberration.value = 0.0016 * filmAmount;
        // Виньетку ведём плавно: на светлом слое затемнение по краям
        // читается кольцом, и мгновенное переключение бросается в глаза
        u.uVignette.value = THREE.MathUtils.damp(u.uVignette.value, vignette, 2, dt);
        rig.film.render(gl, null);
    }, 1);

    return null;
}
