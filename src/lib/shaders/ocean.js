import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { CREST, DEPTH_REACH, WAVES } from '../oceanForms';
import { PANORAMA_MAP } from './sky';

/**
 * Тропическая вода. Цвет океана рождается не на поверхности, а в толще: вода
 * съедает красный свет за пару метров, а синий пускает на десятки и часть
 * его рассеивает обратно. Поэтому дно, кораллы и рыбы сами считают, сколько
 * воды между ними и взглядом, а поверхность добавляет только отражение,
 * блики и пену.
 */
export const OCEAN = {
    uNoise: { value: null },
    uDepth: { value: null },
    uTime: { value: 0 },
    uSea: { value: 0 },
    /** Сила волн: 1 — зыбь, 0 — штиль. */
    uSwell: { value: 1 },
    uDry: { value: 0 },
    uMurk: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.3, 0.6, -0.7).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.5, 0.6, 0.7) },
};

/** Сколько света проходит путь в воде и какой цвет она добавляет сама. */
const VOLUME = /* glsl */ `
uniform float uMurk;
vec3 absorbed(float path) {
    return exp(-path * mix(vec3(0.46, 0.082, 0.052), vec3(0.62, 0.30, 0.60), uMurk));
}
vec3 waterGlow() {
    return mix(vec3(0.0035, 0.058, 0.125), vec3(0.030, 0.062, 0.018), uMurk);
}
/** Убывающая ступень: у самого smoothstep обратные края не определены. */
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
`;

// ─── Дно и всё, что под водой ───────────────────────────────────────────────

const HEAD = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uSea;
uniform float uDry;
uniform float uSwell;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
varying vec3 vW;
varying vec3 vWN;
varying vec2 vZone;
vec3 bedN;
float bedRough;
vec3 bedGlow;
${VOLUME}
#define GRAIN ${SLOPE.toFixed(1)}
/** Солнечная сетка: свет, собранный гребнями волн в яркие нити. */
float caustic(vec2 p) {
    float a = texture2D(uNoise, p * 0.085 + vec2(uTime * 0.011, uTime * 0.006)).r;
    float b = texture2D(uNoise, p.yx * 0.097 - vec2(uTime * 0.009, uTime * 0.012)).r;
    float c = texture2D(uNoise, p * 0.21 + vec2(-uTime * 0.017, uTime * 0.013)).r;
    float web = 1.0 - abs(a - b) * 5.5;
    float fine = 1.0 - abs(b - c) * 5.0;
    return pow(max(web, 0.0), 5.0) * 1.3 + pow(max(fine, 0.0), 6.0) * 0.7;
}
`;

const BED = /* glsl */ `
    vec4 n1 = texture2D(uNoise, vW.xz * 0.061);
    vec4 n2 = texture2D(uNoise, vW.zx * 0.33 + 0.3);
    vec4 n3 = texture2D(uNoise, vW.xz * 1.7);
    // На крутом склоне рифа вид сверху растягивает рисунок: берём его сбоку
    float steep = falloff(0.86, 0.6, n.y);
    vec2 side = abs(n.x) > abs(n.z) ? vW.zy : vW.xy;
    n2 = mix(n2, texture2D(uNoise, side * 0.33 + 0.3), steep);
    n3 = mix(n3, texture2D(uNoise, side * 1.7), steep);
    float reef = clamp(vZone.x * 1.25 - 0.15 + (n2.r - 0.5) * 0.9, 0.0, 1.0);
    float green = smoothstep(0.35, 0.65, vZone.y + (n2.r - 0.5) * 0.5);

    // Коралловый песок: почти белый, с крупинками ракушек
    vec3 sand = mix(vec3(0.76, 0.63, 0.44), vec3(0.93, 0.83, 0.65), n1.r * 0.6 + n3.r * 0.4);
    sand *= 0.93 + 0.14 * n3.a;
    vec3 rock = mix(vec3(0.075, 0.062, 0.036), vec3(0.30, 0.24, 0.13), n2.r * 0.6 + n3.r * 0.4);
    rock = mix(rock, vec3(0.26, 0.11, 0.12), smoothstep(0.55, 0.75, n1.r) * 0.55);
    rock = mix(rock, vec3(0.42, 0.40, 0.35), uDry * 0.6);
    vec3 plants = mix(vec3(0.045, 0.085, 0.018), vec3(0.17, 0.22, 0.05), n3.r * 0.6 + n2.r * 0.4);
    base = mix(mix(sand, rock, reef), plants, green);

    vec2 g = (n2.yz - 0.5) * GRAIN * 0.33 * mix(0.06, 0.8, reef) + (n3.yz - 0.5) * GRAIN * 1.7 * mix(0.015, 0.16, max(reef, green));
    // Песчаная рябь на мелководье
    float lines = vW.x * 5.2 + vW.z * 3.1 + n1.r * 9.0;
    g += vec2(5.2, 3.1) * cos(lines) * 0.022 * (1.0 - reef) * smoothstep(0.1, -0.4, vW.y - uSea) * step(vW.y, 0.4);
    bedN = normalize(n - vec3(g.x, 0.0, g.y));
    bedRough = mix(0.92, 0.8, reef);

    // Мокрая полоса: волна уходит, песок темнеет и блестит
    float wash = uSea + 0.24 * uSwell + 0.06 + (n1.r - 0.5) * 0.3;
    float wet = falloff(wash + 0.12, wash - 0.05, vW.y) * (1.0 - uDry);
    base *= mix(1.0, 0.56, wet * (1.0 - green));
    bedRough = mix(bedRough, 0.24, wet * (1.0 - green));

    // Высохшее дно: такыр с трещинами и соль в низинах
    if (uDry > 0.01) {
        float bare = uDry * falloff(-0.2, -1.4, vW.y) * smoothstep(uSea, uSea + 0.6, vW.y);
        vec2 q = vW.xz * 0.62 + (n1.yz - 0.5) * 1.6;
        vec2 cell = floor(q);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
            vec2 o = vec2(float(x), float(y));
            vec2 r = texture2D(uNoise, (cell + o + 0.5) / 256.0).ab;
            float d = length(o + 0.15 + r.xy * vec2(0.7, 0.9) - fract(q));
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        float crack = falloff(0.10, 0.015, d2 - d1);
        vec3 mud = mix(vec3(0.24, 0.18, 0.12), vec3(0.42, 0.35, 0.25), n2.r);
        mud = mix(mud, vec3(0.80, 0.78, 0.74), falloff(-7.0, -12.0, vW.y) * smoothstep(0.4, 0.7, n1.r) * 0.8);
        mud *= 1.0 - crack * 0.75;
        base = mix(base, mud, bare * (1.0 - reef * 0.7));
        bedN = normalize(mix(bedN, n, bare * 0.4));
        bedRough = mix(bedRough, 0.95, bare);
    }
