import * as THREE from 'three';
import { BEND, CENTER, DIKE, FRONT, HALF, ROWS_AT, SUN, WATER } from '../amsterdamForms';
import { createPanorama } from '../panorama';
import { PANORAMA_MAP } from './sky';
import { surfaceMaterial, thingMaterial } from './street';

/**
 * Амстердам. Общие величины — в AMS, у каждого фактора своя: uCars — город
 * отдан машинам, uFlood — дамба прорвана, uDim — знание погасло, uForce —
 * правит произвол. uLevel — высота воды в каналах сейчас.
 *
 * Как и в формах, всё считается в координатах канала: s вдоль, off поперёк.
 */
export const CLOUDS = createPanorama();
export const AMS = {
    ...CLOUDS,
    uNoise: { value: null },
    uSigns: { value: null },
    uRows: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(1, 0.86, 0.66) },
    uAmbient: { value: new THREE.Color(0.3, 0.36, 0.46) },
    uHorizon: { value: new THREE.Color('#c3d3de') },
    uZenith: { value: new THREE.Color('#2f6fb8') },
    /** Сколько в воздухе гари и дождя. */
    uThick: { value: 0 },
    /** Насколько видно свет из окон. */
    uLit: { value: 0.1 },
    /** 1 — теней от карты нет, их считает шейдер. */
    uShade: { value: 1 },
    uLevel: { value: WATER.usual },
    uCars: { value: 0 },
    uFlood: { value: 0 },
    uDim: { value: 0 },
    uForce: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

const AMS_COMMON = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uRows;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uThick;
uniform float uLit;
uniform float uShade;
uniform float uLevel;
uniform float uCars;
uniform float uFlood;
uniform float uDim;
uniform float uForce;
${PANORAMA_MAP}
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
/** Мир → канал: s вдоль, off поперёк. */
vec2 canalAt(vec2 p) {
    if (p.y >= ${f2(CENTER[1])}) return vec2(-p.y, p.x);
    vec2 q = vec2(p.x - ${f2(CENTER[0])}, ${f2(CENTER[1])} - p.y);
    return vec2(${f2(BEND.s)} + ${f2(BEND.r)} * atan(q.y, q.x), length(q) - ${f2(BEND.r)});
}
/** Направление наружу от центра кольца в точке s. */
vec2 outAt(float s) { float t = max(s - ${f2(BEND.s)}, 0.0) / ${f2(BEND.r)}; return vec2(cos(t), -sin(t)); }
vec4 rowAt(float s, float side) { return textureLod(uRows, vec2((s - ${f2(ROWS_AT.from)}) / ${f2(ROWS_AT.long)}, side > 0.0 ? 0.25 : 0.75), 0.0); }

vec3 airAt(vec3 d) {
    float up = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-up * 3.4));
    float s = max(dot(d, uSunDir), 0.0);
    c += uSunCol * (pow(s, 6.0) * 0.10 + pow(s, 90.0) * 0.45);
    return c;
}
/** Небо с облаками. */
vec3 skyAt(vec3 d, float soft) {
    vec3 c = airAt(d);
    vec4 cloud = panoramaAt(vec3(d.x, max(d.y, 0.02), d.z));
    return c * (1.0 - cloud.a) + cloud.rgb;
}
/** Голландская дымка: даль голубеет; гарь и дождь съедают её раньше. a — сколько воздуха до точки. */
vec4 hazeAt(vec3 p) {
    vec3 v = p - cameraPosition;
    float dist = length(v);
    vec3 d = v / dist;
    float low = exp(-max(p.y, 0.0) * 0.022);
    float lumps = texture2D(uNoise, p.xz * 0.006 + vec2(uTime * 0.0021, 0.0)).r;
    float a = 1.0 - exp(-dist * (0.00052 + uThick * 0.0044 * low * (0.55 + 0.9 * lumps)));
    return vec4(airAt(normalize(vec3(d.x, max(d.y, 0.015), d.z))) * mix(1.0, 0.92, uThick), a);
}
/** 1 — солнце закрыто рядом домов: луч к солнцу пересекает линию фасадов ниже карниза. */
float shadeAt(vec3 p) {
    vec2 k = canalAt(p.xz);
    float edge = ${f2(FRONT + 2)};
    if (abs(k.y) > ${f2(FRONT - 0.3)}) return 0.0;
    vec2 o = outAt(k.x);
    float across = dot(uSunDir.xz, o);
    float along = dot(uSunDir.xz, vec2(o.y, -o.x));
    float side = sign(across);
    float dist = (side * edge - k.y) / (abs(across) < 0.05 ? 0.05 * side : across);
    float y = p.y + uSunDir.y * dist;
    float tall = rowAt(k.x + along * dist, side).a;
    return smoothstep(-0.7, 0.7, tall - y) * smoothstep(0.04, 0.16, abs(across));
}
/** Тени карты есть только вокруг середины сцены; дальше и в лёгком режиме — эти. */
float duskAt(vec3 p) {
    float k = max(uShade, smoothstep(38.0, 46.0, max(abs(p.x), abs(p.z))));
    if (k < 0.01) return 1.0;
    float sunny = min(dot(uSunCol, vec3(0.45)), 1.0);
    return 1.0 - 0.62 * k * sunny * shadeAt(p);
}
vec3 leafTone(vec3 p) {
    float a = texture2D(uNoise, p.xz * 0.043).r;
    float b = texture2D(uNoise, p.zx * 0.31 + p.y * 0.1).r;
    return mix(vec3(0.050, 0.110, 0.022), vec3(0.165, 0.235, 0.050), a * 0.5 + b * 0.5) * (0.65 + 0.6 * b);
}
/** Кладка: p в метрах, seen — видно ли отдельный кирпич. rgb — множитель, a — шов. */
vec4 bricksAt(vec2 p, float seed, float seen) {
    vec2 b = p * vec2(4.4, 15.0);
    b.x += step(1.0, mod(b.y, 2.0)) * 0.5;
    float tint = hash2(floor(b) + seed);
    vec2 j = abs(fract(b) - 0.5);
    float mortar = min(smoothstep(0.38, 0.45, j.y) + smoothstep(0.45, 0.48, j.x), 1.0) * seen;
    return vec4(vec3(mix(1.0, 0.70 + 0.62 * tint, seen)) * mix(vec3(1.0), vec3(1.10, 0.96, 0.88), step(0.8, tint) * seen), mortar);
}
`;

/** Туман этого города. */
const AIR = '{ vec4 haze = hazeAt(vW); gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(haze.rgb, 1.0)).rgb, haze.a); }';
const surface = (options, { key, vertex = '', ...rest }) => surfaceMaterial(options, { key: `amsterdam-${key}`, env: AMS, common: AMS_COMMON, vertex: `uniform float uForce;\nuniform float uDim;\nuniform float uFlood;\n${vertex}`, air: AIR, ...rest });

/** Как город освещает людей: тень домов и дымка. */
export const AMS_FOLK = { key: 'amsterdam', common: AMS_COMMON, air: AIR, light: '{ float dusk = duskAt(vW); diffuseColor.rgb *= dusk; mGlow *= dusk; }' };

/** Предметы: тень рядов, мокрая полоса у воды. dark — что гасит их свет. */
export const createThingMaterial = ({ form = '', dark = '0.0', paint = '', ...rest } = {}) => thingMaterial({
    key: 'amsterdam', env: AMS, common: AMS_COMMON, dark, form, air: AIR,
    paint: `diffuseColor.rgb *= vGlow > 0.02 ? 1.0 : 0.82 + 0.32 * texture2D(uNoise, vec2((vW.x + vW.z) * 0.13, vW.y * 0.09)).r;\n${paint}`,
    light: 'diffuseColor.rgb *= duskAt(vW);',
    ...rest,
});

// ─── Небо и море ────────────────────────────────────────────────────────────

/** Купол рисуется последним на самой дальней глубине — только там, где пусто. */
export const createSkyMaterial = () => new THREE.ShaderMaterial({
    uniforms: AMS,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: /* glsl */ `
