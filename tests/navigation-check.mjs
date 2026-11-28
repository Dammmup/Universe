/**
 * Навигация по пути: карта пути, клавиши 1–9 и R, адрес места, перелёт к
 * фактору на другом слое и чужой мир по ссылке.
 * Запуск (при запущенном npm run dev): node tests/navigation-check.mjs
 */
import { chromium } from '@playwright/test';

const URL = process.env.SCENE_URL ?? 'http://localhost:5173/';
const problems = [];
const expect = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) problems.push(what); };

const browser = await chromium.launch({ channel: 'chrome', headless: false });

async function open(hash = '') {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
    await page.goto(`${URL}?calm=1${hash}`);
    await page.waitForFunction(() => Boolean(window.realityStore), null, { timeout: 30000 });
    await page.evaluate(() => localStorage.setItem('reality:onboarded', '1'));
    return { ctx, page };
}
/** Ждать, пока путь придёт в нужное состояние: переходы идут под вуалью и
 *  на медленной машине растягиваются, фиксированная пауза здесь врёт. */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 }).then(() => true, () => false);
const state = (page) => page.evaluate(() => {
    const s = window.realityStore.getState();
    return { stage: s.stage, location: s.location, bodyLayer: s.bodyLayer, active: s.activeFactorId, guest: s.guestWorld, hash: window.location.hash };
});

{
    const { ctx, page } = await open();
    await page.evaluate(() => window.realityStore.getState().setStage(1));
    await page.waitForTimeout(2500);

    await page.getByRole('button', { name: /^Клетка/ }).click();
    await until(page, () => window.realityStore.getState().stage === 7 && !window.realityStore.getState().shift);
    let s = await state(page);
    expect(s.stage === 7 && s.hash === '#cell', 'узел карты пути ведёт в клетку и пишет адрес');

    await page.keyboard.press('Digit6');
    await until(page, () => window.realityStore.getState().stage === 5 && !window.realityStore.getState().shift);
    s = await state(page);
    expect(s.stage === 5, 'клавиша 6 — человек');

    await page.evaluate(() => window.realityStore.getState().setActiveFactor('touch'));
    await page.keyboard.press('KeyR');
    expect(await page.evaluate(() => !!window.realityStore.getState().reversedFactors.touch), 'R переворачивает открытый фактор');
    await page.keyboard.press('Escape');

    await page.evaluate(() => window.realityStore.getState().goToFactor('desalination'));
    await until(page, () => window.realityStore.getState().activeFactorId === 'desalination');
    s = await state(page);
    expect(s.stage === 4 && s.location === 'dubai' && s.active === 'desalination', 'перелёт к фактору: человек → Дубай с открытой карточкой');

    await page.evaluate(() => window.realityStore.getState().goToFactor('breathing'));
    await until(page, () => window.realityStore.getState().activeFactorId === 'breathing');
    s = await state(page);
    expect(s.stage === 5 && s.bodyLayer === 2 && s.active === 'breathing', 'перелёт к фактору: Дубай → органы тела');
    await ctx.close();
}

{
    const { ctx, page } = await open('#society/tokyo');
    await until(page, () => window.realityStore.getState().location === 'tokyo');
    const s = await state(page);
    expect(s.stage === 4 && s.location === 'tokyo', 'адрес #society/tokyo открывает Токио');
    await ctx.close();
}

{
    const { ctx, page } = await open('#finale?w=ocean.desalination.war');
    await page.waitForTimeout(3000);
    const s = await state(page);
    const saved = await page.evaluate(() => localStorage.getItem('reality:progress'));
    expect(s.guest && s.stage === 8, 'ссылка на мир открывает чужой мир на итоге');
    expect(!saved || !JSON.parse(saved).reversedFactors?.ocean, 'чужой мир не пишется в своё хранилище');
    await ctx.close();
}

await browser.close();
if (problems.length) {
    console.log(`\n─── Проблемы (${problems.length}) ───`);
    problems.forEach((p) => console.log(p));
}
process.exit(problems.length ? 1 : 0);
