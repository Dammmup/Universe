import { GATE_LIMIT, frame } from './frame';

/** Заставка не переживёт этого срока, даже если сцена так и не нарисуется. */
const LIMIT = GATE_LIMIT + 3000;

/**
 * Снимает заставку из index.html, когда сцена нарисовала первые кадры: точка
 * заставки и точка сцены стоят на одном месте, и одна переходит в другую.
 */
export function leaveBoot(now = () => performance.now()) {
    const boot = document.getElementById('boot');
    if (!boot) return undefined;
    const from = now();
    let id = 0;
    const look = () => {
        // Первый кадр ещё грузит видеокарту — ждём следующих
        if ((frame.gate || frame.drawn < 3) && now() - from < LIMIT) { id = requestAnimationFrame(look); return; }
        boot.classList.add('gone');
        setTimeout(() => boot.remove(), 800);
    };
    id = requestAnimationFrame(look);
    return () => cancelAnimationFrame(id);
}
