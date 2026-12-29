/**
 * Проходы «камеры» — всё, что происходит со светом между сценой и плёнкой.
 */

export const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
/** Расстояние вдоль взгляда по глубине кадра. */
float viewDepth(vec2 uv) {
    float z = texture2D(tDepth, uv).r;
    return uNear * uFar / (uFar - z * (uFar - uNear));
}
`;

/**
 * Контактные тени (SAO): сколько неба закрыто соседними поверхностями. Без
 * них предмет стоит не на земле, а поверх неё.
 */
export const occlusionFragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uTan;     // тангенсы половин углов кадра
uniform vec2 uTexel;
uniform float uRadius; // в единицах сцены
uniform float uReach;  // дальше этого тени тают
${DEPTH}

vec3 at(vec2 uv) {
    float d = viewDepth(uv);
    return vec3((uv * 2.0 - 1.0) * uTan * d, -d);
}

void main() {
    vec3 p = at(vUv);
    float fade = 1.0 - smoothstep(uReach * 0.5, uReach, -p.z);
    if (fade <= 0.0) { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); return; }

    // Нормаль — по ближайшему из двух соседей: через край предмета не тянем
    vec3 l = p - at(vUv - vec2(uTexel.x, 0.0));
    vec3 r = at(vUv + vec2(uTexel.x, 0.0)) - p;
    vec3 b = p - at(vUv - vec2(0.0, uTexel.y));
    vec3 t = at(vUv + vec2(0.0, uTexel.y)) - p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));

    float spread = clamp(uRadius / (uTan.y * -p.z * 2.0), uTexel.y * 2.0, 0.11);
    float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float r2 = uRadius * uRadius;
    float sum = 0.0;
    for (int i = 0; i < 14; i++) {
        float k = (float(i) + 0.5) / 14.0;
        float a = float(i) * 2.399963 + phi;
        vec2 o = vec2(cos(a) * uTan.y / uTan.x, sin(a)) * k * spread;
        vec3 v = at(vUv + o) - p;
        float vv = dot(v, v);
        float f = max(1.0 - vv / r2, 0.0);
        sum += f * f * max(dot(v, n) - 0.012 * -p.z * 0.1, 0.0) / sqrt(vv + 1e-4);
    }
    float open = clamp(1.0 - sum / 14.0 * 3.4, 0.0, 1.0);
    gl_FragColor = vec4(mix(1.0, open, fade), 0.0, 0.0, 1.0);
}
`;

/** Сглаживает шум теней, не перетекая через края предметов. */
export const occlusionBlur = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
${DEPTH}
void main() {
    float d = viewDepth(vUv);
    float sum = 0.0;
    float total = 0.0;
    // Двадцать пять точек за девять выборок: на полпути между двумя видеокарта
    // отдаёт их среднее сама
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        vec2 uv = vUv + vec2(x, y) * 1.5 * uTexel;
        float w = exp(-abs(viewDepth(uv) - d) * 24.0 / d) * (x == 0 ? 1.0 : 2.0) * (y == 0 ? 1.0 : 2.0);
        sum += texture2D(tMap, uv).r * w;
        total += w;
    }
    gl_FragColor = vec4(sum / total, 0.0, 0.0, 1.0);
}
`;

/** Сводит сцену с контактными тенями и солнечной дымкой. */
export const mixFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tShade;
uniform float uShade;
uniform vec2 uTan;
uniform vec3 uSunView;
uniform vec3 uSunColor;
uniform float uHaze;
${DEPTH}
void main() {
    vec3 c = texture2D(tMap, vUv).rgb;
    if (uShade > 0.0) {
        float open = mix(1.0, texture2D(tShade, vUv).r, uShade);
        // Закрыт только рассеянный свет: то, что светится само или стоит на
        // ярком солнце, складка почти не гасит. Отражённый свет тёплый.
        float bright = smoothstep(0.35, 1.3, max(c.r, max(c.g, c.b)));
        c *= mix(vec3(open, pow(open, 1.06), pow(open, 1.12)), vec3(1.0), bright * 0.8);
    }
    if (uHaze > 0.0) {
        // Воздух между камерой и далью тоже освещён: против солнца он горит
        float raw = texture2D(tDepth, vUv).r;
        if (raw < 0.99999) {
            float d = viewDepth(vUv);
            vec3 dir = normalize(vec3((vUv * 2.0 - 1.0) * uTan, -1.0));
            float s = max(dot(dir, uSunView), 0.0);
            c += uSunColor * (pow(s, 24.0) * 0.4 + pow(s, 4.0) * 0.12) * uHaze * (1.0 - exp(-d * d / 9000.0));
        }
    }
    gl_FragColor = vec4(c, 1.0);
}
`;

