/**
 * Поверхностные мышцы человека, левая половина (+X); правая — зеркало.
 *
 * Каждая мышца задана направляющими: линиями от начала к прикреплению, вдоль
 * которых идут её волокна. Между соседними направляющими волокна достраиваются
 * сами, поэтому веер большой грудной или косой ход портняжной получаются из
 * трёх-четырёх линий. Порядок важен: кто ниже в списке, тот лежит сверху.
 *
 * Точки берутся на самой фигуре:
 *   front(x, y), rear(x, y), top(x, z), side(y, z) — луч спереди, сзади, сверху, сбоку;
 *   trunk(y, угол) — луч от оси туловища; 0° — вперёд, 90° — влево, 180° — назад;
 *   arm, fore, thigh, shank (доля длины, угол) — то же от оси кости.
 */
export function muscleList({ front, rear, top, side, trunk, arm, fore, thigh, shank, joint }) {
    const M = [];
    const add = (name, guides, o = {}) => M.push({ name, guides, bulge: 0.05, head: 0.08, tail: 0.12, kind: 'muscle', ...o });
    const strap = (name, path, width, o) => add(name, [path], { width, ...o });

    // ── Кости и связки, которые видны прямо под кожей ──
    strap('sternum', [front(0, 2.44), front(0, 2.0), front(0, 1.7)], 0.1, { kind: 'bone', bulge: 0.01 });
    strap('shin', [shank(0.06, -25), shank(0.3, -22), shank(0.7, -28), shank(1.0, -58)], 0.2, { kind: 'bone', bulge: 0.01 });
    strap('clavicle', [front(0.07, 2.44), front(0.32, 2.49), top(0.62, -0.13), top(0.82, -0.2)], 0.075, { kind: 'bone', bulge: 0.04 });

    // ── Спина ──
    add('erector', [[rear(0.04, 0.45), rear(0.05, 1.0), rear(0.05, 1.6)], [rear(0.2, 0.55), rear(0.24, 1.0), rear(0.2, 1.6)]], { kind: 'fascia', bulge: 0.045 });
    add('infraspinatus', [[rear(0.3, 2.22), rear(0.55, 2.24), arm(0.02, 165)], [rear(0.33, 2.0), rear(0.57, 2.12), arm(0.05, 170)], [rear(0.42, 1.78), rear(0.62, 1.98), arm(0.09, 176)]]);
    add('teres major', [[rear(0.44, 1.8), rear(0.64, 1.94), arm(0.14, 190)], [rear(0.45, 1.64), rear(0.66, 1.8), arm(0.22, 205)]]);
    add('latissimus', [
        [rear(0.04, 1.66), rear(0.36, 1.76), rear(0.6, 1.8), trunk(1.98, 118)],
        [rear(0.05, 1.3), rear(0.36, 1.5), trunk(1.62, 128), trunk(1.95, 106)],
        [rear(0.14, 0.92), rear(0.36, 1.2), trunk(1.42, 122), trunk(1.92, 96)],
        [rear(0.3, 0.72), trunk(1.0, 128), trunk(1.38, 108), trunk(1.88, 86)],
    ], { head: 0.13, bulge: 0.06, ragged: 0.5 });

    // ── Грудь и живот ──
    for (let i = 0; i < 5; i += 1) {
        const y = 1.86 - i * 0.145;
        strap(`serratus ${i + 1}`, [trunk(y - 0.05, 50 + i * 3), trunk(y + 0.03, 66 + i * 3), trunk(y + 0.14, 92 + i * 2)], 0.135, { head: 0.04, tail: 0.02, bulge: 0.055 });
    }
    add('external oblique', [
        [trunk(1.68, 56), trunk(1.48, 44), front(0.33, 1.22)],
        [trunk(1.38, 78), trunk(1.16, 62), front(0.36, 0.92)],
        [trunk(1.16, 102), trunk(0.94, 82), trunk(0.78, 48)],
        [trunk(1.02, 128), trunk(0.84, 104), trunk(0.72, 66)],
    ], { head: 0.05, tail: 0.1, ragged: 0.35, bulge: 0.05 });
    add('rectus abdominis', [
        [front(0.025, 1.74), front(0.025, 1.0), front(0.018, 0.18)],
        [front(0.17, 1.8), front(0.17, 1.0), front(0.06, 0.18)],
        [front(0.31, 1.78), front(0.315, 1.05), front(0.24, 0.6), front(0.1, 0.2)],
    ], { head: 0.05, tail: 0.1, bands: [0.17, 0.32, 0.475], bulge: 0.075, edge: 0.05 });
    add('pectoralis major', [
        [front(0.46, 2.45), front(0.64, 2.36), front(0.8, 2.24)],
        [front(0.09, 2.4), front(0.44, 2.26), front(0.81, 2.18)],
        [front(0.06, 2.08), front(0.42, 2.06), front(0.82, 2.13)],
        [front(0.06, 1.84), front(0.42, 1.88), front(0.82, 2.09)],
        [front(0.12, 1.68), front(0.42, 1.73), front(0.67, 1.88), front(0.82, 2.05)],
    ], { head: 0.05, tail: 0.06, bulge: 0.1, edge: 0.07 });

    // ── Шея ──
    strap('sternohyoid', [trunk(2.5, 5), trunk(2.7, 10), trunk(2.9, 14)], 0.09, { bulge: 0.02 });
    add('scalene', [[trunk(2.95, 95), trunk(2.75, 85), trunk(2.62, 62)], [trunk(2.95, 125), trunk(2.78, 112), trunk(2.66, 88)]], { bulge: 0.03 });
    add('sternocleidomastoid', [
        [trunk(2.44, 5), trunk(2.66, 25), trunk(2.9, 62), side(3.12, -0.04)],
        [front(0.2, 2.49), trunk(2.7, 50), trunk(2.93, 84), side(3.14, -0.13)],
    ], { head: 0.14, tail: 0.08, bulge: 0.07 });
    add('trapezius', [
        [rear(0.1, 3.1), trunk(2.86, 128), trunk(2.66, 96), top(0.52, -0.16)],
        [rear(0.03, 2.94), rear(0.16, 2.72), top(0.42, -0.22), top(0.72, -0.22)],
        [rear(0.03, 2.6), rear(0.26, 2.54), rear(0.52, 2.46), top(0.8, -0.3)],
        [rear(0.03, 2.26), rear(0.24, 2.32), rear(0.44, 2.36), rear(0.6, 2.38)],
        [rear(0.03, 1.84), rear(0.14, 2.06), rear(0.26, 2.22), rear(0.4, 2.32)],
        [rear(0.03, 1.36), rear(0.1, 1.7), rear(0.18, 2.0), rear(0.31, 2.27)],
    ], { head: 0.07, tail: 0.06, bulge: 0.06 });

    // ── Плечо и рука ──
    add('triceps medial', [[arm(0.55, -92), arm(0.8, -110), arm(0.97, -140)], [arm(0.55, -130), arm(0.8, -140), arm(0.98, -160)]]);
    add('brachialis', [[arm(0.5, 22), arm(0.85, 14), fore(0.06, -8)], [arm(0.5, 58), arm(0.85, 48), fore(0.05, 8)]], { bulge: 0.05 });
    add('brachialis inner', [[arm(0.5, -52), arm(0.85, -46), fore(0.04, -30)], [arm(0.5, -82), arm(0.85, -76), fore(0.03, -48)]], { bulge: 0.04 });
    add('triceps long', [[arm(0.06, 178), arm(0.4, 172), arm(0.72, 178)], [arm(0.08, 215), arm(0.4, 236), arm(0.74, 206)]], { bulge: 0.08 });
    add('triceps lateral', [[arm(0.16, 118), arm(0.46, 82), arm(0.8, 118)], [arm(0.14, 160), arm(0.46, 160), arm(0.78, 160)]], { bulge: 0.09 });
    add('triceps tendon', [[arm(0.5, 158), arm(0.8, 150), arm(1.0, 165)], [arm(0.5, 180), arm(0.8, 186), arm(1.0, 200)]], { kind: 'tendon', bulge: 0.01 });
    add('biceps', [[arm(0.1, -28), arm(0.45, -52), arm(0.8, -40), fore(0.07, -28)], [arm(0.1, -6), arm(0.45, -10), arm(0.8, -12), fore(0.08, -20)], [arm(0.1, 14), arm(0.45, 30), arm(0.8, 14), fore(0.09, -12)]], { group: 'biceps', tail: 0.2, bulge: 0.11 });
    add('deltoid', [
        [front(0.5, 2.485), front(0.74, 2.33), arm(0.24, 6), arm(0.5, 52)],
        [top(0.72, -0.12), arm(0.02, 40), arm(0.24, 40), arm(0.52, 62)],
        [top(0.86, -0.2), arm(0.06, 90), arm(0.26, 82), arm(0.53, 72)],
        [top(0.78, -0.3), arm(0.03, 140), arm(0.26, 118), arm(0.52, 82)],
        [rear(0.55, 2.42), rear(0.78, 2.24), arm(0.24, 150), arm(0.5, 94)],
    ], { group: 'shoulder', head: 0.05, tail: 0.1, bulge: 0.1, edge: 0.07, bundles: 5 });

    add('flexor ulnaris', [[fore(0.0, -112), fore(0.3, -118), fore(0.7, -128), fore(0.98, -130)], [fore(0.02, -150), fore(0.3, -172), fore(0.7, -160), fore(0.98, -150)]], { tail: 0.4 });
    add('palmaris', [[fore(0.0, -92), fore(0.3, -86), fore(0.7, -88), fore(1.0, -88)], [fore(0.0, -114), fore(0.3, -120), fore(0.7, -112), fore(1.0, -104)]], { tail: 0.5 });
    add('flexor radialis', [[fore(0.0, -72), fore(0.3, -46), fore(0.7, -52), fore(1.0, -58)], [fore(0.0, -94), fore(0.3, -86), fore(0.7, -80), fore(1.0, -74)]], { tail: 0.45 });
    add('pronator teres', [[arm(0.95, -62), fore(0.14, -28), fore(0.34, 4)], [arm(0.98, -92), fore(0.16, -58), fore(0.42, -12)]]);
    add('extensor ulnaris', [[fore(0.0, 118), fore(0.35, 122), fore(0.75, 112), fore(1.02, 116)], [fore(0.02, 150), fore(0.35, 164), fore(0.75, 140), fore(1.02, 132)]], { tail: 0.35 });
    add('extensor digitorum', [[fore(-0.02, 92), fore(0.3, 80), fore(0.65, 72), fore(1.0, 66)], [fore(0.0, 120), fore(0.3, 124), fore(0.65, 110), fore(1.0, 100)]], { tail: 0.4 });
    add('thumb extensor', [[fore(0.55, 74), fore(0.78, 34), fore(1.0, 2)], [fore(0.68, 78), fore(0.86, 42), fore(1.04, 16)]], { tail: 0.3 });
    add('extensor radialis', [[arm(0.8, 78), fore(0.12, 48), fore(0.45, 38), fore(0.98, 36)], [arm(0.84, 98), fore(0.12, 86), fore(0.45, 70), fore(0.98, 56)]], { tail: 0.48 });
    add('brachioradialis', [[arm(0.7, 52), fore(0.08, 2), fore(0.4, -26), fore(0.96, -22)], [arm(0.7, 82), fore(0.08, 50), fore(0.4, 24), fore(0.96, -4)]], { tail: 0.5, bulge: 0.075 });
    strap('wrist band', [fore(0.94, 150), fore(0.95, 90), fore(0.96, 30)], 0.12, { kind: 'fascia', bulge: 0.012, head: 0, tail: 0, cross: true });

    // ── Таз и бедро ──
    add('gluteus medius', [[trunk(0.66, 58), trunk(0.42, 74), thigh(0.06, 88)], [trunk(0.76, 88), trunk(0.45, 92), thigh(0.06, 98)], [trunk(0.72, 124), trunk(0.45, 112), thigh(0.07, 108)]], { head: 0.12, bulge: 0.06 });
    add('adductor magnus', [[thigh(0.02, -98), thigh(0.4, -92), thigh(0.8, -82)], [thigh(0.02, -128), thigh(0.4, -122), thigh(0.8, -98)]]);
    add('adductor longus', [[front(0.1, 0.16), thigh(0.22, -32), thigh(0.52, -34)], [front(0.06, 0.05), thigh(0.22, -72), thigh(0.52, -62)]], { bulge: 0.06 });
    add('pectineus', [[front(0.22, 0.26), thigh(0.12, -6), thigh(0.24, -4)], [front(0.1, 0.17), thigh(0.12, -28), thigh(0.26, -20)]], { bulge: 0.03 });
    add('semimembranosus', [[thigh(0.35, -150), thigh(0.7, -148), shank(0.0, -132)], [thigh(0.35, -118), thigh(0.7, -112), shank(0.02, -108)]], { tail: 0.15 });
    add('gracilis', [[front(0.05, 0.04), thigh(0.35, -78), thigh(0.8, -98), shank(0.07, -84)], [front(0.03, -0.02), thigh(0.35, -100), thigh(0.8, -114), shank(0.08, -98)]], { tail: 0.22, bulge: 0.035 });
    add('semitendinosus', [[thigh(0.1, 172), thigh(0.45, 178), thigh(0.8, -154), shank(0.06, -110)], [thigh(0.1, -156), thigh(0.45, -142), thigh(0.8, -134), shank(0.07, -100)]], { head: 0, tail: 0.32, bulge: 0.07 });
    add('biceps femoris', [[thigh(0.12, 140), thigh(0.5, 116), thigh(0.84, 112), shank(0.04, 98)], [thigh(0.1, 176), thigh(0.5, 178), thigh(0.84, 146), shank(0.05, 118)]], { tail: 0.16, bulge: 0.09, group: 'back thigh' });
    add('vastus medialis', [[thigh(0.4, -18), thigh(0.72, -14), thigh(0.93, -16)], [thigh(0.42, -48), thigh(0.72, -66), thigh(1.0, -48)]], { group: 'thigh', bulge: 0.11, tail: 0.08 });
    add('vastus lateralis', [[thigh(0.14, 48), thigh(0.5, 22), thigh(0.9, 14)], [thigh(0.12, 78), thigh(0.5, 56), thigh(0.93, 38)], [thigh(0.14, 104), thigh(0.5, 92), thigh(0.9, 66)]], { group: 'thigh', bulge: 0.1, tail: 0.14 });
    add('tract', [[thigh(0.16, 78), thigh(0.5, 82), thigh(0.85, 72), shank(0.03, 40)], [thigh(0.14, 118), thigh(0.5, 112), thigh(0.85, 100), shank(0.04, 62)]], { kind: 'tendon', bulge: 0.008, veil: 0.72 });
    add('rectus femoris', [[thigh(0.0, 14), thigh(0.4, -18), thigh(0.72, -10), thigh(0.9, -9)], [thigh(0.0, 24), thigh(0.4, 4), thigh(0.72, 1), thigh(0.91, 1)], [thigh(0.0, 36), thigh(0.4, 27), thigh(0.72, 14), thigh(0.9, 11)]], { group: 'thigh', bulge: 0.1, tail: 0.2, pennate: 0.5 });
    add('tensor fasciae', [[trunk(0.62, 46), thigh(0.05, 54), thigh(0.24, 78)], [trunk(0.66, 64), thigh(0.05, 82), thigh(0.24, 100)]], { bulge: 0.07, tail: 0.16 });
    strap('sartorius', [trunk(0.58, 42), thigh(0.1, 8), thigh(0.34, -34), thigh(0.62, -66), thigh(0.88, -96), shank(0.05, -68), shank(0.09, -44)], 0.125, { head: 0.04, tail: 0.12, bulge: 0.05 });
    add('gluteus maximus', [
        [rear(0.12, 0.74), rear(0.36, 0.56), trunk(0.28, 128), thigh(0.12, 112)],
        [rear(0.06, 0.52), rear(0.34, 0.3), thigh(0.1, 146), thigh(0.2, 118)],
        [rear(0.04, 0.24), rear(0.3, 0.06), thigh(0.15, 156), thigh(0.28, 126)],
        [rear(0.05, 0.02), rear(0.24, -0.12), thigh(0.2, 168), thigh(0.33, 138)],
    ], { head: 0.05, tail: 0.1, bulge: 0.14, edge: 0.09, bundles: 9 });
    strap('patella tendon', [thigh(0.86, 0), thigh(0.96, 0), shank(0.03, 0), shank(0.1, -4)], 0.15, { kind: 'tendon', bulge: 0.02, head: 0, tail: 0 });

    // ── Голень ──
    add('soleus outer', [[shank(0.08, 108), shank(0.42, 100), shank(0.72, 142)], [shank(0.08, 128), shank(0.42, 140), shank(0.74, 164)]], { group: 'calf', tail: 0.2 });
    add('soleus inner', [[shank(0.2, -92), shank(0.45, -94), shank(0.76, -156)], [shank(0.2, -120), shank(0.45, -140), shank(0.78, -172)]], { group: 'calf', tail: 0.2 });
    add('peroneus', [[shank(0.04, 80), shank(0.4, 78), shank(0.72, 98), shank(1.0, 128)], [shank(0.05, 104), shank(0.4, 106), shank(0.72, 122), shank(1.0, 146)]], { tail: 0.42 });
    add('extensor toes', [[shank(0.05, 54), shank(0.4, 56), shank(0.75, 34), shank(1.02, 14)], [shank(0.05, 80), shank(0.4, 80), shank(0.75, 62), shank(1.02, 38)]], { tail: 0.36 });
    add('tibialis anterior', [[shank(0.05, 18), shank(0.3, 2), shank(0.65, -2), shank(1.0, -30)], [shank(0.05, 54), shank(0.3, 58), shank(0.65, 36), shank(1.0, -8)]], { tail: 0.38, bulge: 0.07 });
    add('achilles', [[shank(0.36, 158), shank(0.6, 166), shank(0.85, 172), shank(1.06, 170)], [shank(0.36, -152), shank(0.6, -166), shank(0.85, -174), shank(1.06, -170)]], { kind: 'tendon', bulge: 0.03, head: 0, tail: 0 });
    add('gastrocnemius outer', [[shank(-0.05, 160), shank(0.18, 178), shank(0.38, 174)], [shank(-0.04, 146), shank(0.18, 142), shank(0.4, 156)], [shank(-0.03, 128), shank(0.18, 108), shank(0.37, 134)]], { group: 'calf', bulge: 0.11, tail: 0.1, ragged: 0.4 });
    add('gastrocnemius inner', [[shank(-0.05, 178), shank(0.18, -178), shank(0.42, -174)], [shank(-0.04, -156), shank(0.2, -140), shank(0.45, -156)], [shank(-0.03, -134), shank(0.2, -98), shank(0.42, -130)]], { group: 'calf', bulge: 0.12, tail: 0.1, ragged: 0.4 });

    // ── Кисть и стопа: сухожилия разгибателей ──
    [2, 3, 4, 5].forEach((n, i) => {
        const a = joint(`finger${n}-1`); const b = joint(`finger${n}-2`); const c = joint(`finger${n}-3`);
        strap(`finger tendon ${n}`, [fore(1.0, 74 + i * 9), a.dorsal, b.dorsal, c.dorsal], 0.036, { kind: 'tendon', bulge: 0.022, head: 0, tail: 0, edge: 0.014 });
        const t = joint(`toe${n}-1`); const e = joint(`toe${n}-2`);
        strap(`toe tendon ${n}`, [shank(1.0, 8 + i * 9), t.dorsal, e.dorsal], 0.034, { kind: 'tendon', bulge: 0.02, head: 0, tail: 0, edge: 0.014 });
    });
    strap('thumb tendon', [fore(1.0, 22), joint('finger1-1').dorsal, joint('finger1-2').dorsal, joint('finger1-3').dorsal], 0.04, { kind: 'tendon', bulge: 0.022, head: 0, tail: 0, edge: 0.014 });
    strap('great toe tendon', [shank(1.0, -14), joint('toe1-1').dorsal, joint('toe1-2').dorsal], 0.045, { kind: 'tendon', bulge: 0.024, head: 0, tail: 0, edge: 0.016 });

    // ── Голова ──
    add('temporalis', [
        [side(3.52, 0.3), side(3.42, 0.24), side(3.36, 0.22)],
        [side(3.72, 0.16), side(3.55, 0.17), side(3.38, 0.2)],
        [side(3.64, -0.08), side(3.5, 0.06), side(3.39, 0.17)],
    ], { bulge: 0.04, head: 0.05 });
    add('frontalis', [[front(0.02, 3.74), front(0.025, 3.6), front(0.03, 3.46)], [front(0.14, 3.75), front(0.15, 3.6), front(0.13, 3.47)], [front(0.23, 3.7), front(0.25, 3.58), front(0.23, 3.48)]], { bulge: 0.025, head: 0.12 });
    add('occipitalis', [[rear(0.05, 3.52), rear(0.05, 3.4), rear(0.06, 3.28)], [rear(0.13, 3.54), rear(0.14, 3.4), rear(0.14, 3.26)], [rear(0.2, 3.5), rear(0.24, 3.38), rear(0.23, 3.27)]], { bulge: 0.02, head: 0.4, ragged: 0.8 });
    add('masseter', [[side(3.24, 0.32), side(3.1, 0.28), side(2.95, 0.22)], [side(3.27, 0.2), side(3.12, 0.16), side(2.98, 0.1)]], { bulge: 0.05 });
    add('buccinator', [[front(0.22, 3.14), front(0.12, 3.06)], [front(0.22, 2.98), front(0.12, 3.0)]], { bulge: 0.015 });
    add('depressor', [[front(0.13, 3.01), front(0.12, 2.9)], [front(0.16, 3.0), front(0.2, 2.9)]], { bulge: 0.02 });
    add('mentalis', [[front(0.01, 2.99), front(0.01, 2.89)], [front(0.09, 2.98), front(0.09, 2.89)]], { bulge: 0.02 });
    add('levator labii', [[front(0.045, 3.3), front(0.06, 3.18), front(0.05, 3.1)], [front(0.12, 3.27), front(0.12, 3.18), front(0.1, 3.08)]], { bulge: 0.02 });
    add('zygomaticus', [[front(0.2, 3.27), front(0.165, 3.16), front(0.12, 3.05)], [front(0.25, 3.25), front(0.2, 3.13), front(0.13, 3.03)]], { bulge: 0.035 });
    add('nasalis', [[front(0.01, 3.32), front(0.012, 3.24)], [front(0.045, 3.28), front(0.055, 3.21)]], { bulge: 0.01 });
    const ring = (cx, cy, rx, ry, half) => Array.from({ length: half ? 9 : 17 }, (_, i) => {
        const a = half ? Math.PI / 2 - (i / 8) * Math.PI : (i / 16) * Math.PI * 2;
        return front(Math.max(0.002, cx + Math.cos(a) * rx), cy + Math.sin(a) * ry);
    });
    add('orbicularis oris', [ring(0, 3.035, 0.05, 0.012, true), ring(0, 3.035, 0.15, 0.095, true)], { bulge: 0.025, head: 0, tail: 0, open: true });
    add('orbicularis oculi', [ring(0.128, 3.368, 0.07, 0.036), ring(0.13, 3.372, 0.135, 0.105)], { bulge: 0.02, head: 0, tail: 0, open: true });
    return M;
}
