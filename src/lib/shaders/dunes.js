import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { SANDS } from '../duneForms';
import { lakeFragment } from './lake';

/**
 * Пустыня: песок с рябью, солончак, песчаник, пальмы, вода оазиса.
 * Карта песков (duneForms.duneTexture) хранит высоту, тени дюн, верх скал и
 * места, где в песке спят семена.
 */
export const DUNES = {
    uNoise: { value: null },
    uSands: { value: null },
    uTime: { value: 0 },
    uSea: { value: 0 },
    uNight: { value: 0 },
    /** Буря: 0 — тихо, 1 — стена пыли прошла над зрителем. */
    uStorm: { value: 0 },
    /** Сколько песка уже перенёс ветер: рябь ползёт. */
    uBlow: { value: 0 },
    uDry: { value: 0 },
    uBloom: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.8, 0.4, -0.46).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.6, 0.6, 0.6) },
};

const MAP = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uSands;
uniform float uTime;
uniform float uNight;
uniform float uStorm;
uniform float uBlow;
uniform float uDry;
uniform float uBloom;
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
/** Высота песка, свет с тенями дюн, верх скал, семена. */
vec4 sandsAt(vec2 p) {
    return textureLod(uSands, (p - vec2(${SANDS.x.toFixed(1)}, ${SANDS.z.toFixed(1)})) / ${SANDS.size.toFixed(1)} + 0.5, 0.0);
}
`;

const GROUND = /* glsl */ `
{
    vec3 n = normalize(vWN);
    float dist = length(cameraPosition - vW);
    vec4 sands = sandsAt(vW.xz);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.013);
    vec4 n1 = texture2D(uNoise, vW.zx * 0.071);
    vec4 n2 = texture2D(uNoise, vW.xz * 0.37);
    vec4 n3 = texture2D(uNoise, vW.zx * 2.3);
    vec4 n4 = texture2D(uNoise, vW.xz * 9.1);
    float close = falloff(20.0, 5.0, dist);
    float up = vW.y - uSea;

    // Песок: у гребней бледнее и мельче, во впадинах рыжий и крупный
    float crest = smoothstep(1.0, 7.5, vW.y);
    float steep = 1.0 - n.y;
    vec3 sand = mix(vec3(0.50, 0.272, 0.122), vec3(0.635, 0.400, 0.205), clamp(crest * 0.6 + n0.r * 0.5, 0.0, 1.0));
    sand *= 0.90 + 0.20 * n1.r;
    // Зёрна разных пород: тёмные и светлые
    sand *= 1.0 + (n4.a - 0.5) * 0.42 * close + (n3.a - 0.5) * 0.16 * falloff(40.0, 12.0, dist);

    // Между дюнами ветер выдул песок до каменистой корки
    float floor_ = falloff(2.0, 0.9, vW.y + (n1.r - 0.5) * 1.6) * falloff(0.10, 0.03, steep);
    float pebble = smoothstep(0.60, 0.70, n3.r * 0.6 + n4.r * 0.4);
    vec3 gravel = mix(vec3(0.40, 0.255, 0.145), vec3(0.17, 0.115, 0.080), pebble * smoothstep(0.4, 0.6, n2.r));
    base = mix(sand, gravel, floor_ * 0.55);
    bedRough = 0.96;

    // ── Рябь: гряды поперёк ветра, с развилками; на осыпи её нет ──
    vec2 wind = vec2(-0.86, 0.51);
    float along = dot(vW.xz, wind);
    float bend = (n0.r - 0.5) * 7.0 + (n1.r - 0.5) * 1.15 + (n2.r - 0.5) * 0.10;
    float f1 = along * 4.3 + bend * 2.3 - uBlow;
    // Второй строй гряд: на стыках строёв рябь ветвится
    float f3 = along * 4.3 + bend * 2.3 + 0.5 + (n1.b - 0.5) * 1.2 - uBlow;
    float fork = smoothstep(0.46, 0.54, texture2D(uNoise, vW.xz * vec2(0.21, 0.33)).r);
    f1 = mix(f1, f3, fork);
    float f2 = along * 0.62 + bend * 0.8 - uBlow * 0.16;
    float w1 = fwidth(f1);
    float w2 = fwidth(f2);
    float lee = smoothstep(0.12, 0.22, steep) * step(0.0, dot(n.xz, wind));
    float keep = (1.0 - lee) * (1.0 - floor_ * 0.75);
    // Наветренная сторона гряды положе подветренной
    float t1 = fract(f1);
    float t2 = fract(f2);
    // Гряды ветвятся: местами одна уходит под другую
    float s1 = t1 < 0.68 ? 0.47 : -1.0;
    float s2 = t2 < 0.68 ? 0.47 : -1.0;
    s1 *= smoothstep(0.0, 0.14, t1) * smoothstep(0.0, 0.10, 1.0 - t1) * smoothstep(0.0, 0.08, abs(t1 - 0.68));
    s2 *= smoothstep(0.0, 0.16, t2) * smoothstep(0.0, 0.14, 1.0 - t2) * smoothstep(0.0, 0.10, abs(t2 - 0.68));
    float r1 = s1 * falloff(0.55, 0.16, w1) * keep * (0.45 + 0.75 * smoothstep(0.35, 0.6, n0.r * 0.4 + n2.r * 0.6));
    float r2 = s2 * falloff(0.5, 0.16, w2) * keep;
    vec2 g = wind * (r1 * 0.34 + r2 * 0.035);
    g += (n3.yz - 0.5).yx * GRAIN * 2.3 * 0.022 * falloff(40.0, 12.0, dist) + (n4.yz - 0.5) * GRAIN * 9.1 * 0.010 * close;
    g += (n2.yz - 0.5) * GRAIN * 0.37 * 0.035 * (0.6 + floor_ * 2.0);
    // В бороздах скопились тёмные тяжёлые зёрна
    base *= 1.0 - 0.09 * falloff(0.4, 0.0, abs(t1 - 0.93) * 2.5) * keep * falloff(0.55, 0.16, w1);
    // По осыпи сползают языки песка
    float tongue = texture2D(uNoise, vec2(dot(vW.xz, vec2(0.51, 0.86)) * 0.55, vW.y * 0.045 + n1.r * 0.05)).r;
    base *= 1.0 + (tongue - 0.5) * 0.26 * lee * falloff(75.0, 35.0, dist);

    // ── След фенека: цепочка ямок от зрителя к норе ──
    float lane = vW.x - 1.9 - sin(vW.z * 0.42) * 0.75 - sin(vW.z * 0.17) * 0.9;
    float pace = vW.z / 0.42;
    vec2 paw = vec2((lane + (mod(floor(pace), 2.0) - 0.5) * 0.17) / 0.055, (fract(pace) - 0.5) * 0.42 / 0.075);
    float dent = exp(-dot(paw, paw)) * smoothstep(20.0, 22.0, vW.z) * (1.0 - uStorm);
    g += paw * dent * vec2(1.0, 1.0) * -0.55;
    base *= 1.0 - dent * 0.22;

    // ── Берег оазиса: сырой песок, у воды зелёная кромка ──
    float shore = falloff(0.75, 0.22, vW.y + (n2.r - 0.5) * 0.35) * falloff(24.0, 13.0, length((vW.xz - vec2(-8.0, 7.0)) * vec2(1.0, 1.4)));
    vec3 turf = mix(vec3(0.060, 0.078, 0.022), vec3(0.165, 0.180, 0.055), n3.r * 0.6 + n2.r * 0.4);
    base = mix(base, turf, shore * smoothstep(0.35, 0.60, n2.r * 0.5 + n3.r * 0.5) * (1.0 - uDry) * smoothstep(0.02, 0.22, vW.y) * 0.8);
    float wet = falloff(0.34, 0.05, up + (n2.r - 0.5) * 0.14) * (1.0 - uDry);
    base *= mix(1.0, 0.46, wet * step(-0.05, up));
    bedRough = mix(bedRough, 0.35, wet);
    g *= 1.0 - shore * 0.7;

    // ── Солончак: белая корка многоугольниками на месте озера ──
    float salt = uDry * falloff(0.34, 0.12, vW.y + (n2.r - 0.5) * 0.16) * falloff(22.0, 12.0, length((vW.xz - vec2(-8.0, 7.0)) * vec2(1.0, 1.4)));
    if (salt > 0.01) {
        vec2 c = vW.xz * 0.95 + (n2.yz - 0.5) * 0.6;
        vec2 cell = floor(c);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = cell + vec2(float(i), float(j));
            vec2 r = o + 0.15 + 0.7 * textureLod(uNoise, (o + 0.5) / 256.0, 0.0).ar - c;
            float d = dot(r, r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        float rim = falloff(0.16, 0.03, sqrt(d2) - sqrt(d1));
        vec3 crust = mix(vec3(0.52, 0.46, 0.38), vec3(0.86, 0.84, 0.80), max(rim, smoothstep(0.42, 0.62, n3.r * 0.5 + n1.r * 0.5)));
        base = mix(base, crust, salt * smoothstep(0.3, 0.5, n2.r * 0.5 + 0.28));
        g = mix(g, (n3.yz - 0.5) * 0.9 + vec2(rim * 0.2), salt);
        bedRough = mix(bedRough, 0.7, salt);
    }

    // ── Цветение: издали дюны стоят в пятнах ──
    float spread = smoothstep(0.0, 0.25, uBloom * 1.35 - length(vW.xz - vec2(-8.0, 7.0)) / 95.0);
    float meadow = sands.a * spread;
    vec3 green = mix(vec3(0.075, 0.110, 0.028), vec3(0.200, 0.235, 0.070), n3.r);
    base = mix(base, green, meadow * smoothstep(0.34, 0.54, n2.r * 0.55 + n3.r * 0.45) * mix(0.45, 0.72, smoothstep(9.0, 30.0, dist)));
    vec3 petal = mix(vec3(0.46, 0.105, 0.42), vec3(0.72, 0.50, 0.055), smoothstep(0.46, 0.54, n1.r));
    petal = mix(petal, vec3(0.75, 0.70, 0.66), smoothstep(0.60, 0.66, n0.r));
    base = mix(base, petal, meadow * smoothstep(0.44, 0.58, n3.r * 0.55 + n4.r * 0.45) * mix(0.12, 0.95, smoothstep(9.0, 30.0, dist)));

    // ── Позёмка: ленты песка бегут по ветру ──
    float blow = smoothstep(0.25, 0.8, uStorm);
    if (blow > 0.01) {
        vec2 q = vec2(along * 0.045 - uTime * 0.85, dot(vW.xz, vec2(0.51, 0.86)) * 0.34);
        float ribbon = texture2D(uNoise, q).r * 0.6 + texture2D(uNoise, q * vec2(2.3, 1.9) + 0.3).r * 0.4;
        base = mix(base, vec3(0.74, 0.50, 0.29), smoothstep(0.46, 0.68, ribbon) * blow * 0.75);
        g *= 1.0 - smoothstep(0.46, 0.68, ribbon) * blow * 0.8;
    }

    bedN = normalize(n - vec3(g.x, 0.0, g.y));
    // Песчинки-зеркальца: каждая вспыхивает под своим углом
    vec3 V = normalize(cameraPosition - vW);
    vec4 mica = texture2D(uNoise, floor(vW.xz * 60.0) / 256.0);
    float flash = step(0.985, fract(mica.a * 7.3 + dot(V, vec3(3.1, 1.7, 2.3)) * 2.0)) * close;
    bedGlow = uSunCol * vec3(1.0, 0.9, 0.7) * flash * 0.10 * (1.0 - wet) * sands.g;

    // Марево: раскалённая низина вдали отражает небо
    float graze = falloff(0.055, 0.012, V.y) * smoothstep(48.0, 85.0, dist) * falloff(3.4, 1.4, vW.y);
    float shimmer = smoothstep(0.35, 0.65, texture2D(uNoise, vec2(vW.x * 0.02, vW.z * 0.011 + uTime * 0.012)).r);
    base = mix(base, uAmbient * 0.95, graze * shimmer * (1.0 - uNight) * (1.0 - uStorm) * 0.75);

    float under = -up;
    if (under > 0.0) {
        base *= exp(-under * vec3(1.2, 0.55, 0.62) * 1.5);
        bedRough = 1.0;
        bedGlow *= 0.0;
    }
    bedSun = clamp(sands.g, 0.0, 1.0);
    diffuseColor.rgb = base;
}
`;

/** Свет песка: он рассеивает назад к Солнцу и не темнеет к краю, как шар. */
const LIT = `#include <lights_fragment_end>
    reflectedLight.directDiffuse *= bedSun;
    reflectedLight.directSpecular *= bedSun;`;

export function createSandMaterial() {
    DUNES.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, DUNES);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWN = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}
                uniform float uSea;
                uniform vec3 uSunCol;
                uniform vec3 uAmbient;
                varying vec3 vW;
                varying vec3 vWN;
                vec3 bedN;
                vec3 bedGlow;
                float bedRough;
                float bedSun;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 base;\n${GROUND}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = bedRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(bedN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bedGlow;')
            .replace('#include <lights_fragment_end>', LIT);
    };
    material.customProgramCacheKey = () => 'dunes-sand';
    return material;
}

/** Песчаник: слои от розового до ржавого, чёрный пустынный загар, натёки. */
export function createSandstone() {
    DUNES.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, DUNES);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vec4 rw = vec4(transformed, 1.0);
                vec3 rn = objectNormal;
                #ifdef USE_INSTANCING
                    rw = instanceMatrix * rw;
                    rn = mat3(instanceMatrix) * (rn / vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2])));
                #endif
                vW = (modelMatrix * rw).xyz;
                vWN = normalize(rn);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\nvarying vec3 vW;\nvarying vec3 vWN;\nvec3 rockN;`)
            .replace('#include <color_fragment>', `#include <color_fragment>
            {
                vec3 n = normalize(vWN);
                float side = abs(n.x) > abs(n.z) ? vW.z : vW.x;
                vec4 a = texture2D(uNoise, vec2(side * 0.045, vW.y * 0.045));
                vec4 b = texture2D(uNoise, vec2(side * 0.21, vW.y * 0.21));
                float layer = texture2D(uNoise, vec2(side * 0.004, vW.y * 0.055 + a.r * 0.05)).r;
                float thin = texture2D(uNoise, vec2(side * 0.01, vW.y * 0.31 + a.r * 0.12)).r;
                vec3 rock = mix(vec3(0.30, 0.125, 0.062), vec3(0.56, 0.315, 0.180), smoothstep(0.36, 0.64, layer));
                rock *= 0.72 + thin * 0.55;
                // Загар стекает по стенам полосами
                float stain = smoothstep(0.55, 0.72, texture2D(uNoise, vec2(side * 0.16, vW.y * 0.012)).r * 0.7 + b.r * 0.3) * falloff(0.6, 0.2, n.y);
                rock = mix(rock, vec3(0.085, 0.050, 0.036), stain * 0.7);
                rock = mix(rock, vec3(0.58, 0.35, 0.175), smoothstep(0.55, 0.85, n.y + (b.r - 0.5) * 0.5) * 0.8);
                diffuseColor.rgb = rock;
                vec3 slope = vec3((b.y - 0.5) * 1.6, (thin - 0.5) * 1.1 + (b.z - 0.5), (b.z - 0.5) * 1.6);
                rockN = normalize(n - slope * 0.75);
            }`)
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(rockN, 0.0)).xyz);');
    };
    material.customProgramCacheKey = () => 'dunes-rock';
    return material;
}

