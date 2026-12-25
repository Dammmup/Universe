import { create } from 'zustand';
import { prefersReducedMotion } from './lib/motion';
import { initialQuality, qualityPinned, rememberQuality } from './lib/quality';
import { SCENARIOS, newlyCompleted } from './data/scenarios';
import { echoesOf } from './data/consequences';
import { MAX_STAGE, STAGE, isEarthStage, isMapStage } from './lib/stages';
import { BODY_LAYER_COUNT } from './data/bodyLayers';
import { DEFAULT_MIND_SYSTEM, systemOfFactor } from './data/mind';
import { placeOf } from './lib/factorPlace';
import { newlyEarned } from './data/achievements';
import { challengeById, lockOf } from './data/challenges';

// Слои пути и их порядок — в lib/stages.js. Мезо-уровень — три слоя одной
// планеты: общие процессы Земли, природные локации и города.

const { COSMOS, PLANET, SOCIETY, HUMAN, MIND, CELL, FINALE } = STAGE;

/**
 * Какой вуалью накрыт переход между слоями. Смена сцены — это подмена всего
 * содержимого кадра: без накрытия она читается как склейка. Переходов между
 * тремя слоями планеты здесь нет намеренно — сцена одна и та же, планета
 * доворачивается в кадре.
 */
const VEIL_KIND = {
    [`${STAGE.SINGULARITY}>${COSMOS}`]: 'bang',    // ударная волна взрыва выбеливает кадр
    [`${COSMOS}>${STAGE.SINGULARITY}`]: 'collapse',
    [`${COSMOS}>${PLANET}`]: 'dive',               // вход в атмосферу
    [`${PLANET}>${COSMOS}`]: 'ascend',
    [`${SOCIETY}>${HUMAN}`]: 'flesh',              // с планеты в тело: тьма переходит в свет
    [`${HUMAN}>${SOCIETY}`]: 'ascend',
    [`${HUMAN}>${MIND}`]: 'mind',                  // сквозь мозг — внутрь сети нейронов
    [`${MIND}>${HUMAN}`]: 'flesh',                 // из разума обратно к телу
    [`${MIND}>${CELL}`]: 'matter',                 // из сети в одну клетку: проваливание в вещество
    [`${CELL}>${MIND}`]: 'mind',
    [`${CELL}>${FINALE}`]: 'origin',               // клетка растворяется, кадр возвращается к началу
    [`${FINALE}>${CELL}`]: 'collapse',
};

export const veilKindFor = (from, to) => VEIL_KIND[`${from}>${to}`] ?? 'dive';

let shiftSeq = 0;

const enterStage = (stage, state, extra = {}) => ({
    stage,
    isExploded: stage > 0 || state.isExploded,
    hasPlayedBang: state.hasPlayedBang || stage > 0,
    activeFactorId: null,
    location: null,
    millennium: false,
    // Тело открывается с кожи; возврат из разума — на нервы, самый глубокий подуровень
    bodyLayer: 0,
    mindFocus: null,
    mindSystem: DEFAULT_MIND_SYSTEM,
    finaleFocus: null,
    approachingEarth: false,
    // На Земле сначала киношный кадр, облёт включается, когда камера доехала.
    // Между слоями самой Земли камера не едет — крутится глобус, — и включить
    // облёт обратно было некому: на природе и в городах шар не вращался.
    freeLook: !isEarthStage(stage) || (isEarthStage(state.stage) && !state.location ? state.freeLook : false),
    ...extra,
});

