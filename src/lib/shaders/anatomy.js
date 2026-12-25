import * as THREE from 'three';
import { PARTS, TISSUES, TISSUE_NAMES } from '../../data/tissues';
import { FLEX_VERTEX, NOISE, withScatter } from './human';

/**
 * Материалы того, что под кожей: мышцы, кости, органы, нервы и сосуды.
 *
 * Органы рисует один материал на все ткани: у каждой вершины записан номер
 * ткани (aTissue), а цвет, влажность и рисунок поверхности берутся по нему из
 * таблицы. Поэтому три десятка органов — это один вызов отрисовки.
 */

const colors = (list) => list.map((c) => new THREE.Color(c));
/** Затенение впадин, запечённое в вершинах: отражённый там свет сам тканевый. */
export const SKY_AO = (tint) => /* glsl */ `
    {
        vec3 sky = pow(vec3(clamp(vSky * 1.15, 0.0, 1.0)), ${tint});
        reflectedLight.indirectDiffuse *= sky;
        reflectedLight.indirectSpecular *= vSky * vSky;
        reflectedLight.directSpecular *= smoothstep(0.08, 0.5, vSky);
        #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect *= smoothstep(0.08, 0.5, vSky);
            clearcoatSpecularIndirect *= vSky * vSky;
        #endif
    }`;
/**
 * Наклоняет нормаль по уклону функции рельефа H(p), заданной в осях фигуры.
 * В экран уклон переводит матрица нормалей самого объекта: её даёт three, и
 * рельеф верен при любом повороте и масштабе. Материалу нужен TURN.
 */
export const BUMP = (height, fade) => /* glsl */ `
    {
        float px = length(fwidth(vP));
        float fade = smoothstep(${fade[1]}, ${fade[0]}, px);
        if (fade > 0.01) {
            float e = max(0.003, px * 0.7);
            vec3 n0 = normalize(vPn);
            vec3 t = normalize(cross(n0, abs(n0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
            vec3 b = cross(n0, t);
            float h0 = ${height}(vP);
            vec3 bump = (t * (${height}(vP + t * e) - h0) + b * (${height}(vP + b * e) - h0)) / e * fade;
            normal = normalize(normal - normalMatrix * bump / length(normalMatrix[0]));
        }
    }`;

/** Матрица нормалей в шейдере точки: three заполняет её для каждого объекта. */
export const TURN = 'uniform mat3 normalMatrix;';

// ─── Мышцы ──────────────────────────────────────────────────────────────────

/**
 * Цвет, сухожилия и волокна запечены в карту (scripts/build-muscles.mjs),
 * нормали — в осях фигуры. Шейдер добавляет влажность, просвет под фасцией и
 * состояния: окостенение, судорогу, усталость.
 */
