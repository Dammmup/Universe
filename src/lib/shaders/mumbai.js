import * as THREE from 'three';
import { CLOUD, LIT, RAIL, ROADS, SEA, SUN } from '../mumbaiForms';
import { noiseTexture } from '../noiseTexture';
import { createPanorama } from '../panorama';
import { PANORAMA_MAP } from './sky';
import { WORLD, thingMaterial } from './street';

/**
 * Мумбаи в муссон. Общие величины — в MUMBAI, у каждого фактора своя:
 * uLost — город опустел, uPlague — эпидемия, uDark — кино погасло,
 * uEqual — разрыв между крышами и башнями закрыт.
 */
export const CLOUDS = createPanorama();
export const MUMBAI = {
    uNoise: { value: null },
    uSkyline: { value: null },
    uBoards: { value: null },
    uGlowCinema: { value: null },
    uGlowTown: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(0.62, 0.5, 0.36) },
    uAmbient: { value: new THREE.Color(0.2, 0.25, 0.31) },
    uHorizon: { value: new THREE.Color('#7f929f') },
    uZenith: { value: new THREE.Color('#333f4c') },
    uLost: { value: 0 },
    uPlague: { value: 0 },
    uDark: { value: 0 },
    uEqual: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

export const MUMBAI_COMMON = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uSkyline;
uniform sampler2D uGlowCinema;
uniform sampler2D uGlowTown;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uLost;
uniform float uPlague;
uniform float uDark;
uniform float uEqual;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
/** Пасмурное небо: слева впереди под тучами светлая щель. */
vec3 airAt(vec3 d) {
    float up = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, pow(up, 0.5));
    float side = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz)), 0.0);
    float slit = pow(side, 4.0) * exp(-pow((up - 0.10) / 0.11, 2.0));
    return c + uSunCol * slit * 1.5 * (0.75 + 0.5 * textureLod(uNoise, vec2(d.x * 0.7, d.y * 3.0), 0.0).r);
}
vec3 skyAt(vec3 d, float soft) {
    vec4 k = textureLod(uSkyline, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.5), 0.0);
    float e = d.y / max(length(d.xz), 0.05);
    vec3 town = mix(k.rgb * uAmbient * 0.8, uHorizon * 0.55, 0.45);
    return mix(airAt(d), town, smoothstep(soft, -soft, e - k.a) * smoothstep(0.62, 0.30, k.a));
}
/** Свет огней на площади: кино и город гаснут порознь. */
vec3 glowAt(vec2 p) {
    vec2 uv = (p - vec2(${f2(LIT.cx)}, ${f2(LIT.cz)})) / vec2(${f2(LIT.x)}, ${f2(LIT.z)}) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec3(0.0);
    vec3 a = textureLod(uGlowCinema, uv, 0.0).rgb * (1.0 - uDark);
    return (a + textureLod(uGlowTown, uv, 0.0).rgb) * (1.0 - uLost);
}
/** Зелень брошенного города: ползёт от земли и с крыш. */
float mossAt(vec3 p, vec3 n) {
    if (uLost < 0.02) return 0.0;
    float a = texture2D(uNoise, vec2(p.x + p.z * 0.7, p.y) * 0.061).r;
    float b = texture2D(uNoise, p.xz * 0.23).r;
    return smoothstep(0.86, 1.12, uLost * 1.22 + (a - 0.5) * 1.5 + (b - 0.5) * 0.5 + n.y * 0.16 - min(p.y, 60.0) * 0.006) * smoothstep(0.02, 0.3, uLost);
}
vec3 mossTone(vec3 p) {
    if (uLost < 0.02 && p.z > -240.0) return vec3(0.0);
    // Разные масштабы и повороты, чтобы узор не повторялся
    float a = texture2D(uNoise, vec2(p.x * 0.8 + p.z * 0.6, p.z * 0.8 - p.x * 0.6) * 0.037 + p.y * 0.05).r;
    float b = texture2D(uNoise, p.xz * 0.23 + p.y * 0.17).r;
    float c = texture2D(uNoise, vec2(p.x * 0.6 - p.z * 0.8, p.z * 0.6 + p.x * 0.8) * 1.3 + p.y * 0.6).r;
    vec3 leaf = mix(vec3(0.026, 0.046, 0.016), vec3(0.090, 0.130, 0.040), a * 0.5 + b * 0.5);
    leaf = mix(leaf, vec3(0.135, 0.115, 0.055), smoothstep(0.52, 0.70, a * 0.7 + b * 0.35) * 0.5);
    return leaf * (0.45 + 1.0 * c);
}
`;

const uniformsOf = () => ({ ...MUMBAI, ...CLOUDS });

/** MeshStandard с нашим цветом, нормалью, шероховатостью и свечением; veil — вершины тонут в туче. */
function surface(options, { key, attributes = '', varyings = '', begin = '', pass = '', extra = '', uniforms = '', body, veil = false }) {
    MUMBAI.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial(options);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniformsOf());
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uEqual;\nuniform float uLost;\nvarying vec3 vW;\nvarying vec3 vWN;\n${attributes}\n${varyings}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWN = normal;\n${begin}`)
            .replace('#include <project_vertex>', `${WORLD}\n${pass}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${MUMBAI_COMMON}\n${veil ? PANORAMA_MAP : ''}\n${uniforms}\n${extra}\nvarying vec3 vW;\nvarying vec3 vWN;\n${varyings}\nvec3 mGlow;\nvec3 mN;\nfloat mRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\nmGlow = vec3(0.0);\nmN = normalize(vWN);\nmRough = 0.8;\n${body}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(mN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGlow;');
        if (veil) {
            // Башня растворяется ровно в той туче, что нарисована за ней
            shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
                {
                    vec3 d = normalize(vW - cameraPosition);
                    float torn = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 1.6) * 0.006 + uTime * vec2(0.0011, 0.0)).r;
                    float in_ = smoothstep(${f2(CLOUD - 30)}, ${f2(CLOUD + 34)}, vW.y + (torn - 0.5) * 64.0);
                    if (in_ > 0.004) {
                        vec4 c = panoramaAt(d);
                        gl_FragColor.rgb = mix(gl_FragColor.rgb, c.rgb + airAt(d) * (1.0 - c.a), in_);
                    }
                }`);
        }
    };
    material.customProgramCacheKey = () => `mumbai-${key}`;
    return material;
}

