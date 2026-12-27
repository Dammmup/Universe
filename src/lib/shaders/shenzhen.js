import * as THREE from 'three';
import { BRANDS, CELLS, SIGNS } from '../portSigns';
import { ARM, BOX, HALL, LINES, LIT, LOOP, PATH, QUAY, RAILS, ROBOTS, SEA, SHOW, SUN } from '../shenzhenForms';
import { toWorld } from '../cityForms';
import { surfaceMaterial, thingMaterial } from './street';

/**
 * Шэньчжэнь на рассвете. Общие величины — в SZ, у каждого фактора своя:
 * uEco — воздух очистился, uIdle — производство ушло, uManual — роботы
 * стоят, uOffline — сети нет. uRun — время станков: замирает плавно вместе с
 * ними, uPark — насколько роботы опустили руки, uDown — сел ли рой дронов.
 */
export const SZ = {
    uNoise: { value: null },
    uSkyline: { value: null },
    uSigns: { value: null },
    uGlow: { value: null },
    uTime: { value: 0 },
    uRun: { value: 0 },
    uPark: { value: 0 },
    uDown: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(0.8, 0.4, 0.26) },
    uAmbient: { value: new THREE.Color(0.2, 0.21, 0.27) },
    uHorizon: { value: new THREE.Color('#8f7f86') },
    uZenith: { value: new THREE.Color('#3d4a63') },
    uSmog: { value: 1 },
    uEco: { value: 0 },
    uIdle: { value: 0 },
    uManual: { value: 0 },
    uOffline: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

export const SZ_COMMON = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uSkyline;
uniform sampler2D uGlow;
uniform float uTime;
uniform float uRun;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uSmog;
uniform float uEco;
uniform float uIdle;
uniform float uManual;
uniform float uOffline;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
/** Небо: пыльная полоса у горизонта, над ней холодная синева, у солнца красный отсвет. */
vec3 airAt(vec3 d) {
    float up = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, pow(up, 0.55));
    float s = max(dot(d, uSunDir), 0.0);
    float low = exp(-up * 5.0);
    // Рассвет теплее вокруг солнца, на другой стороне бухты ещё ночь
    c = mix(c, c * vec3(0.78, 0.92, 1.16), (1.0 - smoothstep(0.55, 0.98, s)) * 0.8);
    c += uSunCol * vec3(1.0, 0.72, 0.52) * (pow(s, 7.0) * 0.26 * low + pow(s, 60.0) * 0.42);
    return c;
}
vec3 skyAt(vec3 d, float soft) {
    vec4 k = textureLod(uSkyline, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.5), 0.0);
    float e = d.y / max(length(d.xz), 0.05);
    vec3 town = mix(k.rgb * uAmbient * 0.7, uHorizon, 0.55 * uSmog + 0.2);
    return mix(airAt(d), town, smoothstep(soft, -soft, e - k.a));
}
/** Огни причала на земле. */
vec3 glowAt(vec2 p) {
    vec2 uv = (p - vec2(${f2(LIT.cx)}, ${f2(LIT.cz)})) / vec2(${f2(LIT.x)}, ${f2(LIT.z)}) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec3(0.0);
    return textureLod(uGlow, uv, 0.0).rgb * (1.0 - 0.94 * uIdle) * mix(1.0, 0.55, uEco);
}
/**
 * Смог лежит слоем: у воды густой, на высоте крыш редеет. rgb — цвет воздуха
 * на этом луче, a — сколько его между глазом и точкой.
 */