${AMS_COMMON}
varying vec3 vDir;
void main() {
    vec3 d = normalize(vDir);
    d.y = max(d.y, 0.0);
    vec3 col = airAt(d);
    // Перистые полосы высоко над кучевыми
    vec2 q = d.xz / (d.y + 0.16);
    float wisp = smoothstep(0.52, 0.86, texture2D(uNoise, vec2(q.x * 0.07 + q.y * 0.04, q.y * 0.21) + uTime * 0.0004).r * 0.7 + texture2D(uNoise, vec2(q.x * 0.24, q.y * 0.63)).r * 0.36) * smoothstep(0.08, 0.35, d.y);
    col = mix(col, uHorizon * 1.05 + uSunCol * 0.12, wisp * 0.42);
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunCol * smoothstep(0.99985, 0.99995, s) * 9.0 * (1.0 - uThick);
    // Молния где-то над морем
    float flash = step(0.985, hash1(floor(uTime * 5.0))) * uFlood;
    col += vec3(0.5, 0.56, 0.7) * flash * exp(-d.y * 4.0) * smoothstep(-0.2, 0.9, d.x);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
}`,
});

/** Море за дамбой: свинцово-синее, в бурю — белые гребни. */
export const createSeaMaterial = () => new THREE.ShaderMaterial({
    uniforms: AMS,
    vertexShader: 'varying vec3 vW;\nvoid main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
${AMS_COMMON}
varying vec3 vW;
void main() {
    vec2 p = vW.xz;
    vec3 V = normalize(cameraPosition - vW);
    float dist = length(cameraPosition - vW);
    float storm = uFlood;
    vec2 g = (texture2D(uNoise, p * 0.011 + uTime * vec2(0.006, 0.004)).yz - 0.5) * mix(0.35, 1.1, storm)
        + (texture2D(uNoise, p.yx * 0.047 - uTime * vec2(0.012, 0.009)).yz - 0.5) * mix(0.30, 0.8, storm) * falloff(900.0, 200.0, dist);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float F = 0.03 + 0.97 * pow(1.0 - clamp(dot(N, V), 0.02, 1.0), 5.0) * 0.8;
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.05;
    vec3 body = mix(vec3(0.020, 0.075, 0.095), vec3(0.055, 0.070, 0.065), storm) * (uAmbient * 2.0 + uSunCol * 0.6);
    vec3 col = mix(body, airAt(normalize(R)), F);
    float s = max(dot(normalize(R), uSunDir), 0.0);
    col += uSunCol * pow(s, 120.0) * 1.6;
    // Гребни бегут к берегу
    vec2 k = canalAt(p);
    float wave = texture2D(uNoise, vec2(k.x * 0.012, k.y * 0.045 + uTime * mix(0.02, 0.055, storm))).r * 0.6 + texture2D(uNoise, p * 0.09 + uTime * 0.01).r * 0.4;
    float foam = smoothstep(mix(0.70, 0.55, storm), mix(0.78, 0.66, storm), wave);
    foam = max(foam, falloff(${f2(DIKE.sea + 5)}, ${f2(DIKE.sea - 3)}, k.y) * smoothstep(0.35, 0.6, wave));
    col = mix(col, vec3(0.72, 0.76, 0.78) * (uAmbient * 1.5 + uSunCol * 0.5), foam * mix(0.35, 0.8, storm));
    vec4 haze = hazeAt(vW);
    gl_FragColor = vec4(mix(col, haze.rgb, haze.a), 1.0);
    #include <colorspace_fragment>
}`,
});

/** Поток в проёме: пена несётся вниз и расплывается по польдеру. */
export const createBreachMaterial = () => new THREE.ShaderMaterial({
    uniforms: AMS, side: THREE.DoubleSide, transparent: true,
    vertexShader: /* glsl */ `
uniform float uTime;
varying vec3 vW;
varying vec2 vU;
void main() {
    vU = uv;
    vec3 q = position;
    q.y += sin(uv.y * 26.0 - uTime * 7.0 + sin(uv.x * 9.0) * 1.4) * 0.35 * smoothstep(0.1, 0.4, uv.y);
    vec4 w = modelMatrix * vec4(q, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${AMS_COMMON}
varying vec3 vW;
varying vec2 vU;
void main() {
    float run = uTime * 0.42;
    float a = texture2D(uNoise, vec2(vU.x * 0.55, vU.y * 0.9 - run)).r;
    float b = texture2D(uNoise, vec2(vU.x * 1.9 + a * 0.2, vU.y * 2.3 - run * 2.1)).r;
    float foam = smoothstep(0.34, 0.66, a * 0.5 + b * 0.5 + 0.22 * smoothstep(0.35, 0.7, vU.y));
    vec3 lit = uAmbient * 1.7 + uSunCol * 0.6;
    vec3 col = mix(vec3(0.075, 0.080, 0.062), vec3(0.78, 0.80, 0.78), foam) * lit;
    float edge = smoothstep(0.0, 0.1, vU.x) * (1.0 - smoothstep(0.9, 1.0, vU.x));
    float tail = 1.0 - smoothstep(0.72, 1.0, vU.y + (b - 0.5) * 0.3);
    vec4 haze = hazeAt(vW);
    gl_FragColor = vec4(mix(col, haze.rgb, haze.a), mix(0.6, 1.0, edge) * tail * smoothstep(0.15, 0.8, uFlood));
    #include <colorspace_fragment>
}`,
});

