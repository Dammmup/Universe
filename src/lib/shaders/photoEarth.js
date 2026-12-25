/**
 * Земля как на съёмке с орбиты: одна физика света для поверхности, облаков и
 * воздуха. Её делят слой «Планета», Земля в космосе и машина времени.
 *
 * Воздух — однократное рассеяние Рэлея и Ми с поглощением озона: отсюда сами
 * получаются голубая дымка над поверхностью, тонкий яркий лимб, красный
 * терминатор и синева за ним. Ни один из этих цветов не нарисован руками.
 *
 * Единственная неправда — толщина: настоящая атмосфера заняла бы на экране
 * долю пикселя, поэтому она втрое выше, а её оптическая толща — настоящая.
 */
export const AIR_TOP = 1.028;

/** Солнце, воздух и шум — общие для всех трёх шейдеров. Радиус планеты = 1. */
const PHYSICS = /* glsl */ `
const float PI = 3.14159265;
const float AIR_TOP = ${AIR_TOP};
const float H_R = 0.0042;
const float H_M = 0.0016;
// Вертикальная оптическая толща воздуха для красного, зелёного и синего
const vec3 TAU_R = vec3(0.046, 0.108, 0.265);
const vec3 TAU_O = vec3(0.020, 0.052, 0.003);
const float TAU_M = 0.018;
const float SUN = 2.15;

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
#ifdef LIGHT
    // Лёгкий режим: две октавы вместо четырёх, разницу видно только вблизи
    return noise(p) * 0.64 + noise(p * 2.3) * 0.36;
#endif
    return noise(p) * 0.5 + noise(p * 2.1) * 0.27 + noise(p * 4.3) * 0.15 + noise(p * 8.7) * 0.08;
}

/** Сколько воздуха между точкой и космосом по лучу (функция Чепмена, приближение Шулера). */
float airmass(float h, float mu, float H) {
    float X = 1.0 / H;
    float a = h / H;
    float c = sqrt(X + a);
    if (mu >= 0.0) return c / (c * mu + 1.0) * exp(-a);
    float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * (X + a);
    float c0 = sqrt(x0);
    return min(2.0 * c0 * exp(min(X - x0, 12.0)) - c / (1.0 - c * mu) * exp(-a), 1e4);
}

/** Какого цвета и силы солнечный свет, дошедший до высоты h. */
vec3 sunThrough(float h, float mu, float air, float dust) {
    float r = airmass(h, mu, H_R);
    float m = airmass(h, mu, H_M);
    return exp(-air * ((TAU_R + TAU_O) * r + (TAU_M + dust) * 1.1 * m));
}
`;

