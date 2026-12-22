import * as THREE from 'three';

/**
 * Тени с настоящей полутенью (PCSS): у подножия дерева край резкий, у тени от
 * кроны — размытый, потому что Солнце на небе диск, а не точка. Обычные тени
 * three размыты всюду одинаково, и по этому глаз узнаёт компьютерную картинку.
 *
 * Работает на режиме BasicShadowMap: только в нём карта теней отдаёт саму
 * глубину, а не готовый ответ «в тени или нет». light.shadow.radius здесь —
 * ширина полутени в долях карты на единицу глубины; считает её sunRadius().
 */
const PCSS = /* glsl */ `
		vec2 pcssDisk( int i, int count, float phi ) {
			float r = sqrt( ( float( i ) + 0.5 ) / float( count ) );
			float a = float( i ) * 2.399963229728653 + phi;
			return vec2( cos( a ), sin( a ) ) * r;
		}

		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			vec3 at = shadowCoord.xyz / shadowCoord.w;

			// Наклон поверхности в осях карты: без него широкая полутень
			// покрывает ровную землю рябью собственной тени
			vec3 dx = dFdx( at );
			vec3 dy = dFdy( at );
			float det = dx.x * dy.y - dx.y * dy.x;
			vec2 slope = abs( det ) > 1e-12 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );
			slope = clamp( slope, -4.0, 4.0 );

			if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0 ) return 1.0;

			float texel = 1.0 / shadowMapSize.x;
			float z = at.z + shadowBias;
			float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;

			// Кто заслоняет и насколько он далеко
			float reach = clamp( shadowRadius * 0.22, texel * 3.0, 0.02 );
			float sum = 0.0;
			float hits = 0.0;
			for ( int i = 0; i < 10; i ++ ) {
				vec2 o = pcssDisk( i, 10, phi ) * reach;
				float d = texture2D( shadowMap, at.xy + o ).r;
				if ( d < z + dot( o, slope ) - texel * 0.5 ) { sum += d; hits += 1.0; }
			}
			if ( hits < 0.5 ) return 1.0;

			float width = clamp( ( z - sum / hits ) * shadowRadius, texel * 1.3, reach );
			float lit = 0.0;
			for ( int i = 0; i < 20; i ++ ) {
				vec2 o = pcssDisk( i, 20, phi ) * width;
				lit += step( z + dot( o, slope ) - width * 0.25, texture2D( shadowMap, at.xy + o ).r );
			}
			float shadow = lit / 20.0;

			// К краю карты тень сходит на нет, а не обрывается прямой линией
			vec2 edge = smoothstep( vec2( 0.5 ), vec2( 0.44 ), abs( at.xy - 0.5 ) );
			return mix( 1.0, shadow, shadowIntensity * edge.x * edge.y );

		}
`;

let installed = false;

/** Подменяет расчёт тени во всех стандартных материалах. Один раз до первой сцены. */
export function installSoftShadows() {
    if (installed) return;
    installed = true;
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const from = chunk.indexOf('#else // SHADOWMAP_TYPE_BASIC');
    const to = chunk.indexOf('#endif\n\n\t#if NUM_POINT_LIGHT_SHADOWS', from);
    // Другая версия three — другой кусок: тогда остаются её обычные тени
    if (from < 0 || to < 0) {
        console.warn('[тени] шейдер three изменился, мягкие тени не подключены');
        return;
    }
    THREE.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, from)}#else // SHADOWMAP_TYPE_BASIC\n${PCSS}\n\t${chunk.slice(to)}`;
}

/**
 * radius для карты size×size (полуразмер) и глубины near…far. disk — видимый
 * диск Солнца в радианах: настоящий 0.009, дымка делает его шире.
 */
export const sunRadius = (size, near, far, disk = 0.045) => (disk * (far - near)) / (2 * size);
