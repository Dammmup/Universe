/**
 * Логика пути без браузера: адреса мест, места факторов, подсказки миров,
 * чужой мир, факты уровней. Модули грузит Vite — те же, что в приложении.
 *
 * Запуск: npm run test:logic
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
        sim: await load('/src/lib/simulation.js'),
        effects: await load('/src/data/effects.js'),
        chronicle: await load('/src/data/chronicle.js'),
        trials: await load('/src/data/challenges.js'),
        epoch: await load('/src/lib/epoch.js'),
        arctic: await load('/src/lib/arcticForms.js'),
        ocean: await load('/src/lib/oceanForms.js'),
        alpine: await load('/src/lib/alpineForms.js'),
        boreal: await load('/src/lib/borealForms.js'),
        jungle: await load('/src/lib/jungleForms.js'),
        leaves: await load('/src/lib/leafForms.js'),
        dunes: await load('/src/lib/duneForms.js'),
        tokyo: await load('/src/lib/tokyoForms.js'),
        kana: await load('/src/lib/kana.js'),
        city: await load('/src/lib/cityForms.js'),
        nyc: await load('/src/lib/newyorkForms.js'),
        dubai: await load('/src/lib/dubaiForms.js'),
        cairo: await load('/src/lib/cairoForms.js'),
        mumbai: await load('/src/lib/mumbaiForms.js'),
        shenzhen: await load('/src/lib/shenzhenForms.js'),
        amsterdam: await load('/src/lib/amsterdamForms.js'),
        canalSigns: await load('/src/lib/canalSigns.js'),
        signs: await load('/src/lib/portSigns.js'),
        han: await load('/src/lib/hanzi.js'),
        posters: await load('/src/lib/posters.js'),
        hindi: await load('/src/lib/devanagari.js'),
        scripts: await load('/src/lib/scripts.js'),
        latin: await load('/src/lib/latin.js'),
        shadows: await load('/src/lib/softShadows.js'),
        three: await load('three'),
    });
});

after(async () => { await vite?.close(); });

const fresh = () => {
    const { useStore } = mods.store;
    useStore.setState({
        stage: mods.stages.STAGE.COSMOS, isExploded: true, hasPlayedBang: true, location: null, bodyLayer: 0,
        shift: null, approachingEarth: false, reversedFactors: {}, discoveredScenarios: {}, hints: {},
        scenarioQueue: [], echoes: [], guestWorld: false, activeFactorId: null, pendingFactor: null,
        visited: { stages: {}, locations: {} }, achievements: {}, toasts: [], endings: {}, millennium: false,
        challenge: null, solved: {}, pendingMillennium: false,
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

// ─── Машина времени ─────────────────────────────────────────────────────────

test('симуляция: у каждого фактора пути есть действие или объяснение, почему его нет', () => {
    const { EFFECTS, BEYOND } = mods.effects;
    const levers = new Set(mods.sim.LEVERS);
    Object.keys(mods.factors.FACTORS_DATA).filter((id) => mods.place.placeOf(id)).forEach((id) => {
        assert.ok(!!EFFECTS[id] !== !!BEYOND[id], `${id}: нужно ровно одно — действие или объяснение`);
    });
    Object.entries(EFFECTS).forEach(([id, e]) => {
        assert.ok(mods.place.placeOf(id), `${id}: такого фактора в пути нет`);
        Object.keys(e).forEach((k) => assert.ok(levers.has(k), `${id}: неизвестный рычаг ${k}`));
    });
});

test('симуляция: числа остаются в физических пределах в любом мире', () => {
    const { simulate, co2Of, seaLevel, YEARS } = mods.sim;
    const worlds = [[], Object.keys(mods.effects.EFFECTS), ...mods.scenarios.SCENARIOS.map((s) => s.factors),
        ...Object.keys(mods.effects.EFFECTS).map((id) => [id])];
    worlds.forEach((ids) => {
        const states = simulate(ids);
        assert.equal(states.length, YEARS + 1);
        states.forEach((s) => {
            Object.entries(s).forEach(([k, v]) => assert.ok(Number.isFinite(v), `${ids}: ${k} = ${v}`));
            assert.ok(s.pop >= 0 && s.pop < 20 && s.ice >= 0 && s.veg >= 0 && s.ocean >= 0 && s.fossil >= -1e-9, ids.join());
            assert.ok(co2Of(s) > 150 && co2Of(s) < 2000, `${ids}: CO2 ${co2Of(s)}`);
            assert.ok(seaLevel(s) > -150 && seaLevel(s) < 75, `${ids}: море ${seaLevel(s)}`);
        });
    });
});

test('симуляция: направления верны — Солнце холодит, чистое небо спасает от жары, мир без перемен держится', () => {
    const { simulate, runWorld } = mods.sim;
    const base = simulate([]);
    assert.ok(simulate(['sun'])[200].temp < -8);
    assert.ok(simulate(['emissions'])[150].temp < base[150].temp - 0.5);
    assert.ok(simulate(['glaciers'])[1000].ice < base[1000].ice);
    assert.ok(simulate(['photosynthesis'])[100].veg < 0.6);
    assert.equal(runWorld([]).ending.id, 'held');
    // Мёртвые не воскресают
    const dead = simulate(['sun', 'photosynthesis', 'medicine', 'cellMembrane']);
    const last = dead.findIndex((s) => s.pop === 0);
    assert.ok(last > 0 && dead.slice(last).every((s) => s.pop === 0));
});

test('симуляция: история одна и та же для одного мира, а вклад факторов честный', () => {
    const { runWorld, influences } = mods.sim;
    const a = runWorld(['war', 'plankton', 'galaxy']);
    const b = runWorld(['war', 'plankton', 'galaxy']);
    assert.deepEqual(a.events, b.events);
    const by = Object.fromEntries(influences(['war', 'plankton']).map((x) => [x.id, x.delta]));
    assert.ok(by.war > 0, 'мир помогает');
    assert.ok(by.plankton < 0, 'мёртвый океан вредит');
    assert.deepEqual(a.beyond, ['galaxy']);
});

test('летопись: миры ведут к разным концовкам, годы идут по порядку', () => {
    const endings = new Set();
    mods.scenarios.SCENARIOS.forEach((s) => {
        const run = mods.sim.runWorld(s.factors);
        endings.add(run.ending.id);
        run.events.forEach((e, i) => assert.ok(!i || e.year >= run.events[i - 1].year));
    });
    assert.ok(endings.size >= 7, `концовок всего ${endings.size}: ${[...endings]}`);
});

test('часы: событие не пропускается, в конце история помечена прожитой', () => {
    const { useEpoch } = mods.epoch;
    useEpoch.getState().start(['war']);
    const titles = [];
    for (let i = 0; i < 400 && useEpoch.getState().playing; i += 1) {
        const e = useEpoch.getState().advance(3);
        if (e) titles.push(e.title);
    }
    assert.ok(titles.includes('Последнее перемирие'));
    assert.equal(useEpoch.getState().year, 1000);
    assert.equal(useEpoch.getState().finished, true);
    useEpoch.getState().toggle();
    assert.equal(useEpoch.getState().year, 0, 'после конца — сначала');
});

test('машина времени: шаг вперёд от итога, шаг назад — обратно, адрес и ссылка', () => {
    const { STAGE } = mods.stages;
    const useStore = fresh();
    useStore.setState({ stage: STAGE.FINALE });
    const settle = () => { useStore.getState().commitShift(); useStore.getState().endShift(); };
    useStore.getState().nextStage();
    settle();
    assert.equal(useStore.getState().millennium, true);
    assert.equal(mods.deeplink.hashFor(useStore.getState()), '#finale/millennium');
    assert.equal(mods.deeplink.parseHash('#finale/millennium?w=war').millennium, true);
    useStore.getState().prevStage();
    settle();
    assert.equal(useStore.getState().millennium, false);
    assert.equal(useStore.getState().stage, STAGE.FINALE);

    // Уход на другой слой закрывает машину времени
    useStore.setState({ millennium: true });
    useStore.getState().jumpTo(STAGE.CELL);
    settle();
    assert.equal(useStore.getState().millennium, false);
});

test('концовки: свои запоминаются и дают цели, чужие — нет', () => {
    const useStore = fresh();
    useStore.getState().sawEnding('starAge');
    assert.ok(useStore.getState().achievements.starAge && useStore.getState().achievements.millennium);
    const guest = fresh();
    guest.getState().openGuestWorld(['war']);
    guest.getState().sawEnding('starAge');
    assert.deepEqual(guest.getState().endings, {});
});

// ─── Испытания ──────────────────────────────────────────────────────────────

test('испытания: решаются за отведённые ходы и ни одним ходом меньше', () => {
    const { EFFECTS } = mods.effects;
    const run = (ids) => mods.sim.simulate(ids);
    // Рычаги, которые вообще способны помочь: греют, студят или что-то улучшают
    const useful = Object.keys(EFFECTS).filter((id) => Object.entries(EFFECTS[id]).some(([k, v]) => k === 'force' || k === 'co2e' || v > 0));
    const solve = (c, picked, from, left) => {
        if (c.check(run([...c.given, ...picked]))) return picked;
        if (!left) return null;
        for (let i = from; i < useful.length; i += 1) {
            if (c.given.includes(useful[i])) continue;
            const found = solve(c, [...picked, useful[i]], i + 1, left - 1);
            if (found) return found;
        }
        return null;
    };
    mods.trials.CHALLENGES.forEach((c) => {
        c.given.forEach((id) => assert.ok(EFFECTS[id], `${c.id}: ${id}`));
        // Короче отведённого: проверяем все факторы, а не только полезные
        const all = Object.keys(EFFECTS).filter((id) => !c.given.includes(id));
        assert.ok(!c.check(run(c.given)), `${c.id} решено без ходов`);
        if (c.moves > 1) all.forEach((id) => assert.ok(!c.check(run([...c.given, id])), `${c.id} решается одним ходом: ${id}`));
        if (c.moves > 2) assert.equal(solve(c, [], 0, c.moves - 1), null, `${c.id} решается короче`);
        assert.ok(solve(c, [], 0, c.moves), `${c.id} не решается за ${c.moves}`);
    });
});

test('испытание: условие не отменить, лишний ход не сделать, свой мир цел', () => {
    const useStore = fresh();
    const flip = (id) => { useStore.getState().setActiveFactor(id); useStore.getState().toggleReverse(); };
    const on = (id) => !!useStore.getState().reversedFactors[id];
    useStore.getState().startChallenge('tide');
    flip('glaciers');
    assert.ok(on('glaciers'), 'условие на месте');
    flip('war');
    flip('emissions');
    assert.ok(on('war') && !on('emissions'), 'ход один');
    useStore.getState().flipBack('war');
    flip('emissions');
    assert.ok(on('emissions') && !on('war'));
    assert.deepEqual(useStore.getState().scenarioQueue, []);
    const { hashFor, parseHash } = mods.deeplink;
    assert.equal(parseHash(`${hashFor(useStore.getState())}?w=glaciers&c=tide`).challenge, 'tide');
    useStore.getState().leaveGuestWorld();
    assert.equal(useStore.getState().challenge, null);
    assert.ok(!on('glaciers'));
});

test('«Прожить» из любого слоя ведёт через итог в будущее', () => {
    const useStore = fresh();
    const settle = () => { useStore.getState().commitShift(); useStore.getState().endShift(); };
    useStore.getState().liveMillennium();
    settle();
    settle();
    assert.equal(useStore.getState().millennium, true);
    assert.equal(useStore.getState().pendingMillennium, false);
});

test('Арктика: посёлок стоит на суше, льдины плавают и не налезают друг на друга', () => {
    const { BERGS, CHURCH, HOUSES, LAMPS, landHeight, spreadFloes } = mods.arctic;
    [...HOUSES, CHURCH, ...LAMPS].forEach(([x, z]) => {
        assert.ok(landHeight(x, z) > 1, `постройка в воде или у самой кромки: ${x}, ${z}`);
    });
    const floes = spreadFloes(230);
    assert.ok(floes.length > 150, `льдин мало: ${floes.length}`);
    floes.forEach((a, i) => {
        assert.ok(landHeight(a.x, a.z) < -1, 'льдина на берегу');
        floes.slice(i + 1).forEach((b) => {
            assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= (a.k + b.k) * 0.9, 'льдины налезли друг на друга');
        });
    });
    BERGS.forEach(([x, z]) => assert.ok(landHeight(x, z) < -1, `айсберг на суше: ${x}, ${z}`));
});

test('Арктика: формы без пустых вершин', () => {
    const { bergGeometry, floeGeometry, glacierGeometry, hullGeometry, landGeometry } = mods.arctic;
    [landGeometry(40), glacierGeometry(60, 24), bergGeometry(1, { detail: 5 }), bergGeometry(2, { flat: true, detail: 5 }), floeGeometry(3), hullGeometry()].forEach((geo) => {
        ['position', 'normal'].forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
});

test('Океан: рыбы над дном, яхта и дельфины на глубокой воде, пальмы на суше', () => {
    const { DOLPHINS, YACHT, fishSchools, seabed, spreadOver } = mods.ocean;
    fishSchools(190).forEach((f) => {
        assert.ok(f.y < -0.4, `рыба над водой: ${f.y}`);
        for (let a = 0; a < 6.28; a += 0.52) {
            const x = f.x + Math.cos(a) * f.r;
            const z = f.z + Math.sin(a) * f.r * 0.7;
            assert.ok(seabed(x, z) < f.y, `рыба в грунте: ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
    });
    assert.ok(seabed(YACHT[0], YACHT[1]) < -1.5, 'яхта на мели');
    const { from, to } = DOLPHINS;
    for (let t = 0; t <= 1; t += 0.02) {
        assert.ok(seabed(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t) < -4, 'дельфины идут по рифу');
    }
    assert.ok(spreadOver(1, 40, 1.25, (x, z, y) => y > 0.62).length > 25, 'островам не хватает суши');
});

test('Океан: формы без пустых вершин, волна не выше заданной', () => {
    const { CREST, coralGeometries, dolphinGeometry, fishGeometry, palmGeometry, sailGeometry, seabedGeometry, waterGeometry, waveHeight } = mods.ocean;
    [seabedGeometry(40), waterGeometry(30), ...coralGeometries(), palmGeometry(1), dolphinGeometry(), fishGeometry(), sailGeometry([0, 0, 0], [0, 4, 0], [-2, 0, 0])].forEach((geo) => {
        ['position', 'normal'].forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
    for (let i = 0; i < 200; i += 1) assert.ok(Math.abs(waveHeight(i * 1.7, i * 0.9, i, 1)) <= CREST + 1e-6);
});

test('Горы: вода стекает к озеру, вулкан выше хребта, хижины на берегу', () => {
    const { CORRAL, HUTS, PLOT, VOLCANO, buildRange, descend, heightOf, lake } = mods.alpine;
    // Обе сетки: лёгкий режим и полный строят рельеф по-разному
    [240, 320].forEach((n) => {
        const range = buildRange(n);
        assert.ok(range.h.every(Number.isFinite), 'дыра в рельефе');
        const height = heightOf(range);
        HUTS.forEach(([x, z]) => assert.ok(lake(x, z) < -0.05 && height(x, z) > 0.3, `хижина в воде: ${x}, ${z}`));
        assert.ok(lake(CORRAL.x, CORRAL.z) < -0.05, 'загон в воде');
        assert.ok(height(-3, 10) < -2, 'озеро пересохло');
        const peak = height(VOLCANO.x + 6, VOLCANO.z);
        let ridge = 0;
        for (let x = -60; x <= 60; x += 4) for (let z = -60; z <= -20; z += 4) if (Math.hypot(x - VOLCANO.x, z - VOLCANO.z) > 40) ridge = Math.max(ridge, height(x, z));
        assert.ok(ridge > 14 && peak > ridge + 8, `хребет ${ridge.toFixed(0)}, вулкан ${peak.toFixed(0)}`);
        // Крупнейшие реки несут воду с большой площади — значит, долины связаны
        assert.ok(Math.max(...range.area.filter((_, i) => range.h[i] > 0.1)) > (PLOT.size ** 2) / 200, 'долины не соединились');
        const lava = descend(height, VOLCANO.x, VOLCANO.z + 5, { limit: 58 });
        assert.ok(lava[lava.length - 1][1] < lava[0][1] - 15, 'лава застряла у кратера');
    });
});

test('Горы: формы без пустых вершин', () => {
    const { boulderGeometry, buildRange, flowerGeometry, llamaGeometry, rangeGeometry, tuftGeometry } = mods.alpine;
    [rangeGeometry(buildRange(80), 40), boulderGeometry(1), flowerGeometry(), llamaGeometry(false), llamaGeometry(true), tuftGeometry(1)].forEach((geo) => {
        ['position', 'normal'].forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
});

test('Тайга: лес на суше, лось на мели, огонь обходит сруб', () => {
    const { CABIN, FIRE, LOG, MOOSE, fireAt, myceliumTexture, plantWoods, pond, woodsHeight, woodsTexture } = mods.boreal;
    // Обе густоты: лёгкий режим и полный сажают лес по-разному
    [2.3, 2.75].forEach((step) => {
        const trees = plantWoods({ step });
        assert.ok(trees.length > 1500, `лес редкий: ${trees.length}`);
        assert.ok(trees.every((t) => pond(t.x, t.z) < 0 && t.y > 0), 'дерево в воде');
        assert.ok(trees.every((t) => Math.hypot(t.x - CABIN.x, t.z - CABIN.z) > 3), 'дерево проросло сквозь сруб');
        const gold = trees.filter((t) => t.gold).length / trees.length;
        assert.ok(gold > 0.1 && gold < 0.4, `осин ${Math.round(gold * 100)}%`);
        const burnt = trees.filter((t) => t.fire < 1.23).length;
        assert.ok(burnt > 60 && burnt < trees.length / 3, `горит ${burnt}`);
    });
    assert.ok(woodsHeight(CABIN.x, CABIN.z) > 0.3 && woodsHeight(LOG.x, LOG.z) > 0.2);
    const wade = woodsHeight(MOOSE.x, MOOSE.z);
    assert.ok(wade < -0.15 && wade > -0.9, `лось на глубине ${wade.toFixed(2)}`);
    assert.ok(fireAt(CABIN.x, CABIN.z) > 1.25, 'сруб сгорит');
    assert.ok(fireAt(FIRE.x, FIRE.z) < 0.3, 'очаг не загорается первым');

    const map = woodsTexture(plantWoods({ step: 6 }), 48);
    assert.equal(map.image.data.length, 48 * 48 * 4);
    const web = myceliumTexture([{ x: 0, z: 20 }, { x: 4, z: 22 }, { x: 1, z: 26 }], 128);
    assert.ok(web.userData.links === 3 && web.image.data.some((v) => v > 120), 'грибница не сплелась');
});

test('Тайга: формы без пустых вершин', () => {
    const { aspenGeometry, logGeometry, mooseGeometry, mushroomGeometry, shrubGeometry, spruceGeometry, woodsGeometry } = mods.boreal;
    [woodsGeometry(40), ...[0, 0.5, 1].map((d) => spruceGeometry(1, d)), aspenGeometry(1, 0), aspenGeometry(1, 1), shrubGeometry(1), logGeometry(), mooseGeometry(), mushroomGeometry(true), mushroomGeometry(false)].forEach((geo) => {
        ['position', 'normal', 'color'].filter((name) => geo.attributes[name]).forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
});

test('Джунгли: лес на суше, засуха обнажает дно, пила оставляет лес вокруг', () => {
    const { BRIDGE, CUT, CUT_EDGE, DOZER, DROUGHT, KAPOK, cutAt, plantWilds, river, strewWilds, wildsHeight, wildsTexture } = mods.jungle;
    // Обе густоты: лёгкий режим и полный сажают лес по-разному
    [3.3, 3.9].forEach((step) => {
        const trees = plantWilds({ step });
        assert.ok(trees.length > 1500, `лес редкий: ${trees.length}`);
        assert.ok(trees.every((t) => river(t.x, t.z) < 0 && t.y > -0.2), 'дерево в реке');
        assert.ok(trees.every((t) => Math.hypot(t.x - KAPOK.x, t.z - KAPOK.z) > 3), 'дерево внутри сейбы');
        ['tree', 'palm'].forEach((kind) => assert.ok(trees.some((t) => t.kind === kind)));
        const felled = trees.filter((t) => t.cut < CUT_EDGE).length;
        assert.ok(felled > 100 && felled < trees.length / 3, `падает ${felled}`);
    });
    assert.ok(river(BRIDGE.x, BRIDGE.z) > 0 && river(KAPOK.x, KAPOK.z) < -0.1);
    assert.ok(cutAt(CUT.x, CUT.z) < 0.3 && cutAt(DOZER.x, DOZER.z) < CUT_EDGE, 'бульдозер стоит в лесу');
    assert.ok(cutAt(KAPOK.x, KAPOK.z) > CUT_EDGE, 'сейбу спилят');

    // В засуху часть дна выходит из воды, но река не пропадает
    let bed = 0;
    let dry = 0;
    for (let x = -20; x < 40; x += 1) {
        for (let z = -60; z < 36; z += 2) {
            const h = wildsHeight(x, z);
            if (h > 0) continue;
            bed += 1;
            if (h > DROUGHT) dry += 1;
        }
    }
    assert.ok(dry / bed > 0.15 && dry / bed < 0.8, `обсохло ${Math.round((dry / bed) * 100)}%`);
    assert.ok(strewWilds(1, 30, [-9, 5.5, 4, 19], 0.95, (w) => w > 0.06).length === 30, 'в заводи тесно кувшинкам');
    assert.equal(wildsTexture(plantWilds({ step: 9 }), 48).image.data.length, 48 * 48 * 4);
});

test('Джунгли: формы без пустых вершин', () => {
    const j = mods.jungle;
    const forms = [
        j.wildsGeometry(40), ...[0, 0.5, 1].map((d) => j.canopyGeometry(1, d)), j.kapokGeometry(0), j.kapokGeometry(1), j.acaiGeometry(1, 0), j.acaiGeometry(1, 1),
        j.fernGeometry(1), j.broadleafGeometry(1, true), j.broadleafGeometry(2, false), j.thicketGeometry(1, 1), j.curtainGeometry(1), j.lianaGeometry(), j.lilypadGeometry(), j.nearTree(1), j.nearThicket(4), j.inBark(mods.boreal.logGeometry()),
        j.bloomGeometry([[5, 0.3, 0.5, '#ffffff']]),
    ];
    forms.forEach((geo) => {
        ['position', 'normal', 'color'].filter((name) => geo.attributes[name]).forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
});

test('Лист-атлас: клетки не налезают друг на друга, карточки крон берут листья из своих клеток', () => {
    const { ATLAS, CELLS, leafSheet, leafUv, paddleEdge } = mods.leaves;
    const taken = new Set();
    Object.entries(CELLS).forEach(([name, [col, row, w, h]]) => {
        for (let x = col; x < col + w; x += 1) for (let y = row; y < row + h; y += 1) {
            assert.ok(x < ATLAS.cols && y < ATLAS.rows && !taken.has(`${x},${y}`), `клетка ${name} наехала на соседа`);
            taken.add(`${x},${y}`);
        }
        const [[u0, v0], [u1, v1]] = [leafUv(name, 0, 0), leafUv(name, 1, 1)];
        assert.ok(u0 > col / 8 && u1 < (col + w) / 8 && v0 > row / 4 && v1 < (row + h) / 4, `${name}: место вне клетки`);
    });
    assert.ok(paddleEdge(0.5) > 0.7 && paddleEdge(1) < 0.2, 'весло не сходится к кончику');
    [true, false].forEach((fine) => {
        const sheet = leafSheet(fine);
        Object.entries(sheet.attributes).forEach(([name, a]) => assert.ok(a.array.every(Number.isFinite), `NaN в ${name}`));
        // В каждой клетке что-то растёт
        const cells = new Set(Array.from({ length: sheet.attributes.aCell.count }, (_, i) => `${sheet.attributes.aCell.getX(i)},${sheet.attributes.aCell.getY(i)}`));
        assert.equal(cells.size, Object.keys(CELLS).length);
        assert.ok(sheet.index.count / 3 < 90000, `атлас тяжёлый: ${sheet.index.count / 3}`);
    });
    // Кора, ветка или большой лист, место всегда внутри атласа; вблизи дороже, чем вдали
    const j = mods.jungle;
    const [near, mid, far] = [1, 0.5, 0].map((d) => j.canopyGeometry(1, d));
    [near, mid, far, j.kapokGeometry(1), j.fernGeometry(1), j.broadleafGeometry(1, true), j.broadleafGeometry(3, false), j.curtainGeometry(1), j.acaiGeometry(1, 1)].forEach((g) => {
        const { aLeaf } = g.attributes;
        for (let i = 0; i < aLeaf.count; i += 1) {
            const kind = aLeaf.getZ(i);
            assert.ok(kind === 0 || (kind >= 1 && kind < 3), `вид ${kind}`);
            if (kind) assert.ok(aLeaf.getX(i) > 0 && aLeaf.getX(i) < 1 && aLeaf.getY(i) > 0 && aLeaf.getY(i) < 1, 'лист мимо атласа');
        }
    });
    const size = (g) => g.attributes.position.count / 3;
    assert.ok(size(near) > size(mid) && size(mid) > size(far) && size(near) < 1300, `дерево ${size(near)}/${size(mid)}/${size(far)}`);
    // Свет под пологом: у земли темно, над кронами светло
    const { light } = j.wildsTexture(j.plantWilds({ step: 6 }), 64).userData;
    const tree = j.plantWilds({ step: 6 }).find((t) => t.kind === 'tree' && t.k > 0.8);
    assert.ok(light(tree.x, tree.y + 0.3, tree.z) < 0.7 && light(tree.x, tree.y + 14, tree.z) > 0.95);
});

test('Мягкие тени подходят к установленной three', () => {
    // Приложение берёт собранный файл three: в нём нет комментариев исходников
    const chunk = mods.three.ShaderChunk.shadowmap_pars_fragment;
    const soft = mods.shadows.softenShadows(chunk);
    assert.ok(soft, 'кусок шейдера не найден: в сценах будут резкие тени');
    const count = (text, what) => text.split(what).length - 1;
    assert.equal(count(soft, '#if'), count(soft, '#endif'));
    assert.equal(count(soft, 'float getShadow('), count(chunk, 'float getShadow('));
    assert.ok(soft.indexOf('pcssDisk') > soft.indexOf('SHADOWMAP_TYPE_VSM'));
    assert.equal(mods.shadows.softenShadows('void main() {}'), null);
    // Свет по делу: каждый источник под условием, тень солнца — с наклоном, посчитанным до ветвления
    const light = mods.shadows.thriftyLight(mods.three.ShaderChunk.lights_fragment_begin);
    assert.equal(light.split('{ RE_Direct( directLight').length, 4); assert.ok(light.indexOf('pcssSlope( vDirectionalShadowCoord') < light.indexOf('sunShadow( directionalShadowMap')); assert.ok(soft.includes('float sunShadow('));
    assert.equal(mods.shadows.thriftyLight('void main() {}'), null);
});

test('Пустыня: оазис в низине, лагерь на суше, караван идёт по гребню', () => {
    const { ARCH, FENNEC, FIRE, SNAG, TENT, TOWERS, caravanTrail, duneHeight, duneTexture, pool } = mods.dunes;
    assert.ok(duneHeight(-8, 7) < -0.4, 'на месте оазиса нет воды');
    [TENT, FIRE, FENNEC, SNAG].forEach((p) => {
        assert.ok(pool(p.x, p.z) < -0.2, 'лагерь в воде');
        assert.ok(duneHeight(p.x, p.z) > 0.3);
    });
    // Камера стоит над песком, и дюна не закрывает ей оазис
    const [cx, cy, cz] = mods.locations.locationById('desert').shot.pos;
    for (let i = 0; i < 20; i += 1) {
        const t = i / 20;
        assert.ok(cy * (1 - t) + 0.3 * t > duneHeight(cx * (1 - t) - 8 * t, cz * (1 - t) + 7 * t), 'песок закрыл воду');
    }
    const trail = caravanTrail();
    trail.forEach(([x, y, z]) => assert.ok(y > 3 && y === duneHeight(x, z), `караван сошёл с гребня у ${Math.round(x)}, ${Math.round(z)}`));
    [...TOWERS.map(([x, z]) => [x, z]), [ARCH.x, ARCH.z]].forEach(([x, z]) => assert.ok(z < -60 && Number.isFinite(duneHeight(x, z))));
    const map = duneTexture(48);
    assert.equal(map.image.data.length, 48 * 48 * 4);
});

test('Пустыня: осыпь круче подъёма, формы без пустых вершин', () => {
    const d = mods.dunes;
    // У настоящей дюны осыпь лежит под 30–34°, наветренный склон вдвое положе
    let [lee, wind] = [0, 0];
    for (let x = -60; x < 60; x += 0.5) {
        const s = (d.duneHeight(x + 0.5, -50) - d.duneHeight(x, -50)) / 0.5;
        lee = Math.max(lee, s);
        wind = Math.min(wind, s);
    }
    assert.ok(lee > -wind, `осыпь ${lee.toFixed(2)}, подъём ${(-wind).toFixed(2)}`);
    const forms = [
        d.duneGeometry(40), d.towerGeometry(1), d.archGeometry(), d.datePalmGeometry(1, 0), d.datePalmGeometry(2, 1), d.snagGeometry(), d.desertFlowerGeometry(1),
        ...['pack', 'drink', 'rest'].map(d.camelGeometry), d.nomadGeometry(true), d.nomadGeometry(false), d.fennecGeometry(), d.tentGeometry(), d.hearthGeometry(),
    ];
    forms.forEach((geo) => {
        ['position', 'normal', 'color', 'aFrond'].filter((name) => geo.attributes[name]).forEach((name) => {
            assert.ok(geo.attributes[name].array.every(Number.isFinite), `${geo.type}: NaN в ${name}`);
        });
    });
});

/** Форма без пустых чисел и нулевых нормалей: одна такая гасит весь кадр. */
const sound = (geo, name) => {
    Object.entries(geo.attributes).forEach(([key, a]) => assert.ok(a.count > 0 && a.array.every(Number.isFinite), `${name}: NaN в ${key}`));
    const { array: n } = geo.attributes.normal ?? { array: [] };
    const { array: p } = geo.attributes.position;
    for (let i = 0; i < n.length; i += 9) {
        const [u, v] = [[0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k])];
        const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
        // Сложенный в линию треугольник не рисуется, его нормаль неважна
        if (area > 1e-7) for (let k = 0; k < 9; k += 3) assert.ok(Math.hypot(n[i + k], n[i + k + 1], n[i + k + 2]) > 0.05, `${name}: нулевая нормаль у ${p[i + k].toFixed(1)}, ${p[i + k + 1].toFixed(1)}, ${p[i + k + 2].toFixed(1)}`);
    }
};

