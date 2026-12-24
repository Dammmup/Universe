import * as THREE from 'three';

/**
 * Материалы живого человека: кожа, глаза, стрижка, ресницы, ткань шорт.
 *
 * Кожа — стандартный PBR-материал three с тремя добавками, без которых любая
 * «телесная» краска выглядит пластиком:
 *  1. свет проходит под поверхность: граница света и тени краснеет;
 *  2. тонкие места (уши, крылья носа, пальцы) просвечивают;
 *  3. цвет неровный: кровь ближе к поверхности на щеках, суставах и ладонях,
 *     на лице и предплечьях больше загара, под стрижкой — тень корней.
 *
 * Всё рисуется по координатам точки на теле в спокойной стойке (атрибут
 * position), поэтому рисунок не «плывёт», когда мышцы растут или дрожат.
 */

/** Глаза, брови, рот — ориентиры лица в координатах фигуры (левая сторона, +X). */
export const FACE = { eye: [0.1276, 3.3686, 0.4243], eyeR: 0.0687, brow: 3.447, mouth: 3.033 };

export const NOISE = /* glsl */ `
float hash13(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec2 hash22(vec2 p) {
    vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.xx + a.yz) * a.zy);
}
float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
}
float fbm3(vec3 p) { return noise3(p) * 0.55 + noise3(p * 2.1 + 3.7) * 0.29 + noise3(p * 4.3 + 9.1) * 0.16; }
float segment(vec3 p, vec3 a, vec3 b) {
    vec3 pa = p - a, ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
/** Мягкое пятно радиуса r. */
float spot(vec3 p, vec3 c, float r) { vec3 d = (p - c) / r; return exp(-dot(d, d)); }
`;

/** Где растут волосы: 0 — кожа, 1 — волосистая часть. Та же формула — в lib/scalp.js. */
const SCALP = /* glsl */ `
float scalp(vec3 p) {
    float x = abs(p.x);
    float h = mix(3.05, 3.33, smoothstep(-0.36, -0.14, p.z));
    h = mix(h, 3.52, smoothstep(0.04, 0.2, p.z));
    h = mix(h, 3.665 + 0.03 * smoothstep(0.1, 0.2, x) - 0.05 * smoothstep(0.2, 0.28, x), smoothstep(0.16, 0.4, p.z));
    float ear = smoothstep(0.318, 0.33, x) * step(p.y, 3.47) * step(-0.12, p.z);
    return smoothstep(-0.028, 0.03, p.y - h) * (1.0 - ear);
}
`;
/**
 * Движение мышц. aFlex — чья это точка: бицепс, бедро, икра, грудь на вдохе
 * (lib/flex.js); uFlex — насколько каждая сейчас вздулась, uShake — судорога.
 */
export const FLEX_VERTEX = /* glsl */ `
attribute vec4 aFlex;
uniform vec4 uFlex;
uniform float uShake;
uniform float uTime;
vec3 flexed(vec3 p, vec3 n) {
    float shake = uShake * aFlex.z * sin(uTime * 55.0 + p.x * 9.0 + p.y * 5.0) * 0.016;
    return p + n * (dot(aFlex, uFlex) + shake);
}
`;

/**
 * Рассеяние под кожей: у красного света путь длиннее, поэтому он заходит за
 * границу тени дальше зелёного и синего. Ширина захода — в scatter.
 */
