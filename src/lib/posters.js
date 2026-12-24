import { hindiStrokes, stroke } from './devanagari';
import { seededRandom } from './geo';
import { latinStrokes } from './latin';

/**
 * Вывески и рисованная афиша Мумбаи одним холстом. Афиша — как их писали
 * кистью: два лица, тёплый свет, синие тени. Фильм называется «Саван» —
 * месяц дождей, кинотеатр — «Сапна», мечта.
 */
export const BOARDS = [2048, 1024];
/** Места на холсте: [x, y, ширина, высота] в пикселях. */
export const CELLS = {
    poster: [0, 0, 1152, 768],
    small: [1152, 0, 448, 640],
    neon: [1600, 0, 448, 200],
    tall: [1600, 200, 112, 440],
    title: [1712, 200, 336, 440],
    marquee: [0, 768, 1152, 128],
    clinic: [0, 896, 900, 128],
    station: [900, 896, 560, 128],
    chai: [1460, 896, 400, 128],
    cross: [1860, 896, 128, 128],
    wall: [1152, 640, 896, 256],
};
/** Клетка в долях текстуры: [u0, v0, u1, v1], v вверх. */
export const cellOf = (name) => { const [x, y, w, h] = CELLS[name]; return [x / BOARDS[0], 1 - (y + h) / BOARDS[1], (x + w) / BOARDS[0], 1 - y / BOARDS[1]]; };

const path = (ctx, points) => {
    ctx.beginPath();
    points.forEach((p, i) => { if (!i) ctx.moveTo(p[0], p[1]); else if (p.length === 2) ctx.lineTo(p[0], p[1]); else if (p.length === 4) ctx.quadraticCurveTo(...p); else ctx.bezierCurveTo(...p); });
};
const fill = (ctx, points, style) => { path(ctx, points); ctx.closePath(); ctx.fillStyle = style; ctx.fill(); };
/** Мягкое пятно краски. */
const dab = (ctx, x, y, rx, ry, color, power = 1, turn = 0) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${color},${power})`);
    g.addColorStop(0.55, `rgba(${color},${power * 0.45})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
};
const line = (ctx, points, width, style) => { path(ctx, points); ctx.lineWidth = width; ctx.strokeStyle = style; ctx.stroke(); };

const HEAD = [[0, -1.2], [0.62, -1.2, 0.86, -0.72, 0.82, -0.1], [0.8, 0.34, 0.66, 0.68, 0.42, 0.92], [0.28, 1.08, 0.12, 1.14, 0, 1.14], [-0.12, 1.14, -0.28, 1.08, -0.42, 0.92], [-0.66, 0.68, -0.8, 0.34, -0.82, -0.1], [-0.86, -0.72, -0.62, -1.2, 0, -1.2]];

