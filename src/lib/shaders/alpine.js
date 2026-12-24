import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { PLOT } from '../alpineForms';
import { PANORAMA_MAP } from './sky';

/**
 * Склоны, озеро и клубы (пепел, снежная пыль). Свет Солнца с тенями от
 * дальних гребней лежит готовым в карте рельефа — alpineForms.rangeTexture.
 */
export const ALPINE = {
    uNoise: { value: null },
    uRange: { value: null },
    uTime: { value: 0 },
    uDetail: { value: 1 },
    /** Снежники ушли, склон осыпается, вулкан проснулся: 0…1. */
    uBare: { value: 0 },
    uScree: { value: 0 },
    uFire: { value: 0 },
    /** Насколько далеко от кратера ушла лава. */
    uFront: { value: 0 },
    uSea: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.8, 0.46, -0.16).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.5, 0.6, 0.7) },
};

const COMMON = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uRange;
uniform float uTime;
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
vec4 rangeAt(vec2 p) {
    return textureLod(uRange, (p - vec2(${PLOT.x.toFixed(1)}, ${PLOT.z.toFixed(1)})) / ${PLOT.size.toFixed(1)} + 0.5, 0.0);
}
/** Тени облаков плывут по склонам. */
float cloudShade(vec2 p) {
    float c = textureLod(uNoise, p * 0.0052 + uTime * vec2(0.0016, 0.0007), 0.0).r;
    return 1.0 - 0.5 * smoothstep(0.52, 0.66, c);
}
`;

const HEAD = /* glsl */ `
${COMMON}
uniform float uDetail;
uniform float uBare;
uniform float uScree;
uniform float uFire;
uniform float uFront;
uniform float uSea;
varying vec3 vW;
varying vec3 vWN;
varying vec2 vLava;
vec3 alpN;
float alpRough;
vec3 alpGlow;
float alpSun;
float alpSky;
`;

const SURFACE = /* glsl */ `
{
    vec3 n = normalize(vWN);
    vec4 range = rangeAt(vW.xz);
    float dist = length(cameraPosition - vW);
    // Сетка сглаживает гребни, карта высот их помнит: наклон берём и оттуда
    vec2 e = vec2(1.15, 0.0);
    vec3 crisp = vec3(rangeAt(vW.xz - e.xy).r - rangeAt(vW.xz + e.xy).r, 2.3, rangeAt(vW.xz - e.yx).r - rangeAt(vW.xz + e.yx).r);
    n = normalize(mix(n, normalize(crisp), 0.75 * smoothstep(1.0, 4.0, vW.y)));
    // Склон снимаем сбоку, полку — сверху: рисунок не тянется
    vec2 side = abs(n.x) > abs(n.z) ? vW.zy : vW.xy;
    float steep = falloff(0.86, 0.6, n.y);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.017);
    vec4 n1 = mix(texture2D(uNoise, vW.xz * 0.075), texture2D(uNoise, side * 0.075), steep);
    vec4 n2 = mix(texture2D(uNoise, vW.zx * 0.36), texture2D(uNoise, side * 0.36), steep);
    vec4 n3 = texture2D(uNoise, (steep > 0.5 ? side : vW.xz) * 1.6);
    float near = falloff(130.0, 30.0, dist);
    float flow = range.a;

    // ── Скала: слои, приподнятые вместе с хребтом ──
    float layer = vW.y * 0.55 + vW.x * 0.10 + (n1.r - 0.5) * 3.2;
    float band = texture2D(uNoise, vec2(layer * 0.11, 0.37)).r;
    float thin = texture2D(uNoise, vec2(layer * 0.47, 0.81)).r;
    vec3 rock = mix(vec3(0.115, 0.098, 0.088), vec3(0.34, 0.285, 0.235), band * 0.55 + n2.r * 0.45);
    // Анды цветные: железо красит слои в охру и ржавчину
    rock = mix(rock, vec3(0.33, 0.165, 0.095), smoothstep(0.52, 0.72, n0.r) * smoothstep(0.35, 0.7, thin) * 0.75);
    rock = mix(rock, vec3(0.40, 0.33, 0.22), smoothstep(0.55, 0.75, n0.a * 0.3 + n0.r * 0.7) * 0.35);
    rock *= 0.62 + 0.76 * n3.r;
    // Промоины темнее: там сыро и лежит тень
    rock *= 1.0 - 0.35 * smoothstep(0.22, 0.5, flow);
    vec3 gravel = mix(vec3(0.125, 0.105, 0.09), vec3(0.29, 0.25, 0.205), n3.r * 0.55 + n2.r * 0.45);

    // ── Луг ──
    float gentle = falloff(0.62, 0.30, 1.0 - n.y) ;
    float high = vW.y + (n1.r - 0.5) * 7.0;
    float meadow = smoothstep(0.62, 0.86, n.y + (n2.r - 0.5) * 0.25) * falloff(15.0, 6.0, high) * smoothstep(uSea + 0.12, uSea + 0.5, vW.y + (n2.r - 0.5) * 0.3);
    vec3 grass = mix(vec3(0.115, 0.120, 0.035), vec3(0.30, 0.245, 0.085), n1.r * 0.5 + n2.r * 0.5);
    grass = mix(grass, vec3(0.075, 0.115, 0.028), smoothstep(0.38, 0.6, flow + (n1.r - 0.5) * 0.3));
    grass *= 0.72 + 0.56 * n3.r;
    float cover = meadow * (1.0 - smoothstep(n2.r * 0.55, n2.r * 0.55 + 0.45, uScree));

    // Осыпь: щебень лежит веером под скалами и в промоинах
    float talus = smoothstep(0.34, 0.6, flow + (n2.r - 0.5) * 0.3) * smoothstep(0.55, 0.8, n.y);
    vec3 base = mix(rock, gravel, max(talus, smoothstep(0.7, 0.9, n.y) * 0.8));
    base = mix(base, grass, cover);

    vec2 grit = (n2.yz - 0.5) * GRAIN * 0.36 * 0.8 + (n3.yz - 0.5) * GRAIN * 1.6 * 0.3 * near + (n1.yz - 0.5) * GRAIN * 0.075 * 2.6;
    grit *= mix(1.0, 0.22, max(cover, smoothstep(0.85, 0.97, n.y) * 0.8));
    vec3 bump = steep > 0.5 ? (abs(n.x) > abs(n.z) ? vec3(0.0, grit.y, grit.x) : vec3(grit.x, grit.y, 0.0)) : vec3(grit.x, 0.0, grit.y);
    float ledge = (thin - 0.5) * smoothstep(0.35, 0.65, steep) * 0.5;
    alpRough = mix(0.86, 0.96, cover);

    // Галечный берег и мокрая кромка
    float beach = falloff(uSea + 0.62, uSea + 0.2, vW.y + (n2.r - 0.5) * 0.35);
    vec3 pebble = mix(vec3(0.13, 0.12, 0.11), vec3(0.42, 0.39, 0.35), texture2D(uNoise, vW.xz * 0.9).a * 0.5 + n3.r * 0.5);
    base = mix(base, pebble, beach);
    float wet = falloff(uSea + 0.14, uSea + 0.03, vW.y);
    base *= mix(1.0, 0.5, wet);
    alpRough = mix(alpRough, 0.3, wet * step(uSea - 0.05, vW.y));

    // ── Снег: держится на полках и в промоинах, где его не достаёт солнце ──
    float line = mix(17.0, 47.0, uBare) + (n0.r - 0.5) * 9.0 + (n1.r - 0.5) * 6.0 + (range.g - 0.5) * 5.0;
    float hold = smoothstep(0.50, 0.74, n.y + (n2.r - 0.5) * 0.30 + flow * 0.25);
    float snow = smoothstep(line - 1.5, line + 5.0, vW.y) * hold;
    // Языки снежников спускаются по кулуарам ниже границы
    float tongue = smoothstep(0.30, 0.46, flow) * smoothstep(line - 9.0, line - 2.0, vW.y) * smoothstep(0.45, 0.65, n.y) * smoothstep(0.42, 0.6, n1.r + 0.1);
    snow = clamp(max(snow, tongue), 0.0, 1.0);
    snow = smoothstep(0.25, 0.75, snow + (n3.r - 0.5) * 0.5 * near + (n2.r - 0.5) * 0.35);
    vec3 white = mix(vec3(0.80, 0.85, 0.92), vec3(0.95, 0.96, 0.97), n1.r);
    // Пепел ложится на снег
    float ash = uFire * smoothstep(0.25, 0.6, n1.r * 0.6 + n0.r * 0.4 + 0.12);
    white = mix(white, vec3(0.16, 0.145, 0.135), ash * 0.85);
    base = mix(base, base * 0.5 + vec3(0.03, 0.028, 0.026), ash * 0.6 * (1.0 - snow));
    base = mix(base, white, snow);
    bump *= 1.0 - snow * 0.75;
    alpRough = mix(alpRough, 0.62, snow);

    // ── Лава: корка трескается, в разломах видно жар ──
    alpGlow = vec3(0.0);
    if (vLava.x > 0.0 && uFire > 0.005) {
        float edge = vLava.x + (n2.r - 0.5) * 0.55;
        float reached = falloff(uFront, uFront - 0.08, vLava.y);
        float bed = smoothstep(0.18, 0.42, edge) * reached;
        vec2 run = vec2(vW.x, vW.z) * 0.42 - vec2(0.0, uTime * 0.05);
        float a = texture2D(uNoise, run).r;
        float b = texture2D(uNoise, run.yx * 1.7 + 0.3 - uTime * 0.02).r;
        float cracks = pow(max(1.0 - abs(a - b) * 4.0, 0.0), 3.0);
        float heat = clamp(cracks * 0.75 + smoothstep(0.45, 0.95, edge) * (1.15 - vLava.y * 0.5), 0.0, 1.3);
        base = mix(base, vec3(0.022, 0.018, 0.017), bed);
        vec3 fire = mix(vec3(0.75, 0.045, 0.004), vec3(1.0, 0.42, 0.06), smoothstep(0.45, 1.1, heat)) * heat * heat;
        alpGlow = fire * bed * uFire * 5.0;
        // Отсвет на склоне вокруг русла
        alpGlow += vec3(0.5, 0.075, 0.01) * smoothstep(-0.4, 0.5, vLava.x) * (1.0 - bed) * reached * uFire * 0.35 * base * 4.0;
    }

    alpN = normalize(n - bump * mix(0.55, 1.0, near) + vec3(0.0, ledge, 0.0));

    // Под водой видно дно, но недолго
    float under = uSea - vW.y;
    if (under > 0.0) {
        base *= exp(-under * vec3(1.15, 0.42, 0.36) * 1.6);
        alpRough = 1.0;
    }
    alpSun = clamp(range.g, 0.0, 1.0) * cloudShade(vW.xz);
    alpSky = range.b;
    diffuseColor.rgb = base;
}
`;

export function createRangeMaterial() {
    ALPINE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, ALPINE);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute vec2 aLava;
                varying vec3 vW;
                varying vec3 vWN;
                varying vec2 vLava;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWN = normalize(mat3(modelMatrix) * objectNormal);
                vLava = aLava;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${HEAD}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACE}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = alpRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(alpN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += alpGlow;')
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
                reflectedLight.directDiffuse *= alpSun;
                reflectedLight.directSpecular *= alpSun;
                reflectedLight.indirectDiffuse *= alpSky;
                reflectedLight.indirectSpecular *= alpSky;`);
    };
    material.customProgramCacheKey = () => 'alpine-range';
    return material;
}

