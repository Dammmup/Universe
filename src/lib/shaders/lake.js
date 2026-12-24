import { PANORAMA_MAP } from './sky';

export const lakeVertex = /* glsl */ `
varying vec3 vW;
#ifdef MIRROR
uniform mat4 textureMatrix;
varying vec4 vMirror;
#endif
void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    #ifdef MIRROR
        vMirror = textureMatrix * vec4(position, 1.0);
    #endif
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/**
 * Лесное или горное озеро.
 * common  — общие функции сцены; среди них mapAt(p): r — дно, g — солнце, b — небо;
 * top     — что поднимается над водой в точке карты (для отражения без зеркала);
 * hill    — vec3 hill(p, n): цвет берега в отражении;
 * body    — выражение: собственный цвет воды;
 * stir    — что ещё морщит воду: добавляет к наклону g (кольца дождя);
 * surface — чем вода покрыта: лёд, листья. Меняет col и pass.
 */
export const lakeFragment = ({ common, uniforms = '', top, hill, body, stir = '', surface = '' }) => /* glsl */ `
${common}
${uniforms}
${PANORAMA_MAP}
uniform float uSea;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
#ifdef MIRROR
uniform sampler2D tDiffuse;
varying vec4 vMirror;
#endif

vec2 ripple(vec2 p, float s, vec2 v) {
    return (texture2D(uNoise, p * s + v * uTime).yz - 0.5) * GRAIN * s;
}

float topAt(vec2 p) { return ${top}; }
${hill}
/** Берег в воде без второго прохода: луч идёт по карте высот. */
vec4 rangeInWater(vec3 from, vec3 dir) {
    float t = 1.5;
    float last = 0.0;
    for (int i = 0; i < 26; i++) {
        vec3 p = from + dir * t;
        float gap = p.y - topAt(p.xz);
        if (gap < 0.0) {
            // Уточняем место попадания
            float lo = last;
            float hi = t;
            for (int j = 0; j < 4; j++) {
                float m = (lo + hi) * 0.5;
                vec3 q = from + dir * m;
                if (q.y < topAt(q.xz)) hi = m; else lo = m;
            }
            p = from + dir * hi;
            vec2 e = vec2(1.0, 0.0);
            vec3 n = normalize(vec3(topAt(p.xz - e.xy) - topAt(p.xz + e.xy), 2.0, topAt(p.xz - e.yx) - topAt(p.xz + e.yx)));
            vec4 range = mapAt(p.xz);
            vec3 c = hill(p, n) * (uAmbient * 0.55 * range.b + uSunCol * max(dot(n, uSunDir), 0.0) * range.g * 0.9);
            float fog = smoothstep(uFogRange.x, uFogRange.y, hi + length(cameraPosition - from));
            return vec4(mix(c, uFog, fog), 1.0);
        }
        last = t;
        t += max(0.9, gap * 0.62);
        if (t > 190.0) break;
    }
    return vec4(0.0);
}

void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vW.xz;
    float depth = max(uSea - mapAt(p).r, 0.0);

    // Ветер ходит по озеру пятнами: где-то рябь, где-то зеркало
    float gust = smoothstep(0.42, 0.66, texture2D(uNoise, p * 0.013 + uTime * vec2(0.003, 0.001)).r);
    vec2 g = (ripple(p, 0.21, vec2(0.012, 0.007)) * 0.05 + ripple(p.yx, 0.83, vec2(-0.03, 0.021)) * 0.017) * mix(0.16, 1.0, gust);
    ${stir}
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = max(dot(N, V), 0.02);
    float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0) / (1.0 + gust * 0.5);

    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.002;
    vec3 refl = mix(uHorizon, uZenith, pow(R.y, 0.5));
    vec4 cloud = panoramaAt(R);
    refl = refl * (1.0 - cloud.a) + cloud.rgb;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.5, -N.z * 0.8);
        refl = min(texture2D(tDiffuse, clamp(uv, 0.002, 0.998)).rgb, vec3(4.0));
    #else
        vec4 hill = rangeInWater(vW, normalize(R));
        refl = mix(refl, hill.rgb, hill.a);
    #endif

    // Ледниковая вода: каменная мука делает её молочно-бирюзовой
    vec3 light = (uAmbient * 0.6 + uSunCol * 0.45 * mapAt(p).g) * cloudShade(p);
    vec3 body = (${body}) * light;
    float thick = 1.0 - exp(-depth * 0.75);

    vec3 H = normalize(V + uSunDir);
    float a2 = mix(0.0009, 0.006, gust);
    float nh = max(dot(N, H), 0.0);
    float k = nh * nh * (a2 - 1.0) + 1.0;
    float spec = a2 / (3.1416 * k * k);
    vec3 sun = uSunCol * min(spec * 0.02 / max(NV, 0.2), 4.0) * mapAt(p).g;

    float pass = (1.0 - F) * (1.0 - thick);
    vec3 col = refl * F + body * (1.0 - F) * thick + sun;
    ${surface}
    float rim = smoothstep(0.0, 0.06, depth);
    col *= rim;
    pass = mix(1.0, pass, rim);
    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    col = mix(col, uFog, fog * rim);
    pass *= 1.0 - fog * rim;
    gl_FragColor = vec4(col, 1.0 - pass);
    #include <colorspace_fragment>
}
`;