/**
 * Глубина резкости: круг рассеяния тонкой линзы. Ближний план размывается и
 * поверх резкого, дальний на резкий не залезает.
 */
export const focusFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
uniform float uFocus;
uniform float uAperture; // доля высоты кадра
uniform float uAspect;
uniform float uTexelY;
${DEPTH}

float blurAt(vec2 uv, out float d) {
    float raw = texture2D(tDepth, uv).r;
    d = uNear * uFar / (uFar - raw * (uFar - uNear));
    // Небо со звёздами и сиянием остаётся резким
    if (raw > 0.99999) return 0.0;
    return min(abs(d - uFocus) / d * uAperture, 0.016);
}

void main() {
    float d0;
    float c0 = blurAt(vUv, d0);
    vec3 color = texture2D(tMap, vUv).rgb;
    float total = 1.0;
    float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    // Радиус поиска — свой круг или запас на ближний план соседа
    float reach = max(c0, uAperture * 2.2);
    reach = min(reach, 0.016);
    // Выборок столько, сколько точек в круге: в городе он чаще меньше одной, и
    // двадцать шесть почти совпадали. Вес круга против середины остаётся прежним
    float wide = reach / uTexelY;
    float count = clamp(ceil(wide * wide * 2.0) + 4.0, 5.0, 26.0);
    float gain = 26.0 / count;
    for (int i = 0; i < 26; i++) {
        if (float(i) >= count) break;
        float k = sqrt((float(i) + 0.5) / count) * reach;
        float a = float(i) * 2.399963 + phi;
        vec2 uv = vUv + vec2(cos(a) / uAspect, sin(a)) * k;
        float d;
        float c = blurAt(uv, d);
        // Сосед позади не размазывается дальше, чем размыт сам этот пиксель
        if (d > d0) c = min(c, c0);
        float w = smoothstep(k - uTexelY, k + uTexelY, c) * gain;
        // Огни ночью собираются в яркие кружки, а не тонут в среднем
        vec3 s = texture2D(tMap, uv).rgb;
        color += min(s, vec3(12.0)) * w;
        total += w;
    }
    gl_FragColor = vec4(color / total, 1.0);
}
`;

/** Экспонометр: логарифм яркости; альфа — вес точки. Чёрный космос не в счёт. */
export const meterFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
void main() {
    vec3 c = vec3(0.0);
    for (int i = 0; i < 4; i++) {
        vec2 o = vec2(i == 0 || i == 2 ? -0.25 : 0.25, i < 2 ? -0.25 : 0.25);
        c += min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(8.0));
    }
    float l = dot(c * 0.25, vec3(0.2126, 0.7152, 0.0722));
    vec2 p = vUv - 0.5;
    float w = smoothstep(0.004, 0.03, l) * (1.0 - 0.75 * smoothstep(0.1, 0.5, dot(p, p) * 2.0));
    gl_FragColor = vec4(log2(max(l, 0.004)) * w, 0.0, 0.0, w);
}
`;

/** Глаз привыкает: к свету быстро, к темноте медленно. */
export const adaptFragment = /* glsl */ `
uniform sampler2D tMeter;
uniform sampler2D tBefore;
uniform vec2 uRange;
uniform float uDelta;
void main() {
    vec4 m = textureLod(tMeter, vec2(0.5), 10.0);
    float before = texture2D(tBefore, vec2(0.5)).r;
    float target = 1.0;
    // Поправка неполная: ночь должна остаться ночью, а полдень — полднем
    if (m.a > 0.01) target = clamp(exp2((log2(0.2) - m.r / m.a) * 0.34), uRange.x, uRange.y);
    if (before <= 0.0) before = 1.0;
    float rate = target < before ? 2.6 : 0.9;
    gl_FragColor = vec4(mix(before, target, 1.0 - exp(-uDelta * rate)), 0.0, 0.0, 1.0);
}
`;

/**
 * Плёнка: объектив (расхождение каналов, падение света к углам), экспозиция,
 * кривая ACES и зерно. Зерно лежит после кривой, как на настоящем снимке:
 * сильнее в полутонах, почти невидимо в черноте и на белом.
 */
