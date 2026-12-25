/**
 * Окна мест на картах «Природы» и «Общества»: снимки самих диорам.
 *
 * Для каждого места — полоса из пяти квадратов: как есть и с каждым из четырёх
 * факторов по отдельности. Окно на карте показывает не рисунок, а то, что
 * зритель увидит, нырнув туда, и то, что он там уже изменил.
 *
 * Диораму переделали — её полосу нужно переснять:
 *   npm run dev                      (в соседнем окне)
 *   npm run lenses -- tokyo cairo    (без имён — все тринадцать)
 *
 * CHROME — путь к браузеру, если не тот, что ставит Playwright.
 */
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';

const URL = process.env.SCENE_URL ?? 'http://127.0.0.1:5173/';
const OUT = process.env.LENS_OUT ?? 'public/textures/places';
const [W, H] = [512, 320];
/** Сколько секунд сцена приходит к новому состоянию и сколько кадров рисуется после. */
const SETTLE = Number(process.env.LENS_WAIT ?? 7);
const DRAWN = 4;

// Данные берём те же, что в приложении: их грузит Vite
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { ALL_LOCATIONS, NATURE_LOCATIONS } = await vite.ssrLoadModule('/src/data/locations.js');
const { LENS_VIEW, LENS_SIDE } = await vite.ssrLoadModule('/src/data/lensPlan.js');
await vite.close();

const wanted = process.argv.slice(2);
const places = ALL_LOCATIONS.filter((l) => !wanted.length || wanted.includes(l.id));
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
let failed = 0;
for (const place of places) {
    const started = Date.now();
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('reality:onboarded', '1'));
    await page.goto(`${URL}?quality=high#${NATURE_LOCATIONS.includes(place) ? 'nature' : 'society'}/${place.id}`);
    await page.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}' });
    await page.waitForFunction((id) => {
        const s = window.realityStore?.getState();
        return s?.location === id && !s.shift && s.freeLook && window.realityRenderer?.gl.info.render.triangles > 5000;
    }, place.id, { timeout: 90000 });
    // Пока сцена меняется, рисовать её незачем: время идёт, а холст ждёт.
    // Метки и подписи живут на своём слое — в окне им не место.
    const settle = () => page.evaluate(async ([seconds, drawn]) => {
        const { gl, scene } = window.realityRenderer;
        const frame = () => new Promise((next) => { requestAnimationFrame(next); });
        const { render } = gl;
        let picture = null;
        gl.render = () => {};
        const until = performance.now() + seconds * 1000;
        while (performance.now() < until) await frame();
        // Холст можно прочитать только сразу после отрисовки на экран
        let last = false;
        gl.render = (...args) => {
            render.apply(gl, args);
            if (last && !gl.getRenderTarget()) picture = gl.domElement.toDataURL('image/png');
        };
        for (let i = 0; i < drawn; i += 1) {
            scene.traverse((o) => { if (o.layers.mask === 2) o.visible = false; });
            last = i >= drawn - 1;
            await frame();
            if (last && !picture) await frame();
        }
        gl.render = render;
        return picture;
    }, [SETTLE, DRAWN]);

    const view = LENS_VIEW[place.id] ?? {};
    const side = Math.round(H * (view.zoom ?? 1));
    const left = Math.round(Math.min(W - side, Math.max(0, (W - side) * (view.x ?? 0.5))));
    const top = Math.round((H - side) * (view.y ?? 0.5));
    const tiles = [];
    for (const id of [null, ...place.factors]) {
        await page.evaluate((f) => window.realityStore.setState({ reversedFactors: f ? { [f]: true } : {} }), id);
        const shot = Buffer.from((await settle()).split(',')[1], 'base64');
        tiles.push(await sharp(shot).extract({ left, top, width: side, height: side }).resize(LENS_SIDE, LENS_SIDE, { kernel: 'lanczos3' }).toBuffer());
    }
    const file = `${OUT}/${place.id}.webp`;
    const info = await sharp({ create: { width: LENS_SIDE * tiles.length, height: LENS_SIDE, channels: 3, background: '#000' } })
        .composite(tiles.map((input, i) => ({ input, left: i * LENS_SIDE, top: 0 })))
        .webp({ quality: 78, effort: 6 })
        .toFile(file);
    failed += errors.length;
    console.log(place.id.padEnd(10), `${(info.size / 1024).toFixed(0)} кБ`, `${((Date.now() - started) / 1000).toFixed(0)} с`, errors.length ? errors.join('\n') : 'ok');
    await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
