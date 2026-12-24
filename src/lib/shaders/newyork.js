import * as THREE from 'three';
import { NEWS_AT, ORDER_AT, TICKER, TICKER_AT, pressCell } from '../latin';
import { BRIDGE, CROSSWALK, CURB, GAP, QUAY, SUN, TREES, WALL } from '../newyorkForms';
import { noiseTexture, SLOPE } from '../noiseTexture';

/**
 * Нью-Йорк на закате: кирпич и окна, брусчатка, река, экраны. Общие величины
 * лежат в NYC; даль отражается по контуру города (uSkyline), без второго
 * прохода, поэтому стёкла и река работают и в лёгком режиме.
 */
export const NYC = {
    uNoise: { value: null },
    uSkyline: { value: null },
    uPress: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN).normalize() },
    uSunCol: { value: new THREE.Color(1.0, 0.56, 0.26) },
    uAmbient: { value: new THREE.Color(0.30, 0.30, 0.40) },
    uHorizon: { value: new THREE.Color('#e8a06c') },
    uZenith: { value: new THREE.Color('#44608c') },
    /** Доля горящих окон. */
    uLit: { value: 0.34 },
    /** Руины: дома обломаны, пролёт моста рухнул. */
    uRuin: { value: 0 },
    /** Изоляция: ставни на лавках. */
    uShut: { value: 0 },
    /** Пропаганда: все экраны говорят одно. */
    uTruth: { value: 0 },
    /** Сегрегация: у каждого двора свой цвет одежды. */
    uSplit: { value: 0 },
};

const f2 = (v) => v.toFixed(3);