/** Предметы: ловят свет площади, а в брошенном городе зарастают; moss — насколько. */
export const createThingMaterial = ({ form = '', dark = 'uLost', moss = 1, ...rest } = {}) => thingMaterial({
    key: 'mumbai', env: MUMBAI, common: MUMBAI_COMMON, dark, form,
    paint: form === 'people' || !moss ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, mossTone(vW), mossAt(vW, normalize(vWN)) * step(vGlow, 59.0) * ' + moss.toFixed(2) + ');',
    light: `
        ${form === 'people' ? `if (vGlow > 4.5) diffuseColor.rgb = vCoat.a > 0.86 ? vCoat.rgb * 0.82 : vec3(0.016, 0.012, 0.011);
        // Дождь гасит краски
        else if (vGlow > 2.5 && vGlow < 3.5) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), diffuseColor.rgb, 0.82) * 0.72;
        if (vGlow > 3.5 && vGlow < 4.5) {
            float u = fract(vCoat.a * 31.7);
            diffuseColor.rgb = u < 0.72 ? vec3(0.022, 0.022, 0.026) : u < 0.81 ? vec3(0.035, 0.10, 0.30) : u < 0.89 ? vec3(0.30, 0.035, 0.05) : u < 0.95 ? vec3(0.42, 0.26, 0.03) : vec3(0.07, 0.26, 0.17);
            // Мокрый купол блестит под небом
            vec3 f = normalize(cross(dFdx(vW), dFdy(vW)));
            vec3 look = normalize(vW - cameraPosition);
            thingGlow += airAt(reflect(look, f)) * (0.03 + 0.35 * pow(1.0 - abs(dot(look, f)), 4.0));
        }` : ''}
        ${form === 'people' ? '' : `// Погасшая лампа — серое стекло
        if (vGlow > 0.05 && vGlow < 39.0) diffuseColor.rgb *= 1.0 - 0.9 * ${dark};`}
        thingGlow += diffuseColor.rgb * glowAt(vW.xz) * exp(-max(vW.y - 3.0, 0.0) * 0.10) * ${form === 'people' ? '0.5' : '0.36'};`,
    ...rest,
});

