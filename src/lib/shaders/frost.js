import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { PANORAMA_MAP } from './sky';

/**
 * Снег, лёд и скала Арктики. Вершинный цвет давал ровные пятна размером с
 * клетку сетки, и вблизи всё выглядело пластилином. Здесь поверхность
 * считается в каждой точке: где полого — лежит снег с застругами и искрами,
 * где круто — видна порода или лёд, у воды — мокрая кромка, под водой цвет
 * гаснет с глубиной.
 */

/** Общие для всей Арктики величины: ведёт их Arctic, читают все материалы. */
export const FROST = {
    uNoise: { value: null },
    uTime: { value: 0 },
    uSea: { value: 0 },
    uMelt: { value: 0 },
    uThaw: { value: 0 },
    /** 1 — полная детализация, 0 — упрощённая: лёгкий режим и проход отражения. */
    uDetail: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color(0, 0, 0) },
    uAmbient: { value: new THREE.Color(0.2, 0.3, 0.4) },
};

const HEAD = /* glsl */ `
uniform sampler2D uNoise;
uniform float uSea;
uniform float uMelt;
uniform float uThaw;
uniform float uDetail;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
varying vec3 vW;
varying vec3 vWN;
varying float vDeep;

/** smoothstep на убывание: с обратными краями сам smoothstep не определён. */
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}

vec3 frostN;
float frostRough;
vec3 frostGlow;

/**
 * Доли трёх сторон. Слабая сторона сходит в ноль плавно, и её можно не читать:
 * на ровном снегу и на отвесе остаётся одна выборка из трёх.
 */
vec3 sidesOf(vec3 n) {
    vec3 w = pow(abs(n), vec3(4.0));
    w = max(w / (w.x + w.y + w.z) - 0.1, 0.0);
    return w / (w.x + w.y + w.z);
}

/**
 * Высота (a) и её наклон в мире (rgb) — с трёх сторон, без растяжек на стенах.
 * На границе ветки видеокарта может взять случайный уровень текстуры, но вес
 * стороны там ноль. Производные текстуре не передаём: такая выборка в разы дороже.
 */
vec4 relief(vec3 p, vec3 w, float s) {
    p *= s;
    vec3 g = vec3(0.0);
    float h = 0.0;
    if (uDetail < 0.5) {
        // В лёгком режиме и в отражении — только главная сторона. Стороны
        // сменяются скачком, поэтому уровень текстуры считаем сами
        vec3 dx = dFdx(p);
        vec3 dy = dFdy(p);
        float lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy))) + 7.5;
        vec2 uv = w.y > 0.4 ? p.xz + 0.37 : (w.x > w.z ? p.zy : p.xy + 0.71);
        vec4 t = textureLod(uNoise, uv, lod);
        vec2 slope = t.yz - 0.5;
        g = w.y > 0.4 ? vec3(slope.x, 0.0, slope.y) : (w.x > w.z ? vec3(0.0, slope.y, slope.x) : vec3(slope, 0.0));
        return vec4(g * ${SLOPE.toFixed(1)} * s, t.r);
    }
    if (w.y > 0.0) {
        vec4 t = texture2D(uNoise, p.xz + 0.37);
        g.xz += (t.yz - 0.5) * w.y;
        h += t.r * w.y;
    }
    if (w.x > 0.0) {
        vec4 t = texture2D(uNoise, p.zy);
        g.zy += (t.yz - 0.5) * w.x;
        h += t.r * w.x;
    }
    if (w.z > 0.0) {
        vec4 t = texture2D(uNoise, p.xy + 0.71);
        g.xy += (t.yz - 0.5) * w.z;
        h += t.r * w.z;
    }
    return vec4(g * ${SLOPE.toFixed(1)} * s, h);
}
vec3 bend(vec3 n, vec3 g, float amp) {
    return normalize(n - (g - n * dot(g, n)) * amp);
}
`;

