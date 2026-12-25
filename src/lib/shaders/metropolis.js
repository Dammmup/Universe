import { GRAIN } from '../grain';

/** Ночной город под стеклом: дома с окнами, улицы, вода, разрез с тоннелями. */

/** Луна там же, где софтбокс в стекле; снизу город светит сам себе. */
const NIGHT = /* glsl */ `
const vec3 MOON = vec3(-0.602, 0.602, 0.525);
uniform float uDark[7]; uniform float uGreen[7]; uniform float uTime;
vec3 night(vec3 c, vec3 n, float y, vec3 street, float on) {
    return c * (vec3(0.20, 0.27, 0.44) * max(dot(n, MOON), 0.0) + vec3(0.030, 0.036, 0.070) * (0.6 + 0.4 * n.y) + street * exp(-y * 26.0) * (0.62 - 0.38 * n.y) * on);
}
vec3 lampOf(float k) { return k < 0.5 ? vec3(0.86, 0.52, 0.80) : k < 1.5 ? vec3(1.0, 0.66, 0.32) : k < 2.5 ? vec3(0.42, 0.74, 1.0) : k < 3.5 ? vec3(1.0, 0.76, 0.44) : k < 4.5 ? vec3(1.0, 0.56, 0.20) : k < 5.5 ? vec3(1.0, 0.50, 0.22) : vec3(1.0, 0.68, 0.34); }`;

