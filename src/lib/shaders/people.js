import * as THREE from 'three';
import { noiseTexture } from '../noiseTexture';

/**
 * Люди из public/models/people (scripts/people.mjs) в любом городе.
 * env — общие величины города: uNoise, uTime, uSunDir, uSunCol.
 *
 * На человека: aLook — цвет кожи и фаза шага (меньше нуля — стоит), aCoat —
 * цвет верха и жребий: по нему выбраны брюки, волосы и рисунок ткани.
 * Скелета нет: бедро, колено, плечо и голову поворачивает вершинный шейдер.
 */

/** Суставы стоящего человека: рост — единица. */
const [HIP, KNEE, SHOULDER] = ['0.512', '0.285', '0.800'];

const MOVE = /* glsl */ `
attribute vec4 aTint;
attribute vec4 aRig;
attribute vec4 aLook;
attribute vec4 aCoat;
uniform float uTime;
uniform vec3 uNeck;
uniform float uStride;
void spinZ(inout vec3 p, inout vec3 n, vec3 at, float a) { float c = cos(a); float s = sin(a); p -= at; p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y); p += at; n.xy = vec2(c * n.x - s * n.y, s * n.x + c * n.y); }
void spinY(inout vec3 p, inout vec3 n, vec3 at, float a) { float c = cos(a); float s = sin(a); p -= at; p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z); p += at; n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z); }
void strike(inout vec3 p, inout vec3 n) {
    float walk = step(0.0, aLook.w);
    float seed = aCoat.a;
    float side = aRig.y * 2.0 - 1.0;
    float hand = aRig.z * 2.0 - 1.0;
    float t = uTime + seed * 57.0;
    // Стоящий изредка переводит взгляд
    float gaze = (sin(t * 0.31) + sin(t * 0.17 + 2.0)) * 0.26 * (1.0 - walk * 0.6);
    spinY(p, n, uNeck, gaze * aRig.w);
    spinZ(p, n, uNeck, sin(t * 0.23 + 1.0) * 0.07 * aRig.w);
    #ifdef STROKE
        // Пловец разводит руки по воде
        spinY(p, n, vec3(-0.008, ${SHOULDER}, sign(hand) * 0.099), sign(hand) * (0.25 + 0.38 * sin(t * 1.7)) * abs(hand));
    #else
    if (walk > 0.5) {
        float beat = aLook.w + (side < 0.0 ? 3.14159 : 0.0);
        float bend = abs(side) * (0.08 + 0.84 * uStride * pow(max(cos(beat), 0.0), 1.4));
        spinZ(p, n, vec3(0.014, ${KNEE}, p.z), -bend * smoothstep(${KNEE} + 0.035, ${KNEE} - 0.035, p.y));
        spinZ(p, n, vec3(0.0, ${HIP}, p.z), abs(side) * (0.43 * uStride * sin(beat) + 0.05) * smoothstep(${HIP} + 0.02, ${HIP} - 0.09, position.y));
        // Рука идёт навстречу своей ноге, локоть чуть согнут
        float swing = aLook.w + (hand < 0.0 ? 0.0 : 3.14159);
        spinZ(p, n, vec3(-0.022, 0.635, p.z), abs(hand) * (0.22 + 0.16 * sin(swing)) * smoothstep(0.66, 0.60, position.y));
        spinZ(p, n, vec3(-0.008, ${SHOULDER}, p.z), abs(hand) * 0.36 * uStride * sin(swing));
        // Таз ниже, когда ноги врозь: опорная ступня остаётся на полу
        float open = sin(aLook.w);
        p.y -= 0.040 * open * open * uStride * uStride;
    }
    #endif
}
`;

