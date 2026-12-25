import * as THREE from 'three';
import { BODIES, COMET, MOON, onOrbit, period, placeAt, turnAt } from '../data/skyPlan.js';

/**
 * Часовой механизм системы: где сейчас каждое тело. Без отрисовки — сцена,
 * подписи и камера читают одни и те же точки.
 *
 * Без тяготения тела не гаснут, а уходят: каждое срывается с орбиты по
 * касательной и чуть наружу, ближние — первыми. Вернулось тяготение — их
 * стягивает обратно.
 */
const LOOSE_SECONDS = 9;
const ease = (t) => t * t * (3 - 2 * t);

export function createOrrery() {
    const at = [0, 0, 0];
    const ahead = [0, 0, 0];
    const pos = { sun: new THREE.Vector3(), moon: new THREE.Vector3() };
    [...BODIES, COMET].forEach((b) => { pos[b.id] = new THREE.Vector3(); });
    const away = new THREE.Vector3();
    const sky = {
        pos,
        /** Доля эллипса, пройденная от перигелия: за планетой тянется след орбиты. */
        turn: {},
        /** Прошло секунд по часам планет и по своим часам кометы. */
        time: 0,
        cometTime: 0,
        /** 0 — орбиты целы, 1 — всё разлетелось. */
        loose: 0,
        pace: 1,
        moonTurn: 0.9,
        cometWay: new THREE.Vector3(1, 0, 0),
    };

    function put(body, t, lag) {
        const turn = turnAt(body, t);
        onOrbit(body, turn, at);
        sky.turn[body.id] = turn / (Math.PI * 2);
        const p = pos[body.id].fromArray(at);
        const gone = ease(THREE.MathUtils.clamp(sky.loose * 1.6 - lag * 0.6, 0, 1));
        if (gone <= 0) return;
        placeAt(body, t + period(body) * 0.004, ahead);
        away.set(ahead[0] - at[0], ahead[1] - at[1], ahead[2] - at[2]).normalize();
        const reach = 5 + body.a * 0.5;
        p.addScaledVector(away, reach * gone).multiplyScalar(1 + 0.22 * gone);
        p.y += Math.sin(body.node * 9) * reach * 0.34 * gone;
    }

    /** pace — ход планет, cometPace — ход кометы, loose — держит ли тяготение. */
    sky.step = (delta, { pace = 1, cometPace = 1, loose = false, held = false } = {}) => {
        const dt = Math.min(delta, 0.1);
        if (!held) {
            sky.pace += (pace - sky.pace) * Math.min(1, dt * 2.5);
            sky.time += dt * sky.pace * (1 - 0.85 * ease(sky.loose));
            sky.cometTime += dt * cometPace * sky.pace;
            sky.loose = THREE.MathUtils.clamp(sky.loose + (loose ? dt : -dt * 1.6) / LOOSE_SECONDS, 0, 1);
            sky.moonTurn += (dt * sky.pace * Math.PI * 2) / MOON.period;
        }
        BODIES.forEach((b, i) => put(b, sky.time, i / (BODIES.length - 1)));
        sky.turn.comet = turnAt(COMET, sky.cometTime) / (Math.PI * 2);
        placeAt(COMET, sky.cometTime, at);
        placeAt(COMET, sky.cometTime + 0.05, ahead);
        pos.comet.fromArray(at);
        sky.cometWay.set(ahead[0] - at[0], ahead[1] - at[1], ahead[2] - at[2]).normalize();
        const gone = ease(sky.loose); const r = MOON.orbit * (1 + gone * 3.2); const m = sky.moonTurn;
        pos.moon.set(Math.cos(m) * r, Math.sin(m - 0.8) * r * Math.sin(MOON.lean), -Math.sin(m) * r).add(pos.earth);
        return sky;
    };
    sky.step(0);
    return sky;
}
