import { GRAIN } from '../grain';

/** Млечный Путь: панорама неба (ESO, С. Брунье) на дальней сфере. */
export const galaxyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    vec4 at = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = at.xyww;
}
`;

export const galaxyFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uFlip;
uniform float uPower;
varying vec3 vDir;
${GRAIN}
void main() {
    vec3 d = normalize(vDir);
    vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
    // Шов развёртки: у него производная скачет, и видеокарта берёт мелкую копию
    vec2 dx = dFdx(uv); vec2 dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
    vec3 c = textureGrad(uMap, uv, dx, dy).rgb;
    // Плёночный «чёрный» снимка — серый: вычитаем, чтобы небо осталось небом
    c = max(c - 0.0040, 0.0); float l = dot(c, vec3(0.3, 0.6, 0.1));
    // Ядро не должно спорить с Солнцем: светлое сжато, пыльные рукава глубже
    c = mix(vec3(l), c, 1.35) * (0.30 + 1.9 * l) / (1.0 + 9.0 * l * l);
    // Рассеяние: рукав рвётся и тает, остаётся ровная редкая пыль света
    float tear = smoothstep(0.0, 0.35, uFlip * 1.4 - 0.05 - fbm3(d * 6.0));
    c = mix(c, vec3(0.0042, 0.0046, 0.0060) * (0.7 + 0.6 * noise3(d * 3.0)), tear * 0.93);
    gl_FragColor = vec4(c * uPower, 1.0);
    #include <colorspace_fragment>
}
`;

/** Звёзды: точка размером с пиксель; без общего центра масс рукав расходится. */
export const starVertex = /* glsl */ `
attribute vec3 aLoose;
attribute vec3 aColor;
attribute float aFlux;
uniform float uPixel;
uniform float uFlip;
varying vec3 vColor;
void main() {
    vec3 p = normalize(mix(position, aLoose, uFlip * uFlip * (3.0 - 2.0 * uFlip))) * length(position);
    vColor = aColor * min(aFlux, 1.0) * 1.7;
    vec4 at = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_Position = at.xyww;
    gl_PointSize = uPixel * (1.6 + 1.6 * clamp(log(max(aFlux, 1.0)) * 0.45, 0.0, 1.0));
}
`;

export const starFragment = /* glsl */ `
varying vec3 vColor;
void main() {
    vec2 p = gl_PointCoord - 0.5;
    gl_FragColor = vec4(vColor * exp(-dot(p, p) * 13.0), 1.0);
    #include <colorspace_fragment>
}
`;

const PLATE = /* glsl */ `
varying vec2 vAt;
void main() {
    vAt = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
export const plateVertex = PLATE;

/**
 * Пустота: тёмная глобула. Она не светит и не «пустая» — это холодная пыль,
 * заслонившая звёзды. Рисуется непрозрачной чернотой поверх Млечного Пути.
 */
export const globuleFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
varying vec2 vAt;
${GRAIN}
void main() {
    vec2 q = vAt * vec2(1.0, 1.28);
    vec3 at = vec3(vAt * 2.1, uTime * 0.006);
    float r = length(q + (vec2(fbm3(at * 1.1), fbm3(at * 1.1 + 7.0)) - 0.5) * 1.15);
    float body = 1.0 - smoothstep(0.26, 0.74, r + (fbm3(at * 3.1 + 2.0) - 0.5) * 0.42 + (fbm3(at * 9.0) - 0.5) * 0.13);
    // По краю пыль тоньше и подсвечена звёздами за ней
    float hem = body * (1.0 - body) * 4.0;
    vec3 rim = vec3(0.034, 0.014, 0.007) * hem * (0.3 + 1.2 * fbm3(at * 6.0));
    float edge = smoothstep(1.0, 0.78, length(vAt));
    // Избыток: та же пыль сжалась и зажглась — водород светит розовым
    float gas = 1.0 - smoothstep(0.10, 0.92, r);
    float fold = fbm3(at * 3.0 + 3.0); float wisp = smoothstep(0.30, 0.78, fbm3(at * 6.0 + fold * 2.0));
    vec3 born = mix(vec3(0.62, 0.10, 0.16), vec3(0.20, 0.42, 0.66), smoothstep(0.55, 0.10, r)) * gas * (0.06 + 0.95 * wisp) * smoothstep(-0.10, 0.34, r) + vec3(1.0, 0.80, 0.70) * pow(gas, 6.0) * 0.10;
    vec3 col = mix(rim, born * 0.62, uFlip);
    gl_FragColor = vec4(col * edge, mix(body * 0.985, gas * 0.35, uFlip) * edge);
    #include <colorspace_fragment>
}
`;

