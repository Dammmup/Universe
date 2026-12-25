/**
 * Френелевская оболочка: мембрана клетки. Без transmission — слишком дорого
 * для слабых GPU.
 */

export const fresnelVertex = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vUv;

void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const fresnelFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uRim;
uniform float uPower;
uniform float uAlpha;
uniform float uGain;

varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vUv;

void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float fres = pow(max(0.0, 1.0 - abs(dot(N, V))), uPower);
    vec3 col = mix(uColor, uRim, fres);
    float alpha = mix(uAlpha, 0.95, fres) * uGain;
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
}
`;
