import * as THREE from 'three';
import { CARPETS, DECK, GROUND, ISLE, LAND, PYRAMIDS, SUN } from '../cairoForms';
import { noiseTexture } from '../noiseTexture';
import { WORLD, thingMaterial } from './street';

/**
 * Каир на закате. Общие величины — в CAIRO, у каждого фактора своя:
 * uFall — варварство, uBabel — немота, uDry — мелеющий Нил, uSand — песок.
 */
export const CAIRO = {
    uNoise: { value: null },
    uSkyline: { value: null },
    uLand: { value: null },
    uScript: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(1.15, 0.66, 0.34) },
    uAmbient: { value: new THREE.Color(0.4, 0.38, 0.46) },
    uHorizon: { value: new THREE.Color('#efb27e') },
    uZenith: { value: new THREE.Color('#4b6a9c') },
    uFall: { value: 0 },
    uBabel: { value: 0 },
    uDry: { value: 0 },
    uSand: { value: 0 },
    uStorm: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

export const CAIRO_COMMON = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uSkyline;
uniform sampler2D uLand;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uFall;
uniform float uBabel;
uniform float uDry;
uniform float uSand;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
/** Закатное небо в направлении d: теплее и ярче к солнцу. */
vec3 airAt(vec3 d) {
    float up = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, pow(up, 0.55));
    float s = max(dot(d, uSunDir), 0.0);
    return c + uSunCol * (pow(s, 5.0) * 0.28 + pow(s, 60.0) * 0.6 + pow(s, 1200.0) * 8.0) * (1.0 - uSand * 0.6);
}
/** Небо и контур города перед ним. */
vec3 skyAt(vec3 d, float soft) {
    vec4 k = texture2D(uSkyline, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.5));
    float e = d.y / max(length(d.xz), 0.05);
    vec3 town = mix(k.rgb * (uAmbient * 0.55 + uSunCol * 0.18), uHorizon, 0.42);
    return mix(airAt(d), town, smoothstep(soft, -soft, e - k.a));
}
/** R — тени домов, B — вытоптано. */
vec3 landAt(vec2 p) { return texture2D(uLand, (p - vec2(${f2(LAND.x)}, ${f2(LAND.z)})) / ${f2(LAND.size)}).rgb * step(${f2(LAND.z)}, p.y) * step(${f2(LAND.x)}, p.x) * step(p.x, ${f2(LAND.x + LAND.size)}); }
float nearBank(float x) { return -97.0 + 4.0 * sin(x * 0.021 + 0.7); }
float farBank(float x) { return -232.0 + 13.0 * sin(x * 0.0085 + 2.0); }
float riverAt(vec2 p) {
    float isle = (length((p - vec2(${f2(ISLE.x)}, ${f2(ISLE.z)})) / vec2(${f2(ISLE.a)}, ${f2(ISLE.b)})) - 1.0) * ${f2(ISLE.b)};
    return min(min(nearBank(p.x) - p.y, p.y - farBank(p.x)), isle);
}
`;

/** MeshStandard с нашим цветом, нормалью, шероховатостью и свечением. */
function surface(options, { key, attributes = '', varyings = '', begin = '', pass = '', extra = '', uniforms = '', body }) {
    CAIRO.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial(options);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, CAIRO);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float uSand;\nvarying vec3 vW;\nvarying vec3 vWN;\n${attributes}\n${varyings}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWN = normal;\n${begin}`)
            .replace('#include <project_vertex>', `${WORLD}\n${pass}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${CAIRO_COMMON}\n${uniforms}\n${extra}\nvarying vec3 vW;\nvarying vec3 vWN;\n${varyings}\nvec3 mGlow;\nvec3 mN;\nfloat mRough;\nfloat mSun;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nmGlow = vec3(0.0);\nmN = normalize(vWN);\nmRough = 0.92;\nmSun = 1.0;\n${body}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(mN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGlow;')
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= mSun;\nreflectedLight.directSpecular *= mSun;');
    };
    material.customProgramCacheKey = () => `cairo-${key}`;
    return material;
}

/** Своё у города: шпили и мелочь на крышах заносит пылью. */
export const createThingMaterial = (options = {}) => thingMaterial({
    key: 'cairo', env: CAIRO, common: CAIRO_COMMON, dark: 'uFall',
    paint: options.form ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.43, 0.25), step(0.35, vWN.y) * uSand * 0.75);',
    ...options,
});

// ─── Дома ───────────────────────────────────────────────────────────────────

/** whole — дом цел: без discard видеокарта отбрасывает закрытое до закраски, а не после. */
const facade = (whole) => /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    vec2 p = vWall.xy;
    vec3 n = normalize(vWN);
    vec4 stain = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.35) * 0.05);
    vec4 grit = texture2D(uNoise, vec2(vW.x + vW.z * 1.3, vW.y) * 0.31);
    float w = max(length(fwidth(vW)) * 0.6, 0.003);
    // Излом: стена обрывается рваным краем, за ним видна изнанка
    float jag = (texture2D(uNoise, vec2(p.x * 0.045 + seed * 0.17, seed * 0.31)).r - 0.5) * vWall.w * 0.55 + (grit.r - 0.5) * 1.2;
    float cut = mix(vWall.w + 40.0, vStyle.z, smoothstep(0.05, 0.75, uFall));
    // Крыши и шпили обломка исчезают целиком, каждый в свой черёд
    float over = kind < 8.0 ? p.y - cut - jag : (uFall - 0.2 - 0.3 * hash1(seed)) * 20.0;
    ${whole ? '' : 'if (vStyle.z < 900.0 && over > 0.0) discard;'}
    float burnt = step(vStyle.z, 900.0) * uFall * smoothstep(-5.0, 0.0, over);

    vec3 wall = diffuseColor.rgb * (0.80 + 0.34 * stain.r) * (0.93 + 0.14 * grit.r);
    float glass = 0.0;
    float hole = 0.0;
    if (kind < 0.5 || (kind > 4.5 && kind < 8.0)) {
        // Старая штукатурка: ставни вразнобой, осыпи до кирпича
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 2.7 + 0.5)), 3.1);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q) + vec2((hash2(id + seed) - 0.5) * 0.16, 0.0);
        vec2 fw = fwidth(q) + 0.004;
        float open = step(kind > 4.5 ? 0.45 : 0.22, hash2(id + seed * 1.7)) * step(0.6, p.y);
        float win = within(f.x, 0.30, 0.68, fw.x) * within(f.y, 0.30, 0.76, fw.y) * open;
        float rim = within(f.x, 0.26, 0.72, fw.x) * within(f.y, 0.26, 0.80, fw.y) * open - win;
        float slat = 0.7 + 0.3 * step(0.4, fract(f.y * 22.0)) * (1.0 - smoothstep(0.1, 0.5, fw.y * 22.0));
        float shut = step(0.42, hash2(id * 1.7 + seed));
        vec3 wood = mix(vec3(0.20, 0.34, 0.31), vec3(0.32, 0.19, 0.10), step(0.5, hash1(seed)));
        float peel = smoothstep(0.62, 0.70, stain.r * 0.6 + grit.r * 0.3 + (1.0 - smoothstep(0.0, 4.0, p.y)) * 0.18 + uFall * 0.1);
        vec2 br = p / vec2(0.26, 0.085);
        br.x += step(1.0, mod(br.y, 2.0)) * 0.5;
        float seam = max(step(0.90, fract(br.x)), step(0.80, fract(br.y))) * (1.0 - smoothstep(0.03, 0.12, w));
        wall = mix(wall, vec3(0.40, 0.23, 0.15) * (0.8 + 0.3 * hash2(floor(br))) * (1.0 - 0.35 * seam), peel * 0.8);
        wall *= 1.0 + 0.10 * rim;
        // Подоконник отбрасывает потёк
        wall *= 1.0 - 0.18 * within(f.x, 0.34, 0.64, fw.x + 0.05) * within(f.y, 0.02, 0.28, 0.06) * open;
        glass = win * (1.0 - shut);
        wall = mix(wall, wood * slat, win * shut);
        hole = win * (1.0 - shut);
    } else if (kind < 1.5) {
        // Бетонный каркас, в нём красный кирпич; половина окон — дыры
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 3.9 + 0.5)), 3.0);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float frame = max(1.0 - within(f.x, 0.055, 0.945, fw.x), 1.0 - within(f.y, 0.11, 1.05, fw.y));
        vec2 br = p / vec2(0.25, 0.082);
        br.x += step(1.0, mod(br.y, 2.0)) * 0.5;
        float close = 1.0 - smoothstep(0.03, 0.13, w);
        float seam = max(step(0.91, fract(br.x)), step(0.82, fract(br.y))) * close;
        vec3 brick = diffuseColor.rgb * (0.78 + 0.42 * mix(0.5, hash2(floor(br)), close)) * (0.82 + 0.3 * stain.r);
        brick = mix(brick, vec3(0.46, 0.40, 0.33), seam * 0.6);
        float win = within(f.x, 0.32, 0.70, fw.x) * within(f.y, 0.36, 0.80, fw.y) * step(0.24, hash2(id + seed * 2.3));
        wall = mix(brick, vec3(0.47, 0.42, 0.36) * (0.8 + 0.35 * stain.g), frame);
        glass = win * step(0.45, hash2(id + seed));
        hole = win;
    } else if (kind < 2.5) {
        // Полосатая кладка «аблак», ниши со стрельчатым верхом
        float course = floor(p.y / 0.72);
        float stripe = mod(course, 2.0);
        float seamY = 1.0 - smoothstep(0.0, 0.05 + w, abs(fract(p.y / 0.72 + 0.5) - 0.5) * 0.72);
        vec2 stone = vec2(p.x / 1.15 + stripe * 0.5, course);
        float seamX = 1.0 - smoothstep(0.0, 0.03 + w, abs(fract(stone.x + 0.5) - 0.5) * 1.15);
        float soft = 1.0 - smoothstep(0.10, 0.4, w);
        wall *= mix(vec3(1.05, 1.02, 0.97), vec3(0.84, 0.62, 0.49), stripe * (0.55 + 0.45 * stain.g) * (1.0 - uFall * 0.5));
        wall *= 0.92 + 0.14 * hash2(floor(stone));
        wall *= 1.0 - 0.32 * max(seamX, seamY) * soft;
        if (vWall.w > 7.0 && vWall.z > 3.0) {
            float bay = vWall.z / max(1.0, floor(vWall.z / 4.4 + 0.5));
            float fx = (fract(p.x / bay) - 0.5) * bay;
            float top = vWall.w * 0.80 - pow(abs(fx) / 1.1, 1.5) * 1.6;
            float niche = (1.0 - smoothstep(1.05 - w, 1.05 + w, abs(fx))) * smoothstep(1.3 - w, 1.3 + w, p.y) * (1.0 - smoothstep(top - w, top + w, p.y));
            float lit = within(abs(fx), -1.0, 0.52, w) * within(p.y, vWall.w * 0.40, vWall.w * 0.66, w) * niche;
            wall *= 1.0 - 0.34 * niche - 0.22 * niche * smoothstep(-1.1, 0.4, -fx);
            // Решётка окна: звёзды из восьми лучей
            vec2 g = vec2(fx, p.y) * 3.0;
            float star = step(0.18, abs(sin(g.x * 3.14) * sin(g.y * 3.14)) - 0.10);
            glass = lit * mix(star, 0.5, smoothstep(0.05, 0.2, w)) * 0.8;
            hole = glass;
            // Пояс надписи под крышей; в немоте он рассыпается
            float band = within(p.y, vWall.w * 0.86, vWall.w * 0.94, w);
            float pen = texture2D(uNoise, vec2(p.x * 0.42, p.y * 0.9 + floor(uTime * 4.0) * 0.37 * uBabel)).r;
            wall = mix(wall, mix(vec3(0.16, 0.24, 0.34), vec3(0.82, 0.66, 0.36), smoothstep(0.50, 0.54, pen)), band * 0.8 * (1.0 - uFall * 0.7));
        }
    } else if (kind < 3.5) {
        // Резьба по камню купола: звёздная сеть, сужается к вершине
        float round = p.x / vWall.z * 16.0;
        float up = p.y / max(vWall.w, 0.1);
        vec2 g = vec2(round, up * 6.0 / (0.55 + 0.45 * up));
        vec2 a = abs(fract(g) - 0.5);
        vec2 b = abs(fract(g + 0.5) - 0.5);
        float net = min(abs(a.x - a.y), abs(a.x + a.y - 0.5));
        float ring = abs(length(b) - 0.30);
        float lace = 1.0 - smoothstep(0.035, 0.075, min(net, ring));
        float soft = 1.0 - smoothstep(0.10, 0.45, max(fwidth(g.x), fwidth(g.y)));
        wall *= mix(0.86, mix(0.80, 1.10, lace), soft);
    } else if (kind < 4.5) {
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 3.6 + 0.5)), 3.1);
        vec2 q = p / bay;
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float deep = within(f.x, 0.08, 0.92, fw.x) * within(f.y, 0.34, 0.95, fw.y);
        wall *= 1.0 - 0.55 * deep;
        glass = deep * within(f.x, 0.3, 0.7, fw.x) * within(f.y, 0.34, 0.82, fw.y);
        hole = glass * 0.6;
    } else {
        // Крыши: глина, мусор, следы луж
        vec2 r = vWall.xy;
        float flat_ = step(0.9, n.y);
        vec3 slab = mix(vec3(0.44, 0.36, 0.28), vec3(0.56, 0.48, 0.38), hash1(seed)) * (0.8 + 0.3 * stain.g);
        wall = mix(diffuseColor.rgb, slab, flat_) * (0.70 + 0.38 * texture2D(uNoise, r * 0.06).r) * (0.86 + 0.24 * texture2D(uNoise, r * 0.4).r);
    }
    vec3 ray = normalize(vW - cameraPosition);
    if (kind < 8.0) {
        // Стекло ловит закат, в редких окнах уже горит свет
        vec3 R = reflect(ray, normalize(n + (grit.xyz - 0.5) * 0.12));
        float F = 0.10 + 0.7 * pow(1.0 - max(-dot(ray, n), 0.0), 3.0);
        vec3 pane = vec3(0.030, 0.024, 0.020) * (1.0 + stain.r) + min(airAt(normalize(vec3(R.x, abs(R.y), R.z))), vec3(2.0)) * F * (1.0 - hole * 0.5) * (1.0 - uFall);
        float lamp = step(0.84, hash2(floor(p / vec2(3.0, 3.1)) + seed * 3.1)) * (1.0 - uFall);
        pane += vec3(1.0, 0.55, 0.20) * lamp * 0.85;
        mGlow = pane * glass;
        wall *= 1.0 - max(glass, hole * 0.85);
    }
    // Низ улицы в тени, верх стен в закате
    float foot = 0.50 + 0.50 * smoothstep(1.0, 10.0, vW.y - ${f2(GROUND)});
    if (vW.z < -235.0) foot = 0.75 + 0.25 * smoothstep(0.0, 8.0, vW.y - ${f2(GROUND)});
    wall *= foot;
    wall = mix(wall, vec3(0.045, 0.034, 0.028) * (0.6 + stain.r), burnt * 0.85);
    // Занесённые стены
    float buried = uSand * max(step(0.5, n.y) * 0.85, falloff(6.0, 1.0, vW.y - ${f2(GROUND)} - 3.0 * uSand) * 0.6);
    diffuseColor.rgb = max(mix(wall, vec3(0.62, 0.43, 0.25), buried), vec3(0.001));
    mN = n;
    if (!gl_FrontFacing) { mN = -mN; diffuseColor.rgb *= 0.35; mGlow = vec3(0.0); }
}
`;

export function createCityMaterial(whole = false) {
    return surface({ vertexColors: true, metalness: 0, side: THREE.DoubleSide }, {
        key: `city-${whole}`,
        attributes: 'attribute vec4 aWall;\nattribute vec3 aStyle;',
        varyings: 'varying vec4 vWall;\nvarying vec3 vStyle;',
        pass: 'vWall = aWall;\nvStyle = aStyle;',
        body: facade(whole),
    });
}

// ─── Пирамиды и сфинкс ──────────────────────────────────────────────────────

export const createStoneMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'stone',
    pass: 'vWN = mat3(modelMatrix) * normal;',
    body: /* glsl */ `
{
    vec3 n = normalize(vWN);
    float dist = length(vW - cameraPosition);
    float w = max(fwidth(vW.y), 0.01);
    float along = dot(vW.xz, normalize(vec2(-n.z, n.x) + 0.0001));
    vec4 big = texture2D(uNoise, vec2(along, vW.y) * 0.011);
    vec4 mid = texture2D(uNoise, vec2(along, vW.y) * 0.057);
    // Ряды кладки: тонкие тени под ступенями, блоки разного тона
    float smoothCap = step(0.70, diffuseColor.r);
    float row = vW.y / 1.9;
    float ledge = 1.0 - smoothstep(0.12, 0.42, fract(row));
    float seen = 1.0 - smoothstep(0.35, 1.3, w / 1.9);
    float blockTone = hash2(vec2(floor(along / 2.6 + mod(floor(row), 2.0) * 0.5), floor(row)));
    vec3 c = diffuseColor.rgb * (0.78 + 0.30 * big.r + 0.20 * mid.r);
    c *= mix(1.0, (0.84 + 0.30 * blockTone) * (1.0 - 0.34 * ledge), seen * (1.0 - smoothCap));
    // Пологие борозды осыпей
    c *= 1.0 - 0.22 * smoothstep(0.55, 0.75, texture2D(uNoise, vec2(along * 0.03, vW.y * 0.004)).r);
    c = mix(c, vec3(0.66, 0.46, 0.27), uSand * 0.5);
    diffuseColor.rgb = c;
    mN = normalize(n + (mid.yzx - 0.5) * 0.22);
    mGlow = vec3(0.0);
    mRough = 0.95;
}
`,
});

