/**
 * Окна мест вокруг глобуса на картах «Природы» и «Общества»: только числа.
 * Глобус стоит в середине кадра, окна — дугой вокруг него: на широком экране
 * слева и справа, на вертикальном сверху и снизу.
 */
import { SHOTS, fovForAspect } from '../lib/journey';

/** Сторона квадрата в полосе снимков, пиксели (scripts/lenses.mjs). */
export const LENS_SIDE = 240;
/** Полоса снимков места: как есть, затем каждый из четырёх факторов по отдельности. */
export const lensImage = (id) => `/textures/places/${id}.webp`;

/** Как вырезано окно из кадра диорамы: x, y — сдвиг 0…1, zoom — доля высоты. */
export const LENS_VIEW = {};

/**
 * Кто где стоит. Порядок — как места лежат на диске, поэтому линии к точкам
 * не перекрещиваются. wide — слева и справа сверху вниз, tall — сверху и
 * снизу слева направо.
 */
const ORDER = {
    nature: {
        wide: [['taiga', 'jungle', 'mountains'], ['arctic', 'desert', 'ocean']],
        tall: [['taiga', 'arctic', 'desert'], ['mountains', 'jungle', 'ocean']],
    },
    society: {
        wide: [['amsterdam', 'newyork', 'cairo', 'dubai'], ['tokyo', 'shenzhen', 'mumbai']],
        tall: [['newyork', 'amsterdam', 'shenzhen', 'tokyo'], ['cairo', 'dubai', 'mumbai']],
    },
};
/** Радиус планеты в сцене (Planet.jsx). */
export const GLOBE = 10;

/** Где на экране w×h стоит диск планеты в покое: центр и радиус в точках. */
export function discOf(w, h) {
    const { pos, look, fov } = SHOTS.earth;
    const focal = h / 2 / Math.tan((fovForAspect(fov, w / h) * Math.PI) / 360);
    const far = Math.hypot(...pos);
    const down = Math.atan2(pos[1], pos[2]) - Math.atan2(pos[1] - look[1], pos[2]);
    return { x: w / 2, y: h / 2 + Math.tan(down) * focal, r: Math.tan(Math.asin(GLOBE / far)) * focal };
}

/** Место кнопок в правом верхнем углу, точки. */
export const BUTTONS = { w: 312, h: 54 };

/** Вертикальный экран: по бокам от планеты места нет. */
const isTall = (w, h) => w / h < 1.05;

/**
 * Раскладка окон. size — поперечник окна, room — ширина подписи, brief —
 * подпись в одну строку, slots — центр каждого окна и сторона, куда смотрит
 * подпись: 1 — под окном, −1 — над ним.
 */
export function lensLayout(kind, w, h) {
    const disc = discOf(w, h);
    const slots = {};
    if (isTall(w, h)) {
        const rows = ORDER[kind].tall;
        const top = 96; const bottom = h - 104; const caption = 34;
        const most = Math.max(...rows.map((r) => r.length));
        const room = Math.min(disc.y - disc.r - top, bottom - disc.y - disc.r) - caption - 6;
        const size = Math.round(Math.max(58, Math.min(112, (w - 12) / most - 28, room)));
        rows.forEach((row, i) => {
            const out = i ? 1 : -1;
            // Ряд чуть выгнут вслед за краем диска
            const step = Math.min((w - 12) / row.length, size * 1.7);
            const edge = i ? bottom - caption - size / 2 : top + caption + size / 2;
            const near = disc.y + out * (disc.r + 10 + size / 2);
            row.forEach((id, k) => {
                const dx = (k - (row.length - 1) / 2) * step;
                const bend = (dx * dx) / (2 * (disc.r + size));
                const y = out > 0 ? Math.min(near, edge) - bend * 0.4 : Math.max(near, edge) + bend * 0.4;
                slots[id] = { x: Math.round(disc.x + dx), y: Math.round(y), out };
            });
        });
        return { disc, size, room: Math.floor((w - 12) / most) - 4, brief: size < 66, slots };
    }
    const sides = ORDER[kind].wide;
    const most = Math.max(...sides.map((s) => s.length));
    // Телефон боком: сверху кнопки, поэтому окна начинаются под ними,
    // а подписи все смотрят вниз
    const low = h < 520;
    const top = low ? 40 : Math.max(14, h * 0.035); const bottom = h - (low ? 58 : 92);
    const brief = h < 620;
    const caption = brief ? 18 : 40;
    const largest = low ? 84 : Math.max(124, Math.min(190, h * 0.135));
    // Самое крупное окно, при котором столбец помещается и по высоте, и сбоку.
    // jog — шахматный порядок: на низком экране через одного окна отступают
    // наружу, и соседям по высоте хватает половины места
    const fit = (jog) => {
        for (let size = Math.round(largest); ; size -= 2) {
            const ring = disc.r + 24 + size / 2;
            const up = Math.asin(Math.min(0.80, (disc.y - top - (low ? 0 : caption) - size / 2) / ring));
            const down = Math.asin(Math.min(0.80, (bottom - caption - size / 2 - disc.y) / ring));
            const at = (k) => Math.sin(-up + ((up + down) * k) / (most - 1)) * ring;
            const gaps = Array.from({ length: most - 1 - jog }, (_, i) => at(i + 1 + jog) - at(i));
            const out = jog * (size + 14);
            const ok = Math.min(...gaps) >= size + caption + 10 && disc.x - ring - out - size / 2 >= (w >= 640 ? 58 : 10);
            if (ok || size <= 40) return { size, ring, up, down, out };
        }
    };
    const plain = fit(0); const jogged = plain.size < 84 ? fit(1) : plain;
    const { size, ring, up, down, out } = jogged.size > plain.size * 1.15 ? jogged : plain;
    sides.forEach((side, i) => side.forEach((id, k) => {
        // Трое встают чуть теснее, чем четверо: середина столбца — у экватора
        const squeeze = side.length < most ? 0.84 : 1;
        const a = (-up + ((up + down) * k) / Math.max(1, side.length - 1)) * squeeze;
        const far = Math.cos(a) * ring + (k % 2 ? out : 0);
        const x = Math.round(disc.x + (i ? 1 : -1) * far); const y = Math.round(disc.y + Math.sin(a) * ring);
        // Справа вверху кнопки: где подпись над окном попала бы под них, она внизу
        const busy = x + 75 > w - BUTTONS.w && y - size / 2 - caption < BUTTONS.h;
        slots[id] = { x, y, out: a < -0.4 && !low && !busy ? -1 : 1 };
    }));
    return { disc, size, room: 180, brief, slots };
}

/**
 * Что показывает окно в этот миг: 0 — место как есть, 1…4 — снимок с фактором.
 * Изменённых несколько — они сменяют друг друга по кругу.
 */
export function lensFrame(factors, on, beat) {
    const changed = factors.flatMap((id, i) => (on[id] ? [i + 1] : []));
    return changed.length ? changed[beat % changed.length] : 0;
}