vec4 smogAt(vec3 p) {
    vec3 v = p - cameraPosition;
    float dist = length(v);
    vec3 d = v / dist;
    float a = max(cameraPosition.y, 0.0) / 36.0;
    float b = max(p.y, 0.0) / 36.0;
    float k = abs(b - a) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
    float lumps = texture2D(uNoise, p.xz * 0.0021 + vec2(uTime * 0.0007, 0.0)).r * 0.6 + texture2D(uNoise, vec2(p.x + p.z, p.y * 2.2) * 0.0058 - vec2(uTime * 0.0011, 0.0)).r * 0.4;
    float thick = dist * (0.0031 * k * (0.35 + 1.3 * lumps) + 0.0005) * uSmog + dist * 0.00042;
    vec3 air = airAt(normalize(vec3(d.x, max(d.y, 0.012), d.z)));
    // Огни порта подсвечивают мглу снизу
    air += vec3(0.115, 0.070, 0.035) * exp(-b * 1.6) * smoothstep(${f2(QUAY.x + 30)}, ${f2(QUAY.x - 40)}, p.x) * smoothstep(-330.0, -150.0, p.z) * uSmog * (1.0 - uIdle);
    return vec4(air, 1.0 - exp(-thick));
}
/** Ржавчина: потёками сверху вниз, гуще внизу. */
float rustAt(vec3 p, vec3 n) {
    if (uIdle < 0.02) return 0.0;
    float a = texture2D(uNoise, vec2((p.x + p.z) * 0.31, p.y * 0.045)).r;
    float b = texture2D(uNoise, vec2(p.x + p.z * 0.7, p.y + p.z * 0.3) * 0.13).r;
    return smoothstep(0.92, 1.16, uIdle * 1.02 + (a - 0.5) * 0.9 + (b - 0.5) * 0.9 + n.y * 0.05);
}
vec3 rustTone(vec3 p) {
    float a = texture2D(uNoise, vec2(p.x + p.z, p.y) * 0.47).r;
    return mix(vec3(0.115, 0.045, 0.020), vec3(0.290, 0.125, 0.050), a);
}
vec3 leafTone(vec3 p) {
    float a = texture2D(uNoise, vec2(p.x * 0.8 + p.z * 0.6, p.z * 0.8 - p.x * 0.6 + p.y * 0.9) * 0.053).r;
    float b = texture2D(uNoise, vec2(p.x + p.y * 0.5, p.z + p.y * 0.8) * 0.41).r;
    return mix(vec3(0.030, 0.070, 0.018), vec3(0.115, 0.185, 0.050), a * 0.5 + b * 0.5) * (0.6 + 0.7 * b);
}
`;

/** Туман этого города: смог вместо однородной дымки. */
const AIR = '{ vec4 smog = smogAt(vW); gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(smog.rgb, 1.0)).rgb, smog.a); }';
const surface = (options, { key, ...rest }) => surfaceMaterial(options, { key: `shenzhen-${key}`, env: SZ, common: SZ_COMMON, vertex: 'uniform float uEco;\nuniform float uIdle;\nuniform float uRun;\nuniform float uPark;', air: AIR, ...rest });

/** Как порт освещает людей: прожекторы, цех и смог. */
export const SZ_FOLK = {
    key: 'shenzhen',
    common: SZ_COMMON,
    air: AIR,
    light: 'mGlow += diffuseColor.rgb * (glowAt(vW.xz + N.xz * 2.4) * 0.30 + glowAt(vW.xz) * 0.18) * exp(-max(vW.y - 7.0, 0.0) * 0.12) * (0.4 + 0.6 * vSky);',
};

/** Предметы: ловят свет прожекторов, без работы ржавеют; rust — насколько, lit — сколько света берут с земли. */
export const createThingMaterial = ({ form = '', dark = 'uIdle', rust = 1, lit = 0.36, coat = '', ...rest } = {}) => thingMaterial({
    key: 'shenzhen', env: SZ, common: SZ_COMMON, dark, form, air: AIR,
    // Морской воздух не щадит краску: потёки есть и у работающего порта
    paint: !rust ? '' : `diffuseColor.rgb *= vGlow > 0.02 ? 1.0 : 0.70 + 0.55 * texture2D(uNoise, vec2((vW.x + vW.z) * 0.17, vW.y * 0.035)).r;
        diffuseColor.rgb = mix(diffuseColor.rgb, rustTone(vW), rustAt(vW, normalize(vWN)) * step(vGlow, 59.0) * ${rust.toFixed(2)});${coat}`,
    light: `
        if (vGlow > 0.05 && vGlow < 39.0) diffuseColor.rgb *= 1.0 - 0.85 * ${dark};
        thingGlow += diffuseColor.rgb * glowAt(vW.xz) * exp(-max(vW.y - 7.0, 0.0) * 0.12) * ${lit.toFixed(2)};`,
    ...rest,
});

/** Обшивка судна: швы листов, вмятины между шпангоутами, потёки от шпигатов, марки углубления. */
export const HULL_COAT = /* glsl */ `
if (vGlow < 0.02 && abs(normalize(vWN).y) < 0.75 && vW.y < 8.5) {
    float hw = length(fwidth(vW)) + 0.004;
    vec2 sheet = vec2(vW.z / 7.4, vW.y / 1.9);
    vec2 se = min(fract(sheet), 1.0 - fract(sheet)) * vec2(7.4, 1.9);
    float weld = 1.0 - smoothstep(0.02, 0.05 + hw, min(se.x, se.y));
    float dent = 0.5 + 0.5 * sin(vW.z * 7.6);
    vec4 hs = texture2D(uNoise, vec2(vW.z * 0.21, vW.y * 0.028));
    diffuseColor.rgb *= (0.86 + 0.34 * hash2(floor(sheet))) * (1.0 - 0.35 * weld * falloff(0.5, 0.1, hw)) * (1.0 - 0.10 * dent * falloff(0.2, 0.04, hw));
    float drip = smoothstep(0.60, 0.80, hs.r * 0.7 + hs.g * 0.4) * smoothstep(-3.0, 4.0, vW.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.080, 0.036), drip * 0.55);
    float salt = smoothstep(0.55, 0.75, texture2D(uNoise, vW.zy * vec2(0.09, 0.3)).r) * falloff(1.6, -2.4, vW.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.36, 0.36), salt * 0.35);
    float mark = within(vW.z, -22.4, -21.9, 0.03) * step(0.5, fract(vW.y / 0.6)) * step(vW.y, 3.2);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7), mark * falloff(0.4, 0.1, hw));
}`;

// ─── Небо ───────────────────────────────────────────────────────────────────

/**
 * Свой купол: тот же airAt, что и в смоге, поэтому даль тает без границы.
 * Рисуется последним на самой дальней глубине — только там, где пусто.
 */
export const createDawnMaterial = () => new THREE.ShaderMaterial({
    uniforms: SZ,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: /* glsl */ `
