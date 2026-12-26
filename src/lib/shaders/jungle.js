import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { CUT_EDGE, WILDS } from '../jungleForms';
import { lakeFragment } from './lake';

/**
 * Джунгли: лесная подстилка и речной ил, листва, мутная река.
 * Карта леса (jungleForms.wildsTexture) знает, где кроны и когда до точки
 * дойдёт пила.
 */
export const JUNGLE = {
    uNoise: { value: null },
    uWilds: { value: null },
    uTime: { value: 0 },
    /** Уровень реки: в засуху падает. */
    uSea: { value: 0 },
    /** Увядание: 0 — зелено, 1 — бурая редкая листва. */
    uWither: { value: 0 },
    uDry: { value: 0 },
    uRain: { value: 1 },
    /** Фронт вырубки: 0 — лес цел, 1 — дошла до края. */
    uFell: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.27, 0.46, -0.84).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.5, 0.6, 0.6) },
};

const MAP = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uWilds;
uniform float uTime;
uniform float uWither;
uniform float uDry;
uniform float uRain;
uniform float uFell;
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
/** Земля, кроны, очередь вырубки, густота. */
vec4 wildsAt(vec2 p) {
    return textureLod(uWilds, (p - vec2(${WILDS.x.toFixed(1)}, ${WILDS.z.toFixed(1)})) / ${WILDS.size.toFixed(1)} + 0.5, 0.0);
}
/** Давно ли здесь прошла пила; меньше нуля — ещё нет. */
float felledAt(float queue) {
    return uFell * 1.3 - queue - 0.04;
}
`;

// ─── Земля ──────────────────────────────────────────────────────────────────

const GROUND = /* glsl */ `
{
    vec3 n = normalize(vWN);
    float dist = length(cameraPosition - vW);
    vec4 wilds = wildsAt(vW.xz);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.023);
    vec4 n1 = texture2D(uNoise, vW.zx * 0.1);
    vec4 n2 = texture2D(uNoise, vW.xz * 0.43);
    vec4 n3 = texture2D(uNoise, vW.zx * 1.9);
    vec4 n4 = texture2D(uNoise, vW.xz * 6.7);
    float near = falloff(46.0, 14.0, dist);
    float close = falloff(22.0, 6.0, dist);
    n3.r = mix(n3.r, n3.r * 0.45 + n4.r * 0.55, close);
    float gone = smoothstep(0.0, 0.10, felledAt(wilds.b)) * falloff(${(CUT_EDGE + 0.06).toFixed(2)}, ${(CUT_EDGE - 0.02).toFixed(2)}, wilds.b);

    // Прелая листва, поверх — мох и мелкая зелень
    vec3 litter = mix(vec3(0.030, 0.019, 0.011), vec3(0.135, 0.078, 0.038), n3.r * 0.75 + n2.r * 0.25);
    vec3 moss = mix(vec3(0.014, 0.034, 0.007), vec3(0.070, 0.125, 0.022), n2.r * 0.5 + n3.r * 0.5);
    float green = smoothstep(0.38, 0.56, n1.r * 0.55 + n2.r * 0.45) * (1.0 - wilds.a * 0.35);
    base = mix(litter, mix(moss, vec3(0.17, 0.115, 0.045) * (0.5 + n3.r), max(uWither, uDry * 0.6)), green);

    // Опавшие листья: каждый — своё пятно
    vec2 q = vW.xz * 4.3 + n1.yz;
    vec4 dice = texture2D(uNoise, (floor(q) + 0.5) / 256.0);
    float turn = dice.a * 6.283;
    vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (fract(q) - 0.5 - (dice.ar - 0.5) * 0.4);
    float leaf = falloff(0.34, 0.27, length(at * vec2(1.0, 2.3))) * step(0.52 - uWither * 0.25, dice.r);
    vec3 fallen = mix(vec3(0.10, 0.045, 0.016), vec3(0.33, 0.19, 0.055), dice.a) * (0.75 + 0.5 * smoothstep(0.0, 0.04, abs(at.y)));
    base = mix(base, fallen, leaf * near * (1.0 - gone));
    bedRough = 0.93;

    // Вырубка: голая красная почва, зола, следы гусениц
    vec3 laterite = mix(vec3(0.165, 0.052, 0.020), vec3(0.40, 0.155, 0.062), n2.r * 0.5 + n3.r * 0.5);
    laterite = mix(laterite, vec3(0.075, 0.068, 0.062), smoothstep(0.54, 0.66, n1.r) * 0.75);
    float rut = smoothstep(0.75, 0.95, sin((vW.x * 0.6 + vW.z) * 1.7 + n0.r * 9.0)) * smoothstep(0.4, 0.6, n1.a);
    base = mix(base, laterite * (1.0 - rut * 0.45), gone);

    // Речной берег: охристый ил, мокрый у воды
    float bank = falloff(0.62, 0.20, vW.y + (n2.r - 0.5) * 0.35);
    vec3 silt = mix(vec3(0.155, 0.105, 0.058), vec3(0.36, 0.275, 0.17), n3.r * 0.45 + n1.r * 0.55);
    base = mix(base, silt, bank);
    float up = vW.y - uSea;
    float wet = falloff(0.30, 0.04, up + (n2.r - 0.5) * 0.12);
    base *= mix(1.0, 0.42, wet * step(-0.05, up));
    bedRough = mix(bedRough, 0.22, wet);

    vec2 g = (n1.yz - 0.5).yx * GRAIN * 0.1 * 0.8 + (n2.yz - 0.5) * GRAIN * 0.43 * 0.36 + (n3.yz - 0.5).yx * GRAIN * 1.9 * 0.10 * near + (n4.yz - 0.5) * GRAIN * 6.7 * 0.032 * close;
    g *= mix(1.0, 0.45, bank);

    // Обсохшее дно трескается на плитки
    float bared = bank * uDry * smoothstep(0.12, 0.5, up);
    if (bared > 0.01) {
        vec2 c = vW.xz * 1.15 + (n2.yz - 0.5) * 0.5;
        vec2 cell = floor(c);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = cell + vec2(float(i), float(j));
            vec2 r = o + 0.15 + 0.7 * textureLod(uNoise, (o + 0.5) / 256.0, 0.0).ar - c;
            float d = dot(r, r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        float crack = falloff(0.11, 0.03, sqrt(d2) - sqrt(d1)) * falloff(60.0, 24.0, dist);
        base = mix(base, base * 1.35, bared);
        base *= 1.0 - crack * bared * 0.86;
        g += (texture2D(uNoise, c * 0.3).yz - 0.5) * bared;
    }

    // Дальние холмы, где деревьев уже нет: бугры крон
    float beyond = smoothstep(82.0, 100.0, max(abs(vW.x - 4.0), -vW.z - 30.0));
    vec3 forest = mix(vec3(0.014, 0.030, 0.012), vec3(0.060, 0.095, 0.030), n2.r * 0.4 + n1.r * 0.6);
    base = mix(base, mix(forest, vec3(0.13, 0.08, 0.03), uWither), beyond);

    bedN = normalize(n - vec3(g.x, 0.0, g.y) * mix(0.5, 1.0, near));
    float under = -up;
    if (under > 0.0) {
        base *= exp(-under * vec3(1.1, 1.5, 2.4) * 1.9);
        bedRough = 1.0;
    }
    diffuseColor.rgb = base;
}
`;

export function createWildsGround() {
    JUNGLE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, JUNGLE);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWN = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}
                uniform float uSea;
                varying vec3 vW;
                varying vec3 vWN;
                vec3 bedN;
                float bedRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 base;\n${GROUND}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = bedRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(bedN, 0.0)).xyz);');
    };
    material.customProgramCacheKey = () => 'jungle-ground';
    return material;
}

// ─── Листва ─────────────────────────────────────────────────────────────────

/** Дерево кренится, падает и исчезает: его увозят. Кусты сминает так же. */
const BEND = /* glsl */ `
    vLeaf = aLeaf;
    vec3 root = vec3(0.0);
    #ifdef USE_INSTANCING
        root = instanceMatrix[3].xyz;
    #endif
    vRoot = root;
    {
        float gust = 0.6 + 0.4 * sin(uTime * 0.37 + root.x * 0.05);
        float tall = transformed.y * transformed.y * 0.0007;
        transformed.x += sin(uTime * 0.8 + root.x * 0.31 + root.z * 0.17) * tall * gust;
        transformed.z += cos(uTime * 0.7 + root.z * 0.29) * tall * 0.6 * gust;
        // Листья вздрагивают от ветра и капель
        float loose = step(0.5, aLeaf.z) * step(aLeaf.z, 3.5);
        transformed.y += sin(uTime * 2.3 + aLeaf.x * 5.0 + root.x * 2.0 + transformed.x) * 0.022 * loose * abs(aLeaf.x - floor(aLeaf.x) + 0.2);
        #ifdef USE_INSTANCING
        // Пока пила стоит, карту леса на каждую вершину не читаем
        if (uFell > 0.0) {
            float queue = wildsAt(root.xz).b;
            float age = queue < ${CUT_EDGE.toFixed(2)} ? felledAt(queue) : -1.0;
            float fall = clamp(age / 0.10, 0.0, 1.0);
            float a = fall * fall * fall * 1.52;
            float c = cos(a);
            float s = sin(a);
            transformed.xy = mat2(c, -s, s, c) * transformed.xy;
            transformed *= 1.0 - smoothstep(0.13, 0.24, age);
        }
        #endif
    }
