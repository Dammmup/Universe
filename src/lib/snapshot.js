/**
 * Снимок uniform-ов: у долгого рисования значения свои, а не общие со сценой.
 * Цвета и векторы копируются, числа берутся как есть, текстуры — по ссылке.
 */
const copied = (v) => typeof v?.copy === 'function' && typeof v.clone === 'function' && !v.isTexture;

export const freeze = (uniforms) => Object.fromEntries(Object.entries(uniforms).map(([k, u]) => [k, { value: copied(u.value) ? u.value.clone() : u.value }]));

export const refresh = (own, uniforms) => Object.entries(uniforms).forEach(([k, u]) => {
    if (copied(u.value)) own[k].value.copy(u.value);
    else own[k].value = u.value;
});
