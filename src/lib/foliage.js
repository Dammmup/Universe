import * as THREE from 'three';

/** Общее для лесных диорам: выращивание деревьев и сетка земли. */

/** Земля сеткой, густой у зрителя и редкой к горизонту. */
export function spreadGround(segments, height, half = 150) {
    const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const spread = (t) => Math.sign(t) * half * (0.26 * Math.abs(t) + 0.74 * Math.abs(t) ** 2.4);
    for (let i = 0; i < pos.count; i += 1) {
        const x = spread(pos.getX(i));
        const z = spread(pos.getZ(i)) + 2;
        pos.setXYZ(i, x, height(x, z), z);
    }
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
}

/** Копит треугольники дерева: место, нормаль, цвет и метку листа (u, v, вид). */
export function grower() {
    const position = [];
    const normal = [];
    const color = [];
    const leaf = [];
    const push = (p, n, tone, l) => { position.push(...p); normal.push(...n); color.push(tone, tone, tone); leaf.push(...l); };
    return {
        quad(a, b, c, d, n, tones, la, lb, lc, ld) {
            push(a, n, tones[0], la); push(b, n, tones[0], lb); push(c, n, tones[1], lc);
            push(a, n, tones[0], la); push(c, n, tones[1], lc); push(d, n, tones[1], ld);
        },
        /** Гладкий лоскут: ряды точек { p, n, tone, leaf }, у соседних клеток они общие. */
        sheet(rows) {
            for (let i = 0; i < rows.length - 1; i += 1) {
                for (let j = 0; j < rows[i].length - 1; j += 1) {
                    const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
                    [a, b, c, a, c, d].forEach((v) => push(v.p, v.n, v.tone, v.leaf));
                }
            }
        },
        /** Ствол или сук: сужающаяся труба. kind 0 — кора, 3 — береста. */
        tube(points, radii, sides, kind, tone = 1) {
            for (let i = 0; i < points.length - 1; i += 1) {
                for (let s = 0; s < sides; s += 1) {
                    const at = (j, q) => {
                        const a = (q / sides) * Math.PI * 2;
                        return [[points[j][0] + Math.cos(a) * radii[j], points[j][1], points[j][2] + Math.sin(a) * radii[j]], [Math.cos(a), 0.12, Math.sin(a)], tone, [q / sides, points[j][1], kind]];
                    };
                    const [a, b, c, d] = [at(i, s), at(i, s + 1), at(i + 1, s + 1), at(i + 1, s)];
                    [a, c, b, a, d, c].forEach((v) => push(...v));
                }
            }
        },
        /** Готовая форма целиком: сердцевина кроны, комель. */
        solid(geo, kind, tone = () => 1) {
            const flat = geo.index ? geo.toNonIndexed() : geo;
            const { position: p, normal: n } = flat.attributes;
            for (let i = 0; i < p.count; i += 1) {
                const at = [p.getX(i), p.getY(i), p.getZ(i)];
                push(at, [n.getX(i), n.getY(i), n.getZ(i)], tone(...at), [Math.atan2(at[2], at[0]) / 6.283, at[1], kind]);
            }
        },
        done() {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
            geo.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 3));
            return geo;
        },
    };
}

export const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