`;

const SURFACE = (bed) => /* glsl */ `
{
    vec3 n = normalize(vWN);
    vec3 base = vec3(1.0);
    ${bed ? BED : 'bedN = n; bedRough = 0.72;'}

    float under = uSea - vW.y;
    vec3 sea = vec3(1.0);
    bedGlow = vec3(0.0);
    if (under > 0.0) {
        vec3 V = normalize(cameraPosition - vW);
        // Преломлённый луч идёт в воде круче, чем снаружи
        float slant = sqrt(1.0 - (1.0 - V.y * V.y) / 1.77);
        float path = under * (0.75 + 1.0 / slant);
        sea = absorbed(path);
        float web = caustic(vW.xz + under * 0.2) * exp(-under * 0.22) * smoothstep(0.0, 0.5, under);
        sea *= 1.0 + web * mix(0.35, 1.0, uSwell) * 1.5 * (1.0 - uMurk * 0.8);
        bedGlow = waterGlow() * (1.0 - absorbed(path)) * (uAmbient + uSunCol * 0.35);
        // Мокрый блеск бывает только над водой
        bedRough = mix(bedRough, 1.0, smoothstep(0.0, 0.2, under));
    }
    diffuseColor.rgb *= base * sea;
}
`;

/** kind: 'bed' — дно с атрибутом aZone, 'life' — кораллы, рыбы, обломки. */
export function createSeaMaterial(kind, { swim = false, ...props } = {}) {
    OCEAN.uNoise.value = noiseTexture();
    const bed = kind === 'bed';
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: !bed, ...props });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, OCEAN);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                varying vec3 vW;
                varying vec3 vWN;
                varying vec2 vZone;
                uniform float uTime;
                ${bed ? 'attribute vec2 aZone;' : ''}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                ${swim ? `{
                    // Волна бежит по телу к хвосту
                    float wag = sin(uTime * 9.0 + instanceMatrix[3].x * 3.0 + instanceMatrix[3].z * 2.0 - position.x * 4.0);
                    transformed.z += wag * 0.16 * pow(max(0.5 - position.x, 0.0), 1.5);
                }` : ''}
                vec4 fw = vec4(transformed, 1.0);
                vec3 fn = objectNormal;
                #ifdef USE_INSTANCING
                    fw = instanceMatrix * fw;
                    mat3 fm = mat3(instanceMatrix);
                    fn = fm * (fn / vec3(dot(fm[0], fm[0]), dot(fm[1], fm[1]), dot(fm[2], fm[2])));
                #endif
                vW = (modelMatrix * fw).xyz;
                vWN = normalize(mat3(modelMatrix) * fn);
                vZone = ${bed ? 'aZone' : 'vec2(0.0)'};`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${HEAD}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACE(bed)}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = bedRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(bedN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bedGlow;');
    };
    material.customProgramCacheKey = () => `sea-${kind}-${swim}`;
    return material;
}