// ─── Дома и крыши ───────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.02);
    vec2 p = vWall.xy;
    vec3 n = normalize(vWN);
    vec3 ray = normalize(vW - cameraPosition);
    float w = max(length(fwidth(vW)) * 0.6, 0.003);
    vec4 stain = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.35) * 0.05);
    vec4 grit = texture2D(uNoise, vec2(vW.x + vW.z * 1.3, vW.y) * 0.31);
    float alive = 1.0 - uLost;
    // Чёрные потёки: муссон красит бетон сверху вниз
    float streak = texture2D(uNoise, vec2((vW.x + vW.z) * 0.36, vW.y * 0.013 + seed * 0.1)).r;
    vec3 wall = diffuseColor.rgb * (0.70 + 0.42 * stain.r) * (0.92 + 0.16 * grit.r);
    float glass = 0.0;
    vec3 lamp = vec3(0.0);
    float rough = 0.8;
    bool huts = seed < 1000.0;

    if (kind > 8.5 && huts) {
        // Лист гофры, внахлёст, у каждого свой возраст
        float turn = (fract(vStyle.y) - 0.5) / 0.4;
        vec2 q = vec2(cos(turn) * vW.x + sin(turn) * vW.z, -sin(turn) * vW.x + cos(turn) * vW.z);
        vec2 sheet = vec2(q.x / 1.05, q.y / 2.3);
        vec2 id = floor(sheet);
        float age = hash2(id + seed);
        float near = falloff(0.16, 0.045, w);
        float wave = sin(q.x * 27.0);
        vec4 rn = texture2D(uNoise, vW.xz * 0.11 + seed * 0.13);
        vec4 rf = texture2D(uNoise, vec2(q.x * 0.9, q.y * 0.22));
        vec3 tin = mix(diffuseColor.rgb, vec3(0.34, 0.37, 0.39), step(0.62, age) * 0.75);
        tin *= 0.62 + 0.55 * hash2(id * 1.7 + seed);
        float rust = smoothstep(0.50, 0.72, rn.r * 0.55 + rf.r * 0.5 + (age - 0.5) * 0.28);
        tin = mix(tin, mix(vec3(0.19, 0.075, 0.032), vec3(0.33, 0.155, 0.07), rf.g), rust * 0.9);
        vec2 f = fract(sheet);
        tin *= 1.0 - 0.5 * max(1.0 - smoothstep(0.0, 0.05 + w, f.x), 1.0 - smoothstep(0.0, 0.03 + w * 0.5, f.y)) * falloff(0.5, 0.15, w);
        tin *= 1.0 - 0.18 * near * (0.5 - 0.5 * wave);
        wall = tin;
        vec2 side = vec2(cos(turn), sin(turn)) * cos(q.x * 27.0) * 0.55 * near;
        vec2 run = (texture2D(uNoise, vW.xz * 0.6 + uTime * vec2(0.02, 0.05)).yz - 0.5) * 0.16;
        mN = normalize(vec3(-side.x - run.x, 1.0, -side.y - run.y));
        float NV = clamp(-dot(ray, mN), 0.02, 1.0);
        // Мокрый металл: под скользящим взглядом крыша становится небом
        vec3 R = reflect(ray, mN);
        float F = (0.05 + 0.80 * pow(1.0 - NV, 4.6)) * mix(1.0, 0.45, rust);
        mGlow = airAt(vec3(R.x, abs(R.y), R.z)) * F * 0.95;
        rough = 0.42;
    } else if (kind > 8.5) {
        // Плоский бетон: лужи стоят в низинах
        vec4 r0 = texture2D(uNoise, vW.xz * 0.045 + seed * 0.1);
        vec4 r1 = texture2D(uNoise, vW.xz * 0.4);
        float pool = smoothstep(0.50, 0.58, r0.r) * step(0.9, n.y);
        wall = mix(vec3(0.20, 0.195, 0.185), diffuseColor.rgb, 0.30) * (0.55 + 0.6 * r1.r) * (1.0 - 0.45 * pool);
        vec3 N2 = normalize(vec3((r1.y - 0.5) * 0.12, 1.0, (r1.z - 0.5) * 0.12));
        vec3 R = reflect(ray, N2);
        mGlow = airAt(vec3(R.x, abs(R.y), R.z)) * pow(1.0 - max(-dot(ray, N2), 0.02), 4.0) * mix(0.25, 0.9, pool) * step(0.5, n.y);
        rough = 0.55;
    } else if (kind < 0.5) {
        // Стена лачуги: гофра, доски или крашеная штукатурка
        float sort = hash1(seed * 1.3);
        float groove = sort < 0.45 ? sin(p.x * 26.0) : sort < 0.7 ? step(0.88, fract(p.x * 5.0)) * 2.0 - 1.0 : 0.0;
        wall = mix(vec3(dot(wall, vec3(0.34, 0.5, 0.16))), wall, 0.62) * (0.98 + 0.12 * groove * falloff(0.14, 0.04, w));
        // Сырость поднимается от земли
        wall *= 0.62 + 0.38 * smoothstep(0.2, 2.2, p.y + (grit.r - 0.5) * 1.6);
        wall = mix(wall, vec3(0.20, 0.09, 0.05), smoothstep(0.55, 0.75, stain.r * 0.6 + grit.r * 0.45) * 0.6);
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 2.1 + 0.5)), 2.5);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float some = step(0.34, hash2(id + seed));
        float door = step(id.y, 0.5) * step(0.6, hash2(id * 3.1 + seed));
        float win = within(f.x, 0.30, 0.68, fw.x) * within(f.y, mix(0.42, 0.10, door), 0.82, fw.y) * some;
        float on = step(0.60, hash2(id * 1.9 + seed * 0.7));
        glass = win;
        vec3 tone = mix(vec3(1.0, 0.56, 0.22), vec3(0.75, 0.95, 1.0), step(0.80, hash2(id + seed * 2.0)));
        lamp = tone * win * on * (0.55 + 0.6 * hash2(id + 5.0)) * (0.72 + 0.28 * within(f.x, 0.32, 0.47, fw.x));
    } else if (kind < 1.5) {
        // Старый бетонный дом: окна в решётках, кондиционеры, чёрная плесень
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 2.9 + 0.5)), 3.05);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float win = within(f.x, 0.18, 0.74, fw.x) * within(f.y, 0.30, 0.80, fw.y) * step(0.12, hash2(id + seed));
        float slab = within(f.y, 0.0, 0.12, fw.y);
        float ac = within(f.x, 0.78, 0.96, fw.x) * within(f.y, 0.34, 0.58, fw.y) * step(0.45, hash2(id + seed * 2.0));
        wall = mix(wall, vec3(0.045, 0.047, 0.042), smoothstep(0.46, 0.80, streak + 0.12 * slab) * 0.62);
        wall *= 1.0 + 0.16 * slab;
        wall = mix(wall, vec3(0.36, 0.36, 0.34), ac);
        glass = win;
        float on = step(0.52, hash2(id * 1.3 + seed));
        float grill = 1.0 - 0.6 * step(0.8, fract(f.x * 11.0)) * falloff(0.2, 0.05, w);
        lamp = mix(vec3(1.0, 0.60, 0.26), vec3(0.72, 0.92, 1.0), step(0.72, hash2(id + seed * 3.0))) * win * on * grill * (0.22 + 0.42 * hash2(id * 2.7));
    } else if (kind < 2.5) {
        // Стекло делового квартала: ленты этажей
        vec2 q = p / vec2(1.3, 3.3);
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float pane = within(f.x, 0.05, 0.95, fw.x) * within(f.y, 0.16, 0.98, fw.y);
        wall = mix(vec3(0.17, 0.18, 0.19), diffuseColor.rgb * 0.25, 0.5);
        glass = pane;
        float row = step(0.42, hash2(vec2(id.y, seed)));
        lamp = mix(vec3(0.95, 0.86, 0.66), vec3(0.72, 0.88, 1.0), hash2(vec2(id.y, seed + 3.0))) * pane * row * step(0.45, hash2(vec2(floor(id.x / 3.0), id.y + seed))) * 0.34;
        rough = 0.3;
    } else if (kind < 3.5) {
        // Дорогой жилой дом: балконы лентами, за ними свет
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 2.9 + 0.5)), 3.2);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float deck = within(f.y, 0.0, 0.10, fw.y);
        float rail = within(f.y, 0.10, 0.36, fw.y) * step(0.2, hash1(id.x + seed));
        float pane = within(f.x, 0.06, 0.94, fw.x) * within(f.y, 0.12, 0.90, fw.y);
        wall = mix(wall * 0.85, diffuseColor.rgb * 1.05, deck);
        glass = pane * (1.0 - rail * 0.4);
        lamp = mix(vec3(1.0, 0.70, 0.36), vec3(1.0, 0.86, 0.62), hash2(id + 7.0)) * pane * step(0.64, hash2(id + seed)) * (0.16 + 0.42 * hash2(id * 1.7)) * (1.0 - 0.45 * rail);
    } else if (kind < 4.5) {
        // Новый квартал: балкон у каждой семьи, вода и свет
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 3.4 + 0.5)), 3.2);
        vec2 q = p / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float win = within(f.x, 0.14, 0.46, fw.x) * within(f.y, 0.30, 0.80, fw.y);
        float niche = within(f.x, 0.54, 0.92, fw.x) * within(f.y, 0.06, 0.84, fw.y);
        float rail = niche * within(f.y, 0.06, 0.36, fw.y);
        wall = diffuseColor.rgb * (0.92 + 0.12 * stain.r) * 1.35;
        wall = mix(wall, vec3(0.62, 0.60, 0.55), within(f.y, 0.0, 0.06, fw.y));
        wall = mix(wall, wall * 0.42, niche * (1.0 - rail));
        wall = mix(wall, vec3(0.66, 0.64, 0.58) * (0.75 + 0.25 * step(0.5, fract(f.x * 14.0))), rail);
        glass = win;
        lamp = vec3(1.0, 0.68, 0.34) * (win * step(0.42, hash2(id + seed)) * (0.25 + 0.4 * hash2(id * 3.3)) + niche * (1.0 - rail) * step(0.34, hash2(id * 2.1 + seed)) * 0.42);
    } else if (kind < 5.5) {
        // Крашеная штукатурка: осыпается, под карнизами темнеет
        wall = mix(wall, wall * 0.35, smoothstep(0.50, 0.80, streak) * 0.7);
        float peel = smoothstep(0.66, 0.72, stain.r * 0.6 + grit.r * 0.42);
        wall = mix(wall, vec3(0.30, 0.27, 0.23) * (0.8 + 0.4 * grit.g), peel * 0.7);
        wall *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.04 + w, abs(fract(p.y / 3.3) - 0.5) * 3.3)) * step(6.0, vWall.w);
    } else {
        // Недостроенный каркас: пустые этажи, редкая лампа рабочих
        vec2 bay = vec2(vWall.z / max(1.0, floor(vWall.z / 5.0 + 0.5)), 3.4);
        vec2 q = p / bay;
        vec2 f = fract(q);
        vec2 fw = fwidth(q) + 0.004;
        float open_ = within(f.x, 0.08, 0.92, fw.x) * within(f.y, 0.12, 1.02, fw.y);
        wall = mix(vec3(0.30, 0.295, 0.28) * (0.7 + 0.5 * stain.r), vec3(0.035, 0.038, 0.042), open_);
        lamp = vec3(1.0, 0.84, 0.6) * open_ * step(0.90, hash2(floor(q) + seed)) * 0.6;
    }

    if (kind < 8.0) {
        vec3 R = reflect(ray, normalize(n + (grit.xyz - 0.5) * 0.10));
        float F = 0.09 + 0.75 * pow(1.0 - max(-dot(ray, n), 0.0), 3.0);
        mGlow = airAt(vec3(R.x, abs(R.y), R.z)) * F * glass * (kind > 1.5 && kind < 3.5 ? 1.0 : 0.4) + lamp * alive;
        wall = mix(wall, vec3(0.020, 0.024, 0.028), glass * 0.92);
        // Низ проулка темнее крыш
        wall *= mix(1.0, 0.70 + 0.30 * smoothstep(0.0, 4.0, p.y), step(kind, 0.5));
    }
    // Огни площади достают до ближних фасадов
    mGlow += wall * glowAt(vW.xz + n.xz * 2.2) * exp(-max(vW.y - 4.0, 0.0) * 0.075) * 0.34;
    float moss = mossAt(vW, n);
    wall = mix(wall, mossTone(vW), moss);
    mGlow *= 1.0 - moss;
    diffuseColor.rgb = max(wall, vec3(0.001));
    if (kind < 8.5 || !huts) mN = n;
    mRough = mix(rough, 1.0, moss);
}
`;

export function createCityMaterial() {
    return surface({ vertexColors: true, metalness: 0 }, {
        key: 'city',
        attributes: 'attribute vec4 aWall;\nattribute vec3 aStyle;',
        varyings: 'varying vec4 vWall;\nvarying vec3 vStyle;',
        // Каждый дом уходит под землю или поднимается в свой черёд
        begin: 'float late = fract(sin(floor(aStyle.y + 0.02) * 12.9898) * 43758.5453) * 0.5;\ntransformed.y += aStyle.z * smoothstep(late, late + 0.5, uEqual);',
        pass: 'vWall = aWall;\nvStyle = aStyle;',
        body: FACADE,
        veil: true,
    });
}

// ─── Земля ──────────────────────────────────────────────────────────────────

const TRACKS = RAIL.tracks.map((z) => `bed = max(bed, within(p.y, ${f2(z - 1.45)}, ${f2(z + 1.45)}, w));`).join('\n    ');
const LAND = /* glsl */ `
{
    vec2 p = vW.xz;
    float dist = length(vW - cameraPosition);
    vec3 ray = (vW - cameraPosition) / dist;
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.6 + 0.01;
    vec4 n0 = texture2D(uNoise, p * 0.017);
    vec4 n1 = texture2D(uNoise, p.yx * 0.093);
    vec4 n2 = texture2D(uNoise, p * 0.71);
    // Проулки: утоптанная грязь, вода в колеях
    vec3 mud = mix(vec3(0.085, 0.066, 0.050), vec3(0.165, 0.135, 0.105), n1.r) * (0.75 + 0.5 * n2.r);
    float pool = smoothstep(0.47, 0.56, n0.r * 0.35 + n1.g * 0.7);
    vec3 base = mix(mud, mud * 0.55, pool);
    // Полотно: щебень, шпалы, масло между рельсами
    float rails = within(p.y, ${f2(RAIL.z1 - 0.6)}, ${f2(RAIL.z0 + 0.5)}, w + 0.4);
    float bed = 0.0;
    ${TRACKS}
    vec3 stone = mix(vec3(0.070, 0.064, 0.060), vec3(0.20, 0.18, 0.165), n2.r * 0.6 + n2.a * 0.5) * (0.8 + 0.4 * n1.r);
    float tie = step(0.58, fract(p.x / 0.66)) * bed * falloff(0.4, 0.08, w);
    stone = mix(stone, vec3(0.115, 0.108, 0.100), tie * 0.75);
    stone = mix(stone, vec3(0.075, 0.048, 0.030), bed * 0.45 * n1.r);
    float ditch = rails * (1.0 - bed) * smoothstep(0.50, 0.58, n1.g * 0.6 + n0.r * 0.4);
    base = mix(base, stone, rails);
    pool = mix(pool, ditch, rails);
    // «Солидарность»: дворы вымощены и засажены
    float yard = uEqual * (1.0 - rails) * step(p.y, ${f2(RAIL.z1 - 1)});
    vec2 slab = abs(fract(p / 1.4) - 0.5);
    vec3 pave = vec3(0.30, 0.275, 0.235) * (0.75 + 0.4 * hash2(floor(p / 1.4))) * (1.0 - 0.3 * smoothstep(0.44, 0.48, max(slab.x, slab.y)) * falloff(0.3, 0.06, w));
    vec3 lawn = mix(vec3(0.040, 0.085, 0.022), vec3(0.095, 0.155, 0.045), n2.r);
    base = mix(base, mix(pave, lawn, smoothstep(0.42, 0.47, n0.g * 0.6 + n1.b * 0.4)), yard);
    pool *= 1.0 - yard * 0.75;
    // Берег: чёрный ил
    float shore = falloff(1.4, -0.6, vW.y - ${f2(SEA)});
    base = mix(base, vec3(0.050, 0.046, 0.042) * (0.7 + 0.6 * n1.r), shore);
    float green = max(mossAt(vW + vec3(0.0, 0.0, 3.0), vec3(0.0, 1.0, 0.0)), smoothstep(-250.0, -300.0, p.y) * 0.7);
    base = mix(base, mossTone(vW), green);
    diffuseColor.rgb = base;
    vec2 tilt = (n2.yz - 0.5) * mix(0.5, 0.05, pool);
    mN = normalize(normalize(vWN) - vec3(tilt.x, 0.0, tilt.y));
    vec3 R = reflect(ray, mN);
    float F = 0.03 + 0.97 * pow(1.0 - clamp(-dot(ray, mN), 0.02, 1.0), 4.5);
    mGlow = airAt(vec3(R.x, abs(R.y), R.z)) * F * mix(0.12, 0.85, pool) * (1.0 - green) + base * glowAt(p) * 0.9;
    mRough = mix(0.85, 0.3, pool);
}
`;
export const createLandMaterial = () => surface({ metalness: 0 }, { key: 'land', body: LAND });

/** Бухта в шторм: свинцовая вода, рваная зыбь, дождь. */
export const bayFragment = /* glsl */ `
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
${MUMBAI_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return texture2D(uNoise, p * s + v * uTime).yz - 0.5; }
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 g = ripple(p, 0.011, vec2(0.006, 0.009)) * 0.24 + ripple(p.yx, 0.043, vec2(-0.012, 0.016)) * 0.22 * falloff(700.0, 160.0, dist) + ripple(p, 0.16, vec2(0.03, 0.04)) * 0.16 * falloff(320.0, 90.0, dist);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float F = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.02), 5.0) * 0.8;
    vec3 R = reflect(-V, N);
    vec3 col = mix(vec3(0.052, 0.066, 0.062) * (uAmbient * 2.4 + uSunCol * 0.4), airAt(normalize(vec3(R.x, abs(R.y) + 0.02, R.z))), F);
    float crest = smoothstep(0.70, 0.84, texture2D(uNoise, p * 0.021 + uTime * vec2(0.006, 0.008)).r * 0.6 + texture2D(uNoise, p.yx * 0.11 - uTime * 0.012).r * 0.5);
    col = mix(col, uHorizon * 0.9, crest * 0.5);
    gl_FragColor = vec4(mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, dist)), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Мокрая площадь ─────────────────────────────────────────────────────────

