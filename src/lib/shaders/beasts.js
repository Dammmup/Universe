import * as THREE from 'three';
import { REACH } from '../beastCoat';
import { noiseTexture } from '../noiseTexture';

/**
 * Звери: кости, шкура, чешуя и перья.
 *
 * Форма — одна неподвижная сетка (scripts/beasts.mjs). Голову поворачивает,
 * хвостом качает и дышит вершинный шейдер: вес кости записан в aRig, опоры —
 * в uniform-ах. Волоски — отдельные треугольники: в сетке лежит только корень,
 * кончик вытягивает шейдер, поэтому пятно под волосом — то же, что на коже.
 */

export const FUR = 0.06;

const POSE = /* glsl */ `
attribute vec4 aTint;
attribute vec4 aRig;
attribute vec4 aComb;
attribute vec4 aHair;
uniform float uTime;
uniform vec3 uNeck;
uniform vec3 uTail;
uniform vec3 uEar;
uniform vec2 uGaze;
uniform vec4 uWander;
uniform vec4 uSway;
uniform float uHair;
float dice(float n) { return fract(sin(n * 91.17) * 43758.5453); }
/** Взгляд живого: быстро перевёл — и замер. От −1 до 1. */
float glance(float t, float s) {
    float k = floor(t);
    return mix(dice(k + s), dice(k + 1.0 + s), smoothstep(0.0, uWander.w, fract(t))) * 2.0 - 1.0;
}
void turnY(inout vec3 v, float a) { float c = cos(a); float s = sin(a); v.xz = vec2(c * v.x - s * v.z, s * v.x + c * v.z); }
void turnZ(inout vec3 v, float a) { float c = cos(a); float s = sin(a); v.xy = vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
void turnX(inout vec3 v, float a) { float c = cos(a); float s = sin(a); v.yz = vec2(c * v.y - s * v.z, s * v.y + c * v.z); }
void strike(inout vec3 p, inout vec3 n, inout vec3 way, float own) {
    float t = uTime + own * 7.0;
    vec3 q;
    // Вдох: бока расходятся быстрее, чем опадают
    float air = sin(t * uSway.w + 0.6 * sin(t * uSway.w));
    p += n * aRig.z * uSway.z * (air * 0.5 + 0.5);
    #ifdef FLIES
        // Взмах: плечо ведёт, кисть отстаёт и гнётся на подъёме
        float beatWing = t * uSway.x;
        float up = sin(beatWing) * uSway.y + 0.16;
        float late = sin(beatWing - 1.0) * uSway.y * 0.75;
        float arm = aRig.y;
        float raise = (up * smoothstep(0.0, 0.12, arm) + late * arm * arm) * sign(p.z);
        vec3 at = vec3(p.x, uTail.y, 0.0);
        q = p - at;
        turnX(q, -raise); turnX(n, -raise); turnX(way, -raise);
        p = at + q;
        p.y -= sin(beatWing) * 0.035 * uSway.z;
        return;
    #endif
    #ifdef EARS
    // Ухо: редкое быстрое подёргивание
    float side = sign(p.z);
    float beat = t * 0.31 + side * 0.37;
    float flick = step(0.72, dice(floor(beat) + side)) * smoothstep(0.0, 0.03, fract(beat)) * (1.0 - smoothstep(0.05, 0.12, fract(beat)));
    vec3 ear = vec3(uEar.xy, uEar.z * side);
    q = p - ear;
    turnY(q, side * flick * 0.6 * aRig.w);
    p = mix(p, ear + q, step(0.001, aRig.w));
    #endif
    // Голова: наклон, потом поворот; шея сгибается по весам
    float yaw = (uGaze.x + glance(t * uWander.z, own) * uWander.x) * aRig.x;
    float tip = (uGaze.y + glance(t * uWander.z * 0.83 + 4.0, own + 9.0) * uWander.y) * aRig.x;
    q = p - uNeck;
    turnZ(q, tip); turnZ(n, tip); turnZ(way, tip);
    turnY(q, yaw); turnY(n, yaw); turnY(way, yaw);
    p = uNeck + q;
    // Хвост: маятник от корня, волна добегает до кончика
    float w = aRig.y;
    #ifdef SWIMS
        float wave = sin(t * uSway.x - w * 4.2) * w * uSway.y;
        p.z += wave;
        way.z -= cos(t * uSway.x - w * 4.2) * w * uSway.y * 3.0;
    #else
        float swing = (sin(t * uSway.x) + 0.55 * sin(t * uSway.x * 0.43 + 2.0)) * uSway.y * w * w + sin(t * uSway.x * 1.7 - w * 3.0) * uSway.y * 0.7 * w * w * w;
        q = p - uTail;
        turnZ(q, swing); turnZ(n, swing); turnZ(way, swing);
        p = uTail + q;
    #endif
}
`;