const SURFACE = /* glsl */ `
{
    vec3 n = normalize(vWN);
    vec3 w = sidesOf(n);
    vec4 d1 = relief(vW, w, 0.043);
    vec4 d2 = relief(vW, w, 0.29);
    vec4 d3 = vec4(0.0, 0.0, 0.0, 0.5);
    #ifdef FROST_FINE
    float dist = length(cameraPosition - vW);
    // Самая мелкая рябь дальше полусотни метров мельче точки кадра
    float close = falloff(75.0, 40.0, dist) * uDetail;
    if (close > 0.0) d3 = mix(d3, relief(vW, w, 1.9), close);
    #endif

    // ── Снег ──
    vec3 snow = mix(vec3(0.80, 0.85, 0.92), vec3(0.93, 0.95, 0.98), d1.a);
    // Заструги: ветер тянет снег в длинные гребни
    vec2 sw = mat2(0.86, 0.5, -0.5, 0.86) * vW.xz;
    vec4 drift = texture2D(uNoise, sw * vec2(0.035, 0.17));
    vec3 ridge = vec3(0.0);
    ridge.xz = transpose(mat2(0.86, 0.5, -0.5, 0.86)) * ((drift.yz - 0.5) * vec2(0.035, 0.17)) * ${SLOPE.toFixed(1)};
    vec3 snowN = bend(n, ridge + d2.xyz * 0.25 + d3.xyz * 0.05, 0.34);

    // ── Основа под снегом ──
    vec3 base;
    vec3 baseN;
    float baseRough;
    float cover;
    vec3 glow = vec3(0.0);

    #ifdef FROST_LAND
        float strata = texture2D(uNoise, vec2(vW.y * 0.05 + d1.a * 0.16, vW.x * 0.004)).r;
        base = mix(vec3(0.035, 0.034, 0.036), vec3(0.15, 0.13, 0.115), strata * 0.6 + d2.a * 0.4);
        baseN = bend(n, d1.xyz * 5.0 + d2.xyz * 1.1 + d3.xyz * 0.16, 0.85);
        baseRough = 0.88;
        cover = smoothstep(0.60, 0.74, n.y + (d1.a - 0.5) * 0.42 + (d2.a - 0.5) * 0.26);

        // Оттаявшая тундра: снег остаётся лоскутами, между ними бурая земля и лужи
        float tundra = falloff(9.0, 5.0, vW.y) * smoothstep(-48.0, -36.0, vW.x) * smoothstep(-30.0, -20.0, vW.z);
        float bare = uThaw * tundra * falloff(0.62, 0.42, d1.a * 0.6 + d2.a * 0.4 + (1.0 - uThaw) * 0.4 - 0.08);
        float puddle = bare * falloff(0.46, 0.36, d1.a * 0.55 + d2.a * 0.45) * smoothstep(0.93, 0.98, n.y);
        vec3 soil = mix(vec3(0.045, 0.028, 0.016), vec3(0.11, 0.085, 0.04), d2.a);
        base = mix(base, soil, bare);
        base = mix(base, vec3(0.012, 0.014, 0.014), puddle);
        baseRough = mix(mix(baseRough, 0.75, bare), 0.05, puddle);
        baseN = normalize(mix(baseN, vec3(0.0, 1.0, 0.0), puddle));
        cover *= 1.0 - bare;
        // Прибойная полоса: у воды снег съеден и камни мокрые
        float shore = falloff(uSea + 0.75, uSea + 0.1, vW.y + (d2.a - 0.5) * 0.7);
        cover *= 1.0 - shore;
        baseRough = mix(baseRough, 0.28, shore);
        base *= 1.0 - shore * 0.45;
    #else
        // Лёд: чем глубже в трещину, тем дольше путь света и гуще синева
        #ifdef FROST_GLACIER
            float deep = vDeep;
        #else
            float deep = falloff(0.62, 0.3, d1.a * 0.5 + d2.a * 0.5) * 0.65;
        #endif
        float layers = texture2D(uNoise, vec2(vW.y * 0.23 + d1.a * 0.5 + vW.x * 0.012, vW.x * 0.006 + vW.z * 0.004)).r;
        float line = smoothstep(0.60, 0.66, layers) * falloff(0.74, 0.68, layers);
        deep = clamp(deep + line * 0.35, 0.0, 1.0);
        base = mix(vec3(0.56, 0.74, 0.82), vec3(0.035, 0.24, 0.42), deep);
        // Выветренная белая корка на выступах
        base = mix(base, vec3(0.82, 0.88, 0.92), smoothstep(0.36, 0.62, d2.a * 0.5 + d1.a * 0.5) * (1.0 - deep) * 0.85);
        // В глубине трещины неба почти не видно
        base *= 1.0 - deep * 0.45;
        // Морена и сажа выходят наружу, когда лёд тает
        float dirt = smoothstep(0.5, 0.75, layers) * (0.12 + uMelt * 0.6);
        base = mix(base, vec3(0.09, 0.085, 0.08), dirt * (1.0 - deep * 0.5));
        baseN = bend(n, d2.xyz * 1.3 + d3.xyz * 0.12, 0.6);
        baseRough = mix(0.42, 0.16, max(deep, uMelt * 0.8));
        cover = smoothstep(0.55, 0.8, n.y + (d2.a - 0.5) * 0.3) * (1.0 - uMelt * 0.55 * smoothstep(0.35, 0.6, d1.a));
        // Свет, прошедший сквозь лёд навстречу взгляду
        vec3 V = normalize(cameraPosition - vW);
        float through = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0);
        glow = vec3(0.03, 0.20, 0.32) * (uAmbient * (0.12 + deep * 0.55) + uSunCol * through * 0.35);
        // У ватерлинии волна вылизывает лёд до стекла
        float wet = falloff(uSea + 0.5, uSea + 0.05, vW.y);
        base = mix(base, vec3(0.16, 0.45, 0.55), wet * 0.6);
        baseRough = mix(baseRough, 0.08, wet);
        cover *= 1.0 - wet * 0.8;
    #endif

    vec3 color = mix(base, snow, cover);
    frostN = normalize(mix(baseN, snowN, cover));
    frostRough = mix(baseRough, 0.78, cover);
    frostGlow = glow * (1.0 - cover);

    // Искры: отдельные кристаллы ловят солнце и гаснут от малейшего поворота
    #ifdef FROST_FINE
    float near = falloff(46.0, 10.0, dist) * cover * uDetail;
    if (near > 0.0) {
        vec2 cell = floor(vW.xz * 26.0);
        vec3 r = vec3(
            texture2D(uNoise, (cell + 0.5) / 256.0).a,
            texture2D(uNoise, (cell.yx + 71.5) / 256.0).a,
            texture2D(uNoise, (cell + 143.5) / 256.0).a) - 0.5;
        vec3 crystal = normalize(frostN + r * 1.5);
        vec3 H = normalize(normalize(cameraPosition - vW) + uSunDir);
        vec2 inCell = fract(vW.xz * 26.0) - 0.5;
        float spark = smoothstep(0.9965, 0.9995, dot(crystal, H)) * falloff(0.5, 0.1, length(inCell));
        frostGlow += uSunCol * spark * near * 2.2;
    }
    #endif

    // Под водой красный гаснет первым, остаётся бирюза
    float under = max(uSea - vW.y, 0.0);
    // Мокрый блеск бывает только над водой: дно не должно сверкать сквозь неё
    frostRough = mix(frostRough, 1.0, smoothstep(0.0, 0.3, under));
    frostN = normalize(mix(frostN, n, smoothstep(0.0, 0.3, under)));
    #ifdef FROST_LAND
    color *= exp(-under * vec3(3.4, 2.1, 1.7));
    #else
    color *= exp(-under * vec3(2.4, 0.5, 0.42));
    #endif
    frostGlow *= exp(-under * vec3(2.4, 0.5, 0.42));

    diffuseColor.rgb *= color;
}
`;