// ─── Земля ──────────────────────────────────────────────────────────────────

const SHADE = PYRAMIDS.slice(0, 3).map((p) => `peak(p, vec4(${f2(p.x)}, ${f2(p.z)}, ${f2(p.half)}, ${f2(p.h)}))`);
const LANDS = /* glsl */ `
{
    vec2 p = vW.xz;
    float dist = length(vW - cameraPosition);
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.6 + 0.01;
    vec4 n0 = texture2D(uNoise, p * 0.0047);
    vec4 n1 = texture2D(uNoise, p.yx * 0.033);
    vec4 n2 = texture2D(uNoise, p * 0.23);
    vec3 land = landAt(p);
    float d = riverAt(p);
    vec3 sand = mix(vec3(0.60, 0.415, 0.245), vec3(0.72, 0.53, 0.335), n0.r * 0.6 + n1.r * 0.5) * (0.90 + 0.2 * n2.r);
    vec3 dust = mix(vec3(0.40, 0.31, 0.225), vec3(0.50, 0.40, 0.30), n1.r) * (0.85 + 0.3 * n2.r);
    vec3 base = mix(dust, sand, smoothstep(-395.0, -440.0, p.y + (n0.g - 0.5) * 40.0));
    float bank = p.y - nearBank(p.x);
    // Набережная: асфальт и светлая кромка
    float road = within(p.y, -94.4, -86.6, w) * step(0.0, bank);
    vec3 tar = vec3(0.115, 0.108, 0.104) * (0.8 + 0.4 * n1.g) * (1.0 - 0.1 * n2.r);
    tar = mix(tar, vec3(0.62, 0.58, 0.50), (1.0 - smoothstep(0.08, 0.08 + w, abs(p.y + 90.5))) * step(fract(p.x / 7.0), 0.45) * 0.8);
    base = mix(base, tar, road);
    // Поля за рекой: узкие полосы клевера, пшеницы и пашни, арыки между ними
    float beyond = farBank(p.x) - p.y;
    float fields = smoothstep(0.5, 4.0, beyond) * falloff(118.0, 96.0, beyond + (n0.b - 0.5) * 24.0);
    float isle = step(0.0, 1.0 - length((p - vec2(${f2(ISLE.x)}, ${f2(ISLE.z)})) / vec2(${f2(ISLE.a)}, ${f2(ISLE.b)})));
    vec2 plot = vec2(p.x + 0.35 * p.y, p.y - 0.12 * p.x) / vec2(26.0, 15.0);
    plot.x += hash1(floor(plot.y)) * 3.0;
    float crop = hash2(floor(plot));
    vec3 green = crop < 0.45 ? vec3(0.105, 0.205, 0.040) : crop < 0.72 ? vec3(0.185, 0.270, 0.060) : crop < 0.88 ? vec3(0.36, 0.29, 0.10) : vec3(0.135, 0.090, 0.055);
    green *= 0.75 + 0.5 * n1.r;
    green *= 0.90 + 0.10 * sin(plot.x * 60.0) * (1.0 - smoothstep(0.1, 0.5, w));
    vec2 e = min(fract(plot), 1.0 - fract(plot)) * vec2(26.0, 15.0);
    float ditch = 1.0 - smoothstep(0.35, 0.8 + w, min(e.x, e.y));
    green = mix(green, vec3(0.16, 0.12, 0.075), ditch * 0.7);
    // Без воды: поля желтеют, соль выступает белыми пятнами
    vec3 straw = mix(vec3(0.42, 0.315, 0.155), vec3(0.50, 0.385, 0.225), n1.g);
    float salt = smoothstep(0.52, 0.68, n1.r * 0.6 + n0.r * 0.5);
    straw = mix(straw, vec3(0.80, 0.76, 0.69), salt * 0.75);
    green = mix(green, straw, smoothstep(0.1, 0.75, uDry + (n1.b - 0.5) * 0.4));
    base = mix(base, green, max(fields, isle * 0.85));
    // Прибрежная зелень
    base = mix(base, mix(vec3(0.10, 0.17, 0.045), straw, uDry), within(bank, 0.2, 2.2, 0.4) * 0.8);

    float deep = ${f2(GROUND)} - vW.y;
    if (d > 0.0) {
        // Русло: мокрый ил у воды, сухая корка в трещинах, соль по краю
        vec2 c = p * 0.34 + (n1.yz - 0.5) * 0.7;
        vec2 cell = floor(c);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            vec2 g = vec2(i, j);
            float s = length(g + vec2(hash2(cell + g), hash2(cell + g + 9.0)) - fract(c));
            if (s < d1) { d2 = d1; d1 = s; } else d2 = min(d2, s);
        }
        float crack = falloff(0.11, 0.02, d2 - d1) * (1.0 - smoothstep(0.35, 1.2, w));
        vec3 mud = mix(vec3(0.27, 0.195, 0.125), vec3(0.40, 0.30, 0.20), n1.r) * (0.85 + 0.25 * hash2(cell));
        mud = mix(mud, vec3(0.70, 0.65, 0.57), smoothstep(0.58, 0.74, n1.g * 0.5 + n0.r * 0.6) * 0.6);
        mud *= 1.0 - 0.6 * crack;
        float wet = falloff(1.5, 0.2, 5.2 - deep);
        base = mix(mud, vec3(0.105, 0.078, 0.050), wet * 0.8);
        base = mix(base, vec3(0.32, 0.27, 0.20), falloff(1.6, 0.4, deep) * (1.0 - uDry) * 0.5);
        mRough = mix(0.95, 0.35, wet);
    }
    // Песок забвения накрывает всё, рябь поперёк ветра
    float drift = smoothstep(0.02, 0.35, uSand * smoothstep(0.2, 1.6, vRise));
    base = mix(base, sand * vec3(1.03, 0.98, 0.90), drift);
    float dune = max(drift, smoothstep(-430.0, -470.0, p.y));
    vec2 rip = (n2.yz - 0.5) * 0.55 * falloff(260.0, 40.0, dist) * dune;
    float ridge = sin(p.x * 0.9 + p.y * 0.35 + (n1.r - 0.5) * 14.0) * falloff(190.0, 60.0, dist) * dune;
    rip.x += ridge * 0.12;
    vec3 n = normalize(mix(normalize(vWN), normalize(vSandy), uSand));
    mN = normalize(n - vec3(rip.x, 0.0, rip.y));
    diffuseColor.rgb = base;
    mSun = 1.6 - 1.6 * land.r * (1.0 - drift * 0.5) * step(d, 0.0);
    if (p.y < -430.0) mSun *= 1.0 - max(${SHADE[0]}, max(${SHADE[1]}, ${SHADE[2]}));
}
`;
const PEAK = /* glsl */ `
/** Тень пирамиды на плато: лежит ли точка под одним из её сечений. */
float peak(vec2 p, vec4 k) {
    vec2 away = -uSunDir.xz / uSunDir.y;
    float s = 0.0;
    vec2 a = vec2(${f2(Math.cos(PYRAMIDS[0].turn))}, ${f2(Math.sin(PYRAMIDS[0].turn))});
    for (int i = 0; i < 12; i++) {
        float t = float(i) / 12.0;
        vec2 q = p - k.xy - away * k.w * t;
        vec2 r = abs(vec2(dot(q, a), dot(q, vec2(-a.y, a.x))));
        s = max(s, 1.0 - smoothstep(-6.0, 8.0, max(r.x, r.y) - k.z * (1.0 - t)));
    }
    return s * 0.9 * (1.0 - uSand * 0.6);
}
`;
export const createLandMaterial = () => surface({ metalness: 0 }, {
    key: 'land',
    attributes: 'attribute float aRise;\nattribute vec3 aSandy;',
    varyings: 'varying float vRise;\nvarying vec3 vSandy;',
    begin: 'transformed.y += aRise * uSand;\nvRise = aRise;\nvSandy = aSandy;',
    extra: PEAK,
    body: LANDS,
});