test('Токио: улицы свободны от домов, храм на своём месте, вывески над головами', () => {
    const t = mods.tokyo;
    const plan = t.planCity();
    const free = (x, z, what) => assert.ok(!t.insideHouse(plan, x, z), `${what}: дом стоит на ${Math.round(x)}, ${Math.round(z)}`);
    for (let z = -160; z < 60; z += 2) [-8, 0, 8].forEach((x) => free(x, z, 'проспект'));
    for (let x = -110; x < 110; x += 2) free(x, t.CROSS.mid, 'поперечная улица');
    for (let x = -100; x < 100; x += 2) t.RAIL.tracks.forEach((z) => free(x, z, 'пути'));
    free(...t.TEMPLE.pagoda, 'пагода');
    t.SAKURA.forEach(([x, z]) => free(x, z, 'сакура'));
    const signs = t.planSigns(plan);
    assert.ok(signs.length > 90, `вывесок ${signs.length}`);
    signs.forEach((s) => assert.ok(s.y > 3 && Math.abs(s.x) > 9, 'вывеска над проезжей частью или на уровне лиц'));
});

test('Токио: светофор, пешеходы и поток машин', () => {
    const t = mods.tokyo;
    const seen = new Set();
    for (let s = 0; s < t.CYCLE_LONG * 2; s += 0.5) {
        const { who, t: since } = t.signalAt(s);
        seen.add(who);
        assert.ok(since >= 0 && since <= t.CYCLE.walk);
    }
    assert.deepEqual([...seen].sort(), [-1, 0, 1, 2]);
    for (let k = 0; k < 4; k += 1) [0, 0.5, 1].forEach((u) => {
        const [x, z] = t.waitAt(k, u, u);
        assert.ok(Math.abs(x) > t.ROAD && (z < t.CROSS.z0 || z > t.CROSS.z1), 'пешеход ждёт на проезжей части');
    });
    [false, true].forEach((jam) => {
        const lanes = t.makeLanes(1, jam);
        lanes.forEach((lane) => {
            const total = lane.cars.length + lane.idle.length;
            let passed = false;
            for (let time = 0; time < 160; time += 0.1) {
                mods.city.driveLane(lane, 0.1, t.signalAt(time).who === lane.phase, jam);
                const order = [...lane.cars].sort((a, b) => b.s - a.s);
                order.slice(1).forEach((car, i) => assert.ok(order[i].s - car.s > (order[i].long + car.long) / 2 + 0.2, 'машины столкнулись'));
                assert.equal(lane.cars.length + lane.idle.length, total);
                passed ||= order.some((car) => car.s > lane.stop + 20);
            }
            if (jam) assert.ok(lane.cars.every((car) => car.v < 0.2), 'в коллапсе кто-то едет');
            else assert.ok(passed, 'никто не проехал перекрёсток');
        });
    });
});

test('Токио: знаки вывесок в своих клетках, формы без пустых вершин', () => {
    const { ATLAS, TALL_WORDS, WIDE_WORDS, wordCell, wordStrokes } = mods.kana;
    [[TALL_WORDS, true, 128, 512], [WIDE_WORDS, false, 512, 128]].forEach(([words, tall, w, h]) => words.forEach((word, i) => {
        wordStrokes(word, 0, 0, w, h, tall).flat().forEach(([x, y]) => assert.ok(x > 0 && x < w && y > 0 && y < h, `«${word}» вылез за край`));
        const [u0, v0, u1, v1] = wordCell(i, tall);
        assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1);
        assert.ok(Math.abs((u1 - u0) * ATLAS[0] - w) < 1e-6 && Math.abs((v1 - v0) * ATLAS[1] - h) < 1e-6);
    }));
    const t = mods.tokyo;
    const plan = t.planCity();
    const signs = t.planSigns(plan);
    const forms = [
        t.cityGeometry(plan), t.signsGeometry(signs), t.roofLightsGeometry(plan), t.streetGeometry(), t.beaconGeometry(), t.templeGeometry(true), t.templeGeometry(false),
        t.parkingGeometry(), t.sakuraGeometry(1, false), t.carpGeometry(),
        ...[0, 1, 2, 3].map(mods.city.carGeometry), ...[0, 1].flatMap((k) => [t.trainGeometry(k, false), t.trainGeometry(k, true)]),
    ];
    forms.forEach((geo, i) => sound(geo, `форма ${i}`));
    assert.equal(t.glowTexture(t.lightSources(signs), 32, 40).image.data.length, 32 * 40 * 4);
});

/** Объём со знаком: у формы, вывернутой наизнанку, он отрицательный. */
const volume = ({ attributes: { position: { array: p } } }) => {
    let sum = 0;
    for (let i = 0; i < p.length; i += 9) sum += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
    return sum / 6;
};

test('Города: балка в любую сторону смотрит гранями наружу и закрыта с торцов', () => {
    [[0, 2, 0], [0, -2, 0], [2, 0, 0], [-2, 0, 0], [0, 0, 2], [0, 0, -2], [2, 2, 2], [-2, 1, -2], [0.1, 2, 0.1]].forEach((to) => {
        [0.05, 0.3].forEach((r) => {
            const { beam, done } = mods.city.packer();
            beam([0, 0, 0], to, r, '#ffffff');
            const geo = done();
            assert.ok(volume(geo) > 0, `вывернута: ${to}`);
            if (r > 0.12) assert.ok(Math.abs(volume(geo) - 4 * r * r * Math.hypot(...to)) < 1e-6, `не закрыта: ${to}`);
        });
    });
});

test('Города: кузова, вагоны и корабли смотрят обшивкой наружу', () => {
    const { city, tokyo, nyc } = mods;
    const forms = {
        ...Object.fromEntries([0, 1, 2, 3].map((k) => [`машина ${k}`, city.carGeometry(k)])),
        ...Object.fromEntries([1, 2, 4].map((k) => [`нью-йоркская машина ${k}`, nyc.cabGeometry(k)])),
        ...Object.fromEntries([0, 1].flatMap((k) => [[`вагон ${k}`, tokyo.trainGeometry(k, false)], [`голова ${k}`, tokyo.trainGeometry(k, true)]])),
        ...Object.fromEntries([0, 1, 2].map((k) => [`корабль ${k}`, nyc.shipGeometry(k)])),
        бак: nyc.tankGeometry(),
    };
    Object.entries(forms).forEach(([name, geo]) => {
        geo.computeBoundingBox();
        const size = geo.boundingBox.max.clone().sub(geo.boundingBox.min);
        sound(geo, name);
        assert.ok(volume(geo) > size.x * size.y * size.z * 0.1, `${name}: вывернута наизнанку или пуста`);
    });
});

test('Нью-Йорк: улица, причал и фарватер свободны, солнце видно между башнями', () => {
    const t = mods.nyc;
    const plan = t.planTown();
    const free = (x, z, what) => assert.ok(!t.insideTown(plan, x, z), `${what}: дом стоит на ${Math.round(x)}, ${Math.round(z)}`);
    for (let z = 60; z > -165; z -= 1.5) [t.QUAY + 1, -4, 3, 7, 13].forEach((x) => free(x, z, 'улица'));
    for (let x = 12; x < 100; x += 2) free(x, (t.GAP.z0 + t.GAP.z1) / 2, 'поперечная улица');
    for (let a = -70; a < 40; a += 2) [-6, 6].forEach((b) => free(...t.onBridge(a, b), 'подход к мосту'));
    t.VOYAGES.forEach(({ a, b, kind }) => {
        for (let s = 0; s <= 1; s += 0.01) {
            const [x, z] = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
            free(x, z, 'фарватер');
            assert.ok(x < t.QUAY - 3, 'корабль вышел на бульвар');
            t.BRIDGE.towers.forEach((along) => { const [bx, bz] = t.onBridge(along, 0); assert.ok(Math.hypot(x - bx, z - bz) > 12, `корабль ${kind} идёт в башню моста`); });
        }
    });
    // Луч к солнцу поднимается над крышами
    const long = Math.hypot(t.SUN[0], t.SUN[2]);
    for (let d = 20; d < 520; d += 2) {
        const [x, z, y] = [t.EYE[0] + (t.SUN[0] / long) * d, t.EYE[1] + (t.SUN[2] / long) * d, 8.4 + (t.SUN[1] / long) * d];
        plan.filter((b) => b.top > y).forEach((b) => assert.ok(!t.insideTown([b], x, z), 'солнце закрыто домом'));
    }
});

test('Нью-Йорк: корабли проходят под мостом, люди ждут не на мостовой, буквы в клетках', () => {
    const t = mods.nyc;
    [0, 1, 2, 3].forEach((k) => {
        const geo = t.shipGeometry(k);
        geo.computeBoundingBox();
        assert.ok(geo.boundingBox.max.y + t.WATER < t.BRIDGE.deck - 1.4, `корабль ${k} заденет мост`);
    });
    t.YARDS.forEach(([x0, x1]) => assert.ok(x1 < t.CURB[0] || x0 > t.CURB[1], 'двор стоит на проезжей части'));
    t.BARRIERS.forEach(({ p: [x] }) => assert.ok(x < t.CURB[0] || x > t.CURB[1], 'стена перегородила машинам дорогу'));
    const seen = new Set();
    for (let s = 0; s < t.CYCLE_LONG * 2; s += 0.5) seen.add(t.signalAt(s).who);
    assert.deepEqual([...seen].sort(), [-1, 0, 1]);
    t.makeLanes(3).forEach((lane) => {
        let passed = false;
        for (let time = 0; time < 120; time += 0.1) {
            mods.city.driveLane(lane, 0.1, t.signalAt(time).who === 0, false);
            const order = [...lane.cars].sort((a, b) => b.s - a.s);
            order.slice(1).forEach((car, i) => assert.ok(order[i].s - car.s > (order[i].long + car.long) / 2 + 0.2, 'машины столкнулись'));
            passed ||= order.some((car) => car.s > lane.stop + 20);
        }
        assert.ok(passed, 'никто не проехал перекрёсток');
    });
    const { SHOPS, NEWS, ORDER, TICKER, LATIN, latinStrokes } = mods.latin;
    [...SHOPS, ...NEWS, ORDER].forEach((word) => {
        assert.ok([...word].every((k) => LATIN[k]), `«${word}»: нет буквы`);
        latinStrokes(word, 0, 0, 512, 96).flat().forEach(([x, y]) => assert.ok(x > 0 && x < 512 && y > 0 && y < 96, `«${word}» вылез за край`));
    });
    TICKER.forEach((text) => latinStrokes(text, 0, 0, 1024, 48, 0.62).flat().forEach(([x, y]) => assert.ok(x > 0 && x < 1024 && y > 0 && y < 48, `«${text}» вылез за край`)));
    const plan = t.planTown();
    [t.townGeometry(plan), t.trimGeometry(plan), t.bridgeGeometry(true), t.bridgeGeometry(false), t.quayGeometry(), t.garlandGeometry(), t.cartGeometry(), t.barrierGeometry(), t.wireGeometry(), t.buoyGeometry(), t.escapeGeometry(), t.planeTreeGeometry(1, false), t.tickerGeometry(), t.framesGeometry(t.planScreens(plan)), t.shopSignsGeometry(t.planShops(plan))]
        .forEach((geo, i) => sound(geo, `форма ${i}`));
});

test('Дубай: озеро, шоссе, метро и море свободны, фонтан и рекордсмен видны с террасы', () => {
    const t = mods.dubai;
    const plan = t.planCity();
    const free = (x, z, what) => assert.ok(!t.insideCity(plan, x, z), `${what}: дом стоит на ${Math.round(x)}, ${Math.round(z)}`);
    for (let a = 0; a < Math.PI * 2; a += 0.05) for (let k = 0.2; k <= 1.05; k += 0.17) {
        const r = k * t.lakeEdge(a);
        free(t.LAKE.x + Math.cos(a) * r * t.LAKE.a, t.LAKE.z + Math.sin(a) * r * t.LAKE.b, 'озеро');
    }
    for (let z = t.ROAD.from; z > -960; z -= 3) {
        [...t.ROAD.left, 130, 150, ...t.ROAD.right].forEach((x) => free(x, z, 'шоссе'));
        [-4, 0, 4].forEach((d) => free(t.METRO.x + d, z, 'эстакада'));
        free(t.coast(z) - 2, z, 'берег');
    }
    t.planJets(190).forEach(([x, z]) => assert.ok(t.lakeAt(x, z) < -2, 'струя бьёт с берега'));
    // С террасы: взгляд к воде и к верхней половине башни ничего не задевает
    const tops = plan.filter((b) => b.rings.length && !b.tower && !b.hidden).map((b) => [b, b.rings[b.rings.length - 1].y]);
    const clear = ([x, y, z], what) => {
        for (let s = 0.05; s < 0.98; s += 0.004) {
            const at = [0, 1, 2].map((k) => t.EYE[k] + ([x, y, z][k] - t.EYE[k]) * s);
            tops.filter(([, top]) => top > at[1]).forEach(([b]) => assert.ok(!t.insideCity([b], at[0], at[2]), `${what} закрыт домом у ${Math.round(at[0])}, ${Math.round(at[2])}`));
        }
    };
    [-60, -20, 20].forEach((x) => clear([x, t.GROUND, t.LAKE.z], 'фонтан'));
    [0.5, 0.75, 1].forEach((k) => clear([t.TOWER.x, t.GROUND + t.TOWER.h * k, t.TOWER.z], 'рекордсмен'));
});

