import { STAGE } from './stages';
import { ALL_LOCATIONS, NATURE_LOCATIONS } from '../data/locations';
import { SCALES } from '../data/scales';
import { BODY_LAYERS } from '../data/bodyLayers';
import { LEVELS } from '../data/levels';

/**
 * Где в пути живёт фактор: слой, локация, подуровень тела.
 *
 * Нужно, чтобы связи между слоями стали дорогами, а не текстом: эхо «Льды
 * растаяли — море перехлестнуло дамбы Амстердама», подсказка к скрытому миру
 * или строка в карточке фактора ведут прямо к фактору — с перелётом через
 * карту пути и открытой карточкой в конце.
 */

const STAGE_OF_SCALE = {
    cosmos: STAGE.COSMOS,
    planet: STAGE.PLANET,
    nature: STAGE.NATURE,
    society: STAGE.SOCIETY,
    human: STAGE.HUMAN,
    mind: STAGE.MIND,
    cell: STAGE.CELL,
};

const cache = new Map();

export function placeOf(id) {
    if (cache.has(id)) return cache.get(id);
    let out = null;

    const loc = ALL_LOCATIONS.find((l) => l.factors.includes(id));
    if (loc) {
        const nature = NATURE_LOCATIONS.includes(loc);
        out = { stage: nature ? STAGE.NATURE : STAGE.SOCIETY, location: loc.id, bodyLayer: null, label: `${loc.title} · ${loc.place}` };
    } else {
        const layer = BODY_LAYERS.findIndex((l) => l.factors.some((f) => f.id === id));
        if (layer >= 0) {
            out = { stage: STAGE.HUMAN, location: null, bodyLayer: layer, label: `Человек · ${BODY_LAYERS[layer].title}` };
        } else {
            const scale = SCALES.find((s) => s.factors.includes(id));
            const stage = scale ? STAGE_OF_SCALE[scale.id] : undefined;
            if (stage !== undefined) out = { stage, location: null, bodyLayer: null, label: LEVELS[stage].short };
        }
    }
    cache.set(id, out);
    return out;
}
