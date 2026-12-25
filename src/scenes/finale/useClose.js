import { useState } from 'react';
import { useFrame } from '@react-three/fiber';

/** Шар разглядывают: его взяли в руки или он и в кольце во весь экран. */
export const isClose = (rig, index) => rig.pull[index] > 0.02 || rig.lay.unit > 190;

/**
 * То же, но для разметки. Пока шар стоит в кольце, мир в нём величиной с
 * ладонь: рисуется миниатюра, полная форма приходит, когда шар берут.
 */
export function useClose(rig, index) {
    const [close, setClose] = useState(() => isClose(rig, index));
    useFrame(() => { const now = isClose(rig, index); if (now !== close) setClose(now); });
    return close;
}
