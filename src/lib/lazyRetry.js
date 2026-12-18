import { lazy } from 'react';

/**
 * lazy() с одной повторной попыткой: сбой сети на секунду не должен
 * стоить зрителю целого слоя.
 */
export function lazyWithRetry(loader) {
    return lazy(() => loader().catch(() => new Promise((resolve) => { setTimeout(resolve, 1200); }).then(loader)));
}
