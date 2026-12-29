import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { WEB, WOODS } from '../borealForms';
import { lakeFragment } from './lake';
import { CUT, CUT_TEST, cutFirst } from '../leafCut';

/**
 * Тайга: подстилка с грибницей, хвоя и листва, лесное озеро, пламя.
 * Лес знает о себе по карте (borealForms.woodsTexture): где земля, где
 * кроны, где золото осин и когда сюда дойдёт огонь.
 */
export const BOREAL = {
    uNoise: { value: null },
    uWoods: { value: null },
    uWeb: { value: null },
    uTime: { value: 0 },
    uSea: { value: 0 },
    uWinter: { value: 0 },
    /** Фронт огня: 0 — не горит, 1 — дошёл до края. uFlame — горит ли сейчас. */
    uBurn: { value: 0 },
    uFlame: { value: 0 },
    /** Грибница: 1 — цела, 0 — порвана. */
    uLink: { value: 1 },
    uSunDir: { value: new THREE.Vector3(-0.66, 0.36, -0.5).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.5, 0.6, 0.7) },
};

const MAP = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uWoods;
uniform float uTime;
uniform float uWinter;
uniform float uBurn;
uniform float uFlame;
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
/** Земля, кроны, золото, очередь огня. */
vec4 woodsAt(vec2 p) {
    return textureLod(uWoods, (p - vec2(${WOODS.x.toFixed(1)}, ${WOODS.z.toFixed(1)})) / ${WOODS.size.toFixed(1)} + 0.5, 0.0);
}
/** Сколько времени назад здесь прошёл огонь; меньше нуля — ещё не дошёл. */
float burntAt(float queue) {
    return uBurn * 1.25 - queue - 0.02;
}
`;

// ─── Подстилка ──────────────────────────────────────────────────────────────

const GROUND = /* glsl */ `
{
    vec3 n = normalize(vWN);
    float dist = length(cameraPosition - vW);
    vec4 woods = woodsAt(vW.xz);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.021);
    vec4 n1 = texture2D(uNoise, vW.zx * 0.09);
    vec4 n2 = texture2D(uNoise, vW.xz * 0.41);
    vec4 n3 = texture2D(uNoise, vW.zx * 1.9);
    float near = falloff(46.0, 14.0, dist);
    float close = falloff(22.0, 6.0, dist);
    vec4 n4 = texture2D(uNoise, vW.xz * 7.3);
    n3.r = mix(n3.r, n3.r * 0.45 + n4.r * 0.55, close);

    // Мох подушками, между ними бледный ягель и бурая хвоя
    vec3 moss = mix(vec3(0.030, 0.048, 0.010), vec3(0.125, 0.150, 0.026), n2.r * 0.55 + n3.r * 0.45);
    vec3 lichen = mix(vec3(0.17, 0.18, 0.13), vec3(0.38, 0.39, 0.30), n3.r);
    vec3 litter = mix(vec3(0.040, 0.026, 0.015), vec3(0.140, 0.092, 0.050), n3.r * 0.7 + n2.r * 0.3);
    base = mix(litter, moss, smoothstep(0.32, 0.50, n1.r * 0.6 + n2.r * 0.4));
    base = mix(base, lichen, smoothstep(0.57, 0.68, n2.r * 0.5 + n0.r * 0.5) * 0.85);
    // Под кронами темно и сухо
    float canopy = smoothstep(0.6, 3.5, woods.g - woods.r);
    base = mix(base, litter * 0.75, canopy * 0.6);
    // Брусничник краснеет к осени
    base = mix(base, vec3(0.20, 0.035, 0.018), smoothstep(0.62, 0.72, texture2D(uNoise, vW.xz * 0.15 + 0.4).r) * smoothstep(0.5, 0.62, n3.r) * 0.6);

    // Опавшие листья осин: каждый лист — своё пятнышко
    vec2 q = vW.xz * 7.5;
    vec4 dice = texture2D(uNoise, (floor(q) + 0.5) / 256.0);
    vec2 at = fract(q) - 0.5 - (dice.ar - 0.5) * 0.5;
    float leaf = falloff(0.34, 0.24, length(at)) * step(1.0 - woods.b * 0.75 - 0.05, dice.a * 0.6 + n2.r * 0.4);
    vec3 yellow = mix(vec3(0.42, 0.20, 0.022), vec3(0.72, 0.47, 0.05), dice.r);
    base = mix(base, yellow, max(leaf * near, woods.b * 0.5 * (1.0 - near)));

    // Гранит: розовато-серые лбы, сглаженные ледником
    float bare = smoothstep(0.50, 0.62, n0.r * 0.55 + n1.r * 0.45 + (1.0 - n.y) * 1.3 + (n2.r - 0.5) * 0.18);
    vec3 granite = mix(vec3(0.17, 0.15, 0.14), vec3(0.42, 0.355, 0.325), n2.r * 0.4 + n3.a * 0.35 + n3.r * 0.25);
    granite = mix(granite, vec3(0.105, 0.115, 0.075), smoothstep(0.5, 0.62, n2.a * 0.3 + n1.r * 0.7) * 0.7);
    base = mix(base, granite, bare);
    bedRough = mix(0.95, 0.7, bare);

    // Кромка озера: галька и мокрая земля
    float shore = falloff(0.42, 0.14, vW.y + (n2.r - 0.5) * 0.25);
    base = mix(base, mix(vec3(0.075, 0.062, 0.048), vec3(0.30, 0.27, 0.235), n3.r * 0.6 + n3.a * 0.4), shore);
    float wet = falloff(0.16, 0.05, vW.y);
    base *= mix(1.0, 0.45, wet);
    bedRough = mix(bedRough, 0.3, wet * step(-0.04, vW.y) * (1.0 - uWinter));

    vec2 g = (n1.yz - 0.5).yx * GRAIN * 0.09 * 0.9 + (n2.yz - 0.5) * GRAIN * 0.41 * 0.42 + (n3.yz - 0.5).yx * GRAIN * 1.9 * 0.11 * near + (n4.yz - 0.5) * GRAIN * 7.3 * 0.035 * close;
    g *= mix(1.0, 0.55, bare);

    // Дальний лес на холмах, где деревьев уже нет: зубчатая тень крон
    float beyond = smoothstep(84.0, 104.0, max(abs(vW.x), -vW.z - 24.0));
    vec3 forest = mix(vec3(0.016, 0.026, 0.014), vec3(0.052, 0.070, 0.030), n2.r * 0.5 + n1.r * 0.5);
    forest = mix(forest, vec3(0.30, 0.17, 0.02), smoothstep(0.58, 0.68, n1.r) * 0.6);
    base = mix(base, forest, beyond);

    // ── Огонь: сперва тлеет кромка, потом остаётся зола ──
    float burnt = burntAt(woods.a) + (n2.r - 0.5) * 0.10;
    float ash = smoothstep(0.0, 0.05, burnt);
    base = mix(base, mix(vec3(0.012, 0.011, 0.010), vec3(0.13, 0.125, 0.12), smoothstep(0.5, 0.75, n2.r * 0.6 + n3.r * 0.4)), ash * (1.0 - shore * 0.6));
    float ember = ash * falloff(0.32, 0.06, burnt) * uFlame;
    float cracks = smoothstep(0.52, 0.78, n3.r * 0.6 + texture2D(uNoise, vW.xz * 0.9 + uTime * 0.02).r * 0.4);
    bedGlow += vec3(1.0, 0.16, 0.015) * ember * cracks * 3.0 * (1.0 - shore);

    // ── Зима ──
    float cap = smoothstep(uWinter * -0.6 + 0.62, uWinter * -0.6 + 0.92, n.y * 0.5 + n2.r * 0.35 + n1.r * 0.15) * smoothstep(0.02, 0.6, uWinter);
    cap *= smoothstep(-0.05, 0.1, vW.y) * (1.0 - canopy * 0.35 * n2.r);
    base = mix(base, mix(vec3(0.70, 0.77, 0.87), vec3(0.90, 0.92, 0.95), n1.r), cap);
    g *= 1.0 - cap * 0.72;
    bedRough = mix(bedRough, 0.75, cap);

    bedN = normalize(n - vec3(g.x, 0.0, g.y) * mix(0.5, 1.0, near));

    // ── Грибница светится сквозь мох ──
    vec2 web = (vW.xz - vec2(${WEB.x.toFixed(1)}, ${WEB.z.toFixed(1)})) / ${WEB.size.toFixed(1)} + 0.5;
    if (web.x > 0.0 && web.x < 1.0 && web.y > 0.0 && web.y < 1.0) {
        vec4 thread = texture2D(uWeb, web);
        // Сигнал бежит по нити; порванная сеть ещё искрит кусками
        float run = pow(0.5 + 0.5 * sin((thread.g * 2.0 - uTime * 0.16) * 6.2831853), 7.0);
        float torn = step(0.56, n1.r * 0.5 + n2.r * 0.5) * (0.5 + 0.5 * sin(uTime * 7.0 + n0.r * 40.0));
        vec3 alive = vec3(0.10, 0.95, 0.62) * (0.05 + run * 0.8);
        vec3 dying = vec3(0.95, 0.12, 0.05) * torn * 0.6;
        float edge = smoothstep(0.0, 0.08, min(min(web.x, 1.0 - web.x), min(web.y, 1.0 - web.y)));
        bedGlow += mix(dying, alive, uLink) * thread.r * thread.r * edge * (1.0 - shore) * (1.0 - cap * 0.75) * (1.0 - ash) * 1.25;
    }

    float under = -vW.y;
    if (under > 0.0) {
        base *= exp(-under * vec3(0.9, 1.35, 2.3) * 1.3);
        bedRough = 1.0;
        bedGlow *= 0.0;
    }
    diffuseColor.rgb = base;
}
`;

export function createGroundMaterial() {
    BOREAL.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, BOREAL);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWN = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}
                uniform sampler2D uWeb;
                uniform float uLink;
                varying vec3 vW;
                varying vec3 vWN;
                vec3 bedN;
                vec3 bedGlow;
                float bedRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 base;\nbedGlow = vec3(0.0);\n${GROUND}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = bedRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(bedN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bedGlow;');
    };
    material.customProgramCacheKey = () => 'boreal-ground';
    return material;
}

// ─── Деревья ────────────────────────────────────────────────────────────────

/** aLeaf: u и v вдоль лапы, z — вид: 0 кора, 1 хвоя, 2 листва, 3 береста. */
const TREE_VERTEX = /* glsl */ `
attribute vec3 aLeaf;
varying vec3 vLeaf;
varying float vBurnt;
varying vec3 vRoot;
`;

const TREE_BEND = /* glsl */ `
    vLeaf = aLeaf;
    vec3 root = vec3(0.0);
    #ifdef USE_INSTANCING
        root = instanceMatrix[3].xyz;
    #endif
    vRoot = root;
    // Пока не горит, карту леса вершинам читать незачем
    vBurnt = uBurn > 0.0 ? burntAt(woodsAt(root.xz).a) : -1.0;
    {
        float gust = 0.6 + 0.4 * sin(uTime * 0.4 + root.x * 0.05);
        float tall = transformed.y * transformed.y * 0.0011;
        transformed.x += sin(uTime * 0.9 + root.x * 0.31 + root.z * 0.17) * tall * gust;
        transformed.z += cos(uTime * 0.75 + root.z * 0.29) * tall * 0.6 * gust;
        // Осиновый лист дрожит от малейшего ветра
        float shiver = step(1.5, aLeaf.z) * step(aLeaf.z, 2.5);
        transformed += normal * sin(uTime * 5.0 + aLeaf.x * 9.0 + root.x) * 0.035 * shiver;
    }