export const NYC_COMMON = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uSkyline;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uLit;
uniform float uRuin;
uniform float uShut;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
/** Что видно в направлении d: небо с заревом и контур города перед ним. */
vec3 skyAt(vec3 d, float soft) {
    float h = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, pow(h, 0.5));
    float s = max(dot(d, uSunDir), 0.0);
    c += uSunCol * (pow(s, 24.0) * 0.5 + pow(s, 3.0) * 0.2 + pow(s, 700.0) * 3.0);
    vec4 k = texture2D(uSkyline, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.5));
    float e = d.y / max(length(d.xz), 0.05);
    float tall = k.a * mix(1.0, 0.45 + 0.4 * hash1(floor(atan(d.x, d.z) * 40.0)), uRuin);
    // Силуэт в дымке: чем ближе к солнцу, тем он светлее
    vec3 town = k.rgb * uAmbient * 0.55 + (uHorizon * 0.32 + uSunCol * pow(s, 6.0) * 0.30);
    return mix(c, town, smoothstep(soft, -soft, e - tall));
}
`;

const WORLD = `#include <project_vertex>
    {
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
        #endif
        vW = (modelMatrix * wp).xyz;
    }`;

// ─── Дома ───────────────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    float edge = mix(vStyle.w + 4.0, vStyle.z, uRuin);
    float crumble = (texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.35) * 0.07).r - 0.5) * 16.0 + (hash2(floor(vec2((vW.x + vW.z) * 0.6, vW.y * 0.6))) - 0.5) * 1.6;
    if (uRuin > 0.01 && vW.y > edge + crumble * uRuin) discard;
    vec3 n = normalize(vWN);
    vec3 ray = normalize(vW - cameraPosition);
    wallGlow = vec3(0.0);
    vec4 grime = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.05);
    vec4 fine = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.6);
    vec3 base = diffuseColor.rgb;
    vec3 wall = base * (0.72 + grime.r * 0.5);
    wallN = n;
    if (!gl_FrontFacing) {
        // Внутри обломанного дома видны перекрытия
        float slab = step(0.84, fract(vWall.y / 3.5));
        diffuseColor.rgb = mix(vec3(0.045, 0.04, 0.036), vec3(0.22, 0.20, 0.18), slab) * (0.6 + 0.7 * fine.r);
        wallN = -n;
    } else if (kind < 8.0) {
        vec2 size = floor(vWall.zw * 20.0 + 0.5) / 20.0;
        vec2 p = vWall.xy;
        bool shop = p.y < 4.2;
        float brick = step(kind, 0.5);
        float stone = step(0.5, kind) * step(kind, 1.5);
        float sheer = step(1.5, kind) * step(kind, 2.5);
        float iron = step(2.5, kind);
        // Окно: ширина пролёта, высота этажа
        vec2 bay = shop ? vec2(3.1, 4.2) : brick > 0.5 ? vec2(1.9, 3.5) : stone > 0.5 ? vec2(1.7, 3.4) : sheer > 0.5 ? vec2(1.6, 3.6) : vec2(1.8, 3.5);
        bay.x = size.x / max(1.0, floor(size.x / bay.x + 0.5));
        vec2 q = (p - vec2(0.0, shop ? 0.0 : 4.2)) / bay;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q);
        float far = smoothstep(0.16, 0.7, max(fw.x, fw.y));
        float h1 = hash2(id + seed * 1.37);
        float h2 = hash2(id.yx + seed * 2.11);
        vec2 lo = shop ? vec2(0.06, 0.13) : brick > 0.5 ? vec2(0.24, 0.24) : stone > 0.5 ? vec2(0.22, 0.24) : sheer > 0.5 ? vec2(0.03, 0.05) : vec2(0.14, 0.12);
        vec2 hi = shop ? vec2(0.94, 0.72) : brick > 0.5 ? vec2(0.76, 0.82) : stone > 0.5 ? vec2(0.78, 0.84) : sheer > 0.5 ? vec2(0.97, 0.95) : vec2(0.86, 0.90);
        vec2 e = max(fw, vec2(0.004));
        // У чугунных фасадов окна с дугой наверху
        float top = hi.y - iron * (shop ? 0.0 : 0.13) * pow(abs(f.x - 0.5) / (0.5 - lo.x), 2.0);
        vec2 in2 = smoothstep(lo - e, lo + e, f) * (1.0 - smoothstep(vec2(hi.x, top) - e, vec2(hi.x, top) + e, f));
        float hole = in2.x * in2.y;
        vec2 w = (f - lo) / (vec2(hi.x, top) - lo);
        // Рама: подъёмное окно из двух створок, внизу — витрина
        float frame = max(smoothstep(0.075, 0.055, min(w.x, 1.0 - w.x)), smoothstep(0.045, 0.03, min(w.y, 1.0 - w.y)));
        frame = max(frame, smoothstep(0.035, 0.022, abs(w.y - (shop ? 0.78 : 0.5))) * step(sheer, 0.5));
        frame *= 1.0 - far;
        hole = mix(hole, (hi.x - lo.x) * (hi.y - lo.y), far) * step(p.y, size.y - 0.3);
        float glass = hole * (1.0 - frame * mix(1.0, 0.6, sheer));

        // ── Стена ──
        vec2 rows = vec2(4.6, 13.4);
        vec2 b = p * rows;
        b.x += step(1.0, mod(b.y, 2.0)) * 0.5;
        float seen = 1.0 - smoothstep(0.25, 0.75, fwidth(p.y) * rows.y);
        if (brick > 0.5) {
            float tint = hash2(floor(b) + seed);
            vec2 j = abs(fract(b) - 0.5);
            float mortar = smoothstep(0.40, 0.46, j.y) + smoothstep(0.455, 0.48, j.x);
            wall *= mix(1.0, 0.72 + 0.62 * tint, seen);
            wall = mix(wall, vec3(0.30, 0.26, 0.22) * (0.8 + 0.4 * grime.r), min(mortar, 1.0) * 0.55 * seen);
            wallN = normalize(n - vec3(0.0, sign(fract(b.y) - 0.5) * smoothstep(0.36, 0.5, j.y) * 0.35 * seen, 0.0));
            // Перемычка и подоконник из светлого камня
            float sill = step(abs(f.x - 0.5), 0.5 - lo.x + 0.05) * (step(lo.y - 0.045, f.y) * step(f.y, lo.y) + step(hi.y, f.y) * step(f.y, hi.y + 0.075)) * step(4.2, p.y);
            wall = mix(wall, vec3(0.44, 0.38, 0.30) * (0.8 + 0.4 * fine.r), sill * (1.0 - far) + far * 0.10);
            // Высолы и старая краска
            wall = mix(wall, wall * 0.5 + vec3(0.12, 0.10, 0.08), smoothstep(0.56, 0.72, grime.g) * 0.6);
        } else if (stone > 0.5) {
            float pier = smoothstep(lo.x - 0.05, lo.x, f.x) * (1.0 - smoothstep(hi.x, hi.x + 0.05, f.x));
            wall *= mix(1.0, 0.55, pier * (1.0 - far) + far * 0.5);
            vec2 j = abs(fract(p * vec2(0.8, 1.4)) - 0.5);
            wall *= 1.0 - 0.25 * smoothstep(0.47, 0.49, max(j.x, j.y)) * (1.0 - smoothstep(0.2, 0.6, fwidth(p.y) * 1.4));
        } else if (sheer > 0.5) wall = mix(wall * 0.35, vec3(0.20, 0.22, 0.23), 0.4);
        else {
            // Чугунные колонны между окнами
            float col = abs(f.x - step(0.5, f.x)) / lo.x;
            wallN = normalize(n + (abs(n.x) > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) * (f.x < 0.5 ? 1.0 : -1.0) * smoothstep(1.0, 0.2, col) * col * 0.9 * (1.0 - far));
            wall *= 1.0 - 0.45 * smoothstep(0.06, 0.0, abs(f.y - 0.04)) * (1.0 - far);
        }
        // Окно утоплено: сверху и с солнечной стороны на стекле тень откоса
        float deep = (1.0 - smoothstep(0.0, 0.10, 1.0 - w.y)) * hole * (1.0 - far);

        // ── За стеклом ──
        float on = step(1.0 - (shop ? 0.94 - uShut * 0.2 : uLit), h1);
        vec3 lamp = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.66), h2);
        vec3 inside = vec3(0.34);
        #ifdef ROOMS
        if (glass > 0.01 && far < 0.98) {
            vec3 room = vec3(bay, shop ? 7.0 : 4.6);
            vec3 t = vec3(n.z, 0.0, -n.x);
            vec3 d = vec3(dot(ray, t), ray.y, max(-dot(ray, n), 0.02));
            vec3 o = vec3(f * bay, 0.0);
            vec3 hit = vec3((d.x > 0.0 ? room.x - o.x : -o.x) / d.x, (d.y > 0.0 ? room.y - o.y : -o.y) / d.y, room.z / d.z);
            float k = min(hit.x, min(hit.y, hit.z));
            vec3 at = o + d * k;
            vec3 paint = mix(vec3(0.66, 0.52, 0.38), vec3(0.50, 0.50, 0.44), h1) * (0.7 + 0.5 * h2);
            if (hit.y <= k + 1e-4) inside = d.y > 0.0 ? paint * 0.75 : paint * 0.25;
            else {
                vec2 u = hit.z <= k + 1e-4 ? at.xy : at.zy;
                inside = paint * mix(0.45, 0.85, at.y / room.y);
                float unit = floor(u.x / 0.8);
                if (at.y < (0.3 + 0.5 * hash2(vec2(unit, h1 * 90.0))) * room.y * 0.8) {
                    vec2 g = floor(u * vec2(7.0, 4.0));
                    float shelf = step(0.18, fract(u.y * 4.0));
                    float sharp = 1.0 - smoothstep(0.010, 0.045, max(fw.x, fw.y));
                    vec3 goods = mix(vec3(0.75, 0.52, 0.34), vec3(hash2(g + h1), hash2(g + 4.0) * 0.8, hash2(g + 9.0) * 0.6), 0.6);
                    inside *= shop ? mix(vec3(0.42, 0.33, 0.25), mix(vec3(0.9), goods, shelf), sharp) : vec3(0.4);
                }
            }
            inside /= 1.0 + at.z * at.z * 0.025;
        }
        #endif
        // Занавески и жалюзи
        float blind = (shop ? 0.0 : step(0.5, h2)) * step(0.35 + 0.6 * h1, w.y) * (1.0 - far);
        inside = mix(inside, vec3(0.62, 0.54, 0.42) * 0.6, blind);
        vec3 room2 = inside * mix(uAmbient * 0.35, lamp * (shop ? 0.80 : 0.72), mix(on, uLit * 0.8, far) * (1.0 - uRuin));
        // Стекло отражает закат над рекой
        vec3 R = reflect(ray, normalize(n + (vec3(hash1(id.x + seed), hash1(id.y + seed), h1) - 0.5) * 0.035));
        float NV = clamp(-dot(ray, n), 0.0, 1.0);
        float F = mix(0.10, 0.22, sheer) + 0.80 * pow(1.0 - NV, 3.2);
        vec3 mirror = min(skyAt(R, 0.02), vec3(1.6)) * (R.y < 0.0 ? 0.35 : 1.0);
        vec3 pane = mix(room2, mirror, F) * (1.0 - deep * 0.7);
        // Разбитые окна
        float broken = step(1.0 - uRuin * 0.75, hash2(id * 3.1 + seed)) * (1.0 - far);
        pane = mix(pane, vec3(0.012), max(broken, far * uRuin * 0.6));
        // Ставни лавок: гофра и граффити
        if (shop) {
            float roll = smoothstep(0.0, 0.02, uShut * 1.05 - (1.0 - w.y));
            float rib = 0.75 + 0.35 * mix(sin(p.y * 62.0), 0.0, smoothstep(0.2, 0.6, fwidth(p.y) * 10.0));
            vec3 tin = vec3(0.23, 0.22, 0.21) * rib;
            float tag = smoothstep(0.03, 0.012, abs(texture2D(uNoise, p * vec2(0.13, 0.22) + seed * 0.37).r - 0.5) * 0.6) * step(0.3, h2);
            tin = mix(tin, mix(vec3(0.55, 0.12, 0.16), vec3(0.10, 0.32, 0.50), h1) * rib, tag);
            float cover = roll * in2.x * in2.y;
            wall = mix(wall * vec3(0.55, 0.52, 0.5), tin, cover);
            glass *= 1.0 - cover;
            hole = mix(hole, 0.0, cover);
        }
        vec3 trim = shop ? mix(vec3(0.05, 0.09, 0.07), vec3(0.16, 0.05, 0.04), step(0.5, hash1(seed))) : mix(vec3(0.42, 0.38, 0.31), vec3(0.05, 0.06, 0.06), step(0.55, hash1(seed + 3.0)));
        diffuseColor.rgb = mix(wall, trim, hole) * (1.0 - glass);
        diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.002));
        wallGlow = pane * glass;
    } else {
        diffuseColor.rgb = wall * (n.y > 0.5 ? vec3(0.42, 0.42, 0.45) : vec3(1.0));
    }
    // Плющ лезет от земли, копоть и дожди темнят остальное
    float vine = smoothstep(1.0, 1.3, uRuin * 1.2 + (grime.r - 0.5) * 1.7 + fine.r * 0.35 - min(vW.y, 60.0) * 0.016);
    diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - uRuin * 0.35), mix(vec3(0.03, 0.05, 0.015), vec3(0.13, 0.17, 0.04), fine.r), vine);
    wallGlow *= 1.0 - vine;
    wallN = normalize(wallN - vec3(fine.y - 0.5, 0.0, fine.z - 0.5) * (0.16 + vine * 1.6));
}
`;

