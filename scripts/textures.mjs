/**
 * Пережатие текстур планет: assets-src → public/textures/planets.
 *
 * Исходники (JPEG и PNG из дистрибутива three.js) лежат вне public и в сборку
 * не попадают. Отсюда выходят два набора webp: `hi` в исходном разрешении и
 * `lo` в половинном — какой набор грузить, решает lib/quality.js по машине.
 *
 * Половинный набор нужен не ради трафика, а ради видеопамяти: webp на видеокарте
 * всё равно разворачивается в несжатый RGBA, и карта 2048×1024 занимает там
 * около 11 МБ с мипами. Пять карт — почти полсотни мегабайт, которых у школьной
 * интегрированной видеокарты попросту нет. Половина стороны — четверть памяти.
 *
 * Каналы: шейдер (lib/shaders/earth.js) берёт из маски воды только `.r`, а
 * облака считает как `a * max(rgb)` — поэтому маска уходит в серый, а у облаков
 * альфа умножается на яркость заранее, и получается один серый канал вместо
 * четырёх. Карта цвета, рельефа и огней остаются цветными.
 *
 * Запуск: npm run textures
 */
import sharp from 'sharp';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/textures/planets';
const OUT = 'public/textures/planets';

/**
 * mode: color — как есть; gray — один канал; mask — вода из двух карт;
 * night — огни без синего фона; strip — профиль вдоль строки; starless — свет
 * Млечного Пути без звёзд: на снимке они мажутся при увеличении, а настоящими
 * точками их ставит сцена. hi — ширина карты
 * в полном наборе, если она меньше исходника, lo — в лёгком.
 */
const MAPS = [
    { src: 'earth_blue_marble_4096.jpg', name: 'earth_day', mode: 'color', quality: 84, lo: 2048 },
    // Нормали к артефактам сжатия чувствительнее цвета: рябь на карте рельефа
    // читается как рябь на поверхности
    { src: 'earth_normal_2048.jpg', name: 'earth_normal', mode: 'color', quality: 88, lo: 1024 },
    { src: 'earth_solarsystemscope_3840.jpg', name: 'earth_water', mode: 'mask', quality: 82, lo: 2048 },
    { src: 'earth_night_4096.jpg', name: 'earth_night', mode: 'night', quality: 82, lo: 1024 },
    // Высоты читаются как числа: сжатие с потерями сдвинуло бы берега
    { src: 'earth_topology_2048.png', name: 'earth_height', mode: 'gray', lossless: true, lo: 1024 },
    { src: 'earth_clouds_solarsystemscope_3840.jpg', name: 'earth_clouds', mode: 'gray', quality: 50, lo: 2048 },
    { src: 'moon_1024.jpg', name: 'moon', mode: 'color', quality: 78, lo: 512 },
    // Соседи по системе. Серое — там, где цвет один: его даёт шейдер
    { src: 'mercury_solarsystemscope_3840.jpg', name: 'mercury', mode: 'gray', quality: 64, hi: 2048, lo: 1024 },
    { src: 'venus_clouds_solarsystemscope_3840.jpg', name: 'venus_clouds', mode: 'gray', quality: 72, hi: 2048, lo: 1024 },
    { src: 'venus_ground_solarsystemscope_3840.jpg', name: 'venus_ground', mode: 'gray', quality: 60, hi: 2048, lo: 1024 },
    { src: 'mars_solarsystemscope_3840.jpg', name: 'mars', mode: 'color', quality: 74, hi: 3072, lo: 1536 },
    { src: 'jupiter_solarsystemscope_3840.jpg', name: 'jupiter', mode: 'color', quality: 82, hi: 3072, lo: 1536 },
    { src: 'saturn_solarsystemscope_3840.jpg', name: 'saturn', mode: 'color', quality: 84, hi: 1536, lo: 768 },
    { src: 'neptune_solarsystemscope_2048.jpg', name: 'neptune', mode: 'color', quality: 80, hi: 1024, lo: 512 },
    { src: 'milky_way_eso_3840.jpg', name: 'milky_way', mode: 'starless', quality: 88, hi: 2560, lo: 1280 },
    // Профиль колец: цвет и плотность вдоль радиуса, в высоту — две строки
    { src: 'saturn_ring_solarsystemscope_8192.png', name: 'saturn_ring', mode: 'strip', lossless: true, hi: 2048, lo: 1024 },
];

const gray = (out, info) => sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } });

/**
 * Маска воды. На карте Solar System Scope океан залит ровным синим — берег
 * берётся по близости к этому цвету и выходит резким. Замёрзшие моря там
 * белые, их добавляет старая маска.
 */
