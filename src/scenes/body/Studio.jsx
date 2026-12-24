import React, { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { sunRadius } from '../../lib/softShadows';
import { buildStudio } from '../../lib/studio';
import { SOLE } from './peel';

/**
 * Студия портретной съёмки: бесшовный светлый фон, пол с настоящей тенью,
 * большой софтбокс сбоку и холодный контровой свет. Отражения в глазах и на
 * влажных тканях даёт комната из lib/studio.js.
 */
export function Studio({ low }) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    useEffect(() => {
        const target = buildStudio(gl);
        const was = { map: scene.environment, k: scene.environmentIntensity };
        scene.environment = target.texture;
        scene.environmentIntensity = 0.5;
        return () => {
            if (scene.environment === target.texture) { scene.environment = was.map; scene.environmentIntensity = was.k; }
            target.dispose();
        };
    }, [gl, scene]);

    const floor = useMemo(() => new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // Пол темнеет под фигурой и растворяется в фоне: отсюда «бесшовная» стена.
        // Контактная тень собрана из пятен под каждой стопой
        fragmentShader: `
            varying vec2 vAt;
            float blob(vec2 p, vec2 c, vec2 r) { vec2 d = (p - c) / r; return exp(-dot(d, d)); }
            void main() {
                vec2 p = vec2(abs(vAt.x), -vAt.y);
                float a = blob(p, vec2(0.48, -0.08), vec2(0.2, 0.44)) * 0.62 + blob(p, vec2(0.3, -0.05), vec2(1.2, 0.95)) * 0.22;
                a += 0.1 * smoothstep(7.5, 1.0, length(vAt));
                gl_FragColor = vec4(vec3(0.17, 0.19, 0.25), a);
            }`,
    }), []);
    const shade = useMemo(() => new THREE.ShadowMaterial({ color: '#27304a', opacity: 0.24 }), []);
    useEffect(() => () => { floor.dispose(); shade.dispose(); }, [floor, shade]);

    return (
        <group>
            <hemisphereLight args={['#fff4ec', '#5a647a', 0.16]} />
            {/* Источник широкий, как студийный софтбокс: тени без резких краёв */}
            <directionalLight
                position={[5.5, 6, 4.2]}
                intensity={2.7}
                color="#fff0e2"
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-camera-left={-5}
                shadow-camera-right={5}
                shadow-camera-top={5.5}
                shadow-camera-bottom={-5.5}
                shadow-camera-near={1}
                shadow-camera-far={20}
                shadow-bias={-0.0006}
                shadow-normalBias={0.02}
                shadow-radius={sunRadius(5, 1, 20, 0.12)}
            />
            <directionalLight position={[-4, 2.5, 3]} intensity={0.55} color="#e8eeff" />
            <directionalLight position={[-3, 5, -6]} intensity={2.2} color="#bcd8ff" />
            <mesh material={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, SOLE - 0.004, 0]} renderOrder={-2} raycast={() => null}><circleGeometry args={[7.5, 48]} /></mesh>
            {!low && <mesh material={shade} rotation={[-Math.PI / 2, 0, 0]} position={[0, SOLE, 0]} receiveShadow renderOrder={-1} raycast={() => null}><circleGeometry args={[7.5, 48]} /></mesh>}
        </group>
    );
}
