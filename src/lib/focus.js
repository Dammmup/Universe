import { useStore } from '../store';

/**
 * На какой фактор сейчас смотрят: навели курсор на метку или открыли карточку.
 * Живёт вне React: читают его кадр за кадром, перерисовывать ради него нечего.
 */
let hovered = null;

export function setHoveredFactor(id) {
    hovered = id;
}

/** Метка исчезла вместе со слоем — курсор с неё уже не уйдёт сам. */
export function dropHoveredFactor(id) {
    if (hovered === id) hovered = null;
}

export function isFocused(id) {
    return hovered === id || useStore.getState().activeFactorId === id;
}

/**
 * Плавный шаг к «видно» или «не видно». Проявляется быстро, гаснет долго: на
 * телефоне наведения нет, и след успевают увидеть, закрыв карточку.
 */
export function focusStep(level, on, dt) {
    return level + (on - level) * (1 - Math.exp(-dt * (on > level ? 4 : 0.55)));
}
