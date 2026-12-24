import * as THREE from 'three';
import { noiseTexture, SLOPE } from '../noiseTexture';
import { CITY, CROSS, ROAD } from '../tokyoForms';

/**
 * Токио под дождём: фасады с комнатами за стеклом, вывески, экраны, мокрый
 * асфальт. Свет вывесок лежит в карте uGlow (tokyoForms.glowTexture): им
 * освещены земля, стены, машины и люди — без единой лампы.
 */
export const TOKYO = {
    uNoise: { value: null },
    uGlow: { value: null },
    uSigns: { value: null },
    uTime: { value: 0 },
    /** Неон и экраны: 1 — город сияет, 0 — погас. */
    uNeon: { value: 1 },
    /** Доля горящих окон. */
    uLit: { value: 0.45 },
    /** Запустение: плющ на стенах, трава в трещинах. */
    uRuin: { value: 0 },
    /** Забвение: храм растворяется. */
    uGone: { value: 0 },
    uAmbient: { value: new THREE.Color(0.05, 0.045, 0.07) },
};

const f1 = (v) => v.toFixed(2);

export const TOKYO_COMMON = /* glsl */ `
#define GRAIN ${SLOPE.toFixed(1)}
uniform sampler2D uNoise;
uniform sampler2D uGlow;
uniform float uTime;
uniform float uNeon;
uniform float uLit;
uniform float uRuin;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
/** Свет улицы в точке: сверху вниз он слабеет, без неона остаются фонари. */
vec3 glowAt(vec2 p) {
    vec2 uv = (p - vec2(${f1(CITY.cx)}, ${f1(CITY.cz)})) / vec2(${f1(CITY.x)}, ${f1(CITY.z)}) + 0.5;
    vec3 g = textureLod(uGlow, uv, 0.0).rgb;
    float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    return g * inside * mix(0.16, 1.0, uNeon);
}
`;

const WORLD_VERTEX = `#include <project_vertex>
    {
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
        #endif
        vW = (modelMatrix * wp).xyz;
    }`;

// ─── Фасады ─────────────────────────────────────────────────────────────────