`;

/** Прозрачность листа. */
const TREE_ALPHA = /* glsl */ `
varying vec3 vLeaf;
varying float vBurnt;
varying vec3 vRoot;
float leafDice;
float leafAlpha() {
    leafDice = 0.5;
    float kind = vLeaf.z;
    if (kind < 0.5 || (kind > 2.5 && kind < 3.5)) return 1.0;
    float gone = smoothstep(0.02, 0.16, vBurnt);
    if (kind > 3.5) {
        // Силуэт ели: ярусы лап, каждый шире книзу
        float up = fract(vLeaf.x);
        float tier = fract(up * 13.0 + abs(vLeaf.y) * 0.8 + vRoot.x);
        vec4 n = texture2D(uNoise, vec2(vLeaf.y * 0.11 + vRoot.z * 0.3, up * 0.55 + vRoot.x * 0.7));
        float edge = pow(1.0 - up, 0.85) * (0.62 + 0.38 * (1.0 - tier)) + (n.r - 0.5) * 0.34 + (n.a - 0.5) * 0.16;
        return falloff(edge + 0.03, edge - 0.05, abs(vLeaf.y)) * (1.0 - gone);
    }
    if (kind < 1.5) {
        float across = abs(vLeaf.y);
        float reach = (1.0 - vLeaf.x * vLeaf.x * 0.55) * 0.98;
        vec4 n = texture2D(uNoise, vec2(vLeaf.x * 0.13, vLeaf.y * 0.05) + vRoot.xz * 0.37);
        // Веточки отходят от оси вперёд, хвоя на них — бахрома
        float w = vLeaf.x * 7.0 - across * 1.5 + n.a * 0.25;
        float twig = abs(fract(w) - 0.5) * 2.0;
        float blur = fwidth(w);
        float body = falloff(0.86, 0.50, twig + across * 0.30);
        body = mix(max(body, falloff(0.16, 0.06, across)), 0.78, smoothstep(0.35, 0.9, blur));
        body *= falloff(reach + 0.04, reach - 0.12, across + (n.r - 0.5) * 0.45);
        return body * (1.0 - gone * step(0.12, across + n.r * 0.35));
    }
    // Пучок листьев: в каждой клетке один лист
    vec2 q = vec2(vLeaf.x, vLeaf.y) * 4.6 + vRoot.xz;
    vec4 dice = texture2D(uNoise, (floor(q) + 0.5) / 256.0);
    leafDice = dice.a;
    vec2 at = fract(q) - 0.5 - (dice.ar - 0.5) * 0.42;
    float blur = fwidth(q.x) + fwidth(q.y);
    float leaf = falloff(0.40, 0.26, length(at * vec2(1.0, 0.86)));
    leaf = mix(leaf, 0.72, smoothstep(0.5, 1.3, blur));
    vec2 c = vec2(fract(vLeaf.x), vLeaf.y) - 0.5;
    leaf *= falloff(0.52, 0.36, length(c) + (dice.r - 0.5) * 0.2);
    // Осенью лист держится, зимой и после огня — нет
    return leaf * step(max(uWinter * 1.1, gone * 1.1), dice.a + 0.05);
}
`;

/**
 * Для тени — те же очертания без единого чтения текстуры: клетка карты теней
 * четыре сантиметра, и рваный край хвои в неё всё равно не помещается.
 */
const TREE_SHADE = /* glsl */ `
varying vec3 vLeaf;
varying float vBurnt;
varying vec3 vRoot;
bool leafShades() {
    float kind = vLeaf.z;
    if (kind < 0.5 || (kind > 2.5 && kind < 3.5)) return true;
    float gone = smoothstep(0.02, 0.16, vBurnt);
    float across = abs(vLeaf.y);
    if (kind > 3.5) {
        float up = fract(vLeaf.x);
        float tier = fract(up * 13.0 + across * 0.8 + vRoot.x);
        return gone < 0.5 && across < pow(1.0 - up, 0.85) * (0.62 + 0.38 * (1.0 - tier));
    }
    if (kind < 1.5) {
        float twig = abs(fract(vLeaf.x * 7.0 - across * 1.5) - 0.5) * 2.0;
        return across < 0.94 - vLeaf.x * vLeaf.x * 0.54 && (across < 0.11 || (twig + across * 0.30 < 0.68 && gone < 0.5));
    }
    vec2 q = vec2(vLeaf.x, vLeaf.y) * 4.6 + vRoot.xz;
    vec2 cell = floor(q);
    float dice = fract(sin(dot(cell, vec2(12.99, 78.23))) * 437.5);
    vec2 at = fract(q) - 0.5 - (vec2(dice, fract(dice * 7.3)) - 0.5) * 0.3;
    vec2 c = vec2(fract(vLeaf.x), vLeaf.y) - 0.5;
    return dot(at, at) < 0.109 && dot(c, c) < 0.194 && max(uWinter, gone) * 1.1 < dice + 0.05;
}
`;

const TREE_COLOR = /* glsl */ `
{
    float kind = vLeaf.z;
    diffuseColor.a = leafAlpha();
    vec3 n = normalize(vWN);
    float burnt = smoothstep(-0.02, 0.07, vBurnt);
    if (kind < 0.5) {
        diffuseColor.rgb = mix(vec3(0.060, 0.042, 0.030), vec3(0.16, 0.125, 0.10), texture2D(uNoise, vec2(vLeaf.x * 0.4, vLeaf.y * 0.09)).r);
    } else if (kind > 3.5) {
        // Между ярусами темно
        float tier = fract(fract(vLeaf.x) * 13.0 + abs(vLeaf.y) * 0.8 + vRoot.x);
        diffuseColor.rgb *= 0.55 + 0.7 * tier;
    } else if (kind > 2.5) {
        // Береста: белая, с чёрными чечевичками и тёмным комлем
        vec4 b = texture2D(uNoise, vec2(vLeaf.x * 0.11 + vRoot.x, vLeaf.y * 0.34));
        vec3 bark = mix(vec3(0.50, 0.49, 0.42), vec3(0.72, 0.70, 0.62), b.a);
        bark = mix(bark, vec3(0.035, 0.030, 0.026), smoothstep(0.60, 0.68, b.r) * 0.92);
        diffuseColor.rgb = mix(bark, vec3(0.09, 0.08, 0.07), falloff(0.9, 0.1, vLeaf.y) * 0.8);
    } else if (kind > 1.5) {
        diffuseColor.rgb *= mix(vec3(0.62, 0.80, 0.55), vec3(1.25, 1.12, 1.0), leafDice);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.014, 0.012, 0.011), burnt);

    // Снег ложится на лапы сверху
    float hold = n.y * 0.55 + texture2D(uNoise, vW.xz * 0.7 + vW.y * 0.3).r * 0.6;
    bool needles = (kind > 0.5 && kind < 1.5) || kind > 3.5;
    float snow = smoothstep(0.62, 0.80, hold + (needles ? 0.12 : -0.12)) * smoothstep(0.1, 0.9, uWinter);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.92), snow * (1.0 - burnt * 0.7));

    // Солнце сквозь лист и хвою; тлеющие ветви
    float leafy = (needles || (kind > 1.5 && kind < 2.5) ? 1.0 : 0.0) * (1.0 - snow) * (1.0 - burnt);
    vec3 V = normalize(vW - cameraPosition);
    float through = pow(max(dot(V, uSunDir), 0.0), 3.0);
    treeGlow = diffuseColor.rgb * uSunCol * leafy * (needles ? 0.10 : 0.30) * (0.22 + through * 1.6);
    float ember = smoothstep(0.0, 0.05, vBurnt) * falloff(0.30, 0.10, vBurnt) * uFlame;
    treeGlow += vec3(1.0, 0.20, 0.02) * ember * smoothstep(0.45, 0.75, texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.5 + uTime * 0.05).r) * 2.6;
}
`;

const TREE_WORLD = /* glsl */ `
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
export const createTreeMaterial = (smoothEdge) => cutFirst(() => treeMaterial(smoothEdge), smoothEdge);

