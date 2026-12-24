import * as THREE from 'three';
import { noiseTexture } from '../noiseTexture';

/** Материалы, общие для городов: предметы, машины, люди, мягкие тени. */

/** Кладёт в vW положение вершины в мире. */
export const WORLD = `#include <project_vertex>
    {
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
        #endif
        vW = (modelMatrix * wp).xyz;
    }`;

/**
 * Всё, что собрано packer(). aGlow: 0…39 — свечение, меньше нуля — мигает,
 * 40…49 — ткань (45 колышется на ветру), 60…61 — лист. form: 'car' — aPaint
 * красит кузов и зажигает стоп-сигнал, 'people' — aLook: кожа и фаза шага,
 * aCoat: пальто и волосы.
 *
 * env и common — величины и функции города (нужны skyAt, uSunDir, uSunCol,
 * uTime, uNoise), dark — имя uniform-а, который гасит свет, paint — что ещё
 * сделать с цветом, light — что добавить к свечению, когда цвет уже известен,
 * air — чем город заменяет обычный туман, key — его имя для кеша программ.
 */
export function thingMaterial({ key, env, common, dark, paint = '', light = '', air = '', form = '', rough = 0.75, metal = 0, side = THREE.FrontSide }) {
    env.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal, vertexColors: true, side });
    const people = form === 'people';
    const car = form === 'car';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, env);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aGlow;
                varying float vGlow;
                varying vec3 vW;
                varying vec3 vWN;
                uniform float uTime;
                ${people ? 'attribute vec4 aLook;\nattribute vec4 aCoat;\nvarying vec4 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'attribute vec4 aPaint;\nvarying vec4 vPaint;' : ''}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vGlow = aGlow;
                vWN = objectNormal;
                ${car ? 'vPaint = aPaint;' : ''}
                ${form === '' ? `if (aGlow > 44.0 && aGlow < 49.0) transformed.z += sin(uTime * 3.1 + position.x * 1.9 + position.z) * 0.10 * step(0.0, 1.0);
                if (aGlow > 59.0) transformed += vec3(sin(uTime * 1.3 + position.y * 1.7), sin(uTime * 1.9 + position.x * 2.3), cos(uTime * 1.1 + position.z * 2.0)) * 0.028;` : ''}
                ${people ? `{
                    vLook = aLook;
                    vCoat = aCoat;
                    float walk = step(0.0, aLook.w);
                    float beat = aLook.w;
                    float s = sin(beat);
                    float leg = step(0.5, aGlow) * step(aGlow, 2.5);
                    float side = aGlow < 1.5 ? 1.0 : -1.0;
                    float down = clamp((0.5 - position.y) / 0.5, 0.0, 1.0);
                    transformed.x += leg * walk * s * side * down * 0.17;
                    transformed.y += leg * walk * max(cos(beat) * side, 0.0) * down * down * 0.07;
                    transformed.y += (1.0 - leg) * walk * abs(cos(beat)) * 0.014;
                    // Руки идут навстречу ногам
                    if (aGlow > 2.5 && aGlow < 3.5 && abs(position.z) > 0.112) transformed.x -= walk * s * sign(position.z) * clamp((0.8 - position.y) / 0.35, 0.0, 1.0) * -0.10;
                }` : ''}`)
            .replace('#include <project_vertex>', WORLD);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${common}
                varying float vGlow;
                varying vec3 vW;
                varying vec3 vWN;
                ${people ? 'varying vec4 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'varying vec4 vPaint;' : ''}
                vec3 thingGlow;`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                thingGlow = vec3(0.0);
                ${paint}
                ${people ? `
                if (vGlow > 4.5) diffuseColor.rgb = mix(mix(vec3(0.02, 0.014, 0.010), vec3(0.22, 0.10, 0.035), fract(vCoat.a * 7.0)), vec3(0.55, 0.54, 0.52), step(0.86, vCoat.a));
                else if (vGlow > 2.5) diffuseColor.rgb = vCoat.rgb;
                else if (vGlow > 0.5) diffuseColor.rgb = mix(vec3(0.03, 0.035, 0.05), vec3(0.16, 0.13, 0.10), fract(vCoat.a * 13.0));
                else diffuseColor.rgb = vLook.rgb;` : `
                float lamp = vGlow > 39.0 ? 0.0 : max(vGlow, 0.0) + max(-vGlow, 0.0) * step(0.55, sin(uTime * 2.4 + vW.x * 0.05) * 0.5 + 0.5);
                ${car ? 'lamp *= 0.6;\nif (vGlow > 20.0) lamp = mix(0.10, 2.0, vPaint.a);\nif (vGlow < 0.01 && vColor.g > 0.99) diffuseColor.rgb = vPaint.rgb;' : ''}
                ${car ? '' : `// В брошенном городе света нет
                lamp *= 1.0 - ${dark};`}
                thingGlow = diffuseColor.rgb * lamp;`}
                ${form === '' ? `if (vGlow > 39.0) {
                    // Ткань и лист просвечивают против солнца
                    vec3 look = normalize(vW - cameraPosition);
                    float back = pow(max(dot(look, uSunDir), 0.0), 3.0);
                    float leaf = step(59.0, vGlow);
                    thingGlow = diffuseColor.rgb * uSunCol * (0.16 + 1.1 * back) * mix(0.7, 0.9, leaf) * (leaf > 0.5 ? 0.55 + 0.9 * fract(vGlow) : 1.0);
                }` : ''}
                ${car ? `{
                    // Лак отражает небо
                    vec3 look = normalize(vW - cameraPosition);
                    vec3 facet = normalize(cross(dFdx(vW), dFdy(vW)));
                    vec3 R = reflect(look, facet);
                    float F = 0.03 + 0.55 * pow(1.0 - abs(dot(look, facet)), 5.0);
                    if (vGlow < 0.01) thingGlow += min(skyAt(R, 0.05), vec3(1.5)) * F * (R.y > -0.02 ? 1.0 : 0.12);
                }` : ''}
                ${light}`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += thingGlow;');
        if (air) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', air);
    };
    material.customProgramCacheKey = () => [key, 'thing', form, dark, paint, light, air].join('-');
    return material;
}

/**
 * MeshStandard, у которого цвет, нормаль, шероховатость и свечение считает
 * body: пишет в diffuseColor.rgb, mN, mRough, mGlow. begin двигает вершину,
 * pass передаёт атрибуты, vertex — что ещё объявить вершинному шейдеру,
 * common — функции города, extra — свои, air — замена обычному туману.
 */
export function surfaceMaterial(options, { key, env, common, vertex = '', attributes = '', varyings = '', begin = '', pass = '', extra = '', uniforms = '', body, air = '' }) {
    env.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial(options);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, env);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float uTime;\n${vertex}\nvarying vec3 vW;\nvarying vec3 vWN;\n${attributes}\n${varyings}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWN = normal;\n${begin}`)
            .replace('#include <project_vertex>', `${WORLD}\n${pass}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${common}\n${uniforms}\n${extra}\nvarying vec3 vW;\nvarying vec3 vWN;\n${varyings}\nvec3 mGlow;\nvec3 mN;\nfloat mRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nmGlow = vec3(0.0);\nmN = normalize(vWN);\nmRough = 0.8;\n${body}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(mN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGlow;');
        if (air) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', air);
    };
    material.customProgramCacheKey = () => key;
    return material;
}

/** Длинные мягкие тени для лёгкого режима: одно пятно на человека или машину. */
export function createShadeMaterial() {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'varying vec2 vP;\nvoid main() { vP = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vP;\nvoid main() { float a = smoothstep(0.5, 0.18, abs(vP.y - 0.5)) * smoothstep(0.0, 0.04, vP.x) * (1.0 - smoothstep(0.35, 1.0, vP.x)); gl_FragColor = vec4(0.02, 0.018, 0.026, a * 0.55); }',
    });
}
