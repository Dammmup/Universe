import { useEffect, useState } from 'react';

/**
 * Готовая модель в трёх подробностях (scripts/lighten.mjs):
 *   full — для своего слоя в HD;
 *   lo   — для лёгкого режима и для шара, взятого в руки;
 *   mini — для шара в кольце «Итога», он величиной с ладонь.
 * Каждая грузится один раз за жизнь страницы, повторные вызовы получают то же.
 */
export function modelStore(name, trouble, dress) {
    const pending = {}; const ready = {};

    function request(level = 'full') {
        pending[level] ??= fetch(`/models/${name}${level === 'full' ? '' : `-${level}`}.bin`)
            .then((r) => { if (!r.ok) throw new Error(`${trouble} — ответ ${r.status}`); return r.arrayBuffer(); })
            .then((buffer) => { ready[level] = dress(buffer, level); return ready[level]; })
            // Сеть могла оборваться: следующий приход попробует снова
            .catch((error) => { delete pending[level]; throw error; });
        return pending[level];
    }

    /**
     * Модель или null, пока грузится; ошибку ловит SceneBoundary. spare — без
     * этой подробности можно обойтись, и её ошибка сцену не роняет.
     */
    function useModel(level = 'full', { spare = false } = {}) {
        const [state, setState] = useState(() => ({ value: ready[level] ?? null, error: null }));
        useEffect(() => {
            let alive = true;
            request(level).then((value) => { if (alive) setState({ value, error: null }); }, (error) => { if (alive) setState({ value: null, error }); });
            return () => { alive = false; };
        }, [level]);
        if (state.error && !spare) throw state.error;
        return state.value;
    }

    return [request, useModel];
}
