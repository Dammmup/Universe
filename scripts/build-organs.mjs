/**
 * Лепит внутренние органы (scripts/organs.mjs) в public/models/organs.bin.
 *
 *   node scripts/build-organs.mjs
 */
import { loadSkin } from './surface.mjs';
import { boneList } from './bones.mjs';
import { organList } from './organs.mjs';
import { cookAll, shade, writeSolids } from './pack.mjs';

const skin = loadSkin();
const { organs } = organList(skin, boneList(skin).spine);
const parts = await cookAll(import.meta.url, organs);
shade(parts, { rays: 24, reach: 0.45 });
writeSolids('public/models/organs.bin', parts, ['tissue', 'part']);
parts.forEach((p) => { if (p.index.length > 30000) console.log(`  ${p.name}: ${p.index.length / 3}`); });
