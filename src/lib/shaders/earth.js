/** Цветная оболочка вокруг планеты — смог и гарь поверх обычного воздуха. */
export const atmosphereVertex = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;

void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vPosW = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const atmosphereFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunsetColor;
uniform vec3 uSunDir;
uniform float uIntensity;
uniform float uPower;
uniform float uEdge;

varying vec3 vNormalW;
varying vec3 vPosW;

void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);

    // Ярче всего у лимба планеты и на нет к краю оболочки. Прежний френель
    // делал наоборот: свечение обрывалось на самом ярком месте, и вокруг
    // Земли стояла ровная синяя кайма с резкой границей
    float rim = pow(clamp(abs(dot(N, V)) / uEdge, 0.0, 1.0), uPower);
    float sun = max(dot(N, uSunDir), 0.0);

    // На линии терминатора рассеяние краснеет, как настоящий закат
    float sunset = pow(max(0.0, 1.0 - abs(dot(N, uSunDir))), 6.0);
    vec3 color = mix(uColor, uSunsetColor, sunset * 0.75);

    float glow = rim * (0.18 + sun * 1.05) * uIntensity;
    gl_FragColor = vec4(color * glow, glow);
    #include <colorspace_fragment>
}
`;
