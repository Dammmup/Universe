import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { SCALES, reversedInScale } from '../data/scales';
import { SCENARIOS, SCENARIO_KINDS } from '../data/scenarios';
import { worldLink } from '../lib/deeplink';

/** Куда катится собранный мир: по перевесу катастроф, утопий и кино. */
function verdictOf(found) {
    const count = (kind) => found.filter((s) => s.kind === kind).length;
    const doom = count('doom');
    const utopia = count('utopia');
    const film = count('film');
    if (doom > utopia) return 'Мир, который вы собрали, идёт к гибели: катастрофы сложились из факторов разных масштабов.';
    if (utopia > doom) return 'Мир, который вы собрали, тянется к утопии: вы нашли, как ослабить войну, смог и неравенство.';
    if (doom > 0) return 'Ваш мир балансирует на лезвии: в нём одновременно и катастрофа, и утопия.';
    if (film > 0) return `Ваш мир похож на кино — в нём сложилось сюжетов: ${film}.`;
    return 'Реальность осталась почти такой, какой была. Попробуйте переворачивать факторы на разных масштабах вместе.';
}

/** Карточка-картинка итога 1080×1350 — чтобы сохранить или отправить. */
function drawCard({ reversedIds, found, perScale, verdict, link }) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 0, 1350);
    bg.addColorStop(0, '#0a0c18');
    bg.addColorStop(1, '#02030a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1080, 1350);

    const wrap = (text, x, y, width, lh) => {
        const words = text.split(' ');
        let line = '';
        let yy = y;
        words.forEach((w) => {
            const test = line ? `${line} ${w}` : w;
            if (ctx.measureText(test).width > width && line) {
                ctx.fillText(line, x, yy);
                line = w;
                yy += lh;
            } else line = test;
        });
        if (line) ctx.fillText(line, x, yy);
        return yy + lh;
    };

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '28px Roboto, sans-serif';
    ctx.fillText('КОНСТРУКТОР РЕАЛЬНОСТИ', 80, 110);
    ctx.fillStyle = '#ffffff';
    ctx.font = '300 76px Roboto, sans-serif';
    ctx.fillText('Мой мир', 80, 200);

    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '32px Roboto, sans-serif';
    let y = wrap(verdict, 80, 280, 920, 44) + 20;

    perScale.forEach((scale, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = 80 + col * 470;
        const yy = y + row * 70;
        ctx.fillStyle = scale.tone;
        ctx.font = '28px Roboto, sans-serif';
        ctx.fillText(scale.title, x, yy);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x, yy + 14, 400, 8);
        ctx.fillStyle = scale.tone;
        ctx.fillRect(x, yy + 14, scale.total ? (400 * scale.count) / scale.total : 0, 8);
    });
    y += Math.ceil(perScale.length / 2) * 70 + 40;

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '26px Roboto, sans-serif';
    ctx.fillText(`МИРЫ: ${found.length} ИЗ ${SCENARIOS.length}`, 80, y);
    y += 50;
    found.slice(0, 5).forEach((s) => {
        ctx.fillStyle = SCENARIO_KINDS[s.kind].accent;
        ctx.font = '34px Roboto, sans-serif';
        ctx.fillText(s.title, 80, y);
        y += 50;
    });
    if (found.length > 5) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '26px Roboto, sans-serif';
        ctx.fillText(`и ещё ${found.length - 5}`, 80, y);
        y += 44;
    }

    // Что именно перевёрнуто — двумя колонками, сколько влезет до ссылки
    if (reversedIds.length) {
        y += 30;
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '26px Roboto, sans-serif';
        ctx.fillText('В ЭТОМ МИРЕ', 80, y);
        y += 46;
        const rows = Math.max(0, Math.floor((1120 - y) / 40));
        const names = reversedIds.map((id) => FACTORS_DATA[id]?.reverseName).filter(Boolean);
        const fit = names.slice(0, rows * 2);
        ctx.font = '28px Roboto, sans-serif';
        ctx.fillStyle = 'rgba(150,230,255,0.8)';
        fit.forEach((name, i) => {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const text = ctx.measureText(name).width > 440 ? `${name.slice(0, 26)}…` : name;
            ctx.fillText(text, 80 + col * 470, y + row * 40);
        });
        if (names.length > fit.length && rows > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.4)';
            ctx.font = '24px Roboto, sans-serif';
            ctx.fillText(`и ещё ${names.length - fit.length}`, 80, y + rows * 40);
        }
    }

    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '24px Roboto, sans-serif';
    wrap(`Перевёрнуто факторов: ${reversedIds.length}`, 80, 1270, 920, 32);

    // Ссылка на этот же мир: картинку можно переслать, и по ней мир откроется
    // у другого человека. Длинный адрес режется по символам, а не по словам
    if (link) {
        ctx.fillStyle = 'rgba(160,210,255,0.55)';
        ctx.font = '20px Roboto, sans-serif';
        const lines = [];
        let line = '';
        for (const ch of link) {
            if (ctx.measureText(line + ch).width > 920) { lines.push(line); line = ch; } else line += ch;
        }
        if (line) lines.push(line);
        // Обрезанная ссылка открыла бы не тот мир — длинную не печатаем вовсе
        const shown = lines.length <= 3 ? lines : ['Ссылка на этот мир — кнопка «Поделиться миром» в итоге пути'];
        shown.forEach((l, i) => ctx.fillText(l, 80, 1200 - (shown.length - 1 - i) * 26));
    }
    return canvas.toDataURL('image/png');
}