export function createMuscleMaterial(uniforms, { map, normalMap, clippingPlanes = null }) {
    const material = new THREE.MeshPhysicalMaterial({ map, normalMap, normalMapType: THREE.ObjectSpaceNormalMap, roughness: 0.52, clearcoat: 0.42, clearcoatRoughness: 0.3, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                ${FLEX_VERTEX}
                attribute float aSky;
                varying vec3 vP; varying float vSky; varying vec4 vFlex;
                uniform float uWaste;`)
            // Атрофия: мышцы опадают, фасция между ними остаётся на месте
            .replace('#include <begin_vertex>', 'vec3 transformed = flexed(position, normal) - normal * uWaste * 0.03 * aSky; vP = position; vSky = aSky; vFlex = aFlex;');
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.3, 0.1, 0.08)')
            .replace('#include <common>', `#include <common>
                varying vec3 vP; varying float vSky; varying vec4 vFlex;
                uniform float uOssify; uniform float uCramp; uniform float uFatigue; uniform float uPower; uniform float uTime;
                uniform float uWaste; uniform float uTight; uniform float uLimp;
                ${NOISE}
                float bone = 0.0;`)
            .replace('#include <map_fragment>', `#include <map_fragment>
                {
                    vec3 c = diffuseColor.rgb;
                    float meat = smoothstep(0.02, 0.12, c.r - c.g);
                    float wide = fbm3(vP * 4.0);
                    c *= 0.84 + 0.34 * wide;
                    // Работающая мышца полнокровна, уставшая — тусклая и бледная
                    c = mix(c, c * vec3(1.16, 0.9, 0.88), uPower * meat * (0.35 + 0.65 * max(vFlex.x, vFlex.y)));
                    c = mix(c, vec3(dot(c, vec3(0.45, 0.4, 0.15))) * vec3(1.18, 0.92, 0.88), uFatigue * 0.72);
                    // Судорога: икра белеет от натуги и наливается по краям
                    float knot = uCramp * vFlex.z;
                    float strain = noise3(vec3(vP.x * 60.0, vP.y * 9.0, vP.z * 60.0));
                    c = mix(c, mix(vec3(0.62, 0.10, 0.16), vec3(0.90, 0.62, 0.52), strain), clamp(knot * 2.4, 0.0, 1.0) * (0.72 + 0.2 * sin(uTime * 9.0)));
                    // Атрофия: мяса мало, просвечивают фасция и жир
                    c = mix(c, vec3(0.60, 0.40, 0.29) * (0.7 + 0.5 * strain), uWaste * meat * (0.42 + 0.3 * smoothstep(0.4, 0.7, wide)));
                    // Контрактура: бедро прорастает жёсткими белыми тяжами
                    float cord = smoothstep(0.42, 0.62, noise3(vec3(vP.x * 26.0, vP.y * 2.4, vP.z * 26.0)));
                    c = mix(c, vec3(0.74, 0.63, 0.50) * (0.8 + 0.3 * strain), uTight * clamp(vFlex.y * 1.6, 0.0, 1.0) * cord * 0.92);
                    // Паралич: без нервного тонуса руки и ноги синеют и гаснут
                    float limbs = max(smoothstep(0.62, 0.8, abs(vP.x)), smoothstep(0.35, -0.1, vP.y));
                    c = mix(c, vec3(dot(c, vec3(0.5, 0.35, 0.15))) * vec3(0.72, 0.70, 0.98), uLimp * limbs * 0.85);
                    // Окостенение ползёт пятнами: где порог пройден — кость
                    float front = fbm3(vP * 3.1 + 7.0) + 0.12 * (noise3(vP * 24.0) - 0.5);
                    bone = smoothstep(front - 0.03, front + 0.05, uOssify * 0.78);
                    float pit = smoothstep(0.62, 0.8, noise3(vP * 34.0));
                    c = mix(c, vec3(0.70, 0.60, 0.44) * (0.72 + 0.4 * noise3(vP * 12.0)) * (1.0 - 0.45 * pit), bone);
                    diffuseColor.rgb = c * mix(vec3(0.6, 0.42, 0.4), vec3(1.0), smoothstep(0.0, 0.5, vSky));
                }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.42 + 0.22 * noise3(vP * 16.0), 0.78, bone);')
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - bone * 0.9;')
            .replace('#include <aomap_fragment>', SKY_AO('vec3(0.85, 1.3, 1.35)'));
    };
    material.customProgramCacheKey = () => 'anatomy-muscle';
    return material;
}

// ─── Кости ──────────────────────────────────────────────────────────────────

/** Сколиоз: грудная клетка и позвоночник уходят S-образной дугой; руки и ноги — нет. */
const SCOLIOSIS = /* glsl */ `
uniform float uScoliosis;
vec3 bent(vec3 p) {
    float t = clamp((p.y - 0.66) / 2.5, 0.0, 1.0);
    float w = 1.0 - smoothstep(0.42, 0.86, abs(p.x));
    p.x += sin(t * 6.2831853) * 0.13 * uScoliosis * w;
    p.y -= p.x * cos(t * 6.2831853) * 0.2 * uScoliosis * w * step(0.001, t) * step(t, 0.999);
    return p;
}
`;

/**
 * kind: bone | cartilage | tooth. Швы черепа, поры, желтизна во впадинах —
 * рисунок; окно в бедре и плече показывает красный костный мозг.
 */
