import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { frameRatio } from '../../lib/frame';
import { grainTexture } from '../../lib/grain';

/** Общие для всех шейдеров сцены величины: где Солнце и сколько от него света. */
export const SHARED = {
    uSunAt: { value: new THREE.Vector3() },
    uLight: { value: new THREE.Color(1, 0.97, 0.92) },
};

/** Материал живёт, пока жив компонент. */
export function useShader(make, deps) {
    const material = useMemo(() => {
        const { uniforms, ...rest } = make();
        const m = new THREE.ShaderMaterial({ ...rest, uniforms: { ...SHARED, uGrain: { value: grainTexture() }, uTime: { value: 0 }, uFlip: { value: 0 }, ...uniforms } });
        return m;
        // Зависимости передаёт вызывающий
        // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
    }, deps);
    useEffect(() => () => material.dispose(), [material]);
    return material;
}

export function useGeometry(make, deps) {
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
    const g = useMemo(make, deps);
    useEffect(() => () => [g].flat().forEach((one) => one.dispose()), [g]);
    return g;
}

/** Плавно ведёт uniform к цели; k — доля пути в секунду. */
export function glide(uniform, to, delta, k = 1.4) {
    uniform.value += (to - uniform.value) * (1 - Math.exp(-Math.min(delta, 0.1) * k));
    if (Math.abs(uniform.value - to) < 0.0005) uniform.value = to;
    return uniform.value;
}

export const pick = (onSelect, id) => (id ? {
    onClick: (e) => { e.stopPropagation(); onSelect(id); },
    onPointerOver: (e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; },
    onPointerOut: () => { document.body.style.cursor = 'auto'; },
} : { raycast: () => null });

export const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
export const off = () => null;

/** Пикселей на единицу размера на единичной дистанции. */
export const pointScale = (state) => (state.size.height * frameRatio(state.gl)) / (2 * Math.tan(THREE.MathUtils.degToRad(state.camera.fov) / 2));
