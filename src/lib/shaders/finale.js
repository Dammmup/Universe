import * as THREE from 'three';
import { GRAIN } from '../grain';

/**
 * Итог: стеклянные шары, насечки факторов, нить света и сингулярность.
 * Все цвета линейные; ярче единицы — подхватит свечение камеры.
 */

const BALL = /* glsl */ `
varying vec3 vN; varying vec3 vEye;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vEye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const ballVertex = BALL;

/**
 * Стекло: толстая стенка. Почти прозрачно в лоб и зеркально по краю; в нём
 * отражаются два софтбокса и тёплый свет ядра. Задняя стенка даёт второй,
 * перевёрнутый и слабый блик — по нему глаз узнаёт полый шар.
 */
export const glassFragment = /* glsl */ `
uniform vec3 uTone; uniform float uHit; uniform vec3 uCoreWay; uniform float uCore; uniform float uShown;
varying vec3 vN; varying vec3 vEye;
float panel(vec3 r, vec3 at, vec2 size, float soft) {
    vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), at)); vec3 v = cross(at, u);
    float k = dot(r, at); vec2 q = abs(vec2(dot(r, u), dot(r, v)) / max(k, 1e-3)) - size;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    return step(0.0, k) * (1.0 - smoothstep(-soft, soft, d));
}
vec3 studio(vec3 r) {
    vec3 c = mix(vec3(0.010, 0.013, 0.022), vec3(0.050, 0.060, 0.085), smoothstep(-0.4, 0.9, r.y));
    float key = panel(r, normalize(vec3(-0.62, 0.72, 0.62)), vec2(0.25, 0.40), 0.05);
    c += vec3(1.0, 0.97, 0.92) * key * (3.6 + 1.8 * r.y);
    c += vec3(0.60, 0.76, 1.0) * panel(r, normalize(vec3(0.94, 0.12, 0.30)), vec2(0.07, 0.95), 0.05) * 2.6;
    return c;
}
void main() {
    vec3 n = normalize(vN); vec3 v = normalize(vEye);
    float face = clamp(dot(n, v), 0.0, 1.0); float f = 0.045 + 0.955 * pow(1.0 - face, 5.0);
    vec3 r = reflect(-v, n);
    vec3 col = studio(r) * f;
    // Блик с внутренней стороны задней стенки
    vec3 inside = refract(-v, n, 0.72); vec3 back = reflect(inside, -normalize(n + inside * 2.0 * -dot(n, inside)));
    col += studio(back) * 0.004 * face;
    // Ядро светит на шар со своей стороны
    col += vec3(1.0, 0.80, 0.52) * (pow(max(dot(r, uCoreWay), 0.0), 60.0) * 1.1 + pow(1.0 - face, 3.0) * max(dot(n, uCoreWay), 0.0) * 0.5) * uCore;
    float rim = pow(1.0 - face, 3.2);
    col += uTone * rim * (0.16 + 1.5 * uHit);
    float body = clamp(f * 0.9 + 0.35 * smoothstep(0.26, 0.0, face), 0.0, 1.0);
    gl_FragColor = vec4(col, body) * uShown;
    #include <colorspace_fragment>
}`;

/** Дальняя стенка изнутри: воздух, вода или тьма этого мира. */
export const wallFragment = /* glsl */ `
uniform vec3 uHigh; uniform vec3 uLow; uniform vec3 uMist; uniform float uStars; uniform float uHit; uniform vec3 uTone;
varying vec3 vN; varying vec3 vEye;
${GRAIN}
void main() {
    vec3 d = normalize(vN); float face = clamp(-dot(d, normalize(vEye)), 0.0, 1.0);
    vec3 c = mix(uLow, uHigh, smoothstep(-0.55, 0.75, d.y));
    c += uMist * exp(-pow((d.y + 0.05) * 4.2, 2.0)) * (0.7 + 0.6 * fbm3(d * 3.0));
    // Края темнее: свет в толстом стекле уходит в сторону
    c *= 0.22 + 0.78 * smoothstep(0.0, 0.55, face);
    if (uStars > 0.0) { grainPx = length(fwidth(d)); vec2 b = beadsF(d, 26.0); c += uStars * vec3(0.8, 0.88, 1.0) * smoothstep(0.16, 0.03, b.x) * pow(b.y, 5.0) * 1.7; }
    c += uTone * uHit * 0.10;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/** Насечки: по одной на фактор, от верхней точки по часовой. */
export const TICKS = 40;
export const bezelVertex = /* glsl */ `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const bezelFragment = /* glsl */ `
uniform float uOn[${TICKS}]; uniform float uCount; uniform vec3 uTone; uniform float uHit; uniform float uShown; uniform float uHeld;
varying vec2 vAt;
void main() {
    float r = length(vAt); float a = fract(atan(vAt.x, vAt.y) / 6.2831853 + 0.5 / uCount);
    float at = a * uCount; int i = int(min(at, uCount - 1.0)); float own = uOn[i];
    float px = fwidth(r); float across = (abs(fract(at) - 0.5) - 0.5) * -6.2831853 / uCount * r;
    float gap = mix(0.030, 0.016, uHeld);
    float line = smoothstep(gap - px, gap + px, across);
    float inner = mix(1.105, 1.075, uHeld); float thick = mix(0.018, 0.052, own) * mix(1.0, 0.72, uHeld);
    float band = smoothstep(inner - px, inner + px * 0.5, r) * (1.0 - smoothstep(inner + max(thick, px * 1.4) - px * 0.5, inner + max(thick, px * 1.4) + px, r));
    vec3 c = mix(vec3(0.20, 0.23, 0.30), uTone * 1.5 + 0.12, own);
    c *= band * line * (1.0 + 1.6 * uHit);
    // Мягкий ореол вокруг горящих насечек
    c += uTone * own * line * exp(-pow((r - inner - thick * 0.5) / 0.045, 2.0)) * 0.16;
    gl_FragColor = vec4(c * uShown, 1.0);
    #include <colorspace_fragment>
}`;

/**
 * Нить: лента, всегда повёрнутая к зрителю, шириной не меньше пикселя.
 * aWay — место на всём пути (0…8), aHow — сторона, номер волокна, жребий.
 */
export const strandVertex = /* glsl */ `
attribute vec3 aAhead; attribute vec2 aWay; attribute vec3 aHow; attribute vec3 aColor;
uniform float uPixel; uniform float uWide;
varying vec3 vColor; varying vec2 vWay; varying vec3 vHow; varying float vThin;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 t = normalize(mat3(modelViewMatrix) * aAhead); vec3 side = normalize(cross(t, normalize(-mv.xyz)) + vec3(1e-5));
    float px = uPixel * -mv.z; float want = uWide * (0.6 + 0.8 * aHow.z) * length(modelViewMatrix[0].xyz);
    float wide = max(want, px * 0.8); vThin = want / wide;
    mv.xyz += side * aHow.x * wide;
    gl_Position = projectionMatrix * mv;
    vColor = aColor; vWay = aWay; vHow = aHow;
}`;
export const strandFragment = /* glsl */ `
uniform float uTime; uniform float uPulse; uniform float uGrown; uniform float uPower;
varying vec3 vColor; varying vec2 vWay; varying vec3 vHow; varying float vThin;
void main() {
    float s = vWay.x; if (s > uGrown) discard;
    float edge = 1.0 - vHow.x * vHow.x;
    // По волокну бегут огоньки, у каждого своя скорость
    float run = fract(s * 1.3 + vHow.z * 7.0 - uTime * (0.10 + 0.10 * fract(vHow.z * 5.3)));
    float bead = exp(-pow((run - 0.5) * 16.0, 2.0));
    float back = uPulse - s; float hot = uPulse < 0.0 ? 0.0 : (back < 0.0 ? exp(-pow(back / 0.05, 2.0)) : exp(-back * 3.4));
    vec3 c = vColor * (0.11 + 0.75 * bead) + mix(vColor, vec3(1.0, 0.95, 0.86), 0.6) * hot * 1.9;
    gl_FragColor = vec4(c * edge * min(vThin, 1.0) * uPower, 1.0);
    #include <colorspace_fragment>
}`;

/** Дуга найденного мира: тонкая линия, по ней бегут точки. */
export const arcFragment = /* glsl */ `
uniform float uTime; uniform float uPower; uniform float uGrown;
varying vec3 vColor; varying vec2 vWay; varying vec3 vHow; varying float vThin;
void main() {
    float w = vWay.y; float edge = 1.0 - vHow.x * vHow.x; float ends = smoothstep(0.0, 0.08, w) * smoothstep(1.0, 0.92, w);
    float dash = smoothstep(0.30, 0.42, abs(fract(w * vWay.x - uTime * 0.35) - 0.5));
    gl_FragColor = vec4(vColor * edge * ends * (0.16 + 0.95 * dash) * min(vThin, 1.0) * uPower * smoothstep(7.0, 9.0, uGrown), 1.0);
    #include <colorspace_fragment>
}`;

/**
 * Сингулярность. Диск лежит в плоскости кольца: в него по спирали стекают
 * волокна света. uFlash — секунды после возвращения импульса, меньше нуля —
 * тишина: от ядра расходится волна и доходит до миров.
 */
export const discFragment = /* glsl */ `
uniform float uTime; uniform float uFlash; uniform float uReach; uniform float uShown;
varying vec2 vAt;
${GRAIN}
void main() {
    float r = length(vAt); float a = atan(vAt.y, vAt.x);
    float turn = a - 2.3 * log(r + 0.04) - uTime * 0.22;
    vec2 way = vec2(cos(turn), sin(turn));
    float thread = fbm3(vec3(way * 5.0, r * 2.2 + uTime * 0.10)); float fine = fbm3(vec3(way * 17.0, r * 3.0 + uTime * 0.16) + 9.0);
    float arm = smoothstep(0.44, 0.78, thread * 0.62 + fine * 0.42);
    float fall = exp(-r * 2.5) * smoothstep(0.02, 0.14, r);
    vec3 c = mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.88, 0.70), exp(-r * 3.4)) * arm * fall * 1.5;
    // Волна после возврата импульса
    if (uFlash >= 0.0) {
        float front = uFlash * 2.1; float ring = exp(-pow((r - front) / (0.05 + 0.05 * front), 2.0));
        c += mix(vec3(1.0, 0.86, 0.62), vec3(0.50, 0.70, 1.0), smoothstep(0.4, 3.4, r)) * ring * (0.35 + 0.65 * fine) * exp(-uFlash * 1.15) * 0.9;
    }
    c *= 1.0 - smoothstep(uReach * 0.82, uReach, r);
    gl_FragColor = vec4(c * uShown, 1.0);
    #include <colorspace_fragment>
}`;

/** Само ядро: точка без размера, видимая лишь по лучам вокруг. */
export const seedFragment = /* glsl */ `
uniform float uTime; uniform float uFlash; uniform float uShown;
varying vec2 vAt;
${GRAIN}
void main() {
    float r = length(vAt); vec2 d = vAt / max(r, 1e-4);
    float blow = uFlash < 0.0 ? 0.0 : exp(-uFlash * 2.4) * smoothstep(0.0, 0.10, uFlash);
    float beat = 1.0 + 0.06 * sin(uTime * 1.7) + 2.6 * blow;
    float ray = fbm3(vec3(d * 3.4, uTime * 0.12)) * 0.55 + fbm3(vec3(d * 11.0, uTime * 0.2 + 4.0)) * 0.45;
    ray = smoothstep(0.38, 0.80, ray);
    float point = exp(-r * r * 900.0) * 9.0 + exp(-r * r * 160.0) * 1.7;
    float halo = 0.012 / (r * r + 0.018) * (0.30 + 1.1 * ray);
    vec3 c = vec3(1.0, 0.95, 0.86) * point + mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.85, 0.62), exp(-r * 7.0)) * halo;
    c *= beat * (1.0 - smoothstep(0.55, 1.0, r));
    gl_FragColor = vec4(c * uShown, 1.0);
    #include <colorspace_fragment>
}`;

/**
 * Готовая модель под стеклом. Клетка в сотни раз длиннее того, что помещается
 * в шар, — лишнее отрезается: точка восстанавливается из глубины, поэтому
 * сам материал и его сгибание вершин знать не нужно. Ширина нитей и размер
 * точек заданы в осях модели — uMini пересчитывает их к уменьшенному миру.
 */
export const miniUniforms = () => ({ uBallInv: { value: new THREE.Matrix4() }, uBall: { value: new THREE.Vector4(0, 0, 0, 1) }, uBallSize: { value: new THREE.Vector2(1, 1) }, uMini: { value: 1 } });
export function putUnderGlass(material, mini) {
    if (material.userData.mini) return;
    material.userData.mini = true;
    const before = material.onBeforeCompile; const key = material.customProgramCacheKey.call(material);
    material.onBeforeCompile = (shader, gl) => {
        before.call(material, shader, gl); Object.assign(shader.uniforms, mini);
        if (material.isShaderMaterial) {
            shader.vertexShader = `uniform float uMini;\n${shader.vertexShader}`
                .replace(/(vec4 mv = modelViewMatrix \* [^;]+;)/, '$1 mv.xyz /= uMini;')
                .replace('gl_Position = projectionMatrix * mv;', 'gl_Position = projectionMatrix * vec4(mv.xyz * uMini, 1.0);')
                .replace('pixelAt(-at.z)', 'pixelAt(-at.z / uMini)').replace('length(modelViewMatrix[3].xyz)', 'length(modelViewMatrix[3].xyz) / uMini');
        }
        shader.fragmentShader = shader.fragmentShader.replace(/void main\(\)\s*\{/, `uniform mat4 uBallInv; uniform vec4 uBall; uniform vec2 uBallSize;
