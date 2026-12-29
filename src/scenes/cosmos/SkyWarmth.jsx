import { useSkyMaps } from '../../lib/skyAssets';
import { useEarthTextures } from '../../lib/earthTextures';

/**
 * Карты космоса и Земли уходят на видеокарту ещё на первом экране (это делает
 * сам useTexture, как только они приехали). Раньше они ждали вспышки перехода
 * и держали её: взрыв кончался заминкой.
 */
export default function SkyWarmth() {
    useSkyMaps();
    useEarthTextures();
    return null;
}