${SZ_COMMON}
varying vec3 vDir;
void main() {
    vec3 d = normalize(vDir);
    vec3 col = airAt(vec3(d.x, max(d.y, 0.0), d.z));
    float up = max(d.y, 0.0);
    // Перистые полосы ловят солнце снизу
    vec2 q = d.xz / (up + 0.14);
    float a = texture2D(uNoise, vec2(q.x * 0.10 + q.y * 0.03, q.y * 0.34) + uTime * 0.0006).r;
    float b = texture2D(uNoise, vec2(q.x * 0.31 - q.y * 0.05, q.y * 0.92) + uTime * 0.0011).r;
    float wisp = smoothstep(0.50, 0.82, a * 0.66 + b * 0.40) * smoothstep(0.04, 0.22, up);
    float s = max(dot(d, uSunDir), 0.0);
    col = mix(col, uHorizon * 1.06 + uSunCol * (0.10 + 0.35 * pow(s, 3.0)), wisp * mix(0.42, 0.55, uEco));
    // Диск: сквозь смог — тусклый и красный, по чистому воздуху — слепящий
    float ang = acos(min(s, 1.0));
    float disk = smoothstep(0.0265, 0.0240, ang);
    vec3 dim = mix(vec3(1.05, 0.10, 0.045), vec3(1.25, 0.25, 0.09), smoothstep(-0.02, 0.02, d.y - uSunDir.y));
    col = mix(col, mix(vec3(2.4, 1.9, 1.3), dim, clamp(uSmog, 0.0, 1.0)), disk);
    col += uSunCol * exp(-ang * 14.0) * mix(0.55, 0.22, uSmog);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
}`,
});

// ─── Башни ──────────────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    float show = floor(vStyle.z + 0.5);
    vec2 p = vWall.xy;
    float tall = vWall.w;
    vec3 n = normalize(vWN);
    vec3 ray = normalize(vW - cameraPosition);
    float w = max(length(fwidth(vW)) * 0.6, 0.003);
    vec4 stain = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.35) * 0.041);
    vec3 wall = diffuseColor.rgb * (0.80 + 0.35 * stain.r);
    float glass = 0.0;
    vec3 lamp = vec3(0.0);
    float busy = 1.0 - 0.72 * uIdle * step(0.35, hash1(seed * 2.3));
    if (kind > 8.5) {
        // Крыши: бетон с техникой, а в зелёном городе — сады
        float cell = hash2(floor(vW.xz / 2.6) + seed);
        wall = mix(vec3(0.24, 0.24, 0.25), diffuseColor.rgb, 0.3) * (0.7 + 0.5 * cell);
        wall = mix(wall, leafTone(vW), uEco * smoothstep(0.30, 0.42, cell));
    } else {
        // Сетка этажей; у каждого вида свои окна
        float floor_ = 3.9;
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / (kind > 4.5 ? 3.3 : 2.2) + 0.5)), floor_);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float crisp = falloff(1.2, 0.35, max(fw.x, fw.y));
        float pane = kind > 4.5 ? within(f.x, 0.22, 0.80, fw.x) * within(f.y, 0.28, 0.82, fw.y) : within(f.x, 0.05, 0.95, fw.x) * within(f.y, 0.14, 0.98, fw.y);
        pane = mix(kind > 4.5 ? 0.34 : 0.78, pane, crisp);
        glass = pane;
        float warm = hash2(id + 7.0 + seed);
        float on = kind > 4.5 ? step(0.62, hash2(id + seed)) : step(0.66, hash2(vec2(floor(id.x / 3.0), id.y) + seed));
        on = mix(0.34, on, crisp);
        lamp = mix(vec3(1.0, 0.66, 0.34), vec3(0.74, 0.88, 1.0), step(kind > 4.5 ? 0.75 : 0.30, warm)) * pane * on * (kind > 5.5 ? 0.55 : 0.32) * busy;
        if (kind < 0.5) {
            // Рёбра из стали от земли до шпиля
            float rib = 1.0 - smoothstep(0.10, 0.16 + w, abs(fract(p.x / 6.6) - 0.5));
            wall = mix(wall, vec3(0.62, 0.68, 0.74), rib);
            glass *= 1.0 - rib;
            lamp *= 1.0 - rib;
        } else if (kind < 1.5) {
            // «Весенний побег бамбука»: тонкие рёбра сходятся к вершине
            float rib = 1.0 - smoothstep(0.12, 0.2 + w * 0.4, abs(fract(p.x / vWall.z * 28.0) - 0.5));
            wall = mix(wall, vec3(0.66, 0.72, 0.76), rib * 0.9);
            glass *= 1.0 - rib;
        } else if (kind > 5.5) {
            // Общежитие: плитка в потёках, решётки, бельё на балконах
            float streak = texture2D(uNoise, vec2((vW.x + vW.z) * 0.36, vW.y * 0.02 + seed)).r;
            wall = mix(wall, vec3(0.09, 0.09, 0.085), smoothstep(0.48, 0.82, streak) * 0.55);
            float cloth = within(f.x, 0.08, 0.92, fw.x) * within(f.y, 0.04, 0.24, fw.y) * step(0.35, hash2(id * 1.7 + seed)) * crisp;
            wall = mix(wall, 0.45 + 0.4 * cos(6.283 * (hash2(id + 2.0) + vec3(0.0, 0.35, 0.65))), cloth * 0.8 * (1.0 - uIdle));
        } else if (kind > 2.5 && kind < 3.5) {
            wall = mix(wall, vec3(0.75, 0.58, 0.16), within(f.y, 0.0, 0.10, fw.y) * step(mod(id.y, 6.0), 0.5));
        }
        // Зелёный город: сады на фасадах, гуще у земли
        float grow = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.019 + seed * 0.13).r * 0.7 + stain.g * 0.4;
        float garden = uEco * smoothstep(0.52, 0.62, grow + 0.12 - 0.10 * p.y / max(tall, 1.0)) * mix(1.0, step(0.5, fract(p.y / (floor_ * 2.0))) * 0.6 + 0.4, 0.7);
        vec3 R = reflect(ray, normalize(n + (stain.xyz - 0.5) * 0.06));
        float F = 0.10 + 0.80 * pow(1.0 - max(-dot(ray, n), 0.0), 3.0);
        wall = mix(wall, vec3(0.030, 0.038, 0.046), glass * 0.9);
        wall = mix(wall, leafTone(vW), garden);
        mGlow = airAt(vec3(R.x, abs(R.y), R.z)) * F * glass * (kind > 4.5 ? 0.35 : 1.0) * (1.0 - garden) + lamp * (1.0 - garden) * mix(1.0, 0.35, uEco);
        // Световое шоу: все башни на одной волне, каждая своим рисунком
        if (show > 0.5) {
            float tone = fract(uTime * 0.012 + vW.x * 0.0016 + p.y * 0.0012 + hash1(seed) * 0.55);
            vec3 c = tone < 0.4 ? mix(vec3(0.02, 0.72, 1.0), vec3(0.08, 0.22, 1.0), tone / 0.4) : tone < 0.7 ? mix(vec3(0.08, 0.22, 1.0), vec3(1.0, 0.06, 0.34), (tone - 0.4) / 0.3) : tone < 0.85 ? mix(vec3(1.0, 0.06, 0.34), vec3(1.0, 0.42, 0.06), (tone - 0.7) / 0.15) : mix(vec3(1.0, 0.42, 0.06), vec3(0.02, 0.72, 1.0), (tone - 0.85) / 0.15);
            float line = 1.0;
            if (show < 1.5) {
                float bar = floor(p.x / 3.3);
                line = smoothstep(0.03, -0.01, p.y / tall - (0.30 + 0.62 * abs(sin(uTime * 0.55 + bar * 0.8 + seed)))) * within(fract(p.x / 3.3), 0.2, 0.8, w * 0.3);
            } else if (show < 2.5) line = smoothstep(0.1, 0.9, sin(p.y * 0.16 - uTime * 1.3 + p.x * 0.11));
            else if (show < 3.5) line = step(0.72, hash2(floor(p / vec2(3.3, 3.9)) + floor(uTime * 1.6 + hash2(floor(p / vec2(3.3, 3.9))) * 3.0))) * 1.1;
            else line = smoothstep(0.62, 0.95, sin(p.y * 0.21 - uTime * 1.1)) + 0.25;
            float ledger = mix(0.7, within(f.y, 0.0, 0.42, fw.y) * 1.6, crisp);
            mGlow += c * line * ledger * 1.35 * (1.0 - uOffline) * busy * mix(1.0, 0.16, uEco) * (0.6 + 0.4 * smoothstep(0.0, 30.0, p.y));
        }
    }
    diffuseColor.rgb = max(wall, vec3(0.001));
    mN = n;
    mRough = mix(0.8, 0.3, glass);
}
`;
export const createCityMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'city', attributes: 'attribute vec4 aWall;\nattribute vec3 aStyle;', varyings: 'varying vec4 vWall;\nvarying vec3 vStyle;', pass: 'vWall = aWall;\nvStyle = aStyle;', body: FACADE,
});

// ─── Земля и вода ───────────────────────────────────────────────────────────