test('Дубай: при равенстве башни уходят в землю, а новые дома встают вровень', () => {
    const t = mods.dubai;
    const plan = t.planCity().filter((b) => b.rings.length);
    const top = (b) => b.rings[b.rings.length - 1].y - t.GROUND;
    assert.ok(Math.max(...plan.map(top)) >= t.TOWER.h, 'рекордсмен ниже задуманного');
    plan.forEach((b) => assert.ok(top(b) + b.shift < 32, `после равенства торчит ${Math.round(top(b) + b.shift)} м`));
    const hidden = plan.filter((b) => b.hidden);
    assert.ok(hidden.length > 40, `новых домов ${hidden.length}`);
    hidden.forEach((b) => { assert.ok(top(b) <= 0, 'новый дом виден раньше времени'); assert.ok(top(b) + b.shift > 12); });
});

test('Дубай: машины едут, пальмы и люди не в воде, формы целы', () => {
    const t = mods.dubai;
    const plan = t.planCity();
    t.makeRoad(17).forEach((lane) => {
        const from = lane.cars.map((car) => [car, car.s]);
        for (let time = 0; time < 40; time += 0.1) {
            mods.city.driveLane(lane, 0.1, true, false);
            const order = [...lane.cars].sort((a, b) => b.s - a.s);
            order.slice(1).forEach((car, i) => assert.ok(order[i].s - car.s > (order[i].long + car.long) / 2 - 0.01, 'машины столкнулись'));
        }
        assert.ok(from.some(([car, s]) => car.s > s + 100) && lane.cars.length > 5, 'полоса стоит');
    });
    t.planPalms(plan).forEach(({ p: [x, , z] }) => assert.ok(t.lakeAt(x, z) > 0 && x > t.coast(z), 'пальма в воде'));
    t.planStrollers(260).forEach(({ p: [x, , z] }) => assert.ok(t.lakeAt(x, z) > 0, 'прохожий в воде'));
    const forms = {
        город: t.cityGeometry(plan), набережная: t.worksGeometry(), стрела: t.jibGeometry(), мачта: t.mastGeometry(), отель: t.sailGeometry(), поезд: t.metroGeometry(),
        терраса: t.terraceGeometry(), бассейн: t.deckGeometry(), земля: t.landGeometry(false), озеро: t.lakeGeometry(), пальма: mods.city.farPalmGeometry(), перила: t.railGlassGeometry(),
    };
    Object.entries(forms).forEach(([name, geo]) => (geo.index ? Object.entries(geo.attributes).forEach(([key, a]) => assert.ok(a.array.every(Number.isFinite), `${name}: NaN в ${key}`)) : sound(geo, name)));
    // Борта лодок ниже палубы: нормаль от середины наружу
    [0, 1].forEach((k) => {
        const { position: { array: p }, normal: { array: n } } = t.boatGeometry(k).attributes;
        let sides = 0;
        for (let i = 0; i < p.length; i += 9) {
            const [y, z] = [(p[i + 1] + p[i + 4] + p[i + 7]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3];
            if (y < 1.2 && Math.abs(z) > 0.8 && Math.abs(n[i + 2]) > 0.4) { sides += 1; assert.ok(n[i + 2] * z > 0, `лодка ${k}: борт смотрит внутрь`); }
        }
        assert.ok(sides > 8);
    });
    const solid = { ...Object.fromEntries([0, 1, 2, 3].map((k) => [`машина ${k}`, mods.city.farCarGeometry(k)])), яхта: t.boatGeometry(0), доу: t.boatGeometry(1), поезд: t.metroGeometry(), отель: t.sailGeometry() };
    Object.entries(solid).forEach(([name, geo]) => {
        geo.computeBoundingBox();
        const size = geo.boundingBox.max.clone().sub(geo.boundingBox.min);
        // У отеля в габарит входят мост и остров, поэтому доля мала; вывернутый даёт минус
        assert.ok(volume(geo) > size.x * size.y * size.z * 0.03, `${name}: вывернута наизнанку или пуста (${(volume(geo) / (size.x * size.y * size.z)).toFixed(3)})`);
    });
});

test('Каир: дома не стоят в Ниле, пирамиды и сфинкс видны с крыши', () => {
    const t = mods.cairo;
    const plan = t.planCity();
    const base = (b) => b.rings[0].y < t.GROUND + 1;
    plan.filter(base).forEach((b) => b.rings[0].pts.forEach(([x, z]) => assert.ok(t.riverAt(b.x + x, b.z + z) < 0, `дом в реке: ${Math.round(b.x)}, ${Math.round(b.z)}`)));
    plan.filter((b) => b.old).forEach((b) => assert.ok(b.z - b.b > t.ROAD.z + 3, 'дом на набережной'));
    // Взгляд с крыши: верхние две трети пирамид и голова сфинкса ничем не закрыты
    const half = (b) => Math.max(...b.rings.flatMap((r) => r.pts.map((p) => Math.hypot(...p))));
    const tops = plan.map((b) => [b, b.rings[b.rings.length - 1].y, half(b)]);
    const clear = (to, what) => {
        const from = t.EYE;
        const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
        tops.forEach(([b, top, r]) => {
            const s = ((b.x - from[0]) * dx + (b.z - from[2]) * dz) / (dx * dx + dz * dz);
            if (s <= 0 || s >= 1 || from[1] + (to[1] - from[1]) * s > top) return;
            assert.ok(Math.hypot(from[0] + dx * s - b.x, from[2] + dz * s - b.z) > r, `${what} закрыт домом у ${Math.round(b.x)}, ${Math.round(b.z)}`);
        });
    };
    t.PYRAMIDS.slice(0, 2).forEach((p, i) => [0.35, 0.6, 1].forEach((k) => clear([p.x, t.PLATEAU + p.h * k, p.z], `пирамида ${i}`)));
    clear([t.SPHINX.x, t.PLATEAU + 21, t.SPHINX.z + 14], 'сфинкс');
});

test('Каир: песок поднимается, засуха обнажает дно, фелюги и пальмы на своих местах', () => {
    const t = mods.cairo;
    t.PYRAMIDS.slice(0, 2).forEach((p) => { const sand = t.sandAt(p.x, p.z); assert.ok(sand > p.h * 0.5 && sand < p.h * 0.9, `песка у вершины ${Math.round(sand)} м`); });
    let [bare, wet] = [0, 0];
    for (let x = -200; x < 220; x += 7) for (let z = -230; z < -95; z += 7) {
        if (t.riverAt(x, z) <= 3) continue;
        const bed = t.GROUND + t.groundAt(x, z);
        assert.ok(bed < t.WATER, 'дно выше воды');
        if (bed > t.WATER - t.DROP) bare += 1; else wet += 1;
    }
    assert.ok(bare > wet * 0.5 && wet > 20, `после засухи суша ${bare}, вода ${wet}`);
    t.BOATS.forEach((b) => { for (let s = 0; s < 400; s += 2) { const [x, z] = t.boatAt(b, s); assert.ok(t.riverAt(x, z) > 5, `фелюга на берегу: ${Math.round(x)}, ${Math.round(z)}`); } });
    t.planPalms(t.planCity()).forEach(({ p: [x, , z] }) => assert.ok(t.riverAt(x, z) < 0, 'пальма в воде'));
});

test('Каир: знаки стелы внутри поля, формы целы и вывернуты наружу', () => {
    const [t, w] = [mods.cairo, mods.scripts];
    const lines = w.steleLines();
    lines.forEach(([, list]) => list.flat().forEach(([x, y]) => assert.ok(x > 40 && x < w.STELE_ART[0] - 40 && y > 30 && y < w.STELE_ART[1] - 20, `знак вышел за край: ${Math.round(x)}, ${Math.round(y)}`)));
    assert.equal(w.ARABIC.length, w.GREEK_WORDS.length);
    assert.equal(lines.length, 40 + w.ARABIC.length + w.GREEK_WORDS.join('').length);
    const plan = t.planCity();
    const forms = {
        город: t.cityGeometry(plan), крыши: t.roofsGeometry(plan, false), пирамиды: t.pyramidsGeometry(), сфинкс: t.sphinxGeometry(), башня: t.latticeGeometry(), пол: t.deckGeometry(), терраса: t.terraceGeometry(),
        книги: t.loreGeometry(), костёр: t.pyreGeometry(), стела: t.steleGeometry(), танцор: t.dancerGeometry(), юбка: t.skirtGeometry(false), фелюга: t.feluccaGeometry(),
    };
    Object.entries(forms).forEach(([name, geo]) => sound(geo, name));
    Object.values(t.landGeometry(false).attributes).forEach((a) => assert.ok(a.array.every(Number.isFinite), 'земля: NaN'));
    ['город', 'пирамиды', 'сфинкс', 'башня', 'стела', 'танцор', 'костёр'].forEach((name) => assert.ok(volume(forms[name]) > 0.005, `${name}: вывернута наизнанку`));
});

test('Мумбаи: пути, труба и берег свободны, площадь открыта взгляду', () => {
    const t = mods.mumbai;
    const plan = t.planCity();
    const corners = (b) => b.rings[0].pts.map(([x, z]) => [b.x + x, b.z + z]);
    const pipe = (x, z) => { const [[ax, az], [bx, bz]] = [t.PIPE.a, t.PIPE.b]; const [dx, dz] = [bx - ax, bz - az]; const k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * k, z - az - dz * k); };
    plan.forEach((b) => corners(b).forEach(([x, z]) => {
        const where = `${Math.round(x)}, ${Math.round(z)}`;
        assert.ok(z > t.RAIL.z0 || z < t.RAIL.z1, `дом на путях: ${where}`);
        if (!b.near) assert.ok(pipe(x, z) > 1.25 + t.PIPE.r, `дом на трубе: ${where}`);
        if (!b.near && !b.tower) assert.ok(t.seaAt(x, z) < 0, `дом в бухте: ${where}`);
    }));
    // На площади перед камерой ни одного дома: крайние фасады стоят по бокам
    plan.filter((b) => b.near).forEach((b) => corners(b).forEach(([x, z]) => assert.ok(z < 9 && Math.abs(x) > 12, `дом на площади: ${Math.round(x)}, ${Math.round(z)}`)));
    assert.ok(plan.filter((b) => b.hut).length > 900, 'трущобы поредели');
    // Танцоры на площадке: перед стеной, не на проезжей части и не в толпе у касс
    t.DANCERS.forEach(({ x, z }) => assert.ok(z > t.WALL.z + 2 && z < t.ROADS[0].z - 3 && x > 1 && x < 12, `танцор ушёл: ${x}, ${z}`));
});

test('Мумбаи: солидарность опускает башни и крыши, поднимает кварталы', () => {
    const t = mods.mumbai;
    const plan = t.planCity();
    const top = (b) => b.rings[b.rings.length - 1].y;
    const towers = plan.filter((b) => b.tower);
    assert.ok(towers.filter((b) => top(b) > t.CLOUD + 34).length > 12, 'башни не достают до туч');
    const tall = (list) => Math.max(...list.map((b) => top(b) + b.shift));
    assert.ok(tall(towers) < t.CLOUD + 12, `после перемен башни всё ещё ${Math.round(tall(towers))} м`);
    plan.filter((b) => b.hut || b.sheet).forEach((b) => assert.ok(top(b) + b.shift < t.groundAt(b.x, b.z) + 0.2, 'лачуга не ушла под землю'));
    const homes = plan.filter((b) => b.home);
    assert.ok(homes.length > 120, `новых домов ${homes.length}`);
    homes.forEach((b) => {
        assert.ok(top(b) < t.groundAt(b.x, b.z) - 1, 'новый дом виден раньше срока');
        const base = b.rings[0].y + b.shift;
        assert.ok(Math.abs(base - t.groundAt(b.x, b.z)) < 0.6, `новый дом висит: ${base.toFixed(1)}`);
    });
});

test('Мумбаи: вывески помещаются в свои места, буквы под чертой', () => {
    const { posters, hindi } = mods;
    const cells = Object.entries(posters.CELLS);
    cells.forEach(([name, [x, y, w, h]], i) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= posters.BOARDS[0] && y + h <= posters.BOARDS[1], `${name} за краем холста`);
        cells.slice(i + 1).forEach(([other, [a, b, c, d]]) => assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, `${name} налезает на ${other}`));
        const [u0, v0, u1, v1] = posters.cellOf(name);
        assert.ok(u0 >= 0 && u1 <= 1 && v0 >= 0 && v1 <= 1 && u0 < u1 && v0 < v1, `${name}: место на текстуре`);
    });
    ['सपना', 'सावन', 'चाय', 'मुंबई', 'दवाखाना'].forEach((word) => {
        const lines = hindi.hindiStrokes(word, 0, 0, 600, 200, 0.6);
        lines.flat().forEach(([x, y]) => assert.ok(x > 0 && x < 600 && y > 0 && y < 200, `${word}: ${x.toFixed(0)}, ${y.toFixed(0)}`));
        assert.equal(lines[0][0][1], lines[0][1][1], `${word}: черта над словом не ровная`);
    });
});

test('Мумбаи: формы целы и вывернуты наружу', () => {
    const t = mods.mumbai;
    const plan = t.planCity();
    const forms = {
        город: t.cityGeometry(plan), крыши: t.roofsGeometry(plan, false), труба: t.pipesGeometry(), пути: t.railGeometry(), кинотеатр: t.cinemaGeometry(), поликлиника: t.clinicGeometry(), площадь: t.squareGeometry(), съёмка: t.crewGeometry(),
        лучи: t.beamsGeometry(), скорая: t.ambulanceGeometry(), палатки: t.wardGeometry(), мост: t.bridgeGeometry(false), вывески: t.boardsGeometry(), вагон: t.trainGeometry(false), голова: t.trainGeometry(true), висят: t.hangersGeometry(false),
        танцовщица: t.dancerGeometry(true, true), танцор: t.dancerGeometry(false, true), зебу: t.cowGeometry(false), лежит: t.cowGeometry(true), баньян: t.banyanGeometry(1, false),
        ...Object.fromEntries([0, 1, 2, 3].map((k) => [`машина ${k}`, t.rideGeometry(k)])),
    };
    Object.entries(forms).forEach(([name, geo]) => sound(geo, name));
    Object.values(t.landGeometry(false).attributes).forEach((a) => assert.ok(a.array.every(Number.isFinite), 'земля: NaN'));
    ['город', 'труба', 'кинотеатр', 'поликлиника', 'скорая', 'вагон', 'голова', 'висят', 'танцовщица', 'танцор', 'зебу', 'машина 0', 'машина 1', 'машина 2', 'машина 3'].forEach((name) => assert.ok(volume(forms[name]) > 0.005, `${name}: вывернута наизнанку`));
    [...t.planForest(), ...t.planGardens(plan)].forEach(({ p }) => assert.ok(p.every(Number.isFinite) && t.seaAt(p[0], p[2]) < 0, 'дерево в воде'));
});

test('Шэньчжэнь: петля платформ замкнута и не задевает краны, цех и диспетчерскую', () => {
    const t = mods.shenzhen;
    let last = t.loopAt(0);
    const steps = 900;
    for (let i = 1; i <= steps; i += 1) {
        const at = t.loopAt((i / steps) * t.loopLength);
        assert.ok(Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.6, `скачок на ${i}`);
        // Нос смотрит туда, куда платформа едет
        const [dx, dz] = [at[0] - last[0], at[1] - last[1]];
        assert.ok(-Math.sin(at[2]) * dx - Math.cos(at[2]) * dz > 0, `едет боком на ${i}`);
        t.RAILS.forEach((x) => assert.ok(Math.abs(at[0] - x) > 2, `задевает ногу крана: ${at[0].toFixed(1)}`));
        assert.ok(at[0] < t.QUAY.x - 4 && at[0] > t.BOOTH.x + 2.4 + 1.4, `сошла с дороги: ${at[0].toFixed(1)}`);
        last = at;
    }
    assert.ok(Math.hypot(last[0] - t.loopAt(0)[0], last[1] - t.loopAt(0)[1]) < 1e-6, 'петля не замкнута');
});

test('Шэньчжэнь: порт на суше, судно, лодки и отмель на воде', () => {
    const t = mods.shenzhen;
    const plan = t.planCity();
    plan.forEach((b) => b.rings[0].pts.forEach(([x, z]) => assert.ok(t.seaAt(b.x + x, b.z + z) < 0, `дом в воде: ${Math.round(b.x)}, ${Math.round(b.z)}`)));
    [...t.CHIMNEYS, ...t.FLOODS].forEach(([x, z]) => assert.ok(t.seaAt(x, z) < 0, `в воде: ${x}, ${z}`));
    t.planYard().forEach(({ p }) => assert.ok(t.seaAt(p[0], p[2]) < -4 && p[1] >= 0, 'контейнер у самой воды'));
    // Борт не касается стенки причала ни в одном месте
    for (let z = t.SHIP.stern; z <= t.SHIP.bow; z += 2) assert.ok(t.SHIP.x - Math.max(...t.hullAt(z)) > t.QUAY.x + 0.5, `судно в причале: z ${z}`);
    t.BOATS.forEach(({ x, z, late }) => { assert.ok(t.seaAt(x, z) > 3, `лодка на суше: ${x}, ${z}`); if (!late) assert.ok(z > t.SHIP.bow + 6, 'рыбак под судном'); });
    t.ROADSTEAD.forEach(({ p }) => assert.ok(t.seaAt(p[0], p[2]) > 20, `рейд на суше: ${p[0]}, ${p[2]}`));
    assert.ok(t.BANK.x - t.BANK.a * 1.24 > t.QUAY.x, 'отмель залезла на причал');
    // Кран достаёт до дальнего ряда контейнеров и ставит груз на свою полосу
    assert.ok(t.CRANE.hinge + t.CRANE.reach > t.SHIP.x + 8 && t.CRANE.drop > t.RAILS[1] && t.CRANE.drop < t.RAILS[0]);
});

test('Шэньчжэнь: роботы стоят у своих линий, в цехе и не друг в друге', () => {
    const t = mods.shenzhen;
    const { half, deep } = t.HALL;
    t.ROBOTS.forEach(({ a, b, line }, i) => {
        assert.ok(Math.abs(a) < half - 1 && Math.abs(b) < deep, `робот ${i} за стеной`);
        const gap = Math.abs(b - t.LINES[line].b);
        assert.ok(gap > 0.9 && gap < t.ARM.fore + t.ARM.upper + 0.4, `робот ${i} не достаёт до линии: ${gap.toFixed(2)}`);
        t.ROBOTS.slice(i + 1).forEach((o, k) => assert.ok(Math.hypot(o.a - a, o.b - b) > 0.8, `роботы ${i} и ${i + 1 + k} слиплись`));
    });
});

test('Шэньчжэнь: рой собирает три фигуры одним числом дронов', () => {
    const t = mods.shenzhen;
    const figures = t.showFigures(420);
    assert.equal(figures.length, 3);
    figures.forEach((pts, k) => {
        assert.equal(pts.length, 420);
        pts.forEach((p) => assert.ok(p.length === 3 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.05), `фигура ${k}: ${p}`));
    });
    // Птица расправила крылья на всю ширину, у слова две половины
    const xs = figures[0].map(([x]) => x);
    assert.ok(Math.max(...xs) > 0.9 && Math.min(...xs) < -0.9, 'крылья сложены');
    assert.ok(figures[1].some(([x]) => x < -0.3) && figures[1].some(([x]) => x > 0.3), 'слово не поместилось');
});

test('Шэньчжэнь: надписи помещаются в свои места, иероглифы все на месте', () => {
    const { signs, han } = mods;
    const cells = Object.entries(signs.CELLS);
    cells.forEach(([name, [x, y, w, h]], i) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= signs.SIGNS[0] && y + h <= signs.SIGNS[1], `${name} за краем холста`);
        cells.slice(i + 1).forEach(([other, [a, b, c, d]]) => assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, `${name} налезает на ${other}`));
    });
    [...signs.SLOGAN.replace(' ', ''), ...'深圳制造鹏城无信号'].forEach((sign) => {
        assert.ok(han.HANZI[sign], `нет знака ${sign}`);
        han.hanziStrokes(sign, 0, 0, 100, 100).flat().forEach(([x, y]) => assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, `${sign} за клеткой`));
    });
});

