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

/**
 * Метка вершины aLeaf: место в лист-атласе (lib/leafAtlas.js) и вид — 0 кора,
 * 0.25 — кора лежачего ствола, замшелая сверху, от 1 до 2 ветка кроны, от 2 до 3 большой лист у земли. Дробная часть вида —
 * насколько вершина далеко от черешка и как сильно её треплет ветер.
 */
const LEAVES = {
    uLeafA: { value: null },
    uLeafB: { value: null },
    uLeafSize: { value: 1024 },
};

/** Подключает атлас; пустой, пока его не напечатает printLeaves. */
export function hangLeaves(target) {
    [LEAVES.uLeafA.value, LEAVES.uLeafB.value] = target.textures;
    LEAVES.uLeafSize.value = target.width;
}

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
        // Концы веток вздрагивают от ветра и капель
        float loose = aLeaf.z < 0.5 ? 0.0 : fract(aLeaf.z);
        transformed.y += sin(uTime * 2.3 + root.x * 2.0 + transformed.x * 3.1 + transformed.z * 2.3) * 0.035 * loose * gust;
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
uniform sampler2D uLeafA;
uniform float uLeafSize;
varying vec3 vLeaf;
varying vec3 vRoot;
/** Яркость листа, доля жилки и стебля, жребий, вырез. */
vec4 leafPrint;
float leafAlpha() {
    leafPrint = vec4(0.5, 0.0, 0.5, 1.0);
    if (vLeaf.z < 0.5) return 1.0;
    leafPrint = texture2D(uLeafA, vLeaf.xy);
    // В уменьшенных копиях вырез тает, и дальние кроны лысеют — возвращаем
    vec2 dx = dFdx(vLeaf.xy) * uLeafSize;
    vec2 dy = dFdy(vLeaf.xy) * uLeafSize;
    float level = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    float a = leafPrint.a * (1.0 + level * 0.24);
    if (uWither > 0.0 && vLeaf.z < 2.0) {
        // Сухие листья опадают: сперва по одному, потом клочьями
        float bare = textureLod(uNoise, vLeaf.xy * 6.0 + vRoot.xz * 0.31, 1.0).r;
        a -= uWither * (0.6 * (1.0 - leafPrint.b) + 1.7 * smoothstep(0.47, 0.62, bare));
    }
    return a;
}
`;

const COLOR = /* glsl */ `
{
    float kind = vLeaf.z;
    diffuseColor.a = leafAlpha();
    bool wood = kind < 0.5;
    treeN = normalize(vWN);
    treeRough = 0.62;
    treeGlow = vec3(0.0);
    // Под пологом темно и цвету, и блику: туда не достаёт ни Солнце, ни небо
    treeShine = wood ? 0.4 : smoothstep(0.004, 0.050, dot(vColor.rgb, vec3(0.3, 0.6, 0.1))) * (kind < 2.0 ? 0.34 : BIG_SHINE);
    if (wood) {
        vec4 b = texture2D(uNoise, vec2(vLeaf.x * 1.3 + vRoot.x, vLeaf.y * 0.13));
        vec4 f = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.5) * 0.9);
        vec3 bark = mix(vec3(0.085, 0.070, 0.055), vec3(0.300, 0.262, 0.215), b.r * 0.55 + f.r * 0.45) * vTone;
        // Мох и лишайник: гуще внизу и с теневой стороны
        float moss = smoothstep(0.50, 0.66, f.r * 0.55 + b.a * 0.25 + 0.22 * falloff(5.0, 0.0, vW.y));
        diffuseColor.rgb = mix(bark, vec3(0.040, 0.062, 0.016) * vTone, moss * 0.75 * (1.0 - uWither * 0.6));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.27, 0.22) * vTone, smoothstep(0.64, 0.70, f.a * 0.5 + b.r * 0.5) * 0.6);
        // Кора шершавая: свет цепляется за трещины, на лежачем стволе сверху мох
        float laid = smoothstep(0.15, 0.75, treeN.y + (b.r - 0.5) * 0.8) * step(0.1, kind);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.022, 0.036, 0.008), vec3(0.105, 0.135, 0.026), f.r * 0.6 + b.a * 0.4) * vTone, laid);
        treeN = normalize(treeN + vec3(f.y - 0.5, (b.z - 0.5) * 0.5, f.z - 0.5) * 1.5);
        treeRough = 0.95;
    } else {
        // Наклон, просвет, близость края
        vec4 face = texture2D(uLeafB, vLeaf.xy);
        float dice = leafPrint.b;
        float big = step(2.0, kind);
        float twig = smoothstep(0.70, 0.95, leafPrint.g) * falloff(0.25, 0.05, face.b);
        float tone = leafPrint.r * 2.0;
        // Старый лист тёмный и синеватый, молодой — светлый и жёлтый
        vec3 leaf = diffuseColor.rgb * mix(vec3(0.74, 0.74, 0.70), vec3(1.60, 1.26, 0.62), dice * dice);
        leaf = mix(leaf, leaf * vec3(1.55, 1.42, 1.30) + vec3(0.010, 0.013, 0.003), leafPrint.g * (1.0 - twig));
        leaf = mix(leaf, vec3(0.115, 0.082, 0.045) * vTone, twig);
        vec3 dry = mix(vec3(0.105, 0.052, 0.020), vec3(0.33, 0.205, 0.060), dice) * vTone;
        leaf = mix(leaf, dry, max(clamp(uWither * 1.25 - (1.0 - dice) * 0.25 + face.a * uWither * 0.5, 0.0, 1.0) * 0.94, face.a * face.a * 0.22 * big));
        leaf = mix(leaf, leaf * vec3(1.25, 1.0, 0.62), uDry * 0.6);
        diffuseColor.rgb = leaf * tone;

        // Каждый лист повёрнут по-своему: наклон из атласа в осях карточки
        vec3 px = dFdx(vW);
        vec3 py = dFdy(vW);
        vec2 ux = dFdx(vLeaf.xy);
        vec2 uy = dFdy(vLeaf.xy);
        float flip = ux.x * uy.y - ux.y * uy.x < 0.0 ? -1.0 : 1.0;
        vec3 T = normalize((px * uy.y - py * ux.y) * flip + 1e-7);
        vec3 B = normalize((py * ux.x - px * uy.x) * flip + 1e-7);
        vec2 lean = face.xy * 2.0 - 1.0;
        treeN = normalize(treeN + (T * lean.x + B * lean.y) * mix(1.15, 0.8, big));

        vec3 V = normalize(vW - cameraPosition);
        // Солнце сквозь лист: ярче всего, когда смотришь против света
        float against = max(dot(V, uSunDir), 0.0);
        float through = face.b * (0.04 + 0.30 * against * against * against) * (0.45 + 0.55 * max(0.0, -dot(treeN, uSunDir)));
        treeGlow = diffuseColor.rgb * vec3(1.25, 1.12, 0.34) * uSunCol * through * (1.0 - uWither * 0.6);
        // Восковая кожа листа ловит небо: без этого блика зелень кажется бумажной
        vec3 R = reflect(V, treeN);
        float graze = 1.0 - abs(dot(V, treeN));
        float gloss = (0.05 + 0.55 * graze * graze * graze * graze) * smoothstep(-0.05, 0.75, R.y) * (1.0 - uWither * 0.8) * (1.0 - twig);
        treeGlow += uAmbient * gloss * treeShine * vTone * leafPrint.r * mix(0.85, 1.0, big);
        treeRough = mix(0.64, 0.42, big) + uWither * 0.3 + (1.0 - uRain) * 0.08;
        // Дождь стоит каплями на больших листьях
        vec2 q = vLeaf.xy * 136.0;
        float fine = (abs(ux.x) + abs(ux.y) + abs(uy.x) + abs(uy.y)) * 136.0;
        if (big > 0.5 && fine < 0.6 && uRain > 0.05) {
            vec4 h = textureLod(uNoise, (floor(q) + 0.5) / 256.0, 0.0);
            vec2 o = fract(q) - 0.5 - (h.ar - 0.5) * 0.42;
            float r = 0.09 + 0.24 * h.r * h.a;
            float bead = falloff(1.0, 0.8, length(o) / r) * step(0.42, h.a) * uRain * falloff(0.6, 0.25, fine);
            treeN = normalize(treeN + (T * o.x + B * o.y) / r * 1.3 * bead);
            diffuseColor.rgb *= 1.0 + bead * (0.5 * dot(o, vec2(-0.7, 0.7)) / r - 0.1);
            treeRough = mix(treeRough, 0.10, bead);
            treeGlow += uAmbient * treeShine * bead * 0.05 * smoothstep(0.2, 0.9, treeN.y);
        }
    }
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
    vTone = color.r;
