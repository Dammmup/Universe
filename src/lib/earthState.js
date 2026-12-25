/** Земля сегодня. Всё, что меняют факторы и века, — отклонения от этого. */
export const EARTH_TODAY = {
    temp: 1.3, ice: 1, sea: 0, veg: 1, desert: 0, ocean: 1, lights: 1,
    sunlight: 1, fire: 0, wind: 1, clouds: 0.95, air: 1, dust: 0,
    storms: 1, heat: 0, moon: 1,
};

/**
 * К какому состоянию ведут планету перевёрнутые факторы. smoke и smog —
 * показывать ли выбросы заводов и смог городов: это дымка своего слоя.
 */
export function earthOf(r, { smoke = false, smog = false } = {}) {
    return {
        clouds: r.atmosphere ? 0.25 : (r.waterCycle ? 0.4 : 0.95),
        sea: r.ocean || r.waterCycle ? -90 : 0,
        veg: r.photosynthesis ? 0.12 : (r.canopy ? 0.75 : 1),
        desert: r.atmosphere ? 0.75 : 0,
        // Смог — та же атмосфера, только мутнее: дымку и рыжину даёт рассеяние
        dust: (r.atmosphere ? 0.05 : 0) + (smoke && !r.emissions ? 0.006 : 0) + (smog && !r.ecology ? 0.018 : 0),
        ocean: r.plankton ? 0.25 : 1,
        ice: r.glaciers ? 0.35 : 1,
        temp: r.glaciers ? 4.5 : (r.seasons ? -9 : 1.3),
        lights: r.urbanization || r.progress || r.skyline ? 0.25 : 1,
        sunlight: r.sunEnergy ? 0.35 : 1,
        fire: r.fireCycle ? 0.8 : 0,
        wind: r.waves ? 0 : 1,
        storms: r.pressure ? 0 : 1,
        heat: r.pressure ? 1 : 0,
        // Без лунного света ночная сторона совсем темна
        moon: r.moonPhase ? 0 : 1,
    };
}