const LOOP_MID = (LOOP.x0 + LOOP.x1) / 2;
const LOOP_R = (LOOP.x1 - LOOP.x0) / 2;
const GATE = toWorld(HALL, [0, 0, HALL.deep]);
const CONCRETE = /* glsl */ `
{
    vec2 p = vW.xz;
    vec3 n = normalize(vWN);
    float dist = length(vW - cameraPosition);
    vec3 ray = (vW - cameraPosition) / dist;
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.6 + 0.006;
    vec4 n0 = texture2D(uNoise, p * 0.023);
    vec4 n1 = texture2D(uNoise, p.yx * 0.11);
    vec4 n2 = texture2D(uNoise, p * 0.73);
    if (n.y < 0.5) {
        // Стенка причала: бетон, мокрая кромка, водоросли
        float wet = falloff(1.6, 0.3, vW.y - ${f2(SEA)} + (texture2D(uNoise, vec2(p.x + p.y, vW.y) * 0.2).r - 0.5));
        vec3 c = vec3(0.21, 0.20, 0.19) * (0.6 + 0.7 * texture2D(uNoise, vec2((p.x + p.y) * 0.2, vW.y * 0.06)).r);
        diffuseColor.rgb = mix(c, vec3(0.030, 0.042, 0.028), wet);
        mGlow = vec3(0.0);
        mN = n;
    } else {
        // Плиты по пять метров, трещины, следы шин
        vec2 slab = p / 5.0;
        vec2 id = floor(slab);
        vec2 e = min(fract(slab), 1.0 - fract(slab)) * 5.0;
        float seam = 1.0 - smoothstep(0.03, 0.045 + w * 1.2, min(e.x, e.y));
        vec3 c = mix(vec3(0.150, 0.150, 0.155), vec3(0.235, 0.230, 0.222), hash2(id) * 0.5 + n0.r * 0.5) * (0.72 + 0.42 * n1.r) * (0.88 + 0.24 * n2.r);
        float crack = (1.0 - smoothstep(0.004, 0.012 + w * 0.1, abs(n0.g * 0.6 + n1.b * 0.4 - 0.5))) * step(0.55, hash2(id + 3.0)) * falloff(0.10, 0.03, w);
        c *= 1.0 - 0.55 * max(seam * falloff(0.4, 0.06, w), crack);
        c = mix(c, vec3(0.045, 0.042, 0.040), smoothstep(0.52, 0.86, n0.b * 0.5 + n1.g * 0.5) * 0.55);
        // Петля тележек: колеи и путеводная линия, по которой бегут импульсы
        vec2 arc = p - vec2(${f2(LOOP_MID)}, p.y > ${f2(LOOP.z0)} ? ${f2(LOOP.z0)} : ${f2(LOOP.z1)});
        float straight = step(${f2(LOOP.z1)}, p.y) * step(p.y, ${f2(LOOP.z0)});
        float off = mix(abs(length(arc) - ${f2(LOOP_R)}), min(abs(p.x - ${f2(LOOP.x0)}), abs(p.x - ${f2(LOOP.x1)})), straight);
        float path = mix(atan(arc.y, arc.x) * ${f2(LOOP_R)}, p.x < ${f2(LOOP_MID)} ? -p.y : p.y, straight);
        c = mix(c, vec3(0.050, 0.050, 0.053), (within(off, 0.8, 1.45, 0.12)) * (0.35 + 0.4 * n1.r));
        float guide = 1.0 - smoothstep(0.05, 0.07 + w, off);
        float pulse = exp(-pow((fract(path / 14.0 - uTime * 0.5) - 0.5) * 9.0, 2.0));
        vec3 beacon = vec3(0.10, 0.62, 1.0) * guide * (0.10 + 1.3 * pulse) * (1.0 - max(uOffline, max(uIdle, uManual))) * step(p.y, ${f2(LOOP.z0 + LOOP_R + 1)}) * step(${f2(LOOP.z1 - LOOP_R - 1)}, p.y);
        c = mix(c, vec3(0.62), guide * 0.5);
        // Рельсы кранов в пазах
        float rail = min(abs(p.x - ${f2(RAILS[0])}), abs(p.x - ${f2(RAILS[1])}));
        float yard = step(p.y, -22.0);
        c = mix(c, vec3(0.030, 0.028, 0.027), (1.0 - smoothstep(0.16, 0.18 + w, rail)) * yard);
        float steel = (1.0 - smoothstep(0.055, 0.07 + w, rail)) * yard;
        c = mix(c, vec3(0.34, 0.33, 0.33), steel);
        // Разметка: полосы у кромки, рамки под штабеля, стрелки у ворот
        float edge = within(p.x, ${f2(QUAY.x - 1.7)}, ${f2(QUAY.x - 0.5)}, w);
        c = mix(c, step(0.5, fract((p.x + p.y) / 1.9)) > 0.5 ? vec3(0.60, 0.42, 0.045) : vec3(0.05), edge * (0.35 + 0.6 * n2.r));
        vec2 cell = vec2(mod(p.x + 12.2, 25.0), mod(p.y + 32.0, 61.0) - 61.0);
        float slot = step(p.x, -11.0) * step(p.y, -31.0) * step(cell.x, 18.0);
        float lines = max(1.0 - smoothstep(0.05, 0.07 + w, abs(mod(cell.x, 2.78) - 0.05)), 0.0) * slot * falloff(0.5, 0.12, w);
        c = mix(c, vec3(0.52, 0.52, 0.48), lines * 0.45 * n2.r * 1.4);
        vec2 g = p - vec2(${f2(GATE[0])}, ${f2(GATE[2])});
        g = vec2(g.x * ${f2(Math.cos(HALL.turn))} - g.y * ${f2(Math.sin(HALL.turn))}, g.x * ${f2(Math.sin(HALL.turn))} + g.y * ${f2(Math.cos(HALL.turn))});
        float zebra = step(0.5, fract(g.x / 1.2)) * within(g.y, 1.2, 3.4, w) * step(abs(g.x), 14.0);
        c = mix(c, vec3(0.56, 0.42, 0.07), zebra * (0.25 + 0.6 * smoothstep(0.35, 0.6, n2.r * 0.6 + n1.r * 0.4)) * 0.7);
        // Без работы в швах и трещинах пробивается трава, под штабелями — ржавые пятна
        float weed = uIdle * smoothstep(0.42, 0.62, n1.r * 0.6 + n2.r * 0.45 + 0.34 * max(seam, crack) - 0.10) * smoothstep(0.42, 0.56, n0.r + 0.22 * seam);
        c = mix(c, vec3(0.20, 0.10, 0.05), uIdle * smoothstep(0.55, 0.75, n0.b * 0.6 + n1.g * 0.4) * 0.5);
        c = mix(c, leafTone(vW) * vec3(1.35, 1.15, 0.9), weed);
        // Зелёный город: между дорожками газон
        float lawn = uEco * smoothstep(0.47, 0.50, n0.r * 0.7 + n0.b * 0.36) * step(p.x, -4.8) * smoothstep(1.0, 3.0, length((p - vec2(${f2(PATH.x)}, ${f2(PATH.z)})) / vec2(3.4, 1.8)));
        c = mix(c, leafTone(vW), lawn);
        float pool = smoothstep(0.500, 0.535, textureLod(uNoise, p * 0.026 + 0.37, 2.5).r * 0.86 + textureLod(uNoise, p.yx * 0.10, 2.0).b * 0.14) * (1.0 - lawn) * (1.0 - weed);
        c *= 1.0 - 0.55 * pool;
        vec2 tilt = (n2.yz - 0.5) * mix(0.30, 0.03, pool);
        mN = normalize(vec3(tilt.x, 1.0, tilt.y));
        vec3 R = reflect(ray, mN);
        R.y = abs(R.y) + 0.01;
        float F = 0.03 + 0.97 * pow(1.0 - clamp(-dot(ray, mN), 0.02, 1.0), 4.6);
        diffuseColor.rgb = c;
        // Солнце ниже источника теней, поэтому блик считается отдельно, а не материалом
        float glint = pow(max(dot(R, uSunDir), 0.0), mix(24.0, 260.0, pool)) * mix(0.10, 2.4, pool);
        mGlow = (airAt(R) + uSunCol * glint) * F * mix(0.10, 1.9, pool) + (c + 0.05 * pool) * glowAt(p) * 0.62 + beacon;
        mRough = 0.92;
    }
}
`;
export const createQuayMaterial = () => surface({ metalness: 0 }, { key: 'quay', body: CONCRETE });