test('Шэньчжэнь: формы целы и вывернуты наружу', () => {
    const t = mods.shenzhen;
    const forms = {
        город: t.cityGeometry(t.planCity()), причал: t.quayGeometry(), отмель: t.bankGeometry(), станция: t.powerGeometry(), кран: t.craneGeometry(), стрела: t.boomGeometry(), каретка: t.trolleyGeometry(), захват: t.spreaderGeometry(), козловой: t.gantryGeometry(),
        контейнер: t.containerGeometry(), судно: t.shipGeometry(), буксир: t.tugGeometry(), рейд: t.farShipGeometry(), цех: t.hallGeometry(), робот: t.robotGeometry(), телевизор: t.tvGeometry(), доска: t.noticeGeometry(), вещи: t.propsGeometry(),
        платформа: t.agvGeometry(), тягач: t.truckGeometry(), тележка: t.amrGeometry(), тачка: t.cartGeometry(), сампан: t.sampanGeometry(), дрон: t.droneGeometry(), ветряк: t.turbineGeometry(), лопасти: t.bladesGeometry(), крыша: t.solarGeometry(), мангр: t.mangroveGeometry(1, false),
    };
    Object.entries(forms).forEach(([name, geo]) => sound(geo, name));
    [t.landGeometry(false), t.signsGeometry(), t.noticeBoardGeometry()].forEach((geo) => Object.values(geo.attributes).forEach((a) => assert.ok(a.array.every(Number.isFinite), 'NaN')));
    ['город', 'станция', 'каретка', 'захват', 'контейнер', 'судно', 'буксир', 'рейд', 'робот', 'телевизор', 'платформа', 'тягач', 'тележка', 'тачка', 'дрон', 'ветряк', 'лопасти'].forEach((name) => assert.ok(volume(forms[name]) > 0.005, `${name}: вывернута наизнанку`));
});

test('Амстердам: координаты канала обратимы, вода и суша на своих местах', () => {
    const t = mods.amsterdam;
    for (let s = -60; s < 330; s += 7) {
        for (let off = -140; off < 190; off += 11) {
            const p = t.at(s, off);
            const [a, b] = t.canalAt(p.x, p.z);
            assert.ok(Math.abs(a - s) < 1e-6 && Math.abs(b - off) < 1e-6, `${s}, ${off} → ${a}, ${b}`);
        }
    }
    // Дома стоят на суше целиком, вместе с задней стеной
    t.planHouses().forEach((h) => [0, h.depth].forEach((d) => {
        const [x, , z] = mods.city.toWorld(h, [0, 0, -d]);
        const [, off] = t.canalAt(x, z);
        assert.ok(!t.inCanal(off), `дом в канале: ${Math.round(h.s)}, ${off.toFixed(1)} (${d})`);
    }));
    [...t.BARGES, ...t.MOORED].forEach(({ s, off }) => assert.ok(Math.abs(off) + 2 < t.HALF, `лодка на набережной: ${s}`));
    t.planElms().forEach(({ p }) => { const [, off] = t.canalAt(p[0], p[2]); assert.ok(!t.inCanal(off), `вяз в воде: ${off.toFixed(1)}`); });
    t.STALLS.forEach(({ x, z }) => { const [, off] = t.canalAt(x, z); assert.ok(off > t.HALF + 1 && off < t.FRONT - 3, 'лоток в воде или в стене'); });
});

test('Амстердам: дамба выше моря, море выше улиц, паводок — до вторых этажей', () => {
    const { DIKE, WATER, groundAt, at, SAILS, planHerd, MILLS } = mods.amsterdam;
    assert.ok(DIKE.h > WATER.sea + 1.5, 'море переливается через дамбу');
    assert.ok(WATER.sea > WATER.flood && WATER.flood > 3.35, 'вода не достала до второго этажа');
    assert.ok(DIKE.low < 0, 'польдер не ниже города');
    for (let s = -20; s < 280; s += 20) {
        const y = (off) => { const p = at(s, off); return groundAt(p.x, p.z); };
        assert.equal(y(40), 0);
        assert.ok(Math.abs(y((DIKE.top[0] + DIKE.top[1]) / 2) - DIKE.h) < 1e-6, 'гребень просел');
        assert.ok(y(150) < -1.5 && y(DIKE.sea + 5) < WATER.sea, 'за дамбой нет воды');
    }
    const offOf = (x, z) => mods.amsterdam.canalAt(x, z)[1];
    SAILS.forEach(({ p }) => assert.ok(offOf(p[0], p[2]) > DIKE.sea, 'парусник на дамбе'));
    MILLS.forEach(({ x, z }) => assert.ok(offOf(x, z) > DIKE.town && offOf(x, z) < DIKE.toe, 'мельница не в польдере'));
    planHerd().forEach(({ p }) => assert.ok(offOf(p[0], p[2]) > DIKE.town && offOf(p[0], p[2]) < DIKE.top[0], 'корова ушла из польдера'));
});

test('Амстердам: велосипеды и машины едут по дороге, не сквозь дома, мост и воду', () => {
    const t = mods.amsterdam;
    t.LANES.forEach((lane, k) => {
        let last = t.laneAt(lane, 0);
        for (let u = 0.5; u <= lane.long; u += 0.5) {
            const p = t.laneAt(lane, u);
            assert.ok(p.every(Number.isFinite), `полоса ${k}: пусто на ${u}`);
            assert.ok(Math.hypot(p[0] - last[0], p[2] - last[2]) < 0.75, `полоса ${k}: скачок на ${u}`);
            const [, off] = t.canalAt(p[0], p[2]);
            if (!lane.bridge) assert.ok(Math.abs(off) > t.HALF + 1 && Math.abs(off) < t.FRONT - 1.5, `полоса ${k}: сошла с набережной, ${off.toFixed(1)}`);
            else assert.ok(Math.abs(p[2] - t.BRIDGE.z) < t.BRIDGE.half - 1 && p[1] >= t.deckAt(p[0]), 'проехали сквозь мост');
            last = p;
        }
    });
    // Под мостом проходит катер: 2,4 м над водой и ещё полметра
    assert.ok(t.deckAt(0) - t.WATER.usual > 2.9, 'мост ниже катера');
    [false, true].forEach((low) => {
        const { parked, lanes } = t.planCars(low);
        assert.ok(parked.length > 90 && lanes.every((l) => l.cars.length > 12), 'пробки не получилось');
    });
});

test('Амстердам: вывески не налезают друг на друга, у каждой лавки своя', () => {
    const { canalSigns, amsterdam } = mods;
    const cells = Object.entries(canalSigns.CELLS);
    cells.forEach(([name, [x, y, w, h]], i) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= canalSigns.SIGNS[0] && y + h <= canalSigns.SIGNS[1], `${name} за краем холста`);
        cells.slice(i + 1).forEach(([other, [a, b, c, d]]) => assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, `${name} налезает на ${other}`));
    });
    const shops = amsterdam.planHouses().filter((h) => h.shop);
    assert.ok(shops.length >= 8, `лавок ${shops.length}`);
    shops.forEach((h) => assert.ok(canalSigns.CELLS[h.shop], `нет вывески ${h.shop}`));
    ['banner', 'quack', 'flat'].forEach((name) => assert.ok(canalSigns.CELLS[name], `нет полотнища ${name}`));
});

test('Амстердам: формы целы и вывернуты наружу', () => {
    const t = mods.amsterdam;
    const plan = t.planHouses();
    const forms = {
        дома: t.housesGeometry(plan, true), 'дома вдали': t.housesGeometry(plan, false), крыльца: t.porchGeometry(plan), дворцы: t.stoneGeometry(), глобус: t.globeGeometry(), черепаха: t.turtleGeometry(), правосудие: t.justiceGeometry(), весы: t.scalesGeometry(),
        башня: t.towerGeometry(), стенка: t.wallsGeometry(), мост: t.bridgeGeometry(), 'мост разводной': t.drawbridgeGeometry(), вещи: t.propsGeometry(), лоток: t.stallGeometry(), мельница: t.millGeometry(), крылья: t.sailsGeometry(), корова: t.cowGeometry(), парусник: t.sailboatGeometry(), галеон: t.galleonGeometry(),
        ...Object.fromEntries([0, 1, 2].flatMap((k) => [[`плавучий дом ${k}`, t.houseboatGeometry(k)], [`обломок ${k}`, t.flotsamGeometry(k)]])),
        катер: t.cruiserGeometry(), шлюпка: t.sloopGeometry(), баржа: t.bargeGeometry(true), 'баржа вдали': t.bargeGeometry(false), спасатели: t.dinghyGeometry(), лебедь: t.swanGeometry(), вертолёт: t.copterGeometry(), винт: t.rotorGeometry(),
        велосипед: t.bikeGeometry(true), велосипедист: t.cyclistGeometry(true), 'велосипед вдали': t.bikeGeometry(false, true), 'велосипедист вдали': t.farCyclistGeometry(), вяз: t.elmGeometry(1, true), 'вяз вдали': t.elmGeometry(1, false), 'вяз у горизонта': t.elmGeometry(5, false, 110), шлагбаум: t.blockGeometry(), патруль: t.patrolGeometry(), подмостки: t.quackGeometry(), костёр: t.pyreGeometry(),
    };
    Object.entries(forms).forEach(([name, geo]) => sound(geo, name));
    const faces = (geo) => geo.attributes.position.count / 3;
    assert.ok(faces(forms['велосипедист вдали']) * 2 < faces(forms.велосипедист) && faces(forms['вяз у горизонта']) * 2 < faces(forms['вяз вдали']), 'дальние формы не облегчены');
    [t.groundGeometry(false), t.dikeGeometry(0), t.dikeGeometry(1), t.seaGeometry(), t.breachGeometry(), t.fillGeometry(), t.signsGeometry(plan), t.bannerGeometry(), t.quackSignGeometry()].forEach((geo) => Object.values(geo.attributes).forEach((a) => assert.ok(a.array.every(Number.isFinite), 'NaN')));
    ['дома', 'глобус', 'черепаха', 'правосудие', 'башня', 'мельница', 'корова', 'плавучий дом 0', 'плавучий дом 1', 'плавучий дом 2', 'обломок 0', 'обломок 2', 'катер', 'шлюпка', 'баржа', 'спасатели', 'лебедь', 'вертолёт', 'патруль'].forEach((name) => assert.ok(volume(forms[name]) > 0.005, `${name}: вывернута наизнанку`));
});

test('Панорама неба: одна погода на все полосы, пока она рисуется', async () => {
    const { freeze, refresh } = await vite.ssrLoadModule('/src/lib/snapshot.js');
    const { Color, Vector3, Texture } = mods.three;
    const noise = new Texture();
    const scene = { uSun: { value: new Color(1, 1, 1) }, uDir: { value: new Vector3(0, 1, 0) }, uCover: { value: 0.5 }, uNoise: { value: noise } };
    const own = freeze(scene);
    scene.uSun.value.setRGB(0.1, 0.1, 0.1);
    scene.uCover.value = 0.9;
    assert.equal(own.uSun.value.r, 1, 'цвет поменялся посреди панорамы');
    assert.equal(own.uCover.value, 0.5);
    assert.equal(own.uNoise.value, noise, 'текстуру копировать нельзя');
    refresh(own, scene);
    assert.ok(Math.abs(own.uSun.value.r - 0.1) < 1e-6 && own.uCover.value === 0.9 && own.uSun.value !== scene.uSun.value);
});

// ─── Тело ───────────────────────────────────────────────────────────────────