// ─── Дома ───────────────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    float use = floor(vStyle.z + 0.5);
    float floors = floor(vStyle.w + 0.5);
    vec2 p = vWall.xy;
    float wide = vWall.z;
    float eaves = vWall.w;
    vec3 n = normalize(vWN);
    vec3 toP = vW - cameraPosition;
    vec3 ray = normalize(toP);
    float px = length(fwidth(vW)) * 0.55 + 0.002;
    float near = falloff(0.085, 0.022, px);
    vec4 grime = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.45) * 0.045 + seed * 0.137);
    vec4 fine = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.53 + seed * 0.071);
    vec3 wall = diffuseColor.rgb;
    float rough = 0.86;
    vec3 white = vec3(0.54, 0.52, 0.46) * (0.80 + 0.34 * grime.r);
    float glass = 0.0;
    vec3 lamp = vec3(0.0);
    vec3 T = vec3(n.z, 0.0, -n.x);
    mN = n;

    if (kind == 2.0) {
        // Черепица волной: ряды по скату, желобки вдоль
        vec2 t = vec2(p.x / 0.27, p.y / 0.24);
        float row = floor(t.y);
        float tint = hash2(vec2(floor(t.x), row) + seed);
        float seen = falloff(0.16, 0.04, px);
        // Черепицу перекладывали кусками: пятна разного возраста, потёки вниз
        float patch_ = hash2(floor(vec2(p.x / 2.3, p.y / 1.4 + seed)) + seed);
        float run = texture2D(uNoise, vec2(p.x * 0.31, p.y * 0.022) + seed * 0.17).r;
        wall *= mix(1.0, 0.70 + 0.55 * tint, seen) * (0.62 + 0.62 * grime.r) * (0.88 + 0.2 * patch_);
        wall = mix(wall, vec3(dot(wall, vec3(0.4))) * vec3(1.05, 0.98, 0.90), smoothstep(0.42, 0.75, run) * 0.6);
        wall *= 1.0 - 0.42 * seen * smoothstep(0.66, 1.0, fract(t.y));
        wall *= 1.0 - 0.30 * near * smoothstep(0.30, 0.5, abs(fract(t.x) - 0.5));
        wall *= 0.86 + 0.24 * hash1(row + seed) * falloff(0.4, 0.1, px);
        wall = mix(wall, vec3(0.075, 0.090, 0.040), smoothstep(0.60, 0.80, grime.g * 0.6 + fine.r * 0.4) * 0.55);
        rough = 0.78;
    } else if (kind == 3.0) {
        wall *= 0.78 + 0.34 * grime.r;
        wall = mix(wall, vec3(0.20, 0.19, 0.17), smoothstep(0.55, 0.85, fine.g * 0.5 + grime.b * 0.5) * 0.35);
        rough = 0.7;
    } else if (kind == 1.0) {
        // Глухие стены часто просмолены
        vec4 b = bricksAt(p, seed, near);
        wall = mix(wall, vec3(0.045, 0.042, 0.042), step(0.55, hash1(seed + 3.0)) * 0.8) * b.rgb * (0.74 + 0.45 * grime.r);
        wall = mix(wall, vec3(0.28, 0.25, 0.22), b.a * 0.4);
    } else {
        bool big = kind > 3.5;
        float painted = step(0.42, dot(wall, vec3(0.333)));
        // Кладка; у крашеных домов швы едва видны
        vec4 b = bricksAt(p, seed, near);
        vec3 raw = wall;
        wall = raw * mix(b.rgb, vec3(1.0), painted * 0.8) * (0.76 + 0.42 * grime.r);
        wall = mix(wall, raw * 0.5 + vec3(0.16, 0.14, 0.12), b.a * mix(0.55, 0.12, painted));
        wall = mix(wall, wall * vec3(0.52, 0.50, 0.50), smoothstep(0.52, 0.86, grime.g * 0.65 + fine.r * 0.35) * 0.55);

        // Проём окна: центр, полуразмер — всё в метрах
        vec2 c = vec2(0.0);
        vec2 r = vec2(0.0);
        float arch = 0.0;
        vec2 id = vec2(0.0);
        float pane = 2.0;
        float rows = 4.0;
        bool door = false;
        bool store = false;
        bool hatch = false;
        float H = eaves / floors;
        if (kind < 0.5) {
            float f = floor(p.y / H);
            float n_ = use == 2.0 ? 3.0 : wide > 6.9 ? 3.0 : hash1(seed) < 0.45 ? 2.0 : 3.0;
            float bay = (wide - 0.5) / n_;
            float col = clamp(floor((p.x - 0.25) / bay), 0.0, n_ - 1.0);
            id = vec2(col, f);
            float tall = f < 0.5 ? 0.70 : f < 1.5 ? 0.72 : f < 2.5 ? 0.62 : 0.50;
            c = vec2(0.25 + (col + 0.5) * bay, (f + 0.17 + tall * 0.5) * H);
            r = vec2(min(bay * 0.36, 0.72), tall * H * 0.5);
            rows = f > 2.5 ? 2.0 : 3.0;
            if (use == 2.0) {
                // Склад: посередине грузовые двери друг над другом, по бокам ставни
                hatch = col == 1.0;
                arch = 0.35;
                r = hatch ? vec2(0.82, H * 0.38) : vec2(min(bay * 0.27, 0.5), H * 0.27);
                c.y = (f + 0.5) * H;
            } else if (f < 0.5 && use == 1.0) {
                store = true;
                c = vec2(wide * 0.5, 1.42);
                r = vec2(wide * 0.5 - 0.35, 1.0);
                pane = floor(wide / 1.3);
                rows = 1.0;
            } else if (f < 0.5 && use < 0.5) {
                float at = mod(seed, 2.0) > 0.5 ? wide - 1.05 : 1.05;
                door = abs(p.x - at) < 0.95;
                if (door) { c = vec2(at, 2.02); r = vec2(0.56, 1.13); }
                else if (abs(c.x - at) < 0.95 + r.x) r = vec2(0.0);
            }
            if (p.y > eaves) {
                // Фронтон: чердачная дверь под балкой
                hatch = true;
                c = vec2(wide * 0.5, eaves + 1.15);
                r = vec2(0.52, 0.78);
                arch = 0.3;
            }
            if (p.y > eaves - 0.25 && p.y < eaves + 0.2) r = vec2(0.0);
        } else if (kind < 4.5) {
            // Университет: двусветный читальный зал с арками, под ним — нижний ряд
            float bay = wide / 9.0;
            float col = floor(p.x / bay);
            bool hall = p.y > 5.9;
            id = vec2(col, hall ? 1.0 : 0.0);
            c = vec2((col + 0.5) * bay, hall ? 9.5 : 3.3);
            r = vec2(0.98, hall ? 3.1 : 1.75);
            arch = hall ? 0.95 : 0.0;
            pane = 4.0;
            rows = hall ? 7.0 : 4.0;
        } else {
            float bay = wide / 9.0;
            float col = floor(p.x / bay);
            bool upper = p.y > 7.2;
            id = vec2(col, upper ? 1.0 : 0.0);
            c = vec2((col + 0.5) * bay, upper ? 9.8 : 4.4);
            r = vec2(0.86, upper ? 1.9 : 2.1);
            pane = 2.0;
            rows = 5.0;
            // Тёсаный камень вместо кирпича
            vec2 ash = vec2(p.x / 1.5 + step(1.0, mod(p.y / 0.62, 2.0)) * 0.5, p.y / 0.62);
            vec2 e = min(fract(ash), 1.0 - fract(ash)) * vec2(1.5, 0.62);
            wall = raw * (0.84 + 0.24 * hash2(floor(ash) + seed)) * (0.74 + 0.42 * grime.r) * (1.0 - 0.42 * falloff(0.035 + px, 0.01, min(e.x, e.y)) * falloff(0.12, 0.03, px));
        }
        vec2 q = p - c;
        // Арка: верх проёма — дуга
        float top = r.y - arch * (1.0 - sqrt(max(1.0 - pow(min(abs(q.x) / max(r.x, 0.01), 1.0), 2.0), 0.0)));
        vec2 d = vec2(abs(q.x) - r.x, q.y > 0.0 ? q.y - top : -q.y - r.y);
        float out_ = max(d.x, d.y);
        float has = step(0.05, r.x);
        float hole = falloff(px, -px, out_) * has;
        // Наличник и подоконник белые, над окном — кирпичная перемычка
        float frame = falloff(0.10 + px, 0.10 - px, out_) * has * (big ? 0.0 : 1.0);
        float surround = falloff(0.30 + px, 0.30 - px, out_) * has * (big ? 1.0 : 0.0);
        float sill = within(q.y, -r.y - 0.16, -r.y - 0.02, px) * falloff(r.x + 0.16 + px, r.x + 0.16 - px, abs(q.x)) * has * (door || store ? 0.0 : 1.0);
        wall = mix(wall, white, max(max(frame, surround * 0.9), sill));
        // Тень от откоса: окно утоплено в стену
        float h1 = hash2(id + seed * 1.31);
        float h2 = hash2(id.yx + seed * 2.17);
        float trimHue = hash1(seed * 3.7);
        vec3 doorTone = trimHue < 0.35 ? vec3(0.018, 0.060, 0.038) : trimHue < 0.55 ? vec3(0.150, 0.018, 0.016) : trimHue < 0.75 ? vec3(0.020, 0.040, 0.095) : vec3(0.016, 0.016, 0.018);

        // Что за стеклом: комната уходит вглубь на два метра
        float facing = max(-dot(ray, n), 0.18);
        vec2 deep = q + vec2(dot(ray, T), ray.y) / facing * (big ? 1.6 : 1.1);
        vec3 room = vec3(0.020, 0.022, 0.026) * (0.6 + grime.b);
        float lightOn = step(1.0 - mix(0.30, 0.52, uLit), h1);
        vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.78, 0.50), h2);
        if (kind == 4.0) {
            // Стеллажи во всю стену: полки, корешки, лампы
            vec2 shelf = vec2(deep.x + id.x * 2.9, deep.y) / vec2(0.085, 0.42);
            float spine = hash2(floor(shelf) + 5.0);
            vec3 book = 0.30 + 0.28 * cos(6.283 * (spine * 1.7 + vec3(0.0, 0.18, 0.32)));
            book *= step(fract(shelf.y), 0.62 + 0.3 * hash2(floor(shelf) + 9.0)) * step(0.14, fract(shelf.y));
            book = mix(vec3(0.20, 0.13, 0.075), book, falloff(0.22, 0.05, px));
            lamp = (book * 1.25 + vec3(0.10, 0.06, 0.03)) * vec3(1.0, 0.74, 0.44) * mix(0.75, 1.15, uLit) * (0.75 + 0.35 * hash1(id.x + 2.0));
        } else if (kind == 5.0) {
            lamp = mix(warm * 0.30, vec3(0.75, 0.045, 0.02), uForce) * mix(0.4, 0.9, uLit) * smoothstep(-r.y, r.y, deep.y);
        } else if (store) {
            // Витрина: товар рядами на свету
            vec2 g = vec2(deep.x + seed, deep.y) / vec2(0.30, 0.42);
            vec3 ware = 0.42 + 0.34 * cos(6.283 * (hash2(floor(g)) + seed * 0.11 + vec3(0.0, 0.10, 0.22)));
            lamp = ware * vec3(1.0, 0.80, 0.55) * mix(0.32, 0.8, uLit) * step(0.18, fract(g.y)) * mix(1.0, 0.6, step(0.2, deep.y));
        } else {
            lamp = warm * lightOn * (0.015 + 0.66 * uLit) * (0.55 + 0.55 * smoothstep(-r.y, r.y, deep.y));
            // Занавески и цветы на подоконнике
            float veil = step(0.55, h2) * smoothstep(r.x * 0.45, r.x * 0.62, abs(q.x) + 0.05 * sin(q.y * 22.0));
            room = mix(room, vec3(0.42, 0.40, 0.36), veil * 0.55);
        }
        float bars = 0.0;
        if (!door && !hatch) {
            vec2 cell = vec2((q.x + r.x) / (2.0 * r.x) * pane, (q.y + r.y) / (2.0 * r.y) * rows);
            vec2 w = vec2(2.0 * r.x / pane, 2.0 * r.y / rows);
            vec2 e = min(fract(cell), 1.0 - fract(cell)) * w;
            float thin = 1.0 - smoothstep(0.018, 0.028 + px, min(e.x, e.y));
            // Середина подъёмного окна толще
            float mid = store || big ? 0.0 : 1.0 - smoothstep(0.035, 0.05 + px, abs(q.y - r.y * 0.1));
            float rim = 1.0 - smoothstep(0.055, 0.075 + px, -out_);
            bars = max(max(thin * falloff(0.10, 0.03, px) * 0.95 + 0.16 * smoothstep(0.03, 0.10, px), mid), rim);
        }
        glass = hole * (1.0 - bars);
        vec3 fill = mix(room, store ? doorTone * 2.0 : white, bars);
        if (door) {
            // Филёнчатая дверь под лак и окошко над ней
            vec2 pn = abs(vec2(abs(q.x) - 0.27, mod(q.y + 1.13, 0.86) - 0.43));
            float panel = step(pn.x, 0.18) * step(pn.y, 0.33);
            float light = step(0.72, q.y);
            fill = mix(doorTone * (1.0 + 0.7 * panel), vec3(0.05), light);
            glass = hole * light * step(abs(q.x), 0.46);
            lamp = warm * light * (0.12 + 0.6 * uLit);
        }
        if (hatch) {
            // Ставни: две створки на петлях
            vec3 leaf = use == 2.0 ? (hash1(seed) < 0.5 ? vec3(0.030, 0.105, 0.062) : vec3(0.240, 0.040, 0.026)) : doorTone * 1.6;
            float seam = 1.0 - smoothstep(0.012, 0.022 + px, abs(q.x));
            fill = leaf * (0.8 + 0.35 * step(0.5, fract(q.x * 5.2))) * (1.0 - 0.6 * seam);
            glass = 0.0;
            lamp = vec3(0.0);
        }
        // Тень откоса сверху и сбоку
        fill *= 1.0 - 0.45 * hole * smoothstep(-0.22, -0.02, q.y - top) * (1.0 - bars * 0.4);
        wall = mix(wall, fill, hole);
        lamp *= glass;

        // Открытые ставни по бокам складских окон
        if (use == 2.0 && !hatch && kind < 0.5) {
            float wing = within(abs(q.x), r.x + 0.10, r.x + 0.10 + r.x * 0.95, px) * step(abs(q.y), r.y);
            wall = mix(wall, (hash1(seed) < 0.5 ? vec3(0.030, 0.105, 0.062) : vec3(0.240, 0.040, 0.026)) * (0.85 + 0.3 * step(0.5, fract(q.y * 3.0))), wing);
        }
        // Ящик с геранью под окном
        if (kind < 0.5 && use == 0.0 && id.y > 0.5 && id.y < 2.5 && hash1(seed * 1.9) < 0.5) {
            float boxy = within(q.y, -r.y - 0.26, -r.y + 0.10, px) * step(abs(q.x), r.x);
            float bloom = texture2D(uNoise, p * 1.9).r;
            wall = mix(wall, mix(vec3(0.045, 0.10, 0.022), hash1(seed) < 0.5 ? vec3(0.62, 0.035, 0.045) : vec3(0.60, 0.12, 0.28), smoothstep(0.48, 0.56, bloom)), boxy * smoothstep(0.24, 0.36, bloom + 0.12) * (1.0 - uFlood) * (1.0 - 0.8 * uCars));
            glass *= 1.0 - boxy;
        }

        // Невежество: окна заколочены, лампы погасли. Произвол: решётки и ставни внизу
        // Сдвиг на сотую: случайное число бывает ровно нулём
        float ban = kind == 4.0 ? step(h2, uDim * 1.03 - 0.02) : kind < 0.5 && !door && !hatch ? step(h2, uDim * 0.25 - 0.02) : 0.0;
        if (ban > 0.5) {
            float plank = fract((q.y + q.x * (h1 - 0.5) * 0.35) / 0.34);
            vec3 wood = vec3(0.21, 0.145, 0.085) * (0.55 + 0.6 * hash1(floor((q.y + q.x * (h1 - 0.5) * 0.35) / 0.34) + seed)) * (0.7 + 0.5 * texture2D(uNoise, vec2(q.x * 0.2, q.y * 2.4)).r);
            float cover = hole * step(0.16, plank);
            wall = mix(wall, wood, cover);
            glass *= 1.0 - cover;
            lamp *= 1.0 - hole;
        }
        lamp *= 1.0 - uDim * (kind == 4.0 ? 1.0 : step(0.2, h1) * 0.9);
        if (kind == 5.0) {
            float grid = 1.0 - smoothstep(0.03, 0.045 + px, min(abs(fract(q.x / 0.28) - 0.5) * 0.28, abs(fract(q.y / 0.85) - 0.5) * 0.85));
            wall = mix(wall, vec3(0.012), hole * grid * uForce * falloff(0.18, 0.05, px));
            glass *= 1.0 - 0.6 * grid * uForce;
        } else if (id.y < 0.5 && kind < 0.5 && !door && !hatch) {
            float shut = step(h1, uForce * (store ? 0.92 : 0.57) - 0.02) * hole;
            float slat = 0.6 + 0.4 * smoothstep(0.1, 0.5, abs(fract(p.y / 0.11) - 0.5) * 2.0);
            vec3 steel = vec3(0.20, 0.205, 0.21) * mix(0.85, slat, falloff(0.05, 0.02, px));
            // Надписи поперёк железа
            float tag = smoothstep(0.02, 0.0, abs(texture2D(uNoise, p * 0.31 + seed).g - 0.5) - 0.012) * step(abs(q.y), r.y * 0.6);
            steel = mix(steel, hash1(seed + 5.0) < 0.5 ? vec3(0.45, 0.02, 0.02) : vec3(0.02), tag * 0.85);
            wall = mix(wall, steel, shut);
            glass *= 1.0 - shut;
            lamp *= 1.0 - shut;
        }
    }

    // Гарь от машин садится на всё, выше первых этажей тоньше
    float soot = uCars * smoothstep(0.30, 0.75, grime.r * 0.6 + fine.g * 0.4 + 0.25 * exp(-vW.y * 0.2));
    wall = mix(wall, wall * vec3(0.40, 0.37, 0.34) + 0.012, soot * 0.85 * (1.0 - glass));
    // Сырая полоса над водой
    if (uFlood > 0.01) {
        float wet = falloff(1.5, 0.25, vW.y - uLevel + (fine.r - 0.5) * 0.9) * uFlood;
        wall = mix(wall, wall * vec3(0.34, 0.36, 0.32), wet);
        lamp *= 1.0 - uFlood * step(vW.y, uLevel + 3.0);
        lamp *= 1.0 - 0.85 * uFlood * step(0.25, hash1(seed + 1.0));
        rough = mix(rough, 0.35, wet * 0.6);
    }
    // У земли темнее: туда не доходит небо
    wall *= mix(0.62, 1.0, smoothstep(-0.5, 4.5, vW.y)) * duskAt(vW + n * 0.4);

    vec3 R = reflect(ray, normalize(n + (fine.xyz - 0.5) * 0.035 + T * (hash1(seed + vStyle.x) - 0.5) * 0.05));
    float F = 0.05 + 0.75 * pow(1.0 - max(-dot(ray, n), 0.0), 4.0);
    vec3 sky = vec3(0.0);
    if (glass > 0.01) {
        // В окне отражается другой берег, а над его крышами — небо
        float rise = vW.y + R.y / max(length(R.xz), 0.05) * 40.0;
        float roof = smoothstep(11.0, 17.0, rise);
        sky = mix(vec3(0.13, 0.095, 0.075) * (uAmbient * 1.2 + uSunCol * 0.35), skyAt(normalize(vec3(R.x, abs(R.y) + 0.02, R.z)), 0.05), roof);
    }
    diffuseColor.rgb = max(wall, vec3(0.001));
    mGlow = sky * glass * (F + 0.10) + lamp * (1.0 - F);
    mRough = rough;
}
`;
export const createHouseMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'house', attributes: 'attribute vec4 aWall;\nattribute vec4 aStyle;', varyings: 'varying vec4 vWall;\nvarying vec4 vStyle;', pass: 'vWall = aWall;\nvStyle = aStyle;', body: FACADE,
});

// ─── Земля ──────────────────────────────────────────────────────────────────

/** Польдер, дамба: луга, полосы тюльпанов, канавы, камень на морском откосе. */
const FIELDS = /* glsl */ `
vec3 fieldAt(vec2 k, vec3 p, float px, vec4 n0, vec4 n1) {
    // Полосы идут поперёк кольца: по полю на каждые сорок метров, внутри — ряды
    float s = k.x;
    float lot = floor(s / 34.0);
    float in_ = fract(s / 34.0);
    float flower = step(0.42, hash1(lot * 1.7 + 0.3)) * step(118.0, k.y) * step(k.y, 166.0);
    float strip = floor(in_ * 9.0);
    float h = hash1(lot * 9.0 + strip);
    vec3 bloom = h < 0.18 ? vec3(0.66, 0.018, 0.022) : h < 0.36 ? vec3(0.85, 0.46, 0.012) : h < 0.52 ? vec3(0.74, 0.12, 0.30) : h < 0.66 ? vec3(0.28, 0.045, 0.36) : h < 0.82 ? vec3(0.78, 0.74, 0.66) : vec3(0.82, 0.17, 0.015);
    float row = 0.5 + 0.5 * cos(in_ * 9.0 * 6.283 * 3.0);
    vec3 grass = leafTone(p) * mix(0.95, 1.25, hash1(lot));
    vec3 c = mix(grass, mix(grass * 0.8, bloom, 0.62 + 0.38 * row * falloff(1.2, 0.3, px)), flower * step(0.05, fract(in_ * 9.0)) * (0.75 + 0.5 * n1.r));
    return c;
}
`;
const GROUND = (fill) => /* glsl */ `
{
    vec3 n = normalize(vWN);
    vec2 k = canalAt(vW.xz);
    float a = abs(k.y);
    bool canal = a < ${f2(HALF)} || (a > 64.0 && a < 80.0);
    ${fill ? '' : 'if (canal) discard;'}
    vec2 p = vec2(k.x, k.y);
    float px = max(length(fwidth(vW)) * 0.6, 0.004);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.021);
    vec4 n1 = texture2D(uNoise, vW.zx * 0.13);
    vec4 n2 = texture2D(uNoise, vW.xz * 0.71);
    vec3 c;
    float rough = 0.9;
    float puddle = 0.0;
    vec3 tar = vec3(0.060, 0.058, 0.057) * (0.72 + 0.55 * n1.r) * (0.85 + 0.3 * n2.r);
    float worn = 0.55 + 0.6 * n2.r;
    if (${fill ? 'true' : 'false'}) {
        // Засыпанный канал: стоянка по краям, две полосы посередине
        float w = a > 60.0 ? abs(a - 72.0) : a;
        c = tar;
        float slot = 1.0 - smoothstep(0.05, 0.06 + px, abs(fract(k.x / 2.75) - 0.5) * 2.75);
        float bays = within(w, 5.7, 10.9, px) * falloff(0.3, 0.08, px);
        c = mix(c, vec3(0.50) * worn, slot * bays * 0.8);
        float dash = (1.0 - smoothstep(0.06, 0.08 + px, abs(w))) * step(0.45, fract(k.x / 6.0));
        c = mix(c, vec3(0.58) * worn, dash);
        c = mix(c, vec3(0.55, 0.38, 0.05) * worn, (1.0 - smoothstep(0.07, 0.09 + px, abs(w - 5.4))) * 0.8);
        // На месте моста — переход
        float cross_ = within(k.x, 1.4, 6.6, 0.1) * step(w, 10.9);
        c = mix(c, mix(tar, vec3(0.58) * worn, step(0.5, fract(k.y / 1.1)) * step(0.0, 11.0 - a)), cross_);
        // Масло под машинами
        c *= 1.0 - 0.5 * bays * falloff(0.9, 0.2, length(vec2((fract(k.x / 2.75) - 0.0) * 2.75 - 1.37, w - 8.0)) + n1.g);
    } else if (k.y > ${f2(DIKE.town + 2)}) {
        c = fieldAt(k, vW, px, n0, n1);
        if (k.y > ${f2(DIKE.toe - 2)}) {
            c = leafTone(vW) * vec3(1.1, 1.0, 0.9);
            // Тропа по гребню, базальт к морю
            c = mix(c, vec3(0.30, 0.27, 0.22) * (0.8 + 0.4 * n1.r), within(k.y, ${f2(DIKE.top[0] + 1.2)}, ${f2(DIKE.top[1] - 1.2)}, 0.3));
            vec2 st = vec2(k.x / 1.1, k.y / 0.9);
            c = mix(c, vec3(0.115, 0.118, 0.122) * (0.6 + 0.8 * hash2(floor(st))), smoothstep(${f2(DIKE.top[1] - 0.4)}, ${f2(DIKE.top[1] + 0.4)}, k.y));
        }
        c *= mix(1.0, 0.55, uFlood);
    } else if (a < 12.0) {
        // Гранитная кромка
        float block = fract(k.x / 1.3);
        c = vec3(0.30, 0.295, 0.285) * (0.7 + 0.45 * n1.r) * (0.88 + 0.24 * hash1(floor(k.x / 1.3)));
        c *= 1.0 - 0.45 * (1.0 - smoothstep(0.01, 0.02 + px, min(block, 1.0 - block) * 1.3)) * falloff(0.2, 0.05, px);
    } else {
        float w = a < 44.0 ? a : a < 64.0 ? 76.0 - a : a - 68.0;
        // Клинкер ёлочкой: красно-бурый на мостовой, серый у домов
        vec2 h = vec2(k.x + k.y, k.x - k.y) * 3.4;
        float tint = hash2(floor(h));
        vec2 j = abs(fract(h) - 0.5);
        float joint = smoothstep(0.38, 0.47, max(j.x, j.y)) * falloff(0.13, 0.035, px);
        vec3 klinker = mix(vec3(0.200, 0.108, 0.080), vec3(0.150, 0.118, 0.104), n0.r) * mix(1.0, 0.72 + 0.56 * tint, falloff(0.16, 0.05, px));
        vec3 cobble = vec3(0.185, 0.170, 0.155) * (0.72 + 0.5 * tint);
        vec3 slab = vec3(0.265, 0.255, 0.240) * (0.80 + 0.3 * hash2(floor(vec2(k.x, k.y) / 0.45)));
        vec3 road = klinker * (0.80 + 0.40 * n1.r);
        // Колеи и велодорожка чуть краснее
        road = mix(road, vec3(0.255, 0.085, 0.062) * (0.8 + 0.4 * n1.r), within(w, 13.5, 16.4, 0.06) * 0.72 * (1.0 - uCars));
        float white = (1.0 - smoothstep(0.045, 0.06 + px, abs(w - 14.95))) * step(0.5, fract(k.x / 2.2)) * (1.0 - uCars);
        road = mix(road, tar, uCars);
        road = mix(road, vec3(0.62) * worn, max(white, uCars * (1.0 - smoothstep(0.05, 0.07 + px, abs(w - 16.3)))) * 0.85);
        c = mix(cobble, road, smoothstep(13.3 - px, 13.3 + px, w));
        c = mix(c, slab, smoothstep(16.7 - px, 16.7 + px, w));
        c *= 1.0 - 0.45 * joint * (1.0 - uCars * step(13.3, w) * step(w, 16.7));
        // Бордюр
        c = mix(c, vec3(0.36, 0.355, 0.34), 1.0 - smoothstep(0.08, 0.10 + px, abs(w - 16.7)));
        // Дворы за домами — сады
        float yard = a < 64.0 ? within(a, 31.8, 45.2, 0.2) : step(99.0, a);
        vec3 garden = mix(leafTone(vW), slab, step(0.72, hash2(floor(k / vec2(6.4, 6.0)))) * 0.85);
        c = mix(c, garden, yard);
        c = mix(c, c * vec3(0.55, 0.52, 0.50), smoothstep(0.55, 0.85, n0.b * 0.5 + n1.g * 0.5) * 0.4);
        // Под стенами темнее
        c *= mix(0.60, 1.0, smoothstep(0.0, 2.4, ${f2(FRONT)} - a) + step(${f2(FRONT)}, a));
    }
    float wetness = uFlood * 0.8;
    c *= 1.0 - 0.45 * wetness;
    diffuseColor.rgb = c * duskAt(vW);
    vec2 tilt = (n2.yz - 0.5) * 0.22;
    mN = normalize(n + vec3(tilt.x, 0.0, tilt.y));
    mRough = mix(rough, 0.5, wetness);
}
`;
export const createGroundMaterial = (fill = false) => surface({ metalness: 0 }, { key: `ground${fill ? '-fill' : ''}`, extra: FIELDS, body: GROUND(fill) });

/** Стенки каналов: кирпич, тина у воды, железные кольца. */
export const createQuayMaterial = () => surface({ metalness: 0 }, {
    key: 'quay',
    body: /* glsl */ `
{
    vec2 k = canalAt(vW.xz);
    float px = length(fwidth(vW)) * 0.55 + 0.002;
    vec4 g0 = texture2D(uNoise, vec2(k.x * 0.11, vW.y * 0.06));
    vec4 g1 = texture2D(uNoise, vec2(k.x, vW.y) * 0.31);
    vec4 b = bricksAt(vec2(k.x, vW.y), 3.0, falloff(0.085, 0.022, px));
    vec3 c = vec3(0.175, 0.095, 0.070) * b.rgb * (0.62 + 0.65 * g0.r);
    c = mix(c, vec3(0.17, 0.155, 0.135), b.a * 0.45);
    c = mix(c, vec3(0.30, 0.29, 0.27) * (0.7 + 0.5 * g1.r), smoothstep(-0.36, -0.32, vW.y));
    float wet = falloff(0.75, 0.1, vW.y - ${f2(WATER.usual)} + (g1.r - 0.5) * 0.5);
    c = mix(c, vec3(0.034, 0.050, 0.018) * (0.6 + 0.9 * g1.g), wet);
    c = mix(c, leafTone(vW) * 0.8, smoothstep(0.62, 0.75, g1.b * 0.5 + g0.g * 0.5) * 0.7);
    diffuseColor.rgb = c * mix(0.55, 1.0, smoothstep(-2.4, 0.0, vW.y)) * duskAt(vW + normalize(vWN) * 0.3);
    mRough = mix(0.9, 0.5, wet);
}`,
});

// ─── Вода ───────────────────────────────────────────────────────────────────

export const waterFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uFog;
uniform vec2 uFogRange;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${AMS_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return texture2D(uNoise, p * s + v * uTime).yz - 0.5; }
void main() {
    vec2 p = vW.xz;
    vec2 k = canalAt(p);
    float a = abs(k.y);
    // Пока вода в берегах, она только в каналах и в канавах польдера
    float ditch = step(120.0, k.y) * step(k.y, 168.0) * step(abs(fract(k.x / 34.0) - 0.5), 0.028) + within(k.y, 169.0, 171.5, 0.3);
    if (uLevel < -0.02 && !(a < ${f2(HALF + 0.1)} || (a > 63.9 && a < 80.1)) && ditch < 0.5) discard;
    if (k.y > ${f2(DIKE.top[0] + 1)}) discard;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float storm = uFlood;
    vec2 g = ripple(p, 0.021, vec2(0.006, 0.009)) * mix(0.10, 0.42, storm)
        + ripple(p.yx, 0.083, vec2(-0.013, 0.017)) * mix(0.12, 0.40, storm) * falloff(260.0, 60.0, dist)
        + ripple(p, 0.29, vec2(0.031, 0.024)) * mix(0.10, 0.26, storm) * falloff(120.0, 26.0, dist)
        + ripple(p.yx, 0.87, vec2(0.06, -0.05)) * 0.06 * falloff(55.0, 14.0, dist);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = clamp(dot(N, V), 0.02, 1.0);
    float F = 0.028 + 0.972 * pow(1.0 - NV, 5.0) * 0.92;
    float shade = duskAt(vW);
    vec3 lit = uAmbient * 1.6 + uSunCol * 0.75 * shade * shade;
    // Каналы буро-зелёные, паводок — глина
    float silt = texture2D(uNoise, p * 0.017 + uTime * 0.0018).r;
    vec3 body = mix(vec3(0.022, 0.040, 0.024), vec3(0.085, 0.074, 0.050) * (0.7 + 0.6 * silt), storm) * lit;
    // Склоны волн к солнцу светлее: без этого сверху вода кажется краской
    body *= 1.0 + clamp(dot(g, -uSunDir.xz) * 5.0, -0.45, 1.1);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.012;
    vec3 refl;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.16, -N.z * 0.24);
        float jitter = texture2D(uNoise, gl_FragCoord.xy / 64.0).a - 0.5;
        refl = vec3(0.0);
        float sum = 0.0;
        for (int i = -2; i <= 2; i++) {
            float q = (float(i) + jitter) / 2.0;
            float weight = exp(-q * q * 1.4);
            refl += min(textureLod(tDiffuse, clamp(uv + vec2(0.0, q * mix(0.012, 0.03, storm)), 0.002, 0.998), 1.0).rgb, vec3(3.0)) * weight;
            sum += weight;
        }
        refl /= sum;
    #else
        // Без зеркала: луч упирается либо в фасад своего берега, либо в небо
        vec3 r_ = normalize(R);
        refl = skyAt(r_, 0.05);
        vec2 o = outAt(k.x);
        float across = dot(r_.xz, o);
        float side = sign(across);
        float far = (side * ${f2(FRONT)} - k.y) / (abs(across) < 0.03 ? 0.03 * side : across);
        if (far > 0.0 && a < ${f2(FRONT)}) {
            float y = vW.y + r_.y * far;
            float s = k.x + dot(r_.xz, vec2(o.y, -o.x)) * far;
            vec4 house = rowAt(s, side);
            float sunny = max(-side * dot(uSunDir.xz, o), 0.0);
            vec3 tone = house.rgb * (uAmbient * 0.9 + uSunCol * sunny * 1.1);
            // Намёк на окна и белый карниз
            float win = within(fract(s / 1.7), 0.28, 0.72, 0.1) * within(fract(y / 3.4), 0.2, 0.78, 0.1);
            tone = mix(tone, vec3(0.05, 0.06, 0.07), win * 0.7);
            tone = mix(tone, vec3(0.6) * (uAmbient + uSunCol * sunny), falloff(0.7, 0.2, abs(y - house.a)) * 0.7);
            refl = mix(refl, tone, falloff(house.a + 0.5, house.a - 0.5, y));
            // Кроны вязов у самой воды
            float tree = texture2D(uNoise, vec2(s * 0.09, y * 0.05 + side)).r;
            refl = mix(refl, vec3(0.10, 0.16, 0.035) * (uAmbient + uSunCol * 0.7), smoothstep(0.50, 0.60, tree) * within(y, 3.6, 10.5, 1.2) * 0.85);
        }
    #endif
    vec3 col = mix(body, refl, clamp(F * mix(1.75, 1.35, storm), 0.0, 1.0));
    float s = max(dot(normalize(R), uSunDir), 0.0);
    col += uSunCol * (pow(s, 110.0) * 0.6 + pow(s, 1200.0) * 5.0) * shade * (1.0 - storm);
    if (storm > 0.01) {
        // Пена тянется по течению длинными рваными нитями
        vec2 flow = vec2(k.x + uTime * 1.5, k.y) + (texture2D(uNoise, p * 0.023 + uTime * 0.004).yz - 0.5) * 9.0;
        float run = texture2D(uNoise, flow * vec2(0.017, 0.12)).r * 0.55 + texture2D(uNoise, flow * vec2(0.10, 0.41)).r * 0.45;
        float wallFoam = falloff(1.3, 0.1, abs(a - ${f2(FRONT)}) + (run - 0.5) * 1.4) + falloff(1.0, 0.1, abs(a - ${f2(HALF)})) * 0.35;
        run *= 0.80 + 0.40 * texture2D(uNoise, p * 0.013).r;
        float foam = max(smoothstep(0.55, 0.82, run) * 0.62, clamp(wallFoam, 0.0, 1.0) * smoothstep(0.38, 0.6, run)) * storm;
        col = mix(col, vec3(0.62, 0.61, 0.56) * lit, foam * 0.72);
        // Кольца дождя
        for (int i = 0; i < 2; i++) {
            vec2 cell = (p + float(i) * vec2(3.7, 9.1)) * mat2(0.8, 0.6, -0.6, 0.8) * (1.1 + 0.5 * float(i));
            vec2 id = floor(cell);
            float beat = uTime * 1.3 + hash2(id);
            float t = fract(beat);
            vec2 at = 0.3 + 0.4 * vec2(hash2(id + floor(beat)), hash2(id.yx + floor(beat) + 3.0));
            float ring = length(fract(cell) - at) * 3.4;
            col += vec3(0.16) * lit * falloff(0.16, 0.0, abs(ring - t)) * (1.0 - t) * storm * falloff(52.0, 16.0, dist);
        }
    }
    vec4 haze = hazeAt(vW);
    gl_FragColor = vec4(mix(col, haze.rgb, haze.a), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Велосипедисты и надписи ────────────────────────────────────────────────

/**
 * Едущий человек. aLook — кожа и угол шатуна, aCoat — куртка и волосы,
 * aBike — рама и что впереди: 0 ничего, 1 корзина с букетом, 2 ящик с детьми.
 */
export const createRiderMaterial = () => surface({ vertexColors: true, metalness: 0, side: THREE.DoubleSide }, {
    key: 'rider',
    attributes: 'attribute float aGlow;\nattribute vec4 aLook;\nattribute vec4 aCoat;\nattribute vec4 aBike;',
    varyings: 'varying float vPart;\nflat varying vec3 vSkin;\nflat varying vec4 vCoat;\nflat varying vec3 vFrame;',
    pass: 'vPart = aGlow;\nvSkin = aLook.rgb;\nvCoat = aCoat;\nvFrame = aBike.rgb;',
    begin: /* glsl */ `
    {
        float load = aBike.a;
        if (aGlow > 0.5 && aGlow < 2.5) {
            // Нога от седла до педали: колено находится по двум длинам
            float side = aGlow < 1.5 ? 1.0 : -1.0;
            float turn = -aLook.w + (side > 0.0 ? 0.0 : 3.14159);
            vec2 hip = vec2(-0.22, 0.95);
            vec2 foot = vec2(-0.05, 0.30) + 0.17 * vec2(cos(turn), sin(turn)) + vec2(-0.02, 0.07);
            vec2 d = foot - hip;
            float l = min(length(d), 0.855);
            vec2 u = d / max(length(d), 0.001);
            float h = sqrt(max(0.43 * 0.43 - l * l * 0.25, 0.0));
            vec2 knee = hip + u * l * 0.5 + vec2(-u.y, u.x) * h;
            float t = position.y;
            vec2 at = t < 0.5 ? mix(hip, knee, t * 2.0) : mix(knee, foot, t * 2.0 - 1.0);
            transformed = vec3(at.x + position.x, at.y, position.z + side * mix(0.085, 0.115, t));
        }
        if (aGlow > 7.5 && aGlow < 8.5 && load < 1.5) transformed = vec3(0.0, 0.3, 0.0);
        if (aGlow > 8.5 && (load < 0.5 || load > 1.5)) transformed = vec3(0.0, 0.3, 0.0);
    }`,
    body: /* glsl */ `
{
    vec3 face = normalize(cross(dFdx(vW), dFdy(vW)));
    if (dot(face, cameraPosition - vW) < 0.0) face = -face;
    mN = face;
    vec3 c = diffuseColor.rgb;
    if (vPart < 0.5) c = vSkin;
    else if (vPart < 2.5) c = mix(vec3(0.025, 0.035, 0.065), vec3(0.18, 0.14, 0.10), fract(vCoat.a * 13.0));
    else if (vPart < 3.5) c = vCoat.rgb;
    else if (vPart < 5.5) c = mix(mix(vec3(0.02, 0.014, 0.010), vec3(0.34, 0.20, 0.07), fract(vCoat.a * 7.0)), vec3(0.62, 0.10, 0.06), step(0.86, vCoat.a));
    else if (vPart < 6.5) c = vFrame;
    diffuseColor.rgb = c * duskAt(vW);
    mRough = 0.75;
}`,
});

/** Вывески и полотнище: aKind.x = 1 — ткань, она разворачивается сверху вниз. */
export const createSignMaterial = () => surface({ metalness: 0, side: THREE.DoubleSide }, {
    key: 'signs',
    attributes: 'attribute vec2 aBoard;\nattribute vec2 aKind;',
    varyings: 'varying vec2 vBoard;\nvarying vec2 vKind;',
    begin: 'if (aKind.x > 0.5) transformed += normal * sin(position.y * 0.7 + position.x * 0.5 + uTime * 1.7) * 0.22 * aKind.y;',
    pass: 'vBoard = aBoard;\nvKind = aKind;',
    uniforms: 'uniform sampler2D uSigns;',
    body: /* glsl */ `
{
    if (vKind.x > 0.5 && vKind.y > uForce * 1.02) discard;
    vec3 ink = texture2D(uSigns, vBoard).rgb;
    float fold = 0.5 + 0.5 * sin(vW.x * 1.9 + vW.z * 1.9 + vW.y * 0.3 + uTime * 1.7);
    ink *= vKind.x > 0.5 ? 0.78 + 0.3 * fold : 0.86 + 0.24 * texture2D(uNoise, vW.zy * 0.11).r;
    ink = mix(ink, ink * 0.45, uCars * (1.0 - vKind.x) * 0.7);
    diffuseColor.rgb = ink * duskAt(vW + normalize(vWN) * 0.3);
    mGlow = ink * mix(0.02, 0.22, uLit) * (vKind.x > 0.5 ? 1.2 : 1.0) * (1.0 - uFlood);
    mRough = 0.7;
}`,
});

/** Лучи прожекторов: конус, видный по мгле. */
export const createBeamMaterial = () => new THREE.ShaderMaterial({
    uniforms: AMS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying float vK;\nvarying vec3 vN;\nvarying vec3 vW;\nvoid main() { vK = position.y; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uForce;\nvarying float vK;\nvarying vec3 vN;\nvarying vec3 vW;\nvoid main() { float face = abs(dot(normalize(vN), normalize(cameraPosition - vW))); gl_FragColor = vec4(vec3(0.62, 0.78, 1.0) * pow(face, 1.6) * (1.0 - vK) * (1.0 - vK) * 0.13 * uForce, 1.0); }',
});
