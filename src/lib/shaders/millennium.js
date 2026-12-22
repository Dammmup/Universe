/**
 * Земля через века. Один шейдер показывает всё, что считает симуляция: лёд
 * наступает от полюсов или тает с краёв, море заливает берега или обнажает
 * шельф, леса редеют пятнами, гаснут и загораются города.
 *
 * Карты высот у нас нет, поэтому берег ищется по размытой маске воды: чем
 * ближе к морю, тем раньше затопит. Это условность — на настоящей Земле
 * первыми уходят низины, — но рисунок береговой линии получается живым.
 */
export const millenniumVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;
void main() {
    vUv = uv;
    vLocal = normalize(position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const millenniumFragment = /* glsl */ `
uniform sampler2D uDayMap;
uniform sampler2D uNightMap;
uniform sampler2D uWaterMask;
uniform sampler2D uBumpMap;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uLodShift;
uniform float uTemp;     // °C к доиндустриальному уровню
uniform float uIce;      // льды суши, 1 — сегодня
uniform float uSea;      // уровень моря, м
uniform float uVeg;      // 1 — сегодня
uniform float uOcean;    // жизнь океана
uniform float uLights;   // огни городов
uniform float uSunlight; // яркость Солнца
uniform float uFire;     // пожары

varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;

vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
    return noise(p) * 0.5 + noise(p * 2.1) * 0.27 + noise(p * 4.3) * 0.15 + noise(p * 8.7) * 0.08;
}

void main() {
    vec3 N = normalize(vNormalW);
    vec3 day = texture2D(uDayMap, vUv).rgb;
    float raw = smoothstep(0.35, 0.65, texture2D(uWaterMask, vUv).r);
    float n = fbm(vLocal * 6.0);
    float fine = fbm(vLocal * 24.0);
    float lat = abs(degrees(asin(clamp(vLocal.y, -1.0, 1.0))));

    // ─── Море ────────────────────────────────────────────────────────────
    float coast = textureLod(uWaterMask, vUv, 2.0 + uLodShift).r * 0.3
                + textureLod(uWaterMask, vUv, 3.5 + uLodShift).r * 0.35
                + textureLod(uWaterMask, vUv, 4.6 + uLodShift).r * 0.35
                + (fine - 0.5) * 0.16;
    float rise = 0.62 - clamp(uSea, 0.0, 70.0) * 0.0068;
    float flood = smoothstep(rise - 0.03, rise + 0.03, coast) * smoothstep(0.3, 3.0, uSea);
    float fall = 0.30 + clamp(-uSea, 0.0, 130.0) * 0.0022;
    float drained = (1.0 - smoothstep(fall - 0.03, fall + 0.03, coast)) * smoothstep(2.0, 12.0, -uSea);
    float water = clamp(max(raw, flood) - drained * raw, 0.0, 1.0);
    float land = 1.0 - water;

    // ─── Суша ────────────────────────────────────────────────────────────
    float lum = dot(day, vec3(0.299, 0.587, 0.114));
    float white = smoothstep(0.50, 0.72, min(day.r, min(day.g, day.b))) * smoothstep(52.0, 62.0, lat);
    float green = (1.0 - smoothstep(0.24, 0.52, lum)) * (1.0 - white) * (1.0 - raw);
    vec3 ground = toLinear(day);

    float bare = smoothstep(n - 0.12, n + 0.12, (1.0 - uVeg) * 1.05 - 0.08);
    vec3 dust = mix(vec3(0.26, 0.17, 0.09), vec3(0.42, 0.30, 0.17), fine);
    ground = mix(ground, dust, green * bare * 0.92);
    // Расцвет: зелень заходит на окраины пустынь, туда, где ближе к морю
    float bloom = clamp((uVeg - 1.0) * 4.0, 0.0, 1.0) * smoothstep(0.42, 0.62, n + coast * 0.35);
    ground = mix(ground, vec3(0.045, 0.10, 0.028), bloom * (1.0 - green) * (1.0 - white) * (1.0 - raw) * 0.75);
    ground = mix(ground, ground * vec3(0.72, 1.12, 0.68), green * clamp((uVeg - 1.0) * 3.0, 0.0, 1.0));
    // Обнажённый шельф: ил и песок
    ground = mix(ground, mix(vec3(0.21, 0.17, 0.12), vec3(0.36, 0.30, 0.21), fine), raw * drained);
    // Земля из-под ледника: камень и тундра. Тает с краёв вглубь
    float keep = smoothstep(-0.08, 0.08, (1.0 - coast) * 0.75 + n * 0.35 - (1.0 - clamp(uIce, 0.0, 1.0)) * 1.15);
    keep = mix(keep, 1.0, step(1.0, uIce));
    ground = mix(ground, mix(vec3(0.16, 0.13, 0.10), vec3(0.13, 0.15, 0.07), n), white * (1.0 - keep));

    // ─── Вода ────────────────────────────────────────────────────────────
    vec3 sea = mix(toLinear(day), vec3(0.008, 0.035, 0.105), 0.55);
    sea = mix(vec3(0.010, 0.045, 0.11), sea, raw);
    sea = mix(sea, vec3(0.060, 0.075, 0.045), (1.0 - clamp(uOcean, 0.0, 1.0)) * (0.55 + 0.45 * n));
    // Мелководье над затопленной сушей светлее
    sea = mix(sea, vec3(0.03, 0.13, 0.15), flood * (1.0 - raw) * 0.65);

    vec3 albedo = mix(ground, sea, water);

    // ─── Снег и морской лёд ──────────────────────────────────────────────
    float d = uTemp - 1.3;
    float line = 76.0 + (d < 0.0 ? d * 2.3 : d * 3.2);
    float reach = lat + (n - 0.5) * 16.0 + (fine - 0.5) * 5.0 + land * 5.0;
    float frost = smoothstep(line - 2.0, line + 2.5, reach);
    vec3 iceColor = mix(vec3(0.58, 0.70, 0.82), vec3(0.86, 0.90, 0.95), clamp(land * 0.7 + fine * 0.6, 0.0, 1.0));
    // Трещины во льду на воде
    float crack = smoothstep(0.035, 0.0, abs(fbm(vLocal * 17.0) - 0.5)) * water;
    iceColor = mix(iceColor, vec3(0.10, 0.22, 0.34), crack * 0.6);
    albedo = mix(albedo, iceColor, frost);

    // ─── Свет ────────────────────────────────────────────────────────────
    vec3 T = normalize(vec3(-N.z, 0.0, N.x) + vec3(1e-5));
    vec3 B = cross(N, T);
    vec3 bump = texture2D(uBumpMap, vUv).xyz * 2.0 - 1.0;
    vec3 surfaceN = normalize(N + (T * bump.x + B * bump.y) * 0.7 * land * (1.0 - frost * 0.5));
    float sunDot = dot(N, uSunDir);
    float terminator = smoothstep(-0.12, 0.22, sunDot);
    float diffuse = max(dot(surfaceN, uSunDir), 0.0);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 H = normalize(uSunDir + V);
    // Рябь дробит блик в искрящуюся дорожку вместо белого диска
    float ripple = noise(vLocal * 160.0 + uTime * 0.35) - 0.5;
    vec3 waterN = normalize(N + (T * ripple + B * (noise(vLocal * 140.0 - uTime * 0.3) - 0.5)) * 0.07);
    float glint = pow(max(dot(waterN, H), 0.0), 320.0) * water * (1.0 - frost) * terminator;

    vec3 warm = mix(vec3(1.0, 0.58, 0.32), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.35, sunDot));
    vec3 lit = albedo * (vec3(0.012, 0.018, 0.034) + diffuse * 1.55 * warm * uSunlight);
    lit += vec3(1.0, 0.90, 0.72) * glint * 0.55 * uSunlight;

    // ─── Ночь ────────────────────────────────────────────────────────────
    vec3 night = toLinear(texture2D(uNightMap, vUv).rgb);
    float bright = dot(night, vec3(0.299, 0.587, 0.114));
    // Города гаснут не разом: сначала бледные окраины, потом столицы
    float alive = smoothstep(0.0, 0.12, bright - (1.0 - clamp(uLights, 0.0, 1.0)) * 0.5 + 0.02);
    vec3 lamps = min(night, vec3(0.45)) * vec3(1.0, 0.80, 0.52) * smoothstep(0.02, 0.14, bright) * alive * uLights * 5.0;
    lit += lamps * (1.0 - terminator) * land * (1.0 - frost * 0.75);

    // Пожары: россыпь углей там, где ещё есть чему гореть
    float ember = smoothstep(0.80, 0.90, noise(vLocal * 52.0 + vec3(0.0, uTime * 0.05, 0.0)));
    lit += vec3(1.0, 0.27, 0.05) * ember * green * land * uFire * (0.35 + 0.65 * (1.0 - terminator)) * (0.7 + 0.3 * sin(uTime * 5.0 + n * 40.0));

    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}
`;

/**
 * Ореол атмосферы: ярче всего у самого диска и сходит на нет к краю оболочки.
 * uEdge — косинус у лимба планеты, зависит от того, насколько оболочка больше.
 */
export const haloFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunsetColor;
uniform vec3 uSunDir;
uniform float uIntensity;
uniform float uEdge;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float depth = clamp(abs(dot(N, V)) / uEdge, 0.0, 1.0);
    float glow = pow(depth, 2.6);
    float s = dot(N, uSunDir);
    float lit = smoothstep(-0.35, 0.55, s);
    float sunset = smoothstep(0.32, 0.0, abs(s)) * 0.6;
    vec3 color = mix(uColor, uSunsetColor, sunset);
    float a = glow * (0.03 + lit * 0.97) * uIntensity;
    gl_FragColor = vec4(color * a, a);
    #include <colorspace_fragment>
}
`;
