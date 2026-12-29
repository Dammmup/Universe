import * as THREE from 'three';

/**
 * Взрыв в числах: откуда летит каждая частица и какой точкой она рисуется.
 * Движет их шейдер (scenes/BigBang.jsx), а здесь — всё, что можно проверить
 * без видеокарты.
 */
export const PARTICLES = 32000;
// Скоплений, из которых потом «вырастут» галактики, и нитей между ними
const CLUSTERS = 36;
const FILAMENTS = 28;
// Разлёт тормозит экспоненциально: v·e^(-k·t), путь — v·(1 − e^(-k·t))/k
export const DRAG = 1.2;
export const REACH = 15 / DRAG;

/** Поперечник частицы в единицах сцены. */
export const SIZE = 0.22;
/**
 * Точки растут вместе с разлётом. В первые мгновения всё вещество лежит в
 * одном месте, и крупные спрайты закрашивали экран 169 раз за кадр: первый
 * кадр взрыва не тянула и сильная видеокарта.
 */
export const GROW = { from: 0.1, start: 0.02, end: 0.6 };
/** Крупнее этой доли высоты кадра точка не бывает, даже у самой камеры. */
export const LIMIT = 0.08;
/** На широком экране облако шире: иначе края кадра остаются пустыми. */
export const wideFor = (aspect) => Math.max(1, aspect * 0.78);

const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** Сколько раз частицы закрашивают экран w×h через t секунд, если камера на z. */
export function paint({ dir, rnd }, t, z, w, h) {
    const scale = h / (2 * Math.tan(Math.PI / 6));
    const flown = REACH * (1 - Math.exp(-DRAG * t));
    const grown = GROW.from + (1 - GROW.from) * smooth(GROW.start, GROW.end, t);
    const wide = wideFor(w / h);
    let sum = 0;
    for (let i = 0; i < PARTICLES; i++) {
        const far = rnd[i * 4] * flown;
        const away = z - dir[i * 3 + 2] * far;
        if (away < 0.1) continue;
        const x = (dir[i * 3] * far * wide * scale) / away;
        const y = (dir[i * 3 + 1] * far * scale) / away;
        if (Math.abs(x) > w / 2 || Math.abs(y) > h / 2) continue;
        const heat = Math.exp(-t * 1.25 * rnd[i * 4 + 3]);
        const px = Math.max(1.5, Math.min((SIZE * (0.55 + rnd[i * 4 + 1] * 0.9) * (1 + heat * 1.8) * grown * scale) / away, h * LIMIT));
        sum += px * px;
    }
    return sum / (w * h);
}

function gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
}

function randomDir(out) {
    const theta = Math.random() * Math.PI * 2;
    const z = Math.random() * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    return out.set(r * Math.cos(theta), r * Math.sin(theta), z);
}

/**
 * Начальные направления: половина вещества собирается в сгустки, часть
 * вытягивается нитями между ними, остальное — однородный фон. Через пару
 * секунд разлёта это читается как зародыш крупномасштабной структуры —
 * узлы и нити, из которых в следующем слое вырастают галактики.
 */
export function buildParticles() {
    const dir = new Float32Array(PARTICLES * 3);
    const rnd = new Float32Array(PARTICLES * 4);
    const cold = new Float32Array(PARTICLES * 3);

    const centers = [];
    const v = new THREE.Vector3();
    // По спирали, а не наугад: случайные сгустки сбивались на одну сторону, и
    // половина кадра выглядела недорисованной
    const spin = Math.random() * Math.PI * 2;
    for (let c = 0; c < CLUSTERS; c++) {
        const z = 1 - (2 * (c + 0.5)) / CLUSTERS;
        const a = spin + c * 2.39996;
        const r = Math.sqrt(1 - z * z);
        const dir3 = new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z).addScaledVector(randomDir(v), 0.28).normalize();
        centers.push(dir3.multiplyScalar(1.4 + ((c * 0.618) % 1) * 2.1));
    }
    const links = [];
    for (let f = 0; f < FILAMENTS; f++) {
        const a = centers[f % CLUSTERS];
        let best = null;
        let bestD = Infinity;
        for (const b of centers) {
            if (b === a) continue;
            const d = a.distanceTo(b) * (0.7 + Math.random() * 0.6);
            if (d < bestD) { bestD = d; best = b; }
        }
        links.push([a, best]);
    }

    const color = new THREE.Color();
    for (let i = 0; i < PARTICLES; i++) {
        const roll = Math.random();
        let brightness = Math.random();
        if (roll < 0.42) {
            const c = centers[(Math.random() * CLUSTERS) | 0];
            v.set(c.x + gauss() * 0.22, c.y + gauss() * 0.22, c.z + gauss() * 0.22);
            brightness = 0.4 + brightness * 0.6;
        } else if (roll < 0.6) {
            const [a, b] = links[(Math.random() * FILAMENTS) | 0];
            v.lerpVectors(a, b, Math.random());
            v.x += gauss() * 0.09;
            v.y += gauss() * 0.09;
            v.z += gauss() * 0.09;
        } else {
            randomDir(v).multiplyScalar(0.5 + Math.random() * 3.2);
            brightness *= 0.7;
        }
        const speed = v.length();
        v.divideScalar(speed);
        dir[i * 3] = v.x;
        dir[i * 3 + 1] = v.y;
        dir[i * 3 + 2] = v.z;

        rnd[i * 4] = speed;
        rnd[i * 4 + 1] = brightness;
        rnd[i * 4 + 2] = Math.random();
        // Быстрые частицы остывают быстрее: внешний фронт синеет первым
        rnd[i * 4 + 3] = 0.7 + speed * 0.18 + Math.random() * 0.3;

        // Остывшее вещество: холодный синий с примесью фиолетового и
        // редкими тёплыми искрами — будущими звёздами
        if (Math.random() < 0.06) color.setHSL(0.08 + Math.random() * 0.05, 0.9, 0.62);
        else color.setHSL(0.58 + Math.random() * 0.17, 0.7, 0.55 + Math.random() * 0.25);
        cold[i * 3] = color.r;
        cold[i * 3 + 1] = color.g;
        cold[i * 3 + 2] = color.b;
    }
    return { dir, rnd, cold };
}
