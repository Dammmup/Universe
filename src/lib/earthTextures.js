import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { EARTH_TEXTURE_PATHS, TEXTURE_ANISOTROPY } from './quality';

/**
 * Карты Земли: цвет суши и ночные огни — съёмка NASA, высоты суши, рельеф,
 * резкая маска воды и облака. Откуда каждая — assets-src/CREDITS.md.
 *
 * Пути и разрешение выбирает lib/quality.js: на слабой машине грузится
 * лёгкий набор. Сами карты пережаты в webp — scripts/textures.mjs, исходники
 * лежат в assets-src и в сборку не идут.
 */
export { EARTH_TEXTURE_PATHS };

const dressed = new WeakSet();

/**
 * Текстуры остаются в линейном цветовом пространстве: декодирование sRGB делает
 * сам шейдер, поэтому картинка не зависит от того, как драйвер трактует формат.
 */
export function useEarthTextures() {
    const textures = useTexture(EARTH_TEXTURE_PATHS);

    return useMemo(() => {
        // Уже одетые карты второй раз на видеокарту не отправляем
        if (dressed.has(textures.day)) return textures;
        dressed.add(textures.day);
        // Одноканальные карты держим одним каналом: вчетверо меньше видеопамяти
        [textures.night, textures.water, textures.clouds, textures.height].forEach((tex) => { tex.format = THREE.RedFormat; });
        Object.values(textures).forEach((tex) => {
            tex.colorSpace = THREE.LinearSRGBColorSpace;
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.anisotropy = TEXTURE_ANISOTROPY;
            tex.needsUpdate = true;
        });
        return textures;
    }, [textures]);
}

useTexture.preload(Object.values(EARTH_TEXTURE_PATHS));
