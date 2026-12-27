import * as THREE from 'three';
import { ATLAS, KIND, leafSheet } from './leafForms';
import { noiseTexture } from './noiseTexture';

/**
 * Лист-атлас: снимок живых веток (lib/leafForms.js) прямо на видеокарте, один
 * раз при входе в место. Две карты рядом: в первой яркость листа, доля стебля
 * и жилок, жребий листа и вырез; во второй — наклон, просвет и близость края.
 * Цвета в атласе нет: его даёт крона, поэтому лист может пожелтеть и засохнуть.
 */

const vertex = /* glsl */ `
in vec3 aAlong;
in vec4 aLeaf;
in vec4 aCell;
in float aWide;
in float aShade;
out vec3 vN;
out vec3 vAlong;
out vec4 vLeaf;
out vec4 vCell;
out vec3 vAt;
out float vWide;
out float vShade;
void main() {
    vN = normal;
    vAlong = aAlong;
    vLeaf = aLeaf;
    vCell = aCell;
    vWide = aWide;
    vShade = aShade;
    vAt = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragment = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oLeaf;
layout(location = 1) out vec4 oFace;
uniform sampler2D uNoise;
in vec3 vN;
in vec3 vAlong;
in vec4 vLeaf;
in vec4 vCell;
in vec3 vAt;
in float vWide;
in float vShade;
float falloff(float from, float to, float x) { return 1.0 - smoothstep(to, from, x); }
void main() {
    // Лист не залезает в соседнюю клетку
    vec2 in01 = abs(vAt.xy - vCell.xy) - vCell.zw + 0.012;
    if (max(in01.x, in01.y) > 0.0) discard;
    float a = vLeaf.x;
    float m = abs(vLeaf.y);
    float dice = vLeaf.z;
    int kind = int(vLeaf.w + 0.5);
    vec3 n = normalize(vN);
    if (n.z < 0.0) n = -n;
    vec3 along = normalize(vAlong);
    vec4 cloud = texture(uNoise, vec2(a * 0.31, vLeaf.y * 0.13) + dice * 7.0);
    vec4 grain = texture(uNoise, vAt.xy * 0.9 + dice);
    float px = length(fwidth(vAt.xy));
    float tone = 0.86 + 0.28 * cloud.r;
    float pale = 0.0;
    float thin = 0.85 + 0.15 * cloud.a;
    float edge = max(smoothstep(0.62, 1.0, m), smoothstep(0.88, 1.0, a));
    if (kind == ${KIND.stem}) {
        tone = 0.50 + 0.25 * grain.r;
        pale = 1.0;
        thin = 0.0;
        edge = 0.0;
    } else {
        bool big = kind == ${KIND.paddle} || kind == ${KIND.split} || (kind == ${KIND.heart} && vWide > 0.3);
        // Боковые жилки: сколько их и как круто уходят к кончику
        float rows = kind == ${KIND.paddle} ? 58.0 : (kind == ${KIND.strap} ? 0.0 : (kind == ${KIND.split} ? 8.0 : 9.0));
        float lean = kind == ${KIND.paddle} ? 0.035 : (kind == ${KIND.net} ? 0.20 : 0.26);
        float w = (a - m * lean - m * m * lean * 0.4) * rows;
        float f = abs(fract(w) - 0.5) * 2.0;
        float mid = falloff(kind == ${KIND.paddle} ? 0.040 : 0.030, 0.012, m * vWide / (big ? 1.0 : 0.62)) * (1.0 - a * 0.6);
        if (kind == ${KIND.strap}) mid = falloff(0.30, 0.10, m);
        float side = rows > 0.0 ? falloff(0.22, 0.05, 1.0 - f) * (1.0 - m * 0.55) * smoothstep(0.02, 0.09, a) : 0.0;
        if (kind == ${KIND.paddle}) side *= 0.75 + 0.5 * step(0.7, fract(floor(w + 0.5) * 0.37));
        // Мелкая сетка между ними видна только на больших листьях
        float net = 0.0;
        if (big && kind != ${KIND.paddle}) {
            vec2 c = vec2(a * 30.0 + cloud.y, m * 9.0 + cloud.z + floor(w) * 0.37);
            net = max(falloff(0.10, 0.02, abs(fract(c.x) - 0.5)), falloff(0.12, 0.03, abs(fract(c.y) - 0.5))) * 0.16;
        }
        float vein = max(mid, max(side * (big ? 0.72 : 0.42), net));
        pale = vein * (big ? 0.80 : 0.62);
        tone *= 1.0 + vein * 0.24;
        // Вдоль средней жилки листа лежит тень желобка
        if (big) tone *= 1.0 - 0.22 * falloff(0.16, 0.03, m) * (1.0 - mid);
        thin *= 1.0 - max(mid * 0.85, max(side * 0.55, net * 0.5));
        // Между жилками лист вздут, вдоль средней — желобок
        float puff = rows > 0.0 ? sin(6.2832 * w) * (kind == ${KIND.paddle} ? 0.05 : 0.22) * smoothstep(0.02, 0.2, m) : 0.0;
        n = normalize(n + along * puff + (cloud.yzy - 0.5) * vec3(0.5, 0.5, 0.0) + (grain.yzy - 0.5) * vec3(0.18, 0.18, 0.0));
        if (kind == ${KIND.split}) {
            // Монстера: прорези между жилками от края и дыры у середины
            float slot = 1.0 - f;
            float reach = 0.44 + 0.12 * fract(floor(w) * 0.61 + 0.2);
            if (slot > 0.74 && m > reach + (1.0 - slot) * 1.1 && a > 0.10 && a < 0.86) discard;
            if (length(vec2((slot - 1.0) * 1.3, (m - 0.25) * 4.5)) < 0.42 && a > 0.16 && a < 0.7) discard;
        }
        if (kind == ${KIND.paddle}) {
            // Ветер рвёт весло по жилкам
            float tear = fract(floor(w) * 0.6180 + (vLeaf.y > 0.0 ? 0.37 : 0.0));
            if (tear > 0.90 && f < 0.30 && m > 0.30 + tear * 0.4) discard;
        }
        // Погрызы и бурые пятна
        float bite = texture(uNoise, vec2(vAt.x * 0.83 + vAt.y * 0.21, vAt.y * 0.47 - vAt.x * 0.9) + dice * 3.0).r;
        if (big && bite > 0.86) discard;
        float spot = smoothstep(0.80, 0.86, bite + (dice - 0.5) * 0.08);
        edge = max(edge, spot);
        tone *= 1.0 - spot * 0.35;
        tone *= 0.82 + dice * 0.36;
    }
    tone *= vShade;
    thin *= mix(0.35, 1.0, vShade);
    oLeaf = vec4(clamp(tone * 0.5, 0.0, 1.0), pale, dice, 1.0);
    oFace = vec4(n.xy * 0.5 + 0.5, thin, edge);
}`;