/**
 * Галактики глубокого поля: каждая — квадратик со спиралью или эллипсом.
 * Далёкие краснее: свет растянулся вместе с пространством.
 */
export const fieldVertex = /* glsl */ `
attribute vec3 aOpen;
attribute vec3 aClosed;
attribute vec4 aForm; // размер, поворот, сжатие, вид
attribute vec2 aAge;  // удалённость, жребий
uniform float uFlip;
uniform float uTime;
varying vec2 vAt;
varying vec4 vForm;
varying vec2 vAge;
void main() {
    float k = uFlip * uFlip * (3.0 - 2.0 * uFlip);
    float turn = uTime * 0.05 * k;
    vec3 shut = vec3(aClosed.x * cos(turn) - aClosed.z * sin(turn), aClosed.y, aClosed.x * sin(turn) + aClosed.z * cos(turn));
    // Открытая Вселенная расширяется: дальние галактики уходят быстрее
    float grow = 1.0 + (1.0 - k) * 0.10 * sin(uTime * 0.11) * aAge.x;
    vec3 p = mix(aOpen * grow, shut, k);
    vAt = position.xy; vForm = aForm; vAge = aAge;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float scale = length(modelMatrix[0].xyz);
    float c = cos(aForm.y); float s = sin(aForm.y);
    vec2 q = vec2(position.x, position.y * aForm.z);
    mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aForm.x * scale * mix(1.0, 0.72, k);
    gl_Position = projectionMatrix * mv;
}
`;

export const fieldFragment = /* glsl */ `
varying vec2 vAt;
varying vec4 vForm;
varying vec2 vAge;
void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float a = atan(vAt.y, vAt.x);
    float core = exp(-r * r * 60.0) * 1.7 + exp(-r * 9.0) * 0.9;
    float disc = exp(-r * 4.4);
    float arms = 1.0;
    if (vForm.w > 0.5) {
        float wind = a * 2.0 + log(r + 0.05) * (4.4 + vAge.y * 2.2) + vAge.y * 40.0;
        arms = 0.28 + 1.25 * pow(0.5 + 0.5 * cos(wind), 2.2) * smoothstep(0.05, 0.24, r);
    }
    vec3 old = vec3(1.0, 0.74, 0.46); vec3 young = vec3(0.52, 0.70, 1.0);
    vec3 col = old * core + mix(old, young, vForm.w * smoothstep(0.06, 0.4, r)) * disc * arms * 0.75;
    col *= mix(vec3(1.0), vec3(1.0, 0.44, 0.24), vAge.x * vAge.x) * mix(1.0, 0.5, vAge.x);
    gl_FragColor = vec4(col * smoothstep(1.0, 0.7, r) * 0.42, 1.0);
    #include <colorspace_fragment>
}
`;

/** Симбиотическая пара: красный гигант и белый карлик в общей туманности. */
export const giantFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
varying vec3 vDir;
varying vec3 vEye;
${GRAIN}
void main() {
    vec3 p = normalize(vDir);
    float mu = clamp(dot(p, normalize(vEye)), 0.0, 1.0);
    float cell = fbm3(p * 3.4 + vec3(0.0, uTime * 0.03, 0.0)) * 0.65 + fbm3(p * 9.0 - uTime * 0.02) * 0.35;
    vec3 c = mix(vec3(0.55, 0.045, 0.008), vec3(1.5, 0.52, 0.14), smoothstep(0.25, 0.75, cell));
    c *= mix(vec3(0.42, 0.20, 0.13), vec3(1.0), pow(mu, 0.6)) * mix(1.25, 0.6, uFlip);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}