export const houseVertex = /* glsl */ `
attribute vec4 aLot; uniform float uRuin; uniform float uFlood;
varying vec3 vP; varying vec3 vN; varying vec3 vFace; varying vec4 vLot; varying vec3 vSize; varying float vGone;
void main() {
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec3 p = position; float ruin = uRuin * step(abs(aLot.x - 1.0), 0.1);
    // Руины: верх обломан вкось, надстройки обрушились
    float left = 1.0 - ruin * (0.35 + 0.45 * aLot.y); p.y *= left; p.y -= ruin * position.y * (position.x * 0.35 + position.z * 0.22) * left; vGone = ruin * aLot.w;
    float sink = uFlood * step(5.5, aLot.x) * 0.012;
    if (vGone > 0.5) p *= 0.0;
    vec4 at = instanceMatrix * vec4(p, 1.0); at.y -= sink; vP = p * size; vP.y += instanceMatrix[3].y; vFace = normal; vSize = size; vLot = aLot;
    vN = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * (normal / (size * size))));
    gl_Position = projectionMatrix * modelViewMatrix * at;
}`;
export const houseFragment = /* glsl */ `
uniform float uRuin; uniform float uFlood; uniform float uNeon;
varying vec3 vP; varying vec3 vN; varying vec3 vFace; varying vec4 vLot; varying vec3 vSize; varying float vGone;
${GRAIN} ${NIGHT}
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
    int k = int(vLot.x + 0.5); float dark = uDark[k]; float green = uGreen[k]; vec3 n = normalize(vN); vec3 street = lampOf(vLot.x) * 0.95; float ruin = uRuin * step(abs(vLot.x - 1.0), 0.1);
    #ifdef TREE
        vec3 c = mix(vec3(0.030, 0.070, 0.022), vec3(0.075, 0.115, 0.030), vLot.y); n = normalize(n + (vec3(noise3(vP * 260.0 + vLot.y * 9.0), noise3(vP * 260.0 + 7.0), noise3(vP * 260.0 + 15.0)) - 0.5) * 1.6);
        gl_FragColor = vec4(night(c, n, vP.y * 0.4, street * 1.6, 1.0 - dark * 0.8), 1.0);
    #else
    vec3 wall = k == 0 ? mix(vec3(0.30, 0.31, 0.34), vec3(0.46, 0.44, 0.43), vLot.y) : k == 1 ? mix(vec3(0.24, 0.17, 0.13), vec3(0.42, 0.38, 0.33), vLot.y) : k == 2 ? mix(vec3(0.11, 0.16, 0.21), vec3(0.28, 0.33, 0.37), vLot.y) : k == 3 ? mix(vec3(0.26, 0.31, 0.35), vec3(0.58, 0.51, 0.41), vLot.y)
        : k == 4 ? mix(vec3(0.44, 0.31, 0.19), vec3(0.62, 0.47, 0.30), vLot.y) : k == 5 ? (vLot.y > 0.82 ? vec3(0.10, 0.26, 0.46) : mix(vec3(0.36, 0.25, 0.18), vec3(0.54, 0.46, 0.36), vLot.y)) : (vLot.y > 0.72 ? vec3(0.55, 0.50, 0.42) : mix(vec3(0.20, 0.085, 0.055), vec3(0.36, 0.17, 0.10), vLot.y));
    float roof = step(0.35, vFace.y); if (k == 6) wall = mix(wall, vec3(0.13, 0.085, 0.07), roof * step(vFace.y, 0.95)); wall *= mix(1.0, 0.55, roof);
    float along = abs(vFace.x) > 0.5 ? vP.z : vP.x; float across = abs(vFace.x) > 0.5 ? vSize.z : vSize.x; float tall = k == 1 || k == 2 || k == 3 ? 1.0 : 0.0;
    // Окна: целое число по ширине стены; издалека сливаются в ровный свет
    float cols = max(1.0, floor(across / (k == 6 ? 0.0050 : tall > 0.5 ? 0.0088 : 0.0064))); vec2 q = vec2((along / across + 0.5) * cols, vP.y / (tall > 0.5 ? 0.0104 : 0.0080)); vec2 id = floor(q); vec2 f = fract(q); vec2 px = fwidth(q);
    vec2 edge = smoothstep(vec2(0.16, 0.22) - px, vec2(0.16, 0.22) + px, f) * smoothstep(vec2(0.84, 0.80) + px, vec2(0.84, 0.80) - px, f); float pane = edge.x * edge.y; float far = smoothstep(0.36, 0.95, max(px.x, px.y));
    float seed = hash2(id + vLot.yz * 91.0 + float(k) * 7.0); float storey = hash2(vec2(id.y, vLot.z * 57.0)); float share = (0.40 + 0.22 * tall + 0.35 * step(0.86, storey)) * (1.0 - dark * 0.93) * (1.0 - ruin);
    float on = step(seed, share); float tone = hash2(id.yx + 3.7 + vLot.zy * 13.0); vec3 lamp = mix(vec3(1.0, 0.60, 0.26), vec3(1.0, 0.84, 0.62), tone); if (k == 2 || k == 0) lamp = mix(lamp, vec3(0.56, 0.80, 1.0), step(0.5, tone)); float power = 0.35 + 1.5 * tone * tone;
    float glow = mix(pane * on * power, 0.30 * share, far) * (1.0 - roof);
    vec3 c = night(wall * mix(1.0, 0.42, pane * (1.0 - roof) * (1.0 - far)), n, vP.y, street, 1.0 - dark * 0.85);
    // Зелёные крыши и плющ
    float moss = green * smoothstep(0.35, 0.62, noise3(vP * 120.0 + vLot.y * 30.0) + 0.35 * roof); c = mix(c, night(vec3(0.045, 0.12, 0.030), n, vP.y, street, 1.0 - dark), moss); glow *= 1.0 - moss * 0.8;
    c += lamp * glow * 1.15;
    // Вывески Токио и Шэньчжэня, огни на крышах башен
    float sign = step(0.52, vLot.z) * uNeon * (k == 0 ? 1.0 : k == 2 ? 0.55 : 0.0) * (1.0 - roof); float strip = smoothstep(0.17, 0.13, abs(along / across + 0.30)) * step(vSize.y * 0.22, vP.y) * step(vP.y, vSize.y * 0.86);
    vec3 hue = 0.5 + 0.5 * cos(6.2831 * (vLot.y * 3.0 + vec3(0.02, 0.36, 0.62))); hue *= hue; c += hue * strip * sign * (1.1 + 0.6 * step(0.5, fract(vP.y * 90.0 - uTime * 0.6))) * (1.0 - dark);
    float cap = smoothstep(0.90, 0.93, vP.y / max(vSize.y, 1e-4)) * (1.0 - vLot.w) * tall * step(0.62, vLot.y) * (1.0 - roof); c += street * cap * 0.8 * (1.0 - dark) * (1.0 - ruin);
    float ember = ruin * smoothstep(0.62, 0.80, noise3(vP * 70.0 + vec3(0.0, -uTime * 0.05, 0.0))); c = mix(c, c * 0.45, ruin) + vec3(1.3, 0.28, 0.03) * ember * 0.35;
    gl_FragColor = vec4(c, 1.0);
    #endif
    #include <colorspace_fragment>
}`;

