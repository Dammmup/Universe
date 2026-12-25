import { GRAIN } from '../grain';

/** Живое на картах: стаи, пыль над океаном, огни войны. Цвета линейные. */

/** Птица из двух крыльев: взмахи у каждой в своей фазе, иногда — планирует. */
export const birdVertex = /* glsl */ `
uniform float uTime; uniform vec3 uSunDir; varying float vLit; varying float vWing;
void main() {
    float lot = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
    float glide = smoothstep(0.55, 0.75, sin(uTime * 0.7 + lot * 6.28));
    float beat = sin(uTime * 9.0 + lot * 6.28) * (1.0 - glide * 0.85) + glide * 0.25;
    vec3 p = position; float w = abs(p.x);
    p.y += beat * w * 0.55; p.x *= 1.0 - 0.16 * beat * beat;
    vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vLit = smoothstep(-0.10, 0.30, dot(normalize(world.xyz), uSunDir)); vWing = w;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const birdFragment = /* glsl */ `
varying float vLit; varying float vWing;
void main() {
    vec3 c = mix(vec3(0.75, 0.80, 0.88), vec3(1.0, 0.97, 0.92), vLit) * (0.10 + 0.95 * vLit) * (0.75 + 0.45 * vWing);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/**
 * Пыль Сахары над Атлантикой: пассат несёт её за пять тысяч километров, и ею
 * удобряется Амазония. uv.x — путь на запад, uv.y — поперёк.
 */
export const dustVertex = /* glsl */ `
uniform vec3 uSunDir; varying vec2 vAt; varying vec3 vP; varying float vDay; varying float vFace;
void main() {
    vAt = uv; vP = position; vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 n = normalize(world.xyz); vDay = smoothstep(-0.06, 0.35, dot(n, uSunDir)); vFace = dot(n, normalize(cameraPosition - world.xyz));
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const dustFragment = /* glsl */ `
uniform float uTime; uniform float uPower; varying vec2 vAt; varying vec3 vP; varying float vDay; varying float vFace;
${GRAIN}
void main() {
    float s = vAt.x; float t = vAt.y * 2.0 - 1.0;
    // Пряди вытянуты вдоль ветра и сносятся на запад
    vec2 flow = vec2(s * 9.0 - uTime * 0.05, t * 2.6);
    float bend = fbm3(vec3(flow * vec2(0.45, 0.6), 3.0)) - 0.5;
    float body = fbm3(vec3(flow.x * 0.8, (t + bend * 0.9) * 2.4, uTime * 0.012));
    float wisp = fbm3(vec3(flow.x * 2.6, (t + bend * 1.3) * 9.0, 7.0));
    float a = smoothstep(0.36, 0.78, body * 0.68 + wisp * 0.36);
    float edge = exp(-pow((t + bend * 0.7) * 1.55, 2.0)) * (1.0 - smoothstep(0.75, 1.0, abs(t)));
    float ends = smoothstep(0.0, 0.16, s) * smoothstep(1.0, 0.70, s);
    float cover = a * edge * ends * uPower * smoothstep(0.02, 0.35, vFace);
    vec3 c = mix(vec3(0.62, 0.36, 0.17), vec3(0.86, 0.62, 0.38), wisp) * (0.03 + 0.92 * vDay);
    gl_FragColor = vec4(c, clamp(cover, 0.0, 0.9));
    #include <colorspace_fragment>
}`;

/** Очаги войны: вспышки не по часам, а вразнобой, и тлеющее зарево между ними. */
export const warVertex = /* glsl */ `
attribute vec2 aLot; uniform float uTime; uniform float uScale; uniform float uPower; uniform vec3 uSunDir;
varying float vFlash; varying float vGlow; varying float vDay;
float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0); vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    float beat = uTime * (0.55 + 0.9 * aLot.x) + aLot.y * 31.0; float n = floor(beat); float f = fract(beat);
    float fires = step(0.42, hash(n + aLot.y * 57.0));
    vFlash = fires * exp(-f * 7.0) * (0.5 + 0.9 * hash(n * 1.7 + aLot.x)); vGlow = 0.10 + 0.07 * sin(uTime * 3.1 + aLot.x * 40.0);
    vDay = smoothstep(-0.1, 0.3, dot(normalize(world.xyz), uSunDir));
    gl_PointSize = clamp((0.09 + 0.26 * vFlash) * uScale / -mv.z * step(0.01, uPower), 0.0, 70.0);
    float front = dot(normalize(world.xyz), normalize(cameraPosition - world.xyz)); vFlash *= smoothstep(0.0, 0.2, front) * uPower; vGlow *= smoothstep(0.0, 0.2, front) * uPower;
}`;
export const warFragment = /* glsl */ `
varying float vFlash; varying float vGlow; varying float vDay;
void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
    float core = exp(-r * r * 26.0); float halo = pow(1.0 - r, 3.0);
    vec3 c = vec3(1.0, 0.74, 0.42) * core * vFlash * 3.0 + vec3(1.0, 0.36, 0.10) * halo * (vFlash * 1.1 + vGlow * (1.4 - vDay));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;