// ─── Поверхность ────────────────────────────────────────────────────────────

const num = (v) => v.toFixed(5);

/** Волны из общего списка: сдвиг точки и наклон поверхности. */
const SWELL = /* glsl */ `
void swell(vec2 p, float amp, out vec3 shift, out vec2 slope, out float pinch) {
    shift = vec3(0.0);
    slope = vec2(0.0);
    pinch = 0.0;
    float a;
    ${WAVES.map((w) => `a = dot(p, vec2(${num(w.x * w.k)}, ${num(w.z * w.k)})) - uTime * ${num(w.w)};
    shift += vec3(${num(w.x)} * cos(a) * 0.8, sin(a), ${num(w.z)} * cos(a) * 0.8) * ${num(w.amp)};
    slope += vec2(${num(w.x)}, ${num(w.z)}) * cos(a) * ${num(w.amp * w.k)};
    pinch += sin(a) * ${num(w.amp * w.k)};`).join('\n    ')}
    shift *= amp;
    slope *= amp;
    pinch *= amp;
}
/** Дно (r) и открытость волне (g) в точке. */
vec2 floorAt(vec2 p) {
    return textureLod(uDepth, p / ${(DEPTH_REACH * 2).toFixed(1)} + 0.5, 0.0).rg;
}
float swellAt(vec2 p, vec2 bed) {
    // На мелководье волна теряет высоту, у самого берега ложится
    return uSwell * bed.g * smoothstep(0.05, 3.5, uSea - bed.r);
}
`;