void main() {
    vec4 ballAt = uBallInv * vec4(gl_FragCoord.xy / uBallSize * 2.0 - 1.0, gl_FragCoord.z * 2.0 - 1.0, 1.0);
    if (distance(ballAt.xyz / ballAt.w, uBall.xyz) > uBall.w) discard;`);
    };
    material.customProgramCacheKey = () => `${key}-mini`;
}

// ─── Космос под стеклом ─────────────────────────────────────────────────────

/** Орбита модели: y вершины — доля оборота, за планетой тянется след. */
export const orbitThread = /* glsl */ `
varying float vAt;
void main() { vAt = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, 0.0, position.z, 1.0); }`;
export const orbitGlow = /* glsl */ `
uniform vec3 uColor; uniform float uTurn; uniform float uLoose; varying float vAt;
void main() {
    float behind = fract(uTurn - vAt);
    gl_FragColor = vec4(uColor * (0.10 + 0.85 * pow(1.0 - behind, 3.0)) * (1.0 - uLoose * 0.8), 1.0);
    #include <colorspace_fragment>
}`;
export const sunHaze = /* glsl */ `
uniform float uDim; varying vec2 vAt;
void main() {
    float r = length(vAt) / 0.1875; if (r < 0.96) discard;
    float fall = pow(r, -3.4) * 0.62 + pow(r, -12.0) * 0.9;
    gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.62), vec3(1.0, 0.34, 0.14), uDim) * fall * mix(1.0, 0.35, uDim) * smoothstep(1.0, 0.7, length(vAt)), 1.0);
    #include <colorspace_fragment>
}`;
/** Земля в модели — голубая горошина: материки намечены, облака идут полосами. */
export const marbleVertex = /* glsl */ `
uniform vec3 uSunAt; varying vec3 vP; varying vec3 vN; varying vec3 vSun; varying vec3 vEye;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0); vP = position; vN = mat3(modelMatrix) * normal; vSun = uSunAt - world.xyz; vEye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const marbleFragment = /* glsl */ `
uniform vec3 uLight; varying vec3 vP; varying vec3 vN; varying vec3 vSun; varying vec3 vEye;
${GRAIN}
void main() {
    vec3 n = normalize(vN); float sun = smoothstep(-0.08, 0.9, dot(n, normalize(vSun)));
    float land = smoothstep(0.52, 0.58, fbm3(vP * 2.4 + 3.0)); float cloud = smoothstep(0.50, 0.66, fbm3(vP * vec3(3.4, 7.0, 3.4) + 9.0));
    vec3 c = mix(vec3(0.035, 0.12, 0.34), vec3(0.16, 0.22, 0.09), land); c = mix(c, vec3(0.86), max(cloud * 0.85, smoothstep(0.80, 0.92, abs(vP.y))));
    c = c * uLight * sun * 1.25 + vec3(0.22, 0.46, 1.0) * pow(1.0 - max(dot(n, normalize(vEye)), 0.0), 2.6) * sun * 0.8;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;
export const pebbleVertex = /* glsl */ `
attribute vec4 aLot; uniform float uTime; uniform float uScale; uniform float uLoose; varying float vTone;
void main() {
    float a = aLot.x + uTime * 0.085 * pow(aLot.y / 0.452, -1.5); float r = aLot.y * (1.0 + uLoose * (aLot.w - 0.3) * 0.9);
    vec4 mv = modelViewMatrix * vec4(cos(a) * r, aLot.z * (1.0 + uLoose * 7.0), -sin(a) * r, 1.0);
    gl_Position = projectionMatrix * mv; float size = (0.0018 + 0.0052 * pow(fract(aLot.w * 17.3), 5.0)) * uScale / -mv.z;
    gl_PointSize = clamp(size, 1.2, 7.0); vTone = (0.35 + 0.65 * fract(aLot.w * 5.7)) * min(size / 1.2, 1.0);
}`;
export const pebbleFragment = /* glsl */ `
uniform vec3 uLight; varying float vTone;
void main() {
    vec2 p = gl_PointCoord - 0.5; if (dot(p, p) > 0.25) discard;
    gl_FragColor = vec4(vec3(0.42, 0.37, 0.31) * uLight * vTone, 1.0);
    #include <colorspace_fragment>
}`;