// ─── Озеро ──────────────────────────────────────────────────────────────────

export const lakeVertex = /* glsl */ `
varying vec3 vW;
void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const lakeFragment = /* glsl */ `
${COMMON}
${PANORAMA_MAP}
uniform float uSea;
uniform float uFire;
uniform float uBare;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
#ifdef MIRROR
uniform sampler2D tDiffuse;
uniform mat4 textureMatrix;
#endif

vec2 ripple(vec2 p, float s, vec2 v) {
    return (texture2D(uNoise, p * s + v * uTime).yz - 0.5) * GRAIN * s;
}

/** Горы в воде без второго прохода: луч идёт по карте высот. */
vec4 rangeInWater(vec3 from, vec3 dir) {
    float t = 1.5;
    float last = 0.0;
    for (int i = 0; i < 26; i++) {
        vec3 p = from + dir * t;
        float gap = p.y - rangeAt(p.xz).r;
        if (gap < 0.0) {
            // Уточняем место попадания
            float lo = last;
            float hi = t;
            for (int j = 0; j < 4; j++) {
                float m = (lo + hi) * 0.5;
                vec3 q = from + dir * m;
                if (q.y < rangeAt(q.xz).r) hi = m; else lo = m;
            }
            p = from + dir * hi;
            vec4 range = rangeAt(p.xz);
            vec2 e = vec2(1.0, 0.0);
            vec3 n = normalize(vec3(rangeAt(p.xz - e.xy).r - rangeAt(p.xz + e.xy).r, 2.0, rangeAt(p.xz - e.yx).r - rangeAt(p.xz + e.yx).r));
            float line = mix(17.0, 47.0, uBare);
            float snow = smoothstep(line - 3.0, line + 5.0, range.r) * smoothstep(0.45, 0.7, n.y);
            vec3 c = mix(vec3(0.19, 0.155, 0.12), vec3(0.15, 0.145, 0.05), falloff(13.0, 4.0, range.r) * smoothstep(0.6, 0.85, n.y));
            c = mix(c, mix(vec3(0.88), vec3(0.2), uFire), snow);
            c *= uAmbient * 0.55 * range.b + uSunCol * max(dot(n, uSunDir), 0.0) * range.g * 0.9;
            float fog = smoothstep(uFogRange.x, uFogRange.y, hi + length(cameraPosition - from));
            return vec4(mix(c, uFog, fog), 1.0);
        }
        last = t;
        t += max(0.9, gap * 0.62);
        if (t > 190.0) break;
    }
    return vec4(0.0);
}