export const oceanVertex = /* glsl */ `
uniform sampler2D uDepth;
uniform float uTime;
uniform float uSea;
uniform float uSwell;
varying vec3 vW;
varying vec2 vRest;
${SWELL}
void main() {
    vRest = position.xz;
    vec2 bed = floorAt(vRest);
    // Вдали сетка крупнее волны: там форму заменяет одна рябь
    float near = 1.0 - smoothstep(60.0, 150.0, length(vRest));
    vec3 shift; vec2 slope; float pinch;
    swell(vRest, swellAt(vRest, bed) * near, shift, slope, pinch);
    vW = vec3(position.x + shift.x, uSea + shift.y, position.z + shift.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

export const oceanFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uDepth;
uniform float uTime;
uniform float uSea;
uniform float uSwell;
uniform float uDry;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
varying vec2 vRest;
${VOLUME}
${PANORAMA_MAP}
${SWELL}
#ifdef MIRROR
uniform sampler2D tDiffuse;
uniform mat4 textureMatrix;
uniform float uMirror;
#endif

vec2 ripple(vec2 p, float s, vec2 v) {
    return (texture2D(uNoise, p * s + v * uTime).yz - 0.5) * ${SLOPE.toFixed(1)} * s;
}

void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vRest;
    vec2 bed = floorAt(p);
    float depth = max(vW.y - bed.r, 0.0);
    float power = swellAt(p, bed);

    vec3 shift; vec2 slope; float pinch;
    swell(p, power, shift, slope, pinch);
    float far = 1.0 - smoothstep(90.0, 260.0, dist);
    slope *= far;

    float gust = smoothstep(0.35, 0.7, texture2D(uNoise, p * 0.006 + uTime * 0.0012).r);
    float chop = mix(0.03, 1.0, uSwell) * mix(0.55, 1.0, gust) * mix(0.35, 1.0, bed.g);
    vec2 g = slope
        + (ripple(p, 0.045, vec2(0.006, -0.004)) * 0.42
        + ripple(p.yx, 0.16, vec2(-0.015, 0.011)) * 0.17
        + ripple(p, 0.55, vec2(0.036, -0.028)) * 0.045) * chop;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    if (dot(N, V) < 0.02) N = normalize(N + V * 0.12);
    float NV = max(dot(N, V), 0.02);
    // Вдали видны в основном склоны, повёрнутые к зрителю: зеркало слабеет
    float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0) / (1.0 + 1.6 * chop * smoothstep(20.0, 160.0, dist));

    // ── Отражение ──
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.004;
    vec3 refl = mix(uHorizon, uZenith, pow(R.y, 0.5));
    float glare = max(dot(normalize(R), uSunDir), 0.0);
    refl += uSunCol * (pow(glare, 24.0) * 0.12 + pow(glare, 4.0) * 0.04);
    vec4 cloud = panoramaAt(R);
    refl = refl * (1.0 - cloud.a) + cloud.rgb;
    #ifdef MIRROR
    if (uMirror > 0.01) {
        vec4 m = textureMatrix * vec4(vW.x, -vW.z, 0.0, 1.0);
        vec2 uv = m.xy / m.w + vec2(N.x * 0.3, -N.z * 0.4);
        refl = mix(refl, min(texture2D(tDiffuse, clamp(uv, 0.002, 0.998)).rgb, vec3(4.0)), uMirror);
    }
    #endif

    // ── Толща воды ──
    vec3 light = uAmbient + uSunCol * 0.35;
    vec3 body = waterGlow() * light;
    // Цветение планктона: молочно-бирюзовые вихри в открытом море
    vec2 whirl = p * 0.011 + (texture2D(uNoise, p * 0.008 + uTime * 0.0006).rg - 0.5) * 0.55;
    float wisps = texture2D(uNoise, whirl * vec2(1.0, 2.2)).r * 0.6 + texture2D(uNoise, whirl * 5.3).r * 0.4;
    float bloom = smoothstep(0.42, 0.85, wisps) * bed.g * smoothstep(5.0, 11.0, depth);
    body += vec3(0.004, 0.075, 0.070) * bloom * light * (1.0 - uMurk);
    // Гребень на просвет: солнце светит сквозь тонкую верхушку волны
    float lift = clamp(shift.y / ${num(CREST)} * 1.4, 0.0, 1.0);
    float through = pow(max(dot(-V, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 2.0) * 0.7 + 0.3;
    body += vec3(0.0, 0.17, 0.16) * lift * lift * through * uSunCol * (1.0 - uMurk * 0.9) * far * 0.5;
    float thick = 1.0 - exp(-depth * mix(0.10, 0.5, uMurk));
    thick = max(thick, lift * 0.35);

    // ── Пена ──
    float f1 = texture2D(uNoise, p * 0.23 + vec2(uTime * 0.008, -uTime * 0.005)).r;
    float f2 = texture2D(uNoise, p * 0.83 - vec2(uTime * 0.013, uTime * 0.009)).r;
    float f3 = texture2D(uNoise, p * 2.6 + shift.xz).r;
    // Кружево: тонкие перегородки между пузырями
    float lace = 1.0 - abs(f2 * 0.6 + f3 * 0.4 - 0.5) * 3.2;
    float froth = f1 * 0.45 + lace * 0.55;
    float amount = smoothstep(0.20, 0.46, pinch) * 0.62 * gust * far;
    // Прибой: ряды бурунов идут к рифу и рвутся на мелководье
    float run = sin(depth * 2.3 + uTime * 1.15 + f1 * 5.0);
    float shoal = falloff(3.6, 1.4, depth) * smoothstep(0.15, 0.6, depth) * bed.g;
    amount = max(amount, shoal * smoothstep(0.0, 1.0, run) * mix(0.2, 0.68, f1));
    // Кромка у песка: языки накатывают и тают
    float edge = falloff(0.75, 0.05, depth + (f1 - 0.5) * 0.3 + sin(uTime * 0.8 + p.x * 0.35 + p.y * 0.2) * 0.12);
    amount = max(amount, edge * mix(0.35, 0.7, bed.g));
    amount *= smoothstep(0.02, 0.5, uSwell) * (1.0 - uDry);
    float foam = smoothstep(1.0 - amount, 1.0 - amount + 0.32, froth + 0.06) * smoothstep(0.02, 0.2, amount);
    // Тина мёртвой зоны собирается полосами
    float scum = uMurk * smoothstep(0.46, 0.8, wisps) * smoothstep(0.3, 0.6, f1) * 0.7;

    // ── Солнечные блики ──
    vec3 H = normalize(V + uSunDir);
    float a = mix(0.035, 0.12, uSwell) + min(dist * 0.0012, 0.12);
    float a2 = a * a;
    float nh = max(dot(N, H), 0.0);
    float k = nh * nh * (a2 * a2 - 1.0) + 1.0;
    float spec = a2 * a2 / (3.1416 * k * k);
    float fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 sun = uSunCol * min(spec * fh * 0.25 / max(NV, 0.15), 5.0);

    // Складываем сами: альфа отвечает только за то, сколько видно дна
    float pass = (1.0 - F) * (1.0 - thick);
    vec3 col = refl * F + body * (1.0 - F) * thick + sun;
    vec3 white = vec3(0.86, 0.91, 0.93) * (uAmbient * 0.75 + uSunCol * max(N.y * uSunDir.y, 0.0) * 0.42);
    col = mix(col, white, foam);
    pass *= 1.0 - foam;
    col = mix(col, vec3(0.13, 0.17, 0.035) * light, scum);
    pass *= 1.0 - scum;
    // Самая кромка сходит на нет, а не режет песок линией
    float rim = smoothstep(0.0, 0.07, depth);
    col *= rim;
    pass = mix(1.0, pass, rim);

    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    col = mix(col, uFog, fog);
    pass *= 1.0 - fog;
    gl_FragColor = vec4(col, 1.0 - pass);
    #include <colorspace_fragment>
}
`;