`;

export const hourglassFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
varying vec2 vAt;
${GRAIN}
void main() {
    // Два пузыря, выдутых вдоль оси пары, — как у туманности Южный Краб
    float y = abs(vAt.y); vec3 at = vec3(vAt * 3.2, uTime * 0.015);
    float warp = (fbm3(at) - 0.5) * 0.30 + (fbm3(at * 3.1 + 4.0) - 0.5) * 0.10;
    float x = abs(vAt.x + warp * y); float up = y + warp * 0.35;
    float lobe = 0.055 + 0.60 * pow(clamp(up, 0.0, 1.0), 0.78) * sqrt(max(0.0, 1.0 - pow(clamp(up / 0.96, 0.0, 1.0), 3.0)));
    float inside = lobe - x;
    // Стенка пузыря ярче всего там, где луч идёт вдоль неё
    float wall = smoothstep(-0.05, 0.015, inside) * exp(-max(inside, 0.0) * 9.0);
    float fill = smoothstep(0.0, 0.14, inside);
    // Волокна газа тянутся вдоль стенок: шум сжат поперёк
    vec3 thread = vec3(vAt.x * 9.0 / (0.25 + lobe), vAt.y * 2.6, 3.0 + uTime * 0.01);
    float veins = 1.0 - smoothstep(0.0, 0.16, abs(fbm3(thread + warp * 5.0) - 0.5)); veins = 0.22 * smoothstep(0.3, 0.7, fbm3(at * 2.4)) + 0.85 * veins * veins;
    float fade = smoothstep(1.0, 0.45, y) * smoothstep(1.0, 0.8, length(vAt));
    vec3 col = vec3(0.36, 0.068, 0.056) * wall * (0.30 + 1.2 * veins) + mix(vec3(0.030, 0.150, 0.135), vec3(0.160, 0.045, 0.045), smoothstep(0.1, 0.8, y)) * fill * (0.22 + 0.70 * veins);
    col *= fade; col += vec3(0.70, 0.40, 0.26) * exp(-length(vAt) * 10.0) * 0.45;
    gl_FragColor = vec4(col * mix(0.80, 0.22, uFlip), 1.0);
    #include <colorspace_fragment>
}
`;

/** Диск, в который карлик собирает чужой газ. */
export const discFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
varying vec2 vAt;
${GRAIN}
void main() {
    float r = length(vAt);
    float a = atan(vAt.y, vAt.x) + uTime * 0.9 / (0.25 + r) + log(r + 0.02) * 2.0;
    float gas = fbm3(vec3(cos(a), sin(a), r * 3.0) * 2.6);
    float glow = smoothstep(1.0, 0.75, r) * smoothstep(0.06, 0.16, r) * (0.3 + 1.2 * smoothstep(0.3, 0.7, gas));
    vec3 col = mix(vec3(0.80, 0.90, 1.35), vec3(1.2, 0.40, 0.12), smoothstep(0.15, 0.85, r));
    gl_FragColor = vec4(col * glow * uFlip * 0.22, 1.0);
    #include <colorspace_fragment>
}
`;

/** Струя газа с гиганта на карлика: точки бегут по изогнутой линии. */
export const streamVertex = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uFlip;
uniform float uScale;
uniform vec3 uFrom;
uniform vec3 uTo;
varying float vGlow;
varying float vWay;
void main() {
    float t = fract(aSeed.x + uTime * 0.16);
    vec3 line = uTo - uFrom; vec3 across = normalize(cross(line, vec3(0.0, 1.0, 0.0)));
    float bow = sin(t * 3.14159) * (0.16 + 0.10 * t);
    vec3 p = uFrom + line * t + across * length(line) * bow;
    float wide = mix(1.15, 0.16, sqrt(t));
    p += (vec3(aSeed.y, aSeed.z, aSeed.w) - 0.5) * wide;
    vGlow = uFlip * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.9, t); vWay = t;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(0.34 * length(modelMatrix[0].xyz) * uScale / -mv.z, 1.0, 26.0);
}
`;

export const streamFragment = /* glsl */ `
varying float vGlow;
varying float vWay;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = max(0.0, 1.0 - d);
    gl_FragColor = vec4(mix(vec3(1.1, 0.26, 0.07), vec3(1.0, 0.82, 0.74), vWay) * a * a * vGlow * 0.045, 1.0);
    #include <colorspace_fragment>
}
`;

/**
 * Хвосты кометы — две ленты. Ионный хвост прям и смотрит точно от Солнца;
 * пылевой отстаёт от движения и загибается веером.
 */
export const tailVertex = /* glsl */ `
uniform vec3 uHead;
uniform vec3 uAnti;
uniform vec3 uBack;
uniform float uLength;
uniform float uBend;
uniform vec2 uWide;
varying vec2 vAt;
vec3 line(float t) { return uHead + uAnti * uLength * t + uBack * uBend * uLength * t * t; }
void main() {
    float t = position.y; float side = position.x;
    vAt = vec2(side, t);
    vec3 here = line(t); vec3 along = normalize(line(t + 0.01) - here);
    vec3 across = normalize(cross(along, cameraPosition - here));
    here += across * side * mix(uWide.x, uWide.y, pow(t, 0.8));
    gl_Position = projectionMatrix * viewMatrix * vec4(here, 1.0);
}
`;