const lib = (name) => vite.ssrLoadModule(`/src/${name}.js`);
const model = (name) => { const b = readFileSync(new URL(`../public/models/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
/** Рамка вокруг вершин: [от, до] по трём осям. */
const boundsOf = (p) => [0, 1, 2].map((c) => { let lo = Infinity; let hi = -Infinity; for (let i = c; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; });
const near = (value, goal, gap, name) => assert.ok(Math.abs(value - goal) < gap, `${name}: ${value.toFixed(2)} вместо ${goal}`);
/** Объём сетки с индексами: положительный, когда грани смотрят наружу. */
const bulk = ({ position: p, index }) => {
    let sum = 0;
    for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
        sum += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    return sum / 6;
};
const intact = (mesh, name) => {
    const n = mesh.position.length / 3;
    assert.ok(n > 0 && mesh.index.length > 0, `${name}: пусто`);
    Object.entries(mesh).forEach(([key, a]) => assert.ok(a.every(Number.isFinite), `${name}: NaN в ${key}`));
    assert.ok(mesh.index.every((i) => i < n), `${name}: индекс за концом`);
};

test('Тело: фигура стоит на полу, смотрит на зрителя, мышцы не вылезают из кожи', async () => {
    const { buildHuman, buildMuscles } = await lib('lib/humanMesh');
    const { body, shorts, lashes, eye } = buildHuman(model('human.bin'), 0);
    [['кожа', body], ['шорты', shorts], ['ресницы', lashes]].forEach(([name, mesh]) => intact(mesh, name));
    const [x, y, z] = boundsOf(body.position);
    near(y[0], -3.72, 0.03, 'подошвы'); near(y[1], 3.84, 0.03, 'макушка');
    near(x[0] + x[1], 0, 0.05, 'симметрия');
    // Нос и носки ног — впереди: спереди фигура дальше от оси, чем сзади
    assert.ok(z[1] > 0.4 && eye.at[2] > 0.2 && eye.at[0] > 0, 'фигура стоит спиной');
    assert.ok(bulk(body) > 1, 'кожа вывернута');

    const heights = new Uint8Array(model('muscles.bin'));
    const muscle = buildMuscles(model('human.bin'), heights, 0);
    intact(muscle, 'мышцы');
    assert.equal(muscle.position.length, body.position.length, 'мышцы и кожа из разных сеток');
    let out = 0;
    for (let i = 0; i < body.position.length; i += 3) {
        let d = 0;
        for (let c = 0; c < 3; c += 1) d += (muscle.position[i + c] - body.position[i + c]) * body.normal[i + c];
        out = Math.max(out, d);
    }
    assert.ok(out < 1e-6, `мышца торчит из кожи на ${out.toFixed(3)}`);
    assert.ok(bulk(muscle) < bulk(body), 'без кожи фигура стала толще');
});

test('Тело: в скелете все кости, парные отражены гранями наружу', async () => {
    const { readSolids } = await lib('lib/solids');
    const { mergeParts } = await lib('lib/mergeParts');
    const { MARKS } = await lib('data/skeletonMarks');
    const parts = readSolids(model('skeleton.bin'));
    const count = (test) => parts.filter(test).reduce((s, p) => s + (p.mirror ? 2 : 1), 0);
    const bones = count((p) => p.kind === 'bone');
    // Рядом с целой голенью лежат обломки левой: четыре лишних куска
    assert.equal(bones - 4, 178, 'отдельных костей');
    assert.equal(count((p) => p.name.startsWith('vertebra')), 24, 'позвонков');
    assert.equal(count((p) => p.name.startsWith('rib')), 24, 'рёбер');
    assert.equal(count((p) => p.kind === 'tooth'), 28, 'зубов');
    parts.forEach((p) => {
        const right = mergeParts([p], { skip: (_, side) => side < 0 });
        intact(right, p.name);
        assert.ok(bulk(right) > 0, `${p.name}: вывернута`);
        if (p.mirror) assert.ok(bulk(mergeParts([p], { skip: (_, side) => side > 0 })) > 0, `${p.name}: отражение вывернуто`);
    });
    // Отломок голени начинается у линии перелома
    const shin = mergeParts(parts.filter((p) => p.shin || / lower$/.test(p.name)), { skip: (_, side) => side < 0 });
    near(boundsOf(shin.position)[1][1], MARKS.cutY, 0.12, 'линия перелома');
    assert.ok(boundsOf(shin.position)[0][0] > 0, 'отломок — часть левой ноги');
});

test('Тело: органы лежат на своих сторонах и из известных тканей', async () => {
    const { readSolids } = await lib('lib/solids');
    const { PARTS, TISSUES } = await lib('data/tissues');
    const parts = readSolids(model('organs.bin'));
    const middle = (name) => { const [x] = boundsOf(parts.find((p) => p.name === name).position); return (x[0] + x[1]) / 2; };
    parts.forEach((p) => {
        assert.ok(TISSUES[p.tissue], `${p.name}: ткани ${p.tissue} нет в таблице`);
        assert.ok(PARTS.includes(p.part), `${p.name}: части ${p.part} нет`);
        intact({ position: p.position, normal: p.normal, sky: p.sky, index: p.index }, p.name);
    });
    // Левая сторона тела — +X
    assert.ok(middle('liver') < -0.1 && middle('spleen') > 0.2 && middle('stomach') > 0.05, 'печень справа, селезёнка и желудок слева');
});

test('Тело: нервы и сосуды непрерывны, импульс не прыгает назад', async () => {
    const { readThreads, tubes } = await lib('lib/threads');
    const file = JSON.parse(readFileSync(new URL('../public/models/threads.json', import.meta.url), 'utf8'));
    ['nerve', 'artery', 'vein'].forEach((kind) => {
        const paths = readThreads(file[kind]);
        assert.ok(paths.length > 100, `${kind}: ветвей мало`);
        paths.forEach((p) => { for (let i = 3; i < p.points.length; i += 3) assert.ok(Math.hypot(p.points[i] - p.points[i - 3], p.points[i + 1] - p.points[i - 2], p.points[i + 2] - p.points[i - 1]) < 0.4, `${kind}: разрыв`); });
        const mesh = tubes(paths);
        intact(mesh, kind);
        assert.ok(mesh.tag.some((t) => t > 0) && mesh.tag.some((t) => t < 0), `${kind}: одна сторона тела`);
        const [, y] = boundsOf(mesh.position);
        assert.ok(y[0] > -3.75 && y[1] < 3.9, `${kind}: вышли за фигуру`);
    });
});

test('Тело: подписи меток стоят вне фигуры', () => {
    mods.body.BODY_LAYERS.forEach((layer) => layer.factors.forEach(({ id, pos: [x, y] }) => {
        if (x === 0) return;
        // Руки доходят до 1.25 на высоте кистей и плеч, ноги — до 0.75, голова — до 0.35
        const edge = y > 2.75 ? 0.45 : (y > -0.6 ? 1.3 : 0.8);
        assert.ok(Math.abs(x) >= edge, `${id}: метка на теле`);
        assert.ok(y < 3.9 && y > -3.7, `${id}: метка за кадром`);
    }));
});

test('Тело: прыжок на слой человека несёт с собой подуровень', () => {
    const { useStore } = mods.store;
    const { STAGE } = mods.stages;
    useStore.setState({ stage: STAGE.CELL, bodyLayer: 0, shift: null, location: null, approachingEarth: false });
    useStore.getState().jumpTo(STAGE.HUMAN, { bodyLayer: 4 });
    useStore.getState().commitShift();
    const { stage, bodyLayer } = useStore.getState();
    assert.deepEqual([stage, bodyLayer], [STAGE.HUMAN, 4]);
    useStore.setState({ shift: null, bodyLayer: 0 });
});

test('Клетка: в модели все части, грани целы и вывернуты наружу', async () => {
    const { readSolids } = await lib('lib/solids');
    const { KINDS } = await lib('lib/cellAssets');
    const { MITO, SHEATHS } = await lib('data/cellPlan');
    const parts = readSolids(model('cell.bin'));
    const kinds = new Set(parts.map((p) => p.kind));
    KINDS.forEach((k) => assert.ok(kinds.has(k), `нет ткани ${k}`));
    kinds.forEach((k) => assert.ok(KINDS.includes(k) || k === 'tool' || k === 'distant', `неизвестная ткань ${k}`));
    assert.equal(parts.filter((p) => p.kind === 'mito').length, MITO.length, 'митохондрий');
    assert.equal(parts.filter((p) => p.kind === 'myelin').length, SHEATHS.length, 'муфт миелина');
    ['big', 'small', 'channel', 'receptor', 'clamp', 'motor'].forEach((n) => assert.ok(parts.some((p) => p.kind === 'tool' && p.name === n), `нет детали ${n}`));
    parts.forEach((p) => {
        intact({ position: p.position, normal: p.normal, index: p.index }, p.name);
        assert.ok(bulk(p) > 0, `${p.name}: вывернута`);
        ['sky', 'paint', 'run'].forEach((k) => { if (p[k]) assert.ok(p[k].every((v) => v >= 0 && v <= 1), `${p.name}: ${k} вне 0…1`); });
    });
    // Координаты лежат в 16 битах: выход за предел складывал модель пополам
    const [x, y, z] = boundsOf(parts.find((p) => p.name === 'neighbour').position);
    assert.ok(Math.max(...[...x, ...y, ...z].map(Math.abs)) < 16.4, 'модель вышла за сетку упаковки');
});

test('Клетка: импульс доходит до соседа, а каждая поломка обрывает его в своём месте', async () => {
    const { PERIOD, RELEASE, pulseAt } = await lib('lib/cellPulse');
    const walk = (faults) => Array.from({ length: 720 }, (_, i) => ({ t: (i / 720) * PERIOD, ...pulseAt((i / 720) * PERIOD, faults) }));
    const reach = (faults, power = 0.2) => Math.max(...walk(faults).filter((s) => s.power > power).map((s) => s.run));
    const well = walk({}).filter((s) => s.run > -1);
    well.forEach((s, i) => { if (i) assert.ok(s.run >= well[i - 1].run, `на ${s.t.toFixed(2)} с импульс пошёл назад`); });
    assert.ok(reach({}) >= 1, 'импульс не дошёл до конца соседа');
    assert.ok(reach({ bare: true }) < 0.5, 'без миелина импульс не должен дойти до пуговки');
    const torn = reach({ torn: true });
    assert.ok(torn > 0.6 && torn < 0.66, `при разрыве импульс гаснет в щели, а дошёл до ${torn}`);
    // Медиатор выходит, когда импульс уже в пуговке, и раньше ответа соседа
    const at = pulseAt(RELEASE + 0.01);
    assert.ok(at.release > 0 && at.run > 0.57 && at.run < 0.66, `выброс, когда импульс на ${at.run}`);
    assert.ok(walk({ bare: true }).every((s) => s.release < 0), 'без импульса пузырьки не открываются');
    near(pulseAt(PERIOD * 3 + 1).run, pulseAt(1).run, 1e-9, 'круг повторяется');
});

test('Клетка: внутренности не проходят друг сквозь друга и сквозь мембрану', async () => {
    const { BOUTON, CLEFT, GOLGI, MITO, SOMA, NUCLEUS, DNA, curve, tubules, vesicles } = await lib('data/cellPlan');
    const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    MITO.slice(0, -1).forEach((m, i) => {
        const deep = Math.hypot(...m.c.map((v, k) => (v - SOMA.c[k]) / (SOMA.r[k] - SOMA.wall)));
        assert.ok(deep < 1, `митохондрия ${i} снаружи`);
        assert.ok(span(m.c, NUCLEUS.c) > NUCLEUS.r + m.r, `митохондрия ${i} в ядре`);
    });
    tubules().forEach((line, i) => line.slice(1, -1).forEach((p) => {
        assert.ok(span(p, GOLGI.c) > 0.62, `трубочка ${i} сквозь аппарат Гольджи`);
        MITO.slice(0, -1).forEach((m, k) => {
            const l = Math.hypot(...m.a); const d = p.map((v, c) => v - m.c[c]);
            const s = Math.max(-0.5, Math.min(0.5, d.reduce((sum, v, c) => sum + (v * m.a[c]) / l, 0) / m.l));
            const away = Math.hypot(...d.map((v, c) => v - (m.a[c] / l) * s * m.l));
            assert.ok(away > m.r * 0.45, `трубочка ${i} сквозь митохондрию ${k}`);
        });
    }));
    // Пузырьки — внутри пуговки, не друг в друге, причаленные — у самой щели
    const { docked, pool } = vesicles(); const all = [...docked, ...pool];
    assert.equal(docked.length, 13); assert.ok(pool.length > 60, `пузырьков в запасе ${pool.length}`);
    pool.forEach((p) => assert.ok(Math.hypot(...p.map((v, k) => (v - BOUTON.c[k]) / BOUTON.r[k])) < 1, 'пузырёк снаружи'));
    docked.forEach((p) => assert.ok(p[0] > CLEFT.pre && p[0] < CLEFT.pre + 0.3, 'пузырёк не причален'));
    all.forEach((p, i) => all.forEach((q, j) => { if (i < j) assert.ok(span(p, q) > 0.135, `пузырьки ${i} и ${j} слиплись`); }));
    // Нить выходит из ядра к зрителю и возвращается обратно
    const strand = curve(DNA.p, DNA.pairs);
    [strand[0], strand[DNA.pairs - 1]].forEach((p) => assert.ok(span(p, NUCLEUS.c) < NUCLEUS.r, 'конец ДНК снаружи ядра'));
    assert.ok(Math.max(...strand.map((p) => p[2])) > SOMA.cut, 'нить не выходит к зрителю');
});

test('Клетка: метки совпадают со списком факторов и не налезают на телефоне', async () => {
    const { CELL_FACTORS } = await lib('data/cellPlan');
    const cell = mods.scales.SCALES.find((s) => s.id === 'cell');
    assert.deepEqual(CELL_FACTORS.map((f) => f.id).sort(), [...cell.factors].sort());
    CELL_FACTORS.forEach((f) => {
        const [x] = f.tall ?? f.pos; const wide = f.label.length * 0.27;
        const [from, to] = f.tall ? [x - wide / 2, x + wide / 2] : (f.side < 0 ? [x - 0.5 - wide, x] : [x, x + 0.5 + wide]);
        assert.ok(from > -5.9 && to < 6.4, `${f.label}: подпись за краем телефона (${from.toFixed(1)}…${to.toFixed(1)})`);
    });
});

test('Клетка: зерно ткани повторяется без швов', async () => {
    const { grainData } = await lib('lib/grain');
    const data = grainData(); const n = Math.cbrt(data.length / 4);
    assert.ok(Number.isInteger(n), 'не куб');
    const jump = (c, a, b) => { let sum = 0; for (let y = 0; y < n; y += 1) for (let z = 0; z < n; z += 1) sum += Math.abs(data[(z * n * n + y * n + a) * 4 + c] - data[(z * n * n + y * n + b) * 4 + c]); return sum / (n * n); };
    [0, 2, 3].forEach((c) => {
        const inside = Array.from({ length: n - 1 }, (_, i) => jump(c, i, i + 1)); const usual = Math.max(...inside);
        assert.ok(jump(c, n - 1, 0) <= usual * 1.05, `канал ${c}: шов на стыке`);
    });
});

test('Разум: сеть связна, нейроны сидят в мозге, слово идёт к зоне Брока', async () => {
    const { buildNetwork } = await lib('lib/mindNet'); const { depth } = await lib('data/mindPlan'); const { FACTOR_NEURONS } = await lib('data/mind');
    const net = buildNetwork();
    const seen = new Set([0]); const queue = [0];
    while (queue.length) net.neighbors[queue.pop()].forEach(({ to }) => { if (!seen.has(to)) { seen.add(to); queue.push(to); } });
    assert.equal(seen.size, net.nodes.length, 'есть оторванные нейроны');
    // Голубое пятно — в стволе, клетки Пуркинье — в мозжечке: они под полушариями
    net.nodes.filter((n) => !n.bell && n.factor !== 'stress').forEach((n) => assert.ok(depth(n.pos) > 0.35, `${n.factor ?? n.index} торчит из коры`));
    assert.deepEqual(net.nodes.filter((n) => n.factor).map((n) => n.factor), FACTOR_NEURONS.map((f) => f.id));
    const z = net.sequence.map((i) => net.nodes[i].base.z);
    assert.ok(z.every((v, i) => !i || v > z[i - 1]), 'слово возвращается');
    assert.equal(net.nodes[net.sequence.at(-1)].factor, 'speech');
    assert.ok(net.edges.some(([a, b]) => net.nodes[a].base.x * net.nodes[b].base.x < 0), 'полушария не связаны');
});

test('Разум: каждый режим живёт, а числа не разваливаются', async () => {
    const { MODES } = await lib('data/mindModes'); const { buildNetwork } = await lib('lib/mindNet'); const { createMind } = await lib('lib/mindSim'); const { dice } = await lib('lib/paths');
    const net = buildNetwork(); const mind = createMind(net, dice(4)); const { sim } = mind; let t = 0;
    const run = (seconds) => { let most = 0; for (let i = 0; i < seconds * 30; i += 1) { t += 1 / 30; mind.step(1 / 30, t); most = Math.max(most, sim.impulses.filter((x) => x.live).length); } return most; };
    Object.entries(MODES).forEach(([id, v]) => [v].flat().forEach((mode, k) => {
        mind.begin(mode, net.nodes.findIndex((n) => n.factor === id));
        assert.ok(run(9) > 0, `${id}/${k}: ни одного импульса`);
        assert.ok(sim.pos.every((p) => Number.isFinite(p.x + p.y + p.z)), `${id}/${k}: нейрон потерялся`);
        assert.ok(sim.impulses.every((x) => !x.live || Number.isFinite(x.p.x + x.r + x.alpha)), `${id}/${k}: импульс потерялся`);
    }));
});

test('Разум: стресс выбивает нейроны, восстановление возвращает, немота рвёт слово', async () => {
    const { MODES } = await lib('data/mindModes'); const { buildNetwork } = await lib('lib/mindNet'); const { ALIVE, WALL, createMind } = await lib('lib/mindSim'); const { dice } = await lib('lib/paths');
    const net = buildNetwork(); const at = (id) => net.nodes.findIndex((n) => n.factor === id);
    const go = (mind, mode, id, seconds, each = () => {}) => { mind.begin(mode, at(id)); for (let i = 0; i < seconds * 30; i += 1) { mind.step(1 / 30, i / 30); each(mind.sim); } };
    const mind = createMind(net, dice(9)); const lost = () => mind.sim.state.filter((s) => s !== ALIVE).length;
    go(mind, MODES.stress[0], 'stress', 30);
    assert.ok(lost() > 12, `выпало всего ${lost()}`);
    assert.equal(mind.sim.state[at('stress')], ALIVE, 'очаг стресса выпал сам');
    go(mind, MODES.stress[1], 'stress', 25);
    assert.equal(lost(), 0);
    assert.ok(mind.sim.health.every((h) => h > 0.95), 'не все вернулись');
    // Слово доходит до зоны Брока, а немота не пускает его дальше разрыва
    const reach = (mode) => { let far = -9; go(createMind(net, dice(3)), mode, 'speech', 8, (sim) => sim.impulses.forEach((x) => { if (x.live) far = Math.max(far, x.p.z); })); return far; };
    assert.ok(reach(MODES.speech[0]) > 1.8, 'слово не дошло');
    assert.ok(reach(MODES.speech[1]) < WALL + 0.4, 'слово прошло сквозь стену');
});

test('Разум: модель на месте, проводящие пути целы, подписи не налезают', async () => {
    const { readSolids } = await lib('lib/solids'); const { FIBER, tracts, depth } = await lib('data/mindPlan'); const { MIND_SYSTEMS, visibleNeurons } = await lib('data/mind'); const THREE = await import('three');
    const file = readFileSync('public/models/mind.bin'); const parts = readSolids(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
    ['cortex', 'cerebellum', 'stem', ...[0, 1, 2, 3].flatMap((k) => [`neuron${k}`, `lite${k}`])].forEach((name) => assert.ok(parts.some((p) => p.name === name), `нет ${name}`));
    // Извилины — это глубина: у гладкой оболочки вершины лежали бы на depth = 0
    const cortex = parts.find((p) => p.name === 'cortex'); let deep = 0;
    for (let i = 0; i < cortex.vertices; i += 1) if (depth([...cortex.position.subarray(i * 3, i * 3 + 3)]) > 0.2) deep += 1;
    assert.ok(deep / cortex.vertices > 0.15, 'кора гладкая');
    const all = tracts(0.3);
    ['callosum', 'corona', 'arcuate', 'long', 'cingulum', 'bell', 'u'].forEach((kind) => assert.ok(all.some((f) => f.kind === kind), `нет пучка ${kind}`));
    all.forEach((f) => { assert.equal(f.points.length, FIBER * 3); assert.ok(f.points.every(Number.isFinite), `${f.kind}: разрыв`); });
    all.filter((f) => f.kind === 'callosum').forEach((f) => assert.ok(f.points[0] * f.points[(FIBER - 1) * 3] < 0, 'волокно не дошло до другого полушария'));
    // Кадр по умолчанию: STAGE_SHOTS[MIND_STAGE] в App.jsx
    const shot = readFileSync('src/App.jsx', 'utf8').match(/\[MIND_STAGE\]: \{ pos: \[([^\]]+)\], look: \[([^\]]+)\]/); const [pos, look] = [shot[1], shot[2]].map((s) => s.split(',').map(Number));
    const camera = new THREE.PerspectiveCamera(46, 1.6); camera.position.set(...pos); camera.lookAt(...look); camera.updateMatrixWorld();
    MIND_SYSTEMS.forEach((s) => {
        const boxes = visibleNeurons(s.id, null).map((f) => {
            const v = new THREE.Vector3(...f.pos).applyMatrix4(camera.matrixWorldInverse); const k = 14 / -v.z; const wide = Math.max(mods.factors.FACTORS_DATA[f.id].name.length * 0.205, f.area.length * 0.095);
            return { id: f.id, x: v.x * k, y: (v.y - 0.34) * k, wide };
        });
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) > (a.wide + b.wide) / 2 || Math.abs(a.y - b.y) > 0.5, `${a.id} налезает на ${b.id}`)));
    });
});

test('Космос: орбиты по Кеплеру — ближние бегут быстрее, у Солнца быстрее, пути не пересекаются', async () => {
    const { BELT, BODIES, COMET, MOON, SUN_RADIUS, anomaly, bodyById, onOrbit, period, placeAt } = await lib('data/skyPlan');
    assert.deepEqual(BODIES.map((b) => b.id), ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
    // Уравнение Кеплера решено, и у вытянутой орбиты кометы тоже
    [0, 0.21, 0.79, 0.95].forEach((e) => [0.1, 1.4, 3.1, 5.9].forEach((m) => { const E = anomaly(m, e); assert.ok(Math.abs(E - e * Math.sin(E) - m) < 1e-6, `e=${e}, M=${m}`); }));
    // Третий закон: квадрат года к кубу полуоси один для всех
    const law = BODIES.map((b) => period(b) ** 2 / b.a ** 3); law.forEach((k) => assert.ok(Math.abs(k / law[0] - 1) < 1e-9));
    // Между соседними орбитами проходят обе планеты целиком, пояс — между Марсом и Юпитером
    BODIES.forEach((b, i) => { const next = BODIES[i + 1]; if (next) assert.ok(next.a * (1 - next.e) - b.a * (1 + b.e) > next.radius + b.radius, `${b.id} задевает ${next.id}`); });
    assert.ok(bodyById('mars').a * 1.093 + 1 < BELT.from && BELT.to + 1 < bodyById('jupiter').a * 0.952 - bodyById('jupiter').radius);
    assert.ok(MOON.orbit > bodyById('earth').radius + MOON.radius + 1 && COMET.a * (1 - COMET.e) > SUN_RADIUS * 1.3);
    // Против часовой стрелки, если смотреть с севера, и быстрее всего — у Солнца
    const speed = (b, t) => { const p = placeAt(b, t, []); const q = placeAt(b, t + 0.05, []); assert.ok(p[2] * q[0] - p[0] * q[2] > 0, `${b.id} идёт вспять`); return Math.hypot(...p.map((v, k) => v - q[k])); };
    const run = Array.from({ length: 200 }, (_, i) => { const t = (i / 200) * period(COMET); return [Math.hypot(...placeAt(COMET, t, [])), speed(COMET, t)]; }).sort((a, b) => a[0] - b[0]);
    assert.ok(run[0][1] > run.at(-1)[1] * 5, 'комета у Солнца не разгоняется');
    BODIES.forEach((b) => { speed(b, 7); assert.ok(Math.abs(Math.hypot(...onOrbit(b, 0)) - b.a * (1 - b.e)) < 1e-6, `${b.id}: Солнце не в фокусе`); });
});

test('Космос: без тяготения тела расходятся, а с ним возвращаются на орбиты', async () => {
    const { createOrrery } = await lib('lib/orrery'); const { BODIES, placeAt } = await lib('data/skyPlan');
    const sky = createOrrery(); const go = (s, how) => { for (let i = 0; i < s * 20; i += 1) sky.step(0.05, how); };
    const off = () => BODIES.map((b) => Math.hypot(...placeAt(b, sky.time, []).map((v, k) => v - sky.pos[b.id].getComponent(k))));
    go(3); assert.ok(off().every((d) => d < 1e-6)); const day = sky.time;
    go(12, { loose: true }); assert.ok(off().every((d) => d > 5), 'кто-то остался на орбите'); assert.ok(sky.pos.moon.distanceTo(sky.pos.earth) > 10, 'Луна не ушла');
    go(12); assert.ok(off().every((d) => d < 1e-6), 'не вернулись'); assert.ok(sky.time > day);
    // Открыт фактор — время почти стоит; комету можно замедлить отдельно; подлёт к Земле держит всё
    const slow = sky.time; go(10, { pace: 0.1 }); assert.ok(sky.time - slow < 2);
    const [t, c] = [sky.time, sky.cometTime]; go(8, { cometPace: 0.2 }); assert.ok((sky.cometTime - c) * 3 < sky.time - t);
    const still = sky.pos.earth.toArray(); go(3, { held: true }); assert.deepEqual(sky.pos.earth.toArray(), still);
});

test('Космос: подписи не налезают друг на друга, у каждого фактора есть своя', async () => {
    const { LABELS, arrange, onScreen, pinned, wallsOf, wordsOf } = await lib('lib/skyLabels'); const { createOrrery } = await lib('lib/orrery'); const { SHOTS } = await lib('lib/journey'); const { farPlaces } = await lib('lib/skyAssets'); const { BODIES } = await lib('data/skyPlan'); const THREE = await import('three');
    const { FACTOR_IDS } = { FACTOR_IDS: mods.scales.SCALES?.find?.((s) => s.factors?.includes('galaxy'))?.factors ?? [] };
    assert.equal(FACTOR_IDS.length, 15); FACTOR_IDS.forEach((id) => assert.ok(LABELS.some((l) => l.factor === id), `нет подписи у ${id}`));
    [[900, 560], [1280, 720], [1920, 1080], [390, 844]].forEach(([width, height]) => {
        const narrow = width < 640; const shot = narrow ? SHOTS.cosmosTall : SHOTS.cosmos; const aspect = width / height;
        const camera = new THREE.PerspectiveCamera(shot.fov, aspect, 0.1, 2000); camera.position.set(...shot.pos); camera.lookAt(...shot.look); camera.updateMatrixWorld();
        const far = farPlaces(shot, aspect, narrow); const sky = createOrrery(); const seen = {}; const blank = {}; const longest = {}; let keep = {}; const px = height / (2 * Math.tan((shot.fov * Math.PI) / 360)); const times = 90;
        // При входе все планеты целиком в кадре: дальние обходят круг четверть часа, ждать их некому
        BODIES.forEach((b) => { const v = sky.pos[b.id].clone(); const wide = (b.radius * (b.id === 'saturn' ? 2.34 : 1) * px * 2) / width / v.distanceTo(camera.position); v.project(camera); assert.ok(Math.abs(v.x) + wide < 1 && Math.abs(v.y) < 0.9, `${width}: ${b.id} обрезан краем`); });
        // Стрелка у края зовёт наружу — и к тому, что справа, и к тому, что за спиной
        [[60, 0, 0, 1], [-60, 0, 0, -1], [30, 20, shot.pos[2] + 25, 1], [-30, 20, shot.pos[2] + 25, -1]].forEach(([a, b, c, sign]) => { const at = onScreen(new THREE.Vector3(a * 2, b, c).project(camera), width, height); assert.ok(at.out, 'тело за кадром сочтено видимым'); const { x } = arrange([{ id: 'comet', ...at, r: 1, w: 80, h: 30, rank: 1, pin: true }], { width, height }).comet; assert.ok(sign * (at.x - x) > 0 && sign * (x - width / 2) > 0, `${width}: стрелка смотрит не туда`); });
        for (let n = 0; n < times; n += 1) {
            const items = [];
            LABELS.filter((l) => !l.near && l.id !== 'galaxy').forEach((l) => {
                const p = (sky.pos[l.at ?? l.id] ?? far[l.id]).clone(); const away = p.distanceTo(camera.position); const { x, y, out } = onScreen(p.project(camera), width, height); const pin = pinned(l); if (out && !pin) return;
                const w = wordsOf(l, { narrow }); items.push({ id: l.id, x, y, r: (l.r / away) * px, w: w.w, h: w.h, rank: l.rank, prefer: l.prefer, reach: l.reach, pin, out, bright: l.id === 'sun' });
            });
            const walls = wallsOf(width, height, narrow, false); const plan = arrange(items, { width, height, walls, keep }); keep = Object.fromEntries(Object.entries(plan).map(([id, v]) => [id, v.side]));
            const boxes = items.filter((i) => plan[i.id]).map((i) => { seen[i.id] = (seen[i.id] ?? 0) + 1; const edge = plan[i.id].side === 'edge'; return { id: i.id, x: (edge ? 0 : i.x) + plan[i.id].x, y: (edge ? 0 : i.y) + plan[i.id].y, w: i.w, h: i.h }; });
            LABELS.forEach((l) => { blank[l.id] = plan[l.id] ? 0 : (blank[l.id] ?? 0) + 1; longest[l.id] = Math.max(longest[l.id] ?? 0, blank[l.id]); });
            boxes.forEach((a, i) => {
                assert.ok(a.x - a.w / 2 >= 5 && a.x + a.w / 2 <= width - 5 && a.y - a.h / 2 >= 5 && a.y + a.h / 2 <= height - 5, `${a.id} вылезла за экран`);
                boxes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2, `${width}: ${a.id} налезает на ${b.id}`));
            });
            for (let k = 0; k < 40; k += 1) sky.step(0.1);
        }
        ['sun', 'earth', 'symbiosis', 'void', 'infinity'].forEach((id) => assert.ok((seen[id] ?? 0) > times * 0.85, `${width}: ${id} подписан лишь ${seen[id] ?? 0} раз из ${times}`));
        // Тело с фактором ушло из кадра — его имя осталось у края: до Сатурна можно добраться всегда
        ['jupiter', 'saturn', 'comet'].forEach((id) => assert.ok(longest[id] * 4 <= 16, `${width}: ${id} без подписи ${longest[id] * 4} с подряд`));
        // Внутренние всегда в кадре, но у самого Солнца тесно: там подпись ждёт
        ['mars', 'venus', 'mercury', 'wind'].forEach((id) => assert.ok((seen[id] ?? 0) > times * 0.4, `${width}: ${id} подписан лишь ${seen[id] ?? 0} раз из ${times}`));
    });
});

test('Космос: Марс затапливает низины, пятна Солнца стоят поясами, кольца сходятся с картой', async () => {
    const { MARS_LOWS, PROMINENCES, RINGS, SPOTS, STREAMERS, beltRocks, marsDepth, BELT } = await lib('data/skyPlan');
    assert.ok(marsDepth(75, 40) > 0.6 && marsDepth(-42, 70) > 1 && marsDepth(18, 226) < 0.45, 'море легло не туда'); assert.ok(MARS_LOWS.length > 6);
    SPOTS.forEach((s) => { const lat = Math.asin(s.plus[1]) * 57.3; assert.ok(Math.abs(lat) > 4 && Math.abs(lat) < 38 && Math.sign(lat) === Math.sign(s.lat)); [s.plus, s.minus].forEach((p) => assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9)); });
    PROMINENCES.forEach((p) => p.path.forEach((q) => assert.ok(q.every(Number.isFinite)))); assert.equal(STREAMERS.length, 7);
    // Щель Кассини — на 1,95–2,02 радиуса: на карте там почти нет льда, а по сторонам он густ
    const sharp = (await import('sharp')).default; const { data, info } = await sharp('public/textures/planets/saturn_ring.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const dense = (r) => data[Math.round(((r - RINGS.from) / (RINGS.to - RINGS.from)) * info.width) * 4 + 3];
    assert.ok(dense(1.985) < dense(1.8) * 0.55 && dense(1.985) < dense(2.1) * 0.7, `Кассини: ${dense(1.8)} ${dense(1.985)} ${dense(2.1)}`);
    const rocks = beltRocks(3000); const gap = (g) => rocks.filter((r) => Math.abs(r.a - g) < 0.3).length;
    BELT.gaps.forEach((g) => assert.ok(gap(g) * 2.5 < gap(g + 0.9), 'щель Кирквуда не видна'));
});

test('Итог: кольцо миров помещается целиком на любом экране', async () => {
    const { EYE, WORLDS, besideCard, cardWidth, layoutFor, pixelsAt, placeOf } = await lib('data/finalePlan');
    assert.equal(WORLDS.length, 7);
    [[1440, 900], [1920, 1080], [2560, 1440], [1024, 768], [768, 1024], [390, 844], [360, 640], [844, 390]].forEach(([w, h]) => {
        const lay = layoutFor(w, h); assert.equal(lay.beside, besideCard(w, h));
        const scale = lay.unit / pixelsAt(h, EYE.distance);
        for (let spin = 0; spin < 6.3; spin += 0.19) WORLDS.forEach((world, i) => {
            const [x, y, z] = placeOf(i, lay, spin).map((v) => v * scale); const px = pixelsAt(h, EYE.distance - z);
            const [sx, sy, r] = [w / 2 + x * px - lay.shift[0], h / 2 - y * px - lay.shift[1], scale * px];
            const right = lay.beside ? w - cardWidth(w) : w; const bottom = lay.beside ? h : h * 0.5;
            assert.ok(sx - r > -12 && sx + r < right + 12 && sy - r > -12 && sy + r < bottom + 12, `${w}×${h}: ${world.id} вышел за край (${sx.toFixed(0)}, ${sy.toFixed(0)}, r ${r.toFixed(0)})`);
        });
        assert.ok(lay.held * 2 < Math.min(lay.free.w, lay.free.h), `${w}×${h}: поднятый мир не помещается`);
    });
});

test('Итог: импульс идёт от большого к малому и возвращается, сюжеты связывают свои масштабы', async () => {
    const { BELT, LOOP, MODEL, linksOf, modelAngle, pulseOf, WORLDS } = await lib('data/finalePlan');
    let last = -1; for (let t = 0; t < LOOP.run; t += 0.25) { const { s } = pulseOf(t); assert.ok(s >= last, 'импульс пошёл назад'); last = s; }
    assert.ok(last > WORLDS.length, 'импульс не дошёл до ядра'); assert.ok(pulseOf(LOOP.run + 0.5).flash >= 0, 'ядро не отозвалось');
    const { SCENARIOS } = await lib('data/scenarios'); const links = linksOf(SCENARIOS);
    links.forEach((l) => assert.ok(l.from >= 0 && l.to < WORLDS.length && l.from <= l.to)); assert.ok(new Set(links.map((l) => l.id.split(':')[0])).size > 35, 'сюжеты потеряли свои миры');
    // Законы в ладони прежние: дальше орбита — медленнее ход, планеты не задевают друг друга
    const ids = Object.keys(MODEL); const pace = (id) => modelAngle(id, 1) - modelAngle(id, 0);
    ids.slice(1).forEach((id, i) => { const [a, b] = [MODEL[ids[i]], MODEL[id]]; const wide = (key) => MODEL[key].r * (key === 'saturn' ? 2.3 : 1); assert.ok(b.a - wide(id) > a.a + wide(ids[i]), `${id} задевает ${ids[i]}`); assert.ok(pace(id) < pace(ids[i])); });
    assert.ok(BELT.a - BELT.half > MODEL.mars.a + MODEL.mars.r && BELT.a + BELT.half < MODEL.jupiter.a - MODEL.jupiter.r, 'пояс задевает планеты');
});

test('Итог: остров — шесть краёв, река течёт вниз, лес не растёт в воде', async () => {
    const { BIOMES, EDGE, GROUND, RIVER, VOLCANO, biomesAt, buildIsland, islandGeometry, plantIsland } = await lib('lib/dioramaForms');
    const island = buildIsland(120); const area = new Float32Array(6); let top = 0;
    for (let x = -0.9; x <= 0.9; x += 0.03) for (let z = -0.9; z <= 0.9; z += 0.03) { if (Math.hypot(x, z) > EDGE - 0.02) continue; const b = biomesAt(x, z); assert.ok(Math.abs(b.reduce((s, v) => s + v, 0) - 1) < 1e-4); area[b.indexOf(Math.max(...b))] += 1; const y = island.height(x, z); top = Math.max(top, y); assert.ok(Math.hypot(x, z, y + GROUND) < 1, 'земля проткнула стекло'); }
    const all = area.reduce((s, v) => s + v, 0); area.forEach((v, i) => assert.ok(v / all > 0.08, `${BIOMES[i]}: ${(100 * v / all).toFixed(0)} % острова`));
    assert.ok(top > 0.24, `горы ниже холмов: ${top}`); assert.ok(island.height(...VOLCANO.at) < VOLCANO.h, 'у вулкана нет кратера'); RIVER.slice(1).forEach(([x, z]) => assert.ok(island.height(x, z) < 0.006, 'река пересохла'));
    islandGeometry(island, true).forEach((g) => { assert.ok(g.getAttribute('position').array.every(Number.isFinite)); });
    plantIsland(island, true).forEach(({ form, matrices, count }) => { assert.equal(matrices.length, count * 16); for (let i = 0; i < count; i += 1) { const [x, y, z] = matrices.slice(i * 16 + 12, i * 16 + 15); assert.ok(form === 'berg' || y > -0.005, `${form} в воде`); assert.ok(Math.hypot(x, z) < EDGE); } });
});

test('Итог: в городе семь районов, дома не стоят на улицах, в воде и на памятниках', async () => {
    const { EDGE, GROUND, RINGS, TOWNS, landmarkGeometry, plotHouses } = await lib('lib/metropolisForms'); const { locationById } = await lib('data/locations');
    TOWNS.forEach((id) => assert.ok(locationById(id)?.factors.length, `${id}: нет такого города`));
    const seen = new Float32Array(7);
    plotHouses(true).forEach(({ form, geometry, matrices, count }) => { const lot = geometry.getAttribute('aLot').array; for (let i = 0; i < count; i += 1) { const [x, y, z] = matrices.slice(i * 16 + 12, i * 16 + 15); const r = Math.hypot(x, z); seen[lot[i * 4]] += 1; assert.ok(r < EDGE); if (form !== 'tree') RINGS.forEach((c) => assert.ok(Math.abs(r - c) > 0.012, 'дом на кольцевой')); const tall = Math.hypot(...matrices.slice(i * 16 + 4, i * 16 + 7)); assert.ok(Math.hypot(r, y + tall + GROUND) < 1, 'башня проткнула стекло'); } });
    seen.forEach((n, k) => assert.ok(n > 25, `${TOWNS[k]}: домов ${n}`));
    const p = landmarkGeometry().getAttribute('position'); for (let i = 0; i < p.count; i += 1) assert.ok(Math.hypot(p.getX(i), p.getY(i) + GROUND, p.getZ(i)) < 1, 'силуэт проткнул стекло');
});

test('Карты: окна мест не налезают друг на друга и помещаются на любом экране', async () => {
    const { BUTTONS, lensImage, lensLayout } = await lib('data/lensPlan'); const { locationsForStage } = await lib('data/locations'); const { STAGE } = await lib('lib/stages');
    const screens = [[1920, 1080], [1440, 900], [1280, 720], [1024, 768], [1000, 640], [844, 390], [740, 360], [1024, 1366], [768, 1024], [430, 932], [390, 844], [360, 640]];
    [['nature', STAGE.NATURE], ['society', STAGE.SOCIETY]].forEach(([kind, stage]) => screens.forEach(([w, h]) => {
        const { size, slots } = lensLayout(kind, w, h); const name = `${kind} ${w}×${h}`; const places = locationsForStage(stage);
        assert.ok(size >= 40, `${name}: окно ${size}`);
        const spots = places.map((p) => { const s = slots[p.id]; assert.ok(s, `${name}: нет окна для ${p.id}`); return s; });
        spots.forEach((a, i) => {
            if (w > h && a.out < 0) assert.ok(a.x + 60 <= w - BUTTONS.w || a.y - size / 2 - 40 >= BUTTONS.h - 8, `${name}: подпись ${places[i].id} под кнопками`);
            assert.ok(a.x - size / 2 >= 0 && a.x + size / 2 <= w && a.y - size / 2 >= 0 && a.y + size / 2 <= h, `${name}: ${places[i].id} за краем`);
            spots.slice(i + 1).forEach((b, k) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= size + 4, `${name}: ${places[i].id} и ${places[i + 1 + k].id} слиплись`));
        });
    }));
    Object.values(STAGE).flatMap((s) => locationsForStage(s) ?? []).forEach((p) => assert.ok(readFileSync(new URL(`../public${lensImage(p.id)}`, import.meta.url)).length > 5000, `${p.id}: нет снимка`));
});

test('Карты: окно показывает изменённые факторы по кругу', async () => {
    const { lensFrame } = await lib('data/lensPlan'); const four = ['a', 'b', 'c', 'd'];
    assert.equal(lensFrame(four, {}, 5), 0); assert.equal(lensFrame(four, { c: true }, 7), 3);
    assert.deepEqual([0, 1, 2].map((beat) => lensFrame(four, { a: true, d: true }, beat)), [1, 4, 1]);
});

test('Тысяча лет: кольцо не разбирают, без людей оно гаснет и осыпается', async () => {
    const { buildings, fallen, stripeColor, STRIPE_ZERO } = await lib('lib/epochPlan'); const { simulate, YEARS } = await lib('lib/simulation');
    const good = simulate(['war', 'emissions', 'inequality', 'ecology', 'stress']); const up = buildings(good);
    assert.ok(up.ring[YEARS] > 0.95 && up.moon[YEARS] > 0.9 && up.ruin[YEARS] === 0, 'звёздный век без кольца'); assert.equal(up.ring[0], 0);
    for (let y = 1; y <= YEARS; y += 1) assert.ok(up.ring[y] >= up.ring[y - 1]);
    const dark = simulate(['sun']); const down = buildings(dark);
    assert.ok(down.live[YEARS] < 0.01 && down.moon[YEARS] < 0.01, 'огни горят без людей');
    assert.ok(Math.max(...dark.map((_, y) => fallen(dark, y))) > 0.2, 'спутники не падают в упадок'); assert.ok(Math.max(...good.map((_, y) => fallen(good, y))) < 0.05, 'спутники падают в расцвет');
    const [cold, mid, hot] = [STRIPE_ZERO - 6, STRIPE_ZERO, STRIPE_ZERO + 6].map(stripeColor);
    assert.ok(cold[2] > cold[0] && hot[0] > hot[2] && Math.max(...mid) - Math.min(...mid) < 6, 'цвета полос перепутаны');
});

test('Тысяча лет: у события есть место на Земле, если оно где-то случилось', async () => {
    const { runWorld } = await lib('lib/simulation'); const { events } = runWorld(['war', 'glaciers', 'photosynthesis']);
    events.filter((e) => e.factor).forEach((e) => assert.ok(e.at && Math.abs(e.at[0]) <= 90 && Math.abs(e.at[1]) <= 180, `${e.title}: нет места`));
});

test('Тысяча лет: часы не уходят раньше начала и дальше конца', async () => {
    const { currentState, useEpoch } = await lib('lib/epoch'); const { YEARS } = await lib('lib/simulation'); const epoch = useEpoch.getState();
    epoch.start(['sun']); epoch.advance(-1.7); assert.equal(useEpoch.getState().year, 0); assert.ok(Number.isFinite(currentState().temp));
    epoch.advance(YEARS * 2); assert.equal(useEpoch.getState().year, YEARS); assert.ok(useEpoch.getState().finished); epoch.stop();
});

/** Кормит лестницу кадрами: rate(ступень, режим) — длина кадра в мс. */
function ride(createPace, options, rate, seconds) {
    const pace = createPace(options); const path = [pace.state.rung]; let spent = 0;
    while (spent < seconds * 1000) {
        const ms = rate(pace.state.rung, path.length); spent += ms;
        const verdict = pace.feed(ms);
        if (verdict) path.push(verdict.quality ?? verdict.rung);
        if (verdict?.quality) break;
    }
    return path;
}

test('Лестница качества: спускается по ступени и встаёт, где кадров хватает', async () => {
    const { createPace, LADDER } = await lib('lib/pace');
    // Цена кадра падает вместе с числом точек
    const heavy = (k) => (rung) => 4 + k * LADDER.high[rung].scale ** 2 * (LADDER.high[rung].optics ? 1.25 : 1);
    assert.deepEqual(ride(createPace, {}, heavy(10), 60), [0], 'быстрой машине незачем спускаться');
    assert.deepEqual(ride(createPace, {}, heavy(26), 20), [0, 1, 2], 'средняя останавливается посередине');
    assert.equal(ride(createPace, {}, heavy(120), 60).at(-1), 'low', 'слабая не дошла до лёгкого режима');
    assert.ok(!ride(createPace, { pinned: true }, heavy(120), 60).includes('low'), 'выбор зрителя перебит');
    assert.ok(!ride(createPace, { quality: 'low' }, () => 60, 60).includes('low'));
});

test('Лестница качества: рывок загрузки и сон вкладки — не слабая машина', async () => {
    const { createPace } = await lib('lib/pace');
    const pace = createPace(); const verdicts = [];
    for (let i = 0; i < 900; i += 1) verdicts.push(pace.feed(i % 70 === 0 ? 900 : 16.7));
    assert.ok(verdicts.every((v) => v === null));
    // А три кадра в секунду подряд — уже слабая
    assert.equal(ride(createPace, {}, () => 340, 60).at(-1), 'low');
});

test('Лестница качества: экран на 30 кадрах от энергосбережения не мутнеет', async () => {
    const { createPace } = await lib('lib/pace');
    const path = ride(createPace, {}, () => 33.3, 60);
    assert.equal(path.at(-1), 0, `резкость не вернулась: ${path}`); assert.ok(path.length <= 4, `дёргается: ${path}`);
});

test('Лестница качества: поднимается с запасом и не прыгает туда-обратно', async () => {
    const { createPace } = await lib('lib/pace');
    assert.equal(ride(createPace, { rung: 3 }, () => 16.7, 60).at(-1), 0);
    // На нулевой ступени тесно, на первой — свободно: одна проба, и хватит
    const path = ride(createPace, { rung: 1 }, (rung) => (rung === 0 ? 31 : 16.7), 120);
    assert.deepEqual(path, [1, 0, 1]);
});

test('Ворота слоя: ждут моделей и шейдеров, но не вечно', async () => {
    const { GATE_LIMIT, closeGate, frame, passGate } = await lib('lib/frame');
    const built = new Set(); let compiled = 0; const gate = (now) => passGate({ compile: () => { compiled += 1; return ['a', 'b']; }, ready: (m) => built.has(m), now });
    assert.ok(gate(0), 'открытые ворота не держат');
    closeGate(0); frame.waiting = 1; for (let i = 1; i < 9; i += 1) assert.ok(!gate(i)); assert.equal(compiled, 0, 'шейдеры собраны без модели');
    frame.waiting = 0; assert.ok(!gate(10)); assert.equal(compiled, 1); built.add('a'); assert.ok(!gate(11)); built.add('b'); assert.ok(gate(12)); assert.equal(compiled, 1);
    closeGate(100); frame.waiting = 1; assert.ok(!gate(200)); assert.ok(gate(101 + GATE_LIMIT), 'сеть пропала — показываем что есть'); frame.waiting = 0;
});

test('Видеокарта: по имени узнаём слабую, незнакомую не обижаем', async () => {
    const { gpuTier } = await lib('lib/quality');
    const tiers = { 'Adreno (TM) 610': 0, 'Adreno (TM) 650': 1, 'Adreno (TM) 740': 2, 'Mali-G52': 0, 'Mali-G57 MC2': 0, 'Mali-G78': 1, 'Mali-G610 MC6': 1, 'Mali-G715': 2, 'Mali-T830': 0, 'Apple GPU': 2, 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)': 1, 'ANGLE (Intel, Intel(R) HD Graphics 4000)': 0, 'ANGLE (NVIDIA GeForce RTX 3060)': 2, 'Google SwiftShader': 0, '': 2 };
    Object.entries(tiers).forEach(([name, tier]) => assert.equal(gpuTier(name), tier, name));
});

test('Отбор видимого: ничего из кадра не пропадает, даже пока камера в пределах запаса', async () => {
    const { createSieve } = await lib('lib/inView'); const { mirror } = await lib('lib/mirror'); const THREE = await import('three'); const { seededRandom } = await lib('lib/geo');
    const rand = seededRandom(7); const n = 600; const sieve = createSieve(n); const M = new THREE.Matrix4();
    for (let i = 0; i < n; i += 1) { M.makeTranslation((rand() - 0.5) * 120, rand() * 14, (rand() - 0.5) * 120).toArray(sieve.matrices, i * 16); sieve.balls.set([...sieve.matrices.slice(i * 16 + 12, i * 16 + 15), 0.4 + rand() * 2], i * 4); sieve.colors[i * 3] = i; }
    const camera = new THREE.PerspectiveCamera(52, 0.46, 0.1, 1400); const out = new Float32Array(n * 16); const colors = new Float32Array(n * 3); let seen = 0;
    // Набор стоит в сдвинутой и уменьшенной группе, а с шестого круга под ним зеркало
    const world = new THREE.Matrix4().compose(new THREE.Vector3(6, 1, -4), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.6, 0)), new THREE.Vector3(0.8, 0.8, 0.8));
    for (let k = 0; k < 12; k += 1) {
        mirror.y = k > 5 ? 0.5 : null;
        const turn = k * 0.7; camera.position.set(Math.sin(turn) * 34, 4, Math.cos(turn) * 34); camera.lookAt(0, 4, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
        assert.ok(sieve.stale(camera, world)); sieve.sift(camera, world, out, colors); const shown = sieve.seen; assert.equal(sieve.all, sieve.seen); const kept = new Set(Array.from({ length: shown }, (_, i) => colors[i * 3])); seen += shown;
        // Камера чуть сдвинулась, буфер прежний: всё видимое в нём уже есть
        camera.position.x += 0.4; camera.rotateY(0.03); camera.updateMatrixWorld(); assert.ok(!sieve.stale(camera, world));
        const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        for (let i = 0; i < n; i += 1) {
            const ball = new THREE.Sphere(new THREE.Vector3(...sieve.balls.slice(i * 4, i * 4 + 3)), sieve.balls[i * 4 + 3]).applyMatrix4(world); const below = ball.clone(); below.center.y = 2 * mirror.y - below.center.y;
            if (view.intersectsSphere(ball) || (mirror.y !== null && view.intersectsSphere(below))) assert.ok(kept.has(i), `предмет ${i} пропал из кадра`);
        }
    }
    mirror.y = null; assert.ok(seen / 12 < n * 0.5, `отбор почти ничего не отсеял: ${seen / 12}`);
});

test('Лёгкие модели: те же части, вполовину легче, слои ткани на месте', async () => {
    const { readSolids } = await lib('lib/solids');
    const read = (name) => { const f = readFileSync(`public/models/${name}`); return readSolids(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); };
    const weight = (parts) => parts.reduce((s, p) => s + p.index.length / 3, 0);
    // Миниатюра величиной с ладонь: ей прощается больше, чем копии для телефона
    for (const [name, level, most, shrink, fade] of [['cell', 'lo', 0.45, 0, 0.06], ['mind', 'lo', 0.62, 0, 0.06], ['cell', 'mini', 0.12, 0.15, 0.1], ['mind', 'mini', 0.16, 0.15, 0.1]]) {
        const full = read(`${name}.bin`); const lite = read(`${name}-${level}.bin`);
        assert.deepEqual(lite.map((p) => [p.name, p.kind]), full.map((p) => [p.name, p.kind])); assert.ok(weight(lite) < weight(full) * most, `${name}: ${weight(lite)} из ${weight(full)}`);
        lite.forEach((p, i) => {
            assert.ok(p.index.every((v) => v < p.position.length / 3), `${name}/${p.name}: битый индекс`);
            const reach = (list, c) => { let lo = 1e9; let hi = -1e9; for (let k = c; k < list.length; k += 3) { lo = Math.min(lo, list[k]); hi = Math.max(hi, list[k]); } return [lo, hi]; };
            const was = [0, 1, 2].map((c) => reach(full[i].position, c)); const size = Math.max(...was.map(([lo, hi]) => hi - lo));
            for (let c = 0; c < 3; c += 1) reach(p.position, c).forEach((v, e) => assert.ok(Math.abs(v - was[c][e]) < Math.max(0.09, shrink * size), `${name}-${level}/${p.name}: усохла`));
            if (full[i].paint) assert.ok(Math.abs(Math.max(...p.paint) - full[i].paint.reduce((a, v) => Math.max(a, v), 0)) < fade, `${name}-${level}/${p.name}: пропал слой`);
        });
    }
});

test('Плитки земли: треугольники все на месте, каждая накрывает своё — и поднятое песком', async () => {
    const { tilesOf } = await lib('lib/detail'); const { landGeometry } = await lib('lib/cairoForms'); const THREE = await import('three');
    const land = landGeometry(false); const tiles = tilesOf(land, { n: 4, lift: 'aRise' }); const key = (list, f) => [list[f], list[f + 1], list[f + 2]].join();
    const all = new Set(); const { array: whole } = land.index; for (let f = 0; f < whole.length; f += 3) all.add(key(whole, f));
    const P = new THREE.Vector3(); const { position, aRise } = land.attributes; let sum = 0;
    tiles.forEach((tile) => {
        const { array } = tile.index; sum += array.length; for (let f = 0; f < array.length; f += 3) assert.ok(all.delete(key(array, f)), 'лишний или повторный треугольник');
        array.forEach((v) => [0, aRise.getX(v)].forEach((up) => { P.fromBufferAttribute(position, v); P.y += up; assert.ok(tile.boundingSphere.containsPoint(P), 'вершина вне шара плитки'); }));
        assert.equal(tile.attributes.position, position, 'вершины у плиток общие');
    });
    assert.equal(all.size, 0, `потеряно ${all.size}`); assert.equal(sum, whole.length); assert.ok(tiles.length > 12);
});

test('Люди городов: три копии целы, ноги на полу, шагает только нога, у каждого города все свои', async () => {
    const { readSolids } = await lib('lib/solids'); const { gather, LEVELS, lotOf, pickWho } = await lib('lib/peopleAssets'); const { createPeople } = await lib('lib/shaders/people'); const { dressed } = mods.city;
    const read = (name) => { const f = readFileSync(`public/models/crowd/${name}.bin`); return readSolids(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); };
    const names = readdirSync('public/models/crowd').map((f) => f.replace('.bin', '')); assert.ok(names.length >= 30, `людей ${names.length}`);
    assert.ok(!existsSync('public/models/people'), 'прежние тяжёлые люди лежат без дела');
    // Всё, что названо в сценах, вылеплено, и ничего не лежит без дела
    const scenes = ['Dubai', 'NewYork', 'Tokyo', 'Cairo', 'Mumbai', 'Shenzhen', 'Amsterdam'].map((f) => readFileSync(`src/scenes/locations/${f}.jsx`, 'utf8')).join('\n');
    names.forEach((who) => assert.ok(new RegExp(`['\\s{]${who}['\\s:]`).test(scenes), `${who} нигде не живёт`));
    const still = ['lean', 'rest', 'recline', 'read', 'edge', 'sit', 'ladysit', 'squat', 'ladysquat', 'swim']; const low = ['recline', 'read', 'edge', 'sit', 'ladysit', 'squat', 'ladysquat', 'swim', 'lean'];
    const tris = (list) => list.reduce((n, p) => n + p.indices / 3, 0);
    names.forEach((who) => {
        const all = read(who); const copies = LEVELS.map((k) => all.filter((p) => p.level === k)); const [lo, mini, dot] = copies;
        copies.forEach((list) => assert.deepEqual(list.map((p) => p.name), lo.map((p) => p.name))); assert.equal(all.length, lo.length * 3, `${who}: лишние части`);
        assert.ok(tris(lo) < 2100 && tris(mini) < tris(lo) * 0.5 && tris(dot) < tris(mini) * 0.55, `${who}, треугольников: ${copies.map(tris)}`);
        copies.forEach((parts, level) => {
            const g = gather(parts); const { position, normal, aTint, aRig, aSky } = g.attributes;
            [position, normal].forEach((a) => assert.ok(a.array.every(Number.isFinite), `${who}: NaN`)); assert.ok([aTint, aRig, aSky].every((a) => a.normalized && a.count === position.count));
            assert.ok(g.index.array.every((v) => v < position.count), `${who}: грань мимо вершин`); assert.ok(bulk({ position: position.array, index: g.index.array }) > 0.01, `${who}: вывернут наизнанку`); assert.equal(parts.find((p) => p.neck)?.neck.length, 3, `${who}: негде повернуть голову`);
            g.computeBoundingBox(); const { min, max } = g.boundingBox; const wet = who.includes('brolly');
            if (!low.includes(who)) assert.ok(Math.abs(min.y) < 0.03 && (wet ? max.y > 1.19 && max.y < 1.26 : max.y > 0.95 && max.y < 1.05), `${who}, подробность ${level}: от ${min.y.toFixed(3)} до ${max.y.toFixed(3)}`);
            // Файл хранит координаты в 16 битах: вылезшая за край точка ушла бы на другую сторону
            assert.ok(Math.max(max.x, max.z, -min.x, -min.z) < 0.62, `${who}: шире себя, ${level}`);
            // Ногу ведёт свой бок, у стоящих и лежащих она на месте
            const legs = new Set(); for (let i = 0; i < position.count; i += 1) { const side = aRig.getY(i) * 2 - 1; if (Math.abs(side) > 0.5) { legs.add(Math.sign(side)); assert.ok(Math.sign(side) === Math.sign(position.getZ(i)) && position.getY(i) < 0.7, `${who}: нога не с той стороны, ${position.getY(i).toFixed(2)}, ${position.getZ(i).toFixed(3)}`); } }
            assert.equal(legs.size, still.includes(who) ? 0 : 2, `${who}: ноги ${[...legs]}`);
        });
    });
    // Инстансы делят индексы модели, а не рисуют россыпь вершин
    const g = gather(read('man').filter((p) => p.level === 'lo')); assert.equal(dressed(g, 3, ['aLook', 'aCoat']).index, g.index);
    // Седина достаётся старикам, а доли в наборе — кому сказано
    let dice = 1; const rand = () => { dice = (dice * 16807) % 2147483647; return dice / 2147483647; };
    for (let i = 0; i < 200; i += 1) { const lot = lotOf(rand, true); assert.ok(lot >= 0 && lot < 1 && (lot * 7) % 1 > 0.9, `жребий старика ${lot}`); }
    const drawn = Array.from({ length: 1000 }, (_, i) => pickWho({ suit: 3, hood: 1 }, i / 1000)); assert.equal(drawn.filter((w) => w === 'suit').length, 750);
    const env = { uNoise: { value: null }, uTime: { value: 0 }, uSunDir: { value: null }, uSunCol: { value: null } }; const [walker, swimmer] = [createPeople(env), createPeople(env, { stroke: true })];
    assert.notEqual(walker.material.customProgramCacheKey(), swimmer.material.customProgramCacheKey());
    const { ShaderLib } = await import('three'); const build = (m, kind) => { const shader = { uniforms: {}, vertexShader: ShaderLib[kind].vertexShader, fragmentShader: ShaderLib[kind].fragmentShader }; m.onBeforeCompile(shader); return shader; };
    [[walker.material, 'standard'], [walker.shadow, 'depth']].forEach(([m, kind]) => { const shader = build(m, kind); assert.ok(shader.vertexShader.includes('strike(') && shader.uniforms.uNeck, `${kind}: шаг не встроен`); });
    // Свет города встраивается целиком, и ни одна величина не объявлена дважды
    const cities = { TOKYO: 'tokyo', MUMBAI: 'mumbai', SZ: 'shenzhen', AMS: 'amsterdam' };
    for (const [name, file] of Object.entries(cities)) {
        const mod = await lib(`lib/shaders/${file}`); const city = mod[`${name}_FOLK`]; const { fragmentShader, uniforms } = build(createPeople(mod[name], { city }).material, 'standard');
        assert.ok(!fragmentShader.includes('CITY_LIGHT') && fragmentShader.includes(city.light.trim().slice(0, 40)), `${name}: свет города потерян`);
        const declared = [...fragmentShader.matchAll(/^\s*uniform \w+ (u[A-Z]\w*);/gm)].map((m) => m[1]); assert.equal(new Set(declared).size, declared.length, `${name}: величина объявлена дважды`);
        declared.forEach((u) => assert.ok(uniforms[u], `${name}: ${u} не передан`));
    }
});

test('Дубай: старый рынок стоит у озера, петли прогулки не задевают лежаков, парапет смотрит внутрь', () => {
    const t = mods.dubai; const plan = t.planCity(); const old = plan.filter((b) => b.souk && !b.roof);
    assert.ok(old.length >= 14, `домов на рынке ${old.length}`); old.forEach((b) => assert.ok(t.lakeAt(b.x, b.z) > 12 && b.x > t.coast(b.z) + 15, 'дом рынка в воде'));
    assert.ok(plan.filter((b) => b.podium).length > 12);
    const rows = [...new Set(t.LOUNGERS.map((l) => l.z))]; [[4.15, 5.95], [9.9, 11.7], [12.9, 14.7]].flat().forEach((z) => rows.forEach((r) => assert.ok(z < r - 0.6 || z > r + 2.0, `тропа ${z} идёт по лежакам ряда ${r}`)));
    // Одна стена с парапетом: полка вверх, изнанка — к середине крыши
    const box = t.cityGeometry([{ x: 0, z: 0, tone: '#ffffff', style: 4, seed: 1, shift: 0, rings: [[0, 1], [5, 1], [6, 1], [6, 0.8, true], [5.1, 0.8, true]].map(([y, k, lip]) => ({ y, lip, pts: [[4, -4], [4, 4], [-4, 4], [-4, -4]].map(([a, b]) => [a * k, b * k]) })) }]);
    const { position: p, normal: n } = box.attributes; let [shelf, inner] = [0, 0];
    for (let i = 0; i < p.count; i += 3) { const at = [0, 1, 2].map((k) => (p.array[i * 3 + k] + p.array[i * 3 + 3 + k] + p.array[i * 3 + 6 + k]) / 3); if (at[1] > 5.99 && n.getY(i) > 0.9) shelf += 1; else if (Math.max(Math.abs(at[0]), Math.abs(at[2])) < 3.3 && Math.abs(n.getY(i)) < 0.1 && at[1] > 5) { inner += 1; assert.ok(n.getX(i) * at[0] + n.getZ(i) * at[2] < 0, 'изнанка парапета светится наружу'); } }
    assert.ok(shelf === 8 && inner === 8, `полка ${shelf}, изнанка ${inner}`);
});

test('Звери джунглей: обе подробности целы, волосы растут из шерсти, у ягуара розетки', async () => {
    const { readSolids } = await lib('lib/solids'); const { assemble, roots } = await lib('lib/beastAssets'); const { SPOT_ROW, coatField, spotShape } = await lib('lib/beastCoat'); const { KINDS, createBeast } = await lib('lib/shaders/beasts');
    const read = (name) => { const f = readFileSync(`public/models/${name}`); return readSolids(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); };
    const [full, lo] = [read('beasts.bin'), read('beasts-lo.bin')]; const tris = (list) => list.reduce((n, p) => n + p.indices / 3, 0);
    assert.deepEqual(lo.map((p) => p.name), full.map((p) => p.name)); assert.ok(tris(lo) < tris(full) * 0.62, `лёгкая копия ${tris(lo)} из ${tris(full)}`);
    assert.deepEqual([...new Set(full.map((p) => p.beast))].sort(), Object.keys(KINDS).sort(), 'у зверя нет настроек или настройкам не досталось зверя');
    [...full, ...lo].forEach((p) => {
        // Файл хранит координаты в 16 битах: вылезшая за край точка ушла бы на другую сторону
        let far = 0; for (let f = 0; f < p.index.length; f += 3) for (let c = 0; c < 3; c += 1) { const v = [0, 1, 2].map((k) => p.position[p.index[f + k] * 3 + c]); far = Math.max(far, Math.max(...v) - Math.min(...v)); }
        assert.ok(far < 0.75, `${p.name}: треугольник ${far.toFixed(2)} м`); assert.ok([p.tint, p.rig, p.comb].every((a) => a.length === p.vertices * 4 && a.every((v) => v >= 0 && v <= 1)), p.name);
        if (p.name === p.beast) assert.ok(p.bones?.neck && p.bones.tail && p.bones.ears, `${p.name}: нет опор`);
    });
    const jaguar = full.filter((p) => p.beast === 'jaguar'); const main = jaguar.find((p) => p.name === 'jaguar');
    roots(main, 400).forEach(({ face, w }) => { assert.ok(Math.abs(w[0] + w[1] + w[2] - 1) < 1e-9); assert.ok([0, 1, 2].some((k) => main.comb[main.index[face * 3 + k] * 4 + 3] > 0.03), 'волос на голой коже'); });
    const g = assemble(jaguar, 300); const { full: whole, lite } = g.userData.spans; assert.equal(whole[1] - lite[1], 900); assert.equal(g.index.count, whole[1]);
    assert.ok(g.index.array.slice(0, lite[1]).every((v) => g.attributes.aHair.getY(v) === 0) && g.index.array.slice(lite[1]).every((v) => g.attributes.aHair.getY(v) > 0), 'кожа и волосы перепутаны');
    assert.equal(assemble(jaguar).userData.spans, undefined);
    // Голова поворачивается целиком, круп — ни на волос
    const weight = (test) => { const list = []; for (let i = 0; i < main.vertices; i += 1) if (test(main.position[i * 3], main.position[i * 3 + 1])) list.push(main.rig[i * 4]); return list; };
    assert.ok(weight((x, y) => x > 0.85 && y > 0.45).every((v) => v > 0.95), 'морда отстаёт от головы'); assert.ok(weight((x) => x < 0.2).every((v) => v === 0), 'за головой тянется спина');
    // Узор: розетка — кайма вокруг рыжего нутра, пятно сплошное; каждое легло на кожу
    const [ring, blot] = [spotShape(0, 0.06, 0.1, 0.0002, 0), spotShape(1, 0.02, 0.3, 0, 0)]; assert.ok(ring[0] < 0 && ring[1] === 1 && blot[0] > 0.01);
    assert.ok(main.spots.length % SPOT_ROW === 0 && main.spots.length / SPOT_ROW > 300); const step = 0.02; const { data, size, lo: from } = coatField(main.spots, { lo: [-1, -0.6, -0.5], hi: [1.2, 0.9, 0.5] }, step);
    let black = 0; for (let s = 0; s < main.spots.length; s += SPOT_ROW) if (main.spots[s + 10] === 1 && main.spots[s + 9] > 150) { const at = [0, 1, 2].map((k) => Math.round((main.spots[s + k] / 1000 - from[k]) / step)); black += data[(at[0] + size[0] * (at[1] + size[1] * at[2])) * 2] > 110 ? 1 : -9; }
    assert.ok(black > 60, `пятна мимо кожи: ${black}`);
    const env = { uNoise: { value: {} }, uTime: { value: 0 }, uSunDir: { value: null }, uSunCol: { value: null }, uAmbient: { value: null } };
    const keys = Object.values(KINDS).map((kind) => createBeast(env, { rig: main.bones, ...kind }).material.customProgramCacheKey()); assert.ok(new Set(keys).size >= 5, 'разные шкуры делят один шейдер');
});

test('Сшивка: треугольники те же до бита, общих вершин больше нет, чужое не тронуто', async () => {
    const { weld, weldScene } = await lib('lib/weld'); const { canopyGeometry } = await lib('lib/jungleForms'); const { mooseGeometry } = await lib('lib/borealForms'); const THREE = await import('three');
    const corners = (g) => { const names = Object.keys(g.attributes).sort(); const n = (g.index ?? g.attributes.position).count; const at = (i) => (g.index ? g.index.getX(i) : i); return Array.from({ length: n }, (_, i) => names.map((k) => { const a = g.attributes[k]; return Array.from(a.array.subarray(at(i) * a.itemSize, (at(i) + 1) * a.itemSize)).join(); }).join('|')); };
    [canopyGeometry(1, 1), mooseGeometry()].forEach((g) => {
        const was = corners(g); assert.ok(weld(g)); assert.deepEqual(corners(g), was); const { count } = g.attributes.position;
        assert.ok(count < was.length * 0.7, `осталось ${count} из ${was.length}`); assert.equal(count, new Set(was).size, 'одинаковые вершины остались'); assert.equal(weld(g), false, 'вторая сшивка ничего не меняет');
    });
    // Краски экземпляров, изменчивые точки и сетки со своим списком остаются как были
    const car = canopyGeometry(2, 0); const paint = new THREE.InstancedBufferAttribute(new Float32Array(8), 4); car.setAttribute('aPaint', paint); assert.ok(weld(car)); assert.equal(car.attributes.aPaint, paint);
    const live = canopyGeometry(2, 0); live.attributes.position.setUsage(THREE.DynamicDrawUsage); assert.equal(weld(live), false);
    const ready = new THREE.SphereGeometry(1, 12, 8); const { index } = ready; const dust = new THREE.Points(canopyGeometry(3, 0)); const scene = new THREE.Group(); scene.add(new THREE.Mesh(ready), dust, new THREE.Mesh(canopyGeometry(3, 0)));
    weldScene(scene); assert.equal(ready.index, index); assert.equal(dust.geometry.index, null); assert.ok(scene.children[2].geometry.index);
});

test('Земля по делу: без щелей, верхом вверх, на глаз та же, а треугольников в разы меньше', async () => {
    const { thinGrid, TERRAIN } = await lib('lib/terrain'); const { duneGeometry } = await lib('lib/duneForms'); const { seabedGeometry } = await lib('lib/oceanForms'); const { landGeometry } = await lib('lib/cairoForms'); const THREE = await import('three');
    const eye = [2, 6.8, 33]; const full = duneGeometry(128); const thin = thinGrid(full, eye, TERRAIN.low); const { array } = thin.index; const pos = thin.attributes.position;
    assert.ok(array.length < full.index.count * 0.6, `осталось ${array.length / 3}`); assert.equal(new Set(array).size, pos.count, 'лишние вершины');
    // У каждого ребра два хозяина, у края — один и только на самом краю
    const edges = new Map(); let area = 0; const at = (v, c) => pos.array[v * 3 + c];
    for (let f = 0; f < array.length; f += 3) {
        const [a, b, c] = [array[f], array[f + 1], array[f + 2]]; const up = (at(b, 2) - at(a, 2)) * (at(c, 0) - at(a, 0)) - (at(b, 0) - at(a, 0)) * (at(c, 2) - at(a, 2)); assert.ok(up > 0, 'треугольник вывернут'); area += up / 2;
        [[a, b], [b, c], [c, a]].forEach(([u, v]) => { const key = `${Math.min(u, v)}-${Math.max(u, v)}`; edges.set(key, (edges.get(key) ?? 0) + 1); });
    }
    const [lx, hx, lz, hz] = [0, 2].flatMap((c) => { let lo = 1e9; let hi = -1e9; for (let v = 0; v < pos.count; v += 1) { lo = Math.min(lo, at(v, c)); hi = Math.max(hi, at(v, c)); } return [lo, hi]; }); assert.ok(Math.abs(area - (hx - lx) * (hz - lz)) < 1, 'земля с дырой');
    edges.forEach((n, key) => { const [u, v] = key.split('-').map(Number); const rim = [[0, lx], [0, hx], [2, lz], [2, hz]].some(([c, e]) => at(u, c) === e && at(v, c) === e); assert.equal(n, rim ? 1 : 2, 'щель'); });
    // Высота под любой точкой прежняя: проверяем лучом сверху узлы полной сетки
    const mesh = new THREE.Mesh(thin); const ray = new THREE.Raycaster(); const down = new THREE.Vector3(0, -1, 0); const P = new THREE.Vector3(); const whole = full.attributes.position;
    for (let v = 5; v < whole.count; v += 397) {
        P.fromBufferAttribute(whole, v); const { x, y, z } = P; if (Math.abs(x) > hx - 1 || z < lz + 1 || z > hz - 1) continue; ray.set(P.setY(200), down); const [hit] = ray.intersectObject(mesh); assert.ok(hit, 'дыра');
        const away = Math.max(2, Math.hypot(x - eye[0], y - eye[1], z - eye[2])); assert.ok(Math.abs(hit.point.y - y) < away * TERRAIN.low.gap * 6, `земля сдвинулась на ${Math.abs(hit.point.y - y).toFixed(2)} в ${away.toFixed(0)} м`);
    }
    const bed = thinGrid(seabedGeometry(64), eye, TERRAIN.high); assert.equal(bed.attributes.aZone.count, bed.attributes.position.count, 'метки рифа потеряны');
    const city = landGeometry(false); assert.equal(thinGrid(city, eye), city, 'городскую землю не трогаем'); const odd = duneGeometry(50); assert.equal(thinGrid(odd, eye), odd, 'не делится — оставляем');
});

test('Земля по делу: отвесный лист ледника тоже без щелей, и ни одна грань не вывернута', async () => {
    const { thinGrid, TERRAIN } = await lib('lib/terrain'); const { glacierGeometry } = await lib('lib/arcticForms');
    const full = glacierGeometry(192, 64); const thin = thinGrid(full, [1, 6, 30], TERRAIN.low); const { array } = thin.index;
    assert.ok(array.length < full.index.count * 0.85, `осталось ${array.length / 3} из ${full.index.count / 3}`); assert.equal(thin.attributes.aDeep.count, thin.attributes.position.count);
    // Соседи по ребру обходят его навстречу друг другу; одинокое ребро бывает только у края листа
    const edges = new Map(); for (let f = 0; f < array.length; f += 3) [[0, 1], [1, 2], [2, 0]].forEach(([i, j]) => { const key = `${array[f + i]}-${array[f + j]}`; assert.ok(!edges.has(key), 'грань вывернута'); edges.set(key, 1); });
    let rim = 0; edges.forEach((_, key) => { if (!edges.has(key.split('-').reverse().join('-'))) rim += 1; }); assert.ok(rim <= 2 * (192 + 64), `рваный край: ${rim}`);
});

test('Простой двойник: сама форма — для глаз, тень и отражение рисуются вторым отрезком', async () => {
    const { withLite } = await lib('lib/detail'); const { spruceGeometry, aspenGeometry, mushroomGeometry } = await lib('lib/borealForms'); const { weld } = await lib('lib/weld');
    const [full, lite] = [spruceGeometry(1, 1), spruceGeometry(1, 0.25)]; const [n, m] = [full, lite].map((g) => g.attributes.position.count); const both = withLite(full, lite);
    assert.ok(m < n * 0.2, `двойник не проще: ${m} из ${n}`); assert.deepEqual(both.userData.spans, { full: [0, n], lite: [n, m] }); assert.deepEqual(both.drawRange, { start: 0, count: n });
    assert.deepEqual(both.attributes.aLeaf.array.slice(n * 3), lite.attributes.aLeaf.array);
    // Сшивка вершин отрезков не сдвигает
    const last = Array.from(both.attributes.position.array.slice(-3)); assert.ok(weld(both)); assert.equal(both.index.count, n + m); const v = both.index.getX(n + m - 1); assert.deepEqual([0, 1, 2].map((k) => both.attributes.position.array[v * 3 + k]), last);
    // Рост у всех подробностей один: дерево не прыгает, когда меняется
    const tall = (g) => { g.computeBoundingBox(); return g.boundingBox.max.y; };
    [[spruceGeometry, [1, 0.5, 0.25, 0]], [aspenGeometry, [1, 0.5]]].forEach(([make, levels]) => { const [first, ...rest] = levels.map((d) => tall(make(3, d))); rest.forEach((h) => assert.ok(Math.abs(h - first) < 0.35, `${h} вместо ${first}`)); });
    assert.ok(mushroomGeometry(true, true).attributes.position.count < mushroomGeometry(true).attributes.position.count * 0.3);
});

test('Подробность набора: близкое и крупное — полной формой, далёкое — простой', async () => {
    const { byDetail } = await lib('lib/detail');
    const row = [2, 10, 40, 160].map((z) => ({ p: [0, 0, -z], s: [1, 1, 1] })); const huge = { p: [0, 0, -160], s: [9, 9, 9] }; const grows = { p: [0, 0, -40], s: [0, 0, 0], s2: [6, 6, 6] };
    const [close, far] = byDetail([...row, huge, grows], [0, 0, 0], 1, 0.09);
    assert.deepEqual(close, [row[0], row[1], huge, grows]); assert.deepEqual(far, [row[2], row[3]]);
});

test('Зеркало: полоса воды накрывает всё, что от неё видно, и пуста за спиной', async () => {
    const { bandOf } = await lib('lib/mirror'); const THREE = await import('three'); const P = new THREE.Vector3(); const box = [-20, 26, -44, -6];
    for (let k = 0; k < 16; k += 1) {
        const camera = new THREE.PerspectiveCamera(52, 1.6, 0.1, 1400); const turn = k * 0.39; camera.position.set(Math.sin(turn) * 30, 5, Math.cos(turn) * 30 - 10); camera.lookAt(0, 3, -10); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
        const [x0, y0, x1, y1] = bandOf(camera, box, 0);
        for (let i = 0; i <= 40; i += 1) for (let j = 0; j <= 40; j += 1) {
            P.set(box[0] + (box[1] - box[0]) * (i / 40), 0, box[2] + (box[3] - box[2]) * (j / 40)); const ahead = P.clone().applyMatrix4(camera.matrixWorldInverse).z < -0.1; P.project(camera);
            if (ahead && Math.abs(P.x) <= 1 && Math.abs(P.y) <= 1) assert.ok(P.x >= x0 && P.x <= x1 && P.y >= y0 && P.y <= y1, `вода вне полосы на круге ${k}`);
        }
    }
    const away = new THREE.PerspectiveCamera(52, 1.6, 0.1, 1400); away.position.set(0, 5, 10); away.lookAt(0, 5, 100); away.updateMatrixWorld(); away.updateProjectionMatrix(); const [x0, , x1] = bandOf(away, box, 0); assert.ok(!(x1 > x0), 'воды в кадре нет, а полоса есть');
});

test('Очередь проходов: зеркалу первые, кадру больше, теням всё', async () => {
    const { createSieve } = await lib('lib/inView'); const { mirror } = await lib('lib/mirror'); const THREE = await import('three');
    const spots = [[0, 1, -30], [0, 1, 40], [0, 26, -60], [3, 1, -34]]; const sieve = createSieve(spots.length); const M = new THREE.Matrix4();
    spots.forEach((p, i) => { M.makeTranslation(...p).toArray(sieve.matrices, i * 16); sieve.balls.set([...p, 1], i * 4); sieve.colors.set([i, 0, 0], i * 3); });
    const camera = new THREE.PerspectiveCamera(52, 1.6, 0.1, 1400); camera.position.set(0, 4, 0); camera.lookAt(0, 8, -40); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const out = new Float32Array(64); const colors = new Float32Array(12); const order = () => Array.from({ length: sieve.all }, (_, i) => colors[i * 3]); const world = new THREE.Matrix4();
    mirror.y = 0; mirror.band = [-1, -1, 1, 0.2];
    sieve.sift(camera, world, out, colors, true); assert.deepEqual([sieve.wet, sieve.seen, sieve.all], [2, 3, 4]); assert.deepEqual(order(), [0, 3, 2, 1]);
    sieve.sift(camera, world, out, colors); assert.deepEqual([sieve.wet, sieve.seen, sieve.all], [2, 3, 3], 'без теней невидимое не хранится');
    mirror.y = null; mirror.band = [-1, -1, 1, 1];
});

test('Движущиеся по проходам: кадру — кто виден, воде — кто отразится, теням — чья тень в кадре', async () => {
    const { createWatch, ECHOED, PASS, SHOWN, sortOut } = await lib('lib/inView'); const { mirror } = await lib('lib/mirror'); const THREE = await import('three');
    const camera = new THREE.PerspectiveCamera(52, 1.6, 0.1, 1400); camera.position.set(0, 4, 0); camera.lookAt(0, 4, -40); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    // Низкое солнце справа: тень тянется влево
    const sun = new THREE.DirectionalLight(); sun.position.set(60, 30, -20); sun.target.position.set(0, 0, -20); Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 200 });
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.updateMatrices(sun);
    const watch = createWatch(); mirror.y = 0; mirror.band = [-1, -1, 1, 0]; const see = (x, z, tall = 1.8) => watch.passes(x, 0.9, z, 0.9, tall);
    try {
        watch.aim(camera, sun); assert.equal(see(0, -20), PASS.frame + PASS.water + PASS.shade); assert.equal(see(0, 20), 0, 'за спиной');
        assert.equal(see(24, -20, 6), PASS.shade, 'сам за краем, а тень в кадре'); assert.equal(see(-24, -20, 6), 0, 'и сам за краем, и тень уходит прочь');
        watch.aim(camera, null); assert.equal(see(24, -20, 6), 0); assert.equal(see(0, -20) & PASS.shade, 0, 'теней нет, а места заняты');
        mirror.y = null; watch.aim(camera, null); assert.equal(see(0, -20), PASS.frame);
    } finally { mirror.y = null; mirror.band = [-1, -1, 1, 1]; }
    // Один набор рисует в каждом проходе своё число копий, отражённые лежат первыми
    const mesh = (hooks) => { const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4); return Object.assign(m, hooks); }; const [frame, echo] = [mesh(SHOWN), mesh(ECHOED)]; const lie = [[], []];
    sortOut([frame, echo], [PASS.frame, PASS.shade, PASS.frame + PASS.water + PASS.shade, 0], { show: () => frame, echo: () => echo, put: (m, slot, i) => { lie[m === echo ? 1 : 0][slot] = i; } });
    assert.deepEqual(lie, [[0, 2], [2, 1]]); const eye = { userData: {} }; const glass = { userData: { mirror: true } }; const drawn = (m, c) => { m.onBeforeRender(null, null, c); return m.count; };
    assert.deepEqual([drawn(frame, eye), drawn(frame, glass), drawn(echo, eye), drawn(echo, glass)], [2, 0, 0, 1]); echo.onBeforeShadow(); assert.equal(echo.count, 2);
    sortOut([frame, echo], [0], { show: () => frame, echo: () => echo, put: () => {} }); assert.ok(!frame.visible && !echo.visible, 'пустой набор рисуется');
});

test('Зеркало и тени по очереди: в городе без воды тени через кадр, помеченное DRY не отражается', async () => {
    const { easeMirror, mirror, shadowTurn } = await lib('lib/mirror'); const { frame } = await lib('lib/frame'); const { DRY } = await lib('lib/optics'); const THREE = await import('three'); const was = frame.drawn;
    const scene = new THREE.Scene(); const [wet, dry] = [new THREE.Group(), new THREE.Group()]; dry.userData = DRY; scene.add(wet, dry); let seen = null;
    const water = easeMirror({ camera: new THREE.PerspectiveCamera(), getRenderTarget: () => ({ width: 10, height: 10, scissor: new THREE.Vector4() }), onBeforeRender: () => { seen = [wet.visible, dry.visible]; } });
    try {
        frame.drawn = 2; assert.ok(shadowTurn(true) && shadowTurn(), 'первые кадры — целиком');
        frame.drawn = 11; assert.ok(!shadowTurn(true) && shadowTurn(false)); frame.drawn = 12; assert.ok(shadowTurn(true));
        mirror.y = 0; water.onBeforeRender(null, scene); assert.equal(seen, null, 'чужая очередь'); frame.drawn = 13; assert.ok(!shadowTurn()); water.onBeforeRender(null, scene);
        assert.deepEqual(seen, [true, false]); assert.ok(dry.visible, 'спрятанное не вернулось');
    } finally { mirror.y = null; frame.drawn = was; }
});

test('Простые копии: машина тех же размеров втрое легче, тень с крупных граней, пояса по росту', async () => {
    const { cabGeometry } = await lib('lib/newyorkForms'); const { boldFirst, byAway, spanned } = await lib('lib/detail'); const { carGeometry } = mods.city; const size = (g) => { g.computeBoundingBox(); const { min, max } = g.boundingBox; return [...min, ...max]; };
    [...[0, 1, 2, 3].map((k) => [carGeometry, k]), ...[1, 2, 4].map((k) => [cabGeometry, k])].forEach(([shape, k]) => {
        const [full, plain] = [shape(k), shape(k, { plain: true })]; const [a, b] = [size(full), size(plain)]; a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.09, `${shape.name} ${k}: габарит ${v.toFixed(2)} стал ${b[i].toFixed(2)}`));
        assert.ok(plain.attributes.position.count < full.attributes.position.count * 0.55, `${shape.name} ${k}: ${plain.attributes.position.count} против ${full.attributes.position.count}`);
        const p = full.attributes.position.array; for (let i = 0; i < p.length; i += 9) assert.ok(Math.hypot((p[i + 4] - p[i + 1]) * (p[i + 8] - p[i + 2]) - (p[i + 5] - p[i + 2]) * (p[i + 7] - p[i + 1]), (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]), (p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i])) > 1e-9, 'грань без площади');
    });
    const { packer } = mods.city; const t = packer(); t.box(0, 0, 0, 0.1, 0.1, 0.1, '#ff0000'); t.box(5, 0, 0, 4, 4, 4, '#00ff00'); const g = t.done(); const before = [...g.attributes.position.array].sort((a, b) => a - b); boldFirst(g, [0, 2, 20], 0.05);
    assert.deepEqual([...g.attributes.position.array].sort((a, b) => a - b), before, 'грани потерялись'); assert.deepEqual(g.userData.spans, { full: [0, 72], lite: [0, 36] }); assert.ok(g.attributes.color.getY(0) > 0.9 && g.attributes.color.getX(71) > 0.9, 'краска не пошла за гранью');
    const pass = spanned(g); pass.onBeforeShadow(); assert.equal(g.drawRange.count, 36); pass.onBeforeRender(); assert.equal(g.drawRange.count, 72);
    assert.deepEqual(byAway([{ p: [0, 0, -40], s: [1, 1, 1] }, { p: [0, 0, -40], s: [0.5, 0.5, 0.5] }, { p: [0, 0, -300] }], [0, 0, 0], [50, 100]).map((l) => l.length), [1, 1, 1]);
});

test('Раскладка места: ближнее первым, ни одна грань не потеряна', async () => {
    const { frontFirst, layScene } = await lib('lib/lay'); const THREE = await import('three'); const { packer } = mods.city; const eye = new THREE.Vector3(0, 0, 10);
    const row = () => { const t = packer(); [-300, -5, -90, -20].forEach((z) => t.box(0, 0, z, 2, 2, 2, '#ffffff')); return t.done(); };
    const corners = (g) => Array.from({ length: g.index ? g.index.count / 3 : g.attributes.position.count / 3 }, (_, f) => [0, 1, 2].flatMap((k) => { const v = g.index ? g.index.getX(f * 3 + k) : f * 3 + k; return [0, 1, 2].map((a) => g.attributes.position.getComponent(v, a)); }).join());
    const away = (g) => corners(g).map((c) => { const n = c.split(',').map(Number); return Math.hypot((n[0] + n[3] + n[6]) / 3, (n[1] + n[4] + n[7]) / 3, (n[2] + n[5] + n[8]) / 3 - 10); });
    const [was, now] = [row(), row()]; const mean = frontFirst(now, eye); assert.deepEqual(corners(now).sort(), corners(was).sort());
    away(now).reduce((a, b) => { assert.ok(b > a * 0.92, `после ${a.toFixed(0)} м нарисовано ${b.toFixed(0)} м`); return b; }); assert.ok(mean > 10 && mean < 40, `среднее ${mean}`);
    // Отрезки, которые рисуются порознь, остаются на своих местах
    const { withLite } = await lib('lib/detail'); const pair = withLite(row(), row()); const spans = structuredClone(pair.userData.spans); const [from, count] = spans.lite; const part = (g) => corners(g).slice(from / 3, (from + count) / 3).sort();
    const before = part(pair); assert.notEqual(frontFirst(pair, eye), null); assert.deepEqual(pair.userData.spans, spans); assert.deepEqual(part(pair), before);
    // Очередь получает только тот, у кого её не было
    const scene = new THREE.Scene(); const solid = new THREE.MeshBasicMaterial(); const add = (z, order = 0, material = solid) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(), material); m.position.z = z; m.renderOrder = order; scene.add(m); return m; };
    const [far, near, own, glass] = [add(-200), add(0), add(-50, 8), add(-50, 0, new THREE.MeshBasicMaterial({ transparent: true }))]; layScene(scene, eye);
    assert.ok(near.renderOrder > 0 && near.renderOrder < far.renderOrder && far.renderOrder < 1); assert.equal(own.renderOrder, 8); assert.equal(glass.renderOrder, 0);
    const twin = new THREE.Mesh(near.geometry, solid); scene.add(twin); layScene(scene, eye); assert.equal(twin.renderOrder, near.renderOrder, 'двойник встаёт туда же');
    const once = near.renderOrder; layScene(scene, new THREE.Vector3(0, 0, 500)); assert.equal(near.renderOrder, once, 'второй раз не раскладываем');
});

test('Листва в два прохода: вырез и цвет одной программой, в лёгком режиме один', async () => {
    const { cutFirst } = await lib('lib/leafCut'); const THREE = await import('three');
    const make = () => {
        const m = new THREE.MeshStandardMaterial({ alphaTest: 0.5 });
        m.onBeforeCompile = (shader) => { shader.uniforms.own = { value: 1 }; };
        m.customProgramCacheKey = () => 'leaf';
        return m;
    };
    const leaf = cutFirst(make, true);
    const { cut } = leaf.userData;
    const uniforms = [cut, leaf].map((m) => { const shader = { uniforms: {} }; m.onBeforeCompile(shader); return shader.uniforms; });
    assert.deepEqual(uniforms.map((u) => [u.uCut.value, u.own.value]), [[1, 1], [0, 1]]);
    // Разойдись программы — вершины округлились бы по-разному, и глубина не совпала бы
    assert.equal(cut.customProgramCacheKey(), leaf.customProgramCacheKey());
    assert.deepEqual(cut.defines, leaf.defines);
    assert.ok(!cut.colorWrite && cut.depthWrite && leaf.colorWrite);
    assert.equal(leaf.depthFunc, THREE.EqualDepth);
    let gone = 0;
    cut.addEventListener('dispose', () => { gone += 1; });
    leaf.dispose();
    assert.equal(gone, 1);
    const plain = cutFirst(make, false);
    assert.ok(!plain.userData.cut && !('CUT_FIRST' in plain.defines));
});

test('Вода вырезана формой: каналы открыты, берега сухие', () => {
    const [a, d] = [mods.amsterdam, mods.dubai];
    // Есть ли над точкой (u, v) хоть одна грань; k — какие две оси формы лежат в плоскости
    const covers = (g, u, v, [i, j]) => { const { array: p } = g.attributes.position; const n = g.index ? g.index.count : p.length / 3; for (let f = 0; f < n; f += 3) { const q = [0, 1, 2].map((c) => (g.index ? g.index.getX(f + c) : f + c) * 3); const s = q.map((o, c) => { const e = q[(c + 1) % 3]; return (p[e + i] - p[o + i]) * (v - p[o + j]) - (p[e + j] - p[o + j]) * (u - p[o + i]); }); if (s.every((x) => x > 0) || s.every((x) => x < 0)) return true; } return false; };
    const at = [-150, -1.6, -130]; const [ground, [banks, spill]] = [a.groundGeometry(false), a.waterGeometry(at, false)];
    [-60, 1, 90, 231, 317].forEach((s) => [-90, -72, -50, -15, -9, 0.4, 9, 15, 40, 72, 90].forEach((off) => {
        const p = a.at(s + 0.37, off); const wet = a.inCanal(off); const where = `s ${s}, off ${off}`;
        assert.equal(covers(ground, p.x, p.z, [0, 2]), !wet, `земля: ${where}`); assert.equal(covers(banks, p.x - at[0], at[2] - p.z, [0, 1]), wet, `вода: ${where}`); assert.ok(covers(spill, p.x - at[0], at[2] - p.z, [0, 1]), `разлив: ${where}`);
    }));
    const outside = a.at(100, a.DIKE.top[1] + 4); assert.ok(!covers(spill, outside.x - at[0], at[2] - outside.z, [0, 1]), 'разлив за дамбой');
    const land = d.landGeometry(false); const [dry, edge] = d.landParts(land); const p = land.attributes.position; const seen = new Set();
    const wetAt = (v) => d.lakeAt(p.getX(v), p.getZ(v)) < 0 || p.getX(v) < d.coast(p.getZ(v)); const faces = (g) => Array.from({ length: g.index.count / 3 }, (_, f) => [0, 1, 2].map((k) => g.index.getX(f * 3 + k)));
    faces(dry).forEach((f) => { seen.add(f.join()); assert.ok(!f.some(wetAt), 'сухая грань в воде'); }); faces(edge).forEach((f) => seen.add(f.join()));
    faces(land).forEach((f) => { if (!seen.has(f.join())) assert.ok(f.every(wetAt), 'пропала грань с сушей'); }); assert.ok(edge.index.count < land.index.count * 0.12, `у воды ${edge.index.count / 3} граней`);
});

test('Длинные звенья волокон: та же нить, меньше точек', async () => {
    const { fiberData, longLinks } = await lib('lib/mindAssets'); const { FIBER, neurons, tracts } = await lib('data/mindPlan');
    const fibers = tracts(0.05); const { index, position } = fiberData(fibers, neurons()); assert.deepEqual(longLinks(fibers.length, 1), index);
    const long = longLinks(fibers.length, 3); assert.equal(long.length, fibers.length * 9 * 6); assert.ok(long.every((v) => v < position.length / 3));
    assert.equal(Math.max(...long.subarray(0, 54)), FIBER * 2 - 1, 'нить обрывается раньше конца');
});

test('Взрыв: кадр не закрашивается десятки раз и заполнен со всех сторон', async () => {
    const { PARTICLES, buildParticles, paint, wideFor } = await lib('lib/bang');
    for (let run = 0; run < 3; run += 1) {
        const cloud = buildParticles();
        for (const [t, k] of [[0, 0], [0.016, 0.005], [0.05, 0.015], [0.1, 0.03], [0.2, 0.06], [0.35, 0.1], [0.6, 0.18], [1, 0.3], [2, 0.6], [3.4, 1]]) {
            const z = 5 + 45 * (1 - (1 - k) ** 4);
            for (const [w, h] of [[1920, 1080], [3840, 2160], [780, 1560]]) { const times = paint(cloud, t, z, w, h); assert.ok(times < 14, `через ${t} с экран ${w}×${h} закрашен ${times.toFixed(0)} раз`); }
        }
        // К концу разлёта в каждой четверти кадра — своя доля вещества
        const parts = [0, 0, 0, 0]; const wide = wideFor(16 / 9); let edge = 0;
        for (let i = 0; i < PARTICLES; i += 1) {
            const far = cloud.rnd[i * 4] * 12.3; const x = cloud.dir[i * 3] * far * wide; const y = cloud.dir[i * 3 + 1] * far;
            parts[(x > 0 ? 1 : 0) + (y > 0 ? 2 : 0)] += 1 / PARTICLES; if (Math.abs(x) > 34) edge += 1 / PARTICLES;
        }
        parts.forEach((p, i) => assert.ok(p > 0.16, `четверть ${i} почти пуста: ${(p * 100).toFixed(0)} %`)); assert.ok(edge > 0.02, `края широкого экрана пусты: ${(edge * 100).toFixed(1)} %`);
    }
});