/** Лицо в единицах полуширины головы; свет справа. */
function face(ctx, { x, y, s, turn = 0, man }) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (man) {
        // Плечи, рубашка с поднятым воротником
        fill(ctx, [[-2.1, 2.7], [-1.9, 1.75, -0.95, 1.35], [0.95, 1.35], [1.95, 1.75, 2.2, 2.7]], '#1f4f8a');
        fill(ctx, [[-0.5, 0.7], [0.5, 0.7], [0.62, 1.7], [0, 2.3], [-0.62, 1.7]], '#a8573a');
        dab(ctx, 0.1, 1.15, 0.8, 0.35, '70,20,40', 0.75);
        fill(ctx, [[-0.55, 1.15], [-1.15, 1.45], [-0.5, 2.5], [0, 2.25]], '#2f73b8');
        fill(ctx, [[0.55, 1.15], [1.15, 1.45], [0.5, 2.5], [0, 2.25]], '#5aa3dc');
    } else {
        fill(ctx, [[-1.25, -0.6], [-1.5, 1.1, -1.75, 2.7], [1.75, 2.7], [1.5, 1.1, 1.25, -0.6], [0.9, -1.75, 0, -1.72], [-0.9, -1.75, -1.25, -0.6]], '#1a0f1c');
        fill(ctx, [[-0.36, 0.7], [0.36, 0.7], [0.5, 1.6], [0, 2], [-0.5, 1.6]], '#b8623f');
        dab(ctx, 0, 1.15, 0.6, 0.3, '80,20,50', 0.75);
    }
    [-1, 1].forEach((k) => fill(ctx, [[k * 0.78, -0.2], [k * 1.02, -0.32, k * 0.98, 0.1], [k * 0.94, 0.4, k * 0.74, 0.34]], k > 0 ? '#e09a5e' : '#8a4038'));
    path(ctx, HEAD);
    const skin = ctx.createLinearGradient(-0.9, 0, 0.9, 0);
    (man ? [[0, '#5c2a4a'], [0.28, '#a4502f'], [0.6, '#e08f4c'], [0.86, '#f6bd76'], [1, '#d98a48']] : [[0, '#83405c'], [0.26, '#c9744c'], [0.6, '#f0ae72'], [0.86, '#fcd3a0'], [1, '#e5a068']]).forEach(([t, c]) => skin.addColorStop(t, c));
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Лепка: глазницы, скулы, тень под губой, лоб
    [-1, 1].forEach((k) => { dab(ctx, k * 0.36, -0.2, 0.34, 0.2, '90,30,50', 0.62); dab(ctx, k * 0.6, 0.42, 0.26, 0.5, '110,40,45', man ? 0.55 : 0.28, k * 0.3); dab(ctx, k * 0.44, 0.2, 0.26, 0.16, k > 0 ? '255,214,160' : '205,110,90', 0.6); });
    dab(ctx, 0.2, -0.72, 0.5, 0.3, '255,220,170', 0.5);
    dab(ctx, 0, 0.84, 0.3, 0.1, '100,30,40', 0.5);
    dab(ctx, 0.08, 1, 0.22, 0.12, '255,205,150', 0.45);
    // Нос
    dab(ctx, -0.13, 0.12, 0.13, 0.42, '110,40,45', 0.55);
    dab(ctx, 0.05, 0.05, 0.07, 0.4, '255,226,180', 0.8);
    dab(ctx, 0.03, 0.33, 0.13, 0.1, '255,214,165', 0.8);
    line(ctx, [[-0.17, 0.32], [-0.2, 0.42, -0.08, 0.43], [0, 0.48, 0.09, 0.43], [0.2, 0.42, 0.17, 0.32]], 0.035, '#6a2430');
    ctx.restore();
    // Глаза
    [-1, 1].forEach((k) => {
        const at = (a, b) => [k * (0.36 + a), -0.2 + b];
        fill(ctx, [at(-0.2, 0.05), [...at(-0.02, -0.17), ...at(0.23, -0.03)], [...at(0.02, 0.14), ...at(-0.2, 0.05)]], '#f8efe2');
        ctx.beginPath(); ctx.ellipse(k * 0.36 + 0.02, -0.215, 0.085, 0.092, 0, 0, 7); ctx.fillStyle = man ? '#3a2014' : '#2a1a12'; ctx.fill();
        ctx.beginPath(); ctx.arc(k * 0.36 + 0.05, -0.25, 0.026, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        line(ctx, [at(-0.21, 0.05), [...at(-0.02, -0.18), ...at(man ? 0.23 : 0.3, man ? -0.03 : -0.09)]], man ? 0.045 : 0.07, '#170b10');
        if (!man) line(ctx, [at(-0.18, 0.06), [...at(0.02, 0.15), ...at(0.24, -0.02)]], 0.03, '#2a1018');
        line(ctx, [at(-0.24, man ? -0.24 : -0.26), [...at(0.02, man ? -0.38 : -0.44), ...at(0.32, man ? -0.24 : -0.26)]], man ? 0.12 : 0.06, '#1a0d10');
    });
    // Губы
    const m = man ? 0.62 : 0.66;
    const [lip, low] = man ? ['#8a3434', '#b55248'] : ['#b01838', '#de3a55'];
    const wide = man ? 0.27 : 0.27;
    fill(ctx, [[-wide, m], [-0.1, m - 0.1, -0.03, m - 0.08], [0, m - 0.05, 0.03, m - 0.08], [0.1, m - 0.1, wide, m], [0, m + 0.07, -wide, m]], lip);
    fill(ctx, [[-wide, m], [0, m + 0.07, wide, m], [0.12, m + 0.2, 0, m + 0.19], [-0.12, m + 0.2, -wide, m]], low);
    fill(ctx, [[-wide * 0.8, m + 0.008], [0, m + 0.075, wide * 0.8, m + 0.008], [0, m + 0.02, -wide * 0.8, m + 0.008]], '#f5e6d8');
    dab(ctx, 0.06, m + 0.13, 0.1, 0.035, '255,210,200', 0.8);
    if (man) {
        fill(ctx, [[0, 0.47], [0.14, 0.44, 0.36, 0.64], [0.38, 0.72], [0.2, 0.6, 0, 0.57], [-0.2, 0.6, -0.38, 0.72], [-0.36, 0.64], [-0.14, 0.44, 0, 0.47]], '#170c0e');
        // Причёска с коком и бакенбарды
        fill(ctx, [[-0.88, 0.05], [-1.05, -0.9, -0.7, -1.35], [-0.2, -1.85, 0.45, -1.62], [1.02, -1.45, 0.98, -0.8], [0.96, -0.3, 0.86, 0.05], [0.8, -0.45, 0.68, -0.72], [0.3, -0.78, 0.12, -0.98], [-0.2, -0.72, -0.62, -0.74], [-0.78, -0.4, -0.76, 0.1]], '#130d18');
        [[-0.4, -1.42, 0.3, -1.52], [-0.2, -1.22, 0.55, -1.36], [0.1, -1.08, 0.78, -1.1]].forEach(([a, b, c, d]) => line(ctx, [[a, b], [(a + c) / 2, b - 0.18, c, d]], 0.05, '#4a5f92'));
    } else {
        // Пробор, налобная подвеска, бинди, серьги
        fill(ctx, [[0, -1.24], [-0.62, -1.12, -0.86, -0.2], [-0.98, 0.6, -1.02, 1.2], [-1.3, 0.6, -1.12, -0.7], [-0.8, -1.62, 0, -1.56], [0.8, -1.62, 1.12, -0.7], [1.3, 0.6, 1.02, 1.2], [0.98, 0.6, 0.86, -0.2], [0.62, -1.12, 0, -1.24]], '#160c18');
        [[-1, 0.4], [1, 0.75]].forEach(([k, a]) => [0, 1, 2].forEach((i) => line(ctx, [[k * 0.14, -1.42 + i * 0.05], [k * (0.8 + i * 0.07), -1.25, k * (1 + i * 0.05), -0.2]], 0.03, `rgba(110,90,170,${a - i * 0.12})`)));
        line(ctx, [[0, -1.5], [0, -0.92]], 0.035, '#f6c648');
        [[0, -0.86, 0.085, '#f6c648'], [0, -0.86, 0.045, '#c81e3a'], [0, -0.5, 0.05, '#c8102e']].forEach(([a, b, r, c]) => { ctx.beginPath(); ctx.arc(a, b, r, 0, 7); ctx.fillStyle = c; ctx.fill(); });
        [-1, 1].forEach((k) => { ctx.beginPath(); ctx.arc(k * 0.92, 0.4, 0.09, 0, 7); ctx.fillStyle = '#f6c648'; ctx.fill(); fill(ctx, [[k * 0.92 - 0.17, 0.82], [k * 0.92, 0.36], [k * 0.92 + 0.17, 0.82], [k * 0.92, 0.96, k * 0.92 - 0.17, 0.82]], '#e2a21f'); });
        ctx.beginPath(); ctx.arc(-0.2, 0.36, 0.028, 0, 7); ctx.fillStyle = '#fff3b0'; ctx.fill();
        // Дупатта поверх волос
        const veil = ctx.createLinearGradient(-1.6, 0, 1.6, 0);
        [[0, '#7a0f3f'], [0.5, '#e0305a'], [1, '#ff8a6a']].forEach(([t, c]) => veil.addColorStop(t, c));
        fill(ctx, [[-0.2, -1.68], [-1.15, -1.5, -1.3, -0.4], [-1.4, 0.9, -1.95, 2.7], [-1.1, 2.7], [-1.05, 1.1, -1.1, 0], [-1, -1.2, 0, -1.44], [1, -1.2, 1.1, 0], [1.05, 1.1, 1.1, 2.7], [1.95, 2.7], [1.4, 0.9, 1.3, -0.4], [1.15, -1.75, -0.2, -1.68]], veil);
        line(ctx, [[-1.1, 2.6], [-1.05, 1.1, -1.1, 0], [-1, -1.2, 0, -1.44], [1, -1.2, 1.1, 0], [1.05, 1.1, 1.1, 2.6]], 0.07, '#f6c648');
    }
    ctx.restore();
}