export function createTownMaterial(rooms) {
    NYC.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
    material.defines = { ...material.defines, ...(rooms ? { ROOMS: '' } : {}) };
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, NYC);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec4 aWall;\nattribute vec4 aStyle;\nvarying vec4 vWall;\nvarying vec4 vStyle;\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <project_vertex>', `${WORLD}\nvWall = aWall;\nvStyle = aStyle;\nvWN = normal;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${NYC_COMMON}\nvarying vec4 vWall;\nvarying vec4 vStyle;\nvarying vec3 vW;\nvarying vec3 vWN;\nvec3 wallGlow;\nvec3 wallN;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE}`)
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(wallN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += wallGlow;');
    };
    material.customProgramCacheKey = () => `nyc-town-${rooms}`;
    return material;
}

// ─── Предметы ───────────────────────────────────────────────────────────────

/**
 * Всё, что собрано packer(). aGlow: 0…39 — свечение, меньше нуля — мигает,
 * 40…49 — ткань (45 колышется на ветру), 60…61 — лист. form: 'car' — aPaint
 * красит кузов и зажигает стоп-сигнал, 'trim' — шпили и карнизы, 'people' — aLook: кожа и фаза шага,
 * aCoat: пальто и волосы, 'bridge' — камень и сталь, пролёт рушится.
 */
