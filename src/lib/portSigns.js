import { stroke } from './devanagari';
import { seededRandom } from './geo';
import { hanziStrokes } from './hanzi';
import { latinStrokes } from './latin';

/**
 * Надписи порта одним холстом. Красный лозунг на крыше цеха — тот самый, что
 * с 1980-х стоит в Шэкоу: «Время — деньги, эффективность — жизнь». Имена на
 * контейнерах выдуманы.
 */
export const SIGNS = [2048, 1024];
export const SLOGAN = '时间就是金钱 效率就是生命';
/** Первая часть — знаками, вторая — латиницей; любой может не быть. */
export const BRANDS = [['鹏城', 'PENG'], ['', 'DELTA'], ['', 'LOTUS'], ['', 'SOUTH SEA'], ['', 'KITE LINE'], ['深圳', 'SZ'], ['', 'TEA HORSE'], ['', 'BAMBOO']];
/** Места на холсте: [x, y, ширина, высота] в пикселях. */
export const CELLS = {
    slogan: [0, 0, 2048, 176],
    made: [0, 176, 1024, 112],
    hull: [1024, 176, 512, 112],
    brands: [0, 288, 1024, 448],
    net: [1024, 288, 512, 320],
    dead: [1536, 288, 512, 320],
    notice: [1024, 608, 512, 320],
    buns: [1536, 608, 256, 128],
};
/** Клетка в долях текстуры: [u0, v0, u1, v1], v вверх. */
export const cellOf = (name) => { const [x, y, w, h] = CELLS[name]; return [x / SIGNS[0], 1 - (y + h) / SIGNS[1], (x + w) / SIGNS[0], 1 - y / SIGNS[1]]; };

/** Лозунг ломаными в своей клетке. */
function sloganStrokes() {
    const [x, y, w, h] = CELLS.slogan;
    return hanziStrokes(SLOGAN, x, y, w, h, 0.9);
}

export function drawSigns(ctx) {
    const rand = seededRandom(0x55e);
    const rect = (name, style) => { ctx.fillStyle = style; ctx.fillRect(...CELLS[name]); return CELLS[name]; };
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ...SIGNS);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    stroke(ctx, sloganStrokes(), 15, '#ff2a16');

    let [x, y, w, h] = rect('made', '#0d4f9e');
    stroke(ctx, hanziStrokes('深圳制造', x + 20, y, 400, h, 0.8), 9, '#ffffff');
    stroke(ctx, latinStrokes('MADE IN SHENZHEN', x + 410, y, 600, h, 0.42), 9, '#ffffff');

    [x, y, w, h] = CELLS.hull;
    stroke(ctx, hanziStrokes('鹏城', x, y, 190, h, 0.8), 8, '#ffffff');
    stroke(ctx, latinStrokes('PENG CHENG', x + 180, y, 330, h, 0.42), 8, '#ffffff');

    // Имена линий: белое по чёрному, цвет даёт сам контейнер
    [x, y] = CELLS.brands;
    BRANDS.forEach(([signs, text], i) => {
        const [bx, by] = [x + (i % 2) * 512, y + Math.floor(i / 2) * 112];
        const wide = signs.length * 96;
        if (signs) stroke(ctx, hanziStrokes(signs, bx + 24, by, wide, 112, 0.88), 9, '#ffffff');
        stroke(ctx, latinStrokes(text, bx + 16 + wide, by, 480 - wide, 112, 0.6), 13, '#ffffff');
    });

    // Экран диспетчерской: город как сеть
    [x, y, w, h] = rect('net', '#031420');
    const nodes = Array.from({ length: 34 }, () => [x + 24 + rand() * (w - 48), y + 24 + rand() * (h - 48), rand()]);
    nodes.forEach((a, i) => nodes.slice(i + 1).forEach((b) => { if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 105) stroke(ctx, [[a, b].map((p) => p.slice(0, 2))], 2, 'rgba(60,190,255,0.55)'); }));
    nodes.forEach(([a, b, k]) => { ctx.fillStyle = k > 0.8 ? '#ffd25a' : '#7fe6ff'; ctx.beginPath(); ctx.arc(a, b, 3 + k * 6, 0, 7); ctx.fill(); });
    ctx.fillStyle = 'rgba(3,20,32,0.82)';
    ctx.fillRect(x + 16, y + 16, 150, 96);
    stroke(ctx, latinStrokes('5G', x + 16, y + 16, 150, 96, 0.66), 11, '#b8f4ff');

    [x, y, w, h] = rect('dead', '#0b1a4a');
    stroke(ctx, hanziStrokes('无信号', x + 40, y + 40, w - 80, h - 80, 0.8), 11, '#dfe6ff');

    // Доска объявлений: листки, исписанные от руки
    [x, y, w, h] = rect('notice', '#6d4a2a');
    for (let i = 0; i < 26; i += 1) {
        const [pw, ph] = [58 + rand() * 34, 72 + rand() * 30];
        ctx.save();
        ctx.translate(x + 46 + (i % 7) * 70, y + 56 + Math.floor(i / 7) * 74);
        ctx.rotate((rand() - 0.5) * 0.24);
        ctx.fillStyle = ['#f4efe0', '#fff6c8', '#f6d8d2', '#dcecf4'][Math.floor(rand() * 4)];
        ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
        for (let k = 0; k < 6; k += 1) stroke(ctx, [[[-pw / 2 + 9, -ph / 2 + 14 + k * 11], [-pw / 2 + 9 + (pw - 18) * (0.5 + rand() * 0.5), -ph / 2 + 14 + k * 11]]], k ? 2.4 : 5, k ? '#4a4a55' : '#b02318');
        ctx.restore();
    }

    // Тележка с паровыми булочками: три булочки и пар
    [x, y, w, h] = rect('buns', '#b3201a');
    [0, 1, 2].forEach((i) => {
        const cx = x + 56 + i * 72;
        ctx.fillStyle = '#fff3df';
        ctx.beginPath();
        ctx.ellipse(cx, y + 88, 30, 24, 0, Math.PI, 0);
        ctx.quadraticCurveTo(cx + 30, y + 106, cx, y + 106);
        ctx.quadraticCurveTo(cx - 30, y + 106, cx - 30, y + 88);
        ctx.fill();
        stroke(ctx, [[[cx - 10, y + 46], [cx - 4, y + 36], [cx - 10, y + 26], [cx - 4, y + 16]], [[cx + 8, y + 46], [cx + 14, y + 36], [cx + 8, y + 26], [cx + 14, y + 16]]], 5, '#ffd9a0');
    });
}
