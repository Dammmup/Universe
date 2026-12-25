import * as THREE from 'three';
import { BOUTON, CLEFT, RIFT, SOMA } from '../../data/cellPlan';
import { KINDS } from '../cellAssets';
import { GRAIN, grainTexture } from '../grain';
import { BUMP, SKY_AO, TURN } from './anatomy';
import { NOISE, withScatter } from './human';

/**
 * Материалы клетки. Всё, что вылеплено, рисует один материал: вид ткани
 * записан в вершине (aKind), там же — место в толще мембраны (aPaint) и время
 * импульса (aRun). Цвета — договорные, как в атласах: у настоящих органелл
 * своего цвета нет, они мельче длины волны света.
 */

const v3 = (a) => `vec3(${a.map((v) => v.toFixed(4)).join(', ')})`;
const at = (name) => KINDS.indexOf(name);

/** Общие для всей сцены: зерно ткани, состояние импульса и поломок, 0…1. */
export const makeCellUniforms = () => Object.fromEntries([
    ['uGrain', grainTexture()],
    ['uTime', 0], ['uPulse', -1], ['uPower', 0], ['uRelease', -1], ['uHeight', 900],
    // Поломки звеньев: протечка, угасшие митохондрии, застывшая ДНК, ошибки
    // в ней, слипшийся белок, снятый миелин, разрыв синапса, шум медиатора
    ['uLeak', 0], ['uTired', 0], ['uFrost', 0], ['uBroken', 0], ['uClump', 0], ['uBare', 0], ['uRift', 0], ['uNoisy', 0],
].map(([k, value]) => [k, { value }]));

/** Отход пуговки от шипика: им же сдвигаются везикулы внутри неё. */
const RIFT_GLSL = /* glsl */ `
uniform float uRift;
vec3 rift(vec3 p) {
    return p + uRift * smoothstep(2.3, 1.15, distance(p, ${v3(BOUTON.c)})) * step(${((CLEFT.pre + CLEFT.post) / 2).toFixed(3)}, p.x) * step(-4.1, p.y) * ${v3(RIFT)};
}`;

const PALETTE = {
    //            лицо       глубина    изнанка    шерох. влага
    membrane: ['#bf6f69', '#4f1a2c', '#8a4a5a', 0.46, 0.42],
    neighbour: ['#6b74bd', '#20234f', '#4d5092', 0.46, 0.42],
    envelope: ['#9a80dc', '#3a2768', '#6d55ad', 0.46, 0.4],
    nucleolus: ['#c0529a', '#4e1a4c', '#c0529a', 0.6, 0.15],
    chromatin: ['#7f9bee', '#27306e', '#7f9bee', 0.55, 0.2],
    er: ['#4fa3c8', '#143f5c', '#66c2c2', 0.4, 0.45],
    golgi: ['#ecb64c', '#7a4714', '#f3cf7c', 0.38, 0.5],
    tubule: ['#b5e0b4', '#3f6a52', '#b5e0b4', 0.5, 0.2],
    mito: ['#dc6432', '#6b2110', '#f0b083', 0.4, 0.5],
    myelin: ['#c9bc9d', '#7a6a4a', '#c9bc9d', 0.46, 0.45],
};
const column = (i) => KINDS.map((k) => new THREE.Color(PALETTE[k][i]));

/**
 * part: 'shell' — мембраны (в них открываются дыры), 'core' — органеллы,
 * 'wrap' — миелин (слезает лоскутами). low — без лака.
 */