export function createThingMaterial({ form = '', rough = 0.75, metal = 0, side = THREE.FrontSide } = {}) {
    NYC.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal, vertexColors: true, side });
    const people = form === 'people';
    const car = form === 'car';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, NYC);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aGlow;
                varying float vGlow;
                varying vec3 vW;
                varying vec3 vWN;
                uniform float uTime;
                ${people ? 'attribute vec4 aLook;\nattribute vec4 aCoat;\nvarying vec4 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'attribute vec4 aPaint;\nvarying vec4 vPaint;' : ''}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vGlow = aGlow;
                vWN = objectNormal;
                ${car ? 'vPaint = aPaint;' : ''}
                ${form === '' ? `if (aGlow > 44.0 && aGlow < 49.0) transformed.z += sin(uTime * 3.1 + position.x * 1.9 + position.z) * 0.10 * step(0.0, 1.0);
                if (aGlow > 59.0) transformed += vec3(sin(uTime * 1.3 + position.y * 1.7), sin(uTime * 1.9 + position.x * 2.3), cos(uTime * 1.1 + position.z * 2.0)) * 0.028;` : ''}
                ${people ? `{
                    vLook = aLook;
                    vCoat = aCoat;
                    float walk = step(0.0, aLook.w);
                    float beat = aLook.w;
                    float s = sin(beat);
                    float leg = step(0.5, aGlow) * step(aGlow, 2.5);
                    float side = aGlow < 1.5 ? 1.0 : -1.0;
                    float down = clamp((0.5 - position.y) / 0.5, 0.0, 1.0);
                    transformed.x += leg * walk * s * side * down * 0.17;
                    transformed.y += leg * walk * max(cos(beat) * side, 0.0) * down * down * 0.07;
                    transformed.y += (1.0 - leg) * walk * abs(cos(beat)) * 0.014;
                    // Руки идут навстречу ногам
                    if (aGlow > 2.5 && aGlow < 3.5 && abs(position.z) > 0.112) transformed.x -= walk * s * sign(position.z) * clamp((0.8 - position.y) / 0.35, 0.0, 1.0) * -0.10;
                }` : ''}`)
            .replace('#include <project_vertex>', WORLD);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${NYC_COMMON}
                varying float vGlow;
                varying vec3 vW;
                varying vec3 vWN;
                ${people ? 'varying vec4 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'varying vec4 vPaint;' : ''}
                vec3 thingGlow;`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                thingGlow = vec3(0.0);
                ${form === 'bridge' ? `{
                    float along = dot(vW.xz - vec2(${f2(BRIDGE.at[0])}, ${f2(BRIDGE.at[1])}), vec2(${f2(BRIDGE.dir[0])}, ${f2(BRIDGE.dir[1])}));
                    vec4 g = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.06);
                    // Середина пролёта рухнула
                    float gone = smoothstep(${f2(BRIDGE.towers[0] + 24)}, ${f2(BRIDGE.towers[0] + 62)}, along) * (1.0 - smoothstep(${f2(BRIDGE.towers[1] - 52)}, ${f2(BRIDGE.towers[1] - 20)}, along));
                    if (uRuin > 0.01 && gone * uRuin > 0.30 + g.r * 0.5) discard;
                    if (vColor.g > 0.12 && vGlow < 0.1) {
                        // Кладка: ряды блоков со сдвигом
                        vec2 q = vec2(vW.x * 0.8 + vW.z * 0.6, vW.y) * vec2(0.55, 1.05);
                        q.x += step(1.0, mod(q.y, 2.0)) * 0.5;
                        vec2 j = abs(fract(q) - 0.5);
                        float seen = 1.0 - smoothstep(0.2, 0.6, fwidth(vW.y) * 1.05);
                        diffuseColor.rgb *= (0.78 + 0.45 * hash2(floor(q))) * (1.0 - 0.4 * smoothstep(0.44, 0.48, max(j.x, j.y)) * seen);
                    }
                    diffuseColor.rgb *= 0.65 + 0.65 * g.r;
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.09, 0.045), uRuin * smoothstep(0.35, 0.65, g.g) * 0.6);
                }` : ''}
                ${form === 'trim' ? `if (uRuin > 0.01) {
                    // Шпили падают вместе с башнями, карнизы осыпаются кусками
                    float g = texture2D(uNoise, vec2(vW.x + vW.z, vW.y * 0.4) * 0.06).r;
                    if (vW.x < 0.0 && vW.y > mix(175.0, 34.0, uRuin) + (g - 0.5) * 60.0 * uRuin) discard;
                    if (vW.x > 0.0 && vW.y > 6.0 && (g < uRuin * 0.62 || uRuin > 0.6)) discard;
                }` : ''}
                ${people ? `
                if (vGlow > 4.5) diffuseColor.rgb = mix(mix(vec3(0.02, 0.014, 0.010), vec3(0.22, 0.10, 0.035), fract(vCoat.a * 7.0)), vec3(0.55, 0.54, 0.52), step(0.86, vCoat.a));
                else if (vGlow > 2.5) diffuseColor.rgb = vCoat.rgb;
                else if (vGlow > 0.5) diffuseColor.rgb = mix(vec3(0.03, 0.035, 0.05), vec3(0.16, 0.13, 0.10), fract(vCoat.a * 13.0));
                else diffuseColor.rgb = vLook.rgb;` : `
                float lamp = vGlow > 39.0 ? 0.0 : max(vGlow, 0.0) + max(-vGlow, 0.0) * step(0.55, sin(uTime * 2.4 + vW.x * 0.05) * 0.5 + 0.5);
                ${car ? 'lamp *= 0.6;\nif (vGlow > 20.0) lamp = mix(0.10, 2.0, vPaint.a);\nif (vGlow < 0.01 && vColor.g > 0.99) diffuseColor.rgb = vPaint.rgb;' : ''}
                ${car ? '' : '// В брошенном городе света нет\n                lamp *= 1.0 - uRuin;'}
                thingGlow = diffuseColor.rgb * lamp;`}
                ${form === '' ? `if (vGlow > 39.0) {
                    // Ткань и лист просвечивают против солнца
                    vec3 look = normalize(vW - cameraPosition);
                    float back = pow(max(dot(look, uSunDir), 0.0), 3.0);
                    float leaf = step(59.0, vGlow);
                    thingGlow = diffuseColor.rgb * uSunCol * (0.16 + 1.1 * back) * mix(0.7, 0.9, leaf) * (leaf > 0.5 ? 0.55 + 0.9 * fract(vGlow) : 1.0);
                }` : ''}
                ${car ? `{
                    // Лак отражает небо
                    vec3 look = normalize(vW - cameraPosition);
                    vec3 facet = normalize(cross(dFdx(vW), dFdy(vW)));
                    vec3 R = reflect(look, facet);
                    float F = 0.03 + 0.55 * pow(1.0 - abs(dot(look, facet)), 5.0);
                    if (vGlow < 0.01) thingGlow += min(skyAt(R, 0.05), vec3(1.5)) * F * (R.y > -0.02 ? 1.0 : 0.12);
                }` : ''}`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += thingGlow;');
    };
    material.customProgramCacheKey = () => `nyc-thing-${form}`;
    return material;
}

// ─── Мостовая ───────────────────────────────────────────────────────────────

const GROUND = /* glsl */ `
{
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.7 + 0.004;
    float near = falloff(70.0, 16.0, dist);
    vec4 n0 = texture2D(uNoise, p * 0.021);
    vec4 n1 = texture2D(uNoise, p.yx * 0.13);
    vec4 n2 = texture2D(uNoise, p * 0.9);
    float ave = smoothstep(${f2(CURB[0])} - w, ${f2(CURB[0])} + w, p.x) * (1.0 - smoothstep(${f2(CURB[1])} - w, ${f2(CURB[1])} + w, p.x));
    float side = within(p.y, ${f2(GAP.z0 + 1.5)}, ${f2(GAP.z1 - 1.5)}, w) * step(${f2(CURB[1])}, p.x);
    float road = max(ave, side);
    float walk = step(${f2(CURB[1])}, p.x) * (1.0 - side);

    // Брусчатка: ряды поперёк хода, камни вразбежку, спинки скруглены
    vec2 grid = ave > side ? vec2(4.4, 7.6) : vec2(7.6, 4.4);
    vec2 s = p + (n1.yz - 0.5) * 0.10;
    s = ave > side ? s : s.yx;
    vec2 q = s * vec2(4.4, 7.6);
    float row = floor(q.y);
    q.x += hash1(row) * 3.0;
    vec2 cell = vec2(floor(q.x), row);
    vec2 f = fract(q) - 0.5;
    float tint = hash2(cell);
    float gap = smoothstep(0.36, 0.49, max(abs(f.x), abs(f.y) * 1.02));
    float seen = 1.0 - smoothstep(0.35, 1.0, fwidth(q.y));
    vec3 stone = mix(vec3(0.150, 0.138, 0.128), vec3(0.235, 0.205, 0.180), tint) * (0.75 + 0.5 * n1.r);
    stone *= mix(1.0 - 0.22, 1.0 - 0.72 * gap, seen);
    vec2 dome = f * abs(f) * 3.4 * seen + (vec2(tint, hash1(tint * 91.0)) - 0.5) * 0.16 * seen;
    if (side > ave) dome = dome.yx;

    // Старые рельсы посреди мостовой
    float rail = max(within(p.x, 4.18, 4.27, w), within(p.x, 5.63, 5.72, w)) * ave;
    float bed = max(within(p.x, 4.02, 4.43, w), within(p.x, 5.47, 5.88, w)) * ave;
    stone = mix(stone, vec3(0.10, 0.095, 0.09) * (0.8 + 0.4 * n2.r), bed * 0.8);

    // Бульвар: шестигранная плитка; у воды — доски
    vec2 hp = p * 2.2;
    vec2 a = mod(hp, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 b = mod(hp - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 hx = dot(a, a) < dot(b, b) ? a : b;
    float hex = max(abs(hx.x), dot(abs(hx), vec2(0.5, 0.866)));
    float hid = hash2(floor((hp - hx) * 2.0 + 0.5));
    float seenHex = 1.0 - smoothstep(0.2, 0.7, fwidth(hp.x));
    vec3 pave = vec3(0.235, 0.215, 0.200) * (0.8 + 0.35 * hid * seenHex) * (0.8 + 0.4 * n1.r);
    pave *= 1.0 - 0.45 * smoothstep(0.455, 0.49, hex) * seenHex;
    float deck = 1.0 - smoothstep(${f2(QUAY + 2.6)} - w, ${f2(QUAY + 2.6)} + w, p.x);
    float board = p.y * 5.6;
    vec3 wood = vec3(0.225, 0.165, 0.115) * (0.65 + 0.6 * hash1(floor(board))) * (0.75 + 0.5 * texture2D(uNoise, p * vec2(0.25, 2.2)).r);
    wood *= 1.0 - 0.65 * smoothstep(0.40, 0.49, abs(fract(board) - 0.5)) * (1.0 - smoothstep(0.2, 0.7, fwidth(board)));
    pave = mix(pave, wood, deck);

    // Тротуар у домов: большие плиты с пятнами жвачки
    vec2 slab = abs(fract(p / 1.5) - 0.5);
    vec3 flag = vec3(0.275, 0.255, 0.235) * (0.82 + 0.3 * hash2(floor(p / 1.5))) * (0.75 + 0.5 * n1.r);
    flag *= 1.0 - 0.45 * smoothstep(0.488, 0.496, max(slab.x, slab.y)) * near;
    flag *= 1.0 - 0.3 * smoothstep(0.70, 0.74, n2.r) * near;
    vec3 base = mix(mix(pave, flag, walk), stone, road);

    // Зебра: широкие полосы вдоль хода машин, стёртые колёсами
    float bars = smoothstep(0.24 - w, 0.24 + w, abs(fract(p.x / 1.16) - 0.5));
    float zebra = within(p.y, ${f2(CROSSWALK.z0)}, ${f2(CROSSWALK.z1)}, w) * within(p.x, 1.4, 10.6, w) * bars;
    zebra = max(zebra, within(p.y, ${f2(CROSSWALK.z0 - 11.5 + 0.6)}, ${f2(CROSSWALK.z0 - 11.5 + 1.0)}, w) * within(p.x, 1.4, 4.9, w));
    float worn = smoothstep(0.30, 0.52, n2.r * 0.5 + n1.r * 0.5);
    base = mix(base, vec3(0.62, 0.59, 0.54) * mix(1.0, 1.0 - 0.6 * gap, seen), zebra * mix(0.25, 0.85, worn));

    // Палая листва под платанами
    float litter = 0.0;
    vec3 leaf = vec3(0.0);
    vec2 cellL = floor(p * 3.6);
    vec2 inL = fract(p * 3.6) - 0.5 - (vec2(hash2(cellL), hash2(cellL + 7.0)) - 0.5) * 0.5;
    float turnL = hash2(cellL + 3.0) * 6.28;
    inL = mat2(cos(turnL), sin(turnL), -sin(turnL), cos(turnL)) * inL;
    float under = 0.10;
    ${TREES.map(([x, z]) => `under = max(under, falloff(7.0, 1.5, length((p - vec2(${f2(x)}, ${f2(z)})) * vec2(1.0, 0.8))));`).join('\n    ')}
    under = max(under, within(p.x, ${f2(CURB[0])}, ${f2(CURB[0] + 0.7)}, 0.3) * 0.7);
    litter = step(1.0 - under * 0.75, hash2(cellL + 11.0)) * smoothstep(0.30, 0.24, length(inL * vec2(1.0, 1.7)));
    leaf = mix(vec3(0.42, 0.22, 0.03), vec3(0.58, 0.40, 0.06), hash2(cellL + 5.0));
    float flat_ = smoothstep(0.5, 1.2, w * 3.6);
    base = mix(base, leaf, mix(litter, under * 0.16, flat_) * step(p.x, 13.5));
    // Лужи после дневного дождя
    float puddle = smoothstep(0.62, 0.64, n0.r * 0.6 + n1.r * 0.4) * (1.0 - walk * 0.6) * (1.0 - deck);
    // Трава между камней брошенной улицы
    float weed = smoothstep(1.0, 1.22, uRuin * 1.12 + (n1.r - 0.5) * 1.5 + n2.r * 0.35 + gap * 0.18 * road);
    base = mix(base, mix(vec3(0.05, 0.075, 0.02), vec3(0.20, 0.24, 0.06), n2.r), weed);
    puddle *= 1.0 - weed;

    diffuseColor.rgb = mix(base, base * 0.42, puddle);
    vec2 g = dome * road * (1.0 - bed) + (n2.yz - 0.5) * 0.18 * near;
    g *= 1.0 - puddle * 0.97;
    groundN = normalize(vec3(-g.x, 1.0, -g.y));
    groundRough = mix(mix(0.92, mix(0.52, 0.72, tint), road), 0.22, rail);
    groundRough = mix(groundRough, 0.9, max(puddle, zebra * 0.6));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.31, 0.28), rail * (1.0 - weed));

    // Тень кварталов: по лучу к солнцу ищем линию домов
    float back = max(p.x - ${f2(WALL)}, 0.0) / ${f2(-SUN[0])};
    float zAt = p.y + ${f2(SUN[2])} * back;
    groundSun = p.x < ${f2(WALL)} ? 1.0 : within(zAt, ${f2(GAP.z0)}, ${f2(GAP.z1)}, 0.3);

    // Небо в лужах и скользящий блеск камня
    vec3 V = toCam / dist;
    vec3 R = reflect(-V, groundN);
    R.y = abs(R.y);
    float F = 0.03 + 0.97 * pow(1.0 - max(dot(groundN, V), 0.02), 5.0);
    vec3 up = min(skyAt(R, 0.03), vec3(2.0));
    groundGlow = up * F * mix(0.16 * road * (1.0 - weed), 0.95, puddle);
    // Свет витрин на тротуаре
    groundGlow += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * 0.9 * exp(-pow((p.x - ${f2(WALL)}) * 0.55, 2.0)) * step(p.x, ${f2(WALL)}) * (1.0 - uShut) * (1.0 - uRuin);
}
`;

export function createGroundMaterial() {
    NYC.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, NYC);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
            .replace('#include <project_vertex>', WORLD);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${NYC_COMMON}\nvarying vec3 vW;\nvec3 groundN;\nvec3 groundGlow;\nfloat groundRough;\nfloat groundSun;\nfloat within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND}`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = groundRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(groundN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += groundGlow;')
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= groundSun;\nreflectedLight.directSpecular *= groundSun;');
    };
    material.customProgramCacheKey = () => 'nyc-ground';
    return material;
}

