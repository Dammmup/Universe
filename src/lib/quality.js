/**
 * Уровень текстур: решается один раз при запуске.
 *
 * Карты Земли на видеокарте лежат несжатыми — webp экономит загрузку, но не
 * видеопамять. Карта 2048×1024 занимает там около 11 МБ с мипами, пять карт —
 * почти полсотни мегабайт. Для школьной машины с интегрированной графикой это
 * много: браузер начинает выгружать и подгружать текстуры заново, и кадр
 * спотыкается. Половинный набор (public/textures/planets/lo) стоит вчетверо
 * меньше памяти.
 *
 * Выбор делается один раз и не меняется: Canvas пересоздаётся при падении
 * качества, и смена путей на ходу заставила бы грузить все карты второй раз —
 * ровно в тот момент, когда машине и так тяжело.
 */

const LIGHT = 'light';
const FULL = 'full';

function detect() {
    if (typeof window === 'undefined') return FULL;

    const forced = new URLSearchParams(window.location.search).get('textures');
    if (forced === 'light' || forced === 'low') return LIGHT;
    if (forced === 'full' || forced === 'high') return FULL;
    // ?quality=low — общий тумблер низкого качества (см. App.jsx)
    if (new URLSearchParams(window.location.search).get('quality') === 'low') return LIGHT;

    // deviceMemory и hardwareConcurrency есть не везде; где нет — не угадываем
    const memory = navigator.deviceMemory;
    if (typeof memory === 'number' && memory <= 4) return LIGHT;
    const cores = navigator.hardwareConcurrency;
    if (typeof cores === 'number' && cores <= 4) return LIGHT;

    // Телефон качает те же мегабайты по мобильной сети и рисует их на экране,
    // где полное разрешение всё равно не видно
    if (window.matchMedia('(pointer: coarse)').matches && Math.max(window.screen.width, window.screen.height) < 1100) return LIGHT;

    const net = navigator.connection;
    if (net && (net.saveData || /^(slow-)?2g$/.test(net.effectiveType || ''))) return LIGHT;

    return FULL;
}

export const TEXTURE_TIER = detect();
export const LIGHT_TEXTURES = TEXTURE_TIER === LIGHT;

const DIR = LIGHT_TEXTURES ? '/textures/planets/lo/' : '/textures/planets/';

/** Путь к карте по имени из scripts/textures.mjs. */
export const texturePath = (name) => `${DIR}${name}.webp`;

/** Анизотропия стоит выборок на пиксель — на слабой машине её не берём. */
export const TEXTURE_ANISOTROPY = LIGHT_TEXTURES ? 1 : 4;

export const EARTH_TEXTURE_PATHS = {
    day: texturePath('earth_day'),
    bump: texturePath('earth_normal'),
    water: texturePath('earth_water'),
    night: texturePath('earth_night'),
    clouds: texturePath('earth_clouds'),
    height: texturePath('earth_height'),
};

/** Соседи по системе; sun печёт scripts/build-sun.mjs. */
export const SKY_TEXTURE_PATHS = {
    sun: texturePath('sun'),
    mercury: texturePath('mercury'),
    venus: texturePath('venus_clouds'),
    venusGround: texturePath('venus_ground'),
    mars: texturePath('mars'),
    jupiter: texturePath('jupiter'),
    saturn: texturePath('saturn'),
    ring: texturePath('saturn_ring'),
    neptune: texturePath('neptune'),
    moon: texturePath('moon'),
    galaxy: texturePath('milky_way'),
};

if (import.meta.env.DEV) {
    console.info(`[textures] набор: ${TEXTURE_TIER}`);
}

// ─── Режим качества рендера ─────────────────────────────────────────────────
// Отдельно от набора текстур: текстуры выбираются один раз по железу, а режим
// может упасть на ходу (PerformanceMonitor) или смениться кнопкой.
//
// Ручной выбор помнится между визитами (localStorage). Автоматическое падение —
// только до конца сессии (sessionStorage): разовая просадка при загрузке не
// должна навсегда запирать сильную машину в лёгком режиме, а слабой не нужно
// каждый раз заново пересоздавать холст на первом же слое.
const QUALITY_KEY = 'reality:quality';

function safeGet(storage) {
    try {
        return storage.getItem(QUALITY_KEY);
    } catch {
        return null;
    }
}

function safeSet(storage, value) {
    try {
        storage.setItem(QUALITY_KEY, value);
    } catch {
        // Хранилище недоступно — режим просто не запомнится
    }
}

/** Качество задано в адресе: автоматика его не меняет. */
export const QUALITY_FORCED = typeof window !== 'undefined'
    && ['low', 'high'].includes(new URLSearchParams(window.location.search).get('quality'));

/**
 * Сила видеокарты по её имени: 0 — слабая, 1 — средняя, 2 — сильная или
 * неизвестная. Слабые телефоны раньше начинали с полного качества и первые
 * полминуты спотыкались, пока лёгкий режим не включался сам.
 */
export function gpuTier(name = '') {
    const n = name.toLowerCase();
    if (/swiftshader|llvmpipe|softpipe|basic render/.test(n)) return 0;
    const adreno = Number(/adreno[^0-9]*(\d{3})/.exec(n)?.[1] ?? 0);
    if (adreno) return adreno < 640 ? 0 : adreno < 730 ? 1 : 2;
    const mali = /mali-([gt])(\d+)/.exec(n);
    if (mali) {
        const [kind, model] = [mali[1], Number(mali[2])];
        if (kind === 't') return 0;
        // Двузначные до G68 и G310 — доступные телефоны; G7x — средние; G710 и дальше — сильные
        return model < 70 || (model >= 300 && model < 600) ? 0 : model < 100 || model < 700 ? 1 : 2;
    }
    if (/powervr/.test(n)) return 0;
    if (/intel/.test(n)) return /iris|arc|xe/.test(n) ? 1 : /uhd/.test(n) ? 1 : 0;
    return 2;
}

/** Имя видеокарты; пустая строка, если браузер его не говорит. */
function gpuName() {
    try {
        const gl = document.createElement('canvas').getContext('webgl');
        if (!gl) return '';
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
        // Пробный контекст отдаём сразу: на телефоне их всего несколько
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return name;
    } catch {
        return '';
    }
}

const TIER = QUALITY_FORCED || typeof document === 'undefined' ? 2 : gpuTier(gpuName());
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

/** С какой ступени начинать полный режим: телефон и средняя карта — без оптики. */
export const START_RUNG = !QUALITY_FORCED && (TOUCH || TIER < 2) ? 1 : 0;

export function initialQuality() {
    if (typeof window === 'undefined') return 'high';
    const forced = new URLSearchParams(window.location.search).get('quality');
    if (forced === 'low' || forced === 'high') return forced;
    const chosen = safeGet(window.localStorage) ?? safeGet(window.sessionStorage);
    if (chosen === 'low' || chosen === 'high') return chosen;
    return TIER === 0 ? 'low' : 'high';
}

/** Зритель сам выбрал полное качество: автоматика не уводит его в лёгкое. */
export const qualityPinned = () => typeof window !== 'undefined' && safeGet(window.localStorage) === 'high';

/** manual — выбор зрителя кнопкой; иначе это падение по просадке кадров. */
export function rememberQuality(quality, manual) {
    if (typeof window === 'undefined') return;
    if (manual) safeSet(window.localStorage, quality);
    else safeSet(window.sessionStorage, quality);
}
