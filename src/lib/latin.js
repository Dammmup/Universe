/**
 * Латинские буквы ломаными — для вывесок, афиш и бегущей строки. Шрифт
 * на чужом устройстве может оказаться любым, а ломаная везде одинакова.
 * Координаты 0…1, y вниз; ширина знака — в WIDTH, если не 0.62.
 */
const arc = (cx, cy, rx, ry, a, b, n = 8) => Array.from({ length: n + 1 }, (_, i) => {
    const t = ((a + ((b - a) * i) / n) * Math.PI) / 180;
    return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
});
const O = [arc(0.31, 0.5, 0.31, 0.5, 0, 360, 18)];

export const LATIN = {
    A: [[[0, 1], [0.31, 0], [0.62, 1]], [[0.11, 0.66], [0.51, 0.66]]],
    B: [[[0, 0], [0, 1]], [[0, 0], ...arc(0.32, 0.23, 0.25, 0.23, -90, 90), [0, 0.46]], [[0.3, 0.46], ...arc(0.33, 0.73, 0.29, 0.27, -90, 90), [0, 1]]],
    C: [arc(0.33, 0.5, 0.33, 0.5, -48, -312, 14)],
    D: [[[0, 0], [0, 1]], [[0, 0], ...arc(0.24, 0.5, 0.38, 0.5, -90, 90, 12), [0, 1]]],
    E: [[[0.54, 0], [0, 0], [0, 1], [0.54, 1]], [[0, 0.48], [0.46, 0.48]]],
    F: [[[0.54, 0], [0, 0], [0, 1]], [[0, 0.48], [0.45, 0.48]]],
    G: [[...arc(0.33, 0.5, 0.33, 0.5, -48, -360, 16), [0.36, 0.54]]],
    H: [[[0, 0], [0, 1]], [[0.6, 0], [0.6, 1]], [[0, 0.48], [0.6, 0.48]]],
    I: [[[0.06, 0], [0.06, 1]]],
    J: [[[0.44, 0], [0.44, 0.74], ...arc(0.22, 0.74, 0.22, 0.26, 0, 165)]],
    K: [[[0, 0], [0, 1]], [[0.56, 0], [0, 0.58]], [[0.2, 0.4], [0.6, 1]]],
    L: [[[0, 0], [0, 1], [0.52, 1]]],
    M: [[[0, 1], [0, 0], [0.38, 0.72], [0.76, 0], [0.76, 1]]],
    N: [[[0, 1], [0, 0], [0.6, 1], [0.6, 0]]],
    O,
    P: [[[0, 1], [0, 0], ...arc(0.32, 0.28, 0.27, 0.28, -90, 90), [0, 0.56]]],
    Q: [...O, [[0.36, 0.7], [0.64, 1.04]]],
    R: [[[0, 1], [0, 0], ...arc(0.32, 0.26, 0.27, 0.26, -90, 90), [0, 0.52]], [[0.3, 0.52], [0.6, 1]]],
    S: [[...arc(0.29, 0.24, 0.26, 0.24, -35, -270, 9), ...arc(0.29, 0.74, 0.29, 0.26, -90, 145, 9)]],
    T: [[[0, 0], [0.6, 0]], [[0.3, 0], [0.3, 1]]],
    U: [[[0, 0], [0, 0.68], ...arc(0.3, 0.68, 0.3, 0.32, 180, 0), [0.6, 0]]],
    V: [[[0, 0], [0.31, 1], [0.62, 0]]],
    W: [[[0, 0], [0.22, 1], [0.44, 0.2], [0.66, 1], [0.88, 0]]],
    X: [[[0, 0], [0.6, 1]], [[0.6, 0], [0, 1]]],
    Y: [[[0, 0], [0.31, 0.5], [0.62, 0]], [[0.31, 0.5], [0.31, 1]]],
    Z: [[[0.02, 0], [0.58, 0], [0, 1], [0.6, 1]]],
    '&': [[[0.62, 1], [0.14, 0.34], ...arc(0.28, 0.2, 0.17, 0.2, 170, 375, 8), [0.08, 0.6], ...arc(0.25, 0.77, 0.22, 0.23, 190, 60, 8), [0.6, 0.58]]],
    '1': [[[0, 0.2], [0.2, 0], [0.2, 1]]],
    '2': [[...arc(0.29, 0.28, 0.27, 0.28, -170, 25, 8), [0, 1], [0.58, 1]]],
    '4': [[[0.44, 1], [0.44, 0], [0, 0.7], [0.6, 0.7]]],
    '5': [[[0.52, 0], [0.08, 0], [0.04, 0.44], ...arc(0.28, 0.67, 0.29, 0.33, -120, 150, 10)]],
    '7': [[[0, 0], [0.58, 0], [0.2, 1]]],
    '.': [[[0.04, 0.96], [0.05, 1]]],
    '-': [[[0.04, 0.5], [0.4, 0.5]]],
    ' ': [],
};
const WIDTH = { M: 0.76, W: 0.88, I: 0.12, L: 0.52, E: 0.54, F: 0.54, J: 0.44, C: 0.58, 1: 0.2, '.': 0.08, '-': 0.44, ' ': 0.3 };
const SPACE = 0.2;

