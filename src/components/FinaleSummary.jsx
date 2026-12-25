import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { FACTORS_DATA } from '../data/factors';
import { WORLDS, besideCard, cardWidth } from '../data/finalePlan';
import { LEVELS } from '../data/levels';
import { SCALES, reversedInScale } from '../data/scales';
import { SCENARIOS, SCENARIO_KINDS } from '../data/scenarios';
import { worldLink } from '../lib/deeplink';
import { drawCard, snapRing } from '../lib/finaleCard';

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

const BUTTON = 'rounded-full border border-white/25 px-4 py-2 text-[11px] text-white/75 transition-colors hover:bg-white hover:text-black';
const LINK = 'underline decoration-white/25 hover:text-white';

/** Раскладка карточки та же, что у сцены: сбоку или снизу (data/finalePlan.js). */
function useBeside() {
    const [beside, setBeside] = useState(() => besideCard(window.innerWidth, window.innerHeight));
    useEffect(() => {
        const onResize = () => setBeside(besideCard(window.innerWidth, window.innerHeight));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return beside;
}

/** Строка масштаба: поднимает его шар к зрителю. */
function ScaleRow({ scale, onPick }) {
    return (
        <button onClick={() => onPick(scale.id)} className="group grid w-full grid-cols-[5.4rem_1fr_2.6rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-white/10">
            <span className="text-[12px] text-white/85 group-hover:text-white">{scale.title}</span>
            <span className="h-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full w-full origin-left rounded-full transition-transform duration-700 ease-out" style={{ transform: `scaleX(${scale.count / scale.total})`, background: scale.tone }} />
            </span>
            <span className="text-right text-[11px] tabular-nums text-white/45">{scale.count}/{scale.total}</span>
        </button>
    );
}

/** Мир крупным планом: что в нём изменено и как вернуться на его слой. */
function WorldPage({ scale, reversed, onStep, onClose }) {
    const jumpTo = useStore((s) => s.jumpTo);
    const goToFactor = useStore((s) => s.goToFactor);
    const stage = SCALES.findIndex((s) => s.id === scale.id);
    const changed = scale.factors.filter((id) => reversed[id]);
    const ARROW = 'flex h-8 w-8 items-center justify-center rounded-full border border-white/20 text-white/70 hover:bg-white hover:text-black transition-colors';
    return (
        <>
            <div className="flex items-center justify-between">
                <button onClick={onClose} className="text-[11px] text-white/60 hover:text-white">← Все миры</button>
                <span className="flex gap-1.5">
                    <button onClick={() => onStep(-1)} aria-label="Мир крупнее" className={ARROW}>‹</button>
                    <button onClick={() => onStep(1)} aria-label="Мир мельче" className={ARROW}>›</button>
                </span>
            </div>
            <h2 className="mt-3 text-3xl font-light text-white">{scale.title}</h2>
            <p className="mt-1 text-[12px]" style={{ color: scale.tone }}>{LEVELS[stage].what}</p>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
                {changed.length === 0
                    ? <p className="text-[13px] leading-relaxed text-white/60">Вы ничего здесь не меняли: этот мир под стеклом такой, каким его застал путь.</p>
                    : <p className="mb-2 text-[12px] text-white/55">Изменено {changed.length} из {scale.factors.length}. Нажмите, чтобы вернуться к фактору.</p>}
                <ul className="flex flex-col">
                    {changed.map((id) => (
                        <li key={id}>
                            <button onClick={() => goToFactor(id)} className="flex w-full items-baseline gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/10">
                                <span className="h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full" style={{ background: scale.tone }} />
                                <span className="text-[13px] text-white/90">{FACTORS_DATA[id]?.reverseName}</span>
                                <span className="ml-auto text-right text-[11px] text-white/40">было: {FACTORS_DATA[id]?.name}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
            <button onClick={() => jumpTo(stage)} className="mt-4 shrink-0 rounded-full bg-white px-5 py-2.5 text-[12px] text-black transition-colors hover:bg-cyan-200">Вернуться на этот слой</button>
        </>
    );
}

/**
 * Итог пути: портрет собранного мира. Сколько изменено на каждом масштабе,
 * какие миры сложились и куда всё это катится — и возможность сохранить это
 * карточкой или поделиться. Выбранный шар открывает страницу своего мира.
 */
export default function FinaleSummary() {
    const reversed = useStore((s) => s.reversedFactors);
    const discovered = useStore((s) => s.discoveredScenarios);
    const resetJourney = useStore((s) => s.resetJourney);
    const openMillennium = useStore((s) => s.openMillennium);
    const focus = useStore((s) => s.finaleFocus);
    const setFocus = useStore((s) => s.setFinaleFocus);
    const beside = useBeside();
    const guest = useStore((s) => !!s.guestWorld);
    const [copied, setCopied] = useState(false);

    const reversedIds = useMemo(() => Object.keys(reversed).filter((k) => reversed[k]), [reversed]);
    const found = useMemo(() => SCENARIOS.filter((s) => discovered[s.id]), [discovered]);
    const perScale = useMemo(() => WORLDS.map((s) => ({ ...s, count: reversedInScale(s, reversed), total: s.factors.length })), [reversed]);
    const verdict = verdictOf(found);
    const portrait = reversedIds.slice(0, 6).map((id) => FACTORS_DATA[id]?.reverseName).filter(Boolean);
    const scale = WORLDS.find((w) => w.id === focus);

    const step = useCallback((by) => {
        const at = WORLDS.findIndex((w) => w.id === useStore.getState().finaleFocus);
        setFocus(WORLDS[(at + by + WORLDS.length) % WORLDS.length].id);
    }, [setFocus]);

    // Пока поднят один мир, стрелки листают миры, а не слои пути
    useEffect(() => {
        if (!focus) return undefined;
        const onKey = (e) => {
            const by = { ArrowLeft: -1, ArrowRight: 1, Escape: 0 }[e.key];
            if (by === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
            e.preventDefault(); e.stopImmediatePropagation();
            if (by) step(by); else setFocus(null);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [focus, step, setFocus]);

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

    const save = async () => {
        const shot = await snapRing(document.querySelector('canvas'));
        const link = document.createElement('a');
        link.href = drawCard({ shot, reversedIds, found, perScale, verdict, link: worldLink(reversed) });
        link.download = 'moy-mir.png';
        link.click();
    };

    const frame = beside
        ? { className: 'fixed bottom-5 right-5 top-28 px-6 py-5 [@media(max-height:560px)]:bottom-2 [@media(max-height:560px)]:right-2 [@media(max-height:560px)]:px-4 [@media(max-height:560px)]:py-3 ' + (guest ? '[@media(max-height:560px)]:top-[6.4rem]' : '[@media(max-height:560px)]:top-14'), style: { width: cardWidth(window.innerWidth) } }
        : { className: 'relative mx-auto max-h-[50dvh] max-w-xl px-4 py-3.5' };

    return (
        <section aria-label="Итог пути" className={`animate-fade-in pointer-events-auto z-50 flex flex-col rounded-2xl border border-white/10 bg-black/70 text-left backdrop-blur-md ${frame.className}`} style={frame.style}>
            {scale ? <WorldPage key={scale.id} scale={scale} reversed={reversed} onStep={step} onClose={() => setFocus(null)} /> : (
                <>
                    {/* Прокручивается только содержимое: кнопки всегда на виду */}
                    <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                        <p className="text-[12px] text-white/45">Путь пройден. Ваш мир</p>
                        <p className="mt-2 text-[15px] leading-snug text-white/90 lg:text-[17px]">{verdict}</p>
                        {portrait.length > 0 && (
                            <p className="mt-2 text-[12px] leading-relaxed text-cyan-200/70">В нём: {portrait.join(' · ')}{reversedIds.length > portrait.length ? ` и ещё ${reversedIds.length - portrait.length}` : ''}</p>
                        )}
                        <div className="-mx-2 mt-3 flex flex-col">
                            {perScale.map((s) => <ScaleRow key={s.id} scale={s} onPick={setFocus} />)}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                            {found.length === 0 && <span className="text-xs text-white/45">Ни одна комбинация не сложилась, а их {SCENARIOS.length}.</span>}
                            {found.map((s) => (
                                <span key={s.id} className="rounded-full border px-3 py-1 text-[11px]" style={{ borderColor: `${SCENARIO_KINDS[s.kind].accent}66`, color: SCENARIO_KINDS[s.kind].accent }}>
                                    {s.title}
                                </span>
                            ))}
                        </div>
                        <p className="mb-1 mt-4 text-[10px] leading-relaxed text-white/40">Снимки Земли — NASA. Берега, облака и планеты — <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer" className={LINK}>Solar System Scope</a>, CC BY 4.0. Млечный Путь — <a href="https://www.eso.org/public/images/eso0932a/" target="_blank" rel="noreferrer" className={LINK}>ESO/S. Brunier</a>, CC BY 4.0</p>
                    </div>
                    <div className="grid shrink-0 grid-cols-2 gap-2 pt-3">
                        <button onClick={openMillennium} className="col-span-2 rounded-full bg-white px-5 py-2.5 text-[12px] text-black transition-colors hover:bg-cyan-200">Прожить тысячу лет</button>
                        <button onClick={save} className={BUTTON}>Сохранить карточку</button>
                        <button onClick={share} className={BUTTON}>{copied ? 'Ссылка скопирована' : 'Поделиться миром'}</button>
                        <button onClick={resetJourney} className="col-span-2 py-1 text-[11px] text-white/50 transition-colors hover:text-white">Пройти путь снова</button>
                    </div>
                </>
            )}
        </section>
    );
}