/** Мазки кисти поверх: краска ложится полосами, холст просвечивает. */
function brush(ctx, [x, y, w, h], count, rand) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i += 1) {
        const [a, b, t, l] = [x + rand() * w, y + rand() * h, rand() * 6.3, 10 + rand() * 34];
        line(ctx, [[a, b], [a + Math.cos(t) * l * 0.6, b + Math.sin(t) * l * 0.6 - 5, a + Math.cos(t) * l, b + Math.sin(t) * l]], 2 + rand() * 6, rand() > 0.5 ? 'rgba(255,236,190,0.07)' : 'rgba(40,10,50,0.08)');
    }
    ctx.restore();
}

/** Танцовщица силуэтом: рука вверх, юбка колоколом. */
function figure(ctx, x, y, s, tone, flip) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s * flip, s);
    fill(ctx, [[-0.12, -1], [-0.55, -0.1, -0.7, 0], [0.7, 0], [0.5, -0.2, 0.12, -1]], tone);
    fill(ctx, [[-0.13, -1], [-0.18, -1.5], [0.18, -1.5], [0.13, -1]], '#2a1024');
    line(ctx, [[0.15, -1.45], [0.42, -1.62], [0.34, -2.05]], 0.09, '#2a1024');
    line(ctx, [[-0.15, -1.45], [-0.5, -1.3], [-0.3, -1.02]], 0.09, '#2a1024');
    ctx.beginPath(); ctx.arc(0.02, -1.72, 0.14, 0, 7); ctx.fillStyle = '#2a1024'; ctx.fill();
    ctx.restore();
}