/** Холмы, отмели, набережная: сквозь смог — силуэты, в чистом воздухе — лес. */
export const createLandMaterial = () => surface({ metalness: 0 }, {
    key: 'land',
    body: /* glsl */ `
{
    vec3 n = normalize(vWN);
    vec4 n0 = texture2D(uNoise, vW.xz * 0.011);
    vec4 n1 = texture2D(uNoise, vW.zx * 0.057);
    vec3 dirt = mix(vec3(0.130, 0.110, 0.085), vec3(0.200, 0.175, 0.140), n1.r);
    vec3 wood = mix(vec3(0.026, 0.044, 0.022), vec3(0.075, 0.100, 0.040), n1.r * 0.6 + n0.r * 0.4) * (0.6 + 0.8 * texture2D(uNoise, vW.xz * 0.21).r);
    float trees = smoothstep(2.0, 9.0, vW.y + (n0.g - 0.5) * 14.0);
    vec3 c = mix(dirt, wood, max(trees * 0.75, uEco * smoothstep(-1.0, 1.5, vW.y)));
    c = mix(c, wood * 1.5, uEco * 0.6);
    diffuseColor.rgb = mix(c, vec3(0.05, 0.045, 0.04), falloff(0.6, -0.8, vW.y - ${f2(SEA + 0.4)}));
    mN = normalize(n + vec3(n1.y - 0.5, 0.0, n1.z - 0.5) * 0.6);
    mRough = 0.95;
}`,
});