export function withScatter(fragment, scatter) {
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment
        .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );', `
    vec3 sss = ${scatter};
    vec3 wrapped = clamp( ( dot( geometryNormal, directLight.direction ) + sss ) / ( 1.0 + sss ), 0.0, 1.0 );
    reflectedLight.directDiffuse += wrapped * wrapped * ( 1.6 - 0.6 * wrapped ) * directLight.color * BRDF_Lambert( material.diffuseContribution );`);
    return fragment.replace('#include <lights_physical_pars_fragment>', chunk);
}

export function createSkinMaterial(uniforms, { clippingPlanes = null } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, ior: 1.4, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                ${FLEX_VERTEX}
                attribute float aSky;
                attribute float aThin;
                varying vec3 vP;
                varying vec3 vPn;
                varying float vSky;
                varying float vThin;`)
            .replace('#include <begin_vertex>', `vec3 transformed = flexed(position, normal);
                vP = position; vPn = normal; vSky = aSky; vThin = aThin;`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.36, 0.15, 0.09)')
            .replace('#include <common>', `#include <common>
                varying vec3 vP;
                varying vec3 vPn;
                varying float vSky;
                varying float vThin;
                uniform float uBurn;
                uniform float uHeat;
                uniform float uWrinkle;
                uniform float uScales;
                uniform float uWound;
                uniform float uScar;
                uniform float uTouch;
                uniform float uNumb;
                uniform float uTime;
                ${NOISE}
                ${SCALP}
                float skinWet = 0.0;
                float skinRough = 0.0;
                /** Рельеф кожи: поры, борозды, роговые пластины. */
                float relief(vec3 p, float near) {
                    float face = smoothstep(2.9, 3.0, p.y);
                    float h = noise3(p * 95.0) * 0.55 + noise3(p * vec3(170.0, 120.0, 170.0)) * 0.45 * near;
                    h *= mix(0.0011, 0.0008, face);
                    // Морщины: лоб, гусиные лапки, складки у рта, шея, костяшки
                    if (uWrinkle > 0.01) {
                        float x = abs(p.x);
                        float brow = smoothstep(3.5, 3.55, p.y) * smoothstep(3.7, 3.64, p.y) * smoothstep(0.24, 0.16, x) * step(0.3, p.z);
                        h -= uWrinkle * brow * 0.0036 * pow(0.5 + 0.5 * sin(p.y * 165.0 + sin(p.x * 14.0) * 1.4 + noise3(p * 9.0) * 3.0), 7.0);
                        vec2 e = vec2(x - 0.2, p.y - 3.365);
                        h -= uWrinkle * 0.0022 * pow(abs(sin(atan(e.y, e.x) * 6.0 + noise3(p * 30.0) * 1.2)), 8.0) * smoothstep(0.1, 0.03, length(e)) * step(0.0, e.x);
                        h -= uWrinkle * 0.006 * smoothstep(0.014, 0.0, segment(p, vec3(p.x < 0.0 ? -0.085 : 0.085, 3.17, 0.5), vec3(p.x < 0.0 ? -0.145 : 0.145, 3.02, 0.46)));
                        h -= uWrinkle * 0.003 * smoothstep(0.012, 0.0, segment(p, vec3(p.x < 0.0 ? -0.05 : 0.05, 3.315, 0.51), vec3(p.x < 0.0 ? -0.16 : 0.16, 3.295, 0.46)));
                        float neck = smoothstep(2.62, 2.7, p.y) * smoothstep(2.95, 2.86, p.y);
                        h -= uWrinkle * neck * 0.0035 * pow(0.5 + 0.5 * sin(p.y * 62.0 + p.x * 3.0 + noise3(p * 6.0) * 2.0), 9.0);
                        float hand = smoothstep(0.98, 1.03, x) * smoothstep(0.16, 0.08, p.y);
                        h -= uWrinkle * hand * 0.004 * pow(noise3(p * vec3(60.0, 26.0, 60.0)), 2.0);
                    }
                    return h;
                }
                /** Чешуя ихтиоза: пластины с приподнятыми краями. x — край, y — номер. */
                vec2 scales(vec3 p) {
                    vec3 q = p * 17.0 + (vec3(noise3(p * 4.0), noise3(p * 4.0 + 5.0), noise3(p * 4.0 + 9.0)) - 0.5) * 1.4;
                    vec3 cell = floor(q);
                    float a = 9.0, b = 9.0, id = 0.0;
                    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
                        vec3 c = cell + vec3(i, j, k);
                        float d = length(c + vec3(hash13(c), hash13(c + 7.0), hash13(c + 13.0)) - q);
                        if (d < a) { b = a; a = d; id = hash13(c + 3.0); } else if (d < b) b = d;
                    }
                    return vec2(b - a, id);
                }`)
            .replace('#include <color_fragment>', `
                vec3 P = vP;
                float X = abs(P.x);
                vec3 S = vec3(X, P.yz);
                float front = step(0.1, P.z);
                float near = smoothstep(0.012, 0.003, length(fwidth(P)));
                float big = fbm3(P * 2.6);
                float mid = fbm3(P * 11.0 + 4.0);

                // Загар: лицо, шея, предплечья и кисти темнее груди и ног
                float hand = smoothstep(0.98, 1.05, X) * smoothstep(0.2, 0.0, P.y);
                float tan1 = max(smoothstep(2.35, 2.75, P.y), smoothstep(0.86, 1.0, X) * smoothstep(1.7, 1.0, P.y));
                vec3 skin = mix(vec3(0.60, 0.345, 0.225), vec3(0.50, 0.265, 0.16), tan1 * 0.75);
                skin *= 0.9 + 0.2 * big;

                // Кровь у поверхности: щёки, нос, уши, костяшки, локти, колени, ступни
                float blood = 0.55 * spot(S, vec3(0.17, 3.2, 0.42), 0.1)
                    + 0.6 * spot(S, vec3(0.03, 3.19, 0.58), 0.06)
                    + 0.8 * smoothstep(0.32, 0.36, X) * step(3.0, P.y)
                    + 0.35 * spot(S, vec3(0.0, 2.95, 0.52), 0.08)
                    + 0.45 * spot(S, vec3(1.06, 1.24, -0.3), 0.16)
                    + 0.35 * spot(S, vec3(0.42, -1.46, 0.12), 0.2)
                    + 0.5 * hand * vThin
                    + 0.45 * smoothstep(-3.3, -3.6, P.y)
                    + 0.25 * smoothstep(0.55, 0.8, vThin);
                blood = clamp(blood * (0.7 + 0.6 * mid) + (mid - 0.5) * 0.24, 0.0, 1.0);
                skin = mix(skin, skin * vec3(1.12, 0.62, 0.58), blood * 0.7);
                // Желтизна там, где кожа толще; синева вен на предплечье и кисти
                float vein = 1.0 - smoothstep(0.0, 0.055, abs(noise3(vec3(P.x * 7.0, P.y * 2.6, P.z * 7.0) + 2.0) - 0.5));
                vein *= smoothstep(0.86, 1.0, X) * smoothstep(1.3, 0.9, P.y) * smoothstep(-0.35, -0.1, P.y);
                skin = mix(skin, skin * vec3(0.74, 0.9, 0.98), vein * 0.4);

                // Соски, губы, веки
                float areola = smoothstep(0.052, 0.036, length((S - vec3(0.373, 1.972, 0.36)) * vec3(1.0, 1.0, 0.35)) + (mid - 0.5) * 0.02);
                skin = mix(skin, vec3(0.33, 0.135, 0.095), areola * 0.8 * front);
                vec2 m = vec2(X, P.y - ${FACE.mouth.toFixed(3)});
                float lipW = smoothstep(0.128, 0.1, X);
                float upper = 0.036 * (1.0 - pow(X / 0.125, 2.0)) + 0.006 * smoothstep(0.0, 0.022, X) * smoothstep(0.06, 0.03, X);
                float lower = 0.052 * (1.0 - pow(X / 0.118, 2.0));
                float lips = lipW * smoothstep(upper + 0.004, upper - 0.004, m.y) * smoothstep(-lower - 0.005, -lower + 0.005, m.y) * step(0.36, P.z);
                skin = mix(skin, vec3(0.40, 0.18, 0.14) * (0.82 + 0.36 * noise3(P * vec3(140.0, 24.0, 40.0))), lips * 0.58);
                float lid = smoothstep(0.1, 0.055, length((S - vec3(0.13, 3.37, 0.47)) * vec3(0.9, 1.35, 1.0)));
                skin = mix(skin, skin * vec3(0.80, 0.70, 0.72), lid * 0.55);

                // Родинки и веснушки: редкие, разного размера
                vec3 mc = floor(P * 7.0);
                vec3 mp = fract(P * 7.0) - 0.5 - (vec3(hash13(mc), hash13(mc + 5.0), hash13(mc + 9.0)) - 0.5) * 0.7;
                float mole = step(0.93, hash13(mc + 21.0)) * smoothstep(0.075, 0.04, length(mp) * (1.2 + hash13(mc + 2.0)));
                skin = mix(skin, vec3(0.13, 0.06, 0.04), mole * 0.75);

                // Щетина и тень корней волос
                float beard = smoothstep(3.13, 3.06, P.y) * smoothstep(2.72, 2.86, P.y) * smoothstep(0.02, 0.2, P.z) * (1.0 - lips);
                beard = max(beard, smoothstep(0.16, 0.12, X) * smoothstep(3.065, 3.075, P.y) * smoothstep(3.135, 3.115, P.y) * step(0.4, P.z));
                beard = max(beard, smoothstep(0.24, 0.27, X) * smoothstep(3.36, 3.3, P.y) * smoothstep(2.95, 3.05, P.y) * smoothstep(0.03, 0.08, P.z) * smoothstep(0.27, 0.18, P.z));
                vec3 bc3 = P * 250.0;
                float dots = mix(0.5, 0.28 + 0.9 * smoothstep(0.42, 0.2, length(fract(bc3) - 0.5)) * step(0.35, hash13(floor(bc3))), smoothstep(0.006, 0.0025, length(fwidth(P))));
                skin = mix(skin, vec3(0.10, 0.075, 0.07), beard * dots * 0.36);
                float roots = scalp(P);
                skin = mix(skin, vec3(0.055, 0.04, 0.034), roots * 0.86);

                // Брови: волоски наклонены к виску, к концам редеют
                float bt = clamp((X - 0.035) / 0.2, 0.0, 1.0);
                float bc = ${FACE.brow.toFixed(3)} + 0.03 * sin(bt * 2.2) - 0.018 * bt;
                float bw = mix(0.021, 0.008, bt * bt);
                float bd = (P.y - bc) / bw;
                float lean = (X * 0.8 - (P.y - bc) * mix(0.5, 1.7, bt));
                float strand = noise3(vec3(lean * 520.0, bt * 14.0, 1.0)) * 0.65 + noise3(vec3(lean * 900.0 + bd * 3.0, bt * 30.0, 4.0)) * 0.35;
                float brow = smoothstep(1.3, 0.2, abs(bd) + (strand - 0.5) * 1.1) * smoothstep(-0.02, 0.22, bt + (strand - 0.5) * 0.12) * smoothstep(1.02, 0.7, bt) * step(0.2, P.z);
                skin = mix(skin, vec3(0.062, 0.042, 0.033), brow * mix(0.66, 0.42 + 0.5 * smoothstep(0.32, 0.6, strand), near));

                // ── Факторы ──
                // Солнечный ожог: плечи, лицо, грудь; под шортами кожа цела
                float sunlit = smoothstep(0.9, 2.3, P.y) * (0.55 + 0.45 * smoothstep(-0.3, 0.3, P.z)) * (1.0 - roots);
                float burn = uBurn * sunlit * (0.72 + 0.4 * mid);
                skin = mix(skin, vec3(0.62, 0.115, 0.075), clamp(burn, 0.0, 1.0) * 0.82);
                float peel = smoothstep(0.62, 0.7, fbm3(P * 9.0 + 11.0)) * smoothstep(1.9, 2.4, P.y) * uBurn;
                skin = mix(skin, vec3(0.78, 0.5, 0.4), peel * 0.55);

                // Перегрев: лицо и грудь наливаются кровью, кожа мокрая
                skin = mix(skin, skin * vec3(1.2, 0.62, 0.55), uHeat * (0.35 + 0.45 * smoothstep(1.4, 2.8, P.y)));
                skinWet = uHeat;
                // Онемение: кисти бледнеют и синеют
                float cold = uNumb * smoothstep(0.7, -0.1, P.y) * smoothstep(0.9, 1.0, X);
                skin = mix(skin, vec3(0.46, 0.43, 0.52), cold * 0.75);

                // Возраст: пигментные пятна и потерянный румянец
                float age = smoothstep(0.66, 0.84, noise3(P * 24.0 + 3.0)) * smoothstep(0.4, 0.65, noise3(P * 6.0));
                skin = mix(skin, skin * vec3(0.62, 0.52, 0.45), age * uWrinkle * 0.7 * tan1);
                skin = mix(skin, vec3(dot(skin, vec3(0.3, 0.5, 0.2))) * vec3(1.12, 0.98, 0.88), uWrinkle * 0.22);

                vec2 plate = vec2(1.0, 0.0);
                if (uScales > 0.01) {
                    plate = scales(P);
                    float gap = smoothstep(0.1, 0.02, plate.x);
                    vec3 horn = mix(vec3(0.34, 0.235, 0.165), vec3(0.21, 0.145, 0.105), plate.y);
                    horn = mix(horn, vec3(0.62, 0.52, 0.43), smoothstep(0.26, 0.1, plate.x) * 0.5);
                    skin = mix(skin, mix(horn, vec3(0.36, 0.17, 0.12), gap * 0.7), uScales * 0.9);
                }

                // Рана на левом предплечье: затягивается от концов к середине
                vec3 wa = vec3(1.108, 0.9, -0.022);
                vec3 wb = vec3(1.125, 0.62, 0.002);
                float wob = (noise3(P * 26.0) - 0.5) * 0.02 + (noise3(P * 90.0) - 0.5) * 0.007;
                float wd = segment(P, mix(wa, wb, 0.5 - 0.5 * uWound), mix(wa, wb, 0.5 + 0.5 * uWound)) + wob;
                float open = step(0.02, uWound);
                skin = mix(skin, skin * vec3(1.15, 0.5, 0.48), smoothstep(0.085, 0.015, wd) * 0.6 * open);
                float cut = smoothstep(0.017, 0.008, wd) * open;
                // Края подсохли корочкой, в глубине — живая ткань
                skin = mix(skin, vec3(0.16, 0.03, 0.02), smoothstep(0.026, 0.016, wd) * open * 0.85);
                skin = mix(skin, mix(vec3(0.24, 0.012, 0.012), vec3(0.42, 0.05, 0.04), noise3(P * 60.0)), cut);
                float scar = smoothstep(0.036, 0.02, segment(P, wa, wb) + wob) * uScar;
                skin = mix(skin, vec3(0.66, 0.4, 0.34), scar);
                skinRough = cut * -0.25 + scar * -0.12;

                diffuseColor.rgb = skin * mix(vec3(0.62, 0.5, 0.48), vec3(1.0), smoothstep(0.0, 0.55, vSky));`)
            .replace('#include <roughnessmap_fragment>', `
                // Кожный жир: лоб, нос и плечи блестят, ладони и голени — нет
                float oil = 0.5 * spot(S, vec3(0.0, 3.55, 0.45), 0.16) + 0.6 * spot(S, vec3(0.0, 3.22, 0.56), 0.07) + 0.35 * smoothstep(2.2, 2.45, P.y);
                float roughnessFactor = 0.56 - 0.17 * clamp(oil, 0.0, 1.0) + (mid - 0.5) * 0.12 + skinRough - lips * 0.12;
                roughnessFactor = mix(roughnessFactor, 0.86, roots * 0.8);
                // Пот: плёнка и отдельные капли
                float bead = smoothstep(0.62, 0.7, noise3(P * 46.0)) * near;
                roughnessFactor = mix(roughnessFactor, mix(0.3, 0.1, bead), skinWet * (0.55 + 0.45 * mid));
                roughnessFactor = mix(roughnessFactor, 0.72, uScales);`)
            .replace('#include <normal_fragment_maps>', `
                {
                    float e = max(0.0035, length(fwidth(P)) * 0.6);
                    vec3 n0 = normalize(vPn);
                    vec3 t = normalize(cross(n0, abs(n0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
                    vec3 b = cross(n0, t);
                    float fade = smoothstep(0.03, 0.008, length(fwidth(P)));
                    if (fade > 0.01) {
                        float h0 = relief(P, near);
                        vec2 g = vec2(relief(P + t * e, near) - h0, relief(P + b * e, near) - h0) / e;
                        if (uScales > 0.01) {
                            float s0 = smoothstep(0.0, 0.2, plate.x);
                            g += vec2(smoothstep(0.0, 0.2, scales(P + t * 0.006).x) - s0, smoothstep(0.0, 0.2, scales(P + b * 0.006).x) - s0) * uScales * 0.6;
                        }
                        g += vec2(bead) * 0.0;
                        vec3 bump = (t * g.x + b * g.y) * fade;
                        normal = normalize(normal - normalize(normalMatrix3 * vec3(1e-6)) * 0.0 - mat3(viewMatrix) * mat3(uModel) * bump);
                    }
                }`)
            .replace('#include <emissivemap_fragment>', `
                // Рецепторы касания: вспышки под кожей ладоней и пальцев
                vec3 rc = floor(P * 40.0);
                float receptor = step(0.8, hash13(rc)) * smoothstep(0.42, 0.1, length(fract(P * 40.0) - 0.5)) * hand;
                float wave = 0.5 + 0.5 * sin(uTime * 3.0 - P.y * 14.0 + hash13(rc + 3.0) * 2.0);
                totalEmissiveRadiance += vec3(1.0, 0.45, 0.32) * receptor * wave * wave * uTouch * 0.9;`)
            .replace('#include <aomap_fragment>', `
                {
                    // Складки не видят неба, и отражённый там свет сам телесный
                    vec3 sky = pow(vec3(clamp(vSky * 1.12, 0.0, 1.0)), vec3(0.85, 1.15, 1.25));
                    reflectedLight.indirectDiffuse *= sky;
                    reflectedLight.indirectSpecular *= vSky * vSky;
                    reflectedLight.directSpecular *= smoothstep(0.1, 0.6, vSky);
                    // Просвет тонких мест: контровой свет выходит с другой стороны красным
                    vec3 V = normalize(vViewPosition);
                    float through = 0.0;
                    #if NUM_DIR_LIGHTS > 0
                    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
                        through += pow(clamp(dot(V, -normalize(directionalLights[i].direction + normal * 0.35)), 0.0, 1.0), 2.0) * dot(directionalLights[i].color, vec3(0.33));
                    }
                    #endif
                    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.2, 0.1) * through * smoothstep(0.45, 0.95, vThin) * 0.35;
                    // Пушок: мягкая светлая кайма по силуэту
                    float rim = pow(1.0 - clamp(dot(normal, V), 0.0, 1.0), 3.0);
                    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.82, 0.7) * rim * 0.12;
                }`)
            .replace('normalize(normal - normalize(normalMatrix3 * vec3(1e-6)) * 0.0 - mat3(viewMatrix) * mat3(uModel) * bump)', 'normalize(normal - mat3(viewMatrix) * bump)')
            .replace('                        g += vec2(bead) * 0.0;\n', '');
    };
    material.customProgramCacheKey = () => 'human-skin';
    return material;
}