const PLACE = /* glsl */ `
#ifdef USE_INSTANCING
    mat4 home = modelMatrix * instanceMatrix;
    #ifdef FLIES
    float own = float(gl_InstanceID) * 0.37;
    #else
    float own = fract(instanceMatrix[3].x * 0.317 + instanceMatrix[3].z * 0.171 + instanceMatrix[3].y * 0.07);
    #endif
#else
    mat4 home = modelMatrix;
    float own = 0.0;
#endif
vec3 posed = position;
vec3 objectNormal = normal;
vec3 way = aComb.xyz * 2.0 - 1.0;
`;

const VARY = /* glsl */ `
varying vec4 vSkin;
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vRestWay;
varying vec3 vWay;
varying vec4 vHair;
varying vec3 vW;
varying float vOwn;
`;

const SKIN = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform float uTime;
#ifdef COAT
uniform highp sampler3D uCoat;
uniform vec3 uCoatLo;
uniform vec3 uCoatSpan;
#endif
vec3 beastN;
vec3 beastGlow;
float beastRough;
float beastShine;
float lot(float n) { return fract(sin(n * 91.17) * 43758.5453); }
/** Зерно на коже: три проекции, какая ближе к нормали — та и видна. k — во сколько раз текстура мельче метра. */
vec4 grainOn(vec3 p, vec3 w, float k) {
    return texture2D(uNoise, p.xy * k) * w.z + texture2D(uNoise, p.zy * k + 0.37) * w.x + texture2D(uNoise, p.xz * k + 0.71) * w.y;
}
/** Волосяной рисунок: зерно, размазанное вдоль шерсти. thin — толщина пряди, м. */
float strands(vec3 p, vec3 w, vec3 along, float thin) {
    // Точка экрана шире нескольких прядей — рисунка всё равно не видно
    float lod = log2(max(1.0, length(fwidth(p)) * 0.7 / thin));
    if (lod > 3.0) return 0.5;
    float k = 1.0 / (256.0 * thin);
    // Одна проекция, какая ближе к коже: стык её под шерстью не виден
    bool flank = w.z + w.x > w.y; bool front = w.x > w.z;
    float s = 0.0;
    for (int i = -3; i <= 3; i++) {
        vec3 q = (p + along * thin * 1.5 * float(i)) * k;
        vec2 a = flank ? (front ? q.zy + 0.37 : q.xy) : q.xz + 0.71;
        s += textureLod(uNoise, a, lod).a;
    }
    return mix(clamp(0.5 + (s / 7.0 - 0.5) * 2.7, 0.0, 1.0), 0.5, smoothstep(1.5, 3.0, lod));
}
`;

/** Шерсть: пряди, пятна, контровой свет в кончиках волос. */
const FURRY = /* glsl */ `
{
    vec3 w = pow(abs(normalize(vRestN)), vec3(4.0)); w /= w.x + w.y + w.z;
    vec3 along = normalize(vRestWay + 1e-4);
    float bare = vSkin.a;
    float fine = strands(vRest, w, along, THIN);
    float lock = strands(vRest + 3.1, w, along, THIN * 3.6);
    vec4 big = grainOn(vRest + 1.7, w, 1.6);
    vec3 c = pow(vSkin.rgb, vec3(2.2)) * diffuseColor.rgb;
    #ifdef COAT
        vec2 mark = texture(uCoat, (vRest - uCoatLo) / uCoatSpan, -1.0).rg;
        float blur = max(0.0016, length(fwidth(vRest)) * 0.42);
        float black = smoothstep(-blur, blur, (mark.r - 0.5) * ${(REACH * 2).toFixed(3)} + (fine - 0.5) * 0.007 + (lock - 0.5) * 0.004);
        c = mix(c, c * vec3(0.80, 0.70, 0.56), mark.g * 0.85 * (1.0 - bare));
        c = mix(c, vec3(0.018, 0.0125, 0.009), black * 0.96 * (1.0 - step(0.55, bare)));
    #endif
    float pattern = mix(1.0, (0.62 + 0.5 * fine) * (0.80 + 0.38 * lock) * (0.86 + 0.28 * big.r), 1.0 - bare);
    c *= pattern;
    // Корни темнее, кончики выцветают
    float tip = vHair.x;
    c *= mix(1.0, mix(0.72, 1.22, tip) * (0.82 + 0.36 * vHair.y), step(0.0001, vHair.y));
    c *= mix(0.30, 1.0, vHair.w);

    vec3 V = normalize(cameraPosition - vW);
    vec3 N = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 T = normalize(vWay + 1e-4);
    vec3 B = cross(N, T);
    beastN = normalize(N + (B * (fine - 0.5) * 0.85 + B * (lock - 0.5) * 0.75 + T * (lock - 0.35) * 0.30) * (1.0 - bare));
    float graze = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float against = clamp(dot(-V, uSunDir), 0.0, 1.0);
    // Солнце сзади зажигает пух по краю; небо серебрит шерсть вскользь
    float halo = pow(graze, 3.0) * (0.05 + 0.75 * against * against) + tip * (0.05 + 0.5 * against * against * against);
    beastGlow = (c * 0.8 + 0.012) * uSunCol * halo * (1.0 - bare) * vHair.w * uHalo;
    beastGlow += (c * 0.6 + 0.02) * uAmbient * pow(graze, 2.5) * 0.35 * (1.0 - bare) * vHair.w * max(N.y * 0.5 + 0.5, 0.0);
    beastRough = mix(0.72, 0.30, bare);
    beastShine = mix(0.30, 1.0, bare) * mix(0.3, 1.0, vHair.w);
    #ifdef EYES
    if (bare > 0.7 && dot(vRestWay, vRestWay) < 0.05) {
        // Моргает раз в несколько секунд
        float beat = (uTime + vOwn * 7.0) * 0.23;
        float shut = smoothstep(0.0, 0.012, fract(beat)) * (1.0 - smoothstep(0.03, 0.05, fract(beat))) * step(0.25, lot(floor(beat)));
        c = mix(c, LID, shut);
        beastN = N;
        beastRough = mix(0.04, 0.7, shut);
        beastShine = mix(1.0, 0.3, shut);
        beastGlow = uAmbient * pow(max(0.0, 1.0 - length(normalize(reflect(-V, N)) - normalize(vec3(uSunDir.x * 0.4, 0.8, 0.5))) * 1.5), 3.0) * 0.9 * (1.0 - shut);
    }
    #endif
    diffuseColor.rgb = c;
}
`;

/** Чешуя: ряды щитков поперёк тела, на морде — мелкая мозаика. Кожа мокрая. */
const SCALY = /* glsl */ `
{
    vec3 N = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
    vec3 V = normalize(cameraPosition - vW);
    vec3 r = abs(normalize(vRestN));
    float size = vHair.z > 0.0 ? vHair.z : 0.026;
    vec3 w = pow(r, vec3(4.0)); w /= w.x + w.y + w.z;
    vec4 big = grainOn(vRest, w, 2.3);
    vec4 grit = grainOn(vRest, w, 11.0);
    // Вбок ряд меряем по дуге: сверху это z, на боку — y
    float across = mix(vRest.y, vRest.z, smoothstep(0.35, 0.75, r.y));
    float head = smoothstep(0.58, 0.66, vRest.x);
    vec2 q = vec2(vRest.x / mix(0.028, 0.017, head), across / mix(0.024, 0.016, head)) + (big.gb - 0.5) * mix(0.8, 3.0, head);
    q.y += 0.5 * mod(floor(q.x), 2.0) * head;
    vec2 cell = fract(q) - 0.5;
    float crisp = 1.0 - smoothstep(0.25, 0.75, max(fwidth(q.x), fwidth(q.y)));
    vec2 away = pow(abs(cell) * 2.0, vec2(5.0));
    float seam = smoothstep(0.35, 1.0, away.x + away.y) * crisp;
    float own2 = lot(floor(q.x) * 7.0 + floor(q.y) * 13.0);
    vec3 c = pow(vSkin.rgb, vec3(2.2)) * diffuseColor.rgb;
    c *= mix(1.0, 0.72 + 0.56 * own2, crisp) * (0.75 + 0.5 * big.r) * (1.0 - seam * 0.62) * mix(0.30, 1.0, vHair.w);
    // Ил и тина подсыхают на гребнях
    c = mix(c, vec3(0.16, 0.15, 0.085), smoothstep(0.55, 0.8, grit.r) * smoothstep(0.02, 0.09, vRest.y) * 0.45);
    vec3 side = normalize(cross(N, normalize(vWay + 1e-4)));
    vec3 along = cross(side, N);
    beastN = normalize(N + (along * -sign(cell.x) * away.x + side * -sign(cell.y) * away.y) * 0.42 * crisp + (side * (grit.g - 0.5) + along * (grit.b - 0.5)) * 0.5);
    float graze = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    beastRough = mix(0.26, 0.5, smoothstep(0.4, 0.7, grit.r)) + seam * 0.2;
    beastShine = mix(0.3, 1.0, vHair.w);
    beastGlow = uAmbient * (0.02 + 0.32 * pow(graze, 4.0)) * max(0.0, beastN.y * 0.6 + 0.4) * vHair.w * uHalo;
    if (vSkin.a > 0.7) { c = pow(vSkin.rgb, vec3(2.2)); beastN = N; beastRough = 0.04; beastShine = 1.0; }
    diffuseColor.rgb = c;
}
`;

/**
 * Перья. comb.w — чем покрыто место: 0 — голая кожа и клюв, четверть — мелкое
 * перо тела, больше половины — маховое: у него стержень и бородки.
 */
const FEATHERED = /* glsl */ `
{
    vec3 N = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
    vec3 V = normalize(cameraPosition - vW);
    vec3 w = pow(abs(normalize(vRestN)), vec3(4.0)); w /= w.x + w.y + w.z;
    vec3 T = normalize(vWay + 1e-4); vec3 B = cross(N, T);
    vec3 along = normalize(vRestWay + 1e-4); vec3 beside = cross(normalize(vRestN), along);
    vec3 c = pow(vSkin.rgb, vec3(2.2)) * diffuseColor.rgb;
    float vane = smoothstep(0.45, 0.55, vHair.z);
    float soft = smoothstep(0.02, 0.12, vHair.z) * (1.0 - vane);
    float across = (vHair.x - 0.5) * 2.0;
    beastN = N;
    if (vane > 0.0) {
        // Бородки расходятся от стержня ёлочкой, опахало к краю темнее
        float barb = strands(vRest, w, normalize(along + beside * sign(across) * 0.8), 0.0013);
        float shaft = 1.0 - smoothstep(0.03, 0.10 + fwidth(across), abs(across));
        c *= (0.70 + 0.50 * barb) * mix(1.0, 0.52, smoothstep(0.62, 1.0, abs(across)));
        c = mix(c, c * 0.45 + 0.02, shaft * 0.6);
        beastN = normalize(N + B * (across * 0.35 + (barb - 0.5) * 0.5));
    } else {
        // Мелкое перо лежит черепицей: округлый край верхнего прикрывает нижнее
        float tall = mix(0.0125, 0.0085, smoothstep(0.34, 0.42, vRest.y));
        vec2 q = vec2(atan(vRest.z, vRest.x + 0.03) * 4.6, vRest.y / tall + (grainOn(vRest, w, 5.0).r - 0.5) * 1.6);
        float r = floor(q.y); q.x += 0.5 * mod(r, 2.0);
        vec2 f = vec2(fract(q.x) - 0.5, fract(q.y));
        if (f.y < f.x * f.x * 3.2) { r -= 1.0; q.x += 0.5 - mod(r + 1.0, 2.0); f = vec2(fract(q.x) - 0.5, f.y + 1.0); }
        float crisp = (1.0 - smoothstep(0.25, 0.8, max(fwidth(vRest.y) / tall, fwidth(vRest.x) * 40.0))) * soft;
        float edge = smoothstep(0.34, 0.0, f.y - f.x * f.x * 3.2) * crisp;
        float under = smoothstep(0.75, 1.5, f.y) * crisp;
        float down = strands(vRest, w, along, 0.0014);
        c *= mix(0.92 + 0.12 * grainOn(vRest, w, 8.0).r, (0.80 + 0.38 * down) * (1.0 + edge * 0.10) * (1.0 - under * 0.42) * mix(1.0, 0.90 + 0.2 * lot(r * 3.1 + floor(q.x)), crisp), soft);
        beastN = normalize(N + (T * edge * 0.30 + B * f.x * 0.35 * crisp + B * (down - 0.5) * 0.45) * soft);
    }
    c *= mix(0.35, 1.0, vHair.w);
    float graze = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float against = clamp(dot(-V, uSunDir), 0.0, 1.0);
    // Синева пера — не краска, а строение: вскользь она вспыхивает
    float blueness = clamp((c.b - max(c.r, c.g * 0.8)) * 4.0, 0.0, 1.0);
    float feather = max(vane, soft);
    beastGlow = c * uSunCol * (against * against * (0.10 + 0.5 * vane * max(0.0, -dot(N, uSunDir))) + pow(graze, 3.0) * 0.12) * feather * vHair.w * uHalo;
    beastGlow += (c * 0.5 + vec3(0.02, 0.05, 0.10) * blueness) * uAmbient * (0.10 + pow(graze, 2.0) * 0.45) * vHair.w * uHalo;
    beastRough = mix(mix(0.34, 0.55, feather), 0.36, blueness);
    beastShine = mix(0.3, 1.0, vHair.w) * mix(1.0, 0.6, feather);
    if (vSkin.a > 0.9) { beastRough = 0.05; beastN = N; beastShine = 1.0; }
    diffuseColor.rgb = c;
}
`;

/** Мокрая гладкая кожа: пятна от старых царапин и вода на ней. */
const WET = /* glsl */ `
{
    vec3 N = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
    vec3 V = normalize(cameraPosition - vW);
    vec3 w = pow(abs(normalize(vRestN)), vec3(4.0)); w /= w.x + w.y + w.z;
    vec4 big = grainOn(vRest, w, 1.7); vec4 fine = grainOn(vRest, w, 6.0);
    vec3 c = pow(vSkin.rgb, vec3(2.2)) * diffuseColor.rgb * (0.78 + 0.44 * big.r) * mix(0.35, 1.0, vHair.w);
    c = mix(c, c * 1.35 + 0.02, smoothstep(0.62, 0.70, fine.r) * 0.35);
    beastN = normalize(N + vec3(fine.g - 0.5, 0.0, fine.b - 0.5) * 0.18);
    beastRough = 0.16 + 0.2 * smoothstep(0.4, 0.7, big.r);
    beastShine = 1.0;
    beastGlow = uAmbient * (0.02 + 0.4 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0)) * vHair.w * uHalo;
    diffuseColor.rgb = c;
}
`;

const BODIES = { fur: FURRY, scales: SCALY, plumes: FEATHERED, wet: WET };

/** Кто как покрыт и как движется — настройки createBeast. */
export const KINDS = {
    jaguar: { wander: [0.12, 0.06, 0.16, 0.12], sway: [0.9, 0.16, 0.006, 1.7], lid: [0.17, 0.10, 0.055] },
    capybara: { thin: 0.0042, wander: [0.42, 0.12, 0.19, 0.16], sway: [1, 0, 0.007, 1.5], lid: [0.07, 0.045, 0.03] },
    resting: { thin: 0.0042, wander: [0.30, 0.08, 0.12, 0.2], sway: [1, 0, 0.008, 1.1], lid: [0.07, 0.045, 0.03] },
    caiman: { body: 'scales', swims: true, halo: 0.6, wander: [0, 0, 1, 1], sway: [0.9, 0.05, 0, 1] },
    macaw: { body: 'plumes', wander: [1.0, 0.35, 0.5, 0.09], sway: [1.3, 0.07, 0.003, 2.6] },
    ararauna: { body: 'plumes', wander: [1.1, 0.35, 0.43, 0.09], sway: [1.1, 0.07, 0.003, 2.4] },
    flying: { body: 'plumes', flies: true, wander: [0, 0, 1, 1], sway: [19, 0.62, 1, 1] },
    flyingBlue: { body: 'plumes', flies: true, wander: [0, 0, 1, 1], sway: [18, 0.62, 1, 1] },
    morpho: { body: 'plumes', flies: true, wander: [0, 0, 1, 1], sway: [24, 1.0, 3, 1], halo: 2.2 },
    boto: { body: 'wet', swims: true, wander: [0, 0, 1, 1], sway: [3, 0.12, 0, 1], halo: 0.5 },
};

/**
 * Материал зверя и такой же для тени. env — общие uniform-ы места (uNoise,
 * uTime, uSunDir, uSunCol, uAmbient). Остальное — кто это:
 *   body — чем покрыт; rig — опоры костей из модели; coat — узор (beastCoat);
 *   wander — [размах головы вбок, вверх, как часто, как плавно];
 *   sway — [частота хвоста, размах, глубина вдоха, частота дыхания];
 *   thin — толщина пряди; lid — цвет века; halo — сила контрового света.
 */
export function createBeast(env, { body = 'fur', rig, coat, wander = [0.4, 0.15, 0.3, 0.25], sway = [1, 0.2, 0.005, 1.6], thin = 0.0022, lid = [0.2, 0.12, 0.07], halo = 1, swims = false, flies = false }) {
    env.uNoise.value ??= noiseTexture();
    const uniforms = {
        ...env,
        uNeck: { value: new THREE.Vector3(...rig.neck) }, uTail: { value: new THREE.Vector3(...rig.tail) }, uEar: { value: new THREE.Vector3(...rig.ears[0]) },
        uGaze: { value: new THREE.Vector2() }, uWander: { value: new THREE.Vector4(...wander) }, uSway: { value: new THREE.Vector4(...sway) }, uHair: { value: 1 }, uHalo: { value: halo },
        ...(coat ? { uCoat: { value: coat.texture }, uCoatLo: { value: new THREE.Vector3(...coat.lo) }, uCoatSpan: { value: new THREE.Vector3(...coat.span) } } : {}),
    };
    const defines = { THIN: thin.toFixed(5), LID: `vec3(${lid.map((v) => v.toFixed(3)).join(', ')})`, ...(body === 'fur' ? { EYES: '', EARS: '' } : {}), ...(body === 'plumes' ? { PLUMES: '' } : {}), ...(coat ? { COAT: '' } : {}), ...(swims ? { SWIMS: '' } : {}), ...(flies ? { FLIES: '' } : {}) };
    const key = `beast-${body}-${!!coat}-${swims}-${flies}`;

    const material = new THREE.MeshStandardMaterial({ roughness: 0.8, side: body === 'plumes' ? THREE.DoubleSide : THREE.FrontSide });
    Object.assign(material.defines, defines);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${POSE}\n${VARY}`)
            .replace('#include <beginnormal_vertex>', /* glsl */ `${PLACE}
                vRest = position; vRestN = normal; vRestWay = way; vSkin = aTint; vHair = aHair; vOwn = own;
                #ifdef PLUMES
                vHair.x = aRig.w; vHair.z = aComb.w;
                #endif
                if (aHair.y > 0.0) {
                    // Волосок: корень шире точки экрана, кончик — вдоль шерсти
                    vec3 side = cross(normal, way);
                    float far = distance((home * vec4(position, 1.0)).xyz, cameraPosition) / length(home[0].xyz);
                    posed += side * (aHair.z * 2.0 - 1.0) * max(THIN * 0.45, far * 0.00042) * uHair;
                    float seed = aHair.y;
                    posed += (way * (0.72 + 0.4 * fract(seed * 17.0)) + normal * (0.20 + 0.42 * fract(seed * 43.0)) + side * (fract(seed * 91.0) - 0.5) * 0.6) * aHair.x * aComb.w * ${FUR.toFixed(3)} * uHair;
                }
                strike(posed, objectNormal, way, own);
                vWay = mat3(home) * way;
                vW = (home * vec4(posed, 1.0)).xyz;`)
            .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float uHalo;\n${VARY}\n${SKIN}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${BODIES[body]}`)
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColorBlended *= beastShine;\nmaterial.specularF90 *= beastShine;')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = beastRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(beastN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += beastGlow;');
    };
    material.customProgramCacheKey = () => key;

    const shadow = new THREE.MeshDepthMaterial();
    shadow.defines = { ...defines };
    shadow.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${POSE}`)
            .replace('#include <begin_vertex>', `${PLACE}\nstrike(posed, objectNormal, way, own);\nvec3 transformed = posed;`);
    };
    shadow.customProgramCacheKey = () => `${key}-shadow`;
    return { material, shadow, uniforms };
}