const [NEAR_ROAD, FAR_ROAD] = [ROADS[1].z + 2, ROADS[0].z - 2];
export const squareFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uFog;
uniform vec2 uFogRange;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${MUMBAI_COMMON}
/** Круги от капель: в каждой клетке свой, со своим временем. */
vec2 drops(vec2 p, float t) {
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float life = fract(t + hash2(id));
    float n = floor(t + hash2(id));
    vec2 d = f - (vec2(hash2(id + n), hash2(id.yx + n * 1.7)) - 0.5) * 0.5;
    float r = length(d);
    return d / max(r, 0.02) * sin((r - life * 0.45) * 60.0) * exp(-pow((r - life * 0.45) * 13.0, 2.0)) * (1.0 - life);
}
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.7 + 0.004;
    float near = falloff(60.0, 16.0, dist);
    vec4 n0 = texture2D(uNoise, p * 0.021);
    vec4 n1 = texture2D(uNoise, p.yx * 0.11);
    vec4 n2 = texture2D(uNoise, p * 0.9);
    vec4 n3 = texture2D(uNoise, p.yx * 4.7);

    float road = within(p.y, ${f2(FAR_ROAD)}, ${f2(NEAR_ROAD)}, w);
    vec3 asphalt = vec3(0.040, 0.041, 0.043) * (0.7 + 0.6 * n1.r) * (1.0 + (n3.a - 0.5) * 0.8 * near);
    asphalt *= 1.0 - 0.32 * smoothstep(0.55, 0.57, n0.r);
    asphalt = mix(asphalt, vec3(0.115, 0.080, 0.055), smoothstep(0.60, 0.72, n1.g * 0.5 + n2.r * 0.45) * 0.4);
    float worn = smoothstep(0.24, 0.50, n2.r * 0.55 + n1.r * 0.45);
    float mid = ${f2((FAR_ROAD + NEAR_ROAD) / 2)};
    float paint = within(p.y, mid - 0.07, mid + 0.07, w) * step(0.42, fract(p.x / 6.0));
    paint = max(paint, within(p.x, 1.2, 5.4, w) * step(0.5, fract(p.y / 1.1)) * within(p.y, ${f2(FAR_ROAD + 0.4)}, ${f2(NEAR_ROAD - 0.4)}, w));
    asphalt = mix(asphalt, vec3(0.44, 0.43, 0.38), paint * mix(0.25, 0.9, worn));

    // Площадь вымощена тёмным кудаппским камнем, часть плит переложена
    vec2 grid = p / vec2(0.86, 0.58);
    grid.x += floor(grid.y) * 0.5;
    vec2 cell = floor(grid);
    vec2 e = min(fract(grid), 1.0 - fract(grid)) * vec2(0.86, 0.58);
    float seam = 1.0 - smoothstep(0.008, 0.012 + w * 1.3, min(e.x, e.y));
    vec3 slab = mix(vec3(0.060, 0.066, 0.074), vec3(0.120, 0.116, 0.108), hash2(cell)) * (0.72 + 0.55 * n1.r) * (0.86 + 0.28 * n2.r);
    slab = mix(slab, vec3(0.150, 0.112, 0.078), step(0.90, hash2(cell + 4.0)) * 0.7);
    slab *= 1.0 - 0.55 * seam * falloff(0.12, 0.03, w);
    vec3 base = mix(slab, asphalt, road);
    // Рассыпанные лепестки бархатцев у цветочницы
    vec2 pc = p * 5.0;
    float petal = step(0.80, hash2(floor(pc))) * (1.0 - smoothstep(0.18, 0.3, length(fract(pc) - 0.5))) * falloff(4.2, 0.6, length(p - vec2(-14.4, 6.2)));
    base = mix(base, mix(vec3(0.75, 0.30, 0.02), vec3(0.80, 0.55, 0.04), hash2(floor(pc) + 3.0)), petal * (1.0 - uLost));
    // Ограждение эпидемии: круги дистанции на плитах
    vec2 ring2 = vec2(mod(p.x + 26.0, 2.6) - 1.3, p.y - 7.2);
    float ring_ = within(length(ring2), 0.52, 0.64, w) * step(p.x, -5.0) * step(-24.0, p.x);
    base = mix(base, vec3(0.62, 0.55, 0.12), ring_ * smoothstep(0.3, 0.8, uPlague) * 0.9);

    float puddle = smoothstep(0.49, 0.58, n0.r * 0.58 + n1.r * 0.42) * mix(0.9, 1.0, road);
    vec2 g = (n3.yz - 0.5) * 0.24 * near + (n2.yz - 0.5) * 0.15;
    g *= 1.0 - puddle * 0.93;
    g += (drops(p * 1.5, uTime * 1.4) + drops(p * 2.3 + 7.0, uTime * 1.8) + drops(p * 3.1 + 3.0, uTime * 1.6)) * 0.20 * near * mix(0.35, 1.0, puddle);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = clamp(dot(N, V), 0.02, 1.0);
    float F = 0.055 + 0.945 * pow(1.0 - NV, 4.2);

    vec3 light = glowAt(p);
    vec3 col = base * mix(1.0, 0.6, puddle) * (mix(vec3(dot(light, vec3(0.33))), light, 0.72) * 0.6 + uAmbient * 1.3 + uSunCol * 0.18);

    vec3 refl;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.09, -N.z * 0.15);
        float rough = 1.0 - puddle * 0.92;
        float jitter = texture2D(uNoise, gl_FragCoord.xy / 64.0).a - 0.5;
        refl = vec3(0.0);
        float sum = 0.0;
        for (int i = -3; i <= 3; i++) {
            float k = (float(i) + jitter * 0.9) / 3.0;
            float weight = exp(-k * k * 1.6);
            refl += min(textureLod(tDiffuse, clamp(uv + vec2(0.0, k * 0.09 * rough), 0.002, 0.998), rough * 3.0).rgb, vec3(6.0)) * weight;
            sum += weight;
        }
        refl /= sum;
    #else
        vec2 away = -normalize(V.xz);
        vec3 lamps = vec3(0.0);
        for (int i = 0; i < 5; i++) {
            float k = 2.0 + float(i) * float(i) * 1.7 + float(i) * 1.8;
            lamps += glowAt(p + away * k + g * 14.0) * (1.05 - float(i) * 0.08);
        }
        float bright = max(lamps.r, max(lamps.g, lamps.b));
        lamps = max(mix(vec3(bright), lamps, 1.15), 0.0) * smoothstep(0.2, 3.2, bright) * (0.25 + 0.6 * puddle) * 0.62;
        vec3 R = reflect(-V, N);
        refl = lamps + skyAt(vec3(R.x, abs(R.y) + 0.01, R.z), 0.08) * mix(0.35, 1.0, puddle);
    #endif
    col += refl * F * mix(0.62, 1.05, puddle) * 1.15;
    float moss = mossAt(vec3(p.x, 0.0, p.y), vec3(0.0, 1.0, 0.0)) * (1.0 - puddle * 0.85) * mix(1.0, 0.55 + 0.6 * smoothstep(0.42, 0.58, n1.b * 0.6 + n2.r * 0.4), road);
    // Трава сперва берёт швы между плитами
    moss = max(moss * smoothstep(0.30, 0.52, n1.r * 0.6 + n2.r * 0.4), seam * (1.0 - road) * smoothstep(0.2, 0.7, uLost));
    col = mix(col, mossTone(vec3(p.x, 0.0, p.y)) * (uAmbient * 2.2 + uSunCol * 0.4), moss);
    gl_FragColor = vec4(mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, dist)), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Вывески ────────────────────────────────────────────────────────────────

