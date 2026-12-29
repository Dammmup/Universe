import * as THREE from 'three';
import { GROUND, LAKE, LAND, METRO, POOL, ROAD, SUN } from '../dubaiForms';
import { noiseTexture } from '../noiseTexture';
import { WORLD, thingMaterial } from './street';

/**
 * Дубай в полдень: стекло, песок, вода, фонтан. Общие величины лежат в DUBAI;
 * даль отражается по контуру города (uSkyline), тени башен и газоны — на
 * карте земли (uLand).
 */
export const DUBAI = {
    uNoise: { value: null },
    uSkyline: { value: null },
    uLand: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(1.0, 0.94, 0.82) },
    uAmbient: { value: new THREE.Color(0.42, 0.52, 0.66) },
    uHorizon: { value: new THREE.Color('#c9dae4') },
    uZenith: { value: new THREE.Color('#3d7dc0') },
    /** Энергия кончилась: ни одного окна, фонтаны стоят. */
    uDark: { value: 0 },
    /** Жажда: вода уходит, трава желтеет, пальмы повисают. */
    uDry: { value: 0 },
    /** Равенство: башни ушли в землю, на пустырях поднялись дома. */
    uLevel: { value: 0 },
    /** Зной: марево и миражи на асфальте. */
    uHeat: { value: 0 },
    /** Сила фонтана. */
    uPlay: { value: 1 },
    uStorm: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