export const bayFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uFog;
uniform vec2 uFogRange;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${SZ_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return texture2D(uNoise, p * s + v * uTime).yz - 0.5; }
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    // Зыбь мелкая: бухта закрыта, штиль на рассвете
    vec2 g = ripple(p, 0.012, vec2(0.004, 0.006)) * 0.12 + ripple(p.yx, 0.061, vec2(-0.010, 0.013)) * 0.13 * falloff(420.0, 90.0, dist) + ripple(p, 0.23, vec2(0.021, 0.028)) * 0.10 * falloff(170.0, 30.0, dist) + ripple(p.yx, 0.71, vec2(0.05, -0.04)) * 0.06 * falloff(70.0, 16.0, dist);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = clamp(dot(N, V), 0.02, 1.0);
    float F = 0.025 + 0.975 * pow(1.0 - NV, 5.0) * 0.92;
    vec3 body = mix(vec3(0.032, 0.042, 0.036), vec3(0.012, 0.085, 0.100), uEco) * (uAmbient * 3.0 + uSunCol * 0.5);
    body += glowAt(p) * vec3(0.020, 0.028, 0.024);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.012;
    vec3 refl;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.12, -N.z * 0.20);
        float jitter = texture2D(uNoise, gl_FragCoord.xy / 64.0).a - 0.5;
        refl = vec3(0.0);
        float sum = 0.0;
        for (int i = -2; i <= 2; i++) {
            float k = (float(i) + jitter) / 2.0;
            float weight = exp(-k * k * 1.4);
            refl += min(textureLod(tDiffuse, clamp(uv + vec2(0.0, k * 0.022), 0.002, 0.998), 1.2).rgb, vec3(4.0)) * weight;
            sum += weight;
        }
        refl /= sum;
    #else
        refl = skyAt(normalize(R), 0.05);
        // Полосы от огней города и кранов
        float streak = pow(texture2D(uNoise, vec2(atan(p.x - cameraPosition.x, cameraPosition.z - p.y) * 3.1, 0.3)).r, 5.0) * smoothstep(60.0, 190.0, dist);
        refl += mix(vec3(0.10, 0.45, 1.0), vec3(1.0, 0.18, 0.45), texture2D(uNoise, vec2(atan(p.x, -p.y) * 1.3, 0.7)).r) * streak * 5.0 * (1.0 - uOffline) * (1.0 - 0.8 * uEco) * (1.0 - 0.6 * uIdle);
    #endif
    vec3 col = mix(body, refl, clamp(F * 1.7, 0.0, 1.0));
    // Дорожка от солнца
    float s = max(dot(normalize(R), uSunDir), 0.0);
    col += uSunCol * (pow(s, 90.0) * 1.1 + pow(s, 900.0) * 6.0 * mix(0.6, 1.0, uEco));
    // Нефтяная плёнка у причала, пока воздух и вода грязные
    float film = smoothstep(0.56, 0.70, texture2D(uNoise, p * 0.027 + uTime * 0.0012).r * 0.6 + texture2D(uNoise, p.yx * 0.09).r * 0.4) * falloff(60.0, 14.0, p.x) * uSmog * (1.0 - uEco);
    float hue = texture2D(uNoise, p * 0.05 + g).g * 5.0 + NV * 4.0;
    col += (0.5 + 0.5 * cos(6.283 * (hue + vec3(0.0, 0.33, 0.67)))) * film * 0.028;
    vec4 smog = smogAt(vW);
    gl_FragColor = vec4(mix(col, smog.rgb, smog.a), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Контейнеры ─────────────────────────────────────────────────────────────

const [BX, BY] = CELLS.brands;
/** Гофра, двери, имя линии; цвет — у каждого экземпляра свой, из него же и номер. */
export const createBoxMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'box',
    attributes: 'attribute float aGlow;',
    varyings: 'flat varying float vFace;\nflat varying float vPick;\nvarying vec3 vL;',
    pass: `vFace = aGlow;
    vL = position;
    #ifdef USE_INSTANCING_COLOR
        vPick = fract(dot(instanceColor, vec3(91.7, 37.1, 53.3)) * 13.7);
    #else
        vPick = 0.3;
    #endif`,
    uniforms: 'uniform sampler2D uSigns;',
    body: /* glsl */ `
{
    vec3 face = normalize(cross(dFdx(vW), dFdy(vW)));
    if (dot(face, cameraPosition - vW) < 0.0) face = -face;
    float w = length(fwidth(vL)) * 0.6 + 0.002;
    float near = falloff(0.10, 0.02, w);
    vec4 grime = texture2D(uNoise, vec2(vL.z * 0.12 + vPick * 7.0, vL.y * 0.09 + vL.x * 0.2));
    vec4 fine = texture2D(uNoise, vec2(vL.z + vL.x * 1.7, vL.y * 0.4) * 0.6 + vPick * 3.0);
    vec3 c = diffuseColor.rgb * (0.70 + 0.45 * grime.r);
    float groove = 0.0;
    if (vFace < 0.5) {
        // Борт: гофра и имя
        groove = sin(vL.z * 21.0);
        float side = sign(vL.x);
        vec2 q = vec2(0.5 - side * vL.z / 8.6, (vL.y - 0.62) / 1.25);
        float brand = floor(vPick * ${f2(BRANDS.length - 0.01)});
        if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
            vec2 at = vec2(${f2(BX)} + (mod(brand, 2.0) + q.x) * 512.0, ${f2(BY)} + (floor(brand / 2.0) + 1.0 - q.y) * 112.0);
            float ink = texture2D(uSigns, vec2(at.x / ${f2(SIGNS[0])}, 1.0 - at.y / ${f2(SIGNS[1])})).r;
            c = mix(c, dot(c, vec3(0.33)) > 0.36 ? vec3(0.06, 0.10, 0.20) : vec3(0.78), ink * 0.92);
        }
        float frame = max(step(5.95, abs(vL.z)), max(step(vL.y, 0.14), step(${f2(BOX.tall - 0.12)}, vL.y)));
        c *= 1.0 - 0.28 * frame;
        groove *= 1.0 - frame;
    } else if (vFace < 2.5) {
        // Торец: створки, штанги замков, таблички
        float leaf = abs(vL.x);
        c *= 1.0 - 0.6 * (1.0 - smoothstep(0.012, 0.02 + w, leaf)) * step(vFace, 1.5);
        float bars = (1.0 - smoothstep(0.025, 0.035 + w, abs(leaf - 0.36))) + (1.0 - smoothstep(0.025, 0.035 + w, abs(leaf - 0.86)));
        c = mix(c, vec3(0.42), clamp(bars, 0.0, 1.0) * step(vFace, 1.5) * 0.8 * falloff(0.16, 0.05, w));
        float tag = within(vL.x, 0.44, 0.80, w) * within(vL.y, 1.5, 2.1, w);
        c = mix(c, vec3(0.70), tag * step(0.3, fract(vL.y * 9.0)) * step(vFace, 1.5) * 0.7);
        c *= 1.0 - 0.3 * max(step(1.12, leaf), max(step(vL.y, 0.12), step(${f2(BOX.tall - 0.1)}, vL.y)));
        groove = step(1.5, vFace) * sin(vL.x * 21.0);
    } else {
        groove = sin(vL.z * 15.0) * 0.5;
        c *= 0.86 + 0.3 * fine.r;
    }
    // Возраст: царапины и потёки, у каждого свои
    float old = smoothstep(0.60, 0.82, fine.r * 0.55 + grime.g * 0.5 + vPick * 0.12);
    c = mix(c, vec3(0.20, 0.085, 0.040), max(old * 0.55, rustAt(vW, face) * 0.92));
    c *= 1.0 - 0.20 * near * (0.5 - 0.5 * groove);
    vec3 along = vFace < 0.5 || vFace > 2.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    mN = normalize(face + along * groove * 0.22 * near);
    // Щели между рядами темнее верха штабеля
    float open_ = smoothstep(-1.0, 7.0, vW.y);
    diffuseColor.rgb = c * mix(0.62, 1.0, max(open_, step(2.5, vFace)));
    mGlow = diffuseColor.rgb * glowAt(vW.xz + face.xz * 2.0) * (vFace > 2.5 ? 0.55 : 0.42) * exp(-max(vW.y - 14.0, 0.0) * 0.05);
    vec3 ray = normalize(vW - cameraPosition);
    vec3 R = reflect(ray, mN);
    mGlow += airAt(vec3(R.x, abs(R.y), R.z)) * (0.015 + 0.24 * pow(1.0 - abs(dot(ray, face)), 5.0));
    mRough = 0.6;
}`,
});

// ─── Цех ────────────────────────────────────────────────────────────────────

