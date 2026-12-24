/** Небо, которое рисуется в панораму (SkyPanorama): купол, выборка и облака. */

export const skyDomeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Выборка из панорамы: общий кусок для неба и для воды. */
export const PANORAMA_MAP = /* glsl */ `
uniform sampler2D uPanoA;
uniform sampler2D uPanoB;
uniform float uPanoMix;
uniform float uPower;
vec4 panoramaAt(vec3 dir) {
    vec3 d = normalize(dir);
    vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853, sqrt(max(d.y, 0.0)));
    // Шов за спиной: без явного уровня там выбирается самая грубая копия
    return mix(textureLod(uPanoA, uv, 0.0), textureLod(uPanoB, uv, 0.0), uPanoMix) * uPower;
}
`;

export const panoramaSkyFragment = /* glsl */ `
${PANORAMA_MAP}
varying vec3 vDir;
void main() {
    gl_FragColor = panoramaAt(vDir);
    #include <colorspace_fragment>
}
`;

/**
 * Кучевые облака: плоское основание на одной высоте и клубящийся верх. Луч
 * проходит слой, в каждой точке смотрит, сколько облака между ней и Солнцем,
 * — отсюда яркие края и сизые животы. Цвет выходит уже умноженным на
 * непрозрачность.
 */
export const cloudFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uCloudSun;
uniform vec3 uCloudShade;
uniform vec3 uCloudHaze;
uniform float uCover;
varying vec2 vUv;

/** Плотность в точке: p — положение над землёй, t — высота в слое 0…1. */
float cloudAt(vec2 p, float t) {
    float mass = textureLod(uNoise, p * 0.031, 0.0).r;
    float heap = textureLod(uNoise, p * 0.107 + 0.4, 0.0).r;
    float puff = textureLod(uNoise, p * 0.41 + t * 0.23, 0.0).r;
    float curl = textureLod(uNoise, p * 1.27 - t * 0.31, 0.0).r;
    float shape = mass * 0.62 + heap * 0.38;
    // Чем выше, тем меньше остаётся: верх собирается в купола
    float dome = shape - (1.0 - uCover) - t * t * 0.24 - (1.0 - smoothstep(0.0, 0.08, t)) * 0.2;
    return clamp((dome + (puff - 0.5) * 0.16 + (curl - 0.5) * 0.07) * 9.0, 0.0, 1.0);
}

void main() {
    float turn = vUv.x * 6.2831853;
    float up = vUv.y * vUv.y;
    float across = sqrt(1.0 - up * up);
    vec3 d = vec3(sin(turn) * across, up, -cos(turn) * across);
    if (up < 0.004) { gl_FragColor = vec4(0.0); return; }

    vec3 h3 = fract(vec3(gl_FragCoord.xyx) * 0.1031);
    h3 += dot(h3, h3.yzx + 33.33);
    float dither = fract((h3.x + h3.y) * h3.z);

    // Земля круглая: у горизонта слой уходит вниз, а не в бесконечность
    vec2 slope = d.xz / (up + 0.045);
    vec2 drift = vec2(uTime * 0.012, uTime * 0.005);
    vec2 toSun = uSunDir.xz / max(uSunDir.y, 0.25);
    vec3 sum = vec3(0.0);
    float clear = 1.0;
    float facing = max(dot(d, uSunDir), 0.0);
    // Тонкий край напротив Солнца вспыхивает
    float silver = pow(facing, 8.0) * 1.6 + pow(facing, 2.0) * 0.25;
    for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + dither) / float(STEPS);
        vec2 p = slope * (1.6 + t * 0.62) + drift;
        float c = cloudAt(p, t);
        if (c <= 0.003) continue;
        float shade = 0.0;
        for (int j = 1; j <= 3; j++) {
            float s = float(j) * 0.11;
            shade += cloudAt(p + toSun * s * 0.62, min(t + s, 1.0));
        }
        float light = exp(-shade * 1.15);
        vec3 tint = mix(uCloudShade * (0.62 + t * 0.5), uCloudSun, light) + uCloudSun * silver * light * (1.0 - c);
        float a = 1.0 - exp(-c * 26.0 / float(STEPS));
        sum += tint * a * clear;
        clear *= 1.0 - a;
        if (clear < 0.01) break;
    }
    float alpha = 1.0 - clear;
    // Дальние облака тонут в дымке
    float haze = exp(-up * 9.0);
    sum = mix(sum, uCloudHaze * alpha, haze * 0.8);
    float fade = smoothstep(0.004, 0.05, up);
    gl_FragColor = vec4(sum, alpha) * fade;
}
`;
