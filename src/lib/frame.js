/**
 * Общее состояние кадра: в каком разрешении он рисуется и готов ли слой.
 * Пишут лестница качества и вуаль, читают постобработка и шейдеры точек —
 * каждый кадр и мимо React.
 */
export const frame = {
    /** Доля разрешения холста, в которой рисуется сцена (0…1]. */
    scale: 1,
    /** Сколько частей слоя ещё едет по сети. */
    waiting: 0,
    /** null — рисуем; 'wait' — ждём модели; 'compile' — ждём шейдеры. */
    gate: null,
    /** Кадров нарисовано после открытия ворот. */
    drawn: 0,
};

/** Точек буфера на точку экрана — вместо getPixelRatio в размерах спрайтов. */
export const frameRatio = (gl) => gl.getPixelRatio() * frame.scale;
/** Высота буфера, в который рисуется сцена. */
export const frameHeight = (gl) => gl.domElement.height * frame.scale;

/** Дольше этого не ждём никого: лучше рывок, чем вечная вуаль. */
export const GATE_LIMIT = 9000;

let since = 0;
let seen = 0;
let pending = null;

/** Слой сменился: не рисуем его, пока не приедут модели и не соберутся шейдеры. */
export function closeGate(now = performance.now()) {
    frame.gate = 'wait';
    frame.drawn = 0;
    since = now;
    seen = 0;
    pending = null;
}

/**
 * Можно ли рисовать этот кадр. compile() запускает сборку и отдаёт материалы,
 * ready(m) говорит, собран ли шейдер: видеодрайвер делает это в своих потоках,
 * и страница тем временем не замирает.
 */
export function passGate({ compile, ready, now = performance.now() }) {
    if (!frame.gate) { frame.drawn += 1; return true; }
    seen += 1;
    if (now - since < GATE_LIMIT) {
        // Два кадра — чтобы новый слой успел появиться в сцене
        if (frame.gate === 'wait') {
            if (seen < 3 || frame.waiting > 0) return false;
            pending = new Set(compile());
            frame.gate = 'compile';
            return false;
        }
        pending.forEach((m) => { if (ready(m)) pending.delete(m); });
        // Пока собирали шейдеры, слой мог запросить ещё одну модель
        if (frame.waiting > 0) { frame.gate = 'wait'; return false; }
        if (pending.size) return false;
    }
    pending = null;
    frame.gate = null;
    frame.drawn = 1;
    return true;
}