`;

const HEAD = /* glsl */ `
attribute vec3 aLeaf;
varying vec3 vLeaf;
varying vec3 vRoot;
`;

const ALPHA = /* glsl */ `
varying vec3 vLeaf;
varying vec3 vRoot;
float leafDice;
float leafVein;
float leafAlpha() {
    leafDice = 0.5;
    leafVein = 0.0;
    float kind = vLeaf.z;
    if (kind < 0.5 || kind > 3.5) return 1.0;
    if (kind > 2.5) {
        // Цельный лист: острый кончик, жилки дугой
        float across = abs(vLeaf.y);
        float shape = pow(sin(3.1416 * clamp(vLeaf.x * 0.93 + 0.05, 0.0, 1.0)), 0.62) * (1.0 - vLeaf.x * 0.25);
        float w = (vLeaf.x - across * 0.32) * 15.0;
        leafVein = max(falloff(0.10, 0.02, across), falloff(0.22, 0.06, abs(fract(w) - 0.5) * 2.0) * 0.5);
        leafDice = 0.5 + 0.4 * sin(vRoot.x * 7.0);
        float torn = uWither * 0.6 * step(0.55, texture2D(uNoise, vLeaf.xy * 0.13 + vRoot.xz).r);
        return falloff(shape + 0.02, shape - 0.05, across) * (1.0 - torn);
    }
    if (kind > 1.5) {
        // Вайя: узкие листочки отходят от оси вперёд
        float across = abs(vLeaf.y);
        float w = vLeaf.x * 21.0 - across * 3.2;
        float blur = fwidth(w);
        leafDice = texture2D(uNoise, vec2(floor(w) * 0.013, vRoot.x * 0.1)).a;
        float slim = mix(0.80, 0.30, across);
        float body = mix(falloff(slim, slim - 0.18, abs(fract(w) - 0.5) * 2.0), 0.72, smoothstep(0.45, 1.1, blur));
        body = max(body, falloff(0.06, 0.02, across));
        float reach = pow(sin(3.1416 * clamp(vLeaf.x * 0.86 + 0.12, 0.0, 1.0)), 0.6) * (0.88 + leafDice * 0.14);
        return body * falloff(reach, reach - 0.06, across);
    }
    // Ветка: продолговатые листья, каждый повёрнут по-своему
    vec2 card = vec2(vLeaf.x, vLeaf.y);
    float blur = fwidth(card.x) + fwidth(card.y);
    float leaf = 0.0;
    // Два слоя листьев под углом друг к другу: сетка не читается
    #ifndef LEAF_SHADOW
    for (int k = 0; k < 2; k++) {
        if (blur > 0.20) break;
        vec2 q = (k == 0 ? card : mat2(0.76, 0.65, -0.65, 0.76) * card + 3.7) * 6.6 + vRoot.xz;
        vec4 dice = textureLod(uNoise, (floor(q) + 0.5) / 256.0, 0.0);
        float turn = dice.r * 9.0;
        vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (fract(q) - 0.5 - (dice.ar - 0.5) * 0.30);
        float one = falloff(0.49, 0.38, length(at * vec2(1.0, 1.9))) * step(uWither * 0.62, dice.a + 0.04);
        if (one > leaf) {
            leaf = one;
            leafDice = dice.a;
            leafVein = falloff(0.05, 0.01, abs(at.y)) * falloff(0.13, 0.04, blur);
        }
    }
    #endif
    // Издали отдельных листьев не видно — остаются рваные клочья
    vec4 tuft = texture2D(uNoise, card * 0.021 + vRoot.zx * 0.13);
    vec4 shred = texture2D(uNoise, card * 0.075 + vRoot.xz * 0.21);
    float ragged = smoothstep(0.36, 0.52, shred.r * 0.6 + tuft.r * 0.4 + 0.06 - uWither * 0.16);
    #ifdef LEAF_SHADOW
        // Тень всё равно размоет: листья в ней не режем, хватает клочьев
        leaf = ragged;
    #else
        leaf = mix(leaf, ragged, smoothstep(0.07, 0.20, blur));
    #endif
    vec2 c = vec2(fract(vLeaf.x), vLeaf.y) - 0.5;
    return leaf * falloff(0.54, 0.36, length(c) + (shred.r - 0.5) * 0.45);
}
`;

const COLOR = /* glsl */ `
{
    float kind = vLeaf.z;
    diffuseColor.a = leafAlpha();
    vec3 n = normalize(vWN);
    bool wood = kind < 0.5;
    treeRough = 0.62;
    if (wood) {
        vec4 b = texture2D(uNoise, vec2(vLeaf.x * 1.3 + vRoot.x, vLeaf.y * 0.13));
        vec4 f = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.5) * 0.9);
        vec3 bark = mix(vec3(0.085, 0.070, 0.055), vec3(0.300, 0.262, 0.215), b.r * 0.55 + f.r * 0.45) * vColor.r;
        // Мох и лишайник: гуще внизу и с теневой стороны
        float moss = smoothstep(0.50, 0.66, f.r * 0.55 + b.a * 0.25 + 0.22 * falloff(5.0, 0.0, vW.y));
        diffuseColor.rgb = mix(bark, vec3(0.040, 0.062, 0.016), moss * 0.75 * (1.0 - uWither * 0.6));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.27, 0.22), smoothstep(0.64, 0.70, f.a * 0.5 + b.r * 0.5) * 0.6);
        treeRough = 0.95;
    } else {
        if (kind > 3.5) {
            // Глубина кроны: тёмная масса с просветами листьев
            float lump = texture2D(uNoise, vec2(vW.x + vW.y * 0.7, vW.z - vW.y * 0.6) * 0.42).r;
            diffuseColor.rgb *= mix(0.10, 0.50, smoothstep(0.38, 0.66, lump));
            treeRough = 0.95;
        } else {
            diffuseColor.rgb *= mix(vec3(0.50, 0.62, 0.55), vec3(1.22, 1.10, 0.92), leafDice * leafDice);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + vec3(0.012, 0.018, 0.0), leafVein * 0.5);
            if (kind > 2.5) treeRough = 0.34;
        }
        vec3 dry = mix(vec3(0.105, 0.052, 0.020), vec3(0.33, 0.205, 0.060), leafDice) * (kind > 3.5 ? 0.45 : 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, dry, clamp(uWither * 1.25 - (1.0 - leafDice) * 0.25, 0.0, 1.0) * 0.94);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.0, 0.62), uDry * 0.6);
    }
    // Под пологом темно: чем ниже верха крон, тем меньше света
    vec4 around = wildsAt(vW.xz);
    float lit = mix(1.0, mix(0.34, 1.0, smoothstep(around.r + 0.5, max(around.g, around.r + 3.0), vW.y + 0.6)), around.a);
    diffuseColor.rgb *= lit;
    if (!wood) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.88);
    // Солнце сквозь лист
    float leafy = !wood && kind < 3.5 ? 1.0 : 0.0;
    vec3 V = normalize(vW - cameraPosition);
    float through = pow(max(dot(V, uSunDir), 0.0), 3.0);
    treeGlow = diffuseColor.rgb * vec3(1.10, 1.05, 0.50) * uSunCol * leafy * (0.025 + through * 0.21) * (1.0 - leafVein * 0.35);
}
`;

const WORLD = /* glsl */ `
    vec4 tw = vec4(transformed, 1.0);
    vec3 tn = objectNormal;
    #ifdef USE_INSTANCING
        tw = instanceMatrix * tw;
        tn = mat3(instanceMatrix) * tn;
    #endif
    vW = (modelMatrix * tw).xyz;
    vWN = normalize(tn);
