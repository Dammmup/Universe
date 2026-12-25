import { GRAIN } from '../grain';

/** Остров под стеклом: земля, вода, чаша с пластами, лес, облака, дым. */

/** Солнце стоит там же, где софтбокс в стекле: сверху слева, ближе к зрителю. */
const LIGHT = /* glsl */ `
const vec3 SUN = vec3(-0.602, 0.602, 0.525);
const vec3 WARM = vec3(1.34, 1.17, 0.93);
vec3 sky(vec3 n) { return mix(vec3(0.10, 0.085, 0.07), vec3(0.17, 0.225, 0.32), n.y * 0.5 + 0.5); }
vec3 shade(vec3 c, vec3 n, float open, float sun) { return c * (WARM * max(dot(n, SUN), 0.0) * sun + sky(n) * open); }`;
/** Загорожено ли солнце рельефом: горизонт между двумя ближайшими сторонами. */
const SHADOW = /* glsl */ `
attribute vec4 aEast; attribute vec4 aWest; uniform mat3 uSpin; varying float vSun;
float sunlit() {
    vec3 s = vec3(-0.602, 0.602, 0.525) * uSpin; float turn = fract(atan(s.z, s.x) / 6.2831853) * 8.0; float top = 0.0;
    for (int k = 0; k < 8; k++) { float d = abs(turn - float(k)); d = min(d, 8.0 - d); top += max(0.0, 1.0 - d) * (k < 4 ? aEast[k] : aWest[k - 4]); }
    return smoothstep(-0.13, 0.13, s.y / length(s.xz) - top);
}`;
/** Что сделали с краями Земли перевёрнутые факторы, 0…1. */
export const FATES = ['uMelt', 'uWinter', 'uBurn', 'uBare', 'uLava', 'uWither', 'uCut', 'uStorm', 'uBloom', 'uDry', 'uBleach'];
const FATE = FATES.map((k) => `uniform float ${k};`).join(' ');

export const landVertex = /* glsl */ `
${SHADOW}
attribute vec3 aNorth; attribute vec3 aSouth; attribute float aSky;
varying vec3 vP; varying vec3 vN; varying vec3 vNorth; varying vec3 vSouth; varying float vSky; varying float vSlope;
void main() {
    vP = position; vNorth = aNorth; vSouth = aSouth; vSky = aSky; vSlope = 1.0 - normal.y; vSun = sunlit(); vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const landFragment = /* glsl */ `