/** Рука-робот: шейдер складывает цепочку звеньев. Без работы руки опускаются. */
export const createRobotMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'robot',
    attributes: 'attribute float aGlow;\nattribute vec4 aLook;',
    varyings: 'varying float vPart;\nvarying float vWork;',
    begin: /* glsl */ `
    {
        vPart = aGlow;
        // aLook: зерно, сдвиг такта, размах поворота
        float beat = uRun * (0.85 + aLook.x * 0.3) + aLook.y * 6.283;
        float swing = clamp(sin(beat) * 2.6, -1.0, 1.0);
        float reach = 0.5 - 0.5 * cos(beat * 2.0);
        vWork = (1.0 - uPark) * step(0.8, abs(swing));
        float a0 = mix(swing * aLook.z, 0.0, uPark);
        float a1 = mix(0.12 + 0.42 * reach, -0.42, uPark);
        float a2 = mix(0.42 - 0.72 * reach, -1.05, uPark);
        vec3 q = transformed;
        if (aGlow > 1.5 && aGlow < 4.5) {
            vec2 up = vec2(sin(a1), cos(a1));
            vec2 fore = vec2(cos(a2), sin(a2));
            vec2 joint = vec2(0.0, ${f2(ARM.base)});
            if (aGlow > 2.5) joint += up * ${f2(ARM.upper)};
            if (aGlow > 3.5) joint += fore * ${f2(ARM.fore)};
            vec2 local = aGlow < 2.5 ? vec2(q.x * up.y + q.y * up.x, q.y * up.y - q.x * up.x) : aGlow < 3.5 ? vec2(q.x * fore.x - q.y * fore.y, q.x * fore.y + q.y * fore.x) : q.xy;
            q.xy = joint + local;
        }
        if (aGlow > 0.5) q.xz = vec2(q.x * cos(a0) + q.z * sin(a0), q.z * cos(a0) - q.x * sin(a0));
        transformed = q;
    }`,
    body: /* glsl */ `
{
    vec3 face = normalize(cross(dFdx(vW), dFdy(vW)));
    if (dot(face, cameraPosition - vW) < 0.0) face = -face;
    mN = face;
    diffuseColor.rgb = mix(diffuseColor.rgb, rustTone(vW), rustAt(vW, face) * 0.8);
    mGlow = diffuseColor.rgb * glowAt(vW.xz) * (0.34 + 0.34 * max(face.y, 0.0));
    if (vPart > 4.5) mGlow = mix(vec3(0.1, 2.6, 0.7), vec3(2.6, 0.9, 0.1), step(0.5, uManual)) * (1.0 - uIdle);
    mRough = 0.45;
}`,
});

/** Телевизоры на ленте показывают проверочные картинки. */
export const createTvMaterial = () => surface({ vertexColors: true, metalness: 0 }, {
    key: 'tv',
    attributes: 'attribute float aGlow;',
    varyings: 'varying float vScreen;\nvarying vec2 vQ;\nflat varying float vId;',
    pass: 'vScreen = aGlow;\nvQ = position.xy;\nvId = float(gl_InstanceID);',
    body: /* glsl */ `
{
    mGlow = diffuseColor.rgb * glowAt(vW.xz) * 0.4;
    if (vScreen > 0.5) {
        float step_ = mod(floor(uTime * 0.45 + vId * 1.7), 6.0);
        vec2 q = vec2(vQ.x / 1.6 + 0.5, (vQ.y - 0.17) / 0.9);
        vec3 c = step_ < 0.5 ? vec3(1.0, 0.08, 0.06) : step_ < 1.5 ? vec3(0.08, 0.95, 0.18) : step_ < 2.5 ? vec3(0.08, 0.22, 1.0) : step_ < 3.5 ? vec3(0.9)
            : step_ < 4.5 ? vec3(step(mod(floor(q.x * 8.0), 2.0), 0.5), step(mod(floor(q.x * 8.0), 4.0), 1.5), step(floor(q.x * 8.0), 3.5)) : mix(vec3(0.05, 0.35, 0.75), vec3(1.0, 0.45, 0.15), q.y);
        diffuseColor.rgb = vec3(0.02);
        mGlow = c * 0.85;
    }
    mRough = 0.4;
}`,
});