export const useStore = create((set, get) => ({
    stage: 0,
    isExploded: false, // Флаг для анимации большого взрыва
    hasPlayedBang: false,

    // Состояние для интерактивных факторов
    activeFactorId: null,
    reversedFactors: {}, // { acceleration: true, gravity: false, ... }
    setActiveFactor: (id) => set({ activeFactorId: id }),
    toggleReverse: () => set((state) => {
        if (!state.activeFactorId) return state;
        // В испытании условие не отменить и лишних ходов не сделать
        if (lockOf(challengeById(state.challenge), state.reversedFactors, state.activeFactorId)) return state;

        const reversedFactors = {
            ...state.reversedFactors,
            [state.activeFactorId]: !state.reversedFactors[state.activeFactorId]
        };

        // Эхо: переворот отзывается на других слоях — зритель должен это
        // увидеть, иначе последствие случится там, где его сейчас нет в кадре
        const echoes = reversedFactors[state.activeFactorId]
            ? echoesOf(state.activeFactorId).map((l) => ({ key: `${l.from}>${l.to}:${Date.now()}`, text: l.text, to: l.to }))
            : [];
        const echoState = echoes.length ? { echoes: [...state.echoes, ...echoes].slice(-4) } : {};

        // Сценарий срабатывает один раз за путь: иначе, щёлкая один фактор
        // туда-обратно, зритель получал бы одно и то же окно раз за разом
        const fresh = newlyCompleted(reversedFactors, state.discoveredScenarios);
        // Испытание решают ради судьбы мира: окна комбинаций там мешают
        if (!fresh.length || state.challenge) return { reversedFactors, ...echoState };

        const discoveredScenarios = { ...state.discoveredScenarios };
        fresh.forEach((id) => { discoveredScenarios[id] = true; });
        return {
            reversedFactors,
            ...echoState,
            discoveredScenarios,
            scenarioQueue: [...state.scenarioQueue, ...fresh],
        };
    }),
    clearFactor: () => set({ activeFactorId: null }),

    // Мир, открытый по чужой ссылке: смотреть можно, но в своё хранилище он
    // не пишется — свой прогресс возвращается одной кнопкой
    guestWorld: false,
    openGuestWorld: (ids) => set(() => {
        const reversedFactors = Object.fromEntries(ids.map((id) => [id, true]));
        const discoveredScenarios = Object.fromEntries(newlyCompleted(reversedFactors, {}).map((id) => [id, true]));
        return { guestWorld: true, challenge: null, reversedFactors, discoveredScenarios, scenarioQueue: [], echoes: [], activeFactorId: null };
    }),
    // ─── Испытания (data/challenges.js) ──────────────────────────────────────
    // Чужой мир с условием и счётом ходов: свой прогресс так же не трогается
    challenge: null,
    solved: {},
    startChallenge: (id) => {
        const challenge = challengeById(id);
        if (!challenge || get().shift) return;
        get().openGuestWorld(challenge.given);
        set({ challenge: id });
        if (get().millennium) get().closeMillennium();
    },
    flipBack: (id) => set((state) => (lockOf(challengeById(state.challenge), state.reversedFactors, id)
        ? state
        : { reversedFactors: { ...state.reversedFactors, [id]: false } })),
    /** Решённое пишется прямо в своё хранилище: чужой мир туда не сохраняется. */
    solveChallenge: (id) => {
        if (get().solved[id]) return;
        set((state) => ({ solved: { ...state.solved, [id]: true } }));
        writeProgress({ ...readProgress(), solved: get().solved });
    },
    /** Прожить мир из любого места пути: перелёт к итогу, оттуда — в будущее. */
    pendingMillennium: false,
    liveMillennium: () => {
        const state = get();
        if (state.shift || state.approachingEarth) return;
        if (state.stage === FINALE) {
            state.openMillennium();
            return;
        }
        set({ pendingMillennium: true, activeFactorId: null });
        state.jumpTo(FINALE);
    },

    leaveGuestWorld: () => set(() => ({ guestWorld: false, challenge: null, ...readProgress(), scenarioQueue: [], echoes: [], activeFactorId: null })),

    // Уведомления об эхе на других слоях (data/consequences.js)
    echoes: [],
    dismissEcho: (key) => set((state) => ({ echoes: state.echoes.filter((e) => e.key !== key) })),

    // Мир, поднятый к зрителю на итоге пути (id масштаба)
    finaleFocus: null,
    setFinaleFocus: (id) => set({ finaleFocus: id }),

    // ─── Сценарии мира (data/scenarios.js) ───────────────────────────────────
    discoveredScenarios: {},
    // Очередь окон: одно переключение может собрать сразу несколько миров
    scenarioQueue: [],
    dismissScenario: () => set((state) => ({ scenarioQueue: state.scenarioQueue.slice(1) })),

    // ─── Локации мезо-уровней (data/locations.js) ────────────────────────────
    // null — глобус-карта; иначе открыта диорама локации. Вход и выход накрыты
    // вуалью: планета и местность — разные масштабы, склейка между ними резала бы глаз.
    location: null,
    enterLocation: (id) => {
        const state = get();
        if (state.shift || state.approachingEarth || state.location === id) return;
        if (!isMapStage(state.stage)) return;
        get().beginShift('dive', { type: 'location', id });
    },
    leaveLocation: () => {
        const state = get();
        if (state.shift || !state.location) return;
        get().beginShift('ascend', { type: 'location', id: null });
    },

    // ─── Машина времени (scenes/Millennium.jsx) ─────────────────────────────
    // Тысяча лет собранного мира. Живёт внутри итога, как диорама внутри
    // карты: отдельный кадр под вуалью, но не отдельный слой пути.
    millennium: false,
    openMillennium: () => {
        const state = get();
        if (state.shift || state.millennium || state.stage !== FINALE) return;
        get().beginShift('origin', { type: 'millennium', open: true });
    },
    closeMillennium: () => {
        const state = get();
        if (state.shift || !state.millennium) return;
        get().beginShift('collapse', { type: 'millennium', open: false });
    },
    // Какие концовки зритель уже видел — своих миров, не чужих
    endings: {},
    sawEnding: (id) => set((state) => (state.guestWorld || state.endings[id]
        ? state
        : { endings: { ...state.endings, [id]: true } })),

    // Подуровень тела на антропо-уровне: 0 — кожа … последний — нервы
    // (data/bodyLayers.js). Меняется без вуали: слой снимается с фигуры.
    bodyLayer: 0,
    setBodyLayer: (index) => set((state) => {
        const next = Math.max(0, Math.min(BODY_LAYER_COUNT - 1, index));
        return next === state.bodyLayer ? state : { bodyLayer: next, activeFactorId: null };
    }),
    // Нейрон, в режиме которого сейчас работает сеть «Разума» (scenes/Mind.jsx).
    // Живёт дольше карточки фактора: окно закрыто — режим остаётся.
    mindFocus: null,
    setMindFocus: (id) => set((state) => {
        // Фокус из другой системы переключает и сам фильтр: иначе выбранный
        // нейрон остался бы единственной подписью не на своём месте
        const system = systemOfFactor(id);
        const mindSystem = system && system !== 'core' ? system : state.mindSystem;
        return { mindFocus: id, mindSystem };
    }),

    // Какая система разума сейчас подписана в сети (data/mind.js). Семнадцать
    // подписей разом не читались и смешивали уровни: фильтр показывает одну
    // систему — познание, чувства, волю или состояния.
    mindSystem: DEFAULT_MIND_SYSTEM,
    setMindSystem: (id) => set({ mindSystem: id }),

    /** Клик по мозгу: сквозь него — в сеть нейронов. */
    enterMind: () => {
        const state = get();
        if (state.shift || state.stage !== HUMAN) return;
        get().beginShift(veilKindFor(HUMAN, MIND), { type: 'stage', to: MIND });
    },

    approachingEarth: false,
    // false, пока режиссёрская камера ведёт кадр: иначе OrbitControls
    // перехватывает мышь и сбивает наезд.
    freeLook: true,

    // ─── Переход между слоями ────────────────────────────────────────────────
    // shift живёт от начала заливки кадра до её полного схода. Смена stage
    // происходит ровно в середине, под непрозрачной вуалью.
    shift: null,
    setFreeLook: (freeLook) => set({ freeLook }),

    // Режим качества: 'high' или 'low'. Смена пересоздаёт холст (App.jsx), и
    // сцены читают его при монтаже — например, джунгли сажают меньше деревьев.
    quality: initialQuality(),
    qualityPinned: qualityPinned(),
    setQuality: (quality, manual = false) => set((state) => {
        if (state.quality === quality) return state;
        rememberQuality(quality, manual);
        return { quality, qualityPinned: manual && quality === 'high' };
    }),

    // Спокойный режим: система просит меньше движения (prefers-reduced-motion)
    // или зритель попросил сам через ?calm=1. Переходы остаются, но короче и
    // без разгона камеры с полосами — см. lib/motion.js
    calm: prefersReducedMotion(),
    setCalm: (calm) => set((state) => (state.calm === calm ? state : { calm })),

    /**
     * Запускает накрытие кадра. commit описывает, что сделать в середине:
     * перейти на стадию или завершить пролёт к Земле.
     */
    beginShift: (kind, commit) => set((state) => {
        if (state.shift) return state;
        shiftSeq += 1;
        return { shift: { kind, commit, token: shiftSeq }, activeFactorId: null };
    }),

    /** Середина перехода: кадр залит, можно менять содержимое сцены. */
    commitShift: () => set((state) => {
        const commit = state.shift?.commit;
        if (!commit) return state;
        if (commit.type === 'earthArrive') return { approachingEarth: false };
        if (commit.type === 'millennium') return { millennium: commit.open, freeLook: false };
        if (commit.type === 'location') {
            return { location: commit.id, activeFactorId: null, freeLook: false };
        }
        return enterStage(commit.to, state, commit.extra);
    }),

    endShift: () => set({ shift: null }),

    setStage: (stage) => set((state) => ({ ...enterStage(stage, state), shift: null })),

    nextStage: () => {
        const state = get();
        if (state.shift || state.approachingEarth) return;
        // За итогом — будущее собранного мира
        if (state.stage >= MAX_STAGE) {
            get().openMillennium();
            return;
        }
        const from = state.stage;
        const to = from + 1;

        // Космос → Земля: сначала живой пролёт сквозь систему, вуаль включится
        // в конце наезда, когда планета уже заполнила кадр.
        if (from === COSMOS) {
            set({
                stage: PLANET,
                isExploded: true,
                hasPlayedBang: true,
                activeFactorId: null,
                approachingEarth: true,
                freeLook: false,
            });
            return;
        }

        // Из диорамы слой меняется под вуалью: камера стоит у земли, и
        // доворот планеты здесь показать не на чем
        if (state.location) {
            get().beginShift(isEarthStage(to) ? 'ascend' : veilKindFor(from, to), { type: 'stage', to });
            return;
        }

        // Между слоями планеты сцена та же: глобус сам доворачивается
        if (isEarthStage(from) && isEarthStage(to)) {
            set((s) => ({ ...enterStage(to, s) }));
            return;
        }

        // Тело листается вглубь: кожа → мышцы → органы → кости → нервы
        if (from === HUMAN && state.bodyLayer < BODY_LAYER_COUNT - 1) {
            set({ bodyLayer: state.bodyLayer + 1, activeFactorId: null });
            return;
        }

        get().beginShift(veilKindFor(from, to), { type: 'stage', to });
    },

    prevStage: () => {
        const state = get();
        if (state.shift) return;
        const from = state.stage;
        if (from <= 0) return;
        const to = from - 1;

        if (state.approachingEarth) {
            set((s) => ({ ...enterStage(COSMOS, s) }));
            return;
        }

        // Из будущего — обратно к итогу
        if (state.millennium) {
            get().closeMillennium();
            return;
        }

        // Шаг назад из локации — сначала обратно на карту своего слоя
        if (state.location) {
            get().leaveLocation();
            return;
        }

        if (isEarthStage(from) && isEarthStage(to)) {
            set((s) => ({ ...enterStage(to, s) }));
            return;
        }

        if (from === HUMAN && state.bodyLayer > 0) {
            set({ bodyLayer: state.bodyLayer - 1, activeFactorId: null });
            return;
        }

        // Из разума возвращаемся к нервам — туда, откуда в него вошли
        const extra = from === MIND ? { bodyLayer: BODY_LAYER_COUNT - 1 } : undefined;
        get().beginShift(veilKindFor(from, to), { type: 'stage', to, extra });
    },

    /**
     * Прыжок сразу на нужный уровень — с карты пути, клавишей или по ссылке.
     * Тот же переход под вуалью, что и шаг колесом, только без промежуточных
     * слоёв. Между слоями одной планеты вуали нет: глобус доворачивается сам.
     */
    jumpTo: (to, extra) => {
        const state = get();
        if (state.shift || state.approachingEarth) return;
        if (to < 0 || to > MAX_STAGE) return;
        if (to === state.stage) {
            if (state.location) get().leaveLocation();
            else get().closeMillennium();
            return;
        }
        const from = state.stage;
        if (!state.location && isEarthStage(from) && isEarthStage(to)) {
            set((s) => ({ ...enterStage(to, s) }));
            return;
        }
        let kind = VEIL_KIND[`${from}>${to}`];
        if (!kind) {
            if (state.location) kind = 'ascend';
            else if (from === STAGE.SINGULARITY) kind = 'bang';
            else kind = to > from ? 'dive' : 'ascend';
        }
        get().beginShift(kind, { type: 'stage', to, ...(extra && { extra }) });
    },

    /**
     * Перелёт к фактору с любого места пути: прыжок на его слой, вход в
     * локацию или подуровень тела и открытая карточка в конце. Шаги идут
     * друг за другом — каждый ждёт, пока сойдёт вуаль предыдущего
     * (см. подписку advanceFactorTrip ниже).
     */
    pendingFactor: null,
    goToFactor: (id) => {
        const place = placeOf(id);
        if (!place || get().shift) return;
        set({ pendingFactor: id, activeFactorId: null, scenarioQueue: [] });
        advanceFactorTrip();
    },

    // ─── Исследование и цели (data/achievements.js) ──────────────────────────
    // Где зритель уже побывал и какие цели получил. Переживают «Пройти путь
    // снова»: это история зрителя, а не свойство текущего мира.
    visited: { stages: {}, locations: {} },
    achievements: {},
    // Очередь коротких уведомлений о новых целях
    toasts: [],
    dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t !== id) })),

    // ─── Подсказки миров ─────────────────────────────────────────────────────
    // Каждый открытый мир даёт одну подсказку: она раскрывает фактор скрытой
    // комбинации. Первая подсказка — бесплатно, чтобы было с чего начать.
    hints: {},
    revealHint: (scenarioId) => set((state) => {
        const scenario = SCENARIOS.find((s) => s.id === scenarioId);
        if (!scenario || state.discoveredScenarios[scenarioId]) return state;
        const used = Object.values(state.hints).reduce((n, list) => n + list.length, 0);
        const earned = 1 + Object.keys(state.discoveredScenarios).length;
        if (used >= earned) return state;
        const known = state.hints[scenarioId] ?? [];
        // Последний фактор подсказка не раскрывает никогда: мир должен
        // сложиться руками зрителя, а не журналом
        if (known.length >= scenario.factors.length - 1) return state;
        // Сначала — то, что ещё не перевёрнуто: раскрывать уже сделанное бессмысленно
        const next = scenario.factors.find((f) => !known.includes(f) && !state.reversedFactors[f])
            ?? scenario.factors.find((f) => !known.includes(f));
        if (!next) return state;
        return { hints: { ...state.hints, [scenarioId]: [...known, next] } };
    }),

    triggerBang: () => set((state) => {
        if (state.hasPlayedBang) {
            if (state.shift) return state;
            shiftSeq += 1;
            return {
                shift: { kind: 'bang', commit: { type: 'stage', to: COSMOS }, token: shiftSeq },
                activeFactorId: null,
            };
        }

        return { isExploded: true, hasPlayedBang: true, activeFactorId: null };
    }),

    // Из чужого мира «пройти снова» — это начать свой путь: собственный
    // прогресс возвращается, а не стирается вместе с гостевым
    resetJourney: () => set((state) => ({
        ...(state.guestWorld ? readProgress() : { reversedFactors: {}, discoveredScenarios: {}, hints: {} }),
        guestWorld: false,
        challenge: null,
        stage: 0,
        isExploded: false,
        hasPlayedBang: false,
        activeFactorId: null,
        bodyLayer: 0,
        location: null,
        millennium: false,
        scenarioQueue: [],
        echoes: [],
        approachingEarth: false,
        freeLook: true,
        shift: null,
    })),

    /** Конец пролёта к Земле: подменяем космос на планету под вспышкой атмосферы. */
    finishEarthApproach: () => {
        const state = get();
        if (!state.approachingEarth || state.shift) return;
        get().beginShift('dive', { type: 'earthArrive' });
    },
}));