/** Глаз: белок с сосудами, радужка с волокнами, зрачок, влажный блик роговицы. */
/** uCloud — помутнение: слепой глаз белёсый, без зрачка и живого блика. */
export function createEyeMaterial(uniforms = { uCloud: { value: 0 } }, { clippingPlanes = null } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vE;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = normalize(position);');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vE; uniform float uCloud;\n${NOISE}`)
            .replace('#include <color_fragment>', `
                float r = length(vE.xy) / 0.47;
                if (vE.z < 0.0) r = 9.0;
                float a = atan(vE.y, vE.x);
                float vessels = smoothstep(0.06, 0.0, abs(noise3(vec3(a * 5.0, r * 2.0, 3.0)) - 0.5)) * smoothstep(1.2, 2.0, r);
                vec3 white = mix(vec3(0.62, 0.55, 0.5), vec3(0.6, 0.3, 0.26), vessels * 0.35);
                float fibre = noise3(vec3(a * 26.0, r * 3.0, 1.0)) * 0.6 + noise3(vec3(a * 60.0, r * 6.0, 8.0)) * 0.4;
                vec3 iris = mix(vec3(0.055, 0.026, 0.012), vec3(0.2, 0.1, 0.04), fibre);
                iris = mix(iris, vec3(0.28, 0.16, 0.06), smoothstep(0.62, 0.42, r) * 0.55);
                iris *= 1.0 - 0.8 * smoothstep(0.78, 1.0, r);
                iris = mix(iris, vec3(0.004), smoothstep(0.42, 0.37, r));
                // Мутнеет середина, ободок радужки остаётся тёмным
                iris = mix(iris, vec3(0.42, 0.50, 0.58) * (0.8 + 0.4 * fibre), uCloud * mix(0.9, 0.25, smoothstep(0.6, 0.95, r)));
                diffuseColor.rgb = mix(iris, white, smoothstep(0.95, 1.05, r));
                // Тень верхнего века и ресниц
                diffuseColor.rgb *= mix(0.32, 1.0, smoothstep(0.42, -0.1, vE.y)) * mix(0.55, 1.0, smoothstep(0.95, 0.6, abs(vE.x)));`)
            .replace('#include <clearcoat_normal_fragment_maps>', `
                {
                    // Роговица выпуклее белка: блик на ней ярче и меньше
                    float bulge = smoothstep(0.55, 0.0, length(vE.xy)) * step(0.0, vE.z);
                    clearcoatNormal = normalize(mix(clearcoatNormal, clearcoatNormal + vec3(vE.xy, 0.0) * 0.6, bulge));
                }`);
    };
    material.customProgramCacheKey = () => 'human-eye';
    return material;
}