/** Слова города: на одной улице говорят на десятке языков. */
export const SHOPS = ['DINER', 'BAGELS', 'PIZZA', 'BOOKS', 'JAZZ CLUB', 'TACOS', 'FALAFEL', 'DUMPLINGS', 'BODEGA', 'LAUNDRY', 'RECORDS', 'COFFEE', 'TRATTORIA', 'CURRY', 'BARBER', 'TAILOR'];
/** Афиши и заголовки: пока пресса свободна, каждый экран говорит своё. */
export const NEWS = ['JAZZ TONIGHT', 'VOTE TODAY', 'RAIN BY 7', 'OPEN MIC'];
/** Когда пресса несвободна, все экраны говорят одно. */
export const ORDER = 'TRUST US';
/** Бегущая строка вокруг углового дома: четыре новости, последней — приказ. */
export const TICKER = ['MAYOR FACES QUESTIONS', 'FERRY FARES GO DOWN', 'SCIENTISTS DISAGREE', 'READERS WRITE BACK', 'TRUST US - TRUST US'];

const ROW = 96;
const LINE = 48;
const WORDS = [...SHOPS, ...NEWS, ORDER, ORDER];
const TICKER_TOP = Math.ceil(WORDS.length / 2) * ROW;
/** Атлас: два столбца слов 512×96, под ними строки новостей 1024×48. */
export const PRESS = [1024, TICKER_TOP + TICKER.length * LINE];

/** Место слова i в атласе: [u0, v0, u1, v1], v вверх. Номера: лавки, афиши, приказ. */
export function pressCell(i) {
    const [w, h] = PRESS;
    const [x, y] = [(i % 2) * 512, Math.floor(i / 2) * ROW];
    return [x / w, 1 - (y + ROW) / h, (x + 512) / w, 1 - y / h];
}
export const NEWS_AT = SHOPS.length;
export const ORDER_AT = SHOPS.length + NEWS.length;
/** Верх первой новости и высота одной, в долях атласа. */
export const TICKER_AT = [1 - TICKER_TOP / PRESS[1], LINE / PRESS[1]];

export const textWide = (text) => [...text].reduce((s, k) => s + (WIDTH[k] ?? 0.62) + SPACE, -SPACE);

/** Ломаные слова, вписанного в прямоугольник. fill — доля высоты под буквы. */
export function latinStrokes(text, x, y, w, h, fill = 0.56) {
    const wide = textWide(text);
    const tall = h * fill;
    const k = Math.min(tall, (w * 0.86) / wide);
    let at = x + (w - wide * k) / 2;
    const out = [];
    [...text].forEach((sign) => {
        LATIN[sign].forEach((line) => out.push(line.map(([a, b]) => [at + a * k, y + (h - tall) / 2 + b * tall])));
        at += ((WIDTH[sign] ?? 0.62) + SPACE) * k;
    });
    return out;
}

/** Рисует атлас: красный — буква, зелёный — ореол вокруг. */
export function drawPress(ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ...PRESS);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const put = (text, x, y, w, h, fill, bold) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        const lines = latinStrokes(text, x, y, w, h, fill);
        [[bold * 2.6, 'rgb(0,60,0)'], [bold * 1.8, 'rgb(0,70,0)'], [bold, 'rgb(255,80,0)']].forEach(([width, style]) => {
            ctx.lineWidth = width;
            ctx.strokeStyle = style;
            ctx.beginPath();
            lines.forEach((line) => line.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))));
            ctx.stroke();
        });
        ctx.restore();
    };
    WORDS.forEach((word, i) => put(word, (i % 2) * 512, Math.floor(i / 2) * ROW, 512, ROW, 0.56, 10));
    TICKER.forEach((text, i) => put(text, 0, TICKER_TOP + i * LINE, 1024, LINE, 0.62, 5));
    ctx.globalCompositeOperation = 'source-over';
}