async function bakeWater(input) {
    const { data, info } = await sharp(input).resize(4096, 2048).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const old = await sharp(`${SRC}/earth_specular_2048.jpg`).toColourspace('b-w').resize(info.width, info.height).raw().toBuffer();
    const out = Buffer.alloc(info.width * info.height);
    for (let i = 0, p = 0; i < out.length; i += 1, p += 3) {
        const far = Math.hypot(data[p] - 31, data[p + 1] - 58, data[p + 2] - 117);
        const blue = Math.max(0, Math.min(1, 1.5 - far / 40));
        // Мелкие солёные озёра на карте бирюзовые, а не синие
        const teal = Math.max(0, Math.min(1, (data[p + 2] - data[p] - 25) / 30));
        const icy = Math.min(data[p], data[p + 1], data[p + 2]) > 150;
        out[i] = Math.round(255 * Math.max(blue, teal, icy ? old[i] / 255 : 0));
    }
    return gray(out, info);
}

/** Огни городов: яркость над синим фоном Black Marble, один канал. */
async function bakeNight(input) {
    const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.alloc(info.width * info.height);
    for (let i = 0, p = 0; i < out.length; i += 1, p += 3) out[i] = data[p];
    return gray(out, info);
}

/**
 * Свет Галактики без звёзд. Медиана убирает мелкие, яркие остаются пятнами —
 * их срезает сравнение с размытой копией. Юпитер, попавший в кадр во время
 * съёмки, слишком велик и для неё: его место закрашивается соседним небом.
 */
const GUEST = { x: 1777, y: 1137, r: 30 };
async function bakeStarless(input) {
    const { data, info } = await sharp(input).removeAlpha().median(7).raw().toBuffer({ resolveWithObject: true });
    const raw = { raw: { width: info.width, height: info.height, channels: 3 } };
    const wide = await sharp(data, raw).blur(22).raw().toBuffer();
    for (let i = 0; i < data.length; i += 1) data[i] = Math.min(data[i], wide[i] * 1.7 + 3);
    for (let y = -GUEST.r; y <= GUEST.r; y += 1) {
        for (let x = -GUEST.r; x <= GUEST.r; x += 1) {
            const near = Math.hypot(x, y); if (near >= GUEST.r) continue;
            const at = ((GUEST.y + y) * info.width + GUEST.x + x) * 3; const from = at + GUEST.r * 2 * 3;
            const k = Math.min(1, (GUEST.r - near) / 10);
            for (let c = 0; c < 3; c += 1) data[at + c] += (data[from + c] - data[at + c]) * k;
        }
    }
    return sharp(data, raw);
}

async function source(map) {
    const file = `${SRC}/${map.src}`;
    if (map.mode === 'mask') return bakeWater(file);
    if (map.mode === 'night') return bakeNight(file);
    if (map.mode === 'starless') return bakeStarless(file);
    if (map.mode === 'strip') return sharp(file).ensureAlpha();
    if (map.mode === 'gray') return sharp(file).toColourspace('b-w');
    return sharp(file);
}

mkdirSync(`${OUT}/lo`, { recursive: true });

const rows = [];
let before = 0;
let hi = 0;
let lo = 0;

for (const map of MAPS) {
    const { width, height } = await sharp(`${SRC}/${map.src}`).metadata();
    const packing = map.lossless ? { lossless: true, effort: 6 } : { quality: map.quality, effort: 6 };
    const origin = statSync(`${SRC}/${map.src}`).size;

    const tall = (w) => (map.mode === 'strip' ? 2 : w / 2);
    const fit = async (w) => (await source(map)).resize(w, tall(w), { fit: 'fill' }).webp(packing).toBuffer();
    const full = map.hi ? await fit(map.hi) : await (await source(map)).webp(packing).toBuffer();
    const half = await fit(map.lo);

    writeFileSync(`${OUT}/${map.name}.webp`, full);
    writeFileSync(`${OUT}/lo/${map.name}.webp`, half);

    before += origin;
    hi += full.length;
    lo += half.length;
    rows.push([`${map.name}.webp`, `${width}×${height}`, origin, full.length, half.length]);
}

const kb = (n) => `${(n / 1024).toFixed(0)} КБ`;
rows.forEach(([name, size, a, b, c]) => {
    console.log(name.padEnd(20), size.padEnd(11), kb(a).padStart(8), '→', kb(b).padStart(8), '| lo', kb(c).padStart(7));
});
console.log(''.padEnd(20, '─'));
console.log('итого'.padEnd(20), ''.padEnd(11), kb(before).padStart(8), '→', kb(hi).padStart(8), '| lo', kb(lo).padStart(7));

// Пути текстур живут в коде — пусть скрипт сам скажет, если они разъехались
const quality = readFileSync('src/lib/quality.js', 'utf8');
const missing = MAPS.filter((m) => !quality.includes(`texturePath('${m.name}')`)).map((m) => m.name);
if (missing.length) {
    console.error('\nНет в lib/quality.js:', missing.join(', '));
    process.exit(1);
}
