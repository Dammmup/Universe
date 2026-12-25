import { GRAIN } from '../grain';
import { moonFragment } from './planets';

/** Машина времени: кольцо на орбите, огни Луны, сгорающие спутники, эхо событий. */

/** Орбитальное кольцо: собирается сегментами от трёх опор, вдоль него — окна. */
export const ringVertex = /* glsl */ `
uniform vec3 uSunDir; varying vec3 vP; varying vec3 vN; varying vec3 vW; varying vec3 vWn;
void main() {
    vP = position; vN = normal; vec4 world = modelMatrix * vec4(position, 1.0);
    vW = world.xyz; vWn = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const ringFragment = /* glsl */ `
uniform vec3 uSunDir; uniform float uGrown; uniform float uRuin; uniform float uLive; uniform float uTime; uniform float uPlanet; uniform float uSunlight;
varying vec3 vP; varying vec3 vN; varying vec3 vW; varying vec3 vWn;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
    const float PARTS = 180.0;
    float a = fract(atan(vP.z, vP.x) / 6.2831853); float part = floor(a * PARTS); float at = fract(a * PARTS);
    // От трёх опор сегменты растут в обе стороны и встречаются посередине
    float from = abs(fract((part + 0.5) / PARTS * 3.0) - 0.5) * 2.0; from = 1.0 - from;
    if (from + (hash(vec2(part, 3.0)) - 0.5) * 0.03 > uGrown * 1.03) discard;
    if (hash(vec2(part, 9.0)) < uRuin * 0.92) discard;
    float edge = min(at, 1.0 - at); float px = fwidth(a * PARTS);
    // Тень планеты: луч к Солнцу упирается в шар
    float b = dot(vW, uSunDir); float miss = length(vW - uSunDir * b); float lit = b > 0.0 ? 1.0 : smoothstep(uPlanet * 0.985, uPlanet * 1.02, miss);
    vec3 n = normalize(vWn); if (!gl_FrontFacing) n = -n; vec3 v = normalize(cameraPosition - vW);
    float panel = 0.55 + 0.45 * hash(vec2(part, floor(vP.y * 150.0)));
    float seam = mix(0.45, 1.0, smoothstep(0.02, 0.02 + px, edge));
    float sun = max(dot(n, uSunDir), 0.0); float spark = pow(max(dot(n, normalize(uSunDir + v)), 0.0), 40.0);
    vec3 c = vec3(0.62, 0.66, 0.72) * panel * seam * (sun * 0.85 + 0.06) * lit * uSunlight + vec3(1.0, 0.95, 0.86) * spark * lit * 0.9;
    // Окна: мельче пикселя сливаются в ровный свет
    vec2 w = vec2(a * PARTS * 14.0, vP.y * 420.0); vec2 id = floor(w); vec2 f = abs(fract(w) - 0.5); float soft = clamp(1.4 - max(fwidth(w).x, fwidth(w).y), 0.0, 1.0);
    float pane = mix(0.20, step(0.55, hash(id)) * smoothstep(0.42, 0.30, max(f.x, f.y)), soft);
    float dim = uLive * (0.35 + 0.65 * (1.0 - lit * sun));
    c += mix(vec3(1.0, 0.72, 0.38), vec3(0.62, 0.80, 1.0), step(0.72, hash(vec2(part, 5.0)))) * pane * dim * 1.25;
    // Поезд огней идёт по кромке
    c += vec3(0.55, 0.80, 1.0) * exp(-pow((fract(a * 9.0 - uTime * 0.05) - 0.5) * 60.0, 2.0)) * uLive * 0.7;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/** Лифт: нить от экватора к кольцу, по ней едут кабины. */
