import React, { useLayoutEffect, useRef } from 'react';
import { useStore } from '../store';
import { Arctic } from './locations/Arctic';
import { Ocean } from './locations/Ocean';
import { Mountains } from './locations/Mountains';
import { Taiga } from './locations/Taiga';
import { Jungle } from './locations/Jungle';
import { Desert } from './locations/Desert';
import { Cairo } from './locations/Cairo';
import { Dubai } from './locations/Dubai';
import { NewYork } from './locations/NewYork';
import { Tokyo } from './locations/Tokyo';
import { Amsterdam } from './locations/CityLocations';
import { Mumbai } from './locations/Mumbai';
import { Shenzhen } from './locations/Shenzhen';

const SCENES = {
    jungle: Jungle,
    taiga: Taiga,
    desert: Desert,
    arctic: Arctic,
    ocean: Ocean,
    mountains: Mountains,
    tokyo: Tokyo,
    newyork: NewYork,
    dubai: Dubai,
    mumbai: Mumbai,
    amsterdam: Amsterdam,
    shenzhen: Shenzhen,
    cairo: Cairo,
};

/**
 * При уходе освобождает видеопамять местности. Формы и материалы диорамы
 * создают сами, а не разметкой, поэтому React их за собой не убирает.
 * Освободить дважды или общее — не страшно: three загрузит его заново.
 */
function Place({ children }) {
    const ref = useRef();
    useLayoutEffect(() => {
        const root = ref.current;
        return () => root.traverse((o) => {
            o.geometry?.dispose();
            [o.material].flat().forEach((m) => m?.dispose());
        });
    }, []);
    return <group ref={ref}>{children}</group>;
}

/**
 * Диорама выбранной локации мезо-уровня. Сама смена накрыта вуалью
 * (store.enterLocation), поэтому сцена просто подменяется целиком: key
 * гарантирует, что прежняя местность размонтируется со всеми своими ресурсами.
 */
export default function Location() {
    const id = useStore((s) => s.location);
    const Scene = SCENES[id];
    if (!Scene) return null;
    return <Place key={id}><Scene /></Place>;
}