export const DUBAI_COMMON = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uSkyline;
uniform sampler2D uLand;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uDark;
uniform float uDry;
uniform float uLevel;
uniform float uHeat;
uniform float uPlay;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
/** Небо в направлении d. */
vec3 airAt(vec3 d) {
    vec3 c = mix(uHorizon, uZenith, pow(max(d.y, 0.0), 0.5));
    float s = max(dot(d, uSunDir), 0.0);
    return c + uSunCol * (pow(s, 24.0) * 0.35 + pow(s, 900.0) * 6.0);
}
/** Небо и контур города перед ним: как их видит стекло и вода. */
vec3 skyAt(vec3 d, float soft) {
    vec3 c = airAt(d);
    vec4 k = texture2D(uSkyline, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.5));
    float e = d.y / max(length(d.xz), 0.05);
    float tall = mix(k.a, min(k.a, 0.10), uLevel);
    vec3 town = mix(k.rgb * (uAmbient * 0.55 + uSunCol * 0.32 * (0.6 + 0.4 * d.x)), uHorizon, 0.30);
    return mix(c, town, smoothstep(soft, -soft, e - tall));
}
/** R — тени сейчас, G — тени ровного города, B — покрытие. */
vec3 landAt(vec2 p) { return texture2D(uLand, (p - vec2(${f2(LAND.x)}, ${f2(LAND.z)})) / ${f2(LAND.size)}).rgb; }
float coastAt(float z) { return -232.0 + 26.0 * sin(z * 0.0115 + 0.6) + 9.0 * sin(z * 0.031); }
float lakeAt(vec2 p) {
    vec2 q = (p - vec2(${f2(LAKE.x)}, ${f2(LAKE.z)})) / vec2(${f2(LAKE.a)}, ${f2(LAKE.b)});
    float t = atan(q.y, q.x);
    return (length(q) - 1.0 - 0.1 * sin(2.0 * t + 0.6) - 0.06 * sin(3.0 * t + 1.9)) * ${f2(LAKE.b)};
}
`;

/** MeshStandard с нашим цветом, нормалью, шероховатостью и свечением. */
function surface(options, { key, varyings = '', attributes = '', begin = '', pass = '', extra = '', body }) {
    DUBAI.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial(options);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, DUBAI);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float uLevel;\nvarying vec3 vW;\nvarying vec3 vWN;\n${attributes}\n${varyings}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${begin}`)
            .replace('#include <project_vertex>', `${WORLD}\nvWN = normal;\n${pass}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${DUBAI_COMMON}\n${extra}\nvarying vec3 vW;\nvarying vec3 vWN;\n${varyings}\nvec3 mGlow;\nvec3 mN;\nfloat mRough;\nfloat mSun;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nmGlow = vec3(0.0);\nmN = normalize(vWN);\nmRough = 0.9;\nmSun = 1.0;\n${body}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(mN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGlow;')
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= mSun;\nreflectedLight.directSpecular *= mSun;');
    };
    material.customProgramCacheKey = () => `dubai-${key}`;
    return material;
}

// ─── Город ──────────────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    vec3 n = normalize(vWN);
    vec3 ray = normalize(vW - cameraPosition);
    vec4 stain = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.4) * 0.018);
    vec3 wall = diffuseColor.rgb * (0.86 + 0.24 * stain.r);
    if (kind < 8.0) {
        vec2 p = vWall.xy;
        float villa = step(3.5, kind) * step(kind, 4.5);
        float steel = step(4.5, kind) * step(kind, 5.5);
        float bare = step(5.5, kind);
        float gold = step(2.5, kind) * step(kind, 3.5);
        float fins = step(1.5, kind) * step(kind, 2.5);
        float balcony = step(0.5, kind) * step(kind, 1.5);
        float curtain = step(kind, 0.5) + gold;
        // Этаж и шаг импостов: у гранёной стены шаг делит её нацело
        vec2 bay = vec2(villa > 0.5 ? 3.0 : fins > 0.5 ? 2.6 : balcony > 0.5 ? 4.2 : steel > 0.5 ? 1.7 : 3.0, villa > 0.5 ? 3.4 : 3.7);
        bay.x = vWall.z / max(1.0, floor(vWall.z / bay.x + 0.5));
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q);
        float farX = smoothstep(0.25, 0.9, fw.x);
        float farY = smoothstep(0.25, 0.9, fw.y);
        float h1 = hash2(id + seed * 1.37);
        float h2 = hash2(floor(q / vec2(2.0, 1.0)) + seed * 2.11);
        // Доля стекла в грани
        // Песчаный дом: простенки глухие, окна по одному и парами, резные эркеры; внизу лавки
        float shop = villa * step(q.y, 1.0);
        float column = hash1(id.x * 1.7 + seed * 0.61);
        float twin = villa * step(0.62, column) * step(column, 0.84) * (1.0 - shop);
        float oriel = villa * step(0.84, column) * (1.0 - shop) * step(1.5, q.y);
        float blind = villa * step(column, 0.20) * (1.0 - shop);
        vec2 lo = villa > 0.5 ? mix(vec2(0.36, 0.30), vec2(0.20, 0.0), shop) : fins > 0.5 ? vec2(0.26, 0.10) : balcony > 0.5 ? vec2(0.05, 0.30) : steel > 0.5 ? vec2(0.16, 0.16) : vec2(0.035, 0.17);
        vec2 hi = villa > 0.5 ? mix(vec2(0.64, 0.74), vec2(0.80, 0.80), shop) : fins > 0.5 ? vec2(0.74, 1.0) : balcony > 0.5 ? vec2(0.95, 0.93) : vec2(1.0) - vec2(lo.x, 0.0);
        // У половины балконных башен лоджии идут лентой: стена только у каждой третьей оси
        if (balcony > 0.5 && fract(seed * 0.31) > 0.45) { float axis = mod(id.x, 3.0); if (axis > 0.5) lo.x = -0.6; if (axis < 1.5) hi.x = 1.6; }
        vec2 in2 = smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
        float glass = mix(in2.x, min(hi.x, 1.0) - max(lo.x, 0.0), farX) * mix(in2.y, hi.y - lo.y, farY);
        if (bare > 0.5) glass = 0.0;
        if (twin > 0.5) { float g = abs(f.x - 0.5); glass = mix(smoothstep(0.07 - fw.x, 0.07 + fw.x, g) * (1.0 - smoothstep(0.22 - fw.x, 0.22 + fw.x, g)), 0.30, farX) * mix(in2.y, 0.44, farY); }
        glass *= 1.0 - blind;
        // Высокие этажи без окон: техника и пояса жёсткости
        float belt = steel * step(0.93, fract(p.y / 46.0 + 0.1));
        glass *= 1.0 - belt;

        // Стекло: у каждой панели свой крошечный наклон, поэтому город в нём ломается
        vec3 warp = (vec3(h1, hash2(id.yx + seed), h2) - 0.5) * mix(0.030, 0.006, max(farX, farY));
        warp += (texture2D(uNoise, p * 0.021 + seed * 0.13).yzx - 0.5) * 0.05;
        vec3 R = reflect(ray, normalize(n + warp));
        float NV = clamp(-dot(ray, n), 0.0, 1.0);
        float F = mix(0.62, 0.24, balcony + villa + fins) * (0.90 + 0.16 * h2 * (1.0 - farY)) + 0.36 * pow(1.0 - NV, 3.0);
        vec3 mirror = min(skyAt(normalize(R), 0.03), vec3(2.2));
        mirror *= R.y < 0.0 ? 0.55 : 1.0;
        vec3 tint = gold > 0.5 ? vec3(1.0, 0.70, 0.32) : mix(vec3(0.80, 0.94, 1.06), diffuseColor.rgb * 1.7, 0.45);
        // За стеклом сумрак комнат и редкие шторы
        vec3 inside = mix(vec3(0.030, 0.045, 0.055), vec3(0.20, 0.19, 0.16), mix(step(0.78, h1) * 0.55, 0.12, max(farX, farY))) * (uAmbient + uSunCol * 0.5);
        vec3 pane = mix(inside, mirror * tint, F);
        // Солнце на фасаде прямо в зрителя — вспышка одной панели
        pane += uSunCol * pow(max(dot(normalize(R), uSunDir), 0.0), 1200.0) * 9.0 * (1.0 - farX);

        if (balcony > 0.5) {
            // Лоджии: плита, тень под ней, стеклянные перила
            float slab = 1.0 - smoothstep(0.10 - fw.y, 0.10 + fw.y, f.y);
            float rail = within(f.y, 0.10, 0.34, fw.y);
            float shade = within(f.y, 0.62, 1.0, fw.y) * 0.62;
            float col = 1.0 - in2.x;
            wall *= mix(1.0 - shade * (1.0 - slab) * (1.0 - col), 0.80, farY);
            pane *= mix(1.0 - shade, 0.72, farY);
            pane = mix(pane, mix(vec3(0.16, 0.24, 0.26) * (uAmbient + uSunCol * 0.4), mirror, 0.22), rail * (1.0 - farY) * in2.x);
            glass = max(glass, rail * in2.x * (1.0 - farY));
        } else if (fins > 0.5) {
            float edge = (f.x - 0.5) * 2.0;
            // Пилоны идут сплошь, перемычка между окнами темнее и глубже; каждые девять этажей — пояс жалюзи
            float bayIn = mix(in2.x, 0.48, farX);
            float louvre = step(0.90, fract((q.y + 1.0) / 10.0)) * step(2.0, q.y);
            wall *= mix(1.0, 0.80, step(0.0, edge) * (1.0 - farX));
            wall *= mix(1.0, 0.42 + 0.10 * h2, bayIn);
            wall *= 1.0 - louvre * bayIn * 0.45 * step(0.5, fract(p.y * 2.2) + farY);
            glass *= 1.0 - louvre;
            pane *= mix(1.0 - 0.45 * smoothstep(0.55, 0.30, f.x), 0.85, farX);
            // Продухи ветролова и барабана мечети — без стекла, внутри темно
            pane *= vWall.w < 20.0 ? 0.22 : 1.0;
        } else if (villa > 0.5) {
            // Арка, светлый наличник, тень под карнизом и подоконником
            float mid = twin > 0.5 ? abs(abs(f.x - 0.5) - 0.145) * 1.9 : abs(f.x - 0.5);
            float arch = smoothstep(0.0, 0.05, f.y - hi.y + 0.02 + pow(mid * 3.4, 2.0) * 0.16);
            float nearby = (1.0 - farY) * (1.0 - farX);
            glass *= 1.0 - arch * nearby;
            vec2 rim = smoothstep(lo - 0.07 - fw, lo - 0.07 + fw, f) * (1.0 - smoothstep(hi + 0.07 - fw, hi + 0.07 + fw, f));
            float trim = rim.x * rim.y * (1.0 - glass) * (1.0 - blind) * (1.0 - twin) * nearby;
            wall *= 1.0 + 0.16 * trim;
            wall *= 1.0 - 0.32 * within(f.y, lo.y - 0.13, lo.y - 0.07, fw.y) * rim.x * (1.0 - shop) * (1.0 - blind) * nearby;
            // В проёме тень от верхнего и левого откоса, решётка из дерева
            pane *= mix(0.42 + 0.58 * smoothstep(hi.y - 0.02, hi.y - 0.22, f.y) * smoothstep(lo.x, lo.x + 0.10, f.x), 0.7, max(farX, farY));
            vec2 lattice = abs(fract(p * 4.6) - 0.5);
            float wood = max(oriel * rim.x * within(f.y, 0.14, 0.90, fw.y), step(0.55, h1) * in2.x * in2.y * (1.0 - arch) * (1.0 - shop) * (1.0 - blind) * (1.0 - twin) * step(f.y, 0.52));
            float open = smoothstep(0.30, 0.36, max(lattice.x, lattice.y)) * falloff(0.10, 0.04, fw.x);
            wall = mix(wall, vec3(0.24, 0.13, 0.065) * (0.55 + 0.6 * open), wood);
            wall *= 1.0 - 0.45 * oriel * rim.x * within(f.y, 0.02, 0.14, fw.y) * nearby;
            glass *= 1.0 - wood;
            // Навес лавки: полосатая ткань
            float awning = shop * within(f.y, 0.62, 0.84, fw.y) * within(f.x, 0.12, 0.88, fw.x) * step(0.35, column) * nearby;
            vec3 cloth = mix(column < 0.6 ? vec3(0.62, 0.16, 0.10) : column < 0.8 ? vec3(0.10, 0.34, 0.36) : vec3(0.72, 0.50, 0.18), vec3(0.86, 0.80, 0.68), step(0.5, fract(f.x * 6.0)));
            wall = mix(wall, cloth, awning);
            glass *= 1.0 - awning;
            // Карниз, подтёки от него, стёртая штукатурка у земли
            float top = vWall.w - p.y;
            wall *= 1.0 - 0.28 * within(top, 1.95, 2.35, 0.1) + 0.10 * step(top, 1.95);
            wall *= 1.0 - 0.16 * smoothstep(0.50, 0.80, stain.b) * falloff(7.0, 1.5, top) - 0.14 * falloff(1.6, 0.2, p.y) * stain.g;
        } else if (bare > 0.5) {
            float slab = 1.0 - smoothstep(0.14 - fw.y, 0.14 + fw.y, f.y);
            float col = 1.0 - within(f.x, 0.12, 0.88, fw.x);
            float hole = (1.0 - slab) * (1.0 - col);
            wall *= mix(mix(1.0, 0.16 + 0.12 * h2, hole), 0.45, max(farX, farY));
            // Строительная сетка на нижних этажах
            float net = step(hash1(floor(p.x / 9.0) + seed), 0.45) * step(p.y, vWall.w * 0.7);
            wall = mix(wall, vec3(0.10, 0.30, 0.22) * (0.7 + 0.5 * stain.g), net * 0.75);
        } else if (steel > 0.5) {
            // Рёбра из нержавейки ловят небо по-своему
            wall = mix(vec3(0.42, 0.46, 0.49), airAt(normalize(R + vec3(0.0, 0.35, 0.0))), 0.45) * mix(1.0, 0.45, belt);
        } else wall = mix(diffuseColor.rgb * 0.30, vec3(0.30, 0.33, 0.35), 0.4) * (gold > 0.5 ? vec3(1.3, 0.95, 0.5) : vec3(1.0));

        // У самой земли темнее: соседи закрывают небо
        float foot = 0.62 + 0.38 * smoothstep(0.0, 26.0, vW.y - ${f2(GROUND)});
        diffuseColor.rgb = max(wall * (1.0 - glass) * foot, vec3(0.001));
        mGlow = pane * glass * foot;
        mRough = mix(0.88, 0.42, steel);
        mN = n;
        // Песок на подоконниках, когда за городом перестали следить
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.48, 0.32) * (1.0 - glass), uDry * 0.25);
    } else {
        // Крыши: гравий, вентиляция, следы луж
        vec2 r = vWall.xy;
        float box = step(0.80, hash2(floor(r * 0.42) + seed)) * step(0.5, n.y);
        diffuseColor.rgb = wall * mix(0.74, 0.50, box) * (0.8 + 0.4 * texture2D(uNoise, r * 0.05).r);
    }
}
`;

export function createCityMaterial() {
    const material = surface({ vertexColors: true, metalness: 0 }, {
        key: 'city',
        attributes: 'attribute vec4 aWall;\nattribute vec3 aStyle;',
        varyings: 'varying vec4 vWall;\nvarying vec3 vStyle;',
        // Башни уходят вниз, дома поднимаются — каждый в свой черёд
        begin: 'float turnOf = smoothstep(0.0, 0.7, uLevel * 1.3 - fract(aStyle.y * 0.137) * 0.3);\ntransformed.y += aStyle.z * turnOf;',
        pass: 'vWall = aWall;\nvStyle = aStyle;',
        body: FACADE,
    });
    return material;
}

export const createThingMaterial = (options = {}) => thingMaterial({ key: 'dubai', env: DUBAI, common: DUBAI_COMMON, dark: 'uDark', ...options });

// ─── Земля ──────────────────────────────────────────────────────────────────

const [ROAD0, ROAD1] = [ROAD.left, ROAD.right];
/** shore — полоса у самой воды: кромку режет шейдер. Остальная земля без discard, и закрытое домами не считается. */
const lands = (shore) => /* glsl */ `
{
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.6 + 0.01;
    vec4 n0 = texture2D(uNoise, p * 0.0043);
    vec4 n1 = texture2D(uNoise, p.yx * 0.031);
    vec4 n2 = texture2D(uNoise, p * 0.21);
    vec3 land = landAt(p + (n1.yz - 0.5) * 3.0);
    float lake = lakeAt(p);
    float shore = p.x - coastAt(p.y);
    bool pit = vW.y < ${f2(GROUND - 1)};
    ${shore ? 'if (!pit && (lake < 0.0 || shore < 0.0)) discard;' : ''}
    vec3 sand = mix(vec3(0.70, 0.52, 0.33), vec3(0.80, 0.64, 0.44), n0.r * 0.7 + n1.r * 0.4) * (0.92 + 0.16 * n2.r);
    float city = 1.0 - smoothstep(300.0, 340.0, p.x + (n0.g - 0.5) * 50.0);
    city *= smoothstep(-1010.0, -960.0, p.y);
    // Между домами — плиты и пыль, улицы сеткой
    vec3 plot = mix(vec3(0.60, 0.51, 0.39), vec3(0.66, 0.58, 0.47), n1.r) * (0.9 + 0.2 * n2.r);
    vec2 street = abs(fract((p - vec2(-15.0, 0.0)) / vec2(60.0, 60.0)) - 0.5) * 60.0;
    float lane = max(1.0 - smoothstep(3.4 - w, 3.4 + w, street.x), 1.0 - smoothstep(3.4 - w, 3.4 + w, street.y));
    // Парк от террасы до воды: улицы сюда не заходят
    float park = within(p.x, -122.0, 97.0, 3.0) * within(p.y, -182.0, -40.0, 3.0);
    lane *= city * step(24.0, lake) * step(40.0, shore) * (1.0 - park);
    vec3 tar = vec3(0.145, 0.143, 0.142) * (0.85 + 0.3 * n1.g);
    vec3 base = mix(sand, plot, city * 0.8);
    base = mix(base, vec3(0.70, 0.63, 0.53) * (0.88 + 0.2 * n2.r), smoothstep(0.30, 0.50, land.b));
    vec3 grass = mix(vec3(0.115, 0.215, 0.050), vec3(0.200, 0.310, 0.080), n1.r) * (0.75 + 0.5 * n2.r);
    grass = mix(grass, mix(vec3(0.46, 0.36, 0.17), vec3(0.56, 0.42, 0.24), n1.g), smoothstep(0.1, 0.8, uDry + (n1.b - 0.5) * 0.4));
    float green = max(smoothstep(0.62, 0.86, land.b) * step(9.5, lake), park * step(9.5, lake));
    vec2 tuft = vec2(0.0);
    vec2 gx = dFdx(p);
    vec2 gy = dFdy(p);
    if (green > 0.01) {
        // Дорожки: две кольцом вокруг озера и несколько поперёк, все плавно гнутся
        float r0 = abs(lake - 25.0 - 4.0 * sin(p.x * 0.047));
        float r1 = abs(lake - 47.0 - 6.0 * sin(p.x * 0.031 + 2.0));
        float r2 = abs(fract((p.x + 10.0 * sin(p.y * 0.045 + 1.0)) / 52.0) - 0.5) * 52.0;
        float trail = min(min(r0 - 1.9, r1 - 1.6), max(r2 - 1.7, 9.0 - lake));
        // Газон: полосы косилки, проплешины, у дорожек — клумбы и стриженая изгородь
        grass *= 0.94 + 0.12 * smoothstep(-0.3, 0.3, sin(lake * 1.25)) * falloff(0.9, 0.3, w);
        vec4 leaf = textureGrad(uNoise, p * 0.41, gx * 0.41, gy * 0.41);
        float bed = within(trail, 0.25, 2.1 + n1.g * 1.6, w) * step(0.40, n0.b + n1.r * 0.25) * (1.0 - uDry);
        float kindOf = hash2(floor(p / 9.0));
        vec3 petal = kindOf < 0.4 ? vec3(0.66, 0.07, 0.30) : kindOf < 0.7 ? vec3(0.86, 0.80, 0.72) : vec3(0.88, 0.36, 0.07);
        vec3 bush = mix(vec3(0.035, 0.085, 0.022), vec3(0.090, 0.170, 0.045), leaf.g);
        grass = mix(grass, mix(bush, petal, smoothstep(0.50, 0.62, n2.b) * 0.85), bed);
        float hedge = within(lake, 9.5, 11.2, w) * (1.0 - within(r2, -1.0, 1.7, w));
        grass = mix(grass, mix(bush, vec3(0.34, 0.27, 0.15), uDry * 0.8), hedge);
        tuft = (leaf.xz - 0.5) * (0.25 + 1.3 * max(bed, hedge)) * falloff(0.8, 0.2, w) * green;
        float slabs = smoothstep(0.42, 0.48, max(abs(fract(p.x / 1.6) - 0.5), abs(fract(p.y / 1.6) - 0.5))) * falloff(0.5, 0.15, w);
        vec3 paved = mix(vec3(0.74, 0.66, 0.54), vec3(0.67, 0.56, 0.43), n1.b) * (0.90 + 0.18 * n2.r) * (1.0 - 0.22 * slabs);
        base = mix(base, mix(grass, paved, 1.0 - smoothstep(-w, w, trail)), green);
    }
    base = mix(base, tar, lane);
    // Пляж и мокрый песок у моря
    base = mix(base, vec3(0.86, 0.76, 0.58) * (0.92 + 0.12 * n2.r), falloff(38.0, 26.0, shore));
    base = mix(base, vec3(0.52, 0.42, 0.29), falloff(5.0, 1.0, shore));
    // Набережная: светлые плиты кольцами вокруг воды
    float walk = within(lake, 0.0, 9.5, w);
    float ringed = step(0.5, fract(lake / 2.4)) * (1.0 - smoothstep(0.8, 2.4, w * 2.0));
    base = mix(base, mix(vec3(0.76, 0.69, 0.58), vec3(0.62, 0.53, 0.42), ringed * 0.6) * (0.92 + 0.14 * n2.r), walk);

    // Шоссе: восемь полос, разметка, стёртая колея
    float a0 = within(p.x, ${f2(ROAD0[0] - 1.2)}, ${f2(ROAD0[1] + 1.2)}, w);
    float a1 = within(p.x, ${f2(ROAD1[0] - 1.2)}, ${f2(ROAD1[1] + 1.2)}, w);
    float road = max(a0, a1);
    float x = a0 > a1 ? p.x - ${f2(ROAD0[0])} : p.x - ${f2(ROAD1[0])};
    vec3 deck = vec3(0.165, 0.162, 0.160) * (0.85 + 0.3 * n1.r) * (0.92 + 0.16 * n2.r);
    float cellX = fract(x / 3.7);
    deck *= 1.0 - 0.14 * within(cellX, 0.22, 0.34, 0.05) - 0.14 * within(cellX, 0.66, 0.78, 0.05);
    float line = within(cellX * 3.7, -0.1, 0.10, w) + within(cellX * 3.7, 3.60, 3.8, w);
    float dash = step(fract(p.y / 12.0), 0.38);
    float side = step(x, 0.5) + step(14.4, x);
    float paint = min(line * max(dash, side), 1.0) * step(-0.3, x) * step(x, 15.2);
    paint *= 1.0 / (1.0 + max(w - 0.12, 0.0) * 5.0);
    deck = mix(deck, vec3(0.74, 0.72, 0.66), paint);
    // Песок наносит на обочину; когда город в беде, его никто не метёт
    float drift = smoothstep(0.60, 0.80, n1.r * 0.6 + n0.b * 0.5 + max(uDry, uDark) * 0.13);
    deck = mix(deck, sand, drift * 0.7);
    base = mix(base, deck, road);
    // Полоса между сторонами: пальмы и цветы
    float strip = within(p.x, ${f2(ROAD0[1] + 1.2)}, ${f2(ROAD1[0] - 1.2)}, w) + within(p.x, ${f2(ROAD1[1] + 1.2)}, ${f2(ROAD1[1] + 9)}, w) + within(p.x, ${f2(METRO.x + 6)}, ${f2(ROAD0[0] - 1.2)}, w);
    vec3 bloom = mix(grass, vec3(0.62, 0.12, 0.26), step(0.62, n2.r) * (1.0 - uDry) * 0.8);
    base = mix(base, bloom, min(strip, 1.0) * step(-700.0, p.y));

    // Дюны: рябь поперёк ветра
    float dune = smoothstep(0.4, 6.0, vW.y - ${f2(GROUND)});
    base = mix(base, sand * vec3(1.02, 0.96, 0.88), dune);
    vec2 rip = (n2.yz - 0.5) * 0.5 * falloff(420.0, 80.0, dist) * (1.0 - road);
    mN = normalize(mN - vec3(rip.x + tuft.x, 0.0, rip.y + tuft.y));

    if (pit) {
        // Дно: голубая плитка под водой, без воды — ил в трещинах
        vec2 c = p * 0.42 + (n1.yz - 0.5) * 0.7;
        vec2 cell = floor(c);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            vec2 g = vec2(i, j);
            float d = length(g + vec2(hash2(cell + g), hash2(cell + g + 9.0)) - fract(c));
            if (d < d1) { d2 = d1; d1 = d; } else d2 = min(d2, d);
        }
        float crack = falloff(0.10, 0.02, d2 - d1) * (1.0 - smoothstep(0.4, 1.4, w));
        vec3 mud = mix(vec3(0.50, 0.40, 0.28), vec3(0.62, 0.52, 0.38), n1.r) * (0.85 + 0.25 * hash2(cell));
        float puddle = smoothstep(0.60, 0.66, n0.r * 0.55 + n1.r * 0.45) * falloff(-14.0, -34.0, lake);
        base = mix(mud * (1.0 - 0.62 * crack), vec3(0.16, 0.13, 0.09), puddle * 0.8);
    }
    diffuseColor.rgb = base;
    mRough = mix(0.95, 0.72, road);

    // Тени башен: сейчас и когда все дома станут вровень
    float dark = mix(land.r, land.g, smoothstep(0.2, 0.9, uLevel));
    float metro = within(p.x + ${f2(SUN[0] / SUN[1])} * ${f2(METRO.y - GROUND)}, ${f2(METRO.x - 4.2)}, ${f2(METRO.x + 4.2)}, 0.5);
    mSun = 1.0 - max(dark, metro * 0.95);
    // Мираж: над раскалённым асфальтом нижнее небо вместо дороги
    vec3 V = toCam / dist;
    float graze = falloff(0.155, 0.05, V.y) * uHeat * max(road, lane * 0.6);
    float wave = 0.65 + 0.35 * sin(p.y * 0.11 + n1.r * 9.0 + uTime * 1.7);
    vec3 up = airAt(normalize(vec3(-V.x, 0.06, -V.z)));
    diffuseColor.rgb *= 1.0 - graze * wave;
    mGlow = up * graze * wave * 0.9;
}
`;
export const createLandMaterial = (shore = false) => surface({ metalness: 0 }, { key: `land-${shore}`, body: lands(shore) });

// ─── Терраса ────────────────────────────────────────────────────────────────

/** Сеть бликов на дне: свет, собранный рябью. */
const CAUSTIC = /* glsl */ `
float causticAt(vec2 p) {
    float a = texture2D(uNoise, p * 0.115 + uTime * vec2(0.012, 0.009)).r;
    float b = texture2D(uNoise, p.yx * 0.139 - uTime * vec2(0.010, 0.014)).r;
    float v = 1.0 - abs(a - b) * 9.0;
    return pow(max(v, 0.0), 2.6);
}
/** Мозаика бассейна: квадратики от лазури до бирюзы. */
vec3 mosaic(vec2 q, float w) {
    vec2 g = q / 0.24;
    vec2 cell = floor(g);
    float seen = 1.0 - smoothstep(0.35, 1.1, w / 0.24);
    vec3 c = mix(vec3(0.10, 0.42, 0.52), vec3(0.24, 0.66, 0.70), mix(0.5, hash2(cell), seen));
    c = mix(c, vec3(0.80, 0.90, 0.86), step(0.93, hash2(cell + 3.0)) * seen);
    vec2 e = abs(fract(g) - 0.5);
    return mix(c, vec3(0.62, 0.78, 0.78), smoothstep(0.43, 0.47, max(e.x, e.y)) * seen * 0.6);
}
`;
const DECKS = /* glsl */ `
{
    vec2 p = vW.xz;
    float w = max(length(fwidth(vW)) * 0.6, 0.002);
    vec4 n1 = texture2D(uNoise, p * 0.11);
    vec4 n2 = texture2D(uNoise, p.yx * 0.9);
    bool bowl = vW.y < -0.02 && vW.z > ${f2(POOL.z0 - 0.01)};
    if (bowl) {
        vec2 q = abs(mN.y) > 0.5 ? p : abs(mN.x) > 0.5 ? vW.zy : vW.xy;
        vec3 c = mosaic(q, w);
        // Без воды: пыль, потёки, песок в углах
        float dirt = smoothstep(0.35, 0.75, n1.r + (n2.r - 0.5) * 0.3 + (1.0 - abs(mN.y)) * 0.1);
        vec3 dust = vec3(0.66, 0.54, 0.38) * (0.8 + 0.4 * n2.r);
        diffuseColor.rgb = mix(c, mix(c * 0.8, dust, 0.35 + 0.6 * dirt), uDry);
    } else {
        // Травертин: плиты вразбежку, поры, прожилки
        vec2 size = vec2(1.2, 0.6);
        vec2 g = p / size;
        g.x += step(1.0, mod(g.y, 2.0)) * 0.5;
        vec2 cell = floor(g);
        vec2 e = (0.5 - abs(fract(g) - 0.5)) * size;
        float seam = 1.0 - smoothstep(0.006, 0.006 + w * 1.5, min(e.x, e.y));
        float vein = texture2D(uNoise, p * vec2(0.18, 1.5) + hash2(cell) * 7.0).r;
        vec3 stone = mix(vec3(0.50, 0.42, 0.32), vec3(0.62, 0.54, 0.43), vein) * (0.92 + 0.14 * hash2(cell));
        stone *= 1.0 - 0.28 * smoothstep(0.72, 0.80, texture2D(uNoise, p * vec2(1.1, 4.3)).r) * falloff(0.05, 0.015, w);
        stone *= 1.0 - 0.45 * seam;
        // Мокрые следы у воды
        float edge = max(max(${f2(POOL.x0)} - p.x, p.x - ${f2(POOL.x1)}), p.y - ${f2(POOL.z1)});
        float wet = smoothstep(0.56, 0.60, n1.r + falloff(1.5, 0.2, edge) * 0.17) * falloff(2.2, 0.6, edge) * (1.0 - uDry) * (1.0 - uHeat);
        diffuseColor.rgb = stone * mix(1.0, 0.55, wet);
        mRough = mix(0.62, 0.12, wet);
        float grit = max(uDry, uDark) * smoothstep(0.5, 0.75, n1.r + (n2.r - 0.5) * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.57, 0.37), grit * 0.75);
        vec3 V = normalize(cameraPosition - vW);
        float F = 0.04 + 0.5 * pow(1.0 - max(V.y, 0.0), 5.0);
        mGlow = airAt(reflect(-V, vec3(0.0, 1.0, 0.0))) * F * mix(0.22, 0.9, wet) * (1.0 - grit) * step(0.5, mN.y);
    }
}
`;
export const createDeckMaterial = () => surface({ metalness: 0 }, { key: 'deck', extra: CAUSTIC, body: DECKS });

/** Стекло перил: почти невидимо, пока не поймает небо. */
export function createRailMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: DUBAI,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: 'varying vec3 vW;\nvoid main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
            ${DUBAI_COMMON}
            varying vec3 vW;
            void main() {
                vec3 V = normalize(cameraPosition - vW);
                float F = 0.06 + 0.7 * pow(1.0 - abs(V.z), 4.0);
                float seam = 1.0 - smoothstep(0.0, 0.03, abs(fract(vW.x / 2.2) - 0.5) * 2.2);
                gl_FragColor = vec4(min(airAt(normalize(vec3(-V.x, 0.35, V.z))), vec3(1.4)) + 0.04, F * 0.7 + 0.05 + seam * 0.25);
                #include <colorspace_fragment>
            }`,
    });
}

// ─── Вода ───────────────────────────────────────────────────────────────────

const WATER_HEAD = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uFog;
uniform vec2 uFogRange;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${DUBAI_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return texture2D(uNoise, p * s + v * uTime).yz - 0.5; }
`;

/** Бассейн: сквозь рябь видна мозаика, за кромкой сразу город. */
export const poolFragment = /* glsl */ `
${WATER_HEAD}
${CAUSTIC}
void main() {
    vec2 p = vW.xz;
    vec3 V = normalize(cameraPosition - vW);
    vec2 g = ripple(p, 0.11, vec2(0.010, 0.014)) * 0.085 + ripple(p.yx, 0.34, vec2(-0.022, 0.017)) * 0.055 + ripple(p, 1.05, vec2(0.05, 0.04)) * 0.022;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    // Луч в воде до дна или стенки
    vec3 D = refract(-V, N, 0.752);
    float deep = vW.y + ${f2(POOL.deep)};
    vec3 hit = vec3((D.x > 0.0 ? ${f2(POOL.x1)} - p.x : ${f2(POOL.x0)} - p.x) / D.x, deep / -D.y, (D.z > 0.0 ? ${f2(POOL.z1)} - p.y : ${f2(POOL.z0)} - p.y) / D.z);
    float t = min(hit.x, min(hit.y, hit.z));
    vec3 at = vW + D * t;
    float w = max(length(fwidth(p)) * 0.8, 0.004) * 1.4;
    vec2 q = t == hit.y ? at.xz : t == hit.x ? at.zy : at.xy;
    vec3 tile = mosaic(q, w);
    float web = causticAt(at.xz + at.y * 0.6);
    vec3 light = uAmbient * 0.75 + uSunCol * (0.85 + 1.5 * web) * (1.0 - 0.72 * uDark);
    float path = t + max(-at.y, 0.0) * 0.6;
    vec3 body = tile * light * exp(-path * vec3(0.30, 0.055, 0.045));
    body += vec3(0.010, 0.085, 0.100) * (uAmbient + uSunCol) * (1.0 - exp(-path * 0.35));
    float F = 0.025 + 0.975 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    F = min(F * 2.0, 1.0);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.01;
    vec3 refl = skyAt(normalize(R), 0.03);
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.35, -N.z * 0.55);
        refl = min(textureLod(tDiffuse, clamp(uv, 0.002, 0.998), 0.7).rgb, vec3(4.0));
    #endif
    vec3 col = mix(body, refl, F);
    vec3 H = normalize(V + uSunDir);
    col += uSunCol * pow(max(dot(N, H), 0.0), 900.0) * 5.0;
    // Кромка перелива: тонкая светлая плёнка
    float lip = falloff(0.20, 0.05, p.y - ${f2(POOL.z0 - 0.02)});
    col = mix(col, airAt(vec3(0.0, 0.5, -0.86)) * 0.8 + uSunCol * 0.10, lip * 0.55);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
}
`;

/** Озеро и море: бирюза на мели, синева на глубине, тени башен на воде. */
export const seaFragment = /* glsl */ `
${WATER_HEAD}
uniform float uSea;
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float shore = coastAt(p.y) - p.x;
    float calm = falloff(520.0, 90.0, dist);
    float gust = smoothstep(0.35, 0.65, texture2D(uNoise, p * 0.0031 + uTime * 0.0013).r);
    vec2 g = ripple(p, 0.016, vec2(0.005, 0.007)) * mix(0.06, 0.16, uSea);
    g += ripple(p.yx, 0.055, vec2(-0.014, 0.012)) * mix(0.10, 0.17, uSea) * mix(0.5, 1.0, gust);
    g += ripple(p, 0.19, vec2(0.035, 0.05)) * 0.13 * calm;
    // Струи падают обратно: у фонтана вода рваная
    float boil = 0.0;
    if (uSea < 0.5) {
        float u = clamp((p.x - ${f2(LAKE.x)}) / 74.0, -1.0, 1.0);
        float line = ${f2(LAKE.z + 16)} - 30.0 * cos(u * 2.3);
        boil = falloff(9.0, 1.5, abs(p.y - line)) * step(abs(p.x - ${f2(LAKE.x)}), 78.0) * uPlay;
        boil = max(boil, falloff(15.0, 6.0, length(p - vec2(${f2(LAKE.x)}, ${f2(LAKE.z + 4)}))) * uPlay);
        g += ripple(p, 0.5, vec2(0.3, -0.24)) * 0.5 * boil;
    }
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float F = 0.022 + 0.978 * pow(1.0 - max(dot(N, V), 0.02), 5.0) * 0.8;
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.01;
    vec3 refl = uSea > 0.5 ? airAt(normalize(R)) : skyAt(normalize(R), 0.05);
    vec3 land = landAt(p);
    float sun = 1.0 - mix(land.r, land.g, smoothstep(0.2, 0.9, uLevel)) * (1.0 - uSea);
    vec3 shoal = vec3(0.060, 0.400, 0.430);
    vec3 deep = mix(vec3(0.014, 0.175, 0.235), vec3(0.008, 0.105, 0.205), uSea);
    float depth = uSea > 0.5 ? 1.0 - exp(-max(shore, 0.0) / 95.0) : smoothstep(0.0, 26.0, -lakeAt(p));
    depth = clamp(depth + (texture2D(uNoise, p * 0.007).r - 0.5) * 0.35, 0.0, 1.0);
    vec3 body = mix(shoal, deep, depth) * (uAmbient * 0.8 + uSunCol * (0.25 + 0.85 * sun));
    vec3 col = mix(body, refl, F);
    vec3 H = normalize(V + uSunDir);
    float nh = max(dot(N, H), 0.0);
    float glint = smoothstep(0.66, 0.90, texture2D(uNoise, p * 0.47 + uTime * vec2(0.05, 0.08)).r + (texture2D(uNoise, p.yx * 1.3 - uTime * 0.05).g - 0.5) * 0.7);
    col += uSunCol * (pow(nh, 220.0) * 0.8 + pow(nh, 22.0) * glint * 2.2 * calm) * sun;
    // Пена: прибой у пляжа и кипящая вода под струями
    float foam = uSea > 0.5 ? smoothstep(0.55, 0.75, sin(shore * 0.55 + uTime * 0.7 + texture2D(uNoise, p * 0.02).r * 7.0) * 0.5 + 0.5) * falloff(16.0, 1.0, shore) : boil * smoothstep(0.38, 0.66, texture2D(uNoise, p * 0.23 + uTime * vec2(0.05, -0.07)).r);
    col = mix(col, (uAmbient * 0.7 + uSunCol * 0.75 * sun), foam * 0.75);
    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Фонтан ─────────────────────────────────────────────────────────────────

/**
 * Струи: лента от сопла вверх, повёрнутая к зрителю. Высоту пишет «партитура»
 * — волна, поклон, залп. flip — отражение: точка под водой переносится вдоль
 * взгляда на гладь озера, поэтому второй проход камеры не нужен.
 */
export function createJetMaterial(flip) {
    return new THREE.ShaderMaterial({
        uniforms: { ...DUBAI, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
            attribute vec4 aJet;
            uniform float uTime;
            uniform float uPlay;
            varying vec2 vUv;
            varying float vTall;
            varying float vSeed;
            varying float vFar;
            varying vec3 vW;
            void main() {
                float u = aJet.z;
                float t = uTime;
                float act = fract(t / 36.0) * 3.0;
                float wave = 0.5 + 0.5 * sin(u * 12.566 - t * 1.3);
                float bow = 0.5 + 0.5 * sin(t * 0.9 + abs(u - 0.5) * 9.0);
                float beat = fract(t * 0.22 - abs(u - 0.5) * 0.35);
                float salvo = smoothstep(0.0, 0.18, beat) * (1.0 - smoothstep(0.35, 0.95, beat));
                float k = act < 1.0 ? mix(wave, bow, smoothstep(0.8, 1.0, act)) : act < 2.0 ? mix(bow, salvo, smoothstep(1.8, 2.0, act)) : mix(salvo, wave, smoothstep(2.8, 3.0, act));
                float tall = aJet.w < 0.5 ? mix(8.0, 27.0, k) : aJet.w < 1.5 ? mix(5.0, 17.0, 1.0 - k) : mix(20.0, 50.0, smoothstep(0.35, 1.0, k));
                tall = max(tall * uPlay, 0.01);
                float s = position.y;
                vec2 lean = aJet.w < 0.5 ? vec2(sin(t * 0.8 + u * 6.283), cos(t * 0.6)) * 0.16 : aJet.w < 1.5 ? vec2(cos(u * 6.283), sin(u * 6.283)) * 0.30 : vec2(0.0);
                vec3 at = vec3(aJet.x, ${f2(GROUND - 0.5)} + tall * s, aJet.y);
                at.xz += (lean + vec2(0.05, -0.04)) * tall * s * s;
                vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - at));
                at += side * position.x * (0.42 + tall * 0.085 * pow(s, 1.3));
                ${flip ? `float mirrorY = 2.0 * ${f2(GROUND - 0.5)} - at.y;
                vec3 under = vec3(at.x, mirrorY, at.z);
                float reach = (${f2(GROUND - 0.42)} - cameraPosition.y) / (under.y - cameraPosition.y);
                at = cameraPosition + (under - cameraPosition) * reach;` : ''}
                vUv = vec2(position.x, s);
                vTall = tall;
                vSeed = fract(u * 61.7 + aJet.w * 0.37 + aJet.x * 0.013);
                vW = at;
                vec4 mv = viewMatrix * vec4(at, 1.0);
                vFar = -mv.z;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uFog;
            uniform vec2 uFogRange;
            ${DUBAI_COMMON}
            varying vec2 vUv;
            varying float vTall;
            varying float vSeed;
            varying float vFar;
            varying vec3 vW;
            void main() {
                float s = vUv.y;
                float y = s * vTall;
                float body = exp(-vUv.x * vUv.x * mix(7.0, 2.6, s));
                float clump = texture2D(uNoise, vec2(vUv.x * 0.10 + vSeed * 7.0, y * 0.035 - uTime * 0.55 + vSeed * 3.0)).r;
                float drop = texture2D(uNoise, vec2(vUv.x * 0.45 + vSeed * 3.0, y * 0.11 - uTime * 1.1)).r;
                float a = body * smoothstep(mix(0.05, 0.40, s), mix(0.34, 0.66, s), clump * 0.65 + drop * 0.35 + 0.10);
                a *= (1.0 - smoothstep(0.72, 1.0, s + (clump - 0.5) * 0.35)) * min(uPlay * 1.6, 1.0);
                vec3 col = uAmbient * 0.80 + uSunCol * (0.62 + 0.55 * clump);
                ${flip ? 'a *= 0.42 * (0.6 + 0.8 * texture2D(uNoise, vW.xz * vec2(0.05, 0.4) + uTime * 0.05).r) * step(lakeAt(vW.xz), 0.0);' : ''}
                if (a < 0.01) discard;
                gl_FragColor = vec4(mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, vFar)), a * 0.92);
                #include <colorspace_fragment>
            }`,
    });
}

