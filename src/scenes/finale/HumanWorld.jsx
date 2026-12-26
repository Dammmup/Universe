import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useHuman } from '../../lib/humanAssets';
import { MuscleLayer, useFlex } from '../body/MuscleLayer';
import { SkinLayer } from '../body/SkinLayer';
import { SOLE } from '../body/peel';
import { off } from '../cosmos/kit';
import { useClose } from './useClose';

const SCALE = 0.232;
const SIDE = new THREE.Vector3(); const AT = new THREE.Vector3();
/** Слой виден всегда: снимать его нечему, режет только плоскость. */
const open = () => ({ plane: new THREE.Plane(new THREE.Vector3(1, 0, 0), 0), state: { current: { p: 1 } } });
const COVER = { state: { current: { p: 0 } } };

function Inside({ human, rev, clip, flex, mini }) {
    const deep = useHuman('deep');
    return deep && <MuscleLayer deep={deep} human={human} rev={rev} clip={clip} cover={COVER} flex={flex} mini={mini} />;
}

/**
 * Человек под стеклом, как в анатомическом атласе: слева кожа, справа — то,
 * что под ней. Граница проходит по середине тела и поворачивается с ним.
 */
export default function HumanWorld({ rev, rig, index, low, calm }) {
    const whole = useHuman('skin'); const close = useClose(rig, index); const human = close ? whole : whole?.mini; const flex = useFlex(rev); const root = useRef();
    const [skin, flesh] = useMemo(() => [open(), open()], []);
    useFrame(({ clock }) => {
        const g = root.current; if (!g) return; const t = clock.elapsedTime;
        g.rotation.y = calm ? -0.25 : -0.12 + Math.sin(t * 0.16) * 0.55;
        g.rotation.z = rev.balance ? Math.sin(t * 1.3) * 0.05 : 0;
        SIDE.set(Math.cos(g.rotation.y), 0, -Math.sin(g.rotation.y)); AT.copy(rig.at[index]);
        // На слабой машине мышц нет — кожа целая
        const away = low ? 99 : 0;
        skin.plane.setFromNormalAndCoplanarPoint(SIDE.clone().negate(), AT); skin.plane.constant += away;
        flesh.plane.setFromNormalAndCoplanarPoint(SIDE, AT);
    });
    if (!human) return null;
    return (
        <group ref={root}>
            <group scale={SCALE} position={[0, -0.01, 0]}>
                <SkinLayer human={human} present rev={rev} clip={skin} flex={flex} low={low} />
                {!low && <Inside human={human} rev={rev} clip={flesh} flex={flex} mini={!close} />}
                <mesh position={[0, SOLE - 0.16, 0.1]} raycast={off}>
                    <cylinderGeometry args={[1.5, 1.6, 0.3, 64]} />
                    <meshStandardMaterial color="#2a2d35" roughness={0.32} metalness={0.1} />
                </mesh>
            </group>
        </group>
    );
}