/** Длинные мягкие тени для лёгкого режима: одно пятно на человека или машину. */
export function createShadeMaterial() {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'varying vec2 vP;\nvoid main() { vP = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vP;\nvoid main() { float a = smoothstep(0.5, 0.18, abs(vP.y - 0.5)) * smoothstep(0.0, 0.04, vP.x) * (1.0 - smoothstep(0.35, 1.0, vP.x)); gl_FragColor = vec4(0.02, 0.018, 0.026, a * 0.55); }',
    });
}

// ─── Река ───────────────────────────────────────────────────────────────────

/** В HD мост и корабли отражает зеркало, в лёгком режиме остаётся контур города. */
export const riverFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uFog;
uniform vec2 uFogRange;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${NYC_COMMON}
vec2 ripple(vec2 p, float s, vec2 v) { return (texture2D(uNoise, p * s + v * uTime).yz - 0.5); }
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    // Течение: крупная зыбь, поверх неё рябь пятнами
    float gust = smoothstep(0.35, 0.68, texture2D(uNoise, p * 0.006 + uTime * vec2(0.0016, 0.0024)).r);
    float calm = falloff(260.0, 20.0, dist);
    vec2 g = ripple(p, 0.012, vec2(0.004, 0.007)) * 0.10;
    g += ripple(p.yx, 0.047, vec2(-0.012, 0.016)) * 0.16;
    g += ripple(p, 0.17, vec2(0.03, 0.045)) * 0.17 * mix(0.45, 1.0, gust) * calm;
    g += ripple(p.yx, 0.61, vec2(-0.08, 0.06)) * 0.12 * gust * calm * calm;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = max(dot(N, V), 0.02);
    float F = 0.025 + 0.975 * pow(1.0 - NV, 5.0) * 0.86;
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.01;
    vec3 refl = skyAt(normalize(R), 0.09);
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.16, -N.z * 0.34);
        vec3 seen = vec3(0.0);
        float sum = 0.0;
        float jitter = texture2D(uNoise, gl_FragCoord.xy / 64.0).a - 0.5;
        for (int i = -2; i <= 2; i++) {
            float k = (float(i) + jitter) / 2.0;
            float a = exp(-k * k * 1.4);
            seen += min(textureLod(tDiffuse, clamp(uv + vec2(0.0, k * 0.045), 0.002, 0.998), 1.4).rgb, vec3(3.0)) * a;
            sum += a;
        }
        refl = seen / sum;
    #endif
    // Своя вода: зеленоватая муть, в которой гаснет закат
    vec3 body = vec3(0.030, 0.048, 0.046) * (uAmbient * 1.6 + uSunCol * 0.35);
    vec3 col = mix(body, refl, F);
    // Дорожка: много мелких зеркал, каждое ловит солнце на миг
    vec3 H = normalize(V + uSunDir);
    float a2 = 0.014;
    float nh = max(dot(N, H), 0.0);
    float k = nh * nh * (a2 - 1.0) + 1.0;
    float spec = a2 / (3.1416 * k * k);
    float spark = smoothstep(0.62, 0.86, texture2D(uNoise, p * 0.83 + uTime * vec2(0.05, 0.08)).r + (texture2D(uNoise, p.yx * 1.9 - uTime * 0.06).g - 0.5) * 0.6);
    col += uSunCol * min(spec * 0.045 * (0.45 + 2.6 * spark * calm), 2.6) * smoothstep(0.0, 0.05, uSunDir.y);
    // Пена у причальной стены
    float wash = falloff(1.6, 0.1, ${f2(QUAY)} - p.x) * smoothstep(0.42, 0.62, texture2D(uNoise, p * 0.33 + uTime * vec2(0.01, 0.03)).r);
    col += (uAmbient * 0.35 + uSunCol * 0.12) * wash * 0.6;
    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
}
`;

// ─── Вывески, экраны, бегущая строка ────────────────────────────────────────

const cellVec = (i) => `vec4(${pressCell(i).map((v) => v.toFixed(5)).join(', ')})`;

/** aSign: 0 — писаная доска, 1 — неон. */
export function createSignMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { ...NYC, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } },
        vertexColors: true,
        vertexShader: 'attribute vec2 aSign;\nvarying vec2 vUv;\nvarying vec2 vSign;\nvarying vec3 vTone;\nvarying vec3 vN;\nvarying float vFar;\nvoid main() { vUv = uv; vSign = aSign; vTone = color; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFar = -mv.z; gl_Position = projectionMatrix * mv; }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uPress;
            uniform vec3 uFog;
            uniform vec2 uFogRange;
            ${NYC_COMMON}
            varying vec2 vUv;
            varying vec2 vSign;
            varying vec3 vTone;
            varying vec3 vN;
            varying float vFar;
            void main() {
                vec3 ink = texture2D(uPress, vUv).rgb;
                vec3 light = uAmbient * 0.9 + uSunCol * 1.5 * max(dot(vN, uSunDir), 0.0);
                float on = (1.0 - uShut) * (1.0 - uRuin);
                vec3 c;
                if (vSign.x > 1.5) c = vec3(0.05) * light;
                else if (vSign.x > 0.5) {
                    c = vec3(0.02) * light + vTone * ink.g * 0.7 * on;
                    c += mix(vTone, vec3(1.0), 0.4) * smoothstep(0.35, 0.7, ink.r) * mix(0.10, 1.9, on);
                } else {
                    vec3 gold = vec3(0.86, 0.72, 0.44);
                    c = mix(vTone, gold, smoothstep(0.35, 0.65, ink.r)) * light * (1.0 - uRuin * 0.5);
                }
                gl_FragColor = vec4(mix(c, uFog, smoothstep(uFogRange.x, uFogRange.y, vFar)), 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

/**
 * Экраны. Пока пресса свободна, каждый показывает своё: выпуск новостей,
 * карту погоды, афишу, биржу. Потом все — один глаз и два слова.
 */
export function createScreenMaterial(kind, aspect) {
    return new THREE.ShaderMaterial({
        uniforms: { ...NYC, uKind: { value: kind }, uAspect: { value: aspect } },
        vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uPress;
            uniform float uTruth;
            uniform float uKind;
            uniform float uAspect;
            ${NYC_COMMON}
            varying vec2 vUv;
            /** Слово из атласа в прямоугольнике: at — центр, w — ширина. */
            float word(vec2 p, vec4 cell, vec2 at, float w) {
                vec2 q = (p - at) / vec2(w, w * 0.1875) + 0.5;
                if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
                return smoothstep(0.4, 0.62, texture2D(uPress, mix(cell.xy, cell.zw, q)).r);
            }
            float box(vec2 p, vec2 at, vec2 half_) { vec2 d = abs(p - at) - half_; return smoothstep(0.004, -0.004, max(d.x, d.y)); }
            float disc(vec2 p, vec2 at, float r) { return smoothstep(r + 0.004, r - 0.004, length(p - at)); }
            vec3 anchor(vec2 p, float t) {
                // Студия: ведущая, карта за спиной, титры
                vec3 c = mix(vec3(0.02, 0.10, 0.30), vec3(0.06, 0.32, 0.62), p.y + 0.5);
                float land = smoothstep(0.52, 0.55, texture2D(uNoise, p * 0.33 + vec2(t * 0.004, 0.2)).r);
                c = mix(c, vec3(0.16, 0.55, 0.78), land * 0.6);
                vec2 q = p - vec2(-0.32, 0.0);
                c = mix(c, vec3(0.62, 0.10, 0.14), disc(q * vec2(1.0, 0.8), vec2(0.0, -0.42), 0.27));
                c = mix(c, vec3(0.10, 0.05, 0.03), disc(q, vec2(0.0, 0.13), 0.155));
                c = mix(c, vec3(0.62, 0.38, 0.26), box(q, vec2(0.0, -0.08), vec2(0.045, 0.09)));
                c = mix(c, vec3(0.72, 0.46, 0.32), disc(q * vec2(1.18, 1.0), vec2(0.0, 0.09), 0.125));
                float talk = 0.008 + 0.014 * step(0.5, fract(t * 2.3)) * step(0.2, fract(t * 0.31));
                c = mix(c, vec3(0.25, 0.04, 0.05), box(q, vec2(0.0, 0.025), vec2(0.03, talk)));
                c = mix(c, vec3(0.05), disc(q, vec2(-0.045, 0.115), 0.011) + disc(q, vec2(0.045, 0.115), 0.011));
                c = mix(c, vec3(0.88), box(p, vec2(0.28, 0.12), vec2(0.38, 0.22)));
                for (int i = 0; i < 6; i++) { float k = float(i); float v = 0.06 + 0.28 * hash1(k + floor(t / 9.0) * 7.0); c = mix(c, i == 3 ? vec3(0.85, 0.20, 0.12) : vec3(0.10, 0.28, 0.55), box(p, vec2(0.0 + k * 0.112, -0.07 + v * 0.5), vec2(0.035, v * 0.5))); }
                c = mix(c, vec3(0.80, 0.08, 0.08), box(p, vec2(0.0, -0.33), vec2(1.0, 0.09)));
                return mix(c, vec3(1.0), word(p, ${cellVec(NEWS_AT + 1)}, vec2(0.0, -0.33), 1.25));
            }
            vec3 weather(vec2 p, float t) {
                vec3 c = vec3(0.10, 0.26, 0.42);
                float h = texture2D(uNoise, p * 0.21 + 0.31).r;
                c = mix(c, mix(vec3(0.20, 0.42, 0.20), vec3(0.55, 0.55, 0.28), smoothstep(0.5, 0.7, h)), smoothstep(0.46, 0.475, h));
                float rain = texture2D(uNoise, p * 0.40 + vec2(-t * 0.018, t * 0.004)).r;
                c = mix(c, vec3(0.18, 0.75, 0.32), smoothstep(0.55, 0.56, rain) * 0.85);
                c = mix(c, vec3(0.95, 0.85, 0.15), smoothstep(0.62, 0.63, rain));
                c = mix(c, vec3(0.90, 0.22, 0.10), smoothstep(0.69, 0.70, rain));
                float line = abs(p.y + 0.08 * sin(p.x * 5.0 + t * 0.2) - 0.05);
                c = mix(c, vec3(1.0), smoothstep(0.012, 0.006, line));
                c = mix(c, vec3(0.03, 0.08, 0.18), box(p, vec2(0.0, 0.36), vec2(1.0, 0.09)));
                return mix(c, vec3(1.0, 0.92, 0.6), word(p, ${cellVec(NEWS_AT + 2)}, vec2(0.0, 0.36), 1.15));
            }
            vec3 poster(vec2 p, float t) {
                // Афиша: звук расходится от трубы
                float r = length(p - vec2(-0.45, -0.1));
                float a = atan(p.y + 0.1, p.x + 0.45);
                float ray = step(0.5, fract(a * 3.2 + t * 0.05));
                vec3 c = mix(vec3(0.95, 0.62, 0.10), vec3(0.90, 0.36, 0.08), ray);
                c = mix(c, vec3(0.10, 0.06, 0.16), smoothstep(0.02, 0.0, abs(fract(r * 3.0 - t * 0.35) - 0.5) - 0.06) * 0.55);
                float bell = smoothstep(0.006, -0.006, abs(p.y + 0.1) - (0.035 + 0.16 * smoothstep(0.02, 0.24, p.x + 0.5) * smoothstep(-0.26, -0.27, p.x))) * step(-1.0, p.x) * step(p.x, -0.26);
                c = mix(c, vec3(0.09, 0.05, 0.14), bell);
                c = mix(c, vec3(0.09, 0.05, 0.14), box(p, vec2(-0.62, -0.1), vec2(0.16, 0.09)) * (1.0 - box(p, vec2(-0.62, -0.1), vec2(0.13, 0.055))));
                return mix(c, vec3(1.0, 0.97, 0.88), word(p, ${cellVec(NEWS_AT)}, vec2(0.22, 0.20), 1.25));
            }
            vec3 market(vec2 p, float t) {
                vec3 c = vec3(0.015, 0.03, 0.05);
                vec2 g = abs(fract(p * 8.0) - 0.5);
                c += vec3(0.03, 0.07, 0.09) * step(0.47, max(g.x, g.y));
                float x = floor((p.x + t * 0.03) * 26.0);
                float mid = (texture2D(uNoise, vec2(x * 0.011, 0.3)).r - 0.5) * 1.3;
                float body = 0.02 + 0.07 * hash1(x);
                float up = step(0.45, hash1(x + 3.0));
                float bar = step(abs(fract((p.x + t * 0.03) * 26.0) - 0.5), 0.32) * step(abs(p.y - mid), body) + step(abs(fract((p.x + t * 0.03) * 26.0) - 0.5), 0.06) * step(abs(p.y - mid), body * 1.9);
                c = mix(c, mix(vec3(0.95, 0.22, 0.16), vec3(0.18, 0.90, 0.45), up), min(bar, 1.0));
                return mix(c, vec3(1.0, 0.85, 0.4), word(p, ${cellVec(NEWS_AT + 3)}, vec2(0.0, -0.36), 0.95));
            }
            vec3 order(vec2 p, float t) {
                // Лучи, глаз и два слова: одно и то же на каждой стене
                float a = atan(p.y - 0.08, p.x);
                vec3 c = mix(vec3(0.62, 0.02, 0.02), vec3(0.22, 0.0, 0.0), step(0.5, fract(a * 2.55 + t * 0.02)));
                vec2 q = p - vec2(0.0, 0.10);
                float lid = 0.21 * (1.0 - pow(min(abs(q.x) / 0.46, 1.0), 1.8)) * (1.0 - 0.96 * smoothstep(0.97, 1.0, sin(t * 0.9)));
                float eye = smoothstep(0.006, -0.006, abs(q.y) - lid);
                c = mix(c, vec3(0.01), smoothstep(0.030, 0.018, abs(q.y) - lid));
                vec3 ball = vec3(0.95, 0.90, 0.82);
                vec2 look = vec2(sin(t * 0.35) * 0.10, 0.0);
                ball = mix(ball, vec3(0.75, 0.05, 0.03), disc(q, look, 0.125));
                ball = mix(ball, vec3(0.01), disc(q, look, 0.062));
                ball = mix(ball, vec3(1.0), disc(q, look + vec2(0.035, 0.04), 0.018));
                c = mix(c, ball, eye);
                c = mix(c, vec3(0.01), box(p, vec2(0.0, -0.33), vec2(1.0, 0.115)));
                return mix(c, vec3(1.0, 0.94, 0.86), word(p, ${cellVec(ORDER_AT)}, vec2(0.0, -0.33), 1.5));
            }
            void main() {
                vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
                float t = uTime + uKind * 7.0;
                vec3 c = uKind < 0.5 ? anchor(p, t) : uKind < 1.5 ? weather(p, t) : uKind < 2.5 ? poster(p, t) : market(p, t);
                // Приказ приходит на все экраны сразу, строка за строкой
                float torn = step(1.0 - uTruth * 1.02, 1.0 - vUv.y + (hash1(floor(vUv.y * 40.0) + floor(uTime * 12.0)) - 0.5) * 0.12 * step(0.01, uTruth) * step(uTruth, 0.99));
                c = mix(c, order(p, uTime), torn);
                vec2 led = abs(fract(vUv * vec2(90.0 * uAspect, 90.0)) - 0.5);
                float fine = fwidth(vUv.y) * 90.0;
                c *= mix(1.2 - 1.0 * smoothstep(0.30, 0.5, max(led.x, led.y)), 0.92, smoothstep(0.10, 0.28, fine));
                float noise = hash2(floor(vUv * vec2(40.0, 60.0)) + floor(uTime * 9.0)) * step(0.88, hash1(floor(vUv.y * 24.0) + floor(uTime * 3.0)));
                c = mix(c * 0.86, vec3(0.015) + vec3(0.12) * noise, smoothstep(0.3, 0.75, uRuin));
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

/** Лампочки бегущей строки: vUv.x — метры вдоль дома. */
export function createTickerMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: NYC,
        vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uPress;
            uniform float uTruth;
            ${NYC_COMMON}
            varying vec2 vUv;
            void main() {
                // Лампы стоят сеткой: 11 рядов
                vec2 grid = vec2(vUv.x * 11.0, vUv.y * 11.0);
                vec2 lamp = (floor(grid) + 0.5) / 11.0;
                float run = lamp.x + uTime * 2.4;
                float n = floor(run / 20.0);
                float row = mod(n, ${(TICKER.length - 1).toFixed(1)});
                row = mix(row, ${(TICKER.length - 1).toFixed(1)}, step(0.5, uTruth));
                float u = fract(run / 20.0);
                float v = ${TICKER_AT[0].toFixed(5)} - (row + 1.0 - lamp.y) * ${TICKER_AT[1].toFixed(5)};
                float on = smoothstep(0.30, 0.55, texture2D(uPress, vec2(u, v)).r) * (1.0 - uRuin);
                float dots = smoothstep(0.5, 0.25, length(fract(grid) - 0.5));
                dots = mix(dots, 0.55, smoothstep(0.25, 0.7, fwidth(grid.y)));
                vec3 tone = mix(vec3(1.0, 0.55, 0.12), vec3(1.0, 0.10, 0.05), uTruth);
                gl_FragColor = vec4(vec3(0.012, 0.011, 0.010) + tone * on * dots * 1.7, 1.0);
                #include <colorspace_fragment>
            }`,
    });
}
