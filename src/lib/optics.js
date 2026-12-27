/**
 * Общее состояние «камеры»: куда наведена резкость и где в кадре Солнце.
 * Пишут сцены, читает постобработка (PostFX) — каждый кадр и мимо React.
 */

/** Слой подписей и вуали: рисуется поверх кадра и никогда не размывается. */
export const HUD_LAYER = 1;

/**
 * Метка (userData) предмета или группы, которых не видно в отражении: деревья на
 * набережной, крыши за домами. Зеркало их не рисует (lib/mirror.js).
 */
export const DRY = { dry: true };

const DEFAULT_SUN = { dir: null, color: null, haze: 0 };

export const optics = {
    /** Точка, за которой следит фокус, — открытый фактор. null — центр облёта. */
    focus: null,
    focusOwner: null,
    sun: DEFAULT_SUN,
    /** Зной: насколько дрожит воздух над горячей землёй, 0…1. */
    heat: 0,
};

export function focusOn(owner, point) {
    optics.focusOwner = owner;
    optics.focus = point;
}

export function releaseFocus(owner) {
    if (optics.focusOwner !== owner) return;
    optics.focusOwner = null;
    optics.focus = null;
}

export function setSun(sun) {
    optics.sun = sun ?? DEFAULT_SUN;
}

/** Переносит объект со всеми детьми на слой подписей. */
export function toHud(root) {
    root?.traverse((o) => o.layers.set(HUD_LAYER));
}
