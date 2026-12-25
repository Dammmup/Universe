import { useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { frame } from '../../lib/frame';
import { miniUniforms, putUnderGlass } from '../../lib/shaders/finale';

/**
 * Ставит готовую сцену под стекло: root — её группа, scale — во сколько раз
 * она уменьшена внутри шара. Лишнее за стеклом не рисуется.
 */
export function useMini(root, rig, index, scale, ready) {
    const mini = useMemo(() => miniUniforms(), []);
    const dpr = useThree((s) => s.viewport.dpr);
    useLayoutEffect(() => { root.current?.traverse((o) => { [o.material].flat().forEach((m) => m && putUnderGlass(m, mini)); }); }, [root, mini, ready]);
    useFrame(({ camera, size }) => {
        const r = rig.size[index]; const k = Math.min(dpr, 2) * frame.scale;
        mini.uBallInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
        mini.uBall.value.set(rig.at[index].x, rig.at[index].y, rig.at[index].z, r * 0.985);
        mini.uBallSize.value.set(Math.floor(size.width * k), Math.floor(size.height * k)); mini.uMini.value = Math.max(1e-4, r * scale);
    });
    return mini;
}
