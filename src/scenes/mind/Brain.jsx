import React, { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { fiberGeometry } from '../../lib/mindAssets';
import { createFiberMaterial, createMaskMaterial, createShellMaterial, createSpaceMaterial } from '../../lib/shaders/mind';
import { buildStudio } from '../../lib/studio';
import { still, useDispose } from '../cell/kit';

/** Тьма вокруг, свет и отражения. */
export function Space({ uniforms }) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const space = useMemo(() => createSpaceMaterial(uniforms), [uniforms]);
    useDispose(space);
    useEffect(() => {
        const target = buildStudio(gl);
        const was = { map: scene.environment, k: scene.environmentIntensity };
        scene.environment = target.texture;
        scene.environmentIntensity = 0.34;
        return () => {
            if (scene.environment === target.texture) { scene.environment = was.map; scene.environmentIntensity = was.k; }
            target.dispose();
        };
    }, [gl, scene]);
    return (
        <>
            <mesh material={space} renderOrder={-10} frustumCulled={false} raycast={still}><sphereGeometry args={[80, 32, 20]} /></mesh>
            <hemisphereLight args={['#dbe6ff', '#2a1c38', 0.3]} />
            <directionalLight position={[7, 9, 8]} intensity={1.35} color="#fff4ec" />
            {/* Контровой: отделяет край мозга от темноты */}
            <directionalLight position={[-9, 4, -10]} intensity={1.3} color="#9db8ff" />
        </>
    );
}

/**
 * Мозг-препарат: волокна внутри, поверх — просвечивающая кора. Порядок важен:
 * дальняя стенка, волокна и нейроны, их свет, глубина ближней стенки, она сама.
 */
export function Brain({ model, uniforms, low, mini = false }) {
    const fibers = useMemo(() => fiberGeometry(low ? 0.45 : 1, mini ? 3 : 1), [low, mini]);
    const [far, near, mask, thread] = useMemo(() => [createShellMaterial(uniforms, { back: true, low: true }), createShellMaterial(uniforms, { low }), createMaskMaterial(uniforms), createFiberMaterial(uniforms)], [uniforms, low]);
    useDispose(far, near, mask, thread);
    return (
        <>
            {!low && <mesh geometry={model.shell} material={far} renderOrder={1} frustumCulled={false} raycast={still} />}
            <mesh geometry={fibers} material={thread} renderOrder={2} frustumCulled={false} raycast={still} />
            <mesh geometry={model.shell} material={mask} renderOrder={5} frustumCulled={false} raycast={still} />
            <mesh geometry={model.shell} material={near} renderOrder={6} frustumCulled={false} raycast={still} />
        </>
    );
}
