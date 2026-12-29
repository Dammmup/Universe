import * as THREE from 'three';

/**
 * Листва в два прохода. Лист вырезан из карточки, поэтому за каждой видимой
 * точкой кроны ещё три-четыре закрытых, и свет, тени и просвет считались
 * для всех. Теперь сначала в глубину ложится один вырез (cut), а
 * цвет считается только там, где глубина совпала точь-в-точь, — для видимого.
 *
 * Программа у обоих проходов одна, их различает uCut: иначе видеокарта вправе
 * округлить положение вершин по-разному, и в кронах появились бы дыры.
 *
 * make() собирает материал заново при каждом вызове; у обоих должны совпасть
 * настройки и customProgramCacheKey. Рисуют пару InstancedSet и Leafy (locations/kit.jsx).
 *
 * twice = false — один проход, как у обычного выреза: в лёгком режиме точек мало,
 * и вторая порция вершин слабому телефону дороже закрытых листьев.
 */
export function cutFirst(make, twice) {
    if (!twice) return make();
    const [cut, material] = [make(), make()];
    [cut, material].forEach((m, i) => {
        m.defines.CUT_FIRST = '';
        const build = m.onBeforeCompile;
        m.onBeforeCompile = (shader, gl) => {
            build(shader, gl);
            shader.uniforms.uCut = { value: i ? 0 : 1 };
        };
    });
    cut.colorWrite = false;
    material.depthFunc = THREE.EqualDepth;
    material.userData.cut = cut;
    material.addEventListener('dispose', () => cut.dispose());
    return material;
}

/** Вставляется перед цветом: нужны leafAlpha() и uniform uCut. Проход выреза здесь и кончается. */
export const CUT = /* glsl */ `
#ifdef CUT_FIRST
if (uCut > 0.5) {
    float cutA = leafAlpha();
    #ifdef ALPHA_TO_COVERAGE
        cutA = smoothstep(alphaTest, alphaTest + fwidth(cutA), cutA);
        if (cutA == 0.0) discard;
    #else
        if (cutA < alphaTest) discard;
    #endif
    gl_FragColor = vec4(0.0, 0.0, 0.0, cutA);
    return;
}
#endif
`;

/** Вместо alphatest_fragment: во втором проходе вырезано уже глубиной. */
export const CUT_TEST = /* glsl */ `
#ifdef CUT_FIRST
    diffuseColor.a = 1.0;
#else
    #include <alphatest_fragment>
#endif
`;