const CLOUDS = /* glsl */ `
uniform sampler2D uClouds;
uniform float uCloudShift;
uniform float uCloudAmount;
uniform vec4 uStormAt[3];   // центр и косинус радиуса
uniform vec4 uStormForm[3]; // радиус, вращение, глаз, зерно
uniform float uStorms;
uniform float uStormTime;
uniform float uHeat;

vec3 dirOf(vec2 uv) {
    float lon = (uv.x - 0.5) * 2.0 * PI;
    float la = (uv.y - 0.5) * PI;
    return vec3(cos(la) * cos(lon), sin(la), -cos(la) * sin(lon));
}
vec2 uvOf(vec3 p) { return vec2(atan(-p.z, p.x) / (2.0 * PI) + 0.5, asin(clamp(p.y, -1.0, 1.0)) / PI + 0.5); }

bool nearStorm(vec3 p) {
    if (uStorms < 0.01) return false;
    for (int i = 0; i < 3; i++) if (dot(p, uStormAt[i].xyz) > uStormAt[i].w) return true;
    return false;
}

/** Блокада: антициклон стоит над Европой, небо чистое, земля сохнет. */
float heatAt(vec3 p) {
    return uHeat * smoothstep(0.93, 0.99, dot(p, vec3(0.667, 0.731, -0.142)));
}

/**
 * Циклон закручивает облака, которые уже есть на снимке: место, откуда
 * берётся карта, повёрнуто тем сильнее, чем ближе к центру. Поверх ложатся
 * собственные полосы вихря. Возвращает их плотность, uv меняет на месте.
 */
float stormAt(inout vec2 uv, float detail) {
    vec3 q = dirOf(uv);
    float dens = 0.0;
    for (int i = 0; i < 3; i++) {
        vec3 at = uStormAt[i].xyz;
        if (dot(q, at) < uStormAt[i].w) continue;
        vec4 form = uStormForm[i];
        vec3 e = normalize(vec3(at.z, 0.0, -at.x));
        vec3 no = cross(at, e);
        vec2 v = vec2(dot(q, e), dot(q, no)) / form.x;
        float r = length(v);
        if (r >= 1.0) continue;

        float turn = -form.y * uStorms * 3.2 * (1.0 - r) * (1.0 - r);
        vec2 w = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * v * form.x;
        uv = uvOf(normalize(at * sqrt(1.0 - dot(w, w)) + e * w.x + no * w.y));

        // Логарифмическая спираль: вдоль рукава sw постоянна, поэтому шум
        // от неё вытягивается волокнами, а не пятнами
        float wind = mix(1.7, 2.7, form.z);
        float sw = atan(v.y, v.x) + form.y * (wind * log(r + 0.06) - uStormTime * 0.035);
        vec3 arm = vec3(cos(sw), sin(sw), 0.0);
        float broad = noise(arm * 1.7 + vec3(form.w, 0.0, r * 1.6));
        float thin = noise(arm * 5.2 + vec3(form.w, 3.0, r * 4.0));
        float streak = broad * 0.62 + thin * 0.38;
        float band = smoothstep(0.40, 0.74, streak + (0.45 - r) * 0.5 + (detail - 0.5) * 0.5) * smoothstep(1.0, 0.5, r);
        // У депрессии один облачный рукав-запятая и сухой сектор за ним
        band *= mix(smoothstep(-0.5, 0.6, cos(sw)), 1.0, form.z);
        float wall = smoothstep(0.40, 0.14, r) * (0.60 + 0.28 * thin + 0.20 * detail) * form.z;
        float eye = mix(1.0, smoothstep(0.012, 0.038, r), form.z);
        dens = max(band * 0.86, wall) * eye * uStorms;
        // Глаз чист и от облаков самого снимка
        if (r < 0.038) dens = mix(dens, dens - 1.0 + eye, form.z);
    }
    return dens;
}

/** Плотность облака 0…1. Карта крупная, рваный край дорисовывает шум. */
float cloudAt(vec2 uv, vec3 p, float detail) {
    float storm = nearStorm(p) ? stormAt(uv, detail) : 0.0;
    float c = texture2D(uClouds, uv + vec2(uCloudShift, 0.0)).r;
    c = clamp(storm < 0.0 ? c + storm : max(c, storm), 0.0, 1.0);
    float edge = c * (1.0 - c) * 4.0;
    c += edge * (detail - 0.5) * 0.55;
    return smoothstep(0.10, 0.92, c) * uCloudAmount * (1.0 - heatAt(p) * 0.96);
}
`;