`;

/** smoothEdge — сглаживать края листьев (нужен буфер со сглаживанием). */
export function createFoliage(smoothEdge) {
    JUNGLE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({
        roughness: 0.6, metalness: 0, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: smoothEdge,
    });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, JUNGLE);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${HEAD}\nvarying vec3 vW;\nvarying vec3 vWN;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}\n${WORLD}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${ALPHA}
                uniform vec3 uSunDir;
                uniform vec3 uSunCol;
                varying vec3 vW;
                varying vec3 vWN;
                vec3 treeGlow;
                float treeRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOR}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = treeRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(vWN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += treeGlow;');
    };
    material.customProgramCacheKey = () => `jungle-leaf-${smoothEdge}`;
    return material;
}

export function createFoliageShadow() {
    const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    material.defines = { LEAF_SHADOW: 1 };
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, JUNGLE);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${HEAD}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${ALPHA}`)
            .replace('#include <alphatest_fragment>', 'if (leafAlpha() < 0.5) discard;');
    };
    material.customProgramCacheKey = () => 'jungle-leaf-shadow';
    return material;
}

/** Шкура ягуара: розетки по телу, мелкие пятна на лапах и морде. */
export function createJaguarCoat() {
    JUNGLE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true });
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uNoise = JUNGLE.uNoise;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;\nvarying vec3 vAt;')
            .replace('#include <color_fragment>', `#include <color_fragment>
            {
                float body = smoothstep(0.75, 0.45, abs(vAt.x + 0.05)) * smoothstep(0.10, 0.22, vAt.y);
                vec2 q = vec2(vAt.x, vAt.y * 0.8 + abs(vAt.z) * 0.9) * mix(15.0, 8.5, body);
                vec2 cell = floor(q);
                float d = 9.0;
                float id = 0.0;
                for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
                    vec2 o = cell + vec2(float(i), float(j));
                    vec2 h = texture2D(uNoise, (o + 40.5) / 256.0).ar;
                    float r = length(o + 0.2 + 0.6 * h - q);
                    if (r < d) { d = r; id = h.x; }
                }
                float wob = (texture2D(uNoise, q * 0.06).r - 0.5) * 0.25;
                float ring = smoothstep(0.17, 0.23, d + wob) * (1.0 - smoothstep(0.36, 0.42, d + wob));
                float dot1 = 1.0 - smoothstep(0.22, 0.30, d + wob);
                float black = mix(dot1, max(ring, (1.0 - smoothstep(0.05, 0.09, d)) * step(0.5, id)), body);
                diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.72, body * (1.0 - smoothstep(0.17, 0.23, d))), vec3(0.018, 0.012, 0.008), black * 0.94);
            }`);
    };
    material.customProgramCacheKey = () => 'jungle-jaguar';
    return material;
}

