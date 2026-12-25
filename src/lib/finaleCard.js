import { FACTORS_DATA } from '../data/factors';
import { layoutFor } from '../data/finalePlan';
import { SCENARIOS, SCENARIO_KINDS } from '../data/scenarios';

const [W, H] = [1080, 1350];
const SHOT = 760;
const PAD = 60;
const font = (size, weight = 400) => `${weight} ${size}px Roboto, Inter, sans-serif`;

/**
 * Снимок кольца миров с холста сцены. Кадр живёт в буфере только до конца
 * отрисовки, поэтому копируем его в том же такте, сразу после сцены.
 */
export function snapRing(view) {
    return new Promise((done) => {
        if (!view) { done(null); return; }
        requestAnimationFrame(() => {
            const box = view.getBoundingClientRect(); const k = view.width / box.width; const { free } = layoutFor(box.width, box.height);
            const h = free.h + 64; const w = (h * W) / SHOT; const wide = Math.max(w, free.w + 16); const tall = (wide * SHOT) / W;
            const shot = document.createElement('canvas'); shot.width = W; shot.height = SHOT;
            shot.getContext('2d').drawImage(view, (free.x + free.w / 2 - wide / 2) * k, (free.y + free.h / 2 - tall / 2) * k, wide * k, tall * k, 0, 0, W, SHOT);
            done(shot);
        });
    });
}

/** Делит текст на строки не шире width; лишнее после most строк отбрасывает. */
function linesOf(ctx, text, width, most = 9) {
    const lines = []; let line = '';
    text.split(' ').forEach((word) => { const next = line ? `${line} ${word}` : word; if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next; });
    if (line) lines.push(line);
    return lines.slice(0, most);
}

/** Перечень через точку, сколько влезет, и «ещё N» в конце. */
function listOf(ctx, names, width, most) {
    for (let n = names.length; n > 0; n -= 1) {
        const text = names.slice(0, n).join(' · ') + (n < names.length ? ` · ещё ${names.length - n}` : '');
        const lines = linesOf(ctx, text, width); if (lines.length <= most) return lines;
    }
    return [];
}

/** Карточка-картинка итога 1080×1350 — чтобы сохранить или отправить. */
export function drawCard({ shot, reversedIds, found, perScale, verdict, link }) {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'); const wide = W - PAD * 2;
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
    if (shot) {
        ctx.drawImage(shot, 0, 0);
        // Края снимка растворяются в фоне карточки
        [[0, 0, 0, 90], [0, SHOT, 0, SHOT - 90], [0, 0, 50, 0], [W, 0, W - 50, 0]].forEach((way) => { const g = ctx.createLinearGradient(...way); g.addColorStop(0, '#000000'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, SHOT); });
    }
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = font(22); ctx.letterSpacing = '5px'; ctx.fillText('КОНСТРУКТОР РЕАЛЬНОСТИ', PAD, 54); ctx.letterSpacing = '0px';

    let y = SHOT + 58;
    ctx.fillStyle = '#ffffff'; ctx.font = font(64, 300); ctx.fillText('Мой мир', PAD, y);
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = font(24); ctx.fillText(`миров открыто: ${found.length} из ${SCENARIOS.length}`, W - PAD, y - 2); ctx.textAlign = 'left';
    y += 50;
    ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = font(27); linesOf(ctx, verdict, wide, 3).forEach((l) => { ctx.fillText(l, PAD, y); y += 37; });

    y += 22;
    const step = wide / 4;
    perScale.forEach((scale, i) => {
        const x = PAD + (i % 4) * step; const at = y + Math.floor(i / 4) * 62; const bar = step - 28;
        ctx.fillStyle = scale.tone; ctx.font = font(23); ctx.fillText(scale.title, x, at);
        ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = font(19); ctx.fillText(`${scale.count}/${scale.total}`, x + bar, at); ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fillRect(x, at + 12, bar, 6);
        ctx.fillStyle = scale.tone; ctx.fillRect(x, at + 12, scale.total ? (bar * scale.count) / scale.total : 0, 6);
    });
    y += 62 * 2 + 14;

    // Ссылка на этот же мир: картинку можно переслать, и по ней мир откроется
    // у другого человека. Длинный адрес режется по символам, а не по словам
    ctx.font = font(19); const url = []; let part = '';
    for (const ch of link ?? '') if (ctx.measureText(part + ch).width > wide) { url.push(part); part = ch; } else part += ch;
    if (part) url.push(part);
    // Обрезанная ссылка открыла бы не тот мир — длинную не печатаем вовсе
    const foot = url.length <= 3 ? url : ['Ссылка на этот мир — кнопка «Поделиться миром» в итоге пути'];
    const floor = H - 40 - foot.length * 25;
    ctx.fillStyle = 'rgba(160,210,255,0.6)'; foot.forEach((l, i) => ctx.fillText(l, PAD, H - 40 - (foot.length - 1 - i) * 25));

    if (found.length) {
        ctx.font = font(27); const [line] = listOf(ctx, found.map((s) => (s.title.includes('«') ? s.title : `«${s.title}»`)), wide, 1);
        if (line) { ctx.fillStyle = SCENARIO_KINDS[found[0].kind].accent; ctx.fillText(line, PAD, y); y += 42; }
    }
    ctx.font = font(24); ctx.fillStyle = 'rgba(150,230,255,0.85)';
    const room = Math.max(0, Math.floor((floor - y + 12) / 34));
    listOf(ctx, reversedIds.map((id) => FACTORS_DATA[id]?.reverseName).filter(Boolean), wide, room).forEach((l) => { ctx.fillText(l, PAD, y); y += 34; });
    return canvas.toDataURL('image/png');
}