/**
 * kind: 'land' — берег и горы, 'glacier' — ледник с атрибутом aDeep,
 * 'ice' — плавучий лёд. bob — покачивание на воде (для экземпляров).
 */
export function createFrostMaterial(kind, { fine = true, bob = 0 } = {}) {
    FROST.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.defines.FROST = '';
    if (fine) material.defines.FROST_FINE = '';
    if (kind === 'land') material.defines.FROST_LAND = '';
    if (kind === 'glacier') material.defines.FROST_GLACIER = '';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, FROST);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                varying vec3 vW;
                varying vec3 vWN;
                varying float vDeep;
                uniform float uTime;
                #ifdef FROST_GLACIER
                attribute float aDeep;
                #endif`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vec4 fw = vec4(transformed, 1.0);
                vec3 fn = objectNormal;
                #ifdef USE_INSTANCING
                    vec2 fseed = instanceMatrix[3].xz;
                    transformed.y += (sin(uTime * 0.7 + fseed.x * 1.3) + sin(uTime * 0.53 + fseed.y * 1.7)) * ${bob.toFixed(3)};
                    fw = instanceMatrix * vec4(transformed, 1.0);
                    // Нормаль при неравномерном масштабе: делим на квадрат длины осей
                    mat3 fm = mat3(instanceMatrix);
                    fn = fm * (fn / vec3(dot(fm[0], fm[0]), dot(fm[1], fm[1]), dot(fm[2], fm[2])));
                #endif
                vW = (modelMatrix * fw).xyz;
                vWN = normalize(mat3(modelMatrix) * fn);
                #ifdef FROST_GLACIER
                    vDeep = aDeep;
                #else
                    vDeep = 0.0;
                #endif`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${HEAD}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACE}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = frostRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(frostN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += frostGlow;');
    };
    material.customProgramCacheKey = () => `frost-${kind}-${fine}-${bob}`;
    return material;
}