export const tailFragment = /* glsl */ `
uniform float uTime;
uniform float uGlow;
uniform float uIon;
varying vec2 vAt;
${GRAIN}
void main() {
    float x = vAt.x; float t = vAt.y;
    float soft = 1.0 - x * x;
    vec3 col;
    if (uIon > 0.5) {
        // Тонкие лучи с узлами: газ уносит ветром, и он бежит от головы
        float sway = (noise3(vec3(t * 3.0 - uTime * 0.12, 0.0, 1.0)) - 0.5) * 0.35 * t;
        float ray = smoothstep(0.42, 0.80, noise3(vec3((x + sway) * 5.0, t * 1.6 - uTime * 0.10, 2.0))) + 0.7 * smoothstep(0.45, 0.78, noise3(vec3((x + sway) * 13.0, t * 2.4 - uTime * 0.16, 7.0)));
        float knot = 0.6 + 0.8 * noise3(vec3(x * 2.0, t * 9.0 - uTime * 0.55, 4.0));
        float core = exp(-pow((x + sway) * 5.5, 2.0)) * 0.9;
        col = vec3(0.26, 0.56, 1.0) * (core + ray * knot * 0.6) * soft * soft * pow(1.0 - t, 1.5);
    } else {
        // Полосы пыли: зёрна разного размера расходятся по своим кривым
        float stripe = 0.72 + 0.5 * (noise3(vec3((x - t * 0.5) * 9.0, t * 1.2, 3.0)) - 0.5) + 0.35 * (noise3(vec3((x - t * 0.7) * 24.0, t * 2.0, 5.0)) - 0.5);
        float lead = smoothstep(-1.0, 0.45, x) * smoothstep(1.0, 0.55, x);
        col = vec3(1.0, 0.80, 0.56) * stripe * lead * pow(1.0 - t, 2.0) * 0.55;
    }
    gl_FragColor = vec4(col * uGlow * smoothstep(0.0, 0.015, t), 1.0);
    #include <colorspace_fragment>
}
`;

/** Кома: облако газа вокруг ядра, зеленоватое от углерода. */
export const comaFragment = /* glsl */ `
uniform float uGlow;
varying vec2 vAt;
void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float fall = (1.0 / (r * 26.0 + 0.30) - 0.038) * smoothstep(1.0, 0.5, r);
    vec3 col = mix(vec3(0.28, 0.86, 0.68), vec3(1.0, 0.98, 0.92), smoothstep(0.30, 0.0, r)) * fall * 0.75;
    gl_FragColor = vec4(col * uGlow, 1.0);
    #include <colorspace_fragment>
}
`;

/** Камни пояса: орбиты считает вершинный шейдер. */
export const beltVertex = /* glsl */ `
attribute vec4 aPath; // радиус, угол, высота, размер
attribute vec4 aTurn; // ось и скорость вращения
attribute float aTone;
uniform float uTime;
uniform float uLoose;
uniform float uPixel;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vTone;
varying float vFade;
mat3 spin(vec3 k, float a) { float c = cos(a); float s = sin(a); float t = 1.0 - c; return mat3(t*k.x*k.x+c, t*k.x*k.y+s*k.z, t*k.x*k.z-s*k.y, t*k.x*k.y-s*k.z, t*k.y*k.y+c, t*k.y*k.z+s*k.x, t*k.x*k.z+s*k.y, t*k.y*k.z-s*k.x, t*k.z*k.z+c); }
void main() {
    float turn = aPath.y + uTime * RATE * pow(aPath.x, -1.5);
    float r = aPath.x * (1.0 + uLoose * (0.2 + aTone * 0.9));
    vec3 at = vec3(cos(turn) * r, aPath.z * (1.0 + uLoose * 7.0), -sin(turn) * r);
    mat3 m = spin(normalize(aTurn.xyz), aTurn.w * uTime + aTone * 40.0);
    vec4 centre = viewMatrix * vec4(at, 1.0);
    // Камень меньше пикселя мерцал бы: держим размер, но делаем прозрачнее
    float px = -centre.z * uPixel * 0.62; float own = aPath.w * 0.40 * smoothstep(3.0, 13.0, -centre.z); float size = max(own, px);
    vFade = min(1.0, pow(own / px, 1.4));
    vec3 local = m * position * size;
    vNormalW = m * normal; vWorld = at + local; vTone = aTone;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const beltFragment = /* glsl */ `
uniform vec3 uLight;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vTone;
varying float vFade;
void main() {
    vec3 n = normalize(vNormalW);
    float light = max(dot(n, normalize(-vWorld)), 0.0) + 0.02;
    vec3 c = mix(vec3(0.30, 0.27, 0.24), vec3(0.58, 0.47, 0.36), vTone);
    gl_FragColor = vec4(c * uLight * light * 0.78, vFade);
    #include <colorspace_fragment>
}
`;