// ─── Сохранение прогресса ───────────────────────────────────────────────────
// Перевёрнутые факторы и открытые миры переживают перезагрузку: собранный
// мир — это то, к чему хочется вернуться. «Пройти путь снова» его сбрасывает.
const PROGRESS_KEY = 'reality:progress';

function readProgress() {
    try {
        const saved = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? 'null');
        if (saved && typeof saved === 'object') {
            return {
                reversedFactors: saved.reversedFactors ?? {},
                discoveredScenarios: saved.discoveredScenarios ?? {},
                hints: saved.hints ?? {},
                visited: { stages: saved.visited?.stages ?? {}, locations: saved.visited?.locations ?? {} },
                achievements: saved.achievements ?? {},
                endings: saved.endings ?? {},
                solved: saved.solved ?? {},
            };
        }
    } catch {
        // Хранилище недоступно или испорчено — начинаем с чистого мира
    }
    return { reversedFactors: {}, discoveredScenarios: {}, hints: {}, visited: { stages: {}, locations: {} }, achievements: {}, endings: {}, solved: {} };
}

function writeProgress(progress) {
    try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    } catch {
        // Приватный режим: прогресс просто не сохранится
    }
}

useStore.setState(readProgress());

let saveTimer = null;
useStore.subscribe((state, prev) => {
    // Чужой мир по ссылке не затирает свой
    if (state.guestWorld) return;
    if (state.reversedFactors === prev.reversedFactors
        && state.discoveredScenarios === prev.discoveredScenarios
        && state.hints === prev.hints
        && state.visited === prev.visited
        && state.achievements === prev.achievements
        && state.endings === prev.endings
        && state.solved === prev.solved) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        writeProgress({
            reversedFactors: state.reversedFactors,
            discoveredScenarios: state.discoveredScenarios,
            hints: state.hints,
            visited: state.visited,
            achievements: state.achievements,
            endings: state.endings,
            solved: state.solved,
        });
    }, 300);
});