// ─── Река ───────────────────────────────────────────────────────────────────

export const jungleRiver = lakeFragment({
    common: `${MAP}
vec4 mapAt(vec2 p) { return vec4(wildsAt(p).r, 1.0, 1.0, 1.0); }
float cloudShade(vec2 p) { return 1.0; }`,
    top: 'topOf(wildsAt(p))',
    uniforms: `
float topOf(vec4 w) { return mix(w.g, w.r, smoothstep(0.0, 0.14, felledAt(w.b))); }`,
    hill: /* glsl */ `
vec3 hill(vec3 p, vec3 n) {
    vec4 w = wildsAt(p.xz);
    float grain = textureLod(uNoise, vec2(p.x + p.z, p.y) * 0.19, 0.0).r;
    vec3 c = mix(vec3(0.014, 0.030, 0.010), vec3(0.095, 0.150, 0.036), grain);
    c = mix(c, vec3(0.21, 0.125, 0.045) * (0.5 + grain), uWither * 0.9);
    return mix(c, vec3(0.30, 0.115, 0.048), smoothstep(0.0, 0.14, felledAt(w.b)) * step(p.y, w.r + 0.8));
}`,
    // Взвесь ила: кофе с молоком; размытая почва красит реку в рыжий
    body: 'mix(vec3(0.150, 0.105, 0.050), vec3(0.300, 0.115, 0.045), uFell * 0.75)',
    stir: /* glsl */ `
    // Капли: кольцо рождается в клетке, расходится и гаснет
    if (uRain > 0.01 && dist < 46.0) {
        for (int k = 0; k < 2; k++) {
            vec2 q = p * (k == 0 ? 1.25 : 2.1) + float(k) * 7.7;
            vec2 id = floor(q);
            vec4 dice = textureLod(uNoise, (id + 0.5) / 256.0, 0.0);
            float beat = uTime * (0.7 + dice.a * 0.5) + dice.r * 17.0;
            vec4 roll = textureLod(uNoise, (id + floor(beat) * 3.0 + 0.5) / 256.0, 0.0);
            vec2 r = fract(q) - 0.5 - (roll.ar - 0.5) * 0.5;
            float d = length(r);
            float t = fract(beat);
            float wave = sin((d - t * 0.42) * 46.0) * falloff(0.09, 0.0, abs(d - t * 0.42)) * (1.0 - t) * falloff(0.5, 0.36, d);
            g += r / max(d, 0.01) * wave * 0.30 * uRain * step(0.35, roll.a) * falloff(46.0, 20.0, dist);
        }
    }`,
});