export const liftFragment = /* glsl */ `
uniform float uGrown; uniform float uRuin; uniform float uLive; uniform float uTime; varying vec3 vP;
void main() {
    float s = clamp(vP.y + 0.5, 0.0, 1.0); if (s > smoothstep(0.02, 0.22, uGrown) || uRuin > 0.5) discard;
    float car = exp(-pow((fract(s * 2.0 - uTime * 0.11) - 0.5) * 22.0, 2.0)) + exp(-pow((fract(s * 1.5 + uTime * 0.08) - 0.5) * 24.0, 2.0));
    vec3 c = vec3(0.34, 0.42, 0.55) * 0.55 + vec3(1.0, 0.86, 0.62) * car * uLive * 1.8;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/** Луна с поселениями: огни тянутся цепочками от нескольких баз. */
export const colonyFragment = moonFragment
    .replace('uniform vec3 uPlanetAt;', 'uniform vec3 uPlanetAt; uniform float uTown;')
    .replace('gl_FragColor = vec4(col, 1.0);', `
    if (uTown > 0.0) {
        grainPx = length(fwidth(p)); float dark = 1.0 - smoothstep(-0.05, 0.25, dot(p, s));
        // Базы стоят у края видимой стороны: там в этом кадре лунная ночь
        float near = smoothstep(0.42, 0.0, distance(p, vec3(0.80, 0.22, -0.56))) + smoothstep(0.34, 0.0, distance(p, vec3(0.86, -0.32, -0.40))) + smoothstep(0.30, 0.0, distance(p, vec3(0.64, 0.62, -0.46))) + smoothstep(0.26, 0.0, distance(p, vec3(0.96, 0.05, -0.26)));
        vec2 z = beadsF(p, 30.0); float lamp = smoothstep(0.42, 0.05, z.x) * step(1.0 - near * uTown * 1.15, z.y + 0.12);
        float haze = near * uTown * 0.05;
        col += vec3(1.0, 0.78, 0.46) * (lamp * 2.6 + haze) * (0.18 + 0.82 * dark);
    }
    gl_FragColor = vec4(col, 1.0);`);

/** Спутники сгорают: у каждого следа свой жребий и своя секунда. */
export const fallVertex = /* glsl */ `
attribute vec3 aAhead; attribute vec4 aLot; uniform float uTime; uniform float uPower; uniform float uPixel;
varying float vAlong; varying float vHeat; varying float vSide;
void main() {
    float beat = uTime * (0.16 + 0.14 * aLot.x) + aLot.y * 9.0; float n = floor(beat); float f = fract(beat) * 3.4;
    float mine = step(fract(sin((n + aLot.z * 71.0) * 12.9898) * 43758.5453), uPower);
    float head = clamp(f, 0.0, 1.0); vAlong = aLot.w; vSide = position.x;
    vHeat = mine * smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.55, 1.0, f));
    // Путь — дуга большого круга, к концу прижимается к земле
    vec3 side = normalize(cross(aAhead, vec3(aLot.y - 0.5, aLot.z - 0.5, aLot.x - 0.5))); float turn = (head - vAlong * 0.34) * 0.62; float high = 1.045 - 0.035 * head;
    vec4 mv = modelViewMatrix * vec4((aAhead * cos(turn) + side * sin(turn)) * high, 1.0); vec4 to = modelViewMatrix * vec4((aAhead * cos(turn + 0.02) + side * sin(turn + 0.02)) * high, 1.0);
    vec3 wide = normalize(cross(to.xyz - mv.xyz, -mv.xyz) + vec3(1e-6)); mv.xyz += wide * position.x * max(0.012 * (1.0 - vAlong), uPixel * -mv.z);
    gl_Position = projectionMatrix * mv;
}`;
export const fallFragment = /* glsl */ `
varying float vAlong; varying float vHeat; varying float vSide;
void main() {
    float body = pow(1.0 - vAlong, 2.2) * (1.0 - vSide * vSide);
    vec3 c = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.95, 0.85), pow(1.0 - vAlong, 5.0)) * body * vHeat * 3.0;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/** Эхо события: волна света расходится по воздуху от места, где всё случилось. */
export const echoVertex = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vEye;
void main() { vP = normalize(position); vec4 world = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * position); vEye = cameraPosition - world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`;
export const echoFragment = /* glsl */ `
uniform vec3 uAt; uniform vec3 uTone; uniform float uAge; varying vec3 vP; varying vec3 vN; varying vec3 vEye;
${GRAIN}
void main() {
    float d = acos(clamp(dot(normalize(vP), uAt), -1.0, 1.0)); float front = uAge * 0.95; float fade = exp(-uAge * 0.95);
    float wide = 0.045 + 0.05 * front; float ragged = (fbm3(vP * 5.0 + uAge * 0.2) - 0.5) * 0.10 * min(front, 1.0);
    float x = (d + ragged - front) / wide; float ring = exp(-x * x * (x > 0.0 ? 3.0 : 1.2));
    float place = exp(-d * d * 260.0) * exp(-uAge * 0.8) * (0.7 + 0.3 * sin(uAge * 9.0)) * 2.4;
    float rim = 1.0 + 1.2 * pow(1.0 - max(dot(normalize(vN), normalize(vEye)), 0.0), 2.0);
    gl_FragColor = vec4(uTone * (ring * fade * 0.24 * rim + place), 1.0);
    #include <colorspace_fragment>
}`;
