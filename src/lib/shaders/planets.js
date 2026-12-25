import { GRAIN } from '../grain';

/**
 * Планеты. Освещение считается в осях самой планеты: направление на Солнце и
 * на камеру переводится туда в вершинах, поэтому рельеф, полосы и тень колец
 * не зависят от того, как планета наклонена и повёрнута.
 */
export const planetVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vSun;
varying vec3 vEye;
void main() {
    vUv = uv;
    vDir = normalize(position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    mat3 back = transpose(mat3(modelMatrix));
    vSun = back * (uSunAt - world.xyz);
    vEye = back * (cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`.replace('varying vec2 vUv;', 'uniform vec3 uSunAt;\nvarying vec2 vUv;');

const COMMON = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform float uFlip;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vSun;
varying vec3 vEye;
${GRAIN}
float gray(sampler2D map, vec2 uv) { return pow(texture2D(map, uv).r, 2.2); }
/** У серых карт на видеокарте один канал — остальные пусты. */
float tone(vec4 c) { return c.r + c.g; }
/** Рельеф из карты: светлее — выше. Шаг не мельче пикселя, иначе рябит. */
vec3 relief(sampler2D map, vec2 uv, vec3 p, float size, float k) {
    vec2 px = max(vec2(1.0 / size, 2.0 / size), fwidth(uv) * 0.75);
    px.x = min(px.x, 0.01);
    float h = tone(texture2D(map, uv));
    float he = tone(texture2D(map, uv + vec2(px.x, 0.0)));
    float hn = tone(texture2D(map, uv + vec2(0.0, px.y)));
    float side = max(0.08, sqrt(1.0 - p.y * p.y));
    vec3 east = vec3(p.z, 0.0, -p.x) / side;
    vec3 north = cross(p, east);
    return normalize(p - (east * (he - h) / (px.x * 6.283 * side) + north * (hn - h) / (px.y * 3.1416)) * k);
}
/** Пыльный камень отражает почти поровну во все стороны: диск плоский, без блика к центру. */
float rock(vec3 n, vec3 p, vec3 s, vec3 v) {
    float m0 = max(dot(n, s), 0.0) * smoothstep(-0.02, 0.06, dot(p, s));
    float m = max(dot(p, v), 0.02);
    return mix(m0, 1.9 * m0 / (m0 + m), 0.55);
}
/** Густой газ: светотень мягкая, к краю диск темнеет. */
float gas(vec3 p, vec3 s, vec3 v, float k) {
    float m0 = dot(p, s);
    float day = smoothstep(-0.10, 0.22, m0) * max(m0 + 0.08, 0.0) / 1.08;
    return pow(max(day, 0.0), k) * pow(max(dot(p, v), 0.0) + 0.04, k * 0.42);
}
const vec3 NIGHT = vec3(0.010, 0.012, 0.018);
`;

const END = /* glsl */ `
    #include <colorspace_fragment>
`;

export const mercuryFragment = /* glsl */ `
${COMMON}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    float albedo = gray(uMap, vUv);
    vec3 n = relief(uMap, vUv, p, 2048.0, 0.016);
    float light = rock(n, p, s, v);
    vec3 ground = mix(vec3(0.34, 0.29, 0.25), vec3(0.86, 0.80, 0.74), smoothstep(0.04, 0.55, albedo)) * (0.35 + 1.6 * albedo);
    // Остывание: иней ползёт от полюсов и из теней кратеров
    float frost = uFlip * smoothstep(0.30, 0.62, abs(p.y) * 0.85 + fbm3(p * 9.0) * 0.55 - albedo * 0.35 + uFlip * 0.10);
    ground = mix(ground, vec3(0.62, 0.74, 0.88), frost * 0.85);
    vec3 col = ground * (uLight * light * 0.95 + NIGHT);
    // Нагрев: под отвесным Солнцем камень раскалён до тёмно-вишнёвого,
    // и за линией вечера светится ещё какое-то время
    float noon = dot(p, s);
    float heat = pow(smoothstep(0.10, 1.0, noon), 2.0) + 0.35 * smoothstep(-0.30, -0.02, noon) * smoothstep(0.16, -0.02, noon);
    col += vec3(1.0, 0.17, 0.025) * heat * (0.10 + 0.50 * smoothstep(0.40, 0.75, fbm3(p * 13.0)) * (1.0 - albedo)) * (1.0 - uFlip) * uLight.r;
    gl_FragColor = vec4(col, 1.0);
${END}
}
`;

export const venusFragment = /* glsl */ `
uniform sampler2D uGround;
${COMMON}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    // Облака обегают планету за четыре дня и вытягиваются в лежачую букву «игрек»
    float a = fract(uTime * 0.018); float b = fract(a + 0.5); float keep = abs(2.0 * a - 1.0);
    vec2 wind = vec2(0.10 * sqrt(1.0 - p.y * p.y) + (noise3(p * 4.0) - 0.5) * 0.04, (noise3(p * 4.0 + 9.0) - 0.5) * 0.03);
    float veil = mix(texture2D(uMap, vUv - wind * (a - 0.5)).r, texture2D(uMap, vUv - wind * (b - 0.5)).r, keep);
    vec3 cream = mix(vec3(0.50, 0.27, 0.085), vec3(1.0, 0.80, 0.50), smoothstep(0.50, 0.84, veil + (fbm3(vec3(p.x * 3.0, p.y * 11.0, p.z * 3.0)) - 0.5) * 0.14));
    vec3 col = cream * uLight * gas(p, s, v, 0.92) * 0.78;
    // Без панциря: облака рвутся, под ними — базальтовые равнины и рифты
    if (uFlip > 0.001) {
        float land = gray(uGround, vUv);
        vec3 n = relief(uGround, vUv, p, 2048.0, 0.035);
        vec3 lava = mix(vec3(0.085, 0.058, 0.046), vec3(0.62, 0.40, 0.25), smoothstep(0.03, 0.62, land));
        vec3 bare = lava * (uLight * rock(n, p, s, v) * 1.5 + NIGHT);
        bare += vec3(1.0, 0.20, 0.03) * smoothstep(0.52, 0.86, land) * 0.16 * (1.2 - max(dot(p, s), 0.0));
        float gone = smoothstep(0.0, 0.22, uFlip * 1.35 - 0.12 - fbm3(p * 5.0 + uTime * 0.01) - (veil - 0.6) * 0.35);
        col = mix(col, bare, gone);
    }
    gl_FragColor = vec4(col + cream * NIGHT * 0.6 * (1.0 - uFlip), 1.0);
${END}
}
`;

export const marsFragment = /* glsl */ `
uniform sampler2D uLows;
${COMMON}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    vec3 map = texture2D(uMap, vUv).rgb;
    float l = dot(map, vec3(0.299, 0.587, 0.114));
    // Карта раскрашена ярче жизни: настоящий Марс — цвета ириски
    vec3 ground = mix(vec3(l), map, 0.60) * vec3(1.02, 0.95, 0.82) * mix(0.62, 1.42, smoothstep(0.10, 0.40, l));
    float ice = smoothstep(0.42, 0.75, min(map.g, map.b));
    ice *= smoothstep(0.82, 0.93, abs(p.y));
    float lat = abs(p.y); float rag = fbm3(p * 8.0) * 0.62 + fbm3(p * 31.0) * 0.38;
    // Замерзание: углекислый иней опускается ниже шапок; оттепель съедает и шапки
    float frost = (1.0 - uFlip) * smoothstep(0.0, 0.035, lat - 0.885 + (rag - 0.5) * 0.20);
    float cap = max(ice * smoothstep(0.0, 0.10, lat - 0.965 * uFlip + (rag - 0.5) * 0.06 * uFlip), frost * 0.8);
    ground = mix(mix(ground, vec3(0.42, 0.22, 0.11), ice), vec3(0.88, 0.90, 0.93), cap);
    vec3 n = relief(uMap, vUv, p, 3840.0, 0.030 * (1.0 - cap));
    float low = texture2D(uLows, vUv).r * 1.4 + (rag - 0.5) * 0.22 + (0.32 - l) * 0.25;
    float level = 1.25 - 0.98 * uFlip;
    float sea = smoothstep(level, level + 0.035, low);
    float shore = smoothstep(level - 0.22, level, low) * uFlip;
    ground = mix(ground, vec3(0.13, 0.17, 0.055) * (0.6 + rag), shore * 0.72 * (1.0 - cap));
    float light = rock(n, p, s, v);
    vec3 col = ground * (uLight * light * 0.86 + NIGHT);
    vec3 half_ = normalize(s + v);
    vec3 water = mix(vec3(0.008, 0.045, 0.075), vec3(0.02, 0.13, 0.16), smoothstep(level + 0.18, level, low)) * max(dot(p, s), 0.0) * 1.6
        + vec3(1.0, 0.92, 0.8) * pow(max(dot(p, half_), 0.0), 420.0) * 0.5;
    col = mix(col, water * uLight, sea);
    // Воздух: сейчас — тонкая рыжая пыль, в оттепель — голубая дымка и облака
    float haze = pow(1.0 - max(dot(p, v), 0.0), 2.6);
    float day = smoothstep(-0.12, 0.35, dot(p, s));
    float cloud = smoothstep(0.52, 0.78, fbm3(p * vec3(5.0, 9.0, 5.0) + vec3(uTime * 0.012, 0.0, 0.0)) * 0.7 + fbm3(p * 17.0) * 0.3) * uFlip;
    col = mix(col, vec3(0.92) * uLight * max(dot(p, s) + 0.05, 0.0), cloud * 0.75);
    col += mix(vec3(0.55, 0.30, 0.16), vec3(0.20, 0.42, 0.75), uFlip) * haze * day * (0.42 + 0.5 * uFlip) * uLight;
    gl_FragColor = vec4(col, 1.0);
${END}
}
`;

/** Пояса газового гиганта: каждый дует в свою сторону, спираль пятна крутится. */
const FLOW = /* glsl */ `
vec3 zonal(vec2 uv) {
    vec3 c = vec3(0.0);
    for (int i = 0; i < 6; i++) c += textureLod(uMap, vec2((float(i) + 0.5) / 6.0, uv.y), 5.0).rgb;
    return c / 6.0;
}
`;

export const jupiterFragment = /* glsl */ `
${COMMON}
${FLOW}
const vec2 SPOT = vec2(0.3675, 0.3925);
const vec2 OVAL = vec2(0.031, 0.040);
vec3 deck(vec2 uv, float phase, vec3 p) {
    float lat = (uv.y - 0.5) * 3.1416;
    float jet = sin(lat * 15.0 + 0.6) * 0.55 * exp(-lat * lat * 1.4) + exp(-pow(lat / 0.12, 2.0)) * 1.1;
    vec2 off = uv - SPOT; vec2 q = off / OVAL; float d = length(q);
    float hold = smoothstep(1.0, 2.6, d);
    vec2 to = uv + vec2(jet * 0.034 * hold, (noise3(p * 16.0 + 4.0) - 0.5) * 0.0075 * hold) * phase;
    float turn = phase * 1.7 * (1.0 - smoothstep(0.55, 1.7, d));
    vec2 r = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn)) * OVAL + SPOT;
    return texture2D(uMap, d < 1.7 ? r : to).rgb;
}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    float a = fract(uTime * 0.028); float b = fract(a + 0.5); float keep = abs(2.0 * a - 1.0);
    vec3 map = mix(deck(vUv, a - 0.5, p), deck(vUv, b - 0.5, p), keep);
    // Само пятно глубже по цвету, чем на сводной карте
    float eye = 1.0 - smoothstep(0.45, 1.05, length((vUv - SPOT) / OVAL));
    map = mix(map, map * vec3(1.10, 0.66, 0.50), eye * 0.62);
    if (uFlip > 0.001) map = mix(map, zonal(vUv), smoothstep(0.0, 1.0, uFlip) * 0.94);
    map = pow(map, vec3(1.18)) * vec3(1.04, 0.98, 0.90);
    vec3 col = map * uLight * gas(p, s, v, 0.95) * 1.02;
    // Ночная сторона: зарницы гроз под облаками
    float night = smoothstep(0.02, -0.25, dot(p, s));
    float cell = beadsF(p, 9.0).y; float tick = floor(uTime * 2.2 + cell * 31.0);
    float bolt = step(0.972, fract(sin(tick * 12.9898 + cell * 78.233) * 43758.5453)) * smoothstep(0.42, 0.05, beadsF(p, 9.0).x);
    col += vec3(0.55, 0.70, 1.0) * bolt * night * 0.55 * (1.0 - uFlip) + map * NIGHT;
    gl_FragColor = vec4(col, 1.0);
${END}
}
`;

/** Сколько света пропускают кольца: карта — профиль вдоль радиуса. */
const RING_AT = /* glsl */ `
uniform sampler2D uRing;
const vec2 RING = vec2(RING_FROM, RING_TO);
vec4 ringAt(float r) {
    float x = (r - RING.x) / (RING.y - RING.x);
    return texture2D(uRing, vec2(clamp(x, 0.002, 0.998), 0.5)) * step(0.0, x) * step(x, 1.0);
}
`;

export const saturnFragment = /* glsl */ `
${COMMON}
${RING_AT}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    vec3 map = texture2D(uMap, vUv + vec2(uTime * 0.0006, 0.0)).rgb;
    float wisp = fbm3(vec3(p.x * 5.0, p.y * 60.0, p.z * 5.0) + vec3(uTime * 0.01));
    map = mix(map, map * vec3(1.02, 0.95, 0.80), 0.7) * (0.93 + 0.14 * wisp);
    float light = gas(p, s, v, 0.92);
    // Тень колец: луч от точки к Солнцу пересекает их плоскость
    float t = -p.y / (abs(s.y) < 0.001 ? 0.001 : s.y);
    if (t > 0.0) {
        float r = length((p + s * t).xz);
        light *= 1.0 - ringAt(r).a * 0.88 * (1.0 - 0.8 * uFlip);
    }
    // Лёд осыпается: в средних широтах от него темнеют полосы
    float rain = uFlip * smoothstep(0.14, 0.0, abs(abs(p.y) - 0.62)) * (0.5 + 0.5 * noise3(vec3(p.xz * 14.0, uTime * 0.3)));
    vec3 col = map * uLight * light * 0.80 + vec3(0.30, 0.42, 0.50) * rain * 0.16 * max(dot(p, s) + 0.2, 0.0) + map * NIGHT;
    // Ночную сторону подсвечивают кольца
    col += map * vec3(0.9, 0.82, 0.68) * 0.030 * (1.0 - uFlip) * smoothstep(0.6, 0.0, abs(p.y)) * uLight;
    gl_FragColor = vec4(col, 1.0);
${END}
}
`;

export const ringVertex = /* glsl */ `
uniform vec3 uSunAt;
varying vec3 vAt;
varying vec3 vSun;
varying vec3 vEye;
void main() {
    vAt = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    mat3 back = transpose(mat3(modelMatrix));
    vSun = back * (uSunAt - world.xyz);
    vEye = back * (cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const ringFragment = /* glsl */ `
uniform float uTime;
uniform float uFlip;
uniform vec3 uLight;
varying vec3 vAt;
varying vec3 vSun;
varying vec3 vEye;
${GRAIN}
${RING_AT}
void main() {
    float r = length(vAt.xz);
    vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    vec4 ice = ringAt(r);
    float angle = atan(vAt.z, vAt.x);
    // Внутренние льдинки обгоняют внешние
    float run = angle + uTime * 0.22 * pow(r, -1.5);
    vec2 turn = vec2(cos(run), sin(run));
    float clump = fbm3(vec3(turn * r * 7.0, r * 21.0));
    float fine = noise3(vec3(turn * r * 60.0, r * 90.0));
    float dense = ice.a * (0.90 + 0.20 * (fine - 0.5));
    // Распад: диск рвётся на клочья, и они сползают к планете
    if (uFlip > 0.001) {
        float sink = fbm3(vec3(turn * (r + uTime * 0.03) * 5.0, r * 9.0 + uTime * 0.18));
        dense *= 1.0 - smoothstep(0.0, 0.28, uFlip * 0.90 - 0.10 - mix(clump, sink, 0.5) * 0.95);
    }
    // Тень планеты: точка кольца, луч к Солнцу, единичный шар
    float b = dot(vAt, s); float miss = sqrt(max(dot(vAt, vAt) - b * b, 0.0));
    float lit = b > 0.0 ? 1.0 : smoothstep(0.975, 1.02, miss);
    // С освещённой стороны кольца отражают, с обратной — просвечивают
    bool front = s.y * v.y > 0.0;
    float back = (1.0 - dense) * 0.9 + 0.10;
    float glow = front ? 0.72 + 0.28 * pow(max(dot(s, v), 0.0), 3.0) : back * (0.35 + 1.1 * pow(max(-dot(s, v), 0.0), 4.0));
    vec3 col = ice.rgb * vec3(1.0, 0.94, 0.84) * uLight * glow * lit * 0.98;
    gl_FragColor = vec4(col, dense);
    if (dense < 0.003) discard;
${END}
}
`;

/** Льдинки, падающие с колец на планету по силовым линиям. */
export const rainVertex = /* glsl */ `
attribute vec4 aDrop; // угол, радиус старта, фаза, полушарие
uniform float uTime;
uniform float uFlip;
uniform float uScale;
varying float vGlow;
void main() {
    float t = fract(aDrop.z + uTime * 0.085);
    float turn = aDrop.x - uTime * 0.05 - t * 0.7;
    float fall = t * t;
    float r = mix(aDrop.y, 1.0, fall);
    float lat = 0.68 * aDrop.w * smoothstep(0.0, 1.0, fall);
    vec3 p = vec3(cos(turn) * cos(lat), sin(lat), sin(turn) * cos(lat)) * r;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vGlow = uFlip * smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.86, t);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((0.010 + 0.034 * pow(fract(aDrop.z * 17.3), 4.0)) * uScale / -mv.z, 1.0, 5.0);
}
`;

export const rainFragment = /* glsl */ `
uniform vec3 uLight;
varying float vGlow;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(vec3(0.72, 0.86, 1.0) * uLight * vGlow * max(0.0, 1.0 - d) * 0.8, 1.0);
    #include <colorspace_fragment>
}
`;

export const uranusFragment = /* glsl */ `
${COMMON}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    float band = 0.5 + 0.5 * sin(p.y * 11.0 + fbm3(p * 3.0) * 0.8);
    vec3 map = mix(vec3(0.42, 0.70, 0.74), vec3(0.58, 0.82, 0.83), smoothstep(0.45, 0.95, p.y) * 0.8 + band * 0.10);
    gl_FragColor = vec4(map * (uLight * gas(p, s, v, 0.88) * 0.85 + NIGHT), 1.0);
${END}
}
`;

export const neptuneFragment = /* glsl */ `
${COMMON}
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    vec3 map = texture2D(uMap, vUv + vec2(uTime * 0.0012, 0.0)).rgb;
    // «Синька» старых снимков — усиленный контраст; на деле Нептун немногим синее Урана
    float l = dot(map, vec3(0.299, 0.587, 0.114));
    map = mix(mix(vec3(0.16, 0.36, 0.62), vec3(0.42, 0.68, 0.86), smoothstep(0.04, 0.24, l)), map * 1.6, 0.34);
    float cirrus = smoothstep(0.60, 0.80, fbm3(vec3(p.x * 4.0, p.y * 34.0, p.z * 4.0) + vec3(uTime * 0.02, 0.0, 0.0))) * smoothstep(0.75, 0.3, abs(p.y));
    map = mix(map, vec3(0.86, 0.93, 1.0), cirrus * 0.55);
    gl_FragColor = vec4(map * (uLight * gas(p, s, v, 0.9) * 0.90 + NIGHT), 1.0);