function treeMaterial(smoothEdge) {
    BOREAL.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({
        roughness: 0.82, metalness: 0, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: smoothEdge,
    });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, BOREAL);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${TREE_VERTEX}\nvarying vec3 vW;\nvarying vec3 vWN;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TREE_BEND}\n${TREE_WORLD}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${TREE_ALPHA}
                uniform float uCut;
                uniform vec3 uSunDir;
                uniform vec3 uSunCol;
                varying vec3 vW;
                varying vec3 vWN;
                vec3 treeGlow;`)
            .replace('#include <color_fragment>', `${CUT}\n#include <color_fragment>\n${TREE_COLOR}`)
            .replace('#include <alphatest_fragment>', CUT_TEST)
            // Нормаль кроны, а не ленты: иначе изнанка лап чернеет
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(vWN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += treeGlow;');
    };
    material.customProgramCacheKey = () => `boreal-tree-${smoothEdge}`;
    return material;
}

/** Тень от лап и листьев, а не от целых лент. */
export function createTreeShadow() {
    const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, BOREAL);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${TREE_VERTEX}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TREE_BEND}`);
        // В глубинном проходе нормаль не объявлена сама
        shader.vertexShader = shader.vertexShader.replace('transformed += normal * sin', 'transformed.y += 0.0 * sin');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${TREE_SHADE}`)
            .replace('#include <alphatest_fragment>', 'if (!leafShades()) discard;');
    };
    material.customProgramCacheKey = () => 'boreal-tree-shadow';
    return material;
}