// ─── Терраса ────────────────────────────────────────────────────────────────

const RUGS = CARPETS.map(([x, z, a, b, turn], i) => `rug(p, vec2(${f2(x)}, ${f2(z)}), vec2(${f2(a)}, ${f2(b)}), ${f2(turn)}, ${f2(i)}, w, rugs);`).join('\n    ');
const CARPET = /* glsl */ `
/** Ковёр: кайма, поле с ромбами, медальон. a — сколько он закрывает пол. */
void rug(vec2 p, vec2 at, vec2 size, float turn, float seed, float w, inout vec4 rugs) {
    vec2 q = p - at;
    q = vec2(cos(turn) * q.x - sin(turn) * q.y, sin(turn) * q.x + cos(turn) * q.y);
    vec2 e = size - abs(q);
    float edge = min(e.x, e.y);
    // Бахрома на коротких сторонах
    float fringe = step(-0.16, edge) * step(edge, 0.0) * step(0.5, fract((size.x > size.y ? q.y : q.x) * 22.0)) * step(0.0, max(e.x, e.y) - 0.2);
    if (edge < 0.0 && fringe < 0.5) return;
    vec3 red = mix(vec3(0.33, 0.035, 0.030), vec3(0.060, 0.090, 0.20), step(0.5, hash1(seed + 2.0)));
    vec3 blue = vec3(0.035, 0.070, 0.150);
    vec3 cream = vec3(0.60, 0.47, 0.30);
    vec2 g = q * 2.6;
    vec2 a = abs(fract(g) - 0.5);
    float gem = a.x + a.y;
    vec3 c = mix(red, blue, step(gem, 0.30));
    c = mix(c, cream, step(gem, 0.12) + within(gem, 0.30, 0.345, 0.01));
    float mid = length(q / size);
    float petal = 0.44 + 0.05 * cos(atan(q.y, q.x) * 8.0);
    c = mix(c, blue, step(mid, petal));
    c = mix(c, cream, within(mid, petal - 0.03, petal + 0.012, 0.004));
    c = mix(c, red, step(mid, petal * 0.55));
    c = mix(c, cream, step(mid, 0.10) + within(mid, petal * 0.52, petal * 0.58, 0.004));
    float along = e.x < e.y ? q.y : q.x;
    vec3 rim = mix(blue, cream, step(abs(fract(along * 2.2) - 0.5) + abs(edge - 0.24) * 2.6, 0.32));
    c = mix(c, rim, step(edge, 0.46));
    c = mix(c, cream, within(edge, 0.44, 0.49, 0.004) + within(edge, 0.03, 0.07, 0.004));
    c = mix(c, (red + blue + cream) * 0.33, smoothstep(0.02, 0.12, w) * 0.8);
    if (fringe > 0.5) c = cream;
    float wear = texture2D(uNoise, p * 0.23).r;
    c *= 0.72 + 0.5 * wear;
    // Прожжённые дыры и пепел
    float burn = smoothstep(0.62 - 0.32 * uFall, 0.66 - 0.32 * uFall, texture2D(uNoise, p * 0.13 + seed).r) * step(0.02, uFall);
    float gone = smoothstep(0.72 - 0.30 * uFall, 0.74 - 0.30 * uFall, texture2D(uNoise, p * 0.13 + seed).r) * step(0.02, uFall);
    c = mix(c, vec3(0.018, 0.014, 0.012), burn);
    rugs = vec4(c, 1.0 - gone);
}
`;
const DECKS = /* glsl */ `
{
    vec2 p = vW.xz;
    float w = max(length(fwidth(vW)) * 0.6, 0.002);
    vec4 n0 = texture2D(uNoise, p * 0.045);
    vec4 n1 = texture2D(uNoise, p * 0.17);
    vec4 n2 = texture2D(uNoise, p.yx * 1.1);
    vec4 rugs = vec4(0.0);
    vec3 c;
    if (vWN.y > 0.5) {
        // Известняковые плиты, вытертые посередине
        vec2 g = p / vec2(0.86, 0.86);
        g.x += floor(g.y) * 0.5;
        vec2 cell = floor(g);
        vec2 e = min(fract(g), 1.0 - fract(g)) * 0.86;
        float seam = 1.0 - smoothstep(0.008, 0.012 + w * 1.4, min(e.x, e.y));
        c = mix(vec3(0.39, 0.305, 0.215), vec3(0.52, 0.42, 0.305), hash2(cell) * 0.6 + n1.r * 0.5) * (0.86 + 0.26 * n2.r);
        c *= 1.0 - 0.5 * seam;
        c *= 1.0 - 0.24 * smoothstep(0.55, 0.75, n0.r);
        mN = normalize(vec3((n2.y - 0.5) * 0.16, 1.0, (n2.z - 0.5) * 0.16));
        mRough = 0.82;
        ${RUGS}
        c = mix(c, rugs.rgb, rugs.a);
        if (rugs.a > 0.5) { mRough = 1.0; float nap = texture2D(uNoise, p * vec2(3.0, 9.0)).r; mN = normalize(vec3((nap - 0.5) * 0.3, 1.0, 0.0)); }
        // Копоть и пепел, потом песок
        c = mix(c, vec3(0.05, 0.042, 0.038), uFall * smoothstep(0.42, 0.75, n1.r * 0.6 + falloff(6.0, 0.5, length(p - vec2(${f2(CARPETS[0][0])}, ${f2(CARPETS[0][1])}))) * 0.55) * 0.8);
        float heap = smoothstep(0.62 - 0.42 * uSand, 0.74 - 0.36 * uSand, n0.r * 0.62 + n1.r * 0.3 + falloff(4.0, 0.0, p.y - ${f2(DECK.z0)}) * 0.25) * smoothstep(0.02, 0.2, uSand);
        float wave = sin(p.x * 11.0 + p.y * 4.0 + n1.r * 16.0);
        c = mix(c, vec3(0.62, 0.43, 0.25) * (0.88 + 0.2 * n2.r), heap);
        mN = normalize(mN + vec3(wave * 0.12 * heap, 0.0, 0.0));
        // Закат стелется по плитам: без надбавки длинные тени тонут в свете неба
        mSun = 2.1;
    } else c = vec3(0.45, 0.34, 0.23) * (0.7 + 0.5 * texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.05).r);
    diffuseColor.rgb = c;
}
`;
export const createDeckMaterial = () => surface({ metalness: 0 }, { key: 'deck', extra: CARPET, body: DECKS });