/** Подложка: у краёв выреза уменьшенные копии берут цвет листа, а не черноту. */
const ground = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oLeaf;
layout(location = 1) out vec4 oFace;
void main() {
    oLeaf = vec4(0.36, 0.10, 0.5, 0.0);
    oFace = vec4(0.5, 0.5, 0.6, 0.2);
}`;

/** Две карты атласа. Пустые, пока их не нарисует printLeaves. */
export function createLeafAtlas(size, anisotropy = 4) {
    const target = new THREE.WebGLRenderTarget(size, size, {
        count: 2,
        samples: 4,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        anisotropy,
    });
    return target;
}

/** Снимает все ветки в атлас. Вызывать при входе и после потери контекста. */
export function printLeaves(gl, target) {
    const sheet = leafSheet(target.width > 1024);
    const back = new THREE.PlaneGeometry(2, 2);
    const paint = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader: fragment, side: THREE.DoubleSide, blending: THREE.NoBlending, uniforms: { uNoise: { value: noiseTexture() } },
    });
    const wash = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: ground, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    const scene = new THREE.Scene();
    const floor = new THREE.Mesh(back, wash);
    const leaves = new THREE.Mesh(sheet, paint);
    floor.renderOrder = -1;
    [floor, leaves].forEach((m) => { m.frustumCulled = false; scene.add(m); });
    const camera = new THREE.OrthographicCamera(0, ATLAS.cols, ATLAS.rows * 2, 0, 0.1, 20);
    camera.position.z = 10;
    const before = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    gl.setRenderTarget(before);
    [sheet, back, paint, wash].forEach((x) => x.dispose());
}