${FATE} uniform float uTime; uniform mat3 uSpin;
varying vec3 vP; varying vec3 vN; varying vec3 vNorth; varying vec3 vSouth; varying float vSky; varying float vSlope; varying float vSun;
${GRAIN} ${LIGHT}
float crack(vec3 p, float w) { return 1.0 - smoothstep(0.0, w, abs(noise3(p) - 0.5)); }
void main() {
    vec3 p = vP; grainPx = length(fwidth(p)); vec3 n = normalize(vN); float y = p.y;
    float a = fbm3(p * 9.0); float fine = noiseF(p, 60.0); float grit = noiseF(p, 150.0);
    float glow = 0.0; vec3 ember = vec3(0.0);

    // Арктика: снег, синие трещины, проталины
    float melt = uMelt * smoothstep(0.30, 0.55, a + 0.25 * uMelt - y * 2.0);
    vec3 ice = mix(vec3(0.50, 0.62, 0.74), vec3(0.72, 0.77, 0.82), smoothstep(0.2, 0.8, fine * 0.6 + a * 0.5));
    ice = mix(ice, vec3(0.16, 0.42, 0.62), crack(p * vec3(8.0, 3.0, 8.0), 0.030) * 0.8 * smoothstep(0.30, 0.6, length(p.xz)));
    ice = mix(ice, mix(vec3(0.10, 0.09, 0.08), vec3(0.17, 0.15, 0.10), fine), melt);

    // Тайга: мох и хвоя, осенняя трава на прогалинах
    vec3 moss = mix(vec3(0.050, 0.075, 0.024), vec3(0.13, 0.125, 0.040), smoothstep(0.35, 0.7, a)) * (0.7 + 0.6 * fine);
    moss = mix(moss, vec3(0.72, 0.78, 0.85), uWinter * smoothstep(0.2, 0.5, a + 0.3 * uWinter));
    float fire = uBurn * smoothstep(0.34, 0.60, a + 0.22 * uBurn); moss = mix(moss, vec3(0.020, 0.017, 0.015) * (0.6 + fine), fire);
    ember += vNorth.y * fire * vec3(1.9, 0.42, 0.05) * smoothstep(0.60, 0.78, noiseF(p + vec3(0.0, uTime * 0.012, 0.0), 46.0)) * 1.6;

    // Горы: камень полосами, снег ложится на пологое и высокое
    vec3 rock = mix(vec3(0.20, 0.17, 0.145), vec3(0.36, 0.32, 0.27), noiseF(p * vec3(0.5, 3.2, 0.5), 20.0)) * (0.62 + 0.7 * fine);
    rock = mix(rock, vec3(0.115, 0.14, 0.055) * (0.6 + 0.8 * fine), smoothstep(0.10, 0.03, y) * smoothstep(0.5, 0.2, vSlope));
    float line = mix(0.115, 0.42, uBare) + (a - 0.5) * 0.10; float snow = smoothstep(line, line + 0.022, y) * smoothstep(0.66, 0.46, vSlope + (fine - 0.5) * 0.22 - smoothstep(0.16, 0.36, y) * 0.16);
    rock = mix(rock, vec3(0.76, 0.80, 0.86), snow);
    vec2 v = p.xz - vec2(VOLCANO_X, VOLCANO_Z); float cone = length(v) / VOLCANO_R; float ash = smoothstep(1.0, 0.55, cone + (a - 0.5) * 0.5);
    rock = mix(rock, vec3(0.075, 0.062, 0.058) * (0.6 + 0.9 * fine), ash);
    // Лава стекает по нескольким руслам, остывая к подножию
    float ray = atan(v.y, v.x); float bed = crack(vec3(cos(ray) * 2.2, sin(ray) * 2.2, cone * 1.3 + 4.0), 0.075 * (1.2 - cone));
    float molten = uLava * smoothstep(1.05, 0.15, cone) * max(bed, smoothstep(0.17, 0.10, cone)) * ash;
    ember += vNorth.z * molten * mix(vec3(1.6, 0.16, 0.01), vec3(3.4, 1.3, 0.22), smoothstep(0.7, 0.1, cone) * noiseF(p - vec3(0.0, uTime * 0.02, 0.0), 40.0) * 1.5);

    // Пустыня: рябь на дюнах, цветущие ковры
    float rip = 0.5 + 0.5 * sin((p.x * 0.8 + p.z * 0.6) * 240.0 + a * 16.0); rip = mix(0.5, rip, smoothstep(0.012, 0.004, grainPx));
    vec3 sand = mix(vec3(0.50, 0.275, 0.115), vec3(0.68, 0.43, 0.20), a) * (0.86 + 0.12 * rip + 0.16 * fine);
    float oasis = smoothstep(0.125, 0.07, length(p.xz - vec2(OASIS_X, OASIS_Z)) + (fine - 0.5) * 0.03); sand = mix(sand, vec3(0.10, 0.15, 0.035), oasis * (1.0 - 0.75 * uDry));
    vec3 petals = mix(vec3(0.62, 0.10, 0.42), vec3(0.86, 0.52, 0.10), step(0.5, beadsF(p, 34.0).y)); sand = mix(sand, mix(vec3(0.12, 0.17, 0.05), petals, smoothstep(0.42, 0.22, beadsF(p, 60.0).x)), uBloom * smoothstep(0.36, 0.56, a));

    // Джунгли: тёмная подстилка; вырубка открывает красную землю
    vec3 floorC = mix(vec3(0.030, 0.050, 0.012), vec3(0.075, 0.105, 0.022), a) * (0.6 + 0.8 * fine);
    floorC = mix(floorC, vec3(0.25, 0.17, 0.075) * (0.7 + 0.6 * fine), uWither); floorC = mix(floorC, vec3(0.34, 0.115, 0.045) * (0.75 + 0.5 * fine), uCut * smoothstep(0.32, 0.5, a));

    // Дно моря: песок, у берега риф
    vec3 bed2 = mix(vec3(0.42, 0.38, 0.26), vec3(0.62, 0.56, 0.38), fine); vec2 polyp = beadsF(p, 30.0); float reef = smoothstep(-0.075, -0.045, y) * smoothstep(-0.006, -0.022, y) * smoothstep(0.42, 0.60, noise3(p * 13.0));
    vec3 coral = mix(vec3(0.72, 0.20, 0.16), polyp.y > 0.6 ? vec3(0.16, 0.42, 0.44) : vec3(0.62, 0.40, 0.12), smoothstep(0.35, 0.8, polyp.y)); bed2 = mix(bed2, mix(coral, vec3(0.86, 0.84, 0.78), uBleach) * smoothstep(0.75, 0.15, polyp.x), reef);
    bed2 = mix(bed2, vec3(0.70, 0.60, 0.42) * (0.75 + 0.4 * fine), smoothstep(-0.004, 0.008, y)); bed2 = mix(bed2, vec3(0.09, 0.135, 0.035), smoothstep(0.016, 0.030, y));
    bed2 = mix(bed2, mix(vec3(0.26, 0.19, 0.125), vec3(0.47, 0.40, 0.31), a) * (1.0 - 0.6 * crack(p * 26.0, 0.05)), uDry * smoothstep(0.0, -0.01, y));

    vec3 c = ice * vNorth.x + moss * vNorth.y + rock * vNorth.z + sand * vSouth.x + floorC * vSouth.y + bed2 * vSouth.z;
    // Сырая кромка у рек и озёр
    c *= mix(1.0, 0.52, smoothstep(0.008, -0.002, y) * (1.0 - uDry * 0.7) * (1.0 - vSouth.z));
    // Мелкий рельеф: наклоняем нормаль по зерну, снег и песок глаже
    float e = 0.004; float rough = (vNorth.z * (1.0 - snow) * 1.0 + 0.30) * smoothstep(0.010, 0.003, grainPx);
    if (rough > 0.02) { vec3 g = vec3(noiseF(p + vec3(e, 0.0, 0.0), 60.0), noiseF(p + vec3(0.0, e, 0.0), 60.0), noiseF(p + vec3(0.0, 0.0, e), 60.0)) - fine; n = normalize(n - uSpin * g * rough * 1.7); }
    vec3 lit = shade(c, n, vSky, vSun) + ember;
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}`;

export const seaVertex = /* glsl */ `
attribute float aDeep; attribute float aSea; uniform float uDry;
varying vec3 vP; varying vec3 vW; varying float vDeep; varying float vSea;
void main() {
    vP = position; vSea = aSea; float sink = uDry * mix(0.02, 0.16, aSea); vDeep = aDeep - sink;
    vec4 w = modelMatrix * vec4(position - vec3(0.0, sink, 0.0), 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const seaFragment = /* glsl */ `
uniform float uTime; uniform float uBleach; uniform float uMelt; uniform mat3 uSpin;
varying vec3 vP; varying vec3 vW; varying float vDeep; varying float vSea;
${GRAIN} ${LIGHT}
void main() {
    if (vDeep < 0.0) discard;
    vec3 p = vP; grainPx = length(fwidth(p)); vec3 v = normalize(cameraPosition - vW);
    vec3 q = vec3(p.x, uTime * 0.010, p.z); float e = 0.006;
    float h = noiseF(q, 26.0) + 0.5 * noiseF(q.zyx + 0.7, 58.0); float hx = noiseF(q + vec3(e, 0.0, 0.0), 26.0) + 0.5 * noiseF((q + vec3(e, 0.0, 0.0)).zyx + 0.7, 58.0); float hz = noiseF(q + vec3(0.0, 0.0, e), 26.0) + 0.5 * noiseF((q + vec3(0.0, 0.0, e)).zyx + 0.7, 58.0);
    vec3 n = normalize(uSpin * vec3((h - hx) * 1.5, 1.0, (h - hz) * 1.5));
    float f = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0); float deep = 1.0 - exp(-vDeep * 26.0);
    vec3 body = mix(vec3(0.035, 0.27, 0.30), vec3(0.006, 0.050, 0.125), deep); body = mix(body, vec3(0.10, 0.16, 0.07), uBleach * 0.55);
    vec3 r = reflect(-v, n); vec3 c = body * (WARM * 0.62 + 0.30) + mix(vec3(0.20, 0.30, 0.42), vec3(0.46, 0.62, 0.85), r.y) * f;
    c += WARM * 2.4 * pow(max(dot(r, SUN), 0.0), 160.0);
    // Пена у берега дышит вместе с волной
    float edge = vDeep + 0.006 * sin(uTime * 0.8 + noise3(p * 9.0) * 9.0); float foam = smoothstep(0.0085, 0.0015, edge) * smoothstep(0.35, 0.65, noiseF(q, 70.0)) * step(0.5, vSea);
    c = mix(c, vec3(0.86, 0.92, 0.94), foam * 0.8);
    gl_FragColor = vec4(c, clamp(0.40 + 0.62 * deep + f + foam, 0.0, 1.0));
    #include <colorspace_fragment>
}`;

export const bowlVertex = /* glsl */ `
attribute float aTop; attribute vec3 aNorth; attribute vec3 aSouth;
varying vec3 vP; varying vec3 vW; varying float vTop; varying vec3 vNorth; varying vec3 vSouth; varying vec3 vN;
void main() { vP = position; vTop = aTop; vNorth = aNorth; vSouth = aSouth; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(w.xyz - modelMatrix[3].xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
export const bowlFragment = /* glsl */ `
${FATE} uniform float uTime;
varying vec3 vP; varying vec3 vW; varying float vTop; varying vec3 vNorth; varying vec3 vSouth; varying vec3 vN;
${GRAIN} ${LIGHT}
void main() {
    vec3 p = vP; grainPx = length(fwidth(p)); float d = max(vTop, 0.0) - p.y; float fine = noiseF(p, 50.0); float wide = fbm3(p * 4.0);
    // Пласты: почва, глина, песчаник, гранит; складки гнутся под горами
    float bend = (wide - 0.5) * 0.10 + 0.05 * vNorth.z * sin(p.x * 7.0 + p.z * 5.0); float s = d + bend;
    float band = noise3(vec3(1.7, s * 34.0, 0.3)); float seam = smoothstep(0.10, 0.0, abs(fract(s * 23.0 + 0.4 * noise3(p * 3.0)) - 0.5)) * smoothstep(0.55, 0.35, s); vec3 stones = vec3(beadsF(p, 34.0), 0.0); float grit = noiseF(p, 130.0); vec3 clay = mix(vec3(0.26, 0.145, 0.075), vec3(0.46, 0.29, 0.155), band); vec3 stone = mix(vec3(0.17, 0.15, 0.14), vec3(0.31, 0.275, 0.25), noise3(vec3(4.0, s * 17.0, 2.0)));
    vec3 c = mix(clay, stone, smoothstep(0.17, 0.25, s)); c = mix(c, vec3(0.105, 0.10, 0.115) + 0.09 * step(0.62, beadsF(p, 60.0).y), smoothstep(0.42, 0.54, s));
    vec3 soil = mix(vec3(0.050, 0.032, 0.020), vec3(0.56, 0.38, 0.20), vSouth.x); c = mix(soil, c, smoothstep(0.018, 0.034, s + (fine - 0.5) * 0.012)); c *= (0.62 + 0.42 * fine + 0.42 * grit) * (1.0 - 0.45 * seam);
    // Галька в глине, жилы кварца в граните
    float pebble = smoothstep(0.30, 0.22, stones.x) * step(0.66, stones.y) * smoothstep(0.03, 0.05, s) * smoothstep(0.24, 0.16, s); c = mix(c, vec3(0.34, 0.31, 0.27) * (0.5 + stones.y * 0.7), pebble);
    c = mix(c, vec3(0.46, 0.43, 0.42), smoothstep(0.018, 0.0, abs(noise3(p * 5.0 + 7.0) - 0.5)) * smoothstep(0.30, 0.44, s) * 0.7);
    // Мерзлота под Арктикой
    float frost = vNorth.x * smoothstep(0.16, 0.05, d + (wide - 0.5) * 0.1); c = mix(c, mix(vec3(0.42, 0.66, 0.80), vec3(0.84, 0.92, 0.97), fine), frost * (1.0 - 0.75 * uMelt));
    vec3 n = normalize(vN); vec3 lit = c * (WARM * 0.42 * max(dot(n, SUN) + 0.30, 0.0) + vec3(0.13, 0.15, 0.19)) * (0.45 + 0.55 * smoothstep(0.75, 0.0, d));
    // Срез моря: толща воды с лучами
    float level = -0.16 * uDry; float water = smoothstep(0.35, 0.6, vSouth.z) * step(vTop, level) * smoothstep(level + 0.001, level - 0.001, p.y) * smoothstep(vTop - 0.001, vTop + 0.001, p.y);
    float depth = (level - p.y); vec3 sea = mix(vec3(0.055, 0.40, 0.46), vec3(0.010, 0.085, 0.19), smoothstep(0.0, 0.11, depth)); sea *= 0.9 + 0.5 * smoothstep(0.52, 0.72, noise3(vec3(atan(p.z, p.x) * 26.0 + depth * 8.0, uTime * 0.12, 0.0))) * exp(-depth * 18.0);
    lit = mix(lit, sea, water);
    // Очаг под вулканом
    vec3 q = p - vec3(VOLCANO_X * 1.42, -0.34, VOLCANO_Z * 1.42); float hearth = exp(-dot(q, q) * 42.0) + 0.55 * exp(-dot(p - vec3(0.0, -0.69, 0.0), p - vec3(0.0, -0.69, 0.0)) * 26.0);
    float vein = smoothstep(0.06, 0.0, abs(noise3(p * 7.0) - 0.5)) + smoothstep(0.55, 0.8, wide); lit += mix(vec3(1.0, 0.13, 0.01), vec3(2.0, 0.62, 0.10), vein * hearth) * hearth * (0.12 + 0.6 * vein) * (0.35 + 1.5 * uLava);
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}`;

/** Растения. aLot: два жребия, край, плавает ли (льдина). */
export const plantVertex = /* glsl */ `
${SHADOW}
attribute float aCloth; attribute vec4 aLot; ${FATE} uniform float uTime;
varying vec3 vEye; varying vec3 vN; varying vec3 vLocal; varying vec4 vLot; varying float vCloth; varying float vHurt;
void main() {
    vec3 p = position; float hurt = 0.0;
    if (FORM == 0) { hurt = uBurn * step(aLot.x, 0.25 + 0.65 * uBurn) * step(aLot.z, 1.5); p.xz *= mix(1.0, aCloth > 0.5 ? 1.0 : 0.22, hurt); }
    if (FORM == 1) { float cut = step(aLot.x, uCut * 0.72); p *= 1.0 - cut; hurt = uWither; p.xz *= 1.0 - 0.38 * uWither * (1.0 - aCloth); p.y *= 1.0 - 0.14 * uWither; }
    if (FORM == 2) { hurt = uDry; p.y *= 1.0 - 0.15 * hurt; }
    if (FORM == 3) p *= 1.0 - uMelt * step(aLot.x, 0.85);
    if (FORM == 4) hurt = uDry;
    vec4 at = instanceMatrix * vec4(p, 1.0);
    // Ветер качает верхушки, льдина — на волне
    float tall = position.y * position.y; at.x += sin(uTime * 1.3 + at.x * 14.0 + aLot.x * 6.0) * 0.0022 * tall * (FORM == 3 ? 0.0 : 1.0); at.y += aLot.w * (0.003 * sin(uTime * 0.7 + aLot.x * 20.0) - uDry * 0.11);
    vN = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal)); vLocal = position; vLot = aLot; vCloth = aCloth; vHurt = hurt; vSun = sunlit(); vEye = cameraPosition - (modelMatrix * at).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * at;
}`;
export const plantFragment = /* glsl */ `
${FATE} uniform float uTime;
varying vec3 vN; varying vec3 vLocal; varying vec4 vLot; varying float vCloth; varying float vHurt; varying float vSun; varying vec3 vEye;
${GRAIN} ${LIGHT}
void main() {
    vec3 n = normalize(gl_FrontFacing ? vN : -vN); float rag = 0.0;
    #if FORM == 1 || FORM == 4 || FORM == 0
        // Листва: нормаль рвётся по мелкому зерну, край кроны — рваный
        if (vCloth < 0.5) {
            vec3 q = vLocal * (FORM == 0 ? vec3(15.0, 26.0, 15.0) : vec3(17.0)) + vLot.x * 40.0; rag = noise3(q); grainPx = length(fwidth(vLocal)); float near = smoothstep(0.09, 0.02, grainPx);
            if (dot(n, normalize(vEye)) < (0.62 - rag) * 0.9 * near) discard;
            n = normalize(n + (vec3(rag, noise3(q + 11.0), noise3(q + 23.0)) - 0.5) * 1.9 * near);
        }
    #endif
    float k = vLot.y; vec3 c; float open = 0.35 + 0.65 * smoothstep(0.0, 0.7, vLocal.y);
    if (FORM == 0) { c = mix(vec3(0.022, 0.050, 0.022), vec3(0.060, 0.095, 0.030), k); c = mix(c, vec3(0.40, 0.25, 0.035), step(0.93, k)); c = mix(c, vec3(0.015), vHurt); c = mix(c, vec3(0.74, 0.79, 0.86), (uWinter * 0.95 + (vLot.z > 1.5 ? 0.25 : 0.0)) * smoothstep(0.25, 0.75, n.y + 0.25)); }
    if (FORM == 1) { c = mix(vec3(0.028, 0.080, 0.012), vec3(0.125, 0.185, 0.030), k * k + 0.25 * smoothstep(0.55, 0.9, vLocal.y)); c = mix(c, vec3(0.30, 0.10, 0.035), step(0.985, k)); c *= 0.75 + 0.5 * noise3(vLocal * 9.0 + k * 20.0); c = mix(c, vec3(0.24, 0.135, 0.050) * (0.6 + 0.8 * k), vHurt); }
    if (FORM == 2) { c = mix(vec3(0.060, 0.115, 0.022), vec3(0.14, 0.19, 0.045), k); c = mix(c, vec3(0.34, 0.24, 0.10), vHurt); }
    if (FORM == 3) { c = mix(vec3(0.30, 0.54, 0.70), vec3(0.72, 0.78, 0.84), smoothstep(0.05, 0.55, vLocal.y)); open = 0.8; }
    if (FORM == 4) c = mix(vec3(0.17, 0.16, 0.06), vec3(0.30, 0.24, 0.10), k);
    c = mix(c, vec3(0.13, 0.085, 0.055), step(0.5, vCloth));
    // Листва просвечивает: теневая сторона не глухая
    vec3 lit = shade(c * (0.72 + 0.56 * rag), n, open, vSun * smoothstep(0.02, 0.45, vLocal.y)) + c * WARM * 0.20 * vSun * max(-dot(n, SUN) + 0.2, 0.0) * (1.0 - vCloth);
    if (FORM == 0) lit += vHurt * vec3(2.2, 0.55, 0.06) * smoothstep(0.62, 0.85, noise3(vec3(vLocal.xy * 8.0, uTime * 0.7 + k * 30.0))) * 0.9;
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}`;

/** Облако, дым и пыльная буря: одна пластина, рисунок задаёт KIND. */
export const puffFragment = /* glsl */ `
uniform float uTime; uniform float uSeed; uniform float uPower; uniform float uFire;
varying vec2 vAt;
${GRAIN} ${LIGHT}
void main() {
    vec2 p = vAt; float a; vec3 c;
    #if KIND == 0
        vec2 w = p + 0.10 * (vec2(noise3(vec3(p * 5.0, uSeed * 9.0)), noise3(vec3(p * 5.0 + 7.0, uSeed * 9.0))) - 0.5);
        // Клубы — круги на плоском основании, край рвёт мелкий шум
        float body = -1.0; vec2 lean = vec2(0.0);
        for (int i = 0; i < 7; i++) { float k = float(i); vec3 r = fract(sin(vec3(k * 12.99 + uSeed * 78.2, k * 39.3 + uSeed * 11.1, k * 73.1 + uSeed * 52.7)) * 437.5); float x = (k - 3.0) * 0.21 + (r.x - 0.5) * 0.16; float size = (0.26 + 0.20 * r.y) * (1.0 - 0.75 * x * x); vec2 d = (w - vec2(x, -0.42 + size * 1.5 * r.z)) * vec2(1.0, 0.62); float v = 1.0 - length(d) / size; if (v > body) { body = v; lean = d / size; } }
        float curl = fbm3(vec3(p * vec2(3.2, 1.9) + uSeed * 7.0, uTime * 0.02)); body += (curl - 0.5) * 0.85; a = smoothstep(0.02, 0.34, body) * smoothstep(-0.62, -0.40, p.y + (curl - 0.5) * 0.3) * smoothstep(1.0, 0.8, abs(p.x));
        c = mix(vec3(0.24, 0.31, 0.42), WARM * 0.72, clamp(0.52 + dot(lean, vec2(-0.45, 0.75)) + (curl - 0.5) * 0.9, 0.0, 1.0)); a *= 0.93;
    #elif KIND == 1
        float y = p.y * 0.5 + 0.5; float wide = mix(0.07, 0.62, pow(y, 0.7)); float x = p.x - 0.35 * y * y; vec3 q = vec3(x / wide * 0.9, y * 3.2 - uTime * 0.22, uSeed);
        float d = fbm3(q * 1.4) * 0.65 + fbm3(q * 3.7) * 0.35; a = smoothstep(1.0, 0.35, abs(x) / wide) * smoothstep(0.30, 0.55, d) * smoothstep(1.0, 0.55, y) * smoothstep(0.0, 0.04, y);
        c = mix(vec3(0.055, 0.05, 0.05), vec3(0.34, 0.31, 0.30), clamp((d - 0.35) * 2.2 - x * 0.7, 0.0, 1.0)); c += vec3(2.4, 0.62, 0.10) * pow(1.0 - y, 7.0) * 1.2 * uFire;
    #else
        vec3 q = vec3(p * vec2(1.6, 3.0) + vec2(-uTime * 0.16, 0.0), uSeed + uTime * 0.05); float d = fbm3(q * 1.5) * 0.6 + fbm3(q * 4.0) * 0.4; a = smoothstep(0.26, 0.60, d) * smoothstep(1.0, 0.45, length(p * vec2(1.0, 1.15))) * 0.86;
        c = mix(vec3(0.42, 0.24, 0.11), vec3(0.98, 0.66, 0.36), clamp(d * 1.2 + p.y * 0.3, 0.0, 1.0));
    #endif
    gl_FragColor = vec4(c, a * uPower);
    #include <colorspace_fragment>
}`;