/** Валуны и поваленный ствол: зерно, лишайник, снег сверху зимой. */
export function createStoneMaterial({ wood = false } = {}) {
    BOREAL.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: wood });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, BOREAL);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying vec3 vAt;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAt = position;\n${TREE_WORLD}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying vec3 vAt;\nvec3 stoneN;`)
            .replace('#include <color_fragment>', `#include <color_fragment>
            {
                vec3 n = normalize(vWN);
                // Проекция с той стороны, куда смотрит грань
                vec3 w = abs(n);
                vec2 q = w.y > max(w.x, w.z) ? vW.xz : (w.x > w.z ? vW.zy : vW.xy);
                ${wood ? 'q = vec2(vAt.x * 0.35, atan(vAt.z, vAt.y) * 0.5);' : ''}
                vec2 dx = dFdx(vW.xz) + dFdx(vW.yy) * 0.5;
                vec2 dy = dFdy(vW.xz) + dFdy(vW.yy) * 0.5;
                // Стороны сменяются скачком: уровень текстуры считаем сами
                float lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy))) + 7.5;
                vec4 a = textureLod(uNoise, q * 0.55, lod - 0.86);
                vec4 b = textureLod(uNoise, q * 3.1, lod + 1.63);
                float grain = a.r * 0.45 + b.r * 0.4 + b.a * 0.15;
                diffuseColor.rgb *= 0.45 + grain * 1.15;
                ${wood ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.22), smoothstep(0.56, 0.66, a.r * 0.6 + b.r * 0.4) * 0.65);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.060, 0.085, 0.018), smoothstep(0.45, 0.9, n.y + (a.r - 0.5) * 1.2) * 0.75);\ndiffuseColor.rgb *= mix(0.4, 1.0, smoothstep(0.02, 0.2, vW.y));'}
                float cap = smoothstep(0.62, 0.86, n.y * 0.75 + b.r * 0.2 + a.r * 0.15) * smoothstep(0.15, 0.9, uWinter);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.92), cap);
                vec3 slope = vec3(b.y - 0.5, 0.0, b.z - 0.5) * 1.5 + vec3(a.y - 0.5, 0.0, a.z - 0.5);
                stoneN = normalize(n - slope * (1.0 - cap * 0.7));
            }`)
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(stoneN, 0.0)).xyz);');
    };
    material.customProgramCacheKey = () => `boreal-stone-${wood}`;
    return material;
}

// ─── Озеро ──────────────────────────────────────────────────────────────────

export const borealLake = lakeFragment({
    common: `${MAP}