// ─── Перелёт к фактору ──────────────────────────────────────────────────────
// Один шаг за раз: слой → локация → подуровень тела → карточка. Следующий
// шаг делается, когда вуаль предыдущего сошла.
function advanceFactorTrip() {
    const state = useStore.getState();
    const id = state.pendingFactor;
    if (!id || state.shift || state.approachingEarth) return;
    const place = placeOf(id);
    if (!place) {
        useStore.setState({ pendingFactor: null });
        return;
    }
    if (state.stage !== place.stage) {
        state.jumpTo(place.stage);
        return;
    }
    if (place.location !== state.location) {
        if (place.location) state.enterLocation(place.location);
        else state.leaveLocation();
        return;
    }
    if (place.bodyLayer !== null && state.bodyLayer !== place.bodyLayer) state.setBodyLayer(place.bodyLayer);
    if (place.stage === STAGE.MIND) state.setMindFocus(id);
    useStore.setState({ pendingFactor: null, activeFactorId: id });
}

useStore.subscribe((state, prev) => {
    if (state.pendingFactor && prev.shift && !state.shift) advanceFactorTrip();
    // Между слоями одной планеты вуали нет — шаг делается сразу
    else if (state.pendingFactor && !state.shift && state.stage !== prev.stage) setTimeout(advanceFactorTrip, 0);
});