/** Пальма: вайи качаются, в засуху буреют и повисают вдоль ствола. */
export function createPalmMaterial(env = DUNES) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.7, vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, env);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aFrond;\nuniform float uTime;\nuniform float uDry;\nuniform float uStorm;\nvarying float vFrond;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vFrond = aFrond;
                {
                    vec2 seed = vec2(0.0);
                    #ifdef USE_INSTANCING
                        seed = instanceMatrix[3].xz;
                    #endif
                    float gust = 0.35 + uStorm * 2.6;
                    float t = uTime * (1.1 + uStorm * 3.0) + seed.x * 0.7 + seed.y;
                    float f2 = aFrond * aFrond;
                    transformed.y -= f2 * uDry * 1.9;
                    transformed.xz *= 1.0 - f2 * uDry * 0.42;
                    transformed.y += sin(t * 1.7 + transformed.x * 2.0 + transformed.z) * 0.10 * f2 * gust;
                    float tall = transformed.y * transformed.y * 0.0035;
                    transformed.x += (sin(t) * 0.35 - uStorm * 1.5) * tall * gust * 0.4 - f2 * uStorm * 0.9;
                    transformed.z += (cos(t * 0.8) * 0.3 + uStorm * 0.8) * tall * gust * 0.4 + f2 * uStorm * 0.5;
                }`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uDry;\nuniform vec3 uSunCol;\nvarying float vFrond;')
            .replace('#include <color_fragment>', `#include <color_fragment>
                float leafy = step(0.05, vFrond);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.185, 0.085) * (0.6 + vFrond * 0.6), uDry * leafy * 0.92);`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uSunCol * leafy * 0.05;');
    };
    material.customProgramCacheKey = () => 'dunes-palm';
    return material;
}

/** Верблюды в пути: ноги шагают, тело покачивается. */
export function createCamelMaterial() {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true });
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = DUNES.uTime;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uTime;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                #ifdef USE_INSTANCING
                {
                    // Иноходь: ноги одной стороны идут вместе
                    float beat = uTime * 2.6 + float(gl_InstanceID) * 1.9 + step(0.0, position.z) * 3.1416 + step(0.0, position.x) * 0.5;
                    float leg = clamp((1.25 - position.y) / 1.25, 0.0, 1.0) * step(abs(position.x), 0.95);
                    transformed.x += sin(beat) * 0.34 * leg;
                    transformed.y += max(cos(beat), 0.0) * 0.12 * leg * leg;
                    transformed.y += sin(uTime * 2.6 + position.x * 0.9) * 0.03 * (1.0 - leg);
                }
                #endif`);
    };
    material.customProgramCacheKey = () => 'dunes-camel';
    return material;
}

// ─── Вода ───────────────────────────────────────────────────────────────────

export const oasisLake = lakeFragment({
    common: `${MAP}
vec4 mapAt(vec2 p) { vec4 s = sandsAt(p); return vec4(s.r, s.g, 1.0, 1.0); }
float cloudShade(vec2 p) { return 1.0; }`,
    top: 'sandsAt(p).b',
    hill: /* glsl */ `
vec3 hill(vec3 p, vec3 n) {
    float grain = textureLod(uNoise, vec2(p.x + p.z, p.y) * 0.13, 0.0).r;
    vec3 c = mix(vec3(0.50, 0.28, 0.13), vec3(0.62, 0.39, 0.20), grain);
    return mix(c, vec3(0.42, 0.20, 0.30), sandsAt(p.xz).a * uBloom * 0.6);
}`,
    body: 'vec3(0.022, 0.075, 0.062)',
    // Озерцо в котловине: рябь едва заметна, в бурю сильнее
    stir: 'g *= 0.35 + uStorm * 1.2;',
});
