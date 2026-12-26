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
		// Наклон поверхности в осях карты: без него широкая полутень покрывает
		// ровную землю рябью собственной тени. Считается до любых ветвлений:
		// внутри них соседние точки кадра расходятся, и производных нет
		vec2 pcssSlope( vec4 shadowCoord ) {
			vec3 at = shadowCoord.xyz / shadowCoord.w;
			vec3 dx = dFdx( at );
			vec3 dy = dFdy( at );
			float det = dx.x * dy.y - dx.y * dy.x;
			vec2 slope = abs( det ) > 1e-12 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );
			return clamp( slope, -4.0, 4.0 );
		}

		vec2 pcssDisk( int i, int count, float phi ) {
			float r = sqrt( ( float( i ) + 0.5 ) / float( count ) );
			float a = float( i ) * 2.399963229728653 + phi;
			return vec2( cos( a ), sin( a ) ) * r;
		}

		float sunShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, vec2 slope ) {

			vec3 at = shadowCoord.xyz / shadowCoord.w;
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

			// К краю карты тень сходит на нет, а не обрывается прямой линией
			vec2 edge = 1.0 - smoothstep( vec2( 0.44 ), vec2( 0.5 ), abs( at.xy - 0.5 ) );
			float weight = shadowIntensity * edge.x * edge.y;
			// Заслонено всё вокруг — это середина тени, края искать незачем
			if ( hits > 9.5 ) return 1.0 - weight;

			float width = clamp( ( z - sum / hits ) * shadowRadius, texel * 1.3, reach );
			float lit = 0.0;
			for ( int i = 0; i < 16; i ++ ) {
				vec2 o = pcssDisk( i, 16, phi ) * width;
				lit += step( z + dot( o, slope ) - width * 0.25, texture2D( shadowMap, at.xy + o ).r );
			}
			return mix( 1.0, lit / 16.0, weight );

		}

		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			return sunShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord, pcssSlope( shadowCoord ) );
		}
`;

/**
 * Меняет в куске three расчёт тени для BasicShadowMap. Ищем по коду, а не по
 * комментариям: в собранном three.module.js их нет. Обычных getShadow с
 * sampler2D две — VSM и Basic; Basic последняя. Другой кусок — вернём null.
 */
export function softenShadows(chunk) {
    const from = chunk.lastIndexOf('float getShadow( sampler2D shadowMap');
    const next = chunk.indexOf('#if NUM_POINT_LIGHT_SHADOWS > 0', from);
    const to = chunk.lastIndexOf('#endif', next);
    if (from < 0 || next < 0 || to < from || !/#else[^#]*$/.test(chunk.slice(0, from))) return null;
    return `${chunk.slice(0, from).trimEnd()}\n${PCSS}\n\t${chunk.slice(to)}`;
}

/**
 * Свет по делу. three считает каждый источник в каждой точке: тень ищет и там,
 * где поверхность отвёрнута от солнца, а блеск фонаря — за сто метров от него.
 * Здесь источник, который точке ничего не даст, пропускается; картина та же.
 * Лак и мультяшный материал светятся и отвёрнутыми, их не трогаем.
 */
export function thriftyLight(chunk) {
    const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
    const sun = 'getDirectionalLightInfo( directionalLight, directLight );';
    const shade = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \], ([^;]+), vDirectionalShadowCoord\[ i \] \) : 1\.0;/;
    if (chunk.split(call).length !== 4 || chunk.split(sun).length !== 2 || !shade.test(chunk)) return null;
    return chunk
        .replaceAll(call, `if ( directLight.visible && max( directLight.color.r, max( directLight.color.g, directLight.color.b ) ) > 0.0 ) { ${call} }`)
        .replace(sun, `${sun}
		#if ! defined( USE_CLEARCOAT ) && ! defined( TOON )
		directLight.visible = dot( geometryNormal, directLight.direction ) > 0.0;
		#endif`)
        .replace(shade, (_, light) => `{
			vec2 tilt = pcssSlope( vDirectionalShadowCoord[ i ] );
			directLight.color *= ( directLight.visible && receiveShadow ) ? sunShadow( directionalShadowMap[ i ], ${light}, vDirectionalShadowCoord[ i ], tilt ) : 1.0;
		}`);
}

let installed = false;

/** Подменяет расчёт света и тени во всех стандартных материалах. Один раз до первой сцены. */
export function installSoftShadows() {
    if (installed) return;
    installed = true;
    const soft = softenShadows(THREE.ShaderChunk.shadowmap_pars_fragment);
    // Другая версия three — другой кусок: тогда остаются её обычные тени
    if (!soft) {
        console.warn('[тени] шейдер three изменился, мягкие тени не подключены');
        return;
    }
    THREE.ShaderChunk.shadowmap_pars_fragment = soft;
    const thrifty = thriftyLight(THREE.ShaderChunk.lights_fragment_begin);
    if (thrifty) THREE.ShaderChunk.lights_fragment_begin = thrifty;
    else console.warn('[свет] шейдер three изменился, свет считается целиком');
}

/**
 * radius для карты size×size (полуразмер) и глубины near…far. disk — видимый
 * диск Солнца в радианах: настоящий 0.009, дымка делает его шире.
 */
export const sunRadius = (size, near, far, disk = 0.045) => (disk * (far - near)) / (2 * size);