/**
 * Радуга в водяной пыли: дуга в 42° вокруг точки, противоположной солнцу.
 * Она не стоит на месте — у каждого зрителя своя, поэтому считается от камеры.
 */
export function createRainbowMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: DUBAI,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec3 vW;\nvarying vec2 vUv;\nvoid main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
            ${DUBAI_COMMON}
            varying vec3 vW;
            varying vec2 vUv;
            void main() {
                vec3 ray = normalize(vW - cameraPosition);
                float a = degrees(acos(clamp(dot(ray, -uSunDir), -1.0, 1.0)));
                vec3 d = (vec3(a) - vec3(42.4, 41.4, 40.5)) / 0.62;
                vec3 bow = exp(-d * d);
                float inside = (1.0 - smoothstep(38.0, 41.0, a)) * 0.05;
                float mist = 0.35 + 0.65 * smoothstep(0.30, 0.62, texture2D(uNoise, vW.xy * vec2(0.009, 0.013) + uTime * vec2(-0.012, 0.006)).r);
                float fade = smoothstep(0.0, 0.10, vUv.x) * smoothstep(1.0, 0.85, vUv.x) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
                gl_FragColor = vec4((bow * 0.20 + inside) * uSunCol * mist * fade * uPlay * (1.0 - uDark), 1.0);
                #include <colorspace_fragment>
            }`,
    });
}