const FRAME_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vPosW;
varying vec3 vN;
varying vec3 vEast;
varying vec3 vNorth;
void main() {
    vUv = uv;
    vLocal = normalize(position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    mat3 m = mat3(modelMatrix);
    // Стороны света считаются в осях планеты и поворачиваются вместе с ней:
    // при мировой вертикали рельеф наклонённого глобуса освещался не с той стороны
    vec3 east = vec3(vLocal.z, 0.0, -vLocal.x) + vec3(1e-5, 0.0, 0.0);
    vN = m * vLocal;
    vEast = m * normalize(east);
    vNorth = m * cross(vLocal, normalize(east));
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const photoVertex = FRAME_VERTEX;

export const photoSurface = /* glsl */ `
uniform sampler2D uDayMap;
uniform sampler2D uNightMap;
uniform sampler2D uWaterMask;
uniform sampler2D uHeightMap;
uniform sampler2D uBumpMap;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uLodShift;
uniform float uTemp;     // °C к доиндустриальному уровню
uniform float uIce;      // льды суши, 1 — сегодня
uniform float uSea;      // уровень моря, м
uniform float uVeg;      // 1 — сегодня
uniform float uDesert;   // пыль поверх всего
uniform float uOcean;    // жизнь океана
uniform float uLights;   // огни городов
uniform float uMoon;     // лунный свет на ночной стороне
uniform float uSunlight; // яркость Солнца
uniform float uFire;     // пожары
uniform float uWind;     // 1 — обычное море, 0 — штиль
uniform float uAir;
uniform float uDust;

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vPosW;
varying vec3 vN;
varying vec3 vEast;
varying vec3 vNorth;

${PHYSICS}
${CLOUDS}

void main() {
    vec3 N = normalize(vN);
    vec3 E = normalize(vEast);
    vec3 No = normalize(vNorth);
    vec3 day = texture2D(uDayMap, vUv).rgb;
    float raw = smoothstep(0.35, 0.65, texture2D(uWaterMask, vUv).r);
    float n = fbm(vLocal * 6.0);
    float fine = fbm(vLocal * 24.0);
    float lat = abs(degrees(asin(clamp(vLocal.y, -1.0, 1.0))));

    // ─── Море ────────────────────────────────────────────────────────────
    // Высота настоящая; размытая маска только сглаживает её грубую ступень
    float coast = textureLod(uWaterMask, vUv, 1.5 + uLodShift).r * 0.4
                + textureLod(uWaterMask, vUv, 3.0 + uLodShift).r * 0.35
                + textureLod(uWaterMask, vUv, 4.6 + uLodShift).r * 0.25;
    float metres = texture2D(uHeightMap, vUv).r * 255.0 * 21.0;
    float ground = metres + (1.0 - coast) * 14.0 + (fine - 0.5) * 6.0;
    float flood = smoothstep(-2.0, 2.0, uSea - ground) * smoothstep(0.4, 2.5, uSea) * smoothstep(0.004, 0.05, coast + (uSea - 20.0) * 0.004);
    float fall = 0.30 + clamp(-uSea, 0.0, 130.0) * 0.0022;
    float drained = (1.0 - smoothstep(fall - 0.03, fall + 0.03, coast + (fine - 0.5) * 0.16)) * smoothstep(2.0, 12.0, -uSea);
    float water = clamp(max(raw, flood) - drained * raw, 0.0, 1.0);
    float land = 1.0 - water;

    // ─── Суша ────────────────────────────────────────────────────────────
    float lum = dot(day, vec3(0.299, 0.587, 0.114));
    float white = smoothstep(0.50, 0.72, min(day.r, min(day.g, day.b))) * smoothstep(52.0, 62.0, lat);
    float green = (1.0 - smoothstep(0.24, 0.52, lum)) * (1.0 - white) * (1.0 - raw);
    vec3 soil = toLinear(day) * 1.12;

    float bare = smoothstep(n - 0.12, n + 0.12, max(1.0 - uVeg, heatAt(vLocal) * 0.85) * 1.05 - 0.08);
    vec3 dry = mix(vec3(0.20, 0.13, 0.07), vec3(0.36, 0.26, 0.15), fine);
    soil = mix(soil, dry * (0.6 + lum), green * bare * 0.92);
    float bloom = clamp((uVeg - 1.0) * 4.0, 0.0, 1.0) * smoothstep(0.42, 0.62, n + coast * 0.35);
    soil = mix(soil, vec3(0.035, 0.075, 0.022), bloom * (1.0 - green) * (1.0 - white) * (1.0 - raw) * 0.75);
    soil = mix(soil, vec3(0.50, 0.36, 0.20) * (0.55 + fine * 0.8), uDesert * (1.0 - white) * 0.8);
    soil = mix(soil, mix(vec3(0.17, 0.14, 0.10), vec3(0.30, 0.25, 0.17), fine), raw * drained);
    // Земля из-под ледника: тает с краёв, где ниже, вглубь, где толще
    float keep = smoothstep(-0.08, 0.08, (1.0 - coast) * 0.45 + metres / 5200.0 + n * 0.35 - (1.0 - clamp(uIce, 0.0, 1.0)) * 1.15);
    keep = mix(keep, 1.0, step(1.0, uIce));
    soil = mix(soil, mix(vec3(0.13, 0.11, 0.09), vec3(0.10, 0.11, 0.055), n), white * (1.0 - keep));

    // ─── Вода: почти чёрная, цвет ей даёт небо ───────────────────────────
    vec3 sea = vec3(0.0035, 0.0115, 0.030);
    sea = mix(sea, vec3(0.010, 0.050, 0.062), smoothstep(0.98, 0.55, coast) * 0.55);
    if (lat > 30.0 && water > 0.01) sea = mix(sea, vec3(0.008, 0.030, 0.026), smoothstep(0.52, 0.72, fbm(vLocal * 9.0 + 4.0)) * smoothstep(30.0, 50.0, lat) * 0.6);
    sea = mix(sea, vec3(0.040, 0.046, 0.026), (1.0 - clamp(uOcean, 0.0, 1.0)) * (0.55 + 0.45 * n));
    sea = mix(sea, vec3(0.020, 0.060, 0.055), flood * (1.0 - raw) * 0.6);
    vec3 albedo = mix(soil, sea, water);

    // ─── Снег и морской лёд ──────────────────────────────────────────────
    float d = uTemp - 1.3;
    float line = 76.0 + (d < 0.0 ? d * 2.3 : d * 3.2);
    float reach = lat + (n - 0.5) * 16.0 + (fine - 0.5) * 5.0 + land * 5.0 + metres * 0.0035;
    float frost = smoothstep(line - 2.0, line + 2.5, reach);
    vec3 iceColor = mix(vec3(0.52, 0.62, 0.72), vec3(0.80, 0.83, 0.86), clamp(land * 0.7 + fine * 0.6, 0.0, 1.0));
    float crack = frost * water > 0.01 ? smoothstep(0.035, 0.0, abs(fbm(vLocal * 17.0) - 0.5)) * water : 0.0;
    iceColor = mix(iceColor, vec3(0.03, 0.07, 0.12), crack * 0.7);
    albedo = mix(albedo, iceColor, frost);
    float wet = water * (1.0 - frost);

    // ─── Свет ────────────────────────────────────────────────────────────
    float mu = dot(N, uSunDir);
    vec3 sun = SUN * uSunlight * sunThrough(0.0, mu, uAir, uDust);
    vec3 bump = texture2D(uBumpMap, vUv).xyz * 2.0 - 1.0;
    vec3 relief = normalize(N + (E * bump.x + No * bump.y) * 0.85 * (1.0 - water) * (1.0 - frost * 0.4));
    float diffuse = max(dot(relief, uSunDir), 0.0) * smoothstep(-0.02, 0.06, mu);

    // Тень облака лежит в стороне от него, противоположной Солнцу
    float cosLat = max(sqrt(1.0 - vLocal.y * vLocal.y), 0.08);
    vec2 slide = vec2(dot(uSunDir, E) / (2.0 * PI * cosLat), dot(uSunDir, No) / PI) * 0.0052 / max(mu, 0.22);
    float detail = fbm(vLocal * 42.0);
    float shade = 1.0 - cloudAt(vUv + slide, vLocal, detail) * 0.72;

    // Небо подсвечивает тени голубым
    vec3 sky = SUN * uSunlight * uAir * vec3(0.026, 0.048, 0.085) * smoothstep(-0.12, 0.35, mu);
    vec3 lit = albedo * (sun * diffuse * shade + sky);

    // ─── Солнечная дорожка: микрограни волн (GGX) ────────────────────────
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 H = normalize(uSunDir + V);
    // Ветер морщит воду пятнами, поэтому блик на снимках неровный
    float gust = wet > 0.01 ? fbm(vLocal * 13.0 + vec3(uTime * 0.004, 0.0, 0.0)) : 0.5;
    float rough = mix(0.10, 0.17 + gust * 0.16, uWind);
    float a2 = rough * rough * rough * rough * 6.0;
    float nh = max(dot(N, H), 0.0);
    float D = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    lit += sun * min(D * F * 0.25 / max(dot(N, V), 0.25), 3.0) * max(mu, 0.0) * wet * shade;
    // Скользящим взглядом вода отражает небо
    lit += sky * 1.6 * pow(1.0 - max(dot(N, V), 0.0), 4.0) * wet;

    // ─── Ночь ────────────────────────────────────────────────────────────
    float dark = smoothstep(0.04, -0.16, mu);
    float lamp = texture2D(uNightMap, vUv).r;
    lamp = pow(max(lamp - 0.06, 0.0) * 1.08, 1.35);
    // Гаснут не разом: сначала бледные окраины, потом столицы
    float alive = smoothstep(0.0, 0.12, lamp - (1.0 - clamp(uLights, 0.0, 1.0)) * 0.6 + 0.03);
    vec3 glow = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.83, 0.58), clamp(lamp * 1.4, 0.0, 1.0));
    lit += glow * lamp * alive * uLights * 6.5 * dark * (1.0 - water) * (1.0 - frost * 0.7) * mix(0.35, 1.0, shade);

    // Лунный свет: ночная сторона не чёрная, материки едва угадываются
    lit += albedo * vec3(0.022, 0.031, 0.050) * uMoon * smoothstep(0.10, -0.20, mu) * (0.35 + 0.65 * max(dot(N, V), 0.0));

    float ember = uFire > 0.0 ? smoothstep(0.80, 0.90, noise(vLocal * 52.0 + vec3(0.0, uTime * 0.05, 0.0))) : 0.0;
    lit += vec3(1.0, 0.27, 0.05) * ember * green * land * uFire * (0.3 + 0.7 * dark) * (0.7 + 0.3 * sin(uTime * 5.0 + n * 40.0));

    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
}
`;

export const photoClouds = /* glsl */ `
uniform vec3 uSunDir;
uniform float uSunlight;
uniform float uAir;
uniform float uDust;
uniform float uMoon;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vPosW;
varying vec3 vN;
varying vec3 vEast;
varying vec3 vNorth;

${PHYSICS}
${CLOUDS}

void main() {
    vec3 N = normalize(vN);
    vec3 E = normalize(vEast);
    vec3 No = normalize(vNorth);
    // Где облаков нет, дальше считать нечего — а это половина планеты
    if (texture2D(uClouds, vUv + vec2(uCloudShift, 0.0)).r < 0.03 && !nearStorm(vLocal)) discard;
    float detail = fbm(vLocal * 42.0);
    float c = cloudAt(vUv, vLocal, detail);
    if (c < 0.004) discard;

    // Толщина облака — его рельеф: солнечный бок ярче, дальний в тени
    float mu = dot(N, uSunDir);
#ifdef LIGHT
    // Лёгкий режим: рельеф передаёт одна тень, без двух лишних выборок
    vec3 relief = N;
#else
    vec2 px = vec2(0.0011, 0.0022);
    float cx = cloudAt(vUv + vec2(px.x, 0.0), vLocal, detail);
    float cy = cloudAt(vUv + vec2(0.0, px.y), vLocal, detail);
    vec3 relief = normalize(N - (E * (cx - c) + No * (cy - c)) * 2.2);
#endif
    float cosLat = max(sqrt(1.0 - vLocal.y * vLocal.y), 0.08);
    vec2 toSun = vec2(dot(uSunDir, E) / (2.0 * PI * cosLat), dot(uSunDir, No) / PI) * 0.011;
    float behind = cloudAt(vUv + toSun, vLocal, detail);
    float self = exp(-max(behind - c * 0.55, 0.0) * 1.1);

    float day = smoothstep(-0.06, 0.10, mu);
    vec3 sun = SUN * uSunlight * sunThrough(0.0035, mu, uAir, uDust);
    float wrap = max(dot(relief, uSunDir) * 0.82 + 0.18 * mu + 0.06, 0.0);
    vec3 sky = SUN * uSunlight * uAir * vec3(0.05, 0.075, 0.115) * smoothstep(-0.12, 0.35, mu);
    // Плотное облако серее снизу, тонкая вуаль почти прозрачна
    float body = 0.60 + 0.16 * detail;
    vec3 lit = vec3(body) * (sun * wrap * self * day + sky);
    float night = smoothstep(0.10, -0.20, mu);
    lit += body * vec3(0.022, 0.031, 0.050) * uMoon * night;
#ifndef LIGHT
    // Грозы: в тропиках ночные облака вспыхивают изнутри, то здесь, то там
    if (night > 0.0 && c > 0.35 && abs(vLocal.y) < 0.42) {
        vec3 q = vLocal * 15.0; vec3 cell = floor(q); float lot = hash(cell * 1.31 + 4.0);
        float beat = uStormTime * (0.35 + 0.5 * lot) + lot * 40.0; float hit = step(0.90, hash(cell + floor(beat) * 0.37));
        float f = fract(beat); float flick = exp(-f * 16.0) + 0.7 * exp(-pow((f - 0.16) * 26.0, 2.0));
        lit += vec3(0.62, 0.74, 1.0) * hit * flick * night * smoothstep(0.35, 0.9, c) * exp(-dot(fract(q) - 0.5, fract(q) - 0.5) * 16.0) * 1.3;
    }
#endif
    gl_FragColor = vec4(lit, clamp(c * 1.12, 0.0, 0.97));
    #include <colorspace_fragment>
}
`;

export const airVertex = /* glsl */ `
varying vec3 vPosW;
varying vec3 vCenter;
varying float vRadius;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    vCenter = modelMatrix[3].xyz;
    vRadius = length((modelMatrix * vec4(position, 0.0)).xyz) / ${AIR_TOP};
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * Воздух: луч идёт сквозь оболочку до поверхности или насквозь и собирает
 * рассеянный по дороге солнечный свет. Альфа — сколько света планеты он съел.
 */
export const airFragment = /* glsl */ `
uniform vec3 uSunDir;
uniform float uSunlight;
uniform float uAir;
uniform float uDust;
uniform vec3 uDustColor;
uniform float uSteps;
varying vec3 vPosW;
varying vec3 vCenter;
varying float vRadius;

${PHYSICS}

vec2 hit(vec3 o, vec3 d, float r) {
    float b = dot(o, d);
    float h = b * b - dot(o, o) + r * r;
    if (h < 0.0) return vec2(1e5, -1e5);
    h = sqrt(h);
    return vec2(-b - h, -b + h);
}

void main() {
    vec3 o = (cameraPosition - vCenter) / vRadius;
    vec3 d = normalize(vPosW - cameraPosition);
    vec2 shell = hit(o, d, AIR_TOP);
    vec2 ball = hit(o, d, 1.0);
    float t0 = max(shell.x, 0.0);
    float t1 = ball.x > 0.0 && ball.x < 1e4 ? ball.x : shell.y;
    if (t1 <= t0) discard;

    bool ground = ball.x > 0.0 && ball.x < 1e4;
    float len = t1 - t0;
    // Сдвиг начала луча шумом прячет ступени между шагами
    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float c = dot(d, uSunDir);
    float phaseR = 0.0597 * (1.0 + c * c);
    float g = 0.76;
    float phaseM = 0.1194 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));

    vec3 sumR = vec3(0.0);
    vec3 sumM = vec3(0.0);
    vec3 depth = vec3(0.0);
    vec3 sR = TAU_R / H_R * uAir;
    vec3 sO = TAU_O / H_R * uAir;
    float sM = (TAU_M + uDust) / H_M * uAir;
    for (float i = 0.0; i < 20.0; i += 1.0) {
        if (i >= uSteps) break;
        // Отсчёты гуще там, где воздух плотнее: у земли, если луч в неё
        // упёрся, и посередине, если прошёл насквозь
        float x = (i + 0.5 + (jitter - 0.5) * 0.7) / uSteps;
        float t;
        float dt;
        if (ground) {
            t = 1.0 - (1.0 - x) * (1.0 - x);
            dt = 2.0 * (1.0 - x) * len / uSteps;
        } else {
            float q = 2.0 * x - 1.0;
            t = 0.5 + 0.5 * q * abs(q);
            dt = 2.0 * abs(q) * len / uSteps;
        }
        vec3 p = o + d * (t0 + t * len);
        float r = length(p);
        float h = max(r - 1.0, 0.0);
        float dr = exp(-h / H_R) * dt;
        float dm = exp(-h / H_M) * dt;
        depth += (sR + sO) * dr + sM * 1.1 * dm;
        vec3 light = sunThrough(h, dot(p / r, uSunDir), uAir, uDust) * exp(-depth);
        sumR += light * dr;
        sumM += light * dm;
    }
    // Многократное рассеяние однократной моделью не считается: его заменяет
    // ровная добавка — без неё небо у лимба темнее настоящего
    vec3 dustTint = mix(vec3(1.0), uDustColor, clamp(uDust * 8.0, 0.0, 1.0));
    vec3 color = SUN * PI * uSunlight * (sumR * sR * (phaseR + 0.022) + sumM * sM * (phaseM + 0.01) * dustTint);
    // Собственное свечение воздуха: тонкая зеленоватая нить над ночным краем
    float low = length(o + d * max(-dot(o, d), 0.0));
    if (!ground) color += vec3(0.013, 0.030, 0.018) * uAir * exp(-pow((low - 1.0125) / 0.0032, 2.0)) * smoothstep(0.25, -0.15, dot(normalize(o + d * max(-dot(o, d), 0.0)), uSunDir));
    vec3 through = exp(-depth);
    gl_FragColor = vec4(color, 1.0 - dot(through, vec3(0.30, 0.45, 0.25)));
    #include <colorspace_fragment>
}
`;