// ─── Исследование и цели ────────────────────────────────────────────────────
// Посещение отмечается, когда кадр открылся (вуаль сошла), — пролёт сквозь
// слой под вуалью посещением не считается.
useStore.subscribe((state, prev) => {
    if (state.shift || state.guestWorld) return;
    const stageNew = state.stage !== prev.stage || (prev.shift && !state.shift)
        // Сингулярность считается пройденной в момент взрыва: с неё путь
        // начинается, и смены слоя здесь нет
        || (state.isExploded && !prev.isExploded);
    const markStage = stageNew && !state.visited.stages[state.stage];
    const markLoc = state.location && !state.visited.locations[state.location];
    if (markStage || markLoc) {
        useStore.setState({
            visited: {
                stages: markStage ? { ...state.visited.stages, [state.stage]: true } : state.visited.stages,
                locations: markLoc ? { ...state.visited.locations, [state.location]: true } : state.visited.locations,
            },
        });
        return;
    }
    if (state.reversedFactors === prev.reversedFactors
        && state.discoveredScenarios === prev.discoveredScenarios
        && state.visited === prev.visited
        && state.endings === prev.endings
        && state.solved === prev.solved) return;
    const fresh = newlyEarned(state);
    if (!fresh.length) return;
    const now = Date.now();
    useStore.setState({
        achievements: { ...state.achievements, ...Object.fromEntries(fresh.map((id) => [id, now])) },
        toasts: [...state.toasts, ...fresh].slice(-3),
    });
});

useStore.subscribe((state, prev) => {
    if (!state.pendingMillennium || !prev.shift || state.shift) return;
    useStore.setState({ pendingMillennium: false });
    if (state.stage === FINALE) state.openMillennium();
});

// В режиме разработки стор доступен из консоли — так можно прыгать по стадиям
// и проверять факторы без прохождения всего пути заново.
// Проверка window: стор грузится и вне браузера — в тестах логики
if (import.meta.env.DEV && typeof window !== 'undefined') {
    window.realityStore = useStore;
}
