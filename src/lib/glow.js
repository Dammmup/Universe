import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * Свечение без последнего шага. Родитель дописывает его поверх кадра отдельным
 * проходом, а кадр сглажен, и каждый проход по нему — это четыре образца на точку
 * и новая сборка. Здесь свечение остаётся своей картинкой, его прибавит плёнка,
 * которая всё равно читает каждую точку.
 */
export class Glow extends UnrealBloomPass {
    constructor(...args) {
        super(...args);
        [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical].forEach((t) => { t.depthBuffer = false; });
    }

    /** Считает свечение картинки source и отдаёт его текстуру. */
    of(gl, source) {
        const pass = (target, material) => {
            gl.setRenderTarget(target);
            this._fsQuad.material = material;
            this._fsQuad.render(gl);
            return target.texture;
        };
        this.highPassUniforms.tDiffuse.value = source;
        this.highPassUniforms.luminosityThreshold.value = this.threshold;
        let last = pass(this.renderTargetBright, this.materialHighPassFilter);
        for (let i = 0; i < this.nMips; i += 1) {
            const material = this.separableBlurMaterials[i];
            const { colorTexture, direction } = material.uniforms;
            colorTexture.value = last;
            direction.value = UnrealBloomPass.BlurDirectionX;
            colorTexture.value = pass(this.renderTargetsHorizontal[i], material);
            direction.value = UnrealBloomPass.BlurDirectionY;
            last = pass(this.renderTargetsVertical[i], material);
        }
        const { bloomStrength, bloomRadius, bloomTintColors } = this.compositeMaterial.uniforms;
        bloomStrength.value = this.strength;
        bloomRadius.value = this.radius;
        bloomTintColors.value = this.bloomTintColors;
        return pass(this.renderTargetsHorizontal[0], this.compositeMaterial);
    }
}
