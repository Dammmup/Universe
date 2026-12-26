import React, { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { ORDER, useMirror } from './kit';
import { easeMirror } from '../../lib/mirror';
import { lakeVertex } from '../../lib/shaders/lake';

/**
 * Горизонтальная гладь — мостовая или река. В HD это зеркало всей сцены
 * (define MIRROR, tDiffuse с уменьшенными копиями для размытия), в лёгком
 * режиме — просто плоскость: отражение шейдер собирает сам. level() — высота
 * сейчас, если вода уходит; null — воды нет, и отражение не считается.
 *
 * Группа с userData={DRY} (lib/optics) в зеркало не попадает: так обходят всё, что из воды
 * не видно, — его не приходится рисовать второй раз.
 */
export function MirrorFloor({ low, fragment, uniforms, size, position, level }) {
    const view = useThree((s) => s.size);
    const dpr = useThree((s) => s.viewport.dpr);
    const mesh = useMemo(() => {
        const geometry = new THREE.PlaneGeometry(...size);
        const shader = {
            name: 'MirrorFloor',
            uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
            vertexShader: lakeVertex,
            fragmentShader: fragment,
        };
        let out;
        if (low) out = new THREE.Mesh(geometry, new THREE.ShaderMaterial(shader));
        else {
            out = new Reflector(geometry, { shader, textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.002 });
            out.material.defines = { MIRROR: '' };
            // Размытие берём из уменьшенных копий отражения
            const { texture } = out.getRenderTarget();
            texture.generateMipmaps = true;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            const paint = out.onBeforeRender;
            out.onBeforeRender = (gl, scene, camera) => {
                const hidden = [];
                scene.traverseVisible((o) => { if (o.userData.dry) hidden.push(o); });
                hidden.forEach((o) => { o.visible = false; });
                try {
                    paint.call(out, gl, scene, camera);
                } finally {
                    hidden.forEach((o) => { o.visible = true; });
                }
            };
            easeMirror(out, { crop: false });
        }
        Object.assign(out.material.uniforms, uniforms, { uFog: { value: new THREE.Color() }, uFogRange: { value: new THREE.Vector2(60, 400) } });
        out.rotation.x = -Math.PI / 2;
        out.position.set(...position);
        out.raycast = () => null;
        return out;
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
    useFrame(({ scene }) => {
        if (level) {
            const y = level();
            mesh.visible = y !== null;
            if (y !== null) mesh.position.y = y;
        }
        if (!scene.fog) return;
        mesh.material.uniforms.uFog.value.copy(scene.fog.color);
        mesh.material.uniforms.uFogRange.value.set(scene.fog.near, scene.fog.far);
    });
    useMirror(mesh, !low, [position[0] - size[0] / 2, position[0] + size[0] / 2, position[2] - size[1] / 2, position[2] + size[1] / 2]);
    return <primitive object={mesh} renderOrder={ORDER.ground} />;
}
