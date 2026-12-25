import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildStudio } from '../../lib/studio';
import { sunRadius } from '../../lib/softShadows';
import { createCellMaterial, createFarMaterial, createTissueBackdrop } from '../../lib/shaders/cell';
import { still, useDispose } from './kit';

const HAZE = '#0a1a2b';

/**
 * Свет и среда. Клетка подвешена в жидкости: дальнее тает в синеве, сзади
 * идёт холодный контровой свет — на нём видно, что ткань полупрозрачна.
 */
export function Medium({ uniforms, far }) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const backdrop = useMemo(() => createTissueBackdrop(uniforms), [uniforms]);
    const dim = useMemo(() => createFarMaterial(), []);
    useDispose(backdrop, dim);
    useEffect(() => {
        const target = buildStudio(gl);
        const was = { map: scene.environment, k: scene.environmentIntensity, fog: scene.fog };
        scene.environment = target.texture;
        scene.environmentIntensity = 0.3;
        scene.fog = new THREE.Fog(HAZE, 12, 21);
        return () => {
            if (scene.environment === target.texture) { scene.environment = was.map; scene.environmentIntensity = was.k; }
            scene.fog = was.fog;
            target.dispose();
        };
    }, [gl, scene]);
    // Дымка отсчитывается от клетки, а не от камеры: отойди — и клетка всё
    // равно чистая, а даль за ней по-прежнему тонет
    const sun = useRef(); const count = useRef(0);
    useFrame(({ camera }) => {
        // Клетка почти неподвижна: тени хватает обновления каждый четвёртый кадр
        if (sun.current) { sun.current.shadow.autoUpdate = false; if (count.current % 4 === 0) sun.current.shadow.needsUpdate = true; count.current += 1; }
        if (!scene.fog) return;
        const away = camera.position.length();
        scene.fog.near = away - 0.2; scene.fog.far = away + 8.2;
    });
    return (
        <>
            <mesh material={backdrop} renderOrder={-10} frustumCulled={false} raycast={still}><sphereGeometry args={[70, 48, 32]} /></mesh>
            {far && <mesh geometry={far} material={dim} position={[9.5, 5.5, -13]} rotation={[0.3, 2.5, 0.5]} scale={1.15} raycast={still} />}
            {far && <mesh geometry={far} material={dim} position={[-12, -7.5, -15]} rotation={[-0.4, 0.5, 2.2]} scale={1.2} raycast={still} />}
            <hemisphereLight args={['#dfeeff', '#3a2440', 0.22]} />
            <directionalLight
                ref={sun}
                position={[-4.5, 7, 8.5]}
                intensity={2.2}
                color="#fff0e0"
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-camera-left={-7.5}
                shadow-camera-right={7.5}
                shadow-camera-top={6.5}
                shadow-camera-bottom={-6.5}
                shadow-camera-near={2}
                shadow-camera-far={22}
                shadow-bias={-0.0006}
                shadow-normalBias={0.025}
                shadow-radius={sunRadius(7.5, 2, 22, 0.1)}
                // В жидкости свет рассеян: тень не бывает глухой
                shadow-intensity={0.72}
            />
            <directionalLight position={[6, 3.5, -7]} intensity={2.1} color="#7fc8ff" />
            <directionalLight position={[-7, -2, -5]} intensity={1.05} color="#c78bff" />
        </>
    );
}

/** Вылепленное тело клетки: оболочки, органеллы, миелин. */
export function CellBody({ cell, uniforms, low }) {
    const ref = useRef();
    const shell = useMemo(() => createCellMaterial('shell', uniforms, low), [uniforms, low]);
    const core = useMemo(() => createCellMaterial('core', uniforms, low), [uniforms, low]);
    const wrap = useMemo(() => createCellMaterial('wrap', uniforms, low), [uniforms, low]);
    useDispose(shell, core, wrap);
    useLayoutEffect(() => { ref.current.children.forEach((m) => { m.castShadow = !low; m.receiveShadow = !low; }); }, [low]);
    return (
        <group ref={ref}>
            <mesh geometry={cell.core} material={core} raycast={still} />
            <mesh geometry={cell.shell} material={shell} raycast={still} />
            <mesh geometry={cell.wrap} material={wrap} raycast={still} />
        </group>
    );
}
