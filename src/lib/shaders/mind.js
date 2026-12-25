import * as THREE from 'three';
import { SPLIT } from '../mindSim';
import { GRAIN, grainTexture } from '../grain';
import { SKY_AO } from './anatomy';
import { withScatter } from './human';

/**
 * Материалы «Разума». Мозг — как стеклянный препарат: кора просвечивает, под
 * ней видны проводящие пути и нейроны. Вспышка нейрона доходит до коры и до
 * волокон через uActs — строку, где на каждый нейрон записаны его свечение,
 * здоровье и отметка выбранного.
 */

/** Общие для всей сцены: свет режима и то, что режим делает с тканью. */
export function makeMindUniforms(count) {
    const acts = new THREE.DataTexture(new Float32Array(count * 4), count, 1, THREE.RGBAFormat, THREE.FloatType);
    return Object.fromEntries([
        ['uGrain', grainTexture()], ['uActs', acts], ['uTint', new THREE.Color('#9fb8ff')], ['uDeep', new THREE.Color('#05060d')],
        ['uTime', 0], ['uHeight', 900], ['uSplit', 0], ['uSqueeze', 1], ['uSag', 0], ['uDim', 0], ['uBreathe', 0], ['uFlow', 1], ['uMood', 0],
    ].map(([k, value]) => [k, { value }]));
}

/** Ткань сжимается, провисает и расходится вместе с нейронами (lib/mindSim.js). */
const WARP = /* glsl */ `
uniform float uSplit; uniform float uSqueeze; uniform float uSag;
vec3 warp(vec3 p, float side) {
    p.y -= uSag * 0.42; p *= uSqueeze; p.x += side * uSplit * ${SPLIT.toFixed(2)};
    return p;
}
uniform highp sampler2D uActs;
vec4 act(float id) { return texelFetch(uActs, ivec2(int(id + 0.5), 0), 0); }`;

