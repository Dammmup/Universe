import { seaLevel } from './simulation';

/** Показатели машины времени: как считать и как показывать. */
const num = (x, digits = 1) => x.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const signed = (x, digits = 1) => `${x > 0 ? '+' : (x < 0 ? '−' : '')}${num(Math.abs(x), digits)}`;

export function people(billions) {
    if (billions === 0) return 'никого';
    if (billions < 0.001) return `${Math.max(1, Math.round(billions * 1e6))} тыс.`;
    if (billions < 1) return `${Math.round(billions * 1000)} млн`;
    return `${num(billions)} млрд`;
}

export const METRICS = [
    { id: 'temp', title: 'Температура', unit: '°C', of: (s) => s.temp, show: (v) => `${signed(v)} °C`, tick: (v) => signed(v, 0), pad: 1 },
    { id: 'sea', title: 'Уровень моря', unit: 'м', of: seaLevel, show: (v) => `${signed(Math.abs(v) < 0.05 ? 0 : v)} м`, tick: (v) => signed(v, 0), pad: 2 },
    { id: 'life', title: 'Живая природа', unit: '%', of: (s) => 100 * (0.6 * s.veg + 0.4 * s.ocean), show: (v) => `${Math.round(v)}%`, tick: (v) => `${Math.round(v)}`, floor: 0, pad: 5 },
    { id: 'pop', title: 'Население', unit: 'млрд', of: (s) => s.pop, show: people, tick: (v) => num(v, 0), floor: 0, pad: 0.5 },
];