/** Искры сварки над второй линией. */
export function sparkGeometry(count) {
    const weld = ROBOTS.filter((r) => r.line === 1);
    const [position, seed] = [[], []];
    for (let i = 0; i < count; i += 1) {
        const r = weld[i % weld.length];
        position.push(...toWorld(HALL, [r.a, 1.35, LINES[1].b + Math.sign(r.b - LINES[1].b) * 0.8]));
        seed.push((i * 0.618) % 1, (i % weld.length) / weld.length, (i * 0.381) % 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
    return geo;
}
export const createSparkMaterial = () => new THREE.ShaderMaterial({
    uniforms: SZ, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
uniform float uTime;
uniform float uRun;
uniform float uPark;
attribute vec3 aSeed;
varying float vK;
void main() {
    float t = uTime * 1.9 + aSeed.x;
    float life = fract(t);
    float n = floor(t) + aSeed.z * 17.0;
    float a = fract(sin(n * 12.9898) * 43758.5) * 6.283;
    float v = 1.2 + 2.6 * fract(sin(n * 78.233) * 43758.5);
    vec3 p = position + vec3(cos(a) * v * life * 0.6, v * life * 0.8 - 4.2 * life * life, sin(a) * v * life * 0.6);
    p.y = max(p.y, 0.06);
    vK = (1.0 - life) * step(0.15, sin(uRun * 1.6 + aSeed.y * 40.0)) * (1.0 - uPark);
    vec4 e = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * e;
    gl_PointSize = vK > 0.01 ? clamp(projectionMatrix[1][1] * 52.0 / -e.z, 1.2, 5.0) : 0.0;
}`,
    fragmentShader: 'varying float vK;\nvoid main() { float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.95, 0.85), vK) * vK * 3.2 * (1.0 - r * 1.6), 1.0); }',
});

// ─── Надписи и экраны ───────────────────────────────────────────────────────

const cell = ([x, y, w, h]) => `vec4(${f2(x / SIGNS[0])}, ${f2(1 - (y + h) / SIGNS[1])}, ${f2(w / SIGNS[0])}, ${f2(h / SIGNS[1])})`;
export const createSignMaterial = () => surface({ metalness: 0, side: THREE.DoubleSide }, {
    key: 'signs',
    attributes: 'attribute vec2 aBoard;\nattribute vec2 aKind;',
    varyings: 'varying vec2 vBoard;\nvarying vec2 vKind;',
    pass: 'vBoard = aBoard;\nvKind = aKind;',
    uniforms: 'uniform sampler2D uSigns;',
    body: /* glsl */ `
{
    vec2 uv = vBoard;
    float kind = floor(vKind.x + 0.5);
    float off = uIdle * vKind.y;
    if (kind > 2.5 && kind < 3.5) {
        // Экран диспетчерской: карта сети, а без связи — «нет сигнала»
        vec4 live = ${cell(CELLS.net)};
        vec4 dead = ${cell(CELLS.dead)};
        vec2 q = (uv - live.xy) / live.zw;
        float lost = step(0.5, uOffline);
        vec3 net = texture2D(uSigns, uv).rgb;
        net *= 0.75 + 0.7 * smoothstep(0.12, 0.0, abs(fract(length(q - vec2(0.5, 0.45)) * 1.4 - uTime * 0.35) - 0.5));
        vec3 no = texture2D(uSigns, dead.xy + q * dead.zw).rgb * (0.55 + 0.45 * step(0.4, fract(uTime * 0.6)));
        diffuseColor.rgb = vec3(0.02);
        mGlow = mix(net * 1.15, no * 0.8, lost) * (0.92 + 0.08 * sin(q.y * 340.0));
    } else {
        vec3 ink = texture2D(uSigns, uv).rgb;
        if (kind > 0.5 && kind < 1.5) {
            float tube = max(ink.r, max(ink.g, ink.b));
            if (tube < 0.35) discard;
            // Без хозяина половина букв погасла, другие мигают
            float sign_ = floor(uv.x * 13.0);
            float dead = step(0.35, hash1(sign_ + 2.0));
            float buzz = step(0.4, fract(sin(floor(uTime * 9.0) + sign_) * 917.3));
            float power = mix(1.0, (1.0 - dead) * buzz * 0.5, off);
            diffuseColor.rgb = mix(vec3(0.42, 0.016, 0.010), vec3(0.24, 0.07, 0.045), off);
            mGlow = vec3(1.0, 0.030, 0.012) * power * mix(0.74, 0.42, uEco);
        } else {
            // Имя судна написано краской прямо на борту
            if (kind > 3.5 && ink.r < 0.45) discard;
            diffuseColor.rgb = mix(ink, rustTone(vW), rustAt(vW, vec3(0.0)) * vKind.y);
            mGlow = kind > 3.5 ? ink * 0.05 : ink * 0.62 * (1.0 - off) * mix(1.0, 0.5, uEco);
        }
    }
    mRough = 0.5;
}`,
});

// ─── Дроны ──────────────────────────────────────────────────────────────────

/** Рой: каждая точка знает три своих места и перелетает между ними. */
export const createShowMaterial = () => new THREE.ShaderMaterial({
    uniforms: SZ, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
uniform float uTime;
uniform float uDown;
uniform float uEco;
attribute vec3 aWord;
attribute vec3 aGlobe;
attribute float aSeed;
varying vec3 vC;
vec3 place(float i, float t) {
    if (i < 0.5) {
        // Крылья машут: концы ходят дальше
        float flap = sin(t * 1.5) * 0.34;
        float x = abs(position.x);
        return vec3(position.x * (1.0 - 0.10 * abs(flap)), position.y + flap * x * x * 0.8 - 0.05 * sin(t * 1.5), 0.0) * vec3(${f2(SHOW.wide)}, ${f2(SHOW.tall)}, 1.0);
    }
    if (i < 1.5) return vec3(aWord.x * ${f2(SHOW.wide * 0.82)}, aWord.y * ${f2(SHOW.tall * 0.72)}, sin(aWord.x * 3.0 + t) * 1.6);
    float a = t * 0.35;
    return vec3(aGlobe.x * cos(a) + aGlobe.z * sin(a), aGlobe.y, aGlobe.z * cos(a) - aGlobe.x * sin(a)) * ${f2(SHOW.tall * 0.95)};
}
vec3 tone(float i) {
    if (i < 0.5) return mix(vec3(1.0, 0.30, 0.08), vec3(1.0, 0.72, 0.22), smoothstep(-0.4, 0.6, position.y));
    if (i < 1.5) return vec3(0.25, 0.82, 1.0);
    // Суша и океан
    float land = step(0.12, sin(aGlobe.x * 4.0 + 1.0) * sin(aGlobe.y * 3.6 + 0.6) + sin(aGlobe.z * 5.0) * 0.35);
    return mix(vec3(0.10, 0.36, 1.0), vec3(0.30, 1.0, 0.45), land);
}
void main() {
    float span = uTime / 13.0;
    float i = mod(floor(span), 3.0);
    float was = mod(i + 2.0, 3.0);
    float k = smoothstep(aSeed * 0.12, 0.16 + aSeed * 0.12, fract(span));
    vec3 a = place(was, uTime);
    vec3 b = place(i, uTime);
    vec3 p = mix(a, b, k);
    float fly = k * (1.0 - k) * 4.0;
    p += vec3(sin(aSeed * 91.0), cos(aSeed * 57.0), sin(aSeed * 33.0)) * fly * 7.0;
    p += vec3(sin(uTime * 1.3 + aSeed * 50.0), sin(uTime * 1.7 + aSeed * 80.0), 0.0) * 0.16;
    // Без связи и без автопилота рой садится: каждый в свой черёд
    float down = smoothstep(aSeed * 0.6, aSeed * 0.6 + 0.4, uDown);
    p.y -= down * down * ${f2(SHOW.y - 2)};
    p.xz += vec2(sin(aSeed * 40.0), cos(aSeed * 70.0)) * down * 9.0;
    vC = mix(tone(was), tone(i), k) * (1.0 - down) * mix(1.0, 0.6, uEco) * (0.85 + 0.3 * sin(uTime * 5.0 + aSeed * 90.0));
    vec4 e = viewMatrix * vec4(p + vec3(${f2(SHOW.x)}, ${f2(SHOW.y)}, ${f2(SHOW.z)}), 1.0);
    gl_Position = projectionMatrix * e;
    gl_PointSize = down > 0.99 ? 0.0 : clamp(projectionMatrix[1][1] * 460.0 / -e.z, 2.0, 7.0);
}`,
    fragmentShader: 'varying vec3 vC;\nvoid main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float core = 1.0 - smoothstep(0.15, 0.5, r); gl_FragColor = vec4(vC * (core * 2.0 + (1.0 - r) * 0.35), 1.0); }',
});

/** Волна связи: прозрачный шар, виден только край. */
export const createPulseMaterial = () => new THREE.ShaderMaterial({
    uniforms: SZ, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float aShift;\nuniform float uTime;\nvarying vec3 vN;\nvarying vec3 vW;\nvarying float vK;\nvoid main() { float u = fract(uTime * 0.28 + aShift); vK = u; vN = normal; vec3 p = position * (0.6 + u * 17.0); vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uOffline;\nuniform float uEco;\nvarying vec3 vN;\nvarying vec3 vW;\nvarying float vK;\nvoid main() { float rim = pow(1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW))), 7.0); gl_FragColor = vec4(vec3(0.20, 0.72, 1.0) * rim * (1.0 - vK) * (1.0 - vK) * smoothstep(0.0, 0.08, vK) * 0.75 * (1.0 - uOffline) * mix(1.0, 0.6, uEco), 1.0); }',
});