export const streetVertex = /* glsl */ `
varying vec3 vP; varying vec3 vW;
void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const streetFragment = /* glsl */ `
uniform sampler2D uPlan; uniform mat3 uSpin; uniform float uFlood; uniform float uDry;
varying vec3 vP; varying vec3 vW;
${GRAIN} ${NIGHT}
void main() {
    vec4 plan = texture2D(uPlan, vP.xz * 0.5 + 0.5); grainPx = length(fwidth(vP)); float r = length(vP.xz); float turn = atan(vP.z, vP.x) / 6.2831853 * 7.0; float sector = mod(floor(turn + 0.5) + 7.0, 7.0); int k = int(sector + 0.5);
    float dark = uDark[k]; vec3 lamp = lampOf(sector); float fine = noiseF(vP, 90.0); vec3 up = uSpin[1];
    vec3 land = mix(vec3(0.095, 0.095, 0.105), vec3(0.42, 0.29, 0.165), plan.a) * (0.7 + 0.6 * fine); land = mix(land, vec3(0.035, 0.085, 0.022) * (0.6 + 0.9 * fine), max(plan.b, uGreen[k] * smoothstep(0.35, 0.55, noiseF(vP, 26.0)) * (1.0 - plan.g)));
    vec3 c = night(land, up, 0.09, lamp, 1.0 - dark * 0.8);
    // Фонари вдоль улиц: ровный свет и отдельные пятна
    float spots = 0.55 + 0.75 * smoothstep(0.62, 0.85, noiseF(vP + 3.0, 120.0)); c += lamp * plan.g * plan.g * spots * 0.62 * (1.0 - dark * 0.93) * (0.55 + 0.45 * fine); c += vec3(1.0, 0.86, 0.62) * smoothstep(0.085, 0.0, r) * 0.75;
    // Вода: отражает огни набережных дрожащими столбами
    float level = max(smoothstep(0.35, 0.65, plan.r), uFlood * step(abs(sector - 6.0), 0.1) * smoothstep(0.98, 0.7, 1.0 - r + uFlood));
    vec3 v = normalize(cameraPosition - vW); vec2 along = normalize((v * uSpin).xz + 1e-4); vec3 rip = vec3(dot(vP.xz, vec2(-along.y, along.x)) * 1.0, uTime * 0.02, dot(vP.xz, along) * 0.30);
    float chop = noise3(vec3(dot(vP.xz, along) * 420.0, dot(vP.xz, vec2(-along.y, along.x)) * 70.0, uTime * 0.9)); float streak = smoothstep(0.40, 0.95, noise3(rip * 74.0) * 0.75 + 0.25 * noise3(rip * 190.0)) * smoothstep(0.35, 0.75, chop) * 1.5; float shore = smoothstep(0.75, 0.40, texture2D(uPlan, vP.xz * 0.5 + 0.5, 4.0).r) + 0.30;
    vec3 sea = vec3(0.006, 0.012, 0.026) + vec3(0.10, 0.13, 0.22) * pow(1.0 - max(dot(v, up), 0.0), 4.0) + lamp * streak * shore * 0.85 * (1.0 - dark * 0.9); sea = mix(sea, night(vec3(0.17, 0.115, 0.07) * (0.6 + 0.8 * fine), up, 0.05, lamp, 1.0), uDry * step(abs(sector - 4.0), 0.1));
    c = mix(c, sea, level);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`;

/** Силуэты города: подсветка архитектурная, снизу вверх. */
export const markVertex = /* glsl */ `
attribute vec3 color; attribute float aGlow; attribute float aTown; varying vec3 vC; varying float vGlow; varying float vTown; varying vec3 vN; varying float vY;
void main() { vC = color; vGlow = aGlow; vTown = aTown; vN = normalize(mat3(modelMatrix) * normal); vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const markFragment = /* glsl */ `
varying vec3 vC; varying float vGlow; varying float vTown; varying vec3 vN; varying float vY;
${NIGHT}
void main() {
    float dark = uDark[int(vTown + 0.5)]; vec3 c = night(vC, normalize(vN), vY * 0.30, lampOf(vTown) * 1.05, 1.0 - dark * 0.8);
    gl_FragColor = vec4(c + vC * vGlow * 0.95 * (1.0 - dark * 0.92), 1.0);
    #include <colorspace_fragment>
}`;

export const underFragment = /* glsl */ `
uniform float uStill;
varying vec3 vP; varying vec3 vW;
${GRAIN} ${NIGHT}
void main() {
    vec3 p = vP; float d = -p.y; grainPx = length(fwidth(p)); float turn = atan(p.z, p.x); float arc = turn * 0.94; float fine = noiseF(p, 50.0); float grit = noiseF(p, 130.0);
    float s = d + (fbm3(p * 4.0) - 0.5) * 0.07; vec3 c = mix(mix(vec3(0.17, 0.11, 0.075), vec3(0.30, 0.215, 0.15), noise3(vec3(2.0, s * 30.0, 0.4))), mix(vec3(0.10, 0.10, 0.115), vec3(0.20, 0.19, 0.20), noise3(vec3(s * 18.0, 1.0, 5.0))), smoothstep(0.22, 0.34, s)); c *= 0.5 + 0.55 * fine + 0.45 * grit;
    c = mix(c, vec3(0.20, 0.20, 0.215) * (0.75 + 0.5 * grit), smoothstep(0.020, 0.017, d)); vec3 n = normalize(vW - (modelMatrixAt)); vec3 lit = c * (vec3(0.16, 0.20, 0.32) * max(dot(n, MOON) + 0.45, 0.0) + vec3(0.07, 0.065, 0.085));
    // Валуны и жилы в породе
    vec2 rock = beadsF(p, 24.0); lit *= 1.0 + smoothstep(0.42, 0.30, rock.x) * step(0.6, rock.y) * smoothstep(0.17, 0.22, d) * (rock.y - 0.35) * 1.5; lit *= 1.0 - 0.45 * smoothstep(0.10, 0.0, abs(fract(s * 14.0 + 0.5 * noise3(p * 3.0)) - 0.5));
    // Сваи под башнями
    float pile = smoothstep(0.0016, 0.0008, abs(fract(arc / 0.021) - 0.5) * 0.021) * step(d, 0.075 + 0.05 * step(0.5, noise3(vec3(floor(arc / 0.021) * 3.1, 1.0, 2.0)))); lit = mix(lit, vec3(0.055, 0.055, 0.062), pile * 0.8);
    // Метро: светлая труба по кругу, станции и поезда
    float tube = abs(d - 0.128) / 0.017; float inside = smoothstep(1.0, 0.94, tube); float station = smoothstep(0.32, 0.36, fract(arc / 0.84 + 0.1)) * smoothstep(0.74, 0.70, fract(arc / 0.84 + 0.1));
    vec3 hall = mix(vec3(0.040, 0.043, 0.055), vec3(1.0, 0.80, 0.52) * (0.62 + 0.30 * step(0.12, fract(arc / 0.024))), station); hall *= 0.5 + 0.7 * smoothstep(1.0, -0.6, (d - 0.128) / 0.017);
    float ride = fract(arc / 0.98 - uTime * 0.045 * (1.0 - uStill)); float train = step(ride, 0.26) * smoothstep(0.62, 0.56, abs((d - 0.1305) / 0.017)); float car = fract(ride / 0.052); vec3 coach = mix(vec3(0.24, 0.27, 0.32), vec3(1.0, 0.92, 0.74) * 1.25, step(0.10, car) * step(car, 0.90) * step(0.22, fract(car * 6.0)) * step(abs(d - 0.1285), 0.0038)); hall = mix(hall, coach, train);
    lit = mix(lit, vec3(0.17, 0.17, 0.18), smoothstep(1.18, 1.12, tube) * (1.0 - inside)); lit = mix(lit, hall, inside);
    // Коммуникации: трубы и кабели
    float pipe = smoothstep(1.0, 0.85, abs(d - 0.052) / 0.0042); lit = mix(lit, vec3(0.10, 0.17, 0.20) * (1.4 - abs(d - 0.0505) / 0.0042), pipe); float wire = smoothstep(1.0, 0.7, abs(d - 0.036) / 0.0011); lit += vec3(0.30, 0.66, 1.0) * wire * (0.10 + 1.3 * smoothstep(0.93, 1.0, fract(arc * 1.4 + uTime * 0.16))) * (1.0 - uDark[2]);
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}`.replace('modelMatrixAt', 'vec3(0.0)');

export const carVertex = /* glsl */ `
attribute vec4 aLot; uniform float uTime; uniform float uScale; uniform float uJam; varying vec3 vC;
void main() {
    float go = uTime * aLot.z * (1.0 - 0.8 * uJam); vec3 p; vec3 way;
    if (aLot.x > 0.0) { float a = aLot.y * 6.2831853 + go / aLot.x; float r = aLot.x + aLot.w; p = vec3(cos(a) * r, 0.0024, sin(a) * r); way = vec3(-sin(a), 0.0, cos(a)) * sign(aLot.z); }
    else { float a = (-aLot.x - 0.5) * 0.8975979; float r = mix(0.09, 0.925, fract(aLot.y + go * 1.2)); p = vec3(cos(a) * r - sin(a) * aLot.w, 0.0024, sin(a) * r + cos(a) * aLot.w); way = vec3(cos(a), 0.0, sin(a)) * sign(aLot.z); }
    vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float size = 0.0052 * uScale / -mv.z; gl_PointSize = clamp(size, 1.5, 9.0);
    // Фары к нам — белые, от нас — красные
    float face = dot(normalize(mat3(modelMatrix) * way), normalize(cameraPosition - (modelMatrix * vec4(p, 1.0)).xyz)); vC = mix(vec3(1.0, 0.10, 0.04), vec3(1.0, 0.90, 0.72) * 1.3, smoothstep(-0.12, 0.12, face)) * min(size / 1.5, 1.0) * 1.25;
}`;
export const lanternVertex = /* glsl */ `
attribute vec4 aLot; uniform float uTime; uniform float uScale; uniform float uPeace; varying vec3 vC;
void main() {
    float t = fract(aLot.z + uTime * 0.018); float a = aLot.x + 0.25 * sin(uTime * 0.1 + aLot.w * 9.0); vec3 p = vec3(cos(a) * aLot.y, 0.03 + t * 0.95 * sqrt(max(0.0, 1.0 - aLot.y * aLot.y)), sin(a) * aLot.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(0.017 * uScale / -mv.z, 1.5, 22.0) * step(0.01, uPeace);
    vC = mix(vec3(1.0, 0.46, 0.12), vec3(1.0, 0.70, 0.30), aLot.w) * uPeace * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.75, t) * (0.85 + 0.15 * sin(uTime * 5.0 + aLot.w * 40.0)) * 1.5;
}`;
export const dotFragment = /* glsl */ `
varying vec3 vC;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * smoothstep(1.0, 0.2, r), 1.0);
    #include <colorspace_fragment>
}`;
export const trainFragment = /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main() { float pane = step(0.18, fract(vP.z * 7.0)) * step(0.45, vP.y) * step(vP.y, 0.80) * step(abs(vN.y), 0.5); gl_FragColor = vec4(mix(vec3(0.16, 0.18, 0.22), vec3(1.0, 0.92, 0.76) * 1.3, pane), 1.0);
    #include <colorspace_fragment>
}`;
export const trainVertex = /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main() { vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
