import React from 'react';
import { ICE_REGIONS } from '../../data/geography';
import { latLonToVec3 } from '../../lib/geo';
import { DustRiver, Flocks } from './MapLife';

/**
 * Клик по ледяным щитам Гренландии и Антарктиды. Сам лёд — на снимке и в
 * шейдере Земли; здесь только невидимые области попадания.
 */
function Glaciers({ radius, onSelect }) {
    return ICE_REGIONS.map((region) => (
        <mesh
            key={region.name}
            visible={false}
            position={latLonToVec3(region.lat, region.lon, radius + 0.12)}
            onClick={(e) => { e.stopPropagation(); onSelect('glaciers'); }}
            onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = 'auto'; }}
        >
            <sphereGeometry args={[0.45, 8, 6]} />
        </mesh>
    ));
}

/**
 * Живое поверх природной карты. Лесов, гор и городов здесь больше нет: на
 * снимке они настоящие, а фигурки поверх снимка выдавали модель.
 */
export default function NatureLayer({ radius, reversedFactors, setActiveFactor, active, sunDir }) {
    if (!active) return null;
    return (
        <group>
            <DustRiver radius={radius} storm={!!reversedFactors.sandstorm} sunDir={sunDir} />
            <Flocks radius={radius} scattered={!!reversedFactors.migration} sunDir={sunDir} />
            <Glaciers radius={radius} onSelect={setActiveFactor} />
        </group>
    );
}