const FACADE = /* glsl */ `
{
    // Округляем: после интерполяции зерно плывёт, и окна рассыпаются в шум
    float kind = floor(vStyle.x + 0.5);
    float seed = floor(vStyle.y + 0.5);
    vec3 n = normalize(vWN);
    vec3 ray = normalize(vW - cameraPosition);
    float dist = length(vW - cameraPosition);
    vec4 grime = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.045);
    vec4 fine = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.4);
    vec3 street = glowAt(vW.xz + n.xz * 2.4);
    float up = exp(-max(vW.y - 4.0, 0.0) * 0.075);
    wallGlow = vec3(0.0);
    wallRough = 0.85;
    vec3 wall = diffuseColor.rgb * (0.75 + grime.r * 0.45);
    // Потёки дождя под карнизом
    wall *= 1.0 - 0.35 * smoothstep(0.45, 0.75, texture2D(uNoise, vec2((vW.x + vW.z) * 0.32, vW.y * 0.012)).r);

    if (kind < 8.0) {
        vec2 size = floor(vWall.zw * 20.0 + 0.5) / 20.0;
        vec2 p = vWall.xy;
        bool shop = p.y < 3.8;
        float office = 1.0 - step(0.5, kind);
        float homes = step(1.5, kind);
        // Комната за окном: ширина, высота, глубина
        vec3 room = shop ? vec3(5.2, 3.8, 6.0) : mix(mix(vec3(2.6, 3.3, 3.6), vec3(3.4, 3.1, 4.4), homes), vec3(4.8, 3.6, 7.0), office);
        room.x = size.x / max(1.0, floor(size.x / room.x + 0.5));
        float y0 = shop ? 0.0 : 3.8;
        vec2 q = (p - vec2(0.0, y0)) / room.xy;
        vec2 id = floor(q);
        vec2 f = fract(q);
        vec2 fw = fwidth(q);
        float far = smoothstep(0.18, 0.75, max(fw.x, fw.y));
        float h1 = hash2(id + seed * 1.37);
        float h2 = hash2(id.yx + seed * 2.11);
        float floorHash = hash1(id.y + seed * 3.7);

        // Где стекло, а где стена
        vec2 lo = shop ? vec2(0.03, 0.06) : mix(mix(vec2(0.18, 0.30), vec2(0.10, 0.12), homes), vec2(0.02, 0.24), office);
        vec2 hi = shop ? vec2(0.97, 0.80) : mix(mix(vec2(0.82, 0.80), vec2(0.90, 0.76), homes), vec2(0.98, 0.93), office);
        vec2 e = max(fw, vec2(0.006));
        vec2 in2 = smoothstep(lo - e, lo + e, f) * (1.0 - smoothstep(hi - e, hi + e, f));
        float glass = in2.x * in2.y;
        // Переплёты
        float bars = shop ? 3.0 : mix(mix(2.0, 2.0, homes), 4.0, office);
        float bar = abs(fract((f.x - lo.x) / (hi.x - lo.x) * bars) - 0.5);
        glass *= 1.0 - smoothstep(0.485 - fw.x * bars, 0.495, bar) * (1.0 - far) * 0.9;
        glass = mix(glass, (hi.x - lo.x) * (hi.y - lo.y), far) * step(p.y, size.y - 0.4);

        // Горит ли: в конторах — этажами, в квартирах — вразнобой
        float on = shop ? step(0.12, h1) * mix(0.25, 1.0, uNeon) : step(1.0 - uLit, mix(h1, mix(h1, floorHash, 0.65), office)) * mix(0.45, 1.0, uNeon);
        vec3 lamp = mix(vec3(1.0, 0.70, 0.40), vec3(0.86, 0.94, 1.0), shop ? step(0.3, h2) : max(office * step(0.25, h2), step(0.72, h2)));

        vec3 inside;
        #ifdef ROOMS
        if (glass > 0.01 && far < 0.98) {
            // Луч идёт сквозь стекло и находит стену, пол или потолок комнаты
            vec3 t = vec3(n.z, 0.0, -n.x);
            vec3 d = vec3(dot(ray, t), ray.y, max(-dot(ray, n), 0.02));
            vec3 o = vec3(f * room.xy, 0.0);
            vec3 hit = vec3((d.x > 0.0 ? room.x - o.x : -o.x) / d.x, (d.y > 0.0 ? room.y - o.y : -o.y) / d.y, room.z / d.z);
            float k = min(hit.x, min(hit.y, hit.z));
            vec3 at = o + d * k;
            vec3 u = at / room;
            // Мелочь внутри комнаты видна только вблизи
            float sharp = 1.0 - smoothstep(0.012, 0.05, max(fw.x, fw.y));
            vec3 paint = mix(vec3(0.62, 0.55, 0.46), vec3(0.55, 0.57, 0.60), h1) * (0.75 + 0.5 * h2);
            vec3 c;
            if (hit.y <= k + 1e-4) {
                if (d.y > 0.0) {
                    // Потолок со светильниками рядами
                    vec2 l = abs(fract(vec2(u.x * 2.0, u.z * 2.0)) - 0.5);
                    float strip = step(l.x, 0.09) * step(l.y, 0.42);
                    c = paint * 0.62 + mix(0.13, strip * 1.7, sharp);
                } else c = paint * 0.28;
            } else {
                vec2 w = hit.z <= k + 1e-4 ? at.xy : at.zy;
                c = paint * mix(0.42, 0.78, u.y);
                // Шкафы, полки, столы у стен; в магазинах — пёстрые ряды
                float unit = floor(w.x / 0.9);
                float tall = (0.25 + 0.5 * hash2(vec2(unit, h1 * 90.0))) * (shop ? 1.25 : 1.0);
                if (u.y < tall) {
                    vec3 goods = vec3(hash2(floor(w * vec2(5.0, 3.2)) + h1), hash2(floor(w * vec2(5.0, 3.2)) + 4.0), hash2(floor(w * vec2(5.0, 3.2)) + 9.0));
                    // Товар стоит на белых полках ровными рядами
                    float shelf = step(0.16, fract(w.y * 3.2)) * step(0.10, fract(w.x * 5.0));
                    c *= shop ? mix(vec3(0.85, 0.80, 0.74), mix(vec3(1.25, 1.2, 1.1), 0.30 + mix(vec3(goods.g), goods, 0.55) * 1.0, shelf), sharp) : vec3(mix(0.42, 0.25 + 0.3 * hash2(vec2(unit, h2 * 50.0)), sharp));
                }
            }
            c *= 1.0 / (1.0 + at.z * at.z * 0.03);
            // Человек у окна
            float px = (0.2 + 0.6 * h2) * room.x + sin(uTime * 0.1 + h1 * 40.0) * 0.35;
            vec3 g = o + d * (1.3 / d.z);
            float body = step(abs(g.x - px), 0.23 - 0.09 * step(1.42, g.y)) * step(g.y, 1.68) * step(0.0, g.y);
            c = mix(c, vec3(0.03), body * step(0.62, h1) * 0.92);
            inside = c;
        } else inside = vec3(0.42);
        #else
        inside = mix(vec3(0.30, 0.29, 0.28) + 0.35 * f.y + (shop ? vec3(hash2(floor(f * vec2(16.0, 7.0)) + h1), hash2(floor(f * vec2(16.0, 7.0)) + 3.0), hash2(floor(f * vec2(16.0, 7.0)) + 7.0)) * 0.35 : vec3(0.0)), vec3(0.42), far);
        #endif
        // Шторы и жалюзи
        float blind = (shop ? 0.0 : step(0.55, hash2(id * 1.9 + seed))) * step(hash2(id * 2.3 + seed) * 0.8 + 0.1, f.y) * (1.0 - far);
        inside = mix(inside, vec3(0.5, 0.46, 0.38) * (0.8 + 0.2 * mix(step(0.5, fract(p.y * mix(7.0, 11.0, office))), 0.5, smoothstep(0.15, 0.5, fwidth(p.y) * 11.0))), blind);
        float lit = mix(on, shop ? 0.85 : uLit * mix(0.45, 1.0, uNeon), far);
        wallGlow += inside * lamp * lit * glass * (shop ? 1.05 : 0.8) * (0.6 + 0.6 * h2);

        // Стена: плитка, пояс перекрытия, балконы с перилами
        vec2 tile = abs(fract(p * vec2(4.0, 8.0)) - 0.5);
        wall *= 1.0 - 0.22 * smoothstep(0.42, 0.48, max(tile.x, tile.y)) * (1.0 - smoothstep(0.1, 0.5, fwidth(p.y) * 8.0)) * step(0.5, kind);
        if (homes > 0.5 && !shop) {
            float rail = (1.0 - smoothstep(0.36, 0.37 + fw.y, f.y)) * smoothstep(0.02, 0.05, f.y);
            float slat = mix(step(0.45, fract(p.x * 7.0)), 0.55, smoothstep(0.15, 0.5, fwidth(p.x) * 7.0));
            float cover = rail * mix(slat, 1.0, step(0.5, floorHash));
            wall = mix(wall, diffuseColor.rgb * 1.15, rail);
            wallGlow *= 1.0 - cover * 0.86;
            glass *= 1.0 - cover;
            wall *= 1.0 - 0.45 * smoothstep(0.76, 1.0, f.y);
        }
        if (office > 0.5 && !shop) wall = mix(wall, vec3(0.055, 0.06, 0.07), 0.75);
        if (shop) wall *= 0.7;
        vec3 glassTone = vec3(0.022, 0.027, 0.034);
        diffuseColor.rgb = mix(wall, glassTone, glass);
        wallRough = mix(0.82, 0.10, glass);
        // Стекло отражает улицу напротив
        float fres = pow(1.0 - clamp(-dot(ray, n), 0.0, 1.0), 4.0);
        wallGlow += glowAt(vW.xz + n.xz * 9.0) * glass * (0.03 + 0.30 * fres) * exp(-max(vW.y - 8.0, 0.0) * 0.06);
    } else {
        diffuseColor.rgb = wall;
    }
    // Плющ: от земли вверх и с крыш вниз
    float vine = smoothstep(1.05, 1.35, uRuin * 1.25 + (grime.r - 0.5) * 1.6 + fine.r * 0.35 - min(vW.y, 40.0) * 0.022);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.018, 0.035, 0.012), vec3(0.075, 0.115, 0.03), fine.r), vine);
    wallGlow *= 1.0 - vine;
    wallGlow += diffuseColor.rgb * street * up * 0.95;
    wallN = normalize(n - vec3(fine.y - 0.5, 0.0, fine.z - 0.5) * (0.12 + vine * 1.6));
}
`;

