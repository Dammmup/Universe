import { useStore } from '../store';
import { STAGE, MAX_STAGE } from './stages';
import { BODY_LAYERS } from '../data/bodyLayers';
import { locationsForStage } from '../data/locations';
import { FACTORS_DATA } from '../data/factors';
import { challengeById } from '../data/challenges';

/**
 * Адрес места в пути: `#society/tokyo`, `#human/organs`, `#finale`.
 *
 * Перезагрузка страницы раньше всегда возвращала к сингулярности, а местом
 * нельзя было поделиться. Адрес пишется на ходу через replaceState — кнопка
 * «назад» браузера не превращается в листание слоёв.
 *
 * Мир целиком — `#finale?w=gravity.ocean.war`: перевёрнутые факторы по
 * именам. Имена, а не битовая маска: новый фактор в данных не ломает старые
 * ссылки.
 */

const SLUGS = ['start', 'cosmos', 'planet', 'nature', 'society', 'human', 'mind', 'cell', 'finale'];

/** Разбор адреса. Неизвестное — null: лучше начать с начала, чем упасть. */
export function parseHash(hash) {
    const raw = (hash ?? '').replace(/^#/, '');
    if (!raw) return null;
    const [path, query = ''] = raw.split('?');
    const [slug, sub] = path.split('/');
    const stage = SLUGS.indexOf(slug);
    if (stage < 0) return null;

    const out = { stage, location: null, bodyLayer: null, world: null, millennium: false, challenge: null };
    if (sub && locationsForStage(stage).some((l) => l.id === sub)) out.location = sub;
    if (sub && stage === STAGE.HUMAN) {
        const i = BODY_LAYERS.findIndex((l) => l.id === sub);
        if (i >= 0) out.bodyLayer = i;
    }
    if (stage === STAGE.FINALE && sub === 'millennium') out.millennium = true;
    const c = challengeById(new URLSearchParams(query).get('c'));
    if (c) out.challenge = c.id;
    const w = new URLSearchParams(query).get('w');
    if (w !== null) out.world = w.split('.').filter((id) => FACTORS_DATA[id]);
    return out;
}

/** Адрес текущего места. На сингулярности адреса нет — это начало пути. */
export function hashFor(state) {
    if (state.stage === STAGE.SINGULARITY || state.stage > MAX_STAGE) return '';
    let path = SLUGS[state.stage];
    if (state.location) path += `/${state.location}`;
    else if (state.stage === STAGE.HUMAN && state.bodyLayer > 0) path += `/${BODY_LAYERS[state.bodyLayer].id}`;
    else if (state.stage === STAGE.FINALE && state.millennium) path += '/millennium';
    return `#${path}`;
}

/** Ссылка на собранный мир — для «Поделиться». */
export function worldLink(reversed, millennium = false) {
    const ids = Object.keys(reversed).filter((id) => reversed[id] && FACTORS_DATA[id]);
    const { origin, pathname } = window.location;
    return `${origin}${pathname}#finale${millennium ? '/millennium' : ''}?w=${ids.join('.')}`;
}

/** Поставить путь в место из адреса. Вызывается после монтажа сцены. */
function apply(target) {
    const store = useStore.getState();
    if (target.challenge) {
        // Условие и лимит ходов ставит само испытание: ссылкой его не обойти
        store.startChallenge(target.challenge);
        const { given, moves } = challengeById(target.challenge);
        const own = (target.world ?? []).filter((id) => !given.includes(id)).slice(0, moves);
        useStore.setState({ reversedFactors: Object.fromEntries([...given, ...own].map((id) => [id, true])) });
    } else if (target.world) store.openGuestWorld(target.world);
    if (target.stage === STAGE.SINGULARITY) return;
    store.setStage(target.stage);
    if (target.bodyLayer !== null) useStore.getState().setBodyLayer(target.bodyLayer);
    if (target.location) useStore.setState({ location: target.location, freeLook: false });
    if (target.millennium) useStore.setState({ millennium: true, freeLook: false });
}

/**
 * Подключает адрес к пути: читает его при старте, пишет при каждом шаге,
 * следит за ручной правкой. Возвращает отписку.
 */
export function bindDeepLink() {
    const start = parseHash(window.location.hash);
    if (start) apply(start);

    let last = window.location.hash;
    const write = (state) => {
        // Пока кадр в переходе или пролёте, адрес не дёргаем
        if (state.shift || state.approachingEarth) return;
        let next = hashFor(state);
        // Гостевой мир сохраняет ссылку на себя — её можно переслать дальше
        if (state.guestWorld && next) next += `?w=${Object.keys(state.reversedFactors).filter((id) => state.reversedFactors[id]).join('.')}${state.challenge ? `&c=${state.challenge}` : ''}`;
        if (next === last || (!next && !last)) return;
        last = next;
        const url = `${window.location.pathname}${window.location.search}${next}`;
        window.history.replaceState(null, '', url);
    };
    const unsubscribe = useStore.subscribe(write);

    // Адрес поправили руками — идём туда
    const onHash = () => {
        if (window.location.hash === last) return;
        last = window.location.hash;
        const target = parseHash(last);
        if (!target) return;
        const store = useStore.getState();
        if (target.world) store.openGuestWorld(target.world);
        if (target.millennium && store.stage === STAGE.FINALE) {
            store.openMillennium();
        } else if (target.location) {
            if (store.stage !== target.stage) store.jumpTo(target.stage);
            else store.enterLocation(target.location);
        } else {
            // Подуровень тела — тоже часть адреса: #human без него — кожа
            const bodyLayer = target.bodyLayer ?? 0;
            if (target.stage === STAGE.HUMAN && store.stage === STAGE.HUMAN) store.setBodyLayer(bodyLayer);
            else store.jumpTo(target.stage, { bodyLayer });
        }
    };
    window.addEventListener('hashchange', onHash);

    return () => {
        unsubscribe();
        window.removeEventListener('hashchange', onHash);
    };
}
