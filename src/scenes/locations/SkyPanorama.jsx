import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import * as THREE from 'three';
import { quadVertex } from '../../lib/shaders/lens';
import { useGlLife } from '../../lib/glLife';
import { panoramaSkyFragment, skyDomeVertex } from '../../lib/shaders/sky';
import { freeze, refresh } from '../../lib/snapshot';

/**
 * На сколько полос делится панорама и за сколько секунд, самое меньшее,
 * обновляется вся. Небо за это время почти не сдвигается, а каждая полоса —
 * десятки тысяч лучей сквозь слой: чаще — жечь видеокарту впустую.
 */
const STRIPS = 24;
const LAP = 0.6;

/**
 * Медленное небо — сияние или облака. Считать его лучом в каждой точке экрана
 * стоило половины кадра, а в отражении моря — ещё раз. Поэтому оно рисуется в
 * небольшую панораму, по полоске за кадр; небо и вода берут готовое и плавно
 * переходят от прошлой панорамы к новой.
 *
 * pano — createPanorama(), clock — uniform со временем, uniforms — остальное,
 * что нужно шейдеру. additive: сияние складывается с небом, облака его закрывают.
 */
export function SkyPanorama({ pano, fragment, uniforms, clock, power, size, steps, additive = false, renderOrder = -9 }) {
    const gl = useThree((s) => s.gl);
    const ref = useRef();
    const [w, h] = size;
    const rig = useMemo(() => {
        // Две панорамы показываются, третья в это время дорисовывается
        const maps = [0, 1, 2].map(() => {
            const map = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
            map.texture.wrapS = THREE.RepeatWrapping;
            map.scissorTest = true;
            return map;
        });
        const painter = new THREE.ShaderMaterial({
            vertexShader: quadVertex,
            fragmentShader: fragment,
            defines: { STEPS: steps },
            uniforms: { ...freeze(uniforms), uTime: { value: 0 } },
            depthTest: false,
            depthWrite: false,
            blending: THREE.NoBlending,
        });
        const sky = new THREE.ShaderMaterial({
            vertexShader: skyDomeVertex,
            fragmentShader: panoramaSkyFragment,
            uniforms: pano,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
        });
        return { shown: [maps[0], maps[0]], spare: [maps[1], maps[2]], maps, painter, sky, quad: new FullScreenQuad(painter), strip: 0, lap: 0, ready: false };
    }, [w, h, steps, fragment, pano, uniforms, additive]);
    useEffect(() => () => {
        rig.maps.forEach((m) => m.dispose());
        rig.painter.dispose();
        rig.sky.dispose();
        rig.quad.dispose();
    }, [rig]);

    // Видеокарта забыла панорамы: начинаем с одной целой, как при входе
    const life = useGlLife();
    useEffect(() => {
        const [a, b, c] = rig.maps;
        Object.assign(rig, { shown: [a, a], spare: [b, c], strip: 0, lap: 0, ready: false });
    }, [rig, life]);

    const paint = (map, from, count) => {
        const width = Math.ceil(w / STRIPS);
        map.scissor.set(from * width, 0, width * count, h);
        const before = gl.getRenderTarget();
        gl.setRenderTarget(map);
        rig.quad.render(gl);
        gl.setRenderTarget(before);
    };

    useFrame((_, delta) => {
        const u = pano.uPower;
        u.value = THREE.MathUtils.damp(u.value, power, 0.9, Math.min(delta, 0.1));
        ref.current.visible = u.value > 0.004;
        const { painter, shown, spare } = rig;
        // Панорама нужна и воде: первый раз рисуем её в любом случае
        if (rig.ready && !ref.current.visible && power === 0) return;
        rig.lap += delta;
        if (rig.strip / STRIPS <= rig.lap / LAP) {
            if (rig.strip === 0) {
                // Погода меняется, пока панорама рисуется: все полосы берут одни
                // и те же значения, иначе между ними виден шов
                refresh(painter.uniforms, uniforms);
                painter.uniforms.uTime.value = clock.value;
            }
            if (!rig.ready) {
                // Сразу целиком, иначе небо собиралось бы полосами
                paint(shown[0], 0, STRIPS);
                rig.ready = true;
            }
            paint(spare[0], rig.strip, 1);
            rig.strip += 1;
        }
        if (rig.strip === STRIPS) {
            rig.strip = 0;
            rig.lap = 0;
            // Новая пара начинается ровно с той картинки, что сейчас на экране
            const old = shown.shift();
            shown.push(spare.shift());
            if (old !== shown[0]) spare.push(old);
        }
        pano.uPanoMix.value = rig.strip / STRIPS;
        pano.uPanoA.value = shown[0].texture;
        pano.uPanoB.value = shown[1].texture;
    });
    return (
        <mesh ref={ref} material={rig.sky} frustumCulled={false} renderOrder={renderOrder} raycast={() => null}>
            <sphereGeometry args={[510, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
    );
}
