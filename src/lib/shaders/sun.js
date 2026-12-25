import { GRAIN } from '../grain';

/**
 * Солнце в линии водорода. Рисунок — карта из scripts/build-sun.mjs, шейдер
 * только оживляет его: волокна ползут вдоль поля, поверх кипит зерно.
 * Цвет выходит за единицу — его подхватывает свечение.
 */
export const sunVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vEye;
void main() {
    vUv = uv;
    vDir = normalize(position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vEye = transpose(mat3(modelMatrix)) * (cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const HEAT = /* glsl */ `
/** Цвет раскалённого газа: от вишнёвого до почти белого. */
vec3 fire(float h) {
    vec3 c = mix(vec3(0.10, 0.004, 0.0), vec3(0.62, 0.075, 0.004), smoothstep(0.0, 0.34, h));
    c = mix(c, vec3(1.0, 0.27, 0.024), smoothstep(0.26, 0.52, h));
    c = mix(c, vec3(1.25, 0.60, 0.14), smoothstep(0.48, 0.74, h));
    return mix(c, vec3(1.7, 1.30, 0.72), smoothstep(0.70, 1.0, h));
}
`;

export const sunFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform float uDim;
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vEye;
${GRAIN}
${HEAT}
void main() {
    vec3 p = normalize(vDir);
    float mu = clamp(dot(p, normalize(vEye)), 0.0, 1.0);
    // Волокна ползут: две сдвинутые копии карты сменяют друг друга
    float side = max(0.2, sqrt(1.0 - p.y * p.y));
    vec2 way = vec2(noise3(p * 7.0) - 0.5, noise3(p * 7.0 + 3.7) - 0.5) * vec2(0.010 / side, 0.012);
    float a = fract(uTime * 0.045);
    float b = fract(a + 0.5);
    float keep = abs(2.0 * a - 1.0);
    float heat = mix(texture2D(uMap, vUv + way * (a - 0.5)).r, texture2D(uMap, vUv + way * (b - 0.5)).r, keep);
    // Кипение: мелкое зерно, живущее минуты
    #ifndef LIGHT
    float boil = fbm3(p * 58.0 + vec3(0.0, uTime * 0.55, uTime * 0.2)) + fbm3(p * 131.0 - vec3(uTime * 0.8, 0.0, 0.0)) * 0.6;
    heat += (boil - 0.8) * 0.20 * smoothstep(0.1, 0.5, mu);
    #endif
    heat = (heat - 0.5) * 1.42 + 0.47;
    // Угасая, звезда остывает и покрывается тёмными областями
    heat -= uDim * (0.20 + 0.34 * smoothstep(0.42, 0.7, fbm3(p * 5.0 + uTime * 0.02)));

    vec3 col = fire(clamp(heat, 0.0, 1.0));
    // К краю диска видны верхние, более холодные слои: он темнее и краснее
    col *= mix(vec3(0.50, 0.30, 0.17), vec3(1.0), pow(mu, 0.55));
    // Самая кромка светится: там хромосфера видна на просвет
    col += vec3(1.0, 0.20, 0.05) * pow(1.0 - mu, 5.0) * 0.85 * (1.0 - 0.6 * uDim);
    gl_FragColor = vec4(col * mix(1.02, 0.60, uDim), 1.0);
    #include <colorspace_fragment>
}
`;

/**
 * Корона, как её видно в полное затмение: жемчужно-белая, из тонких лучей.
 * Это плоскость, повёрнутая к камере, но рисунок берётся по направлению в
 * мире: облетая Солнце, видишь, как стримеры заходят за край.
 */
export const coronaVertex = /* glsl */ `
varying vec3 vOut;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vOut = world.xyz - modelMatrix[3].xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const coronaFragment = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uReach;
uniform float uDim;
uniform vec4 uStreamers[STREAMERS];
varying vec3 vOut;
${GRAIN}
void main() {
    float r = length(vOut) / uRadius;
    if (r < 0.985) discard;
    vec3 d = normalize(vOut);
    float x = r - 1.0;
    // Шлемы стримеров: широкие у Солнца, к концу стянуты в иглу
    float helm = 0.0;
    for (int i = 0; i < STREAMERS; i++) {
        float c = dot(d, uStreamers[i].xyz);
        float wide = mix(0.10, 0.012, smoothstep(0.0, 1.5, x));
        helm += uStreamers[i].w * exp(-(1.0 - c) / wide);
    }
    helm = helm / (1.0 + helm * 0.35);
    // Нити: шум по направлению почти не меняется вдоль радиуса — выходят лучи
    vec3 q = normalize(d + (noise3(d * 3.0 + 5.0) - 0.5) * 0.10 * x);
    float thread = fbm3(q * 21.0 + vec3(0.0, uTime * 0.010, x * 0.35 - uTime * 0.03));
    #ifndef LIGHT
    thread = mix(thread, fbm3(q * 64.0 + vec3(x * 0.6 - uTime * 0.05, 0.0, 3.0)), 0.45);
    #endif
    thread = smoothstep(0.28, 0.74, thread);
    // Над полюсами — тонкие прямые перья
    float pole = smoothstep(0.80, 0.97, abs(d.y));
    float near = pow(r, -10.0) * 0.42;
    float far = pow(r, -3.1) * (0.028 + 0.19 * helm + 0.055 * pole) * (0.34 + 0.95 * thread);
    float edge = 1.0 - smoothstep(uReach * 0.55, uReach, r);
    // Хромосфера: алая кайма с травой спикул
    float grass = noise3(d * 58.0 + vec3(0.0, uTime * 0.25, 0.0)) * 0.6 + noise3(d * 120.0) * 0.4;
    float rim = 1.0 - smoothstep(0.002, 0.012 + 0.026 * grass, x);
    vec3 col = mix(vec3(1.0, 0.95, 0.90), vec3(1.0, 0.80, 0.56), pow(r, -5.0)) * (near + far) * edge * mix(1.0, 0.22, uDim);
    col = mix(col, col * vec3(1.0, 0.45, 0.25), uDim);
    col += vec3(1.5, 0.24, 0.09) * rim * mix(0.95, 0.35, uDim);
    gl_FragColor = vec4(col * smoothstep(0.985, 0.999, r), 1.0);
    #include <colorspace_fragment>
}
`;

/** Плазма на силовых линиях: корональные петли и протуберанцы — ленты к камере. */
export const loopVertex = /* glsl */ `
attribute vec3 aAhead;
attribute vec4 aStrand; // сторона, доля пути, жребий, вид (0 — петля, 1 — протуберанец)
uniform float uTime;
uniform float uPixel;
uniform float uDim;
varying float vSide;
varying float vWay;
varying float vSeed;
varying float vKind;
varying float vFade;
void main() {
    vSide = aStrand.x; vWay = aStrand.y; vSeed = aStrand.z; vKind = aStrand.w;
    float breathe = 1.0 + 0.012 * sin(uTime * (0.3 + vSeed * 0.5) + vSeed * 40.0) * sin(vWay * 3.14159);
    vec4 here = modelViewMatrix * vec4(position * breathe, 1.0);
    vec4 next = modelViewMatrix * vec4(aAhead * breathe, 1.0);
    vec3 along = normalize(next.xyz - here.xyz);
    vec3 out_ = normalize(cross(along, normalize(here.xyz)));
    float wide = (vKind > 0.5 ? 0.030 : 0.017) * (0.6 + vSeed * 0.9);
    // Тоньше пикселя лента рябит: держим пиксель, а яркость убавляем
    float px = -here.z * uPixel;
    vFade = min(1.0, wide / px);
    here.xyz += out_ * vSide * max(wide, px);
    gl_Position = projectionMatrix * here;
}
`;

export const loopFragment = /* glsl */ `
uniform float uTime;
uniform float uDim;
varying float vSide;
varying float vWay;
varying float vSeed;
varying float vKind;
varying float vFade;
float wave(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(fract(sin(i * 127.1 + vSeed * 311.7) * 43758.5), fract(sin((i + 1.0) * 127.1 + vSeed * 311.7) * 43758.5), f); }
void main() {
    float core = 1.0 - vSide * vSide;
    // Газ поднимается по нити и стекает к опорам — дождь из плазмы
    float down = abs(vWay - 0.5) * 2.0;
    float run = wave(down * 7.0 - uTime * (0.25 + vSeed * 0.35)) * 0.7 + wave(vWay * 19.0 + uTime * 0.4) * 0.3;
    float glow = vKind > 0.5 ? 0.30 + 0.9 * run : (0.25 + 0.75 * run) * (0.55 + 0.45 * down);
    vec3 col = vKind > 0.5 ? vec3(1.9, 0.34, 0.12) : vec3(1.6, 0.92, 0.42);
    gl_FragColor = vec4(col * core * glow * vFade * (vKind > 0.5 ? 0.42 : 0.40) * (1.0 - 0.85 * uDim), 1.0);
    #include <colorspace_fragment>
}
`;

/** Солнечный ветер: короткие штрихи, бегущие от звезды по спирали Паркера. */
export const windVertex = /* glsl */ `
attribute vec3 aDir;
attribute vec3 aSeed; // фаза, скорость, конец штриха
uniform float uTime;
uniform float uInner;
uniform float uLength;
varying float vGlow;
void main() {
    float life = fract(aSeed.x + uTime * 0.055 * (0.55 + aSeed.y * 0.9));
    float r = uInner + (life + aSeed.z * (0.05 + 0.10 * aSeed.y)) * uLength;
    float twist = -r * 0.022;
    vec3 p = vec3(aDir.x * cos(twist) - aDir.z * sin(twist), aDir.y, aDir.x * sin(twist) + aDir.z * cos(twist)) * r;
    vGlow = smoothstep(0.0, 0.08, life) * pow(1.0 - life, 1.5) * (0.35 + aSeed.y * 0.65) * (0.25 + 0.75 * aSeed.z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const windFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vGlow;
void main() {
    gl_FragColor = vec4(uColor * vGlow * uOpacity, 1.0);
    #include <colorspace_fragment>
}
`;