export function createBoneMaterial(uniforms, { kind = 'bone', joints = [], clippingPlanes = null } = {}) {
    const tooth = kind === 'tooth'; const gristle = kind === 'cartilage';
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.6, clearcoat: tooth ? 0.8 : (gristle ? 0.5 : 0), clearcoatRoughness: 0.18, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, { uJoints: { value: joints.map((p) => new THREE.Vector3(...p)) } });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aSky; ${tooth ? 'attribute float aTooth;' : ''}
                varying vec3 vP; varying vec3 vPn; varying float vSky;
                ${SCOLIOSIS}
                uniform float uFall; uniform float uFallTime;`)
            .replace('#include <begin_vertex>', `vec3 transformed = bent(position);
                vP = position; vPn = normal; vSky = aSky;
                ${tooth ? `
                // Зубы выпадают по одному: у каждого своя задержка, дальше — свободное падение
                float late = max(0.0, uFallTime - fract(aTooth * 0.618) * 2.6 - 0.3);
                float drop = min(3.4 * late * late, 6.78);
                transformed.y -= drop * uFall;
                transformed.z += min(drop, 1.0) * 0.32 * uFall;
                transformed.x += (fract(aTooth * 7.13) - 0.5) * min(drop, 1.2) * 0.5 * uFall;` : ''}`);
        shader.fragmentShader = withScatter(shader.fragmentShader, gristle ? 'vec3(0.25, 0.24, 0.24)' : 'vec3(0.16, 0.1, 0.06)')
            .replace('#include <common>', `#include <common>
                varying vec3 vP; varying vec3 vPn; varying float vSky;
                uniform float uBrittle; uniform float uArthritis; uniform float uAnemia; uniform float uTime; ${TURN}
                ${joints.length ? `uniform vec3 uJoints[${joints.length}];` : ''}
                ${NOISE}
                float inflamed(vec3 p) {
                    float r = 0.0;
                    ${joints.length ? `vec3 q = vec3(abs(p.x), p.yz);
                    for (int i = 0; i < ${joints.length}; i++) { float d = length(q - uJoints[i]); r = max(r, smoothstep(i < 6 ? 0.24 : 0.085, 0.02, d)); }` : ''}
                    return r;
                }
                /** Окно в кортикальном слое: 1 — внутри, виден костный мозг. */
                float window(vec3 p, float grow) {
                    ${kind === 'bone' ? `
                    float x = abs(p.x);
                    float wob = (noise3(p * 14.0) - 0.5) * 0.05;
                    float femur = step(x, 0.7) * smoothstep(-0.22, -0.3, p.y + wob) * smoothstep(-1.12, -1.04, p.y + wob);
                    float humerus = step(0.7, x) * smoothstep(1.98, 1.9, p.y + wob) * smoothstep(1.5, 1.58, p.y + wob);
                    float face = smoothstep(0.42 - grow, 0.5 - grow, vPn.z + wob);
                    return max(femur, humerus) * face;` : 'return 0.0;'}
                }
                float relief(vec3 p) {
                    float grain = noise3(p * vec3(90.0, 22.0, 90.0)) * 0.6 + noise3(p * 130.0) * 0.4;
                    // Поры: шум сдвинут другим шумом, иначе вблизи видна его решётка
                    float pore = smoothstep(0.62, 0.95, noise3(p * 105.0 + 2.6 * noise3(p * 37.0)));
                    float h = grain * 0.0010 - pore * 0.0007 + noise3(p * 17.0) * 0.004;
                    h -= uBrittle * 0.012 * smoothstep(0.42, 0.7, noise3(p * 42.0));
                    h += uArthritis * inflamed(p) * 0.011 * noise3(p * 36.0);
                    ${tooth ? 'h = noise3(p * vec3(60.0, 18.0, 60.0)) * 0.0012;' : ''}${gristle ? 'h = noise3(p * 40.0) * 0.0016;' : ''}
                    ${kind === 'bone' ? 'float w = window(p, 0.0); h = mix(h, noise3(p * 60.0) * 0.012 + noise3(p * 120.0) * 0.006, w);' : ''}
                    return h;
                }
                float marrow = 0.0; float sore = 0.0;`)
            .replace('#include <color_fragment>', `
                vec3 P = vP; float big = fbm3(P * 3.0);
                vec3 c = ${tooth ? 'mix(vec3(0.80, 0.74, 0.60), vec3(0.72, 0.60, 0.40), smoothstep(0.03, 0.075, abs(P.y - 3.06)))' : (gristle ? 'vec3(0.62, 0.68, 0.70) * (0.88 + 0.24 * big)' : 'mix(vec3(0.70, 0.60, 0.45), vec3(0.78, 0.70, 0.56), big)')};
                ${kind === 'bone' ? `
                // Старая слоновая желтизна во впадинах, жирные пятна у суставных концов
                c = mix(c, vec3(0.50, 0.36, 0.21), smoothstep(0.62, 0.2, vSky) * 0.75);
                c *= 0.94 + 0.12 * noise3(P * vec3(60.0, 9.0, 60.0));
                c = mix(c, c * vec3(0.93, 0.78, 0.62), smoothstep(0.5, 0.8, fbm3(P * 4.0 + 3.0)) * 0.4);
                c *= 1.0 - 0.1 * smoothstep(0.74, 0.86, noise3(P * 95.0));
                // Швы черепа: венечный, стреловидный, ламбдовидный
                if (P.y > 3.36 && abs(P.x) < 0.3) {
                    float zig = (noise3(P * 60.0) - 0.5) * 0.034 + (noise3(P * 130.0) - 0.5) * 0.016;
                    float s1 = abs(P.z - 0.12 + (P.y - 3.6) * 0.12 + zig) + step(P.y, 3.46);
                    float s2 = abs(P.x + zig) + step(0.12, P.z) + step(P.z, -0.16);
                    float s3 = abs(P.z + 0.16 - (3.72 - P.y) * 0.25 - abs(P.x) * 0.3 + zig) + step(-0.02, P.z);
                    c = mix(c, vec3(0.34, 0.22, 0.12), smoothstep(0.0055, 0.0015, min(s1, min(s2, s3))) * 0.85);
                }
                // Костный мозг в окне: губка из перекладин и красной ткани
                marrow = window(P, 0.0);
                float rim = window(P, 0.13) - marrow;
                float web = noise3(P * 46.0) * 0.6 + noise3(P * 95.0) * 0.4;
                vec3 red = mix(vec3(0.20, 0.008, 0.012), vec3(0.50, 0.04, 0.035), smoothstep(0.3, 0.6, web));
                red = mix(red, vec3(0.62, 0.40, 0.30), smoothstep(0.56, 0.68, web) * 0.4);
                vec3 pale = mix(vec3(0.62, 0.48, 0.34), vec3(0.74, 0.62, 0.44), web);
                // У стенок окна темнее: мозг лежит в глубине канала
                float well = mix(0.28, 1.0, window(P, -0.2));
                c = mix(c, mix(red, pale, uAnemia) * well, marrow);
                c = mix(c, vec3(0.52, 0.42, 0.29), clamp(rim, 0.0, 1.0) * 0.7);
                // Хрупкость: кость сереет и изъедена порами
                float hole = smoothstep(0.5, 0.66, noise3(P * 42.0)) * (1.0 - marrow);
                c = mix(c, vec3(dot(c, vec3(0.33))) * vec3(1.0, 0.97, 0.9), uBrittle * 0.6);
                c = mix(c, vec3(0.13, 0.09, 0.06), uBrittle * hole * 0.85);` : ''}
                sore = uArthritis * inflamed(P);
                c = mix(c, vec3(0.62, 0.07, 0.04) * (0.75 + 0.5 * noise3(P * 26.0)), sore * 0.85);
                diffuseColor.rgb = c * mix(vec3(0.62, 0.5, 0.4), vec3(1.0), smoothstep(0.0, 0.5, vSky));`)
            .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${tooth ? '0.28' : (gristle ? '0.38' : 'mix(0.5 + 0.25 * noise3(vP * 20.0), 0.3, marrow)')};`)
            .replace('#include <normal_fragment_maps>', BUMP('relief', ['0.006', '0.03']))
            .replace('#include <emissivemap_fragment>', `
                totalEmissiveRadiance += vec3(0.5, 0.03, 0.02) * marrow * (1.0 - uAnemia) * (0.09 + 0.05 * sin(uTime * 2.0 + vP.y * 5.0));
                totalEmissiveRadiance += vec3(0.9, 0.08, 0.03) * sore * (0.2 + 0.14 * sin(uTime * 3.0));`)
            .replace('#include <aomap_fragment>', SKY_AO('vec3(0.8, 1.05, 1.3)'));
    };
    material.customProgramCacheKey = () => `anatomy-bone-${kind}-${joints.length}`;
    return material;
}

