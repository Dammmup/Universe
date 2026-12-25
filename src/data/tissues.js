/**
 * Ткани: цвет, цвет в глубине складок, больной цвет, рисунок и влажность.
 * Рисунок: 0 — гладкая, 1 — мышечные волокна, 2 — дольки лёгкого, 3 — печень,
 * 4 — сосудистая сетка, 5 — жир, 6 — извилины, 7 — сосуд, 8 — хрящ.
 */
export const TISSUES = {
    heart: { color: '#8f2a22', deep: '#4a0f0d', sick: '#5b3a3a', pattern: 1, rough: 0.4, wet: 0.7 },
    fat: { color: '#dcae5a', deep: '#a5713a', sick: '#b59a6a', pattern: 5, rough: 0.42, wet: 0.55 },
    artery: { color: '#b3261f', deep: '#5e0f0d', sick: '#6c4440', pattern: 7, rough: 0.36, wet: 0.55 },
    vein: { color: '#3b4a78', deep: '#1d2547', sick: '#4a5064', pattern: 7, rough: 0.38, wet: 0.55 },
    lung: { color: '#d79b94', deep: '#9a5552', sick: '#5a6470', pattern: 2, rough: 0.46, wet: 0.5 },
    trachea: { color: '#d8cdb8', deep: '#b07c6c', sick: '#8a8c90', pattern: 8, rough: 0.4, wet: 0.5 },
    gland: { color: '#c47a55', deep: '#7c3c28', sick: '#8c8a3c', pattern: 5, rough: 0.45, wet: 0.5 },
    gullet: { color: '#b06a5c', deep: '#6d2f2a', sick: '#6d6040', pattern: 1, rough: 0.45, wet: 0.5 },
    liver: { color: '#6b2219', deep: '#35100c', sick: '#6a5a24', pattern: 3, rough: 0.3, wet: 0.85 },
    gall: { color: '#4f6325', deep: '#26330f', sick: '#6f6a14', pattern: 4, rough: 0.28, wet: 0.9 },
    stomach: { color: '#cf8874', deep: '#8a4338', sick: '#7c6e3e', pattern: 4, rough: 0.36, wet: 0.75 },
    spleen: { color: '#5a2032', deep: '#2b0c16', sick: '#7a3a30', pattern: 3, rough: 0.32, wet: 0.8 },
    colon: { color: '#c98f76', deep: '#8a4c3c', sick: '#756a3c', pattern: 4, rough: 0.36, wet: 0.75 },
    tendon: { color: '#e6dac2', deep: '#b59676', sick: '#9a9268', pattern: 0, rough: 0.4, wet: 0.5 },
    gut: { color: '#d5877a', deep: '#94433c', sick: '#7f7440', pattern: 4, rough: 0.32, wet: 0.85 },
    kidney: { color: '#7a2a20', deep: '#3d110d', sick: '#4c3d24', pattern: 3, rough: 0.3, wet: 0.85 },
    bladder: { color: '#d3a083', deep: '#93523f', sick: '#8a7434', pattern: 4, rough: 0.34, wet: 0.75 },
    brain: { color: '#d3a093', deep: '#8c3c37', sick: '#97868c', pattern: 6, rough: 0.36, wet: 0.7 },
    cerebellum: { color: '#c08c7e', deep: '#74332e', sick: '#8b7a80', pattern: 6, rough: 0.4, wet: 0.6 },
    nerve: { color: '#e4d2a4', deep: '#a8854f', sick: '#9c9484', pattern: 0, rough: 0.4, wet: 0.5 },
    diaphragm: { color: '#9a3a2e', deep: '#4d1713', sick: '#6a5550', pattern: 1, rough: 0.45, wet: 0.45 },
};
export const TISSUE_NAMES = Object.keys(TISSUES);
/** Части, которые живут каждая по-своему: сердце бьётся, лёгкие дышат. */
export const PARTS = ['heart', 'lungs', 'gut', 'kidneys', 'glands', 'vessels', 'brain'];