/**
 * Итог пути: портрет собранного мира. Сколько перевёрнуто на каждом
 * масштабе, какие миры сложились и куда всё это катится — и возможность
 * сохранить это карточкой или скопировать текстом.
 */
export default function FinaleSummary() {
    const reversed = useStore((s) => s.reversedFactors);
    const discovered = useStore((s) => s.discoveredScenarios);
    const resetJourney = useStore((s) => s.resetJourney);
    const openMillennium = useStore((s) => s.openMillennium);
    const [copied, setCopied] = useState(false);

    const reversedIds = useMemo(() => Object.keys(reversed).filter((k) => reversed[k]), [reversed]);
    const found = useMemo(() => SCENARIOS.filter((s) => discovered[s.id]), [discovered]);
    const perScale = useMemo(() => SCALES.filter((s) => s.factors.length).map((s) => ({
        ...s, count: reversedInScale(s, reversed), total: s.factors.length,
    })), [reversed]);
    const verdict = verdictOf(found);
    const portrait = reversedIds.slice(0, 6).map((id) => FACTORS_DATA[id]?.reverseName).filter(Boolean);

    const text = [
        'Мой мир в «Конструкторе реальности»',
        verdict,
        found.length ? `Сложились миры: ${found.map((s) => s.title).join(', ')}` : '',
        portrait.length ? `В нём: ${portrait.join(', ')}` : '',
    ].filter(Boolean).join('\n');

    // Ссылка открывает этот же мир у другого человека (lib/deeplink.js).
    // На телефоне — системное «Поделиться», иначе текст со ссылкой в буфер.
    const share = async () => {
        const url = worldLink(reversed);
        try {
            if (navigator.share) {
                await navigator.share({ title: 'Мой мир — Конструктор реальности', text, url });
                return;
            }
            await navigator.clipboard.writeText(`${text}\n${url}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };

    const save = () => {
        const link = document.createElement('a');
        link.href = drawCard({ reversedIds, found, perScale, verdict, link: worldLink(reversed) });
        link.download = 'moy-mir.png';
        link.click();
    };

    return (
        <div className="animate-fade-in relative z-50 pointer-events-auto max-w-2xl mx-auto flex flex-col px-4 sm:px-6 py-3.5 sm:py-5 max-h-[50dvh] sm:max-h-[62vh] rounded-2xl border border-white/10 bg-black/65 backdrop-blur-md">
            {/* Прокручивается только содержимое: кнопки всегда на виду, даже
                когда собранный мир не помещается в карточку */}
            <div className="min-h-0 overflow-y-auto">
            <p className="tracking-[0.45em] uppercase text-[10px] mb-2 sm:mb-3 text-white/35">Путь пройден · ваш мир</p>
            <p className="text-[13px] sm:text-base text-white/85 leading-snug sm:leading-relaxed mb-3 sm:mb-4">{verdict}</p>

            {portrait.length > 0 && (
                <p className="text-xs text-cyan-200/70 mb-4">В нём: {portrait.join(' · ')}{reversedIds.length > portrait.length ? ` и ещё ${reversedIds.length - portrait.length}` : ''}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1.5 sm:gap-y-2 mb-3 sm:mb-4 text-left">
                {perScale.map((s) => (
                    <div key={s.id}>
                        <div className="flex justify-between text-[10px] uppercase tracking-wider">
                            <span style={{ color: s.tone }}>{s.title}</span>
                            <span className="text-white/40">{s.count}/{s.total}</span>
                        </div>
                        <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                            <div className="h-full w-full origin-left rounded-full transition-transform duration-700 ease-out" style={{ transform: `scaleX(${s.count / s.total})`, background: s.tone }} />
                        </div>
                    </div>
                ))}
            </div>

            <div className="flex flex-wrap justify-center gap-1.5 mb-3 sm:mb-5">
                {found.length === 0 && <span className="text-xs text-white/35">Ни одна комбинация не сложилась — а их {SCENARIOS.length}.</span>}
                {found.map((s) => (
                    <span key={s.id} className="rounded-full border px-3 py-1 text-[11px]" style={{ borderColor: `${SCENARIO_KINDS[s.kind].accent}66`, color: SCENARIO_KINDS[s.kind].accent }}>
                        {s.title}
                    </span>
                ))}
            </div>

            <p className="mb-3 text-[10px] text-white/35">Снимки Земли — NASA. Берега, облака и планеты — <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer" className="underline hover:text-white">Solar System Scope</a>, CC BY 4.0. Млечный Путь — <a href="https://www.eso.org/public/images/eso0932a/" target="_blank" rel="noreferrer" className="underline hover:text-white">ESO/S. Brunier</a>, CC BY 4.0</p>

            {/* На телефоне цитата уступает место: карточка не должна закрывать нить */}
            <p className="hidden sm:block text-base text-white/90 italic mb-5">«Я не просто изучаю вселенную. Я её активирую.»</p>

            </div>

            {/* Телефон: главная кнопка во всю ширину, две второстепенные делят строку */}
            <div className="shrink-0 pt-3 sm:pt-0 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-center">
                <button onClick={openMillennium} className="col-span-2 px-5 py-2 rounded-full bg-white text-black text-xs uppercase tracking-wider hover:bg-cyan-200 transition-colors">
                    Прожить тысячу лет
                </button>
                <button onClick={save} className="col-span-2 sm:col-span-1 px-5 py-2 border border-white/30 rounded-full text-[11px] sm:text-xs uppercase tracking-wider text-white/70 hover:bg-white hover:text-black transition-colors">
                    Сохранить карточку
                </button>
                <button onClick={share} className="px-2 sm:px-5 py-2 border border-white/30 rounded-full text-[11px] sm:text-xs uppercase tracking-wider text-white/70 hover:bg-white hover:text-black transition-colors">
                    {copied ? 'Ссылка скопирована' : 'Поделиться миром'}
                </button>
                <button onClick={resetJourney} className="px-2 sm:px-5 py-2 border border-white/30 rounded-full text-[11px] sm:text-xs uppercase tracking-wider text-white/70 hover:bg-white hover:text-black transition-colors">
                    Пройти путь снова
                </button>
            </div>
        </div>
    );
}