`;

/** smoothEdge — сглаживать края листьев (нужен буфер со сглаживанием). */
export function createFoliage(smoothEdge) {
    JUNGLE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({
        roughness: 0.6, metalness: 0, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: smoothEdge,
    });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, JUNGLE, LEAVES);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${HEAD}\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying float vTone;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}\n${WORLD}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MAP}\n${ALPHA}
                uniform sampler2D uLeafB;
                uniform vec3 uSunDir;
                uniform vec3 uSunCol;
                uniform vec3 uAmbient;
                varying vec3 vW;
                varying vec3 vWN;
                varying float vTone;
                vec3 treeN;
                vec3 treeGlow;
                float treeShine;
                float treeRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOR}`)
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColorBlended *= treeShine;\nmaterial.specularF90 *= treeShine;')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = treeRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(treeN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += treeGlow;');
    };
    // В лёгком режиме теней нет, и лист под сейбой блестел бы как на открытом солнце
    material.defines.BIG_SHINE = smoothEdge ? '0.75' : '0.12';
    material.customProgramCacheKey = () => `jungle-leaf-${smoothEdge}`;
    return material;
}

export function createFoliageShadow() {
    const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, JUNGLE, LEAVES);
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

/** Лист виктории: жилки ветвятся от черешка к краю, между ними лист вздут, на нём вода и бурые пятна. */
export function createLilypad() {
    JUNGLE.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.5, vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { uNoise: JUNGLE.uNoise, uAmbient: JUNGLE.uAmbient });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nvarying vec3 vW;\nvarying float vOwn;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vAt = position;
                vOwn = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
                vW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                uniform sampler2D uNoise;
                uniform vec3 uAmbient;
                varying vec3 vAt;
                varying vec3 vW;
                varying float vOwn;
                vec3 padN;
                float padRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>
            {
                float r = length(vAt.xz);
                float around = atan(vAt.z, vAt.x) / 6.2832;
                // К краю жилок вдвое, потом вчетверо больше
                float rows = r < 0.34 ? 14.0 : (r < 0.68 ? 28.0 : 56.0);
                float w = around * rows;
                float off = abs(fract(w) - 0.5) * 2.0;
                float blur = fwidth(r) * rows / max(r, 0.05) * 0.3;
                float vein = smoothstep(1.0 - 0.16 - blur, 1.0 - 0.04, off) * (1.0 - smoothstep(0.15, 0.6, blur));
                vein = max(vein, (1.0 - smoothstep(0.012, 0.03 + blur * 0.05, abs(fract(r * 6.0 + texture2D(uNoise, vAt.xz * 0.4 + vOwn).r * 0.5) - 0.5) * 0.16)) * 0.45 * (1.0 - smoothstep(0.1, 0.4, blur)));
                vec4 big = texture2D(uNoise, vAt.xz * 0.23 + vOwn);
                vec4 fine = texture2D(uNoise, vAt.xz * 1.1 + vOwn * 3.0);
                float rim = step(0.05, vAt.y);
                vec3 c = diffuseColor.rgb * mix(0.55, 1.05, big.r * 0.6 + fine.r * 0.4);
                c = mix(c, c * vec3(1.45, 1.35, 1.15), vein * 0.7);
                // Старый лист желтеет, а потом буреет от края
                c = mix(c, vec3(0.20, 0.17, 0.035), smoothstep(0.55, 0.95, big.g + r * 0.35) * 0.45 * (1.0 - rim));
                c = mix(c, vec3(0.085, 0.045, 0.018), smoothstep(0.70, 0.80, fine.r + r * 0.06) * 0.8 * (1.0 - rim));
                diffuseColor.rgb = c;
                // Лужицы дождя лежат гладко, сам лист восковой
                float pool = smoothstep(0.60, 0.68, big.r) * (1.0 - rim);
                vec2 out2 = vAt.xz / max(r, 0.02);
                vec2 puff = vec2(-out2.y, out2.x) * sin(6.2832 * w) * 0.16 + (fine.yz - 0.5) * 0.35;
                padN = normalize(vec3(puff.x * (1.0 - pool), 1.0, puff.y * (1.0 - pool)));
                padRough = mix(0.46, 0.08, pool);
                if (rim > 0.5) padN = vec3(0.0);
                diffuseColor.rgb *= 1.0 - pool * 0.35;
                vec3 V = normalize(vW - cameraPosition);
                float graze = 1.0 - abs(V.y);
                diffuseColor.rgb += uAmbient * (0.02 + 0.30 * pow(graze, 5.0)) * mix(0.35, 1.0, pool) * (1.0 - rim) * 0.35;
            }`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = padRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (dot(padN, padN) > 0.5) normal = normalize((viewMatrix * vec4(padN, 0.0)).xyz);');
    };
    material.customProgramCacheKey = () => 'jungle-lilypad';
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