export function createCellMaterial(part, uniforms, low = false) {
    const n = KINDS.length;
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.42, clearcoat: low ? 0 : 1, clearcoatRoughness: 0.24, side: part === 'core' ? THREE.FrontSide : THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, {
            uFaces: { value: column(0) }, uDeeps: { value: column(1) }, uInners: { value: column(2) },
            uFeel: { value: KINDS.map((k) => new THREE.Vector2(PALETTE[k][3], PALETTE[k][4])) },
        });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aSky; attribute float aPaint; attribute float aRun; attribute float aKind;
                uniform float uTime; uniform float uTired; uniform float uBare; uniform float uPulse; uniform float uPower;
                varying vec3 vP; varying vec3 vPn; varying float vSky; varying float vPaint; varying float vRun; flat varying int vKind;
                ${RIFT_GLSL}
                ${NOISE}
                vec3 alive(vec3 p, vec3 n) {
                    int kind = int(aKind + 0.5);
                    if (kind == ${at('mito')}) {
                        // Работающая митохондрия дышит; угасшая набухает, кристы тают
                        float own = aPaint < 0.3 ? 1.0 : 0.0;
                        p += n * (0.006 * sin(uTime * 1.7 + p.x * 3.0 + p.y * 2.0) * (1.0 - uTired) * own + uTired * mix(-0.0105, 0.045, own));
                    }
                    if (kind == ${at('membrane')} || kind == ${at('neighbour')}) {
                        // Мембрана колышется вся сразу: лицо и изнанка вместе
                        float far = smoothstep(2.6, 7.0, distance(p.xy, ${v3(SOMA.c)}.xy));
                        p += vec3(0.0, 0.05, 0.05) * far * vec3(0.0, sin(uTime * 0.5 + p.x * 0.7), cos(uTime * 0.42 + p.x * 0.5));
                        p += n * step(aPaint, 0.05) * 0.03 * uPower * exp(-pow((aRun - uPulse) / 0.03, 2.0));
                    }
                    if (kind == ${at('myelin')}) {
                        float torn = uBare * smoothstep(0.35, 0.75, noise3(p * 3.1) + 0.25 * aPaint);
                        p += n * torn * (0.05 + 0.16 * aPaint) + vec3(0.0, -0.10, 0.03) * torn * aPaint;
                    }
                    return rift(p);
                }`)
            .replace('#include <begin_vertex>', `vec3 transformed = alive(position, normal);
                vP = position; vPn = normal;
                // Под муфтой запечена темнота; миелин слез — аксон вышел на свет
                vSky = mix(aSky, max(aSky, 0.82), uBare * step(aKind, 0.5) * step(0.322, aRun) * step(aRun, 0.572)); vPaint = aPaint; vRun = aRun; vKind = int(aKind + 0.5);`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.42, 0.26, 0.24)')
            .replace('#include <common>', `#include <common>
                varying vec3 vP; varying vec3 vPn; varying float vSky; varying float vPaint; varying float vRun; flat varying int vKind;
                uniform vec3 uFaces[${n}]; uniform vec3 uDeeps[${n}]; uniform vec3 uInners[${n}]; uniform vec2 uFeel[${n}];
                uniform float uTime; uniform float uPulse; uniform float uPower; uniform float uTired; uniform float uFrost; uniform float uBroken; uniform float uLeak; uniform float uBare; uniform float uClump; uniform float uNoisy; uniform float uRift;
                ${TURN}
                ${GRAIN}
                float thread(vec3 p, float w) { return 1.0 - smoothstep(0.0, w, abs(noise3(p) - 0.5)); }
                // Рельеф ткани: крупные вздутия видны с общего плана, поры и
                // зёрна проступают вблизи — мелкое гаснет само (noiseF, beadsF)
                float relief(vec3 p) {
                    if (vKind <= ${at('neighbour')}) return noiseF(p, 2.4) * 0.075 + noiseF(p, 7.0) * 0.026 + noiseF(p, 26.0) * 0.008 + (1.0 - smoothstep(0.1, 0.6, beadsF(p, 34.0).x)) * 0.007;
                    if (vKind == ${at('envelope')}) return noiseF(p, 5.0) * 0.022 + noiseF(p, 14.0) * 0.010 + (1.0 - smoothstep(0.1, 0.6, beadsF(p, 40.0).x)) * 0.006;
                    if (vKind == ${at('nucleolus')}) return noiseF(p, 11.0) * 0.024 + noiseF(p, 34.0) * 0.012 + noiseF(p, 70.0) * 0.006;
                    if (vKind == ${at('chromatin')}) return (1.0 - smoothstep(0.1, 0.62, beadsF(p, 24.0).x)) * 0.018;
                    if (vKind == ${at('tubule')}) return noiseF(p, 60.0) * 0.004;
                    if (vKind == ${at('mito')}) return noiseF(p, 6.0) * 0.022 + noiseF(p, 22.0) * 0.008 + (1.0 - smoothstep(0.1, 0.6, beadsF(p, 52.0).x)) * 0.004;
                    if (vKind == ${at('myelin')}) return noiseF(p, 4.0) * 0.045 + noiseF(p, 11.0) * 0.016 + noiseF(p, 40.0) * 0.005;
                    return noiseF(p, 8.0) * 0.014 + noiseF(p, 20.0) * 0.008 + noiseF(p, 55.0) * 0.004;
                }
                float hole = 0.0; float spark = 0.0;`)
            .replace('#include <color_fragment>', `
                vec3 P = vP; grainPx = length(fwidth(vP));
                ${part === 'shell' ? `
                if (uLeak > 0.01 && vKind == ${at('membrane')} && P.x < 2.4) {
                    // Протечка: в мембране тела раскрываются рваные окна
                    float weak = fbm3(P * 1.7 + 4.0) + 0.05 * noiseF(P, 19.0);
                    float edge = 0.73 - 0.17 * uLeak;
                    if (weak > edge) discard;
                    hole = smoothstep(edge - 0.045, edge, weak) * uLeak;
                }` : ''}
                ${part === 'wrap' ? `
                if (uBare > 0.01) {
                    float eaten = noise3(P * 2.7 + 2.0) * 0.75 + noiseF(P, 11.0) * 0.25;
                    if (eaten < uBare * (0.34 + 0.26 * vPaint)) discard;
                    hole = smoothstep(0.1, 0.0, eaten - uBare * (0.34 + 0.26 * vPaint)) * uBare;
                }` : ''}
                vec3 face = uFaces[vKind]; vec3 deep = uDeeps[vKind]; vec3 inner = uInners[vKind];
                float wide = fbm3(P * 1.9); float fine = noiseF(P, 19.0);
                vec3 c = mix(face, inner, smoothstep(0.5, 1.0, vPaint));
                if (vKind <= ${at('neighbour')}) {
                    // Срез мембраны: два ряда головок и светлая полоса хвостов
                    float rim = vKind == ${at('neighbour')} ? vPaint * 3.4 : vPaint;
                    float cut = smoothstep(0.06, 0.14, rim) * smoothstep(0.98, 0.88, rim);
                    float heads = max(smoothstep(0.3, 0.16, rim), smoothstep(0.7, 0.84, rim));
                    float grain = cut > 0.01 ? smoothstep(0.62, 0.2, beadsF(P, 34.0).x) : 0.0;
                    vec3 slab = mix(vec3(0.95, 0.80, 0.56) * (0.72 + 0.3 * noiseF(P, 46.0)), face * (0.55 + 0.75 * grain), heads);
                    c = mix(c, slab, cut * 0.92);
                    // Изнанка: сетка актина под мембраной
                    c = mix(c, inner * 1.5, smoothstep(0.96, 1.0, vPaint) * thread(P * 5.0, 0.05) * 0.4);
                    if (vKind == ${at('neighbour')}) {
                        // Плотность под рецепторами — тёмная войлочная подушка
                        float pad = smoothstep(0.34, 0.06, ${CLEFT.post.toFixed(2)} - P.x) * smoothstep(1.0, 0.7, length(P.yz - vec2(${CLEFT.y}, ${CLEFT.z}))) * smoothstep(0.2, 0.3, vPaint);
                        c = mix(c, vec3(0.12, 0.06, 0.24) * (0.6 + 0.9 * noiseF(P, 30.0)), pad * 0.85);
                    }
                    // Белки в мембране — островки другого тона
                    vec2 isle = vPaint < 0.05 ? beadsF(P, 7.0) : vec2(1.0);
                    c = mix(c, mix(vec3(0.86, 0.60, 0.40), vec3(0.62, 0.30, 0.46), isle.y), (1.0 - cut) * smoothstep(0.3, 0.1, isle.x) * step(vPaint, 0.05) * 0.28);
                }
                if (vKind == ${at('envelope')}) {
                    float cut = smoothstep(0.08, 0.16, vPaint) * smoothstep(0.96, 0.86, vPaint);
                    c = mix(c, mix(deep, face * 1.35, step(0.34, abs(vPaint - 0.5) * 1.2)), cut * 0.85);
                    c = mix(c, inner * 1.45, smoothstep(0.95, 1.0, vPaint) * thread(P * 8.0, 0.06) * 0.5);
                }
                if (vKind == ${at('nucleolus')}) c = mix(deep, face * 1.15, fbm3(P * 11.0));
                if (vKind == ${at('chromatin')}) {
                    // У каждой хромосомы своя область и свой оттенок
                    vec3 own = mix(mix(vec3(0.20, 0.32, 0.86), vec3(0.42, 0.24, 0.80), smoothstep(0.0, 0.45, vPaint)), vec3(0.16, 0.56, 0.74), smoothstep(0.5, 1.0, vPaint));
                    c = own * (0.75 + 0.6 * smoothstep(0.6, 0.15, beadsF(P, 24.0).x));
                    c = mix(c, vec3(0.52, 0.58, 0.66) * (0.7 + 0.5 * fine), uFrost * 0.92);
                    c = mix(c, vec3(0.80, 0.10, 0.14), uBroken * smoothstep(0.56, 0.7, noise3(P * 4.5 + 7.0)) * 0.9);
                }
                if (vKind == ${at('er')}) c = mix(face, inner, step(0.99, vPaint)) * (0.86 + 0.3 * fine);
                if (vKind == ${at('golgi')}) c = mix(vec3(0.80, 0.36, 0.10), face, smoothstep(0.05, 0.75, vPaint));
                if (vKind == ${at('mito')}) {
                    float crista = step(0.3, vPaint);
                    c = mix(face, inner * (0.75 + 0.45 * noiseF(P, 42.0)), crista);
                    c = mix(c, mix(vec3(0.27, 0.23, 0.20), vec3(0.40, 0.36, 0.30), crista) * (0.75 + 0.5 * wide), uTired * 0.93);
                }
                if (vKind == ${at('myelin')}) {
                    // Витки: на каждый ложится тонкая тёмная линия
                    float turn = vPaint * 13.0; float px = fwidth(turn);
                    float line = smoothstep(0.32 + px, 0.05, abs(fract(turn) - 0.5)) * smoothstep(0.9, 0.35, px) * smoothstep(0.995, 0.97, vPaint);
                    c = mix(c, deep, line * 0.62);
                    c = mix(c, vec3(0.42, 0.36, 0.25) * (0.6 + 0.8 * fine), uBare * (0.35 + 0.5 * hole));
                }
                c = mix(c, deep, smoothstep(0.72, 0.12, vSky) * 0.78);
                c *= 0.8 + 0.4 * wide;
                c = mix(c, vec3(0.93, 0.80, 0.62), hole * 0.7);
                if (vKind == ${at('er')} || vKind == ${at('golgi')}) c = mix(c, vec3(0.36, 0.24, 0.12) * (0.6 + 0.8 * wide), uClump * smoothstep(0.45, 0.62, fbm3(P * 2.6 + 8.0)) * 0.85);
                diffuseColor.rgb = c;`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(uFeel[vKind].x + (noiseF(vP, 24.0) - 0.5) * 0.22 + 0.25 * hole, 0.15, 0.95);')
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = uFeel[vKind].y * (1.0 - 0.7 * hole);\n#endif')
            .replace('#include <normal_fragment_maps>', BUMP('relief', ['0.022', '0.07']))
            .replace('#include <clearcoat_normal_fragment_maps>', '#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.6));\n#endif')
            .replace('#include <emissivemap_fragment>', `
                {
                    // Тонкое просвечивает: по краю силуэта ткань светлее
                    float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.6);
                    totalEmissiveRadiance += (diffuseColor.rgb * 0.5 + vec3(0.02, 0.05, 0.08)) * rim * (0.25 + 0.75 * vSky);
                    if (vKind <= ${at('neighbour')}) {
                        // Импульс: крутой фронт и хвост позади
                        float s = uPulse - vRun;
                        spark = uPower * (s < 0.0 ? exp(-pow(s / 0.012, 2.0)) : exp(-s * 34.0)) * (1.0 - smoothstep(0.55, 1.0, vPaint) * 0.75);
                        // Хаос медиатора: сосед вспыхивает сам по себе, пятнами
                        if (vKind == ${at('neighbour')}) spark = max(spark * (1.0 - 0.6 * uNoisy), uNoisy * smoothstep(0.62, 0.8, noise3(vec3(vRun * 34.0, uTime * 2.3, 0.0))) * smoothstep(0.95, 0.72, vRun) * 0.7);
                        float vein = 0.45 + 0.75 * noise3(vP * 9.0 - uTime * 2.0);
                        totalEmissiveRadiance += mix(vec3(0.04, 0.34, 1.1), vec3(0.42, 1.05, 1.5), spark * spark) * spark * vein * 0.85;
                    }
                    if (vKind == ${at('mito')}) {
                        // Синтез АТФ: по кристам пробегают тёплые искры
                        float work = smoothstep(0.55, 0.85, noise3(vP * 13.0 + vec3(0.0, -uTime * 0.9, uTime * 0.4))) * step(0.3, vPaint);
                        totalEmissiveRadiance += vec3(1.3, 0.52, 0.12) * (0.07 * step(0.3, vPaint) + work * 0.75) * (1.0 - uTired) * (0.35 + 0.65 * vSky);
                    }
                    totalEmissiveRadiance += vec3(0.9, 0.28, 0.10) * hole * 0.16;
                }`)
            .replace('#include <aomap_fragment>', SKY_AO('vec3(0.95, 1.2, 1.15)'));
    };
    material.customProgramCacheKey = () => `cell-${part}-${low}`;
    return material;
}

/**
 * Мелкие тела, которых сотни: рибосомы, каналы, белки. grain — неровность
 * поверхности; motion — GLSL, сдвигающий центр экземпляра (vec3 at).
 */
export function createSwarmMaterial(name, uniforms, { roughness = 0.5, clearcoat = 0.3, motion = '', head = '', grain = 9, glow = '', attributes = '', follow = true } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness, clearcoat, clearcoatRoughness: 0.3 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                ${attributes}
                uniform float uTime; varying vec3 vLocal; varying float vLit;
                ${RIFT_GLSL}
                ${head}`)
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n vLocal = position + (instanceMatrix[3].xyz) * 3.7; vLit = 0.0;')
            .replace('#include <project_vertex>', `
                vec3 at = instanceMatrix[3].xyz; float grow = 1.0;
                ${motion}
                vec4 mvPosition = modelViewMatrix * vec4(${follow ? 'rift(at)' : 'at'} + mat3(instanceMatrix) * transformed * grow, 1.0);
                gl_Position = projectionMatrix * mvPosition;`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.4, 0.3, 0.28)')
            .replace('#include <common>', `#include <common>\nvarying vec3 vLocal; varying float vLit; uniform float uTime;\n${GRAIN}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = min(diffuseColor.rgb, vec3(1.0)) * (0.7 + 0.6 * noise3(vLocal * ${grain.toFixed(1)}));`)
            .replace('#include <emissivemap_fragment>', `
                float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.4);
                totalEmissiveRadiance += diffuseColor.rgb * rim * 0.4;
                // Цвет экземпляра ярче единицы — он светится сам
                #ifdef USE_COLOR
                    totalEmissiveRadiance += max(vColor.rgb - 1.0, vec3(0.0));
                #endif
                ${glow}`);
    };
    material.customProgramCacheKey = () => `cell-swarm-${name}`;
    return material;
}

