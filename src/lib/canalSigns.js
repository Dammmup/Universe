import { latinStrokes } from './latin';

/**
 * Надписи Амстердама одним холстом: лавки, университет, дворец правосудия,
 * полотнище «Закон — это я», вывеска шарлатана. Буквы ломаные, без шрифтов;
 * слова голландские, названия выдуманы.
 */
export const SIGNS = [2048, 1024];

/** Клетка: [x, y, ширина, высота, слово, фон, буквы, доля высоты]. */
const LIST = {
    bakery: [0, 0, 512, 80, 'BAKKERIJ', '#6b1f1c', '#f2dca0', 0.56],
    cheese: [512, 0, 512, 80, 'KAAS', '#d8a41c', '#3a2410', 0.6],
    flowers: [1024, 0, 512, 80, 'BLOEMEN', '#1f4a34', '#f6efe0', 0.56],
    books: [1536, 0, 512, 80, 'BOEKEN', '#1c2c4a', '#f2dca0', 0.56],
    bikes: [0, 80, 512, 80, 'FIETSEN', '#e8e2d0', '#a02a24', 0.56],
    cafe: [512, 80, 512, 80, 'CAFE', '#14201c', '#e8c060', 0.6],
    waffles: [1024, 80, 512, 80, 'STROOPWAFELS', '#8a4a1c', '#fff0d0', 0.5],
    antiques: [1536, 80, 512, 80, 'ANTIEK', '#2a2430', '#d8c8a0', 0.56],
    university: [0, 160, 1024, 128, 'UNIVERSITEIT', '#e4ddcb', '#7a5a24', 0.62],
    palace: [1024, 160, 1024, 106, 'PALEIS VAN JUSTITIE', '#e4ddcb', '#7a5a24', 0.62],
    quack: [0, 288, 1024, 256, 'WONDEROLIE', '#6a2a7a', '#ffd84a', 0.56],
    flat: [0, 544, 1024, 256, 'DE AARDE IS PLAT', '#d8cfb4', '#8a1f1a', 0.5],
    banner: [1024, 288, 1024, 736],
};
export const CELLS = Object.fromEntries(Object.entries(LIST).map(([k, v]) => [k, v.slice(0, 4)]));
/** Клетка в долях текстуры: [u0, v0, u1, v1], v вверх. */
export const cellOf = (name) => { const [x, y, w, h] = CELLS[name]; return [x / SIGNS[0], 1 - (y + h) / SIGNS[1], (x + w) / SIGNS[0], 1 - y / SIGNS[1]]; };
/** Слова на полотнище, строка за строкой. */
export const BANNER = ['DE WET', 'BEN IK'];

const stroke = (ctx, lines, width, style) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.beginPath();
    lines.forEach((l) => l.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))));
    ctx.stroke();
};

export function drawSigns(ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ...SIGNS);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    Object.values(LIST).forEach(([x, y, w, h, word, back, ink, fill]) => {
        if (!word) return;
        ctx.fillStyle = back;
        ctx.fillRect(x, y, w, h);
        ctx.lineWidth = 3;
        ctx.strokeStyle = ink;
        if (h < 100) ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
        stroke(ctx, latinStrokes(word, x, y, w, h, fill), h * 0.115, ink);
    });
    // Полотнище: корона над пустым лицом и приказ под ней
    const [x, y, w, h] = CELLS.banner;
    ctx.fillStyle = '#8a0f14';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#120708';
    ctx.fillRect(x, y, w, 26);
    ctx.fillRect(x, y + h - 40, w, 40);
    const c = x + w / 2;
    ctx.fillStyle = '#f0e6d2';
    ctx.beginPath();
    ctx.ellipse(c, y + 238, 78, 96, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(c - 190, y + 420);
    ctx.quadraticCurveTo(c - 150, y + 318, c - 40, y + 312);
    ctx.lineTo(c + 40, y + 312);
    ctx.quadraticCurveTo(c + 150, y + 318, c + 190, y + 420);
    ctx.fill();
    ctx.beginPath();
    [[-104, 150], [-118, 62], [-62, 108], [0, 44], [62, 108], [118, 62], [104, 150]].forEach(([a, b], i) => (i ? ctx.lineTo(c + a, y + b) : ctx.moveTo(c + a, y + b)));
    ctx.closePath();
    ctx.fillStyle = '#e0b040';
    ctx.fill();
    BANNER.forEach((word, i) => stroke(ctx, latinStrokes(word, x + 60, y + 440 + i * 126, w - 120, 118, 0.74), 21, '#f0e6d2'));
}