vec4 mapAt(vec2 p) { return vec4(woodsAt(p).r, 1.0, 1.0, 1.0); }
float cloudShade(vec2 p) { return 1.0; }`,
    top: 'woodsAt(p).g',
    hill: /* glsl */ `
vec3 hill(vec3 p, vec3 n) {
    vec4 woods = woodsAt(p.xz);
    float grain = textureLod(uNoise, vec2(p.x + p.z, p.y) * 0.21, 0.0).r;
    vec3 c = mix(vec3(0.020, 0.034, 0.016), vec3(0.075, 0.100, 0.040), grain);
    c = mix(c, vec3(0.62, 0.36, 0.04), smoothstep(0.1, 0.5, woods.b) * (1.0 - uWinter));
    c = mix(c, vec3(0.62, 0.68, 0.76), uWinter * smoothstep(0.35, 0.65, grain));
    float burnt = burntAt(woods.a);
    c = mix(c, vec3(0.015), smoothstep(0.0, 0.08, burnt));
    return c + vec3(6.0, 1.7, 0.2) * smoothstep(-0.02, 0.03, burnt) * falloff(0.24, 0.08, burnt) * uFlame * grain;
}`,
    // Торфяная вода: настой хвои, тёмный как чай
    body: 'vec3(0.020, 0.017, 0.009)',
    surface: /* glsl */ `
    if (uWinter > 0.01) {
        // Лёд: сперва от берегов, потом весь; снег лежит на нём намётами
        vec4 i1 = texture2D(uNoise, p * 0.05);
        vec4 i2 = texture2D(uNoise, p * 0.31);
        float ice = smoothstep(depth * 0.22 - 0.05, depth * 0.22 + 0.12, uWinter * 1.05 + (i1.r - 0.5) * 0.2);
        float drift = smoothstep(0.34, 0.56, i1.r * 0.65 + i2.r * 0.35);
        vec3 snowN = normalize(vec3((0.5 - i2.y) * 0.8, 1.0, (0.5 - i2.z) * 0.8));
        vec3 snow = vec3(0.80, 0.85, 0.92) * (uAmbient * 0.85 + uSunCol * max(dot(snowN, uSunDir), 0.0) * 0.5);
        float vein = pow(max(1.0 - abs(i1.r - texture2D(uNoise, p.yx * 0.071).r) * 14.0, 0.0), 3.0);
        vec3 glass = refl * (0.10 + F * 0.8) + vec3(0.045, 0.085, 0.105) * light + vein * vec3(0.32, 0.38, 0.42) * light * 0.6;
        col = mix(col, mix(glass, snow, drift), ice);
        pass *= 1.0 - ice;
    }`,
});

// ─── Пламя ──────────────────────────────────────────────────────────────────

export const flameVertex = /* glsl */ `
attribute vec4 aFlame;
attribute vec2 aHeat;
varying vec2 vUv;
varying vec2 vHeat;
void main() {
    vUv = vec2(position.x * 2.0, position.y + 0.5);
    vHeat = aHeat;
    // Язык стоит столбом и лишь поворачивается к зрителю
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    vec3 w = aFlame.xyz + right * position.x * aFlame.w + vec3(0.0, (position.y + 0.5) * aFlame.w * (1.25 + fract(aHeat.x * 7.3) * 0.75), 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

/** aHeat: зерно, сила. */
export const flameFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
varying vec2 vUv;
varying vec2 vHeat;
void main() {
    float t = uTime * 0.55 + vHeat.x * 9.0;
    vec2 q = vec2(vUv.x * 0.10 + vHeat.x * 5.0, vUv.y * 0.17 - t * 0.33);
    vec4 big = texture2D(uNoise, q);
    vec4 fine = texture2D(uNoise, q * 2.7 + vec2(0.0, -t * 0.25));
    float x = vUv.x + (big.r - 0.5) * (0.35 + vUv.y * 1.3);
    float lick = big.r * 0.6 + fine.r * 0.4;
    // Широко внизу, рвётся на языки кверху
    float edge = (1.0 - abs(x) * 1.25) - vUv.y * 0.85 + (lick - 0.42) * 1.5;
    float body = smoothstep(0.0, 0.42, edge) * smoothstep(0.0, 0.07, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y)) * (1.0 - smoothstep(0.8, 1.0, abs(vUv.x)));
    float heat = clamp(edge * 1.25 - vUv.y * 0.25, 0.0, 1.0);
    vec3 col = mix(vec3(0.85, 0.075, 0.006), vec3(1.0, 0.42, 0.05), smoothstep(0.1, 0.55, heat));
    col = mix(col, vec3(1.0, 0.80, 0.34), smoothstep(0.55, 1.0, heat));
    float power = body * vHeat.y;
    if (power < 0.003) discard;
    gl_FragColor = vec4(col * power * (0.75 + heat * 0.95), power * 0.88);
    #include <colorspace_fragment>
}
`;