void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vW.xz;
    float depth = max(uSea - rangeAt(p).r, 0.0);

    // Ветер ходит по озеру пятнами: где-то рябь, где-то зеркало
    float gust = smoothstep(0.42, 0.66, texture2D(uNoise, p * 0.013 + uTime * vec2(0.003, 0.001)).r);
    vec2 g = (ripple(p, 0.21, vec2(0.012, 0.007)) * 0.05 + ripple(p.yx, 0.83, vec2(-0.03, 0.021)) * 0.017) * mix(0.16, 1.0, gust);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = max(dot(N, V), 0.02);
    float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0) / (1.0 + gust * 0.5);

    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.002;
    vec3 refl = mix(uHorizon, uZenith, pow(R.y, 0.5));
    vec4 cloud = panoramaAt(R);
    refl = refl * (1.0 - cloud.a) + cloud.rgb;
    #ifdef MIRROR
        vec4 m = textureMatrix * vec4(vW.x, -vW.z, 0.0, 1.0);
        vec2 uv = m.xy / m.w + vec2(N.x * 0.5, -N.z * 0.8);
        refl = min(texture2D(tDiffuse, clamp(uv, 0.002, 0.998)).rgb, vec3(4.0));
    #else
        vec4 hill = rangeInWater(vW, normalize(R));
        refl = mix(refl, hill.rgb, hill.a);
    #endif

    // Ледниковая вода: каменная мука делает её молочно-бирюзовой
    vec3 light = (uAmbient * 0.6 + uSunCol * 0.45 * rangeAt(p).g) * cloudShade(p);
    vec3 body = mix(vec3(0.020, 0.105, 0.115), vec3(0.045, 0.060, 0.042), max(uBare * 0.8, uFire * 0.6)) * light;
    float thick = 1.0 - exp(-depth * 0.75);

    vec3 H = normalize(V + uSunDir);
    float a2 = mix(0.0009, 0.006, gust);
    float nh = max(dot(N, H), 0.0);
    float k = nh * nh * (a2 - 1.0) + 1.0;
    float spec = a2 / (3.1416 * k * k);
    vec3 sun = uSunCol * min(spec * 0.02 / max(NV, 0.2), 4.0) * rangeAt(p).g;

    float pass = (1.0 - F) * (1.0 - thick);
    vec3 col = refl * F + body * (1.0 - F) * thick + sun;
    float rim = smoothstep(0.0, 0.06, depth);
    col *= rim;
    pass = mix(1.0, pass, rim);
    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    col = mix(col, uFog, fog * rim);
    pass *= 1.0 - fog * rim;
    gl_FragColor = vec4(col, 1.0 - pass);
    #include <colorspace_fragment>
}
`;

// ─── Клубы: пепел и снежная пыль ────────────────────────────────────────────

export const puffVertex = /* glsl */ `
attribute vec4 aPuff;
attribute vec4 aLook;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vW;
varying vec3 vRight;
varying vec3 vUp;
void main() {
    vUv = position.xy * 2.0;
    vLook = aLook;
    vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vW = aPuff.xyz + (vRight * position.x + vUp * position.y) * aPuff.w * 2.0;
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

/** aLook: зерно, плотность, жар снизу, возраст. */
export const puffFragment = /* glsl */ `
${COMMON}
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uTint;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vW;
varying vec3 vRight;
varying vec3 vUp;
void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float turn = vLook.x * 6.283 + vLook.w * 0.5;
    mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec2 q = spin * vUv * 0.2 + vLook.x * 7.3;
    vec4 big = texture2D(uNoise, q);
    vec4 small = texture2D(uNoise, q * 3.1 - uTime * 0.004);
    float lump = big.r * 0.62 + small.r * 0.38;
    float body = falloff(1.0, 0.25, r + (0.5 - lump) * 1.15);
    float alpha = body * vLook.y * falloff(1.0, 0.8, r);
    if (alpha < 0.004) discard;

    // Клуб освещён как шар с буграми
    vec2 tilt = -(((big.yz - 0.5) * 0.9 + (small.yz - 0.5) * 0.8) * spin) * 2.2;
    vec2 face = vUv * 0.75 + tilt;
    vec3 n = normalize(vRight * face.x + vUp * face.y + cross(vRight, vUp) * 0.75);
    float sun = max(dot(n, uSunDir) * 0.6 + 0.4, 0.0);
    vec3 col = uTint * (uAmbient * (0.45 + 0.35 * n.y) + uSunCol * sun * sun * 0.85);
    col *= 0.62 + 0.6 * lump;
    float under = max(-n.y * 0.7 + 0.45, 0.0);
    col += vec3(1.0, 0.24, 0.035) * vLook.z * (under + (1.0 - lump) * 0.6) * 1.6;
    float fog = smoothstep(uFogRange.x, uFogRange.y, length(cameraPosition - vW));
    gl_FragColor = vec4(mix(col, uFog, fog * 0.4), alpha);
    #include <colorspace_fragment>
}
`;