/** Ресницы: полоски сетки, вдоль которых прорисованы отдельные волоски. */
export function createLashMaterial({ clippingPlanes = null } = {}) {
    const material = new THREE.MeshStandardMaterial({ color: '#17100d', roughness: 0.6, side: THREE.DoubleSide, clippingPlanes, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vP;\n${NOISE}`)
            .replace('#include <alphamap_fragment>', `
                vec3 c = vec3(${FACE.eye.join(', ')});
                vec3 q = vec3(abs(vP.x), vP.yz) - c;
                float out1 = (length(q) - ${FACE.eyeR.toFixed(4)}) / 0.045;
                float n = noise3(vec3((q.x + q.x * out1 * 0.25) * 640.0, 2.0, q.y > 0.0 ? 1.0 : 5.0));
                diffuseColor.a *= smoothstep(out1 * 0.5 + 0.28, out1 * 0.5 + 0.5, n) * (q.y > 0.0 ? 0.85 : 0.22) * smoothstep(1.35, 0.6, out1);`);
    };
    material.customProgramCacheKey = () => 'human-lash';
    return material;
}

/**
 * Короткая стрижка слоями: одна и та же кожа головы рисуется несколько раз,
 * каждый раз чуть дальше от черепа, и от каждого волоска остаётся точка.
 */
export function createHairMaterial(layers, { clippingPlanes = null, crisp = false } = {}) {
    // crisp — кадр без сглаживания: доли пикселя нарисовать нечем, край режется
    const material = new THREE.MeshStandardMaterial({ color: '#1c1411', roughness: 0.62, alphaToCoverage: !crisp, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                varying vec3 vP;
                varying vec2 vCard;
                varying float vLayer;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vLayer = (float(gl_InstanceID) + 1.0) / ${layers.toFixed(1)};
                vP = position; vCard = uv;
                // Волосы лежат: чем длиннее, тем сильнее клонятся вниз и назад
                vec3 comb = normalize(vec3(position.x * 0.3, -0.75, -0.6));
                comb -= normal * dot(comb, normal);
                float grow = 0.036 * smoothstep(3.25, 3.75, position.y) + 0.014;
                transformed += (normal * vLayer + comb * vLayer * vLayer * 0.55) * grow;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                varying vec3 vP;
                varying vec2 vCard;
                varying float vLayer;
                ${NOISE}
                ${SCALP}`)
            .replace('#include <alphatest_fragment>', `
                vec2 g = vCard * 900.0;
                vec2 id = floor(g);
                vec2 h = hash22(id);
                float d = length(fract(g) - 0.5 - (h - 0.5) * 0.5);
                float far = smoothstep(0.5, 1.6, length(fwidth(g)));
                float width = 0.52 * (1.0 - vLayer * 0.72) * scalp(vP);
                float lock = 0.75 + 0.5 * noise3(vP * 20.0);
                // Вдали отдельных волосков не видно: слои редеют рябью, а не точками
                float cover = mix(width - d, scalp(vP) * lock - vLayer - 0.12 + (h.x - 0.5) * 0.5, far);
                if (h.y * lock < vLayer * 0.55) discard;
                // Доля пикселя, занятая волоском: сглаживание рисует край, а не лесенку
                diffuseColor.a = clamp(cover / max(fwidth(cover), 0.12) + 0.5, 0.0, 1.0);
                if (diffuseColor.a < ${crisp ? '0.5' : '0.04'}) discard;
                diffuseColor.rgb *= (0.35 + 0.9 * vLayer) * (0.75 + 0.5 * h.x);`);
    };
    material.customProgramCacheKey = () => `human-hair-${layers}-${crisp}`;
    return material;
}