${END}
}
`;

export const moonFragment = /* glsl */ `
${COMMON}
uniform vec3 uPlanetAt;
varying vec3 vPlanet;
void main() {
    vec3 p = normalize(vDir); vec3 s = normalize(vSun); vec3 v = normalize(vEye);
    vec3 map = texture2D(uMap, vUv).rgb;
    vec3 n = relief(uMap, vUv, p, 1024.0, 0.013);
    // Поглощение: альбедо падает почти до нуля — диск чернее неба
    vec3 ground = mix(map * 1.25, map * 0.045, uFlip);
    vec3 col = ground * uLight * rock(n, p, s, v) * 1.0 + ground * NIGHT;
    // Пепельный свет: ночную сторону подсвечивает Земля
    col += ground * vec3(0.30, 0.42, 0.62) * 0.05 * max(dot(p, normalize(vPlanet)), 0.0) * uLight;
    gl_FragColor = vec4(col, 1.0);
${END}
}
`;

export const moonVertex = planetVertex
    .replace('void main() {', 'uniform vec3 uPlanetAt;\nvarying vec3 vPlanet;\nvoid main() {')
    .replace('vEye =', 'vPlanet = back * (uPlanetAt - world.xyz);\n    vEye =');

/**
 * Воздух над краем диска: сколько газа луч зацепил, решает ближайшая к центру
 * точка. Против света кайма вспыхивает кольцом — так Венеру видят перед Солнцем.
 */
export const airVertex = /* glsl */ `
uniform vec3 uSunAt;
varying vec3 vAt;
varying vec3 vSun;
varying vec3 vEye;
void main() {
    vAt = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    mat3 back = transpose(mat3(modelMatrix));
    vSun = back * (uSunAt - modelMatrix[3].xyz);
    vEye = back * (cameraPosition - world.xyz) / dot(back[0], back[0]);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const airFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uDepth;
uniform float uPower;
uniform vec3 uLight;
varying vec3 vAt;
varying vec3 vSun;
varying vec3 vEye;
void main() {
    vec3 v = normalize(vEye); vec3 s = normalize(vSun);
    vec3 close = vAt - v * dot(vAt, v);
    float b = length(close);
    if (b < 0.995) discard;
    float day = smoothstep(-0.30, 0.45, dot(close / b, s));
    float through = pow(max(-dot(v, s), 0.0), 12.0);
    float glow = exp(-(b - 1.0) / uDepth) * smoothstep(0.995, 1.004, b);
    gl_FragColor = vec4(uColor * uLight * glow * (day + through * 2.2) * uPower, 1.0);
    #include <colorspace_fragment>
}
`;
