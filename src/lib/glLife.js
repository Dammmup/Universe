import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { buildStudio } from './studio';

/**
 * Которая по счёту жизнь у видеокарты. Телефон отбирает контекст у вкладки в
 * фоне и потом отдаёт пустой: сетки и текстуры three зальёт сам, а напечатанное
 * на видеокарте (отражения, панорама неба) пропало. Кто печатает — ставит это
 * число в зависимости и печатает заново.
 */
export function useGlLife() {
    const gl = useThree((s) => s.gl);
    const [life, setLife] = useState(0);
    useEffect(() => {
        const canvas = gl.domElement;
        const back = () => setLife((n) => n + 1);
        canvas.addEventListener('webglcontextrestored', back);
        return () => canvas.removeEventListener('webglcontextrestored', back);
    }, [gl]);
    return life;
}

/** Отражения фотостудии (lib/studio.js), пока сцена на экране. */
export function useStudio(intensity) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const life = useGlLife();
    useEffect(() => {
        const target = buildStudio(gl);
        const was = { map: scene.environment, k: scene.environmentIntensity };
        scene.environment = target.texture;
        scene.environmentIntensity = intensity;
        return () => {
            if (scene.environment === target.texture) { scene.environment = was.map; scene.environmentIntensity = was.k; }
            target.dispose();
        };
    }, [gl, scene, intensity, life]);
}