/** Краска, неон и световые короба. Рваные афиши остаются, когда кино уходит. */
export const createBoardMaterial = () => surface({ metalness: 0, side: THREE.DoubleSide }, {
    key: 'boards',
    attributes: 'attribute vec4 aBoard;\nattribute vec2 aKind;',
    varyings: 'varying vec4 vBoard;\nvarying vec2 vKind;',
    pass: 'vBoard = aBoard;\nvKind = aKind;',
    uniforms: 'uniform sampler2D uBoards;',
    body: /* glsl */ `
{
    vec3 ink = texture2D(uBoards, vBoard.xy).rgb;
    float show = vKind.y;
    float off = max(uDark * show, uLost);
    vec4 tear = texture2D(uNoise, vW.xy * vec2(0.09, 0.05) + show);
    vec4 fine = texture2D(uNoise, vW.xy * 0.7);
    if (vKind.x > 0.5 && vKind.x < 1.5) {
        // Неон: без тока остаётся серая трубка
        float tube = max(ink.r, max(ink.g, ink.b));
        if (tube < 0.05 + off * 0.75) discard;
        float buzz = 0.93 + 0.07 * step(0.12, fract(sin(floor(uTime * 11.0)) * 917.3));
        diffuseColor.rgb = vec3(0.22) * off;
        mGlow = ink * ink * 1.5 * buzz * (1.0 - off);
    } else {
        float paper = show * step(vKind.x, 0.5);
        float gone = smoothstep(0.0, 1.0, off) * (0.58 + 0.10 * paper);
        float hole = (tear.r * 0.7 + fine.r * 0.3) * mix(1.0, 0.75 + 0.5 * vBoard.w, paper);
        if (paper > 0.5 && hole < gone - 0.10) discard;
        ink *= 1.0 - 0.35 * smoothstep(0.55, 0.8, texture2D(uNoise, vec2(vW.x * 0.5, vW.y * 0.03)).r) * step(vKind.x, 0.5);
        vec3 grey = vec3(dot(ink, vec3(0.3, 0.55, 0.15)));
        ink = mix(ink, grey * 0.34 + vec3(0.015), off * 0.8);
        ink = mix(ink, vec3(0.32, 0.30, 0.26), paper * off * smoothstep(gone - 0.04, gone - 0.10, hole));
        diffuseColor.rgb = ink;
        // Афишу освещают прожекторы снизу, короба светят сами
        mGlow = ink * (vKind.x > 1.5 ? 0.40 : paper * mix(0.52, 0.26, vBoard.w)) * (1.0 - off);
        mGlow += ink * glowAt(vW.xz + 1.0) * 0.16;
    }
    mRough = 0.5;
}
`,
});