// ─── Органы ─────────────────────────────────────────────────────────────────

export function makeOrganUniforms() {
    return {
        uTime: { value: 0 },
        uSick: { value: new Float32Array(PARTS.length) },
        uBeat: { value: 0 }, uBreath: { value: 0 }, uChurn: { value: 1 }, uPressure: { value: 0 }, uGoiter: { value: 0 }, uInflame: { value: 0 }, uGlow: { value: 0 }, uFlutter: { value: 0 },
    };
}

export function createOrganMaterial(uniforms, { clippingPlanes = null } = {}) {
    const list = Object.values(TISSUES);
    const n = list.length;
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.16, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, {
            uColors: { value: colors(list.map((t) => t.color)) }, uDeeps: { value: colors(list.map((t) => t.deep)) }, uSicks: { value: colors(list.map((t) => t.sick)) },
            uFeel: { value: list.map((t) => new THREE.Vector3(t.pattern, t.rough, t.wet)) },
        });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aSky; attribute float aTissue; attribute float aPart;
                uniform float uBeat; uniform float uBreath; uniform float uChurn; uniform float uPressure; uniform float uGoiter; uniform float uTime;
                uniform float uSick[${PARTS.length}];
                varying vec3 vP; varying vec3 vPn; varying float vSky; flat varying int vTissue; varying float vSick; varying float vOwn;
                vec3 alive(vec3 p, vec3 n) {
                    int part = int(aPart + 0.5);
                    if (part == 0) {
                        // Верхушка сердца подтягивается к основанию и закручивается
                        vec3 c = vec3(0.04, 1.93, 0.07);
                        float low = smoothstep(2.0, 1.66, p.y);
                        p = c + (p - c) * (1.0 - uBeat * mix(0.035, 0.085, low));
                        float a = uBeat * low * 0.12; vec2 q = p.xz - vec2(0.15, 0.12);
                        p.xz = vec2(0.15, 0.12) + mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
                    } else if (part == 1 && p.y < 2.55) {
                        float side = p.x < 0.0 ? -1.0 : 1.0;
                        vec3 c = vec3(side * 0.1, 2.3, -0.16);
                        vec3 grow = mix(vec3(0.045, 0.075, 0.07), vec3(0.0, 0.08, 0.0), step(0.5, abs(aTissue - ${TISSUE_NAMES.indexOf('lung')}.0)));
                        p = c + (p - c) * (1.0 + grow * uBreath * smoothstep(0.02, 0.14, abs(p.x)));
                    } else if (part == 2) {
                        float wave = sin(uTime * 1.5 + p.x * 11.0 + p.y * 14.0 + p.z * 9.0) + 0.6 * sin(uTime * 0.9 - p.y * 23.0 + p.x * 6.0);
                        p += n * wave * 0.0032 * uChurn;
                        p.y -= uBreath * 0.03 * smoothstep(1.0, 1.4, p.y);
                    } else if (part == 4) {
                        p += n * uGoiter * 0.05 * smoothstep(2.45, 2.6, p.y);
                    } else if (part == 5) {
                        p += n * (uBeat * 0.0035 + uPressure * (0.013 + uBeat * 0.014)) * step(abs(aTissue - ${TISSUE_NAMES.indexOf('artery')}.0), 0.5);
                    }
                    return p;
                }`)
            .replace('#include <begin_vertex>', `vec3 transformed = alive(position, normal);
                vP = position; vPn = normal; vSky = aSky; vTissue = int(aTissue + 0.5); vSick = uSick[int(aPart + 0.5)]; vOwn = aPart;`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.38, 0.14, 0.1)')
            .replace('#include <common>', `#include <common>
                varying vec3 vP; varying vec3 vPn; varying float vSky; flat varying int vTissue; varying float vSick; varying float vOwn;
                uniform vec3 uColors[${n}]; uniform vec3 uDeeps[${n}]; uniform vec3 uSicks[${n}]; uniform vec3 uFeel[${n}];
                uniform float uTime; uniform float uInflame; uniform float uBeat; uniform float uPressure; uniform float uGlow; uniform float uFlutter; ${TURN}
                ${NOISE}
                int kind = 0; float sore = 0.0;
                /** Границы долек: расстояние до ближайшей грани ячеек. */
                float lobules(vec3 p) {
                    vec3 cell = floor(p); float a = 9.0, b = 9.0;
                    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
                        vec3 c = cell + vec3(i, j, k);
                        float d = length(c + vec3(hash13(c), hash13(c + 7.0), hash13(c + 13.0)) - p);
                        if (d < a) { b = a; a = d; } else if (d < b) b = d;
                    }
                    return b - a;
                }
                float thread(vec3 p, float w) { return 1.0 - smoothstep(0.0, w, abs(noise3(p) - 0.5)); }
                float relief(vec3 p) {
                    if (kind == 1) return noise3(vec3(p.x * 34.0 + p.y * 60.0, p.y * 26.0 - p.x * 60.0, p.z * 44.0)) * 0.006 + noise3(p * 90.0) * 0.0016;
                    if (kind == 2) return smoothstep(0.0, 0.16, lobules(p * 21.0)) * 0.0024 + noise3(p * 60.0) * 0.0012;
                    if (kind == 3) return noise3(p * 14.0) * 0.004 + noise3(p * 80.0) * 0.0009;
                    if (kind == 4) return noise3(p * 26.0) * 0.004 + thread(p * 9.0, 0.05) * 0.0022 + noise3(p * 75.0) * 0.0014;
                    if (kind == 5) return smoothstep(0.0, 0.3, lobules(p * 34.0)) * 0.005;
                    if (kind == 6) return noise3(p * 46.0) * 0.0026 + thread(p * 10.0, 0.04) * 0.0024;
                    if (kind == 7) return noise3(p * 40.0) * 0.0012;
                    if (kind == 8) return noise3(p * 50.0) * 0.0018;
                    return noise3(p * 30.0) * 0.002;
                }`)
            .replace('#include <color_fragment>', `
                vec3 P = vP; vec3 feel = uFeel[vTissue]; kind = int(feel.x + 0.5);
                float big = fbm3(P * 6.0); float mid = noise3(P * 24.0);
                vec3 c = uColors[vTissue]; vec3 deep = uDeeps[vTissue];
                c = mix(c, deep, smoothstep(0.66, 0.16, vSky) * 0.8);
                c *= 0.84 + 0.32 * big;
                if (kind == 1) c = mix(c, deep, smoothstep(0.45, 0.8, noise3(vec3(P.x * 34.0 + P.y * 60.0, P.y * 26.0 - P.x * 60.0, P.z * 44.0))) * 0.4);
                if (vTissue == ${TISSUE_NAMES.indexOf('heart')}) {
                    // Жир у венечной борозды и по правому краю
                    float lard = smoothstep(0.5, 0.62, fbm3(P * 11.0 + 2.0) + 0.3 * smoothstep(1.86, 1.98, P.y));
                    c = mix(c, uColors[1] * (0.8 + 0.3 * mid), lard * 0.72);
                    c = mix(c, uColors[2], thread(P * 15.0, 0.03) * 0.35);
                }
                if (vTissue == ${TISSUE_NAMES.indexOf('diaphragm')}) c = mix(c, vec3(0.72, 0.58, 0.48), smoothstep(1.5, 1.6, P.y) * smoothstep(0.3, 0.2, abs(abs(P.x) - 0.18)) * 0.75);
                if (kind == 2) {
                    float edge = smoothstep(0.1, 0.0, lobules(P * 21.0));
                    c = mix(c, deep, edge * 0.42);
                    // Угольная пыль города оседает вдоль долек
                    c = mix(c, vec3(0.10, 0.09, 0.10), edge * smoothstep(0.52, 0.72, fbm3(P * 5.0 + 5.0)) * 0.75);
                    c = mix(c, vec3(0.62, 0.17, 0.16), smoothstep(0.56, 0.78, noise3(P * 5.0 + 9.0)) * 0.28);
                }
                if (kind == 3) c *= 0.88 + 0.24 * noise3(P * 70.0);
                if (kind == 4) {
                    // Сосуды стенки: дерево из крупных и мелких нитей
                    float net = max(thread(P * 7.0, 0.035), thread(P * 17.0 + 3.0, 0.045) * 0.6);
                    c = mix(c, vec3(0.50, 0.07, 0.07), net * 0.5);
                    c = mix(c, vec3(0.83, 0.62, 0.42), smoothstep(0.6, 0.78, noise3(P * 13.0 + 5.0)) * 0.25);
                }
                if (kind == 5) c *= 0.85 + 0.3 * smoothstep(0.0, 0.25, lobules(P * 34.0));
                if (kind == 6) {
                    float pia = max(thread(P * 6.0 + 1.0, 0.03), thread(P * 14.0, 0.04) * 0.7);
                    c = mix(c, vec3(0.46, 0.05, 0.05), pia * 0.62);
                    c = mix(c, vec3(0.20, 0.13, 0.24), thread(P * 5.0 + 8.0, 0.022) * 0.4);
                }
                if (kind == 7) c *= 0.9 + 0.2 * noise3(vec3(P.x * 40.0, P.y * 6.0, P.z * 40.0));
                // Болезнь: ткань теряет свой цвет неровно, очагами
                float patchy = smoothstep(0.15, 0.75, vSick * 1.25 - 0.35 * fbm3(P * 7.0 + 4.0));
                c = mix(c, uSicks[vTissue] * (0.72 + 0.5 * big), patchy * 0.88);
                sore = uInflame * smoothstep(0.5, 0.68, fbm3(P * 6.5 + 13.0 + vOwn)) * step(vOwn, 5.5);
                c = mix(c, vec3(0.62, 0.09, 0.05), sore * 0.8);
                if (vTissue == ${TISSUE_NAMES.indexOf('artery')}) c = mix(c, vec3(0.86, 0.04, 0.02), uPressure * (0.6 + 0.4 * uBeat));
                diffuseColor.rgb = c;`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(uFeel[vTissue].y + (noise3(vP * 30.0) - 0.5) * 0.2, 0.15, 0.9);')
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = uFeel[vTissue].z * (1.0 - 0.45 * vSick);')
            .replace('#include <normal_fragment_maps>', BUMP('relief', ['0.006', '0.028']))
            .replace('#include <clearcoat_normal_fragment_maps>', 'clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.55));')
            .replace('#include <emissivemap_fragment>', `
                totalEmissiveRadiance += vec3(0.8, 0.1, 0.04) * sore * (0.12 + 0.1 * sin(uTime * 3.0 + vP.y * 6.0));
                if (vTissue == ${TISSUE_NAMES.indexOf('artery')}) totalEmissiveRadiance += vec3(0.75, 0.04, 0.01) * uPressure * (0.12 + 0.5 * uBeat);
                // Аритмия: вместо одной волны по сердцу бродят островки возбуждения
                if (vOwn < 0.5) {
                    float front = abs(noise3(vP * 9.0 + vec3(0.0, uTime * 1.7, uTime * 0.9)) - 0.5);
                    totalEmissiveRadiance += vec3(0.25, 0.35, 1.5) * uFlutter * smoothstep(0.07, 0.0, front);
                }
                // Мозг под курсором: свет зовёт внутрь
                if (vOwn > 5.5) totalEmissiveRadiance += vec3(0.34, 0.2, 0.75) * uGlow * (0.35 + 0.65 * pow(1.0 - abs(dot(normalize(vPn), vec3(0.0, 0.0, 1.0))), 2.0));`)
            .replace('#include <aomap_fragment>', SKY_AO('vec3(0.8, 1.35, 1.4)'));
    };
    material.customProgramCacheKey = () => 'anatomy-organs';
    return material;
}

// ─── Нервы и сосуды ─────────────────────────────────────────────────────────

export const makeThreadUniforms = () => Object.fromEntries(['uTime', 'uBeatTime', 'uPale', 'uPressure', 'uBlock', 'uSlow', 'uPain', 'uBlind', 'uDeaf', 'uRainbow'].map((k) => [k, { value: 0 }]));

/**
 * Импульс — короткая вспышка со шлейфом; каждая ветвь в своей фазе. Боль бежит
 * от правой кисти к спинному мозгу, рефлекс — по левой ноге.
 */
const IMPULSE = /* glsl */ `
uniform float uTime; uniform float uBlock; uniform float uSlow; uniform float uPain; uniform float uBlind; uniform float uDeaf;
float impulse(float run, float mark) {
    float tag = floor(abs(mark) + 0.5); float side = sign(mark);
    float shift = fract(sin(tag * 12.9898 + side * 4.137) * 43758.5453);
    bool pain = tag == 2.0 && side < 0.0;
    bool knee = tag == 3.0 && side > 0.0;
    float speed = pain ? 0.5 : (knee ? 0.62 * (1.0 - 0.85 * uSlow) : 0.28 * (1.0 - 0.6 * uSlow));
    float way = pain || tag == 6.0 || tag == 7.0 ? 1.0 : -1.0;
    float phase = fract(run * 0.62 + way * uTime * speed + shift);
    float s = way > 0.0 ? phase : 1.0 - phase;
    float spark = exp(-s * 9.0) + smoothstep(0.975, 1.0, s);
    float on = 1.0 - uBlock * smoothstep(0.45, 0.75, run);
    if (pain) on *= 1.0 - uPain;
    if (tag == 6.0) on *= 1.0 - uBlind;
    if (tag == 7.0) on *= 1.0 - uDeaf;
    return spark * on;
}
`;

/**
 * kind: nerve | artery | vein. По aRun (путь от корня) бегут импульсы или
 * пульсовая волна; aTag — ветвь: 2 рука, 3 нога, 5 лицо, 6 глаз, 7 ухо; знак —
 * сторона тела.
 */
export function createThreadMaterial(kind, uniforms, { clippingPlanes = null } = {}) {
    const nerve = kind === 'nerve';
    const material = new THREE.MeshPhysicalMaterial({ color: nerve ? '#dca63c' : (kind === 'artery' ? '#b3261f' : '#3b4a78'), roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2, clippingPlanes });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aRun; attribute float aTag;
                varying float vRun; varying float vTag; varying vec3 vP;
                uniform float uBeatTime; uniform float uPressure;
                ${nerve ? IMPULSE : ''}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vRun = aRun; vTag = aTag; vP = position;
                ${nerve ? 'transformed += normal * 0.007 * impulse(aRun, aTag);' : ''}
                ${kind === 'artery' ? 'transformed += normal * 0.003 * uPressure + normal * (0.0022 + 0.008 * uPressure) * pow(0.5 + 0.5 * cos((uBeatTime - aRun * 0.12) * 6.2831853), 6.0);' : ''}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                varying float vRun; varying float vTag; varying vec3 vP;
                uniform float uBeatTime; uniform float uPale; uniform float uPressure; uniform float uRainbow;
                ${nerve ? IMPULSE : 'uniform float uTime; uniform float uBlock;'}
                ${NOISE}
                vec3 spectrum(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }`)
            .replace('#include <color_fragment>', `
                float tag = floor(abs(vTag) + 0.5); float side = sign(vTag);
                diffuseColor.rgb *= 0.86 + 0.28 * noise3(vP * 40.0);
                ${nerve
        ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.37, 0.32), uBlock * smoothstep(0.7, 1.3, vRun) * 0.7);'
        : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.24, 0.24), uPale * 0.75);'}`)
            .replace('#include <emissivemap_fragment>', nerve ? `
                {
                    float spark = impulse(vRun, vTag);
                    // На светлом фоне вспышку рисует краска, а не свет: чистый
                    // насыщенный тон, и лишь ядро чуть светится
                    vec3 tint = vec3(0.0, 0.16, 0.95);
                    if (tag == 2.0 && side < 0.0) tint = vec3(0.92, 0.03, 0.02);
                    if (tag == 3.0 && side > 0.0) tint = vec3(0.95, 0.22, 0.0);
                    if (tag == 7.0) tint = vec3(0.32, 0.08, 0.85);
                    tint = mix(tint, spectrum(vRun * 0.5 - uTime * 0.25 + tag * 0.17), uRainbow);
                    diffuseColor.rgb = mix(diffuseColor.rgb, tint, clamp(spark * 1.4, 0.0, 1.0));
                    totalEmissiveRadiance += tint * spark * 0.55;
                }` : (kind === 'artery' ? `
                {
                    float wave = pow(0.5 + 0.5 * cos((uBeatTime - vRun * 0.12) * 6.2831853), 6.0);
                    totalEmissiveRadiance += vec3(0.42, 0.02, 0.015) * (wave * (0.5 + 1.6 * uPressure) + 0.35 * uPressure) * (1.0 - uPale * 0.85);
                }` : ''));
    };
    material.customProgramCacheKey = () => `anatomy-thread-${kind}`;
    return material;
}

// ─── Прозрачная оболочка ────────────────────────────────────────────────────

/**
 * Кожа внутренних подуровней — как тонкое стекло: анфас почти невидима,
 * по силуэту плотнее. Складки тела читаются, а органы за ней чистые.
 */
export function createGhostMaterial(uniforms) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#7f95b3', roughness: 0.6, specularIntensity: 0.25, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uVeil;')
            .replace('#include <opaque_fragment>', `
                float rim = 1.0 - abs(dot(normalize(vViewPosition), normal));
                diffuseColor.a = uVeil * clamp(0.03 + 0.55 * pow(rim, 2.4), 0.0, 1.0);
                #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'anatomy-ghost';
    return material;
}