const sunburst = (ctx, [x, y, w, h], cx, cy, tones, rays) => {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.75);
    tones.forEach((c, i) => g.addColorStop(i / (tones.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    for (let i = 0; i < rays; i += 1) { const [a, b] = [(i / rays) * 6.2832, ((i + 0.5) / rays) * 6.2832]; fill(ctx, [[cx, cy], [cx + Math.cos(a) * 1500, cy + Math.sin(a) * 1500], [cx + Math.cos(b) * 1500, cy + Math.sin(b) * 1500]], 'rgba(255,225,130,0.16)'); }
    ctx.restore();
};
const word = (ctx, lines, widths) => widths.forEach(([w, c]) => stroke(ctx, lines, w, c));

export function drawBoards(ctx) {
    const rand = seededRandom(0x5a9a);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ...BOARDS);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const within = (name, draw) => { ctx.save(); const [x, y, w, h] = CELLS[name]; ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); draw(x, y, w, h); ctx.restore(); };

    within('poster', (x, y, w, h) => {
        sunburst(ctx, CELLS.poster, 560, 330, ['#ffd86a', '#ff9a2e', '#e2452a', '#7a1440', '#2a0f3a'], 22);
        // Грозовая туча и ливень слева
        dab(ctx, 120, 90, 420, 190, '30,30,80', 0.85);
        for (let i = 0; i < 70; i += 1) line(ctx, [[rand() * 520, rand() * 500], [rand() * 4 - 14, rand() * 30 + 60]].map((p, k, all) => (k ? [all[0][0] + p[0], all[0][1] + p[1]] : p)), 2, 'rgba(190,215,255,0.28)');
        face(ctx, { x: 770, y: 300, s: 178, turn: 0.07, man: false });
        face(ctx, { x: 345, y: 318, s: 196, turn: -0.05, man: true });
        [[84, 1], [250, -1], [905, 1], [1040, -1]].forEach(([a, f], i) => figure(ctx, a, 748, 74, ['#ffd23a', '#2fb58a', '#ff5a7a', '#ffd23a'][i], f));
        const title = hindiStrokes('सावन', 330, 545, 520, 205, 0.7);
        word(ctx, title, [[44, '#5a0f1f'], [34, '#ffffff'], [24, '#d3122a'], [9, '#ff6a3a']]);
        brush(ctx, [x, y, w, h], 1500, rand);
        line(ctx, [[8, 8], [w - 8, 8], [w - 8, h - 8], [8, h - 8], [8, 8]], 16, '#f1c14a');
    });
    within('small', (x, y, w, h) => {
        sunburst(ctx, CELLS.small, x + 224, 240, ['#bff0ff', '#3aa3c9', '#1c4f8f', '#141a4a'], 16);
        face(ctx, { x: x + 224, y: 235, s: 118, turn: 0.1, man: false });
        word(ctx, hindiStrokes('सपना', x + 20, 470, w - 40, 140, 0.72), [[26, '#3a0a2a'], [17, '#ffe14a']]);
        brush(ctx, [x, y, w, h], 500, rand);
        line(ctx, [[x + 6, 6], [x + w - 6, 6], [x + w - 6, h - 6], [x + 6, h - 6], [x + 6, 6]], 12, '#f1c14a');
    });
    // Неон: ореол, трубка, белая сердцевина
    const neon = (lines, tone, k = 1) => word(ctx, lines, [[30 * k, `rgba(${tone},0.10)`], [20 * k, `rgba(${tone},0.22)`], [12 * k, `rgb(${tone})`], [4 * k, '#fff4ea']]);
    within('neon', (x, y, w, h) => neon(hindiStrokes('सपना', x, y, w, h, 0.68), '255,60,110'));
    within('tall', (x, y, w) => [...'SAPNA'].forEach((sign, i) => neon(latinStrokes(sign, x, y + i * 88, w, 88, 0.68), '70,200,255', 0.8)));
    within('title', (x, y, w, h) => { ctx.fillStyle = '#f6ecd2'; ctx.fillRect(x, y, w, h); word(ctx, hindiStrokes('सावन', x, y + 20, w, 190), [[16, '#b01226']]); word(ctx, latinStrokes('HOUSE', x, y + 220, w, 100, 0.66), [[13, '#1a1a1e']]); word(ctx, latinStrokes('FULL', x, y + 320, w, 100, 0.66), [[13, '#1a1a1e']]); });
    within('marquee', (x, y, w, h) => {
        ctx.fillStyle = '#fff3d6'; ctx.fillRect(x, y, w, h);
        for (let i = 1; i < 3; i += 1) line(ctx, [[x, y + (i * h) / 3], [x + w, y + (i * h) / 3]], 2, '#c9b98f');
        word(ctx, hindiStrokes('सावन', x + 20, y, 300, h, 0.62), [[13, '#b01226']]);
        word(ctx, latinStrokes('SAAVAN', x + 330, y, 380, h, 0.6), [[13, '#1a1a1e']]);
        word(ctx, latinStrokes('HOUSE FULL', x + 720, y, 420, h, 0.5), [[11, '#b01226']]);
    });
    within('clinic', (x, y, w, h) => {
        ctx.fillStyle = '#eef6ee'; ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#0d8a4a'; ctx.fillRect(x, y + h - 14, w, 14); ctx.fillRect(x + 48, y + 22, 26, 78); ctx.fillRect(x + 22, y + 48, 78, 26);
        word(ctx, hindiStrokes('दवाखाना', x + 120, y - 6, 420, h, 0.6), [[12, '#0b5f38']]);
        word(ctx, latinStrokes('CLINIC', x + 560, y - 4, 320, h, 0.54), [[12, '#0b5f38']]);
    });
    within('station', (x, y, w, h) => {
        ctx.fillStyle = '#f7c81e'; ctx.fillRect(x, y, w, h);
        line(ctx, [[x + 8, y + 8], [x + w - 8, y + 8], [x + w - 8, y + h - 8], [x + 8, y + h - 8], [x + 8, y + 8]], 5, '#17140c');
        word(ctx, hindiStrokes('मुंबई', x + 10, y + 4, 220, h, 0.5), [[10, '#17140c']]);
        word(ctx, latinStrokes('MUMBAI', x + 230, y, 320, h, 0.48), [[10, '#17140c']]);
    });
    within('chai', (x, y, w, h) => { ctx.fillStyle = '#a81f1a'; ctx.fillRect(x, y, w, h); word(ctx, hindiStrokes('चाय', x, y, 200, h, 0.62), [[14, '#ffd84a']]); word(ctx, latinStrokes('CHAI', x + 190, y, 200, h, 0.5), [[12, '#fff3d6']]); });
    within('cross', (x, y) => { ctx.fillStyle = '#fff'; ctx.fillRect(x + 46, y + 14, 36, 100); ctx.fillRect(x + 14, y + 46, 100, 36); });
    // Реклама, писанная прямо по стене вдоль железной дороги
    within('wall', (x, y, w, h) => {
        [['#d9d2b8', 0, 896]].forEach(([c, a, b]) => { ctx.fillStyle = c; ctx.fillRect(x + a, y, b, h); });
        [['#1f5fa8', 0], ['#d8351f', 224], ['#f0b41e', 448], ['#1f8a5a', 672]].forEach(([c, a], i) => {
            ctx.fillStyle = c; ctx.fillRect(x + a + 8, y + 16, 208, h - 32);
            const mid = x + a + 112;
            if (i === 0) { ctx.beginPath(); ctx.arc(mid, y + 118, 62, 0, 7); ctx.fillStyle = '#ffe14a'; ctx.fill(); word(ctx, hindiStrokes('चाय', mid - 60, y + 70, 120, 90, 0.7), [[10, '#a81f1a']]); }
            if (i === 1) { word(ctx, hindiStrokes('सपना', mid - 100, y + 30, 200, 110, 0.7), [[13, '#fff3d6']]); word(ctx, latinStrokes('CINEMA', mid - 96, y + 150, 192, 64, 0.62), [[8, '#ffe14a']]); }
            if (i === 2) { [0, 1, 2].forEach((k) => dab(ctx, mid - 50 + k * 50, y + 100, 44, 60, '200,30,60', 0.95)); word(ctx, latinStrokes('SOAP', mid - 96, y + 150, 192, 70, 0.62), [[10, '#7a1440']]); }
            if (i === 3) { figure(ctx, mid, y + 214, 74, '#ffe14a', 1); }
        });
        brush(ctx, [x, y, w, h], 700, rand);
    });
}
