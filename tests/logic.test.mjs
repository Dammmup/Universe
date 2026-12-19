/**
 * Логика пути без браузера: адреса мест, места факторов, подсказки миров,
 * чужой мир, факты уровней. Модули грузит Vite — те же, что в приложении.
 *
 * Запуск: npm run test:logic
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite;
const mods = {};

before(async () => {
    vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
    const load = (p) => vite.ssrLoadModule(p);
    Object.assign(mods, {
        stages: await load('/src/lib/stages.js'),
        deeplink: await load('/src/lib/deeplink.js'),
        place: await load('/src/lib/factorPlace.js'),
        levels: await load('/src/data/levels.js'),
        locations: await load('/src/data/locations.js'),
        body: await load('/src/data/bodyLayers.js'),
        scales: await load('/src/data/scales.js'),
        factors: await load('/src/data/factors.js'),
        scenarios: await load('/src/data/scenarios.js'),
        store: await load('/src/store.js'),
    });
});

after(async () => { await vite?.close(); });

const fresh = () => {
    const { useStore } = mods.store;
    useStore.setState({
        stage: mods.stages.STAGE.COSMOS, isExploded: true, hasPlayedBang: true, location: null, bodyLayer: 0,
        shift: null, approachingEarth: false, reversedFactors: {}, discoveredScenarios: {}, hints: {},
        scenarioQueue: [], echoes: [], guestWorld: false, activeFactorId: null, pendingFactor: null,
        visited: { stages: {}, locations: {} }, achievements: {}, toasts: [],
    });
    return useStore;
};

test('адрес места: туда и обратно для каждого слоя, локации и подуровня тела', () => {
    const { parseHash, hashFor } = mods.deeplink;
    const { STAGE, MAX_STAGE } = mods.stages;
    for (let stage = 1; stage <= MAX_STAGE; stage += 1) {
        const hash = hashFor({ stage, location: null, bodyLayer: 0 });
        assert.equal(parseHash(hash).stage, stage, hash);
    }
    for (const loc of mods.locations.ALL_LOCATIONS) {
        const stage = mods.locations.NATURE_LOCATIONS.includes(loc) ? STAGE.NATURE : STAGE.SOCIETY;
        const back = parseHash(hashFor({ stage, location: loc.id, bodyLayer: 0 }));
        assert.equal(back.location, loc.id);
        assert.equal(back.stage, stage);
    }
    mods.body.BODY_LAYERS.forEach((layer, i) => {
        const back = parseHash(hashFor({ stage: STAGE.HUMAN, location: null, bodyLayer: i }));
        assert.equal(back.bodyLayer, i === 0 ? null : i, layer.id);
    });
    assert.equal(hashFor({ stage: STAGE.SINGULARITY }), '');
});

test('адрес: мусор не ломает путь, чужая локация не принимается', () => {
    const { parseHash } = mods.deeplink;
    assert.equal(parseHash(''), null);
    assert.equal(parseHash('#nonsense'), null);
    // Токио — город, на слое природы его нет
    assert.equal(parseHash('#nature/tokyo').location, null);
    const w = parseHash('#finale?w=ocean.bogus.war');
    assert.deepEqual(w.world, ['ocean', 'war']);
});

test('у каждого фактора сцены есть место в пути, и оно совпадает с масштабом итога', () => {
    const { placeOf } = mods.place;
    const STAGE_OF = { cosmos: 1, planet: 2, nature: 3, society: 4, human: 5, mind: 6, cell: 7 };
    for (const scale of mods.scales.SCALES) {
        for (const id of scale.factors) {
            const place = placeOf(id);
            assert.ok(place, `нет места у ${id}`);
            assert.equal(place.stage, STAGE_OF[scale.id], `${id}: слой ${place.stage}, масштаб ${scale.id}`);
        }
    }
});

test('масштаб строкой', () => {
    const { scaleLabel } = mods.levels;
    assert.equal(scaleLabel(13), '10¹³ м');
    assert.equal(scaleLabel(-35), '10⁻³⁵ м');
    assert.equal(scaleLabel(0), '1 м');
    assert.equal(scaleLabel(null), '');
});

test('факты: у каждого уровня есть, у локаций — только настоящие локации, место идёт первым', () => {
    const { LEVELS, LOCATION_FACTS, factsFor } = mods.levels;
    for (let s = 0; s <= mods.stages.MAX_STAGE; s += 1) assert.ok(LEVELS[s]?.facts.length, `нет фактов у слоя ${s}`);
    const ids = new Set(mods.locations.ALL_LOCATIONS.map((l) => l.id));
    Object.keys(LOCATION_FACTS).forEach((id) => assert.ok(ids.has(id), `факты для несуществующей локации ${id}`));
    ids.forEach((id) => assert.ok(LOCATION_FACTS[id]?.length, `нет фактов у локации ${id}`));
    assert.equal(factsFor(mods.stages.STAGE.SOCIETY, 'tokyo')[0], LOCATION_FACTS.tokyo[0]);
});

test('подсказки: первая бесплатно, дальше — за открытые миры, весь мир не раскрывается', () => {
    const useStore = fresh();
    const [first, second] = mods.scenarios.SCENARIOS;
    useStore.getState().revealHint(first.id);
    assert.equal(useStore.getState().hints[first.id].length, 1, 'первая подсказка бесплатно');
    useStore.getState().revealHint(second.id);
    assert.equal(useStore.getState().hints[second.id], undefined, 'вторая — только после открытого мира');

    useStore.setState({ discoveredScenarios: { [second.id]: true } });
    useStore.getState().revealHint(first.id);
    const known = useStore.getState().hints[first.id];
    assert.equal(new Set(known).size, known.length, 'подсказки не повторяются');
    assert.ok(known.every((f) => first.factors.includes(f)));
    // Даже с запасом подсказок последний фактор мира остаётся тайной
    useStore.setState({ discoveredScenarios: Object.fromEntries(mods.scenarios.SCENARIOS.slice(1, 8).map((x) => [x.id, true])) });
    for (let i = 0; i < 5; i += 1) useStore.getState().revealHint(first.id);
    assert.equal(useStore.getState().hints[first.id].length, first.factors.length - 1, 'последний фактор не раскрывается');

    // Для уже открытого мира подсказка не тратится
    const before = JSON.stringify(useStore.getState().hints);
    useStore.getState().revealHint(second.id);
    assert.equal(JSON.stringify(useStore.getState().hints), before);
});

test('чужой мир: открывает сложившиеся миры, «к своему» его снимает', () => {
    const useStore = fresh();
    useStore.getState().openGuestWorld(['ocean', 'desalination']);
    const s = useStore.getState();
    assert.equal(s.guestWorld, true);
    assert.ok(s.discoveredScenarios.kinDzaDza, 'сложившийся мир виден сразу');
    useStore.getState().leaveGuestWorld();
    assert.equal(useStore.getState().guestWorld, false);
    assert.equal(useStore.getState().reversedFactors.ocean, undefined);
});

test('прыжок между слоями планеты — без вуали, на другой масштаб — под вуалью', () => {
    const { STAGE } = mods.stages;
    const useStore = fresh();
    useStore.setState({ stage: STAGE.PLANET });
    useStore.getState().jumpTo(STAGE.SOCIETY);
    assert.equal(useStore.getState().stage, STAGE.SOCIETY);
    assert.equal(useStore.getState().shift, null);

    useStore.getState().jumpTo(STAGE.CELL);
    const shift = useStore.getState().shift;
    assert.ok(shift, 'переход под вуалью');
    assert.deepEqual(shift.commit, { type: 'stage', to: STAGE.CELL });
    useStore.getState().commitShift();
    useStore.getState().endShift();
    assert.equal(useStore.getState().stage, STAGE.CELL);
});

test('эхо несёт цель — уведомление может вести к фактору', () => {
    const useStore = fresh();
    useStore.getState().setActiveFactor('aurora');
    useStore.getState().toggleReverse();
    const echo = useStore.getState().echoes.find((e) => e.to === 'connectivity');
    assert.ok(echo, 'эхо магнитного щита дошло до Шэньчжэня');
});

test('цели: первый перевёрнутый фактор даёт цель и уведомление, чужой мир — нет', () => {
    const useStore = fresh();
    useStore.getState().setActiveFactor('gravity');
    useStore.getState().toggleReverse();
    assert.ok(useStore.getState().achievements.firstFlip, 'цель получена');
    assert.ok(useStore.getState().toasts.includes('firstFlip'), 'уведомление в очереди');

    const guest = fresh();
    guest.getState().openGuestWorld(['ocean', 'desalination']);
    assert.equal(guest.getState().achievements.firstWorld, undefined, 'чужой мир целей не даёт');
});

test('посещение: слой отмечается, когда сошла вуаль, локация — при входе', () => {
    const { STAGE } = mods.stages;
    const useStore = fresh();
    useStore.getState().jumpTo(STAGE.MIND);
    assert.equal(useStore.getState().visited.stages[STAGE.MIND], undefined, 'под вуалью ещё не посещение');
    useStore.getState().commitShift();
    useStore.getState().endShift();
    assert.ok(useStore.getState().visited.stages[STAGE.MIND], 'после вуали — посещение');

    useStore.setState({ stage: STAGE.NATURE, location: 'jungle' });
    assert.ok(useStore.getState().visited.locations.jungle);
});

test('цели переживают «Пройти путь снова»', () => {
    const useStore = fresh();
    useStore.getState().setActiveFactor('gravity');
    useStore.getState().toggleReverse();
    useStore.getState().resetJourney();
    assert.ok(useStore.getState().achievements.firstFlip);
    assert.deepEqual(useStore.getState().reversedFactors, {});
});