/** Спортивные шорты: трикотаж с поясом и строчкой по краю; край режет шейдер. */
export const SHORTS = { waist: 0.62, hem: -0.36 };
export function createShortsMaterial({ clippingPlanes = null } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#23272e', roughness: 0.86, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#5a6472'), side: THREE.DoubleSide, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vP;\nvarying vec3 vPn;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vPn = normal;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vP;\nvarying vec3 vPn;\n${NOISE}`)
            .replace('#include <color_fragment>', `
                float waist = ${SHORTS.waist.toFixed(3)} - 0.05 * smoothstep(-0.1, 0.4, vP.z);
                float hem = ${SHORTS.hem.toFixed(3)} + 0.07 * smoothstep(0.35, 0.75, abs(vP.x));
                if (vP.y > waist || vP.y < hem) discard;
                float ang = atan(vP.x, vP.z);
                float knit = 0.5 + 0.5 * sin(vP.y * 420.0) * sin(ang * 260.0);
                float belt = smoothstep(waist - 0.098, waist - 0.09, vP.y);
                float cuff = smoothstep(hem + 0.05, hem + 0.044, vP.y);
                float seam = smoothstep(0.008, 0.002, abs(vP.y - waist + 0.095)) + smoothstep(0.007, 0.002, abs(vP.y - hem - 0.047));
                float side = smoothstep(0.02, 0.0, abs(vP.z - 0.02)) * step(0.25, abs(vP.x)) * (1.0 - belt);
                diffuseColor.rgb *= 0.82 + 0.25 * knit + 0.18 * (noise3(vP * 5.0) - 0.5);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.05, 0.06) * (0.8 + 0.4 * step(0.5, fract(ang * 70.0))), belt);
                diffuseColor.rgb *= 1.0 - 0.45 * clamp(seam, 0.0, 1.0) - side * 0.35;
                float cloth = noise3(vec3(vP.x * 5.0, vP.y * 9.0 - abs(vP.x) * 6.0, vP.z * 5.0));`)
            .replace('#include <normal_fragment_maps>', `
                {
                    // Мелкие складки у паха и на бёдрах
                    vec3 e = vec3(0.02, 0.0, 0.0);
                    #define FOLD(p) noise3(vec3((p).x * 5.0, (p).y * 9.0 - abs((p).x) * 6.0, (p).z * 5.0))
                    vec3 g = vec3(FOLD(vP + e.xyy), FOLD(vP + e.yxy), FOLD(vP + e.yyx)) - cloth;
                    g -= vPn * dot(g, vPn);
                    normal = normalize(normal - mat3(viewMatrix) * g * 1.6 * (1.0 - belt) * (gl_FrontFacing ? 1.0 : -1.0));
                }`);
    };
    material.customProgramCacheKey = () => 'human-shorts';
    return material;
}