// ─── Море ───────────────────────────────────────────────────────────────────

export const seaVertex = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vMirror;
varying vec3 vW;
void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vMirror = textureMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/**
 * Холодное море: почти чёрная вода, вся красота — в отражении. Ветер идёт
 * пятнами: где он касается воды, зеркало ломается рябью.
 */
export const seaFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uMelt;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec4 vMirror;
varying vec3 vW;
#ifndef MIRROR
${PANORAMA_MAP}
#endif

/** smoothstep на убывание: с обратными краями сам smoothstep не определён. */
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}

vec2 ripple(vec2 p, float s, vec2 v) {
    return (texture2D(uNoise, p * s + v * uTime).yz - 0.5) * ${SLOPE.toFixed(1)} * s;
}

void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vW.xz;

    float gust = smoothstep(0.38, 0.68, texture2D(uNoise, p * 0.0075 + vec2(uTime * 0.0016, 0.0)).r);
    // Сало — первая плёнка льда: гасит рябь и делает воду матовой
    float skim = smoothstep(0.52, 0.63, texture2D(uNoise, p * 0.017 + 0.3).r) * (1.0 - uMelt);
    float amp = mix(0.014, 0.10, gust) * (1.0 - skim * 0.8) * (1.0 + uMelt * 0.6);

    vec2 g = ripple(p, 0.031, vec2(0.004, 0.0027)) * 2.0
           + ripple(p.yx, 0.11, vec2(-0.011, 0.007))
           + ripple(p, 0.43, vec2(0.031, -0.024)) * 0.24;
    vec3 N = normalize(vec3(-g.x * amp, 1.0, -g.y * amp));
    float NV = max(dot(N, V), 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0);

    vec3 R = reflect(-V, N);
    vec3 refl;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w;
        // Мелкая рябь растягивает отражение вдоль взгляда — столбами к зрителю
        vec3 vN = (viewMatrix * vec4(N.x, 0.0, N.z, 0.0)).xyz;
        vec2 shift = vec2(vN.x * 0.35, (N.y - 1.0) * 0.5 - vN.z * 0.7);
        float smear = mix(0.004, 0.03, gust) * (1.0 - skim) + skim * 0.012;
        refl = vec3(0.0);
        for (int i = 0; i < 5; i++) {
            vec2 q = uv + shift + vec2(0.0, (float(i) - 2.0) * smear * 0.5);
            refl += min(texture2D(tDiffuse, clamp(q, 0.002, 0.998)).rgb, vec3(2.5));
        }
        refl *= 0.2;
    #else
        float up = max(R.y, 0.0);
        refl = mix(uHorizon, uZenith, pow(up, 0.5));
        refl += panoramaAt(vec3(R.x, up, R.z)).rgb;
    #endif

    vec3 body = mix(vec3(0.004, 0.022, 0.034), vec3(0.012, 0.055, 0.066), uMelt) * (0.4 + uAmbient * 2.2);
    body = mix(body, vec3(0.10, 0.16, 0.20) * uAmbient, skim * 0.7);
    vec3 col = mix(body, refl, F);

    // Дорожка солнца или луны
    vec3 H = normalize(V + uSunDir);
    float a = mix(0.13, 0.22, gust) + skim * 0.1 + min(dist * 0.0028, 0.2);
    float a2 = a * a;
    float nh = max(dot(N, H), 0.0);
    float k = nh * nh * (a2 * a2 - 1.0) + 1.0;
    float spec = a2 * a2 / (3.1416 * k * k);
    float fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    col += uSunCol * min(spec * fh * 0.25 / max(NV, 0.12), 0.9) * step(0.0, uSunDir.y);

    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    col = mix(col, uFog, fog);
    float alpha = clamp(max(F * 1.2, 0.62 + skim * 0.2) + fog, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
}
`;

// ─── Сияние ─────────────────────────────────────────────────────────────────

/**
 * Полярное сияние в объёме. Луч взгляда проходит слой атмосферы снизу вверх
 * и собирает свет: снизу резкая зелёная кромка на ста километрах, выше —
 * редеющий красно-лиловый верх. Рисунок складок одинаков на всех высотах,
 * поэтому лучи сами выстраиваются к зениту, как в жизни.
 */
export const curtainFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
varying vec2 vUv;

/** Ленты: изолинии медленно текущего шума. */
float curtain(vec2 p, float lod) {
    vec2 warp = textureLod(uNoise, p * 0.021 + vec2(uTime * 0.0011, 0.0), lod).rg - 0.5;
    vec2 q = p + warp * 5.0;
    float n = textureLod(uNoise, q * vec2(0.017, 0.043) + vec2(0.0, uTime * 0.0016), lod).r;
    float line = 1.0 - smoothstep(0.0, 0.05 + lod * 0.012, abs(n - 0.5));
    float soft = 1.0 - smoothstep(0.0, 0.17, abs(n - 0.53));
    // Между лентами темно: пятна там искать незачем
    if (line + soft <= 0.0) return 0.0;
    float patches = smoothstep(0.36, 0.62, textureLod(uNoise, p * 0.012 + vec2(uTime * 0.0021, 0.4), 1.0).r);
    return (line * line * 1.25 + soft * 0.16) * (0.25 + patches);
}

void main() {
    float turn = vUv.x;
    float up = vUv.y * vUv.y;
    float across = sqrt(1.0 - up * up);
    vec3 d = vec3(sin(turn * 6.2831853) * across, up, -cos(turn * 6.2831853) * across);
    float fade = smoothstep(0.015, 0.11, d.y);
    if (fade <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    // Зерно случайное: регулярный узор при растяжении панорамы виден сеткой
    vec3 h3 = fract(vec3(gl_FragCoord.xyx) * 0.1031);
    h3 += dot(h3, h3.yzx + 33.33);
    float dither = fract((h3.x + h3.y) * h3.z);
    vec3 sum = vec3(0.0);
    vec2 slope = d.xz / (d.y + 0.05);
    // У горизонта шаг луча крупнее складок: сглаживаем рисунок, а не рвём его
    float lod = log2(1.0 + length(slope) * 24.0 / float(STEPS));
    for (int i = 0; i < STEPS; i++) {
        // Внизу, где кромка резкая, шаги чаще, а в редеющей вышине — реже
        float u = (float(i) + dither) / float(STEPS);
        float t = u * (0.4 + 0.6 * u);
        vec2 p = slope * (3.4 + t * 2.1);
        // Лучи зависят только от стороны света и стоят ровно вдоль поля Земли
        float rays = textureLod(uNoise, vec2(turn * 5.0 + uTime * 0.0009, length(p) * 0.011 + uTime * 0.002), 0.5).r;
        float lift = smoothstep(0.0, 0.07, t);
        // Лучи тянутся выше там, где поток частиц гуще
        float tall = exp(-t * mix(7.5, 2.3, smoothstep(0.35, 0.75, rays)));
        if (tall < 0.012) continue;
        float c = curtain(p, lod);
        vec3 tint = mix(vec3(0.10, 1.0, 0.42), vec3(0.16, 0.62, 0.60), smoothstep(0.08, 0.38, t));
        tint = mix(tint, vec3(0.62, 0.16, 0.66), smoothstep(0.35, 0.9, t));
        sum += tint * c * lift * tall * (0.55 + rays * 0.9) * (0.4 + 1.2 * u);
    }
    sum *= 7.0 / float(STEPS);
    gl_FragColor = vec4(sum * fade, 1.0);
}
`;