/** Светящиеся точки: АТФ, ионы. path — GLSL: vec3 at, float size, float alpha. */
export function createSparkMaterial(name, uniforms, { attributes, path, color }) {
    return new THREE.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `
            uniform float uTime; uniform float uHeight; uniform float uTired; uniform float uLeak;
            ${attributes}
            varying vec4 vTint;
            ${NOISE}
            void main() {
                vec3 at = position; float size = 0.03; float alpha = 1.0; vec3 tint = vec3(1.0);
                ${path}
                vec4 mv = modelViewMatrix * vec4(at, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp(size * projectionMatrix[1][1] * uHeight * 0.5 / -mv.z, 1.0, 60.0);
                vTint = vec4(tint, alpha);
            }`,
        fragmentShader: `
            varying vec4 vTint;
            void main() {
                float d = length(gl_PointCoord - 0.5) * 2.0;
                float a = exp(-d * d * 5.0) + 0.6 * exp(-d * d * 40.0);
                if (d > 1.0 || vTint.a < 0.004) discard;
                gl_FragColor = vec4(vTint.rgb * ${color} * a * vTint.a, 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

/**
 * Среда вокруг: межклеточная жидкость и размытая ткань мозга за ней. Свет
 * приходит сверху слева, внизу темнеет — подписи и панель читаются.
 */
export function createTissueBackdrop(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false,
        vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
            varying vec3 vD; uniform float uTime;
            ${NOISE}
            float strand(vec3 p, float w) { return exp(-pow((noise3(p) - 0.5) / w, 2.0)); }
            void main() {
                vec3 d = normalize(vD);
                float up = smoothstep(-0.55, 0.65, d.y - d.x * 0.35);
                vec3 c = mix(vec3(0.006, 0.010, 0.022), vec3(0.030, 0.075, 0.120), up);
                vec3 q = d * 3.1 + vec3(0.0, uTime * 0.004, 0.0);
                // Отростки других клеток вне фокуса: широкие мягкие тяжи
                float a = strand(q, 0.10) * (0.35 + 0.65 * noise3(q * 1.7 + 5.0));
                float b = strand(q * 1.9 + 11.0, 0.07) * noise3(q * 1.2 + 2.0);
                c += vec3(0.052, 0.024, 0.050) * a * (0.4 + up) + vec3(0.010, 0.040, 0.060) * b * (0.3 + up);
                c += vec3(0.050, 0.085, 0.105) * pow(max(0.0, dot(d, normalize(vec3(-0.55, 0.55, -0.62)))), 5.0);
                gl_FragColor = vec4(c, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
}

/** Сосед вдали: силуэт такого же нейрона в толще ткани. */
export function createFarMaterial() {
    return new THREE.MeshLambertMaterial({ color: '#4d6a8c' });
}
