/** Клубы: пепел, дым, снежная пыль, туман. Рисует их компонент Puffs. */

export const puffVertex = /* glsl */ `
attribute vec4 aPuff;
attribute vec4 aLook;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vW;
varying vec3 vRight;
varying vec3 vUp;
void main() {
    vUv = position.xy * 2.0;
    vLook = aLook;
    vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vW = aPuff.xyz + (vRight * position.x + vUp * position.y) * aPuff.w * 2.0;
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

/** aLook: зерно, плотность, жар снизу, возраст. */
export const puffFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uFloor;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uTint;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vW;
varying vec3 vRight;
varying vec3 vUp;
float falloff(float from, float to, float x) {
    return 1.0 - smoothstep(to, from, x);
}
void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float turn = vLook.x * 6.283 + vLook.w * 0.5;
    mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec2 q = spin * vUv * 0.2 + vLook.x * 7.3;
    vec4 big = texture2D(uNoise, q);
    vec4 small = texture2D(uNoise, q * 3.1 - uTime * 0.004);
    float lump = big.r * 0.62 + small.r * 0.38;
    float body = falloff(1.0, 0.25, r + (0.5 - lump) * 1.15);
    float alpha = body * vLook.y * falloff(1.0, 0.8, r);
    // У земли клуб тает, а не режется о неё
    alpha *= smoothstep(uFloor, uFloor + 1.6, vW.y);
    if (alpha < 0.004) discard;

    // Клуб освещён как шар с буграми
    vec2 tilt = -(((big.yz - 0.5) * 0.9 + (small.yz - 0.5) * 0.8) * spin) * 2.2;
    vec2 face = vUv * 0.75 + tilt;
    vec3 n = normalize(vRight * face.x + vUp * face.y + cross(vRight, vUp) * 0.75);
    float sun = max(dot(n, uSunDir) * 0.6 + 0.4, 0.0);
    vec3 col = uTint * (uAmbient * (0.45 + 0.35 * n.y) + uSunCol * sun * sun * 0.85);
    col *= 0.62 + 0.6 * lump;
    float under = max(-n.y * 0.7 + 0.45, 0.0);
    col += vec3(1.0, 0.24, 0.035) * vLook.z * (under + (1.0 - lump) * 0.6) * 1.6;
    float fog = smoothstep(uFogRange.x, uFogRange.y, length(cameraPosition - vW));
    gl_FragColor = vec4(mix(col, uFog, fog * 0.4), alpha);
    #include <colorspace_fragment>
}
`;
