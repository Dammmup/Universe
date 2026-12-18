/**
 * Иконки приложения для установки на телефон и рабочий стол: точка
 * сингулярности на чёрном, как в первом кадре. Рисуются из SVG один раз.
 *
 * Запуск: npm run icons
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const OUT = 'public/icons';
mkdirSync(OUT, { recursive: true });

// maskable: значимое — в центральных 80%, система сама обрежет край
const svg = (size, pad) => Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#c8d4ff" stop-opacity="0.55"/>
      <stop offset="0.35" stop-color="#7f8fd8" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="100" height="100" fill="#05060d"/>
  <circle cx="50" cy="50" r="${36 - pad}" fill="url(#glow)"/>
  <circle cx="50" cy="50" r="${9 - pad / 6}" fill="#eef2ff"/>
</svg>`);

const jobs = [
    ['icon-192.png', 192, 0],
    ['icon-512.png', 512, 0],
    ['icon-maskable-512.png', 512, 6],
    ['apple-touch-icon.png', 180, 0],
];
for (const [name, size, pad] of jobs) {
    await sharp(svg(size, pad)).png().toFile(`${OUT}/${name}`);
    console.log(`${OUT}/${name}`);
}