/** Кора, мозжечок и ствол. back — дальняя стенка, видимая изнутри. */
export function createShellMaterial(uniforms, { back = false, low = false } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, clearcoat: low ? 0 : 0.45, clearcoatRoughness: 0.34, transparent: true, depthWrite: false, side: back ? THREE.BackSide : THREE.FrontSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aSky; attribute float aSort; attribute vec3 aWho; attribute vec3 aHow;
                varying float vSky; varying float vSort; varying vec3 vP; varying vec2 vAct;
                ${WARP}`)
            .replace('#include <begin_vertex>', `
                vec3 transformed = warp(position, sign(aSort));
                vSky = aSky; vSort = abs(aSort); vP = position;
                vec4 a = act(aWho.x); vec4 b = act(aWho.y); vec4 c = act(aWho.z);
                vAct = vec2(a.r * aHow.x + b.r * aHow.y + c.r * aHow.z, (a.g * aHow.x + b.g * aHow.y + c.g * aHow.z + 0.02) / (aHow.x + aHow.y + aHow.z + 0.02));`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.5, 0.32, 0.3)')
            .replace('#include <common>', `#include <common>
                varying float vSky; varying float vSort; varying vec3 vP; varying vec2 vAct;
                uniform vec3 uTint; uniform float uDim; uniform float uBreathe; uniform float uTime;
                ${GRAIN}`)
            .replace('#include <color_fragment>', `
                float crease = 1.0 - vSky; float ill = 1.0 - clamp(vAct.y, 0.0, 1.0);
                vec3 crest = vSort < 0.5 ? vec3(0.92, 0.82, 0.78) : (vSort < 1.5 ? vec3(1.0, 0.7, 0.74) : vec3(0.95, 0.62, 0.64));
                vec3 tissue = mix(crest, crest * vec3(0.42, 0.14, 0.34), smoothstep(0.1, 0.85, crease));
                // Сосуды ветвятся по извилинам, крупные прячутся в борозды
                float vein = 1.0 - smoothstep(0.0, 0.035, abs(noise3(vP * 1.15 + noise3(vP * 3.1) * 0.35) - 0.5));
                float thin = 1.0 - smoothstep(0.0, 0.03, abs(noise3(vP * 2.7 + 5.0) - 0.5));
                float blood = max(vein, thin * 0.55) * (vSort < 0.5 ? 0.0 : 1.0);
                tissue = mix(tissue, vec3(0.5, 0.02, 0.07), blood * 0.7);
                tissue = mix(tissue, vec3(0.3, 0.3, 0.33) * (0.5 + vSky * 0.7), ill * 0.9);
                diffuseColor.rgb = tissue;`)
            .replace('#include <emissivemap_fragment>', `
                float facing = abs(dot(normal, normalize(vViewPosition)));
                float rim = pow(1.0 - facing, 2.6);
                // Свет нейрона идёт изнутри: гребни извилин тоньше и светят сильнее
                float glowing = vAct.x / (1.0 + vAct.x * 0.9) * (0.18 + 0.95 * vSky * vSky) * (1.0 - ill);
                totalEmissiveRadiance += uTint * (glowing * 0.56 + rim * (0.42 + uBreathe * 0.25)) * (1.0 - uDim * 0.55);
                totalEmissiveRadiance += tissue * vec3(0.95, 0.5, 0.75) * (0.05 + 0.16 * rim) * (1.0 - ill);`)
            .replace('#include <aomap_fragment>', SKY_AO('vec3(0.85, 1.2, 1.2)'))
            .replace('#include <opaque_fragment>', `
                #include <opaque_fragment>
                float shine = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
                float body = ${back ? '0.02 + 0.2 * rim' : '0.055 + 0.7 * rim + 0.3 * crease * crease + blood * 0.14 + ill * 0.18'};
                // Блик на влажной поверхности плотнее самой ткани
                gl_FragColor.a = clamp(body + ${back ? '0.0' : 'max(shine - 0.9, 0.0) * 0.4'} + glowing * 0.2, 0.0, 0.96);`);
    };
    material.customProgramCacheKey = () => `mind-shell-${back}-${low}`;
    return material;
}

/** Глубина ближней стенки: без неё складки просвечивали бы друг сквозь друга. */
export function createMaskMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        // «Прозрачная» — только ради очереди: рисуется после волокон и света
        uniforms, transparent: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
        vertexShader: `attribute float aSort; ${WARP}\nvoid main() { vec4 mvPosition = modelViewMatrix * vec4(warp(position, sign(aSort)), 1.0); gl_Position = projectionMatrix * mvPosition; }`,
        fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    });
}

/** Ширина в мировых единицах, но не тоньше пикселя: иначе нить рябит. */
const PIXEL = /* glsl */ `
uniform float uHeight;
float pixelAt(float depth) { return 2.0 * depth / (projectionMatrix[1][1] * uHeight); }`;

/**
 * Проводящие пути. Цвет — направление волокна, как принято на томограммах:
 * красный — между полушариями, зелёный — ото лба к затылку, синий — вверх-вниз.
 */
export function createFiberMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
        // Нить и светит, и чуть заслоняет дальние: пучок густеет, но не чернеет
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: /* glsl */ `
            attribute vec3 aAhead; attribute vec4 aStrand; attribute vec2 aEnds;
            uniform float uTime; uniform float uFlow; uniform vec3 uTint; uniform float uDim; uniform float uMood; uniform float uBreathe;
            varying vec3 vColor; varying float vAcross; varying float vThin;
            ${WARP} ${PIXEL}
            void main() {
                float t = aStrand.x; float seed = aStrand.z;
                // Волокна через середину растягиваются, ствол остаётся на месте
                float side = clamp(position.x / 0.5, -1.0, 1.0) * smoothstep(-3.0, -0.9, position.y + abs(position.x) * 1.2);
                vec4 mv = modelViewMatrix * vec4(warp(position, side), 1.0);
                vec3 T = normalize(mat3(modelViewMatrix) * aAhead);
                vec3 V = normalize(-mv.xyz);
                vec3 across = normalize(cross(T, V) + vec3(1e-5));
                float px = pixelAt(-mv.z);
                float want = (0.0038 + 0.0034 * fract(seed * 7.31)) * smoothstep(0.0, 0.16, t) * smoothstep(1.0, 0.84, t);
                float width = max(want, px * 0.7);
                vThin = clamp(want / width, 0.0, 1.0);
                mv.xyz += across * aStrand.y * width;
                gl_Position = projectionMatrix * mv;
                vAcross = aStrand.y;

                vec3 dir = abs(aAhead); dir /= max(max(dir.x, dir.y), dir.z);
                vec3 way = vec3(1.0, 0.1, 0.14) * dir.x * dir.x + vec3(0.06, 0.85, 0.3) * dir.z * dir.z + vec3(0.08, 0.28, 1.0) * dir.y * dir.y;
                way /= max(1.0, max(max(way.r, way.g), way.b));
                vec4 from = act(aEnds.x); vec4 to = act(aEnds.y);
                float life = min(from.g, to.g);
                way = mix(way, uTint * (0.35 + 0.65 * dot(way, vec3(0.4))), 0.12 + 0.55 * uMood);
                way = mix(vec3(0.2), way, 0.25 + 0.75 * life);
                // Блеск волоса: свет скользит поперёк нити
                vec3 L = normalize(vec3(0.35, 0.75, 0.55)); float tl = dot(T, L);
                float hair = sqrt(max(0.0, 1.0 - tl * tl)); vec3 H = normalize(L + V); float th = dot(T, H);
                float spec = pow(max(0.0, 1.0 - th * th), 40.0);
                float deep = smoothstep(6.0, -6.0, (modelMatrix * vec4(position, 0.0)).y * 0.35 - (mv.z + length(modelViewMatrix[3].xyz)) * 0.9);
                vec3 lit = way * (0.16 + 0.34 * hair * hair) * mix(1.0, 0.4, deep) + mix(way, vec3(0.9), 0.4) * spec * 0.22;
                // Сигнал бежит от проснувшегося конца
                float run = fract(uTime * 0.22 * uFlow * (0.7 + fract(seed * 3.7) * 0.6) + seed * 5.0);
                float forth = exp(-pow((t - run * 1.3 + 0.15) * 11.0, 2.0)); float back = exp(-pow((1.0 - t - fract(run + 0.5) * 1.3 + 0.15) * 11.0, 2.0));
                float pulse = forth * smoothstep(0.1, 0.9, from.r) + back * smoothstep(0.1, 0.9, to.r);
                float near = from.r * exp(-t * 7.0) + to.r * exp(-(1.0 - t) * 7.0);
                lit += mix(uTint, way, 0.3) * (pulse * 1.5 + near * 0.35 + uBreathe * 0.12) * life;
                float cut = 1.0 - uSplit * 0.85 * (1.0 - abs(side));
                vColor = lit * (0.72 - 0.26 * uMood) * (1.0 - uDim * 0.5) * cut;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor; varying float vAcross; varying float vThin;
            void main() {
                float round = sqrt(max(0.0, 1.0 - vAcross * vAcross));
                float cover = (0.35 + 0.65 * round) * vThin;
                gl_FragColor = vec4(vColor * cover, cover * 0.5);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
}

/**
 * Нейрон: тело с отростками. aLight экземпляра — свечение, здоровье, отметка
 * и фаза, aDye — цвет метки. Вспышка бежит от дендритов к телу: так нейрон и собирает сигнал.
 */
export function createNeuronMaterial(uniforms, { low = false } = {}) {
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.4, clearcoat: low ? 0 : 0.5, clearcoatRoughness: 0.3 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aSky; attribute vec4 aLight; attribute vec3 aDye; varying vec3 vDye; varying float vSky; varying vec4 vLight; varying float vFar; varying vec3 vP;
                uniform float uTime;`)
            .replace('#include <begin_vertex>', `
                vec3 transformed = position; vSky = aSky; vLight = aLight; vDye = aDye; vFar = length(position); vP = position;
                // Отростки едва колышутся в жидкости
                transformed += vec3(sin(uTime * 1.1 + aLight.w * 9.0 + position.y * 3.0), 0.0, cos(uTime * 0.9 + aLight.w * 7.0 + position.y * 2.6)) * 0.014 * vFar;`);
        shader.fragmentShader = withScatter(shader.fragmentShader, 'vec3(0.45, 0.4, 0.4)')
            .replace('#include <common>', `#include <common>
                varying float vSky; varying vec4 vLight; varying float vFar; varying vec3 vP; varying vec3 vDye; uniform float uDim; uniform float uBreathe;`)
            .replace('#include <color_fragment>', `
                float life = clamp(vLight.y, 0.0, 1.0);
                vec3 flesh = mix(vec3(0.5), vDye, 0.8) * (0.4 + 0.6 * vSky);
                diffuseColor.rgb = mix(vec3(0.23, 0.23, 0.25), flesh, life);`)
            .replace('#include <emissivemap_fragment>', `
                float facing = abs(dot(normal, normalize(vViewPosition)));
                float rim = pow(1.0 - facing, 2.0);
                float glow = vLight.x / (0.75 + vLight.x * 0.4); float soma = exp(-vFar * vFar * 26.0);
                // Чем свежее вспышка, тем дальше по отросткам она видна
                float wave = exp(-pow((vFar - glow * 0.75) * 4.2, 2.0)) * smoothstep(0.05, 0.4, glow);
                float inner = soma * (0.42 + glow * 1.6) + wave * 0.9 + (0.07 + 0.6 * rim) * (0.5 + glow * 0.8 + uBreathe * 0.5);
                totalEmissiveRadiance += mix(vDye, vec3(1.0), soma * glow * 0.4) * inner * (1.0 + vLight.z * 0.9) * (1.0 - uDim * 0.45) * life;`)
            .replace('#include <aomap_fragment>', SKY_AO('vec3(1.1, 1.0, 0.9)'));
    };
    material.customProgramCacheKey = () => `mind-neuron-${low}`;
    return material;
}

/** Аксон или нить: трубка по дуге от a к b, вершина знает своё место на ней. */
export function createAxonMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
            attribute vec3 iFrom; attribute vec3 iTo; attribute vec3 iMid; attribute vec4 iLight;
            uniform vec3 uTint; varying vec3 vColor; varying vec3 vN; varying vec3 vV; varying float vGlow;
            ${PIXEL}
            void main() {
                float t = position.y; float s = 1.0 - t;
                vec3 p = s * s * iFrom + 2.0 * s * t * iMid + t * t * iTo;
                vec3 T = normalize(s * (iMid - iFrom) + t * (iTo - iMid) + vec3(1e-5));
                vec3 U = normalize(cross(T, abs(T.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 W = cross(T, U);
                vec3 n = U * position.x + W * position.z;
                float bright = max(max(iLight.r, iLight.g), iLight.b);
                float reach = length(iTo - iFrom);
                // Миелин муфтами с перехватами, у концов — синаптические утолщения
                float beads = abs(sin(t * 3.14159 * max(2.0, floor(reach * 3.0))));
                float r = iLight.a * (0.55 + 0.55 * smoothstep(0.0, 0.35, beads)) + iLight.a * 1.6 * (exp(-t * reach * 9.0) + exp(-s * reach * 9.0));
                vec4 at = modelViewMatrix * vec4(p, 1.0);
                r = max(r, pixelAt(-at.z) * 0.6) * smoothstep(0.0, 0.05, bright);
                vec4 mv = modelViewMatrix * vec4(p + n * r, 1.0);
                gl_Position = projectionMatrix * mv;
                vColor = iLight.rgb * (0.72 + 0.28 * abs(t - 0.5) * 2.0); vN = normalize(mat3(modelViewMatrix) * n); vV = normalize(-mv.xyz); vGlow = bright;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor; varying vec3 vN; varying vec3 vV; varying float vGlow;
            void main() {
                vec3 n = normalize(vN); float ndl = max(0.0, dot(n, normalize(vec3(0.35, 0.75, 0.55)))); float rim = pow(1.0 - abs(dot(n, vV)), 2.0);
                vec3 hue = vColor / max(vGlow, 0.001);
                vec3 c = vColor * (0.9 + 0.5 * ndl + rim * 0.8) + mix(hue, vec3(0.8), 0.3) * (0.1 + 0.16 * ndl + 0.12 * rim) * smoothstep(0.0, 0.1, vGlow);
                gl_FragColor = vec4(c, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
}

/**
 * Светящаяся точка с размером в мировых единицах: импульсы, ореолы, искры.
 * У каждой точки размер свой — гнев с импульсами разного радиуса иначе не
 * нарисовать.
 */
export function createGlowMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            attribute float aSize; attribute vec3 aColor; varying vec3 vColor; ${PIXEL}
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = aSize / pixelAt(-mv.z);
                gl_Position = projectionMatrix * mv;
                vColor = aColor;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                if (r > 1.0) discard;
                // Плотное ядро и мягкий ореол: точка читается как свет, а не диск
                float core = exp(-r * r * 20.0); float halo = pow(max(0.0, 1.0 - r), 2.8) * 0.34;
                gl_FragColor = vec4(vColor * (core * 1.6 + halo) + vec3(core * core) * dot(vColor, vec3(0.3)), 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
}

/** Пространство вокруг: тьма цвета режима, за мозгом — мягкое зарево. */
export function createSpaceMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms, side: THREE.BackSide, depthWrite: false,
        vertexShader: 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
            varying vec3 vAt; uniform vec3 uDeep; uniform vec3 uTint; uniform float uBreathe; uniform float uTime;
            ${GRAIN}
            void main() {
                vec3 d = normalize(vAt - cameraPosition); float c = max(0.0, dot(d, normalize(-cameraPosition)));
                float mist = fbm3(d * 3.4 + vec3(0.0, uTime * 0.01, 0.0));
                float halo = pow(c, 9.0) * (0.55 + 0.9 * mist);
                vec3 color = uDeep * (0.5 + 2.6 * halo) + uTint * (0.02 + 0.05 * uBreathe) * pow(c, 14.0) * (0.3 + 1.2 * mist);
                // Лёгкий шум прячет полосы на плавном переходе
                color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
                gl_FragColor = vec4(color, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
}
