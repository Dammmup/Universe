import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EYE, WORLDS, angleOf, layoutFor, pixelsAt, placeOf, pulseOf } from '../../data/finalePlan';

const TURN = Math.PI * 2;
/** Оборот кольца — четыре минуты: миры сменяют друг друга, но не убегают. */
const PACE = TURN / 240;
const HOLD = new THREE.Vector3(); const AHEAD = new THREE.Vector3();
const smooth = (t) => t * t * (3 - 2 * t);
/** Ведёт кадр: раскладка, рождение миров из ядра, вращение, импульс, выбор. */
export function Conductor({ rig, focus, calm }) {
    const size = useThree((s) => s.size); const camera = useThree((s) => s.camera);
    const lay = useMemo(() => layoutFor(size.width, size.height), [size.width, size.height]);
    const chosen = WORLDS.findIndex((w) => w.id === focus);
    useEffect(() => () => camera.clearViewOffset(), [camera]);

    useFrame(({ controls }, delta) => {
        const dt = Math.min(delta, 0.1); const r = rig; const w = size.width; const h = size.height;
        r.lay = lay;
        // Кадр сдвинут целиком: середина свободного места — центр кольца
        const eye = Math.max(4, camera.position.length());
        r.k = lay.unit / pixelsAt(h, EYE.distance);

        r.age = calm ? 99 : r.age + dt;
        r.dawn = Math.min(1, r.age / 1.4);
        r.grown = Math.min(9.5, r.age * 1.55);
        const beat = pulseOf(r.age - 8);
        r.pulse = r.age > 8 ? beat.s : -1; r.flash = r.age > 8 ? beat.flash : -1;
        r.blaze = r.flash < 0 ? 0 : Math.exp(-r.flash * 2.2) * 1.6;

        // Выбранный мир подходит к зрителю, кольцо поворачивается к нему
        if (chosen >= 0) {
            let gap = (-angleOf(chosen) - r.spin) % TURN; if (gap > Math.PI) gap -= TURN; if (gap < -Math.PI) gap += TURN;
            r.spin += gap * (1 - Math.exp(-dt * 1.6));
        } else if (!calm) r.spin += PACE * dt;
        const ease = calm ? 1 : 1 - Math.exp(-dt * 2.6);
        r.hush += ((chosen >= 0 ? 1 : 0) - r.hush) * ease;
        const slide = smooth(r.hush); const place = lay.shift.map((v, i) => v + (lay.middle[i] - v) * slide);
        camera.setViewOffset(w, h, place[0], place[1], w, h); camera.updateMatrixWorld();
        AHEAD.copy(controls?.target ?? HOLD.set(0, 0, 0)).sub(camera.position).normalize();
        HOLD.copy(camera.position).addScaledVector(AHEAD, eye * 0.5);
        const held = lay.held / pixelsAt(h, eye * 0.5);

        WORLDS.forEach((_, i) => {
            const spot = placeOf(i, lay, r.spin); const at = r.at[i].set(...spot).multiplyScalar(r.k);
            r.near[i] = Math.cos(angleOf(i) + r.spin);
            // Миры рождаются по очереди: шар выходит из ядра и встаёт на место
            const birth = smooth(THREE.MathUtils.clamp((r.age - 0.5 - i * 0.42) / 1.5, 0, 1)); r.born[i] = birth;
            at.multiplyScalar(0.25 + 0.75 * birth);
            r.pull[i] += ((i === chosen ? 1 : 0) - r.pull[i]) * ease; if (r.pull[i] < 0.0008) r.pull[i] = 0;
            const p = smooth(r.pull[i]); at.lerp(HOLD, p);
            r.size[i] = THREE.MathUtils.lerp(r.k * birth, held, p);
            // Импульс прошёл сквозь шар; волна от ядра доходит до всех сразу
            const s = r.pulse - (i + 1); const pass = r.pulse < 0 ? 0 : Math.exp(-Math.abs(s) * (s < 0 ? 14 : 3.2));
            const wave = r.flash < 0 ? 0 : Math.exp(-(((r.flash * 2.1 - lay.ring) / 0.7) ** 2)) * 0.55;
            r.hit[i] = Math.max(pass, wave);
        });
    });
    return null;
}