// ─── Съёмка ─────────────────────────────────────────────────────────────────

/**
 * Танцоры: руки поднимаются от плеча, шаг, бёдра, юбка — всё из времени.
 * aLook: кожа и сдвиг по счёту, aCoat: костюм и рисунок рук.
 */
export const createDancerMaterial = () => surface({ vertexColors: true, metalness: 0, side: THREE.DoubleSide }, {
    key: 'dance',
    attributes: 'attribute float aGlow;\nattribute vec4 aLook;\nattribute vec4 aCoat;',
    varyings: 'varying float vPart;\nvarying vec4 vLook;\nvarying vec4 vCoat;',
    begin: /* glsl */ `
    {
        vPart = aGlow;
        vLook = aLook;
        vCoat = aCoat;
        float beat = uTime * 6.6 + aLook.w;
        // Каждые восемь счётов — новое движение, переход мягкий
        float bar = beat / 25.13;
        float move = mod(floor(bar), 3.0);
        float mixin = smoothstep(0.0, 0.08, fract(bar));
        float s = aGlow > 6.5 ? 1.0 : -1.0;
        float a0 = 0.35 + 0.95 * sin(beat * 0.5) * s;
        float a1 = 1.15 + 0.28 * sin(beat);
        float a2 = s > 0.0 ? 1.25 : -0.35 + 0.2 * sin(beat);
        float now = move < 0.5 ? a0 : move < 1.5 ? a1 : a2;
        float was = move < 0.5 ? a2 : move < 1.5 ? a0 : a1;
        float lift = mix(was, now, mixin);
        float swing = 0.45 + 0.35 * sin(beat * 0.5 + 1.0) * s;
        if (aGlow > 5.5) {
            vec3 v = transformed - vec3(0.0, 0.8, s * 0.1);
            float e = v.z * s;
            // Локоть согнут: дальняя половина руки уходит вверх сильнее
            float elbow = lift + smoothstep(0.12, 0.2, e) * 0.55 * (0.5 + 0.5 * cos(beat * 0.5));
            vec2 r = vec2(e * cos(elbow) - v.y * sin(elbow), e * sin(elbow) + v.y * cos(elbow));
            transformed = vec3(v.x * cos(swing) + r.x * sin(swing), 0.8 + r.y, s * (0.1 + r.x * cos(swing) - v.x * sin(swing)));
        }
        float leg = step(0.5, aGlow) * step(aGlow, 2.5);
        float side = aGlow < 1.5 ? 1.0 : -1.0;
        float low = clamp((0.5 - position.y) / 0.5, 0.0, 1.0);
        transformed.x += leg * low * sin(beat * 0.5) * side * 0.14;
        transformed.y += leg * low * low * max(cos(beat * 0.5) * side, 0.0) * 0.10;
        transformed.z += leg * low * side * -0.03;
        if (aGlow > 3.5 && aGlow < 4.5) {
            float hem = clamp((0.56 - position.y) / 0.5, 0.0, 1.0);
            float flare = 1.0 + hem * (0.25 + 0.35 * max(sin(beat * 0.25), 0.0));
            transformed.xz *= flare;
            transformed.y += hem * (flare - 1.0) * 0.16;
            transformed.x += sin(beat + position.y * 5.0) * 0.035 * hem;
            transformed.z += cos(beat + position.y * 4.0) * 0.045 * hem;
        }
        // Бёдра и плечи ходят в разные стороны
        float hips = sin(beat) * 0.030;
        transformed.z += hips * (1.0 - abs(position.y - 0.52) * 1.6) - hips * 0.6 * smoothstep(0.65, 0.85, position.y);
        transformed.y += abs(sin(beat)) * 0.018 * (1.0 - leg * low);
    }`,
    body: /* glsl */ `
{
    vec3 cloth = vCoat.rgb;
    vec3 skin = vLook.rgb;
    float part = floor(vPart + 0.5);
    vec3 c = skin;
    if (part > 4.5 && part < 5.5) c = vec3(0.016, 0.010, 0.010);
    else if (part > 3.5 && part < 4.5) c = vColor.b > 0.6 ? cloth : vec3(0.72, 0.46, 0.10);
    else if (part > 2.5 && part < 3.5) c = cloth * 0.86;
    else if (part > 0.5 && part < 2.5) c = mix(vec3(0.60, 0.56, 0.50), cloth * 0.4, step(0.5, vCoat.a));
    else if (part > 5.5) c = vColor.r > 0.9 ? cloth : skin;
    diffuseColor.rgb = c;
    // Приборы бьют с двух сторон: розовый слева, синий справа, тёплый от камеры
    vec3 n = normalize(vWN);
    vec3 face = normalize(cross(dFdx(vW), dFdy(vW)));
    if (dot(face, cameraPosition - vW) < 0.0) face = -face;
    float shut = 1.0 - max(uDark, uLost);
    vec3 key = vec3(1.0, 0.74, 0.42) * max(dot(face, normalize(vec3(-0.5, 0.5, 0.75))), 0.0) * 0.85;
    key += vec3(1.0, 0.16, 0.42) * max(dot(face, normalize(vec3(-0.75, 0.6, -0.5))), 0.0) * 1.5;
    key += vec3(0.16, 0.44, 1.0) * max(dot(face, normalize(vec3(0.75, 0.6, -0.45))), 0.0) * 1.5;
    // Блёстки на ткани
    float spark = step(0.965, hash2(floor(vW.xy * 38.0) + floor(uTime * 7.0))) * step(2.5, part) * step(part, 4.5);
    mGlow = c * key * shut + vec3(1.0, 0.85, 0.55) * spark * 1.4 * shut;
    mRough = 0.6;
}
`,
});

/** Лучи приборов: в дождь их видно. */
export function createBeamMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: MUMBAI,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float aGlow;\nattribute vec3 color;\nvarying float vK;\nvarying vec3 vC;\nvarying vec3 vW;\nvarying vec3 vN;\nvoid main() { vK = aGlow; vC = color; vN = normalize(normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
${MUMBAI_COMMON}
varying float vK;
varying vec3 vC;
varying vec3 vW;
varying vec3 vN;
void main() {
    float edge = pow(abs(dot(normalize(vN), normalize(cameraPosition - vW))), 1.8);
    float rain = 0.55 + 0.75 * texture2D(uNoise, vec2((vW.x + vW.z) * 0.9, vW.y * 0.07 + uTime * 0.55)).r;
    gl_FragColor = vec4(vC * edge * vK * vK * rain * 0.20 * (1.0 - max(uDark, uLost)), 1.0);
}`,
    });
}