/**
 * Стела: резьба с остатками краски. В немоте знаки меняются местами, а
 * строки едут в стороны — читать нечего.
 */
export const createSteleMaterial = () => surface({ metalness: 0 }, {
    key: 'stele',
    attributes: 'attribute vec3 aFace;',
    varyings: 'varying vec3 vFace;\nvarying vec3 vAcross;',
    pass: 'vFace = aFace;\nvAcross = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));\nvWN = normalize(mat3(modelMatrix) * normal);',
    uniforms: 'uniform sampler2D uScript;',
    extra: /* glsl */ `
vec2 shuffle(vec2 uv) {
    if (uBabel < 0.01) return uv;
    vec2 grid = uv.y > 0.52 ? vec2(8.9, 12.0) : vec2(13.0, 11.8);
    vec2 cell = floor(uv * grid);
    float tick = floor(uTime * 2.6 + hash2(cell) * 5.0);
    float on = step(hash2(cell + 3.7), uBabel * 1.02);
    vec2 other = floor(vec2(hash2(cell + tick), hash2(cell.yx + tick * 1.3)) * vec2(grid.x, grid.y * 0.86));
    vec2 f = fract(uv * grid);
    if (hash2(cell + tick * 2.1) > 0.5) f.x = 1.0 - f.x;
    if (hash2(cell + tick * 0.7) > 0.6) f = f.yx;
    return mix(uv, (other + f) / grid, on);
}
float carve(vec2 uv) { return texture2D(uScript, clamp(uv, 0.0, 1.0)).r; }
`,
    body: /* glsl */ `
{
    vec4 n0 = texture2D(uNoise, vFace.xy * 0.7);
    vec4 n1 = texture2D(uNoise, vFace.xy * 3.3);
    vec3 stone = mix(vec3(0.38, 0.29, 0.20), vec3(0.53, 0.42, 0.29), n0.r * 0.7 + n1.r * 0.35);
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec3 n = normalize(vWN);
    mN = normalize(n + (n1.y - 0.5) * 0.25 * vAcross + (n1.z - 0.5) * 0.25 * up);
    if (vFace.z > 0.5) {
        vec2 uv = vec2(vFace.x, (vFace.y - 0.02) / 0.91);
        vec2 s = shuffle(uv);
        vec2 e = vec2(1.6 / 1024.0, 1.6 / 1536.0);
        float inside = step(0.0, uv.y) * step(uv.y, 1.0);
        float h = carve(s) * inside;
        vec2 g = vec2(carve(s + vec2(e.x, 0.0)) - carve(s - vec2(e.x, 0.0)), carve(s + vec2(0.0, e.y)) - carve(s - vec2(0.0, e.y))) * inside;
        float sign2 = texture2D(uScript, clamp(s, 0.0, 1.0)).g * inside;
        mN = normalize(mN + (g.x * vAcross + g.y * up) * 2.6);
        // Краска держится в углублениях: синяя, красная, охра; ниже — золото и сажа
        vec2 cell = floor(uv * vec2(8.9, 12.0));
        float pick = hash2(cell);
        vec3 paint = uv.y > 0.55 ? (pick < 0.36 ? vec3(0.030, 0.150, 0.330) : pick < 0.68 ? vec3(0.40, 0.060, 0.030) : vec3(0.030, 0.235, 0.200)) : uv.y > 0.27 ? vec3(0.72, 0.46, 0.13) : vec3(0.075, 0.050, 0.035);
        float kept = smoothstep(0.78, 0.45, n1.r) * (1.0 - 0.75 * uFall) * (1.0 - 0.5 * uBabel);
        stone *= 1.0 - 0.40 * h;
        stone = mix(stone, paint, sign2 * kept * 0.85);
    }
    // Трещины от варварства
    float crack = abs(texture2D(uNoise, vFace.xy * 0.32 + 0.21).r - 0.5);
    stone = mix(stone, vec3(0.03, 0.024, 0.02), falloff(0.020, 0.004, crack) * uFall);
    stone = mix(stone, vec3(0.62, 0.43, 0.25), uSand * smoothstep(0.35, 0.8, n.y + n1.r * 0.3) * 0.8);
    diffuseColor.rgb = stone;
    mRough = 0.86;
}
`,
});