const SKIN = /* glsl */ `
{
    float part = floor(vRig * 4.0 + 0.5);
    // Округляем: после интерполяции жребий дрожит, и на границе выбора цвет рябит
    float seed = floor(vCoat.a * 997.0 + 0.5) / 997.0;
    vec3 paint = vLook;
    if (part > 0.5 && part < 1.5) {
        paint = vCoat.rgb;
        // Каждая пятая рубашка в полоску, иные в клетку
        float kind = fract(seed * 23.0);
        float w = fwidth(vRest.y) * 40.0;
        float line = smoothstep(0.5 - w, 0.5 + w, abs(fract(vRest.y * 34.0) - 0.5) * 2.0);
        float bar = smoothstep(0.5 - w, 0.5 + w, abs(fract(vRest.z * 34.0) - 0.5) * 2.0);
        vec3 other = mix(vec3(0.82, 0.80, 0.75), vec3(0.05, 0.09, 0.16), step(0.35, dot(paint, vec3(0.33))));
        if (uPrint > 0.5) paint = mix(paint, other, kind < 0.2 ? line * 0.85 : kind < 0.3 ? (line + bar) * 0.35 : 0.0);
    } else if (part > 1.5 && part < 2.5) {
        float k = fract(seed * 13.0);
        paint = uMatch > 0.5 ? vCoat.rgb * 0.94 : k < 0.3 ? vec3(0.030, 0.045, 0.085) : k < 0.5 ? vec3(0.42, 0.34, 0.23) : k < 0.7 ? vec3(0.62, 0.60, 0.55) : k < 0.85 ? vec3(0.055, 0.055, 0.060) : vec3(0.13, 0.17, 0.11);
    } else if (part > 2.5 && part < 3.5) {
        float k = fract(seed * 7.0);
        paint = k < 0.55 ? vec3(0.016, 0.011, 0.009) : k < 0.78 ? vec3(0.060, 0.030, 0.014) : k < 0.9 ? vec3(0.22, 0.12, 0.05) : vec3(0.38, 0.37, 0.36);
    }
    // Купол зонта: чаще чёрный или прозрачный, иногда яркий
    float canopy = step(3.5, part) * step(0.5, vTint.a);
    if (canopy > 0.5) {
        float k = fract(seed * 17.0);
        paint = k < uDull ? vec3(0.018, 0.019, 0.023) : k < uDull + 0.14 ? vec3(0.50, 0.53, 0.56) : k < uDull + 0.22 ? vec3(0.045, 0.085, 0.20) : k < 0.80 ? vec3(0.42, 0.035, 0.045) : k < 0.86 ? vec3(0.62, 0.42, 0.045) : k < 0.92 ? vec3(0.03, 0.24, 0.20) : k < 0.97 ? vec3(0.50, 0.14, 0.30) : vec3(0.08, 0.27, 0.48);
    }
    vec3 own = vTint.rgb * vTint.rgb * (vTint.rgb * 0.305 + 0.695);
    diffuseColor.rgb = mix(own, paint * vTint.rgb * 2.0, vTint.a);
    float cloth = step(0.5, part) * step(part, 2.5);
    mRough = part < 0.5 ? 0.56 : cloth > 0.5 ? 0.94 : part < 3.5 ? 0.48 : canopy > 0.5 ? 0.42 : mix(0.16, 0.75, smoothstep(0.0, 0.10, dot(own, vec3(0.33))));
    vec3 V = normalize(cameraPosition - vW);
    vec3 N = normalize(vWN);
    float nl = dot(N, uSunDir);
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    // Свет проходит под кожей и краснеет у границы тени; ворс ткани светится по краю
    if (part < 0.5) mGlow = diffuseColor.rgb * uSunCol * vec3(0.13, 0.040, 0.022) * (smoothstep(-0.35, 0.25, nl) - clamp(nl * 1.6, 0.0, 1.0) * 0.8) * vSky;
    else if (cloth > 0.5) mGlow = diffuseColor.rgb * uSunCol * rim * 0.10 * vSky;
    // Купол просвечивает: снизу видно, что за ним светло
    else if (canopy > 0.5) mGlow = diffuseColor.rgb * uSunCol * clamp(-nl, 0.0, 1.0) * 0.32;
    CITY_LIGHT
    vec4 a = texture2D(uNoise, vRest.zy * vec2(1.1, 0.7) + seed * 7.0);
    vec4 b = texture2D(uNoise, vRest.xy * vec2(1.3, 0.8) + seed * 3.0);
    mFold = (vec3(a.y, b.z, b.y) - 0.5) * (cloth > 0.5 ? 0.22 : part > 2.5 && part < 3.5 ? 0.35 : 0.0);
}
`;

/**
 * neck — вокруг чего поворачивается голова; stroke — пловец; print — рисунок
 * на ткани верха (у халатов его нет); stride — доля обычного шага; match —
 * брюки под пиджак; dull — доля чёрных зонтов. city — свет города: common — его
 * функции, light — что добавить к mGlow, air — чем заменить туман, key — имя.
 * shadow — такой же материал для тени.
 */
export function createPeople(env, { neck = [-0.012, 0.832, 0], stroke = false, print = true, stride = 1, match = false, dull = 0.55, city = null } = {}) {
    env.uNoise.value = noiseTexture();
    const own = { uNeck: { value: new THREE.Vector3(...neck) }, uPrint: { value: print ? 1 : 0 }, uStride: { value: stride }, uMatch: { value: match ? 1 : 0 }, uDull: { value: dull } };
    const defines = stroke ? { STROKE: '' } : {};
    const material = new THREE.MeshStandardMaterial({ metalness: 0 });
    Object.assign(material.defines, defines);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, env, own);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MOVE}\nattribute float aSky;\nvarying vec4 vTint;\nvarying vec4 vCoat;\nvarying vec3 vLook;\nvarying vec3 vRest;\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying float vRig;\nvarying float vSky;\nvec3 struck;`)
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nstruck = position;\nstrike(struck, objectNormal);')
            .replace('#include <begin_vertex>', 'vec3 transformed = struck;\nvTint = aTint;\nvCoat = aCoat;\nvLook = aLook.rgb;\nvRest = position;\nvRig = aRig.x;\nvSky = aSky;')
            .replace('#include <project_vertex>', `#include <project_vertex>
                vec4 stands = vec4(transformed, 1.0);
                vec3 turned = objectNormal;
                #ifdef USE_INSTANCING
                    stands = instanceMatrix * stands;
                    turned = mat3(instanceMatrix) * turned;
                #endif
                vW = (modelMatrix * stands).xyz;
                vWN = mat3(modelMatrix) * turned;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${city?.common ?? 'uniform sampler2D uNoise;\nuniform vec3 uSunDir;\nuniform vec3 uSunCol;'}\nuniform float uPrint;\nuniform float uMatch;\nuniform float uDull;\nvarying vec4 vTint;\nvarying vec4 vCoat;\nvarying vec3 vLook;\nvarying vec3 vRest;\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying float vRig;\nvarying float vSky;\nvec3 mGlow;\nvec3 mFold;\nfloat mRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nmGlow = vec3(0.0);\n${SKIN.replace('CITY_LIGHT', city?.light ?? '')}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(mFold, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGlow;')
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vSky;\nreflectedLight.indirectSpecular *= vSky * vSky;');
        if (city?.air) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', city.air);
    };
    material.customProgramCacheKey = () => `people-${stroke}-${city?.key ?? ''}`;

    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    shadow.defines = { ...shadow.defines, ...defines };
    shadow.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { uTime: env.uTime }, own);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MOVE}`)
            .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 idle = vec3(0.0);\nstrike(transformed, idle);');
    };
    shadow.customProgramCacheKey = () => `people-shadow-${stroke}`;
    return { material, shadow };
}