export function createFacadeMaterial(rooms) {
    TOKYO.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true });
    material.defines = { ...material.defines, ...(rooms ? { ROOMS: '' } : {}) };
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, TOKYO);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec4 aWall;\nattribute vec2 aStyle;\nvarying vec4 vWall;\nvarying vec2 vStyle;\nvarying vec3 vW;\nvarying vec3 vWN;')
            .replace('#include <project_vertex>', `${WORLD_VERTEX}\nvWall = aWall;\nvStyle = aStyle;\nvWN = normal;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${TOKYO_COMMON}\nvarying vec4 vWall;\nvarying vec2 vStyle;\nvarying vec3 vW;\nvarying vec3 vWN;\nvec3 wallGlow;\nvec3 wallN;\nfloat wallRough;`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = wallRough;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(wallN, 0.0)).xyz);')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += wallGlow;');
    };
    material.customProgramCacheKey = () => `tokyo-facade-${rooms}`;
    return material;
}

// ─── Предметы: свечение вершин и свет улицы ─────────────────────────────────

/**
 * Всё, что собрано packer(): цвет вершины, aGlow — свечение (меньше нуля —
 * мигает). power — чему послушен свет: 'neon', 'always'. melt — растворяется
 * с uGone. form: 'car' — aPaint красит кузов и зажигает стоп-сигнал,
 * 'people' — aLook и aCoat одевают пешехода, 'carp' — вымпел на ветру.
 */
