import React, { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { useMirror } from './kit';
import { easeMirror } from '../../lib/mirror';
import { lakeVertex } from '../../lib/shaders/lake';

/**
 * Озеро: в HD — зеркало всей сцены, в лёгком — берег по карте высот.
 * env — общие величины сцены, clouds — панорама неба, fragment — lakeFragment(…).
 */
export function Lake({ low, sky, env, clouds, fragment, size: [width, depth], center: [x, z] }) {
    const view = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const { mesh, uniforms } = useMemo(() => {
        const geometry = new THREE.PlaneGeometry(width, depth);
        const shader = {
            name: 'Lake',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: lakeVertex,
            fragmentShader: fragment,
        };
        let water;
        if (low) {
            water = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        } else {
            water = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            water.material.defines = { MIRROR: '' };
            easeMirror(water);
        }
        Object.assign(water.material.uniforms, env, clouds, {
            uHorizon: { value: new THREE.Color(sky.horizon) },
            uZenith: { value: new THREE.Color(sky.top) },
            uFog: { value: new THREE.Color() },
            uFogRange: { value: new THREE.Vector2(60, 460) },
        });
        Object.assign(water.material, {
            transparent: true,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        water.rotation.x = -Math.PI / 2;
        water.position.set(x, 0, z);
        water.raycast = () => null;
        water.renderOrder = -1;
        return { mesh: water, uniforms: water.material.uniforms };
    }, [low]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => {
        mesh.geometry.dispose();
        if (mesh.dispose) mesh.dispose();
        else mesh.material.dispose();
    }, [mesh]);
    useEffect(() => {
        if (low) return;
        const k = Math.min(dpr, 2) * 0.6;
        mesh.getRenderTarget().setSize(Math.max(64, Math.round(view.width * k)), Math.max(64, Math.round(view.height * k)));
    }, [mesh, low, view, dpr]);
    const tint = useMemo(() => new THREE.Color(), []);
    useFrame((state, delta) => {
        const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.1);
        uniforms.uHorizon.value.lerp(tint.set(sky.horizon), k);
        uniforms.uZenith.value.lerp(tint.set(sky.top), k);
        const { fog } = state.scene;
        if (fog) {
            uniforms.uFog.value.copy(fog.color);
            uniforms.uFogRange.value.set(fog.near, fog.far);
        }
        mesh.position.y = env.uSea.value;
    });
    useMirror(mesh, !low, [x - width / 2, x + width / 2, z - depth / 2, z + depth / 2]);
    return <primitive object={mesh} />;
}
