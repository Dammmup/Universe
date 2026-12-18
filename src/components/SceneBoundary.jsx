import React from 'react';
import { Html } from '@react-three/drei';

/**
 * Если слой не загрузился или упал при отрисовке, гаснет только он, а не
 * весь путь: интерфейс, карта пути и прогресс остаются, а вместо сцены —
 * понятная просьба перезагрузить. Перезагрузка возвращает в то же место:
 * адрес слоя всегда в строке браузера (lib/deeplink.js).
 *
 * Самая частая причина — новый деплой: старый чанк сцены исчез с сервера,
 * а открытая вкладка всё ещё ссылается на него. Поэтому одна перезагрузка
 * делается сама, но не чаще раза в минуту — чтобы не уйти в цикл.
 */

const RELOAD_KEY = 'reality:reloaded-at';

function isChunkError(error) {
    const text = String(error?.message ?? error ?? '');
    return /dynamically imported module|Failed to fetch|Importing a module script failed|error loading dynamically imported/i.test(text);
}

function reloadOnce() {
    try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
        if (Date.now() - last < 60000) return false;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
        return false;
    }
    window.location.reload();
    return true;
}

export default class SceneBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error) {
        console.error('Слой не загрузился:', error);
        if (isChunkError(error)) reloadOnce();
    }

    componentDidUpdate(prev) {
        // Ушли на другой слой — даём ему шанс загрузиться заново
        if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
    }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <Html center>
                <div className="flex w-72 flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/80 p-5 text-center text-white backdrop-blur-md">
                    <p className="text-[10px] uppercase tracking-[0.35em] text-white/45">Слой не загрузился</p>
                    <p className="text-xs leading-snug text-white/70">
                        Возможно, пропала сеть или сайт обновился. Прогресс сохранён — перезагрузка вернёт сюда же.
                    </p>
                    <button
                        onClick={() => window.location.reload()}
                        className="rounded-full bg-white px-5 py-1.5 text-[11px] uppercase tracking-wider text-black hover:bg-cyan-200"
                    >
                        Перезагрузить
                    </button>
                </div>
            </Html>
        );
    }
}