export function createGlowMaterial({ power = 'always', melt = false, form = '', rough = 0.7, metal = 0, side = THREE.FrontSide } = {}) {
    TOKYO.uNoise.value = noiseTexture();
    const material = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal, vertexColors: true, side });
    const people = form === 'people';
    const car = form === 'car';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, TOKYO);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute float aGlow;
                varying float vGlow;
                varying vec3 vW;
                uniform float uTime;
                ${people ? 'attribute vec4 aLook;\nattribute vec4 aCoat;\nvarying vec3 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'attribute vec4 aPaint;\nvarying vec4 vPaint;' : ''}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vGlow = aGlow;
                ${car ? 'vPaint = aPaint;' : ''}
                ${form === 'carp' ? `transformed.z += sin(uTime * 2.4 + position.x * 2.2 + float(gl_InstanceID) * 1.7) * 0.16 * -position.x;
                transformed.y += (sin(uTime * 1.7 + position.x * 1.6 + float(gl_InstanceID)) * 0.10 - 0.09) * -position.x;` : ''}
                ${people ? `{
                    // aLook: цвет зонта и фаза шага; w < 0 — стоит
                    vLook = aLook.rgb;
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
                    if (aGlow > 2.5 && aGlow < 3.5 && position.y < 0.55) transformed.x += walk * sin(beat + position.z * 9.0) * 0.012;
                }` : ''}`)
            .replace('#include <project_vertex>', WORLD_VERTEX);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${TOKYO_COMMON}
                uniform float uGone;
                varying float vGlow;
                varying vec3 vW;
                ${people ? 'varying vec3 vLook;\nvarying vec4 vCoat;' : ''}
                ${car ? 'varying vec4 vPaint;' : ''}
                vec3 thingGlow;`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                ${melt ? `{
                    float grain = texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.05).r * 0.55 + texture2D(uNoise, vec2(vW.x - vW.z, vW.y) * 0.4).r * 0.15;
                    if (uGone * 1.75 > grain + 1.0 - clamp(vW.y / 34.0, 0.0, 1.0)) discard;
                }` : ''}
                ${people ? `
                if (vGlow > 3.5 && vGlow < 4.5) {
                    // Зонт просвечивает фонарями
                    diffuseColor.rgb = vLook;
                } else if (vGlow > 4.5) diffuseColor.rgb = mix(vec3(0.018, 0.014, 0.012), vec3(0.55, 0.54, 0.52), vCoat.a);
                else if (vGlow > 2.5) diffuseColor.rgb = vCoat.rgb;` : ''}
                float thing = ${people ? '0.0' : 'max(vGlow, 0.0) + max(-vGlow, 0.0) * smoothstep(0.2, 0.8, sin(uTime * 2.2 + vW.x * 0.05) * 0.5 + 0.5)'};
                ${car ? 'if (vGlow > 20.0) thing = mix(0.45, 1.9, vPaint.a);\nif (vGlow < 0.01 && vColor.g > 0.99) diffuseColor.rgb = vPaint.rgb;' : ''}
                ${melt ? `{
                    // Прожекторы стоят внизу: испод свесов горит, верх стен в тени
                    vec3 flat_ = normalize(cross(dFdx(vW), dFdy(vW)));
                    float tier = fract(max(vW.y - 1.0, 0.0) / 4.7);
                    thing *= mix(1.0, (0.62 - flat_.y * 0.55 + flat_.x * 0.16) * mix(1.5, 0.55, tier), step(thing, 0.9));
                    diffuseColor.rgb *= 0.8 + 0.4 * texture2D(uNoise, vec2(vW.x + vW.z, vW.y) * 0.3).r;
                }` : ''}
                ${power === 'neon' ? 'thing *= mix(0.05, 1.0, uNeon);' : ''}
                thingGlow = diffuseColor.rgb * thing;
                float up = exp(-max(vW.y - 4.0, 0.0) * 0.075);
                thingGlow += diffuseColor.rgb * glowAt(vW.xz) * up * ${people ? '(vGlow > 3.5 && vGlow < 4.5 ? 1.9 : 5.0)' : car ? '3.0' : '2.0'};
                ${car || people ? `{
                    // Мокрая ткань и лак ловят огни улицы по краю
                    vec3 look = normalize(cameraPosition - vW);
                    vec3 facet = normalize(cross(dFdx(vW), dFdy(vW)));
                    float edge = pow(1.0 - abs(dot(look, facet)), 3.0);
                    thingGlow += (glowAt(vW.xz + facet.xz * 4.0) * ${car ? '(0.05 + 0.40 * edge + 0.10 * max(facet.y, 0.0))' : '(0.035 + 0.16 * edge)'} + ${car ? '0.006' : '0.003'}) * step(thing, 0.4);
                }` : ''}`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += thingGlow;');
    };
    material.customProgramCacheKey = () => `tokyo-glow-${power}-${melt}-${form}`;
    return material;
}

/** Пятна света от фар на мокром асфальте: одно на машину, складываются. */
export function createBeamMaterial() {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uNoise: TOKYO.uNoise },
        vertexShader: 'varying vec2 vP;\nvarying vec2 vW;\nvoid main() { vP = position.xz; vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uNoise;
            varying vec2 vP;
            varying vec2 vW;
            void main() {
                float x = vP.x;
                float a = exp(-pow((abs(vP.y) - 0.45 - x * 0.04) / (0.42 + x * 0.10), 2.0));
                float k = a * smoothstep(0.0, 1.6, x) * exp(-x * 0.32) * (1.0 - smoothstep(8.0, 10.0, x));
                gl_FragColor = vec4(vec3(1.0, 0.92, 0.76) * k * 0.30 * (0.55 + 0.9 * texture2D(uNoise, vW * 0.4).r), 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

// ─── Вывески и экраны ───────────────────────────────────────────────────────

const SIGN_VERTEX = /* glsl */ `
attribute vec2 aSign;
varying vec2 vUv;
varying vec2 vSign;
varying vec3 vTone;
varying vec3 vW;
varying float vFar;
void main() {
    vUv = uv;
    vSign = aSign;
    vTone = color;
    vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mv = viewMatrix * vec4(vW, 1.0);
    vFar = -mv.z;
    gl_Position = projectionMatrix * mv;
}`;

export function createSignMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { ...TOKYO, uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } },
        vertexColors: true,
        vertexShader: SIGN_VERTEX,
        fragmentShader: /* glsl */ `
            uniform sampler2D uSigns;
            uniform vec3 uFog;
            uniform vec2 uFogRange;
            ${TOKYO_COMMON}
            varying vec2 vUv;
            varying vec2 vSign;
            varying vec3 vTone;
            varying vec3 vW;
            varying float vFar;
            void main() {
                vec3 ink = texture2D(uSigns, vUv).rgb;
                // Плохой контакт: редкие вывески моргают, гаснущий город — все
                float t = floor(uTime * 11.0) + vSign.y * 97.0;
                float bad = step(0.93, vSign.y) + (1.0 - uNeon) * step(0.7, vSign.y);
                float power = uNeon * (1.0 - min(bad, 1.0) * step(0.62, hash1(t)) * 0.8);
                power = max(power, step(0.96, vSign.y) * 0.5 * step(0.45, hash1(t)));
                vec3 c;
                if (vSign.x > 1.5) c = vec3(0.022) + vTone * 0.05 * power;
                else if (vSign.x > 0.5) {
                    // Световой короб: светлый или цветной, буквы тёмные или белые
                    vec3 board = vSign.y > 0.45 ? vTone * 1.25 : vec3(1.0, 0.95, 0.86) * 0.95;
                    vec3 text = vSign.y > 0.45 ? vec3(1.5) : vTone * 0.35;
                    c = mix(board, text, smoothstep(0.35, 0.6, ink.r)) * (0.10 + 0.95 * power);
                    c = mix(c, vec3(0.02), ink.b * 0.85);
                } else {
                    // Неон: белёсая трубка, цветной ореол, рамка
                    c = vec3(0.012, 0.012, 0.016) + vTone * (ink.g * 0.55 + ink.b * 1.7) * power;
                    c += mix(vTone, vec3(1.0), 0.42) * smoothstep(0.35, 0.7, ink.r) * mix(0.10, 2.6, power);
                }
                float fog = smoothstep(uFogRange.x, uFogRange.y, vFar);
                gl_FragColor = vec4(mix(c, uFog, fog), 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

/** Экраны во весь фасад: сами рисуют рекламу-сон — Фудзи, волны, карпов. */
export function createScreenMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { ...TOKYO, uAspect: { value: 1 }, uShift: { value: 0 } },
        vertexShader: 'varying vec2 vUv;\nvarying vec3 vW;\nvoid main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uSigns;
            uniform float uAspect;
            uniform float uShift;
            ${TOKYO_COMMON}
            varying vec2 vUv;
            varying vec3 vW;
            vec3 fuji(vec2 p, float t) {
                // Рассвет за Фудзи, облака плывут поясом
                vec3 c = mix(vec3(1.0, 0.42, 0.22), vec3(0.16, 0.10, 0.42), smoothstep(-0.2, 0.55, p.y));
                float sun = length(p - vec2(0.24, -0.02 + 0.1 * sin(t * 0.2)));
                c = mix(c, vec3(1.0, 0.16, 0.10), 1.0 - smoothstep(0.150, 0.156, sun));
                float ridge = 0.23 - abs(p.x + 0.1) * 0.62 + 0.05 * exp(-abs(p.x + 0.1) * 12.0) * -1.0;
                float m = smoothstep(0.004, -0.004, p.y - ridge);
                float snow = smoothstep(0.02, -0.02, 0.10 + 0.03 * sin(p.x * 70.0) - p.y) ;
                c = mix(c, mix(vec3(0.10, 0.13, 0.36), vec3(0.96, 0.95, 1.0), snow), m);
                float cl = texture2D(uNoise, vec2(p.x * 0.35 + t * 0.012, p.y * 1.4)).r;
                c = mix(c, vec3(1.0, 0.86, 0.80), smoothstep(0.52, 0.62, cl) * smoothstep(0.16, 0.02, abs(p.y + 0.16)));
                return c;
            }
            vec3 wave(vec2 p, float t) {
                vec3 c = mix(vec3(0.93, 0.88, 0.74), vec3(0.72, 0.80, 0.80), p.y + 0.5);
                for (int i = 0; i < 5; i++) {
                    float k = float(i);
                    float y = 0.16 - k * 0.14 + sin(p.x * (4.0 + k) + t * (0.7 + k * 0.12) + k * 1.9) * 0.075 + sin(p.x * 13.0 - t * 1.6 + k) * 0.014;
                    vec3 sea = mix(vec3(0.10, 0.34, 0.58), vec3(0.02, 0.08, 0.26), k / 4.0);
                    float d = y - p.y;
                    c = mix(c, sea, smoothstep(-0.003, 0.003, d));
                    c = mix(c, vec3(0.97), smoothstep(-0.002, 0.002, d) * (1.0 - smoothstep(0.012, 0.024 + 0.02 * hash1(floor(p.x * 34.0) + k), d)));
                }
                return c;
            }
            vec3 carp(vec2 p, float t) {
                vec3 c = mix(vec3(0.01, 0.10, 0.13), vec3(0.02, 0.26, 0.28), texture2D(uNoise, p * 0.6 + t * 0.01).r);
                for (int i = 0; i < 6; i++) {
                    float k = float(i);
                    float a = t * (0.22 + 0.05 * k) * (mod(k, 2.0) * 2.0 - 1.0) + k * 2.1;
                    vec2 at = vec2(cos(a) * (0.25 + 0.05 * k), sin(a * 1.3) * 0.26);
                    vec2 dir = normalize(vec2(-sin(a) * (0.25 + 0.05 * k), cos(a * 1.3) * 0.34) * (mod(k, 2.0) * 2.0 - 1.0));
                    vec2 q = p - at;
                    vec2 l = vec2(dot(q, dir), dot(q, vec2(-dir.y, dir.x)));
                    l.y += sin(l.x * 18.0 - t * 5.0 + k) * 0.012 * smoothstep(0.05, -0.14, l.x);
                    float w = 0.034 * sqrt(max(0.0, 1.0 - pow(l.x / 0.115, 2.0)));
                    float body = smoothstep(0.003, -0.003, abs(l.y) - w) * step(abs(l.x), 0.112);
                    float tail = smoothstep(0.004, -0.004, abs(l.y) - (-l.x - 0.09) * 0.55) * step(-0.17, l.x) * step(l.x, -0.09);
                    vec3 koi = mix(vec3(1.0), vec3(1.0, 0.22, 0.05), smoothstep(0.45, 0.55, texture2D(uNoise, l * 2.6 + k * 0.17).r));
                    c = mix(c, koi, max(body, tail));
                }
                return c;
            }
            vec3 word(vec2 uv, float t) {
                // Бегущее слово во весь экран
                float i = mod(floor(t * 0.35), 8.0);
                vec2 cell = vec2(mod(i, 2.0) * 0.5, 1.0 - (1024.0 + floor(i / 2.0) * 128.0 + 128.0) / 1536.0);
                vec2 q = vec2(uv.x, (uv.y - 0.5) * 4.0 / uAspect + 0.5);
                float in1 = step(0.0, q.y) * step(q.y, 1.0);
                vec3 ink = texture2D(uSigns, cell + q * vec2(0.5, 128.0 / 1536.0)).rgb * in1;
                float band = step(0.5, fract((uv.x + uv.y * 0.6) * 5.0 - t * 0.25));
                vec3 c = mix(vec3(0.96, 0.05, 0.28), vec3(1.0, 0.30, 0.10), band);
                return mix(c, vec3(1.0, 0.97, 0.88), smoothstep(0.4, 0.6, ink.r));
            }
            void main() {
                float t = uTime + uShift;
                float show = t / 9.0;
                float a = mod(floor(show), 4.0);
                vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0) * 1.3;
                vec3 c = a < 0.5 ? fuji(p, t) : a < 1.5 ? word(vUv, t) : a < 2.5 ? wave(p, t) : carp(p, t);
                // Смена ролика — белая вспышка
                c = mix(c, vec3(1.0), smoothstep(0.035, 0.0, fract(show)) + smoothstep(0.985, 1.0, fract(show)));
                // Вблизи видны светодиоды
                vec2 led = abs(fract(vUv * vec2(96.0 * uAspect, 96.0)) - 0.5);
                float fine = fwidth(vUv.y) * 96.0;
                c *= mix(1.25 - 1.1 * smoothstep(0.30, 0.5, max(led.x, led.y)), 0.95, smoothstep(0.10, 0.28, fine));
                // Без тока: редкие строки помех
                float noise = hash2(floor(vUv * vec2(40.0, 60.0)) + floor(uTime * 9.0));
                float row = step(0.86, hash1(floor(vUv.y * 24.0) + floor(uTime * 3.0)));
                c = mix(vec3(0.012) + vec3(0.10, 0.12, 0.13) * noise * row, min(c * c, vec3(0.95)) * 0.80, smoothstep(0.25, 0.8, uNeon));
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

// ─── Мокрая улица ───────────────────────────────────────────────────────────

/** В HD отражение снято зеркалом, в лёгком режиме собрано по карте света. */
export const streetFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 uAmbient;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform vec3 uHorizon;
#ifdef MIRROR
varying vec4 vMirror;
#endif
varying vec3 vW;
${TOKYO_COMMON}
/** Круги от капель: в каждой клетке свой, со своим временем. */
vec2 drops(vec2 p, float t) {
    vec2 id = floor(p);
    vec2 g = vec2(0.0);
    vec2 f = fract(p) - 0.5;
    float life = fract(t + hash2(id));
    float n = floor(t + hash2(id));
    vec2 at = (vec2(hash2(id + n), hash2(id.yx + n * 1.7)) - 0.5) * 0.5;
    vec2 d = f - at;
    float r = length(d);
    float ring = sin((r - life * 0.45) * 60.0) * exp(-pow((r - life * 0.45) * 13.0, 2.0)) * (1.0 - life);
    g += d / max(r, 0.02) * ring;
    return g;
}
/** Зебра: полосы вдоль z с шагом 0.9 м. */
float bars(float x, float w) { return smoothstep(0.25 - w, 0.25 + w, abs(fract(x / 0.95) - 0.5)); }
float within(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
void main() {
    vec2 p = vW.xz;
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float w = max(fwidth(p.x), fwidth(p.y)) * 0.7 + 0.004;
    float near = falloff(46.0, 12.0, dist);
    vec4 n0 = texture2D(uNoise, p * 0.021);
    vec4 n1 = texture2D(uNoise, p.yx * 0.11);
    vec4 n2 = texture2D(uNoise, p * 0.9);
    vec4 n3 = texture2D(uNoise, p.yx * 4.7);

    float ave = 1.0 - smoothstep(${f1(ROAD)} - w, ${f1(ROAD)} + w, abs(p.x));
    float street = within(p.y, ${f1(CROSS.z0)}, ${f1(CROSS.z1)}, w);
    float road = max(ave, street);
    vec3 asphalt = vec3(0.034, 0.035, 0.038) * (0.7 + 0.6 * n1.r) * (1.0 + (n3.a - 0.5) * 0.9 * near);
    // Заплаты и трещины
    asphalt *= 1.0 - 0.3 * smoothstep(0.55, 0.57, n0.r);
    asphalt *= 1.0 - 0.55 * falloff(0.018, 0.004, abs(n1.r - 0.5)) * near;

    // Тротуар: плитка и жёлтая тактильная дорожка
    vec2 slab = abs(fract(p / vec2(0.6, 0.3) + vec2(0.0, 0.0)) - 0.5);
    vec3 walk = vec3(0.115, 0.108, 0.104) * (0.75 + 0.5 * hash2(floor(p / vec2(0.6, 0.3)))) * (0.8 + 0.4 * n1.r);
    walk *= 1.0 - 0.5 * smoothstep(0.45, 0.49, max(slab.x, slab.y)) * near;
    float guide = max(within(abs(p.x), 10.9, 11.25, w) * step(p.y, 5.5), within(p.y, 7.7, 8.05, w) * step(12.0, abs(p.x)));
    guide = max(guide, within(p.y, 25.8, 26.15, w) * step(12.0, abs(p.x)));
    vec2 dot2 = fract(p / 0.175) - 0.5;
    walk = mix(walk, vec3(0.42, 0.28, 0.03) * (0.8 + 0.4 * falloff(0.34, 0.2, length(dot2)) * near), guide * 0.85);
    vec3 base = mix(walk, asphalt, road);

    // Разметка: полосы, стоп-линии, зебры по сторонам и накрест
    float cross_ = step(abs(p.x), 9.0) * within(p.y, 5.6, 28.4, 0.01);
    float paint = 0.0;
    float open_ = 1.0 - step(5.0, p.y) * step(p.y, 29.0);
    paint = max(paint, within(p.x, -0.09, 0.09, w) * open_);
    paint = max(paint, within(abs(p.x), 4.42, 4.55, w) * open_ * step(0.45, fract(p.y / 9.0)));
    paint = max(paint, within(abs(p.x), 8.65, 8.78, w) * open_);
    paint = max(paint, within(p.y, 16.92, 17.08, w) * step(15.5, abs(p.x)));
    paint = max(paint, within(p.x, 0.2, 8.6, w) * within(p.y, 4.6, 5.0, w));
    paint = max(paint, within(p.x, -8.6, -0.2, w) * within(p.y, 29.0, 29.4, w));
    float zebra = within(abs(p.x), -1.0, 8.6, w) * max(within(p.y, 6.0, 9.8, w), within(p.y, 24.2, 28.0, w)) * bars(p.x, w);
    zebra = max(zebra, within(abs(p.x), 9.4, 13.2, w) * within(p.y, 10.4, 23.6, w) * bars(p.y, w));
    vec2 c = vec2(p.x, p.y - ${f1(CROSS.mid)});
    vec2 dir = normalize(vec2(9.0, 7.0));
    float diag = min(abs(c.x * dir.y - c.y * dir.x), abs(c.x * dir.y + c.y * dir.x));
    zebra = max(zebra, within(diag, -1.0, 1.9, w) * bars(p.x, w) * step(abs(c.y), 6.9) * step(abs(c.x), 8.9));
    paint = max(paint * (1.0 - cross_ * 0.0), zebra);
    float worn = smoothstep(0.24, 0.50, n2.r * 0.55 + n1.r * 0.45);
    base = mix(base, vec3(0.46, 0.45, 0.43), paint * road * mix(0.35, 0.95, worn));
    // Люки
    vec2 lid = mod(p + vec2(4.6, 3.0), vec2(9.2, 17.0)) - vec2(4.6, 8.5);
    float hole = 1.0 - smoothstep(0.34, 0.34 + w, length(lid));
    base = mix(base, vec3(0.05) * (0.6 + 0.8 * step(0.5, fract(length(lid) * 9.0))), hole * road);
    // Трава в трещинах заброшенной улицы
    float weed = smoothstep(1.0, 1.25, uRuin * 1.1 + (n1.r - 0.5) * 1.5 + n2.r * 0.35 - road * 0.18);
    base = mix(base, mix(vec3(0.02, 0.035, 0.01), vec3(0.08, 0.11, 0.03), n2.r), weed);

    // Вода: лужи в низинах и плёнка всюду
    float puddle = smoothstep(0.50, 0.60, n0.r * 0.62 + n1.r * 0.38) * mix(0.45, 1.0, road) * (1.0 - paint * 0.35);
    vec2 g = (n3.yz - 0.5) * 0.34 * near + (n2.yz - 0.5) * 0.20;
    g *= 1.0 - puddle * 0.94;
    g += (drops(p * 1.6, uTime * 1.3) + drops(p * 2.3 + 7.0, uTime * 1.7)) * 0.20 * near * mix(0.35, 1.0, puddle);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = clamp(dot(N, V), 0.02, 1.0);
    float F = 0.06 + 0.94 * pow(1.0 - NV, 4.0);

    vec3 light = glowAt(p);
    vec3 col = base * mix(1.0, 0.62, puddle) * (light * 1.55 + uAmbient);

    vec3 refl;
    #ifdef MIRROR
        vec2 uv = vMirror.xy / vMirror.w + vec2(N.x * 0.10, -N.z * 0.16);
        // Шероховатый асфальт тянет огни в вертикальные полосы
        float rough = 1.0 - puddle * 0.9;
        float jitter = texture2D(uNoise, gl_FragCoord.xy / 64.0).a - 0.5;
        refl = vec3(0.0);
        float sum = 0.0;
        for (int i = -3; i <= 3; i++) {
            float k = (float(i) + jitter * 0.9) / 3.0;
            float weight = exp(-k * k * 1.6);
            refl += min(textureLod(tDiffuse, clamp(uv + vec2(0.0, k * 0.11 * rough), 0.002, 0.998), rough * 3.2).rgb, vec3(6.0)) * weight;
            sum += weight;
        }
        refl /= sum;
    #else
        // Огни стоят дальше по лучу: собираем их вдоль дорожки от зрителя
        vec2 away = -normalize(V.xz);
        refl = vec3(0.0);
        for (int i = 0; i < 5; i++) {
            float k = 2.5 + float(i) * float(i) * 2.2 + float(i) * 2.0;
            refl += glowAt(p + away * k + g * 14.0) * (1.05 - float(i) * 0.08);
        }
        // Карта света размыта: поднимаем контраст, чтобы пятна огней читались
        float bright = max(refl.r, max(refl.g, refl.b));
        refl = mix(vec3(bright), refl, 1.7) * smoothstep(0.15, 2.2, bright) * (0.45 + 0.55 * puddle) + uHorizon * 0.5 * puddle;
        refl = max(refl, 0.0);
        col *= 0.62;
    #endif
    float gloss = mix(0.62, 1.0, puddle) * mix(0.55, 1.0, road);
    col += refl * F * gloss * 1.25;
    float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
}
`;
