import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FAR, MOON, SUN_RADIUS, bodyById } from '../../data/skyPlan';

/**
 * Что показать, когда открыт фактор. at — тело, r — что должно войти в кадр,
 * fill — какую долю свободного места занять, turn — угол к Солнцу (фаза),
 * lift — насколько смотреть сверху, в радианах; beside — сбоку от линии
 * Земля — Луна, чтобы вошли обе.
 */
const VIEWS = {
    sun: { at: 'sun', r: SUN_RADIUS, fill: 0.62, lift: 0.12 },
    radiation: { at: 'sun', r: 24, fill: 0.86, lift: 0.34 },
    heating: { at: 'mercury', fill: 0.62, turn: 0.95, lift: 0.12 },
    venusHeat: { at: 'venus', fill: 0.62, turn: 0.85, lift: 0.14 },
    gravity: { at: 'earth', r: 4.6, fill: 0.84, turn: 0.95, lift: 0.36 },
    tides: { at: 'earth', r: 3.1, fill: 0.92, lift: 0.2, beside: true },
    moonlight: { at: 'moon', r: MOON.radius, fill: 0.5, turn: 0.75, lift: 0.1 },
    freezing: { at: 'mars', fill: 0.64, turn: 0.75, lift: 0.3 },
    jupiterStorm: { at: 'jupiter', fill: 0.68, turn: 0.6, lift: -0.12 },
    saturnRings: { at: 'saturn', r: 6.6, fill: 0.92, turn: 0.72, lift: 0.36 },
    acceleration: { at: 'comet', r: 9, fill: 0.8, turn: 1.35, lift: 0.3 },
    ...Object.fromEntries(FAR.map((f) => [f.id, { at: f.id, r: f.size, fill: 0.86 }])),
    galaxy: { sky: true },
};

const SECONDS = 2.8;
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const UP = new THREE.Vector3(0, 1, 0);
const P = new THREE.Vector3(); const D = new THREE.Vector3(); const E = new THREE.Vector3(); const Q = new THREE.Quaternion(); const ONE = new THREE.Quaternion();

/**
 * Полёт к открытому фактору. Планета идёт по орбите — камера идёт рядом,
 * зритель в это время может её облетать. Карточка закрыта — камера
 * возвращается туда, откуда улетела.
 */
export function Pilot({ sky, far, core, active, held, calm }) {
    const size = useThree((s) => s.size); const camera = useThree((s) => s.camera);
    const trip = useRef({ id: null, t: 1, home: null, side: 1, from: null, last: new THREE.Vector3(), shift: new THREE.Vector2() });
    useEffect(() => () => camera.clearViewOffset(), [camera]);

    useFrame(({ controls }, delta) => {
        const s = trip.current; const dt = Math.min(delta, 0.1);
        const narrow = size.width < 640; const wantsShift = active && !held;
        // Карточка закрывает часть кадра: объект встаёт в середину оставшегося
        const card = narrow ? [0, size.height * 0.19] : [202, 0];
        s.shift.x += ((wantsShift ? card[0] : 0) - s.shift.x) * (1 - Math.exp(-dt * 3)); s.shift.y += ((wantsShift ? card[1] : 0) - s.shift.y) * (1 - Math.exp(-dt * 3));
        if (s.shift.lengthSq() > 0.25) camera.setViewOffset(size.width, size.height, s.shift.x, s.shift.y, size.width, size.height);
        else if (camera.view?.enabled) camera.clearViewOffset();

        if (held || !controls) { s.id = null; s.home = null; s.t = 1; return; }
        const goal = active && VIEWS[active] ? active : null;
        if (goal !== s.id) {
            if (!s.id && goal && !s.home) s.home = { eye: camera.position.clone(), at: controls.target.clone() };
            s.from = { off: camera.position.clone().sub(controls.target), at: controls.target.clone() };
            s.t = calm ? 1 : 0; s.id = goal; s.jump = calm;
            controls.minDistance = 0.1; controls.maxDistance = Infinity;
            if (goal && !VIEWS[goal].sky) {
                const v = VIEWS[goal]; const at = sky.pos[v.at] ?? far[v.at];
                // Солнце светит сбоку: с какого — решает, откуда ближе лететь
                D.copy(at).negate().setY(0).normalize(); E.subVectors(camera.position, at); s.side = D.x * E.z - D.z * E.x > 0 ? -1 : 1; s.last.copy(at);
                s.dir0 = E.setY(0).normalize().clone();
                if (v.beside) {
                    s.dir0.subVectors(sky.pos.moon, sky.pos.earth).setY(0).normalize().applyAxisAngle(UP, Math.PI / 2);
                    if (s.dir0.dot(D) < 0) s.dir0.negate();
                    // Чуть к Солнцу: иначе половина океана в ночи
                    s.dir0.addScaledVector(D, 0.45).normalize();
                }
            }
        }
        if (!s.id && !s.home) return;

        // Куда: точка взгляда и камера относительно неё
        const v = s.id ? VIEWS[s.id] : null; const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2); let r = 6;
        if (!v) { P.copy(s.home.at); E.subVectors(s.home.eye, s.home.at); } else if (v.sky) { E.copy(core).multiplyScalar(-30); P.copy(s.home.eye).addScaledVector(core, 30); } else {
            const at = sky.pos[v.at] ?? far[v.at]; const body = bodyById(v.at); r = v.r ?? body?.radius ?? 1; P.copy(at); if (v.beside) P.lerp(sky.pos.moon, 0.36);
            const room = narrow ? Math.min(size.width, size.height * 0.38) : Math.min(size.width - 404, size.height);
            const away = r / (v.fill * tan * (room / size.height));
            if (far[v.at]) D.subVectors(s.home.eye, at).normalize();
            else {
                if (v.at === 'sun' || v.beside) D.copy(s.dir0); else D.copy(at).negate().setY(0).normalize().applyAxisAngle(UP, s.side * (v.turn ?? 0.7));
                D.multiplyScalar(Math.cos(v.lift ?? 0)).addScaledVector(UP, Math.sin(v.lift ?? 0));
            }
            E.copy(D).multiplyScalar(away);
        }

        if (s.t < 1 || s.jump) {
            s.t = s.jump ? 1 : Math.min(1, s.t + dt / SECONDS); s.jump = false; const k = smoother(s.t);
            // Направление поворачивается, расстояние меняется в разы, а не на метры:
            // так подлёт к песчинке и к туманности идёт с одной скоростью
            const from = s.from.off; const a = from.length(); const b = E.length();
            Q.setFromUnitVectors(D.copy(from).divideScalar(a), UP.clone().copy(E).divideScalar(b)); ONE.identity().slerp(Q, k); D.applyQuaternion(ONE).multiplyScalar(Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k));
            controls.target.lerpVectors(s.from.at, P, smoother(Math.min(1, s.t * 1.25)));
            camera.position.copy(controls.target).add(D);
            // Сквозь Солнце не летаем
            const hot = SUN_RADIUS * 1.5; const d = camera.position.length(); if (d < hot) camera.position.multiplyScalar(hot / Math.max(d, 0.01));
            camera.lookAt(controls.target); if (v && !v.sky) s.last.copy(P);
            if (s.t >= 1) { controls.minDistance = v ? r * 1.25 : 9; controls.maxDistance = v ? Math.max(60, b * 2.5) : 170; if (!v) s.home = null; }
        } else if (v && !v.sky) {
            D.subVectors(P, s.last); camera.position.add(D); controls.target.add(D); s.last.copy(P);
        }
    });
    return null;
}