// ─── Нил ────────────────────────────────────────────────────────────────────

export const nileFragment = /* glsl */ `
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
${CAIRO_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return texture2D(uNoise, p * s + v * uTime).yz - 0.5; }
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float d = riverAt(p);
    float calm = falloff(520.0, 90.0, dist);
    // Ветер с севера рябит полосами, между ними гладь
    float gust = smoothstep(0.40, 0.66, texture2D(uNoise, vec2(p.x * 0.004, p.y * 0.016) + uTime * vec2(0.0016, 0.0022)).r);
    vec2 g = ripple(p, 0.017, vec2(0.006, 0.002)) * 0.05;
    g += ripple(p.yx, 0.061, vec2(0.004, -0.013)) * mix(0.05, 0.20, gust);
    g += ripple(p, 0.21, vec2(-0.045, 0.03)) * mix(0.05, 0.20, gust) * calm;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float F = 0.022 + 0.978 * pow(1.0 - max(dot(N, V), 0.02), 5.0) * 0.85;
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.01;
    vec3 refl = skyAt(normalize(R), 0.045);
    vec3 silt = mix(vec3(0.150, 0.150, 0.080), vec3(0.035, 0.085, 0.080), smoothstep(0.0, 30.0, d));
    silt = mix(silt, vec3(0.17, 0.13, 0.075), uDry * 0.7);
    vec3 body = silt * (uAmbient * 0.9 + uSunCol * 0.45);
    vec3 col = mix(body, refl, F);
    vec3 H = normalize(V + uSunDir);
    float nh = max(dot(N, H), 0.0);
    float glint = smoothstep(0.62, 0.86, texture2D(uNoise, p * 0.43 + uTime * vec2(0.05, 0.07)).r + (texture2D(uNoise, p.yx * 1.1 - uTime * 0.05).g - 0.5) * 0.7);
    col += uSunCol * (pow(nh, 150.0) * 0.6 + pow(nh, 14.0) * glint * 1.5 * calm * gust);
    col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, dist));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
}
`;