export const filmFragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tGlow;
uniform float uGlow; // есть ли свечение
uniform sampler2D tExposure;
uniform float uVignette;
uniform float uAberration;
uniform float uGrain;
uniform float uTime;
uniform vec2 uSize;
uniform float uHeat;
uniform float uHorizonAt; // где в кадре горизонт
uniform float uSmooth; // буфер без сглаживания: ведём края сами
uniform float uSharp; // кадр меньше холста: возвращаем краям чёткость
uniform vec2 uTexel;
${DEPTH}
#include <tonemapping_pars_fragment>

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

// Яркое сжимаем, чтобы блик не перевесил соседей, и потом возвращаем
vec3 tame(vec2 at) { vec3 c = texture2D(tMap, at).rgb; return c / (1.0 + max(c.r, max(c.g, c.b))); }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

/** Сглаживание по яркости (FXAA): вдоль края, а не поперёк. */
vec3 smoothEdges(vec2 at) {
    vec3 m = tame(at);
    float nw = lum(tame(at + vec2(-uTexel.x, uTexel.y))); float ne = lum(tame(at + uTexel));
    float sw = lum(tame(at - uTexel)); float se = lum(tame(at + vec2(uTexel.x, -uTexel.y))); float mid = lum(m);
    float low = min(mid, min(min(nw, ne), min(sw, se))); float high = max(mid, max(max(nw, ne), max(sw, se)));
    if (high - low > max(0.03, high * 0.15)) {
        // Поперёк края яркость меняется, вдоль — нет: туда и смотрим
        vec2 dir = vec2((sw + se) - (nw + ne), (ne + se) - (nw + sw));
        float ease = max((nw + ne + sw + se) * 0.03125, 0.0078);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + ease), -6.0, 6.0) * uTexel;
        vec3 a = 0.5 * (tame(at - dir * 0.1667) + tame(at + dir * 0.1667));
        vec3 b = a * 0.5 + 0.25 * (tame(at - dir * 0.5) + tame(at + dir * 0.5));
        float l = lum(b);
        m = l < low || l > high ? a : b;
    }
    return m / max(1e-3, 1.0 - max(m.r, max(m.g, m.b)));
}

void main() {
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 shift = centered * r2 * uAberration * 4.0;
    vec2 at = vUv;
    if (uHeat > 0.002) {
        // Горячий воздух у земли преломляет свет: даль течёт снизу вверх
        float low = exp(-pow((vUv.y - uHorizonAt + 0.03) / 0.085, 2.0));
        float far = smoothstep(45.0, 320.0, viewDepth(vUv));
        vec2 q = vUv * vec2(uSize.x / uSize.y, 1.0);
        float up = uTime * 0.16;
        float a = sin(q.y * 190.0 - up * 40.0 + sin(q.x * 31.0 + up * 9.0) * 2.2);
        float b = sin(q.y * 83.0 - up * 23.0 + sin(q.x * 57.0 - up * 13.0) * 1.7);
        at += vec2(a * 0.0009 + b * 0.0012, b * 0.0011) * low * far * uHeat;
    }
    vec3 c = uSmooth > 0.5 ? smoothEdges(at) : vec3(
        texture2D(tMap, at + shift).r,
        texture2D(tMap, at).g,
        texture2D(tMap, at - shift).b
    );
    if (uSharp > 0.0) {
        vec3 n = texture2D(tMap, at + vec2(0.0, uTexel.y)).rgb; vec3 s = texture2D(tMap, at - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tMap, at + vec2(uTexel.x, 0.0)).rgb; vec3 w = texture2D(tMap, at - vec2(uTexel.x, 0.0)).rgb;
        // Не дальше соседей по яркости: иначе у краёв растут светлые каёмки
        c = clamp(c + (c - (n + s + e + w) * 0.25) * uSharp, min(c, min(min(n, s), min(e, w))), max(c, max(max(n, s), max(e, w))));
    }
    if (uGlow > 0.5) c += texture2D(tGlow, at).rgb;
    c *= texture2D(tExposure, vec2(0.5)).r;
    c *= 1.0 - uVignette * smoothstep(0.18, 0.75, r2);
    c = ACESFilmicToneMapping(c);
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;

    vec2 px = floor(vUv * uSize);
    float n = hash(px + fract(uTime) * 511.0) + hash(px + fract(uTime * 1.7) * 311.0 + 71.0) - 1.0;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    // Последнее слагаемое — полступени яркости: без него небо идёт полосами
    c += n * (uGrain * (0.12 + 3.5 * l * (1.0 - l)) + 0.5 / 255.0);
    gl_FragColor = vec4(c, 1.0);
}
`;
